"""Gemeinsames Physikmodell fuer KOM Pacer (Generator, Kalibrierung, Simulation).

Kraefte auf Rad + Fahrer:
    F = m*g*(sin(theta) + Crr) + 0.5*rho*CdA*(v + h)*|v + h|
    P_pedal = F * v / eta
h = Gegenwindkomponente (m/s, positiv = Gegenwind).
"""
import math

G = 9.81
R_AIR = 287.05
EARTH_R = 6371000.0

COMPASS = {n: i * 22.5 for i, n in enumerate(
    ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE",
     "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"])}


def air_density(temp_c, pressure_hpa=1013.25):
    return pressure_hpa * 100.0 / (R_AIR * (temp_c + 273.15))


def headwind(wind_speed, wind_from_deg, bearing_deg, wind_factor=1.0):
    """Gegenwindkomponente fuer Fahrtrichtung bearing_deg (Wind kommt AUS wind_from_deg)."""
    return wind_speed * wind_factor * math.cos(math.radians(wind_from_deg - bearing_deg))


def haversine(lat1, lon1, lat2, lon2):
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * EARTH_R * math.asin(math.sqrt(a))


def bearing(lat1, lon1, lat2, lon2):
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dl = math.radians(lon2 - lon1)
    y = math.sin(dl) * math.cos(p2)
    x = math.cos(p1) * math.sin(p2) - math.sin(p1) * math.cos(p2) * math.cos(dl)
    return math.degrees(math.atan2(y, x)) % 360.0


def steady_speed(p_pedal, sin_theta, hw, m, cda, crr, eta, rho):
    """Stationaere Geschwindigkeit (groesste Nullstelle) per Bisektion."""
    a = m * G * (sin_theta + crr)
    k = 0.5 * rho * cda
    pw = p_pedal * eta

    def f(v):
        va = v + hw
        return (a + k * va * abs(va)) * v - pw

    lo, hi = 0.3, 40.0
    if f(hi) < 0:
        return hi
    # von oben nach unten die erste Vorzeichenstelle suchen (groesste Nullstelle)
    step = 0.25
    v = hi
    while v > lo and f(v - step) > 0:
        v -= step
    lo, hi = max(lo, v - step), v
    for _ in range(40):
        mid = 0.5 * (lo + hi)
        if f(mid) > 0:
            hi = mid
        else:
            lo = mid
    return max(1.0, min(25.0, 0.5 * (lo + hi)))


def section_speeds(p, secs, rider, env):
    """secs: Liste dict(L, s (sin theta), b (Kurs), f (Pacing-Faktor))."""
    rho = air_density(env["temp_c"], env["pressure_hpa"])
    out = []
    for s in secs:
        hw = headwind(env["wind_speed"], env["wind_dir"], s["b"], rider["wind_factor"])
        out.append(steady_speed(p * s["f"], s["s"], hw, rider["mass"], rider["cda"],
                                rider["crr"], rider["eta"], rho))
    return out


def total_time(p, secs, rider, env):
    return sum(s["L"] / v for s, v in zip(secs, section_speeds(p, secs, rider, env)))


def solve_power(t_target, secs, rider, env):
    """Basisleistung P, so dass die Segmentzeit t_target ergibt."""
    lo, hi = 20.0, 2500.0
    for _ in range(50):
        mid = 0.5 * (lo + hi)
        if total_time(mid, secs, rider, env) > t_target:
            lo = mid
        else:
            hi = mid
    return 0.5 * (lo + hi)


def plan_stats(p, secs, rider, env):
    vs = section_speeds(p, secs, rider, env)
    ts = [s["L"] / v for s, v in zip(secs, vs)]
    T = sum(ts)
    avg = sum(p * s["f"] * t for s, t in zip(secs, ts)) / T
    np_ = (sum((p * s["f"]) ** 4 * t for s, t in zip(secs, ts)) / T) ** 0.25
    return {"time": T, "avg": avg, "np": np_, "speeds": vs, "times": ts}
