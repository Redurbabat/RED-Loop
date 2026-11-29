# Implementation status

Updated 2026-11-29. Mission remains incomplete. Baseline: PR #35, `55db0c0`.

| Area | Observed state | Evidence / remaining acceptance |
| --- | --- | --- |
| Existing local core | Implemented: SQLite jobs/tasks/dependencies/revisions, manual approvals, scoped HTTP, audit events | 29/29 focused Windows tests; all 228 baseline Node tests passed |
| ChatGPT account / models / local MCP | Existing integration preserved; owner reports practical connection; automated provider/account-isolation and subprocess tests pass | No account credentials copied or reauthorized by this work |
| P0 GitHub CI baseline | Passing web/browser/Windows/iOS simulator, local Windows/Linux and Android | Runs linked in docs/ci-troubleshooting.md; does not prove physical phone or mini-PC |
| P0 Cloudflare | Fixed and remotely verified at `d4e10ec`; isolated preview and asset build pass | [Successful preview build](https://dash.cloudflare.com/56cd8e4d7cd66574a2d4c05a8a642afe/workers/services/view/red-loop/production/previews/feat-local-orchestrator-v2/builds/0e78afe3-421b-4250-9470-bc2a6c5f9e38); no production deployment |
| Windows static check | Fixed inactive python3 Store alias detection, Python fallback; local JS and all workflow YAML now checked | Actual npm run check passed on Windows |
| External integrations | 15 upstreams available, initial architecture/license/platform/security matrix recorded; official SDK adapters integrated | No upstream runtime benchmarks, imported source or new live SDK account acceptance |
| P1 queue / runner / recovery / rollover | Implemented and Windows-tested: persistent agents, idempotent queue, atomic leases, cancellation fences, budgets, host-verified progress and archived context, account-wide holds, independent watchdog | Full remote validation, Windows/Linux local CI, Android and Cloudflare Preview pass at 5708600. Five new Codex policy tests added afterward; latest suite validation recorded in docs/test-report.md |
| P1 manager planning | All five planning modes, role/dependency validation, cross-review, atomic idempotent paused-job application, limit/timeout/stop fences and evidence report implemented; Codex effective-config preflight blocks unsafe legacy overrides | Controlled SDK fixtures, actual Git inspection and credential-free pinned CLI config RPC tested; live SDK model acceptance and ongoing coding supervision remain open |
| Official dependencies | Exact Codex SDK 0.172.0, Claude SDK 0.3.332, MCP server/client 2.4.0 used by runtime adapters | New planner calls have not used a real account/model; existing account provider remains intact |
| P2 worktrees | Real isolated Git worktrees per run, generated branches, exact base SHA and explicit recovery implemented | Windows fixture tests prove separate changes and unchanged main; coding-process sandbox/tests/commit/push/PR driver remain next |
| P2 controlled coding edits | Tool-free official SDK coding workers apply bounded owner-selected source edits to saved worktrees, with hash checks, generation fences and durable effect/session records | Nine real Git/files/SQLite/HTTP acceptance tests and the full 288-test Windows suite passed; all remote checks passed at 03946af. No terminal, push/PR or live-model acceptance claimed |
| P2 local commits | Owner-only Git object/index/branch operation commits exactly verified coding files, records parent/tree/SHA and reconciles interrupted reference updates | Full remote checks pass at aff0b05, including the actual Git subprocess-crash case on Windows/Linux (293 tests / 94 local). No publishing, merge or task approval |
| P2 container verification | Windows Docker Desktop named-pipe and Linux Unix-socket controllers with sealed snapshots, fixed limits, exit/hash receipts and independent cleanup | Eight domain tests / 47 affected regressions pass; three actual Windows Desktop acceptance scenarios passed across runs (isolation/resources, live timeout kill, independent crash recovery). Full 300-test Windows suite passed before the new transport; current 301-test suite running. Linux follow-up pending |
| Local MCP | Migrated to official v2 SDK with original tool names, schema validation and reader/reporter subprocess acceptance | Existing managed-chat subprocess regression still passes |
| Remote OAuth MCP / file engine | Not implemented | Official local stdio is not remote ChatGPT integration |
| Native local-server iOS client | Not implemented | Existing native cloud client retained; Windows cannot run Xcode |
| Mini-PC deployment | Existing preflight installer, verified backup/restore and headless health command | Physical Ubuntu/reboot/mobile/24h acceptance pending; Docker/encryption/updates incomplete |

Canonical plan and acceptance: MASTER_PLAN.md. Never infer task completion from
an assistant message, a successful merge, or a dry run.
