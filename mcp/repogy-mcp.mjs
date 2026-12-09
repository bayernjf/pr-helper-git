#!/usr/bin/env node
// Minimal MCP stdio adapter for Repogy.
//
// This is intentionally a thin adapter over the same local HTTP API as the
// `repogy` CLI. It does not reimplement Git or GitHub logic, and it exposes
// read-only tools only: write operations stay in the web UI until confirmation
// semantics are designed for autonomous callers.
import { readFileSync } from 'node:fs';
import {
  ClientError,
  apiRequest,
  listRepos,
  pickRepo,
  resolveConnection,
} from '../server/client-api.mjs';

const packageMeta = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const SERVER_NAME = 'repogy';
const SERVER_VERSION = packageMeta.version || '0.0.0';

const TOOLS = [
  {
    name: 'repogy_health',
    description: 'Check whether the local Repogy server is reachable.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'repogy_repos',
    description: 'List repositories registered in Repogy with branch, ahead/behind and dirty counts.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'repogy_status',
    description: 'Read git status for one registered repository. Omit repo when exactly one repository is registered.',
    inputSchema: {
      type: 'object',
      properties: {
        repo: { type: 'string', description: 'Repository absolute path or registered name/prefix.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'repogy_log',
    description: 'Read recent commits for one registered repository.',
    inputSchema: {
      type: 'object',
      properties: {
        repo: { type: 'string', description: 'Repository absolute path or registered name/prefix.' },
        limit: { type: 'integer', minimum: 1, maximum: 500, description: 'Commit count, default 20.' },
        scope: { type: 'string', enum: ['all', 'current'], description: 'All reachable refs or current HEAD only.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'repogy_diff',
    description: 'Read a file diff from the working tree or index.',
    inputSchema: {
      type: 'object',
      properties: {
        repo: { type: 'string', description: 'Repository absolute path or registered name/prefix.' },
        file: { type: 'string', description: 'Repo-relative file path.' },
        staged: { type: 'boolean', description: 'Read the staged diff instead of the working-tree diff.' },
      },
      required: ['file'],
      additionalProperties: false,
    },
  },
  {
    name: 'repogy_flows',
    description: 'List Flows workflows with repository and stage count.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
];

function textResult(value, isError = false) {
  const text = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
  return { content: [{ type: 'text', text }], isError };
}

async function runTool(name, args, connection) {
  if (name === 'repogy_health') {
    return apiRequest('/api/health', { connection });
  }
  if (name === 'repogy_repos') {
    return { repos: await listRepos(connection) };
  }
  if (name === 'repogy_status') {
    const repos = await listRepos(connection);
    const repo = pickRepo(repos, args.repo);
    return apiRequest(`/api/status?repo=${encodeURIComponent(repo.path)}`, { connection });
  }
  if (name === 'repogy_log') {
    const repos = await listRepos(connection);
    const repo = pickRepo(repos, args.repo);
    const limit = Number.isInteger(args.limit) ? Math.max(1, Math.min(500, args.limit)) : 20;
    const scope = args.scope === 'current' ? 'current' : 'all';
    return apiRequest(
      `/api/log?repo=${encodeURIComponent(repo.path)}&limit=${limit}&scope=${scope}`,
      { connection },
    );
  }
  if (name === 'repogy_diff') {
    if (typeof args.file !== 'string' || !args.file) {
      throw new ClientError('repogy_diff requires a file');
    }
    const repos = await listRepos(connection);
    const repo = pickRepo(repos, args.repo);
    const params = new URLSearchParams({
      repo: repo.path,
      file: args.file,
      staged: args.staged ? '1' : '0',
    });
    return apiRequest(`/api/diff?${params}`, { connection });
  }
  if (name === 'repogy_flows') {
    return apiRequest('/api/flows/workflows', { connection });
  }
  throw new ClientError(`unknown tool: ${name}`);
}

function send(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

function reply(id, result) {
  send({ jsonrpc: '2.0', id, result });
}

function replyError(id, code, message, data = undefined) {
  send({ jsonrpc: '2.0', id, error: { code, message, ...(data ? { data } : {}) } });
}

async function handle(message) {
  if (!message || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
    replyError(message?.id ?? null, -32600, 'Invalid Request');
    return;
  }
  const id = message.id;
  if (message.method === 'notifications/initialized' || message.method === 'notifications/cancelled') {
    return;
  }
  if (message.method === 'initialize') {
    const requested = message.params?.protocolVersion;
    reply(id, {
      protocolVersion: typeof requested === 'string' ? requested : '2024-11-05',
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
    });
    return;
  }
  if (message.method === 'ping') {
    reply(id, {});
    return;
  }
  if (message.method === 'tools/list') {
    reply(id, { tools: TOOLS });
    return;
  }
  if (message.method === 'tools/call') {
    const name = message.params?.name;
    const args = message.params?.arguments && typeof message.params.arguments === 'object'
      ? message.params.arguments
      : {};
    try {
      const connection = await resolveConnection();
      const result = await runTool(name, args, connection);
      reply(id, textResult(result));
    } catch (err) {
      const messageText = err instanceof ClientError
        ? `${err.message}${err.detail ? `: ${err.detail}` : ''}`
        : String(err?.message || err);
      reply(id, textResult(messageText, true));
    }
    return;
  }
  replyError(id, -32601, `Method not found: ${message.method}`);
}

let buffer = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buffer += chunk;
  let newline;
  while ((newline = buffer.indexOf('\n')) >= 0) {
    const line = buffer.slice(0, newline).trim();
    buffer = buffer.slice(newline + 1);
    if (!line) continue;
    let message;
    try {
      message = JSON.parse(line);
    } catch (err) {
      replyError(null, -32700, 'Parse error', String(err?.message || err));
      continue;
    }
    void handle(message).catch((err) => {
      process.stderr.write(`repogy-mcp: ${err?.stack || err}\n`);
      replyError(message?.id ?? null, -32603, 'Internal error');
    });
  }
});

process.stdin.on('end', () => {
  process.exitCode = 0;
});

export { TOOLS, handle, runTool };
