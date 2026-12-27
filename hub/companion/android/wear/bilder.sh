#!/bin/bash
# Bild der Uhr-App im Emulator.
set -e
mkdir -p bilder; adb install -r hub/companion/android/wear/build/outputs/apk/debug/wear-debug.apk
adb shell am start -W -n com.bbtred.redloop.hub/.WatchActivity --ez demo true; sleep 5; adb exec-out screencap -p > bilder/wear.png
adb shell am force-stop com.bbtred.redloop.hub; adb shell am start -W -n com.bbtred.redloop.hub/.WatchActivity; sleep 12; adb exec-out screencap -p > bilder/wear-ohne-handy.png
adb logcat -d -s AndroidRuntime:E | tail -20
