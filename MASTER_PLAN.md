# RED LOOP / RED HOME SERVER master plan

Owner mission received 2026-11-29. Target: HP EliteDesk 800 G4, 32 GB RAM,
512 GB SSD plus external storage, Ubuntu LTS in the initial mini-PC plan.
The owner's subsequent clarification makes complete Windows support mandatory:
development, normal RED LOOP operation, paths, process/control and verification
must work on Windows. Windows acceptance has priority; Linux compatibility is
additional evidence and cannot substitute for it.
Final acceptance requires the real hardware and phone; it has not happened.

## Baseline and working rules

- Continue draft PR [#35](https://github.com/Redurbabat/RED-Loop/pull/35),
  branch `feat/local-orchestrator-v2`, baseline `55db0c0`.
- Original laptop checkout is preserved. This task uses an isolated clone in
  `RED-Dependencies/red-loop-work`; private data and OAuth profiles are not copied.
- PR #33 (Safari reliability) and #34 (RED ID pilot) remain independent.
- Existing SQLite jobs, scoped credentials, account-bound ChatGPT plan provider,
  model discovery and MCP names remain compatible. Live account/model/MCP tests
  reported by the owner are preserved; automated fixtures are separate evidence.
- No merge to main, production deployment, account-limit evasion, or signing
  identity creation. A model reply never proves code or tests succeeded.
- Each implementation slice needs requirements, acceptance tests, documentation,
  an explicit commit and a normal push. Check the remote head before pushing.

## Priorities and acceptance

| Priority | Deliverable | Acceptance |
| --- | --- | --- |
| P0 | Reproduce baseline, diagnose CI, fix actual failures | Windows tests/build/check/dry run pass; remote jobs observed for resulting SHA; Cloudflare failure identified from actual logs |
| P1 | Persistent agents/queue, bounded scheduler, manager, independent watchdog, continuation and context handover | Concurrent claim cannot duplicate; dependencies/priorities respected; terminal work survives restart without replay; pause/stop fences late results; usage limits pause the provider; budgets/no-progress stop loops; archived context retains stable agent identity |
| P2 | Official Codex/Claude execution in isolated worktrees and GitHub evidence | Real isolated fixture repo changed and tested; main/other worktrees protected; no merge/release authority; process failure/timeout cannot certify completion; CI pinned to exact commit |
| P3 | Official MCP SDK, remote authorization, file engine | Existing names pass subprocess tests; remote tokens audience/scope/revocation validated; uploads bounded; traversal/archives/injection fail closed; actual ChatGPT registration observed separately |
| P4 | Extend native SwiftUI app HOME/PROJECTS/AGENTS/CHATS/SERVER | Authenticated API, Keychain, live events/control/approvals/uploads; macOS simulator/build evidence; signing requires real Apple configuration |
| P5 | RED HOME API/dashboard and ecosystem adapters | Observed CPU/RAM/disk/service/backup data; per-service scopes and versioned interfaces; no changes to other repositories |
| P6 | Ubuntu/bootstrap/native or Docker, backups, VPN, updates | Repeatable installer preserves data; single service ownership; encrypted verified restore; explicit update approval/rollback; private administrative access |
| P7 | Cross-platform E2E/security/migration | Restart and recovery verified; real GitHub project/CLI runs; phone sees activity; mini-PC works with laptop off; no claimed hardware results without observation |

## Canonical documentation (avoid duplicate documents)

- Architecture: [docs/architecture.md](docs/architecture.md) and local runtime
  [docs/local-orchestrator.md](docs/local-orchestrator.md).
- Integrations: [INTEGRATIONS.md](INTEGRATIONS.md).
- State: [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md).
- Security: [SECURITY.md](SECURITY.md).
- Installation and migration: [local/deploy/README.md](local/deploy/README.md).
- Tests: [docs/test-report.md](docs/test-report.md) and
  [docs/ci-troubleshooting.md](docs/ci-troubleshooting.md).
- Open work: [KNOWN_ISSUES.md](KNOWN_ISSUES.md), [NEXT_STEPS.md](NEXT_STEPS.md).

## Final acceptance scenario

An authorized ChatGPT app or native phone request creates a durable project.
The manager plans; distinct agents edit distinct branches and present observed
tests/commits/PRs. Follow-ups and context rollover happen within budgets. Real
usage limits pause work. The phone displays events. Restart preserves completed
work. Privileged external actions follow explicit policy. The laptop can be off.
Until every link has actual evidence, this mission remains active.
