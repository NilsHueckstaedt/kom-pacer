// KOM Pacer – Karte, Zielsuche, Navigation mit Abbiegehinweisen, Regenradar
(function () {
  const kp = window.__kp, KP = window.KP, $ = (id) => document.getElementById(id);
  const RAD = Math.PI / 180;
  let map = null, me = null, follow = true, firstFix = true, heading = 0, lastPos = null;
  let routeLine = null, destMarker = null, segLayer = null, radarTimer = null;
  let route = null;       // {lat, lon, d, x, y, cosLat, total, steps:[{d, text, say, icon}], dest, kind}
  let prog = 0, off = 0, offCount = 0, lastReroute = 0, spoken = {}, arrivedAt = 0, busy = false;
  let voice = kp.store.get("kp_voice", true);

  // ---------- Karte ----------
  // Die Kartenbibliothek wird erst geladen, wenn sie gebraucht wird (bzw. kurz nach dem Start im Leerlauf)
  let leaflet = null, L = window.L;
  function loadLeaflet() {
    if (window.L) { L = window.L; return Promise.resolve(); }
    if (!leaflet) leaflet = new Promise((ok, fail) => {
      const sc = document.createElement("script");
      sc.src = "vendor/leaflet.js"; sc.onload = () => { L = window.L; ok(); }; sc.onerror = () => { leaflet = null; sc.remove(); fail(new Error("Karte konnte nicht geladen werden")); };
      document.head.append(sc);
    });
    return leaflet;
  }
  function initMap() {
    if (map || !window.L) return;
    const f = kp.fix();
    map = L.map("map", { zoomControl: false }).setView(f ? [f.lat, f.lon] : [52.4, 13.06], f ? 16 : 12);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(map);
    map.attributionControl.setPrefix(false);
    map.on("click", hideSeg);
    map.on("dragstart", () => { follow = false; $("locBtn").classList.remove("on"); });
    map.on("contextmenu", (e) => navigateTo({ name: "Markierter Punkt", lat: e.latlng.lat, lon: e.latlng.lng }));
    me = L.marker([0, 0], {
      interactive: false, zIndexOffset: 1000,
      icon: L.divIcon({ className: "me", iconSize: [26, 26], iconAnchor: [13, 13],
        html: '<svg viewBox="0 0 26 26"><circle cx="13" cy="13" r="12" fill="#fff"/><path id="meArrow" d="M13 4l6 15-6-3.500-6 3.500z" fill="#0f9d6b"/></svg>' }),
    });
    $("locBtn").classList.add("on");
    drawSegments();
    if (route) drawRoute();
  }

  // Segmente nach Machbarkeit gefärbt: grün = machbar, orange = knapp oder sehr schwer, grau = derzeit außer Reichweite; gemerkte tragen einen Stern
  const SEGCOL = { ok: "#1f9d55", warn: "#e08a00", bad: "#8e8e93" };
  let segStyles = [], windKey = "";
  function drawSegments() {
    if (!map) return;
    if (segLayer) segLayer.remove();
    segLayer = L.layerGroup().addTo(map); segStyles = [];
    const fav = kp.fav();
    for (const s of kp.segs()) {
      const pts = s.lat.map((la, i) => [la, s.lon[i]]), open = (ev) => { L.DomEvent.stop(ev); showSeg(s); }, cls = kp.segBrief(s).cls, col = SEGCOL[cls] || SEGCOL.bad, isFav = fav.includes(s.id);
      segStyles.push({ id: s.id, cls, col, fav: isFav });
      L.polyline(pts, { color: "#fff", weight: 9, opacity: 0.9, interactive: false }).addTo(segLayer);                       // heller Rand, damit die Linie auf jeder Karte lesbar bleibt
      L.polyline(pts, { color: col, weight: 6, opacity: 0.95, interactive: false }).addTo(segLayer);
      L.polyline(pts, { color: col, weight: 26, opacity: 0 }).on("click", open).addTo(segLayer);     // breite Tippfläche
      if (isFav) L.marker([s.lat[0], s.lon[0]], { icon: L.divIcon({ className: "favPin", html: "★", iconSize: [26, 26], iconAnchor: [13, 13] }) }).on("click", open).addTo(segLayer);
      else L.circleMarker([s.lat[0], s.lon[0]], { radius: 7, color: "#fff", weight: 2, fillColor: col, fillOpacity: 1 }).on("click", open).addTo(segLayer);
    }
    // Wind-Pfeil in der Mitte jedes Segments: zeigt, wohin der Wind weht; grün = hilft, rot = bremst, grau = kaum Einfluss
    const e = kp.env(), r = kp.rider(); windKey = e.manual || e.auto ? Math.round(e.ws) + "|" + Math.round(e.wd / 10) + "|" + kp.group() : "";
    if (windKey && e.ws >= 1) for (const s of kp.segs()) {
      const hw = kp.segInfo(s, r, e).hw, m = s.lat.length >> 1, cls = hw <= -0.7 ? "ok" : hw >= 0.7 ? "bad" : "mid";
      const st = segStyles.find((x) => x.id === s.id); if (st) st.wind = cls;
      L.marker([s.lat[m], s.lon[m]], { interactive: false, keyboard: false, icon: L.divIcon({ className: "windPin " + cls, html: `<i style="transform:rotate(${Math.round(e.wd + 180)}deg)">↑</i>`, iconSize: [22, 22], iconAnchor: [11, 11] }) }).addTo(segLayer);
    }
    if (segStyles.length && !kp.store.get("kp_leg", false)) { kp.store.set("kp_leg", true); kp.toast("Segmente auf der Karte: grün = machbar, orange = knapp, grau = derzeit außer Reichweite."); }
  }

  // Tipp auf ein Segment: Kurzübersicht – wie schnell, wie viel Leistung, machbar?
  let segShown = null, segMark = null;
  function hideSeg() { $("segSheet").style.display = "none"; segShown = null; if (segMark) { segMark.remove(); segMark = null; } }
  function showSeg(seg) {
    const b = kp.segBrief(seg), box = $("segSheet"), el = (tag, cls, text) => { const x = document.createElement(tag); if (cls) x.className = cls; x.textContent = text; box.append(x); return x; };
    box.textContent = "";
    const x = el("button", "x", "×"); x.setAttribute("aria-label", "Schließen"); x.onclick = hideSeg;
    el("b", "t", b.name);
    el("div", "row", `${b.len} · ${b.grade} · KOM ${b.kom}`);
    const ti = kp.tryInfo(seg.id); if (ti) el("div", "tries", ti.text);
    const deep = kp.segDeep(seg).lines; if (deep.length) el("div", "deep", deep.join(" "));
    // Vergleich: bester Versuch gegen den neuesten anderen – Tempo über die Strecke und wo die Zeit liegt
    const cmp = kp.tryCompare(seg.id);
    if (cmp && window.__train && window.__train.lineChart) {
      const bt = el("button", "cmpBtn", "Versuche vergleichen"), f = (t) => Math.floor(t / 60) + ":" + String(Math.round(t % 60)).padStart(2, "0"), dm = (d) => d.slice(8) + "." + d.slice(5, 7) + ".";
      bt.onclick = () => { const old = box.querySelector(".cmpBox"); if (old) { old.remove(); bt.textContent = "Versuche vergleichen"; return; } bt.textContent = "Vergleich ausblenden";
        const all = cmp.best.v.concat(cmp.other.v), lo = Math.floor(Math.min(...all) / 5) * 5, hi = Math.ceil(Math.max(...all) / 5) * 5 + (Math.ceil(Math.max(...all) / 5) * 5 === lo ? 5 : 0), w = document.createElement("div"); w.className = "cmpBox";
        const p = document.createElement("p"); p.textContent = cmp.loss && cmp.loss.s >= 0.3 ? `Gegenüber deinem besten Versuch liegt die meiste Zeit zwischen ${cmp.loss.from} m und ${cmp.loss.to} m (+${String(cmp.loss.s).replace(".", ",")} s).` : "Beide Versuche verlaufen fast gleich."; w.append(p);
        w.append(window.__train.lineChart({ n: cmp.n, min: lo, max: hi, grid: [lo, Math.round((lo + hi) / 2), hi], ticks: [[0, "0 m"], [Math.round((cmp.n - 1) / 2), cmp.x[Math.round((cmp.n - 1) / 2)] + " m"], [cmp.n - 1, cmp.x[cmp.n - 1] + " m"]], h: 150, right: 70,
          series: [{ name: `Bester (${f(cmp.best.t)}, ${dm(cmp.best.day)})`, c: "s1", v: cmp.best.v, end: f(cmp.best.t) }, { name: `${dm(cmp.other.day)} (${f(cmp.other.t)})`, c: "s2", v: cmp.other.v, end: f(cmp.other.t) }],
          aria: `Tempo über die Strecke: bester Versuch ${f(cmp.best.t)} gegen ${f(cmp.other.t)}`, idle: "Tempo in km/h über die Strecke. Tippe auf die Kurve.", tip: (i) => [cmp.x[i] + " m", `${String(cmp.best.v[i]).replace(".", ",")} gegen ${String(cmp.other.v[i]).replace(".", ",")} km/h`] }));
        bt.after(w); };
    }
    el("div", "deep tac", kp.segTactic(seg) + (kp.group() ? " Gerechnet mit Windschatten in der Gruppe." : ""));
    const g = el("div", "grid", "");
    for (const [v, l] of [[b.kmh, "Ø km/h nötig"], [b.need, "Ø Watt nötig"], [b.cap, "dein Maximum"]]) { const c = document.createElement("div"), n = document.createElement("b"), t = document.createElement("span"); n.textContent = v; t.textContent = l; c.append(n, t); g.append(c); }
    el("div", "verdict " + b.cls, `${b.verdict} (${b.pct} % deiner Leistung)`);
    el("div", "note", `Mit ${b.wind}. ${b.src}`);
    // Bester Tag: Windvorhersage erst auf Wunsch laden
    const bd = el("button", "ghost", "Wann ist der beste Tag?"), days = el("div", "days", "");
    bd.onclick = async () => {
      bd.disabled = true; bd.textContent = "Windvorhersage wird geladen …";
      try {
        const list = await kp.bestDays(seg); days.textContent = ""; bd.style.display = "none";
        for (const d of list) { const r = document.createElement("div"), a = document.createElement("span"), w = document.createElement("span"), n = document.createElement("b");
          r.className = "day" + (d.best ? " best" : ""); a.textContent = d.label; w.textContent = d.wind + (d.rain != null && d.rain >= 40 ? ` · Regen ${d.rain} %` : ""); n.textContent = d.need + " W";
          r.append(a, w, n); days.append(r); }
        const best = list.find((d) => d.best);
        if (best) { const t = document.createElement("div"); t.className = "note"; t.textContent = `Am leichtesten: ${best.label} mit ${best.need} W (${best.pct} % deiner Leistung). Wind in m/s entlang des Segments; Vorhersagen über drei Tage hinaus sind unsicher.`; days.append(t); }
      } catch (e) { bd.disabled = false; bd.textContent = "Vorhersage nicht verfügbar – erneut versuchen"; }
    };
    // Rolle: das Segment drinnen nachfahren oder ein Training daraus bauen
    const acts = el("div", "segActs", "");
    if (kp.indoor()) { const v = document.createElement("button"); v.textContent = "Auf der Rolle nachfahren"; v.onclick = () => { hideSeg(); kp.vrStart(seg); }; acts.append(v); }
    const tb = document.createElement("button"); tb.textContent = "Training dafür anlegen"; tb.onclick = () => { const w = window.__train.fromSegment(seg); hideSeg(); kp.toast(`„${w.name}“ steht im Training unter „Eigene Trainings“.`); }; acts.append(tb);
    const go = el("button", "navGo", "Zum Start navigieren");
    go.onclick = () => { hideSeg(); navigateTo({ name: "Start: " + b.name, lat: b.lat, lon: b.lon }); };
    box.style.display = "block";
    // gewähltes Segment hervorheben
    if (segMark) segMark.remove();
    segMark = L.polyline(seg.lat.map((la, i) => [la, seg.lon[i]]), { color: "#f59e0b", weight: 8, opacity: 0.95, interactive: false }).addTo(map);
    segShown = seg;
  }
  // KOM-Runde: Vorschlag anzeigen, auf Wunsch als Route starten
  function showRound() {
    hideSeg();
    const r = kp.komRound(12), box = $("segSheet"), el = (tag, cls, text) => { const x = document.createElement(tag); if (cls) x.className = cls; x.textContent = text; box.append(x); return x; };
    box.textContent = "";
    const x = el("button", "x", "×"); x.setAttribute("aria-label", "Schließen"); x.onclick = hideSeg;
    el("b", "t", "KOM-Runde");
    if (!r.segs.length) { el("div", "note", r.why); box.style.display = "block"; return; }
    el("div", "row", `${r.segs.length} machbare${r.segs.length === 1 ? "s Segment" : " Segmente"} in deiner Nähe, beim Wind von jetzt`);
    const list = el("div", "days", "");
    r.segs.forEach((c, i) => { const d = document.createElement("div"), a = document.createElement("span"), w = document.createElement("span"), n = document.createElement("b");
      d.className = "day"; a.textContent = `${i + 1}. ${c.b.name}`; w.textContent = `${c.b.len} · ${c.b.wind}`; n.textContent = `${c.b.need} W`; d.append(a, w, n); list.append(d); });
    const msg = el("div", "note", "Die Runde führt zu jedem Start, über das Segment und zurück zu deinem Standort.");
    const go = el("button", "navGo", "Runde starten");
    go.onclick = async () => {
      go.disabled = true; go.textContent = "Route wird berechnet …";
      const pts = [r.from]; for (const c of r.segs) { const s = c.seg, L = s.lat.length - 1, m = L >> 1; pts.push({ lat: s.lat[0], lon: s.lon[0] }, { lat: s.lat[m], lon: s.lon[m] }, { lat: s.lat[L], lon: s.lon[L] }); }
      pts.push(r.from);
      try {
        const u = "https://routing.openstreetmap.de/routed-bike/route/v1/driving/" + pts.map((p) => p.lon.toFixed(6) + "," + p.lat.toFixed(6)).join(";") + "?overview=full&geometries=geojson&steps=true";
        const j = await (await fetch(u)).json();
        if (j.code !== "Ok" || !j.routes.length) throw new Error("keine Route");
        const legs = j.routes[0].legs, steps = [];
        legs.forEach((l, i) => l.steps.forEach((st) => { const ty = st.maneuver.type; if ((ty === "arrive" && i < legs.length - 1) || (ty === "depart" && i > 0)) { steps.push(Object.assign({}, st, { maneuver: { type: "new name", modifier: "straight" } })); } else steps.push(st); }));
        const rt = makeRoute(j.routes[0].geometry.coordinates, "ziel", { name: "KOM-Runde", lat: r.from.lat, lon: r.from.lon });
        osrmSteps(rt, steps); setRoute(rt); hideSeg();
        if (map) { follow = false; map.fitBounds(routeLine.getBounds(), { padding: [50, 50] }); setTimeout(() => { follow = true; const p = kp.fix(); if (p && map) map.setView([p.lat, p.lon], 16); }, 4000); }
      } catch (e) { go.disabled = false; go.textContent = "Runde starten"; msg.textContent = "Keine Route gefunden. Internetverbindung prüfen."; }
    };
    box.style.display = "block";
  }
  function drawRoute() {
    if (!map) return;
    if (routeLine) routeLine.remove();
    if (destMarker) destMarker.remove();
    routeLine = destMarker = null;
    if (!route) return;
    routeLine = L.polyline(route.lat.map((la, i) => [la, route.lon[i]]), { color: "#2563eb", weight: 7, opacity: 0.85 }).addTo(map);
    const n = route.lat.length - 1;
    destMarker = L.circleMarker([route.lat[n], route.lon[n]], { radius: 9, color: "#fff", weight: 3, fillColor: "#e5484d", fillOpacity: 1 }).addTo(map);
  }

  // ---------- Route aufbauen ----------
  const ARROW = { left: -90, right: 90, "slight left": -45, "slight right": 45, "sharp left": -135, "sharp right": 135, straight: 0, uturn: 180 };
  const TURN = { left: "Links abbiegen", right: "Rechts abbiegen", "slight left": "Leicht links", "slight right": "Leicht rechts",
    "sharp left": "Scharf links", "sharp right": "Scharf rechts", straight: "Geradeaus", uturn: "Wenden" };
  const arrow = (deg) => `<svg viewBox="0 0 24 24" style="transform:rotate(${deg}deg)"><path d="M12 21V4M5 11l7-7 7 7"/></svg>`;
  const ICON_RB = '<svg viewBox="0 0 24 24"><circle cx="12" cy="13" r="5"/><path d="M12 8V2M9 5l3-3 3 3"/></svg>';
  const ICON_FLAG = '<svg viewBox="0 0 24 24"><path d="M6 22V3M6 4h11l-2.500 4 2.500 4H6"/></svg>';

  function makeRoute(coords, kind, dest) {
    const lat = [], lon = [], d = [];
    for (const c of coords) {
      if (lat.length && KP.haversine(lat[lat.length - 1], lon[lon.length - 1], c[1], c[0]) < 0.5) continue;
      d.push(lat.length ? d[d.length - 1] + KP.haversine(lat[lat.length - 1], lon[lon.length - 1], c[1], c[0]) : 0);
      lat.push(c[1]); lon.push(c[0]);
    }
    const cosLat = Math.cos(lat[0] * RAD);
    return { lat, lon, d, cosLat, total: d[d.length - 1], kind, dest, steps: [],
      x: lon.map((v) => (v - lon[0]) * RAD * 6371000 * cosLat), y: lat.map((v) => (v - lat[0]) * RAD * 6371000) };
  }

  function osrmSteps(r, steps) {
    let cum = 0;
    for (const s of steps) {
      const m = s.maneuver, mod = m.modifier || "straight", at = cum;
      cum += s.distance;
      let text = null, icon = arrow(ARROW[mod] || 0);
      if (m.type === "arrive") { text = "Ziel erreicht"; icon = ICON_FLAG; }
      else if (m.type === "roundabout" || m.type === "rotary") { text = `Im Kreisverkehr ${m.exit || 1}. Ausfahrt`; icon = ICON_RB; }
      else if (m.type === "fork") { if (mod.includes("left")) text = "Links halten"; else if (mod.includes("right")) text = "Rechts halten"; }
      else if (["turn", "end of road", "roundabout turn", "merge", "on ramp", "off ramp", "continue"].includes(m.type)) {
        if (mod !== "straight") text = TURN[mod];
      }
      if (!text) continue;
      const say = text;
      if (s.name && m.type !== "arrive") text += " · " + s.name;
      r.steps.push({ d: at, text, say, icon });
    }
  }

  // Abbiegehinweise aus dem Verlauf einer GPX-Route ableiten
  function geoSteps(r) {
    const at = (dist) => [KP.interp(r.d, r.x, dist), KP.interp(r.d, r.y, dist)];
    let last = -100;
    for (let dist = 30; dist < r.total - 30; dist += 10) {
      if (dist - last < 50) continue;
      const a = at(dist - 25), b = at(dist), c = at(dist + 25);
      let turn = (Math.atan2(c[0] - b[0], c[1] - b[1]) - Math.atan2(b[0] - a[0], b[1] - a[1])) / RAD;
      turn = ((turn + 540) % 360) - 180;
      if (Math.abs(turn) < 45) continue;
      const side = turn < 0 ? "left" : "right", mod = Math.abs(turn) > 115 ? "sharp " + side : side;
      r.steps.push({ d: dist, text: TURN[mod], say: TURN[mod], icon: arrow(ARROW[mod]) });
      last = dist;
    }
    r.steps.push({ d: r.total, text: "Ziel erreicht", say: "Ziel erreicht", icon: ICON_FLAG });
  }

  // ---------- Höhenprofil und Regen entlang der Route ----------
  let prof = null, rain = null;
  async function loadProfile() {
    const r = route; prof = null; $("routeProf").style.display = "none";
    if (!r) return;
    const step = Math.max(1, Math.floor(r.lat.length / 400)), ll = []; for (let i = 0; i < r.lat.length; i += step) ll.push([r.lat[i], r.lon[i]]);
    const pts = await kp.withElevation(ll, {}).catch(() => null);
    if (r !== route || !pts) return;
    const n = 80, d = [0]; for (let i = 1; i < pts.length; i++) d.push(d[i - 1] + KP.haversine(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]));
    const tot = d[d.length - 1] || 1, ele = []; for (let k = 0; k < n; k++) ele.push(KP.interp(d, pts.map((p) => p[2]), tot * k / (n - 1)));
    const lo = Math.min(...ele), hi = Math.max(...ele); if (hi - lo < 3) return;                 // flach: kein Profil nötig
    let up = 0; for (let k = 1; k < n; k++) if (ele[k] > ele[k - 1]) up += ele[k] - ele[k - 1];
    // Segmente auf der Route: Start und Ziel liegen nah an der Strecke
    const marks = []; for (const s of kp.segs()) { const a = nearAlong(r, s.lat[0], s.lon[0]), L = s.lat.length - 1, b = nearAlong(r, s.lat[L], s.lon[L]); if (a != null && b != null && b > a) marks.push([a / r.total, b / r.total]); }
    prof = { ele, lo, hi, up: Math.round(up), marks };
    const y = (v) => (30 - (v - lo) / (hi - lo) * 26).toFixed(1), x = (k) => (k / (n - 1) * 100).toFixed(1);
    $("rpArea").setAttribute("d", `M0,32 L${ele.map((v, k) => x(k) + "," + y(v)).join(" L")} L100,32 Z`);
    $("rpSegs").setAttribute("d", marks.map(([a, b]) => { const ka = Math.round(a * (n - 1)), kb = Math.max(ka + 1, Math.round(b * (n - 1))); let p = `M${x(ka)},${y(ele[ka])}`; for (let k = ka + 1; k <= kb && k < n; k++) p += ` L${x(k)},${y(ele[k])}`; return p; }).join(" "));
    $("routeProf").style.display = ""; $("routeProf").setAttribute("aria-label", `Höhenprofil der Route: ${prof.up} Höhenmeter, ${marks.length} Segment${marks.length === 1 ? "" : "e"} unterwegs`);
    put("rpTxt", `${prof.up} hm` + (marks.length ? ` · ${marks.length} KOM${marks.length === 1 ? "" : "s"}` : ""));
  }
  function nearAlong(r, la, lo) { let best = 60, at = null; const st = Math.max(1, Math.floor(r.lat.length / 600)); for (let i = 0; i < r.lat.length; i += st) { const x = KP.haversine(la, lo, r.lat[i], r.lon[i]); if (x < best) { best = x; at = r.d[i]; } } return at; }
  const put = (id, t) => { const el = $(id); if (el.textContent !== t) el.textContent = t; };
  async function checkRain(v) {
    const r = route; if (!r) return;
    rain = { at: Date.now(), txt: "" };
    try {
      const sp = v > 3 ? 0.5 * v + 0.5 * 6.1 : 6.1, rest = r.total - prog, k = Math.min(6, Math.max(1, Math.ceil(rest / 5000))), P = [];
      for (let i = 1; i <= k; i++) { const dd = prog + rest * i / k; P.push({ d: dd, la: KP.interp(r.d, r.lat, dd), lo: KP.interp(r.d, r.lon, dd), t: Date.now() + (dd - prog) / sp * 1000 }); }
      let j = await (await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${P.map((p) => p.la.toFixed(3)).join(",")}&longitude=${P.map((p) => p.lo.toFixed(3)).join(",")}&hourly=precipitation_probability,precipitation&forecast_days=2&timezone=auto`)).json();
      if (!Array.isArray(j)) j = P.map(() => j);
      if (r !== route) return;
      for (let i = 0; i < P.length; i++) { const h = j[i] && j[i].hourly; if (!h || !h.time) continue; const hr = new Date(P[i].t), key = `${hr.getFullYear()}-${String(hr.getMonth() + 1).padStart(2, "0")}-${String(hr.getDate()).padStart(2, "0")}T${String(hr.getHours()).padStart(2, "0")}:00`, x = h.time.indexOf(key);
        const pp = x < 0 ? 0 : h.precipitation_probability[x] || 0;
        if (pp >= 50) { const min = Math.round((P[i].t - Date.now()) / 60000); rain.txt = `Regen wahrscheinlich (${pp} %) bei km ${((P[i].d - prog) / 1000).toFixed(rest < 10000 ? 1 : 0).replace(".", ",")} – in etwa ${min < 60 ? min + " Minuten" : (min / 60).toFixed(1).replace(".", ",") + " Stunden"}`; break; } }
      if (!rain.txt) rain.txt = "Auf der Route bleibt es voraussichtlich trocken";
    } catch (e) { rain.txt = ""; }
    if (r === route) { put("routeRain", rain.txt); $("routeRain").style.display = rain.txt ? "" : "none"; }
  }
  // ---------- Meine Fahrten (Heatmap): dünne, durchscheinende Linien – wo sie sich überlagern, wird es kräftig ----------
  let heatLayer = null;
  function toggleHeat() {
    if (heatLayer) { heatLayer.remove(); heatLayer = null; $("heatBtn").classList.remove("on"); return 0; }
    const list = kp.heat();
    if (!list.length) { kp.toast(kp.stravaOn && !kp.stravaOn() ? "Für „Meine Fahrten“ zuerst Strava im Menü verbinden." : "Noch keine Fahrten aus Strava geladen – das kommt nach der nächsten Fahrt oder beim nächsten Start von selbst."); return 0; }
    const rnd = L.canvas({ padding: 0.3 }); heatLayer = L.layerGroup().addTo(map);
    for (const h of list) { const pts = kp.decodePoly(Array.isArray(h) ? h[0] : h); if (pts.length > 1) L.polyline(pts, { renderer: rnd, color: "#ff3b30", weight: 3, opacity: 0.28, interactive: false }).addTo(heatLayer); }
    $("heatBtn").classList.add("on");
    const fresh = kp.segs().filter((s) => !(s.pr > 0) && !(kp.tries()[s.id] || []).length).length;
    kp.toast(`${list.length} Fahrten eingeblendet.` + (fresh ? ` ${fresh} geladene${fresh === 1 ? "s Segment hast" : " Segmente hast"} du noch nie probiert.` : ""));
    return list.length;
  }
  function setRoute(r) {
    route = r; prog = 0; offCount = 0; spoken = {}; arrivedAt = 0;
    $("map-view").classList.toggle("routing", !!r);
    rain = null; $("routeRain").style.display = "none"; loadProfile(); if (r) setTimeout(() => checkRain(0), 800);
    drawRoute();
    const nav = !!route;
    $("searchBox").style.display = nav ? "none" : "flex";
    $("turn").style.display = nav ? "flex" : "none";
    $("routeBar").style.display = nav ? "flex" : "none";
    $("results").style.display = "none";
    if (nav) { follow = true; $("locBtn").classList.add("on"); update(kp.now(), true); }
  }

  async function navigateTo(dest, quiet) {
    const f = kp.fix();
    if (!f) { info("Noch kein GPS-Signal – bitte kurz warten und erneut versuchen."); return; }
    if (busy) return;
    busy = true;
    if (!quiet) info("Route wird berechnet …");
    try {
      const u = `https://routing.openstreetmap.de/routed-bike/route/v1/driving/${f.lon.toFixed(6)},${f.lat.toFixed(6)};` +
        `${dest.lon.toFixed(6)},${dest.lat.toFixed(6)}?overview=full&geometries=geojson&steps=true`;
      const j = await (await fetch(u)).json();
      if (j.code !== "Ok" || !j.routes.length) throw new Error("keine Route");
      const r = makeRoute(j.routes[0].geometry.coordinates, "ziel", dest);
      osrmSteps(r, j.routes[0].legs[0].steps);
      setRoute(r);
      $("q").value = ""; $("qClear").style.display = "none";
      if (!quiet && map) {
        // kurz die ganze Route zeigen, dann zurück zur Fahrtansicht
        follow = false;
        map.fitBounds(routeLine.getBounds(), { padding: [50, 50] });
        setTimeout(() => { follow = true; const p = kp.fix(); if (p && map) map.setView([p.lat, p.lon], 16); }, 3500);
      }
    } catch (e) { if (!quiet) info("Keine Route gefunden. Internetverbindung prüfen."); }
    busy = false;
  }

  function loadGpx(text) {
    const pts = [...text.matchAll(/<(?:trkpt|rtept)\b[^>]*?lat="([-\d.]+)"[^>]*?lon="([-\d.]+)"|<(?:trkpt|rtept)\b[^>]*?lon="([-\d.]+)"[^>]*?lat="([-\d.]+)"/g)]
      .map((m) => (m[1] ? [+m[2], +m[1]] : [+m[3], +m[4]]));
    if (pts.length < 2) { info("In der Datei wurde keine Route gefunden."); return; }
    const r = makeRoute(pts, "gpx", null);
    geoSteps(r);
    setRoute(r);
    if (map) map.fitBounds(routeLine.getBounds(), { padding: [50, 50] });
  }

  // ---------- Zielsuche ----------
  function info(t) {
    const box = $("results");
    box.innerHTML = "";
    const d = document.createElement("div"); d.className = "info"; d.textContent = t;
    box.append(d); box.style.display = "block";
  }
  async function geocode(q) {
    const f = kp.fix(), c = map ? map.getCenter() : null;
    const la = f ? f.lat : c ? c.lat : 52.4, lo = f ? f.lon : c ? c.lng : 13.06;
    try {
      const j = await (await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&lat=${la.toFixed(3)}&lon=${lo.toFixed(3)}&limit=6&lang=de`)).json();
      return j.features.map((x) => {
        const p = x.properties, street = [p.street, p.housenumber].filter(Boolean).join(" ");
        return { name: p.name || street || p.city || "Ort", sub: [p.name ? street : "", p.postcode, p.city || p.county, p.country].filter(Boolean).join(", "),
          lat: x.geometry.coordinates[1], lon: x.geometry.coordinates[0] };
      });
    } catch (e) {
      const j = await (await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&accept-language=de&q=${encodeURIComponent(q)}` +
        `&viewbox=${lo - 1},${la + 0.6},${lo + 1},${la - 0.6}`)).json();
      return j.map((x) => ({ name: x.name || x.display_name.split(",")[0], sub: x.display_name.split(",").slice(1, 4).join(",").trim(), lat: +x.lat, lon: +x.lon }));
    }
  }
  let searchSeq = 0, searchTimer = null;
  async function search() {
    const q = $("q").value.trim(), seq = ++searchSeq;
    $("qClear").style.display = q ? "block" : "none";
    if (q.length < 3) { $("results").style.display = "none"; return; }
    let res;
    try { res = await geocode(q); } catch (e) { if (seq === searchSeq) info("Suche nicht möglich. Internetverbindung prüfen."); return; }
    if (seq !== searchSeq) return;
    if (!res.length) { info("Nichts gefunden."); return; }
    const box = $("results"), f = kp.fix();
    box.innerHTML = "";
    for (const r of res) {
      const b = document.createElement("button"), s = document.createElement("small");
      b.textContent = r.name;
      const km = f ? (KP.haversine(f.lat, f.lon, r.lat, r.lon) / 1000).toFixed(1).replace(".", ",") + " km · " : "";
      s.textContent = km + r.sub;
      b.append(s);
      b.onclick = () => { $("q").blur(); navigateTo(r); };
      box.append(b);
    }
    box.style.display = "block";
  }

  // ---------- Laufende Navigation (1x pro Sekunde) ----------
  const fmtDist = (m) => (m >= 1000 ? (m / 1000).toFixed(m >= 10000 ? 0 : 1).replace(".", ",") + " km" : Math.max(10, Math.round(m / 10) * 10) + " m");
  function speak(t) {
    if (!voice || !window.speechSynthesis) return;
    try { const u = new SpeechSynthesisUtterance(t); u.lang = "de-DE"; u.rate = 1.05; speechSynthesis.speak(u); } catch (e) {}
  }

  let drawn = null;
  function update(now, fresh) {
    const f = kp.fix(), v = kp.speed(), p = kp.power();
    const h = kp.hr();
    $("liveSpd").textContent = (v * 3.6).toFixed(1);
    $("livePow").textContent = p != null ? Math.round(p) : "–";
    $("liveHr").textContent = h != null ? Math.round(h) : "–";
    if (!fresh || !f) return;
    if (lastPos && v > 1.5 && KP.haversine(lastPos.lat, lastPos.lon, f.lat, f.lon) > 3) heading = KP.bearing(lastPos.lat, lastPos.lon, f.lat, f.lon);
    lastPos = { lat: f.lat, lon: f.lon };
    // Karte nur anfassen, wenn sie zu sehen ist und sich die Position wirklich geändert hat (spart Akku)
    if (map && kp.view() === "map-view" && (!drawn || drawn.h !== heading || KP.haversine(drawn.lat, drawn.lon, f.lat, f.lon) > 1.5)) {
      drawn = { lat: f.lat, lon: f.lon, h: heading };
      if (!map.hasLayer(me)) me.addTo(map);
      me.setLatLng([f.lat, f.lon]);
      const el = me.getElement();
      if (el) el.firstChild.style.transform = `rotate(${heading}deg)`;
      if (firstFix) { firstFix = false; map.setView([f.lat, f.lon], 16); }
      else if (follow) map.panTo([f.lat, f.lon], { animate: true, duration: 0.8 });
    }
    if (!route) return;

    let pr = KP.project(route, f.lat, f.lon, prog, 50, 300);
    if (pr.off > 60) pr = KP.project(route, f.lat, f.lon, 0, 0, Infinity);
    prog = pr.prog; off = pr.off;
    const rest = Math.max(0, route.total - prog);

    // Route verlassen?
    offCount = off > 50 ? offCount + 1 : 0;
    if (offCount >= 8 && route.kind === "ziel" && Date.now() - lastReroute > 20000) {
      lastReroute = Date.now(); offCount = 0;
      $("turnDist").textContent = "Neue Route"; $("turnText").textContent = "wird berechnet …";
      navigateTo(route.dest, true);
      return;
    }

    // Nächster Hinweis
    let i = route.steps.findIndex((s) => s.d > prog - 15);
    if (i < 0) i = route.steps.length - 1;
    const st = route.steps[i], dist = st.d - prog;
    if (rest < 25) {
      $("turnIcon").innerHTML = ICON_FLAG; $("turnDist").textContent = "Angekommen"; $("turnText").textContent = route.dest ? route.dest.name : "Ziel erreicht";
      if (!arrivedAt) { arrivedAt = Date.now(); speak("Ziel erreicht"); }
      else if (Date.now() - arrivedAt > 12000) setRoute(null);
    } else if (offCount >= 4) {
      $("turnIcon").innerHTML = arrow(0); $("turnDist").textContent = fmtDist(off); $("turnText").textContent = "neben der Route";
    } else {
      $("turnIcon").innerHTML = st.icon;
      $("turnDist").textContent = dist < 25 ? "Jetzt" : fmtDist(dist);
      $("turnText").textContent = st.text;
      if (dist < 300 && dist > 120 && !spoken[i + "a"]) { spoken[i + "a"] = 1; speak(`In ${Math.round(dist / 50) * 50} Metern ${st.say}`); }
      if (dist < 45 && !spoken[i + "b"]) { spoken[i + "b"] = 1; speak(st.say); }
    }
    const vEta = v > 3 ? 0.5 * v + 0.5 * 6.1 : 6.1, secs = rest / vEta, eta = new Date(Date.now() + secs * 1000);
    $("routeKm").textContent = fmtDist(rest);
    if (prof) $("rpPos").setAttribute("x1", (prog / route.total * 100).toFixed(1)), $("rpPos").setAttribute("x2", (prog / route.total * 100).toFixed(1));
    if (rain && Date.now() - rain.at > 15 * 60000) checkRain(v);
    const wk = (() => { const e = kp.env(); return e.manual || e.auto ? Math.round(e.ws) + "|" + Math.round(e.wd / 10) + "|" + kp.group() : ""; })(); if (wk !== windKey) drawSegments();
    $("routeEta").textContent = `${Math.max(1, Math.round(secs / 60))} min · an ${String(eta.getHours()).padStart(2, "0")}:${String(eta.getMinutes()).padStart(2, "0")}`;
  }

  // ---------- Regenradar: Zeitleiste über die letzten 2 Stunden + Legende ----------
  let frames = [], frameIdx = 0, radarHost = "", radarLayers = {}, radarPlay = null;
  const hhmm = (t) => { const d = new Date(t * 1000); return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0"); };
  // RainViewer liefert nur alle 10 Minuten ein Bild. Damit der Verlauf nicht springt, wird zwischen zwei
  // Bildern stufenlos überblendet: x = 2,3 heißt 70 % Bild 2 und 30 % Bild 3.
  const radarLayer = (fr) => radarLayers[fr.path] || (radarLayers[fr.path] = L.tileLayer(`${radarHost}${fr.path}/256/{z}/{x}/{y}/2/1_1.png`, { opacity: 0, maxNativeZoom: 7, maxZoom: 19, zIndex: 5 }).addTo(map));
  function showFrame(x) {
    if (!frames.length) return;
    frameIdx = Math.max(0, Math.min(frames.length - 1, x));
    const i = Math.floor(frameIdx), f = +(frameIdx - i).toFixed(3), a = frames[i], b = frames[Math.min(i + 1, frames.length - 1)];
    // Bilder bleiben geladen (unsichtbar), damit das Verschieben flüssig ist
    radarLayer(a); if (f > 0) radarLayer(b);
    for (const p in radarLayers) radarLayers[p].setOpacity(p === a.path ? (f > 0 ? 0.7 * Math.min(1, 1.6 * (1 - f)) : 0.7) : f > 0 && p === b.path ? 0.7 * Math.min(1, 1.6 * f) : 0);
    const t = a.time + f * (b.time - a.time), ago = Math.round((frames[frames.length - 1].time - t) / 60);
    $("radarLbl").textContent = `Regenradar ${hhmm(t)} Uhr`;
    $("radarAgo").textContent = ago ? `vor ${ago} min` : "aktuell";
    $("radarSlider").value = frameIdx;
  }
  async function loadRadar() {
    try {
      const j = await (await fetch("https://api.rainviewer.com/public/weather-maps.json")).json();
      const atEnd = !frames.length || frameIdx === frames.length - 1, shownTime = frames.length ? frames[Math.round(frameIdx)].time : 0;
      radarHost = j.host; frames = j.radar.past;
      // nicht mehr gültige Bilder entfernen
      for (const p in radarLayers) if (!frames.some((f) => f.path === p)) { radarLayers[p].remove(); delete radarLayers[p]; }
      $("radarSlider").max = frames.length - 1;
      $("radarFrom").textContent = hhmm(frames[0].time);
      $("radarTo").textContent = hhmm(frames[frames.length - 1].time);
      let i = frames.length - 1;
      if (!atEnd) { i = frames.findIndex((f) => f.time >= shownTime); if (i < 0) i = frames.length - 1; }
      showFrame(i);
      $("radarBox").classList.remove("err");
    } catch (e) { $("radarLbl").textContent = "Regenradar nicht erreichbar"; $("radarAgo").textContent = ""; $("radarBox").classList.add("err"); }
    $("radarBox").style.display = "block";
  }
  function stopPlay() { clearInterval(radarPlay); radarPlay = null; $("radarPlay").textContent = "▶"; }
  function togglePlay() {
    if (radarPlay) { stopPlay(); return; }
    $("radarPlay").textContent = "❚❚";
    if (frameIdx >= frames.length - 1) showFrame(0);
    for (const fr of frames) radarLayer(fr);      // alle Bilder vorab laden, damit das Abspielen nicht stockt
    radarPlay = setInterval(() => { if (frameIdx >= frames.length - 1) stopPlay(); else showFrame(Math.min(frames.length - 1, +(frameIdx + 0.1).toFixed(2))); }, 70);
  }
  function toggleRadar() {
    const on = !$("radarBtn").classList.contains("on");
    $("radarBtn").classList.toggle("on", on);
    clearInterval(radarTimer); stopPlay();
    if (on) { loadRadar(); radarTimer = setInterval(loadRadar, 5 * 60000); }
    else { for (const p in radarLayers) radarLayers[p].remove(); radarLayers = {}; frames = []; $("radarBox").style.display = "none"; }
  }

  // ---------- Bedienung ----------
  $("q").addEventListener("input", () => { clearTimeout(searchTimer); searchTimer = setTimeout(search, 350); });
  $("q").addEventListener("keydown", (e) => { if (e.key === "Enter") { clearTimeout(searchTimer); search(); } });
  $("qClear").onclick = () => { $("q").value = ""; $("qClear").style.display = "none"; $("results").style.display = "none"; };
  $("routeStop").onclick = () => setRoute(null);
  $("locBtn").onclick = () => { follow = true; $("locBtn").classList.add("on"); const f = kp.fix(); if (f && map) map.setView([f.lat, f.lon], Math.max(map.getZoom(), 15)); };
  $("radarBtn").onclick = toggleRadar;
  $("radarSlider").oninput = (e) => { stopPlay(); showFrame(+e.target.value); };
  $("radarPlay").onclick = togglePlay;
  $("gpxBtn").onclick = () => $("gpxFile").click();
  $("gpxFile").onchange = (e) => { const file = e.target.files[0]; if (file) file.text().then(loadGpx); e.target.value = ""; };
  $("voice").checked = voice;
  $("voice").onchange = () => { voice = $("voice").checked; kp.store.set("kp_voice", voice); if (voice) speak("Ansagen eingeschaltet"); };
  document.addEventListener("kp:view", (e) => {
    $("app").className = "v-" + e.detail;
    if (e.detail !== "map-view") return;
    loadLeaflet().then(() => {
      initMap();
      if (map) { drawn = null; setTimeout(() => { map.invalidateSize(); const p = kp.fix(); if (p && follow && !firstFix) map.setView([p.lat, p.lon], map.getZoom(), { animate: false }); }, 50); drawSegments(); }
    }).catch((err) => kp.logErr("Karte", err));
  });
  setTimeout(() => loadLeaflet().catch(() => {}), 1500);
  kp.hooks.push(update);
  // viele Segmente kurz nacheinander: nur einmal neu zeichnen, und nur wenn die Karte zu sehen ist
  let segDraw = null;
  kp.onSegs(() => { if (!map || segDraw) return; segDraw = setTimeout(() => { segDraw = null; drawSegments(); }, 300); });
  kp.awake.push(() => !!route);
  $("roundBtn").onclick = () => { if (!map) return; showRound(); };
  $("heatBtn").onclick = () => { if (map) toggleHeat(); };
  window.__nav = { toggleHeat, prof: () => prof, rain: () => rain, checkRain, drawSegments, segStyles: () => segStyles, showSeg, showRound, navigateTo, loadGpx, route: () => route, state: () => ({ prog, off, offCount }) };
})();
