# Manager planning, repository registry and isolated worktrees

This slice connects official SDK planning to the durable core and prepares actual
Git worktrees. An optional [structured coding lane](coding-source-edits.md) now
applies host-validated source edits using separate tool-free coding workers.
It does not execute repository test commands, push worker results or create
worker PRs. A separate [owner commit API](coding-git-commits.md) records actual
verified local commits without approving tasks. The original account-bound plan
provider, model discovery and managed-chat tools remain available.

## Private configuration

Create an owner-only JSON file in the ignored private data directory, mapping
approved GitHub slugs to **existing full local clones**, for example:

```json
{"owner/project":"/home/red/projects/project"}
```

On Windows use escaped backslashes or forward slashes in JSON. Set
`RED_LOOP_REPOSITORIES_FILE` to the absolute file path in the protected local
configuration. Never supply filesystem paths from a model message or upload.
Do not commit this file. The server accepts only mapped repositories; it never
automatically clones an arbitrary URL supplied in a prompt.

For optional SDK managers set an explicitly available
`RED_LOOP_CODEX_MANAGER_MODEL` and/or `RED_LOOP_CLAUDE_MANAGER_MODEL`.
Claude additionally requires an explicit `RED_LOOP_CLAUDE_MANAGER_BUDGET_USD`
(positive, at most 100). No default paid API key or fallback is introduced.
The subprocess environment allowlist excludes server/GitHub/vault tokens and
API keys. Use official existing account authentication on the service host;
actual model eligibility/credits and account acceptance must be checked there.
This task has not logged into, transferred credentials for, or run a live model
through these new managers.

Managers run in a fresh private empty planning directory and receive a bounded
host-generated snapshot: repository slug, branch, commit, tracked-file status
and observed time, without source or configuration contents. Codex's named manager
permission profile denies filesystem root and permits only the empty planning
directory as read-only. Shell/JS/subagent/apps are disabled, with no tool
network/search and empty
MCP/app configuration. Claude planning has no built-in tools, denies all tools,
strict empty MCP configuration, no project/user setting sources, disabled
unmanaged hooks and a bounded turn/dollar budget. Host-managed policies still
apply. Before starting a Codex thread, a separate read-only official app-server
`config/read` probe validates the effective manager profile, disabled tools and
empty MCP configuration. A loaded legacy `sandbox_mode` would override the named
profile, so it causes `blocked_configuration` before any model call. Probe
timeout, cancellation, malformed output or unverifiable configuration also
block planning; raw config is never exposed in errors/logs. No user config is
rewritten and no login/token-refresh RPC is issued. The probe child process tree
is terminated after the bounded read. The real pinned CLI passes this check with
an empty temporary credential-free configuration in automated tests.
A planner configuration is not proof of real sandbox behavior: live
acceptance remains required before relying on the integration operationally.

## Planning API

Only the owner token can create, apply, stop or release manager plans. Read
credentials can inspect persisted plans and reports. Owner operations:

- `POST /api/v1/manager-plans`: `confirmed:true`, stable `requestId`, `title`,
  `goal`, approved `repository`, a `codex/...` development `branch`, and `mode`.
  Modes: `manual`, `codex`, `claude`, `codex_claude_review`,
  `claude_codex_review`. Only configured SDKs appear in status.
- Manual mode also supplies `plan:{summary,tasks}`. Each task has a unique
  `key`, `title`, observable `acceptance`, supported `role`, `priority` 0–100
  and acyclic `dependencies`. At most 50 tasks.
- Model modes propose the same validated structure. Cross-review modes invoke
  the other configured provider independently. A rejected review cannot apply.
- `POST /manager-plans/:id/apply` with `confirmed:true` atomically creates one
  **paused** job, preserves task roles and writes the audit event. Stable plan
  identity prevents duplicate application, even across retries.
- `POST /manager-plans/:id/action` with `confirmed:true,action:"stop"` fences
  late SDK results. Applied jobs use existing project controls.
- `GET /manager-plans`, `/manager-plans/:id` and `/manager-plans/:id/report`
  show actual persisted states, session IDs, initial commit, task approvals,
  stored GitHub observations and host evidence. A model success is insufficient
  for completed work. Empty evidence is returned as empty, never invented.
- A usage limit pauses that manager provider; owner release is
  `POST /manager-providers/release` with `confirmed:true,provider:"codex"|"claude"`.
  Failed plans are never replayed automatically after release.

At most one plan is generated at a time. Chats, manager calls, queued worker
turns and advisory requests share the SQLite-backed global concurrency count.
Known account-bound plan-provider holds also block the same account's managed
chats and queue, including model changes. Manager SDK account identity is not
yet independently mapped to the plan-provider identity; manager holds therefore
conservatively cover their configured provider rather than claiming a verified
cross-product account binding.

## Actual Git workspace preparation

Owner `POST /api/v1/runs/:id/workspace` takes `confirmed:true` and an exact
40-character `baseCommit`. The job/run must be authorized and active or queued.
The host creates a real Git worktree in its private directory with a generated
`codex/loop-<run UUID>` branch. Neither target path nor branch is model-controlled.
Each run gets a different branch/path; main and other agents remain untouched.
`GET /runs/:id/workspace` verifies current branch, commit, common Git directory
and tracked-file status against the saved mapping. Retrying a successful create
returns that same workspace; changing its base is rejected.

Worktree creation is an external side effect: persist `preparing` before Git,
record `ready` only after verification, and preserve ambiguous failures. Never
delete work or retry a partially created branch blindly. Owner reconciliation
is `POST /runs/:id/workspace/reconcile` with `confirmed:true`, and accepts only
the unchanged expected initial commit/branch. Unexpected edits need manual
inspection; no automatic cleanup/reset/remove is included.

Git uses a constrained environment, disabled hooks/fsmonitor, neutralized local
executable filters, no credential helper/prompts, no implicit LFS/lazy fetching,
and no submodule recursion. Local config includes and separate worktree config
are refused because they could enable previously unseen executable filters on
an agent branch. Use a separate clean checkout instead of weakening this check.
Git path checks protect host operations; a worktree alone is **not** an OS sandbox
for future arbitrary test/coding processes. That process boundary is still P2.

Do not migrate saved absolute worktree/registry paths unchanged to another host.
Archive source work/commits separately, reauthorize the target repositories and
recreate/reconcile working environments during migration. No personal data,
OAuth profile or unrelated repository is copied by this module.

## Official MCP transport

`local/mcp.mjs` now serves through official `@modelcontextprotocol/server` 2.4.0
`McpServer`, JSON-schema validation and `serveStdio`, with a 1 MiB buffer limit.
The existing tool names and scoped HTTP credentials remain compatible. Added
read tools expose observed status/agents/progress/audit/inbox. The SDK serves
older clients from the same factory; regression initialization now supplies the
standard client info/capabilities. Actual SDK client-to-server subprocess tests
cover reader and reporter, invalid input, write gating and real authenticated
loopback HTTP. This is local stdio, **not** remote OAuth or `@RED LOOP` acceptance.

Primary references: [Codex SDK](https://learn.chatgpt.com/docs/codex-sdk),
[Codex permissions](https://learn.chatgpt.com/docs/permissions),
[Codex app-server](https://learn.chatgpt.com/docs/app-server),
[Claude SDK](https://code.claude.com/docs/en/agent-sdk/typescript),
[MCP stdio](https://ts.sdk.modelcontextprotocol.io/v2/serving/stdio.html).
