#!/usr/bin/env node
// Local HTTP server: loopback-only, token-guarded Git API + GitHub proxy and
// static hosting for the built client in dist/.
import http from 'node:http';
import fsp from 'node:fs/promises';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

import { runAsActor } from './actor.mjs';
import { clearRuntime, loadOrCreateInstanceToken, writeRuntime } from './runtime.mjs';
import { parseCredentialEnv } from './credentials-env.mjs';
import { resolveToken } from './identity.mjs';
import { handleGitRoute } from './routes-git.mjs';
import { startAutomation, handleGithubWebhook } from './automation.mjs';
import { handleGithubRoute } from './routes-github.mjs';
import { handleFlowsRoute, warmFlowConfiguration, closeFlowDatabase } from './flows.mjs';
import { handleCiHealthRoute } from './ci-health.mjs';
import { handleGithubOAuthRoute } from './github-oauth.mjs';
import { handleA2aPublicRoute, handleA2aAdminRoute, isA2aPublicPath } from './a2a.mjs';
import {
  addClient,
  reconcileWatching,
  removeClient,
  stopAllWatching,
  watchedCount,
} from './watcher.mjs';
import { configPaths, ensureDataPermissions, listRepos } from './store.mjs';

const REPO_ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DIST_DIR = path.join(REPO_ROOT, 'dist');
const MAX_BODY_BYTES = 256 * 1024;
// File saves carry up to 1 MB of text, and JSON string escaping can double
// that, so the save endpoint gets a larger cap than ordinary API calls.
const SAVE_BODY_BYTES = 2.5 * 1024 * 1024;
const BODY_LIMIT_BY_PATH = new Map([['/api/save', SAVE_BODY_BYTES]]);

const args = process.argv.slice(2);
const portArg = args.find((a) => a.startsWith('--port='));
const PORT = portArg ? Number(portArg.split('=')[1]) : 4789;
// Loopback by default. Set REPOGY_HOST=0.0.0.0 (or a LAN address) only when the
// port sits behind a private network such as Tailscale; the token is the only
// credential, so never expose this on a public interface.
// Env var resolution: prefer the new REPOGY_* name, fall back to the
// pre-rename PR_HELPER_GIT_* / GIT2_* names so existing shells and launchd
// jobs keep working.
function env(newName, ...legacyNames) {
  if (process.env[newName] !== undefined) return process.env[newName];
  const suffix = newName.replace(/^REPOGY_/, '');
  for (const legacyName of [`PR_HELPER_GIT_${suffix}`, ...legacyNames, `GIT2_${suffix}`]) {
    if (legacyName && process.env[legacyName] !== undefined) return process.env[legacyName];
  }
  return undefined;
}

const HOST = env('REPOGY_HOST', 'GIT2_HOST') || '127.0.0.1';
if (!Number.isInteger(PORT) || PORT < 0 || PORT > 65535) {
  console.error(`Invalid --port value: ${portArg}`);
  process.exit(1);
}

const isDev = env('REPOGY_DEV', 'GIT2_DEV') === '1';
const isDesktop = env('REPOGY_DESKTOP', 'GIT2_DESKTOP') === '1';
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
if (isDev && !LOOPBACK_HOSTS.has(String(HOST).toLowerCase())
  && env('REPOGY_ALLOW_INSECURE_DEV_HOST', 'GIT2_ALLOW_INSECURE_DEV_HOST') !== '1') {
  console.error('REPOGY_DEV=1 fixes the token to "dev-token"; refusing to bind a non-loopback host.');
  console.error('Use a random production token, or set REPOGY_ALLOW_INSECURE_DEV_HOST=1 if you really intend this.');
  process.exit(1);
}
const TOKEN = isDev ? 'dev-token' : await loadOrCreateInstanceToken();

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.map': 'application/json',
  '.woff2': 'font/woff2',
  '.json': 'application/json; charset=utf-8',
};

// nosniff is added to every response so a browser never MIME-sniffs a reply
// into an executable context. The CSP is only meaningful on the HTML entry.
const NOSNIFF = { 'x-content-type-options': 'nosniff' };
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https://avatars.githubusercontent.com",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

function sendJson(res, code, obj) {
  res.writeHead(code, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...NOSNIFF,
  });
  res.end(JSON.stringify(obj));
}

async function readJsonBody(req, limit = MAX_BODY_BYTES) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) {
      // Signal the caller to emit a 413 before the socket is torn down;
      // destroying here would make the client see a bare ECONNRESET.
      return { tooLarge: true };
    }
    chunks.push(chunk);
  }
  if (!size) return { value: {} };
  try {
    return { value: JSON.parse(Buffer.concat(chunks).toString('utf8')) };
  } catch {
    return { error: 'invalid JSON body' };
  }
}

/** Raw text body for surfaces that own their parsing (A2A JSON-RPC). */
async function readRawBody(req, limit = MAX_BODY_BYTES) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) return { tooLarge: true };
    chunks.push(chunk);
  }
  return { value: Buffer.concat(chunks).toString('utf8') };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://127.0.0.1');
  const pathname = url.pathname;

  try {
    // Token bootstrap: /?token=... (or /m?token=... on a phone) sets an
    // HttpOnly cookie, then redirects. The phone path must bootstrap too —
    // otherwise the first /m visit can't call any API.
    if ((pathname === '/' || pathname === '/m') && url.searchParams.has('token')) {
      const given = url.searchParams.get('token');
      // The instance token belongs to the owner; member tokens opened through
      // the same bootstrap URL set the same cookie.
      const identity = await resolveToken(given, TOKEN);
      if (!identity) return sendJson(res, 401, { error: 'invalid token' });
      res.writeHead(302, {
        location: pathname === '/m' ? '/m' : '/',
        // The token is regenerated on every launch, so a stale cookie is never
        // accepted; a lifetime beyond a day only avoids forcing a relaunch in
        // long-running sessions (the desktop shell can stay open for days).
        'set-cookie': `repogy_token=${given}; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000`,
      });
      return res.end();
    }

    if (isA2aPublicPath(pathname)) {
      // A2A owns its bearer authentication (fail-closed) and sits before the
      // local token guard, exactly like the HMAC webhook. /.well-known card
      // aliases must also be answered before static hosting.
      const raw = req.method === 'POST' ? await readRawBody(req, MAX_BODY_BYTES) : { value: '' };
      if (raw.tooLarge) {
        res.writeHead(413, {
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'no-store',
          connection: 'close',
          ...NOSNIFF,
        });
        res.end(JSON.stringify({ error: 'request body too large' }));
        res.on('finish', () => req.destroy());
        return;
      }
      const result = await handleA2aPublicRoute({
        method: req.method,
        pathname,
        headers: req.headers,
        rawBody: raw.value,
      });
      if (result) {
        res.writeHead(result.status, {
          'content-type': result.contentType || 'application/json; charset=utf-8',
          'cache-control': 'no-store',
          ...NOSNIFF,
          ...(result.headers || {}),
        });
        if (req.method === 'HEAD') return res.end();
        return res.end(result.raw ?? JSON.stringify(result.json));
      }
    }

    if (pathname.startsWith('/api/')) {
      // GitHub webhook receiver: reachable without a session token — the HMAC
      // signature IS the authentication for this endpoint. Sits before the
      // token check because GitHub's delivery carries no session cookie.
      if (pathname === '/api/github-webhook') {
        const raw = await readRawBody(req, MAX_BODY_BYTES);
        const webhookSecret = process.env.GITHUB_WEBHOOK_SECRET || '';
        const result = await handleGithubWebhook({
          method: req.method, pathname, headers: req.headers,
          rawBody: raw, secret: webhookSecret,
        });
        if (result) {
          res.writeHead(result.status, { 'content-type': 'application/json', ...NOSNIFF });
          res.end(JSON.stringify(result.json));
          return;
        }
      }

      const presented = url.searchParams.get('token')
        || req.headers['x-repogy-token']
        || req.headers['x-pr-helper-git-token']
        || req.headers['x-git2-token']
        || (req.headers.cookie || '').match(/(?:^|;\s*)(?:repogy_token|pr_helper_git_token|git2_token)=([^;]+)/)?.[1]
        || (req.headers.authorization || '');
      const identity = await resolveToken(presented, TOKEN);
      if (!identity) return sendJson(res, 401, { error: 'unauthorized' });

      if (pathname === '/api/events') {
        res.writeHead(200, {
          'content-type': 'text/event-stream',
          'cache-control': 'no-cache',
          connection: 'keep-alive',
          ...NOSNIFF,
        });
        res.write(`data: ${JSON.stringify({ type: 'hello', watched: watchedCount() })}\n\n`);
        addClient(res);
        const keepalive = setInterval(() => {
          try {
            res.write(': ping\n\n');
          } catch {
            clearInterval(keepalive);
          }
        }, 25000);
        req.on('close', () => {
          clearInterval(keepalive);
          removeClient(res);
        });
        return;
      }

      const body = ['POST', 'DELETE', 'PATCH', 'PUT'].includes(req.method)
        ? await readJsonBody(req, BODY_LIMIT_BY_PATH.get(pathname) || MAX_BODY_BYTES)
        : { value: {} };
      if (body.tooLarge) {
        // Flush the 413 response first, then close the still-writing request
        // so the client receives a meaningful status instead of a reset.
        res.writeHead(413, {
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'no-store',
          connection: 'close',
          ...NOSNIFF,
        });
        res.end(JSON.stringify({ error: 'request body too large' }));
        res.on('finish', () => req.destroy());
        return;
      }
      if (body.error) return sendJson(res, 400, { error: body.error });
      const ctx = {
        method: req.method,
        pathname,
        query: url.searchParams,
        body: body.value,
        headers: req.headers,
        identity,
      };

      // Run the handlers inside the identity context so appendAudit() records
      // who performed each operation without every route taking a user arg.
      const result = await runAsActor(identity, async () => (
        // GitHub App Device Flow routes (identity connection only) are not
        // repo-scoped, so they must run before handleGitRoute's repo guard.
        await handleGithubOAuthRoute(ctx)
      ) || (
        // A2A status/token management is a small authenticated companion to
        // the public card.
        await handleA2aAdminRoute(ctx)
      ) || (
        // CI Health is a read-only GitHub aggregation surface; it must run
        // before the repo-scoped Git route's /api guard.
        await handleCiHealthRoute(ctx)
      ) || (
        // Flow routes are a distinct surface; handle them before the repo
        // routes, which answer 403 for any /api path without ?repo=.
        await handleFlowsRoute(ctx)
      ) || (
        await handleGitRoute(ctx)
      ) || (
        await handleGithubRoute(ctx)
      ));
      if (result && result.raw) {
        res.writeHead(result.status, {
          'content-type': result.contentType || 'application/octet-stream',
          'cache-control': 'no-cache',
          ...NOSNIFF,
        });
        return res.end(result.raw);
      }
      if (result) return sendJson(res, result.status, result.json);
      return sendJson(res, 404, { error: 'not found' });
    }

    // Static files from dist/.
    let rel;
    try {
      rel = decodeURIComponent(pathname);
    } catch {
      // Malformed percent-encoding (e.g. '%E0%A4') is a client error; reject
      // it with 400 instead of letting the outer handler answer with 500.
      res.writeHead(400, NOSNIFF);
      return res.end('bad path');
    }
    if (rel === '/') rel = '/index.html';
    const safe = rel.replace(/^\/+/, '');
    if (safe.includes('..') || safe.startsWith('/')) {
      res.writeHead(400, NOSNIFF);
      return res.end('bad path');
    }
    const abs = path.join(DIST_DIR, safe);
    if (!abs.startsWith(DIST_DIR + path.sep)) {
      res.writeHead(403, NOSNIFF);
      return res.end('forbidden');
    }
    const real = await fsp.realpath(abs);
    // Compare against the canonical dist path: the project itself may live
    // under a symlinked directory (for example a symlinked home or /tmp on
    // macOS), in which case realpath() no longer matches DIST_DIR.
    const realDist = await fsp.realpath(DIST_DIR).catch(() => DIST_DIR);
    if (!real.startsWith(realDist + path.sep)) {
      res.writeHead(403, NOSNIFF);
      return res.end('forbidden');
    }
    const data = await fsp.readFile(real);
    const isHtml = path.extname(real) === '.html';
    const headers = {
      'content-type': MIME[path.extname(real)] || 'application/octet-stream',
      ...NOSNIFF,
      'referrer-policy': 'no-referrer',
    };
    if (isHtml) {
      // The entry must always be revalidated; hashed assets below are immutable.
      headers['cache-control'] = 'no-store';
      headers['content-security-policy'] = CONTENT_SECURITY_POLICY;
    } else {
      headers['cache-control'] = 'public, max-age=31536000, immutable';
    }
    res.writeHead(200, headers);
    return res.end(data);
  } catch (err) {
    if (err.code === 'ENOENT' && req.method === 'GET' && !path.extname(pathname)) {
      // Client-side routes (/m) have no file of their own: serve the entry shell.
      try {
        const html = await fsp.readFile(path.join(DIST_DIR, 'index.html'));
        res.writeHead(200, {
          'content-type': 'text/html; charset=utf-8',
          ...NOSNIFF,
          'referrer-policy': 'no-referrer',
          'cache-control': 'no-store',
          'content-security-policy': CONTENT_SECURITY_POLICY,
        });
        return res.end(html);
      } catch {
        // fall through to the 404 below
      }
    }
    if (err.code === 'ENOENT') {
      res.writeHead(404, {
        'content-type': 'text/plain; charset=utf-8',
        ...NOSNIFF,
      });
      return res.end('not found');
    }
    console.error(`internal error on ${req.method} ${pathname}:`, err);
    return sendJson(res, 500, { error: 'internal error' });
  }
});

// Keep idle keep-alive sockets open long enough that pooled clients (the
// browser fetch API, undici in tests) do not race a server-side close and
// observe ECONNRESET. headersTimeout must stay strictly above keepAliveTimeout.
server.keepAliveTimeout = 60_000;
server.headersTimeout = 65_000;

await ensureDataPermissions();

// D-006-v3: load the local credentials file (created via a read-only
// `vercel env pull` into ~/.repogy/credentials.env) and inject any
// keys the process does not already have — GITHUB_TOKEN, GITHUB_APP_* etc.
// The file is 0600, lives in the data dir, and is excluded from backups'
// plaintext output by the secret-shape redaction rule.
try {
  const credsPath = path.join(configPaths().CONFIG_DIR, 'credentials.env');
  if (existsSync(credsPath)) {
    const values = parseCredentialEnv(readFileSync(credsPath, 'utf8'));
    for (const [key, value] of Object.entries(values)) {
      if (process.env[key] === undefined) process.env[key] = value;
    }
  }
} catch { /* credentials are optional */ }

// Automation engine schedulers are opt-in at boot (REPOGY_AUTOMATION=1)
// so throwaway servers (e2e, smoke tests) never touch the automation database.
// Headless launchd runs and desktop sessions that want the engine set the flag.
if (env('REPOGY_AUTOMATION') === '1') startAutomation();

server.listen(PORT, HOST, async () => {
  const address = server.address();
  const bound = typeof address === 'object' && address ? address.port : PORT;
  try {
    reconcileWatching(await listRepos());
  } catch (err) {
    console.error('watch setup failed:', err.message);
  }
  // The Flows board caches Actions/environment probes per repository for 10
  // minutes; a freshly started desktop otherwise pays ~2s of GitHub round-trips
  // on its first inbox load. Prime that cache in the background.
  void warmFlowConfiguration().catch(() => undefined);
  try {
    await writeRuntime({ port: bound, host: HOST, token: TOKEN, desktop: isDesktop });
  } catch (err) {
    console.error('runtime discovery write failed:', err.message);
  }
  if (isDesktop) {
    // Machine-readable one-line readiness signal for a desktop shell so it
    // can learn the ephemeral port and token without parsing prose.
    console.log(`REPOGY_READY ${JSON.stringify({ port: bound, token: TOKEN })}`);
  } else if (isDev) {
    console.log(`API server (dev) → http://${HOST}:${bound}`);
  } else {
    console.log(`Repogy → http://${HOST}:${bound}/?token=${TOKEN}`);
    console.log(`Phone view    → http://${HOST}:${bound}/m?token=${TOKEN}`);
    if (HOST !== '127.0.0.1') {
      console.log(`WARNING: listening on ${HOST}; keep this port on a private network (Tailscale/SSH tunnel).`);
    }
  }
});

function shutdown() {
  stopAllWatching();
  void clearRuntime().catch(() => {});
  // Tear down keep-alive and SSE sockets immediately so shutdown does not
  // wait for long-lived clients (for example the desktop WKWebView) to close.
  if (typeof server.closeAllConnections === 'function') {
    server.closeAllConnections();
  }
  server.close(() => process.exit(0));
  // Safety net in case the close callback never settles.
  setTimeout(() => process.exit(0), 1000).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
