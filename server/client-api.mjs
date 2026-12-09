// Shared local API client for the `repogy` CLI and MCP adapter.
//
// It deliberately has no product logic: both frontends talk to the same local
// HTTP server the web UI uses, so permissions, audit and Git behaviour stay in
// one place.
import { readInstanceToken, readRuntime } from './runtime.mjs';

export class ClientError extends Error {
  constructor(message, status = 0, detail = '') {
    super(message);
    this.name = 'ClientError';
    this.status = status;
    this.detail = detail;
  }
}

function loopbackHost(host) {
  return host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host;
}

export async function resolveConnection(overrides = {}) {
  const runtime = await readRuntime();
  const url = overrides.url
    || process.env.REPOGY_URL
    || (runtime ? `http://${loopbackHost(runtime.host)}:${runtime.port}` : 'http://127.0.0.1:4789');
  let token = overrides.token || process.env.REPOGY_TOKEN;
  if (!token && runtime) token = runtime.token;
  if (!token) token = await readInstanceToken();
  if (!token) {
    throw new ClientError('no Repogy token found; start Repogy or pass --token');
  }
  return { url: url.replace(/\/+$/, ''), token, runtime };
}

/**
 * @param {string} path
 * @param {{method?: string, body?: unknown, connection?: {url: string, token: string, runtime?: any}, timeoutMs?: number}} [options]
 */
export async function apiRequest(path, { method = 'GET', body, connection, timeoutMs = 30_000 } = {}) {
  const conn = connection || await resolveConnection();
  const url = new URL(path, conn.url);
  const headers = { 'x-repogy-token': conn.token };
  if (body !== undefined) headers['content-type'] = 'application/json';
  let response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
      cache: 'no-store',
    });
  } catch (err) {
    throw new ClientError(`cannot reach Repogy at ${conn.url}`, 0, String(err?.message || err));
  }
  const text = await response.text();
  let payload = null;
  try { payload = text ? JSON.parse(text) : null; } catch { payload = null; }
  if (!response.ok) {
    const message = payload && typeof payload.error === 'string'
      ? payload.error
      : `HTTP ${response.status}`;
    const detail = payload && typeof payload.detail === 'string' ? payload.detail : text;
    throw new ClientError(message, response.status, detail);
  }
  return payload;
}

export async function listRepos(connection) {
  const payload = await apiRequest('/api/repos', { connection });
  return Array.isArray(payload?.repos) ? payload.repos : [];
}

export function repoLabel(repo) {
  return repo?.name || String(repo?.path || '').split('/').pop() || repo?.path || '';
}

/**
 * Resolve a user-provided repo selector against the registry.
 * Accepts an absolute path, exact directory name, or a unique case-insensitive
 * prefix of either. With no selector and exactly one registered repo, uses it.
 */
export function pickRepo(repos, selector) {
  if (!repos.length) throw new ClientError('no repositories registered');
  if (!selector) {
    if (repos.length === 1) return repos[0];
    throw new ClientError('multiple repositories registered; pass --repo <path|name>');
  }
  const needle = String(selector);
  const exact = repos.find((repo) => repo.path === needle || repo.name === needle);
  if (exact) return exact;
  const lower = needle.toLowerCase();
  const matches = repos.filter((repo) =>
    String(repo.name || '').toLowerCase() === lower
    || String(repo.path || '').toLowerCase() === lower
    || String(repo.name || '').toLowerCase().startsWith(lower)
    || String(repo.path || '').toLowerCase().endsWith(`/${lower}`));
  if (matches.length === 1) return matches[0];
  if (matches.length > 1) {
    throw new ClientError(`ambiguous repository "${needle}": ${matches.map(repoLabel).join(', ')}`);
  }
  throw new ClientError(`repository not found: ${needle}`);
}

export async function resolveRepo(selector, connection) {
  const repos = await listRepos(connection);
  return pickRepo(repos, selector);
}
