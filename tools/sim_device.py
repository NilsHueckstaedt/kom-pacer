#!/usr/bin/env python3
"""Simuliert die Rechenlogik des Datenfelds (1:1-Portierung von KomPacerField.mc:
timeFor / solveStep / Abschnittsfortschritt) mit einem virtuellen Fahrer, der der
angezeigten Soll-Leistung folgt. Der Fahrer wird MIT Traegheit simuliert (0.1-s-Schritte).

Prueft: kommt man mit der angezeigten Leistung in KOM-Zeit an?
"""
import json
import math
import os
import random
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))


class Device:
    def __init__(self, cfg, seg, wind_speed, wind_dir, temp_c, pressure_hpa):
        self.m, self.cda, self.crr, self.eta = cfg["m"], cfg["cda"], cfg["crr"], cfg["eta"]
        self.wf, self.mg = cfg["wf"], cfg["mg"]
        self.seg = seg
        self.L, self.S, self.B, self.F = seg[6], seg[7], seg[8], seg[9]
        n = len(self.L)
        self.total = float(sum(self.L))
        rho = pressure_hpa * 100.0 / (287.05 * (temp_c + 273.15))
        self.k = 0.5 * rho * self.cda
        self.hw = [wind_speed * self.wf * math.cos((wind_dir - b) * 0.0174533) for b in self.B]
        self.v = [8.0] * n
        self.p = 250.0
        self.iter = 0

    def time_for(self, p, i0, rem0, store):
        t = 0.0
        mg = self.m * 9.81
        for i in range(i0, len(self.L)):
            a = mg * (self.S[i] * 0.001 + self.crr)
            pw = p * self.F[i] * 0.01 * self.eta
            h = self.hw[i]
            v = self.v[i]
            for _ in range(2):
                va = v + h
                ab = abs(va)
                fv = (a + self.k * va * ab) * v - pw
                d = a + self.k * ab * (va + 2.0 * v)
                if d < 1.0:
                    d = 1.0
                v -= fv / d
                v = max(1.0, min(25.0, v))
            if store:
                self.v[i] = v
            t += (rem0 if i == i0 else self.L[i]) / v
        return t

    def solve_step(self, i0, rem0, t_target):
        if t_target < 3.0:
            return
        t1 = self.time_for(self.p, i0, rem0, True)
        t2 = self.time_for(self.p + 5.0, i0, rem0, False)
        dt = min((t2 - t1) / 5.0, -0.0005)
        np_ = self.p + (t_target - t1) / dt
        np_ = max(self.p * 0.7, min(self.p * 1.3, np_))
        self.p = max(30.0, min(1500.0, np_))
        self.iter += 1


def run(cfg, seg, wind_speed=0.0, wind_dir=0.0, temp_c=10.0, pressure=1013.0,
        compliance=lambda t, d: 1.0, v_start=None, noise=0.0, approach_s=8, verbose=False,
        true_wind=None):
    """true_wind: (speed, dir) falls der echte Wind von den Geraetedaten abweicht."""
    dev = Device(cfg, seg, wind_speed, wind_dir, temp_c, pressure)
    L, S, B, F = seg[6], seg[7], seg[8], seg[9]
    kom = seg[1]
    for _ in range(approach_s):
        dev.solve_step(0, L[0], kom - dev.mg)
    p_plan = dev.p
    v0 = list(dev.v)
    tw = true_wind if true_wind else (wind_speed, wind_dir)
    rho = pressure * 100.0 / (287.05 * (temp_c + 273.15))
    k = 0.5 * rho * cfg["cda"]
    m = cfg["m"]
    v = v_start if v_start else v0[0]
    dist, t, idx, sec_start, plan_t = 0.0, 0.0, 0, 0.0, 0.0
    target = dev.p * F[0] * 0.01
    energy, e4 = 0.0, 0.0
    log = []
    while dist < dev.total:
        # Geraet: 1x pro Sekunde
        if abs(t - round(t)) < 1e-6:
            while idx < len(L) - 1 and dist >= sec_start + L[idx]:
                plan_t += L[idx] / v0[idx]
                sec_start += L[idx]
                idx += 1
            rem = max(1.0, sec_start + L[idx] - dist)
            dev.solve_step(idx, rem, kom - dev.mg - t)
            target = dev.p * F[idx] * 0.01
            delta = t - (plan_t + min(dist - sec_start, L[idx]) / v0[idx])
            log.append((t, dist, idx, target, v * 3.6, delta))
        p = target * compliance(t, dist) * (1.0 + random.uniform(-noise, noise))
        # echte Physik mit Traegheit
        j = idx
        while j < len(L) - 1 and dist >= sum(L[:j + 1]):
            j += 1
        hw = tw[0] * cfg["wf"] * math.cos(math.radians(tw[1] - B[j]))
        va = v + hw
        force = p * cfg["eta"] / max(v, 1.0) - m * 9.81 * (S[j] * 0.001 + cfg["crr"]) - k * va * abs(va)
        v = max(0.5, v + force / m * 0.1)
        dist += v * 0.1
        t += 0.1
        energy += p * 0.1
        e4 += p ** 4 * 0.1
    if verbose:
        for row in log[::10]:
            print("   t=%4.0fs  %5.0fm  Abschn.%2d  Soll %4.0f W  %4.1f km/h  delta %+.1fs" % row)
    return {"time": t, "plan_p": p_plan, "avg": energy / t, "np": (e4 / t) ** 0.25, "iters": dev.iter}


def main():
    cfg = json.load(open(os.path.join(ROOT, "resources", "jsonData", "segments.json")))
    random.seed(1)
    ok = True
    for seg in cfg["segs"]:
        kom = seg[1]
        goal = kom - cfg["mg"]
        print(f"\n=== {seg[0]}: KOM {kom} s, Ziel {goal} s ===")
        main_b = seg[8][0]
        cases = [
            ("windstill, folgt exakt", dict()),
            ("windstill, +-8% Rauschen", dict(noise=0.08)),
            ("4 m/s Gegenwind", dict(wind_speed=4.0, wind_dir=main_b)),
            ("4 m/s Rueckenwind", dict(wind_speed=4.0, wind_dir=(main_b + 180) % 360)),
            ("5 m/s Seitenwind schraeg", dict(wind_speed=5.0, wind_dir=(main_b + 60) % 360)),
            ("kalt -2C / warm 30C", dict(temp_c=-2.0)),
            ("erstes Drittel nur 90%", dict(compliance=lambda t, d: 0.9 if t < goal / 3 else 1.0)),
            ("Start 5 km/h zu langsam", dict(v_start=-1)),
            ("Wind real 1 m/s staerker als Daten",
             dict(wind_speed=3.0, wind_dir=main_b, true_wind=(4.0, main_b))),
        ]
        for name, kw in cases:
            if kw.get("v_start") == -1:
                kw = dict(kw, v_start=sum(seg[6]) / kom - 5 / 3.6)
            r = run(cfg, seg, **kw)
            diff = r["time"] - goal
            flag = "OK " if abs(diff) <= 1.5 else "!! "
            if abs(diff) > 1.5 and "real" not in name:
                ok = False
            print(f" {flag}{name:36s} Zeit {r['time']:6.1f} s ({diff:+.1f})  "
                  f"Plan {r['plan_p']:4.0f} W  gefahren Schnitt {r['avg']:4.0f} W / NP {r['np']:4.0f} W")
        r30 = run(cfg, seg, temp_c=30.0)
        rm2 = run(cfg, seg, temp_c=-2.0)
        print(f"    Temperatur-Effekt: 30 C -> {r30['avg']:.0f} W, -2 C -> {rm2['avg']:.0f} W")
    print("\nVerlauf (windstill):")
    run(cfg, cfg["segs"][0], verbose=True)
    print("\nERGEBNIS:", "alle Faelle innerhalb 1.5 s" if ok else "ABWEICHUNGEN > 1.5 s")
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
