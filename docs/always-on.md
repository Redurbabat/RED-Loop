# Always-on events (local v2)

Additive implementation of the [always-on agent pattern](https://claude.com/resources/articles/building-always-on-agents). The existing SQLite queue, runner, provider limits, context handover, watchdog and coding approval gates are unchanged.

## Activate

Set RED_LOOP_AUTOMATION=1 and RED_LOOP_ALWAYS_ON=1 in the protected local.env and configure the existing text provider. Start with npm run local:configured. For GitHub events use the existing read-only monitor (RED_LOOP_GITHUB_POLL_SECONDS, minimum 300). Default is off. No Redis/Postgres or public inbound port is required.

## API (owner-only mutations)

- GET /api/v1/always-on: rules, latest 100 event records, status.
- POST /api/v1/always-on: confirmed=true, requestId, jobId, revision, agentId, taskIds (1–20 exact pending UUIDs), trigger, expiresInHours (1–720, default 24). For timer only: intervalSeconds (300–86400, default 1200).
- POST /api/v1/always-on/:id: confirmed=true, version, action=pause|resume|stop.
- POST /api/v1/always-on/:id/signal: confirmed=true, requestId; manual rules only, stable IDs idempotent.

Triggers: timer, github_change, github_failure, manual. GitHub rules consume existing persisted read-only snapshots, not untrusted external events. First observation sets baseline; timestamp-only changes are ignored. Missed timer intervals coalesce into one wake. Pause stops future dispatch, not already queued/in-flight work: use existing job pause/stop for that. Resume resets baseline without extending expiry.

## Authority and reliability

Rules bind the exact project goal/repository/branch, agent, tasks and execution policy. Changed authority requires a new rule. No arbitrary future prompts or tools, only the existing bounded manual/text runner. An event and queue insertion share one SQLite transaction. A task cannot be automatically retried once another run intervenes. Only one new task per project while any task is queued, active or awaits owner review. Dependencies must be approved. An ignored event records its reason without calling a model. Exhausted means the authorization is consumed, not work verified. Archive caps fail closed (500 rules, 100 active/paused, 10,000 events). The existing inbox is the durable outbox for dispatched/blocked/expired notifications; delivery to mobile is not claimed.

## Test

Run node --test tests/local-always-on.test.mjs and npm run test:local. Verify Windows/Linux CI and actual host restarts before unattended use. No provider call, installation, deployment or physical 24-hour test is included. Direct signed webhooks, native iPhone push, autonomous manager staffing, new task generation, encrypted backups, external publishing and retention/export remain separate work. No automatic commit/push/merge/deploy is added.

## Dashboard

The local web dashboard includes an Always-on panel. Load existing jobs and agents, select exact pending tasks, select a trigger and expiration, and confirm the rule. Review its state, next timer and recorded event history. Pause/stop a rule or signal a manual event there. The existing owner-only provider policy and agent setup remain prerequisites. New setup files default both automation switches to off; existing files are not overwritten.

## Evidence, provider limits and MCP

A queued wake event stores an immutable, bounded context linked to its run. Agent session handover carries the trigger, time and (for GitHub triggers) observed commit SHA and failing CI names as **data**, not new instructions or authority. The run deadline is capped by the rule's original expiry. Provider holds suppress new wake dispatches until the owner releases the hold; suppressed events are recorded and not replayed. A GitHub failure rule fingerprints failure evidence, so unrelated passing checks do not trigger another dispatch. `loop_list_always_on` exposes read-only rules and recent events through the existing authenticated MCP adapter; rule mutations remain owner HTTP/dashboard actions only.

## Official Claude/Codex SDK wake reviewers

A local model is optional. In the protected configuration, set both automation switches to 1 and configure one or both of RED_LOOP_CLAUDE_WAKE_MODEL (plus explicit RED_LOOP_CLAUDE_WAKE_BUDGET_USD from 0.05 to 5 USD per request) and RED_LOOP_CODEX_WAKE_MODEL. Use your authorized account and an eligible model; no credential is added to the repository or forwarded from the server environment. Claude's configured per-request SDK budget is not a hard account-wide spending cap. Codex uses the existing account limits; no automatic provider switching occurs. 

The configured provider keys are claude:wake:<model> and codex:wake:<model>. Register an agent and set its job's manual-mode execution policy to the exact same provider key. Rules can use any explicitly configured wake provider; switching an agent or policy invalidates prior authority. The new SDK workers claim only persisted wake-event runs, not arbitrary manual queue entries or coding runs. They reuse the existing tool-denied, isolated planner adapters, output a bounded report, and always enter owner review. No file edits, GitHub writes, tests, or external actions are authorized by the report. Existing account holds and global concurrency continue to apply. A real account/SDK smoke test is required before unattended operation.

## Disable and budget changes

Disabling RED_LOOP_ALWAYS_ON blocks new wake dispatches and prevents the production text runner from claiming previously queued wake work. Existing normal manual jobs remain eligible; the isolated coding lane never claims wake runs. Turning the service back on does not reset original run deadlines. The SDK request-budget grant is bound both to rule authorization and to each queued run; changing it requires a new authorization and old queued work is blocked for owner review rather than executed with different limits. Older SDK wake authorizations without a grant also require reauthorization. A provider grant is not a credential and does not represent an account-wide spending cap. GET /api/v1/jobs/:id/automation exposes the current job revision, tasks and policy to authenticated readers; only the owner may configure it.

## Dashboard setup and private report export

The owner can now register a wake agent directly in the dashboard without a model request, inspect and configure the selected job's manual execution policy, and choose a compatible provider. Saving a policy changes the whole job and can invalidate prior rules; it requires separate confirmation. The rule form still requires the exact task selection and authorization. Filters, counts and empty states show the current rule inventory. The JSON report is generated in the browser from the authenticated list response (all rules and the latest 100 events); it includes private project data but not the access token. It is not a full archive or proof of execution. Disconnect clears displayed data and pending form state.

## Independent host health

The separately running watchdog persists sanitized observations in SQLite, retaining one latest sample per minute for up to 24 hours. GET /api/v1/host-health and the read-only MCP tool loop_get_host_health return the latest report plus at most 60 recent minute samples. The normal status route and dashboard show the latest observation and its age-based state. Missing observations are unknown; observations older than 45 seconds are stale; SQLite integrity failure is critical; less than 512 MiB available RAM or less than 2 GiB available disk (or unknown metrics) produces a warning. These are fixed operational thresholds, not a full hardware diagnostic. Network and backup remain explicitly unobserved. No tasks, tokens, file paths or model content are retained in these reports. The health CLI reports Always-on configuration separately from local chat configuration and reports watchdog state without claiming a live model test.

## Validation ledger

See [Always-on implementation and test inventory](always-on-progress.md) for the tracked implementation groups, new test cases and remaining acceptance requirements.

## GitHub monitoring under failure

The monitor performs an immediate startup observation and at most three eligible checks per polling cycle. Repository-specific errors no longer block unrelated ready jobs: retry deadlines and exponential backoff (up to one day for local retry calculation) are persisted per job. Provider-wide quota or authentication errors pause all GitHub observations for at least one hour, respecting valid longer Retry-After/rate-limit-reset metadata (bounded at seven days). This cooldown survives restart. A 403 with a positive known quota and no retry metadata is treated as repository-specific; ambiguous 403s remain conservative. Successful checks clear the corresponding retry state. The dashboard exposes due/retrying counts and global backoff without storing raw response bodies or tokens. A monitor is still intended to run in a single server process; this is not a distributed polling lease. Existing revision and pause checks prevent stale in-flight evidence from updating changed jobs.

The same persisted GitHub retry state is used by owner-triggered manual GitHub checks, even when automatic polling is disabled. An owner action cannot bypass an active provider or per-project cooldown. Manual and automatic observations share the existing in-process concurrency guard; local storage errors are reported separately from GitHub request failures. No change to repository write permissions is made.

## Scheduler recovery and complete event archive

Each due rule runs in a separate SQLite transaction. An unexpected rule failure rolls back that rule and is reported by rule ID; unrelated rules continue. The dashboard distinguishes starting, ready, degraded, stale (more than three polling intervals, minimum 15 seconds) and disabled scheduler states. Failed rule IDs and consecutive failure counts are process-local diagnostics, not authorization changes. A failed rule is eligible for a later retry within its original authorization. GET /api/v1/always-on/archive returns up to 200 retained event records; GET /api/v1/always-on/archive/:cursor returns older records using the exclusive nextCursor. The read-only MCP tool loop_get_wake_archive provides the same pagination. The browser export downloads the entire retained archive (up to 10,000 events), fails rather than silently emitting an incomplete file, and excludes events added after the first page. The rules and status included in the export are a separately observed snapshot, not a transactionally consistent copy of the full database. No archive data is deleted or sent externally.

Dashboard exports retain the actual timestamp of the last accepted rule-list response. Overlapping refresh responses are sequence-fenced to prevent an older response from replacing newer data. Browser acceptance covers a multi-page archive and malformed pagination; MCP SDK acceptance covers read-only archive access.

## Explicit authorization revocation

The owner may issue action=revoke on an active or paused rule, or any rule with queued, paused or running work. Unlike stop (which stops future dispatch only), revoke atomically disables future dispatch and fences existing work authorized by that specific rule. Unclaimed work becomes stopped and its queued task returns to pending without deleting the historical run or event. Previously claimed work becomes uncertain and requires owner reconciliation; a request already sent to a provider may still incur usage. Reviewed/completed results and unrelated manual or coding work are not modified. This action also works after a rule expires or exhausts its task list and when the scheduler is disabled. The owner dashboard offers a separate confirmation and shows revocable run counts.
