# Implementation status

Updated 2026-11-29. Mission remains incomplete. Baseline: PR #35, `55db0c0`.

| Area | Observed state | Evidence / remaining acceptance |
| --- | --- | --- |
| Existing local core | Implemented: SQLite jobs/tasks/dependencies/revisions, manual approvals, scoped HTTP, audit events | 29/29 focused Windows tests; all 228 baseline Node tests passed |
| ChatGPT account / models / local MCP | Existing integration preserved; owner reports practical connection; automated provider/account-isolation and subprocess tests pass | No account credentials copied or reauthorized by this work |
| P0 GitHub CI baseline | Passing web/browser/Windows/iOS simulator, local Windows/Linux and Android | Runs linked in docs/ci-troubleshooting.md; does not prove physical phone or mini-PC |
| P0 Cloudflare | Fixed and remotely verified at `d4e10ec`; isolated preview and asset build pass | [Successful preview build](https://dash.cloudflare.com/56cd8e4d7cd66574a2d4c05a8a642afe/workers/services/view/red-loop/production/previews/feat-local-orchestrator-v2/builds/0e78afe3-421b-4250-9470-bc2a6c5f9e38); no production deployment |
| Windows static check | Fixed inactive python3 Store alias detection, Python fallback; local JS and all workflow YAML now checked | Actual npm run check passed on Windows |
| External integrations | 15 upstreams available, initial architecture/license/platform/security matrix recorded | No upstream runtime benchmarks or imported source; official SDK adoption pending |
| P1 queue / runner / recovery / rollover | Implemented and Windows-tested: persistent agents, idempotent queue, atomic leases, cancellation fences, budgets, host-verified progress and archived context, account-wide holds, independent watchdog | 25 new automation tests; 54 local tests; 253 total Node tests pass. Default executor is text-only, owner review mandatory |
| P1 model-driven manager | Pending official provider planning/reviewer adapters | Mode registry is preparation, not completed Codex/Claude manager behavior |
| Official dependencies | Exact Codex SDK 0.172.0, Claude SDK 0.3.332, MCP server/client 2.4.0 installed in lockfile | Runtime adapters and actual account acceptance remain separate work |
| Coding agents / worktrees | Not implemented in baseline | P2 requires isolated fixture tests and real provider acceptance |
| Remote OAuth MCP / file engine | Not implemented | Existing stdio is not remote ChatGPT integration |
| Native local-server iOS client | Not implemented | Existing native cloud client retained; Windows cannot run Xcode |
| Mini-PC deployment | Existing preflight installer, verified backup/restore and headless health command | Physical Ubuntu/reboot/mobile/24h acceptance pending; Docker/encryption/updates incomplete |

Canonical plan and acceptance: MASTER_PLAN.md. Never infer task completion from
an assistant message, a successful merge, or a dry run.
