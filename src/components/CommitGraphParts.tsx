import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Ref } from '../types';
import { IconCopy, IconRevert, IconSearch, IconX } from './icons';
import { t, tp } from '../i18n';

export function edgePath(x0: number, y0: number, x1: number, y1: number): string {
  if (x0 === x1) return `M ${x0} ${y0} L ${x1} ${y1}`;
  const bend = Math.max(12, (y1 - y0) * 0.42);
  return `M ${x0} ${y0} C ${x0} ${y0 + bend}, ${x1} ${y1 - bend}, ${x1} ${y1}`;
}

type RefKind = 'branch' | 'remote' | 'tag';

function classify(ref: Ref): RefKind {
  if (ref.name.startsWith('refs/tags/')) return 'tag';
  if (ref.name.startsWith('refs/remotes/')) return 'remote';
  return 'branch';
}

const KIND_LABEL: Record<RefKind, string> = {
  branch: 'Local branch',
  remote: 'Remote branch',
  tag: 'Tag',
};

/** Chips shown inline before the rest collapse into a "+N" popover. */
const MAX_VISIBLE = 3;

export type RefBadgeSummary = {
  isHead: boolean;
  visible: Ref[];
  hidden: Ref[];
};

/**
 * Pick the badges for one commit row. Remote symbolic HEAD refs
 * (`refs/remotes/origin/HEAD`) duplicate the branch they point at and are
 * dropped. Priority: current branch, tags, other local branches, remotes.
 * HEAD is rendered separately and counts against the inline budget.
 */
export function summarizeRefBadges(
  refs: Ref[],
  hash: string,
  currentBranch: string | null | undefined,
): RefBadgeSummary {
  const matching = refs.filter((r) => r.hash === hash
    && !r.name.startsWith('refs/stash')
    && !(r.name.startsWith('refs/remotes/') && r.name.endsWith('/HEAD')));
  const headRef = refs.find((r) => r.name === `refs/heads/${currentBranch}`);
  const isHead = headRef?.hash === hash;

  const priority = (ref: Ref) => {
    if (currentBranch && ref.name === `refs/heads/${currentBranch}`) return 0;
    const kind = classify(ref);
    if (kind === 'tag') return 1;
    if (kind === 'branch') return 2;
    return 3;
  };
  const ordered = [...matching].sort((a, b) =>
    priority(a) - priority(b) || a.shortName.localeCompare(b.shortName));

  const inline = Math.max(0, MAX_VISIBLE - (isHead ? 1 : 0));
  return { isHead, visible: ordered.slice(0, inline), hidden: ordered.slice(inline) };
}

type PopoverPlacement = { left: number; top?: number; bottom?: number; up: boolean };

function measurePopover(el: HTMLElement | null): PopoverPlacement | null {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  const below = window.innerHeight - r.bottom - 8;
  const above = r.top - 8;
  const up = below < 180 && above > below;
  return {
    left: Math.min(r.left, Math.max(8, window.innerWidth - 300)),
    up,
    ...(up ? { bottom: window.innerHeight - r.top + 6 } : { top: r.bottom + 6 }),
  };
}

export function RefBadges({
  hash,
  refs,
  currentBranch,
}: {
  hash: string;
  refs: Ref[];
  currentBranch: string | null | undefined;
}) {
  const { isHead, visible, hidden } = useMemo(
    () => summarizeRefBadges(refs, hash, currentBranch),
    [refs, hash, currentBranch],
  );

  const [open, setOpen] = useState(false);
  const [placement, setPlacement] = useState<PopoverPlacement | null>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<number | undefined>(undefined);

  const cancelClose = () => {
    if (closeTimer.current !== undefined) {
      window.clearTimeout(closeTimer.current);
      closeTimer.current = undefined;
    }
  };
  const scheduleClose = () => {
    cancelClose();
    closeTimer.current = window.setTimeout(() => setOpen(false), 140);
  };
  const show = () => {
    cancelClose();
    const next = measurePopover(moreRef.current);
    if (!next) return;
    setPlacement(next);
    setOpen(true);
  };

  // Outside click / Escape close the popover; it is portaled, so the button
  // check alone is not enough.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!moreRef.current?.contains(target) && !popRef.current?.contains(target)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  useEffect(() => () => cancelClose(), []);

  return (
    <span className="ref-badges">
      {isHead && <span className="ref-badge head" title={t('Current checkout')}>{t("HEAD")}</span>}
      {visible.map((ref) => {
        const kind = classify(ref);
        return (
          <span key={ref.name} className={`ref-badge ${kind}`} title={`${ref.shortName} · ${t(KIND_LABEL[kind])}`}>
            {ref.shortName}
          </span>
        );
      })}
      {hidden.length > 0 && (
        <>
          <button
            ref={moreRef}
            type="button"
            className="ref-badge ref-more"
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-label={tp('Show {count} more refs', { count: hidden.length })}
            onMouseEnter={show}
            onMouseLeave={scheduleClose}
            onFocus={show}
            onBlur={(e) => {
              if (!popRef.current?.contains(e.relatedTarget as Node)) scheduleClose();
            }}
            onClick={() => (open ? setOpen(false) : show())}
          >
            +{hidden.length}
          </button>
          {open && placement && createPortal(
            <div
              ref={popRef}
              className="ref-popover"
              role="dialog"
              aria-label={tp('{count} more refs', { count: hidden.length })}
              style={{
                left: placement.left,
                top: placement.up ? 'auto' : placement.top,
                bottom: placement.up ? placement.bottom : 'auto',
              }}
              onMouseEnter={cancelClose}
              onMouseLeave={scheduleClose}
            >
              {hidden.map((ref) => {
                const kind = classify(ref);
                return (
                  <div key={ref.name} className="ref-pop-item">
                    <span className={`ref-badge ${kind}`}>{ref.shortName}</span>
                    <span className="ref-pop-kind">{t(KIND_LABEL[kind])}</span>
                  </div>
                );
              })}
            </div>,
            document.body,
          )}
        </>
      )}
    </span>
  );
}

export function GraphToolbar({
  search,
  onSearch,
  shownCount,
  totalCount,
  pathDraft,
  onPathDraft,
  onPathApply,
  filterCount,
  onOpenFilter,
  logScope,
  onScopeChange,
}: {
  search: string;
  onSearch: (value: string) => void;
  shownCount: number;
  totalCount: number;
  pathDraft: string;
  onPathDraft: (value: string) => void;
  onPathApply: (path: string) => void;
  filterCount: number;
  onOpenFilter: () => void;
  logScope: 'all' | 'current';
  onScopeChange: (scope: 'all' | 'current') => void;
}) {
  return (
    <div className="graph-toolbar">
      <div className="graph-search">
        <IconSearch width={14} height={14} />
        <input
          value={search}
          placeholder={t("Filter commits by message, author or hash…")}
          onChange={(e) => onSearch(e.target.value)}
        />
        {search && (
          <button type="button" className="icon-btn" style={{ width: 22, height: 22 }} aria-label={t("Clear commit filter")} onClick={() => onSearch('')}>
            <IconX width={12} height={12} />
          </button>
        )}
      </div>
      <span className="graph-search-count">
        {tp("Showing {shown} of {total}", { shown: shownCount, total: totalCount })}
      </span>
      <div className="graph-path-filter">
        <input
          value={pathDraft}
          placeholder={t("Filter by path…")}
          onChange={(e) => onPathDraft(e.target.value)}
          onBlur={() => onPathApply(pathDraft.trim())}
          onKeyDown={(e) => {
            if (e.key === 'Enter') onPathApply(pathDraft.trim());
          }}
        />
        {pathDraft && (
          <button
            type="button"
            className="icon-btn"
            style={{ width: 22, height: 22 }}
            aria-label={t("Clear path filter")}
            onClick={() => {
              onPathDraft('');
              onPathApply('');
            }}
          >
            <IconX width={12} height={12} />
          </button>
        )}
      </div>
      <button
        type="button"
        className={`graph-filter-btn${filterCount ? ' active' : ''}`}
        onClick={onOpenFilter}
      >
        {t("Filters")}{filterCount ? ` (${filterCount})` : ''}
      </button>
      <span className="scope-toggle" role="group" aria-label={t("History scope")}>
        <button
          type="button"
          className={logScope === 'all' ? 'active' : ''}
          onClick={() => onScopeChange('all')}
        >
          {t("All branches")}
        </button>
        <button
          type="button"
          className={logScope === 'current' ? 'active' : ''}
          onClick={() => onScopeChange('current')}
        >
          {t("Current branch")}
        </button>
      </span>
    </div>
  );
}

export function BatchBar({
  count,
  onRevert,
  onCopy,
  onClear,
}: {
  count: number;
  onRevert: () => void;
  onCopy: () => void;
  onClear: () => void;
}) {
  return (
    <div className="batch-bar" role="group" aria-label={t("Batch actions for selected commits")}>
      <span className="batch-count">{t(`${count} selected`)}</span>
      <button
        type="button"
        className="btn btn-primary"
        disabled={count < 2}
        onClick={onRevert}
      >
        <IconRevert width={14} height={14} /> {t("Revert")}
      </button>
      <button type="button" className="btn" onClick={onCopy}>
        <IconCopy width={14} height={14} /> {t("Copy SHAs")}
      </button>
      <button
        type="button"
        className="icon-btn"
        aria-label={t("Clear selection")}
        onClick={onClear}
      >
        <IconX width={14} height={14} />
      </button>
    </div>
  );
}
