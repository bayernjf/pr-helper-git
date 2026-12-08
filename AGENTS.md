# AGENTS.md

Instructions for AI agents and automated contributors working in this repository.
Read this before changing code, branches, docs, releases, or backups. If it
conflicts with an explicit instruction from the user, the user's instruction
wins; otherwise this file is the default contract.

## Project

`Repogy` is a local-first Git and GitHub PR workbench, renamed from
`pr-helper-git` on 2026-12-08:

- React 19 + TypeScript client, built by Vite.
- Node.js built-in `http` server; runtime npm dependencies are `postgres` and
  `web-push`, bundled into the desktop app by `scripts/desktop-build.mjs`.
- Single-user, loopback-first; no database, no container runtime.
- Tier 1 in `bayjf/docs/PROJECT-TIER-CONVENTION.md` (not Tier 0/0.5).
- Desktop shell is maintained again, but stays thin: product behaviour lives
  in the React client and Node server; Swift owns only the window, process
  lifetime and macOS integration.

## Non-negotiables

- Work only inside `/Users/jiangfeng/000mycodes/repogy` and the backup
  root `/Users/jiangfeng/000mycodes-backups`.
- Long-lived branches are `main` (production) and `dev` (work). Do not create
  feature branches unless the user asks. Commit on `dev`; integrate through a
  `dev -> main` PR.
- Default to **local commits only**. Push only when the user explicitly asks.
  When a push is requested, wait for the resulting CI run before calling the
  task complete.
- Keep the desktop shell thin. Do not duplicate web features or business logic
  in Swift; native work is limited to windowing, process lifetime, menus,
  external-link handling and packaging. Do not add a second feature surface
  that the web UI cannot exercise.
- Do not reintroduce the removed cloud-era mechanisms — with the pr-helper
  migration the following amendments now hold (decisions D-003…D-006-v2 in
  `docs/pr-helper-migration.md`):
  - **Containers**: only the single local OrbStack Postgres container
    (`pr-helper-pg`, loopback-only); no other container runtime;
  - **Database**: only that local Postgres (the automation engine's store);
  - **Webhooks**: only the local HMAC-verified receiver
    (`POST /api/github-webhook`);
  - **GitHub App**: local token auth remains the only sign-in boundary. An
    optional Device Flow connection (identity display plus App
    installation/repository discovery) was added on 2026-11-15 (D-020); it
    must never take over GitHub write credentials, which stay with the
    PAT/engine path (D-006-v2/v3);
  - **A2A**: an opt-in, fail-closed machine surface behind
    `REPOGY_A2A_TOKEN` (legacy `PR_HELPER_GIT_A2A_TOKEN` / `ZEUS_A2A_TOKEN`) or a Settings-generated
    token whose SHA-256 hash lives in `config.json` (env wins; the plaintext is
    shown once). Plan mode is the default; execute mode may enqueue engine
    actions; production rollback always escalates to the operator (D-021);
  - **Web push**: not used; failure notifications go through macOS local
    notifications plus an optional Feishu webhook (D-005);
  - **Worktrees**: the Git sidebar lists linked worktrees and manages them
    through `server/routes-git-worktrees.mjs` (`git worktree add/remove/
    lock/unlock/prune`). Creation requires an absolute path outside every
    registered worktree; removal refuses dirty trees unless an explicit force
    confirmation is sent; main/current/locked worktrees are protected. A
    missing directory is pruned, never deleted. Submodule writes and GPG
    signing remain prohibited.
  - **Deployment gates for managed repositories are in scope** (D-002-v2):
    Repogy itself is not deployed to Cloudflare/Vercel and must not
    require their APIs; but it still tracks the managed repository's GitHub
    Actions deployment runs, health URL, failure summary and confirmed rollback.
    "The product does not go to production" must never be read as "it does not
    manage other repositories' deployments".
- **Test repositories**: never create a new test repository (GitHub or
  local) without the user's explicit approval. Product-feature testing must
  reuse a repository from the registry in `TEST-REPOS.md` (GitHub table for
  remote fixtures, local table for working trees); the registry is the
  single source of truth, and newly approved repos are registered there
  before use.
- Runtime names are `~/.repogy`, localStorage `repogy:*`,
  cookie `repogy_token`, env `REPOGY_*`. Legacy `PR_HELPER_GIT_*` and
  `GIT2_*` names remain as compatibility fallbacks; never remove them without a migration
  and an explicit user decision.
- Never print, log, or commit tokens, PATs, AI keys, cookie values, or
  `config.json` contents. Backups must redact secret-shaped fields.

## Layout

```text
src/                    React client
  api/                  typed API client, split by domain
  components/           UI components and modals
  lib/                  pure helpers and storage keys
  lib/automation/       migrated pr-helper pure domain modules + board/detail semantics
  app-state/            preferences/actions/busy providers plus six repo slices
                        (registry, active repo, active brief, status, refs, history)
server/                 Node HTTP server and Git/GitHub routes
  main.mjs              entry, auth, static hosting, SSE
  routes-git*.mjs       Git API dispatcher and domain modules
  routes-github.mjs     GitHub REST allowlist and GraphQL merge helpers
  automation.mjs        engine bridge: schedulers, webhook receiver
  flows.mjs             control-tower routes (inbox fan-out, automation ops, saves)
  ci-health.mjs         read-only PR CI aggregation (GitHub GraphQL, no pr-helper DB)
  github-oauth.mjs      GitHub App Device Flow connection (identity/discovery only)
  github-http.mjs       proxy-aware client for the github.com OAuth endpoints
  a2a.mjs               Agent Card + JSON-RPC task surface (opt-in, fail-closed)
  runtime.mjs           persisted instance token + runtime discovery file
  client-api.mjs        shared local API client for CLI/MCP
  workflows-store.mjs   bundled pr-helper automation engine (frozen source transform)
bin/repogy.mjs          local CLI (read-only commands + phone bridge)
mcp/repogy-mcp.mjs      read-only MCP stdio adapter
e2e/run.sh              curl-driven E2E against a throwaway server
scripts/                dev launcher, desktop build, migration tooling
launchd/                persistent LaunchAgent install/uninstall (P2-9)
desktop/                thin Swift WKWebView shell (no feature logic)
docs/                   long-lived reference docs
  pr-helper-migration.md   migration ledger (plan, matrix, decisions, DoD)
  migration-acceptance.md  34-assertion e2e mapping (P3-9)
handoff.md              delivery ledger, scope, release history, lessons
CHANGELOG.md            user-visible changes per release
```

## Commands

```bash
npm ci                    # reproducible install (Node 22, see .nvmrc)
npm run dev               # Vite :5173 + API :4789
npm start                 # production-style single-port server
npm run cli -- repos --json  # local CLI (also health/status/log/diff/flows/phone)
npm run mcp               # read-only MCP stdio adapter

npm run lint              # tsc --noEmit
npm run typecheck:server  # checkJs over server/*.mjs
npm test                  # Vitest unit + route tests
npm run build             # production build into dist/
npm run desktop           # macOS-only: build build/Repogy.app
BUNDLE_NODE=1 npm run desktop # same app with official Node 22 inside
npm run desktop:native-test # macOS-only: pure Swift download-path tests (no GUI)
npm run desktop:smoke     # verify the assembled bundle without launching it
npm run desktop:dist      # macOS-only: zip/dmg/checksums (signs when configured)
BUNDLE_NODE=1 npm run desktop:dist # distribution artifacts with Node
npm run e2e               # real loopback server + curl assertions
```

Full gate before a release or a PR:

```bash
npm run lint && npm run typecheck:server && npm test && npm run build && npm run e2e
```

Desktop gate (macOS only, when `desktop/` or the build script changes):

```bash
npm run desktop:native-test
npm run desktop
npm run desktop:smoke
plutil -p "build/Repogy.app/Contents/Info.plist" | grep CFBundleShortVersionString
otool -l "build/Repogy.app/Contents/MacOS/Repogy" | grep -A2 LC_BUILD_VERSION
```

The macOS CI job runs `desktop:native-test`, `BUNDLE_NODE=1 desktop:dist`,
`BUNDLE_NODE=1 desktop:smoke`, then verifies `build/release/SHA256SUMS`.

Use `BUNDLE_NODE=1` for artifacts intended for another Mac. The default
`npm run desktop` uses the host's Node installation and is enough for local
development.

Before publishing a desktop build, run `npm run desktop:dist` and verify the
artifacts and checksums. Signing/notarization env vars and certificate setup
are documented in `docs/desktop-distribution.md`.

E2E uses port `18774`, token `dev-token`, and an isolated `REPOGY_HOME`;
it never reads or writes `~/.repogy`.

## Workflow

1. Check state:

   ```bash
   git status -sb
   git branch --show-current
   git log --oneline -5
   ```

2. Work on `dev`. Read the relevant code before editing; keep the change scoped.
3. Add or update tests when behaviour changes. Do not loosen an existing
   assertion just to make a failure disappear.
4. Run the full gate.
5. Commit with a Conventional Commit message, for example:

   ```text
   fix(server): reject percent-encoded parent segments
   refactor(ui): extract commit graph rows
   test(e2e): assert the pulled commit by SHA
   chore(release): 0.2.4
   ```

6. For integration, open a `dev -> main` PR, wait for checks, then merge.
   Do not rewrite `main` history.

## Release checklist

发布由 `scripts/release.mjs` 收口；手工步骤只在脚本不可用时作为对照。

1. 在 `dev` 上工作区干净，`npm run release:prepare -- X.Y.Z` 会
   `git fetch origin main` + `git merge --ff-only origin/main`、校验
   `CHANGELOG.md` 的 `## [X.Y.Z] - YYYY-MM-DD` 与 `handoff.md` 的
   `## Release X.Y.Z`，然后 `npm version X.Y.Z --no-git-tag-version`。
   段落缺失时脚本在改版本号之前失败，补完段落再重跑。
2. `npm run release:gate`：lint、typecheck:server、test、build、e2e、
   `desktop:native-test`、`BUNDLE_NODE=1 desktop:dist`、`BUNDLE_NODE=1
   desktop:smoke`，并核对 dmg/zip 的 SHA256SUMS。
3. 提交 `chore(release): X.Y.Z` 并推送 `dev`（仅在有明确推送授权时）；
   开 release PR，合并到 `main`，确认 `main` 与 `dev` 指向同一个 merge commit。
4. `npm run release:publish`：从 `origin/main` 找到
   `chore(release): X.Y.Z` 提交，把 **annotated** tag 打在该提交上（不是
   merge commit），推送 tag，`gh release create`，上传
   `build/release/Repogy-X.Y.Z-macos.dmg`、`...-macos.zip` 与
   `build/release/SHA256SUMS`，最后读取 Release 资产清单确认三件齐全。
   先用 `--dry-run` 可只打印将执行的 tag/资产动作。
5. `npm run release:status` 只读核对：包版本、本地/远端 tag、latest
   Release 及其资产。latest 必须指向 `vX.Y.Z` 且含 dmg/zip/SHA256SUMS。
   应用内 **Check for Updates…** 读取 `releases/latest`，按
   `Repogy-X.Y.Z-macos.dmg`（GitHub 会把空格转成点）找资产并用
   SHA256SUMS 校验；只有 tag 没有 Release，或 Release 缺 dmg/zip/sums，
   应用会报 "ahead of the latest release" / "Update check failed: asset is
   missing"（0.3.21 当天漏过资产，v0.3.22/v0.3.23 漏过整个 Release）。
6. 同步本地 `main`（`git fetch origin main:main`）——备份 bundle 记录的是
   **本地** refs，远端合并不会移动本地 `main`。再刷新备份并确认 bundle
   heads 含 `main`、`dev` 和新 tag：

   ```bash
   bash /Users/jiangfeng/000mycodes-backups/repogy-backup.sh
   git bundle list-heads <latest.bundle> | grep -E 'refs/heads/(main|dev)|refs/tags/vX.Y.Z'
   ```

## Documentation duties

- Behaviour, setup, security, or checks change: update `README.md`.
- User-visible change or release: update `CHANGELOG.md`.
- Release, major refactor, migration, or lesson learned: update `handoff.md`.
- Process or agent contract change: update `AGENTS.md` / `CONTRIBUTING.md`.
- Long-lived architecture/reference material: add it under `docs/` and link it
  from `docs/README.md`.
- Keep version numbers consistent across `package.json`, `package-lock.json`,
  `CHANGELOG.md`, and `handoff.md`.

## Verification baseline

As of 0.3.24 + Repogy rename (2026-12-08):

- unit/route tests: **1271 tests / 80 files** (includes the migrated pr-helper
  engine test nets: 434 store invariants in `server/workflows-store.test.ts, server/ci-health.test.mjs`,
  workflow-rows / github-api / ai-credentials suites in `server/`, 143
  automation domain tests plus 13 flow-board semantics tests and 3 editor
  prerequisite tests under `src/lib/automation/`, 5 flow-preflight semantics
  tests in `server/workflow-preflight.test.ts`, 33 control-tower route tests in
  `server/flows.test.ts` (incl. the board preflight fan-out), 3 team-permission tests in
  `src/lib/automation/team-permissions.test.ts`, 9 webhook contract tests in
  `server/automation-webhook.test.mjs`, 3 credentials-file parsing tests in
  `server/credentials-env.test.mjs`, plus the GitHub Device Flow / A2A /
  proxy-client suites in `server/github-oauth.test.mjs`,
  `server/github-http.test.mjs`, `server/a2a.test.mjs` and
  `server/pat-oauth-merge.test.mjs`; the parity batch adds 17 resolve-mark
  semantics tests, 4 preflight-aggregate tests, 3 branch-filter tests,
  4 toast-undo jsdom tests, 8 open-PR StepDrawer/GateDisclosure jsdom tests
  and 6 app-state context-isolation tests in
  `src/app-state/context-isolation.test.tsx`)
- 0.3.20 adds 1 FlowBoard initial-load empty-state test in
  `src/components/FlowBoard.test.tsx`.
- 0.3.20 adds 2 local-push reconcile budget tests in
  `server/workflows-store.test.ts` (local-push 40s, manual stays 8s, lease
  renewal, 45s outer ceiling, eventName propagation).
- 0.3.19 adds 9 live merge-gate/head-guard/check-dedup tests in
  `server/workflows-store.test.ts` and 2 remote-parser tests in
  `server/routes.test.mjs`.
- E2E: **162 passed / 0 failed**
- build: passes
- CI: `main` and `dev` both green; workflow runs Linux test and macOS desktop jobs

`jsdom` is pinned to exact `26.1.0` (do not `npm update` across majors): the
host's Node drifts between 20.x and 26.x, jsdom 31 requires Node ≥22.22 and
crashes at import under Node 20 (undici), while Node ≥22 also shadows jsdom's
`window.localStorage` with an undefined experimental global — both handled by
this pin plus `src/test-setup.ts`. If the reported test-file count suddenly
drops by ~6, check these two before anything else.

Update these numbers when the baseline changes. Historical numbers in
`handoff.md` are records, not the current baseline.

## Desktop compatibility

The shell sets `REPOGY_DESKTOP=1` plus the legacy `PR_HELPER_GIT_DESKTOP`
and `GIT2_DESKTOP` aliases, and accepts `REPOGY_READY` plus the legacy
`PR_HELPER_GIT_READY` and `GIT2_READY` lines. The server still
accepts the legacy environment name. Do not remove either side of this
compatibility bridge without a migration and an explicit user decision.

Desktop changes must keep the app a thin wrapper over the same web client and
server. Native work may add windowing, menus, folder pickers, downloads and
external-link handling, but registration/feature flows stay in the web UI.
After changing `desktop/` or `scripts/desktop-build.mjs`, run
`npm run desktop` and verify the bundle version matches `package.json`.
`DESKTOP_BUNDLE_ID` is for distribution builds; do not change the local
default `local.repogy` without an explicit user decision, because it
changes the app container and preferences.

## 全局文档与 Git 规范

- Git 分支、提交、PR：优先读本地 `../bayjf/docs/GIT-CONVENTION.md`；远程/CI 兜底读 [GitHub](https://github.com/bayernjf/bayjf/blob/dev/docs/GIT-CONVENTION.md)。
- 文档目录、命名、handoff 与归档：遵循 [`bayjf/docs/DOC-CONVENTION.md`](../bayjf/docs/DOC-CONVENTION.md)。
- 本仓文档入口：[`docs/README.md`](docs/README.md)。
