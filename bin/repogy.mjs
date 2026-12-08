#!/usr/bin/env node
// Repogy CLI — a stable local surface for humans and coding agents.
//
// Read-only by design in this first cut: it can inspect repositories, Git
// status/log/diff and Flows, plus start a LAN phone bridge. Mutating Git and
// GitHub actions stay in the web UI until explicit confirmation semantics are
// designed for agent callers.
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  ClientError,
  apiRequest,
  listRepos,
  pickRepo,
  repoLabel,
  resolveConnection,
} from '../server/client-api.mjs';

const BOOLEAN_FLAGS = new Set(['json', 'staged', 'help', 'verbose']);

function usage() {
  return `Repogy CLI

Usage:
  repogy health [--json]
  repogy repos [--json]
  repogy status [repo] [--repo <path|name>] [--json]
  repogy log [repo] [--limit <n>] [--scope all|current] [--json]
  repogy diff <file> [repo] [--repo <path|name>] [--staged] [--json]
  repogy flows [--json]
  repogy phone [--host <addr>] [--port <n>]

Connection:
  --url <http://127.0.0.1:4789>   default: ~/.repogy/runtime.json
  --token <token>                 default: runtime.json / ~/.repogy/instance-token

Examples:
  repogy repos --json
  repogy status bayjf --json
  repogy log bayjf --limit 10
  repogy diff src/App.tsx bayjf
  repogy phone --port 61100
`;
}

function parseArgs(argv) {
  const flags = {};
  const positionals = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--') {
      positionals.push(...argv.slice(i + 1));
      break;
    }
    if (!arg.startsWith('--')) {
      positionals.push(arg);
      continue;
    }
    const body = arg.slice(2);
    const eq = body.indexOf('=');
    if (eq >= 0) {
      flags[body.slice(0, eq)] = body.slice(eq + 1);
      continue;
    }
    if (BOOLEAN_FLAGS.has(body)) {
      flags[body] = true;
      continue;
    }
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) {
      flags[body] = true;
      continue;
    }
    flags[body] = next;
    i += 1;
  }
  return { flags, positionals };
}

function printJson(value) {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

function requiredRepo(flags, positionals, connection) {
  return (async () => {
    const selector = flags.repo || positionals[0];
    const repos = await listRepos(connection);
    return pickRepo(repos, selector);
  })();
}

function shortHash(hash) {
  return String(hash || '').slice(0, 8);
}

function printRepos(repos) {
  if (!repos.length) {
    process.stdout.write('No repositories registered.\n');
    return;
  }
  for (const repo of repos) {
    const branch = repo.branch || 'detached';
    const counts = [
      repo.ahead ? `↑${repo.ahead}` : '',
      repo.behind ? `↓${repo.behind}` : '',
      (repo.staged + repo.unstaged + repo.untracked + repo.unmerged) ? `${repo.staged + repo.unstaged + repo.untracked + repo.unmerged} changes` : 'clean',
    ].filter(Boolean).join(' ');
    process.stdout.write(`${repoLabel(repo)}\t${branch}\t${counts}\n`);
  }
}

function printStatus(repo, payload) {
  const status = payload?.status || {};
  process.stdout.write(`${repoLabel(repo)}  ${status.branch || 'detached'}`);
  if (status.upstream) process.stdout.write(` → ${status.upstream}`);
  process.stdout.write(`\n`);
  process.stdout.write(`ahead ${status.ahead || 0}  behind ${status.behind || 0}  files ${(status.files || []).length}\n`);
  for (const file of status.files || []) {
    process.stdout.write(`${file.area.padEnd(10)} ${String(file.status || '').padEnd(3)} ${file.path}\n`);
  }
}

function printLog(payload) {
  const commits = payload?.commits || [];
  for (const commit of commits) {
    process.stdout.write(`${shortHash(commit.hash)}  ${commit.date || ''}  ${commit.authorName || ''}  ${commit.subject || ''}\n`);
  }
}

function printFlows(payload) {
  const workflows = payload?.workflows || [];
  if (!workflows.length) {
    process.stdout.write('No Flows workflows.\n');
    return;
  }
  for (const workflow of workflows) {
    const archived = workflow.archived ? ' [archived]' : '';
    const stages = Array.isArray(workflow.stages) ? workflow.stages.length : 0;
    process.stdout.write(`${workflow.name}\t${workflow.repository || ''}\t${stages} stages${archived}\n`);
  }
}

function lanAddresses() {
  return Object.entries(os.networkInterfaces())
    .filter(([name]) => /^(en|utun)\d/.test(name))
    .flatMap(([, entries]) => entries || [])
    .filter((entry) => entry && entry.family === 'IPv4' && !entry.internal)
    .map((entry) => entry.address);
}

function normalizeTargetBase(connection) {
  // The runtime may bind a specific LAN/Tailscale address; CLI traffic should
  // still go to that exact address, not assume loopback is available.
  const runtime = connection.runtime;
  if (runtime && runtime.host && runtime.host !== '0.0.0.0') {
    return `http://${runtime.host}:${runtime.port}`;
  }
  return connection.url;
}

async function startPhoneBridge(flags, connection) {
  const host = String(flags.host || '0.0.0.0');
  const port = Number(flags.port || 61100);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new ClientError('invalid --port');
  }
  const target = new URL(normalizeTargetBase(connection));
  const targetOrigin = target.origin;
  const server = http.createServer((req, res) => {
    const proxy = http.request({
      protocol: target.protocol,
      hostname: target.hostname,
      port: target.port,
      method: req.method,
      path: req.url,
      headers: {
        ...req.headers,
        host: target.host,
        // The server validates Origin for state-changing requests. The phone
        // sees the bridge origin, so rewrite it to the loopback origin.
        ...(req.headers.origin ? { origin: targetOrigin } : {}),
      },
    }, (proxyRes) => {
      res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
      proxyRes.pipe(res);
    });
    proxy.on('error', (err) => {
      if (!res.headersSent) res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' });
      res.end(`Repogy phone bridge: ${err.message}\n`);
    });
    req.pipe(proxy);
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen({ port, host }, () => resolve(undefined));
  });
  const addresses = lanAddresses();
  const token = connection.token;
  process.stdout.write(`Repogy phone bridge listening on ${host}:${port}\n`);
  if (!addresses.length) {
    process.stdout.write(`Open /m?token=<token> from a device that can reach this host.\n`);
  } else {
    for (const address of addresses) {
      process.stdout.write(`Phone view: http://${address}:${port}/m?token=${token}\n`);
    }
  }
  process.stdout.write('Keep this on a private network (Tailscale/LAN); Ctrl+C to stop.\n');
  await new Promise((resolve) => {
    const stop = () => server.close(() => resolve());
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
  });
}

async function main(argv) {
  const { flags, positionals } = parseArgs(argv);
  const command = positionals.shift() || 'help';
  if (command === 'help' || flags.help) {
    process.stdout.write(usage());
    return 0;
  }
  const connection = await resolveConnection({ url: flags.url, token: flags.token });

  if (command === 'health') {
    const payload = await apiRequest('/api/health', { connection });
    if (flags.json) printJson(payload);
    else process.stdout.write(payload?.ok ? 'ok\n' : `${JSON.stringify(payload)}\n`);
    return 0;
  }

  if (command === 'repos' || command === 'repo') {
    const repos = await listRepos(connection);
    if (flags.json) printJson({ repos });
    else printRepos(repos);
    return 0;
  }

  if (command === 'status') {
    const repo = await requiredRepo(flags, positionals, connection);
    const payload = await apiRequest(`/api/status?repo=${encodeURIComponent(repo.path)}`, { connection });
    if (flags.json) printJson(payload);
    else printStatus(repo, payload);
    return 0;
  }

  if (command === 'log') {
    const repo = await requiredRepo(flags, positionals, connection);
    const limit = Number(flags.limit || 20);
    const scope = flags.scope === 'current' ? 'current' : 'all';
    if (!Number.isInteger(limit) || limit < 1) throw new ClientError('invalid --limit');
    const payload = await apiRequest(
      `/api/log?repo=${encodeURIComponent(repo.path)}&limit=${Math.min(limit, 500)}&scope=${scope}`,
      { connection },
    );
    if (flags.json) printJson(payload);
    else printLog(payload);
    return 0;
  }

  if (command === 'diff') {
    const file = flags.file || positionals[0];
    const selector = flags.repo || positionals[1];
    if (!file) throw new ClientError('diff needs <file>');
    const repos = await listRepos(connection);
    const repo = pickRepo(repos, selector);
    const params = new URLSearchParams({ repo: repo.path, file, staged: flags.staged ? '1' : '0' });
    const payload = await apiRequest(`/api/diff?${params}`, { connection });
    if (flags.json) printJson(payload);
    else process.stdout.write(`${payload?.diff || ''}${payload?.truncated ? '\n[diff truncated]\n' : ''}`);
    return 0;
  }

  if (command === 'flows') {
    const payload = await apiRequest('/api/flows/workflows', { connection });
    if (flags.json) printJson(payload);
    else printFlows(payload);
    return 0;
  }

  if (command === 'phone') {
    await startPhoneBridge(flags, connection);
    return 0;
  }

  throw new ClientError(`unknown command: ${command}\n\n${usage()}`, 2);
}

const isMain = process.argv[1]
  && realpathSync(path.resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url));
if (isMain) {
  main(process.argv.slice(2))
    .then((code) => { process.exitCode = code; })
    .catch((err) => {
      const message = err instanceof ClientError ? err.message : String(err?.message || err);
      process.stderr.write(`repogy: ${message}\n`);
      process.exitCode = err instanceof ClientError && err.status === 2 ? 2 : 1;
    });
}

export { main, parseArgs, printFlows, printLog, printRepos, printStatus, startPhoneBridge };
