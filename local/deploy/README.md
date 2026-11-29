# Local host installation (preview)

Linux user service: install Node.js 22.16+, clone the repo into ~/RED-Loop (or edit WorkingDirectory), create ~/.config/red-loop/local.env with chmod 600 containing RED_LOOP_LOCAL_TOKEN and optional read-only GitHub token/interval. Do not put tokens in command history or Git. Copy red-loop-local.service to ~/.config/systemd/user/, run systemctl --user daemon-reload and systemctl --user enable --now red-loop-local.service. If Node is installed with nvm, adjust ExecStart to the absolute Node path; the user systemd environment may not include nvm. Inspect journalctl --user -u red-loop-local without exposing secrets. Stop via systemctl --user stop red-loop-local. A private HTTPS reverse proxy may be configured separately. Do not expose the service publicly.

Windows: install Node 22.16+, set environment variables for a dedicated local account and run npm run local:server from the repo. For always-on operation create an OS-managed Scheduled Task for that account with node.exe and local/server.mjs, working directory the repo; select start at boot/login as appropriate, restart on failure and do not start parallel instances. Do not run as administrator or put the token in arguments. Verify with the local dashboard after restart.

Neither OS service setup nor physical host operation has been tested here.
