#!/bin/zsh -l
# Doppelklick richtet RED Loop auf dem Mac ein: Programme, Ordner und eine App.
set -u
repo=Redurbabat/RED-Loop; folder="${RED_LOOP_FOLDER:-$HOME/Developer/RED-Loop}"; apps="${RED_LOOP_APPS:-$HOME/Applications}"; source="${RED_LOOP_SOURCE:-}"
say() { print -r -- "  $1"; }
stop() { print -r -- ""; print -r -- "$1"; [ -t 0 ] && read -r "?Enter schliesst dieses Fenster."; exit 1; }
has() { command -v "$1" >/dev/null 2>&1; }
need() { has "$1" && return; has brew || stop "$3 fehlt. Bitte von $4 installieren und nochmals starten."; say "$3 wird installiert"; brew install "$2" || stop "$3 liess sich nicht installieren."; }
print -r -- ""; print -r -- "RED Loop einrichten"; print -r -- ""
need node node "Node.js" "https://nodejs.org"
[ "$(node -p 'parseInt(process.versions.node)')" -ge 22 ] || stop "RED Loop braucht Node.js 22 oder neuer. Bitte von https://nodejs.org erneuern."
git --version >/dev/null 2>&1 || { xcode-select --install 2>/dev/null; stop "Bitte im Fenster von Apple die Werkzeuge installieren und danach nochmals starten."; }
if [ ! -e "$folder/.git" ]; then
  [ -z "$(ls -A "$folder" 2>/dev/null)" ] || stop "Der Ordner $folder ist nicht leer und wird nicht angefasst."
  [ -n "$source" ] || source="https://github.com/$repo.git"
  say "RED Loop wird geholt"; mkdir -p "$(dirname "$folder")"; git clone --quiet "$source" "$folder" || stop "RED Loop liess sich nicht holen."
  # Solange RED Loop noch nicht im Hauptzweig liegt, den Zweig nehmen, der es enthält.
  [ -f "$folder/hub/server.mjs" ] || git -C "$folder" checkout --quiet claude/eager-clarke-e1v7sx || stop "In diesem Stand fehlt RED Loop."
else say "RED Loop ist schon da"; fi
app="$apps/RED Loop.app"; built=""
# Mit Xcode entsteht die eigene Mac-App: Fenster, Kürzel, Dienste, Widget und Kurzbefehle. Ohne Xcode eine kleine App, die den Browser öffnet.
if [ -z "${RED_LOOP_SIMPLE:-}" ] && xcodebuild -version 2>/dev/null | grep -qE '^Xcode (1[6-9]|[2-9][0-9])' && [ "$(sw_vers -productVersion | cut -d. -f1)" -ge 14 ]; then
  say "Die Mac-App wird gebaut, das dauert ein paar Minuten"; work="$(mktemp -d)"
  if xcodebuild -project "$folder/hub/companion/mac/RedLoopMac.xcodeproj" -scheme RedLoopMac -configuration Release -derivedDataPath "$work" build > "$work/bau.log" 2>&1; then
    mkdir -p "$apps"; if [ -e "$app" ]; then mv "$app" "$work/alt.app"; fi
    ditto "$work/Build/Products/Release/RedLoopMac.app" "$app" && defaults write com.bbtred.redloop.mac ordner "$folder" && built=1; /System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$app" 2>/dev/null
  else say "Das Bauen ging nicht, es gibt die kleine App. Grund: $work/bau.log"; grep -m5 'error:' "$work/bau.log"; fi
fi
if [ -z "$built" ]; then
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
cat > "$app/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>RED Loop</string>
  <key>CFBundleIdentifier</key><string>loop.red.hub</string>
  <key>CFBundleExecutable</key><string>red-loop</string>
  <key>CFBundleIconFile</key><string>red-loop</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleVersion</key><string>1</string>
  <key>LSUIElement</key><true/>
</dict></plist>
PLIST
print -r -- '#!/bin/zsh -l
# Startet RED Loop ohne Fenster und öffnet das Dashboard. Beenden: Symbol oben in der Menüleiste.
cd '"${(qq)folder}"' || exit 1
RED_LOOP_OPEN=1 nohup node hub/server.mjs >/dev/null 2>&1 &!' > "$app/Contents/MacOS/red-loop"
chmod +x "$app/Contents/MacOS/red-loop"
if has sips; then sips -s format icns "$folder/hub/ui/icon.png" --out "$app/Contents/Resources/red-loop.icns" >/dev/null 2>&1; fi
fi
say "Die App «RED Loop» liegt in $apps"
[ -n "${RED_LOOP_NO_START:-}" ] || { say "RED Loop startet"; open "$app"; }
print -r -- ""; print -r -- "Fertig."; print -r -- ""
[ -t 0 ] && read -r "?Enter schliesst dieses Fenster." || true
