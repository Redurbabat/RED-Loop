#!/bin/sh
# Baut die App einmal und fotografiert sie auf jedem Gerät. Werte kommen als Umgebungsvariablen vom Server.
set -eu
: "${RED_LOOP_SCHEME:?}" "${RED_LOOP_DEVICES:?}" "${RED_LOOP_SHOTS:?}" "${RED_LOOP_DERIVED:?}"
xcodebuild build -quiet -scheme "$RED_LOOP_SCHEME" -destination 'generic/platform=iOS Simulator' -derivedDataPath "$RED_LOOP_DERIVED" CODE_SIGNING_ALLOWED=NO
products="$RED_LOOP_DERIVED/Build/Products"
app=$(find "$products" -maxdepth 2 -path '*iphonesimulator*' -name "$RED_LOOP_SCHEME.app" | head -n 1)
[ -n "$app" ] || app=$(find "$products" -maxdepth 2 -path '*iphonesimulator*' -name '*.app' ! -name '*-Runner.app' | head -n 1)
[ -n "$app" ] || { echo 'Keine gebaute App gefunden'; exit 1; }
bundle=$(/usr/bin/plutil -extract CFBundleIdentifier raw "$app/Info.plist")
n=0
printf '%s\n' "$RED_LOOP_DEVICES" | while IFS= read -r device; do
  [ -n "$device" ] || continue
  echo "Fotografiert auf $device"
  if xcrun simctl bootstatus "$device" -b >/dev/null && xcrun simctl install "$device" "$app" && xcrun simctl launch "$device" "$bundle" >/dev/null; then
    sleep "${RED_LOOP_WAIT:-4}"
    xcrun simctl io "$device" screenshot "$RED_LOOP_SHOTS-$n.png" >/dev/null || echo "Kein Bild von $device"
    xcrun simctl shutdown "$device" || true
  else echo "$device ist nicht verfügbar"; fi
  n=$((n + 1))
done
