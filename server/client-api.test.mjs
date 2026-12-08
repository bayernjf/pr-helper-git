import { describe, expect, it } from 'vitest';
import { pickRepo, repoLabel } from './client-api.mjs';

const repos = [
  { path: '/Users/me/code/bayjf', name: 'bayjf' },
  { path: '/Users/me/code/repogy', name: 'repogy' },
  { path: '/Users/me/code/pr-helper-git-sync-test', name: 'pr-helper-git-sync-test' },
];

describe('CLI repo resolution', () => {
  it('matches exact paths and names', () => {
    expect(pickRepo(repos, '/Users/me/code/bayjf').name).toBe('bayjf');
    expect(pickRepo(repos, 'repogy').name).toBe('repogy');
  });

  it('accepts a unique prefix and path suffix', () => {
    expect(pickRepo(repos, 'bay').name).toBe('bayjf');
    expect(pickRepo(repos, 'code/repogy').name).toBe('repogy');
  });

  it('rejects ambiguous or missing selectors', () => {
    expect(() => pickRepo(repos, 'nope')).toThrow(/repository not found/);
    const withVariant = [...repos, { path: '/tmp/repogy-2', name: 'repogy-2' }];
    expect(() => pickRepo(withVariant, 'repo')).toThrow(/ambiguous repository/);
    expect(() => pickRepo(repos, '')).toThrow(/multiple repositories/);
  });

  it('labels a repo by name or path basename', () => {
    expect(repoLabel(repos[0])).toBe('bayjf');
    expect(repoLabel({ path: '/tmp/only' })).toBe('only');
  });
});
