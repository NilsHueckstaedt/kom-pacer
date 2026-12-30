# KOM Pacer – Datenfeld für Garmin Edge 530

Zeigt während eines Strava-Segments die Leistung, die **genau jetzt** nötig ist,
um das Segment in KOM-Zeit zu fahren – abhängig von Steigung am aktuellen Meter,
Wind, Temperatur/Luftdichte, Gewicht und deiner aus alten Fahrten bestimmten Aerodynamik.

```
        Segmentname
 SOLL      312        W      <- Leistung, die jetzt noetig ist
 [ rot | gelb | GRUEN | blau   ]   <- Zeiger = deine Leistung (3 s)
 IST       298        W
      +2 s    1.24 km        <- Rueckstand/Vorsprung auf den Plan, Reststrecke
 Wind 3.2 SW  Gegen 1.4  8C
```

Balken: Mitte grün = 96–104 % der Soll-Leistung, gelb = 88–96 %, rot = darunter,
blau (rechts) = mehr als nötig.

## So rechnet es

- Segment = bis zu 40 Abschnitte (Länge, Steigung, Fahrtrichtung, Pacing-Faktor).
- Kräfte: Steigung + Rollwiderstand + Luftwiderstand `0.5·rho·CdA·(v+Gegenwind)²`.
- Jede Sekunde wird neu gelöst: *welche Leistung brauche ich ab hier, damit die
  Restzeit = KOM-Zeit − 1 s − bisher gefahrene Zeit ist?* Wer zurückliegt, bekommt
  mehr Watt angezeigt, wer Vorsprung hat, weniger.
- Wind + Temperatur + Luftdruck: alle 5 min über das gekoppelte Handy von Open-Meteo
  (für den Segmentstart). Ohne Handy: „Wind: keine Daten“, gerechnet wird windstill.
- Luftdichte aus Temperatur und Barometer des Edge.
- CdA wurde aus deinen Fahrten (Leistung + Geschwindigkeit + Höhe + Wind) bestimmt:
  `python3 tools/calibrate_cda.py`.

## Segment einrichten

1. In Strava die gewünschten Segmente mit **Stern** markieren – auch solche, die du noch nie
   gefahren bist.
2. `python3 tools/strava_sync.py` holt für alle Stern-Segmente Name, Länge, KOM-Zeit, Verlauf und
   Höhenprofil aus der Strava-API und setzt sie aktiv. Einzelne Segmente gehen auch direkt:
   `python3 tools/strava_sync.py https://www.strava.com/segments/9024640`.
   Lokal vorher `STRAVA_TOKEN=<Zugriffs-Token von strava.com/settings/api>` setzen.
   Mehrere Segmente sind möglich (empfohlen max. ca. 8); das Feld nimmt das nächstgelegene.
3. `python3 tools/build_segments.py` – schreibt `resources/jsonData/segments.json`
   und zeigt, wie viel Watt nötig sind und ob das zu deiner Leistungskurve passt.
4. `python3 tools/sim_device.py` – prüft die Geräte-Logik per Simulation.

## Bauen und aufs Gerät

1. Connect IQ SDK + VS Code-Erweiterung „Monkey C“ installieren, Gerät `edge530` im SDK-Manager laden.
2. Ordner öffnen → `Monkey C: Build for Device` → `edge530` (oder
   `monkeyc -f monkey.jungle -d edge530 -o KomPacer.prg -y developer_key.der`).
3. Edge per USB anschließen, `KomPacer.prg` nach `GARMIN/APPS/` kopieren.
4. Am Edge: Aktivitätsprofil → Datenseiten → neue Seite mit **1 Feld** → Connect IQ → KOM Pacer.

## Grenzen

- Start wird erkannt, wenn du die Startlinie in Segmentrichtung überfährst (GPS nötig).
- Modell rechnet je Abschnitt mit stationärer Geschwindigkeit; Windschatten, Bremsen in
  Kurven und Böen kennt es nicht. Wind aus dem Wettermodell (10 m Höhe) wird mit Faktor 0,7
  auf Fahrerhöhe umgerechnet (`wind_factor`).
- CdA 0,37 entspricht deiner normalen Haltung. Fährst du den KOM-Versuch im Unterlenker,
  brauchst du real etwas weniger als angezeigt.

## iPhone-Version (Web-App)

Der aktuelle Stand ist die Web-App unter `web/`: Fahrradcomputer, KOM-Pacing, Karte mit Navigation und Regenradar,
Trainingsplan und Strava-Sync. Anforderungen, Design, Funktionen und Testabdeckung stehen in `docs/SPEC.md`.

    node web/tests/e2e.js            # 50 Prüfungen im emulierten iPhone
    node web/tests/e2e.js --online   # zusätzlich gegen die echten Karten-, Routing- und Radar-Dienste
    node web/test_core.js            # Rechenmodell

Zum Benutzen müssen die Dateien aus `web/` unter einer https-Adresse liegen. Auf dem iPhone die Adresse in der App
„Bluefy“ öffnen (Safari kann kein Bluetooth). Für Strava auf strava.com/settings/api die Domain dieser Adresse als
„Autorisierungs-Callback-Domain“ eintragen, dann im Menü der App Client-ID und Client-Secret eingeben und verbinden.
