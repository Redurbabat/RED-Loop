# Next steps

Follow MASTER_PLAN.md priorities. After P0 push, observe resulting GitHub and
Cloudflare runs at the exact SHA, inspect failures, and fix causes without
disabling tests. Preserve passing baseline and unrelated PRs.

P1 queue/runner/watchdog/context foundations are implemented and pass 25 new
automation tests (54 local / 253 total). Remaining P1 manager/provider work and
P2 isolation must now connect these tested interfaces. Keep the following
requirements as acceptance constraints:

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
