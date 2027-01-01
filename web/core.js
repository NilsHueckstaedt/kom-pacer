// KOM Pacer – Rechenkern (Browser + Node). Keine Abhängigkeiten.
(function (root) {
  const G = 9.81, R_AIR = 287.05, EARTH = 6371000, RAD = Math.PI / 180;

  const airDensity = (tempC, hPa) => (hPa * 100) / (R_AIR * (tempC + 273.15));

  function haversine(la1, lo1, la2, lo2) {
    const p1 = la1 * RAD, p2 = la2 * RAD, dp = p2 - p1, dl = (lo2 - lo1) * RAD;
    const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
    return 2 * EARTH * Math.asin(Math.sqrt(a));
  }

  function bearing(la1, lo1, la2, lo2) {
    const p1 = la1 * RAD, p2 = la2 * RAD, dl = (lo2 - lo1) * RAD;
    const y = Math.sin(dl) * Math.cos(p2);
    const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
    return (Math.atan2(y, x) / RAD + 360) % 360;
  }

  // Gegenwindkomponente (positiv = Gegenwind); Wind kommt AUS windFrom
  const headwind = (ws, windFrom, brg, factor) => ws * factor * Math.cos((windFrom - brg) * RAD);

  // pts: [[lat, lon, ele], ...] -> Profil mit geglätteter Höhe, lokalen XY-Koordinaten, Abschnitten
  function buildSegment(raw) {
    const lat = [raw.pts[0][0]], lon = [raw.pts[0][1]], ele = [raw.pts[0][2]], d = [0];
    for (let i = 1; i < raw.pts.length; i++) {
      const p = raw.pts[i];
      const s = haversine(lat[lat.length - 1], lon[lon.length - 1], p[0], p[1]);
      if (s < 0.5) continue;
      lat.push(p[0]); lon.push(p[1]); ele.push(p[2]); d.push(d[d.length - 1] + s);
    }
    const n = d.length, sm = new Array(n);
    for (let i = 0; i < n; i++) {
      let acc = 0, c = 0;
      for (let j = i; j >= 0 && d[i] - d[j] <= 20; j--) { acc += ele[j]; c++; }
      for (let j = i + 1; j < n && d[j] - d[i] <= 20; j++) { acc += ele[j]; c++; }
      sm[i] = acc / c;
    }
    const scale = (raw.dist || d[n - 1]) / d[n - 1];
    const cosLat = Math.cos(lat[0] * RAD);
    const x = lon.map((v) => (v - lon[0]) * RAD * EARTH * cosLat);
    const y = lat.map((v) => (v - lat[0]) * RAD * EARTH);
    const seg = {
      id: raw.id, name: raw.name, kom: raw.kom, pr: raw.pr || 0, prN: raw.prN || 0, lat, lon, ele: sm, x, y, cosLat,
      d: d.map((v) => v * scale), total: d[n - 1] * scale,
    };
    seg.secs = sectionize(seg);
    return seg;
  }

  function interp(xs, ys, x) {
    if (x <= xs[0]) return ys[0];
    const n = xs.length;
    if (x >= xs[n - 1]) return ys[n - 1];
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (xs[m] <= x) lo = m; else hi = m; }
    return ys[lo] + ((x - xs[lo]) / (xs[hi] - xs[lo])) * (ys[hi] - ys[lo]);
  }

  // Zerlegt das Segment in max. 40 Abschnitte mit ähnlicher Steigung und Richtung
  function sectionize(seg, maxSecs = 40) {
    const total = seg.total, n0 = Math.max(2, Math.min(120, Math.floor(total / 25)));
    let secs = [];
    for (let i = 0; i < n0; i++) {
      const a = (total * i) / n0, b = (total * (i + 1)) / n0, L = b - a;
      const br = bearing(interp(seg.d, seg.lat, a), interp(seg.d, seg.lon, a),
        interp(seg.d, seg.lat, b), interp(seg.d, seg.lon, b)) * RAD;
      secs.push({ L, dh: interp(seg.d, seg.ele, b) - interp(seg.d, seg.ele, a), ve: Math.sin(br) * L, vn: Math.cos(br) * L });
    }
    const grade = (s) => s.dh / s.L;
    const brg = (s) => (Math.atan2(s.ve, s.vn) / RAD + 360) % 360;
    const cost = (a, b) => {
      const db = Math.abs(((brg(a) - brg(b) + 540) % 360) - 180);
      return (Math.abs(grade(a) - grade(b)) * 100 + db / 20) * Math.min(a.L, b.L);
    };
    while (secs.length > 1) {
      let bi = 0, bc = Infinity;
      for (let i = 0; i < secs.length - 1; i++) { const c = cost(secs[i], secs[i + 1]); if (c < bc) { bc = c; bi = i; } }
      if (secs.length <= maxSecs && bc > 25) break;
      const a = secs[bi], b = secs[bi + 1];
      secs.splice(bi, 2, { L: a.L + b.L, dh: a.dh + b.dh, ve: a.ve + b.ve, vn: a.vn + b.vn });
    }
    let d0 = 0;
    return secs.map((s) => {
      const g = grade(s), o = { L: s.L, d0, g, s: Math.sin(Math.atan(g)), b: brg(s), f: 1 };
      d0 += s.L;
      return o;
    });
  }

  // Stationäre Geschwindigkeit (größte Nullstelle) bei Pedalleistung p
  function steadySpeed(p, sinT, hw, r, rho) {
    const a = r.mass * G * (sinT + r.crr), k = 0.5 * rho * r.cda, pw = p * r.eta;
    const f = (v) => { const va = v + hw; return (a + k * va * Math.abs(va)) * v - pw; };
    let hi = 40;
    if (f(hi) < 0) return 25;
    while (hi > 0.55 && f(hi - 0.25) > 0) hi -= 0.25;
    let lo = Math.max(0.3, hi - 0.25);
    for (let i = 0; i < 30; i++) { const m = 0.5 * (lo + hi); if (f(m) > 0) hi = m; else lo = m; }
    return Math.max(1, Math.min(25, 0.5 * (lo + hi)));
  }

  const hwOf = (s, env, r) => headwind(env.ws, env.wd, s.b, r.windFactor);

  function steadyStats(p, secs, r, env) {
    const rho = airDensity(env.tc, env.pr);
    let T = 0, e4 = 0, e1 = 0;
    for (const s of secs) {
      const t = s.L / steadySpeed(p * s.f, s.s, hwOf(s, env, r), r, rho);
      T += t; e1 += p * s.f * t; e4 += (p * s.f) ** 4 * t;
    }
    return { time: T, avg: e1 / T, np: (e4 / T) ** 0.25 };
  }

  function solveSteady(tTarget, secs, r, env) {
    let lo = 20, hi = 2500;
    for (let i = 0; i < 40; i++) { const m = 0.5 * (lo + hi); if (steadyStats(m, secs, r, env).time > tTarget) lo = m; else hi = m; }
    return 0.5 * (lo + hi);
  }

  // Pacing-Faktoren: bergauf/Gegenwind etwas mehr, bergab weniger (minimiert Normalized Power)
  function optimisePacing(secs, tTarget, r, env) {
    secs.forEach((s) => (s.f = 1));
    const rho = airDensity(env.tc, env.pr), p0 = solveSteady(tTarget, secs, r, env);
    const vs = secs.map((s) => steadySpeed(p0, s.s, hwOf(s, env, r), r, rho));
    const total = secs.reduce((a, s) => a + s.L, 0);
    const vbar = total / secs.reduce((a, s, i) => a + s.L / vs[i], 0);
    const slow = vs.map((v) => vbar / v - 1);
    let best = null;
    for (let k = 0; k <= 30; k++) {
      const a = k * 0.05;
      secs.forEach((s, i) => (s.f = Math.max(0.6, Math.min(1.4, 1 + a * slow[i]))));
      const st = steadyStats(solveSteady(tTarget, secs, r, env), secs, r, env);
      if (!best || st.np < best.np - 0.05) best = { np: st.np, f: secs.map((s) => s.f) };
    }
    secs.forEach((s, i) => (s.f = best.f[i]));
  }

  // Simulation MIT Trägheit ab Position dist0 und aktueller Geschwindigkeit v0.
  // Liefert Restzeit; optional Zeitprotokoll (trace) für den Plan.
  function simulate(p, seg, dist0, v0, r, env, trace) {
    const rho = airDensity(env.tc, env.pr), k = 0.5 * rho * r.cda, m = r.mass, secs = seg.secs, dt = 0.5;
    let i = 0;
    while (i < secs.length - 1 && dist0 >= secs[i].d0 + secs[i].L) i++;
    let d = dist0, v = Math.max(1, v0), t = 0;
    if (trace) trace.push([d, 0]);
    while (d < seg.total && t < 3600) {
      const s = secs[i], va = v + hwOf(s, env, r);
      const force = (p * s.f * r.eta) / Math.max(v, 1.5) - m * G * (s.s + r.crr) - k * va * Math.abs(va);
      v = Math.max(0.5, v + (force / m) * dt);
      const step = v * dt;
      if (d + step >= seg.total) { t += (seg.total - d) / v; d = seg.total; break; }
      d += step; t += dt;
      if (trace) trace.push([d, t]);
      while (i < secs.length - 1 && d >= secs[i].d0 + secs[i].L) i++;
    }
    if (trace) trace.push([seg.total, t]);
    return t;
  }

  // Basisleistung, damit die Restzeit tTarget beträgt (mit aktueller Geschwindigkeit v0)
  function requiredPower(tTarget, seg, dist0, v0, r, env) {
    if (tTarget <= 0) return 2000;
    let lo = 0, hi = 2000;
    if (simulate(hi, seg, dist0, v0, r, env) > tTarget) return 2000;
    for (let i = 0; i < 22; i++) { const m = 0.5 * (lo + hi); if (simulate(m, seg, dist0, v0, r, env) > tTarget) lo = m; else hi = m; }
    return hi;
  }

  function sectionAt(seg, dist) {
    const secs = seg.secs;
    let i = 0;
    while (i < secs.length - 1 && dist >= secs[i].d0 + secs[i].L) i++;
    return secs[i];
  }

  // Position (lat, lon) auf den Segmentverlauf projizieren. Sucht um lastProg herum.
  function project(seg, lat, lon, lastProg, back = 30, ahead = 120) {
    const px = (lon - seg.lon[0]) * RAD * EARTH * seg.cosLat, py = (lat - seg.lat[0]) * RAD * EARTH;
    let best = { prog: lastProg, off: Infinity };
    for (let i = 0; i < seg.d.length - 1; i++) {
      if (seg.d[i + 1] < lastProg - back || seg.d[i] > lastProg + ahead) continue;
      const ax = seg.x[i], ay = seg.y[i], bx = seg.x[i + 1], by = seg.y[i + 1];
      const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1e-9;
      const u = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
      const off = Math.hypot(px - (ax + u * dx), py - (ay + u * dy));
      if (off < best.off) best = { prog: seg.d[i] + u * (seg.d[i + 1] - seg.d[i]), off };
    }
    return best;
  }

  // Lage relativ zur Start- bzw. Ziellinie: along (in Fahrtrichtung), cross (seitlich)
  function lineRel(seg, lat, lon, atEnd) {
    const n = seg.d.length, i = atEnd ? n - 1 : 0, s = atEnd ? seg.secs[seg.secs.length - 1] : seg.secs[0];
    const dx = (lon - seg.lon[i]) * RAD * EARTH * seg.cosLat, dy = (lat - seg.lat[i]) * RAD * EARTH;
    const b = s.b * RAD;
    return { along: dx * Math.sin(b) + dy * Math.cos(b), cross: Math.abs(dx * Math.cos(b) - dy * Math.sin(b)), dist: Math.hypot(dx, dy) };
  }

  // Geschätzte aktuelle Pedalleistung aus Geschwindigkeit, Beschleunigung, Steigung, Wind
  function estimatePower(v, acc, sec, r, env) {
    const k = 0.5 * airDensity(env.tc, env.pr) * r.cda, va = v + hwOf(sec, env, r);
    return Math.max(0, ((r.mass * acc + r.mass * G * (sec.s + r.crr) + k * va * Math.abs(va)) * v) / r.eta);
  }

  root.KP = {
    airDensity, haversine, bearing, headwind, buildSegment, steadySpeed, steadyStats, solveSteady,
    optimisePacing, simulate, requiredPower, sectionAt, project, lineRel, estimatePower, interp,
  };
})(typeof window !== "undefined" ? window : globalThis);
