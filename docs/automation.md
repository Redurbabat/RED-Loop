# Durable local execution

This slice extends the existing SQLite jobs; it does not replace account login,
the plan provider, model discovery, manual jobs or existing MCP tool names.
Actual autonomous coding and model-driven manager modes require the following
provider/worktree slice. The default text executor submits one bounded model
turn for owner review. It has no shell or GitHub write tools, and never treats
model claims as passed tests or completed tasks.

## Explicit opt-in and policy

The HTTP service always exposes authenticated agent/run status. Execution stays
off unless `RED_LOOP_AUTOMATION=1` and an existing chat provider is configured.
Default concurrency is two globally, one per provider. Configure
`RED_LOOP_MAX_CONCURRENT` (1–16) and `RED_LOOP_PROVIDER_CONCURRENT` (at most the
global limit). The runner stops claiming below 512 MiB available memory.
Registering 500 agents does not create 500 model requests.

Only the owner token can configure policy, register/control agents, enqueue
tasks, reconcile ambiguity or release a provider hold. Reader/reporter can read
status but cannot authorize execution. Keep the owner credential out of MCP AI
clients. Use the private same-origin API; tokens belong in authorization
headers, never URLs or command history.

Sequence (owner uses the latest job revision after each mutation):

1. Create a normal paused job with repository, branch, goal and acceptance tasks.
2. `POST /api/v1/jobs/:id/automation`: `confirmed:true`, `revision`, `provider`
   from status, optional `maxTurns` (1–50, default 8), `maxRuntimeSeconds`
   (1–86400, default 1800), `maxStagnant` (1–5, default 2), `contextChars`
   (1000–100000, default 16000). Mode names are reserved for manager adapters;
   the current default runner is text-only, not a Codex/Claude coding manager.
3. `POST /api/v1/agents`: `confirmed:true`, stable `requestId`, `name`, `role`
   and the exact configured `provider`. This returns a durable UUID.
4. Start the job through its existing `/action` route.
5. `POST /api/v1/jobs/:id/enqueue`: `confirmed:true`, stable `requestId`,
   `revision`, `taskId`, `agentId`. Retries return the same run; conflicting
   payloads and duplicate live assignments fail.
6. Inspect `GET /api/v1/runs`, `/runs/:id`, `/agents`, `/agents/:id`, `/status`
   and the existing `/events`. A finished model turn enters task/run `review`.
   The existing owner approval records `done`; it is never model-authorized.

`POST /api/v1/agents/:id` takes `confirmed:true` and `pause|resume|stop`.
Project pause, global pause and stop atomically fence active generations.
Queued work pauses/resumes with the same run ID. Interrupting an in-flight
external action marks it `uncertain`: cancellation does not prove that a
remote effect was undone. Inspect actual provider/process/repository state,
then `POST /runs/:id` with `confirmed:true` and a concise `note`. This closes
the old ambiguous attempt; explicitly reopen/reassign through the existing
job flow. Never use reconciliation as an automatic retry.

## Scheduling, continuation and recovery

Schema migration 1 adds agent registry, request mappings, owner policies, runs,
sessions, turns and provider holds in a single transaction. Existing project
and task UUIDs remain canonical. Claims use `BEGIN IMMEDIATE`, task priority,
approved dependencies, one active turn per agent, global/per-provider limits,
a persisted worker ID and a generation/lease fence. Different SQLite handles
cannot claim the same run. Runtime budget includes queue time.

The runner has an independent timeout even when an executor ignores abort.
Graceful shutdown, expired lease, provider ambiguity, pause and stop prevent
late success from overwriting newer state. Completed work never replays.
Unstarted queued work can be selected after restart if execution is still
explicitly enabled and the original authorization/budget remains valid.

The executor interface returns `continue|review` and a summary. The optional
host verifier independently observes progress/commit/files/tests/errors and
returns a SHA-256 progress fingerprint. Varying model prose alone is no
progress. Repeated unchanged evidence blocks the run, and round/runtime budgets
remain absolute. A continuation reuses stored task/acceptance/open-work context;
the default text executor always chooses review rather than inventing code work.

Context rollover archives full sessions and their turns. A new session retains
the logical agent/project/task IDs, original assignment, branch, observed commit,
decisions, changed files, tests, errors and remaining tasks. Input history is
bounded; an assignment that cannot fit the configured budget is blocked before
calling a model. Provider context errors get at most three sessions and consume
the same round budget. No rollover clears usage limits.

Usage/request limits persist a provider hold. For account-bound ChatGPT/Codex/
Claude keys the hold covers the account across model names. Owner release via
`POST /api/v1/providers/release` (`confirmed:true`, `provider`) is required;
there is no automatic account rotation, fallback or repeated request loop.

## Independent watchdog

Run from the same repository and protected configuration:

```sh
node --env-file=red-loop-local-data/local.env local/watchdog.mjs --once
node --env-file=red-loop-local-data/local.env local/watchdog.mjs
```

The second command runs every ten seconds independently of the server process.
It requires an existing database, verifies SQLite quick integrity, fences expired
claims, and reports observed memory/disk/uptime/CPU count. Unobserved network,
CI and backup probes are explicitly labeled; they are not fabricated successes.
The optional reviewed `local/deploy/red-loop-watchdog.service` is a separate user
unit with CPU/memory limits. Existing server `Restart=on-failure` controls service
recovery. The watchdog never restarts or resubmits an ambiguous external action.
Do not install the sample unchanged when the actual repo/Node paths differ.

## Verification and limitations

`node --test tests/local-automation.test.mjs` covers actual SQLite connections,
an abruptly exiting child after a recorded submission, independent recovery,
late-response fencing, durable limits/identity, priority/dependencies, API scopes,
bounded continuation/context and controlled executor timeout. These are controlled
providers, not live model or physical mini-PC acceptance. No CPU-percentage,
network reachability, GitHub CI or encrypted backup certification is implied by
the watchdog's basic host report. Additional probes remain in the master plan.


## Always-on events

See [Always-on events](always-on.md) for optional event-driven wake rules, exact authorization, setup and limits.
