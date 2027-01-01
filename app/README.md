# KOM Pacer als iPhone-App

Dieser Ordner enthält die native Hülle (Capacitor) für die Web-App aus `web/`.
Die App wird **einmal** am Mac gebaut und aufs iPhone gespielt. Ihre Oberfläche lädt sie bei jedem Start
von `https://nilshueckstaedt.github.io/kom-pacer/web/` – Änderungen an der Web-App kommen also ohne neuen Bau an.

Was die App gegenüber der Webseite kann:

- Aufzeichnung läuft weiter, wenn der Bildschirm aus ist oder eine andere App offen ist.
- Powermeter und Pulsgurt koppeln direkt über Bluetooth, ohne Bluefy.
- Eigenes Symbol, kein Browser-Rahmen.

## Voraussetzungen am Mac

- Aktuelles macOS mit **Xcode 16 oder neuer** (App Store, kostenlos, rund 15 GB).
- **Node.js 24 oder neuer** (https://nodejs.org).
- Eine Apple-ID. Xcode einmal öffnen und unter *Settings → Accounts* anmelden.
- iPhone per Kabel am Mac, entsperrt, „Diesem Computer vertrauen“ bestätigt.
  Am iPhone: *Einstellungen → Datenschutz & Sicherheit → Entwicklermodus* einschalten (verlangt einen Neustart).

## Bauen

```bash
git clone https://github.com/NilsHueckstaedt/kom-pacer.git
```

```bash
cd kom-pacer/app
```

```bash
npm install
```

```bash
npx cap sync ios
```

```bash
npx cap open ios
```

In Xcode:

1. Links das Projekt **App** anklicken, dann Target **App** → Reiter **Signing & Capabilities**.
2. **Automatically manage signing** anhaken und unter **Team** die eigene Apple-ID wählen.
   Meldet Xcode, der Bundle Identifier sei vergeben, dort etwas Eigenes anhängen (z. B. `…kompacer.nils`).
3. Oben in der Leiste das iPhone als Ziel wählen und auf ▶ drücken.
4. Beim ersten Start am iPhone: *Einstellungen → Allgemein → VPN & Geräteverwaltung* → der eigenen Apple-ID vertrauen.

## Beim ersten Start der App

- **Standort:** erst „Beim Verwenden der App“ erlauben; für die Aufzeichnung bei gesperrtem Bildschirm später
  unter *Einstellungen → KOM Pacer → Standort* auf **Immer** stellen.
- **Bluetooth** erlauben.
- **Strava** im Menü neu verbinden (Client-ID und Clientschlüssel eintragen). Die App hat einen eigenen Speicher;
  Einstellungen und Segmente aus Safari werden nicht übernommen.

## Grenzen

- **Kostenlose Apple-ID:** Die App läuft 7 Tage, dann muss sie am Mac erneut mit ▶ aufgespielt werden
  (Daten bleiben erhalten). Dauerhaft – ein Jahr am Stück – läuft sie nur mit dem Apple-Entwicklerkonto (99 € im Jahr).
- **Start ohne Netz:** Die App bringt die Fassung vom Bau mit. Ohne Empfang startet sie daraus; Einstellungen, Plan und Fahrt liegen im Gerätespeicher und sind in beiden Fassungen gleich. Karte, Strava und Wetter brauchen weiter Netz.
- Ein neuer Bau ist nur nötig, wenn sich an diesem Ordner etwas ändert (neue native Funktion), nicht bei Änderungen an `web/`.
