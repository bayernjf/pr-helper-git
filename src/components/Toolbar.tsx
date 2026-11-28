import { useEffect, useRef, useState } from 'react';
import {
  fetchRepo,
  pullRepo,
  pushRepo,
  type ForcePushMode,
} from '../api';
import { useActiveBrief, useActiveRepo, usePreferences, useRepoRegistry, useRunAction, useBusy } from '../app-state/hooks';
import { syncChromeRects } from '../lib/desktop-bridge';
import AddRepoModal from './AddRepoModal';
import AuditModal from './AuditModal';
import { Dropdown } from './Dropdown';
import CommitSearchModal from './CommitSearchModal';
import CompareModal from './CompareModal';
import ConfigModal from './ConfigModal';
import GrepModal from './GrepModal';
import GlobalGrepModal from './GlobalGrepModal';
import BisectModal from './BisectModal';
import ReflogModal from './ReflogModal';
import RemoteModal from './RemoteModal';
import RepositoriesModal from './RepositoriesModal';

declare global {
  interface Window {
    // The desktop shell may open a folder before React has attached its
    // listener; this one-shot handoff survives that tiny startup window.
    __prHelperGitPendingOpenPath?: string;
  }
}
import SettingsModal from './SettingsModal';
import ShortcutsHelp from './ShortcutsHelp';
import StashModal from './StashModal';
import TeamModal from './TeamModal';
import { ContextMenu, type MenuItem } from './context-menu';

type DropKind = 'pull' | 'push' | 'more';
import { useConfirm } from './ui';
import { t, tp } from '../i18n';
import {
  IconAudit,
  IconChevronDown,
  IconClock,
  IconDownload,
  IconGear,
  IconGlobe,
  IconKeyboard,
  IconList,
  IconMonitor,
  IconMoon,
  IconPanel,
  IconPanelBottom,
  IconPanelRight,
  IconMore,
  IconPlus,
  IconRefresh,
  IconRocket,
  IconSearch,
  IconServer,
  IconSliders,
  IconSplit,
  IconStash,
  IconSun,
  IconUpload,
  IconUser,
} from './icons';

export function pushMenuItems(hasUpstream: boolean): MenuItem[] {
  return [
    { id: 'push-normal', label: t('Push') },
    ...(hasUpstream ? [] : [{ id: 'push-upstream', label: t('Push and set upstream') }]),
    { id: 'push-lease', label: t('Force push (--force-with-lease)') },
    { id: 'push-force', label: t('Force push (--force)'), danger: true },
  ];
}

export default function Toolbar() {
  const { activeRepo, selectRepo } = useActiveRepo();
  const { repos } = useRepoRegistry();
  const activeBrief = useActiveBrief();
  const {
    view, theme, setView, toggleTheme,
    sidebarCollapsed, setSidebarCollapsed,
    detailCollapsed, setDetailCollapsed,
    workPanelCollapsed, setWorkPanelCollapsed,
  } = usePreferences();
  const busy = useBusy();
  const { runAction } = useRunAction();
  const [showAdd, setShowAdd] = useState(false);
  const [addRepoPath, setAddRepoPath] = useState('');
  const [showRepositories, setShowRepositories] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showRemotes, setShowRemotes] = useState(false);
  const [showConfig, setShowConfig] = useState(false);
  const [showStash, setShowStash] = useState(false);
  const [showReflog, setShowReflog] = useState(false);
  const [showBisect, setShowBisect] = useState(false);
  const [showCompare, setShowCompare] = useState(false);
  const [showGrep, setShowGrep] = useState(false);
  const [showCommitSearch, setShowCommitSearch] = useState(false);
  const [showGlobalGrep, setShowGlobalGrep] = useState(false);
  const [showAudit, setShowAudit] = useState(false);
  const [showTeam, setShowTeam] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [dropMenu, setDropMenu] = useState<{ x: number; y: number; kind: DropKind } | null>(null);
  const confirm = useConfirm();

  // The whole toolbar row is the desktop shell's window drag/zoom strip (the
  // traffic lights share it). Every interactive control reports its frame so
  // the shell keeps those clicks interactive while the rest of the row drags;
  // menus portaled below the strip are plain web content. Re-reported on any
  // child change (git ops appear per view, repo names resize the trigger).
  useEffect(() => {
    const toolbar = document.querySelector('.toolbar');
    if (!toolbar) return;
    const report = () => {
      const rects: number[][] = [];
      toolbar.querySelectorAll('button, [role="tab"], .dropdown-trigger').forEach((el) => {
        const r = (el as HTMLElement).getBoundingClientRect();
        rects.push([r.left, r.top, r.width, r.height]);
      });
      syncChromeRects(rects);
    };
    report();
    const mo = new MutationObserver(report);
    mo.observe(toolbar, { childList: true, subtree: true, attributeFilter: ['class'] });
    const ro = new ResizeObserver(report);
    ro.observe(toolbar);
    window.addEventListener('resize', report);
    return () => {
      mo.disconnect();
      ro.disconnect();
      window.removeEventListener('resize', report);
      syncChromeRects([]);
    };
  }, [view]);

  // The command palette opens these dialogs via lightweight custom events.
  useEffect(() => {
    const openAdd = (event?: Event) => {
      const detail = event instanceof CustomEvent
        ? (event.detail as { path?: string } | undefined)
        : undefined;
      window.__prHelperGitPendingOpenPath = undefined;
      setAddRepoPath(detail?.path ?? '');
      setShowAdd(true);
    };
    const openRepositories = () => setShowRepositories(true);
    const openSettings = () => setShowSettings(true);
    const openRemotes = () => setShowRemotes(true);
    const openReflog = () => setShowReflog(true);
    const openBisect = () => setShowBisect(true);
    const openStash = () => setShowStash(true);
    const openCompare = () => setShowCompare(true);
    const openGrep = () => setShowGrep(true);
    const openCommitSearch = () => setShowCommitSearch(true);
    const openAudit = () => setShowAudit(true);
    const openShortcuts = () => setShowShortcuts(true);
    const openConfig = () => setShowConfig(true);
    const openTeam = () => setShowTeam(true);
    const openGlobalGrep = () => setShowGlobalGrep(true);
    window.addEventListener('git2:add-repo', openAdd);
    window.addEventListener('git2:repositories', openRepositories);
    window.addEventListener('git2:settings', openSettings);
    window.addEventListener('git2:remotes', openRemotes);
    window.addEventListener('git2:reflog', openReflog);
    window.addEventListener('git2:bisect', openBisect);
    window.addEventListener('git2:stash', openStash);
    window.addEventListener('git2:compare', openCompare);
    window.addEventListener('git2:grep', openGrep);
    window.addEventListener('git2:search-commits', openCommitSearch);
    window.addEventListener('git2:audit', openAudit);
    window.addEventListener('git2:shortcuts', openShortcuts);
    window.addEventListener('git2:config', openConfig);
    window.addEventListener('git2:team', openTeam);
    window.addEventListener('git2:global-grep', openGlobalGrep);

    // A desktop folder pick can land before this effect runs. Consume it once
    // after listeners are attached; later picks use the custom event.
    const pendingOpenPath = window.__prHelperGitPendingOpenPath;
    if (pendingOpenPath) {
      window.__prHelperGitPendingOpenPath = undefined;
      setAddRepoPath(pendingOpenPath);
      setShowAdd(true);
    }

    return () => {
      window.removeEventListener('git2:add-repo', openAdd);
      window.removeEventListener('git2:repositories', openRepositories);
      window.removeEventListener('git2:settings', openSettings);
      window.removeEventListener('git2:remotes', openRemotes);
      window.removeEventListener('git2:reflog', openReflog);
      window.removeEventListener('git2:bisect', openBisect);
      window.removeEventListener('git2:stash', openStash);
      window.removeEventListener('git2:compare', openCompare);
      window.removeEventListener('git2:grep', openGrep);
      window.removeEventListener('git2:search-commits', openCommitSearch);
      window.removeEventListener('git2:audit', openAudit);
      window.removeEventListener('git2:shortcuts', openShortcuts);
      window.removeEventListener('git2:config', openConfig);
      window.removeEventListener('git2:team', openTeam);
      window.removeEventListener('git2:global-grep', openGlobalGrep);
    };
  }, []);

  const branchLabel = activeBrief?.branch
    ? activeBrief.branch
    : activeRepo
      ? 'detached HEAD'
      : 'no repository';

  function menuItemsFor(kind: DropKind): MenuItem[] {
    switch (kind) {
      case 'pull':
        return [
          { id: 'pull-merge', label: t('Pull (merge)') },
          { id: 'pull-rebase', label: t('Pull with rebase') },
        ];
      case 'push':
        return pushMenuItems(activeBrief ? Boolean(activeBrief.upstream) : true);
      case 'more':
        return [
          { id: 'grep', label: t('Search repository contents (git grep)'), icon: <IconSearch width={13} height={13} /> },
          { id: 'commit-search', label: t('Search commits in all branches'), icon: <IconClock width={13} height={13} /> },
          { id: 'global-grep', label: t('Search across all repositories'), icon: <IconGlobe width={13} height={13} /> },
          { id: 'compare', label: t('Compare two references'), icon: <IconSplit width={13} height={13} /> },
          { id: 'reflog', label: t('View reference log (reflog)'), icon: <IconClock width={13} height={13} /> },
          { id: 'remotes', label: t('Manage remotes'), icon: <IconServer width={13} height={13} /> },
          { id: 'config', label: t('Repository settings (git config)'), icon: <IconSliders width={13} height={13} /> },
          { id: 'audit', label: t('View audit log'), icon: <IconAudit width={13} height={13} /> },
          { id: 'team', label: t('Team members and configuration'), icon: <IconUser width={13} height={13} /> },
          { id: 'shortcuts', label: t('Keyboard shortcuts (press ?)'), icon: <IconKeyboard width={13} height={13} /> },
        ];
    }
  }

  const menuItems: MenuItem[] = dropMenu ? menuItemsFor(dropMenu.kind) : [];

  async function onMenuSelect(id: string) {
    setDropMenu(null);
    // Repo-independent surfaces open regardless of the active repository.
    if (id === 'team') { setShowTeam(true); return; }
    if (id === 'shortcuts') { setShowShortcuts(true); return; }
    if (!activeRepo) return;
    if (id === 'grep') { setShowGrep(true); return; }
    if (id === 'commit-search') { setShowCommitSearch(true); return; }
    if (id === 'global-grep') { setShowGlobalGrep(true); return; }
    if (id === 'compare') { setShowCompare(true); return; }
    if (id === 'reflog') { setShowReflog(true); return; }
    if (id === 'remotes') { setShowRemotes(true); return; }
    if (id === 'config') { setShowConfig(true); return; }
    if (id === 'audit') { setShowAudit(true); return; }
    if (id === 'pull-merge') await runAction(pullRepo(activeRepo, false), 'Pulled');
    else if (id === 'pull-rebase') await runAction(pullRepo(activeRepo, true), 'Pulled with rebase');
    else if (id === 'push-normal') await runAction(pushRepo(activeRepo), 'Pushed');
    else if (id === 'push-upstream') await runAction(pushRepo(activeRepo, true), 'Pushed and set upstream');
    else if (id === 'push-lease' || id === 'push-force') {
      const mode: ForcePushMode = id === 'push-lease' ? 'force-with-lease' : 'force';
      const ok = await confirm({
        title: tp('Force push ({mode})?', { mode }),
        impact: mode === 'force'
          ? t('The remote branch will be moved to your local HEAD. Commits that existed only on the remote can become unreachable.')
          : t('The remote branch will move to your local HEAD only if its current value still matches the last fetch.'),
        recovery: mode === 'force'
          ? t('Force push has no remote undo. Recover discarded commits from another clone, the local reflog, or a backup.')
          : t('If the lease check fails, nothing is pushed. Fetch, inspect the remote, and retry.'),
        confirmLabel: t('Force push'),
        danger: true,
      });
      if (ok) await runAction(pushRepo(activeRepo, false, mode, true), 'Force pushed');
    }
  }

  const suppressCaretClick = useRef(false);

  // One toggle contract for every menu caret: mousedown closes an open menu
  // (WebKit fires the portaled menu's onBlur with a null relatedTarget and
  // would close+reopen otherwise), the matching click is suppressed.
  const caretDown = (kind: DropKind) => () => {
    if (dropMenu?.kind === kind) {
      setDropMenu(null);
      suppressCaretClick.current = true;
    } else {
      suppressCaretClick.current = false;
    }
  };
  const caretClick = (event: React.MouseEvent, kind: DropKind) => {
    if (suppressCaretClick.current) {
      suppressCaretClick.current = false;
      return;
    }
    openMenu(event, kind);
  };

  function openMenu(event: React.MouseEvent, kind: DropKind) {
    // Toggle: the carets carry data-menu-trigger, so the open menu survived
    // this click's mousedown and a second click on the same caret closes it.
    if (dropMenu?.kind === kind) {
      setDropMenu(null);
      return;
    }
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    setDropMenu({ x: rect.left, y: rect.bottom + 4, kind });
  }

  return (
    <header className="toolbar">
      <div className="toolbar-left">
        {/* Repositories panel toggle + repo selector: moved here from the
            drag strip so they align with the module nav row (owner request
            2026-11-28). The strip above is now a pure drag surface. */}
        <button
          type="button"
          className="icon-btn repo-panel-btn"
          aria-label={t('Open repositories panel')}
          title={t('Open repositories panel')}
          onClick={() => window.dispatchEvent(new CustomEvent('git2:repositories'))}
        >
          <IconList width={15} height={15} />
        </button>
        <Dropdown
          className="repo-select"
          value={activeRepo || ''}
          onChange={(v) => {
            if (v === '__add__') {
              window.dispatchEvent(new CustomEvent('git2:add-repo'));
            } else {
              selectRepo(v);
            }
          }}
          options={[
            ...(repos.length === 0 ? [{ value: '', label: t('No repository') }] : []),
            ...repos.map((r) => ({ value: r.path, label: r.name })),
            { value: '__add__', label: t('+ Add repository…') },
          ]}
        />
        {view === 'git' ? (
          <span className="layout-toggles">
            <button
              type="button"
              className="icon-btn"
              title={sidebarCollapsed ? t('Show sidebar (⌘B)') : t('Hide sidebar (⌘B)')}
              aria-label={sidebarCollapsed ? t('Show sidebar (⌘B)') : t('Hide sidebar (⌘B)')}
              aria-pressed={sidebarCollapsed}
              onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
            >
              <IconPanel width={15} height={15} />
            </button>
            <button
              type="button"
              className="icon-btn"
              title={workPanelCollapsed ? t('Show working tree') : t('Hide working tree')}
              aria-label={workPanelCollapsed ? t('Show working tree') : t('Hide working tree')}
              aria-pressed={workPanelCollapsed}
              onClick={() => setWorkPanelCollapsed(!workPanelCollapsed)}
            >
              <IconPanelBottom width={15} height={15} />
            </button>
            <button
              type="button"
              className="icon-btn"
              title={detailCollapsed ? t('Show commit detail') : t('Hide commit detail')}
              aria-label={detailCollapsed ? t('Show commit detail') : t('Hide commit detail')}
              aria-pressed={detailCollapsed}
              onClick={() => setDetailCollapsed(!detailCollapsed)}
            >
              <IconPanelRight width={15} height={15} />
            </button>
          </span>
        ) : null}
        <span className="branch-pill" title={activeRepo || ''}>
          <span className="dot" />
          {branchLabel}
          {activeBrief && (activeBrief.ahead > 0 || activeBrief.behind > 0) && (
            <span className="branch-ahead-behind">
              {activeBrief.ahead > 0 && <span className="ahead">↑{activeBrief.ahead} </span>}
              {activeBrief.behind > 0 && <span className="behind">↓{activeBrief.behind}</span>}
            </span>
          )}
        </span>
      </div>

      <div className="toolbar-center">
        <span className="segmented" role="tablist" aria-label={t('Workspace')}>
          <button
            type="button"
            role="tab"
            aria-selected={view === 'dashboard'}
            className={view === 'dashboard' ? 'active' : ''}
            onClick={() => setView('dashboard')}
          >
            {t('Dashboard')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === 'git'}
            className={view === 'git' ? 'active' : ''}
            onClick={() => setView('git')}
          >
            {t('Git')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === 'pr'}
            className={view === 'pr' ? 'active' : ''}
            onClick={() => setView('pr')}
          >
            {t('Pull Requests')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === 'ci'}
            className={view === 'ci' ? 'active' : ''}
            onClick={() => setView('ci')}
          >
            {t('CI Health')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === 'flows'}
            className={view === 'flows' ? 'active' : ''}
            onClick={() => setView('flows')}
          >
            {t('Flows')}
          </button>
        </span>
      </div>

      <div className="toolbar-right">
        {view === 'git' && (
        <span className="toolbar-actions">
          <button
            type="button"
            className="btn"
            disabled={!activeRepo || busy}
            title="git fetch --all"
            onClick={() => runAction(fetchRepo(activeRepo!), 'Fetched')}
          >
            <IconRefresh width={16} height={16} />
            <span className="btn-label">{t("Fetch")}</span>
          </button>
          <span className="btn-group">
            <button
              type="button"
              className="btn"
              disabled={!activeRepo || busy}
              aria-label={t("Pull")}
              onClick={() => runAction(pullRepo(activeRepo!), 'Pulled')}
            >
              <IconDownload width={16} height={16} />
              <span className="btn-label">{t("Pull")}</span>
            </button>
            <button
              type="button"
              className={`btn btn-caret${dropMenu?.kind === 'pull' ? ' open' : ''}`}
              disabled={!activeRepo || busy}
              aria-label={t("Pull options")}
              data-menu-trigger="pull"
              onMouseDown={caretDown('pull')}
              onClick={(e) => caretClick(e, 'pull')}
            >
              <IconChevronDown width={12} height={12} />
            </button>
          </span>
          <span className="btn-group">
            <button
              type="button"
              className="btn"
              disabled={!activeRepo || busy}
              aria-label={t("Push")}
              onClick={() => runAction(
                pushRepo(activeRepo!, Boolean(activeBrief && !activeBrief.upstream)),
                activeBrief && !activeBrief.upstream ? 'Pushed and set upstream' : 'Pushed',
              )}
            >
              <IconUpload width={16} height={16} />
              <span className="btn-label">{t("Push")}</span>
            </button>
            <button
              type="button"
              className={`btn btn-caret${dropMenu?.kind === 'push' ? ' open' : ''}`}
              disabled={!activeRepo || busy}
              aria-label={t("Push options")}
              data-menu-trigger="push"
              onMouseDown={caretDown('push')}
              onClick={(e) => caretClick(e, 'push')}
            >
              <IconChevronDown width={12} height={12} />
            </button>
          </span>
          <button
            type="button"
            className="btn"
            disabled={!activeRepo || busy}
            title={t("Stash working changes")}
            onClick={() => setShowStash(true)}
          >
            <IconStash width={16} height={16} />
            <span className="btn-label">{t("Stash")}</span>
          </button>
        </span>
        )}
        {view === 'flows' && (
        <span className="toolbar-actions">
          <button
            type="button"
            className="btn"
            onClick={() => window.dispatchEvent(new Event('git2:flows-audit'))}
          >
            <IconAudit width={16} height={16} />
            <span className="btn-label">{t("Audit log")}</span>
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => window.dispatchEvent(new Event('git2:flows-teams'))}
          >
            <IconUser width={16} height={16} />
            <span className="btn-label">{t("Teams")}</span>
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => window.dispatchEvent(new Event('git2:flows-preflight'))}
          >
            <IconRocket width={16} height={16} />
            <span className="btn-label">{t("Preflight all flows")}</span>
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => window.dispatchEvent(new Event('git2:flows-new'))}
          >
            <IconPlus width={16} height={16} />
            <span className="btn-label">{t("New flow")}</span>
          </button>
        </span>
        )}
        {view === 'flows' && <span className="toolbar-divider" />}

        <span className="toolbar-icons">
          <button
            type="button"
            className="btn"
            data-menu-trigger="more"
            aria-label={t('More')}
            title={t('More')}
            onMouseDown={caretDown('more')}
            onClick={(e) => caretClick(e, 'more')}
          >
            <IconMore width={16} height={16} />
          </button>
          <button
            type="button"
            className="btn"
            title={t("Settings")}
            aria-label={t("Settings")}
            onClick={() => setShowSettings(true)}
          >
            <IconGear width={18} height={18} />
          </button>
          <button
            type="button"
            className="btn"
            title={theme === 'dark' ? t('Theme: dark (click for light)') : theme === 'light' ? t('Theme: light (click for system)') : t('Theme: system (click for dark)')}
            aria-label={theme === 'dark' ? t('Theme: dark (click for light)') : theme === 'light' ? t('Theme: light (click for system)') : t('Theme: system (click for dark)')}
            onClick={toggleTheme}
          >
            {theme === 'dark' ? <IconMoon width={18} height={18} /> : theme === 'light' ? <IconSun width={18} height={18} /> : <IconMonitor width={18} height={18} />}
          </button>
        </span>
      </div>

      {showAdd && (
        <AddRepoModal
          initialPath={addRepoPath}
          onClose={() => {
            setShowAdd(false);
            setAddRepoPath('');
          }}
        />
      )}
      {showRepositories && <RepositoriesModal onClose={() => setShowRepositories(false)} />}
      {showSettings && <SettingsModal onClose={() => setShowSettings(false)} />}
      {showRemotes && <RemoteModal onClose={() => setShowRemotes(false)} />}
      {showConfig && <ConfigModal onClose={() => setShowConfig(false)} />}
      {showStash && <StashModal onClose={() => setShowStash(false)} />}
      {showReflog && <ReflogModal onClose={() => setShowReflog(false)} />}
      {showBisect && <BisectModal onClose={() => setShowBisect(false)} />}
      {showCompare && <CompareModal onClose={() => setShowCompare(false)} />}
      {showGrep && <GrepModal onClose={() => setShowGrep(false)} />}
      {showCommitSearch && <CommitSearchModal onClose={() => setShowCommitSearch(false)} />}
      {showGlobalGrep && <GlobalGrepModal onClose={() => setShowGlobalGrep(false)} />}
      {showAudit && <AuditModal onClose={() => setShowAudit(false)} />}
      {showTeam && <TeamModal onClose={() => setShowTeam(false)} />}
      {showShortcuts && <ShortcutsHelp onClose={() => setShowShortcuts(false)} />}
      {dropMenu && (
        <ContextMenu
          x={dropMenu.x}
          y={dropMenu.y}
          items={menuItems}
          onSelect={onMenuSelect}
          onClose={() => setDropMenu(null)}
        />
      )}
    </header>
  );
}
