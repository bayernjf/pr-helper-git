import { beforeEach, describe, expect, it } from 'vitest';
import { migrateStorage, STORAGE_KEYS } from './storage-keys';

describe('legacy localStorage migration', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('copies the immediate pr-helper-git keys and removes the old ones', () => {
    localStorage.setItem('pr-helper-git:pat', 'ghp_immediate');
    localStorage.setItem('pr-helper-git:active-repo', '/tmp/repo');
    localStorage.setItem('pr-helper-git:prefs', '{"theme":"dark"}');
    localStorage.setItem('pr-helper-git:ci-health-window', '30');

    migrateStorage();

    expect(localStorage.getItem(STORAGE_KEYS.pat)).toBe('ghp_immediate');
    expect(localStorage.getItem(STORAGE_KEYS.activeRepo)).toBe('/tmp/repo');
    expect(localStorage.getItem(STORAGE_KEYS.prefs)).toBe('{"theme":"dark"}');
    expect(localStorage.getItem(STORAGE_KEYS.ciHealthWindow)).toBe('30');
    expect(localStorage.getItem('pr-helper-git:pat')).toBeNull();
    expect(localStorage.getItem('pr-helper-git:active-repo')).toBeNull();
    expect(localStorage.getItem('pr-helper-git:prefs')).toBeNull();
    expect(localStorage.getItem('pr-helper-git:ci-health-window')).toBeNull();
  });

  it('still copies the older git2 keys', () => {
    localStorage.setItem('git2-pat', 'ghp_legacy');
    localStorage.setItem('git2-active-repo', '/tmp/repo');
    localStorage.setItem('git2-commit-history', '["first"]');
    localStorage.setItem('git2-clone-parent', '/tmp');
    localStorage.setItem('pr-helper-git2-pinned', '/tmp/pinned');

    migrateStorage();

    expect(localStorage.getItem(STORAGE_KEYS.pat)).toBe('ghp_legacy');
    expect(localStorage.getItem(STORAGE_KEYS.activeRepo)).toBe('/tmp/repo');
    expect(localStorage.getItem(STORAGE_KEYS.commitHistory)).toBe('["first"]');
    expect(localStorage.getItem(STORAGE_KEYS.cloneParent)).toBe('/tmp');
    expect(localStorage.getItem(STORAGE_KEYS.pinned)).toBe('/tmp/pinned');
    expect(localStorage.getItem('git2-pat')).toBeNull();
    expect(localStorage.getItem('git2-active-repo')).toBeNull();
  });

  it('renames repo-prefixed draft keys from both generations', () => {
    localStorage.setItem('pr-helper-git:draft:/tmp/repo', 'half-written message');
    localStorage.setItem('git2-draft:/tmp/other', 'older message');

    migrateStorage();

    expect(localStorage.getItem(STORAGE_KEYS.draft('/tmp/repo'))).toBe('half-written message');
    expect(localStorage.getItem(STORAGE_KEYS.draft('/tmp/other'))).toBe('older message');
    expect(localStorage.getItem('pr-helper-git:draft:/tmp/repo')).toBeNull();
    expect(localStorage.getItem('git2-draft:/tmp/other')).toBeNull();
  });

  it('migrates the old flow PR draft keys', () => {
    const scope = '/tmp/repo:dev:main';
    localStorage.setItem(`pr-helper-git:flow-pr-draft:${scope}`, '{"title":"WIP"}');

    migrateStorage();

    expect(localStorage.getItem(STORAGE_KEYS.flowPrDraft(scope))).toBe('{"title":"WIP"}');
    expect(localStorage.getItem(`pr-helper-git:flow-pr-draft:${scope}`)).toBeNull();
  });

  it('does not overwrite a value already written under the new key', () => {
    localStorage.setItem('pr-helper-git:prefs', '{"theme":"dark"}');
    localStorage.setItem(STORAGE_KEYS.prefs, '{"theme":"light"}');

    migrateStorage();

    expect(localStorage.getItem(STORAGE_KEYS.prefs)).toBe('{"theme":"light"}');
    expect(localStorage.getItem('pr-helper-git:prefs')).toBe('{"theme":"dark"}');
  });

  it('runs only once thanks to the migration flag', () => {
    migrateStorage();
    localStorage.setItem('pr-helper-git:pat', 'late value');

    migrateStorage();

    expect(localStorage.getItem(STORAGE_KEYS.pat)).toBeNull();
    expect(localStorage.getItem('pr-helper-git:pat')).toBe('late value');
  });

  it('re-runs after the previous v2 flag', () => {
    localStorage.setItem('pr-helper-git:storage-migrated:v2', '1');
    localStorage.setItem('pr-helper-git:pat', 'ghp_after_v2');

    migrateStorage();

    expect(localStorage.getItem(STORAGE_KEYS.pat)).toBe('ghp_after_v2');
    expect(localStorage.getItem('pr-helper-git:pat')).toBeNull();
  });
});
