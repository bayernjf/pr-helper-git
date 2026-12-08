// Local runtime identity and discovery.
//
// The instance token used to be regenerated on every launch, which invalidated
// every phone bookmark / API client after a restart. It now lives in
// ~/.repogy/instance-token (0600) and is reused. The same startup writes
// ~/.repogy/runtime.json (0600) so the CLI and MCP adapter can discover the
// current port without parsing desktop stdout.
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomToken } from './security.mjs';
import { configPaths } from './store.mjs';

const TOKEN_RE = /^[a-f0-9]{48}$/;
const RUNTIME_TOKEN_RE = /^(?:dev-token|[a-f0-9]{48})$/;

export function runtimePaths() {
  const { CONFIG_DIR } = configPaths();
  return {
    tokenFile: path.join(CONFIG_DIR, 'instance-token'),
    runtimeFile: path.join(CONFIG_DIR, 'runtime.json'),
  };
}

async function ensurePrivateDir(dir) {
  await fsp.mkdir(dir, { recursive: true, mode: 0o700 });
  await fsp.chmod(dir, 0o700).catch(() => {});
}

async function writePrivateJson(file, value) {
  const dir = path.dirname(file);
  await ensurePrivateDir(dir);
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await fsp.writeFile(tmp, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  await fsp.chmod(tmp, 0o600).catch(() => {});
  await fsp.rename(tmp, file);
  await fsp.chmod(file, 0o600).catch(() => {});
}

export async function readInstanceToken() {
  const { tokenFile } = runtimePaths();
  try {
    const token = (await fsp.readFile(tokenFile, 'utf8')).trim();
    return TOKEN_RE.test(token) ? token : null;
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
}

export async function loadOrCreateInstanceToken() {
  const existing = await readInstanceToken();
  if (existing) return existing;
  const { tokenFile } = runtimePaths();
  const token = randomToken();
  await ensurePrivateDir(path.dirname(tokenFile));
  await fsp.writeFile(tokenFile, `${token}\n`, { mode: 0o600 });
  await fsp.chmod(tokenFile, 0o600).catch(() => {});
  return token;
}

function lanAddresses() {
  return Object.entries(os.networkInterfaces())
    .filter(([name]) => /^(en|utun)\d/.test(name))
    .flatMap(([, entries]) => entries || [])
    .filter((entry) => entry && entry.family === 'IPv4' && !entry.internal)
    .map((entry) => entry.address);
}

export async function writeRuntime({ port, host, token, desktop = false }) {
  const { runtimeFile } = runtimePaths();
  const info = {
    version: 1,
    pid: process.pid,
    port,
    host,
    token,
    desktop: Boolean(desktop),
    startedAt: new Date().toISOString(),
    lanAddresses: lanAddresses(),
  };
  await writePrivateJson(runtimeFile, info);
  return info;
}

export async function readRuntime() {
  const { runtimeFile } = runtimePaths();
  try {
    const parsed = JSON.parse(await fsp.readFile(runtimeFile, 'utf8'));
    if (!parsed || typeof parsed !== 'object') return null;
    if (!Number.isInteger(parsed.port) || parsed.port <= 0) return null;
    if (!RUNTIME_TOKEN_RE.test(String(parsed.token || ''))) return null;
    return parsed;
  } catch (err) {
    if (err.code === 'ENOENT' || err instanceof SyntaxError) return null;
    throw err;
  }
}

// Remove the discovery file only when it still belongs to this process.
export async function clearRuntime(pid = process.pid) {
  const { runtimeFile } = runtimePaths();
  const current = await readRuntime();
  if (current && Number(current.pid) === Number(pid)) {
    await fsp.unlink(runtimeFile).catch(() => {});
  }
}
