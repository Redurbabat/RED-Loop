#!/usr/bin/env bash
# Richtet RED Loop auf einem Linux-Server ein, zum Beispiel auf Red Home. Läuft als dein Benutzer, nie als root.
#   bash server.sh          einrichten oder auf den neusten Stand bringen
#   bash server.sh --weg    Dienst entfernen. Aufträge und Einstellungen in ~/.red-loop bleiben
set -euo pipefail
ORT="${RED_LOOP_FOLDER:-$HOME/RED-Loop}"; QUELLE="${RED_LOOP_SOURCE:-https://github.com/Redurbabat/RED-Loop.git}"; PORT="${RED_LOOP_PORT:-7878}"
DIENST="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user/red-loop.service"
halt() { printf '\nFehler: %s\n' "$1" >&2; exit 1; }
sagt() { printf '  %s\n' "$1"; }
[ "$(uname -s)" = Linux ] || halt "Dieses Skript ist für Linux. Für Mac und Windows gibt es die Installer im Hauptordner."
[ "$(id -u)" -ne 0 ] || halt "Bitte als normaler Benutzer starten, nicht als root. Die KIs hätten sonst alle Rechte auf dem Server."
[[ "$PORT" =~ ^[0-9]{4,5}$ ]] || halt "RED_LOOP_PORT muss eine Zahl sein."
case "$ORT" in *[[:space:]%\"\\]*) halt "Im Ordnernamen stehen Zeichen, die der Dienst nicht versteht: $ORT";; esac
command -v systemctl >/dev/null || halt "systemd fehlt. Starte RED Loop von Hand: node hub/server.mjs"

if [ "${1:-}" = --weg ]; then
  systemctl --user disable --now red-loop.service 2>/dev/null || true; rm -f "$DIENST"; systemctl --user daemon-reload
  sagt "Der Dienst ist entfernt. Deine Daten liegen weiter in ~/.red-loop, das Programm in $ORT."; exit 0
fi
command -v git >/dev/null || halt "git fehlt. Zum Beispiel: sudo apt install git"
NODE="$(command -v node || true)"; [ -n "$NODE" ] || halt "Node.js fehlt. RED Loop braucht Version 22 oder neuer: https://nodejs.org"
[ "$("$NODE" -p 'process.versions.node.split(".")[0]')" -ge 22 ] || halt "Node.js ist zu alt ($("$NODE" -v)). RED Loop braucht Version 22 oder neuer."
printf '\nRED Loop auf diesem Server einrichten\n\n'
if [ -d "$ORT/.git" ]; then
  [ -z "$(git -C "$ORT" status --porcelain)" ] || halt "In $ORT liegen eigene Änderungen. Sichere sie zuerst, dann nochmals starten."
  sagt "Neuster Stand wird geholt"; git -C "$ORT" pull -q --ff-only
elif [ -e "$ORT" ]; then halt "$ORT gibt es schon, aber es ist nicht RED Loop."
else sagt "RED Loop wird geholt"; git clone -q "$QUELLE" "$ORT"; fi
sagt "Probestart"; (cd "$ORT" && RED_LOOP_PROBE=1 "$NODE" hub/server.mjs >/dev/null) || halt "RED Loop startet nicht. Mehr dazu: cd $ORT && node hub/server.mjs"

mkdir -p "$(dirname "$DIENST")"
cat > "$DIENST" <<ENDE
[Unit]
Description=RED Loop
After=network-online.target

[Service]
WorkingDirectory=$ORT
Environment=RED_LOOP_QUIET=1 RED_LOOP_PORT=$PORT
Environment="PATH=$(dirname "$NODE"):$HOME/.local/bin:$HOME/bin:/usr/local/bin:/usr/bin:/bin"
ExecStart=$NODE hub/server.mjs
Restart=on-failure
RestartSec=5
KillMode=mixed
TimeoutStopSec=30
UMask=0077

[Install]
WantedBy=default.target
ENDE
systemctl --user daemon-reload; systemctl --user enable -q red-loop.service; systemctl --user restart red-loop.service
sagt "Der Dienst läuft und startet nach einem Absturz neu"
if loginctl enable-linger "$(id -un)" 2>/dev/null; then sagt "Er läuft auch weiter, wenn du dich abmeldest"; else sagt "Damit er nach dem Abmelden weiterläuft, einmal ausführen: sudo loginctl enable-linger $(id -un)"; fi
for _ in $(seq 20); do (exec 3<>"/dev/tcp/127.0.0.1/$PORT") 2>/dev/null && break; sleep 0.5; done
LINK="$(cd "$ORT" && RED_LOOP_LINK=1 RED_LOOP_PORT="$PORT" "$NODE" hub/server.mjs)"
printf '\nFertig. RED Loop hört nur auf diesen Server. So kommst du von deinem Rechner darauf:\n\n'
sagt "ssh -N -L $PORT:127.0.0.1:$PORT $(id -un)@$(hostname)"
printf '\nDanach dort diesen Link öffnen. Er ist dein Schlüssel, gib ihn niemandem:\n\n'; sagt "$LINK"
command -v tailscale >/dev/null && { printf '\nFür das Handy über Tailscale:\n\n'; sagt "sudo tailscale serve --bg $PORT"; sagt "Danach den Namen unter Einstellungen, iPhone eintragen."; }
printf '\nZugänge der KIs brauchst du hier einmal extra: auf dem Server «claude» oder «codex login» starten.\nProtokoll ansehen: journalctl --user -u red-loop -f\n\n'
