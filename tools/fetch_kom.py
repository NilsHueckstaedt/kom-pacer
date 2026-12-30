#!/usr/bin/env python3
"""Holt KOM-Zeit, eigene Bestzeit und offizielle Laenge je Segment aus der Strava-API
und schreibt sie in segments/katalog.json. Danach werden alle Segmente in config.json eingetragen.

Token: in der Cloud-Sitzung setzt der Proxy ihn automatisch; lokal: STRAVA_TOKEN=... setzen.
"""
import json
import os
import subprocess

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))


def secs(s):
    s = s.replace("s", "").strip()
    parts = [int(p) for p in s.split(":")]
    v = 0
    for p in parts:
        v = v * 60 + p
    return v


def main():
    cat_path = os.path.join(ROOT, "segments", "katalog.json")
    cat = json.load(open(cat_path))
    hdr = ["-H", "Authorization: Bearer " + os.environ["STRAVA_TOKEN"]] if os.environ.get("STRAVA_TOKEN") else []
    for sid, c in cat.items():
        out = subprocess.run(["curl", "-sS", "-m", "30"] + hdr +
                             [f"https://www.strava.com/api/v3/segments/{sid}"],
                             capture_output=True, text=True).stdout
        d = json.loads(out)
        if "xoms" not in d:
            print(f"  --  {sid} {c['name']}: {d.get('message')}")
            continue
        c["kom_time_s"] = secs(d["xoms"]["kom"])
        c["distance_m"] = d["distance"]
        c["pr_s"] = (d.get("athlete_segment_stats") or {}).get("pr_elapsed_time")
        c["name"] = d["name"]
        print(f"  ok  {sid:>9s} {c['name'][:36]:36s} KOM {d['xoms']['kom']:>6s}  PR {c['pr_s']} s")
    json.dump(cat, open(cat_path, "w"), indent=1, ensure_ascii=False)
    cfg_path = os.path.join(ROOT, "config.json")
    cfg = json.load(open(cfg_path))
    cfg["segments"] = [{"name": c["name"], "kom_time_s": c["kom_time_s"], "gpx": f"segments/{sid}.gpx",
                        "distance_m": c["distance_m"], "strava_id": sid}
                       for sid, c in cat.items() if c.get("kom_time_s")]
    json.dump(cfg, open(cfg_path, "w"), indent=2, ensure_ascii=False)
    print(f"{len(cfg['segments'])} Segmente in config.json eingetragen.")


if __name__ == "__main__":
    main()
