#!/bin/bash
# Macht Bilder der App im Emulator, hell und dunkel.
set -e
mkdir -p bilder; adb install -r hub/companion/android/app/build/outputs/apk/debug/app-debug.apk
for look in no yes; do
  adb shell cmd uimode night $look; sleep 2
  for demo in false true; do adb shell am force-stop com.bbtred.redloop.hub; adb shell am start -W -n com.bbtred.redloop.hub/.MainActivity --ez demo $demo; sleep 3; adb exec-out screencap -p > "bilder/android-$demo-$look.png"; done
done
adb logcat -d -s AndroidRuntime:E | tail -20
