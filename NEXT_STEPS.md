# Next steps

Latest fully observed remote success: `aff0b05` (Windows/Linux, full browser/web,
iOS simulator/archive, Android, Cloudflare Preview and GitGuardian). Windows is
mandatory per the owner's latest clarification. [Container verification](docs/container-verification.md)
now has native Windows Desktop named-pipe/path support, eight controlled-runtime
tests, shared source/hash evidence and independent cleanup. Final full Windows
suite 301/301 and all three real Windows Desktop scenarios pass. At `562e943`,
both Windows/Linux local CI pass, including real Linux containers 3/3. Follow the
remaining web/iOS checks for that SHA. Native Windows-tool execution and Windows
boot/login acceptance remain distinct; Linux guest results cannot replace them.

Latest implemented slices: P0 fixed and all remote checks passed at `d4e10ec`;
queue/watchdog/context at `bc77b9d` passed full remote Windows/Linux/web/iOS/
Android plus Cloudflare Preview. Five manager planning modes, official MCP
stdio, shared request capacity/provider holds, safe registry inspection and real
isolated worktree creation are now implemented and locally tested. See
[manager/workspace setup](docs/manager-workspaces.md).

Immediate remaining P2 work:

The optional [controlled source-edit lane](docs/coding-source-edits.md) now
connects tool-free SDK generation to real authorized worktree changes and
durable effect/session records. It always stops at owner review. Its complete
local/remote acceptance passed; live SDK account/model acceptance remains open.
The following [owner-only Git commit operation](docs/coding-git-commits.md)
records/verifies actual parent/tree/commit objects and supports explicit adoption
after an interrupted reference update. It does not publish or approve a task.

- Connect optional **coding** SDK executors to saved worktrees using an enforced
  OS sandbox and a stripped environment; keep manager toolsets read-only.
  Claude's sandbox must fail closed on unsupported Windows hosts; do not fall
  back to an unrestricted shell.
  For verification, prefer a separately configured local Linux container worker:
  copy only exact authorized source files to a private read-only snapshot; pin a
  preloaded image by digest, disable pulling/network/capabilities/privilege gain,
  enforce nonroot UID and CPU/RAM/PID/time/output limits, and never mount Git,
  service state or the Docker socket into the container. Persist container
  identity/labels before start, stop only verified owned containers on timeout,
  and connect independent watchdog cleanup after a host-process crash. Run a
  real Linux CI container fixture before claiming sandbox acceptance. The
  Windows Docker Desktop is now running and its named pipe/cgroup capability
  check passed. Use actual Windows Desktop acceptance; do not silently run an
  unrestricted host shell or call Linux guest tests native Windows-tool evidence.
- Persist actual SDK session IDs per logical session, feed structured rollover
  context, and observe SDK completion/cancellation/usage-limit events. Verify
  account identity before resuming; do not infer shared accounts from model names.
- Run explicitly approved verification commands inside isolation; collect actual
  exit codes, changed files, commit ancestry and exact GitHub CI/PR evidence.
  Extend the local commit operation with controlled push/PR creation on generated branches, with secret
  scanning and separate merge/release approval.
- Let the manager staff/supervise the applied plan through a bounded owner
  execution policy and use independent evidence for further assignments. Current
  plan application deliberately creates paused jobs; it is not an end-to-end
  coding manager yet.
- Observe CI for the next pushed SHA and fix any Linux/Windows failures. Preserve
  the passing original account/model/MCP paths and the untouched original checkout.

Follow MASTER_PLAN.md priorities. After P0 push, observe resulting GitHub and
Cloudflare runs at the exact SHA, inspect failures, and fix causes without
disabling tests. Preserve passing baseline and unrelated PRs.

The initial queue foundation passed 25 new automation tests at `bc77b9d`.
The manager/MCP/worktree slice passed 273 Node tests (74 local), including
the additional shared-provider hold test. Coding executors and ongoing manager
supervision must now connect these interfaces. Keep the following requirements
as acceptance constraints. A new physical-directory-identity regression brings
the suite to 274/75 local; the Windows correction passed full remote checks at
`5708600`. Effective Codex manager configuration checks add five more tests:
the full suite now passes 279/279 locally (80 local). Continue observing the
exact next pushed SHA:

1. Versioned SQLite agent registry and durable queue using existing project/job
   identifiers; idempotent assignment, priority/dependency selection, atomic
   claims and configurable concurrency independent of agent count.
2. Explicit owner execution policy and bounded provider turns; manager plans
   separately from coding; verified results enter review, never automatic merge.
3. Pause/stop/cancellation fencing, process/session identity and leases;
   independent watchdog and recovery mark ambiguous external effects uncertain.
4. Automatic follow-up only on meaningful outstanding work, finite attempts,
   project runtime/turn budgets and no-progress detection. Quota failure opens
   a provider-wide pause rather than rotating sessions to evade account limits.
5. Persisted logical agent, archived sessions, structured context/branch/commit/
   changed files/test evidence/errors/open tasks; context rollover never resets
   account budgets. Tests must cover crashes and late responses.

P2 onward: official provider SDKs/CLI, isolated worktrees and tool permissions,
official MCP transport and remote OAuth/file engine, native app, RED HOME,
install/backup/VPN/update and physical end-to-end acceptance in that order.
