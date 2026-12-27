#!/bin/bash
# Macht Bilder der App im Emulator, hell und dunkel.
set -e
mkdir -p bilder; adb install -r hub/companion/android/app/build/outputs/apk/debug/app-debug.apk
for look in no yes; do
  adb shell cmd uimode night $look; sleep 2
  for demo in false true; do adb shell am force-stop com.bbtred.redloop.hub; adb shell am start -W -n com.bbtred.redloop.hub/.MainActivity --ez demo $demo; sleep 3; adb exec-out screencap -p > "bilder/android-$demo-$look.png"; done
  adb shell am force-stop com.bbtred.redloop.hub; adb shell am start -W -n com.bbtred.redloop.hub/.MainActivity --ez demo true --es seite auftrag; sleep 3; adb exec-out screencap -p > "bilder/android-auftrag-$look.png"
done
# Dasselbe Gerät in Tablet-Grösse
adb shell wm size 2560x1600; adb shell wm density 320; sleep 3
adb shell am force-stop com.bbtred.redloop.hub; adb shell am start -W -n com.bbtred.redloop.hub/.MainActivity --ez demo true; sleep 4; adb exec-out screencap -p > bilder/android-tablet.png
adb shell wm size reset; adb shell wm density reset
adb logcat -d -s AndroidRuntime:E | tail -20
