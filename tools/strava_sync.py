#!/usr/bin/env python3
"""Importiert Strava-Segmente komplett aus der Strava-API - auch solche, die du noch nie gefahren bist.

    python3 tools/strava_sync.py                 # alle in Strava mit Stern markierten Segmente
    python3 tools/strava_sync.py 9024640 1737331 # zusaetzlich/stattdessen bestimmte Segment-IDs
                                                 # (ID = Zahl in strava.com/segments/<ID>)

Je Segment: Name, offizielle Laenge, KOM-Zeit, Streckenverlauf + Hoehenprofil.
Schreibt segments/<id>.gpx, segments/katalog.json und setzt genau diese Segmente in config.json aktiv.
Danach: python3 tools/build_segments.py

Token: in der Cloud-Sitzung setzt ihn der Proxy; lokal STRAVA_TOKEN=<Zugriffs-Token> setzen.
"""
import json
import os
import subprocess
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
API = "https://www.strava.com/api/v3"


def get(path):
    hdr = ["-H", "Authorization: Bearer " + os.environ["STRAVA_TOKEN"]] if os.environ.get("STRAVA_TOKEN") else []
    out = subprocess.run(["curl", "-sS", "-m", "30"] + hdr + [API + path], capture_output=True, text=True).stdout
    return json.loads(out)


def secs(s):
    v = 0
    for p in s.replace("s", "").strip().split(":"):
        v = v * 60 + int(p)
    return v


def main():
    ids = [a.rstrip("/").split("/")[-1] for a in sys.argv[1:]]
    starred = get("/segments/starred?per_page=200")
    if isinstance(starred, list):
        for s in starred:
            if s.get("activity_type") == "Ride" and str(s["id"]) not in ids:
                ids.append(str(s["id"]))
        print(f"{len(starred)} Segmente mit Stern in Strava gefunden.")
    else:
        raise SystemExit(f"Strava-API: {starred.get('message')} (Token abgelaufen?)")
    if not ids:
        raise SystemExit("Keine Segmente: in Strava Segmente mit Stern markieren oder IDs angeben.")
    cat_path = os.path.join(ROOT, "segments", "katalog.json")
    cat = json.load(open(cat_path)) if os.path.exists(cat_path) else {}
    done = []
    for sid in ids:
        d = get(f"/segments/{sid}")
        st = get(f"/segments/{sid}/streams?keys=latlng,distance,altitude&key_by_type=true")
        if "xoms" not in d or "latlng" not in st:
            print(f"  --  {sid}: {d.get('message', 'kein Streckenverlauf')}")
            continue
        ll, alt = st["latlng"]["data"], st["altitude"]["data"]
        with open(os.path.join(ROOT, "segments", f"{sid}.gpx"), "w") as f:
            f.write('<?xml version="1.0"?>\n<gpx version="1.1"><trk><trkseg>\n')
            for (la, lo), e in zip(ll, alt):
                f.write(f'<trkpt lat="{la}" lon="{lo}"><ele>{e}</ele></trkpt>\n')
            f.write("</trkseg></trk></gpx>\n")
        c = cat.setdefault(sid, {})
        c.update({"name": d["name"], "distance_m": d["distance"], "kom_time_s": secs(d["xoms"]["kom"]),
                  "hoehe_m": round(alt[-1] - alt[0], 1),
                  "pr_s": (d.get("athlete_segment_stats") or {}).get("pr_elapsed_time"),
                  "quelle": "strava-api"})
        done.append(sid)
        pr = c["pr_s"]
        print(f"  ok  {sid:>9s} {d['name'][:36]:36s} {d['distance']:6.0f} m  {c['hoehe_m']:+5.1f} m  "
              f"KOM {d['xoms']['kom']:>6s}  " + (f"deine Bestzeit {pr} s" if pr else "noch nie gefahren"))
    json.dump(cat, open(cat_path, "w"), indent=1, ensure_ascii=False)
    cfg_path = os.path.join(ROOT, "config.json")
    cfg = json.load(open(cfg_path))
    known = {s.get("strava_id"): s for s in cfg["segments"]}
    for s in cfg["segments"]:
        s["active"] = False
    for sid in done:
        c = cat[sid]
        entry = {"name": c["name"], "kom_time_s": c["kom_time_s"], "gpx": f"segments/{sid}.gpx",
                 "distance_m": c["distance_m"], "strava_id": sid, "active": True}
        if sid in known:
            known[sid].update(entry)
        else:
            cfg["segments"].append(entry)
    json.dump(cfg, open(cfg_path, "w"), indent=2, ensure_ascii=False)
    print(f"{len(done)} Segment(e) aktiv in config.json. Jetzt: python3 tools/build_segments.py")


if __name__ == "__main__":
    main()
