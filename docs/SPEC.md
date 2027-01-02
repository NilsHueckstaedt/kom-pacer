# KOM Pacer – Spezifikation

Fahrradcomputer als Web-App fürs iPhone am Lenker: Live-Daten, KOM-Pacing, Navigation, Trainingsplan, Strava-Sync.
Dieses Dokument führt von den Anforderungen über das Design und die Funktionen bis zu den Tests.
Jede Anforderung hat eine Nummer; die Tests in `web/tests/e2e.js` nennen die Nummer, die sie prüfen.

## 1. Anforderungen

### Funktional

| Nr. | Anforderung | Herkunft |
|---|---|---|
| F1 | Aktuelle Geschwindigkeit aus dem GPS anzeigen | „aus meiner aktuellen Geschwindigkeit“ |
| F2 | Wind, Temperatur, Luftdruck automatisch vom Wetterdienst holen (Wind auch manuell vorgebbar) | „muss Wind / Temperatur berücksichtigen“ |
| F3 | Powermeter (SRAM Red, Bluetooth) und Pulsgurt koppeln; Leistung (3 s), Puls, Trittfrequenz anzeigen | „Leistung aus meinem Powermeter – wichtig“ |
| F4 | Fahrt aufzeichnen: Distanz, Fahrzeit, Ø-Tempo, Ø-Leistung, Höhenmeter; Auto-Pause im Stand | „wichtigste Funktionen vom Garmin“ |
| F5 | Fahrt als Datei (TCX) exportieren | Rückfallweg ohne Strava-Verbindung |
| F6 | Hinweis auf das nächste KOM-Segment mit Entfernung zum Start | KOM-Pacing |
| F7 | Am Segment automatisch auf den KOM-Bildschirm wechseln | Bedienung während der Fahrt |
| F8 | Soll-Leistung „jetzt“ für den KOM berechnen – aus Position, Tempo, Steigung, Wind, Luftdichte, Gewicht, CdA | Kernanforderung |
| F9 | Anzeige als Balken: rot – gelb – grün (Mitte) – blau, Zeiger = Ist/Soll | Kernanforderung |
| F10 | Segmentzeit messen und mit dem KOM vergleichen | KOM-Pacing |
| F11 | Karte mit eigener Position und Fahrtrichtung | „Maps Features“ |
| F12 | Zielsuche („Wohin?“) mit Treffern nach Entfernung | „Gute einfache Navigation“ |
| F13 | Fahrradroute berechnen, anzeigen, beenden | Navigation |
| F14 | Abbiegehinweise: Pfeil, Entfernung, Straßenname; optional Ansage | Navigation |
| F15 | Reststrecke und Ankunftszeit | Navigation |
| F16 | Neuberechnung, wenn die Route verlassen wird | Navigation |
| F17 | Regenradar als ein-/ausblendbare Kartenebene mit Zeitstempel | „Regenradar“ |
| F18 | Fertige Route als GPX laden, Abbiegehinweise aus dem Verlauf | „Routen“ |
| F19 | Einmalige Strava-Anmeldung; Token erneuert sich selbst | „müssen mit Strava synchronisieren“ |
| F20 | Fahrt nach dem Beenden zu Strava hochladen (ein Knopf) | Strava-Sync |
| F21 | Ohne Netz bleibt die Fahrt erhalten und wird später automatisch hochgeladen | Strava-Sync, Datenverlust vermeiden |
| F22 | Trainings importieren: Workout-Datei (.zwo) oder Texteingabe | „Trainingsplan mit rein bringen“ |
| F23 | Ziel-Leistung je Abschnitt aus FTP (%) oder fest in Watt; Rampen; freie Abschnitte | Trainingsplan |
| F24 | Trainingsliste nach Datum, heutiges Training hervorgehoben | Trainingsplan |
| F25 | Workout abfahren: Ziel-Watt groß, gleicher Farbbalken, Countdown, Vorschau, Pause/Weiter/Beenden | Trainingsplan |
| F26 | Training als erledigt markieren, Ø-Leistung gegen Ziel; Name geht an Strava | Trainingsplan |
| F28 | Tempo, Leistung und Puls sind auf jedem Bildschirm sichtbar (Karte, Training, KOM, Menü; auf „Daten“ ohnehin) | „Leistung und Puls muss immer da sein“ |
| F29 | Legende zum Regenradar (leicht – mäßig – stark – Gewitter) | „für das Regenradar Legende bauen“ |
| F30 | Zeitleiste zum Verschieben über die letzten zwei Stunden, mit Abspielen | „Zeitleiste zum Verschieben“ |
| F31 | KOM-Reiter zeigt immer den Namen des aktuellen bzw. nächsten KOM, Entfernung und Zeit bis zum Start, Kenndaten (Länge, Steigung, KOM-Zeit, nötige Leistung, Wind) und den übernächsten KOM; oben bleibt die Soll-Leistung | „live sehen, welcher KOM gleich kommt“ |
| F27 | KOM-Segmente und KOM-Zeiten aus Strava laden – auch nie gefahrene | „müssen aus Strava importierbar sein“ |
| F32 | KOMs live aus Strava: Sobald eine Fahrt läuft, lädt die App die Segmente rund um die Position und voraus von selbst – bekannt aus den eigenen Fahrten der Umgebung, den Stern-Segmenten und, wo Strava sie erlaubt, der Segmentsuche – (KOM-Zeit, Verlauf, Höhenprofil), zeigt den nächsten mit Richtung, Entfernung und nötiger Leistung, speichert sie für später und frischt KOM-Zeiten täglich auf; abschaltbar im Menü | „er muss sie sich quasi live aus Strava ziehen“ |
| F33 | Tipp auf ein Segment in der Karte zeigt eine Kurzübersicht: Länge, Steigung, KOM-Zeit, nötiges Tempo, nötige Leistung beim aktuellen Wind und eine Einschätzung, ob das mit der eigenen Leistung machbar ist (Bestwerte je Dauer aus den Strava-Fahrten mit Powermeter der letzten 120 Tage; solange weniger als drei vorliegen, aus der FTP geschätzt); von dort lässt sich zum Start navigieren | „kurze Übersicht wie schnell, wie viel Leistung nötig und ob machbar“ |
| F34 | Native iPhone-App (Ordner `app/`, Capacitor): lädt die Web-App von GitHub Pages, sodass ein einmaliger Bau genügt; Standort läuft im Hintergrund weiter, Powermeter und Pulsgurt koppeln direkt über Bluetooth, der Bildschirm bleibt über den nativen Dienst an | „Ich will am liebsten eine App dafür richtig auf meinem iPhone haben“ |
| F35 | Radar-Rücklicht über Bluetooth (Garmin-Varia-kompatibles Radarprofil): Fahrzeuge von hinten erscheinen auf jeder Ansicht als Leiste am linken Rand mit Abstand; Warnton beim ersten Fahrzeug, rot und dreifacher Ton ab 60 km/h Annäherung, Entwarnung wenn frei; Probe-Knopf im Menü | „dass ich gewarnt werde wenn ein Auto kommt“ |
| F36 | Eingebauter 12-Wochen-Trainingsplan ab dem ersten Montag im Januar: drei Blöcke (Grundlage, Aufbau, KOM-Schärfe) mit je einer Erholungswoche, über 20 verschiedene Einheiten mit Begründung, Vorgaben in Prozent der FTP; Trainings-Reiter zeigt die nächste Einheit, den Plan nach Wochen und eigene Trainings; FTP-Test schlägt neue FTP vor; Plan verschiebbar. Menü in vier Bereiche gegliedert | „Überlege dir einen Trainingsplan für mich ab Januar und integriere ihn mit verschiedenen Einheiten“, „Räum die App etwas auf“ |
| F37 | Rollentrainer: Schalter „Auf der Rolle fahren“ – Aufzeichnung ohne GPS (Tempo und Strecke aus der Leistung, Pause ohne Tritt, Strava-Upload als Indoor-Fahrt), Vorgaben auf 93 % der FTP gesenkt (einstellbar), lange Ausfahrten durch kürzere Rollen-Einheiten ersetzt; Smart-Trainer über Bluetooth (FTMS) stellt den Widerstand auf die Ziel-Watt, Leistung bevorzugt vom Powermeter am Rad | „Mach den Plan auch für den Rollentrainer nutzbar“, „auf der Rolle schaffe ich nicht so viel Leistung“, „Wahoo KICKR ROLLR … Rennrad mit Powermeter“ |
| F38 | Ruhige, flache Oberfläche im Stil von iOS (Systemschrift, eine Akzentfarbe, gruppierte Listen, iOS-Schalter, durchscheinende Leisten, helles und dunkles Design); Wischen wechselt den Reiter (außer auf der Karte, in Eingaben, im laufenden Segment oder Training); kurze Übergänge beim Reiterwechsel, Aufklappen und bei Zustandswechseln, abschaltbar über „Bewegung reduzieren“ in iOS | „minimalistisch Look wie bei Apple“, „schöne Animationen, wenn man wischt oder sich was ändert“ |
| F39 | Bester Tag für ein Segment: aus der Windvorhersage der nächsten sechs Tage je Tag die günstigste Stunde (7–20 Uhr) und die dann nötige Leistung; der leichteste Tag ist hervorgehoben. Geladen wird erst auf Tipp | „Bester Tag für einen KOM“ |
| F40 | KOM-Runde: Knopf auf der Karte schlägt bis zu drei beim heutigen Wind machbare Segmente im Umkreis von 12 km vor und führt als Route über jedes Segment und zurück zum Standort | „KOM-Routen“ |
| F41 | Fahrten aus Strava haken Planeinheiten ab: gleiche Tag (sonst ±1 Tag), mindestens 60 % der geplanten Dauer; Abruf höchstens alle drei Stunden beim Öffnen des Trainings-Reiters. Der FTP-Test zählt nur in der App | „Fertige Fahrten aus Strava abhaken“ |
| F42 | Der Plan schlägt Anpassungen vor und ändert nichts von selbst: mehrere offene Einheiten → Plan schieben; eine offene → auslassen; deutliche Ermüdung (Frische unter −25) oder klar verfehltes Ziel → nächste harte Einheit 10 % leichter | „Plan passt sich an“ |
| F43 | Formkurve aus den Strava-Fahrten der letzten sechs Monate: Fitness (42 Tage), Ermüdung (7 Tage), Frische als Kennzahlen, Verlauf über acht Wochen, Tageswerte per Fingertipp, Wochentabelle | „Formkurve“ |
| F44 | Der KOM-Reiter nennt beim nächsten Segment, ob es machbar ist (wie das Segment-Blatt der Karte) | Prüfrunde 1 |
| F45 | Datensicherung im Menü: Einstellungen, Plan, Segmente und Bestwerte als Datei sichern und wieder einlesen; Strava-Schlüssel und laufende Aufzeichnung sind nicht enthalten | Prüfrunde 1 |
| F46 | Ansagen im Segment: Start mit Ziel-Leistung, alle 15 s der Stand zum Plan, „Noch 200 Meter“; abschaltbar über „Ansagen“ | Prüfrunde 2 |
| F47 | Daten-Reiter zeigt die Leistungszone (aus der FTP) und, wenn ein Maximalpuls eingetragen ist, die Pulszone | Prüfrunde 2 |
| F48 | „Erste Schritte“ oben im Menü (Powermeter koppeln, Strava verbinden, FTP und Gewicht prüfen) mit Stand; ausblendbar. Strava-Einrichtung als drei nummerierte Schritte. Zahlen in deutscher Schreibweise; Tippflächen mindestens 44 px | Prüfrunde 3 |
| F49 | Zusammenfassung der Fahrt im Menü (Strecke, Zeit, Ø- und Höchstwerte, Arbeit, Höhenmeter, gefahrene Segmente mit Zeit gegen KOM); Hinweis darauf beim Pausieren; Ansage am Segment-Ende. Die Datenanzeige schreibt nur geänderte Werte | Prüfrunde 4 |
| F50 | Knöpfe, die etwas löschen (Aufzeichnung verwerfen, Plan entfernen, Strava trennen), sind rot und fragen nach; ohne Aufzeichnung sind Export und Verwerfen ausgeblendet | Prüfrunde 5 |
| F51 | Der Trainingsplan zielt auf KOMs von rund zwei Minuten: Block 1 Grundlage und VO2max, Block 2 Aufbau der 2-Minuten-Leistung (135–140 % der FTP), Block 3 KOM-Tempo (150–160 %), Laktat-Härte und KOM-Proben. Ein 2-Minuten-Test in Woche 1, 8 und 12 misst die Leistung; harte Intervalle ab 130 % richten sich danach (±20 % bzw. +25 %) | „auf KOMs trainieren, also 2 min Leistung“ |
| F52 | Die iPhone-App startet auch ohne Netz: Sie bringt die App-Fassung vom Bau mit und lädt sie, wenn die Netz-Fassung nicht erreichbar ist. Einstellungen, Plan, Segmente und die laufende Fahrt liegen zusätzlich im Gerätespeicher, damit beide Fassungen denselben Stand haben | „start auch ohne Netz einbauen“ |
| F53 | Abgleich Trainer ↔ Powermeter: Kommt die Leistung vom Powermeter am Rad, führt die App die Vorgabe an den Smart-Trainer nach (höchstens −30 % bis +50 %), bis am Powermeter die Ziel-Watt ankommen; der gefundene Faktor bleibt gespeichert | „Den Abgleich muss die App mit machen“ |
| F54 | Auf der Rolle läuft die iPhone-App im Hintergrund weiter (z. B. wenn ein Video vorn ist): Solange Training oder Aufzeichnung laufen, hält ein grober Standortdienst sie wach | „Läuft die App im Hintergrund weiter wenn ich Netflix an habe?“ – „Ja“ |
| F55 | Übersicht „Deine Fahrten“ im Reiter Training: Stunden, Kilometer und Höhenmeter je Woche (acht Wochen) und je Monat (fünf Monate) aus den Strava-Fahrten, mit Balken für die Fahrzeit | „Bau die Übersicht meiner Aktivitäten pro Woche und Monat ein“ |
| F56 | Eigene Versuche je Segment: Zeit, drei Zwischenzeiten und Ø-Leistung werden gespeichert; nach dem Segment und im Segment-Fenster steht der Vergleich mit dem besten Versuch samt dem Drittel, in dem die Zeit liegt | „KOM Jagd gefällt mir“ |
| F57 | „Machbare KOMs“ im KOM-Reiter: geladene Segmente nach nötiger Leistung im Verhältnis zur eigenen Höchstleistung (höchstens 112 %), leichteste zuerst; Stern merkt ein Segment vor und zeigt dazu den besten Tag nach Windvorhersage; Hinweis zur Frische von heute | „Bei KOM-Merkliste vor allem die, die machbar sind mit meinen Werten“ |
| F58 | „Auswertung“ im Reiter Training: Leistungskurve der letzten vier Wochen gegen die Zeit davor, Belastung je Woche, Frische-Vorschau für 14 Tage nach Plan, dazu Erkenntnisse in Worten | „ein paar coole Diagramme zur Form und noch bessere Auswertung und Analysen“ |
| F59 | Fliegender Start: vor dem Segment nennt die App das empfohlene Tempo an der Startlinie, den Zeitgewinn gegenüber dem jetzigen Tempo und ab wo zu beschleunigen ist; Ansage „Jetzt beschleunigen auf …“ | „Ja setze mal alles um“ (Anfahrt und fliegender Start) |
| F60 | Kraftreserve (W′): Dauerleistung und Vorrat aus den eigenen Bestwerten über 2 und 10 Minuten (sonst FTP und 20 kJ); Balken unter der Leistung im Daten-Reiter, im Segment neben dem Ziel mit Warnung und Ansage, wenn sie nicht bis ins Ziel reicht | „Ja setze mal alles um“ (Pacing nach der eigenen Leistungskurve) |
| F61 | Ehrliche Einschätzung je Segment: eigene bestmögliche Zeit, wenn die Leistung nicht reicht; ab wie viel Rückenwind es reicht; Hinweis, wenn die KOM-Zeit allein ohne Wind nicht plausibel ist | „Ja setze mal alles um“ (ehrliche Machbarkeit) |
| F62 | Versuchsvorschlag für gemerkte Segmente: Tag und Uhrzeit mit passendem Wind, Frische an dem Tag, Knopf stellt die Einheiten der zwei Tage davor 20 % leichter | „Ja setze mal alles um“ (Versuchsplanung mit der Form) |
| F63 | Karte während der Fahrt: Segmente nach Machbarkeit gefärbt (grün, orange, grau), gemerkte mit Stern; Hinweis auf den nächsten KOM mit Entfernung und nötiger Leistung, sobald er näher als 1,5 km ist | „Auch was einen Unterschied von der Datendarstellung und der Karte während der Fahrt macht“ |
| F64 | Daten-Reiter zeigt zusätzlich gewichtete Leistung (NP), Arbeit in kJ und Ø Puls | wie F63 |
| F65 | Mehr Vergangenheit für die KOMs: die letzten 200 Fahrten liefern Segmente, geladen werden bis zu 120 Segmente im Umkreis von 15 km; je Segment steht die eigene Strava-Bestzeit mit Zahl der Versuche und Abstand zum KOM, eigene KOMs erscheinen nicht mehr unter den machbaren | „die App soll mehr vergangene Fahrten und Segmente bei den KOMs berücksichtigen“ |
| F66 | Automatisch zu Strava hochladen: eine fertige Einheit auf der Rolle sofort, eine Fahrt draußen 30 Minuten nach „Pause“ ohne Weiterfahren; ohne Netz wird es nachgeholt; abschaltbar im Menü | „Auto Upload für Strava einbauen“ |
| F67 | Auf der Rolle zählen Fahrzeit und Strecke nach der echten vergangenen Zeit, auch wenn die App im Hintergrund seltener zum Zug kommt | „ging die 1. Einheit nur 47 Minuten obwohl da was von 65 stand“ |
| F68 | Vorschau der Trainingseinheiten: vorab der Ablauf als Liste (Zeitpunkt, Dauer, Watt, Zone in Farbe, Wiederholungen zusammengefasst); während der Einheit der Verlauf mit Marke und die nächsten drei Abschnitte mit Zeit bis dahin | „Eine Vorschau für die Trainingseinheiten wäre cool sowohl im Vorhinein, als auch während der Einheit“ |
| F69 | Geist-Fahrer: im Segment der Abstand in Metern zum eigenen besten Versuch, ohne eigenen Versuch zum KOM; jeder Versuch wird als Spur gespeichert (beste und drei neueste je Segment) | Auswahl aus der Ideenliste: KOM Nr. 3 |
| F70 | Segment-Ansicht: breiter Balken vor/hinter dem Plan mit Geist-Marke, Nebenwerte ausgeblendet | Auswahl: Daten Nr. 18 |
| F71 | Taktik je Segment: Ziel-Leistung je Drittel mit Grund (Anstieg, Gefälle, Wind) vor dem Start und im Segment-Blatt der Karte | Auswahl: KOM Nr. 4 |
| F72 | Gruppen-Modus: Schalter „Heute in der Gruppe fahren“, rechnet mit 28 % weniger Luftwiderstand, gilt nur für den Tag | Auswahl: KOM Nr. 8 |
| F73 | Leistungsverlauf der letzten 5 Minuten als Linie im Daten-Reiter, mit FTP-Linie | Auswahl: Daten Nr. 19 |
| F74 | Wind-Pfeile auf der Karte: je Segment ein Pfeil in Windrichtung, grün = hilft, rot = bremst | Auswahl: Karte Nr. 10 |
| F75 | Meine Fahrten: Knopf blendet die Verläufe der letzten 120 Fahrten aus Strava ein; nennt, wie viele geladene Segmente noch nie probiert wurden | Auswahl: Karte Nr. 14 |
| F76 | Höhenprofil der Route mit Position, Höhenmetern und Segmenten unterwegs | Auswahl: Karte Nr. 12 |
| F77 | Regen auf der Route: Wahrscheinlichkeit, Stelle und Zeit bis dahin aus der Stundenvorhersage, alle 15 Minuten aufgefrischt | Auswahl: Karte Nr. 15 |
| F78 | KOM-Runde für heute: gemerkte Segmente zuerst, eigene KOMs bleiben draußen (ergänzt F40) | Auswahl: Karte Nr. 11 |
| F79 | Fahrt-Bericht: nach dem Speichern oder Hochladen bleibt je Fahrt ein Bericht (Kennzahlen, Leistungskurve, Zeit in den Zonen, beste Leistungen, Segmente, Fazit); die letzten 30 im Training unter „Letzte Fahrten“ | Auswahl: Auswertung Nr. 23 |
| F80 | Bestwerte-Meldung: neue beste Leistung über 5 s, 1, 2, 5 oder 20 Minuten wird sofort gemeldet und steht im Bericht | Auswahl: Auswertung Nr. 24 |
| F81 | Vergleich zweier Versuche im Segment-Blatt: Tempo über die Strecke als zwei Linien, Stelle mit dem größten Zeitverlust | Auswahl: Auswertung Nr. 25 |
| F82 | Monatsbericht: Fahrten, Zeit, Strecke, Höhenmeter, Belastung, Rollenanteil, Bestwerte und KOM-Versuche je Monat, sechs Monate zurück | Auswahl: Auswertung Nr. 26 |
| F83 | Rolle gegen Straße: Verhältnis der besten 20-Minuten-Leistung drinnen und draußen aus Strava, per Knopf als Rollen-Prozent übernommen | Auswahl: Auswertung Nr. 27 |
| F84 | Eigene Datenseite: zweite Seite im Daten-Reiter (Tipp auf das Tempo) mit sechs im Menü wählbaren Werten | Auswahl: Daten Nr. 17 |
| F85 | Segment auf der Rolle nachfahren: Tempo aus Leistung und Steigung, der Trainer stellt die Steigung ein, Anzeige und Geist wie draußen; das Ergebnis zählt nicht als echter Versuch | Auswahl: Rolle Nr. 28 |
| F86 | KOM-Training aus dem Segment: Wiederholungen in der Dauer des Segments mit der nötigen Leistung, angelegt aus dem Segment-Blatt | Auswahl: Rolle Nr. 29 |
| F87 | Eigene Strecken nachfahren: die ersten 5 km einer Strava-Fahrt als Strecke mit Zielzeit (90 % der Rollen-FTP) und Geist des besten Rollen-Versuchs; Liste „Auf der Rolle nachfahren“ im Training | Auswahl: Rolle Nr. 30 |
| F88 | Empfehlung drinnen oder draußen: bestes Zeitfenster bei Tageslicht für die Dauer der Einheit aus der Stundenvorhersage (Regen, Temperatur, Wind, Sonnenuntergang); harte Einheiten kippen eher zur Rolle, lange eher nach draußen | Wunsch: tägliches Dashboard |
| F89 | Tagesübersicht oben im Training: Frische, Fitness, Wochenstunden, Form in einem Satz, Einheit des Tages, Empfehlung mit Knopf zum Umstellen, KOM-Tipp an frischen Tagen; Vorhersage höchstens alle zwei Stunden | Wunsch: tägliches Dashboard |
| F90 | Einmal am Tag öffnet die App mit der Tagesübersicht (nur mit Plan oder Fahrten und ohne laufende Aufzeichnung) | Wunsch: tägliches Dashboard |
| F91 | Spiel zur Einheit: die Vorgaben der laufenden Einheit bilden einen Tunnel (15 s zurück, 45 s voraus), durch den man mit der Leistung fliegt – bei vom Trainer geregelter Leistung mit der Trittfrequenz; Punkte, Serie mit Multiplikator, Sterne je Abschnitt, Rekord je Einheit; Ablauf und Vorgaben der Einheit bleiben unverändert, Tippen auf die Karte schaltet zur großen Zahl | Wunsch: Spiele passend zur Einheit |

### Nicht funktional

| Nr. | Anforderung |
|---|---|
| N1 | Bedienbar am Lenker: große Zahlen, große Tasten, höchstens ein Tipp bis zur wichtigsten Funktion |
| N2 | In der Sonne lesbar (helles Design), dunkel bei dunkler Systemeinstellung |
| N3 | Nichts geht verloren: Aufzeichnung, Segmente, Plan, Einstellungen überstehen Neuladen |
| N4 | Bildschirm bleibt während der Fahrt an |
| N5 | Keine Skriptfehler im Betrieb |
| N6 | Zugangsdaten bleiben auf dem Gerät (kein eigener Server) |
| N7 | Startet sofort und auch ohne Internet (App-Dateien und Kartenkacheln liegen auf dem Gerät); eine neue Fassung meldet sich und wird nie mitten in der Aufzeichnung geladen |
| N8 | Fehlertolerant: Ein Fehler in einem Teil hält Anzeige und Aufzeichnung nicht an und steht im Menü unter „Diagnose“; die Aufzeichnung übersteht ein Neuladen der Seite; voller Speicher führt nicht zum Absturz |
| N9 | Akku schonen: Bildschirm bleibt nur an, solange gefahren, aufgezeichnet, navigiert oder trainiert wird; Karte bewegt sich nur bei Positionsänderung; GPS ruht im Hintergrund ohne Aufzeichnung; dunkles Design wählbar |

## 2. Design

### Aufbau

```
index.html   Oberfläche, 5 Reiter: Karte · Daten · Training · KOM · Menü
core.js      Physik und Pacing (ohne Oberfläche, läuft auch in node)
app.js       GPS, Sensoren, Wetter, Aufzeichnung, KOM-Ablauf, Einstellungen
nav.js       Karte, Suche, Routing, Abbiegehinweise, Regenradar
strava.js    Anmeldung, Token, Hochladen
training.js  Plan-Import, Workout-Ablauf
```

`app.js` ruft einmal pro Sekunde `tick()` auf und reicht den Takt an die anderen Module weiter (`hooks`).
Alle Daten liegen im Speicher des Browsers (`localStorage`); es gibt keinen eigenen Server.

### Entscheidungen

| Entscheidung | Grund | Preis |
|---|---|---|
| Web-App statt App-Store-App | Ohne Mac, Xcode und Entwicklerkonto installierbar | Bluetooth nur im Browser „Bluefy“, nicht in Safari |
| Kein eigener Server | Nichts zu betreiben, Daten bleiben auf dem Gerät (N6) | Strava Client-Secret liegt im Telefon; Trainingsplan muss importiert werden |
| Fünf feste Reiter, kein verschachteltes Menü | N1: jede Hauptfunktion mit einem Tipp | Einstellungen stehen alle untereinander im Menü |
| Gleicher Farbbalken für KOM und Training | Einmal lernen, überall verstehen | – |
| Karte nach Norden, Pfeil zeigt Fahrtrichtung | Ruhiges Bild, kein Kompass nötig | Kein Mitdrehen der Karte |

### Externe Dienste

| Dienst | Zweck |
|---|---|
| OpenStreetMap | Kartenbild |
| Photon (Komoot), Ersatz: Nominatim | Zielsuche |
| OSRM `routed-bike` (FOSSGIS) | Fahrradroute mit Abbiegeschritten |
| RainViewer | Regenradar |
| Open-Meteo | Wind, Temperatur, Luftdruck |
| Strava | Segmente, KOM-Zeiten, Hochladen |

### Rechenmodell (F8)

`P = (m·g·(sin θ + Crr) + ½·ρ·CdA·(v+w)·|v+w|) · v / η`, Gegenwind `w` aus Windrichtung und Fahrtrichtung,
Luftdichte `ρ` aus Druck und Temperatur. Die Soll-Leistung ist die konstante Leistung, mit der der Rest des Segments
ab der aktuellen Position und dem aktuellen Tempo genau in der verbleibenden Zeit (KOM − 1 s) zu schaffen ist.
CdA 0,37 m² ist aus fünf deiner Fahrten bestimmt.

## 3. Funktionen und Bedienung

- **Karte:** „Wohin?“ antippen, Ziel wählen – die Route startet sofort. Oben der nächste Abbiegehinweis, unten Tempo, Reststrecke, Ankunft, „Beenden“. Rechts: Regenradar, GPX-Route, Zentrieren. Langer Druck auf die Karte setzt ein Ziel.
- **Daten:** Tempo groß, acht Kacheln, „Start/Pause“, danach „Zu Strava hochladen“.
- **Training:** Liste der Workouts, „Starten“. Während des Workouts Ziel-Watt, Farbbalken, Countdown.
- **KOM:** öffnet sich am Segment von selbst.
- **Menü:** Sensoren, Strava, Fahrt, KOM-Segmente, Fahrer & Rad, Wind.

Textformat für Trainings: erste Zeile Name, optional Datum (`2026-12-31` oder `31.12.`), dann je Zeile ein Abschnitt:
`15min 55%` · `90s 320W` · `4x 8min 100% / 4min 50%` · `rampe 10min 50-75%` · `5min frei`.

## 4. Tests

`node web/tests/e2e.js` startet die App in einem emulierten iPhone 14 und prüft sie mit künstlichem GPS,
nachgebildeten Bluetooth-Sensoren und nachgebildeten Diensten. Mit `--online` zusätzlich gegen die echten Dienste.
`node web/test_core.js` prüft das Rechenmodell allein. Ergebnis des letzten Laufs: `web/tests/ergebnis.json`.

| Anforderung | Automatisch geprüft | Offen (nur am echten Gerät prüfbar) |
|---|---|---|
| F1, F4, F5, F6, F7, F9, F10 | ja | GPS-Genauigkeit des iPhones |
| F2 | Dienst erreichbar (`--online`) | – |
| F3 | ja, mit nachgebildeten Sensoren | echter SRAM-Powermeter und Pulsgurt in Bluefy |
| F8 | ja: virtueller Fahrer folgt der Anzeige und kommt 1 s unter KOM an; Modell gegen 21 echte Segmentzeiten: Abweichung im Median +1,3 %, im Einzelfall im Mittel rund 9 % | Praxis am Segment |
| F11–F18 | ja; F11, F13, F17 auch gegen echte Dienste | Sprachansage, langer Druck auf die Karte, Verhalten bei schwachem Netz; die Zielsuche (Photon) war aus der Testumgebung nicht erreichbar |
| F19–F21 | ja, mit nachgebildetem Strava | echte Anmeldung und echter Upload (braucht die Web-Adresse der App) |
| F22–F26, F28–F31 | ja | – |
| F27 | von Hand gegen echtes Strava geprüft | – |
| F32 | ja, mit nachgebildetem Strava | unterwegs mit echtem Strava (die Segmentsuche lehnt Strava für diesen Zugang ab; Limit 100 Abfragen je 15 min) |
| F33 | ja | Leistungsdaten vom echten Strava |
| F34 | nur die Brücke, mit nachgebildeter App-Umgebung | Bau in Xcode, Verhalten auf dem echten iPhone (Hintergrund, Bluetooth, Strava-Anmeldung) |
| F35 | ja, mit nachgebildeten Radardaten | ob das Sigma Reco 80 Link dieses Bluetooth-Profil spricht; Ton auf dem echten iPhone |
| F36 | ja | ob Umfang und Härte zur tatsächlichen Form passen |
| F37 | ja, mit nachgebildetem Trainer | Steuerung des echten KICKR ROLLR, Upload einer Fahrt ohne GPS zu Strava |
| F38 | Wischen und Funktionserhalt ja; das Aussehen nur per Screenshot | Wirkung und Flüssigkeit der Animationen auf dem echten iPhone |
| F39 | ja, mit nachgebildeter Vorhersage | echte Vorhersage und ob der Tag in der Praxis stimmt |
| F40 | ja, mit nachgebildetem Routendienst | ob die echte Route das Segment in der richtigen Richtung trifft |
| F41 | ja, mit nachgebildeter Strava-Liste | Abgleich mit dem echten Konto |
| F42 | ja | – |
| F43 | ja, mit nachgebildeten Fahrten; Aussehen per Screenshot | Werte mit dem echten Konto |
| F44 | ja | – |
| F45 | ja (Inhalt und Einlesen); das Teilen der Datei nicht | Teilen-Dialog in Bluefy und in der iPhone-App |
| F46 | ja (Texte und Zeitpunkte); der Ton nicht | Sprachausgabe am iPhone, vor allem bei gesperrtem Bildschirm |
| F47 | ja | – |
| F48 | ja | – |
| F49 | ja | – |
| F50 | ja (Verwerfen); Strava trennen nur gelesen | – |
| F51 | ja | ob die Vorgaben in der Praxis fahrbar sind |
| F52 | nur der Datenabgleich mit nachgebildetem Gerätespeicher | der Start ohne Netz selbst und der Wechsel zwischen beiden Fassungen am iPhone |
| F53 | ja, als Rechnung mit nachgebildeter Abweichung | das Verhalten am echten KICKR ROLLR (Einschwingzeit, Ruhe der Regelung) |
| F54 | nur dass der Dienst startet und endet | ob iOS die App damit wirklich weiterlaufen lässt und die Trainer-Regelung im Hintergrund arbeitet |
| F55 | ja, mit nachgebildeten Strava-Fahrten | die Zahlen mit echten Strava-Daten |
| F56 | ja, in der Fahrsimulation | Zwischenzeiten bei echtem GPS |
| F57 | ja, mit nachgebildeten Segmenten und Wetter | Auswahl und Reihenfolge mit echten Strava-Segmenten |
| F58 | ja, mit nachgebildeten Bestleistungen und Fahrten | die Zahlen mit echten Strava-Daten |
| F59 | ja, in der Fahrsimulation (Hinweis „Tempo passt“ und die Ansage zum Beschleunigen) | die Höhe des Zeitgewinns und die Wirkung auf der Straße |
| F60 | ja, in der Fahrsimulation mit Powermeter | ob das Modell zur eigenen Ermüdung passt |
| F61 | ja, als Rechnung | die Grenze für „allein nicht plausibel“ ist eine grobe Annahme |
| F62 | Vorschlag ja; der Knopf zum Leichterstellen nicht (im Test lag kein Training davor) | mit echter Wettervorhersage und echtem Plan |
| F63 | ja, in der Fahrsimulation | Lesbarkeit der Farben auf der echten Karte in der Sonne |
| F64 | ja, in der Fahrsimulation | – |
| F65 | nur die Anzeige der Bestzeit mit nachgebildeten Werten | das Einlesen der Bestzeit und der 200 Fahrten aus dem echten Strava, Speicherbedarf bei 120 Segmenten |
| F66 | ja, mit nachgebildetem Strava | der Ablauf mit dem echten Strava, besonders wenn die App während der 30 Minuten im Hintergrund liegt |
| F67 | ja, mit künstlich verspätetem Takt | ob das die 47 statt 65 Minuten am echten iPhone erklärt |
| F68 | ja | Lesbarkeit auf dem Rad aus einem Meter Abstand |
| F69 | ja, gegen den KOM-Plan; der Abstand zum eigenen Versuch nur rechnerisch | zweiter Versuch auf der Straße gegen den eigenen Geist |
| F70 | ja, in der Fahrsimulation | Lesbarkeit bei voller Fahrt |
| F71 | ja | ob die Empfehlung auf der Straße sinnvoll ist |
| F72 | ja | ob 28 % zur echten Gruppe passen (hängt von Position und Gruppengröße ab) |
| F73 | ja | – |
| F74 | ja | Lesbarkeit bei vielen Segmenten dicht beieinander |
| F75 | ja, mit zwei nachgebildeten Verläufen | Tempo und Speicher mit 120 echten Fahrten |
| F76 | ja, mit nachgebildeten Höhen | lange Routen, Segmente auf der Route |
| F77 | ja, mit nachgebildeter Vorhersage | Treffsicherheit; die Vorhersage ist stundengenau, nicht minutengenau |
| F78 | nein, nur die Sortierung im Code | die ganze Runde auf der Straße |
| F79 | ja, mit nachgebildeter Fahrt | Bericht nach einer echten langen Fahrt |
| F80 | ja | Vergleichswerte aus dem echten Strava |
| F81 | ja, mit zwei nachgebildeten Spuren | zwei echte Versuche |
| F82 | ja, mit vier nachgebildeten Fahrten | echte Monate |
| F83 | ja, mit nachgebildeten Werten | ob Strava Rollenfahrten zuverlässig als solche kennzeichnet |
| F84 | ja | Bedienung mit Handschuhen |
| F85 | ja, mit nachgebildetem Trainer im Zeitraffer | ob der KICKR ROLLR die Steigungsvorgabe annimmt und wie sich das anfühlt |
| F86 | ja | die Einheit am echten Trainer |
| F87 | ja, mit nachgebildeter Fahrt ohne Höhen | echte Fahrten mit Höhenprofil |
| F88 | ja, mit nachgebildeter Vorhersage | ob die Schwellen (Regen 35/60 %, 5 °C, Wind 8/11 m/s) zum eigenen Empfinden passen |
| F89 | ja | echte Strava-Daten und echte Vorhersage |
| F90 | ja | – |
| F91 | ja, im Zeitraffer mit gleichbleibender Leistung | Spielgefühl am echten Trainer, ob die Trittfrequenz-Bereiche passen, Akkuverbrauch der Bewegung |
| N3, N5 | ja | – |
| N7, N8 | ja | Offline-Start auf dem iPhone (Safari und Home-Bildschirm) |
| N9 | nein (nur über die übrigen Tests abgesichert) | tatsächlicher Akkuverbrauch auf dem iPhone |
| N1, N2, N4 | Sichtprüfung an Bildschirmfotos | am Lenker, in der Sonne, Akkulaufzeit |
