#!/usr/bin/env python3
"""Importiert Strava-Segmente aus einer eigenen Fahrt.

Strava liefert je Fahrt die Segment-Leistungen (Laenge, Zeit, Schnitt-Watt, Schnitt-Puls),
aber nicht den Streckenverlauf. Dieser wird hier in der Fahrt wiedergefunden: gesucht wird
das Zeitfenster, dessen Dauer, Strecke, Watt- und Puls-Schnitt zur Segment-Leistung passen.

Eingabe:  data/rides/<fahrt>.json   (Streams: time, distance, altitude, watts, heart_rate, location)
          data/efforts/<fahrt>.json (Liste [segment_id, name, laenge_m, zeit_s, watt, puls])
Ausgabe:  segments/<segment_id>.gpx + segments/katalog.json
"""
import bisect
import json
import os
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))


def main():
    rid = sys.argv[1]
    r = json.load(open(os.path.join(ROOT, "data", "rides", rid + ".json")))
    efforts = json.load(open(os.path.join(ROOT, "data", "efforts", rid + ".json")))
    t, d, w, hr = r["time"], r["distance"], r["watts"], r["heart_rate"]
    alt, loc = r["altitude"], r["location"]
    n = len(t)
    cat_path = os.path.join(ROOT, "segments", "katalog.json")
    cat = json.load(open(cat_path)) if os.path.exists(cat_path) else {}
    for sid, name, dist, el, aw, ah in efforts:
        best = None
        for i in range(n):
            j = bisect.bisect_left(t, t[i] + el)
            if j >= n or t[j] - t[i] != el or abs(d[j] - d[i] - dist) / dist > 0.06:
                continue
            for a, b in ((i, j), (i, j + 1), (i + 1, j + 1)):
                ws = [x or 0 for x in w[a:b]]
                hs = [x or 0 for x in hr[a:b]]
                e = abs(sum(ws) / len(ws) - aw) + abs(sum(hs) / len(hs) - ah)
                if best is None or e < best[0]:
                    best = (e, i, j)
        if best is None or best[0] > 0.02:
            print(f"  --  {name}: nicht eindeutig gefunden, uebersprungen")
            continue
        _, i, j = best
        with open(os.path.join(ROOT, "segments", f"{sid}.gpx"), "w") as f:
            f.write('<?xml version="1.0"?>\n<gpx version="1.1"><trk><trkseg>\n')
            for q in range(i, j + 1):
                f.write(f'<trkpt lat="{loc[q][0]}" lon="{loc[q][1]}"><ele>{alt[q]}</ele></trkpt>\n')
            f.write("</trkseg></trk></gpx>\n")
        cat[sid] = {"name": name, "distance_m": dist, "hoehe_m": round(alt[j] - alt[i], 1),
                    "deine_zeit_s": el, "deine_watt": round(aw), "fahrt": rid}
        print(f"  ok  {sid:>9s}  {name[:38]:38s} {dist:6.0f} m  {alt[j] - alt[i]:+5.1f} m  "
              f"deine Zeit {el // 60}:{el % 60:02d} @ {aw:.0f} W")
    json.dump(cat, open(cat_path, "w"), indent=1, ensure_ascii=False)
    print(f"{len(cat)} Segmente im Katalog: {cat_path}")


if __name__ == "__main__":
    main()
