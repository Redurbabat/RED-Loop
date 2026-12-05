# Local host installation (preview)

Linux user service: install Node.js 22.16+, clone the repo into ~/RED-Loop (or edit WorkingDirectory), create ~/.config/red-loop/local.env with chmod 600 containing RED_LOOP_LOCAL_TOKEN and optional read-only GitHub token/interval. Do not put tokens in command history or Git. Copy red-loop-local.service to ~/.config/systemd/user/, run systemctl --user daemon-reload and systemctl --user enable --now red-loop-local.service. If Node is installed with nvm, adjust ExecStart to the absolute Node path; the user systemd environment may not include nvm. Inspect journalctl --user -u red-loop-local without exposing secrets. Stop via systemctl --user stop red-loop-local. A private HTTPS reverse proxy may be configured separately. Do not expose the service publicly.

Windows: install Node 22.16+, set environment variables for a dedicated local account and run npm run local:server from the repo. For always-on operation create an OS-managed Scheduled Task for that account with node.exe and local/server.mjs, working directory the repo; select start at boot/login as appropriate, restart on failure and do not start parallel instances. Do not run as administrator or put the token in arguments. Verify with the local dashboard after restart.

Neither OS service setup nor physical host operation has been tested here.

## Mini-PC target (Linux, recommended Ubuntu LTS)

The Linux service is the portable host for the same Node/SQLite runtime; no GPU or local model is required for the optional plan provider. Install Node 22.16+ under a dedicated unprivileged account. Clone the reviewed branch to a directory with no spaces or systemd-special characters. Use the canonical private `red-loop-local-data/local.env` from `npm run local:setup`. Keep the data directory mode 0700 and configuration mode 0600. Do not run the old sample unit and the generated unit simultaneously.

1. On Windows stop the manager and stop accepting work. Allow active turns to finish or explicitly pause them. Create a verified snapshot: `npm run local:backup -- <private-destination.sqlite>`. Stop the old server and preserve the original database. Never copy a running SQLite database file directly.
2. On the mini-PC, run `npm run local:setup` to create fresh local credentials. Transfer only the verified snapshot through an encrypted channel, to a protected location on the new host. Before the first start, run `node local/deploy/restore.mjs --fresh-install /private/path/snapshot.sqlite` from the repository root. This verifies a standalone SQLite snapshot, refuses existing database files/sidecars and creates the restored copy with private POSIX permissions. Do not start either server during the migration window. Keep the old snapshot protected. Do not transfer OAuth refresh tokens or the entire Windows configuration.
3. Authenticate the same ChatGPT account on the new host using the documented local login flow, with a trusted browser on that host (headless login transport is not implemented). Select an eligible model using `npm run local:chatgpt:models`. Re-enter any explicitly approved read-only GitHub credential privately. The original account binding must match for old conversations. Do not enable stale environment overrides in the systemd user session.
4. Inspect the generated unit: `bash local/deploy/install-linux.sh --print`. Install without starting: `bash local/deploy/install-linux.sh --install`. This refuses to overwrite an existing unit, rejects root and checks Node, SQLite and private config permissions. The older example unit is for manual deployments only.
5. Ensure no other server instance is running, then `systemctl --user enable --now red-loop-local.service`. To start before login, deliberately enable user lingering via `loginctl enable-linger "$USER"` (administrator authorization may be needed).
6. Probe the authenticated read-only status: `node --env-file=red-loop-local-data/local.env local/deploy/health.mjs`. This tests reachability and configured provider, not model inference. Run the actual one-turn MCP test separately. Confirm the restored jobs/chats and same account before retiring the laptop. Reboot and retest; no automated replay of interrupted turns.
7. Private mobile access: configure a private authenticated HTTPS reverse proxy, with exact allowed Host if necessary. Do not port-forward 8790 or use a public Funnel for this service. The existing native iOS cloud client is not yet integrated with this local workspace. Use the private web dashboard for initial acceptance.

Stop: `systemctl --user stop red-loop-local.service`. Inspect logs locally with `journalctl --user -u red-loop-local.service`; do not publish secrets. Back up regularly to separate encrypted storage. Service restart restores persisted state, not an autonomous manager. No remote ChatGPT MCP, automatic coding tools, context rollover, persistent manager or native push is introduced by this installer. Test the complete flow on the physical mini-PC before relying on it.

## Daily backup preparation

Use an existing owner-only directory on a separate encrypted drive (mode 0700). On the mini-PC, after verifying the drive is mounted, run:

```sh
node --env-file=red-loop-local-data/local.env local/deploy/scheduled-backup.mjs /private/backup/directory
```

Each invocation creates a verified timestamped snapshot; it never overwrites or deletes files. At 30 snapshots the command fails visibly until you archive older ones. It does not encrypt the contents; configure encrypted storage separately. Do not schedule it on a mount path unless the scheduler also verifies the correct volume is mounted. Configure a daily timer or OS scheduler under the dedicated user after a successful manual backup; automatic timer installation and notification delivery are not included. Test restoration into a separate fresh workspace, not the running database.

## Installation-day acceptance checklist

- Hardware: inspect the actual EliteDesk configuration, SSD health, memory, Ethernet/Wi-Fi availability, cooling and BIOS power recovery support. No assumption about the exact refurbished configuration.
- OS: Ubuntu LTS, dedicated unprivileged service user, disk encryption/recovery key, OS updates, SSH keys and firewall. Install Git, Node 22.16+, and only the approved manager CLI. Use a trusted local browser for first-time account login; remote headless login remains a separate task.
- Install: check out the tested commit, run setup and the service preflight, optionally restore the snapshot, reauthorize the account, verify the service as described above. Do not reuse Windows tokens.
- Network: private HTTPS for the owner dashboard; remote ChatGPT MCP is a distinct authorization endpoint and must not expose the owner API. Never expose port 8790 directly.
- Validate: reboot without an interactive login, test from iPhone on Wi-Fi and mobile data, run a real GPT turn plus one continuation, test concurrent requests and limit handling, pause/stop, restore a backup. Native iPhone access, autonomous manager, context rollover and coding tools require further implementation. A context rollover never resets account-level usage limits.
- Other RED apps: introduce RED ID, RED ION MCP, Vault, Backup and Notify as individually scoped services only after RED LOOP passes acceptance. Do not assign them unrestricted access to the host or the owner credential.

Windows can continue to serve as the test environment before purchase. Keep repository code and private migration data separate. No installation of an operating system or physical host validation can be completed until the actual device is available.

### Android reader preview

Android 0.5.4 supports a foreground-only private server summary. Use the private HTTPS proxy and the distinct RED_LOOP_READ_TOKEN, not the owner token. GET /api/v1/mobile-summary rejects owner/reporter credentials and reader mutations. It returns only project title/state/progress and aggregate agent/run/wake/host observations, not raw tasks, prompts, repository URLs or credentials. The device must trust the TLS certificate and access the private network. No device validation is implied.
