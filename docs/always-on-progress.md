# Always-on implementation and test inventory

Scope: stacked draft PR [#36](https://github.com/Redurbabat/RED-Loop/pull/36) on the local orchestrator v2 branch. This is a count of implemented work groups and newly added test registrations, not a claim of 100 product features or of passing all checks. Parameterized cases run as separate Node tests. Existing MCP acceptance assertions were extended but are not counted as new test registrations.

**30 functional / reliability groups + 77 new regression test cases = 107 tracked work items.** The browser cases are counted once per test definition, not once per browser. Tests count as authored until the exact branch head passes CI.

## Functional and reliability changes (30)

| # | Implemented group | Source |
| --- | --- | --- |
| 1 | Durable SQLite rule and event storage | `local/always-on.mjs` |
| 2 | Explicit server opt-in and safe defaults | `local/server.mjs`; `local/setup.mjs` |
| 3 | Bounded recurring timer and missed-interval coalescing | `local/always-on.mjs` |
| 4 | GitHub snapshot-change trigger | `local/always-on.mjs` |
| 5 | CI failure trigger with failure-only fingerprint and baseline | `local/always-on.mjs` |
| 6 | Idempotent manual trigger | `local/always-on.mjs` |
| 7 | Exact task, agent, project and policy authorization | `local/always-on.mjs` |
| 8 | Rule pause, resume, stop, expiry and optimistic versions | `local/always-on.mjs` |
| 9 | Atomic event and queue transactions with restart deduplication | `local/always-on.mjs` |
| 10 | Project backpressure, dependency checks and one-use task permissions | `local/always-on.mjs` |
| 11 | Bounded rule, event and authorization lifetimes | `local/always-on.mjs` |
| 12 | Durable trigger and observed GitHub evidence in session handover | `local/always-on.mjs`; `local/automation.mjs` |
| 13 | Provider-hold enforcement before wake dispatch | `local/always-on.mjs` |
| 14 | Authenticated owner-only mutation API and reader/reporting scope | `local/server.mjs` |
| 15 | Owner dashboard for rule creation, lifecycle and event outcomes | `local/always-on-ui.mjs`; `local/index.html` |
| 16 | Read-only Always-on MCP tool | `local/mcp.mjs` |
| 17 | Tool-free Claude SDK wake reviewer with explicit request budget | `local/wake-sdk.mjs`; `local/server.mjs` |
| 18 | Tool-free Codex SDK wake reviewer without a local model | `local/wake-sdk.mjs`; `local/server.mjs` |
| 19 | Distinct SDK review lanes, shared provider holds and concurrency | `local/automation.mjs`; `local/runner.mjs` |
| 20 | Global Always-on disable fence for queued work, separate coding lane | `local/automation.mjs`; `local/runner.mjs`; `local/server.mjs` |
| 21 | Budget grant binding to rule and queued work, fail-closed on change | `local/wake-sdk.mjs`; `local/always-on.mjs`; `local/automation.mjs` |
| 22 | Owner agent registration form with idempotent request ID | `local/always-on-ui.mjs`; `local/index.html` |
| 23 | Read-only execution policy API and confirmed policy configuration UI | `local/automation.mjs`; `local/server.mjs`; `local/always-on-ui.mjs` |
| 24 | Rule filtering, status counts, empty states and disconnect cleanup | `local/always-on-ui.mjs` |
| 25 | Private, user-initiated browser JSON report export | `local/always-on-ui.mjs` |
| 26 | Independent watchdog observations stored with bounded history and timestamp validation | `local/host-health.mjs`; `local/watchdog.mjs` |
| 27 | Explicit unknown/stale/critical/low-memory/low-disk health assessments | `local/host-health.mjs` |
| 28 | Host metrics and recovery state in dashboard | `local/dashboard.mjs`; `local/dashboard.css`; `local/index.html` |
| 29 | Read-only host health API, MCP and health CLI integration | `local/server.mjs`; `local/mcp.mjs`; `local/deploy/health.mjs` |
| 30 | Codex CLI cleanup waits for process close before authorizing model work | `local/codex-policy.mjs` |

## New test registrations (77)

### tests/local-always-on.test.mjs — 22

- feature disabled without explicit opt-in
- timer coalesces downtime and waits for owner approval
- manual signal is idempotent and cannot bypass project pause
- GitHub failure establishes baseline and ignores timestamp-only updates
- changed policy invalidates earlier authorization
- pause, resume, expiry and optimistic version checks
- two SQLite connections and restart cannot replay a due timer
- overlapping rule cannot run the same task twice
- HTTP exposes read-only status and rejects non-owner mutations
- provider hold does not consume an authorized task or enqueue model work
- failure trigger ignores unrelated successful checks and hands durable evidence to the agent
- run deadline cannot extend beyond the rule authorization expiry
- multiple explicitly configured providers remain bound to exact agent and policy
- wake-only claim rejects ordinary manual queued work
- disabled wake SDK provider does not keep authorizing new dispatch
- disabled always-on lane cannot claim previously queued wake work
- normal work remains claimable when the wake lane is disabled
- grant change invalidates an undispatched rule
- queued wake work cannot run with a changed SDK grant
- matching SDK grant permits the original bounded review
- invalid provider grants and conflicting worker modes fail closed
- execution policy can be read but not changed by reader/reporter credentials

### tests/local-wake-sdk.test.mjs — 35

- wake SDK configuration is empty by default
- Claude and Codex wake lanes have distinct provider keys
- orphan Claude budget is rejected
- mismatched planner kind fails closed
- mismatched planner model fails closed
- tool-free executor always returns a review outcome
- wrong provider cannot execute SDK request
- aborted request never invokes planner
- SDK quota error is propagated to existing runner hold mechanism
- Claude SDK grant identifies the exact approved request budget
- Codex SDK grant does not invent a monetary spending limit
- malformed or out-of-range SDK grant fails closed
- 11 distinct rejected Claude budget inputs (missing, empty, NaN, Infinity, zero, below minimum, above maximum, hex, exponential, negative, whitespace)
- 2 accepted boundary budgets (0.05 and 5 USD)
- 4 invalid model identifiers (space, traversal-like, too long, newline)
- 6 invalid structured review outputs (null, empty object, blank, oversized, wrong type, extra outcome)

### tests/local-host-health.test.mjs — 15

- no watchdog report is unknown, not healthy
- fresh report has observed health and age
- SQLite integrity failure is critical
- low memory warning
- low disk warning
- unobserved metrics do not become healthy
- old report cannot appear as current health
- future timestamp and invalid persisted clock
- invalid observations rejected
- invalid byte counts remain unknown
- older observation never overwrites newer minute sample
- sanitize private data and external verification claims
- history retention and API sample bounds
- watchdog evidence persists across SQLite connections
- read-only HTTP and health probe expose observations without write access

### tests/browser/local-orchestrator.spec.js — 2

- Always-on owner can register agent, configure policy and create a manual rule
- disabled Always-on does not offer automatic task authorization

### tests/local-codex-policy.test.mjs — 3

- Codex policy probe resolves only after the CLI closes its handles
- Codex policy probe fails closed when CLI cleanup cannot be confirmed
- cancellation during CLI cleanup does not authorize an SDK thread

## Validation and limits

- Earlier commit `5fd1f99` passed all seven reported checks. Later SDK and authorization commits had an intermittent Windows Codex preflight cleanup failure (EBUSY), which the process-close change addresses. Recheck the current commit; an earlier green run does not certify later changes.
- Live Claude/Codex account acceptance, actual unattended mini-PC reboot and 24-hour operation, direct signed GitHub webhooks, autonomous manager staffing, native mobile push, encrypted backup and controlled remote publishing are still separate acceptance or development work.
- Main and PR #35 are not merged or modified by this stacked draft. No credentials, production deployment or physical device changes are included.

## Follow-up: monitor reliability

Additional implemented groups: persisted per-repository retry isolation, persisted provider-wide throttling with response-header handling, immediate startup and bounded fair polling, and visible monitor diagnostics. Thirteen new test definitions in `tests/local-github-monitor.test.mjs` cover header parsing, authorization/permission classification, independent retries, restart, batch limits, stale timestamps, overlapping checks, and startup/stop. These follow-up groups are additional to the original 107 tracked items; current-head CI is required before treating the tests as passed.

Follow-up extension: share persisted throttling with manual GitHub checks (including disabled auto-monitor), distinguish local storage errors from provider errors, and add three regression tests for manual/automatic interaction and failure classification.

Additional implementation groups: per-rule transaction failure isolation, explicit scheduler health and failure diagnostics, bounded stable cursor pagination for the retained event archive (HTTP/MCP), and full private archive export. Six new regression tests cover rollback isolation, stale health, pagination, concurrent inserts, invalid cursors, and authenticated read-only access.

Archive export acceptance extension: dashboard refresh sequence fencing prevents stale overlapping reads from replacing a newer rule snapshot; export includes the actual rule observation timestamp. Two browser regression tests cover complete multi-page export and rejection of invalid pagination; existing SDK scope tests additionally exercise the read-only archive tool.

Updated tracked inventory: 41 implementation/reliability groups and 101 newly registered test cases, or 142 tracked work items. This is an authored implementation/test inventory, not a claim that all tests have passed.

Follow-up: exact rule authorization revocation, independent of ordinary rule stop, including an atomic fence for running or paused attempts and safe cancellation of never-claimed work. Added five regression tests for exhausted/expired rules, late results, unrelated work and paused projects. Updated inventory: 42 implementation/reliability groups + 106 test registrations = 148 tracked work items, subject to exact-head CI verification.
