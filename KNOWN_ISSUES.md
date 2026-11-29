# Known issues and acceptance gaps

1. P0 Cloudflare preview is fixed and its actual build passed at `d4e10ec`.
   Production remains unchanged; further commits require their own CI evidence.
2. Queue/runner/watchdog/context, five manager planning modes and real isolated
   worktree creation are implemented. Optional controlled source-edit coding
   passes local acceptance; an owner-only local Git commit operation also has
   actual fixture acceptance. Arbitrary coding process execution, actual test
   execution and push/PR supervision remain open. The original default executor
   is text-only.
   Container verification now supports a native Windows controller via local
   Docker Desktop named pipe, plus Linux Unix sockets. Three actual Windows
   Desktop acceptance scenarios pass; Linux CI follow-up remains pending. The guest is a Linux
   Node image; native Windows/iOS build-tool execution is a separate remaining
   capability, not proved by Linux guest tests.
3. Local stdio now uses the official SDK with actual client/subprocess tests.
   Remote OAuth/scopes/revocation, file engine and real `@RED LOOP` registration
   remain open; local success does not prove remote ChatGPT integration.
4. RED LOOP context rollover is tested with controlled executors. Actual coding
   SDK session rollover, OS process sandbox acceptance and live model calls
   through the new planners still require validation. Manager SDK account IDs
   are not independently bound to the existing plan-provider account identity.
   Effective Codex configuration is now checked before planning. An existing
   legacy sandbox setting blocks the new manager rather than weakening its
   named permissions; no personal configuration is automatically changed.
   This Windows host's native sandbox command reports that runtime provisioning
   is unavailable. No provisioning service was installed or fallback enabled.
5. Native iOS app talks to existing cloud jobs, not this local orchestration API.
   Real Apple signing/provisioning and physical iPhone acceptance are external
   requirements; CI unsigned archives are not installable signed releases.
6. Backups are verified snapshots, not encrypted by the backup command. The
   installer refuses an existing unit; full repeatable upgrade/rollback and
   Docker/native mutual exclusion need implementation.
7. Target mini-PC is not available. Linux CI is not a hardware/reboot/24-hour,
   VPN/mobile-network or laptop-off test.
8. External dependency resource use has not been benchmarked. Do not treat the
   integration matrix estimates as measured capacity or license approval.
9. Existing issue #9 describes historical missing Actions runners. Current PR
   baseline has passing named job steps; the document is corrected, issue left
   available for owner reconciliation.
