import { errorMessage, errorDetail } from '../lib/errors';
import { useEffect, useRef, useState } from 'react';
import { getCommitDiff, getCommitFiles, getCommitInfo, getCommitSignature, type CommitFile, type CommitSignature } from '../api';
import { useActiveRepo, usePreferences, useRepoHistory } from '../app-state/hooks';
import { useAppToast } from '../app-state/toast';
import { useEscape } from '../hooks/use-escape';
import { useResizable } from '../hooks/use-resizable';
import { formatFullDate, shortHash } from '../lib/format';
import type { Commit, DiffResult } from '../types';
import DiffView from './DiffView';
import FileViewer from './FileViewer';
import { IconCopy, IconEye, IconFile, IconX } from './icons';
import { t, tp } from '../i18n';

/** Human label for git's `%G?` signature status letter. */
function signatureLabel(signature: CommitSignature): string {
  const byStatus: Record<string, string> = {
    G: t("Verified"),
    B: t("Bad signature"),
    U: t("Unknown validity"),
    N: t("Not signed"),
    E: t("Cannot be checked"),
    X: t("Expired signature"),
    Y: t("Expired key"),
    R: t("Revoked key"),
  };
  const label = byStatus[signature.status] ?? t("Unknown signature status");
  return signature.signer ? `${label} · ${signature.signer}` : label;
}

function statusColor(status: string): string {
  if (status.startsWith('A')) return 'var(--green-strong)';
  if (status.startsWith('D')) return 'var(--red)';
  if (status.startsWith('R') || status.startsWith('C')) return 'var(--cyan-strong)';
  return 'var(--amber-strong)';
}

export default function CommitDetail() {
  const { activeRepo } = useActiveRepo();
  const { commits, selectedHash, selectCommit } = useRepoHistory();
  const { detailCollapsed } = usePreferences();
  const toast = useAppToast();
  // Whole-history search can select a commit outside the loaded log window;
  // fall back to an on-demand lookup so the detail pane is not blank.
  const [extraCommit, setExtraCommit] = useState<Commit | null>(null);
  const commit = commits.find((c) => c.hash === selectedHash)
    ?? (extraCommit?.hash === selectedHash ? extraCommit : null);

  useEffect(() => {
    if (!activeRepo || !selectedHash) return;
    if (commits.some((c) => c.hash === selectedHash)) return;
    let alive = true;
    getCommitInfo(activeRepo, selectedHash)
      .then((res) => { if (alive) setExtraCommit(res.commit); })
      .catch(() => { if (alive) setExtraCommit(null); });
    return () => { alive = false; };
  }, [activeRepo, selectedHash, commits]);

  const [files, setFiles] = useState<CommitFile[]>([]);
  const [signature, setSignature] = useState<CommitSignature | null>(null);
  const [patch, setPatch] = useState<DiffResult | null>(null);
  const [ignoreWs, setIgnoreWs] = useState(false);
  const patchFileRef = useRef<CommitFile | null>(null);
  const [viewer, setViewer] = useState<string | null>(null);
  const { widthStyle: detailStyle, separatorProps: detailSeparator } = useResizable({
    prefKey: 'detailWidth',
    initial: 320,
    min: 240,
    max: 560,
    edge: 'left',
    label: 'Resize commit detail panel',
  });

  useEscape(() => closePatch(), !!patch);

  function closePatch() {
    // Invalidate any patch request still in flight so it cannot reopen the
    // dialog after the user closed it.
    patchSeq.current += 1;
    setPatch(null);
  }

  async function copyHash() {
    if (!commit) return;
    try {
      await navigator.clipboard.writeText(commit.hash);
      toast(t("Commit hash copied"), 'success');
    } catch {
      toast(t("Unable to copy to clipboard"), 'error');
    }
  }

  // Depend on the selected hash rather than the commit object: a background
  // SSE refresh recreates the commit array (new object identities) but keeps
  // the same hash, so the open modal and file list must not be reset.
  const patchSeq = useRef(0);
  useEffect(() => {
    let cancelled = false;
    setFiles([]);
    setPatch(null);
    if (!selectedHash || !activeRepo) return;
    getCommitFiles(activeRepo, selectedHash)
      .then((res) => { if (!cancelled) setFiles(res.files); })
      .catch(() => { if (!cancelled) setFiles([]); });
    return () => { cancelled = true; };
  }, [selectedHash, activeRepo]);

  // Signature check for the selected commit. `%G?` needs no key material, so
  // unsigned repositories still render "Not signed" instead of failing.
  useEffect(() => {
    let cancelled = false;
    setSignature(null);
    if (!selectedHash || !activeRepo) return;
    getCommitSignature(activeRepo, selectedHash)
      .then((res) => { if (!cancelled) setSignature(res); })
      .catch(() => { if (!cancelled) setSignature(null); });
    return () => { cancelled = true; };
  }, [selectedHash, activeRepo]);

  async function openPatch(file: CommitFile, ws: boolean = ignoreWs) {
    if (!commit || !activeRepo) return;
    patchFileRef.current = file;
    setIgnoreWs(ws);
    // Ignore a stale response when the user clicks another file meanwhile.
    const seq = ++patchSeq.current;
    try {
      const result = await getCommitDiff(activeRepo, commit.hash, file.path, ws);
      if (seq === patchSeq.current) setPatch(result);
    } catch (err) {
      if (seq !== patchSeq.current) return;
      setPatch(null);
      toast(errorDetail(err) ? `${errorMessage(err)}: ${errorDetail(err)}` : errorMessage(err) || 'cannot load patch', 'error');
    }
  }

  function toggleIgnoreWs() {
    if (!patchFileRef.current) return;
    void openPatch(patchFileRef.current, !ignoreWs);
  }

  if (!commit || detailCollapsed) {
    // With no commit selected the graph owns the full width. The toolbar
    // toggle can also fold this inspector away while keeping the selection.
    return null;
  }

  return (
    <aside className="detail" style={detailStyle}>
      <button type="button" className="col-resize" {...detailSeparator} />
      {/* The resize handle lives on the non-scrolling outer layer; the commit
          body scrolls inside .detail-scroll, otherwise the handle drifts away
          with the content exactly like the sidebar did. */}
      <div className="detail-scroll">
      <h3>{commit.subject}</h3>

      <div className="detail-section">
        <span className="detail-label">{t("Commit")}</span>
        <div className="detail-value hash-row">
          <span className="hash-text">{commit.hash}</span>
          <button type="button" className="icon-btn" aria-label={t("Copy full hash")} onClick={copyHash}>
            <IconCopy width={14} height={14} />
          </button>
        </div>
      </div>

      <div className="detail-section">
        <span className="detail-label">{t("Author")}</span>
        <div className="detail-value muted">
          <span className="author-line">
            <span className="detail-avatar">{commit.authorName.slice(0, 1).toUpperCase()}</span>
            {commit.authorName}
          </span>
        </div>
      </div>

      <div className="detail-section">
        <span className="detail-label">{t("Date")}</span>
        <div className="detail-value muted">{formatFullDate(commit.date)}</div>
      </div>

      {signature && (
        <div className="detail-section">
          <span className="detail-label">{t("Signature")}</span>
          <div className={`detail-value signature-${signature.status === 'G' ? 'good' : signature.status === 'N' ? 'none' : 'bad'}`}>
            {signatureLabel(signature)}
          </div>
        </div>
      )}

      {commit.parents.length > 0 && (
        <div className="detail-section">
          <span className="detail-label">{t("Parents")}</span>
          {commit.parents.map((p) => (
            <button key={p} type="button" className="parent-link" onClick={() => selectCommit(p)}>
              {shortHash(p)}
            </button>
          ))}
        </div>
      )}

      {commit.body && (
        <div className="detail-section">
          <span className="detail-label">{t("Message body")}</span>
          <div className="detail-body">{commit.body}</div>
        </div>
      )}

      <div className="detail-section">
        <span className="detail-label">{tp("Changed files ({count})", { count: files.length })}</span>
        <div className="pr-detail-list">
          {files.map((f) => (
            <button
              key={f.path}
              type="button"
              className="pr-detail-item"
              style={{ width: '100%', textAlign: 'left' }}
              onClick={() => openPatch(f)}
            >
              <span style={{ color: statusColor(f.status), width: 16 }}>{f.status.slice(0, 1)}</span>
              <IconFile width={13} height={13} style={{ color: 'var(--faint)' }} />
              <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis' }}>{f.path}</span>
              <span
                role="button"
                aria-label={t("View file at this commit")}
                style={{ display: 'inline-flex', padding: '0 4px', cursor: 'pointer' }}
                onClick={(e) => {
                  e.stopPropagation();
                  setViewer(f.path);
                }}
              >
                <IconEye width={13} height={13} />
              </span>
              <span className="changes-stats">
                <span className="add">+{f.additions}</span>
                <span className="del">-{f.deletions}</span>
              </span>
            </button>
          ))}
        </div>
      </div>

      </div>

      {patch && (
        <div className="modal-backdrop" onClick={closePatch}>
          <div
            className="modal"
            style={{ width: '86vw', height: '82vh', display: 'flex', flexDirection: 'column' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <h2>{shortHash(commit.hash)} — {patch.path}</h2>
              <button
                type="button"
                className={`btn${ignoreWs ? ' btn-primary' : ''}`}
                aria-label={t("Hide pure whitespace changes in this patch")}
                onClick={toggleIgnoreWs}
              >
                {t("Ignore whitespace")}
              </button>
              <button type="button" className="icon-btn" aria-label={t("Close patch")} onClick={closePatch}>
                <IconX />
              </button>
            </div>
            <div style={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
              <DiffView
                result={patch}
                emptyHint={commit.parents.length > 1
                  ? t("Merge commit — no single patch body is rendered for merge commits.")
                  : undefined}
              />
            </div>
          </div>
        </div>
      )}

      {viewer && activeRepo && (
        <FileViewer
          repo={activeRepo}
          filePath={viewer}
          rev={commit.hash}
          onClose={() => setViewer(null)}
        />
      )}
    </aside>
  );
}