# Known issues and acceptance gaps

1. Cloudflare preview correction needs the next real build. Existing build logs
   fail before deployment because no previews block exists at baseline.
2. Persistent jobs currently require manual task selection/review; a model chat
   is text inference, not an autonomous coding manager.
3. Existing MCP is a custom local stdio adapter. Official SDK transport, remote
   OAuth/scopes/revocation and real `@RED LOOP` registration remain open.
4. No isolated coding-agent process/worktree execution or context rollover yet.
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
