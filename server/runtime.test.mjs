import { afterAll, describe, expect, it } from 'vitest';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const home = await fsp.mkdtemp(path.join(os.tmpdir(), 'repogy-runtime-'));
process.env.REPOGY_HOME = home;
const runtime = await import('./runtime.mjs');

afterAll(async () => {
  delete process.env.REPOGY_HOME;
  await fsp.rm(home, { recursive: true, force: true });
});

describe('runtime discovery', () => {
  it('persists the instance token with private permissions', async () => {
    const first = await runtime.loadOrCreateInstanceToken();
    expect(first).toMatch(/^[a-f0-9]{48}$/);
    const second = await runtime.loadOrCreateInstanceToken();
    expect(second).toBe(first);
    const stat = await fsp.stat(runtime.runtimePaths().tokenFile);
    expect(stat.mode & 0o777).toBe(0o600);
  });

  it('writes and clears a private runtime descriptor', async () => {
    const token = 'b'.repeat(48);
    await runtime.writeRuntime({ port: 18774, host: '127.0.0.1', token, desktop: true });
    const info = await runtime.readRuntime();
    expect(info).toMatchObject({ port: 18774, host: '127.0.0.1', token, desktop: true });
    expect(Array.isArray(info.lanAddresses)).toBe(true);
    const stat = await fsp.stat(runtime.runtimePaths().runtimeFile);
    expect(stat.mode & 0o777).toBe(0o600);

    await runtime.clearRuntime(process.pid);
    expect(await runtime.readRuntime()).toBeNull();
  });

  it('does not clear another process runtime descriptor', async () => {
    const token = 'c'.repeat(48);
    await runtime.writeRuntime({ port: 18775, host: '127.0.0.1', token });
    await runtime.clearRuntime(process.pid + 1);
    expect(await runtime.readRuntime()).not.toBeNull();
    await runtime.clearRuntime(process.pid);
  });

  it('accepts the fixed dev token for isolated test servers', async () => {
    await runtime.writeRuntime({ port: 18776, host: '127.0.0.1', token: 'dev-token' });
    expect((await runtime.readRuntime())?.token).toBe('dev-token');
    await runtime.clearRuntime(process.pid);
  });
});
