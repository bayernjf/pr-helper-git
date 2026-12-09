# Repogy

> Renamed from **PR Helper Git** on 2026-12-08. Existing `~/.pr-helper-git` data,
> browser keys and `PR_HELPER_GIT_*` environment variables are migrated or kept
> as compatibility fallbacks.

A local-first Git workbench, bound to loopback by default, that combines the core experience of a
graphical Git client (GitKraken-like) with a lightweight pull-request control
tower (pr-helper-like). No cloud service is required and nothing is pushed to
GitHub by the application setup. This repository itself is hosted publicly at
`bayernjf/repogy`, so treat every committed file as world-readable; the
application never pushes it for you.

## Features

- **Bilingual UI (English / 中文)** — switch language in Settings. UI copy stays English in the
  components and is translated at render time by `src/i18n.ts` (dictionary + counted-string rules).

### Dashboard (full page)

- **Top-level views** (`Dashboard | Git | Pull Requests | CI Health | Flows`): every registered repository as a
  **card grid or a GitKraken-style list** (toggle persisted) with repository / owner / branch /
  status / last-commit columns. Status badges use pencil + **WIP total** (staged / modified /
  untracked split in the tooltip), **↑ ahead** (local commits not pushed), **↓ behind** (remote
  commits not pulled), conflicts and **open-PR count** (GitHub-hosted repos); conflicted repos
  sort first, pinned next, then a persisted sort order (name / recent / change count).
  A branch with no upstream is marked **no upstream** and never reported as `clean`, because
  its ahead/behind comparison does not exist until an upstream is set.
- Right-click a card or row: open / pin / Reveal in Finder / Open in Terminal / Open in VS Code / remove
  from list (`POST /api/repos/open-external`, audited, registered repos only)
- **First paint fetches every registered repository** as soon as the registry loads, then a
  **background fetch-all** runs every 10 minutes while the page is open (toggle, persisted).
  The first-paint fetch is silent; manual fetch-all reports its result, and status auto-refreshes
  every 30 seconds.

### CI health (read-only)

- **Fifth top-level view** (`CI Health`): PR-level final CI pass rate across the
  GitHub repositories owned by the configured PAT — total PRs, passed, failed,
  pending, CI-blocked open PRs, post-merge default-branch failures, and a
  7 / 30 / 90-day window
- **Failure breakdown**: failed checks are grouped into infrastructure,
  timeout, auth, deploy, dependencies, lint, tests, build and unknown; each
  failed PR links back to GitHub, and the repository table shows per-repo
  pass rate and post-merge state
- **Read-only + local scope**: GitHub REST/GraphQL only; no pr-helper database
  or workflow config. Repository selection is persisted locally, results are
  cached for 10 minutes, and refresh bypasses the cache

### Release control tower (Flows, migrated from pr-helper)

- **Flows view**: lane board across repositories with six
  filters (needs attention / running / active / failed / automation blocked /
  archived), aggregate counters, search, custom/name/created sort with lane
  up/down ordering, and a failure center aggregating check failures, approvals,
  post-merge deployment failures and blocked automation
- **Flow detail + step drawer**: progress bar (unbroken-prefix semantics),
  per-stage projected status with gates, event timeline, and operations —
  create PR / merge PR / rerun Actions / AI takeover (with title+body form)
  through the engine's write routes
- **Flow editor**: create and edit flows (name, step routes, auto-create
  threshold + auto-merge + auto-advance toggles with immediate-effect
  confirmation, recovery policy), plus the **AI automation credential** card
  (base URL / model / key, server-side encrypted)
- **AI message drafting**: auto-created PR messages draft in English from the
  configured AI credential and generation rules (migrated
  `pr_helper_generation_rules` library, selectable when enabling auto-create);
  the generated title and body are validated before creation and retried once
  if they break the Conventional Commits or section contract
- **Failure notifications**: actionable automation failures (paused / failed
  actions) push **macOS local notifications**; an optional Feishu webhook
  activates with `REPOGY_FEISHU_WEBHOOK`
- **Auto-merge gate**: merge actions are bound to the scheduled `headSha`.
  Before merging, the server re-reads check-runs, commit statuses, reviews and
  branch protection/rules for that exact head; a newer push cancels the stale
  action and is never merged on the previous green checks. A local
  `POST /api/push` also triggers an immediate targeted reconcile instead of
  waiting for the 5-minute cron (CLI pushes still fall back to cron); that
  push-triggered sweep gets a 40s budget (manual refresh stays 8s), so a slow
  GitHub compare or pull lookup does not mark the run `degraded` before the
  create-PR action can be queued; its 30s lease renews every 10s.
- **Auto-advance persists**: the legacy pr-helper schema never stored the
  auto-advance flag (local migration 048 fixes it — a capability the cloud
  never had)

### Git client (GitKraken-like core)

- **CI status dots on the commit graph** for open-PR head commits (check runs + statuses rolled up:
  failure > pending > success, pulsing while pending)
- **Image diffs** — HEAD vs working-tree previews side by side for 8 image extensions (`GET /api/raw`)
- **Commit-message history** (last 10, click to backfill), 50/72 first-line counter, amend toggle
  prefills the HEAD message, **Discard all** (unstaged reverted + untracked removed, with confirm)
- **Commit-message draft** persisted per repository (survives repo switches and reloads, cleared on commit)

- Register and switch between local repositories, or add a new one through a
  three-mode dialog: open an existing folder, clone a remote over a network
  transport, or initialise a brand-new repository. The list is persisted under
  `~/.repogy`.
- Open repositories panel: a filterable list of every registered repository
  showing its location, working-tree change counts, ahead/behind and current
  branch, with an active marker. Click a row to open it, or select several rows
  to fetch them in one batch, or pull them with `--ff-only` so a diverged or
  dirty repository fails cleanly instead of merging off-screen (a single
  failure never aborts the rest; the per-repository outcome is listed inline).
  Repositories can be pinned (kept first in the list, persisted locally), each
  row carries an activity bar coloured by the age of its last commit, and a
  header line aggregates changed files, unpushed and behind commits across every
  repository. A "With changes" filter narrows the list to repositories that need
  attention, and the status snapshot refreshes every 30 seconds while the panel
  stays open (status only — it never fetches or pulls).
- Scrollable commit graph rendered as SVG: colored branch lanes, smooth merge
  curves, distinct merge nodes, and color-coded badges for HEAD, local/remote
  branches and tags. Only rows around the viewport are mounted (with a small
  overscan), so a 1,000-commit history stays responsive while the scrollbar
  still spans the whole list.
- Filter the graph by message, author or hash with a live result count, and
  load history in pages beyond the first 200 commits (up to 1,000).
- Server-side history filters in a dedicated dialog: author pattern, message
  pattern and since/until calendar dates, so commits outside the loaded page
  are still searchable; invalid dates are rejected with a 400.
- Reset the current branch to any commit with soft, mixed or hard semantics
  (hard reset requires an explicit confirmation that names the target SHA,
  the discarded index/working-tree changes, and the reflog recovery boundary).
- Safely revert a commit without rewriting history: a normal commit becomes a
  new "Revert" commit, while reverting a merge commit asks for the mainline
  parent (`-m 1..N`) in a dialog. When a revert stops on conflicts the working
  tree is kept as-is: status reports `revertInProgress`, and an amber banner
  offers Continue (`git revert --continue`, refused while unmerged paths
  remain) or Abort (`git revert --abort`).
- Switch the graph's history scope between every branch (`--all`) and the
  current branch only, straight from the graph toolbar.
- Ref sidebar with collapsible local branches, remote branches, worktrees, tags
  and stash groups; a right-click context menu exposes the full action set. The
  `WORKTREES` group lists linked worktrees (path, branch or detached HEAD,
  current marker and locked/prunable state), so parallel coding-task worktrees
  are visible from the repository they belong to. The group's **Manage** action
  opens a worktree manager: create a linked worktree from a new or existing
  branch, lock/unlock it, remove it (with impact and recovery shown first), or
  prune entries whose directories are gone. A read-only
  Submodules group appears when the repository has submodules, showing git's
  four states (up to date, not initialized, checked-out commit differs,
  conflicted) with the pinned SHA and describe string.
- Checkout branches/tags, create branches (with a start point), rename and
  delete branches (safe delete, with an optional force delete), and merge a
  branch into the current branch.
- Create lightweight or annotated tags, delete tags, push a tag to a chosen
  remote, and push or delete a branch on the remote.
- Working-tree panel rendered as a collapsible folder tree with staged,
  unstaged and untracked groups; stage/unstage single files or everything,
  discard tracked changes, add an untracked path straight to `.gitignore`,
  and review syntax-colored diffs in unified or side-by-side split view, with
  the changed words of a replaced line highlighted in both modes.
- Commit with a message or amend the last commit, plus fetch, pull, push
  (upstream tracking supported). When the current branch has no upstream and
  the first Push would otherwise fail, the toolbar pushes with `-u` and records
  the upstream; the Push menu also exposes **Push and set upstream** explicitly.
  Stash create/apply/pop/drop remains available.
- Open a file content viewer from the working tree or any commit: line-numbered
  contents from the working tree or a chosen ref, binary detection, a 1 MB size
  cap, a one-click git blame tab that attributes every line to its author and
  originating commit, and a file-history tab that follows the path across
  commits and can jump straight to any past revision.
- See branch divergence at a glance with ahead/behind badges (plus a red
  `gone` marker when the upstream ref was deleted on the remote), inspect a
  stash's patch before applying it, and copy a full commit hash with one click.
  The detail panel also reports the commit's signature verdict from git's
  `%G?` letter (verified, bad, unknown validity, unsigned, cannot be checked,
  expired, expired key, revoked key), which needs no signing key material —
  unsigned repositories simply read "Not signed". Every dialog also closes on
  Escape.
- Clean untracked files safely: a dry-run confirmation lists every path (files
  and directories) before removal, while ignored files such as `.env` are never
  touched. The confirmation separates the deletion impact from the recovery
  path and states that untracked files are not in Git history.
- Bisect wizard from the command palette: start from a good and a bad commit
  (prefilled with the ends of the loaded history), mark the current commit
  good/bad, and reset back to the starting branch. State is read from git's
  own `BISECT_LOG` / `BISECT_START`, so a session survives a server restart.
- Manage git remotes from a dedicated modal: inspect fetch/push URLs, add a
  remote over a validated network URL, rename one, edit a remote's URL inline
  (including the separate push URL), or remove one, with every write audited.
- Browse the reference log (reflog) in a four-column modal to see every recent
  HEAD movement, and open an annotated tag's detail to read its tagger, date
  and message.
- Stash through an options dialog with an optional message and an
  include-untracked toggle, and fetch with `--prune` to drop stale remote
  refs, both from the command palette.
- Compare any two references in a dedicated modal: pick a base and a head to
  see the commits unique to each side (ahead/behind) and the renamed-aware
  file diff with per-file add/delete counts, with separate Commits and Files
  tabs.
- Point a local branch at a remote tracking branch (set-upstream), rename a
  remote while keeping its URLs, and filter the ref sidebar by name as
  branches, tags and stash entries grow.
- Toggle ignore-whitespace (`-w`) on the working diff so indentation-only
  changes drop out; the toggle stays available even when the diff is empty.
- Pick a merge strategy from a dedicated modal — default, `--no-ff` (always a
  merge commit), `--ff-only` (fail if a fast-forward is impossible) or
  `--squash` (stage incoming changes without committing).
- Checkout a remote branch without landing in a detached HEAD: the app creates
  a local branch that tracks the remote ref (or reuses an existing local
  branch of the same name).
- Choose how many diff context lines to show (`--unified`), create an empty
  commit with `--allow-empty` when nothing is staged, and create a branch
  without switching to it.
- Pull and push through split button groups with a caret: pull using the
  default merge or `--rebase`, and force-push with either `--force` or the
  safer `--force-with-lease`, each protected by an explicit confirmation.
  The confirmation shows the affected remote ref and the recovery boundary:
  `--force` has no remote undo, while a rejected force-with-lease changes
  nothing.
- Abort a conflicted merge (`git merge --abort`) from an automatic banner that
  appears while a merge is in progress, and force-create a tag (`-f`) to
  overwrite an existing name from the create-tag dialog.
- Resolve conflicts from a panel opened in the merge, rebase or revert banner:
  every unmerged path lists View, Use current (`checkout --ours`), Use incoming
  (`checkout --theirs`), Editor and Mark resolved (`git add -A`), with the
  remaining count updated after each choice. Editor opens the three-way merge
  editor (`ConflictEditorModal` + `src/lib/diff/conflict.ts`): conflict markers
  are parsed into regions, each region can take ours / theirs / both, the
  assembled result is editable, and saving uses the mtime optimistic lock and
  stages the file.
- Delete a tag directly on the shared remote (`push --delete`) behind a
  confirmation, while the local tag is left untouched.
- Revert a merge commit from the graph: a dialog asks which parent is the
  mainline (`-m 1..N`), since reverting a merge needs that explicit choice.
- Cherry-pick any commit from the graph context menu onto the current branch;
  a conflict is reported with the conflicted paths and leaves the repository in
  the cherry-picking state instead of silently aborting. Undo the newest commit
  on the current branch with a soft reset (`git reset --soft HEAD~1`, the
  changes stay staged).
- AI generation through any OpenAI-compatible `chat/completions` endpoint: a
  **Generate with AI** button drafts a Conventional-Commits message from the
  staged diff, and the new-PR dialog drafts a title plus Markdown description
  from `target..source`. The base URL, model and key are configured in Settings
  and stored server-side in `~/.repogy/config.json`; the key is never
  returned to the browser (the API only reports `hasKey`), and a test button
  verifies the endpoint before you rely on it.
- Interactive rebase from any commit in the graph context menu: the dialog
  lists every commit newer than the picked one and lets you reorder them,
  reword, squash, fix up, edit or drop each. The server re-reads the range and
  rejects a plan that is not a full permutation of it, so a commit can never
  disappear because it was left out; a dirty working tree or a range containing
  merge commits is refused outright, and a range that is already pushed warns
  about the force-push. A conflict stops the rebase and hands over to the
  existing continue/abort banner.
- Search the whole repository contents with `git grep` from a dedicated modal:
  results are grouped by file with line numbers, an optional path narrows the
  scope, a file glob (e.g. `*.ts`) narrows it by name, `Ignore case` maps to
  `git grep -i`, and clicking a match opens the file viewer scrolled to that
  line with the matched term highlighted.
- Rename or move any file through `git mv` (history is preserved and the
  change is staged), or delete a file from its row: tracked files use
  `git rm` while fully untracked files are removed directly, each behind a
  confirmation dialog.
- Filter the commit graph by path (`git log -- <path>`) so only commits that
  touched the chosen file or folder are shown, with the live count updated.
- Untracked files render a full diff straight away: the diff route detects
  them and runs `git diff --no-index /dev/null <file>`, marking the response
  as untracked instead of showing an empty pane.
- Rebase recovery: status detects `rebase-merge`/`rebase-apply` state, an
  amber banner offers Continue (`git rebase --continue`) and Abort
  (`git rebase --abort`), and the operation state is part of the status API.
- File watcher with server-sent events reloads the active repository instantly
  whenever the working tree changes on disk — no manual refresh needed. Lock
  files and in-flight temp objects are filtered so git's internal churn does
  not broadcast spurious events, and a background refresh never closes an open
  commit patch or file-viewer modal.
- Keyboard shortcuts (Cmd/Ctrl+K opens a fuzzy command palette for views,
  repositories and common actions, Cmd/Ctrl+1 and +2 switch views,
  Cmd/Ctrl+Shift+F focuses the filter, `r` refreshes, Cmd/Ctrl+Enter commits),
  a draggable work-panel height, and responsive breakpoints for narrow windows.
- Layout stays intact at every width: graph rows clip to a single line with the
  subject truncating instead of pushing the author/hash/date off-screen, dense
  ref badges scroll within their own strip rather than covering the subject,
  the top toolbar scrolls horizontally instead of wrapping its labels, and
  sidebar group headers never wrap.
- A React error boundary prevents a white screen if a component throws, and
  loading indicators cover the first load and every repository switch.
- Audit log viewer: every mutating request and GitHub proxy call is appended
  to a JSONL audit trail, and the in-app audit modal reads the most recent
  entries with success/failure markers, timestamps and collapsible raw JSON.
  The modal ships with a free-text filter (action and summary) and an
  outcome selector for all, success-only or failure-only entries, plus a
  no-match empty state. Filtering runs on the server over the whole retained
  file (up to 1,000 rows returned), so matches are not limited to a small
  loaded window; the text input is debounced while typing.
- Audit retention: once the JSONL file crosses 1.5 MB it is rotated
  atomically, keeping the newest entries that fit a 1 MB / 10,000-entry
  budget; corrupt lines are dropped and the rewritten file always stays
  below the trigger so ordinary appends never re-rotate.
- Appearance settings: Apple system gray surfaces with dark / light /
  follow-system modes and seven accent presets (blue, rose, forest, amber,
  teal, crimson, indigo), persisted locally and applied before first paint;
  the toolbar button cycles dark → light → system.
- Server data maintenance in Settings: shows the data directory and file
  sizes, compacts the audit log on demand, and prunes registry entries whose
  paths no longer exist or are no longer Git worktrees (no files are deleted).
- Team use on one local instance (M1): the startup token belongs to the
  instance owner (`admin`). The Team panel creates additional members with
  their own one-time token, lists and revokes them, and exports/imports the
  team configuration (repository registry plus member names — no tokens, no
  PATs). Every audit entry carries the acting member's `user` and `role`, so
  a shared machine shows who staged, committed, pushed or changed settings.
  Member tokens are stored only as SHA-256 hashes; the plaintext is shown once.
  This is the "one copy per person" milestone: it does not yet provide a
  multi-writer queue for several people driving one working tree.
- In-app file editor: working-tree text files open in an edit mode with a
  monospace textarea; saves are validated server-side (sensitive files,
  NUL bytes and a 1 MB cap are rejected) and written atomically via a
  temp-file rename, with every save recorded in the audit log. Each save
  carries the file's last-known mtime, and the server rejects a stale save
  with 409 if the file changed on disk, keeping the editor's draft intact.
  The editor binds Cmd/Ctrl+S to save without leaving the textarea, and
  Tab/Shift+Tab indent or outdent the current line instead of moving focus.
- Per-hunk staging: each hunk in the unified working-tree diff exposes a
  Stage hunk action (and Unstage hunk in the staged view). The server
  regenerates the authoritative diff, splices the chosen hunk and applies
  it to the index with `git apply --cached`, so a file can be partially
  staged without touching the rest of its changes. Untracked files keep
  whole-file staging, and a partially staged file is reported with the
  `MM` porcelain status.
- Per-hunk discard: the same hunk header offers Discard hunk, which
  reverse-applies the chosen hunk to the working tree only (`git apply
  -R`), leaving the index untouched so a single hunk can be reverted
  without restoring the whole file.
- Whole-history commit search: a dedicated dialog (toolbar, command palette,
  or Shift+Enter with the graph focused) searches every reachable ref —
  including branches the loaded graph page never showed. A bare query greps
  the message case-insensitively, `author:` narrows it to an author and
  `path:` to commits touching a file or directory. Results are capped at 30
  and selecting one jumps straight to that commit.
- Line-level staging: clicking a `+`/`-` line marks it, and the hunk header
  then offers Stage N lines (or Unstage N lines in the staged view). The
  server rebuilds a patch from just those lines, recomputing the `@@` counts,
  and keeps unselected changes that the index already holds as context — so
  selecting a subset of an interleaved hunk still applies cleanly instead of
  failing with "patch does not apply".
- Keyboard-driven commit graph with accessibility semantics: the graph is
  a single tab stop (`listbox`), rows are `option`s with a roving
  `tabIndex`, and Arrow Up/Down move the selection, Home/End jump to the
  first/last commit and Enter/Space open the detail, with a visible focus
  ring. Every modal is wrapped in a focus trap that cycles Tab and returns
  focus to the control that opened it on close. Icon-only controls carry
  `aria-label`s, and a keyboard-shortcut reference modal (toolbar button or
  the `?` key) lists every shortcut grouped by context.
- Persistent UI preferences in `localStorage` (one JSON object): the
  Git/PR view, collapsed sidebar groups, the collapsed work panel and commit
  detail, the work-panel height, and the branch pinning and sort order are all
  restored per repository after a reload, with safe fallbacks if storage is
  unavailable.
- Resizable three-pane layout: the sidebar, work panel and detail panel each
  have an independent toolbar toggle, so any combination of the three can be
  folded away while the remaining panes reclaim the space. The sidebar and
  detail panels expose draggable edge separators (pointer or keyboard arrows,
  Shift for a larger step) that clamp to a minimum/maximum and persist their
  widths, with the ARIA `separator` role. The stylesheet also honors
  `prefers-reduced-motion`, collapsing every animation and transition to a
  near-instant change instead of disabling the underlying state updates.
- Cross-repository search from a global `git grep` modal that runs the
  pattern across every registered repository (per-repo errors are
  isolated), grouping matches by repository and file with a 500-result cap;
  the same case-insensitive and glob filters are available here.
- Fetch a pull request head locally: **Fetch PR branch** in the PR detail footer
  runs `git fetch origin pull/<n>/head` and creates a local `pr-<n>` branch at
  it without touching the working tree or current branch.
- Multi-select commits in the graph with checkboxes to revert several
  commits in one oldest-first batch (merge commits are rejected and the
  batch aborts on conflict), or copy the selected SHAs, from a floating
  batch bar.
- Pin local branches to the top of the sidebar and sort the rest by name
  or by the most recent tip commit, with a pin badge marking fixed rows.
- Commit template support: the app reads the configured
  `commit.template` (local or global, including an absolute home-directory
  path) and prefills the commit message when the field is empty, without
  overwriting manual edits. On commit and amend, message cleanup mirrors
  git's `strip` mode: `#` comment lines are removed, trailing whitespace
  trimmed and blank lines collapsed, so template comments are never committed.
- The production build splits the React runtime into a separate cacheable
  chunk from the application code, and the Node version is pinned via
  `.nvmrc` and the `engines` field.

### Pull requests (pr-helper-like core)

- Three-column board: open, merged and closed, with a per-user review-state
  badge (approved, changes requested, comment only, none).
- Pull-request cards render their GitHub labels using each label's own color,
  alongside per-PR mergeability and check-run summaries. The GitHub REST
  pulls list returns `mergeable=null` even for open PRs, so the board enriches
  open cards through one repository-wide GraphQL lookup
  (`POST /api/pull-mergeability`) instead of issuing one request per card.
- Create a pull request from any local branch, optionally as a draft, with a
  prefilled commit summary.
- Merge gating: the PR panel merges check runs *and* classic commit statuses
  (Jenkins-style CI), warns before merging when any gate failed, and reads the
  base branch's protection settings (404 = unprotected) to call out missing
  protection and required status checks.
- Convert a draft to ready for review, inspect commits, files and check runs,",
  view and request reviewers, then merge using squash, merge commit or rebase;
  close and reopen are also supported.
- Read and write issue comments inside the pull-request detail, with a composer
  that posts on Cmd/Ctrl+Enter and keeps the post button disabled until text is
  entered. Existing comments can be edited (`PATCH`) or deleted (`DELETE`)
  inline, with a confirmation dialog before deletion.
- Submit a pull-request review from the detail modal — Comment, Approve or
  Request changes (the last requires a summary). Existing reviews are listed
  with their state, and one endpoint failing never blanks the whole modal.
- Line-level review comments: each file in the PR detail expands into its
  unified diff, where every line offers an inline comment action. Comments
  are posted through the local proxy using the modern `commit_id`/`path`/
  `line`/`side` parameters (`RIGHT` for added/context lines, `LEFT` for
  deletions), grouped on their line, and comments whose line no longer
  exists are collected in an outdated-comments section. Each comment card
  supports a threaded reply (`in_reply_to`), an inline edit and a delete
  through the flat `pulls/comments/:cid` endpoint.
- The PR description is rendered at the top of the detail and can be
  edited inline on open pull requests via `PATCH pulls/:n`, with an empty
  state when no description exists.
- Draft conversion and merging run through GitHub GraphQL (the REST merge
  endpoint is unavailable in some environments). The GitHub personal access
  token can be stored server-side through `/api/pat` and never round-trips to
  the browser; a request-scoped `x-github-pat` header remains supported as a
  fallback. In server-side mode the token lives in
  `~/.repogy/config.json`, never in the repository or a log.

### GitHub account + A2A

- Optional GitHub App **Device Flow** connection under Settings → GitHub
  account: the app shows an 8-character code, opens `github.com/login/device`
  in the browser and polls until authorization completes. It displays the
  connected login/avatar and App installations; it never replaces the local
  token or the PAT used for GitHub writes.
- **A2A / Agent Card**: a public card at `/api/a2a/agent-card` (aliases
  `/.well-known/agent-card.json` and `/.well-known/agent.json`) and JSON-RPC
  `POST` on the same path (`tasks/send`, `tasks/sendSubscribe`, `tasks/get`,
  `tasks/cancel`). The POST is fail-closed behind a bearer token:
  `REPOGY_A2A_TOKEN` (legacy `ZEUS_A2A_TOKEN`) or one generated in
  Settings → A2A / Agent Card (only its SHA-256 hash is stored in
  `config.json`; the plaintext is shown once). Plan mode is the default,
  execute mode enqueues real engine actions, and production rollback always
  escalates to the operator.

### Agent CLI and MCP

Repogy now has two thin local surfaces for other agents, both backed by the
same HTTP API and auth as the web UI:

```bash
npm run cli -- repos --json
npm run cli -- status repogy --json
npm run cli -- log repogy --limit 10
npm run cli -- diff src/App.tsx repogy
npm run cli -- flows --json
```

After `npm link` (or when the package is installed), the command is plain
`repogy`. It discovers the current desktop port/token from
`~/.repogy/runtime.json`; `--url` and `--token` override discovery. Every
command supports `--json`; failures use a non-zero exit code.

The MCP adapter is a stdio server:

```bash
npm run mcp
```

It exposes read-only tools: `repogy_health`, `repogy_repos`, `repogy_status`,
`repogy_log`, `repogy_diff` and `repogy_flows`. Tool calls return the same JSON
as the CLI. There are deliberately no commit, push, merge or rollback tools in
this first cut: write actions still require the web UI's confirmation flow.

The CLI and MCP adapter never contain Git/GitHub business logic. They call the
local server, so permissions, audit entries and Git argv validation stay in one
place. Both are local-only by default; do not expose the server port directly
to the internet.

### Phone view (`/m`)

Opening `/m` (or any URL with `?mobile=1`) renders a read-only, single-column
layout built for a phone: one sticky bar with repository picker, refresh and
language toggle, then branch + ahead/behind, staged/unstaged/untracked counts,
an 80-commit list. When the working tree is dirty the same screen lists every
changed file (status letter, path, staged/unstaged/untracked), and tapping one
shows that file's diff. Tapping a commit opens a full-screen sheet with author,
date, signature verdict, body, changed files (`+n/-n`) and the per-file diff.
There is no staging, commit, push or rebase control in this view.

`/m?repo=<path>&commit=<sha>` deep-links straight to one commit of one repository.

The server binds `127.0.0.1` by default. In the desktop app, enable
**File → Phone Access → Allow on Local Network**, quit and reopen Repogy, then
use **File → Phone Access → Copy Phone Link**. The link contains the instance
token and opens the read-only `/m` view from a phone on the same trusted LAN.

For a headless server set `REPOGY_HOST=0.0.0.0` (or a specific LAN/Tailscale
address; the legacy `GIT2_HOST` is still accepted) and restart, or keep the
default and use an SSH port forward. `repogy phone` starts a local reverse
proxy without changing the desktop bind:

```bash
repogy phone --port 61100
```

Only do any of this on a private network (Tailscale/ZeroTier/WireGuard); never
forward the port from a router or expose it publicly. The instance token is
persisted in `~/.repogy/instance-token` (0600), so phone links survive a
restart; share the link only with your own devices.

### Deliberately out of scope

Adding or updating submodules (status is read-only), creating GPG signatures
(verification is supported), and web push. Linked-worktree create/remove/lock/
unlock/prune is supported from the Git sidebar manager. The GitHub App
Device Flow connection is optional and identity-only: local token auth stays the
boundary and GitHub writes keep using the PAT/automation credentials.
Conflicts are handled per file from the in-app panel (Use current / Use
incoming / Mark resolved) plus the three-way merge editor for
region-by-region resolution.

## Development

See [CONTRIBUTING.md](CONTRIBUTING.md) for setup, branch, commit, PR, release
and test workflow. [AGENTS.md](AGENTS.md) is the contract for AI agents, and
[docs/README.md](docs/README.md) maps the rest of the project documents.

## Releases

正式发布版（含官方捆绑 Node 22、dmg/zip 与 SHA256SUMS）从 GitHub Releases 下载：
<https://github.com/bayernjf/repogy/releases/latest>

- 当前最新：**v0.3.24**（正式版，未签名 — 首次打开需右键 → 打开以绕过 Gatekeeper）
- 0.3.24 启动与网络收敛：Flows 看板在服务启动时后台预热配置探测缓存，首次打开不再现付约 2.2 秒；Flows 数据库连接改为复用；Dashboard 自动 fetch 对失败仓库退避并加抖动，远端身份/PR 扇出限 4 并发
- 0.3.23 Flows 看板配置探测按仓库缓存 10 分钟、TTL 过期先返回旧投影并后台刷新；写操作期间工具栏显示 spinner 和“处理中…”
- 0.3.11 CI 健康看板：PR 级通过率、失败原因分布、CI 阻塞开放 PR、合并后 CI；
  只读，10 分钟缓存，支持仓库范围与 7/30/90 天窗口
- 0.3.10 更新器：下载进度显示速度与剩余时间；下载失败时菜单项变为
  `Update failed — Retry`，可在失败窗口直接重试
- 应用内 **Check for Updates…** 读取 `releases/latest`，下载 dmg + `SHA256SUMS`
  校验 SHA-256 后替换安装并重启；API 检查遇 403（共享代理出口限流）自动直连重试
- 从源码运行见下方 Quick start

## Quick start

```bash
npm install
npm run dev      # Vite app on http://127.0.0.1:5173 + API on :4789
```

For a single-port production-style run:

```bash
npm run build
npm start        # prints a one-time token URL, e.g. http://127.0.0.1:4789/?token=...
```

Use **+ Add repository…** in the toolbar to register a local Git folder.

The macOS app and the browser UI are two entry points to the **same** backend and
share one data directory (`~/.repogy`) and one automation database, so a
setting changed in one is immediately visible in the other. Open the app, or
visit the running server's `/?token=…` bootstrap URL once to set the HttpOnly
cookie; do not start a second server on `:4789` while the desktop app or the
launchd service is running.

## Migration shadow period (pr-helper → local)

The automation engine runs locally in **shadow mode** while the cloud
pr-helper stays the executor: launchd/ keeps a resident server on :4789
(automation=1, shadow=1, KeepAlive), observations accumulate in
~/.repogy/automation-shadow.log, and the daily cloud→local mirror is
npm run sync:shadow (read-only against Supabase via the owner readonly
role). Details and the switch-day checklist live in
[docs/phase5-runbook.md](docs/phase5-runbook.md).

Temporary repositories used for end-to-end testing are registered in
[bayjf/docs/TEST_REPOS.md](https://github.com/bayernjf/bayjf/blob/dev/docs/TEST_REPOS.md)
with their local path and GitHub URL, so they can be removed again on request.
The old `test-repos.md` path is kept as a pointer to that canonical table.

## Desktop app (macOS)

The desktop shell is maintained again. It is a thin native shell over the same
React client and Node server: product behaviour stays in the web UI, while
Swift owns only the window, process lifetime and macOS integration.

A native macOS desktop build is available. It uses the system `WKWebView` (no
embedded Chromium) and a `swiftc`-compiled native shell, reuses the Node.js
already installed on the machine, and bundles the server's production npm
dependencies inside the app so it runs outside the repo tree. For a
distribution build, `BUNDLE_NODE=1` embeds the official Node.js runtime so the
recipient does not need Node installed. Requires macOS 11.3 or later.

```bash
npm run desktop              # builds build/Repogy.app (uses system Node)
BUNDLE_NODE=1 npm run desktop # same app with official Node 22 inside
```

Double-click the app (or run `open "build/Repogy.app"`). The shell:

- resolves Node.js from `Contents/Resources/runtime/node` first when the app
  was built with `BUNDLE_NODE=1`, then falls back to the common system install
  locations (Homebrew under `/opt/homebrew/bin/node`, then
  `/usr/local/bin/node`) because a GUI-launched process inherits a minimal
  `PATH`;
- spawns the bundled server on a loopback port remembered from the previous
  launch (falling back to an ephemeral port only when the remembered port is
  occupied), so the WKWebView origin and its localStorage survive restarts,
  with the desktop flag (`REPOGY_DESKTOP=1`, plus legacy
  `PR_HELPER_GIT_DESKTOP=1` / `GIT2_DESKTOP=1` for older bundled servers);
  the shell reads the machine-readable readiness line and accepts
  `REPOGY_READY` plus legacy `PR_HELPER_GIT_READY` / `GIT2_READY`;
- points the `WKWebView` at the one-time token URL, which sets the HttpOnly
  cookie, and keeps a persistent website data store so localStorage
  preferences survive restarts;
- provides standard macOS menus (app, File, Edit, View, Window) and sends
  non-localhost links to the default browser instead of replacing the app view;
- **Check for Updates…** in the app menu reads GitHub `releases/latest`,
  downloads the dmg plus `SHA256SUMS`, verifies the SHA-256 and hands off to a
  detached helper that swaps the app and relaunches it; a 403 from the API
  (shared proxy egress rate limit) retries once without the system proxy, and
  asset names are matched with GitHub's space-to-dot sanitization;
- **File > Open Repository…** opens a native folder panel and pre-fills the
  existing add-repository dialog; no second registration path is introduced;
- **File > Phone Access** is an explicit opt-in: *Allow on Local Network*
  binds the bundled server to `0.0.0.0` after the app is reopened, and *Copy
  Phone Link* puts the read-only `/m?token=…` URL on the pasteboard. The
  toggle is stored in the app's preferences; loopback remains the default;
- handles web downloads (for example the team config export) into
  `~/Downloads`, avoids overwriting an existing file, and reveals the result
  in Finder;
- terminates the server when the window closes. On shutdown the server closes
  all keep-alive and SSE sockets immediately, and the shell force-kills the
  process after a bounded wait if it does not exit;
- ships a generated `AppIcon.icns` (rendered from `desktop/make-icon.swift`
  and packaged with the system sips/iconutil tools) referenced through
  `CFBundleIconFile`, and remembers the window position and size across
  launches via `setFrameAutosaveName`, centering only on the first run;
- compiles with an explicit macOS 11.3 deployment target, so the binary's
  `minos` matches `LSMinimumSystemVersion` instead of inheriting the build
  machine's newer SDK.

The default bundle is about 14 MB, including roughly 12 MB of production npm
dependencies. With `BUNDLE_NODE=1` the official Node runtime adds roughly
108 MB, for a total around 122 MB. An unsigned, locally
built app may need a one-time Gatekeeper approval under **System Settings →
Privacy & Security**.

### Distribution preparation

`npm run desktop:dist` builds the app and writes a zip, a dmg and
`SHA256SUMS` under `build/release/`. With no Apple credentials it produces
unsigned local artifacts; that is enough for use on this machine.

发布走 `scripts/release.mjs`：`npm run release:prepare -- 0.3.24` 负责
ff-merge `origin/main`、改版本号并校验 CHANGELOG/handoff 段落；
`npm run release:gate` 跑完整 gate 并产出 dmg/zip/SHA256SUMS；
合并 release PR 后 `npm run release:publish` 把 annotated tag 打在
`chore(release): X.Y.Z` 提交上，创建 GitHub Release、上传三件资产并校验
`releases/latest` 的资产清单。`npm run release:status` 只读核对当前
包版本、远端 tag 与最新 Release 是否对齐。

For a build that can run on a Mac without Node installed, bundle the official
runtime:

```bash
BUNDLE_NODE=1 npm run desktop:dist
```

The runtime is downloaded from `nodejs.org`, checked against
`SHASUMS256.txt`, and signed separately with JIT entitlements before the
outer app is signed.

For a signed, notarized build, set a stable distribution bundle id and the
Developer ID identity, then point at a `notarytool` keychain profile:

```bash
DESKTOP_BUNDLE_ID=com.bayernjf.repogy \
APPLE_SIGNING_IDENTITY="Developer ID Application: Your Name (TEAMID)" \
APPLE_NOTARY_PROFILE=repogy \
BUILD_NUMBER="$(git rev-list --count HEAD)" \
npm run desktop:dist
```

Changing the bundle id creates a separate app container, so local preferences
and the saved window frame do not carry over. See
[`docs/desktop-distribution.md`](docs/desktop-distribution.md) for certificate
setup, notarization, verification and publishing steps.

## Security model

- The server binds `127.0.0.1` by default. Setting `REPOGY_HOST` (legacy
  `GIT2_HOST`) to a LAN/Tailscale address is an explicit opt-in (see “Mobile /
  phone view”); in development (`REPOGY_DEV=1`, legacy `GIT2_DEV`) a
  non-loopback bind is refused unless
  `REPOGY_ALLOW_INSECURE_DEV_HOST=1` (legacy
  `GIT2_ALLOW_INSECURE_DEV_HOST`) is set, because the dev token is fixed.
  In production it uses a random instance token persisted in
  `~/.repogy/instance-token` (0600) and exchanged for an HttpOnly,
  SameSite=Strict cookie. The token is reused across restarts so phone links
  and CLI callers remain valid. That token is the owner (admin) identity.
  `~/.repogy/runtime.json` (0600) records the current port, bind host and
  token for local CLI/MCP discovery; it never leaves the machine and is
  rewritten on every start. Member tokens are random 192-bit
  values stored only as SHA-256 hashes in `config.json`; they are accepted
  through the same `?token=` bootstrap URL and can be revoked from the Team
  panel without restarting the server.
- Server-side settings require the owner: storing/removing the server PAT and
  changing/testing the AI endpoint/key are admin-only. A member without their
  own `x-github-pat` never inherits the server-stored PAT. The data directory
  is `0700` and `config.json`/`audit.log` are `0600`.
- Git is invoked with `execFile` and fixed argv arrays — user input is never
  passed to a shell. Repo-relative paths are normalized and checked with
  `realpath` so symlinks cannot escape the repository root.
- Sensitive files (`.env`, `.env.*`, `id_rsa*`, `*.key`, `*.pem`, `*.p12`,
  `*.pfx`) have their diffs masked and are blocked from discard/edit/save as
  well as staging, commit, move, remove, `clean`, untracked stash and AI
  commit-message generation. The path check is independent of the UI.
- GitHub calls go through a method/path allowlist. A PAT can be stored
  server-side (`/api/pat`) or loaded from `credentials.env` as `GITHUB_TOKEN`;
  either value is injected into the proxy when the browser sends none, and it
  never round-trips to the browser. A request-scoped `x-github-pat` header remains
  supported as a fallback. All write actions are appended to an audit log
  under `~/.repogy/audit.log`, which is size-bounded by automatic
  rotation.
- The optional GitHub App connection uses **Device Flow**, not a callback
  URL: enable Device Flow in the GitHub App settings, keep
  `GITHUB_APP_CLIENT_ID` in `credentials.env` (the slug is optional), restart
  the server, then use Settings → GitHub account. The user access token is
  stored in `config.json` (0600), never returned to the browser, and is used
  only for identity and App installation/repository discovery; GitHub writes
  still use the PAT/engine credentials. The two OAuth calls to `github.com`
  use the system proxy (`HTTPS_PROXY` or macOS `scutil --proxy`) because Node
  fetch does not honour proxy settings.
- The A2A surface is opt-in and fail-closed: `GET /api/a2a/agent-card` (plus
  `/.well-known/agent-card.json` and `/.well-known/agent.json`) is public,
  while `POST` is JSON-RPC behind a bearer token: `REPOGY_A2A_TOKEN`
  (legacy `ZEUS_A2A_TOKEN`) or a Settings-generated token whose SHA-256 hash
  lives in `config.json` (env wins; the plaintext is shown once). Plan mode is
  the default; execute mode enqueues real engine actions and production
  rollback always escalates to the operator.
  `REPOGY_A2A_ALLOW_INSECURE_ANONYMOUS=1` is honoured only on a
  loopback bind. Task storage is in memory (30 min TTL).
- The CLI and MCP adapter are read-only in this release. They authenticate
  with the same instance token, discover it from `runtime.json`, and call the
  normal HTTP API; they do not bypass Git validation, audit, or member
  permissions. Do not run `repogy phone` on an untrusted network.
- The AI key lives in `~/.repogy/config.json` on the server and is
  never echoed back: the config endpoint returns only `hasKey`, so a compromised
  browser session cannot read the credential. The base URL must be a valid
  http(s) URL without embedded credentials; plain `http://` is accepted only
  for localhost model servers, and a changed base URL clears the stored key.
- Request bodies are capped at 256 KB; an oversized request receives a 413
  response with `Connection: close` before its socket is torn down, so the
  client never sees a bare connection reset. Keep-alive timeouts are tuned
  explicitly to avoid pooled-client races.
- Every response carries `X-Content-Type-Options: nosniff`. The HTML entry is
  served with a strict Content-Security-Policy, `Referrer-Policy: no-referrer`
  and `no-store`, while content-hashed assets use long-lived immutable caching.

## Architecture

| Layer | Implementation |
| --- | --- |
| Client | React 19 + TypeScript, Vite build, plain CSS |
| Server | Node.js built-in `http` plus the `postgres` and `web-push` npm packages (bundled into the desktop app) |
| Desktop | Swift `WKWebView` shell (`desktop/main.swift`), icon rendered by `desktop/make-icon.swift`, bundled by `scripts/desktop-build.mjs` |
| Agent surfaces | `bin/repogy.mjs` CLI and `mcp/repogy-mcp.mjs` stdio MCP adapter, both over the local HTTP API |
| Git | `execFile('git', argv)` with parsers for porcelain v2, log, refs and blame |
| GitHub | REST allowlist proxy plus GraphQL merge/ready endpoints |

```
server/
  main.mjs           HTTP entry, token/cookie auth, static hosting, SSE
  actor.mjs          AsyncLocalStorage request identity for audit attribution
  ai.mjs             AI config, prompt builders and OpenAI-compatible completion
  identity.mjs       owner/member tokens, hashed member store, team config
  security.mjs       path validation, ref validation, token checks
  runtime.mjs        persisted instance token + runtime discovery file
  client-api.mjs     shared local API client for CLI/MCP
  git.mjs            git runner and pure output parsers
  store.mjs          registry persistence and audit log
  watcher.mjs        recursive file watcher and SSE broadcast hub
  routes-git.mjs     Git API dispatcher: repo guard, AI routes, module fan-out
  routes-git-helpers.mjs  Shared validation, repo brief, sensitive-path and rebase helpers
  routes-git-meta.mjs     Health, audit, storage, repo registry, PAT, users, team endpoints
  routes-git-read.mjs     Read-only history/status/diff/grep/config endpoints
  routes-git-write.mjs    Write dispatcher: worktrees, staging, refs, history, files, network, stash
  routes-git-worktrees.mjs  Linked-worktree add/remove/lock/unlock/prune
  routes-git-write-worktree.mjs  Stage/commit/checkout/PR checkout/amend
  routes-git-write-refs.mjs      Branch, tag and remote writes
  routes-git-write-history.mjs   Merge, rebase, bisect, reset, cherry-pick, revert
  routes-git-write-files.mjs     Conflict resolve, ignore, mv, rm, save, clean
  routes-git-write-network.mjs   Tag push, fetch, pull, push
  routes-git-write-stash.mjs     Stash create/apply/drop
  routes-github.mjs  GitHub proxy, GraphQL merge/ready, remote URL parsing
  github-oauth.mjs   GitHub App Device Flow connection (identity/discovery)
  github-http.mjs    proxy-aware HTTPS client for the github.com OAuth endpoints
  a2a.mjs            Agent Card + JSON-RPC task surface (opt-in, fail-closed)
src/
  app-state.tsx      compatibility barrel + AppDataProvider
  app-state/         preferences/actions/busy providers and six repo slices
                     (registry, active, brief, status, refs, history)
  api/               typed API client, split by domain (core, git-read,
                     git-write, repos, github, team, ai, github-auth, a2a)
  components/        UI components, inline SVG icons, context menu, modals
  hooks/             resize, escape, focus-trap and keyboard interaction hooks
  lib/               graph layout, formatting, file tree, diff, review, fuzzy (pure)
scripts/dev.mjs      parallel Vite + API launcher
bin/repogy.mjs       local CLI and phone bridge
mcp/repogy-mcp.mjs   read-only MCP stdio adapter
scripts/desktop-build.mjs  Vite build + Swift compile into a macOS .app bundle
scripts/desktop-dist.mjs  optional zip/dmg + signing/notarization pipeline
desktop/main.swift   native WKWebView window and Node process supervision
desktop/DownloadDestination.swift  pure download-name/collision logic
desktop/make-icon.swift  CoreGraphics icon renderer feeding the .icns build
```

## Checks

```bash
npm test           # Vitest unit + route-level HTTP tests (1271 tests, 80 files)
npm run lint       # tsc --noEmit
npm run typecheck:server  # checkJs over server/, bin/ and mcp/
npm run build      # production build into dist/
npm run desktop:native-test # macOS: pure Swift download-path tests (no GUI)
npm run desktop:smoke      # macOS: verify the assembled app bundle
npm run desktop:dist      # macOS zip/dmg + SHA256SUMS; signs when configured
npm run e2e        # E2E: real loopback server + curl assertions (162 checks)
```

`npm run desktop` is macOS-only. Run it after changing `desktop/` or
`scripts/desktop-build.mjs`; it is not part of the default check loop.

`npm run e2e` starts the server on port 18774 with `REPOGY_DEV=1`
(legacy `PR_HELPER_GIT_DEV` / `GIT2_DEV`; token `dev-token`) and `REPOGY_HOME` pointed at a
throwaway directory, so it never reads or writes `~/.repogy`. It builds
the fixture repositories itself
and covers auth, repository registration, status/log/refs reads, stage → commit
→ undo, hunk/line-precise staging, branch/tag/stash, grep, compare, reverts,
merge conflicts (resolve → commit, abort), interactive rebase (drop, conflict →
abort), push/pull against a bare remote, GitHub proxy guards and the audit
trail. Flat 1:1 with `e2e/run.sh` in
`Repogy`.

The same core checks are configured in `.github/workflows/ci.yml` for pushes
and pull requests targeting `main` and `dev`. CI runs on GitHub; the local
commands above remain the source of truth for a local checkout.

The route tests spawn a real server on an ephemeral port against a temporary
Git repository and an isolated `REPOGY_HOME`, covering the read/write Git
routes, validation failures, rebase/revert-state detection, conflicted revert
continue/abort, per-file conflict resolution, batch repository pull from a
local origin, the SSE handshake, audit rotation, server-side audit filtering,
team identity (owner/member tokens, revocation, audit attribution, team config
export/import), mtime-based stale-save rejection (including the 413 body cap), cross-repository
`grep-all`, batch revert and the configured commit template. The isolated audit
path is always built from the server's home directory so tests can never touch
the real audit log, and an isolated `GIT_CONFIG_GLOBAL` keeps machine-wide
settings such as a global `commit.template` out of the assertions.
Component tests render key React components with `react-dom/server`
(`renderToString`) against a mock app context, covering empty states,
masked/binary handling, the conflict panel and the toolbar and audit modal.

The test and build tooling is the only dev dependency set; the runtime npm
dependencies (`postgres`, `web-push`) ship inside the desktop bundle.
