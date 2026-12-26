#!/bin/sh
# Baut die freigegebene App, unterschreibt sie mit deinem Apple-Konto aus Xcode und lädt sie zu TestFlight hoch.
set -eu
: "${RED_LOOP_SCHEME:?Kein Xcode-Schema eingetragen}"
folder=$(mktemp -d); trap 'rm -rf "$folder"' EXIT
cat > "$folder/export.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>method</key><string>app-store-connect</string><key>destination</key><string>upload</string><key>signingStyle</key><string>automatic</string><key>manageAppVersionAndBuildNumber</key><true/></dict></plist>
PLIST
echo 'Baut die App'
xcodebuild archive -quiet -scheme "$RED_LOOP_SCHEME" -destination 'generic/platform=iOS' -archivePath "$folder/App.xcarchive" -allowProvisioningUpdates
echo 'Lädt sie zu Apple hoch'
xcodebuild -exportArchive -archivePath "$folder/App.xcarchive" -exportOptionsPlist "$folder/export.plist" -exportPath "$folder/fertig" -allowProvisioningUpdates
