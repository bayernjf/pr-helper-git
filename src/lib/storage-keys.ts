// Storage keys for Repogy.
//
// 2026-12-08 rename: the product moved from `pr-helper-git` to `repogy`. Old
// keys used the `pr-helper-git` / `pr-helper-git2` / `git2` prefixes. The
// migration below copies any old localStorage value to the new key on first
// load, then removes the old key.
//
// If you add a new key, use the `PREFIX` convention below.

const PREFIX = 'repogy';

export const STORAGE_KEYS = {
  pinned: `${PREFIX}:pinned`,
  draft: (repo: string) => `${PREFIX}:draft:${repo}`,
  flowPrDraft: (scope: string) => `${PREFIX}:flow-pr-draft:${scope}`,
  diffFont: `${PREFIX}:diff-font`,
  prefs: `${PREFIX}:prefs`,
  dashboardSort: `${PREFIX}:dashboard-sort`,
  dashboardAutofetch: `${PREFIX}:dashboard-autofetch`,
  dashboardView: `${PREFIX}:dashboard-view`,
  activeRepo: `${PREFIX}:active-repo`,
  pat: `${PREFIX}:pat`,
  commitHistory: `${PREFIX}:commit-history`,
  cloneParent: `${PREFIX}:clone-parent`,
  ciHealthWindow: `${PREFIX}:ci-health-window`,
  ciHealthRepos: `${PREFIX}:ci-health-repos`,
} as const;

// Legacy keys in priority order: the most recent `pr-helper-git` key first,
// then the older `git2` / `pr-helper-git2` names.
const LEGACY_STATIC_KEYS: Record<keyof typeof STORAGE_KEYS, string[]> = {
  pinned: ['pr-helper-git:pinned', 'pr-helper-git2-pinned', 'git2-pinned'],
  draft: [], // dynamic, see LEGACY_DRAFT_PREFIXES
  flowPrDraft: [], // dynamic, see LEGACY_FLOW_DRAFT_PREFIXES
  diffFont: ['pr-helper-git:diff-font', 'git2-diff-font'],
  prefs: ['pr-helper-git:prefs', 'git2-prefs'],
  dashboardSort: ['pr-helper-git:dashboard-sort', 'git2-dashboard-sort'],
  dashboardAutofetch: ['pr-helper-git:dashboard-autofetch', 'git2-dashboard-autofetch'],
  dashboardView: ['pr-helper-git:dashboard-view'],
  activeRepo: ['pr-helper-git:active-repo', 'git2-active-repo'],
  pat: ['pr-helper-git:pat', 'git2-pat'],
  commitHistory: ['pr-helper-git:commit-history', 'git2-commit-history'],
  cloneParent: ['pr-helper-git:clone-parent', 'git2-clone-parent'],
  ciHealthWindow: ['pr-helper-git:ci-health-window'],
  ciHealthRepos: ['pr-helper-git:ci-health-repos'],
};

const LEGACY_DRAFT_PREFIXES = ['pr-helper-git:draft:', 'git2-draft:', 'pr-helper-git2-draft:'];
const LEGACY_FLOW_DRAFT_PREFIXES = ['pr-helper-git:flow-pr-draft:'];
// Versioned flag: rerun the idempotent copy after the Repogy rename.
const MIGRATION_FLAG = `${PREFIX}:storage-migrated:v1`;

function migrateKey(oldKey: string, newKey: string) {
  try {
    if (localStorage.getItem(newKey) !== null) return; // new key already set
    const val = localStorage.getItem(oldKey);
    if (val === null) return;
    localStorage.setItem(newKey, val);
    localStorage.removeItem(oldKey);
  } catch {
    // private browsing / quota / disabled storage: non-fatal
  }
}

/**
 * Idempotent localStorage migration. Safe to call from module top-level.
 */
export function migrateStorage() {
  try {
    if (localStorage.getItem(MIGRATION_FLAG) === '1') return;

    for (const key of Object.keys(LEGACY_STATIC_KEYS) as Array<keyof typeof STORAGE_KEYS>) {
      if (key === 'draft' || key === 'flowPrDraft') continue;
      const newKey = STORAGE_KEYS[key] as string;
      for (const oldKey of LEGACY_STATIC_KEYS[key]) migrateKey(oldKey, newKey);
    }

    // Dynamic draft keys: iterate all keys, rename matching ones.
    const toMove: Array<[string, string]> = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      const prefix = LEGACY_DRAFT_PREFIXES.find((candidate) => k.startsWith(candidate));
      if (prefix) toMove.push([k, STORAGE_KEYS.draft(k.slice(prefix.length))]);
    }
    for (const [oldKey, newKey] of toMove) migrateKey(oldKey, newKey);

    // Dynamic flow PR draft keys.
    const flowDrafts: Array<[string, string]> = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      const prefix = LEGACY_FLOW_DRAFT_PREFIXES.find((candidate) => k.startsWith(candidate));
      if (prefix) flowDrafts.push([k, STORAGE_KEYS.flowPrDraft(k.slice(prefix.length))]);
    }
    for (const [oldKey, newKey] of flowDrafts) migrateKey(oldKey, newKey);

    localStorage.setItem(MIGRATION_FLAG, '1');
  } catch {
    // storage unavailable; nothing to migrate
  }
}
