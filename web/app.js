// KOM Pacer – Oberfläche, GPS, Wetter, Strava-Import
(function () {
  const KP = window.KP, $ = (id) => document.getElementById(id);
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } },
  };

  // ---------- Fehlerprotokoll: nichts soll die Anzeige anhalten, aber jeder Fehler bleibt nachlesbar ----------
  let errLog = store.get("kp_err", []);
  function logErr(where, e) {
    const msg = String((e && (e.message || e.reason)) || e).slice(0, 200), last = errLog[errLog.length - 1];
    if (last && last.w === where && last.m === msg) { last.n = (last.n || 1) + 1; last.t = Date.now(); }
    else errLog.push({ t: Date.now(), w: where, m: msg });
    errLog = errLog.slice(-20);
    store.set("kp_err", errLog);
  }
  const safe = (where, fn) => { try { return fn(); } catch (e) { logErr(where, e); } };
  window.addEventListener("error", (ev) => logErr((ev.filename || "").split("/").pop() + ":" + (ev.lineno || 0), ev.error || ev.message));
  window.addEventListener("unhandledrejection", (ev) => logErr("Hintergrund", ev.reason));
  function toast(text, onTap) {
    const el = $("toast");
    el.textContent = text; el.style.display = "block"; el.className = "card" + (onTap ? " tap" : ""); pulse(el);
    el.onclick = onTap || null;
    clearTimeout(toast.timer); toast.timer = setTimeout(() => { el.style.display = "none"; }, onTap ? 20000 : 7000);
  }

  // ---------- Einstellungen ----------
  const DEF = { ftp: 250, weight: 75, bike: 10.5, cda: 0.37, crr: 0.005, margin: 1, wf: 0.7, mws: "", mwd: "", hrmax: "" };
  let cfg = Object.assign({}, DEF, store.get("kp_cfg", {}));
  let rawSegs = store.get("kp_segs", []);       // [{id,name,kom,dist,pts}]
  let segs = [];
  // Gruppen-Modus: gilt nur für den Tag, an dem er eingeschaltet wurde; im Windschatten rund 28 % weniger Luftwiderstand
  const DRAFT = 0.72, dayNow = () => new Date().toLocaleDateString("sv");
  const group = () => store.get("kp_grp", "") === dayNow();
  const rider = () => ({ mass: +cfg.weight + +cfg.bike, cda: +cfg.cda * (group() ? DRAFT : 1), crr: +cfg.crr, eta: 0.975, windFactor: +cfg.wf });

  // ---------- Wetter ----------
  let wx = store.get("kp_wx", null);           // {ws, wd, tc, pr, t, lat, lon}
  const VR = { on: false, seg: null, d: 0, v: 0, done: false };        // Segment oder Strecke auf der Rolle nachfahren
  function env() {
    if (VR.on) return { tc: 18, pr: 1013, ws: 0, wd: 0, auto: false };       // drinnen: kein Wind
    const fresh = wx && Date.now() - wx.t < 90 * 60000;
    const e = { tc: fresh ? wx.tc : 12, pr: fresh ? wx.pr : 1013, ws: fresh ? wx.ws : 0, wd: fresh ? wx.wd : 0, auto: !!fresh };
    if (cfg.mws !== "" && !isNaN(+cfg.mws)) { e.ws = +cfg.mws; e.wd = +cfg.mwd || 0; e.manual = true; }
    return e;
  }
  let wxBusy = false, wxTry = 0;
  async function fetchWeather(lat, lon) {
    if (wxBusy || Date.now() - wxTry < 60000) return;   // höchstens ein Versuch pro Minute
    wxBusy = true; wxTry = Date.now();
    try {
      const u = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}` +
        "&current=temperature_2m,surface_pressure,wind_speed_10m,wind_direction_10m&wind_speed_unit=ms";
      const c = (await (await fetch(u)).json()).current;
      wx = { ws: c.wind_speed_10m, wd: c.wind_direction_10m, tc: c.temperature_2m, pr: c.surface_pressure, t: Date.now(), lat, lon };
      store.set("kp_wx", wx);
      replan();
    } catch (e) { /* kein Netz: letzter Stand bzw. windstill */ }
    wxBusy = false;
  }

  // ---------- Segmente ----------
  const built = new WeakMap(), segHooks = [];
  function rebuild() {
    segs = rawSegs.map((r) => { if (!built.has(r)) built.set(r, KP.buildSegment(r)); return built.get(r); });
    if (curView === "setup") renderList();
    for (const h of segHooks) safe("Segmente zeichnen", h);
  }
  // Speichern gebündelt (beim Nachladen kommen mehrere Segmente kurz hintereinander). Ist der Speicher voll,
  // fallen automatisch geladene Segmente weg, bis es passt – von Hand geladene bleiben.
  let segSave = null;
  function saveSegs() {
    clearTimeout(segSave); segSave = null;
    while (!store.set("kp_segs", rawSegs)) {
      const i = rawSegs.findIndex((x) => x.auto && !(S.seg && S.seg.id === x.id));
      if (i < 0) { toast("Speicher voll – Segmente konnten nicht gesichert werden."); return; }
      rawSegs.splice(i, 1);
      rebuild();
    }
  }
  const saveSegsSoon = () => { if (!segSave) segSave = setTimeout(saveSegs, 1500); };
  // Die Leistungsverteilung wird erst gerechnet, wenn ein Segment wirklich ansteht (bei vielen Segmenten sonst zu träge)
  function replan() { for (const s of segs) s._pk = null; }
  function plan(seg, r, e) {
    const k = [e.ws, e.wd, e.tc, e.pr, r.mass, r.cda, r.crr, r.windFactor, cfg.margin].join("|");
    if (seg._pk !== k) { KP.optimisePacing(seg.secs, seg.kom - +cfg.margin, r, e); seg._pk = k; }
    return seg;
  }
  const fmt = (s) => { s = Math.round(s); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };
  function renderList() {
    const ul = $("seglist");
    $("segDetails").firstElementChild.textContent = segs.length ? `Geladene Segmente anzeigen (${segs.length})` : "Noch kein Segment geladen";
    if (!$("segDetails").open) return;          // die Liste wird erst gebaut, wenn sie aufgeklappt ist
    ul.innerHTML = "";
    if (!segs.length) { ul.innerHTML = '<li><div class="n"><small>Noch kein Segment geladen.</small></div></li>'; return; }
    const e = env(), r = rider();
    segs.forEach((s, i) => {
      const st = KP.steadyStats(KP.solveSteady(s.kom - +cfg.margin, s.secs, r, e), s.secs, r, e);
      const li = document.createElement("li");
      const n = document.createElement("div"); n.className = "n";
      const b = document.createElement("b"); b.textContent = s.name;
      const sm = document.createElement("small");
      sm.textContent = `${(s.total / 1000).toFixed(2)} km · KOM ${fmt(s.kom)} · ca. ${Math.round(st.avg)} W nötig${rawSegs[i].auto ? " · automatisch" : ""}`;
      n.append(b, sm);
      const del = document.createElement("button"); del.textContent = "Löschen";
      del.onclick = () => { rawSegs.splice(i, 1); saveSegs(); rebuild(); };
      li.append(n, del); ul.append(li);
    });
  }

  const komSecs = (s) => String(s).replace("s", "").trim().split(":").reduce((a, p) => a * 60 + +p, 0);
  // Strava-Abfrage. Lehnt Strava den Zugriffstoken ab, wird er einmal erneuert und die Abfrage wiederholt.
  async function api(path, token, retried) {
    const viaApp = !!(window.__strava && window.__strava.connected());
    if (viaApp) token = await window.__strava.token();      // immer der aktuelle Token, auch nach einer Erneuerung
    const res = await fetch("https://www.strava.com/api/v3" + path, { headers: { Authorization: "Bearer " + token } });
    if (res.ok) return res.json();
    let why = "";
    try { const j = await res.json(); why = (j.errors || []).map((x) => `${x.field} ${x.code}`).join(", "); } catch (e) {}
    if (res.status === 401 && viaApp && !retried && !/permission/.test(why)) {
      let fresh = null;
      try { fresh = await window.__strava.token(token); } catch (e) {}
      if (fresh) return api(path, fresh, true);
    }
    let m = "Strava-Fehler " + res.status;
    if (res.status === 429) m = "Strava-Limit erreicht, später erneut versuchen";
    else if (res.status === 401 && /permission/.test(why)) m = "Strava-Erlaubnis fehlt – im Menü trennen und neu verbinden, dabei alle Haken gesetzt lassen";
    else if (res.status === 401) m = viaApp ? "Strava-Verbindung ungültig – im Menü trennen und neu verbinden" : "Das Zugriffs-Token im Menü ist abgelaufen – Feld leeren und oben Strava verbinden";
    const what = /explore/.test(path) ? "Segmentsuche" : /streams/.test(path) ? "Höhenprofil" : /starred/.test(path) ? "Stern-Segmente" : "Segmentdaten";
    const err = new Error(m + (res.status !== 429 ? ` [${what}${why ? ": " + why : ""}]` : ""));
    err.code = res.status;
    throw err;
  }
  let noStreams = false;
  function decodePoly(str) {
    const out = []; let i = 0, la = 0, lo = 0;
    while (i < str.length) {
      for (const k of [0, 1]) {
        let r = 0, sh = 0, b;
        do { b = str.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32);
        const dv = r & 1 ? ~(r >> 1) : r >> 1;
        if (k) lo += dv; else la += dv;
      }
      out.push([la / 1e5, lo / 1e5]);
    }
    return out;
  }
  // Höhen für einen Verlauf: Geländemodell (Open-Meteo, höchstens 100 Punkte je Abfrage); ohne Netz gleichmäßige Steigung
  async function withElevation(ll, d) {
    if (ll.length < 2) return null;
    const dist = [0];
    for (let i = 1; i < ll.length; i++) dist.push(dist[i - 1] + KP.haversine(ll[i - 1][0], ll[i - 1][1], ll[i][0], ll[i][1]));
    const total = dist[dist.length - 1] || 1, n = Math.min(100, Math.max(2, Math.round(total / 25) + 1));
    const sd = [], sla = [], slo = [];
    for (let k = 0; k < n; k++) { const x = (total * k) / (n - 1); sd.push(x); sla.push(KP.interp(dist, ll.map((p) => p[0]), x)); slo.push(KP.interp(dist, ll.map((p) => p[1]), x)); }
    let ele = null;
    try {
      const j = await (await fetch(`https://api.open-meteo.com/v1/elevation?latitude=${sla.map((v) => v.toFixed(5)).join(",")}&longitude=${slo.map((v) => v.toFixed(5)).join(",")}`)).json();
      if (j.elevation && j.elevation.length === n) ele = j.elevation;
    } catch (e) {}
    const g = (d.average_grade || 0) / 100, e0 = d.elevation_low == null ? 0 : g >= 0 ? d.elevation_low : d.elevation_high;
    return ll.map((p, i) => [+p[0].toFixed(6), +p[1].toFixed(6), +(ele ? KP.interp(sd, ele, dist[i]) : e0 + g * dist[i]).toFixed(1)]);
  }
  // Prüft Schritt für Schritt, was Strava diesem Zugang erlaubt, und zeigt Stravas Antworten
  async function stravaCheck() {
    const out = $("stCheckOut"), lines = [];
    out.textContent = "Prüfe …";
    let token = store.get("kp_token", "");
    try { if (stravaOn()) token = await window.__strava.token(); } catch (e) { out.textContent = "Token erneuern: " + e.message; return; }
    if (!token) { out.textContent = "Nicht verbunden."; return; }
    if (stravaOn()) lines.push("Erlaubnisse: " + (window.__strava.state().scope || "unbekannt (vor dem Update verbunden)"));
    const run = async (label, path) => {
      try {
        const res = await fetch("https://www.strava.com/api/v3" + path, { headers: { Authorization: "Bearer " + token } }), t = await res.text();
        lines.push(`${label}: ${res.status} ${res.ok ? "in Ordnung" : t.slice(0, 160)}`);
        out.textContent = lines.join("\n");
        return res.ok ? JSON.parse(t) : null;
      } catch (e) { lines.push(`${label}: keine Antwort (${e.message})`); out.textContent = lines.join("\n"); return null; }
    };
    await run("Profil", "/athlete");
    const p = fix || { lat: 52.4, lon: 13.05 };
    const ex = await run("Segmentsuche", `/segments/explore?bounds=${(p.lat - 0.03).toFixed(4)},${(p.lon - 0.05).toFixed(4)},${(p.lat + 0.03).toFixed(4)},${(p.lon + 0.05).toFixed(4)}&activity_type=riding`);
    if (ex) lines.push(`  ${(ex.segments || []).length} Segmente gefunden`);
    const id = ex && ex.segments && ex.segments[0] ? ex.segments[0].id : rawSegs[0] ? rawSegs[0].id : 9024640;
    const d = await run("Segmentdaten", `/segments/${id}`);
    if (d) lines.push(`  KOM-Zeit: ${d.xoms && d.xoms.kom ? d.xoms.kom : "fehlt"} · Verlauf: ${d.map && d.map.polyline ? "da" : "fehlt"}`);
    await run("Höhenprofil", `/segments/${id}/streams?keys=latlng,distance,altitude&key_by_type=true`);
    const st = await run("Stern-Segmente", "/segments/starred?per_page=200");
    if (st) lines.push(`  ${st.filter((x) => x.activity_type === "Ride").length} Rad-Segmente mit Stern`);
    const ac = await run("Fahrten", "/athlete/activities?per_page=5");
    if (ac && ac[0]) { const ad = await run("Segmente einer Fahrt", `/activities/${ac[0].id}?include_all_efforts=true`); if (ad) lines.push(`  ${(ad.segment_efforts || []).length} Segmente in der letzten Aktivität`); }
    lines.push(`Verzeichnis: ${Object.keys(idx.seg).length} Segmente bekannt, ${rawSegs.length} geladen`);
    out.textContent = lines.join("\n");
  }
  // Ein Segment samt KOM-Zeit und Höhenprofil holen; null, wenn es sich nicht eignet (gesperrt, ohne KOM-Zeit)
  async function fetchSeg(id, token, auto) {
    const d = await api(`/segments/${id}`, token);
    const kom = d.xoms && d.xoms.kom ? komSecs(d.xoms.kom) : 0;
    if (d.hazardous || !(kom > 0)) return null;
    let pts = null;
    if (!noStreams) {
      try {
        const st = await api(`/segments/${id}/streams?keys=latlng,distance,altitude&key_by_type=true`, token);
        if (st.latlng && st.altitude && st.latlng.data.length > 1) pts = st.latlng.data.map((p, i) => [+p[0].toFixed(6), +p[1].toFixed(6), +(+st.altitude.data[i]).toFixed(1)]);
      } catch (e) {
        if (e.code !== 401 && e.code !== 403 && e.code !== 404) throw e;
        if (e.code !== 404) noStreams = true;       // Strava gibt diesem Zugang keine Höhenprofile: nicht jedes Mal neu fragen
      }
    }
    // Ersatz: Verlauf aus den Segmentdaten, Höhen aus dem Geländemodell
    if (!pts && d.map && d.map.polyline) pts = await withElevation(decodePoly(d.map.polyline), d);
    if (!pts || pts.length < 2) return null;
    const raw = { id: String(id), name: d.name, kom, dist: d.distance, pts, at: Date.now() };
    const own = d.athlete_segment_stats; if (own && own.pr_elapsed_time > 0) { raw.pr = own.pr_elapsed_time; raw.prN = own.effort_count || 1; }       // eigene Bestzeit aus Strava
    if (auto) raw.auto = true;
    return raw;
  }
  function putSeg(raw) {
    rawSegs = rawSegs.filter((s) => s.id !== raw.id).concat(raw);
    saveSegsSoon();
    rebuild();
  }
  async function loadSegments(ids, token) {
    let n = 0;
    for (const id of ids) {
      $("msg").textContent = `Lade Segment ${id} …`;
      const raw = await fetchSeg(id, token);
      if (raw) { putSeg(raw); n++; }
    }
    return n;
  }
  async function onLoad(starred) {
    const msg = $("msg");
    msg.className = "";
    let token = $("token").value.trim();
    try { if (window.__strava && window.__strava.connected()) token = await window.__strava.token(); }
    catch (e) { msg.className = "bad"; msg.textContent = e.message; return; }
    if (!token) { msg.className = "bad"; msg.textContent = "Bitte zuerst oben im Menü Strava verbinden."; return; }
    try {
      let ids = $("segIds").value.split(/[\s,;]+/).map((s) => (s.match(/(\d{4,})\/?$/) || [])[1]).filter(Boolean);
      if (starred) {
        msg.textContent = "Lade Stern-Segmente …";
        ids = (await api("/segments/starred?per_page=100", token)).filter((s) => s.activity_type === "Ride").map((s) => s.id);
        if (!ids.length) { msg.className = "warn"; msg.textContent = "In Strava ist kein Rad-Segment mit Stern markiert."; return; }
      } else if (!ids.length) { msg.className = "bad"; msg.textContent = "Bitte einen Segment-Link oder eine ID eintragen."; return; }
      const n = await loadSegments(ids, token);
      msg.className = "ok"; msg.textContent = `${n} Segment(e) geladen und gespeichert.`;
      $("segIds").value = "";
    } catch (e) { msg.className = "bad"; msg.textContent = e.message || "Laden fehlgeschlagen (Internet?)."; }
  }

  // ---------- KOMs live aus Strava: Segmente rund um die Position automatisch laden ----------
  let autoOn = store.get("kp_auto", true);
  const A = { at: 0, lat: 0, lon: 0, busy: false, pause: 0, msg: "", more: false, hint: "" };
  // Verzeichnis bekannter Segmente: seg[id] = [Name, Start-Breite, Start-Länge, Länge m, Ø Steigung %]
  let idx = Object.assign({ seg: {}, acts: {}, skip: {}, list: [], starAt: 0, listAt: 0, noExplore: 0 }, store.get("kp_idx", {}));
  // Eigene Bestleistungen: beste Durchschnittsleistung je Dauer aus den Fahrten mit Powermeter der letzten 120 Tage
  const PC_DAYS = 120, PC_DUR = [5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 300, 480, 600, 900, 1200, 1800, 2700, 3600];
  let pc = Object.assign({ acts: {} }, store.get("kp_pc", {}));
  function bestPowers(time, watts) {
    // auf Sekundenraster bringen; Pausen und Lücken zählen als 0 W
    const n = Math.min(6 * 3600, (time[time.length - 1] || 0) + 1), w = new Float32Array(n + 1);
    for (let i = 0; i < time.length; i++) {
      const t = time[i], v = watts[i] || 0;
      if (t >= n) break;
      w[t] = v;
      if (i + 1 < time.length && time[i + 1] - t <= 3) for (let k = t + 1; k < time[i + 1] && k < n; k++) w[k] = v;
    }
    const pre = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) pre[i + 1] = pre[i] + w[i];
    return PC_DUR.map((d) => { if (d > n) return 0; let best = 0; for (let i = d; i <= n; i++) { const x = pre[i] - pre[i - d]; if (x > best) best = x; } return Math.round(best / d); });
  }
  function powerCurve() {
    const best = PC_DUR.map(() => 0); let n = 0;
    for (const id in pc.acts) { const b = pc.acts[id].b; if (!b || !b.length) continue; n++; b.forEach((v, i) => { if (v > best[i]) best[i] = v; }); }
    for (let i = best.length - 2; i >= 0; i--) if (best[i] < best[i + 1]) best[i] = best[i + 1];     // kürzer geht immer mindestens so viel
    return { n, best };
  }
  // Leistungskurve getrennt: letzte `days` Tage gegen die Zeit davor (für die Auswertung im Training)
  function curve2(days) {
    const cut = Date.now() - (days || 28) * 86400000, mk = () => ({ n: 0, best: PC_DUR.map(() => 0) }), o = { dur: PC_DUR, recent: mk(), before: mk() };
    for (const id in pc.acts) { const a = pc.acts[id]; if (!a.b || !a.b.length) continue; const g = a.t >= cut ? o.recent : o.before; g.n++; a.b.forEach((v, i) => { if (v > g.best[i]) g.best[i] = v; }); }
    for (const g of [o.recent, o.before]) for (let i = g.best.length - 2; i >= 0; i--) if (g.best[i] < g.best[i + 1]) g.best[i] = g.best[i + 1];
    return o;
  }
  // Höchstleistung über t Sekunden: aus den Strava-Bestleistungen, sonst grob aus der FTP (FTP + 20 kJ / t)
  function powerCap(t) {
    const ftp = +cfg.ftp || 250, model = t <= 3600 ? Math.min(5 * ftp, ftp + 20000 / t) : ftp * Math.pow(3600 / t, 0.07), c = powerCurve();
    if (c.n < 3 || !c.best[0]) return { w: model, n: c.n, real: false };
    const lt = Math.log(Math.max(PC_DUR[0], Math.min(t, 3600)));
    let w = KP.interp(PC_DUR.map(Math.log), c.best, lt);
    if (t > 3600) w *= Math.pow(3600 / t, 0.07);
    return w > 0 ? { w, n: c.n, real: true } : { w: model, n: c.n, real: false };
  }
  // Kraftreserve (W′): Dauerleistung CP und Vorrat oberhalb davon, aus den Bestwerten über 2 und 10 Minuten; sonst FTP und 20 kJ
  function cpModel() {
    const c = powerCurve(), ftp = +cfg.ftp || 250;
    if (c.n >= 3 && c.best[8] && c.best[12]) { const p2 = c.best[8], p10 = c.best[12], cp = (p10 * 600 - p2 * 120) / 480, w = (p2 - cp) * 120;
      if (cp > 0.7 * ftp && cp < 1.35 * ftp && w > 6000 && w < 45000) return { cp, w, real: true }; }
    return { cp: ftp, w: 20000, real: false };
  }
  const RES = { wb: null, at: 0, m: null, mAt: 0 };
  function reserveTick(now, p) {                       // über CP leert sich der Vorrat, darunter füllt er sich wieder (umso langsamer, je voller)
    if (!RES.m || now - RES.mAt > 600000) { RES.m = cpModel(); RES.mAt = now; if (RES.wb == null || RES.wb > RES.m.w) RES.wb = RES.m.w; }
    const dt = Math.max(0, Math.min(5, (now - RES.at) / 1000)); RES.at = now;
    if (p == null || !dt) return;
    const m = RES.m; RES.wb = p > m.cp ? Math.max(0, RES.wb - (p - m.cp) * dt) : Math.min(m.w, RES.wb + (m.cp - p) * (m.w - RES.wb) / m.w * dt);
  }
  const reserve = () => (RES.m && RES.wb != null ? { pct: Math.round(RES.wb / RES.m.w * 100), j: RES.wb, cp: Math.round(RES.m.cp), w: Math.round(RES.m.w), real: RES.m.real } : null);
  // Ehrliche Einschätzung: Ist die KOM-Zeit allein ohne Wind überhaupt plausibel? Welche Zeit schaffst du selbst, ab wie viel Rückenwind reicht es?
  const ELITE = (t) => 450 + 28000 / Math.max(5, t);     // grobe Obergrenze eines sehr starken Fahrers allein (Watt)
  const pwHist = [];                                   // Leistung der letzten 5 Minuten, ein Wert je Sekunde
  function segDeep(seg) {
    const r = rider(), e = env(), key = [e.ws, e.wd, e.tc, r.mass, r.cda, cfg.margin, cfg.ftp].join("|"), now = Date.now();
    if (seg._deep && seg._deep.key === key && now - seg._deep.t < 300000) return seg._deep;
    const t = Math.max(5, seg.kom - +cfg.margin), v0 = seg.total / seg.kom, cap = powerCap(t).w, need = segInfo(seg, r, e).need, o = { key, t: now, lines: [], best: null, tail: null, solo: true };
    if (seg.pr > 0) o.lines.push(seg.pr <= seg.kom ? `Du hältst hier schon die Bestzeit (${fmt(seg.pr)}).` : `Deine Strava-Bestzeit: ${fmt(seg.pr)} bei ${seg.prN === 1 ? "einem Versuch" : seg.prN + " Versuchen"} – ${Math.round(seg.pr - seg.kom)} s über dem KOM.`);
    const calm = KP.requiredPower(t, seg, 0, v0, r, Object.assign({}, e, { ws: 0 }));
    if (calm > ELITE(t)) { o.solo = false; o.lines.push(`Ohne Wind wären ${Math.round(calm)} W nötig – allein kaum zu fahren. Diese Zeit entstand vermutlich mit starkem Rückenwind oder in der Gruppe.`); }
    if (need > cap) {
      let lo = seg.kom, hi = seg.kom * 2.5;                                            // eigene bestmögliche Zeit beim Wind von jetzt
      if (KP.requiredPower(hi, seg, 0, seg.total / hi, r, e) <= powerCap(hi).w) { for (let i = 0; i < 9; i++) { const m = 0.5 * (lo + hi); if (KP.requiredPower(m, seg, 0, seg.total / m, r, e) <= powerCap(m).w) hi = m; else lo = m; } o.best = hi;
        o.lines.push(`Mit deiner Leistung heute etwa ${fmt(hi)} – ${Math.max(1, Math.round(hi - seg.kom))} s über der Bestzeit.`); }
      let sx = 0, sy = 0; for (const c of seg.secs) { sx += Math.sin(c.b * RAD) * c.L; sy += Math.cos(c.b * RAD) * c.L; }
      const straight = Math.hypot(sx, sy) / seg.total;                                 // 1 = schnurgerade, 0 = Rundkurs
      const wd = (Math.atan2(sx, sy) / RAD + 540) % 360, at = (ws) => KP.requiredPower(t, seg, 0, v0, r, Object.assign({}, e, { ws, wd }));
      if (straight < 0.6) o.lines.push("Das Segment ist ein Rundkurs oder wechselt stark die Richtung: Wind hilft hier kaum, am besten ist ein windstiller Tag.");
      else if (at(14) <= cap) { let a = 0, b = 14; for (let i = 0; i < 7; i++) { const m = 0.5 * (a + b); if (at(m) <= cap) b = m; else a = m; } o.tail = b;
        o.lines.push(`Machbar ab etwa ${b.toFixed(1).replace(".", ",")} m/s Rückenwind genau von hinten.`); }
      else o.lines.push("Auch mit starkem Rückenwind reicht deine Leistung derzeit nicht.");
    }
    return (seg._deep = o);
  }
  function addIdx(s) {
    if (!s || !s.id || !s.start_latlng || s.start_latlng.length < 2 || s.hazardous || (s.activity_type && s.activity_type !== "Ride")) return;
    const g = s.average_grade != null ? s.average_grade : s.avg_grade;
    idx.seg[s.id] = [s.name, +s.start_latlng[0].toFixed(5), +s.start_latlng[1].toFixed(5), Math.round(s.distance || 0), g == null ? 0 : g];
  }
  const RAD = Math.PI / 180, AUTO_MAX = 120, AUTO_PER_ROUND = 5, NEAR_M = 15000;      // bis zu 120 Segmente im Umkreis von 15 km
  const stravaOn = () => !!(window.__strava && window.__strava.connected());
  const canAuto = () => stravaOn() || !!store.get("kp_token", "");
  function autoDue() {
    const now = Date.now();
    if (!autoOn || A.busy || simTimer || now < A.pause || !fix || nowFn() - fix.t > 6000 || navigator.onLine === false || !canAuto()) return false;
    if (!A.at) return true;
    const moved = KP.haversine(A.lat, A.lon, fix.lat, fix.lon), age = now - A.at;
    return moved > 1200 || (A.more && age > 120000) || (age > 600000 && moved > 200);
  }
  function autoStatus() {
    if (!autoOn) return "";
    if (!canAuto()) return "Strava im Menü verbinden – dann kommen die KOMs von selbst";
    if (navigator.onLine === false) return "Kein Internet – KOM-Suche wartet";
    return A.msg || (fix ? "Suche KOMs in der Nähe …" : "");
  }
  function renderAuto() {
    $("autoKom").checked = autoOn;
    $("autoMsg").textContent = autoOn ? autoStatus() || "Sucht, sobald GPS da ist." : "Aus – es gelten nur die unten geladenen Segmente.";
  }
  async function autoRound() {
    A.busy = true;
    const p = { lat: fix.lat, lon: fix.lon }, t0 = Date.now();
    if (!segs.length) A.msg = "Suche KOMs in der Nähe …";
    try {
      const token = stravaOn() ? await window.__strava.token() : store.get("kp_token", "");
      const box = (la, lo, rad) => { const dla = rad / 111320, dlo = rad / (111320 * Math.cos(la * RAD));
        return [la - dla, lo - dlo, la + dla, lo + dlo].map((v) => v.toFixed(5)).join(","); };
      // Strava liefert je Feld nur die zehn beliebtesten Segmente: ein kleines Feld um die Position, ein großes voraus
      let cla = p.lat, clo = p.lon;
      if (hdg != null && vS > 3) { cla += 1500 * Math.cos(hdg * RAD) / 111320; clo += 1500 * Math.sin(hdg * RAD) / (111320 * Math.cos(p.lat * RAD)); }
      // Verzeichnis bekannter Segmente auffüllen. Jede Quelle darf einzeln ausfallen (Strava sperrt z. B. die Segmentsuche).
      const soft = async (fn) => { try { await fn(); } catch (e) { if (e.code === 429 || e instanceof TypeError) throw e; return e; } return null; };
      const DAY = 86400000;
      // a) Segmentsuche rund um die Position
      if (t0 - (idx.noExplore || 0) > 7 * DAY) {
        const err = await soft(async () => {
          for (const b of [box(p.lat, p.lon, 1200), box(cla, clo, 3500)]) (await api(`/segments/explore?bounds=${b}&activity_type=riding`, token)).segments.forEach(addIdx);
        });
        if (err && (err.code === 401 || err.code === 403)) idx.noExplore = t0;
      }
      // b) Segmente mit Stern
      if (t0 - (idx.starAt || 0) > DAY / 4) await soft(async () => { const l = await api("/segments/starred?per_page=200", token); (Array.isArray(l) ? l : []).forEach(addIdx); idx.starAt = t0; });
      // c) Segmente aus den eigenen Fahrten der Umgebung (je Runde höchstens zwei Fahrten auswerten)
      const mayActs = !stravaOn() || /activity:read/.test(window.__strava.state().scope || "");
      let pending = [], pwTodo = [];
      if (mayActs) {
        if (t0 - (idx.listAt || 0) > DAY / 4) await soft(async () => {
          const l = await api("/athlete/activities?per_page=200", token);       // die letzten 200 Fahrten liefern die Segmente
          idx.list = (Array.isArray(l) ? l : []).filter((a) => /Ride$/.test(a.sport_type || a.type || "") && !/Virtual/.test(a.sport_type || a.type || "") && !a.trainer)
            .map((a) => [a.id, a.start_latlng && a.start_latlng.length ? +a.start_latlng[0].toFixed(3) : null, a.start_latlng && a.start_latlng.length ? +a.start_latlng[1].toFixed(3) : null]);
          idx.pw = (Array.isArray(l) ? l : []).filter((a) => a.device_watts && /Ride$/.test(a.sport_type || a.type || "") && t0 - Date.parse(a.start_date) < PC_DAYS * DAY).map((a) => [a.id, Date.parse(a.start_date)]);
          // Verläufe der letzten 120 Fahrten draußen: für die Karte „Meine Fahrten“
          store.set("kp_heat", (Array.isArray(l) ? l : []).filter((a) => /Ride$/.test(a.sport_type || a.type || "") && !a.trainer && a.map && a.map.summary_polyline && a.map.summary_polyline.length < 6000).slice(0, 120).map((a) => [a.map.summary_polyline, String(a.name || "Fahrt").slice(0, 30), Math.round((a.distance || 0) / 100) / 10]));
          idx.listAt = t0;
        });
        // d) Bestleistungen: je Runde die Leistungsdaten einer Fahrt mit Powermeter auswerten
        pwTodo = (idx.pw || []).filter((a) => !pc.acts[a[0]]);
        if (pwTodo.length) {
          const a = pwTodo[0];
          const err = await soft(async () => {
            const st = await api(`/activities/${a[0]}/streams?keys=watts,time&key_by_type=true`, token);
            pc.acts[a[0]] = { t: a[1], b: st.watts && st.time ? bestPowers(st.time.data, st.watts.data) : [] };
          });
          if (err && err.code === 404) pc.acts[a[0]] = { t: a[1], b: [] };
          for (const id in pc.acts) if (t0 - pc.acts[id].t > PC_DAYS * DAY) delete pc.acts[id];
          store.set("kp_pc", pc);
        }
        pending = (idx.list || []).filter((a) => !idx.acts[a[0]] && (a[1] == null || KP.haversine(p.lat, p.lon, a[1], a[2]) < 60000));
        for (const a of pending.slice(0, 3)) {
          const err = await soft(async () => { ((await api(`/activities/${a[0]}?include_all_efforts=true`, token)).segment_efforts || []).forEach((x) => addIdx(x.segment)); });
          if (!err || err.code === 404) idx.acts[a[0]] = 1;
        }
      }
      store.set("kp_idx", idx);
      // Kandidaten: bekannte Segmente, deren Start höchstens 6 km entfernt ist (oder im Feld voraus liegt)
      const dist = (c) => Math.min(KP.haversine(p.lat, p.lon, c[1], c[2]), KP.haversine(cla, clo, c[1], c[2]) + 1500);
      const near = Object.entries(idx.seg).map(([id, c]) => ({ id, c, d: dist(c) })).filter((x) => x.d < NEAR_M).sort((a, b) => a.d - b.d);
      const known = new Map(rawSegs.map((s) => [s.id, s]));
      // neue Segmente: die nächsten zuerst; sehr kurze und steile Abfahrten bleiben draußen
      const todo = near.filter((x) => !known.has(x.id) && !idx.skip[x.id] && x.c[3] >= 200 && !(x.c[4] < -3));
      let n = 0;
      for (const x of todo.slice(0, AUTO_PER_ROUND)) {
        let raw = null;
        try { raw = await fetchSeg(x.id, token, true); } catch (e) { if (e.code !== 403 && e.code !== 404) throw e; }
        if (raw) { putSeg(raw); n++; } else { idx.skip[x.id] = 1; store.set("kp_idx", idx); }
      }
      A.more = todo.length > AUTO_PER_ROUND || pending.length > 3 || pwTodo.length > 1;
      // KOM-Zeiten der Segmente in der Nähe höchstens einmal am Tag auffrischen
      const stale = near.filter((x) => known.has(x.id) && t0 - (known.get(x.id).at || 0) > DAY);
      for (const x of stale.slice(0, 2)) {
        const old = known.get(x.id);
        if (S.state === 1 && S.seg && S.seg.id === old.id) continue;
        const d = await api(`/segments/${x.id}`, token), kom = d.xoms && d.xoms.kom ? komSecs(d.xoms.kom) : 0;
        const own = d.athlete_segment_stats, pr = own && own.pr_elapsed_time > 0 ? { pr: own.pr_elapsed_time, prN: own.effort_count || 1 } : {};
        if (kom > 0) putSeg(Object.assign({}, old, { kom, name: d.name, at: Date.now() }, pr));
      }
      const found = { size: near.length };
      A.hint = !mayActs ? "Strava im Menü trennen und neu verbinden – dann kennt die App die Segmente deiner Fahrten"
        : pending.length > 2 ? "Segmente aus deinen Fahrten werden noch eingelesen …" : "In Strava Segmente mit Stern markieren, dann erscheinen sie hier";
      // Speicher begrenzen: die am weitesten entfernten automatisch geladenen Segmente fallen weg
      const autos = rawSegs.filter((s) => s.auto && !(S.seg && S.seg.id === s.id));
      if (autos.length > AUTO_MAX) {
        const far = (s) => KP.haversine(p.lat, p.lon, s.pts[0][0], s.pts[0][1]);
        const drop = new Set(autos.sort((a, b) => far(b) - far(a)).slice(0, autos.length - AUTO_MAX));
        rawSegs = rawSegs.filter((s) => !drop.has(s));
        saveSegsSoon();
        rebuild();
      }
      A.msg = n ? `${n} KOM-Segment${n > 1 ? "e" : ""} aus Strava geladen` : found.size ? "KOMs in der Nähe sind geladen" : "Noch kein Segment in der Nähe bekannt. " + A.hint;
      A.at = Date.now(); A.lat = p.lat; A.lon = p.lon;
    } catch (e) {
      const limit = e.code === 429, net = e instanceof TypeError;
      A.pause = Date.now() + (limit ? 15 : 1) * 60000;
      A.msg = limit ? "Strava-Limit erreicht – KOM-Suche macht 15 min Pause" : net ? "Kein Internet – KOM-Suche wartet" : e.message || "KOM-Suche fehlgeschlagen";
    }
    A.busy = false;
    renderAuto();
  }

  // ---------- Fahrt-Zustand ----------
  // state: 0 Anfahrt, 1 im Segment, 2 Ziel
  const S = { state: 0, seg: null, prevAlong: null, t0: 0, prog: 0, plan: null, endAt: 0, result: 0, toStart: null };
  let fix = null;                      // letzte Position {lat, lon, v, t, acc}
  let vS = 0, vPrev = null, accS = 0;  // geglättete Geschwindigkeit / Beschleunigung
  let hdg = null;                      // Fahrtrichtung in Grad (aus den letzten Positionen)
  let blePower = null, bleAt = 0;
  let nowFn = () => Date.now();

  function onFix(lat, lon, speed, accuracy, t, alt) {
    let v = speed;
    if ((v == null || isNaN(v) || v < 0) && fix) {
      const dt = (t - fix.t) / 1000;
      v = dt > 0.2 ? KP.haversine(fix.lat, fix.lon, lat, lon) / dt : fix.v;
    }
    if (fix && v > 1.5 && KP.haversine(fix.lat, fix.lon, lat, lon) > 3) hdg = KP.bearing(fix.lat, fix.lon, lat, lon);
    fix = { lat, lon, v: v || 0, t, acc: accuracy, alt: alt == null ? null : alt };
    if (!wx || t - wx.t > 5 * 60000 || KP.haversine(wx.lat, wx.lon, lat, lon) > 5000) fetchWeather(lat, lon);
  }

  function planTimeAt(dist) {
    const p = S.plan;
    return KP.interp(p.d, p.t, dist);
  }

  // Rollentrainer: kein GPS. Tempo und Strecke werden aus der Leistung errechnet (flache Straße, kein Wind).
  let indoor = store.get("kp_indoor", false), vInd = 0;
  function flatSpeed(p) {
    if (p == null || p < 15) return 0;
    const r = rider(), k = 0.5 * 1.2 * r.cda, f = r.crr * r.mass * 9.81, P = p * r.eta;
    let lo = 0, hi = 25; for (let i = 0; i < 24; i++) { const v = (lo + hi) / 2; if (k * v * v * v + f * v > P) hi = v; else lo = v; }
    return lo;
  }
  // ---------- Auf der Rolle nachfahren: Tempo aus Leistung und Steigung, der Trainer stellt die Steigung ein ----------
  const LEAD = 60;                                            // Anlauf vor der Startlinie in Metern
  function vrPos(seg, d) {
    if (d >= 0) { const x = Math.min(seg.total, d); return [KP.interp(seg.d, seg.lat, x), KP.interp(seg.d, seg.lon, x)]; }
    let j = 1; while (j < seg.d.length - 1 && seg.d[j] < 5) j++;
    const f = d / seg.d[j]; return [seg.lat[0] + (seg.lat[j] - seg.lat[0]) * f, seg.lon[0] + (seg.lon[j] - seg.lon[0]) * f];
  }
  function vrStart(seg) {
    if (!indoor) { toast("Zuerst im Training „Auf der Rolle fahren“ einschalten."); return false; }
    if (window.__train && window.__train.run && window.__train.run()) { toast("Erst das laufende Training beenden."); return false; }
    Object.assign(VR, { on: true, seg, d: -LEAD, v: 0, done: false }); S.state = 0; S.seg = seg; S.prevAlong = null; seg._pk = seg._info = null;
    if (!rec.on) recToggle(); rec.title = "Rolle: " + seg.name;
    autoSw = false; show("ride"); say(`${seg.name}. Anrollen, die Startlinie kommt in ${LEAD} Metern`);
    return true;
  }
  function vrStop() { VR.on = false; VR.seg = null; fix = null; vPrev = null; S.state = 0; S.seg = null; S.prevAlong = null; if (window.__train && window.__train.slope) window.__train.slope(null); }
  function vrTick(now, p) {
    const seg = VR.seg;
    if (VR.done && S.state !== 2) { vrStop(); vS = 0; return; }
    const g = VR.d < 0 || VR.d >= seg.total ? 0 : KP.sectionAt(seg, VR.d).g, r = rider(), m = r.mass, k = 0.5 * 1.2 * r.cda;
    const F = (p == null ? 0 : p) * r.eta / Math.max(VR.v, 1.5) - k * VR.v * VR.v - r.crr * m * 9.81 - m * 9.81 * g;
    VR.v = Math.max(0, Math.min(25, VR.v + F / m)); if ((p == null || p < 15) && VR.v < 0.6) VR.v = 0;
    VR.d += VR.v; VR.g = g;
    const q = vrPos(seg, VR.d); fix = { lat: q[0], lon: q[1], v: VR.v, t: now, acc: 3, virtual: true }; vS = VR.v; vPrev = vS;
    if (window.__train && window.__train.slope) window.__train.slope(VR.done ? 0 : g * 100);
  }
  // Strecke aus einer eigenen Fahrt: die ersten Kilometer mit Höhen aus dem Geländemodell; Zielzeit = 90 % der FTP auf der Rolle
  async function rideCourse(h, maxM) {
    const all = decodePoly(h[0]), cut = []; let d = 0;
    for (let i = 0; i < all.length; i++) { if (i) d += KP.haversine(all[i - 1][0], all[i - 1][1], all[i][0], all[i][1]); cut.push(all[i]); if (d >= (maxM || 5000)) break; }
    if (cut.length < 3 || d < 500) return null;
    const pts = await withElevation(cut, {}); if (!pts) return null;
    const seg = KP.buildSegment({ id: "ride:" + h[1], name: `${h[1]} · erste ${(d / 1000).toFixed(1).replace(".", ",")} km`, kom: 600, pts }), f = (+cfg.ftp || 250) * (store.get("kp_inpct", 93) / 100);
    seg.kom = Math.max(30, Math.round(KP.simulate(0.9 * f, seg, 0, 5, rider(), { tc: 18, pr: 1013, ws: 0, wd: 0 }))); seg.course = true;
    return seg;
  }
  function setIndoor(on) { indoor = !!on; if (!indoor && VR.on) vrStop(); store.set("kp_indoor", indoor); vInd = 0; if (indoor) stopGps(); else startGps(); }
  function feedPower(w, rpm) { const now = Date.now(); bleBuf.push([now, w]); bleBuf = bleBuf.filter((x) => now - x[0] <= 3000);
    blePower = bleBuf.reduce((a, x) => a + x[1], 0) / bleBuf.length; bleAt = nowFn(); if (rpm != null) { cad = rpm; cadAt = now; } }
  function tick() {
    const now = nowFn(), fresh = fix && now - fix.t <= 6000;
    reserveTick(now, blePower != null && now - bleAt < 5000 ? blePower : null);
    if (blePower != null && now - bleAt < 5000) { pwHist.push(Math.round(blePower)); if (pwHist.length > 300) pwHist.shift(); } else if (pwHist.length) { pwHist.push(0); if (pwHist.length > 300) pwHist.shift(); if (!pwHist.some((x) => x > 0)) pwHist.length = 0; }
    if (fresh) {
      // Geschwindigkeit glätten
      vS = vPrev == null ? fix.v : 0.6 * vS + 0.4 * fix.v;
      const acc = vPrev == null ? 0 : vS - vPrev;
      accS = 0.7 * accS + 0.3 * acc;
      vPrev = vS;
    } else { vS = 0; vPrev = null; }
    if (indoor && VR.on) vrTick(now, live(blePower, bleAt, now));
    else if (indoor) { vS = 0.7 * vInd + 0.3 * flatSpeed(live(blePower, bleAt, now)); vInd = vS < 0.05 ? 0 : vS; vS = vInd; }
    // jeder Schritt für sich: ein Fehler in einem Teil hält die übrigen nicht an
    safe("Aufzeichnung", () => recStep(now, fresh));
    safe("KOM-Suche", () => { if (autoDue()) autoRound().catch((e) => { A.busy = false; A.pause = Date.now() + 60000; logErr("KOM-Suche", e); }); });
    safe("KOM-Anzeige", komTick);
    safe("Datenanzeige", () => renderDash(now, fresh));
    safe("Ansichtswechsel", autoView);
    for (const h of hooks) safe("Karte/Training", () => h(now, fresh));
    if (curView === "setup") safe("Menü", renderMenu);
    safe("Stromsparen", powerStep);
  }

  // Kenndaten eines Segments für die Vorschau (60 s zwischengespeichert, weil die Leistungsrechnung teuer ist)
  function segInfo(seg, r, e) {
    const key = [e.ws, e.wd, e.tc, r.mass, r.cda, cfg.margin].join("|"), t = Date.now();
    if (seg._info && seg._info.key === key && t - seg._info.t < 60000) return seg._info;
    let gl = 0, hl = 0;
    for (const s of seg.secs) { gl += s.g * s.L; hl += KP.headwind(e.ws, e.wd, s.b, r.windFactor) * s.L; }
    seg._info = { key, t, len: seg.total, grade: gl / seg.total, hw: hl / seg.total, kmh: seg.total / seg.kom * 3.6,
      need: KP.requiredPower(seg.kom - +cfg.margin, seg, 0, seg.total / seg.kom, r, e) };
    return seg._info;
  }
  // Richtung zum Segmentstart: Pfeil relativ zur Fahrtrichtung (wenn man rollt) und Himmelsrichtung
  const DIRS = ["N", "NO", "O", "SO", "S", "SW", "W", "NW"], ARROWS = ["↑", "↗", "→", "↘", "↓", "↙", "←", "↖"];
  function dirTo(seg) {
    const b = KP.bearing(fix.lat, fix.lon, seg.lat[0], seg.lon[0]), c = DIRS[Math.round(b / 45) % 8];
    return hdg != null && vS > 2 ? ARROWS[Math.round(((b - hdg + 360) % 360) / 45) % 8] + " " + c : c;
  }
  // Kurzübersicht zu einem Segment (für die Karte): was der KOM verlangt und ob das zur eigenen Leistung passt.
  // Eigene Höchstleistung über die Dauer t grob aus der FTP: P(t) = FTP + W′/t mit W′ = 20 kJ (typische anaerobe Reserve).
  function segBrief(seg) {
    const r = rider(), e = env(), i = segInfo(seg, r, e), t = Math.max(5, seg.kom - +cfg.margin);
    const pcap = powerCap(t), cap = pcap.w, q = i.need / cap;
    const v = q <= 0.9 ? ["Machbar", "ok"] : q <= 1 ? ["Knapp machbar – alles geben", "warn"] : q <= 1.12 ? ["Sehr schwer – nur mit Rückenwind oder Windschatten", "warn"] : ["Derzeit außer Reichweite", "bad"];
    return { name: seg.name, len: fmtDist(i.len), grade: (i.grade >= 0 ? "+" : "−") + Math.abs(i.grade * 100).toFixed(1).replace(".", ",") + " %", kom: fmt(seg.kom),
      kmh: i.kmh.toFixed(1).replace(".", ","), need: Math.round(i.need), cap: Math.round(cap), pct: Math.round(q * 100), verdict: v[0], cls: v[1],
      wind: Math.abs(i.hw) >= 0.3 ? (i.hw > 0 ? `Gegenwind ${i.hw.toFixed(1).replace(".", ",")} m/s` : `Rückenwind ${(-i.hw).toFixed(1).replace(".", ",")} m/s`) : "kaum Wind",
      src: pcap.real ? `Dein Maximum: Bestwert über ${fmt(t)} aus ${pcap.n} Fahrten mit Powermeter (letzte ${PC_DAYS} Tage).` : `Dein Maximum über ${fmt(t)} ist aus der FTP geschätzt – Bestleistungen aus Strava liegen noch nicht vor.`,
      lat: seg.lat[0], lon: seg.lon[0] };
  }
  // Eigene Versuche je Segment: [Tag, Zeit, [Drittel 1–3] | null, Ø Watt | null] – zeigt, wo gegenüber dem besten Versuch Zeit liegt
  let tries = store.get("kp_tries", {}); if (!tries || typeof tries !== "object") tries = {};
  const s1 = (x) => Math.abs(x).toFixed(1).replace(".", ","), THIRD = ["ersten", "mittleren", "letzten"];
  function tryCmp(cur, best) {
    if (!best) return "Erster Versuch auf diesem Segment.";
    const d = cur[1] - best[1]; let t = d < 0 ? `${s1(d)} s schneller als dein bisher bester Versuch (${fmt(best[1])}).` : `${s1(d)} s langsamer als dein bester Versuch (${fmt(best[1])}).`;
    if (cur[2] && best[2]) { const df = cur[2].map((x, i) => x - best[2][i]), k = d < 0 ? df.indexOf(Math.min(...df)) : df.indexOf(Math.max(...df));
      if (Math.abs(df[k]) >= 0.5 && (d < 0 ? df[k] < 0 : df[k] > 0)) t += d < 0 ? ` Gewonnen vor allem im ${THIRD[k]} Drittel (−${s1(df[k])} s).` : ` Die meiste Zeit liegt im ${THIRD[k]} Drittel (+${s1(df[k])} s).`; }
    return t;
  }
  const bestOf = (a) => a.reduce((b, x) => (!b || x[1] < b[1] ? x : b), null);
  // Spur eines Versuchs: alle 2 s Strecke (m) und Leistung (W). Je Segment bleiben die beste und die drei neuesten, höchstens 40 Segmente.
  let traces = store.get("kp_trace", {});
  function saveTrace(id, t, tr) {
    if (!tr || tr.d.length < 3) return;
    const a = traces[id] = traces[id] || []; a.push({ day: dayNow(), t: +t.toFixed(1), d: tr.d, w: tr.w });
    const best = a.reduce((x, y) => (y.t < x.t ? y : x)); while (a.length > 4) a.splice(a[0] === best ? 1 : 0, 1);
    const ids = Object.keys(traces); if (ids.length > 40) delete traces[ids[0]];
    store.set("kp_trace", traces);
  }
  const bestTrace = (id) => (traces[id] && traces[id].length ? traces[id].reduce((x, y) => (y.t < x.t ? y : x)) : null);
  const trD = (tr, el) => { const i = Math.min(tr.d.length - 1, Math.max(0, el / 2 - 1)), a = Math.floor(i), b = Math.min(tr.d.length - 1, a + 1); return el < 2 ? tr.d[0] * el / 2 : tr.d[a] + (tr.d[b] - tr.d[a]) * (i - a); };
  const trT = (tr, d) => { let k = 0; while (k < tr.d.length && tr.d[k] < d) k++; if (k >= tr.d.length) return tr.t; const d0 = k ? tr.d[k - 1] : 0, t0 = k * 2; return t0 + (tr.d[k] > d0 ? (d - d0) / (tr.d[k] - d0) * 2 : 0); };
  // Taktik: Ziel-Leistung je Drittel mit dem Grund (Anstieg, Gefälle, Gegen- oder Rückenwind)
  function segTactic(seg) {
    const r = rider(), e = env(); plan(seg, r, e); const need = segInfo(seg, r, e).need, T = [0, 1, 2].map(() => ({ L: 0, f: 0, g: 0, h: 0 })); let d = 0;
    for (const x of seg.secs) { const o = T[Math.min(2, Math.floor((d + x.L / 2) / seg.total * 3))]; o.L += x.L; o.f += (x.f || 1) * x.L; o.g += x.g * x.L; o.h += KP.headwind(e.ws, e.wd, x.b, r.windFactor) * x.L; d += x.L; }
    const w = T.map((o) => (o.L ? Math.round(need * o.f / o.L / 10) * 10 : Math.round(need / 10) * 10));
    const why = (o) => { if (!o.L) return ""; const g = o.g / o.L * 100, h = o.h / o.L; return g >= 2 ? `Anstieg ${g.toFixed(0)} %` : g <= -1.5 ? "bergab" : h >= 1.5 ? "Gegenwind" : h <= -1.5 ? "Rückenwind" : ""; };
    const end = seg.total > 500 ? " Letzte 200 m alles geben." : " Am Ende alles geben.";
    if (Math.max(...w) - Math.min(...w) <= 0.04 * need) return `Taktik: gleichmäßig ${w[1]} W.` + end;
    return "Taktik: " + ["Anfang", "Mitte", "Schluss"].map((n, i) => `${n} ${w[i]} W` + (why(T[i]) ? ` (${why(T[i])})` : "")).join(", ") + "." + end;
  }
  function addTry(seg, t, sp, w) {
    const a = tries[seg.id] = tries[seg.id] || [], prev = bestOf(a);
    const cur = [new Date().toLocaleDateString("sv"), +t.toFixed(1), sp && sp.length === 2 ? [sp[0], sp[1] - sp[0], t - sp[1]].map((x) => +x.toFixed(1)) : null, w];
    a.push(cur);
    while (a.length > 12) a.splice(a[0] === bestOf(a) ? 1 : 0, 1);                 // der beste Versuch bleibt immer erhalten
    store.set("kp_tries", tries);
    return tryCmp(cur, prev);
  }
  function tryInfo(id) {
    const a = tries[id]; if (!a || !a.length) return null;
    const best = bestOf(a), last = a[a.length - 1], dm = (x) => +x.slice(8) + "." + +x.slice(5, 7) + ".", rest = a.slice(0, -1);
    return { n: a.length, best: best[1], last: last[1], short: `Bester Versuch ${fmt(best[1])}`,
      text: `${a.length === 1 ? "1 Versuch" : a.length + " Versuche"} · bester ${fmt(best[1])} am ${dm(best[0])}` + (best[3] ? ` mit ${best[3]} W` : "") + (rest.length ? ` · zuletzt ${fmt(last[1])}: ${tryCmp(last, bestOf(rest))}` : "") };
  }
  // Machbare KOMs: geladene Segmente nach nötiger Leistung im Verhältnis zur eigenen Höchstleistung; gemerkte stehen oben
  let fav = store.get("kp_fav", []); if (!Array.isArray(fav)) fav = [];
  function komCan() {
    return segs.filter((x) => x.kom > 0).map((seg) => ({ seg, b: segBrief(seg), fav: fav.includes(seg.id), dist: fix ? KP.haversine(fix.lat, fix.lon, seg.lat[0], seg.lon[0]) : null }))
      .filter((x) => x.fav || (x.b.pct <= 112 && !(x.seg.pr > 0 && x.seg.pr <= x.seg.kom))).sort((a, b) => (b.fav - a.fav) || (a.b.pct - b.b.pct)).slice(0, 12);
  }
  function renderKomCan() {
    const box = $("komCan"); if (!box) return; box.textContent = "";
    const E = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
    const l = komCan();
    if (!l.length) { box.append(E("p", "hint", segs.length ? "Von den geladenen Segmenten ist derzeit keines in Reichweite. Tippe auf der Karte auf ein Segment, um es trotzdem anzusehen." : "Noch keine Segmente geladen. Verbinde Strava im Menü oder fahre los – die KOMs in deiner Nähe erscheinen dann hier.")); return; }
    const tsb = window.__train && window.__train.tsb ? window.__train.tsb() : null;
    if (tsb != null) box.append(E("p", "formHint " + (tsb < -10 ? "warn" : tsb > 5 ? "ok" : ""), tsb < -10 ? `Du bist müde (Frische ${Math.round(tsb)}). KOM-Versuche gelingen eher an einem frischeren Tag.`.replace("-", "−") : tsb > 5 ? `Du bist frisch (Frische +${Math.round(tsb)}) – ein guter Tag für einen Versuch.` : `Deine Frische heute: ${Math.round(tsb)} – ausgeglichen.`.replace("-", "−")));
    const sugg = E("div", "sugg"); sugg.style.display = "none"; box.append(sugg);
    const favDays = [];
    let favN = 0;
    for (const x of l) {
      const row = E("div", "kc"), st = E("button", "star" + (x.fav ? " on" : ""), x.fav ? "★" : "☆"), main = E("div", "main"), right = E("div", "right"), ti = tryInfo(x.seg.id);
      st.type = "button"; st.setAttribute("aria-label", x.fav ? "Von der Merkliste nehmen" : "Merken"); st.setAttribute("aria-pressed", String(x.fav));
      st.onclick = (ev) => { ev.stopPropagation(); fav = x.fav ? fav.filter((i) => i !== x.seg.id) : fav.concat(x.seg.id); store.set("kp_fav", fav); renderKomCan(); if (window.__nav && window.__nav.drawSegments) window.__nav.drawSegments(); };
      main.append(E("b", "", x.b.name), E("span", "", `${x.b.len} · ${x.b.grade} · KOM ${x.b.kom}` + (x.dist != null ? ` · ${fmtDist(x.dist)} entfernt` : "")));
      if (x.seg.pr > 0) main.append(E("span", "try", `Strava-Bestzeit ${fmt(x.seg.pr)} · ${x.seg.pr <= x.seg.kom ? "du hältst den KOM" : Math.round(x.seg.pr - x.seg.kom) + " s fehlen"}`));
      if (ti) main.append(E("span", "try", ti.short + ` (${ti.n === 1 ? "1 Versuch" : ti.n + " Versuche"})`));
      right.append(E("b", "", x.b.need + " W"), E("span", x.b.cls, x.b.pct + " %"));
      row.append(st, main, right);
      row.onclick = () => { show("map-view"); if (window.__nav && window.__nav.showSeg) window.__nav.showSeg(x.seg); };
      box.append(row);
      if (x.fav && favN++ < 4 && navigator.onLine !== false) {                      // gemerkte Segmente: bester Tag nach Windvorhersage
        const dayEl = E("span", "day", "Bester Tag wird gesucht …"); main.append(dayEl);
        favDays.push(bestDays(x.seg).then((d) => { const b = d.find((q) => q.best); dayEl.textContent = b ? `Bester Tag: ${b.label} · ${b.wind} · ${b.need} W (${b.pct} %)` : ""; return { seg: x.seg, days: d }; }).catch(() => { dayEl.textContent = ""; return null; }));
      }
    }
    // Vorschlag: der Tag, an dem Wind und Frische für die gemerkten Segmente am besten zusammenpassen
    if (favDays.length) Promise.all(favDays).then((res) => {
      const by = {}, tr = window.__train, fc = tr && tr.forecast && tr.tsb && tr.tsb() != null ? tr.forecast(7) : [], td = new Date().toLocaleDateString("sv");
      for (const q of res) if (q) for (const d of q.days) if (d.pct <= 100) (by[d.date] = by[d.date] || []).push({ name: q.seg.name, pct: d.pct, hour: d.hour, label: d.label });
      const tsbOf = (d) => (d === td ? tr.tsb() : (fc.find((p) => p.d === d) || {}).tsb);
      const opts = Object.keys(by).map((d) => ({ d, l: by[d], tsb: fc.length ? tsbOf(d) : null }))
        .sort((a, b) => (b.l.length - a.l.length) || ((b.tsb == null ? 0 : b.tsb) - (a.tsb == null ? 0 : a.tsb)) || a.d.localeCompare(b.d));
      const o = opts[0]; if (!o) return;
      const hrs = o.l.map((q) => q.hour), day = o.l[0].label.split(" · ")[0], fr = o.tsb == null ? "" : ` Frische dann ${o.tsb >= 0 ? "+" : "−"}${Math.abs(Math.round(o.tsb))}.` + (o.tsb < -15 ? " Du bist dann noch müde – erwarte keinen Bestwert." : "");
      sugg.style.display = ""; sugg.append(E("b", "", "Vorschlag für deinen Versuch"), E("p", "", `${day}, ${Math.min(...hrs) === Math.max(...hrs) ? "gegen " + hrs[0] : Math.min(...hrs) + "–" + Math.max(...hrs)} Uhr: ${o.l.map((q) => `${q.name} (${q.pct} %)`).join(", ")}.${fr}`));
      const ahead = Math.round((new Date(o.d + "T12:00") - new Date(td + "T12:00")) / 86400000);
      if (ahead >= 1 && tr && tr.easeBefore && tr.easeBefore(o.d, true) > 0) { const b = E("button", "", ahead >= 2 ? "Zwei Tage davor locker fahren" : "Den Tag davor locker fahren"); b.type = "button";
        b.onclick = () => { const n = tr.easeBefore(o.d); toast(n === 1 ? "Eine Einheit davor ist jetzt 20 % leichter." : `${n} Einheiten davor sind jetzt 20 % leichter.`); b.remove(); }; sugg.append(b); }
    }).catch(() => {});
    box.append(E("p", "hint", "Prozent: nötige Leistung im Verhältnis zu deiner Höchstleistung über die KOM-Dauer, mit dem Wind von jetzt. ☆ merkt ein Segment vor und zeigt dazu den besten Tag."));
  }
  // Bester Zeitpunkt für ein Segment: Windvorhersage der nächsten Tage, je Tag die Stunde mit dem meisten Rückenwind (7–20 Uhr)
  const fcCache = {};
  async function bestDays(seg) {
    const key = seg.lat[0].toFixed(1) + "," + seg.lon[0].toFixed(1), now = Date.now();
    let fc = fcCache[key];
    if (!fc || now - fc.t > 3600000) {
      const j = await (await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${seg.lat[0].toFixed(3)}&longitude=${seg.lon[0].toFixed(3)}` +
        "&hourly=wind_speed_10m,wind_direction_10m,temperature_2m,precipitation_probability&wind_speed_unit=ms&forecast_days=6&timezone=auto")).json();
      if (!j || !j.hourly || !j.hourly.time) throw new Error("keine Vorhersage");
      fc = fcCache[key] = { t: now, h: j.hourly };
    }
    const r = rider(), h = fc.h, days = {}, cur = new Date(now - 3600000).toISOString().slice(0, 13);
    const hwAt = (ws, wd) => { let x = 0; for (const c of seg.secs) x += KP.headwind(ws, wd, c.b, r.windFactor) * c.L; return x / seg.total; };
    for (let i = 0; i < h.time.length; i++) {
      const t = h.time[i], hour = +t.slice(11, 13), ws = h.wind_speed_10m[i], wd = h.wind_direction_10m[i];
      if (hour < 7 || hour > 20 || ws == null || wd == null) continue;
      const loc = new Date(t); if (loc.getTime() < now - 3600000) continue;
      const hw = hwAt(ws, wd), d = t.slice(0, 10);
      if (!days[d] || hw < days[d].hw) days[d] = { date: d, hour, hw, ws, wd, tc: h.temperature_2m[i], rain: h.precipitation_probability ? h.precipitation_probability[i] : null };
    }
    const t = Math.max(5, seg.kom - +cfg.margin), cap = powerCap(t).w, td = new Date(now).toLocaleDateString("sv");
    const out = Object.values(days).sort((a, b) => a.date.localeCompare(b.date)).map((d) => {
      const need = KP.requiredPower(t, seg, 0, seg.total / seg.kom, r, { ws: d.ws, wd: d.wd, tc: d.tc == null ? 12 : d.tc, pr: 1013 });
      const dt = new Date(d.date + "T12:00");
      return Object.assign(d, { need: Math.round(need), pct: Math.round(need / cap * 100),
        label: (d.date === td ? "Heute" : dt.toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "numeric" })) + ` · ${d.hour} Uhr`,
        wind: Math.abs(d.hw) < 0.3 ? "kaum Wind" : (d.hw > 0 ? "Gegenwind " : "Rückenwind ") + Math.abs(d.hw).toFixed(1).replace(".", ",") });
    });
    const best = out.reduce((a, b) => (!a || b.need < a.need ? b : a), null);
    if (best) best.best = true;
    return out;
  }
  // KOM-Runde: bis zu drei machbare Segmente in der Nähe, die leichtesten zuerst gewählt, dann in sinnvoller Reihenfolge abgefahren
  function komRound(maxKm) {
    if (!fix) return { segs: [], why: "Noch kein GPS-Signal." };
    const R = (maxKm || 12) * 1000, near = segs.filter((x) => KP.haversine(fix.lat, fix.lon, x.lat[0], x.lon[0]) < R);
    if (!near.length) return { segs: [], why: segs.length ? `Im Umkreis von ${maxKm || 12} km ist kein geladenes Segment.` : "Noch keine Segmente geladen – Strava verbinden, dann kommen sie von selbst." };
    const cand = near.map((x) => ({ seg: x, b: segBrief(x), fav: fav.includes(x.id) })).filter((x) => x.b.pct <= 100 && !(x.seg.pr > 0 && x.seg.pr <= x.seg.kom)).sort((a, b) => (b.fav - a.fav) || a.b.pct - b.b.pct).slice(0, 3);       // gemerkte zuerst, eigene KOMs bleiben draußen
    if (!cand.length) return { segs: [], why: `Von ${near.length} Segmenten in der Nähe ist beim heutigen Wind keines machbar.` };
    // Reihenfolge: immer das Segment, dessen Start dem letzten Punkt am nächsten liegt
    const order = []; let at = { lat: fix.lat, lon: fix.lon }; const left = cand.slice();
    while (left.length) {
      left.sort((a, b) => KP.haversine(at.lat, at.lon, a.seg.lat[0], a.seg.lon[0]) - KP.haversine(at.lat, at.lon, b.seg.lat[0], b.seg.lon[0]));
      const n = left.shift(), L = n.seg.lat.length - 1; order.push(n); at = { lat: n.seg.lat[L], lon: n.seg.lon[L] };
    }
    return { segs: order, from: { lat: fix.lat, lon: fix.lon } };
  }
  const stravaGet = async (path) => { if (!(window.__strava && window.__strava.connected())) throw new Error("Strava nicht verbunden"); return api(path, await window.__strava.token()); };
  // Sprachansage (abschaltbar über „Ansagen“ im Menü); die letzten Ansagen bleiben zum Nachlesen
  const said = [];
  function say(t) {
    said.push(t); if (said.length > 20) said.shift();
    if (!store.get("kp_voice", true) || !window.speechSynthesis) return;
    try { const u = new SpeechSynthesisUtterance(t); u.lang = "de-DE"; u.rate = 1.1; speechSynthesis.speak(u); } catch (e) { /* ohne Sprachausgabe geht es stumm weiter */ }
  }
  // Trainingszonen: Leistung in % der FTP, Puls in % des Maximalpulses
  const PZ = [[55, "Z1 · Erholung"], [75, "Z2 · Grundlage"], [90, "Z3 · Tempo"], [105, "Z4 · Schwelle"], [120, "Z5 · VO2max"], [1e9, "Z6 · Anaerob"]];
  const HZ = [[60, "Z1"], [70, "Z2"], [80, "Z3"], [90, "Z4"], [1e9, "Z5"]];
  const zone = (v, ref, tab) => { if (v == null || !(ref > 0)) return null; const q = v / ref * 100, i = tab.findIndex((z) => q < z[0]); return { i: i + 1, name: tab[i][1] }; };
  const fmtDist = (m) => (m >= 1000 ? (m / 1000).toFixed(m >= 10000 ? 0 : 1).replace(".", ",") + " km" : Math.round(m / 10) * 10 + " m");
  // Die nächsten Segmente nach Entfernung zum Start (ohne das aktuelle)
  function upcoming(skip, n) {
    return segs.filter((s) => s !== skip).map((s) => ({ s, d: KP.haversine(fix.lat, fix.lon, s.lat[0], s.lon[0]) })).sort((a, b) => a.d - b.d).slice(0, n);
  }

  function komTick() {
    const now = nowFn(), r = rider(), e = env();
    const out = { target: null, sub: "", ist: null, delta: null, rest: null, status: "", name: "KOM Pacer", ratio: null };
    if (!segs.length && !VR.on) { out.status = autoStatus() || (fix ? "Kein Segment geladen – Menü öffnen" : "Warte auf GPS …"); return render(out, e); }
    if (!fix || now - fix.t > 6000) {
      out.status = fix ? "GPS-Signal verloren …" : "Warte auf GPS …";
      if (!fix) { S.seg = S.seg || segs[0]; out.name = S.seg.name; return render(out, e); }
    }
    if (!(now - fix.t <= 6000)) return render(out, e);

    if (S.state === 2 && now - S.endAt > 25000) { S.state = 0; S.prevAlong = null; }

    if (S.state === 0) {
      // Nächster KOM: der nächstgelegene Start; während der Fahrt zählen Starts im Rücken bis zu 2,5-fach weiter
      let best = null, bd = Infinity, br = Infinity;
      for (const s of segs) {
        const d = KP.haversine(fix.lat, fix.lon, s.lat[0], s.lon[0]);
        const rk = d < 300 || hdg == null || vS < 2 ? d : d * (1 + 0.75 * (1 - Math.cos((KP.bearing(fix.lat, fix.lon, s.lat[0], s.lon[0]) - hdg) * RAD)));
        if (rk < br) { br = rk; bd = d; best = s; }
      }
      if (VR.on) { best = VR.seg; bd = KP.haversine(fix.lat, fix.lon, best.lat[0], best.lon[0]); }
      if (best !== S.seg) { S.seg = best; S.prevAlong = null; }
      const seg = plan(S.seg, r, e), rel = KP.lineRel(seg, fix.lat, fix.lon, false);
      S.toStart = bd;
      if (S.prevAlong != null && S.prevAlong < 0 && rel.along >= 0 && rel.along < 60 && rel.cross < 35 && fix.v > 1.5) {
        // Startlinie überfahren
        S.state = 1;
        S.t0 = fix.t - (rel.along / fix.v) * 1000;   // Zeitpunkt der Positionsmessung, nicht der Anzeige
        S.prog = rel.along;
        const goal = seg.kom - +cfg.margin, tr = [];
        const p0 = KP.requiredPower(goal, seg, 0, Math.max(vS, 2), r, e);
        KP.simulate(p0, seg, 0, Math.max(vS, 2), r, e, tr);
        S.plan = { d: tr.map((x) => x[0]), t: tr.map((x) => x[1]) };
      } else {
        S.prevAlong = bd < 250 ? rel.along : null;
        // Vorschau: Leistung ab Startlinie bei aktueller Geschwindigkeit
        const v0 = Math.max(vS, seg.total / seg.kom * 0.8);
        const p = KP.requiredPower(seg.kom - +cfg.margin, seg, 0, v0, r, e);
        out.target = p * seg.secs[0].f;
        out.sub = "ab der Startlinie, bei deinem jetzigen Tempo";
        // Fliegender Start: empfohlenes Tempo an der Linie, Zeitgewinn und ab wo beschleunigen
        if (bd < 800) {
          if (!S.fly || S.fly.id !== seg.id || now - S.fly.at > 3000) {
            const vR = Math.min(16.7, seg.total / seg.kom * 1.05), vN = Math.max(vS, 2), pn = segInfo(seg, r, e).need;
            const gain = vN < vR ? KP.simulate(pn, seg, 0, vN, r, e) - KP.simulate(pn, seg, 0, vR, r, e) : 0;
            let dA = 0, v = vN; const pa = 0.9 * powerCap(12).w, k = 0.5 * KP.airDensity(e.tc, e.pr) * r.cda;
            for (let i = 0; i < 80 && v < vR; i++) { v += ((pa * r.eta) / Math.max(v, 2) - r.mass * 9.81 * r.crr - k * v * v) / r.mass * 0.5; dA += v * 0.5; }
            S.fly = { id: seg.id, at: now, vR, gain, dA, said: S.fly && S.fly.id === seg.id && S.fly.said };
          }
          const f = S.fly, kmh = Math.round(f.vR * 3.6);
          if (vS >= f.vR * 0.97) out.sub = "Tempo passt – so über die Startlinie";
          else if (f.gain >= 0.3) { out.sub = `Anlauf: mit ${kmh} km/h über die Linie spart ${f.gain.toFixed(1).replace(".", ",")} s` + (bd > f.dA + 30 ? ` · beschleunigen ab ${fmtDist(f.dA)} davor` : "");
            if (!f.said && vS > 2 && bd <= f.dA + 2.5 * vS && bd > 15) { f.said = true; say(`Jetzt beschleunigen auf ${kmh}`); } }
        }
        out.card = { badge: "Nächster KOM", when: [`in ${fmtDist(bd)}`, " · ", [vS > 2 ? `${fmt(bd / vS)} min` : "", bd > 30 ? dirTo(seg) : ""].filter(Boolean).join(" · ")], info: segInfo(seg, r, e), seg };
      }
      out.name = seg.name;
    }

    if (S.state === 1) {
      const seg = plan(S.seg, r, e), goal = seg.kom - +cfg.margin;
      const el = (now - S.t0) / 1000;
      const pr = KP.project(seg, fix.lat, fix.lon, S.prog);
      // auf dem Kurs: GPS-Projektion; sonst mit Geschwindigkeit weiterrechnen
      if (pr.off < 40 && pr.prog >= S.prog - 5) S.prog = Math.max(S.prog, pr.prog);
      else S.prog += vS;
      S.prog = Math.min(S.prog, seg.total);
      const sec = KP.sectionAt(seg, S.prog);
      const P = KP.requiredPower(goal - el, seg, S.prog, Math.max(vS, 1), r, e);
      out.target = Math.min(1999, P * sec.f);
      out.sub = `${(sec.g * 100).toFixed(1)} % Steigung · ${(vS * 3.6).toFixed(1)} km/h`;
      const rs = blePower != null && now - bleAt < 5000 ? reserve() : null;
      if (rs) { const left = rs.j - Math.max(0, out.target - rs.cp) * Math.max(0, goal - el), tight = left < 0;
        out.sub += ` · Reserve ${rs.pct} %` + (tight ? " – wird knapp" : "");
        if (tight && rs.pct < 35 && S.resSaid !== S.t0 && goal - el > 8) { S.resSaid = S.t0; say("Reserve wird knapp. Gleichmäßig bleiben"); } }
      out.delta = el - planTimeAt(S.prog);
      out.rest = seg.total - S.prog;
      if (S.spT0 !== S.t0) { S.spT0 = S.t0; S.sp = []; S.pwS = 0; S.pwN = 0; S.tr = { d: [], w: [] }; S.ghost = VR.on ? bestTrace("v:" + seg.id) || bestTrace(seg.id) : bestTrace(seg.id); }
      while (S.tr.d.length < Math.floor(el / 2) && S.tr.d.length < 900) { S.tr.d.push(Math.round(S.prog)); S.tr.w.push(blePower != null && now - bleAt < 5000 ? Math.round(blePower) : null); }
      // Geist: der eigene beste Versuch, sonst der KOM-Plan. Abstand in Metern und Sekunden (+ = du liegst vorn)
      const gh = S.ghost, gd = gh ? trD(gh, el) : KP.interp(S.plan.t, S.plan.d, el);
      out.bar = { lead: -out.delta, gm: S.prog - Math.min(seg.total, gd), gs: gh ? trT(gh, S.prog) - el : -out.delta, who: gh ? `dein Bester (${fmt(gh.t)})` : "KOM-Plan", own: !!gh };          // Zwischenzeiten nach jedem Drittel, Ø-Leistung vom Powermeter
      while (S.sp.length < 2 && S.prog >= seg.total * (S.sp.length + 1) / 3) S.sp.push(el);
      if (blePower != null && now - bleAt < 5000) { S.pwS += blePower; S.pwN++; }
      // Ansagen im Segment: Start, alle 15 s der Stand zum Plan, 200 m vor dem Ziel – damit der Blick auf der Straße bleibt
      if (S.sayT0 !== S.t0) { S.sayT0 = S.t0; S.sayAt = el; S.say200 = false; say(`Segment gestartet. Ziel ${Math.round(out.target / 10) * 10} Watt`); }
      else if (!S.say200 && out.rest <= 200 && seg.total > 400) { S.say200 = true; S.sayAt = el; say("Noch 200 Meter"); }
      else if (el - S.sayAt >= 15 && out.rest > 120) { S.sayAt = el; const d = Math.round(out.delta); say(d >= 1 ? `${d} Sekunde${d === 1 ? "" : "n"} hinter Plan` : d <= -1 ? `${-d} Sekunde${d === -1 ? "" : "n"} vor Plan` : "Im Plan"); }
      out.name = seg.name;
      out.card = { badge: "Im Segment", when: [`${fmt(el)} von ${fmt(seg.kom)}`, " ", `→ Ziel ${fmt(Math.max(el, goal + out.delta))}`], info: segInfo(seg, r, e), seg };
      out.ist = blePower != null && now - bleAt < 5000 ? blePower : KP.estimatePower(vS, accS, sec, r, e);
      out.ratio = out.target > 1 ? out.ist / out.target : null;
      const hw = KP.headwind(e.ws, e.wd, sec.b, r.windFactor);
      out.hw = hw;
      // Ziel
      const end = KP.lineRel(seg, fix.lat, fix.lon, true);
      let fin = false, tEnd = el;
      if (S.prog > seg.total - 60 && end.along >= 0 && end.cross < 35) { fin = true; tEnd = (fix.t - S.t0) / 1000 - (fix.v > 1 ? end.along / fix.v : 0); }
      if (!fin && S.prog >= seg.total && end.dist > 60) fin = true;
      if (fin) { S.state = 2; S.endAt = now; S.result = tEnd;
        const df = tEnd - seg.kom, sec = Math.abs(df) < 10 ? Math.abs(df).toFixed(1).replace(".", ",") : String(Math.round(Math.abs(df)));
        const virt = VR.on && VR.seg === seg, what = seg.course ? "Zielzeit" : "Bestzeit";
        say(df < 0 ? `Geschafft. ${sec} Sekunden unter der ${what}` : `${seg.course ? "Strecke" : "Segment"} beendet. ${sec} Sekunden über der ${what}`);
        if (virt) { VR.done = true; S.tr.d.push(Math.round(seg.total)); S.tr.w.push(null); const old = bestTrace("v:" + seg.id); saveTrace("v:" + seg.id, tEnd, S.tr);
          toast(`Auf der Rolle: ${fmt(tEnd)} – ${sec} s ${df < 0 ? "unter" : "über"} der ${what}` + (old ? (tEnd < old.t ? `, ${(old.t - tEnd).toFixed(1).replace(".", ",")} s schneller als dein bester Rollen-Versuch.` : `, ${(tEnd - old.t).toFixed(1).replace(".", ",")} s langsamer als dein bester Rollen-Versuch.`) : ".") + (seg.course ? "" : " Das zählt nicht für Strava.")); }
        const cmp = virt ? "" : addTry(seg, tEnd, S.sp, S.pwN ? Math.round(S.pwS / S.pwN) : null); if (!virt) toast(cmp);
        if (!virt) { S.tr.d.push(Math.round(seg.total)); S.tr.w.push(blePower != null && now - bleAt < 5000 ? Math.round(blePower) : null); saveTrace(seg.id, tEnd, S.tr); }
        if (curView === "ride") renderKomCan();
        if (!virt && (rec.on || rec.samples.length)) { (rec.efforts = rec.efforts || []).push({ id: seg.id, name: seg.name, t: +tEnd.toFixed(1), kom: seg.kom, cmp }); if (rec.efforts.length > 30) rec.efforts.shift(); } }
      else if (el > 2 * seg.kom + 60) { S.state = 0; S.prevAlong = null; }
    }

    if (out.ist == null && blePower != null && now - bleAt < 5000) {
      out.ist = blePower;
      if (out.target > 1) out.ratio = out.ist / out.target;
    }

    if (S.state === 2) {
      const df = S.result - S.seg.kom;
      out.name = S.seg.name;
      out.target = null;
      out.big = fmt(S.result);
      out.sub = `KOM ${fmt(S.seg.kom)} · ${df >= 0 ? "+" : "−"}${Math.abs(df).toFixed(1)} s`;
      out.status = df < 0 ? "KOM-Zeit unterboten!" : "Nicht gereicht";
      out.statusCls = df < 0 ? "ok" : "bad";
      out.card = { badge: "Gefahren", when: [fmt(S.result), " · ", `KOM ${fmt(S.seg.kom)}`], info: segInfo(S.seg, r, e), seg: S.seg };
    }
    out.next = upcoming(out.card ? out.card.seg : null, 2);
    render(out, e);
  }

  function render(o, e) {
    $("segname").textContent = o.name;
    // Ansicht je Lage: Anfahrt, im Segment, Ergebnis oder (noch) nichts anzuzeigen
    const mode = S.state === 1 && o.card ? "seg" : S.state === 2 && o.card ? "done" : o.card ? "approach" : "idle";
    $("ride").classList.remove("m-seg", "m-done", "m-approach", "m-idle"); $("ride").classList.add("m-" + mode);
    $("targetLbl").textContent = mode === "approach" ? "Start-Leistung · Watt" : mode === "done" ? "Deine Zeit" : "Soll-Leistung jetzt · Watt";
    $("target").textContent = o.big || (o.target == null ? "–" : Math.round(o.target));
    $("sub").textContent = o.sub || "";
    $("ist").textContent = o.ist == null ? "–" : Math.round(o.ist);
    $("istLbl").textContent = blePower != null && nowFn() - bleAt < 5000 ? "Ist (Powermeter)" : "Ist (geschätzt)";
    const d = $("delta");
    d.textContent = o.delta == null ? "–" : (o.delta >= 0 ? "+" : "−") + Math.abs(o.delta).toFixed(0) + " s";
    d.className = "v " + (o.delta == null ? "" : o.delta > 0.5 ? "bad" : "ok");
    $("rest").textContent = o.rest == null ? "–" : o.rest >= 1000 ? (o.rest / 1000).toFixed(2) + " km" : Math.round(o.rest) + " m";
    const pos = o.ratio == null ? 0.5 : Math.max(0, Math.min(1, (o.ratio - 0.8) / 0.4));
    $("needle").style.left = pos * 100 + "%";
    $("needle").style.opacity = o.ratio == null ? 0.25 : 1;
    const dirs = ["N", "NO", "O", "SO", "S", "SW", "W", "NW"];
    let w = e.manual || e.auto
      ? `Wind ${e.ws.toFixed(1)} m/s aus ${dirs[Math.round(e.wd / 45) % 8]}${e.manual ? " (manuell)" : ""} · ${Math.round(e.tc)} °C`
      : "Wind: keine Daten – gerechnet wird windstill";
    if (o.hw != null && Math.abs(o.hw) >= 0.3) w += o.hw > 0 ? ` · Gegenwind ${o.hw.toFixed(1)}` : ` · Rückenwind ${(-o.hw).toFixed(1)}`;
    $("wind").textContent = w;
    // Balken im Segment: Mitte = im Plan, nach rechts grün = vor dem Plan, nach links rot = dahinter (Skala ±10 s); Marke = Geist
    const bar = o.bar, sb = $("segBar"); sb.style.display = mode === "seg" && bar ? "" : "none";
    if (mode === "seg" && bar) {
      const cl = (x) => Math.max(-10, Math.min(10, x)), l = cl(bar.lead), f = $("sbFill");
      f.style.left = (l >= 0 ? 50 : 50 + l * 5) + "%"; f.style.width = Math.abs(l) * 5 + "%"; f.className = l >= 0 ? "ok" : "bad";
      const g = $("sbGhost"); g.style.display = bar.own ? "" : "none"; g.style.left = 50 + cl(bar.lead - bar.gs) * 5 + "%";
      const a = Math.abs(bar.lead), m = Math.abs(Math.round(bar.gm));
      put("sbL", a < 0.5 ? "Im Plan" : `${a.toFixed(a < 10 ? 1 : 0).replace(".", ",")} s ${bar.lead > 0 ? "vor" : "hinter"} dem Plan`);
      put("sbR", bar.own ? (m < 2 ? `Gleichauf mit ${bar.who}` : `${m} m ${bar.gm > 0 ? "vor" : "hinter"} ${bar.who}`) : (m < 2 ? "Gleichauf mit dem KOM" : `${m} m ${bar.gm > 0 ? "vor" : "hinter"} dem KOM`));
      sb.setAttribute("aria-label", $("sbL").textContent + ", " + $("sbR").textContent);
    }
    $("vrEnd").style.display = VR.on ? "" : "none";
    renderKomCard(o);
    const st = $("status");
    st.textContent = o.status || "";
    st.className = o.statusCls || "";
  }

  function renderKomCard(o) {
    const c = o.card, i = c && c.info;
    $("komCard").style.display = c ? "block" : "none";
    if (c) {
      $("komBadge").textContent = c.badge;
      $("komBadge").className = c.badge === "Im Segment" ? "live" : "";
      $("kwMain").textContent = c.when[0]; $("kwSep").textContent = c.when[2] ? c.when[1] : ""; $("kwRest").textContent = c.when[2];
      $("kLen").textContent = fmtDist(i.len);
      $("kGrade").textContent = (i.grade >= 0 ? "+" : "−") + Math.abs(i.grade * 100).toFixed(1).replace(".", ",") + " %";
      $("kKom").textContent = fmt(c.seg.kom);
      $("kNeed").textContent = Math.round(i.need);
      $("komMeta").textContent = `Ø ${i.kmh.toFixed(1).replace(".", ",")} km/h nötig` +
        (Math.abs(i.hw) >= 0.3 ? (i.hw > 0 ? ` · Gegenwind ${i.hw.toFixed(1).replace(".", ",")} m/s` : ` · Rückenwind ${(-i.hw).toFixed(1).replace(".", ",")} m/s`) : " · kaum Wind");
      const b = segBrief(c.seg), vt = `${b.verdict} (${b.pct} % deiner Leistung)`, ve = $("komVerdict");
      put("komDeep", S.state === 1 ? "" : segDeep(c.seg).lines.join(" "));
      put("komTac", S.state === 0 ? segTactic(c.seg) + (group() ? " Gerechnet mit Windschatten in der Gruppe." : "") : "");
      if (ve.textContent !== vt) { ve.textContent = vt; ve.className = b.cls; }
    }
    const box = $("komNext");
    box.innerHTML = "";
    for (const n of o.next || []) {
      const row = document.createElement("div"), a = document.createElement("span"), b = document.createElement("span");
      a.textContent = (c ? "Danach: " : "") + n.s.name; b.textContent = `${fmtDist(n.d)} · KOM ${fmt(n.s.kom)}`;
      row.append(a, b); box.append(row);
    }
  }

  // ---------- GPS, Wachbleiben, Bluetooth ----------
  let watchId = null, lock = null;
  function startGps() {
    if (watchId != null || !navigator.geolocation || indoor) return;
    watchId = navigator.geolocation.watchPosition(
      (p) => onFix(p.coords.latitude, p.coords.longitude, p.coords.speed, p.coords.accuracy, Date.now(), p.coords.altitude),
      (err) => { $("status").textContent = err.code === 1 ? (window.__native ? "Standort-Zugriff erlauben (Einstellungen → KOM Pacer → Standort)" : "Standort-Zugriff erlauben (Einstellungen → Safari)") : "Kein GPS-Signal"; },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 });
  }
  // Akku: Der Bildschirm bleibt nur an, solange es einen Grund gibt – Aufzeichnung, Navigation, Training,
  // Probefahrt oder Bewegung in den letzten 3 Minuten. Sonst darf das Handy von selbst abdunkeln.
  const awake = [() => rec.on, () => !!simTimer, () => Date.now() - movedAt < 180000];
  let movedAt = Date.now(), locking = false;
  const wantAwake = () => awake.some((f) => { try { return f(); } catch (e) { return false; } });
  async function keepAwake() {
    if (!navigator.wakeLock || lock || locking || document.visibilityState !== "visible" || !wantAwake()) return;
    locking = true;
    try { lock = await navigator.wakeLock.request("screen"); lock.addEventListener("release", () => (lock = null)); } catch (e) {}
    locking = false;
  }
  function powerStep() {
    if (vS > 1) movedAt = Date.now();
    if (wantAwake()) keepAwake();
    else if (lock) { const l = lock; lock = null; l.release().catch(() => {}); }
  }
  // Im Hintergrund ohne Aufzeichnung braucht es kein GPS
  function stopGps() { if (watchId != null) { navigator.geolocation.clearWatch(watchId); watchId = null; } }
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") { movedAt = Date.now(); startGps(); keepAwake(); }
    else if (!rec.on && !awake.slice(3).some((f) => f())) stopGps();
  });

  // Sensoren über Bluetooth LE: Powermeter (Leistung + Trittfrequenz) und Pulsgurt.
  // 3-Sekunden-Mittel für die Leistung, automatische Neuverbindung.
  let bleBuf = [], cad = null, cadAt = 0, lastCrank = null, hr = null, hrAt = 0;
  let hadPm = store.get("kp_had_pm", false);
  // Erste Schritte: drei Punkte oben im Menü, bis alles erledigt oder ausgeblendet ist
  function renderGuide() {
    const box = $("guide"), steps = [
      ["Powermeter koppeln", "Ohne Leistungswert schätzt die App nur.", hadPm, "secSens"],
      ["Strava verbinden", "Dann kommen KOMs, Bestwerte und Fahrten von selbst.", !!(window.__strava && window.__strava.connected()), "secStrava"],
      ["FTP und Gewicht prüfen", "Danach richten sich Plan und Machbarkeit.", localStorage.getItem("kp_cfg") != null, "secRider"]];
    const open = steps.filter((x) => !x[2]).length;
    if (!open || store.get("kp_guide_off", false)) { box.style.display = "none"; return; }
    box.style.display = ""; box.textContent = "";
    const h = document.createElement("div"); h.className = "gh"; const t = document.createElement("b"); t.textContent = `Erste Schritte · noch ${open}`; const x = document.createElement("button"); x.textContent = "Ausblenden"; x.onclick = () => { store.set("kp_guide_off", true); renderGuide(); }; h.append(t, x); box.append(h);
    for (const [name, why, done, sec] of steps) { const r = document.createElement("button"); r.className = "gs" + (done ? " done" : ""); const a = document.createElement("span"); a.textContent = name; const b = document.createElement("small"); b.textContent = done ? "Erledigt" : why; r.append(a, b);
      r.onclick = () => { const d = $(sec); d.open = true; d.scrollIntoView({ behavior: "smooth", block: "start" }); }; box.append(r); }
  }
  function onPower(ev) {
    const dv = ev.target.value, now = Date.now(), flags = dv.getUint16(0, true);
    bleBuf.push([now, dv.getInt16(2, true)]);
    if (!hadPm) { hadPm = true; store.set("kp_had_pm", true); }
    bleBuf = bleBuf.filter((x) => now - x[0] <= 3000);
    blePower = bleBuf.reduce((a, x) => a + x[1], 0) / bleBuf.length;
    bleAt = nowFn();
    // Kurbelumdrehungen (falls gesendet) -> Trittfrequenz
    let o = 4;
    if (flags & 0x01) o += 1;
    if (flags & 0x04) o += 2;
    if (flags & 0x10) o += 6;
    if (flags & 0x20 && dv.byteLength >= o + 4) {
      const revs = dv.getUint16(o, true), tm = dv.getUint16(o + 2, true);
      if (lastCrank && tm !== lastCrank.tm) {
        const dr = (revs - lastCrank.revs + 65536) % 65536, dtm = ((tm - lastCrank.tm + 65536) % 65536) / 1024;
        if (dtm > 0 && dr < 20) { cad = (dr / dtm) * 60; cadAt = now; }
      }
      if (!lastCrank || tm !== lastCrank.tm) lastCrank = { revs, tm };
    }
  }
  function onHr(ev) {
    const dv = ev.target.value;
    hr = dv.getUint8(0) & 1 ? dv.getUint16(1, true) : dv.getUint8(1);
    hrAt = Date.now();
  }
  async function bleConnect(service, characteristic, handler, hintId, label) {
    const hint = $(hintId);
    try {
      const dev = await navigator.bluetooth.requestDevice({ filters: [{ services: [service] }] });
      const attach = async () => {
        const ch = await (await (await dev.gatt.connect()).getPrimaryService(service)).getCharacteristic(characteristic);
        await ch.startNotifications();
        ch.addEventListener("characteristicvaluechanged", handler);
        hint.textContent = "Verbunden: " + (dev.name || label);
      };
      dev.addEventListener("gattserverdisconnected", async () => {
        hint.textContent = label + " getrennt – verbinde neu …";
        for (let i = 0; i < 40; i++) {
          try { await attach(); return; } catch (e) { await new Promise((r) => setTimeout(r, 3000)); }
        }
        hint.textContent = label + " getrennt.";
      });
      await attach();
    } catch (e) { hint.textContent = bleWhy(e); }
  }
  // Fehlermeldungen von Bluefy und iOS sind oft nur eine Zahl – in etwas Brauchbares übersetzen
  function bleWhy(e) {
    const m = String((e && e.message) || e || "");
    if (e && e.name === "NotFoundError" || /cancel|abgebrochen/i.test(m)) return "Abgebrochen – kein Gerät gewählt.";
    if (/^\d+$/.test(m.trim()) || /not enabled|not available|unavailable|powered off|unauthorized|permission|denied/i.test(m))
      return "Bluetooth ist für diese App nicht verfügbar. Prüfe am iPhone: Einstellungen → Bluetooth ist an, und unter Einstellungen → Datenschutz & Sicherheit → Bluetooth ist " + (window.__native ? "KOM Pacer" : "Bluefy") + " erlaubt. Danach die App ganz schließen und neu öffnen." + (m ? " (Meldung: " + m + ")" : "");
    return "Verbindung nicht möglich: " + m;
  }
  const connectBle = () => bleConnect("cycling_power", "cycling_power_measurement", onPower, "bleHint", "Powermeter");
  const connectHr = () => bleConnect("heart_rate", "heart_rate_measurement", onHr, "hrHint", "Pulsgurt");

  // ---------- Aufzeichnung ----------
  // Sample: [Unix-s, lat, lon, Höhe, Distanz m, m/s, Watt, Puls, Trittfrequenz]
  let rec = store.get("kp_rec", null) || { on: false, start: 0, samples: [], dist: 0, mov: 0, elev: 0, pSum: 0, pN: 0 };
  // Lädt das iPhone die Seite mitten in der Fahrt neu, läuft die Aufzeichnung weiter (bis 30 min Lücke)
  const recLastT = rec.samples.length ? rec.samples[rec.samples.length - 1][0] * 1000 : rec.start;
  const resumed = !!rec.on && Date.now() - recLastT < 30 * 60000;
  rec.on = resumed;
  const saveRec = () => { if (!store.set("kp_rec", rec) && !saveRec.warned) { saveRec.warned = true; toast("Speicher voll – bitte Fahrt speichern oder exportieren."); } };
  const flush = () => { if (restore.done || window.__kpNoFlush) return; if (rec.samples.length) saveRec(); if (segSave) saveSegs(); };
  window.addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flush(); });
  let recLast = null, altS = null, altRef = null, recTicks = 0;
  const live = (val, at, now) => (val != null && now - at < 5000 ? val : null);
  function recStep(now, fresh) {
    if (indoor) {
      if (!rec.on) { recStep.at = 0; return; }
      // echte vergangene Zeit zählen: liegt die App im Hintergrund, kommt der Takt seltener als einmal je Sekunde
      const gap = recStep.at ? (Date.now() - recStep.at) / 1000 : 1, dt = gap < 1.5 ? 1 : Math.min(10, Math.round(gap)); recStep.at = Date.now();
      if (vS > 0.8) {
        rec.mov += dt; rec.dist += vS * dt; rec.indoor = true;
        const rn = Date.now(), p = live(blePower, bleAt, nowFn()), c = live(cad, cadAt, rn), h = live(hr, hrAt, rn);
        if (p != null) { rec.pSum += p * dt; rec.pN += dt; }
        rec.samples.push([Math.round(now / 1000), null, null, null, +rec.dist.toFixed(1), +vS.toFixed(2), p == null ? null : Math.round(p), h, c == null ? null : Math.round(c)]);
      }
      if (++recTicks % 15 === 0) saveRec();
      return;
    }
    if (!rec.on || !fresh) { recLast = null; return; }
    const moving = vS > 0.8;
    if (moving) {
      rec.mov += 1;
      if (recLast) rec.dist += Math.min(40, KP.haversine(recLast.lat, recLast.lon, fix.lat, fix.lon));
      recLast = { lat: fix.lat, lon: fix.lon };
      if (fix.alt != null) {
        altS = altS == null ? fix.alt : 0.9 * altS + 0.1 * fix.alt;
        if (altRef == null) altRef = altS;
        if (altS - altRef > 2) { rec.elev += altS - altRef; altRef = altS; } else if (altRef - altS > 2) altRef = altS;
      }
      const rn = Date.now(), p = live(blePower, bleAt, nowFn());
      if (p != null) { rec.pSum += p; rec.pN += 1; }
      const c = live(cad, cadAt, rn), h = live(hr, hrAt, rn);
      rec.samples.push([Math.round(now / 1000), +fix.lat.toFixed(6), +fix.lon.toFixed(6), fix.alt == null ? null : +fix.alt.toFixed(1),
        +rec.dist.toFixed(1), +vS.toFixed(2), p == null ? null : Math.round(p), h, c == null ? null : Math.round(c)]);
    }
    if (++recTicks % 15 === 0) saveRec();
  }
  function recToggle() {
    if (!rec.on && !rec.samples.length) rec.start = Date.now();
    rec.on = !rec.on;
    if (rec.on) { A.at = 0; A.pause = 0; }      // neue Fahrt: sofort KOMs in der Nähe aus Strava holen
    if (rec.on) delete rec.pauseAt; else rec.pauseAt = Date.now();       // für das automatische Hochladen nach einer langen Pause
    if (!rec.on && rec.samples.length > 30) toast(window.__strava && window.__strava.connected() && window.__strava.auto() ? "Fahrt pausiert – ohne Weiterfahren geht sie in 30 Minuten von selbst zu Strava. Tippen für die Zusammenfassung." : "Fahrt pausiert – hier tippen für die Zusammenfassung.", () => { $("toast").style.display = "none"; show("setup"); $("secRide").open = true; $("secRide").scrollIntoView({ block: "start" }); });
    store.set("kp_rec", rec);
    startGps(); keepAwake();
    renderRecButtons();
  }
  function renderRecButtons() {
    const b = $("recBtn"), has = rec.samples.length > 0;
    b.textContent = rec.on ? "Pause" : has ? "Weiter" : "Start";
    b.className = rec.on ? "stop" : "go";
    $("saveBtn").style.display = !rec.on && has ? "" : "none";
    $("discard").style.display = $("export").style.display = has ? "" : "none";
    $("recInfo").textContent = has
      ? `Aufgezeichnet: ${(rec.dist / 1000).toFixed(2)} km, ${hms(rec.mov)} Fahrzeit, ${rec.samples.length} Messpunkte.`
      : "Keine gespeicherte Fahrt.";
    if (curView === "setup") renderSummary();
  }
  // Zusammenfassung der Fahrt aus den Messpunkten: [Zeit, Breite, Länge, Höhe, Strecke, Tempo, Watt, Puls, Kadenz]
  function rideSummary() {
    if (!rec.samples.length) return null;
    let vMax = 0, pMax = 0, hSum = 0, hN = 0, hMax = 0, cSum = 0, cN = 0;
    for (const x of rec.samples) { if (x[5] > vMax) vMax = x[5]; if (x[6] > pMax) pMax = x[6]; if (x[7]) { hSum += x[7]; hN++; if (x[7] > hMax) hMax = x[7]; } if (x[8]) { cSum += x[8]; cN++; } }
    const avgP = rec.pN ? rec.pSum / rec.pN : null;
    return { km: rec.dist / 1000, mov: rec.mov, avg: rec.mov > 5 ? rec.dist / rec.mov * 3.6 : null, vMax: vMax * 3.6, avgP, pMax: pMax || null, kj: avgP ? avgP * rec.mov / 1000 : null,
      avgH: hN ? hSum / hN : null, hMax: hMax || null, avgC: cN ? cSum / cN : null, elev: rec.indoor ? null : rec.elev, efforts: (rec.efforts || []).slice() };
  }
  function renderSummary() {
    const box = $("recSum"), m = rideSummary(); box.textContent = "";
    if (!m) { box.style.display = "none"; return; }
    box.style.display = "";
    const n = (v, d) => (v == null ? "–" : v.toFixed(d || 0).replace(".", ",")), g = document.createElement("div"); g.className = "sg";
    for (const [v, l] of [[n(m.km, 2) + " km", "Strecke"], [hms(m.mov), "Fahrzeit"], [n(m.avg, 1), "Ø km/h"], [n(m.vMax, 1), "Max km/h"], [n(m.avgP), "Ø Watt"], [n(m.pMax), "Max Watt"], [n(m.avgH), "Ø Puls"], [n(m.hMax), "Max Puls"], [n(m.avgC), "Ø Kadenz"], [n(m.kj), "Arbeit kJ"], [m.elev == null ? "–" : n(m.elev), "Höhenmeter"]]) {
      if (v === "–") continue; const d = document.createElement("div"), b = document.createElement("b"), sp = document.createElement("span"); b.textContent = v; sp.textContent = l; d.append(b, sp); g.append(d); }
    box.append(g);
    if (m.efforts.length) { const h = document.createElement("h3"); h.className = "sub"; h.textContent = "Segmente dieser Fahrt"; box.append(h);
      for (const e of m.efforts) { const r = document.createElement("div"), a = document.createElement("span"), b = document.createElement("b"), df = e.t - e.kom; r.className = "eff";
        a.textContent = e.name; b.textContent = `${fmt(e.t)} · ${df < 0 ? "−" : "+"}${Math.abs(df).toFixed(1).replace(".", ",")} s`; b.className = df < 0 ? "ok" : ""; r.append(a, b); box.append(r);
        if (e.cmp) { const c = document.createElement("p"); c.className = "effCmp"; c.textContent = e.cmp; box.append(c); } } }
  }
  const hms = (s) => Math.floor(s / 3600) + ":" + String(Math.floor(s / 60) % 60).padStart(2, "0") + ":" + String(Math.floor(s) % 60).padStart(2, "0");
  function tcx() {
    const iso = (t) => new Date(t * 1000).toISOString().replace(/\.\d+Z$/, "Z"), s0 = rec.samples[0];
    let x = '<?xml version="1.0" encoding="UTF-8"?>\n<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2" ' +
      'xmlns:ns3="http://www.garmin.com/xmlschemas/ActivityExtension/v2">\n<Activities><Activity Sport="Biking"><Id>' + iso(s0[0]) + "</Id>\n" +
      `<Lap StartTime="${iso(s0[0])}"><TotalTimeSeconds>${Math.round(rec.mov)}</TotalTimeSeconds><DistanceMeters>${rec.dist.toFixed(1)}</DistanceMeters>` +
      "<Intensity>Active</Intensity><TriggerMethod>Manual</TriggerMethod><Track>\n";
    for (const p of rec.samples) {
      x += `<Trackpoint><Time>${iso(p[0])}</Time>` + (p[1] == null ? "" : `<Position><LatitudeDegrees>${p[1]}</LatitudeDegrees><LongitudeDegrees>${p[2]}</LongitudeDegrees></Position>`) +
        (p[3] == null ? "" : `<AltitudeMeters>${p[3]}</AltitudeMeters>`) + `<DistanceMeters>${p[4]}</DistanceMeters>` +
        (p[7] == null ? "" : `<HeartRateBpm><Value>${p[7]}</Value></HeartRateBpm>`) + (p[8] == null ? "" : `<Cadence>${p[8]}</Cadence>`) +
        `<Extensions><ns3:TPX><ns3:Speed>${p[5]}</ns3:Speed>` + (p[6] == null ? "" : `<ns3:Watts>${p[6]}</ns3:Watts>`) + "</ns3:TPX></Extensions></Trackpoint>\n";
    }
    return x + "</Track></Lap></Activity></Activities></TrainingCenterDatabase>\n";
  }
  async function exportRide() {
    if (!rec.samples.length) { $("recInfo").textContent = "Keine Aufzeichnung vorhanden."; return; }
    store.set("kp_rec", rec); makeReport();
    const name = "fahrt-" + new Date(rec.samples[0][0] * 1000).toISOString().slice(0, 16).replace(/[:T]/g, "-") + ".tcx";
    const file = new File([tcx()], name, { type: "application/vnd.garmin.tcx+xml" });
    try {
      if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file] }); return; }
    } catch (e) { if (e && e.name === "AbortError") return; }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(file); a.download = name;
    document.body.append(a); a.click(); a.remove();
  }
  // Datensicherung: Einstellungen, Plan, Segmente und Bestwerte als Datei – ohne Strava-Schlüssel und ohne laufende Aufzeichnung
  const NOSAVE = ["kp_strava", "kp_token", "kp_rec", "kp_err", "kp_run", "kp_adv"];
  function backupData() {
    flush(); const data = {};
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (/^kp_/.test(k) && !NOSAVE.includes(k)) data[k] = localStorage.getItem(k); }
    return { app: "kom-pacer", v: 1, at: new Date().toISOString(), data };
  }
  async function backup() {
    const name = "kom-pacer-sicherung-" + new Date().toISOString().slice(0, 10) + ".json", file = new File([JSON.stringify(backupData())], name, { type: "application/json" });
    try { if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file] }); return; } } catch (e) { if (e && e.name === "AbortError") return; }
    const a = document.createElement("a"); a.href = URL.createObjectURL(file); a.download = name; document.body.append(a); a.click(); a.remove();
  }
  function restore(text) {
    let o; try { o = JSON.parse(text); } catch (e) { o = null; }
    if (!o || o.app !== "kom-pacer" || !o.data || typeof o.data !== "object") return "Das ist keine Sicherung von KOM Pacer.";
    const keys = Object.keys(o.data).filter((k) => /^kp_/.test(k) && !NOSAVE.includes(k) && typeof o.data[k] === "string");
    if (!keys.length) return "Die Sicherung ist leer.";
    for (const k of keys) { try { JSON.parse(o.data[k]); } catch (e) { return "Die Sicherung ist beschädigt."; } }
    for (const k of keys) localStorage.setItem(k, o.data[k]);
    restore.done = true;                    // danach nichts mehr zurückschreiben, sonst überschreibt der alte Stand die Sicherung
    return "";
  }
  $("backupBtn").onclick = backup;
  $("restoreBtn").onclick = () => $("restoreFile").click();
  $("restoreFile").onchange = async () => {
    const f = $("restoreFile").files[0]; if (!f) return;
    const err = restore(await f.text()); $("restoreFile").value = "";
    if (err) { $("backupInfo").textContent = err; $("backupInfo").className = "hint bad"; return; }
    location.reload();
  };
  // ---------- Fahrt-Bericht: bleibt nach dem Hochladen erhalten (die letzten 30) ----------
  let reps = store.get("kp_reps", []);
  const PR_AT = [[0, "5-Sekunden"], [6, "1-Minuten"], [8, "2-Minuten"], [10, "5-Minuten"], [14, "20-Minuten"]];
  function makeReport() {
    const X = rec.samples, n = X.length; if (n < 120) return null;
    const w = X.map((x) => x[6] || 0), has = rec.pN > 0, ftp = +cfg.ftp || 250, b = has ? bestPowers(X.map((x, i) => i), w) : [];
    let q = 0, s4 = 0, n4 = 0, hs = 0, hn = 0, hMax = 0; const win = [], z = [0, 0, 0, 0, 0, 0], ZB = [0.56, 0.76, 0.91, 1.06, 1.21, 99];
    for (const x of X) { const v = x[6] || 0; win.push(v); q += v; if (win.length > 30) q -= win.shift(); if (win.length === 30) { s4 += Math.pow(q / 30, 4); n4++; } if (x[7]) { hs += x[7]; hn++; if (x[7] > hMax) hMax = x[7]; } if (has) z[ZB.findIndex((t) => v / ftp < t)]++; }
    const dec = (k) => { const o = [], st = n / 90; for (let i = 0; i < 90; i++) { let a = 0, c = 0; for (let j = Math.floor(i * st); j < Math.max(Math.floor(i * st) + 1, Math.floor((i + 1) * st)) && j < n; j++) { if (X[j][k]) { a += X[j][k]; c++; } } o.push(c ? Math.round(a / c) : 0); } return o; };
    const avgP = has ? Math.round(rec.pSum / rec.pN) : null, np = has && n4 ? Math.round(Math.pow(s4 / n4, 0.25)) : null, prs = [];
    // Bestwerte: nur mit Powermeter und wenn es schon Vergleichsfahrten gibt
    const old = powerCurve(); let raw = PC_DUR.map(() => 0); for (const id in pc.acts) (pc.acts[id].b || []).forEach((v, i) => { if (v > raw[i]) raw[i] = v; });
    if (has && old.n >= 3) for (const [i, name] of PR_AT) if (b[i] > raw[i] && raw[i] > 0) prs.push(`Neue beste ${name}-Leistung: ${b[i]} W (bisher ${raw[i]} W)`);
    if (has) { pc.acts["r" + X[0][0]] = { t: Date.now(), b }; store.set("kp_pc", pc); }
    const iF = np ? np / ftp : null, over = Math.round((z[3] + z[4] + z[5]) / 60), ef = rec.efforts || [];
    let fz = iF == null ? "Fahrt ohne Leistungsmessung." : iF < 0.6 ? "Lockere Fahrt zur Erholung." : iF < 0.75 ? "Ruhige Grundlagenfahrt." : iF < 0.88 ? "Zügige Ausdauerfahrt." : iF < 1 ? "Harte Einheit nahe der Schwelle." : "Sehr harte Einheit.";
    if (over >= 2) fz += ` ${over} Minuten an oder über der Schwelle.`;
    if (ef.length) { const bst = ef.reduce((a, c) => (c.t - c.kom < a.t - a.kom ? c : a)), d = bst.t - bst.kom; fz += ` ${ef.length} KOM-Versuch${ef.length === 1 ? "" : "e"}, am nächsten dran: ${bst.name} (${d < 0 ? "−" : "+"}${Math.abs(d).toFixed(1).replace(".", ",")} s).`; }
    if (prs.length) fz += ` ${prs.length === 1 ? "Ein neuer Bestwert" : prs.length + " neue Bestwerte"}.`;
    const r = { at: X[0][0] * 1000, title: rec.title || (rec.indoor ? "Rolle" : "Fahrt"), indoor: !!rec.indoor, km: +(rec.dist / 1000).toFixed(1), mov: Math.round(rec.mov), avg: rec.mov > 5 ? +(rec.dist / rec.mov * 3.6).toFixed(1) : null, avgP, np, kj: avgP ? Math.round(avgP * rec.mov / 1000) : null,
      avgH: hn ? Math.round(hs / hn) : null, hMax: hMax || null, elev: rec.indoor ? null : Math.round(rec.elev), z: has ? z : null, pw: has ? dec(6) : null, hr: hn ? dec(7) : null, b: has ? PR_AT.map(([i]) => b[i]) : null, efforts: ef.slice(0, 10), prs, fz };
    reps = reps.filter((x) => x.at !== r.at); reps.unshift(r); reps = reps.slice(0, 30); store.set("kp_reps", reps);
    if (window.__train && window.__train.renderReports) window.__train.renderReports();
    return r;
  }
  function finishRide() { const r = makeReport(); discardRide(); if (r && r.prs.length) toast(r.prs[0] + "."); return r; }
  // Vergleich zweier Versuche: bester gegen den neuesten anderen; Tempo über die Strecke und die Stelle mit dem größten Zeitverlust
  function tryCompare(id) {
    const a = traces[id]; if (!a || a.length < 2) return null;
    const best = bestTrace(id), other = a.filter((x) => x !== best).pop(), tot = Math.min(best.d[best.d.length - 1], other.d[other.d.length - 1]), N = 21, x = [], o = { n: N, x, best: { day: best.day, t: best.t, v: [] }, other: { day: other.day, t: other.t, v: [] }, loss: null };
    let pb = 0, po = 0, worst = 0;
    for (let k = 0; k < N; k++) { const d = tot * k / (N - 1), tb = trT(best, d), to = trT(other, d); x.push(Math.round(d));
      if (k) { const L = tot / (N - 1); o.best.v.push(+(L / Math.max(0.2, tb - pb) * 3.6).toFixed(1)); o.other.v.push(+(L / Math.max(0.2, to - po) * 3.6).toFixed(1)); const df = (to - po) - (tb - pb); if (df > worst) { worst = df; o.loss = { from: x[k - 1], to: x[k], s: +df.toFixed(1) }; } }
      pb = tb; po = to; }
    o.best.v.unshift(o.best.v[0]); o.other.v.unshift(o.other.v[0]);
    return o;
  }
  function discardRide() {
    rec = { on: false, start: 0, samples: [], dist: 0, mov: 0, elev: 0, pSum: 0, pN: 0 };
    altS = altRef = recLast = null;
    store.set("kp_rec", rec);
    renderRecButtons();
  }

  // ---------- Fahrradcomputer-Anzeige ----------
  // ---------- Eigene Datenseite: zweite Seite im Daten-Reiter mit sechs frei wählbaren Werten (Tipp auf das Tempo wechselt) ----------
  const PGF = { pow: "Watt", pow3: "Watt · 3 s", hr: "Puls", cad: "Trittfrequenz", dist: "Distanz km", time: "Fahrzeit", avg: "Ø km/h", avgp: "Ø Watt", np: "NP Watt", kj: "Arbeit kJ", elev: "Höhenmeter", avgh: "Ø Puls", res: "Reserve %", wkg: "Watt je kg", clock: "Uhrzeit", none: "leer" };
  let pg2 = store.get("kp_pg2", ["pow3", "hr", "cad", "np", "res", "time"]), dPage = store.get("kp_pg", 1);
  if (!Array.isArray(pg2) || pg2.length !== 6) pg2 = ["pow3", "hr", "cad", "np", "res", "time"];
  function setPage(n) {
    dPage = n === 2 ? 2 : 1; store.set("kp_pg", dPage); $("dash").classList.toggle("p2", dPage === 2);
    $("pgDots").children[0].className = dPage === 1 ? "on" : ""; $("pgDots").children[1].className = dPage === 2 ? "on" : "";
    $("spdBox").setAttribute("aria-label", `Datenseite ${dPage} von 2 – tippen zum Wechseln`);
    const g = $("page2"); g.textContent = "";
    pg2.forEach((k, i) => { const c = document.createElement("div"); c.className = "card" + (k === "none" ? " empty" : ""); const v = document.createElement("div"); v.className = "v"; v.id = "p2v" + i; v.textContent = "–"; const l = document.createElement("div"); l.className = "lbl"; l.textContent = k === "none" ? "" : PGF[k] || ""; c.append(v, l); g.append(c); });
  }
  function fieldVal(k, p, h, c) {
    const n = pwHist.length;
    switch (k) {
      case "pow": return p == null ? "–" : String(Math.round(p));
      case "pow3": return p == null || !n ? "–" : String(Math.round(pwHist.slice(-3).reduce((a, b) => a + b, 0) / Math.min(3, n)));
      case "hr": return h == null ? "–" : String(Math.round(h));
      case "cad": return c == null ? "–" : String(Math.round(c));
      case "dist": return (rec.dist / 1000).toFixed(2);
      case "time": return hms(rec.mov);
      case "avg": return rec.mov > 5 ? ((rec.dist / rec.mov) * 3.6).toFixed(1) : "–";
      case "avgp": return rec.pN ? String(Math.round(rec.pSum / rec.pN)) : "–";
      case "np": return $("dNp").textContent; case "kj": return $("dKj").textContent; case "avgh": return $("dAvgH").textContent;
      case "elev": return String(Math.round(rec.elev));
      case "res": { const r = p != null ? reserve() : null; return r ? String(r.pct) : "–"; }
      case "wkg": return p == null || !+cfg.weight ? "–" : (p / +cfg.weight).toFixed(1).replace(".", ",");
      case "clock": return $("clock").textContent;
      default: return "";
    }
  }
  function renderDash(now, fresh) {
    const rn = Date.now(), d = new Date();
    put("clock", String(String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0")));
    const p = live(blePower, bleAt, nowFn()), h = live(hr, hrAt, rn), c = live(cad, cadAt, rn);
    $("sPow").className = p != null ? "on" : ""; $("sHr").className = h != null ? "on" : ""; $("sGps").className = fresh ? "on" : "";
    if (indoor) put("status", String("Rollentrainer – Tempo aus der Leistung"));
    put("gpsq", String(fresh ? "GPS ±" + Math.round(fix.acc || 0) + " m" : "GPS"));
    put("tripLbl", String(rec.on ? "Fahrt · Aufzeichnung läuft" : rec.samples.length ? "Fahrt · pausiert" : "Fahrt"));
    put("spd", String((vS * 3.6).toFixed(1)));
    put("dPow", String(p == null ? "–" : Math.round(p)));
    put("dHr", String(h == null ? "–" : h));
    const zp = zone(p, +cfg.ftp, PZ), zh = zone(h, +cfg.hrmax, HZ);
    put("dPowLbl", zp ? zp.name : "Leistung"); $("dPowLbl").dataset.z = zp ? zp.i : "";
    const rs = blePower != null && now - bleAt < 5000 ? reserve() : null, rb = $("resBar");       // Kraftreserve als schmaler Balken unter der Leistung
    rb.style.display = rs ? "" : "none";
    if (rs) { rb.firstChild.style.width = rs.pct + "%"; rb.dataset.l = rs.pct < 25 ? "bad" : rs.pct < 50 ? "warn" : "ok"; rb.setAttribute("aria-label", `Kraftreserve ${rs.pct} Prozent`); put("resTxt", `Reserve ${rs.pct} %`); }
    $("resTxt").style.display = rs ? "" : "none";
    put("dHrLbl", zh ? `${zh.name} · ${Math.round(h / +cfg.hrmax * 100)} %` : "Puls"); $("dHrLbl").dataset.z = zh ? zh.i : "";
    put("dCad", String(c == null ? "–" : Math.round(c)));
    put("dDist", String((rec.dist / 1000).toFixed(2)));
    put("dTime", String(hms(rec.mov)));
    put("dAvg", String(rec.mov > 5 ? ((rec.dist / rec.mov) * 3.6).toFixed(1) : "–"));
    put("dAvgP", String(rec.pN ? Math.round(rec.pSum / rec.pN) : "–"));
    put("dElev", String(Math.round(rec.elev)));
    // Zweite Zeile: gewichtete Leistung (NP), Arbeit und Ø Puls – alle 10 s neu gerechnet, das schont den Akku
    if (rec.samples.length !== renderDash.n && (rec.samples.length % 10 === 0 || renderDash.n == null || rec.samples.length < renderDash.n)) {
      renderDash.n = rec.samples.length;
      let q = 0, s4 = 0, n4 = 0, hs = 0, hn = 0; const win = [];
      for (const x of rec.samples) { const w = x[6] || 0; win.push(w); q += w; if (win.length > 30) q -= win.shift(); if (win.length === 30) { s4 += Math.pow(q / 30, 4); n4++; } if (x[7]) { hs += x[7]; hn++; } }
      put("dNp", rec.pN && n4 ? String(Math.round(Math.pow(s4 / n4, 0.25))) : "–");
      put("dKj", rec.pN ? String(Math.round(rec.pSum / rec.pN * rec.mov / 1000)) : "–");
      put("dAvgH", hn ? String(Math.round(hs / hn)) : "–");
    }
    if (dPage === 2) pg2.forEach((k, i) => put("p2v" + i, fieldVal(k, p, h, c)));
    // Leistungsverlauf der letzten 5 Minuten: alle 5 s neu gezeichnet
    const sp = $("pwSpark"); sp.style.display = pwHist.length >= 10 ? "" : "none";
    if (pwHist.length >= 10 && (renderDash.sp || 0) + 5000 <= Date.now()) {
      renderDash.sp = Date.now();
      const n = pwHist.length, top = Math.max(+cfg.ftp * 1.3, ...pwHist), pts = []; for (let i = 0; i < n; i += Math.max(1, Math.floor(n / 100))) { let a = 0, c = 0; for (let j = i; j < Math.min(n, i + 5); j++) { a += pwHist[j]; c++; } pts.push(`${(100 - (n - 1 - i) / 299 * 100).toFixed(1)},${(23 - a / c / top * 21).toFixed(1)}`); }
      $("pwLine").setAttribute("points", pts.join(" ")); $("pwFtp").setAttribute("y1", 23 - +cfg.ftp / top * 21); $("pwFtp").setAttribute("y2", 23 - +cfg.ftp / top * 21);
      sp.setAttribute("aria-label", `Leistungsverlauf der letzten ${Math.round(n / 60) || 1} Minuten, zuletzt ${pwHist[n - 1]} Watt`);
    }
    let k = "";
    if (segs.length && S.seg && fresh) {
      if (S.state === 1) k = "Im Segment: " + S.seg.name;
      else if (S.toStart != null) k = `KOM-Start in ${S.toStart >= 1000 ? (S.toStart / 1000).toFixed(1) + " km" : Math.round(S.toStart) + " m"} · ${S.seg.name}`;
    } else if (!segs.length) k = autoStatus() || "Kein KOM-Segment geladen (Menü)";
    put("komStrip", String(k || "KOM-Übersicht"));
    // Karte: Hinweis auf den nächsten KOM, sobald er näher als 1,5 km ist
    const mk = $("mapKom"), near = segs.length && S.seg && fresh && (S.state === 1 || (S.toStart != null && S.toStart <= 1500));
    mk.style.display = near ? "" : "none";
    if (near) { put("mapKomA", S.state === 1 ? "Im Segment" : `KOM in ${fmtDist(S.toStart)}`); put("mapKomB", `${S.seg.name} · ${Math.round(segInfo(S.seg, rider(), env()).need)} W nötig`); mk.className = "card" + (S.state === 1 ? " live" : ""); }
    $("komChip").className = "card" + (S.state === 1 && fresh ? " live" : "");
  }

  // Automatisch zum KOM-Bildschirm wechseln, wenn ein Segment beginnt – und danach zurück
  let autoSw = false, curView = "dash";
  const hooks = [];
  function autoView() {
    const near = S.state === 1 || (S.state === 0 && S.toStart != null && S.toStart < 200 && fix && nowFn() - fix.t < 6000 && vS > 2);
    if (near && (curView === "dash" || curView === "map-view")) { autoSw = curView; show("ride"); }
    else if (!near && S.state === 0 && autoSw && curView === "ride") { const back = autoSw; autoSw = false; show(back); }
  }

  // ---------- Probefahrt (Simulation) ----------
  let simTimer = null;
  function startSim() {
    if (!segs.length) { $("msg").className = "bad"; $("msg").textContent = "Erst ein Segment laden."; return; }
    const r = rider(), e = env(), seg = plan(segs[0], r, e);
    const b0 = seg.secs[0].b * Math.PI / 180, m2lat = 1 / 111320, m2lon = 1 / (111320 * seg.cosLat);
    let simT = Date.now(), pos = -120, v = seg.total / seg.kom, target = 250;
    nowFn = () => simT;
    S.state = 0; S.seg = null; S.prevAlong = null; fix = null; vPrev = null;
    autoSw = "dash"; show("ride");
    clearInterval(timer); clearInterval(simTimer);
    simTimer = setInterval(() => {
      // 1 simulierte Sekunde: Fahrer tritt die angezeigte Soll-Leistung
      for (let i = 0; i < 10; i++) {
        const sec = KP.sectionAt(seg, Math.max(0, pos));
        const k = 0.5 * KP.airDensity(e.tc, e.pr) * r.cda, va = v + KP.headwind(e.ws, e.wd, sec.b, r.windFactor);
        const F = (target * r.eta) / Math.max(v, 1.5) - r.mass * 9.81 * ((pos < 0 ? 0 : sec.s) + r.crr) - k * va * Math.abs(va);
        v = Math.max(0.5, v + (F / r.mass) * 0.1); pos += v * 0.1;
      }
      simT += 1000;
      let lat, lon;
      if (pos < 0) { lat = seg.lat[0] + pos * Math.cos(b0) * m2lat; lon = seg.lon[0] + pos * Math.sin(b0) * m2lon; }
      else if (pos <= seg.total) { lat = KP.interp(seg.d, seg.lat, pos); lon = KP.interp(seg.d, seg.lon, pos); }
      else { const n = seg.lat.length - 1, be = seg.secs[seg.secs.length - 1].b * Math.PI / 180, o = pos - seg.total;
        lat = seg.lat[n] + o * Math.cos(be) * m2lat; lon = seg.lon[n] + o * Math.sin(be) * m2lon; }
      onFix(lat, lon, v, 5, simT);
      tick();
      const shown = +$("target").textContent;
      if (!isNaN(shown) && shown > 0) target = shown;
      if (S.state === 2) { clearInterval(simTimer); simTimer = null; window.__simDone = true; }
    }, window.__simFast ? 5 : 250);
  }

  // ---------- Ansicht / Formular ----------
  const ORDER = ["map-view", "dash", "train", "ride", "setup"];
  function show(id) {
    if (id !== curView) { const d = ORDER.indexOf(id) - ORDER.indexOf(curView); $("views").dataset.dir = d < 0 ? "back" : "fwd"; }
    curView = id;
    for (const v of document.querySelectorAll(".view")) v.classList.toggle("on", v.id === id);
    for (const b of document.querySelectorAll("#tabs button")) b.classList.toggle("on", b.dataset.v === id);
    if (id === "ride") renderKomCan();
    if (id === "setup") { fillForm(); renderList(); renderRecButtons(); renderAuto(); renderMenu(); renderGuide(); }
    document.dispatchEvent(new CustomEvent("kp:view", { detail: id }));
  }
  // Kurzstatus je Menü-Abschnitt (zugeklappt sichtbar) und Diagnose
  const put = (id, t) => { const el = $(id); if (el.textContent !== t) el.textContent = t; };
  function renderMenu() {
    const now = nowFn(), pm = blePower != null && now - bleAt < 5000, pulse = hr != null && Date.now() - hrAt < 5000;
    put("secSensSum", `Leistung ${pm ? "✓" : "–"} · Puls ${pulse ? "✓" : "–"} · Radar ${window.__radar && __radar.connected() ? "✓" : "–"}`);
    const st = window.__strava && window.__strava.connected() ? window.__strava.state() : null;
    put("secStravaSum", st ? "Verbunden" + (st.name ? " als " + st.name : "") : "Nicht verbunden");
    put("secRideSum", rec.on ? "Aufzeichnung läuft" : rec.samples.length ? `${(rec.dist / 1000).toFixed(1).replace(".", ",")} km nicht gespeichert` : "Keine Aufzeichnung");
    put("secKomSum", `${segs.length} geladen · live ${autoOn ? "an" : "aus"}`);
    if ($("secRider").open) {
      const c = powerCurve(), at = (d) => c.best[PC_DUR.indexOf(d)];
      put("pcInfo", c.n >= 3 && c.best[0] ? `Deine Bestleistungen aus Strava (${c.n} Fahrten mit Powermeter, letzte ${PC_DAYS} Tage): 5 s ${at(5)} W · 1 min ${at(60)} W · 5 min ${at(300)} W · 20 min ${at(1200)} W. Daran misst die Karte, ob ein KOM machbar ist.`
        : `Bestleistungen aus Strava: ${c.n ? c.n + " Fahrt" + (c.n > 1 ? "en" : "") + " ausgewertet, ab drei wird gerechnet" : "noch keine"}. Bis dahin schätzt die App aus der FTP. Die Fahrten werden nach und nach eingelesen, solange die App mit GPS offen ist.`);
    }
    put("secRiderSum", `FTP ${cfg.ftp} W · ${cfg.weight} kg`);
    put("secWindSum", cfg.mws !== "" && !isNaN(+cfg.mws) ? `manuell ${cfg.mws} m/s` : "automatisch");
    put("secViewSum", store.get("kp_dark", false) ? "dunkel" : "wie das Handy");
    put("secDiagSum", errLog.length ? `${errLog.length} Meldung${errLog.length > 1 ? "en" : ""}` : "Keine Fehler");
    if ($("secDiag").open) {
      let bytes = 0;
      try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); bytes += k.length + (localStorage.getItem(k) || "").length; } } catch (e) {}
      put("diagInfo", `Speicher: ${(bytes / 1048576).toFixed(2).replace(".", ",")} von etwa 5 MB belegt · ${segs.length} Segmente · ${rec.samples.length} Messpunkte · Offline-Start: ${window.__native ? (window.__native.offline ? "läuft gerade ohne Netz aus der eingebauten Fassung" : "in der App eingebaut") + (window.__native.store ? ", Daten im Gerätespeicher gesichert" : "") : navigator.serviceWorker && navigator.serviceWorker.controller ? "bereit" : "nicht aktiv"}`);
      put("diagErr", errLog.length ? errLog.slice().reverse().map((x) => `${new Date(x.t).toLocaleString("de-DE")} · ${x.w}: ${x.m}${x.n ? ` (${x.n}×)` : ""}`).join("\n") : "Keine Fehler aufgezeichnet.");
    }
  }
  const FIELDS = ["ftp", "weight", "bike", "cda", "crr", "margin", "wf", "mws", "mwd", "hrmax"];
  function fillForm() { FIELDS.forEach((f) => ($(f).value = String(cfg[f]).replace(".", ","))); /* deutsche Schreibweise: 10,5 statt 10.5 */ $("token").value = store.get("kp_token", ""); }
  function readForm() {
    FIELDS.forEach((f) => { const v = $(f).value.trim().replace(",", "."); cfg[f] = v === "" ? (f === "mws" || f === "mwd" ? "" : DEF[f]) : v; });
    store.set("kp_cfg", cfg);
    store.set("kp_token", $("token").value.trim());
    replan(); renderList();
  }
  FIELDS.forEach((f) => $(f).addEventListener("change", readForm));
  $("token").addEventListener("change", readForm);
  for (const b of document.querySelectorAll("#tabs button")) b.onclick = () => {
    if (curView === "setup") readForm();
    autoSw = false;
    show(b.dataset.v); startGps(); keepAwake();
  };
  $("recBtn").onclick = recToggle;
  $("saveBtn").onclick = () => (window.__strava && window.__strava.connected() && window.__strava.auto() ? window.__strava.uploadRide() : exportRide());
  $("export").onclick = exportRide;
  $("discard").onclick = () => { if (!rec.samples.length) return;
    if (confirm(`Die Aufzeichnung (${(rec.dist / 1000).toFixed(1).replace(".", ",")} km) wirklich verwerfen? Das lässt sich nicht rückgängig machen.`)) discardRide(); };
  $("load").onclick = () => { readForm(); onLoad(false); };
  $("loadStar").onclick = () => { readForm(); onLoad(true); };
  const applyTheme = () => document.documentElement.classList.toggle("dark", !!store.get("kp_dark", false));
  applyTheme();
  $("dark").checked = !!store.get("kp_dark", false);
  $("dark").onchange = () => { store.set("kp_dark", $("dark").checked); applyTheme(); renderMenu(); };
  $("komChip").onclick = () => { autoSw = false; show("ride"); };
  $("mapKom").onclick = () => { autoSw = false; show("ride"); };
  $("stCheck").onclick = stravaCheck;
  $("segDetails").addEventListener("toggle", renderList);
  $("secDiag").addEventListener("toggle", renderMenu);
  $("diagClear").onclick = () => { errLog = []; store.set("kp_err", errLog); renderMenu(); };
  $("diagReload").onclick = () => { flush(); location.reload(); };
  $("autoKom").onchange = () => { autoOn = $("autoKom").checked; store.set("kp_auto", autoOn); A.at = 0; A.pause = 0; A.msg = ""; renderAuto(); };
  $("sim").onclick = () => { readForm(); startSim(); };
  if (navigator.bluetooth) { $("ble").onclick = connectBle; $("bleHr").onclick = connectHr;
    $("bleHint").textContent = "Kurbel ein paar Umdrehungen drehen, damit der Powermeter aufwacht."; }
  else { for (const id of ["ble", "bleHr"]) { $(id).disabled = true; $(id).style.opacity = 0.4; }
    $("bleHint").textContent = "Safari auf dem iPhone kann kein Bluetooth. Öffne diese Seite stattdessen in der kostenlosen App „Bluefy“ (App Store), dann lässt sich der Powermeter hier koppeln. Ohne Powermeter wird die Ist-Leistung aus Geschwindigkeit und Steigung geschätzt."; }

  let timer = null;
  rebuild();
  fillForm();
  renderRecButtons();
  startGps(); keepAwake();
  timer = setInterval(tick, 1000);
  if (resumed) { renderRecButtons(); toast("Aufzeichnung läuft weiter."); }
  if (!(window.__strava && window.__strava.connected()) && !store.get("kp_strava", {}).refresh) $("secStrava").open = true;
  // Offline-Start und sofortiges Laden; eine neue Fassung meldet sich und wird nie mitten in der Aufzeichnung geladen
  if ("serviceWorker" in navigator && /^https:|^http:\/\/(localhost|127\.)/.test(location.href)) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
    navigator.serviceWorker.addEventListener("message", (ev) => { if (ev.data && ev.data.type === "update") updSoon(); });
  }
  // Neue Fassung: lädt von selbst, solange nichts läuft; während Aufzeichnung, Segment oder Training nur ein Hinweis zum Antippen
  const UP_FILES = ["index.html", "native.js", "core.js", "app.js", "nav.js", "strava.js", "training.js", "radar.js"];
  function applyUpdate() {
    const busy = rec.on || S.state === 1 || !!(window.__train && window.__train.run && window.__train.run());
    let last = 0; try { last = +sessionStorage.getItem("kp_upd") || 0; } catch (e) {}
    if (busy || Date.now() - last < 60000) {
      if (!toast.updateShown) { toast.updateShown = true; toast("Neue Version verfügbar – hier tippen zum Aktualisieren.", () => { flush(); location.reload(); }); }
      return;
    }
    try { sessionStorage.setItem("kp_upd", String(Date.now())); } catch (e) {}
    flush(); location.reload();
  }
  let updT = null, updAt = 0;
  function updSoon() { clearTimeout(updT); updT = setTimeout(applyUpdate, 2500); }       // kurz warten, bis alle Dateien der neuen Fassung da sind
  // Ohne Service Worker (iPhone-App): Kennung der geladenen Dateien mit dem Stand im Netz vergleichen – beim Start und wenn die App nach vorn kommt
  async function checkUpdate() {
    if ((navigator.serviceWorker && navigator.serviceWorker.controller) || navigator.onLine === false || !/^https?:/.test(location.href)) return false;
    updAt = Date.now();
    try {
      let changed = false;
      for (const f of UP_FILES) {
        const a = await fetch(f, { cache: "force-cache" }), b = await fetch(f, { method: "HEAD", cache: "no-store" });
        const ea = a.headers.get("etag"), eb = b.headers.get("etag");
        if (!b.ok || !ea || !eb) return false;
        if (ea.replace(/^W\//, "") !== eb.replace(/^W\//, "")) changed = true;
      }
      if (!changed) return false;
      await Promise.all(UP_FILES.map((f) => fetch(f, { cache: "reload" })));
      applyUpdate(); return true;
    } catch (e) { return false; }
  }
  setTimeout(checkUpdate, 4000);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && Date.now() - updAt > 600000) checkUpdate(); });
  // Wischen wechselt den Reiter – nicht auf der Karte (dort verschiebt Wischen die Karte), nicht in Eingaben und nicht im laufenden Segment oder Training
  let sw = null;
  $("views").addEventListener("touchstart", (e) => {
    const t = e.touches[0];
    sw = e.touches.length === 1 && curView !== "map-view" && !e.target.closest("input, textarea, select, .leaflet-container, .chart") && S.state !== 1 && !$("train").classList.contains("run") ? { x: t.clientX, y: t.clientY, t: Date.now() } : null;
  }, { passive: true });
  $("views").addEventListener("touchend", (e) => {
    if (!sw) return;
    const t = e.changedTouches[0], dx = t.clientX - sw.x, dy = t.clientY - sw.y, quick = Date.now() - sw.t < 600; sw = null;
    if (!quick || Math.abs(dx) < 70 || Math.abs(dx) < 2.2 * Math.abs(dy)) return;
    const i = ORDER.indexOf(curView) + (dx < 0 ? 1 : -1);
    if (i >= 0 && i < ORDER.length) { if (curView === "setup") readForm(); show(ORDER[i]); startGps(); keepAwake(); }
  }, { passive: true });
  // Kurze Betonung, wenn sich etwas Wichtiges ändert (Zielwert, Modus) – läuft als CSS-Animation, kostet keinen Dauerstrom
  function pulse(el) { if (!el) return; el.classList.remove("pop"); void el.offsetWidth; el.classList.add("pop"); }
  $("vrEnd").onclick = () => { vrStop(); toast("Nachfahren beendet."); };
  $("spdBox").onclick = () => setPage(dPage === 1 ? 2 : 1);
  [0, 1, 2, 3, 4, 5].forEach((i) => { const sel = $("pg" + i); for (const k in PGF) { const o = document.createElement("option"); o.value = k; o.textContent = PGF[k]; sel.append(o); } sel.value = pg2[i];
    sel.onchange = () => { pg2[i] = sel.value; store.set("kp_pg2", pg2); setPage(dPage); }; });
  setPage(dPage);
  const setGroup = (on) => { store.set("kp_grp", on ? dayNow() : ""); for (const x of segs) { x._info = x._deep = x._brief = null; } replan(); $("grp").checked = group(); renderKomCan(); if (window.__nav && window.__nav.drawSegments) window.__nav.drawSegments(); };
  $("grp").checked = group(); $("grp").onchange = () => setGroup($("grp").checked);
  // nur für die Prüfungen: n Sekunden im Zeitraffer durchrechnen
  function ff(n) { const real = nowFn; let t = real(); nowFn = () => t; for (let i = 0; i < n; i++) { t += 1000; if (blePower != null) bleAt = t; tick(); } nowFn = real; if (blePower != null) bleAt = Date.now(); if (fix && fix.virtual) fix.t = Date.now(); if (S.state === 2) S.endAt = Date.now(); }
  window.__kp = { ff, VR, vrStart, vrStop, rideCourse, setPage, page: () => dPage, pg2: () => pg2, reps: () => reps, makeReport, finishRide, tryCompare, pcActs: () => pc.acts, PC_DUR, heat: () => store.get("kp_heat", []), decodePoly, withElevation, env, segInfo, rider, group, setGroup, segTactic, traces: () => traces, saveTrace, bestTrace, pwHist, segDeep, reserve, cpModel, checkUpdate, curve2, tryInfo, addTry, komCan, renderKomCan, tries: () => tries, fav: () => fav, rideSummary, said, backupData, restore, bestDays, komRound, stravaGet, pulse, bleWhy, indoor: () => indoor, setIndoor, feedPower, onPower, powerCap, powerCurve, bestPowers, segBrief, awake, view: () => curView, idx: () => idx, toast, logErr, errors: () => errLog, S, tick, onFix, segs: () => segs, onSegs: (f) => segHooks.push(f), auto: () => A, rec: () => rec, tcx, hooks, cfg: () => cfg, recToggle, discardRide, renderRecButtons, exportRide, hr: () => live(hr, hrAt, Date.now()), fix: () => fix, speed: () => vS, now: () => nowFn(),
    power: () => live(blePower, bleAt, nowFn()), cadence: () => live(cad, cadAt, Date.now()), store, show };
})();
