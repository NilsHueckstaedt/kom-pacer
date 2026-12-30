#!/usr/bin/env python3
"""Erzeugt resources/jsonData/segments.json fuer das Edge-Datenfeld.

Liest config.json. Je Segment:
  {"name": "...", "kom_time_s": 215, "gpx": "segments/datei.gpx", "distance_m": 1504.7}
oder (aus einer eigenen Fahrt ausgeschnitten):
  {"name": "...", "kom_time_s": 215, "ride": "20435065492", "from_m": 12000, "to_m": 13200}

Das Segment wird in max. 40 Abschnitte (Laenge, Steigung, Kurs) zerlegt und es
wird ein Pacing-Faktor je Abschnitt berechnet (bergauf / bei Gegenwind etwas
mehr, bergab weniger), der die noetige Normalized Power minimiert.
"""
import json
import math
import os
import re
import sys

sys.path.insert(0, os.path.dirname(__file__))
import kom_model as km

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
MAX_SECS = 40
F_MIN, F_MAX = 0.60, 1.40


def read_gpx(path):
    txt = open(path, encoding="utf-8").read()
    pts = []
    for m in re.finditer(r"<(?:trkpt|rtept)\b([^>]*)>(.*?)</(?:trkpt|rtept)>", txt, re.S):
        lat = float(re.search(r'lat="([-\d.]+)"', m.group(1)).group(1))
        lon = float(re.search(r'lon="([-\d.]+)"', m.group(1)).group(1))
        e = re.search(r"<ele>([-\d.]+)</ele>", m.group(2))
        pts.append((lat, lon, float(e.group(1)) if e else 0.0))
    if len(pts) < 2:
        raise SystemExit(f"Keine Trackpunkte in {path}")
    return pts


def read_ride(rid, from_m, to_m):
    r = json.load(open(os.path.join(ROOT, "data", "rides", f"{rid}.json")))
    return [(loc[0], loc[1], alt) for loc, alt, d in zip(r["location"], r["altitude"], r["distance"])
            if from_m <= d <= to_m]


def profile(pts):
    """-> Listen dist, ele(geglaettet), lat, lon (doppelte Punkte entfernt)."""
    lat, lon, ele, dist = [pts[0][0]], [pts[0][1]], [pts[0][2]], [0.0]
    for p in pts[1:]:
        d = km.haversine(lat[-1], lon[-1], p[0], p[1])
        if d < 0.5:
            continue
        lat.append(p[0]); lon.append(p[1]); ele.append(p[2]); dist.append(dist[-1] + d)
    sm = []
    for i in range(len(dist)):
        acc, n = 0.0, 0
        j = i
        while j >= 0 and dist[i] - dist[j] <= 20:
            acc += ele[j]; n += 1; j -= 1
        j = i + 1
        while j < len(dist) and dist[j] - dist[i] <= 20:
            acc += ele[j]; n += 1; j += 1
        sm.append(acc / n)
    return dist, sm, lat, lon


def interp(xs, ys, x):
    if x <= xs[0]:
        return ys[0]
    if x >= xs[-1]:
        return ys[-1]
    lo, hi = 0, len(xs) - 1
    while hi - lo > 1:
        mid = (lo + hi) // 2
        if xs[mid] <= x:
            lo = mid
        else:
            hi = mid
    t = (x - xs[lo]) / (xs[hi] - xs[lo])
    return ys[lo] + t * (ys[hi] - ys[lo])


def sectionize(dist, ele, lat, lon):
    total = dist[-1]
    n0 = max(2, min(120, int(total / 25)))
    edges = [total * i / n0 for i in range(n0 + 1)]
    secs = []
    for a, b in zip(edges, edges[1:]):
        la1, lo1 = interp(dist, lat, a), interp(dist, lon, a)
        la2, lo2 = interp(dist, lat, b), interp(dist, lon, b)
        br = math.radians(km.bearing(la1, lo1, la2, lo2))
        L = b - a
        secs.append({"L": L, "dh": interp(dist, ele, b) - interp(dist, ele, a),
                     "ve": math.sin(br) * L, "vn": math.cos(br) * L})

    def grade(s):
        return s["dh"] / s["L"]

    def brg(s):
        return math.degrees(math.atan2(s["ve"], s["vn"])) % 360

    def cost(a, b):
        db = abs((brg(a) - brg(b) + 180) % 360 - 180)
        return (abs(grade(a) - grade(b)) * 100 + db / 20.0) * min(a["L"], b["L"])

    while len(secs) > 1:
        i = min(range(len(secs) - 1), key=lambda k: cost(secs[k], secs[k + 1]))
        c = cost(secs[i], secs[i + 1])
        # zusammenfassen solange zu viele Abschnitte oder Unterschied vernachlaessigbar
        if len(secs) <= MAX_SECS and c > 25.0:
            break
        a, b = secs[i], secs[i + 1]
        secs[i:i + 2] = [{k: a[k] + b[k] for k in ("L", "dh", "ve", "vn")}]
    out = []
    for s in secs:
        g = grade(s)
        out.append({"L": s["L"], "g": g, "s": math.sin(math.atan(g)), "b": brg(s), "f": 1.0})
    return out


def optimise_pacing(secs, t_target, rider, env):
    """Ein-Parameter-Pacing: f_i = 1 + a*(v_mittel/v_i - 1); a minimiert die NP."""
    for s in secs:
        s["f"] = 1.0
    p0 = km.solve_power(t_target, secs, rider, env)
    vs = km.section_speeds(p0, secs, rider, env)
    vbar = sum(s["L"] for s in secs) / sum(s["L"] / v for s, v in zip(secs, vs))
    slow = [vbar / v - 1.0 for v in vs]
    best = None
    for k in range(0, 31):
        a = k * 0.05
        for s, x in zip(secs, slow):
            s["f"] = max(F_MIN, min(F_MAX, 1.0 + a * x))
        p = km.solve_power(t_target, secs, rider, env)
        st = km.plan_stats(p, secs, rider, env)
        if best is None or st["np"] < best[0] - 0.05:
            best = (st["np"], a, [s["f"] for s in secs])
    for s, f in zip(secs, best[2]):
        s["f"] = round(f, 2)
    return best[1]


def curve_power(curve, t):
    pts = sorted((float(k), v) for k, v in curve.items())
    if t <= pts[0][0]:
        return pts[0][1]
    if t >= pts[-1][0]:
        return pts[-1][1]
    for (t1, p1), (t2, p2) in zip(pts, pts[1:]):
        if t1 <= t <= t2:
            x = (math.log(t) - math.log(t1)) / (math.log(t2) - math.log(t1))
            return p1 + x * (p2 - p1)


def clean_name(n):
    """Nur Zeichen, die die Edge-Schrift sicher kann."""
    n = n.replace("\u2192", "->")
    n = "".join(ch for ch in n if ch.isascii() or ch in "äöüÄÖÜß")
    return " ".join(n.split())[:24]


def fmt_t(s):
    return f"{int(s) // 60}:{int(s) % 60:02d}"


def main():
    cfg = json.load(open(os.path.join(ROOT, "config.json")))
    rider = dict(cfg["rider"])
    rider["mass"] = rider["weight_kg"] + rider["bike_kg"]
    env0 = dict(cfg["fallback_weather"])
    margin = cfg.get("margin_s", 1)
    out_segs = []
    if not cfg["segments"]:
        raise SystemExit("config.json: keine Segmente eingetragen")
    for sc in cfg["segments"]:
        if not sc.get("active", True):
            continue
        if "gpx" in sc:
            pts = read_gpx(os.path.join(ROOT, sc["gpx"]))
        else:
            pts = read_ride(sc["ride"], sc["from_m"], sc["to_m"])
        dist, ele, lat, lon = profile(pts)
        secs = sectionize(dist, ele, lat, lon)
        scale = sc.get("distance_m", dist[-1]) / dist[-1]
        for s in secs:
            s["L"] *= scale
        t_target = sc["kom_time_s"] - margin
        a = optimise_pacing(secs, t_target, rider, env0)
        total = sum(s["L"] for s in secs)

        print(f"\n=== {sc['name']} ===")
        print(f"Laenge {total:.0f} m, Hoehendifferenz {ele[-1] - ele[0]:+.1f} m, "
              f"KOM {fmt_t(sc['kom_time_s'])} ({total / sc['kom_time_s'] * 3.6:.1f} km/h), "
              f"{len(secs)} Abschnitte, Pacing a={a:.2f}")
        best = curve_power(cfg["power_curve_w"], sc["kom_time_s"])
        print(f"Deine Bestleistung ueber {fmt_t(sc['kom_time_s'])}: ca. {best:.0f} W")
        print("Noetige Leistung (Zielzeit KOM - %d s):" % margin)
        for label, ws, wd in (("windstill", 0, 0), ("3 m/s Rueckenwind*", 3, None), ("3 m/s Gegenwind*", 3, 0)):
            env = dict(env0, wind_speed=ws)
            # * Wind laengs zur Hauptrichtung des Segments
            main_b = math.degrees(math.atan2(sum(math.sin(math.radians(s["b"])) * s["L"] for s in secs),
                                             sum(math.cos(math.radians(s["b"])) * s["L"] for s in secs))) % 360
            env["wind_dir"] = main_b if wd == 0 else (main_b + 180) % 360
            p = km.solve_power(t_target, secs, rider, env)
            st = km.plan_stats(p, secs, rider, env)
            verdict = "machbar" if st["np"] <= best else f"{st['np'] - best:.0f} W ueber Bestleistung"
            print(f"  {label:20s} Schnitt {st['avg']:4.0f} W, NP {st['np']:4.0f} W  -> {verdict}")
        env = dict(env0)
        p = km.solve_power(t_target, secs, rider, env)
        st = km.plan_stats(p, secs, rider, env)
        print("  Nr   Laenge  Steig.  Kurs  Faktor  Watt   km/h   (windstill)")
        for i, (s, v) in enumerate(zip(secs, st["speeds"])):
            print(f"  {i + 1:2d}  {s['L']:6.0f}m  {s['g'] * 100:+5.1f}%  {s['b']:4.0f}  {s['f']:5.2f}  "
                  f"{p * s['f']:5.0f}  {v * 3.6:5.1f}")

        Ls = [int(round(s["L"])) for s in secs]
        Ls[-1] += int(round(total)) - sum(Ls)
        out_segs.append([
            clean_name(sc["name"]), int(sc["kom_time_s"]),
            int(round(lat[0] * 1e6)), int(round(lon[0] * 1e6)),
            int(round(lat[-1] * 1e6)), int(round(lon[-1] * 1e6)),
            Ls,
            [int(round(s["s"] * 1000)) for s in secs],
            [int(round(s["b"])) % 360 for s in secs],
            [int(round(s["f"] * 100)) for s in secs],
        ])
    out = {
        "m": round(rider["mass"], 1), "cda": rider["cda"], "crr": rider["crr"], "eta": rider["eta"],
        "wf": rider["wind_factor"], "mg": margin,
        "tc": env0["temp_c"], "pr": env0["pressure_hpa"],
        "segs": out_segs,
    }
    path = os.path.join(ROOT, "resources", "jsonData", "segments.json")
    json.dump(out, open(path, "w"), separators=(",", ":"), ensure_ascii=False)
    print(f"\n{path} geschrieben ({os.path.getsize(path)} Bytes, {len(out_segs)} Segment(e)).")


if __name__ == "__main__":
    main()
