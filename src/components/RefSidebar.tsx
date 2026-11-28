import { errorMessage } from '../lib/errors';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  abortMerge,
  abortRebase,
  abortRevert,
  continueRebase,
  continueRevert,
  checkoutRef,
  deleteBranch,
  deleteTag,
  deleteRemoteBranch,
  deleteRemoteTag,
  getStashList,
  getStashShow,
  getSubmodules,
  getTagShow,
  getWorktrees,
  pushBranch,
  pushTag,
  renameBranch,
  setBranchUpstream,
  stashApply,
  stashDrop,
  type StashEntry,
  type SubmoduleEntry,
  type TagDetail,
  type WorktreeEntry,
} from '../api';
import { useActiveRepo, usePreferences, useRepoHistory, useRepoRefs, useRepoStatus, useRunAction } from '../app-state/hooks';
import { useAppToast } from '../app-state/toast';
import { useEscape } from '../hooks/use-escape';
import { useResizable } from '../hooks/use-resizable';
import { ContextMenu, type MenuItem } from './context-menu';
import {
  GroupHead,
  MergeBanners,
  RenameModal,
  Row,
  StashViewModal,
  TagViewModal,
  UpstreamPickerModal,
  submoduleColor,
  submoduleLabel,
} from './RefSidebarParts';
import { Dropdown } from './Dropdown';
import {
  IconBranch,
  IconDownload,
  IconEdit,
  IconEye,
  IconFolder,
  IconHome,
  IconMerge,
  IconPin,
  IconPlus,
  IconFile,
  IconSearch,
  IconStash,
  IconTag,
  IconTrash,
  IconUpload,
} from './icons';
import MergeModal from './MergeModal';
import WorktreeModal from './WorktreeModal';
import NewBranchModal from './NewBranchModal';
import ResolveConflictsModal from './ResolveConflictsModal';
import { useConfirm } from './ui';
import { getPref, setPref, repoPref } from '../lib/prefs';
import type { Ref } from '../types';
import { t, tp } from '../i18n';

type MenuKind = 'local' | 'remote' | 'tag' | 'stash';

interface MenuState {
  x: number;
  y: number;
  kind: MenuKind;
  name: string;
  stashIndex?: number;
}

interface RenameState {
  name: string;
  value: string;
}

export default function RefSidebar() {
  const { activeRepo } = useActiveRepo();
  const { refs } = useRepoRefs();
  const { status } = useRepoStatus();
  const { commits } = useRepoHistory();
  const { sidebarCollapsed } = usePreferences();
  const { runAction } = useRunAction();
  const toast = useAppToast();
  const confirm = useConfirm();
  const { widthStyle: sidebarStyle, separatorProps: sidebarSeparator } = useResizable({
    prefKey: 'sidebarWidth',
    initial: 240,
    min: 180,
    max: 420,
    edge: 'right',
    label: 'Resize reference sidebar',
  });
  const [showNew, setShowNew] = useState(false);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [rename, setRename] = useState<RenameState | null>(null);
  const [stashList, setStashList] = useState<StashEntry[]>([]);
  const [stashView, setStashView] = useState<{ index: number; subject: string; diff: string } | null>(null);
  const [tagView, setTagView] = useState<TagDetail | null>(null);
  const [upstreamPicker, setUpstreamPicker] = useState<string | null>(null);
  const [mergeTarget, setMergeTarget] = useState<string | null>(null);
  const [resolveOpen, setResolveOpen] = useState(false);
  const [filter, setFilter] = useState('');
  const [submodules, setSubmodules] = useState<SubmoduleEntry[]>([]);
  const [worktrees, setWorktrees] = useState<WorktreeEntry[]>([]);
  const [showWorktrees, setShowWorktrees] = useState(false);
  const defaultGroups = { local: true, remote: true, tag: true, stash: true, submodules: true, worktrees: true };
  const readGroups = (repo: string) => ({
    ...defaultGroups,
    ...(getPref<Partial<typeof defaultGroups>>(repoPref(repo, 'refGroups'), {})),
  });
  const [openGroups, setOpenGroups] = useState(() =>
    activeRepo ? readGroups(activeRepo) : defaultGroups);

  // Restore the collapsed/expanded state when switching repositories.
  // Submodule states are read-only: `git submodule status` never touches the
  // working tree, so this can run on every repo switch.
  useEffect(() => {
    let cancelled = false;
    setSubmodules([]);
    if (!activeRepo) return;
    getSubmodules(activeRepo)
      .then((res) => { if (!cancelled) setSubmodules(res.entries); })
      .catch(() => { if (!cancelled) setSubmodules([]); });
    return () => { cancelled = true; };
  }, [activeRepo]);

  // Worktrees are read-only here: `git worktree list --porcelain` gives the
  // paths and branches already checked out without touching either tree.
  useEffect(() => {
    let cancelled = false;
    setWorktrees([]);
    if (!activeRepo) return;
    getWorktrees(activeRepo)
      .then((res) => { if (!cancelled) setWorktrees(res.worktrees); })
      .catch(() => { if (!cancelled) setWorktrees([]); });
    return () => { cancelled = true; };
  }, [activeRepo]);

  useEffect(() => {
    if (!activeRepo) return;
    setOpenGroups(readGroups(activeRepo));
  }, [activeRepo]);

  type BranchSort = 'default' | 'name' | 'recent';
  const [pinned, setPinned] = useState<string[]>(() =>
    activeRepo ? getPref(repoPref(activeRepo, 'pinnedBranches'), []) : []);
  const [branchSort, setBranchSort] = useState<BranchSort>(() =>
    activeRepo ? getPref(repoPref(activeRepo, 'branchSort'), 'default') : 'default');

  // Restore pinning and sort order when switching repositories.
  useEffect(() => {
    if (!activeRepo) return;
    setPinned(getPref(repoPref(activeRepo, 'pinnedBranches'), []));
    setBranchSort(getPref(repoPref(activeRepo, 'branchSort'), 'default'));
  }, [activeRepo]);

  function togglePin(branch: string) {
    const next = pinned.includes(branch) ? pinned.filter((b) => b !== branch) : [...pinned, branch];
    setPinned(next);
    if (activeRepo) setPref(repoPref(activeRepo, 'pinnedBranches'), next);
  }

  function changeSort(next: BranchSort) {
    setBranchSort(next);
    if (activeRepo) setPref(repoPref(activeRepo, 'branchSort'), next);
  }

  useEscape(() => {
    setStashView(null); setTagView(null); setUpstreamPicker(null);
  });

  const groups = useMemo(() => {
    const term = filter.trim().toLowerCase();
    const match = (r: Ref) => !term || r.shortName.toLowerCase().includes(term);
    const local = refs.filter((r) => r.name.startsWith('refs/heads/') && match(r));
    const remote = refs.filter(
      (r) => r.name.startsWith('refs/remotes/') && !r.name.endsWith('/HEAD') && match(r),
    );
    const tags = refs.filter((r) => r.name.startsWith('refs/tags/') && match(r));
    return { local, remote, tags };
  }, [refs, filter]);

  const visibleStash = useMemo(() => {
    const term = filter.trim().toLowerCase();
    return term ? stashList.filter((s) => s.subject.toLowerCase().includes(term)) : stashList;
  }, [stashList, filter]);

  const visibleWorktrees = useMemo(() => {
    const term = filter.trim().toLowerCase();
    const linked = worktrees.filter((w) => !w.isMain);
    return term
      ? linked.filter((w) => `${w.branch || ''} ${w.path}`.toLowerCase().includes(term))
      : linked;
  }, [worktrees, filter]);

  function worktreeFolder(w: WorktreeEntry): string {
    const segments = w.path.split(/[\\/]/).filter(Boolean);
    const base = segments.pop() || w.path;
    const parent = segments.pop();
    if (base === 'work' && parent && /^[0-9a-f]{8}-/i.test(parent)) {
      return `${parent.slice(0, 8)}/work`;
    }
    return base;
  }

  function worktreeName(w: WorktreeEntry): string {
    return w.branch || worktreeFolder(w);
  }

  function worktreeDetail(w: WorktreeEntry): string {
    return w.branch ? worktreeFolder(w) : '';
  }

  function worktreeBadge(w: WorktreeEntry): string {
    const parts = [worktreeDetail(w)];
    if (w.locked) parts.push(t('locked'));
    if (w.prunable) parts.push(t('prunable'));
    return parts.filter(Boolean).join(' · ');
  }

  function copyWorktreePath(w: WorktreeEntry) {
    if (!navigator.clipboard?.writeText) {
      toast(t('Unable to copy to clipboard'), 'error');
      return;
    }
    void navigator.clipboard.writeText(w.path).then(
      () => toast(t('Worktree path copied'), 'success'),
      () => toast(t('Unable to copy to clipboard'), 'error'),
    );
  }

  // Tip-commit date per branch, used for the "recently committed" sort.
  const tipDate = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of commits) map.set(c.hash, new Date(c.date).getTime());
    return map;
  }, [commits]);

  // Apply pinning and the chosen sort order to local branches.
  const orderedLocal = useMemo(() => {
    const pinnedSet = new Set(pinned);
    const pinnedRows = groups.local.filter((r) => pinnedSet.has(r.shortName));
    const rest = groups.local.filter((r) => !pinnedSet.has(r.shortName));
    if (branchSort === 'name') {
      rest.sort((a, b) => a.shortName.localeCompare(b.shortName));
    } else if (branchSort === 'recent') {
      rest.sort((a, b) => (tipDate.get(b.hash) ?? 0) - (tipDate.get(a.hash) ?? 0));
    }
    return [...pinnedRows, ...rest];
  }, [groups.local, pinned, branchSort, tipDate]);

  const currentBranch = status?.branch;
  const rebaseInProgress = !!status?.state?.rebaseInProgress;
  // A conflicted revert keeps REVERT_HEAD until the user continues or aborts.
  const revertInProgress = !!status?.state?.revertInProgress;
  const unmergedCount = status?.files.filter((f) => f.area === 'unmerged').length ?? 0;
  // Prefer the explicit operation state; fall back to unmerged-file detection
  // for responses from older servers. Unmerged files during a rebase must not
  // surface the merge banner.
  const mergeInProgress = status?.state
    ? status.state.mergeInProgress
    : !!status?.files.some((f) => f.area === 'unmerged') && !rebaseInProgress;

  const loadStash = useCallback(async () => {
    if (!activeRepo) return;
    try {
      const res = await getStashList(activeRepo);
      setStashList(res.entries);
    } catch {
      // Keep the previous list — resetting to [] would present a load
      // failure as "no stashes".
    }
  }, [activeRepo]);

  useEffect(() => {
    loadStash();
  }, [loadStash, refs]);

  async function handleDelete(branch: string) {
    const ok = await confirm(
      `Delete branch ${branch}?`,
      'A safe delete (-d) is attempted first; if unmerged, you can force it.',
    );
    if (!ok) return;
    const result = await runAction(deleteBranch(activeRepo!, branch, false));
    if (result === null) {
      const force = await confirm(tp('Force delete {name}?', { name: branch }), t('Unmerged work will be lost.'));
      if (force) await runAction(deleteBranch(activeRepo!, branch, true), `Deleted ${branch}`);
    }
  }

  const openMenu = (e: React.MouseEvent, kind: MenuKind, name: string, stashIndex?: number) => {
    setMenu({ x: e.clientX, y: e.clientY, kind, name, stashIndex });
  };

  const menuItems = useMemo<MenuItem[]>(() => {
    if (!menu) return [];
    if (menu.kind === 'local') {
      const isCurrent = menu.name === currentBranch;
      const isPinned = pinned.includes(menu.name);
      return [
        { id: 'checkout', label: t('Checkout'), icon: <IconDownload width={15} height={15} />, disabled: isCurrent },
        { id: 'rename', label: t('Rename'), icon: <IconEdit width={15} height={15} />, disabled: !isCurrent },
        { id: isPinned ? 'unpin' : 'pin', label: isPinned ? t('Unpin') : t('Pin to top'), icon: <IconPin width={15} height={15} /> },
        { separator: true },
        { id: 'merge', label: t('Merge into current'), icon: <IconMerge width={15} height={15} />, disabled: isCurrent },
        { id: 'push', label: t('Push to origin'), icon: <IconUpload width={15} height={15} /> },
        { id: 'set-upstream', label: t('Set upstream…'), icon: <IconBranch width={15} height={15} /> },
        { separator: true },
        { id: 'delete', label: t('Delete'), icon: <IconTrash width={15} height={15} />, danger: true, disabled: isCurrent },
      ];
    }
    if (menu.kind === 'remote') {
      return [
        { id: 'checkout', label: t('Checkout as tracking branch'), icon: <IconDownload width={15} height={15} /> },
        { separator: true },
        { id: 'delete-remote', label: t('Delete remote branch'), icon: <IconTrash width={15} height={15} />, danger: true },
      ];
    }
    if (menu.kind === 'tag') {
      return [
        { id: 'tag-details', label: t('View details'), icon: <IconEye width={15} height={15} /> },
        { id: 'checkout', label: t('Checkout (detached)'), icon: <IconDownload width={15} height={15} /> },
        { id: 'push-tag', label: t('Push tag to origin'), icon: <IconUpload width={15} height={15} /> },
        { id: 'delete-remote-tag', label: t('Delete remote tag'), icon: <IconTrash width={15} height={15} />, danger: true },
        { separator: true },
        { id: 'delete-tag', label: t('Delete tag'), icon: <IconTrash width={15} height={15} />, danger: true },
      ];
    }
    return [
      { id: 'view', label: t('View changes'), icon: <IconEye width={15} height={15} /> },
      { separator: true },
      { id: 'apply', label: t('Apply'), icon: <IconDownload width={15} height={15} /> },
      { id: 'pop', label: t('Pop (apply and drop)'), icon: <IconMerge width={15} height={15} /> },
      { separator: true },
      { id: 'drop', label: t('Drop'), icon: <IconTrash width={15} height={15} />, danger: true },
    ];
  }, [menu, currentBranch, pinned]);

  const onMenuSelect = async (id: string) => {
    if (!menu || !activeRepo) return;
    const { kind, name } = menu;
    setMenu(null);
    if (kind === 'local') {
      if (id === 'checkout') await runAction(checkoutRef(activeRepo, name), `Checked out ${name}`);
      else if (id === 'pin' || id === 'unpin') togglePin(name);
      else if (id === 'rename') setRename({ name, value: name });
      else if (id === 'merge') setMergeTarget(name);
      else if (id === 'push') await runAction(pushBranch(activeRepo, name), `Pushed ${name}`);
      else if (id === 'set-upstream') setUpstreamPicker(name);
      else if (id === 'delete') await handleDelete(name);
    } else if (kind === 'remote') {
      if (id === 'checkout') await runAction(checkoutRef(activeRepo, name), `Checked out ${name}`);
      else if (id === 'delete-remote') {
        const branch = name.includes('/') ? name.slice(name.indexOf('/') + 1) : name;
        const ok = await confirm(tp('Delete remote branch {name}?', { name }), t('This affects the shared remote.'));
        if (ok) await runAction(deleteRemoteBranch(activeRepo, branch), `Deleted remote ${name}`);
      }
    } else if (kind === 'tag') {
      if (id === 'tag-details') {
        try {
          const res = await getTagShow(activeRepo, name);
          setTagView(res.tag);
        } catch (err) {
          toast(errorMessage(err), 'error');
        }
      } else if (id === 'checkout') await runAction(checkoutRef(activeRepo, name), `Checked out ${name}`);
      else if (id === 'push-tag') await runAction(pushTag(activeRepo, name), `Pushed tag ${name}`);
      else if (id === 'delete-tag') {
        const ok = await confirm(tp('Delete tag {name}?', { name }));
        if (ok) await runAction(deleteTag(activeRepo, name), `Deleted tag ${name}`);
      } else if (id === 'delete-remote-tag') {
        const ok = await confirm(
          tp('Delete remote tag {name}?', { name }),
          t('This affects the shared remote. The local tag is kept.'),
        );
        if (ok) await runAction(deleteRemoteTag(activeRepo, name), `Deleted remote tag ${name}`);
      }
    } else if (kind === 'stash') {
      const idx = menu.stashIndex ?? 0;
      if (id === 'view') {
        try {
          const res = await getStashShow(activeRepo, idx);
          setStashView({ index: idx, subject: name, diff: res.diff });
        } catch (err) {
          toast(errorMessage(err), 'error');
        }
      } else if (id === 'apply') await runAction(stashApply(activeRepo, idx, false), 'Stash applied');
      else if (id === 'pop') await runAction(stashApply(activeRepo, idx, true), 'Stash popped');
      else if (id === 'drop') {
        const ok = await confirm(t('Drop this stash?'));
        if (ok) {
          await runAction(stashDrop(activeRepo, idx), 'Stash dropped');
          loadStash();
        }
      }
    }
  };

  const toggle = (key: keyof typeof openGroups) => {
    const next = { ...openGroups, [key]: !openGroups[key] };
    setOpenGroups(next);
    if (activeRepo) setPref(repoPref(activeRepo, 'refGroups'), next);
  };

  return (
    <aside className={`sidebar${sidebarCollapsed ? ' collapsed' : ''}`} style={sidebarStyle}>
      <button type="button" className="col-resize" {...sidebarSeparator} />
      {/* Drag handle lives on the non-scrolling outer layer; scrolling happens
          inside .sidebar-scroll. A handle inside the scroll container travels
          with the content and drifts away once the list scrolls. */}
      <div className="sidebar-scroll">
      <MergeBanners
        rebaseInProgress={rebaseInProgress}
        revertInProgress={revertInProgress}
        mergeInProgress={mergeInProgress}
        unmergedCount={unmergedCount}
        onResolve={() => setResolveOpen(true)}
        onContinueRebase={() => runAction(continueRebase(activeRepo!), 'Rebase continued')}
        onAbortRebase={() => runAction(abortRebase(activeRepo!), 'Rebase aborted')}
        onContinueRevert={() => runAction(continueRevert(activeRepo!), 'Revert continued')}
        onAbortRevert={() => runAction(abortRevert(activeRepo!), 'Revert aborted')}
        onAbortMerge={() => runAction(abortMerge(activeRepo!), 'Merge aborted')}
      />
      <div className="sidebar-filter">
        <IconSearch width={13} height={13} />
        <input
          type="text"
          placeholder={t("Filter refs…")}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
      </div>
      <GroupHead
        label={t("Local branches")}
        count={groups.local.length}
        open={openGroups.local}
        onToggle={() => toggle('local')}
        action={(
          <>
            <Dropdown
              className="branch-sort"
              value={branchSort}
              onChange={(v) => changeSort(v as BranchSort)}
              options={[
                { value: 'default', label: t('Default') },
                { value: 'name', label: t('Name') },
                { value: 'recent', label: t('Recent') },
              ]}
            />
            <button type="button" className="icon-btn" style={{ width: 24, height: 24 }} aria-label={t("New branch")} onClick={() => setShowNew(true)}>
              <IconPlus width={15} height={15} />
            </button>
          </>
        )}
      />
      {openGroups.local && orderedLocal.map((r: Ref) => (
        <Row
          key={r.name}
          icon={<IconBranch width={15} height={15} />}
          name={r.shortName}
          current={r.shortName === currentBranch}
          badge={
            <>
              {pinned.includes(r.shortName) && (
                <span className="pin-badge" aria-label={t("Pinned")}><IconPin width={12} height={12} /></span>
              )}
              {(r.ahead > 0 || r.behind > 0 || r.gone) && (
                <span className="track-badge">
                  {r.gone && <span className="track-gone">gone</span>}
                  {r.ahead > 0 && <span className="track-ahead">↑{r.ahead}</span>}
                  {r.behind > 0 && <span className="track-behind">↓{r.behind}</span>}
                </span>
              )}
            </>
          }
          onSelect={() => {
            // GitKraken convention: single click only locates the branch tip
            // in the graph; switching happens on double-click with confirm.
            window.dispatchEvent(new CustomEvent('git2:reveal-commit', { detail: r.hash }));
          }}
          onOpen={async () => {
            if (r.shortName === currentBranch) return;
            if ((status?.files.length ?? 0) > 0) {
              const ok = await confirm(
                tp('Switch to branch {name}?', { name: r.shortName }),
                t('You have uncommitted changes; switching carries them over or is blocked when they conflict.'),
              );
              if (!ok) return;
            }
            await runAction(checkoutRef(activeRepo!, r.shortName), `Checked out ${r.shortName}`);
          }}
          onMenu={(e) => openMenu(e, 'local', r.shortName)}
        />
      ))}

      <GroupHead
        label={t("Remote branches")}
        count={groups.remote.length}
        open={openGroups.remote}
        onToggle={() => toggle('remote')}
      />
      {openGroups.remote && groups.remote.map((r: Ref) => (
        <Row
          key={r.name}
          icon={<IconBranch width={15} height={15} />}
          name={r.shortName}
          onSelect={() => {
            window.dispatchEvent(new CustomEvent('git2:reveal-commit', { detail: r.hash }));
          }}
          onOpen={async () => {
            if ((status?.files.length ?? 0) > 0) {
              const ok = await confirm(
                tp('Switch to branch {name}?', { name: r.shortName }),
                t('You have uncommitted changes; switching carries them over or is blocked when they conflict.'),
              );
              if (!ok) return;
            }
            await runAction(checkoutRef(activeRepo!, r.shortName), `Checked out ${r.shortName}`);
          }}
          onMenu={(e) => openMenu(e, 'remote', r.shortName)}
        />
      ))}

      {activeRepo && (
        <GroupHead
          label={t("Worktrees")}
          count={visibleWorktrees.length}
          open={openGroups.worktrees !== false}
          onToggle={() => toggle('worktrees')}
          action={(
            <button
              type="button"
              className="text-link ref-group-action"
              onClick={(e) => { e.stopPropagation(); setShowWorktrees(true); }}
            >
              {t('Manage')}
            </button>
          )}
        />
      )}
      {activeRepo && visibleWorktrees.length === 0 && openGroups.worktrees !== false && (
        <div className="ref-empty">{t('No linked worktrees')}</div>
      )}
      {visibleWorktrees.length > 0 && openGroups.worktrees !== false && visibleWorktrees.map((w) => (
        <Row
          key={w.path}
          icon={w.isMain
            ? <IconHome width={15} height={15} />
            : <IconFolder width={15} height={15} />}
          name={worktreeName(w)}
          current={w.current}
          title={w.path}
          badge={worktreeBadge(w) ? (
            <span className="worktree-badge">
              {worktreeBadge(w)}
            </span>
          ) : undefined}
          onOpen={() => copyWorktreePath(w)}
        />
      ))}

      <GroupHead
        label={t("Tags")}
        count={groups.tags.length}
        open={openGroups.tag}
        onToggle={() => toggle('tag')}
      />
      {openGroups.tag && groups.tags.map((r: Ref) => (
        <Row
          key={r.name}
          icon={<IconTag width={15} height={15} />}
          name={r.shortName}
          onSelect={() => {
            window.dispatchEvent(new CustomEvent('git2:reveal-commit', { detail: r.hash }));
          }}
          onOpen={async () => {
            if ((status?.files.length ?? 0) > 0) {
              const ok = await confirm(
                tp('Switch to branch {name}?', { name: r.shortName }),
                t('You have uncommitted changes; switching carries them over or is blocked when they conflict.'),
              );
              if (!ok) return;
            }
            await runAction(checkoutRef(activeRepo!, r.shortName), `Checked out ${r.shortName}`);
          }}
          onMenu={(e) => openMenu(e, 'tag', r.shortName)}
        />
      ))}

      <GroupHead
        label={t("Stash")}
        count={visibleStash.length}
        open={openGroups.stash}
        onToggle={() => toggle('stash')}
      />
      {openGroups.stash && visibleStash.map((entry) => (
        <Row
          key={entry.selector}
          icon={<IconStash width={15} height={15} />}
          name={entry.subject}
          onOpen={() => runAction(stashApply(activeRepo!, entry.index, false), 'Stash applied')}
          onMenu={(e) => openMenu(e, 'stash', entry.subject, entry.index)}
        />
      ))}

      {submodules.length > 0 && (
        <GroupHead
          label={t("Submodules")}
          count={submodules.length}
          open={openGroups.submodules !== false}
          onToggle={() => setOpenGroups((prev) => ({ ...prev, submodules: prev.submodules === false }))}
        />
      )}
      {submodules.length > 0 && openGroups.submodules !== false && submodules.map((sm) => (
        <div key={sm.path} className="ref-row">
          <span className="ref-icon"><IconFile width={15} height={15} /></span>
          <span className="ref-name">{sm.path}</span>
          <span className="track-badge">
            <span style={{ color: submoduleColor(sm.state) }}>{submoduleLabel(sm.state)}</span>
          </span>
        </div>
      ))}
      </div>

      {showNew && activeRepo && (
        <NewBranchModal repo={activeRepo} onClose={() => setShowNew(false)} />
      )}
      {showWorktrees && activeRepo && (
        <WorktreeModal
          repo={activeRepo}
          worktrees={worktrees}
          onClose={() => setShowWorktrees(false)}
          onChanged={setWorktrees}
        />
      )}
      {mergeTarget && activeRepo && currentBranch && (
        <MergeModal
          sourceRef={mergeTarget}
          currentBranch={currentBranch}
          onClose={() => setMergeTarget(null)}
        />
      )}
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          title={menu.name}
          items={menuItems}
          onSelect={onMenuSelect}
          onClose={() => setMenu(null)}
        />
      )}
      {rename && (
        <RenameModal
          current={rename.value}
          onCancel={() => setRename(null)}
          onSubmit={(next) => {
            const old = rename.name;
            setRename(null);
            runAction(renameBranch(activeRepo!, old, next), `Renamed to ${next}`);
          }}
        />
      )}

      {stashView && (
        <StashViewModal view={stashView} onClose={() => setStashView(null)} />
      )}

      {tagView && (
        <TagViewModal tag={tagView} onClose={() => setTagView(null)} />
      )}

      {upstreamPicker && (
        <UpstreamPickerModal
          branch={upstreamPicker}
          remotes={groups.remote}
          onPick={(remoteShortName) => runAction(
            setBranchUpstream(activeRepo!, remoteShortName, upstreamPicker),
            `Upstream set to ${remoteShortName}`,
          ).then((res) => { if (res !== null) setUpstreamPicker(null); })}
          onClose={() => setUpstreamPicker(null)}
        />
      )}
      {resolveOpen && activeRepo && (
        <ResolveConflictsModal repo={activeRepo} onClose={() => setResolveOpen(false)} />
      )}
    </aside>
  );
}
