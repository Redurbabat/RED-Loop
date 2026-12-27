#!/bin/zsh -l
# Doppelklick im Finder startet RED Loop und öffnet das Dashboard.
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null; then
  echo "Node.js fehlt. Bitte Version 22 oder neuer von https://nodejs.org installieren."
  read -r "?Enter schliesst dieses Fenster."; exit 1
fi
RED_LOOP_OPEN=1 node hub/server.mjs || read -r "?Enter schliesst dieses Fenster."
