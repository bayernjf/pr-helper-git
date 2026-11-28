import { useState, type MouseEvent, type ReactNode } from 'react';
import { useEscape } from '../hooks/use-escape';
import { IconChevronDown, IconChevronRight, IconMore, IconX } from './icons';
import type { TagDetail } from '../api';
import type { Ref } from '../types';
import { t, tp } from '../i18n';

export function GroupHead({
  label,
  count,
  open,
  onToggle,
  action,
}: {
  label: string;
  count: number;
  open: boolean;
  onToggle: () => void;
  action?: ReactNode;
}) {
  return (
    <div className="ref-group-head" style={{ paddingRight: 10 }}>
      <button type="button" className="ref-group-head" style={{ padding: 0, flex: 1 }} onClick={onToggle}>
        <span className="chev">{open ? <IconChevronDown width={13} height={13} /> : <IconChevronRight width={13} height={13} />}</span>
        <span className="gh-label">{label}</span>
      </button>
      {action}
      {/* Count is the LAST flex item so it always lands on the group-head
          right edge — groups with an action cluster (sort/add) keep the same
          count column as the ones without. Clicking it toggles too. */}
      <span className="count" onClick={onToggle}>{count}</span>
    </div>
  );
}

export function Row({
  icon,
  name,
  current,
  badge,
  title,
  onOpen,
  onSelect,
  onMenu,
}: {
  icon: ReactNode;
  name: string;
  current?: boolean;
  badge?: ReactNode;
  title?: string;
  onOpen: () => void;
  /** Single click. When present, onOpen moves to double-click (destructive or
      heavy actions like checkout); rows without it keep click=onOpen. */
  onSelect?: () => void;
  onMenu?: (e: MouseEvent) => void;
}) {
  const activate = onSelect ?? onOpen;
  return (
    <div
      className={`ref-row${current ? ' current' : ''}`}
      role="button"
      tabIndex={0}
      aria-current={current || undefined}
      title={title}
      onClick={activate}
      onDoubleClick={onSelect ? onOpen : undefined}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          activate();
        }
      }}
    >
      <span className="ref-icon">{icon}</span>
      <span className="ref-name">{name}</span>
      {badge}
      {onMenu ? (
        <button
          type="button"
          className="row-more"
          aria-label={`Actions for ${name}`}
          onClick={(e) => {
            e.stopPropagation();
            onMenu(e);
          }}
        >
          <IconMore width={15} height={15} />
        </button>
      ) : null}
    </div>
  );
}

export function RenameModal({
  current,
  onCancel,
  onSubmit,
}: {
  current: string;
  onCancel: () => void;
  onSubmit: (next: string) => void;
}) {
  const [value, setValue] = useState(current);
  useEscape(onCancel);
  return (
    <div className="modal-backdrop" onClick={onCancel}>
      <form
        className="modal"
        style={{ width: 420 }}
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          if (value.trim()) onSubmit(value.trim());
        }}
      >
        <div className="modal-header"><h2>{t("Rename branch")}</h2></div>
        <div className="modal-body">
          <div className="form-group">
            <label>{t("New name")}</label>
            <input autoFocus value={value} onChange={(e) => setValue(e.target.value)} />
          </div>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn" onClick={onCancel}>{t("Cancel")}</button>
          <button type="submit" className="btn btn-primary" disabled={!value.trim() || value === current}>
            Rename
          </button>
        </div>
      </form>
    </div>
  );
}

/** git submodule status prefix letters, mapped to display copy. */
export function submoduleLabel(state: string): string {
  switch (state) {
    case ' ': return t('Up to date');
    case '-': return t('Not initialized');
    case '+': return t('Modified');
    case 'U': return t('Conflicted');
    default: return t('Unknown');
  }
}

export function submoduleColor(state: string): string {
  if (state === ' ') return 'var(--green)';
  if (state === '-') return 'var(--text-dim)';
  if (state === '+') return 'var(--amber-strong)';
  return 'var(--red)';
}

export function MergeBanners({
  rebaseInProgress,
  revertInProgress,
  mergeInProgress,
  unmergedCount,
  onResolve,
  onContinueRebase,
  onAbortRebase,
  onContinueRevert,
  onAbortRevert,
  onAbortMerge,
}: {
  rebaseInProgress: boolean;
  revertInProgress: boolean;
  mergeInProgress: boolean;
  unmergedCount: number;
  onResolve: () => void;
  onContinueRebase: () => void;
  onAbortRebase: () => void;
  onContinueRevert: () => void;
  onAbortRevert: () => void;
  onAbortMerge: () => void;
}) {
  return (
    <>
      {rebaseInProgress && (
        <div className="merge-banner rebase-banner">
          <span className="merge-banner-msg">{t("Rebase in progress — resolve conflicts, then continue or abort")}</span>
          <div className="banner-actions">
            {unmergedCount > 0 && (
              <button type="button" className="btn" onClick={onResolve}>
                {t('Resolve conflicts')} ({unmergedCount})
              </button>
            )}
            <button type="button" className="btn btn-primary" onClick={onContinueRebase}>
              {t('Continue rebase')}
            </button>
            <button type="button" className="btn btn-danger" onClick={onAbortRebase}>
              {t('Abort rebase')}
            </button>
          </div>
        </div>
      )}
      {revertInProgress && (
        <div className="merge-banner revert-banner">
          <span className="merge-banner-msg">
            {t('Revert in progress')}{unmergedCount ? ` — ${unmergedCount} conflicting file${unmergedCount === 1 ? '' : 's'} to resolve` : ''}
          </span>
          <div className="banner-actions">
            {unmergedCount > 0 && (
              <button type="button" className="btn" onClick={onResolve}>
                {t('Resolve conflicts')} ({unmergedCount})
              </button>
            )}
            <button type="button" className="btn btn-primary" onClick={onContinueRevert}>
              {t('Continue revert')}
            </button>
            <button type="button" className="btn btn-danger" onClick={onAbortRevert}>
              {t('Abort revert')}
            </button>
          </div>
        </div>
      )}
      {mergeInProgress && (
        <div className="merge-banner">
          <span className="merge-banner-msg">{t("Merge in progress — resolve conflicts or abort")}</span>
          <div className="banner-actions">
            {unmergedCount > 0 && (
              <button type="button" className="btn" onClick={onResolve}>
                {t('Resolve conflicts')} ({unmergedCount})
              </button>
            )}
            <button type="button" className="btn btn-danger" onClick={onAbortMerge}>
              {t('Abort merge')}
            </button>
          </div>
        </div>
      )}
    </>
  );
}

export function StashViewModal({
  view,
  onClose,
}: {
  view: { index: number; subject: string; diff: string };
  onClose: () => void;
}) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal"
        style={{ width: '86vw', height: '82vh', display: 'flex', flexDirection: 'column' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h2>stash@{view.index} — {view.subject}</h2>
          <button type="button" className="icon-btn" aria-label={t("Close stash")} onClick={onClose}>
            <IconX />
          </button>
        </div>
        <pre className="diff stash-diff" style={{ flex: 1, minHeight: 0, overflow: 'auto', margin: 0 }}>
          {view.diff.split('\n').map((line, i) => (
            <div
              key={i}
              className={`patch-line${
                line.startsWith('+++') || line.startsWith('---') ? ' patch-meta'
                  : line.startsWith('+') ? ' patch-add'
                    : line.startsWith('-') ? ' patch-del'
                      : line.startsWith('@@') ? ' patch-hunk' : ''
              }`}
            >
              {line || ' '}
            </div>
          ))}
        </pre>
      </div>
    </div>
  );
}

export function TagViewModal({ tag, onClose }: { tag: TagDetail; onClose: () => void }) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" style={{ width: 480 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>{tag.tag}</h2>
          <button type="button" className="icon-btn" aria-label={t("Close tag")} onClick={onClose}>
            <IconX />
          </button>
        </div>
        <div className="modal-body">
          <div className="tag-detail-grid">
            <span className="detail-label">{t("Tagger")}</span>
            <span className="detail-value">{tag.tagger}</span>
            <span className="detail-label">{t("Email")}</span>
            <span className="detail-value muted">{tag.taggerEmail}</span>
            <span className="detail-label">{t("Date")}</span>
            <span className="detail-value muted">
              {new Date(tag.time * 1000).toLocaleString()}
            </span>
            <span className="detail-label">{t("Target")}</span>
            <span className="detail-value mono-small">{tag.object}</span>
          </div>
          <div className="tag-message">
            <div className="detail-label" style={{ marginBottom: 6 }}>{t("Message")}</div>
            <div className="tag-subject">{tag.subject}</div>
            {tag.body && <div className="tag-body muted">{tag.body}</div>}
          </div>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

export function UpstreamPickerModal({
  branch,
  remotes,
  onPick,
  onClose,
}: {
  branch: string;
  remotes: Ref[];
  onPick: (remoteShortName: string) => void;
  onClose: () => void;
}) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" style={{ width: 420 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>{tp('Set upstream for {name}', { name: branch })}</h2>
          <button type="button" className="icon-btn" aria-label={t("Close upstream picker")} onClick={onClose}>
            <IconX />
          </button>
        </div>
        <div className="modal-body">
          {remotes.length === 0 ? (
            <div className="list-empty">{t("No remote tracking branches available.")}</div>
          ) : (
            <div className="pr-detail-list">
              {remotes.map((r) => (
                <button
                  key={r.name}
                  type="button"
                  className="pr-detail-item"
                  style={{ width: '100%', textAlign: 'left' }}
                  onClick={() => onPick(r.shortName)}
                >
                  {r.shortName}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
