# Known issues and acceptance gaps

1. P0 Cloudflare preview is fixed and its actual build passed at `d4e10ec`.
   Production remains unchanged; further commits require their own CI evidence.
2. Durable queue/runner, watchdog, bounded continuation and context archive are
   implemented; model-driven manager and actual coding execution remain open.
   Default executor produces text for owner review, never certified code work.
3. Existing MCP is a custom local stdio adapter. Official SDK transport, remote
   OAuth/scopes/revocation and real `@RED LOOP` registration remain open.
4. No isolated coding-agent process/worktree execution yet. RED LOOP session
   rollover is tested with controlled executors; actual Codex/Claude session
   rollover still needs its provider adapters and live acceptance.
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
