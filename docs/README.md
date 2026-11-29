# Documentation map

Start with the document that matches your question. Do not read all of
`handoff.md` first; it is a chronological ledger, not a tutorial.

## Read by role

| You are... | Start here |
|---|---|
| New to the product | [`README.md`](../README.md) — features, setup, security, architecture, checks |
| About to change code | [`CONTRIBUTING.md`](../CONTRIBUTING.md) — branch, commit, PR, gates, release |
| An AI agent | [`AGENTS.md`](../AGENTS.md) — hard constraints and required workflow |
| Looking for current release state | [`CHANGELOG.md`](../CHANGELOG.md) and the top of [`handoff.md`](../handoff.md) |
| Taking over an existing session | [`session-handoff-2026-11-18.md`](session-handoff-2026-11-18.md) — point-in-time snapshot; live state stays in `handoff.md` and `CHANGELOG.md` |
| Looking for why a decision was made | [`handoff.md`](../handoff.md) — delivery notes, lessons, historical batches |
| Looking for parity history with the archived product | [`parity-archive.md`](parity-archive.md) |
| Running the pr-helper → pr-helper-git migration or checking its completeness | [`pr-helper-migration.md`](pr-helper-migration.md) — plan, traceability matrix, acceptance, decisions |
| Preparing a signed macOS release | [`desktop-distribution.md`](desktop-distribution.md) |
| Looking for E2E fixture repositories | [`bayjf/docs/TEST_REPOS.md`](https://github.com/bayernjf/bayjf/blob/dev/docs/TEST_REPOS.md) — canonical registry; local `test-repos.md` is a pointer |

## Documents

| File | What it is | When to update |
|---|---|---|
| `README.md` | User-facing overview: features, quick start, security model, architecture, checks | Behaviour, setup, security, or gates change |
| `CONTRIBUTING.md` | Human/agent development workflow: setup, branches, commits, PRs, release, docs, backups | Process changes |
| `AGENTS.md` | Hard contract for AI agents: scope, non-negotiables, commands, release checklist, baseline | Agent constraints or baseline change |
| `CHANGELOG.md` | Keep a Changelog release notes, newest first | Every release; user-visible changes |
| `handoff.md` | Chronological delivery ledger: per-release scope, migrations, lessons, historical batches | Release, migration, major refactor, or durable lesson |
| `docs/session-handoff-2026-11-18.md` | Dated session handoff snapshot (current versions, shadow state, TODOs, pitfalls); not a live status source | When a new dated snapshot is produced; do not use it to override `handoff.md` |
| `docs/parity-archive.md` | Record of cross-repo parity work with the archived product | Parity work changes |
| `docs/pr-helper-migration.md` | **Core migration ledger**: pr-helper → pr-helper-git plan, traceability matrix, decisions, acceptance, change log | Any migration scope/acceptance/status change |
| `docs/graph-ref-badges.md` | Commit-graph ref badge display: scheme 1 (inline priority + `+N` popover) and the recorded fallback scheme 2 (dedicated BRANCH/TAG column) | Ref badge display or priority changes |
| `docs/phase5-p5-2-approval.md` | P5-2 switch approval checklist: prerequisite evidence, four actions, verification, rollback, sign-off table | P5-1 judgment passes or the switch plan changes |
| `docs/app-state-split-plan.md` | App-state split plan and implementation record: preferences/actions/busy domains plus six precise repo slices | App-state architecture or migration phases change |
| `docs/desktop-distribution.md` | macOS signing, notarization, zip/dmg artifacts and verification | Desktop distribution workflow changes |
| `docs/archive/` | Frozen historical material; do not append new decisions here | Only when archiving |
| `test-repos.md` | Pointer to the canonical test repository registry in `bayjf/docs/TEST_REPOS.md` | Only when the canonical path changes |
| `design/tokens.css` | Design token source for themes and accents | Visual token changes |

## Source-of-truth rules

- **Current behaviour**: code plus `README.md`. If they disagree, the code
  wins and the README is stale.
- **Current release**: `package.json` version, `CHANGELOG.md` section, and the
  newest annotated tag should agree.
- **History and rationale**: `handoff.md`. Treat old numbers there as a record
  of that moment, not as the current baseline.
- **Process**: `AGENTS.md` and `CONTRIBUTING.md`. If a workflow changes, update
  these first, then the docs that reference them.
- **Do not** create a second competing roadmap or status file. Put release
  state in `CHANGELOG.md`, chronology in `handoff.md`, and durable reference
  material under `docs/`.

## Maintenance checklist

When you change something, ask:

1. Does `README.md` still describe the behaviour accurately?
2. Does `CHANGELOG.md` need an entry?
3. Does `handoff.md` need a release or delivery note?
4. Did the test baseline change (unit count, E2E count)?
5. Did a process or agent constraint change?
6. Is there a new long-lived reference that needs an entry in this file?

Keep links relative and verify they resolve before committing.
