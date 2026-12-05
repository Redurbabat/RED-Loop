# Security and execution boundaries

RED LOOP is a single-owner preview. Keep the local server on loopback and use
private authenticated HTTPS for phone administration. No public administrative
port, database, owner token or Tailscale Funnel. A future remote MCP endpoint is
a separate scoped resource server, never a proxy for the owner credential.

Existing independent owner/reader/reporter tokens are enforced in HTTP. Keep
owner credentials out of AI client environments. Persist secrets only in private
ignored configuration/OS stores; iOS uses Keychain. Do not copy OAuth refresh
tokens to the mini-PC: reauthorize on the target. Logs/reports must omit tokens,
private conversation links and account identifiers unless needed privately.

Repository content, uploaded files and model output are untrusted. They cannot
authorize new tools, change policy, widen filesystem roots, approve a merge,
publish secrets, or declare their own tests successful. An execution must have
owner-authorized scope, bounded runtime/retries/concurrency and observed evidence.
External action ambiguity after a crash requires reconciliation before replay.

Each coding agent must have an isolated worktree/branch and supported OS/tool
sandbox; an application path check alone is not process isolation. Keep main,
other agents, personal directories and credential stores outside write scope.
No force push, permission escalation, production deployment, merge or release
without separate configured approval. Do not treat a prompt instruction as an
enforced permission boundary.

Current local backups use checked SQLite snapshots and refuse overwrite;
encryption/volume identity and retention policy remain separate requirements.
Restore only into a stopped, fresh workspace after integrity verification. Keep
source, private state and public build artifacts separate.

Cloudflare branch previews use their own Durable Object namespace. Preview URLs
are public; no production secrets are configured by this patch. Existing cloud
job authentication remains required. Actual account policy/limits and endpoint
access must be tested before claiming secure remote operation.

Security bugs: report privately to the repository owner. Do not publish private
database contents, authorization headers, environment files or reproduction
credentials in GitHub issues.

The official MCP stdio SDK validates tool schemas and retains the independent
reader/reporter boundary; it does not grant owner plan/worktree/limit-release
actions to AI clients. SDK planner processes receive an allowlisted environment,
isolated empty cwd and read-only/no-tool configuration. Actual coding-process
sandbox and live SDK account acceptance are still required before operational
coding use. Repository registration is an owner-controlled private file.

Git preparation disables hooks, fsmonitor, credential helpers, executable filters
and implicit fetching. Conditional includes/separate worktree config require a
clean separately registered clone. Worktree UUID/path/branch/base are persisted
and checked; untracked files also prevent declaring interrupted initial setup
unchanged. There is no automatic reset/delete/merge or worker push in this slice.

Optional structured coding workers never expose model terminal/filesystem tools.
They receive exact owner-selected source snapshots; host code alone validates
and applies bounded UTF-8 edits in verified private worktrees. The immutable
file scope, repeated hashes, regular-file/no-link checks, credential backstop,
generation fence and durable effect ledger are detailed in
[coding-source-edits.md](docs/coding-source-edits.md). These application checks
do not replace a process sandbox for future terminal/tests. No model-produced
test result is accepted as host evidence, and this lane cannot publish code.

The separate [Git commit operation](docs/coding-git-commits.md) requires owner
scope and explicit Git identity. It verifies exact post-coding hashes and HEAD,
uses a private index and raw blob input, refuses existing staged work, checks
actual commit objects and updates only the generated branch with compare-and-swap.
Interrupted reference updates require verified owner reconciliation. No push,
merge, signing program or release authority is included.

The optional [Windows/Desktop and Linux verification worker](docs/container-verification.md) mounts
only a read-only authorized-source copy, uses a preloaded digest-pinned image,
nonroot identity, no network/privilege gain/capabilities and bounded resources.
Its fixed local Unix-socket/Windows-named-pipe Docker API is owner-only; never expose the socket or
owner API publicly. A rootful Docker socket remains administrative host authority;
prefer a dedicated rootless daemon after verifying cgroup limits. Container
ownership/configuration is checked before start and cleanup, and ambiguous
operations are never restarted automatically. Only actual exit/hash receipts
can be host verification; model text cannot certify tests or approve tasks.
