#!/bin/bash
# Bild der Uhr-App im Emulator. Nach dem Start zeigt die Uhr noch lange «Starting…», darum zählt erst, was wirklich zu sehen ist.
set -e
app=com.bbtred.redloop.hub
visible() {
  for i in $(seq 40); do
    adb shell am start -n $app/.WatchActivity "$@" > /dev/null || true; sleep 3
    if adb shell uiautomator dump /sdcard/sicht.xml > /dev/null 2>&1 && adb shell cat /sdcard/sicht.xml | grep -q "package=\"$app\""; then echo "Uhr-App sichtbar nach Versuch $i"; return 0; fi
  done
  echo "Die Uhr-App ist nicht zu sehen"; adb shell dumpsys window | grep -E "mCurrentFocus|mFocusedApp" || true; adb exec-out screencap -p > bilder/wear-fehler.png; return 1
}
mkdir -p bilder; adb install -r hub/companion/android/wear/build/outputs/apk/debug/wear-debug.apk
visible --ez demo true; sleep 2; adb exec-out screencap -p > bilder/wear.png
adb shell am force-stop $app; visible; sleep 12; adb exec-out screencap -p > bilder/wear-ohne-handy.png
adb logcat -d -s AndroidRuntime:E | tail -20
