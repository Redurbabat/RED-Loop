# Play Store: alles zum Ausfüllen

Du brauchst ein Entwicklerkonto bei Google (einmal 25 Dollar). Neue private Konten müssen vor der Veröffentlichung einen Test mit mehreren Personen machen, Google zeigt die genauen Regeln in der Play Console.

## Signieren und hochladen

1. Schlüssel einmal erstellen und gut aufbewahren:

```bash
keytool -genkeypair -v -keystore red-loop.jks -alias red-loop -keyalg RSA -keysize 4096 -validity 10000
```

2. `RED_KEYSTORE`, `RED_KEYSTORE_PASS`, `RED_KEY_ALIAS` und `RED_KEY_PASS` setzen und bauen:

```bash
cd hub/companion/android && ./gradlew bundleRelease
```

3. Die `.aab`-Dateien in der Play Console hochladen.

## Texte

**Name:** RED Loop

**Kurz (de):** Dein RED Loop unterwegs: Stand sehen, Aufträge geben, Änderungen freigeben.

**Lang (de):**
RED Loop läuft auf deinem eigenen Rechner und lässt KI-Programme an deinen Projekten arbeiten. Diese App ist die Fernbedienung dazu.
• Sieh, was läuft und was auf dich wartet
• Gib Aufträge per Text, Sprache oder Foto
• Lies Änderungen und gib sie mit Fingerabdruck frei
• Pausiere oder stoppe alles mit einem Tipp
• Widget, Schnelleinstellung und Uhr
Die App braucht RED Loop auf deinem Mac oder Windows-Rechner und eine private Verbindung dorthin, zum Beispiel Tailscale. Ohne das zeigt sie nichts an.

**Short (en):** Your RED Loop on the go: see progress, give tasks, approve changes.

**Long (en):**
RED Loop runs on your own computer and lets AI tools work on your projects. This app is its remote control.
• See what is running and what is waiting for you
• Give tasks by text, voice or photo
• Read changes and approve them with your fingerprint
• Pause or stop everything with one tap
• Widget, quick setting and watch
The app needs RED Loop on your Mac or Windows computer and a private connection to it, for example Tailscale. Without that it has nothing to show.

## Datenschutz-Text

RED Loop sammelt keine Daten. Die App spricht nur mit dem Rechner, dessen Adresse du selbst einträgst. Adresse und Schlüssel liegen verschlüsselt auf dem Gerät. Aufträge, Fotos und Texte gehen direkt an deinen Rechner. Was dort an KI-Anbieter geht, hängt von deinen Einstellungen auf dem Rechner ab. Für die Spracheingabe nutzt die App die Spracherkennung deines Handys, die je nach Einstellung über Google läuft. Es gibt keine Werbung und keine Auswertung. Löschst du die App, sind die Angaben vom Gerät weg.

Google verlangt dafür eine öffentliche Adresse und eine Kontaktangabe. Beides musst du selbst festlegen.

## Fragebogen «Datensicherheit»

| Frage | Antwort |
|---|---|
| Sammelt oder teilt die App Nutzerdaten? | Nein. Sie sendet nur an deinen eigenen Rechner. Prüfe vor dem Absenden, ob Google das bei dir auch so einordnet |
| Verschlüsselt unterwegs? | Ja, nur https |
| Löschung möglich? | Ja, App entfernen und Schlüssel in RED Loop erneuern |
| Werbung | Nein |
| Zielgruppe | Erwachsene |

**Zugang für die Prüfer:** Google muss die App ausprobieren können. Dafür brauchst du für die Zeit der Prüfung einen erreichbaren RED Loop mit einem Testprojekt, nicht mit deinen echten.

## Bilder

`hub/companion/store/` enthält das Symbol (512 × 512) und das Titelbild (1024 × 500). Bildschirmfotos liegen im Lauf «RED Loop companion apps» auf GitHub.
