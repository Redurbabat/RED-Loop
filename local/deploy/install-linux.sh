#!/usr/bin/env bash
# Install a private, non-root systemd user service; do not start it implicitly.
set -euo pipefail
umask 077
die() { printf '%s\n' "$*" >&2; exit 1; }
[[ "$(uname -s)" == Linux ]] || die "Linux required."
[[ "$EUID" != 0 ]] || die "Run as the dedicated non-root RED LOOP user."
[[ $# == 1 && ( "$1" == --print || "$1" == --install ) ]] || die "Usage: bash local/deploy/install-linux.sh --print|--install"
repo="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd -P)"
node_bin="$(command -v node)" || die "Node.js 22.16+ required."
# Reject paths requiring systemd escaping or specifier expansion.
for path in "$repo" "$node_bin"; do
  [[ "$path" =~ ^/[a-zA-Z0-9_./+-]+$ ]] || die "Use an absolute path without spaces or special characters: $path"
done
"$node_bin" --no-warnings -e 'const [a,b]=process.versions.node.split(".").map(Number);if(a<22||(a===22&&b<16))process.exit(1);require("node:sqlite")' || die "Node.js 22.16+ with SQLite required."
data="$repo/red-loop-local-data"
config="$data/local.env"
[[ -d "$data" && ! -L "$data" && -f "$config" && ! -L "$config" ]] || die "Run npm run local:setup first; real private data directory and config required."
[[ "$(stat -c %u "$data")" == "$EUID" && "$(stat -c %u "$config")" == "$EUID" ]] || die "Data and configuration must belong to this user."
[[ "$(stat -c %a "$data")" == 700 && "$(stat -c %a "$config")" == 600 ]] || die "Set data directory permissions to 700 and local.env to 600."
# Validate without printing credentials. Do not inherit stale provider or token settings.
env -i PATH=/usr/bin:/bin "$node_bin" --env-file="$config" -e '
const keys=["RED_LOOP_LOCAL_TOKEN","RED_LOOP_READ_TOKEN","RED_LOOP_REPORT_TOKEN"];
const values=keys.map(k=>process.env[k]);
if(values.some(v=>!v||v.length<32||v.length>512||/[\r\n]/.test(v))||new Set(values).size!==3)process.exit(1);
if(process.env.RED_LOOP_CHAT_MODEL&&process.env.RED_LOOP_CHATGPT_PLAN_MODEL)process.exit(1);
' || die "Invalid private configuration."
unit() {
  cat <<EOF
[Unit]
Description=RED LOOP private mini-PC workspace
After=network-online.target

[Service]
Type=simple
WorkingDirectory=$repo
ExecStart=$node_bin --env-file=$config $repo/local/server.mjs
Restart=on-failure
RestartSec=10
TimeoutStopSec=150
UMask=0077
NoNewPrivileges=true
PrivateTmp=true

[Install]
WantedBy=default.target
EOF
}
if [[ "$1" == --print ]]; then unit; exit 0; fi
command -v systemctl >/dev/null || die "systemd required."
systemctl --user show-environment >/dev/null || die "A working systemd user session is required."
unit_dir="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
target="$unit_dir/red-loop-local.service"
mkdir -p -- "$unit_dir"
[[ ! -e "$target" && ! -L "$target" ]] || die "Unit already exists; inspect and migrate it manually."
( set -o noclobber; unit > "$target" )
systemctl --user daemon-reload
printf '%s\n' "Installed $target (not started)." "Stop any manually running RED LOOP first." "Start explicitly: systemctl --user enable --now red-loop-local.service" "Enable lingering separately if you want startup without login."
