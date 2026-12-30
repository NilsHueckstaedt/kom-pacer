#!/usr/bin/env python3
"""Schaetzt CdA (Luftwiderstandsflaeche) aus vergangenen Fahrten mit Powermeter.

Eingabe: data/rides/<id>.json  (Strava-Streams: time, distance, altitude,
         velocity_smooth, watts, location) und data/rides/meta.json mit Wetter
         je Fahrt ({"<id>": {"temp_c":..,"wind_speed":..,"wind_dir":"WSW"}}).

Methode: Energiebilanz ueber Fenster, in denen durchgehend getreten wird
(kein Bremsen):   eta*E_pedal - m*g*dh - dE_kin = Crr*m*g*dd + CdA * 0.5*rho*S(v_air^2 * v dt)
"""
import glob
import json
import os
import statistics
import sys

sys.path.insert(0, os.path.dirname(__file__))
import kom_model as km

ROOT = os.path.join(os.path.dirname(__file__), "..")
WIN = 90  # Sekunden


def load_cfg():
    return json.load(open(os.path.join(ROOT, "config.json")))


def windows(ride, meta, rider):
    t, d, alt = ride["time"], ride["distance"], ride["altitude"]
    v, p, loc = ride["velocity_smooth"], ride["watts"], ride["location"]
    n = len(t)
    rho = km.air_density(meta["temp_c"], meta.get("pressure_hpa", 1013.0))
    wd = km.COMPASS[meta["wind_dir"]] if isinstance(meta["wind_dir"], str) else meta["wind_dir"]
    ws = meta["wind_speed"]
    # Hoehe glaetten (Baro-Rauschen)
    sm = []
    for i in range(n):
        a, b = max(0, i - 5), min(n, i + 6)
        sm.append(sum(alt[a:b]) / (b - a))
    # Kurs je Sample (ueber ~5 s)
    brg = []
    for i in range(n):
        a, b = max(0, i - 3), min(n - 1, i + 3)
        brg.append(km.bearing(loc[a][0], loc[a][1], loc[b][0], loc[b][1]))
    out = []
    i = 0
    m = rider["mass"]
    while i + WIN < n:
        j = i + WIN
        ok = True
        for q in range(i, j):
            if t[q + 1] - t[q] != 1 or p[q] is None or p[q] < 30 or v[q] < 4.5:
                ok = False
                i = q + 1
                break
        if not ok:
            continue
        e_ped = sum(p[i:j]) * rider["eta"]
        dh = sm[j] - sm[i]
        dke = 0.5 * m * (v[j] ** 2 - v[i] ** 2)
        dd = d[j] - d[i]
        aero = 0.0
        for q in range(i, j):
            va = v[q] + km.headwind(ws, wd, brg[q], rider["wind_factor"])
            aero += 0.5 * rho * va * abs(va) * v[q]
        y = e_ped - m * km.G * dh - dke
        out.append((y, m * km.G * dd, aero))
        i = j
    return out


def main():
    cfg = load_cfg()
    rider = dict(cfg["rider"])
    rider["mass"] = rider["weight_kg"] + rider["bike_kg"]
    meta = json.load(open(os.path.join(ROOT, "data", "rides", "meta.json")))
    rows = []
    for f in sorted(glob.glob(os.path.join(ROOT, "data", "rides", "*.json"))):
        rid = os.path.basename(f)[:-5]
        if rid == "meta" or rid not in meta:
            continue
        w = windows(json.load(open(f)), meta[rid], rider)
        if not w:
            continue
        crr = rider["crr"]
        cdas = [(y - crr * x1) / x2 for y, x1, x2 in w if x2 > 0]
        print(f"Fahrt {rid}: {len(w):3d} Fenster, CdA median {statistics.median(cdas):.3f}")
        rows += w
    crr = rider["crr"]
    cdas = sorted((y - crr * x1) / x2 for y, x1, x2 in rows if x2 > 0)
    med = statistics.median(cdas)
    q1, q3 = cdas[len(cdas) // 4], cdas[3 * len(cdas) // 4]
    # 2-Parameter-Fit (Crr und CdA) per kleinste Quadrate
    s11 = sum(x1 * x1 for _, x1, _ in rows)
    s12 = sum(x1 * x2 for _, x1, x2 in rows)
    s22 = sum(x2 * x2 for _, _, x2 in rows)
    b1 = sum(y * x1 for y, x1, _ in rows)
    b2 = sum(y * x2 for y, _, x2 in rows)
    det = s11 * s22 - s12 * s12
    crr_fit = (b1 * s22 - b2 * s12) / det
    cda_fit = (s11 * b2 - s12 * b1) / det
    print(f"\nGesamt: {len(rows)} Fenster a {WIN}s")
    print(f"CdA (Crr fest {crr}): Median {med:.3f}  (Quartile {q1:.3f} .. {q3:.3f})")
    print(f"2-Parameter-Fit: Crr {crr_fit:.4f}, CdA {cda_fit:.3f}")
    print(f"\n-> In config.json unter rider.cda eintragen: {med:.3f}")


if __name__ == "__main__":
    main()
