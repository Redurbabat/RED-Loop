#!/bin/sh
# Baut die App, startet sie im Simulator und lässt den Klick-Test darüber laufen. Werte kommen vom Server.
set -eu
: "${RED_LOOP_SCHEME:?}" "${RED_LOOP_DEVICE:?}" "${RED_LOOP_OUT:?}" "${RED_LOOP_DERIVED:?}" "${RED_LOOP_WALKER:?}"
echo 'Baut die App'
xcodebuild build -quiet -scheme "$RED_LOOP_SCHEME" -destination 'generic/platform=iOS Simulator' -derivedDataPath "$RED_LOOP_DERIVED" CODE_SIGNING_ALLOWED=NO
products="$RED_LOOP_DERIVED/Build/Products"
app=$(find "$products" -maxdepth 2 -path '*iphonesimulator*' -name "$RED_LOOP_SCHEME.app" | head -n 1)
[ -n "$app" ] || app=$(find "$products" -maxdepth 2 -path '*iphonesimulator*' -name '*.app' ! -name '*-Runner.app' | head -n 1)
[ -n "$app" ] || { echo 'Keine gebaute App gefunden'; exit 1; }
bundle=$(/usr/bin/plutil -extract CFBundleIdentifier raw "$app/Info.plist")
xcrun simctl bootstatus "$RED_LOOP_DEVICE" -b >/dev/null
xcrun simctl install "$RED_LOOP_DEVICE" "$app"
xcrun simctl io "$RED_LOOP_DEVICE" recordVideo --codec=h264 --force "$RED_LOOP_OUT/durchklicken.mp4" >/dev/null 2>&1 &
film=$!
echo 'Klickt die App durch'
code=0
TEST_RUNNER_RED_APP="$bundle" TEST_RUNNER_RED_OUT="$RED_LOOP_OUT" xcodebuild test -quiet -project "$RED_LOOP_WALKER/Walker.xcodeproj" -scheme Walker -destination "platform=iOS Simulator,name=$RED_LOOP_DEVICE" -derivedDataPath "$RED_LOOP_DERIVED-walker" CODE_SIGNING_ALLOWED=NO || code=$?
kill -INT "$film" 2>/dev/null || true
wait "$film" 2>/dev/null || true
xcrun simctl shutdown "$RED_LOOP_DEVICE" || true
[ -f "$RED_LOOP_OUT/ios.json" ] || { echo "Der Klick-Test lief nicht (Code $code)"; exit 1; }
