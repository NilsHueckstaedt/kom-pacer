// End-to-End-Tests im emulierten iPhone (Playwright/Chromium).
//   node web/tests/e2e.js            alle Tests
//   node web/tests/e2e.js --online   zusätzlich Tests gegen die echten Karten-/Routing-/Radar-Dienste
// Jeder Test nennt die Anforderung(en) aus docs/SPEC.md, die er abdeckt.
const { chromium, devices } = require("playwright");
const fs = require("fs"), path = require("path"), http = require("http");
require("../core.js");
const KP = globalThis.KP, WEB = path.join(__dirname, ".."), ROOT = path.join(WEB, "..");
const ONLINE = process.argv.includes("--online");
const SHOTS = path.join(WEB, "screenshots");

// ---------- Hilfen ----------
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".webmanifest": "application/manifest+json" };
const server = http.createServer((req, res) => {
  const f = path.join(WEB, decodeURIComponent(req.url.split("?")[0]).replace(/^\/$/, "/index.html"));
  if (!f.startsWith(WEB) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": MIME[path.extname(f)] || "application/octet-stream" });
  fs.createReadStream(f).pipe(res);
});
const cat = JSON.parse(fs.readFileSync(path.join(ROOT, "segments/katalog.json")));
function rawSeg(id) {
  const gpx = fs.readFileSync(path.join(ROOT, `segments/${id}.gpx`), "utf8");
  const pts = [...gpx.matchAll(/lat="([-\d.]+)" lon="([-\d.]+)"><ele>([-\d.]+)/g)].map((m) => [+m[1], +m[2], +m[3]]);
  return { id, name: cat[id].name, kom: cat[id].kom_time_s, dist: cat[id].distance_m, pts };
}
const results = [];
function check(req, name, ok, detail) {
  results.push({ req, name, ok: !!ok, detail });
  console.log(`${ok ? "  ok  " : "FEHLER"} [${req}] ${name}${detail ? "  – " + detail : ""}`);
}
// Bluetooth-Attrappen: Powermeter (Leistung + Kurbelumdrehungen 90/min) und Pulsgurt
function mockSensors(watts, bpm) {
  const mk = (fill, ms) => { const ch = new EventTarget(); ch.startNotifications = async () => setInterval(() => { ch.value = fill(); ch.dispatchEvent(new Event("characteristicvaluechanged")); }, ms); return ch; };
  let revs = 0, tm = 0;
  const pm = mk(() => { const dv = new DataView(new ArrayBuffer(8)); dv.setUint16(0, 0x20, true); dv.setInt16(2, watts, true); revs += 1; tm = (tm + 683) % 65536; dv.setUint16(4, revs, true); dv.setUint16(6, tm, true); return dv; }, 667);
  const hrm = mk(() => { const dv = new DataView(new ArrayBuffer(2)); dv.setUint8(0, 0); dv.setUint8(1, bpm); return dv; }, 1000);
  const dev = (name, ch) => { const d = new EventTarget(); d.name = name; d.gatt = { connect: async () => ({ getPrimaryService: async () => ({ getCharacteristic: async () => ch }) }) }; return d; };
  Object.defineProperty(navigator, "bluetooth", { value: { requestDevice: async (o) => (o.filters[0].services[0] === "heart_rate" ? dev("Pulsgurt", hrm) : dev("Powermeter", pm)) }, configurable: true });
}
// Externe Dienste abschalten bzw. nachbilden, damit die Tests ohne Internet reproduzierbar sind
async function offline(page, routeCoords) {
  await page.route(/tile\.openstreetmap\.org|tilecache\.rainviewer\.com/, (r) => r.fulfill({ contentType: "image/png", body: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64") }));
  await page.route(/www\.strava\.com\/api\/v3\/(segments|athlete|activities)/, (r) => r.fulfill({ contentType: "application/json", body: /explore/.test(r.request().url()) ? '{"segments":[]}' : "[]" }));
  await page.route(/api\.open-meteo\.com/, (r) => {
    if (!/hourly=/.test(r.request().url())) return r.fulfill({ contentType: "application/json", body: JSON.stringify({ current: { temperature_2m: 8, surface_pressure: 1005, wind_speed_10m: 4, wind_direction_10m: 270 } }) });
    // Vorhersage: sechs Tage, jeden Tag Wind aus einer anderen Richtung
    const h = { time: [], wind_speed_10m: [], wind_direction_10m: [], temperature_2m: [], precipitation_probability: [] }, d0 = new Date(); d0.setHours(0, 0, 0, 0);
    for (let i = 0; i < 144; i++) { const d = new Date(d0.getTime() + i * 3600000), p = (n) => String(n).padStart(2, "0");
      h.time.push(`${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:00`); h.wind_speed_10m.push(6); h.wind_direction_10m.push([270, 90, 0, 180, 45, 315][Math.floor(i / 24)]); h.temperature_2m.push(8); h.precipitation_probability.push(i < 48 ? 60 : 10); }
    h.wind_speed_10m = h.wind_speed_10m.map((x, i) => (global.__wxDay && i < 48 ? global.__wxDay.ws : x)); if (global.__wxDay) for (let i = 0; i < 48; i++) { h.temperature_2m[i] = global.__wxDay.tc; h.precipitation_probability[i] = global.__wxDay.rain; }
    const iso = (hh) => { const d = new Date(d0.getTime() + hh * 3600000), p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
    r.fulfill({ contentType: "application/json", body: JSON.stringify({ hourly: h, daily: /daily=/.test(r.request().url()) ? { sunrise: [iso(0.1)], sunset: [iso(23.9)] } : undefined }) });
  });
  await page.route(/api\.rainviewer\.com/, (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ host: "https://tilecache.rainviewer.com",
    radar: { past: [0, 1, 2, 3].map((k) => ({ time: 1798578000 + k * 600, path: "/v2/radar/test" + k })) } }) }));
  await page.route(/photon\.komoot\.io/, (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ features: [
    { properties: { name: "Testziel", city: "Teststadt", country: "Deutschland" }, geometry: { coordinates: routeCoords[routeCoords.length - 1] } }] }) }));
  await page.route(/routing\.openstreetmap\.de/, (r) => {
    // Route ab der angefragten Startposition: bei Neuberechnung direkt zum Ziel
    const m = r.request().url().match(/driving\/([-\d.]+),([-\d.]+);/), from = [+m[1], +m[2]];
    const near = KP.haversine(from[1], from[0], routeCoords[0][1], routeCoords[0][0]) < 30;
    const coords = near ? routeCoords : [from, routeCoords[routeCoords.length - 1]];
    const steps = near
      ? [{ distance: 300, name: "Startweg", maneuver: { type: "depart" } }, { distance: 400, name: "Testallee", maneuver: { type: "turn", modifier: "left" } },
         { distance: 0, name: "", maneuver: { type: "arrive" } }]
      : [{ distance: 500, name: "", maneuver: { type: "depart" } }, { distance: 0, name: "", maneuver: { type: "arrive" } }];
    r.fulfill({ contentType: "application/json", body: JSON.stringify({ code: "Ok", routes: [{ geometry: { coordinates: coords }, legs: [{ steps }] }] }) });
  });
}
async function newPage(browser, geo, init) {
  const ctx = await browser.newContext({ ...devices["iPhone 14"], serviceWorkers: "block", permissions: ["geolocation"], geolocation: { ...geo, accuracy: 5 } });
  const page = await ctx.newPage();
  page.errs = [];
  page.on("pageerror", (e) => page.errs.push(e.message));
  // Die Tagesübersicht geht in den Prüfungen nicht von selbst auf – außer dort, wo genau das geprüft wird (F90)
  await page.addInitScript(() => { if (!sessionStorage.getItem("kp_t_day")) { const d = new Date(), p = (n) => String(n).padStart(2, "0"); localStorage.setItem("kp_dayseen", JSON.stringify(`${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`)); } });
  if (init) await page.addInitScript(init.fn, init.arg);
  return { ctx, page };
}
// Menü öffnen und alle Abschnitte aufklappen
const menu = async (page) => { await page.click('#tabs button[data-v="setup"]'); await page.evaluate(() => document.querySelectorAll("#setup details").forEach((d) => { d.open = true; })); };
const txt = (page, id) => page.textContent("#" + id);
const num = async (page, id) => parseFloat((await txt(page, id)).replace(",", "."));

// ---------- Tests ----------
// Lage der Blöcke im KOM-Reiter: nichts überlagert sich, die Liste liegt unter der Live-Anzeige
const RIDE_LAYOUT = () => { const vis = ["segname", "targetBox", "komCard", "komNext", "wind", "status"].map((i) => document.getElementById(i)).filter((e) => e.offsetParent && e.getBoundingClientRect().height > 0).map((e) => e.getBoundingClientRect()).sort((a, b) => a.top - b.top);
    const live = rideLive.getBoundingClientRect(), v = ride.getBoundingClientRect(), can = komCanWrap.getBoundingClientRect();
    return { n: vis.length, clash: vis.some((r, i) => i && r.top < vis[i - 1].bottom - 1), inside: vis.every((r) => r.bottom <= live.bottom + 1), below: can.top >= live.bottom - 1 && can.top >= v.bottom - 20, scroll: ride.scrollHeight > ride.clientHeight }; };
let layApproach = null;
async function testBikeComputerAndKom(browser) {
  console.log("\nFahrradcomputer, Sensoren, Aufzeichnung, KOM-Anzeige");
  const raw = rawSeg("33088683"), seg = KP.buildSegment(raw);
  const b0 = seg.secs[0].b * Math.PI / 180, mLat = 1 / 111320, mLon = 1 / (111320 * seg.cosLat);
  const at = (pos) => {
    if (pos < 0) return { latitude: seg.lat[0] + pos * Math.cos(b0) * mLat, longitude: seg.lon[0] + pos * Math.sin(b0) * mLon };
    if (pos <= seg.total) return { latitude: KP.interp(seg.d, seg.lat, pos), longitude: KP.interp(seg.d, seg.lon, pos) };
    const n = seg.lat.length - 1, be = seg.secs[seg.secs.length - 1].b * Math.PI / 180;
    return { latitude: seg.lat[n] + (pos - seg.total) * Math.cos(be) * mLat, longitude: seg.lon[n] + (pos - seg.total) * Math.sin(be) * mLon };
  };
  const { ctx, page } = await newPage(browser, at(-250), { fn: (r) => { localStorage.setItem("kp_segs", JSON.stringify(r)); }, arg: [raw, rawSeg("7761614")] });
  await page.addInitScript(`(${mockSensors})(410, 171)`);
  await offline(page, [[13, 52], [13.001, 52]]);
  await page.goto(URL);
  await menu(page);
  await page.click("#ble"); await page.click("#bleHr"); await page.waitForTimeout(400);
  check("F3", "Powermeter und Pulsgurt lassen sich verbinden", /Verbunden/.test(await txt(page, "bleHint")) && /Verbunden/.test(await txt(page, "hrHint")));
  await page.click('#tabs button[data-v="dash"]');
  await page.click("#recBtn");
  const V = 11;
  let pos = -250, sawDash = null, sawKom = null, viewAtStart = null;
  for (let i = 0; i < 82; i++) {
    await ctx.setGeolocation({ ...at(pos), accuracy: 5 });
    await page.waitForTimeout(1000);
    pos += V;
    if (i === 12) {
      sawDash = { spd: await num(page, "spd"), pow: await num(page, "dPow"), hr: await num(page, "dHr"), cad: await num(page, "dCad"), strip: await txt(page, "komStrip"),
        kom: await page.evaluate(() => ({ name: segname.textContent, badge: komBadge.textContent, when: komWhen.textContent, len: kLen.textContent, grade: kGrade.textContent, kom: kKom.textContent, need: +kNeed.textContent, meta: komMeta.textContent, next: komNext.textContent, soll: +target.textContent })) };
      await page.screenshot({ path: path.join(SHOTS, "daten.png") });
      await page.click('#tabs button[data-v="ride"]'); await page.screenshot({ path: path.join(SHOTS, "kom-anfahrt.png") }); layApproach = await page.evaluate(RIDE_LAYOUT); await page.evaluate(() => { (window.__subs = window.__subs || []).push(sub.textContent); if (komTac.textContent) window.__tac = komTac.textContent; window.__mk = mapKom.style.display !== "none" && mapKomA.textContent + " | " + mapKomB.textContent; }); await page.click('#tabs button[data-v="dash"]');
    }
    if (i === 40) {
      sawKom = await page.evaluate(() => ({ view: document.querySelector(".view.on").id, state: __kp.S.state, soll: +target.textContent, ist: +ist.textContent, lbl: istLbl.textContent, rest: rest.textContent, needle: parseFloat(needle.style.left), badge: komBadge.textContent, when: komWhen.textContent, sbL: sbL.textContent, sbR: sbR.textContent, sbOn: segBar.offsetHeight > 20, grid: komGrid.offsetHeight, fill: sbFill.className, clash: (() => { const a = segBar.getBoundingClientRect(), b = row.getBoundingClientRect(), c = komCard.getBoundingClientRect(); return a.top < b.bottom - 1 || c.top < a.bottom - 1 || c.bottom > innerHeight; })(),
        live: getComputedStyle(live).display === "none" ? "versteckt" : livePow.textContent + "/" + liveHr.textContent }));
      await page.screenshot({ path: path.join(SHOTS, "kom.png") });
    }
  }
  check("F1", "Geschwindigkeit aus GPS (soll 39,6 km/h)", Math.abs(sawDash.spd - V * 3.6) < 4, sawDash.spd + " km/h");
  check("F3", "Leistung, Puls, Trittfrequenz werden angezeigt", sawDash.pow === 410 && sawDash.hr === 171 && Math.abs(sawDash.cad - 90) <= 1, `${sawDash.pow} W, ${sawDash.hr} bpm, ${sawDash.cad} U/min`);
  check("F6", "Hinweis auf nächstes KOM-Segment mit Entfernung", /KOM-Start in \d+ m/.test(sawDash.strip), sawDash.strip);
  check("F28", "Leistung und Puls bleiben auf dem KOM-Bildschirm sichtbar", sawKom.live === "410/171", sawKom.live);
  const k = sawDash.kom;
  check("N10", "KOM-Reiter bei der Anfahrt: Karte zum nächsten KOM, Start-Leistung und Folgesegmente überlagern sich nicht", !!layApproach && layApproach.n >= 4 && !layApproach.clash && layApproach.inside && layApproach.below, layApproach ? `${layApproach.n} sichtbare Blöcke` : "nicht gesehen");
  const st1 = await page.evaluate(() => { const seg = __kp.segs()[0], bt = __kp.bestTrace(seg.id), n0 = __kp.segBrief(seg), need0 = parseInt(n0.need || n0.w || "0");
    const i0 = Math.round(__kp.segInfo ? 0 : 0); const before = +kNeed.textContent || 0; __kp.setGroup(true); const tacG = __kp.segTactic(seg), g = __kp.group(), pctG = __kp.segBrief(seg).pct; __kp.setGroup(false); const pct0 = __kp.segBrief(seg).pct;
    localStorage.setItem("kp_grp", JSON.stringify("2020-01-01")); const old = __kp.group(); localStorage.setItem("kp_grp", JSON.stringify(""));
    return { tac: window.__tac, bt: bt && { t: bt.t, n: bt.d.length, last: bt.d[bt.d.length - 1], total: Math.round(seg.total), mono: bt.d.every((x, i) => i === 0 || x >= bt.d[i - 1]), w: bt.w.filter((x) => x === 410).length }, g, pctG, pct0, old, tacG,
      spark: pwSpark.style.display !== "none" && pwLine.getAttribute("points").split(" ").length, sparkLbl: pwSpark.getAttribute("aria-label") }; });
  check("F69", "Geist-Fahrer: im Segment steht der Abstand in Metern zum KOM (ohne eigenen Versuch) und der Stand zum Plan; der Versuch wird als Spur gespeichert", /^(Im Plan|\d+(,\d)? s (vor|hinter) dem Plan)$/.test(sawKom.sbL) && /^(Gleichauf mit dem KOM|\d+ m (vor|hinter) dem KOM)$/.test(sawKom.sbR) && st1.bt && st1.bt.n >= 10 && st1.bt.mono && st1.bt.last === st1.bt.total && st1.bt.w >= 5, `${sawKom.sbL} · ${sawKom.sbR} · Spur ${st1.bt ? st1.bt.n : 0} Punkte`);
  check("F70", "Segment-Ansicht: ein Balken zeigt vor oder hinter dem Plan, Nebenwerte sind ausgeblendet, nichts überlagert sich", sawKom.sbOn && sawKom.grid === 0 && /^(ok|bad)$/.test(sawKom.fill) && !sawKom.clash, `Balken ${sawKom.fill}, Raster ${sawKom.grid}px`);
  check("F71", "Taktik vor dem Segment: Ziel-Leistung je Abschnitt mit Grund oder gleichmäßig, dazu der Schluss", /^Taktik: (gleichmäßig \d+ W\.|Anfang \d+ W.*, Mitte \d+ W.*, Schluss \d+ W.*\.) (Letzte 200 m|Am Ende) alles geben\./.test(st1.tac || ""), st1.tac);
  check("F72", "Gruppen-Modus: im Windschatten sinkt die nötige Leistung; er gilt nur für den Tag, an dem er eingeschaltet wurde", st1.g === true && st1.pctG < st1.pct0 && st1.old === false, `${st1.pct0} % allein → ${st1.pctG} % in der Gruppe`);
  check("F73", "Daten-Reiter zeigt den Leistungsverlauf der letzten Minuten als Linie", st1.spark >= 10 && /zuletzt 410 Watt/.test(st1.sparkLbl || ""), `${st1.spark} Punkte · ${st1.sparkLbl}`);
  const fl = await page.evaluate(() => ({ said: __kp.said.filter((x) => /^Jetzt beschleunigen auf \d+$/.test(x)).length, subs: window.__subs || [], res: __kp.reserve(), bar: resBar.style.display !== "none" && resTxt.textContent, cp: __kp.cpModel() }));
  check("F59", "Fliegender Start: vor dem Segment nennt die App das Tempo an der Linie und den Zeitgewinn, sagt das Beschleunigen an; passt das Tempo, steht das da", (fl.subs.some((x) => /^Anlauf: mit \d+ km\/h über die Linie spart \d+,\d s/.test(x)) || fl.subs.some((x) => /^Tempo passt/.test(x))) && fl.said <= 1, fl.subs.slice(0, 2).join(" | ") + ` · ${fl.said} Ansage(n)`);
  check("F60", "Kraftreserve: sinkt oberhalb der Dauerleistung (410 W bei 250 W), steht als Balken unter der Leistung und im Segment neben dem Ziel", fl.res && fl.res.pct < 100 && fl.res.cp === 250 && /^Reserve \d+ %$/.test(fl.bar || ""), fl.res ? `Reserve ${fl.res.pct} %` : "–");
  const mp = await page.evaluate(async () => { document.querySelector('#tabs button[data-v="map-view"]').click(); await new Promise((r) => setTimeout(r, 900)); const st = __nav.segStyles(), b = st.map((x) => __kp.segBrief(__kp.segs().find((q) => q.id === x.id)).cls);
    const o = { mk: window.__mk, st, match: st.length > 0 && st.every((x, i) => x.cls === b[i] && x.col === { ok: "#1f9d55", warn: "#e08a00", bad: "#8e8e93" }[x.cls]), leg: localStorage.getItem("kp_leg"), np: dNp.textContent, kj: dKj.textContent, ah: dAvgH.textContent, rows: document.querySelectorAll("#tripSub > div").length };
    document.querySelector('#tabs button[data-v="dash"]').click(); await new Promise((r) => setTimeout(r, 400)); const tb = tripBox.getBoundingClientRect(), cut = [...document.querySelectorAll("#tripSub > div")].some((d) => d.getBoundingClientRect().bottom > tb.bottom + 1); const inner = [...document.querySelectorAll("#nowRow > div")].some((c) => [...c.children].some((x) => x.offsetParent && x.getBoundingClientRect().bottom > c.getBoundingClientRect().bottom + 1));
    return Object.assign(o, { why: [cut, inner, nowRow.getBoundingClientRect().bottom > tb.top + 1, spdBox.getBoundingClientRect().bottom > nowRow.getBoundingClientRect().top + 1].join(), cut: cut || inner || nowRow.getBoundingClientRect().bottom > tb.top + 1 || spdBox.getBoundingClientRect().bottom > nowRow.getBoundingClientRect().top + 1 }); });
  await page.screenshot({ path: path.join(SHOTS, "daten.png") });
  const pgT = await page.evaluate(async () => { const o = { p1: __kp.page(), hid1: page2.offsetHeight }; spdBox.click(); await new Promise((r) => setTimeout(r, 1200));
    o.p2 = __kp.page(); o.cells = [...document.querySelectorAll("#page2 > div")].map((c) => c.querySelector(".v").textContent + " " + c.querySelector(".lbl").textContent); o.nowHidden = nowRow.offsetHeight === 0 && tripBox.offsetHeight === 0;
    const pr = page2.getBoundingClientRect(), chip = komChip.getBoundingClientRect(); o.fits = pr.bottom <= chip.top + 1 && pr.top >= spdBox.getBoundingClientRect().bottom - 1 && [...document.querySelectorAll("#page2 .v")].every((v) => v.scrollWidth <= v.parentNode.clientWidth + 1);
    pg5.value = "clock"; pg5.dispatchEvent(new Event("change")); await new Promise((r) => setTimeout(r, 1100)); o.last = document.querySelectorAll("#page2 > div")[5].textContent; o.saved = JSON.parse(localStorage.getItem("kp_pg2"))[5] + "/" + localStorage.getItem("kp_pg");
    window.__shot2 = true; return o; });
  await page.screenshot({ path: path.join(SHOTS, "daten-seite2.png") });
  await page.evaluate(() => { spdBox.click(); pg5.value = "time"; pg5.dispatchEvent(new Event("change")); });
  check("F84", "Eigene Datenseite: Tipp auf das Tempo wechselt zur zweiten Seite mit sechs wählbaren Werten; die Auswahl im Menü wirkt sofort und bleibt gespeichert", pgT.p1 === 1 && pgT.hid1 === 0 && pgT.p2 === 2 && pgT.cells.length === 6 && /^410 Watt · 3 s$/.test(pgT.cells[0]) && /^171 Puls$/.test(pgT.cells[1]) && /^\d+ NP Watt$/.test(pgT.cells[3]) && pgT.nowHidden && pgT.fits && /^\d\d:\d\dUhrzeit$/.test(pgT.last) && pgT.saved === "clock/2", pgT.cells.join(" | "));
  const mp2 = await page.evaluate(async () => { document.querySelector('#tabs button[data-v="map-view"]').click(); await new Promise((r) => setTimeout(r, 120));
    const pins = [...document.querySelectorAll(".windPin")], seg = __kp.segs(), e = __kp.env(), r = __kp.rider(), exp = seg.map((x) => { const h = __kp.segInfo(x, r, e).hw; return h <= -0.7 ? "ok" : h >= 0.7 ? "bad" : "mid"; });
    const enc = (pts) => { let o = "", pl = 0, pn = 0; for (const [la, lo] of pts) { for (const [v, pv] of [[Math.round(la * 1e5), pl], [Math.round(lo * 1e5), pn]]) { let d = (v - pv) << 1; if (v - pv < 0) d = ~d; while (d >= 0x20) { o += String.fromCharCode((0x20 | (d & 0x1f)) + 63); d >>= 5; } o += String.fromCharCode(d + 63); } pl = Math.round(la * 1e5); pn = Math.round(lo * 1e5); } return o; };
    localStorage.removeItem("kp_heat"); const empty = __nav.toggleHeat(); localStorage.setItem("kp_heat", JSON.stringify([enc([[52.40, 13.05], [52.41, 13.06], [52.42, 13.05]]), enc([[52.40, 13.05], [52.405, 13.07]])]));
    const on = __nav.toggleHeat(), cls = heatBtn.classList.contains("on"), msg = toast.textContent, canv = !!document.querySelector("#map canvas"); const off = __nav.toggleHeat();
    const o = { pins: pins.length, segs: seg.length, cls: pins.map((p) => p.className.match(/ok|bad|mid/)[0]), exp, rot: pins[0] ? pins[0].firstChild.style.transform : "", wd: e.wd, empty, on, cls2: cls, msg, canv, off, after: heatBtn.classList.contains("on") };
    document.querySelector('#tabs button[data-v="dash"]').click(); return o; });
  check("F74", "Wind-Pfeile auf der Karte: jedes Segment trägt einen Pfeil in Windrichtung, grün wenn der Wind hilft, rot wenn er bremst", mp2.pins === mp2.segs && mp2.pins > 0 && mp2.cls.join() === mp2.exp.join() && mp2.rot === `rotate(${Math.round(mp2.wd + 180)}deg)`, `${mp2.pins} Pfeile: ${mp2.cls.join("/")}`);
  check("F75", "Meine Fahrten: Knopf blendet die Verläufe aus Strava ein und wieder aus; ohne Daten kommt ein Hinweis", mp2.empty === 0 && mp2.on === 2 && mp2.cls2 && mp2.canv && /^2 Fahrten eingeblendet/.test(mp2.msg) && mp2.off === 0 && !mp2.after, mp2.msg);
  check("F63", "Karte während der Fahrt: Segmente sind nach Machbarkeit gefärbt, ein Hinweis nennt den nächsten KOM mit Entfernung und nötiger Leistung", mp.match && mp.leg === "true" && /^KOM in \d+ m \| Radbrücke.* · \d+ W nötig$/.test(mp.mk || ""), `${mp.st.map((x) => x.cls).join("/")} · ${mp.mk}`);
  check("F64", "Daten-Reiter zeigt zusätzlich gewichtete Leistung (NP), Arbeit und Ø Puls, ohne dass etwas abgeschnitten wird", mp.rows === 6 && /^\d+$/.test(mp.np) && +mp.np >= 300 && /^\d+$/.test(mp.kj) && mp.ah === "171" && !mp.cut, `NP ${mp.np} W · ${mp.kj} kJ · Ø Puls ${mp.ah}` + (mp.cut ? " · Überlagerung: " + mp.why : ""));
  check("F31", "KOM-Reiter vor dem Segment: Name, Entfernung und Zeit bis zum Start", /^Radbrücke/.test(k.name) && k.badge === "Nächster KOM" && /^in \d+ m · 0:\d\d min · ↑ (N|NO|O|SO|S|SW|W|NW)$/.test(k.when) && k.soll > 200, `${k.badge} ${k.when}`);
  check("F31", "Daten zum nächsten KOM: Länge, Steigung, KOM-Zeit, nötige Leistung und Tempo", /^6\d0 m$/.test(k.len) && /^[+−]\d,\d %$/.test(k.grade) && k.kom === "0:57" && k.need > 300 && k.need < 650 && /Ø \d\d,\d km\/h nötig/.test(k.meta), `${k.len} · ${k.grade} · KOM ${k.kom} · ${k.need} W · ${k.meta}`);
  check("F31", "Der übernächste KOM steht darunter", /^Danach: Von der Kuh zum Reiher[\d, ]+km · KOM 1:12$/.test(k.next), k.next);
  check("F31", "Im Segment: gefahrene Zeit, KOM-Zeit und voraussichtliche Zielzeit", sawKom.badge === "Im Segment" && /^0:\d\d von 0:57 → Ziel 0:\d\d$/.test(sawKom.when), sawKom.when);
  check("F7", "Automatischer Wechsel zum KOM-Bildschirm im Segment", sawKom.view === "ride" && sawKom.state === 1);
  check("F8", "Soll-Leistung plausibel (200–700 W) und Zeiger nutzt Powermeter", sawKom.soll > 200 && sawKom.soll < 700 && sawKom.ist === 410 && /Powermeter/.test(sawKom.lbl), `Soll ${sawKom.soll} W, Ist ${sawKom.ist} W`);
  const expNeedle = Math.max(0, Math.min(1, (410 / sawKom.soll - 0.8) / 0.4)) * 100;
  check("F9", "Zeigerposition im Farbbalken entspricht Ist/Soll", Math.abs(sawKom.needle - expNeedle) < 6, `${sawKom.needle.toFixed(0)} % (erwartet ${expNeedle.toFixed(0)} %)`);
  const end = await page.evaluate(() => ({ state: __kp.S.state, result: __kp.S.result, view: document.querySelector(".view.on").id, rec: __kp.rec(), tcx: __kp.tcx() }));
  const expT = seg.total / V;
  check("F10", "Segmentzeit wird auf ±0,5 s gemessen", end.state === 2 && Math.abs(end.result - expT) < 0.5, `${end.result.toFixed(2)} s (rechnerisch ${expT.toFixed(2)} s)`);
  const tr = await page.evaluate(() => { const t = __kp.tries(), id = Object.keys(t)[0], a = t[id][0], seg = __kp.segs().find((x) => String(x.id) === id);
    const slow = __kp.addTry(seg, a[1] + 6, [a[2][0] + 0.5, a[2][0] + a[2][1] + 1], 380), i = __kp.tryInfo(seg.id);
    t[id].pop(); localStorage.setItem("kp_tries", JSON.stringify(t));
    return { n: Object.keys(t).length, a, slow, text: i.text, cmp: __kp.rideSummary().efforts[0].cmp }; });
  check("F56", "Versuche je Segment: Zeit, drei Zwischenzeiten und Ø-Leistung werden gespeichert; ein langsamerer Versuch nennt den Rückstand und das Drittel mit dem größten Verlust", tr.n === 1 && Math.abs(tr.a[1] - end.result) < 0.1 && tr.a[2] && Math.abs(tr.a[2][0] + tr.a[2][1] + tr.a[2][2] - tr.a[1]) < 0.2 && tr.a[3] === 410 && /^Erster Versuch/.test(tr.cmp) && /^6,0 s langsamer als dein bester Versuch/.test(tr.slow) && /letzten Drittel \(\+(4,9|5,0|5,1) s\)/.test(tr.slow) && /^2 Versuche · bester .* mit 410 W · zuletzt/.test(tr.text), tr.slow);
  const sum = await page.evaluate(() => { const m = __kp.rideSummary(); document.querySelector('#tabs button[data-v="setup"]').click(); secRide.open = true;
    return { m, said: __kp.said.slice(-1)[0], tiles: [...document.querySelectorAll("#recSum .sg span")].map((x) => x.textContent), eff: (document.querySelector("#recSum .eff") || {}).textContent }; });
  await page.waitForTimeout(400); await page.screenshot({ path: path.join(SHOTS, "menue-zusammenfassung.png") });
  check("F49", "Zusammenfassung der Fahrt: Strecke, Zeit, Ø- und Höchstwerte und das gefahrene Segment mit Zeit gegen KOM; Ansage am Segment-Ende", sum.m && sum.m.km > 0.5 && sum.m.pMax >= 400 && sum.m.efforts.length === 1 && Math.abs(sum.m.efforts[0].t - end.result) < 0.1 && ["Strecke", "Fahrzeit", "Ø Watt", "Max Watt"].every((t) => sum.tiles.includes(t)) && /^Radbrücke.*\d:\d\d · [+−]\d+,\d s$/.test(sum.eff || "") && /Bestzeit$/.test(sum.said || ""),
    `${sum.tiles.length} Werte · ${sum.eff} · „${sum.said}“`);
  const dz = await page.evaluate(() => { const before = __kp.rec().samples.length, red = getComputedStyle(discard).color; discard.click(); return { before, after: __kp.rec().samples.length, red, sens: secSensSum.textContent, cut: secSensSum.scrollWidth > secSensSum.clientWidth + 1 }; });
  check("N9", "„Aufzeichnung verwerfen“ ist rot und fragt nach: ohne Bestätigung bleibt die Fahrt; der Sensoren-Status passt in die Zeile", dz.before > 0 && dz.after === dz.before && /255, 59, 48|255, 69, 58/.test(dz.red) && !dz.cut, `${dz.before} → ${dz.after} Messpunkte · ${dz.sens}`);
  const expDist = 81 * V;
  check("F4", "Distanz und Fahrzeit der Aufzeichnung stimmen (±4 %)", Math.abs(end.rec.dist - expDist) / expDist < 0.04 && end.rec.mov >= 79 && end.rec.mov <= 90, `${Math.round(end.rec.dist)} m, ${end.rec.mov} s`);
  const tp = (end.tcx.match(/<Trackpoint>/g) || []).length;
  check("F5", "Export enthält Position, Leistung, Puls, Trittfrequenz", tp >= 78 && /<ns3:Watts>410<\/ns3:Watts>/.test(end.tcx) && /<Value>171<\/Value>/.test(end.tcx) && /<Cadence>90<\/Cadence>/.test(end.tcx) && /<\/TrainingCenterDatabase>\s*$/.test(end.tcx), tp + " Trackpoints");
  // Aufzeichnung übersteht Neuladen
  await page.click('#tabs button[data-v="dash"]'); await page.click("#recBtn"); await page.reload(); await page.waitForTimeout(800);
  const again = await page.evaluate(() => __kp.rec().samples.length);
  check("N3", "Aufzeichnung bleibt nach Neuladen der Seite erhalten", again >= 78, again + " Messpunkte");
  check("N5", "Keine Skriptfehler", page.errs.length === 0, page.errs.join("; "));
  await ctx.close();
}

async function testKomSimulation(browser) {
  console.log("\nKOM-Berechnung in der Probefahrt (virtueller Fahrer folgt der Anzeige)");
  for (const [id, wind] of [["33088683", ""], ["7761614", "4"]]) {
    const raw = rawSeg(id);
    const { ctx, page } = await newPage(browser, { latitude: 52, longitude: 13 }, { fn: ([r, w]) => { localStorage.setItem("kp_segs", JSON.stringify([r])); localStorage.setItem("kp_cfg", JSON.stringify({ mws: w, mwd: "270" })); window.__simFast = true; }, arg: [raw, wind] });
    await offline(page, [[13, 52], [13.001, 52]]);
    await page.goto(URL);
    await menu(page);
    await page.click("#sim");
    await page.waitForFunction(() => window.__simDone, null, { timeout: 60000 });
    const said = await page.evaluate(() => __kp.said.slice());
    check("F46", "Ansagen im Segment: Start mit Ziel-Watt, Stand zum Plan, „Noch 200 Meter“", /^Segment gestartet\. Ziel \d+ Watt$/.test(said.filter((t) => !/^Jetzt beschleunigen auf \d+$/.test(t))[0] || "") && said.some((t) => /Plan$/.test(t)) && said.includes("Noch 200 Meter"), said.join(" | "));
    const r = await page.evaluate(() => ({ result: __kp.S.result, kom: __kp.S.seg.kom, big: target.textContent, status: document.getElementById("status").textContent }));
    check("F8", `${raw.name.slice(0, 28)}${wind ? " bei 4 m/s Wind" : ""}: Ankunft 1 s unter KOM (±0,7 s)`, Math.abs(r.result - (r.kom - 1)) < 0.7 && /unterboten/.test(r.status), `${r.result.toFixed(2)} s, KOM ${r.kom} s`);
    await ctx.close();
  }
}

async function testNavigation(browser) {
  console.log("\nKarte, Zielsuche, Navigation, Neuberechnung, Regenradar");
  // Testroute: 300 m nach Norden, dann links 400 m nach Westen
  const la0 = 52.4, lo0 = 13.06, mLat = 1 / 111320, mLon = 1 / (111320 * Math.cos(la0 * Math.PI / 180));
  const coords = [];
  for (let d = 0; d <= 300; d += 20) coords.push([lo0, la0 + d * mLat]);
  for (let d = 20; d <= 400; d += 20) coords.push([lo0 - d * mLon, la0 + 300 * mLat]);
  const { ctx, page } = await newPage(browser, { latitude: la0, longitude: lo0 });
  await page.addInitScript(`(${mockSensors})(245, 152)`);
  await offline(page, coords);
  await page.route(/api\.open-meteo\.com\/v1\/elevation/, (r) => { const n = new (require("url").URL)(r.request().url()).searchParams.get("latitude").split(",").length;
    r.fulfill({ contentType: "application/json", body: JSON.stringify({ elevation: Array.from({ length: n }, (_, k) => 30 + 25 * Math.sin(k / (n - 1) * Math.PI)) }) }); });
  await page.goto(URL);
  await menu(page); await page.click("#ble"); await page.click("#bleHr");
  await page.click('#tabs button[data-v="map-view"]');
  await page.waitForTimeout(1500);
  check("F11", "Karte wird angezeigt und auf die eigene Position zentriert", await page.evaluate(() => !!document.querySelector("#map .leaflet-tile") && !!document.querySelector(".me")));
  await page.fill("#q", "Testziel");
  await page.waitForSelector("#results button", { timeout: 5000 });
  check("F12", "Zielsuche liefert Treffer mit Entfernung", /Testziel/.test(await txt(page, "results")) && /km/.test(await txt(page, "results")));
  await page.click("#results button");
  await page.waitForFunction(() => window.__nav.route(), null, { timeout: 10000 });
  const r0 = await page.evaluate(() => ({ total: __nav.route().total, steps: __nav.route().steps.map((s) => [Math.round(s.d), s.text]) }));
  check("F13", "Route wird berechnet (700 m, Hinweis „links“ bei 300 m, Ziel am Ende)", Math.abs(r0.total - 700) < 10 && r0.steps.length === 2 && r0.steps[0][0] === 300 && /Links abbiegen · Testallee/.test(r0.steps[0][1]), JSON.stringify(r0.steps));
  await page.waitForFunction(() => __nav.prof() && __nav.rain() && __nav.rain().txt, null, { timeout: 8000 }).catch(() => {});
  const rp = await page.evaluate(() => ({ p: __nav.prof(), shown: routeProf.style.display !== "none", area: rpArea.getAttribute("d").length, txt: rpTxt.textContent, rain: routeRain.textContent, rainOn: routeRain.style.display !== "none", fits: routeBar.getBoundingClientRect().bottom <= innerHeight && routeBar.getBoundingClientRect().height < 170 && locBtn.getBoundingClientRect().bottom <= routeBar.getBoundingClientRect().top }));
  check("F76", "Höhenprofil der Route: Verlauf mit Höhenmetern unter der Restanzeige", rp.shown && rp.p && rp.p.up >= 20 && rp.p.up <= 30 && rp.area > 200 && /^\d+ hm/.test(rp.txt) && rp.fits, rp.txt);
  check("F77", "Regen auf der Route: nennt Wahrscheinlichkeit, Stelle und Zeit bis dahin", rp.rainOn && /^Regen wahrscheinlich \(60 %\) bei km 0,\d – in etwa \d+ Minuten$/.test(rp.rain), rp.rain);
  await page.screenshot({ path: path.join(SHOTS, "karte-route.png") });
  // 150 m fahren -> „150 m, Links abbiegen“
  const snaps = {};
  let pos = 0;
  const along = (p) => (p <= 300 ? { latitude: la0 + p * mLat, longitude: lo0 } : { latitude: la0 + 300 * mLat, longitude: lo0 - (p - 300) * mLon });
  for (let i = 1; i <= 46; i++) {
    pos = Math.min(700, pos + 10);
    // ab 450 m: absichtlich geradeaus nach Süden von der Route abweichen
    const p = i <= 45 ? along(pos) : along(pos);
    await ctx.setGeolocation({ ...p, accuracy: 5 });
    await page.waitForTimeout(1000);
    if (i === 15) { snaps.before = await page.evaluate(() => ({ live: getComputedStyle(live).display === "none" ? "versteckt" : livePow.textContent + "/" + liveHr.textContent, d: turnDist.textContent, t: turnText.textContent, km: routeKm.textContent, eta: routeEta.textContent })); await page.screenshot({ path: path.join(SHOTS, "karte-navigation.png") }); }
    if (i === 29) snaps.atTurn = await page.evaluate(() => ({ d: turnDist.textContent, t: turnText.textContent }));
    if (i === 40) snaps.after = await page.evaluate(() => ({ d: turnDist.textContent, t: turnText.textContent, km: routeKm.textContent }));
  }
  check("F28", "Leistung und Puls sind auf der Karte während der Navigation sichtbar", snaps.before.live === "245/152", snaps.before.live);
  check("F14", "Abbiegehinweis mit Entfernung vor der Kreuzung", snaps.before.d === "150 m" && /Links abbiegen/.test(snaps.before.t), `${snaps.before.d} · ${snaps.before.t}`);
  check("F14", "„Jetzt“ direkt an der Kreuzung", snaps.atTurn.d === "Jetzt" || snaps.atTurn.d === "10 m", snaps.atTurn.d);
  check("F15", "Reststrecke und Ankunftszeit werden angezeigt", snaps.before.km === "550 m" && /min · an \d\d:\d\d/.test(snaps.before.eta), `${snaps.before.km}, ${snaps.before.eta}`);
  check("F14", "Nach dem Abbiegen: Entfernung zum Ziel", /Ziel erreicht/.test(snaps.after.t) && snaps.after.km === "300 m", `${snaps.after.d} · ${snaps.after.t}`);
  // Route verlassen: 10 s lang 15 m/s nach Süden
  let lat = la0 + 300 * mLat, lon = lo0 - 160 * mLon;
  for (let i = 0; i < 12; i++) { lat -= 15 * mLat; await ctx.setGeolocation({ latitude: lat, longitude: lon, accuracy: 5 }); await page.waitForTimeout(1000); }
  const re = await page.evaluate(() => ({ total: __nav.route().total, n: __nav.route().lat.length, off: __nav.state().off }));
  check("F16", "Neuberechnung nach Verlassen der Route", re.n === 2 && re.off < 30, `neue Route ${Math.round(re.total)} m ab aktueller Position`);
  // Regenradar mit Zeitleiste und Legende
  await page.click("#radarBtn"); await page.waitForTimeout(1200);
  const shownTile = () => page.evaluate(() => { const l = [...document.querySelectorAll("#map .leaflet-layer")].filter((x) => +x.style.opacity > 0 && x.querySelector('img[src*="rainviewer"]')); return l.length === 1 ? l[0].querySelector("img").src.match(/test\d/)[0] : "n=" + l.length; });
  const radar = await page.evaluate(() => ({ lbl: radarLbl.textContent, ago: radarAgo.textContent, shown: getComputedStyle(radarBox).display, max: radarSlider.max, val: radarSlider.value,
    legend: getComputedStyle(radarLegend).backgroundImage.includes("gradient") && radarLegLbl.textContent, box: radarBox.getBoundingClientRect().right, btn: radarBtn.getBoundingClientRect().left }));
  const t3 = await shownTile();
  check("F17", "Regenradar lässt sich einblenden: neuestes Bild, Zeitstempel „aktuell“", radar.shown === "block" && /Regenradar \d\d:\d\d Uhr/.test(radar.lbl) && radar.ago === "aktuell" && t3 === "test3", `${radar.lbl} · ${radar.ago}`);
  check("F29", "Legende ist sichtbar und überdeckt die Kartenknöpfe nicht", radar.legend === "leichtmäßigstarkGewitter" && radar.box < radar.btn, radar.legend);
  await page.screenshot({ path: path.join(SHOTS, "karte-radar-zeitleiste.png") });
  await page.fill("#radarSlider", "1");
  const back = await page.evaluate(() => ({ lbl: radarLbl.textContent, ago: radarAgo.textContent }));
  const t1 = await shownTile();
  check("F30", "Zeitleiste: Regler auf ein älteres Bild zeigt genau dieses („vor 20 min“)", radar.max === "3" && radar.val === "3" && back.ago === "vor 20 min" && t1 === "test1" && back.lbl !== radar.lbl, `${back.lbl} · ${back.ago} · Bild ${t1}`);
  await page.click("#radarPlay"); await page.waitForTimeout(2200);
  const played = await page.evaluate(() => ({ val: radarSlider.value, ago: radarAgo.textContent, btn: radarPlay.textContent }));
  check("F30", "Abspielen läuft bis zum aktuellen Bild und hält dort an", played.val === "3" && played.ago === "aktuell" && played.btn === "▶" && (await shownTile()) === "test3", `Regler ${played.val}, ${played.ago}`);
  await page.click("#radarBtn");
  check("F17", "Regenradar lässt sich wieder ausblenden", await page.evaluate(() => getComputedStyle(radarBox).display === "none" && !document.querySelector('#map img[src*="rainviewer"]')));
  // GPX-Route
  await page.click("#routeStop");
  check("F13", "Navigation beenden zeigt wieder die Zielsuche", await page.evaluate(() => !__nav.route() && getComputedStyle(searchBox).display === "flex"));
  const gpx = '<gpx><trk><trkseg>' + coords.map((c) => `<trkpt lat="${c[1]}" lon="${c[0]}"></trkpt>`).join("") + "</trkseg></trk></gpx>";
  await page.evaluate((g) => __nav.loadGpx(g), gpx);
  const g = await page.evaluate(() => ({ total: __nav.route().total, steps: __nav.route().steps.map((s) => [Math.round(s.d), s.text]) }));
  check("F18", "GPX-Route laden: Abbiegehinweis wird aus dem Verlauf erkannt", Math.abs(g.total - 700) < 10 && g.steps.length === 2 && Math.abs(g.steps[0][0] - 300) <= 20 && /Links/.test(g.steps[0][1]), JSON.stringify(g.steps));
  check("N5", "Keine Skriptfehler", page.errs.length === 0, page.errs.join("; "));
  await ctx.close();
}

// KOMs live aus Strava: ohne ein einziges gespeichertes Segment losfahren
async function testLiveKoms(browser) {
  console.log("\nKOMs live aus Strava: automatisch laden, anzeigen, zwischenspeichern");
  const raw = rawSeg("33088683"), other = rawSeg("7761614"), seg = KP.buildSegment(raw);
  const b0 = seg.secs[0].b * Math.PI / 180, mLat = 1 / 111320, mLon = 1 / (111320 * seg.cosLat);
  const at = (pos) => ({ latitude: seg.lat[0] + pos * Math.cos(b0) * mLat, longitude: seg.lon[0] + pos * Math.sin(b0) * mLon, accuracy: 5 });
  const ex = (r, extra) => Object.assign({ id: +r.id, name: r.name, distance: r.dist, avg_grade: 0.4, start_latlng: [r.pts[0][0], r.pts[0][1]] }, extra);
  const calls = { explore: [], detail: [], streams: [], acts: [], power: [], auth: new Set() };
  let limit = false, noStreams = false, noExplore = false, starred = [], rides = [];
  const encPoly = (pts) => { let o = "", pla = 0, plo = 0; const e = (v) => { v = v < 0 ? ~(v << 1) : v << 1; while (v >= 32) { o += String.fromCharCode((32 | (v & 31)) + 63); v >>= 5; } o += String.fromCharCode(v + 63); };
    for (const p of pts) { const la = Math.round(p[0] * 1e5), lo = Math.round(p[1] * 1e5); e(la - pla); e(lo - plo); pla = la; plo = lo; } return o; };
  const mock = async (page) => {
    await offline(page, [[13, 52], [13.001, 52]]);
    await page.route(/www\.strava\.com\/api\/v3\/segments/, (r) => {
      const u = new (require("url").URL)(r.request().url()), m = u.pathname.match(/segments\/(\w+)(\/streams)?$/);
      calls.auth.add(r.request().headers().authorization);
      const json = (o) => r.fulfill({ contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(o) });
      if (r.request().headers().authorization === "Bearer ALT") return r.fulfill({ status: 401, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ message: "Authorization Error", errors: [{ resource: "Athlete", field: "access_token", code: "invalid" }] }) });
      if (limit) return r.fulfill({ status: 429, headers: { "access-control-allow-origin": "*" }, body: "{}" });
      if (m[1] === "starred") return json(starred);
      if (m[1] === "explore" && noExplore) { calls.explore.push("gesperrt"); return r.fulfill({ status: 401, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ message: "Authorization Error", errors: [] }) }); }
      if (m[1] === "explore") { calls.explore.push(u.searchParams.get("bounds"));
        return json({ segments: [ex(other), ex(raw), ex(raw, { id: 111, name: "Gesperrt" }), ex(raw, { id: 222, name: "Abfahrt", avg_grade: -6 }), ex(raw, { id: 333, name: "Kurz", distance: 90 })] }); }
      const r0 = m[1] === raw.id ? raw : other;
      if (m[2] && noStreams) return r.fulfill({ status: 401, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ message: "Authorization Error", errors: [] }) });
      if (m[2]) { calls.streams.push(m[1]); return json({ latlng: { data: r0.pts.map((p) => [p[0], p[1]]) }, altitude: { data: r0.pts.map((p) => p[2]) }, distance: { data: [] } }); }
      calls.detail.push(m[1]);
      json(m[1] === "111" ? { name: "Gesperrt", distance: 600, hazardous: true, xoms: { kom: "50s" } } : { name: r0.name, distance: r0.dist, hazardous: false, average_grade: 0.4, elevation_low: 30, elevation_high: 34, map: { polyline: encPoly(r0.pts) }, xoms: { kom: m[1] === raw.id ? "57s" : "1:12" } });
    });
    await page.route(/www\.strava\.com\/api\/v3\/(athlete\/activities|activities\/\d+)/, (r) => {
      const m = r.request().url().match(/activities\/(\d+)/);
      if (limit) return r.fulfill({ status: 429, body: "{}" });
      if (!m) return r.fulfill({ contentType: "application/json", body: JSON.stringify(rides.map((x) => x.summary)) });
      if (/streams/.test(r.request().url())) { calls.power.push(m[1]); const pk = (rides.find((x) => String(x.summary.id) === m[1]) || {}).peak || 300;
        // 40 min bei 250 W, darin 60 s Spitze; mit einer Pause von 10 min
        const time = [], watts = []; for (let t = 0; t < 2400; t++) { time.push(t < 1200 ? t : t + 600); watts.push(t >= 300 && t < 360 ? pk : 250); }
        return r.fulfill({ contentType: "application/json", body: JSON.stringify({ time: { data: time }, watts: { data: watts } }) }); }
      calls.acts.push(m[1]);
      r.fulfill({ contentType: "application/json", body: JSON.stringify({ id: +m[1], segment_efforts: (rides.find((x) => String(x.summary.id) === m[1]) || { segs: [] }).segs.map((sg) => ({ segment: sg })) }) });
    });
  };
  // 1) ohne Strava-Verbindung: klarer Hinweis statt leerer Anzeige
  let { ctx, page } = await newPage(browser, at(-250));
  await mock(page); await page.goto(URL); await page.waitForTimeout(2500);
  const noConn = await txt(page, "komStrip");
  check("F32", "Ohne Strava-Verbindung sagt die App, was fehlt (keine Abfrage)", /Strava im Menü verbinden/.test(noConn) && calls.explore.length === 0, noConn);
  await ctx.close();
  // 2) verbunden, kein Segment gespeichert: Fahrt starten
  ({ ctx, page } = await newPage(browser, at(-250), { fn: () => { localStorage.setItem("kp_token", JSON.stringify("TOK")); }, arg: null }));
  await mock(page); await page.goto(URL);
  await page.click("#recBtn");
  let pos = -250, seen = null;
  for (let i = 0; i < 9; i++) { await ctx.setGeolocation(at(pos)); await page.waitForTimeout(1000); pos += 11; }
  await page.click('#tabs button[data-v="ride"]');
  seen = await page.evaluate(() => ({ n: __kp.segs().length, names: __kp.segs().map((s) => s.name), name: segname.textContent, badge: komBadge.textContent, when: komWhen.textContent,
    need: +kNeed.textContent, kom: kKom.textContent, soll: +target.textContent, next: komNext.textContent, msg: __kp.auto().msg, drawn: document.querySelectorAll("#map path").length }));
  await page.screenshot({ path: path.join(SHOTS, "kom-live.png") });
  const box = calls.explore[0].split(",").map(Number);
  check("F32", "Beim Start der Fahrt fragt die App Strava nach Segmenten rund um die Position", calls.explore.length === 2 && calls.auth.size === 1 && calls.auth.has("Bearer TOK") && box[0] < at(-250).latitude && box[2] > at(-250).latitude && box[1] < at(-250).longitude && box[3] > at(-250).longitude, `${calls.explore.length} Abfragen, Feld ${calls.explore[0]}`);
  check("F32", "KOM-Zeit und Höhenprofil der gefundenen Segmente werden geladen; Gesperrtes, Abfahrten und Kurzes nicht", seen.n === 2 && calls.detail.slice().sort().join() === "111,33088683,7761614" && calls.streams.slice().sort().join() === "33088683,7761614", `${seen.names.join(" | ")} · ${seen.msg}`);
  check("F32", "Der nächste KOM steht sofort da: Name, Entfernung, Richtung, KOM-Zeit, nötige Leistung", /^Radbrücke/.test(seen.name) && seen.badge === "Nächster KOM" && /^in \d+ m · 0:\d\d min · ↑ /.test(seen.when) && seen.kom === "0:57" && seen.need > 300 && seen.need < 650 && seen.soll > 200 && /^Danach: Von der Kuh zum Reiher/.test(seen.next), `${seen.name}: ${seen.when} · KOM ${seen.kom} · ${seen.need} W nötig · Soll ${seen.soll} W`);
  // weiterfahren: das live geladene Segment wird gefahren wie ein von Hand geladenes
  let inSeg = null;
  for (let i = 0; i < 22 && !inSeg; i++) { await ctx.setGeolocation(at(pos)); await page.waitForTimeout(1000); pos += 11;
    inSeg = await page.evaluate(() => (__kp.S.state === 1 ? { badge: komBadge.textContent, soll: +target.textContent } : null)); }
  check("F32", "Überfahren der Startlinie startet das Pacing für das live geladene Segment", inSeg && inSeg.badge === "Im Segment" && inSeg.soll > 200, inSeg ? `Soll ${inSeg.soll} W` : "nicht gestartet");
  // 3) neu laden: Segmente sind gespeichert, Strava wird nicht noch einmal nach Details gefragt
  const before = calls.detail.length + calls.streams.length, exBefore = calls.explore.length;
  await page.reload(); await page.waitForFunction(() => __kp.auto().at > 0, null, { timeout: 10000 });
  const again = await page.evaluate(() => ({ n: __kp.segs().length, msg: __kp.auto().msg }));
  check("F32", "Geladene Segmente bleiben gespeichert; bekannte werden nicht erneut abgerufen (schont das Strava-Limit)", again.n === 2 && calls.explore.length === exBefore + 2 && calls.detail.length + calls.streams.length === before, `${again.msg}; ${calls.detail.length + calls.streams.length - before} Detailabrufe`);
  check("N5", "Keine Skriptfehler", page.errs.length === 0, page.errs.join("; "));
  await ctx.close();
  // 4) Strava-Limit: Hinweis und Pause statt Dauerfeuer
  limit = true; calls.explore.length = 0;
  ({ ctx, page } = await newPage(browser, at(-250), { fn: () => { localStorage.setItem("kp_token", JSON.stringify("TOK")); }, arg: null }));
  let hits = 0;
  await mock(page); page.on("request", (q) => { if (/strava\.com\/api/.test(q.url())) hits++; });
  await page.goto(URL); await page.waitForTimeout(5000);
  const lim = await txt(page, "komStrip");
  check("F32", "Bei erreichtem Strava-Limit: Hinweis und Pause, keine Wiederholung im Sekundentakt", /Strava-Limit erreicht/.test(lim) && hits === 1, `${lim} (${hits} Abfrage)`);
  await ctx.close();
  // 4b) Strava verweigert das Höhenprofil: Verlauf aus den Segmentdaten, Höhen aus dem Geländemodell
  limit = false; noStreams = true;
  ({ ctx, page } = await newPage(browser, at(-250), { fn: () => { localStorage.setItem("kp_token", JSON.stringify("TOK")); }, arg: null }));
  await mock(page);
  let elev = 0;
  await page.route(/api\.open-meteo\.com\/v1\/elevation/, (r) => { elev++; const n = new (require("url").URL)(r.request().url()).searchParams.get("latitude").split(",").length;
    r.fulfill({ contentType: "application/json", body: JSON.stringify({ elevation: Array.from({ length: n }, (_, k) => 30 + k * 0.05) }) }); });
  await page.goto(URL);
  await page.waitForFunction(() => __kp.auto().at > 0 || __kp.auto().pause > 0, null, { timeout: 15000 });
  await page.click('#tabs button[data-v="ride"]'); await page.waitForTimeout(1500);
  const fb = await page.evaluate(() => ({ n: __kp.segs().length, len: Math.round(__kp.segs().find((x) => /^Radbrücke/.test(x.name)).total), need: +kNeed.textContent, msg: __kp.auto().msg }));
  check("F32", "Ohne Höhenprofil von Strava: Segment kommt trotzdem (Verlauf aus Segmentdaten, Höhen aus Geländemodell)", fb.n === 2 && Math.abs(fb.len - Math.round(seg.total)) < 15 && fb.need > 300 && fb.need < 650 && elev === 2, `${fb.n} Segmente, ${fb.len} m, ${fb.need} W nötig`);
  await menu(page); await page.click("#stCheck");
  await page.waitForFunction(() => /Höhenprofil/.test(stCheckOut.textContent), null, { timeout: 10000 });
  const diag = await txt(page, "stCheckOut");
  check("F32", "„Strava-Verbindung prüfen“ zeigt je Abfrage Stravas Antwort", /Segmentsuche: 200 in Ordnung/.test(diag) && /KOM-Zeit: (57s|1:12)/.test(diag) && /Höhenprofil: 401 .*Authorization Error/.test(diag), diag.replace(/\n/g, " | "));
  noStreams = false;
  await ctx.close();
  // 4c) Strava sperrt die Segmentsuche: Segmente kommen aus den eigenen Fahrten und den Stern-Segmenten
  noExplore = true; calls.explore.length = 0;
  const asSeg = (r, extra) => Object.assign({ id: +r.id, name: r.name, activity_type: "Ride", distance: r.dist, average_grade: 0.4, start_latlng: [r.pts[0][0], r.pts[0][1]], hazardous: false }, extra);
  rides = [{ summary: { id: 900, sport_type: "Ride", start_latlng: [at(-250).latitude, at(-250).longitude] }, segs: [asSeg(raw), asSeg(raw, { id: 444, name: "Lauf", activity_type: "Run" })] },
    { summary: { id: 901, sport_type: "VirtualRide", start_latlng: [at(-250).latitude, at(-250).longitude] }, segs: [] },
    { summary: { id: 902, sport_type: "Ride", start_latlng: [48.1, 11.5] }, segs: [] }];
  starred = [asSeg(other)];
  ({ ctx, page } = await newPage(browser, at(-250), { fn: () => { localStorage.setItem("kp_token", JSON.stringify("TOK")); }, arg: null }));
  await mock(page); await page.goto(URL);
  await page.waitForFunction(() => __kp.auto().at > 0 || __kp.auto().pause > 0, null, { timeout: 15000 });
  await page.click('#tabs button[data-v="ride"]'); await page.waitForTimeout(1500);
  const alt = await page.evaluate(() => ({ names: __kp.segs().map((x) => x.name).sort(), name: segname.textContent, need: +kNeed.textContent, msg: __kp.auto().msg, known: Object.keys(__kp.idx().seg).length, off: __kp.idx().noExplore > 0 }));
  check("F32", "Gesperrte Segmentsuche: Segmente aus eigenen Fahrten der Umgebung und mit Stern werden geladen", alt.names.length === 2 && /^Radbrücke/.test(alt.names[0]) && /^Radbrücke/.test(alt.name) && alt.need > 300 && calls.acts.join() === "900" && alt.known === 2, `${alt.names.join(" | ")} · ausgewertet: Fahrt ${calls.acts.join()}`);
  await page.reload(); await page.waitForFunction(() => __kp.auto().at > 0, null, { timeout: 10000 });
  check("F32", "Die gesperrte Segmentsuche wird nicht bei jeder Runde erneut versucht", alt.off && calls.explore.length === 1 && calls.acts.join() === "900", `${calls.explore.length} Versuch`);
  // 4d) Bestleistungen aus den Fahrten mit Powermeter
  const day = (n) => new Date(Date.now() - n * 86400000).toISOString();
  rides = [[910, 700, 3], [911, 640, 20], [912, 600, 50], [913, 900, 200]].map(([id, peak, ago]) => ({ summary: { id, sport_type: "Ride", device_watts: true, start_date: day(ago), start_latlng: [48.1, 11.5] }, segs: [], peak }))
    .concat([{ summary: { id: 914, sport_type: "Ride", device_watts: false, start_date: day(1), start_latlng: [48.1, 11.5] }, segs: [] }]);
  await page.evaluate(() => { const i = __kp.idx(); i.listAt = 0; __kp.auto().at = 0; });
  for (let k = 0; k < 3; k++) { await page.waitForFunction((n) => __kp.powerCurve().n >= n, k + 1, { timeout: 15000 }).catch(() => {}); await page.evaluate(() => { __kp.auto().at = 0; }); }
  await page.waitForTimeout(1500);
  const pw = await page.evaluate(() => ({ n: __kp.powerCurve().n, c60: Math.round(__kp.powerCap(60).w), c56: Math.round(__kp.powerCap(56).w), c1200: Math.round(__kp.powerCap(1200).w), real: __kp.powerCap(60).real,
    brief: __kp.segBrief(__kp.segs().find((x) => /^Radbrücke/.test(x.name))) }));
  check("F33", "Bestleistungen aus Strava: nur Fahrten mit Powermeter der letzten 120 Tage, Bestwert je Dauer", pw.n === 3 && calls.power.slice().sort().join() === "910,911,912" && pw.real && pw.c60 === 700 && pw.c1200 > 250 && pw.c1200 < 290, `${pw.n} Fahrten: 1 min ${pw.c60} W, 20 min ${pw.c1200} W`);
  check("F33", "„Machbar?“ rechnet mit dem echten Bestwert statt der FTP-Schätzung", pw.brief.cap === pw.c56 && pw.brief.cap === 700 && /Bestwert über 0:56 aus 3 Fahrten/.test(pw.brief.src) && pw.brief.verdict === "Machbar", `${pw.brief.need} W nötig, Maximum ${pw.brief.cap} W → ${pw.brief.verdict}`);
  noExplore = false; rides = []; starred = [];
  await ctx.close();
  // 5) verbunden, aber Strava lehnt den gespeicherten Zugriffstoken ab: erneuern und wiederholen
  limit = false;
  ({ ctx, page } = await newPage(browser, at(-250), { fn: () => { localStorage.setItem("kp_strava", JSON.stringify({ cid: "1", secret: "s", access: "ALT", refresh: "REF", exp: Math.floor(Date.now() / 1000) + 20000, name: "Test" })); }, arg: null }));
  const renew = [];
  await mock(page);
  await page.route(/www\.strava\.com\/oauth\/token/, (r) => { renew.push(Object.fromEntries(new URLSearchParams(r.request().postData())));
    r.fulfill({ contentType: "application/json", body: JSON.stringify({ access_token: "NEU", refresh_token: "REF2", expires_at: Math.floor(Date.now() / 1000) + 21600 }) }); });
  await page.goto(URL);
  await page.waitForFunction(() => __kp.auto().at > 0 || __kp.auto().pause > 0, null, { timeout: 15000 });
  const healed = await page.evaluate(() => ({ n: __kp.segs().length, msg: __kp.auto().msg }));
  check("F32", "Abgelehnter Zugriffstoken wird von selbst erneuert, die KOMs kommen trotzdem", healed.n === 2 && renew.length === 1 && renew[0].grant_type === "refresh_token" && calls.auth.has("Bearer NEU"), `${healed.n} Segmente · ${healed.msg}`);
  await ctx.close();
}

// Robustheit: Offline-Start, Fehler halten die Anzeige nicht an, Aufzeichnung übersteht ein Neuladen
async function testRobust(browser) {
  console.log("\nRobustheit: Offline-Start, Fehlertoleranz, Aufzeichnung nach Neuladen, voller Speicher");
  // 1) Offline-Start über den Service Worker
  let ctx = await browser.newContext({ ...devices["iPhone 14"], permissions: ["geolocation"], geolocation: { latitude: 52.4, longitude: 13.06, accuracy: 5 } });
  let page = await ctx.newPage();
  await ctx.route(/strava\.com|open-meteo|rainviewer|openstreetmap|photon|routing/, (r) => r.abort());
  await page.goto(URL);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload(); await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 10000 });
  await page.waitForTimeout(800);
  await ctx.setOffline(true);
  let ok = false, t0 = Date.now();
  try { await page.reload({ timeout: 10000 }); await page.waitForFunction(() => window.__kp && window.__nav && window.__train, null, { timeout: 5000 });
    await page.click('#tabs button[data-v="map-view"]'); await page.waitForFunction(() => document.querySelectorAll("#map .leaflet-pane").length > 0, null, { timeout: 5000 }); ok = true; } catch (e) {}
  check("N7", "App startet ohne Internet (Service Worker), auch die Karte lässt sich öffnen", ok, `${Date.now() - t0} ms bis zur Karte`);
  await ctx.close();
  // 2) Ein Fehler in einem Teil hält die übrigen nicht an und steht im Fehlerprotokoll
  ({ ctx, page } = await newPage(browser, { latitude: 52.4, longitude: 13.06 }));
  await offline(page, [[13, 52], [13.001, 52]]);
  await page.goto(URL); await page.waitForTimeout(1500);
  await page.evaluate(() => { __kp.hooks.unshift(() => { throw new Error("Testfehler"); }); });
  await page.click("#recBtn"); await ctx.setGeolocation({ latitude: 52.4001, longitude: 13.06, accuracy: 5 }); await page.waitForTimeout(3200);
  await menu(page); await page.waitForTimeout(1200);
  const er = await page.evaluate(() => ({ n: __kp.rec().samples.length + (__kp.rec().on ? 1 : 0), clock: clock.textContent, sum: secDiagSum.textContent, log: diagErr.textContent, live: liveSpd.textContent }));
  check("N8", "Fehler in einem Teil: Anzeige und Aufzeichnung laufen weiter, Fehler steht in der Diagnose", er.n > 0 && /\d\d:\d\d/.test(er.clock) && er.sum === "1 Meldung" && /Testfehler \(\d+×\)/.test(er.log) && page.errs.length === 0, `${er.sum}: ${er.log.split(" · ").pop()}`);
  // 3) Aufzeichnung übersteht ein Neuladen der Seite
  await page.click('#tabs button[data-v="dash"]');
  for (let i = 0; i < 5; i++) { await ctx.setGeolocation({ latitude: 52.4002 + i * 0.0001, longitude: 13.06, accuracy: 5 }); await page.waitForTimeout(1000); }
  const n0 = await page.evaluate(() => __kp.rec().samples.length);
  await page.reload(); await page.waitForFunction(() => window.__kp, null, { timeout: 10000 });
  for (let i = 0; i < 4; i++) { await ctx.setGeolocation({ latitude: 52.4008 + i * 0.0001, longitude: 13.06, accuracy: 5 }); await page.waitForTimeout(1000); }
  const rs = await page.evaluate(() => ({ on: __kp.rec().on, n: __kp.rec().samples.length, btn: recBtn.textContent, toast: toast.textContent }));
  check("N8", "Lädt das Handy die Seite mitten in der Fahrt neu, läuft die Aufzeichnung weiter (nichts verloren)", n0 >= 3 && rs.on && rs.n > n0 && rs.btn === "Pause", `${n0} → ${rs.n} Messpunkte · „${rs.toast}“`);
  await ctx.close();
  // 4) Voller Speicher: automatisch geladene Segmente weichen, von Hand geladene bleiben
  const man = rawSeg("33088683"), auto = ["7761614", "9024640", "6405412"].map((id) => ({ ...rawSeg(id), auto: true }));
  ({ ctx, page } = await newPage(browser, { latitude: 52.4, longitude: 13.06 }, { fn: (a) => {
    localStorage.setItem("kp_segs", JSON.stringify(a));
    const orig = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) { if (k === "kp_segs" && JSON.parse(v).length > 2) throw new DOMException("voll", "QuotaExceededError"); return orig.call(this, k, v); };
  }, arg: [man, ...auto] }));
  await offline(page, [[13, 52], [13.001, 52]]);
  await page.goto(URL); await page.waitForTimeout(800);
  await menu(page);
  await page.click("#seglist li:last-child button"); await page.waitForTimeout(300);
  const q = await page.evaluate(() => ({ mem: __kp.segs().map((x) => x.id), saved: JSON.parse(localStorage.getItem("kp_segs")).map((x) => x.id) }));
  check("N8", "Voller Speicher: App läuft weiter, das von Hand geladene Segment bleibt erhalten", q.saved.length === 2 && q.saved.includes("33088683") && q.mem.length === 2 && page.errs.length === 0, `gesichert: ${q.saved.join(", ")}`);
  await ctx.close();
}

// Tipp auf ein Segment in der Karte: Kurzübersicht
async function testSegPopup(browser) {
  console.log("\nKarte: Kurzübersicht beim Tipp auf ein KOM-Segment");
  const raw = rawSeg("33088683");
  const { ctx, page } = await newPage(browser, { latitude: raw.pts[0][0] - 0.002, longitude: raw.pts[0][1] }, { fn: (r) => { localStorage.setItem("kp_segs", JSON.stringify([r])); }, arg: raw });
  await offline(page, [[13, 52], [13.001, 52]]);
  await page.goto(URL);
  await page.click('#tabs button[data-v="map-view"]');
  await page.waitForSelector("#map path.leaflet-interactive", { state: "attached", timeout: 10000 });
  await page.waitForTimeout(800);
  await page.evaluate(() => { const p = [...document.querySelectorAll("#map path.leaflet-interactive")].pop(), b = p.getBoundingClientRect();
    p.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: b.x + b.width / 2, clientY: b.y + b.height / 2 })); });
  await page.waitForSelector("#segSheet .t", { timeout: 5000 }).catch(() => {});
  const pop = await page.evaluate(() => { const b = document.querySelector("#segSheet"); return b && b.style.display !== "none" ? { t: b.querySelector(".t").textContent, row: b.querySelector(".row").textContent, nums: [...b.querySelectorAll(".grid b")].map((x) => x.textContent), verdict: b.querySelector(".verdict").textContent, cls: b.querySelector(".verdict").className } : null; });
  await page.waitForTimeout(900);
  await page.screenshot({ path: path.join(SHOTS, "karte-kom-info.png") });
  check("F33", "Tipp auf ein Segment zeigt Länge, KOM-Zeit, nötiges Tempo und nötige Leistung", pop && /^Radbrücke/.test(pop.t) && /^6\d0 m · [+−]\d,\d % · KOM 0:57$/.test(pop.row) && /^\d\d,\d$/.test(pop.nums[0]) && +pop.nums[1] > 300 && +pop.nums[1] < 650, pop ? `${pop.row} · ${pop.nums[0]} km/h · ${pop.nums[1]} W` : "keine Übersicht");
  check("F33", "Einschätzung „machbar?“ aus nötiger Leistung und eigener Höchstleistung (FTP 250 → 607 W über 56 s)", pop && pop.nums[2] === "607" && /^(Machbar|Knapp machbar|Sehr schwer|Derzeit außer Reichweite).* \(\d+ % deiner Leistung\)$/.test(pop.verdict), pop ? pop.verdict : "");
  await page.click("#segSheet button.navGo"); await page.waitForFunction(() => window.__nav.route(), null, { timeout: 10000 }).catch(() => {}); await page.waitForTimeout(600);
  check("F33", "„Zum Start navigieren“ startet die Navigation zum Segmentstart", await page.evaluate(() => !!__nav.route() && segSheet.style.display === "none"));
  check("N5", "Keine Skriptfehler", page.errs.length === 0, page.errs.join("; "));
  await ctx.close();
}

// Native iPhone-App: die Brücke ersetzt Standort, Bluetooth und Wachbleiben (Capacitor nachgebildet)
async function testNative(browser) {
  console.log("\niPhone-App: Standort im Hintergrund, Bluetooth und Wachbleiben über die native Brücke");
  const { ctx, page } = await newPage(browser, { latitude: 1, longitude: 1 }, { fn: () => {
    const calls = [], listeners = {}; let gps = null;
    window.__fake = { calls, listeners, gps: (loc, err) => gps && gps(loc, err) };
    window.Capacitor = { isNativePlatform: () => true,
      Plugins: { Preferences: {}, BackgroundGeolocation: {}, KeepAwake: {}, BluetoothLe: { addListener: async (k, f) => { listeners[k] = f; return { remove() { delete listeners[k]; } }; } } },
      nativeCallback: (pl, m, o, cb) => { calls.push([pl, m, o]); gps = cb; return "cb7"; },
      nativePromise: async (pl, m, o) => { calls.push([pl, m, o]); if (pl === "Preferences" && m === "get") return { value: JSON.stringify({ at: 5, data: { kp_cfg: JSON.stringify({ ftp: 277 }), kp_fremd: '"x"' } }) }; return m === "requestDevice" ? { deviceId: "AA-11", name: "Assioma" } : {}; } };
  }, arg: null });
  await offline(page, [[13, 52], [13.001, 52]]);
  await page.goto(URL);
  await page.waitForFunction(() => window.__native && __fake.calls.some((c) => c[1] === "addWatcher"), null, { timeout: 8000 }).catch(() => {});
  const names = () => page.evaluate(() => __fake.calls.map((c) => c[0] + "." + c[1]));
  await page.waitForFunction(() => window.__native && __native.store, null, { timeout: 8000 }).catch(() => {});
  const ps = await page.evaluate(async () => { const ftp = +__kp.cfg().ftp, adopted = sessionStorage.getItem("kp_adopted"); localStorage.setItem("kp_inpct", "91"); __native.push(); await new Promise((r) => setTimeout(r, 50));
    const set = __fake.calls.filter((c) => c[0] === "Preferences" && c[1] === "set").pop(), o = set ? JSON.parse(set[2].value) : null; __native.push(); await new Promise((r) => setTimeout(r, 50));
    return { ftp, adopted, key: set && set[2].key, inpct: o && o.data.kp_inpct, cfg: o && o.data.kp_cfg, at: o && o.at === +localStorage.getItem("kp_sync_at"), sets: __fake.calls.filter((c) => c[0] === "Preferences" && c[1] === "set").length, off: __native.offline }; });
  check("F52", "Gerätespeicher: ein neuerer Stand wird beim Start übernommen (FTP 277), Änderungen werden dorthin gespiegelt, Unverändertes nicht erneut geschrieben", ps.ftp === 277 && ps.adopted === "1" && ps.key === "kp_all" && ps.inpct === "91" && /277/.test(ps.cfg || "") && ps.at && ps.sets <= 2 && ps.off === false, `FTP ${ps.ftp} · ${ps.sets} Schreibvorgänge`);
  await page.evaluate(() => { __fake.gps({ latitude: 52.4, longitude: 13.05, accuracy: 5, altitude: 40, speed: 8, bearing: 90, time: Date.now() }); });
  await page.waitForTimeout(300);
  const fx = await page.evaluate(() => { const f = __kp.fix(); return f ? [f.lat, f.lon] : null; });
  check("F34", "Standort kommt vom nativen Hintergrund-Dienst statt vom Browser", fx && fx[0] === 52.4 && fx[1] === 13.05 && await page.evaluate(() => __native.gps && /zeichnet auf/.test(__fake.calls.find((c) => c[1] === "addWatcher")[2].backgroundTitle)), JSON.stringify(fx));
  await page.evaluate(() => __kp.recToggle()); await page.waitForTimeout(1500);
  check("F34", "Bildschirm bleibt während der Aufzeichnung über den nativen Dienst an", (await names()).includes("KeepAwake.keepAwake"));
  await menu(page);
  await page.click("#ble");
  await page.waitForFunction(() => __fake.calls.some((c) => c[1] === "startNotifications"), null, { timeout: 5000 }).catch(() => {});
  const ble = await page.evaluate(() => { const rq = __fake.calls.find((c) => c[1] === "requestDevice"), k = Object.keys(__fake.listeners).find((x) => /^notification/.test(x));
    if (k) __fake.listeners[k]({ value: "2000fa0000000000" });
    return { svc: rq && rq[2].services[0], key: k, hint: bleHint.textContent, off: ble.disabled }; });
  await page.waitForTimeout(200);
  const watts = await page.evaluate(() => __kp.power());
  check("F34", "Powermeter koppelt in der App direkt über Bluetooth (ohne Bluefy) und liefert Leistung", ble.svc === "00001818-0000-1000-8000-00805f9b34fb" && ble.key === "notification|AA-11|00001818-0000-1000-8000-00805f9b34fb|00002a63-0000-1000-8000-00805f9b34fb" && /Verbunden: Assioma/.test(ble.hint) && !ble.off && watts === 250, `${ble.hint} · ${watts} W`);
  await page.evaluate(() => { __fake.listeners["disconnected|AA-11"](); }); await page.waitForTimeout(600);
  check("F34", "Nach einem Verbindungsabriss verbindet sich der Sensor von selbst neu", await page.evaluate(() => __fake.calls.filter((c) => c[1] === "connect").length === 2 && /Verbunden/.test(bleHint.textContent)));
  // Radar-Rücklicht
  await page.click("#bleRadar");
  await page.waitForFunction(() => __radar.connected(), null, { timeout: 5000 }).catch(() => {});
  const R = "notification|AA-11|6a4e3200-667b-11e3-949a-0800200c9a66|6a4e3203-667b-11e3-949a-0800200c9a66";
  const rq = await page.evaluate(() => __fake.calls.filter((c) => c[1] === "requestDevice").pop()[2]);
  const state = () => page.evaluate(() => ({ cls: radarBar.className, shown: getComputedStyle(radarBar).display, near: radarNear.textContent, dots: radarDots.children.length, lv: __radar.level(), hint: radarHint.textContent }));
  const idle = await state();
  await page.evaluate((k) => __fake.listeners[k]({ value: "10012d28025a23" }), R);
  const car = await state();
  await page.click('#tabs button[data-v="dash"]'); await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(SHOTS, "radar-warnung.png") });
  check("F35", "Radar verbindet über Bluetooth; Fahrzeuge von hinten erscheinen als Leiste mit Abstand auf jeder Ansicht", rq.optionalServices[0] === "6a4e3200-667b-11e3-949a-0800200c9a66" && idle.shown === "block" && idle.lv === 0 && car.cls === "car" && car.near === "45 m" && car.dots === 2 && /2 Fahrzeuge hinter dir/.test(car.hint), `${car.near}, ${car.dots} Fahrzeuge`);
  await page.evaluate((k) => __fake.listeners[k]({ value: "1001144b" }), R);
  const fast = await state();
  await page.evaluate((k) => __fake.listeners[k]({ value: "10" }), R);
  const clear = await state();
  check("F35", "Schnell nahendes Fahrzeug (ab 60 km/h Annäherung) warnt rot; ist die Straße frei, verschwindet die Warnung", fast.cls === "fast" && fast.lv === 2 && fast.near === "20 m" && clear.lv === 0 && clear.dots === 0 && clear.near === "" && clear.cls === "clear", `${fast.cls} → ${clear.cls}`);
  await page.evaluate((k) => __fake.listeners[k]({ value: "1001503c" }), R); await page.waitForTimeout(2900);
  check("F35", "Meldet das Radar nichts mehr, verschwindet das Fahrzeug nach 2,5 s von selbst", (await state()).dots === 0);
  await menu(page); await page.click("#radarTest"); await page.waitForTimeout(1300);
  check("F35", "„Radar-Warnung ausprobieren“ zeigt ein nahendes Fahrzeug", (await state()).dots === 1);
  await page.evaluate(() => { document.dispatchEvent(new Event("visibilitychange")); });
  check("N5", "Keine Skriptfehler", page.errs.length === 0, page.errs.join("; "));
  await page.evaluate(() => { __kp.setIndoor(true); const r = __train.parseText("Wach\n60s 50%"); __train.add(r.w); __train.start(r.w.id); });
  await page.waitForFunction(() => __native.keep, null, { timeout: 9000 }).catch(() => {});
  const k1 = await page.evaluate(() => { const c = __fake.calls.filter((x) => x[1] === "addWatcher").pop(); return { keep: __native.keep, df: c && c[2].distanceFilter, title: c && c[2].backgroundTitle }; });
  await page.evaluate(() => __kp.setIndoor(false));
  await page.waitForFunction(() => !__native.keep, null, { timeout: 9000 }).catch(() => {});
  const k2 = await page.evaluate(() => ({ keep: __native.keep, rm: __fake.calls.some((x) => x[1] === "removeWatcher") }));
  check("F54", "Auf der Rolle hält ein grober Standortdienst die App im Hintergrund wach, solange ein Training läuft – danach endet er", k1.keep === true && k1.df === 500 && /läuft weiter/.test(k1.title || "") && k2.keep === false && k2.rm, `alle ${k1.df} m`);
  await ctx.close();
}

// Bester Tag, KOM-Runde, Strava-Abgleich, Plan-Vorschläge und Formkurve
async function testPlus(browser) {
  console.log("\nBester Tag, KOM-Runde, Strava-Abgleich, Vorschläge, Formkurve");
  const raw = rawSeg("33088683"), other = rawSeg("7761614");
  const { ctx, page } = await newPage(browser, { latitude: raw.pts[0][0] - 0.002, longitude: raw.pts[0][1] }, { fn: (r) => { localStorage.setItem("kp_segs", JSON.stringify(r));
    localStorage.setItem("kp_strava", JSON.stringify({ cid: "1", secret: "s", access: "TOK", refresh: "REF", exp: Math.floor(Date.now() / 1000) + 20000, name: "Test" })); }, arg: [raw, other] });
  await offline(page, [[13, 52], [13.001, 52]]);
  const dayStr = (n) => { const d = new Date(Date.now() + n * 86400000), p = (x) => String(x).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
  const ride = (id, n, min, w, pm) => ({ id, name: "Fahrt " + id, sport_type: "Ride", start_date_local: dayStr(n) + "T10:00:00Z", start_date: dayStr(n) + "T09:00:00Z", moving_time: min * 60, average_watts: w, weighted_average_watts: pm ? w + 10 : undefined, device_watts: !!pm, distance: min * 500, total_elevation_gain: min * 5 });
  let rides = [ride(1, -3, 70, 180, true), ride(2, -1, 15, 150, false), { id: 3, sport_type: "Run", start_date_local: dayStr(-2) + "T10:00:00Z", moving_time: 5400 }];
  for (let k = 0; k < 14; k++) rides.push(ride(100 + k, -8 - 4 * k, 90, 170, k % 2 === 0));
  let listCalls = 0;
  await page.route(/www\.strava\.com\/api\/v3\/athlete\/activities\?after=/, (r) => { listCalls++; r.fulfill({ contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(rides) }); });
  await page.goto(URL);
  // --- Karte: bester Tag ---
  await page.click('#tabs button[data-v="map-view"]');
  await page.waitForSelector("#map path.leaflet-interactive", { state: "attached", timeout: 10000 });
  await page.waitForTimeout(800);
  await page.evaluate((id) => { const s = __kp.segs().find((x) => String(x.id) === id); window.__seg = s; }, "33088683");
  const days = await page.evaluate(() => __kp.bestDays(window.__seg));
  const needs = days.map((d) => d.need), best = days.filter((d) => d.best);
  check("F39", "Bester Tag: je Tag die günstigste Stunde aus der Windvorhersage, nötige Leistung je Tag, genau ein bester Tag", days.length >= 5 && best.length === 1 && best[0].need === Math.min(...needs) && Math.max(...needs) - Math.min(...needs) > 30 && days.every((d) => d.hour >= 7 && d.hour <= 20),
    days.map((d) => `${d.label}: ${d.need} W (${d.wind})`).join(" | "));
  await page.evaluate(() => { const p = [...document.querySelectorAll("#map path.leaflet-interactive")].pop(), b = p.getBoundingClientRect();
    p.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: b.x + b.width / 2, clientY: b.y + b.height / 2 })); });
  await page.waitForSelector("#segSheet .t", { timeout: 5000 }).catch(() => {});
  await page.click("#segSheet button.ghost"); await page.waitForSelector("#segSheet .day.best", { timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(SHOTS, "karte-bester-tag.png") });
  const sheet = await page.evaluate(() => ({ rows: document.querySelectorAll("#segSheet .day").length, best: (document.querySelector("#segSheet .day.best") || {}).textContent, note: [...document.querySelectorAll("#segSheet .note")].pop().textContent, rain: /Regen 60 %/.test(document.querySelector("#segSheet .days").textContent) }));
  check("F39", "Segment-Blatt zeigt die Tage als Liste, hebt den besten hervor und nennt Regen", sheet.rows === days.length && /W$/.test(sheet.best || "") && /^Am leichtesten: /.test(sheet.note) && sheet.rain, `${sheet.rows} Tage · ${sheet.note}`);
  // --- Karte: KOM-Runde ---
  const rd = await page.evaluate(() => { const r = __kp.komRound(12); return { n: r.segs.length, pct: r.segs.map((c) => c.b.pct), why: r.why, far: __kp.komRound(0.05).why }; });
  check("F40", "KOM-Runde wählt nur machbare Segmente in der Nähe (höchstens drei); ohne Treffer steht der Grund da", rd.n >= 1 && rd.n <= 3 && rd.pct.every((p) => p <= 100) && /kein geladenes Segment/.test(rd.far), `${rd.n} Segmente, ${rd.pct.join("/")} % · sonst: ${rd.far}`);
  await page.click("#segSheet .x"); await page.waitForTimeout(200);
  await page.click("#roundBtn"); await page.waitForTimeout(500);
  const rs = await page.evaluate(() => ({ t: document.querySelector("#segSheet .t").textContent, rows: document.querySelectorAll("#segSheet .day").length }));
  await page.screenshot({ path: path.join(SHOTS, "karte-kom-runde.png") });
  let via = "";
  await page.route(/routing\.openstreetmap\.de/, (r) => { via = r.request().url(); r.fallback(); });
  await page.click("#segSheet button.navGo"); await page.waitForFunction(() => window.__nav.route(), null, { timeout: 10000 }).catch(() => {}); await page.waitForTimeout(500);
  const pts = (via.match(/driving\/([^?]+)/) || ["", ""])[1].split(";");
  check("F40", "„Runde starten“ führt über Start, Mitte und Ende jedes Segments und zurück zum Standort", rs.t === "KOM-Runde" && rs.rows === rd.n && pts.length === 2 + 3 * rd.n && pts[0] === pts[pts.length - 1] && await page.evaluate(() => !!__nav.route() && segSheet.style.display === "none"), `${pts.length} Wegpunkte`);
  // --- Training: Fahrten aus Strava abhaken ---
  await page.evaluate(([a, b, c]) => { const tp = __train.tp(); tp[0].date = a; tp[1].date = b; tp[2].date = c; }, [dayStr(-3), dayStr(-2), dayStr(-1)]);
  await page.click('#tabs button[data-v="train"]');
  await page.waitForFunction(() => __train.acts().list.length > 0, null, { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(400);
  const m = await page.evaluate(() => { const tp = __train.tp(); return { n: __train.acts().list.length, d0: tp[0].done, r0: tp[0].result, d1: tp[1].done, d2: tp[2].done, msg: planMsg.textContent, card: [...document.querySelectorAll("#planWeeks .wk small")].map((x) => x.textContent).find((x) => /aus Strava/.test(x)) }; });
  check("F41", "Fahrt aus Strava hakt die Planeinheit des Tages ab; zu kurze Fahrten, Läufe und der FTP-Test zählen nicht", m.n === 16 && m.d0 === dayStr(-3) && m.r0 && m.r0.act === 1 && m.r0.avg === 190 && !m.d1 && !m.d2 && /Eine Fahrt aus Strava/.test(m.msg) && /aus Strava: 1:10 h, Ø 190 W/.test(m.card || ""), `${m.msg} · ${m.card}`);
  await page.click('#tabs button[data-v="dash"]'); await page.click('#tabs button[data-v="train"]'); await page.waitForTimeout(300);
  check("N3", "Strava-Abgleich höchstens alle drei Stunden (ein Abruf trotz erneutem Öffnen)", listCalls === 1, listCalls + " Abrufe");
  // --- Vorschläge ---
  const a1 = await page.evaluate(() => ({ text: planAdvice.querySelector("p").textContent, btn: planAdvice.querySelector(".go").textContent, shown: planAdvice.style.display !== "none" }));
  await page.screenshot({ path: path.join(SHOTS, "training-vorschlag.png") });
  await page.click("#planAdvice .go"); await page.waitForTimeout(300);
  const a2 = await page.evaluate(() => { const tp = __train.tp(); return { d1: tp[1].date, d2: tp[2].date, adv: __train.advice() }; });
  check("F42", "Zwei offene Einheiten → Vorschlag „Plan schieben“; erst der Tipp verschiebt die offenen Einheiten", a1.shown && /^2 Einheiten sind offen/.test(a1.text) && a1.btn === "Plan um eine Woche schieben" && a2.d1 === dayStr(5) && a2.d2 === dayStr(6), `${a1.text} → ${a2.d1}, ${a2.d2}`);
  // deutlich ermüdet: vier lange harte Tage → nächste harte Einheit leichter
  for (let k = 1; k <= 4; k++) rides.push(ride(200 + k, -k - 3, 200, 235, true));
  const hard = await page.evaluate(async (d) => { const tp = __train.tp(), w = tp.find((x) => !x.done && !x.steps.some((s) => s.test) && x.steps.some((s) => !s.free && s.b >= 0.88)); w.date = d; await __train.sync(true); const f = __train.form(), c = f[f.length - 1];
    return { id: w.id, name: w.name, max: Math.max(...w.steps.filter((s) => !s.free).map((s) => s.b)), tsb: Math.round(c.ctl - c.atl), adv: (__train.advice() || {}).text, btn: (__train.advice() || {}).btn }; }, dayStr(1));
  await page.click("#planAdvice .go"); await page.waitForTimeout(300);
  const eased = await page.evaluate((id) => { const w = __train.tp().find((x) => x.id === id); __train.start(id); const t = +wkTarget.textContent.split("–")[0]; document.querySelector("#wkStop").click(); return { ease: w.ease, t, first: w.steps[0].a, txt: [...document.querySelectorAll("#train .wk small")].some((x) => /10 % leichter/.test(x.textContent)), again: __train.advice() }; }, hard.id);
  check("F42", "Deutlich ermüdet (Frische unter −25) → Vorschlag, die nächste harte Einheit 10 % leichter zu fahren; Vorgaben sinken", hard.tsb < -25 && /deutlich ermüdet/.test(hard.adv || "") && hard.btn === "10 % leichter machen" && eased.ease === 0.9 && eased.txt && Math.abs(eased.t - Math.round(eased.first * 0.9 * 250)) <= 1 && !eased.again, `Frische ${hard.tsb} · ${hard.adv} · erstes Ziel ${eased.t} W`);
  await page.evaluate(() => { localStorage.setItem("kp_adv", ""); });
  // --- Übersicht je Woche und Monat ---
  await page.evaluate(() => document.querySelector("#statBox").scrollIntoView({ block: "center" })); await page.waitForTimeout(400);
  const st = await page.evaluate(async () => { const b = document.querySelector("#statBox"), q = () => ({ tiles: [...b.querySelectorAll(".tile")].map((t) => t.querySelector("b").textContent + " " + t.querySelector("span").textContent), rows: b.querySelectorAll(".srow").length, first: b.querySelector(".srow .lbl").textContent, on: b.querySelector(".segc .on").textContent });
    const w = q(), sw = __train.stats("w", 8), all = __train.acts().list, d56 = sw[7].from, inW = all.filter((a) => a[1] >= d56), km = sw.reduce((s, o) => s + o.m, 0), over = b.scrollWidth > b.clientWidth + 1;
    b.querySelectorAll(".segc button")[1].click(); await new Promise((r) => setTimeout(r, 100)); const m = q(), sm = __train.stats("m", 5);
    return { w, m, over, okSum: sw.reduce((s, o) => s + o.n, 0) === inW.length && Math.abs(km - inW.reduce((s, a) => s + a[6], 0)) < 1 && km > 0, up: sw.reduce((s, o) => s + o.up, 0), mN: sm.reduce((s, o) => s + o.n, 0), saved: localStorage.getItem("kp_statm") }; });
  await page.screenshot({ path: path.join(SHOTS, "training-fahrten.png") });
  check("F55", "Übersicht: Stunden, Kilometer und Höhenmeter der laufenden Woche, acht Wochen mit Balken, umschaltbar auf fünf Monate; Summen stimmen mit den Strava-Fahrten überein", st.w.tiles.length === 3 && /^\d+:\d\d Stunden$/.test(st.w.tiles[0]) && / Kilometer$/.test(st.w.tiles[1]) && / Höhenmeter$/.test(st.w.tiles[2]) && st.w.rows === 8 && st.w.first === "Diese Woche" && st.w.on === "Woche" && st.m.rows === 5 && st.m.on === "Monat" && st.saved === '"m"' && st.okSum && st.up > 0 && st.mN > 0 && !st.over, `${st.w.tiles.join(", ")} · Monat: ${st.m.first}`);
  await page.evaluate(() => document.querySelectorAll("#statBox .segc button")[0].click());
  // --- Auswertung: Leistungskurve, Wochenbelastung, Frische-Vorschau ---
  const an = await page.evaluate(async () => { const dur = [5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 300, 480, 600, 900, 1200, 1800, 2700, 3600], mk = (k) => dur.map((d) => Math.round(k * (250 + 9000 / (d + 5))));
    __kp.curve2 = () => ({ dur, recent: { n: 4, best: mk(1.04) }, before: { n: 9, best: mk(1) } }); __train.renderAna();
    const b = document.querySelector("#anaBox"); b.scrollIntoView({ block: "start" }); await new Promise((r) => setTimeout(r, 300));
    const svgs = b.querySelectorAll("svg"), r = svgs[0].getBoundingClientRect(); svgs[0].dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: r.left + r.width * 0.4, clientY: r.top + 40, pointerType: "touch" }));
    const fc = __train.forecast(14), wl = __train.weekLoads(8);
    return { h: [...b.querySelectorAll("h4")].map((x) => x.textContent), tiles: [...b.querySelectorAll(".tile")].map((t) => t.querySelector("b").textContent + " " + t.querySelector("span").textContent + " " + t.querySelector("small").textContent), lines: svgs[0].querySelectorAll("path.ln").length, legend: b.querySelector(".legend").textContent,
      tip: b.querySelector(".tip").textContent, rows: b.querySelectorAll(".srow").length, notes: [...b.querySelectorAll(".notes li")].map((x) => x.textContent), svgN: svgs.length, fcN: fc.length, planned: fc.some((p) => p.l > 0), wl: wl.reduce((s, o) => s + o.load, 0), tsb: __train.tsb(), over: b.scrollWidth > b.clientWidth + 1 }; });
  await page.screenshot({ path: path.join(SHOTS, "training-auswertung.png") });
  await page.evaluate(() => document.querySelector("#anaBox h4:nth-of-type(2)").scrollIntoView({ block: "start" })); await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(SHOTS, "training-auswertung-2.png") });
  check("F58", "Auswertung: Leistungskurve der letzten vier Wochen gegen davor (Kennzahlen 5 s, 2 min, 20 min mit Veränderung), Belastung je Woche, Frische-Vorschau für 14 Tage nach Plan, dazu Erkenntnisse in Worten", an.h.join("|") === "Leistungskurve|Belastung je Woche|Frische in den nächsten 14 Tagen" && an.tiles.length === 3 && /^335 Watt · 2 min \+13 W zu davor$/.test(an.tiles[1]) && an.lines === 2 && an.legend === "Letzte 4 WochenDavor" && /Letzte 4 Wochen \d+ W · davor \d+ W/.test(an.tip) && an.rows === 8 && an.svgN === 2 && an.fcN === 14 && an.wl > 0 && an.tsb != null && an.notes.length === 3 && /2-Minuten-Leistung liegt bei 335 W – 13 W mehr/.test(an.notes[0]) && !an.over, an.notes.join(" | "));
  // --- Formkurve ---
  await page.evaluate(() => document.querySelector("#formBox").scrollIntoView({ block: "center" })); await page.waitForTimeout(500);
  const f0 = await page.evaluate(() => { const b = document.querySelector("#formBox"), svg = b.querySelector("svg"), r = svg.getBoundingClientRect();
    svg.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: r.left + r.width * 0.4, clientY: r.top + 40, pointerType: "touch" }));
    return { tiles: [...b.querySelectorAll(".tile")].map((t) => t.querySelector("span").textContent + " " + t.querySelector("b").textContent), lines: b.querySelectorAll("path.ln").length, legend: b.querySelector(".legend").textContent, ends: [...b.querySelectorAll("text.end")].map((t) => t.textContent),
      tip: b.querySelector(".tip").textContent, rows: b.querySelectorAll("table tr").length, hint: [...b.querySelectorAll(".hint")].pop().textContent, over: b.scrollWidth > b.clientWidth + 1 }; });
  await page.screenshot({ path: path.join(SHOTS, "training-form.png") });
  check("F43", "Formkurve: Fitness, Ermüdung und Frische als Kennzahlen, zwei beschriftete Linien über acht Wochen, Tageswerte per Fingertipp, Tabelle", f0.tiles.length === 3 && /^Fitness \d+$/.test(f0.tiles[0]) && /^Frische [+−]?\d+$/.test(f0.tiles[2]) && f0.lines === 2 && f0.legend === "FitnessErmüdung" && f0.ends.length === 2 && /Fitness \d+ · Ermüdung \d+ · Frische/.test(f0.tip) && f0.rows === 9 && /geschätzt/.test(f0.hint) && !f0.over,
    `${f0.tiles.join(", ")} · ${f0.tip}`);
  await page.evaluate(() => { document.documentElement.classList.add("dark"); }); await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(SHOTS, "training-form-dunkel.png") });
  // --- Menü: erste Schritte, Zahlenformat, Tippflächen ---
  await page.click('#tabs button[data-v="setup"]'); await page.waitForTimeout(500);
  const g0 = await page.evaluate(() => ({ head: document.querySelector("#guide .gh b").textContent, rows: [...document.querySelectorAll("#guide .gs")].map((r) => r.querySelector("span").textContent + (r.classList.contains("done") ? " ✓" : "")), bike: bike.value,
    hit: (() => { const s = document.querySelector("#secRide > summary"), r = s.getBoundingClientRect(), e = document.elementFromPoint(r.left + 40, r.top - 9); return !!e && e.closest("summary") === s && r.height + 24 >= 44; })() }));
  await page.click("#guide .gs:first-of-type"); await page.waitForTimeout(300);
  const g1 = await page.evaluate(() => { const o = secSens.open; document.querySelector("#guide .gh button").click(); return { o, hidden: guide.style.display === "none" }; });
  check("F48", "Menü zeigt „Erste Schritte“ mit Stand (Strava verbunden ✓), ein Tipp öffnet den Abschnitt, „Ausblenden“ blendet aus", g0.head === "Erste Schritte · noch 2" && g0.rows.join("|") === "Powermeter koppeln|Strava verbinden ✓|FTP und Gewicht prüfen" && g1.o && g1.hidden, g0.head + " · " + g0.rows.join(", "));
  check("N8", "Zahlen im Menü in deutscher Schreibweise (10,5 kg); Abschnittszeilen sind auf mindestens 44 px Höhe antippbar", g0.bike === "10,5" && g0.hit, `Rad ${g0.bike} kg`);
  // --- KOM-Reiter: Einschätzung; Datensicherung ---
  await page.click('#tabs button[data-v="ride"]'); await page.waitForTimeout(1500);
  const kv = await page.evaluate(() => ({ t: komVerdict.textContent, c: komVerdict.className }));
  const lay = await page.evaluate(RIDE_LAYOUT);
  check("N10", "KOM-Reiter: die Live-Anzeige füllt einen Bildschirm ohne Überlagerungen, die Liste der machbaren KOMs liegt darunter", lay.n >= 2 && !lay.clash && lay.inside && lay.below && lay.scroll, `${lay.n} sichtbare Blöcke`);
  check("F44", "KOM-Reiter nennt, ob das nächste Segment machbar ist", /^(Machbar|Knapp machbar|Sehr schwer|Derzeit außer Reichweite).* \(\d+ % deiner Leistung\)$/.test(kv.t) && /ok|warn|bad/.test(kv.c), kv.t);
  await page.evaluate(() => document.querySelector("#komCan").scrollIntoView({ block: "start" })); await page.waitForTimeout(300);
  const kc0 = await page.evaluate(() => { const rows = [...document.querySelectorAll("#komCan .kc")]; return { n: rows.length, pct: rows.map((r) => parseInt(r.querySelector(".right span").textContent)), w: rows[0] && rows[0].querySelector(".right b").textContent, last: rows.length && rows[rows.length - 1].querySelector(".main b").textContent, hint: (document.querySelector("#komCan .formHint") || {}).textContent }; });
  await page.evaluate(() => { const rows = document.querySelectorAll("#komCan .kc"); rows[rows.length - 1].querySelector(".star").click(); });
  await page.waitForFunction(() => /^Bester Tag: /.test((document.querySelector("#komCan .day") || {}).textContent || ""), null, { timeout: 6000 }).catch(() => {});
  const kc1 = await page.evaluate(() => { const r = document.querySelector("#komCan .kc"); return { first: r.querySelector(".main b").textContent, on: r.querySelector(".star").classList.contains("on"), day: (r.querySelector(".day") || {}).textContent, fav: JSON.parse(localStorage.getItem("kp_fav")).length, over: komCan.scrollWidth > komCan.clientWidth + 1 }; });
  await page.screenshot({ path: path.join(SHOTS, "kom-machbar.png") });
  await page.evaluate(() => document.querySelector("#komCan .kc .main").click()); await page.waitForTimeout(500);
  const kc2 = await page.evaluate(() => ({ view: document.querySelector(".view.on").id, sheet: segSheet.style.display !== "none" && segSheet.querySelector(".t").textContent }));
  await page.evaluate(() => { const x = segSheet.querySelector(".x"); if (x) x.click(); document.querySelector("#komCan .star").click(); });
  check("F57", "Machbare KOMs: Liste nach nötiger Leistung sortiert (leichteste zuerst), Stern merkt ein Segment vor, setzt es nach oben und zeigt den besten Tag; Tipp öffnet es auf der Karte", kc0.n >= 1 && kc0.pct.every((p, i) => i === 0 || p >= kc0.pct[i - 1]) && kc0.pct.every((p) => p <= 112) && /^\d+ W$/.test(kc0.w) && kc1.first === kc0.last && kc1.on && kc1.fav === 1 && /^Bester Tag: .* Uhr · .* · \d+ W \(\d+ %\)$/.test(kc1.day || "") && !kc1.over && kc2.view === "map-view" && kc2.sheet === kc1.first, `${kc0.n} Segmente, ${kc0.pct.join("/")} % · ${kc1.day}`);
  const dp = await page.evaluate(async () => { const seg = __kp.segs()[0], c0 = __kp.cfg().ftp; const easy = __kp.segDeep(seg); __kp.cfg().ftp = 120; seg._deep = null; seg._info = null; const hard = __kp.segDeep(seg); __kp.cfg().ftp = c0; seg._deep = null;
    const fast = Object.assign({}, seg, { kom: 20, _deep: null, _info: null, _pk: null, id: 991 }), el = __kp.segDeep(fast);
    const own = Object.assign({}, seg, { pr: seg.kom + 4, prN: 3, _deep: null, id: 992 }), mine = Object.assign({}, seg, { pr: seg.kom, prN: 1, _deep: null, id: 993 });
    window.__pr = [__kp.segDeep(own).lines[0], __kp.segDeep(mine).lines[0]];
    const la = seg.lat.concat(seg.lat.slice().reverse()), lo = seg.lon.concat(seg.lon.slice().reverse()), hs = seg.ele.concat(seg.ele.slice().reverse());
    __kp.cfg().ftp = 120; const round = KP.buildSegment({ id: "994", name: "Runde", kom: seg.kom * 2, pts: la.map((x, i) => [x, lo[i], hs[i]]) }); window.__loop = __kp.segDeep(round).lines.join(" "); __kp.cfg().ftp = c0;
    return { loop: window.__loop, pr: window.__pr, easy: easy.lines.length, hard: hard.lines, best: hard.best, kom: seg.kom, tail: hard.tail, solo: el.solo, elite: el.lines[0] }; });
  check("F61", "Ehrliche Einschätzung: bei zu wenig Leistung nennt die App die eigene bestmögliche Zeit und ab wie viel Rückenwind es reicht; eine allein unplausible KOM-Zeit wird so benannt", dp.easy === 0 && dp.best > dp.kom && /^Mit deiner Leistung heute etwa \d:\d\d – \d+ s über der Bestzeit\.$/.test(dp.hard[0]) && (dp.tail > 0 ? /^Machbar ab etwa \d+,\d m\/s Rückenwind/.test(dp.hard[1]) : /Auch mit starkem Rückenwind/.test(dp.hard[1])) && dp.solo === false && /allein kaum zu fahren/.test(dp.elite), dp.hard.join(" "));
  check("F65", "Eigene Strava-Bestzeit je Segment: Zeit, Zahl der Versuche und Abstand zum KOM; eigene KOMs werden als solche benannt", /^Deine Strava-Bestzeit: \d:\d\d bei 3 Versuchen – 4 s über dem KOM\.$/.test(dp.pr[0]) && /^Du hältst hier schon die Bestzeit/.test(dp.pr[1]), dp.pr.join(" | "));
  check("F61", "Bei einem Rundkurs nennt die App keinen nötigen Rückenwind, sondern dass Wind dort kaum hilft", /Rundkurs oder wechselt stark die Richtung/.test(dp.loop) && !/Rückenwind genau von hinten/.test(dp.loop), dp.loop);
  await page.evaluate(() => { const rows = document.querySelectorAll("#komCan .kc"); rows[rows.length - 1].querySelector(".star").click(); });
  await page.waitForFunction(() => { const x = document.querySelector("#komCan .sugg"); return x && x.style.display !== "none"; }, null, { timeout: 6000 }).catch(() => {});
  const sg = await page.evaluate(() => { const x = document.querySelector("#komCan .sugg"), b = x.querySelector("button"), t = x.querySelector("p") ? x.querySelector("p").textContent : ""; let eased = null, lbl = null;
    if (b) { lbl = b.textContent; b.click(); eased = __train.tp().filter((w) => w.ease === 0.8).length; }
    document.querySelector("#komCan .star").click(); return { t, lbl, eased, toast: toast.textContent }; });
  check("F62", "Versuchsvorschlag: für gemerkte Segmente nennt die App Tag und Uhrzeit mit passendem Wind und die Frische dann; die Einheiten davor lassen sich per Knopf leichter stellen", /^.+, (gegen \d+|\d+–\d+) Uhr: .+ \(\d+ %\)\. Frische dann [+−]\d+\.( Du bist dann noch müde – erwarte keinen Bestwert\.)?$/.test(sg.t) && (sg.lbl == null || (sg.eased >= 1 && /leichter/.test(sg.toast))), sg.t + (sg.lbl ? ` · „${sg.lbl}“ → ${sg.eased} Einheit(en)` : " · kein Training davor"));
  await page.click('#tabs button[data-v="ride"]'); await page.waitForTimeout(300);
  const bk = await page.evaluate(() => { localStorage.setItem("kp_cfg", JSON.stringify(__kp.cfg())); const b = __kp.backupData(), keys = Object.keys(b.data), cfg = JSON.parse(b.data.kp_cfg); cfg.ftp = 261; b.data.kp_cfg = JSON.stringify(cfg); b.data.kp_strava = '{"secret":"x"}';
    const bad = [__kp.restore("kein json"), __kp.restore('{"app":"anders","data":{}}')], ok = __kp.restore(JSON.stringify(b));
    return { keys, bad, ok, ftp: JSON.parse(localStorage.getItem("kp_cfg")).ftp, strava: JSON.parse(localStorage.getItem("kp_strava")).access }; });
  check("F45", "Datensicherung enthält Einstellungen, Plan und Segmente, aber keine Strava-Schlüssel; Einlesen stellt sie wieder her, Fremddateien werden abgelehnt", bk.keys.includes("kp_cfg") && bk.keys.includes("kp_tp") && bk.keys.includes("kp_segs") && !bk.keys.includes("kp_strava") && !bk.keys.includes("kp_token") && bk.bad.every((x) => /keine Sicherung/.test(x)) && bk.ok === "" && bk.ftp === 261 && bk.strava === "TOK", `${bk.keys.length} Einträge · FTP nach dem Einlesen ${bk.ftp}`);
  // ---- Auswertung: Fahrt-Bericht, Bestwerte, Vergleich, Monat, Rolle gegen Straße ----
  const ev = await page.evaluate(async () => {
    const pa = __kp.pcActs(), A = __train.acts(), day = (n) => new Date(Date.now() - n * 86400000).toLocaleDateString("sv");
    for (const k of Object.keys(pa)) delete pa[k];
    const mk = (id, n, b2, b20, ind) => { pa[id] = { t: Date.now() - n * 86400000, b: __kp.PC_DUR.map((d, i) => (i <= 8 ? b2 + (8 - i) * 10 : i <= 14 ? b20 + (14 - i) * 8 : b20 - 20)) }; A.list.push([id, day(n), 3600, 200, 1, "Test " + id, 30000, 200, ind ? 1 : 0]); };
    A.list.length = 0; mk(901, 3, 320, 250, 0); mk(902, 6, 300, 245, 0); mk(903, 2, 290, 228, 1); mk(904, 5, 280, 225, 1);
    const r = __kp.rec(), t0 = Math.round(Date.now() / 1000) - 500; r.samples.length = 0; for (let i = 0; i < 420; i++) r.samples.push([t0 + i, 52.4, 13.05, 30, i * 8, 8, i >= 100 && i < 240 ? 360 : 180, 150, 90]);
    r.dist = 3360; r.mov = 420; r.pSum = 140 * 360 + 280 * 180; r.pN = 420; r.elev = 12; r.on = false; r.indoor = false; r.title = "Testfahrt"; r.efforts = [{ id: "1", name: "Testsegment", t: 61.5, kom: 60, cmp: "" }];
    const rep = __kp.finishRide(), left = __kp.rec().samples.length; __train.renderReports();
    const head = document.querySelector("#repBox .repHead"), wasOpen = !!document.querySelector("#repBox .repBody"); if (!wasOpen) head.click();
    const body = document.querySelector("#repBox .repBody"), o = { rep, left, head: head.textContent, chart: !!body.querySelector("svg path.ln"), zones: body.querySelectorAll(".srow .sbar").length, fz: body.querySelector(".fz").textContent, pr: [...body.querySelectorAll(".pr")].map((x) => x.textContent), toast: toast.textContent, stored: JSON.parse(localStorage.getItem("kp_reps")).length };
    // Vergleich zweier Versuche
    const seg = __kp.segs()[0], tot = Math.round(seg.total), trace = (t, slowAt) => { const d = [], w = []; let x = 0; for (let k = 1; k <= Math.ceil(t / 2); k++) { const f = k * 2 / t; x = Math.min(tot, tot * (slowAt ? (f < 0.5 ? f * 1.12 : 0.56 + (f - 0.5) * 0.88) : f)); d.push(Math.round(x)); w.push(400); } d[d.length - 1] = tot; return { d, w }; };
    for (const k of Object.keys(__kp.traces())) delete __kp.traces()[k];
    __kp.saveTrace(seg.id, 56, trace(56, false)); const one = __kp.tryCompare(seg.id); __kp.saveTrace(seg.id, 62, trace(62, true)); const cmp = __kp.tryCompare(seg.id);
    document.querySelector('#tabs button[data-v="map-view"]').click(); await new Promise((q) => setTimeout(q, 500)); __nav.showSeg(seg);
    const cb = document.querySelector("#segSheet .cmpBtn"); if (cb) cb.click();
    o.cmp = { one, cmp, btn: !!cb, lines: document.querySelectorAll("#segSheet .cmpBox svg path.ln").length, txt: (document.querySelector("#segSheet .cmpBox p") || {}).textContent, legend: (document.querySelector("#segSheet .cmpBox .legend") || {}).textContent };
    document.querySelector("#segSheet .x").click(); document.querySelector('#tabs button[data-v="train"]').click(); await new Promise((q) => setTimeout(q, 300));
    // Monatsbericht und Rolle gegen Straße
    __train.renderMonth(); const m = __train.monthData(0), m1 = __train.monthData(1); const nextOff0 = document.querySelectorAll("#monthBox .mnav button")[1].disabled;
    if (!document.querySelector("#monthBox .tiles")) document.querySelectorAll("#monthBox .mnav button")[0].click();       // Monatsanfang: die Testfahrten liegen im Vormonat
    o.month = { n: m.n + m1.n, tiles: document.querySelectorAll("#monthBox .tiles div").length, name: document.querySelector("#monthBox .mnav b").textContent, notes: document.querySelector("#monthBox .notes") ? document.querySelector("#monthBox .notes").textContent : "", nextOff: nextOff0 };
    document.querySelectorAll("#monthBox .mnav button")[0].click(); o.month.prev = document.querySelector("#monthBox .mnav b").textContent;
    o.ir = __train.indoorRatio(); __train.renderAna(); const fit = document.getElementById("inPctFit"); o.irBtn = fit ? fit.textContent : ""; o.irNote = [...document.querySelectorAll("#anaBox .notes li")].map((x) => x.textContent).find((x) => /^Rolle gegen Straße/.test(x)) || "";
    if (fit) fit.click(); o.inPct = document.getElementById("inPct").value;
    return o; });
  check("F79", "Fahrt-Bericht: nach dem Speichern bleibt ein Bericht mit Kennzahlen, Leistungskurve, Zeit in den Zonen, Segmenten und Fazit; die Aufzeichnung ist danach leer", ev.rep && ev.left === 0 && ev.stored >= 1 && /Testfahrt/.test(ev.head) && ev.chart && ev.zones >= 2 && ev.rep.np > ev.rep.avgP && /KOM-Versuch, am nächsten dran: Testsegment \(\+1,5 s\)/.test(ev.fz), ev.fz);
  check("F80", "Bestwerte-Meldung: neue beste Leistung wird sofort gemeldet und steht im Bericht; kürzere Fahrt als die Dauer zählt nicht", ev.pr.some((x) => /Neue beste 2-Minuten-Leistung: 360 W \(bisher 320 W\)/.test(x)) && !ev.pr.some((x) => /20-Minuten/.test(x)) && /^Neue beste /.test(ev.toast), ev.pr.join(" | "));
  check("F81", "Vergleich zweier Versuche: Tempo über die Strecke als zwei Linien und die Stelle mit dem größten Zeitverlust; bei nur einem Versuch kein Vergleich", ev.cmp.one === null && ev.cmp.btn && ev.cmp.lines === 2 && ev.cmp.cmp.loss && ev.cmp.cmp.loss.from >= ev.cmp.cmp.x[9] && /liegt die meiste Zeit zwischen \d+ m und \d+ m \(\+\d,\d s\)/.test(ev.cmp.txt || "") && /Bester \(0:56/.test(ev.cmp.legend || ""), ev.cmp.txt);
  check("F82", "Monatsbericht: Fahrten, Zeit, Strecke, Höhenmeter, Belastung und Bestwerte je Monat, mit Blättern", ev.month.n === 4 && ev.month.tiles === 6 && ev.month.nextOff && ev.month.prev !== ev.month.name && /2-Minuten-Leistung im Monat|KOM-Versuch/.test(ev.month.notes), `${ev.month.name}: ${ev.month.notes.slice(0, 90)}`);
  check("F83", "Rolle gegen Straße: Verhältnis aus den besten 20-Minuten-Leistungen drinnen und draußen, per Knopf als Einstellung übernommen", ev.ir && ev.ir.pct === 91 && /drinnen 228 W, draußen 250 W – das sind 91 %/.test(ev.irNote) && ev.irBtn === "Rolle auf 91 % stellen" && ev.inPct === "91", ev.irNote);
  // ---- Tagesübersicht ----
  const dy = await page.evaluate(async () => {
    const d0 = new Date(); d0.setHours(0, 0, 0, 0); const b = d0.getTime(), H = 3600000, p = (n) => String(n).padStart(2, "0"), td = `${d0.getFullYear()}-${p(d0.getMonth() + 1)}-${p(d0.getDate())}`;
    const fc = (f) => ({ t: Date.now(), day: td, rise: b + 8 * H, set: b + 17 * H, h: Array.from({ length: 24 }, (_, i) => [b + i * H].concat(f(i))) }), hard = { steps: [{ dur: 3600, a: 1, b: 1 }] }, io = __train.inOut;
    const o = { good: io(null, fc(() => [12, 5, 3]), b + 9 * H), wet: io(null, fc(() => [12, 80, 3]), b + 9 * H), later: io(null, fc((i) => [12, i < 13 ? 80 : 5, 3]), b + 9 * H), dark: io(null, fc(() => [12, 5, 3]), b + 16.5 * H),
      cold: io(hard, fc(() => [3, 5, 3]), b + 9 * H), coldEasy: io({ steps: [{ dur: 3600, a: 0.6, b: 0.6 }] }, fc(() => [3, 5, 3]), b + 9 * H), ice: io(null, fc(() => [-2, 5, 3]), b + 9 * H), none: io(null, null, b) };
    document.querySelector('#tabs button[data-v="train"]').click(); __kp.setIndoor(false); indoor.checked = false; await __train.loadDayFc(true); await new Promise((r) => setTimeout(r, 300));
    o.head = dayBox.querySelector(".dHead").textContent; o.tiles = [...dayBox.querySelectorAll(".tile")].map((t) => t.textContent); o.rows = [...dayBox.querySelectorAll(".dRow")].map((x) => x.querySelector("small").textContent + ": " + x.querySelector("b").textContent);
    o.ioText = dayBox.querySelector(".dRow.io").textContent; o.top = dayBox.getBoundingClientRect().top < indoorRow.getBoundingClientRect().top; o.wide = dayBox.scrollWidth <= dayBox.clientWidth + 1 && [...dayBox.querySelectorAll(".tile b")].every((x) => x.scrollWidth <= x.parentNode.clientWidth + 1);
    const btn = document.getElementById("dayIo"); o.btn = btn && btn.textContent; if (btn) btn.click(); await new Promise((r) => setTimeout(r, 200));
    o.after = __kp.indoor() + "/" + indoor.checked + "/" + !document.getElementById("dayIo") + "/" + /Die App steht schon auf Rolle/.test(dayBox.textContent); dayBox.scrollIntoView({ block: "start" }); return o; });
  await page.screenshot({ path: path.join(SHOTS, "training-heute.png") });
  await page.evaluate(() => { __kp.setIndoor(false); indoor.checked = false; __train.renderDay(); });
  check("F88", "Empfehlung drinnen oder draußen: bestes Zeitfenster bei Tageslicht; Regen, Glätte und Dunkelheit sprechen für die Rolle, Kälte nur bei harten Einheiten", dy.good.where === "out" && /^Jetzt: 12 °C, Regen 5 %, Wind 3 m\/s\. Hell bis 17:00\.$/.test(dy.good.text) && dy.wet.head === "Heute drinnen" && /Regen 80 %/.test(dy.wet.text) && dy.later.where === "out" && /^Ab 13:00 Uhr/.test(dy.later.text) && dy.dark.where === "in" && /Tageslicht nicht mehr – Sonnenuntergang 17:00/.test(dy.dark.text) && dy.cold.head === "Eher drinnen" && /nur 3 °C – und Intervalle/.test(dy.cold.text) && dy.coldEasy.where === "out" && dy.ice.head === "Heute drinnen" && /Glättegefahr/.test(dy.ice.text) && dy.none === null, `${dy.good.text} | ${dy.wet.text} | ${dy.later.text} | ${dy.dark.text} | ${dy.cold.text}`);
  check("F89", "Tagesübersicht oben im Training: Datum, Frische, Fitness und Wochenstunden, Form in einem Satz, Einheit des Tages, Empfehlung mit Knopf zum Umstellen", dy.top && dy.wide && dy.tiles.length === 3 && /Frische/.test(dy.tiles[0]) && /Fitness/.test(dy.tiles[1]) && /^\d+:\d\d hdiese Woche\d+ Punkte$/.test(dy.tiles[2]) && dy.rows.length >= 3 && /^Form: /.test(dy.rows[0]) && /^Training heute: /.test(dy.rows[1]) && /^(Drinnen oder draußen|Falls du heute fährst): Heute drinnen$/.test(dy.rows[2]) && dy.btn === "Auf Rolle umstellen" && dy.after === "true/true/true/true", `${dy.head} · ${dy.tiles.join(" | ")} · ${dy.rows.join(" | ")} · ${dy.ioText}`);
  check("N5", "Keine Skriptfehler", page.errs.length === 0, page.errs.join("; "));
  // --- neue Fassung lädt von selbst (ohne Service Worker, wie in der iPhone-App) ---
  await page.evaluate(() => { sessionStorage.setItem("kp_t_day", "1"); localStorage.removeItem("kp_dayseen"); });
  const up0 = await page.evaluate(async () => { const idle = await __kp.checkUpdate(), of = window.fetch; window.__mark = 1; try { sessionStorage.removeItem("kp_upd"); } catch (e) {}
    window.fetch = async (u, o) => (/\.(js|html)$/.test(String(u)) ? new Response("", { headers: { etag: o && o.cache === "force-cache" ? '"alt"' : '"neu"' } }) : of(u, o));
    __kp.rec().on = true; const found = await __kp.checkUpdate(), hint = toast.style.display !== "none" && toast.textContent, still = window.__mark === 1;
    __kp.rec().on = false; __kp.checkUpdate(); return { idle, found, hint, still }; });
  const reloaded = await page.waitForFunction(() => !window.__mark && !!window.__kp, null, { timeout: 9000 }).then(() => true).catch(() => false);
  check("N11", "Eine neue Fassung im Netz wird erkannt: während der Aufzeichnung nur ein Hinweis, sonst lädt sie von selbst; ohne Änderung passiert nichts", up0.idle === false && up0.found === true && /^Neue Version verfügbar/.test(up0.hint || "") && up0.still && reloaded, JSON.stringify(up0) + " · neu geladen: " + reloaded);
  const seen1 = await page.evaluate(async () => { await new Promise((r) => setTimeout(r, 400)); const p = (n) => String(n).padStart(2, "0"), d = new Date(); return { view: __kp.view(), seen: JSON.parse(localStorage.getItem("kp_dayseen")) === `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}` }; });
  await page.reload(); await page.waitForFunction(() => !!window.__train, null, { timeout: 9000 }); await page.waitForTimeout(500);
  const seen2 = await page.evaluate(() => __kp.view());
  check("F90", "Einmal am Tag öffnet die App mit der Tagesübersicht, danach wieder wie gewohnt", reloaded && seen1.view === "train" && seen1.seen && seen2 !== "train", `erster Start: ${seen1.view}, zweiter Start: ${seen2}`);
  await ctx.close();
}

// Rollentrainer: Smart-Trainer steuern, Rollen-Fassungen, Aufzeichnung ohne GPS
async function testIndoor(browser) {
  console.log("\nRollentrainer: Widerstand folgt dem Plan, Rollen-Einheiten, Aufzeichnung ohne GPS");
  const { ctx, page } = await newPage(browser, { latitude: 52.4, longitude: 13.06 });
  await page.addInitScript(() => {
    const writes = []; window.__trainer = { writes, watts: 200 };
    const ibd = new EventTarget(); ibd.startNotifications = async () => setInterval(() => { const dv = new DataView(new ArrayBuffer(8)); dv.setUint16(0, 0x44, true); dv.setUint16(2, 3000, true); dv.setUint16(4, 180, true); dv.setInt16(6, window.__trainer.watts, true);
      ibd.value = dv; ibd.dispatchEvent(new Event("characteristicvaluechanged")); }, 300);
    const cp = new EventTarget(); cp.startNotifications = async () => {}; cp.writeValue = async (v) => { writes.push(Array.from(v)); };
    const dev = new EventTarget(); dev.name = "KICKR";
    dev.gatt = { connect: async () => ({ getPrimaryService: async (s) => { if (s !== 0x1826) throw new Error("kein Dienst"); return { getCharacteristic: async (c) => (c === 0x2ad9 ? cp : ibd) }; } }) };
    Object.defineProperty(navigator, "bluetooth", { value: { requestDevice: async () => dev }, configurable: true });
  });
  await offline(page, [[13, 52], [13.001, 52]]);
  await page.goto(URL);
  await menu(page);
  await page.click("#bleTrainer"); await page.waitForFunction(() => __train.erg().on, null, { timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const c = await page.evaluate(() => ({ hint: trainerHint.textContent, first: __trainer.writes[0], indoor: __kp.indoor(), p: Math.round(__kp.power()) }));
  check("F37", "Smart-Trainer koppelt, liefert die Leistung, übergibt die Steuerung und schaltet auf Rolle um", /Verbunden: KICKR/.test(c.hint) && /automatisch gestellt/.test(c.hint) && c.first.join() === "0" && c.indoor && c.p === 200, c.hint);
  await page.click('#tabs button[data-v="train"]');
  await page.evaluate(() => { document.querySelectorAll("#planWeeks details.week")[2].open = true; }); await page.waitForTimeout(400);
  const v = await page.evaluate(() => { const t = __train.tp(), tot = (x) => x.steps.reduce((a, s) => a + s.dur, 0), sat = t.find((w) => w.name === "Grundlage 3:00 h"), thr = t.find((w) => w.name === "Schwelle 4×8");
    return { out: tot(sat), alt: tot(sat.alt), altName: sat.alt.name, shown: /Grundlage Rolle 1:45 h/.test(planWeeks.textContent) && !/Grundlage 3:00 h/.test(planWeeks.textContent), thr: __train.watts(thr.steps[10], 0), info: planInfo.textContent, n: t.filter((w) => w.alt).length }; });
  check("F37", "Auf der Rolle ersetzen kürzere Einheiten die langen Ausfahrten (3:00 h → 1:45 h)", v.out === 10800 && v.alt === 6300 && v.shown && v.n >= 10, `${v.altName}, ${v.n} Einheiten mit Rollen-Fassung`);
  check("F37", "Auf der Rolle sinken die Vorgaben auf 93 % (Schwelle 250 W → 233 W)", v.thr === 233 && /auf der Rolle 233 W \(93 %\)/.test(v.info), v.info);
  await page.screenshot({ path: path.join(SHOTS, "training-rolle.png") });
  // kurzes eigenes Training: Rampe, frei, Schwelle
  await page.evaluate(() => { const r = __train.parseText("Rolle kurz\nrampe 6s 50-70%\n5s frei\n6s 100%"); __train.add(r.w); __train.start(r.w.id); });
  await page.waitForTimeout(15500);
  const gc = await page.evaluate(() => ({ mode: __train.game().g && __train.game().g.mode, hint: wkGHint.textContent, cad: Math.round(__kp.cadence()), dot: wkFlyDot.getAttribute("class"), run: !!__train.run() }));
  check("F91", "Regelt der Trainer die Watt, zählt im Spiel die Trittfrequenz statt der Leistung", gc.run && gc.mode === "cad" && gc.cad === 90 && /Tritt 85–95 halten, die Watt regelt der Trainer/.test(gc.hint) && gc.dot === "", `${gc.cad} U/min · ${gc.hint}`);
  const e = await page.evaluate(() => { const w = __trainer.writes.slice(1), tg = w.filter((x) => x[0] === 5).map((x) => x[1] + 256 * x[2]);
    return { tg, free: w.some((x) => x[0] === 0x11), rec: __kp.rec(), speed: __kp.speed && __kp.speed(), gps: __kp.rec().samples.every((x) => x[1] === null), tcx: __kp.tcx() }; });
  check("F37", "Im Training stellt der Trainer die Ziel-Watt ein (Rampe steigt), bei freien Abschnitten gibt er frei", e.tg.length >= 3 && e.tg[0] >= 116 && e.tg[0] < 135 && e.tg[1] > e.tg[0] && e.tg[e.tg.length - 1] === 233 && e.free, e.tg.join(" → ") + " W" + (e.free ? ", dazwischen frei" : ""));
  check("F37", "Aufzeichnung ohne GPS: Zeit, Leistung und errechnete Strecke; Datei ohne Positionen", e.rec.indoor && e.rec.samples.length >= 8 && e.gps && e.rec.dist > 50 && e.rec.samples[5][6] === 200 && !/<Position>/.test(e.tcx) && /<ns3:Watts>200</.test(e.tcx), `${e.rec.samples.length} Messpunkte, ${Math.round(e.rec.dist)} m`);
  const m = await page.evaluate(() => { const T = __train.erg(), own = __train.ergMatch(200, 150, 1); T.own = false; let sent = 200, p = 180;
    for (let i = 0; i < 90; i++) { sent = __train.ergMatch(200, p, 1); p = sent * 0.9; }          // Powermeter zeigt 10 % weniger als der Trainer
    const still = __train.ergMatch(200, 0, 1), k = __train.ergK(), saved = +JSON.parse(localStorage.getItem("kp_ergk")); T.own = true; return { own, sent, p: Math.round(p), still, k, saved }; });
  check("F53", "Abgleich: zeigt der Powermeter 10 % weniger als der Trainer, steigt die Vorgabe an den Trainer, bis am Powermeter die Ziel-Watt ankommen; ohne eigenen Powermeter und ohne Tritt bleibt sie stehen", m.own === 200 && Math.abs(m.p - 200) <= 3 && m.sent >= 218 && m.sent <= 226 && m.still === m.sent && Math.abs(m.saved - m.k) < 0.001, `Ziel 200 W → Trainer ${m.sent} W, Powermeter ${m.p} W`);
  const slow = await page.evaluate(async () => { const r = __kp.rec(), m0 = r.mov, d0 = r.dist, real = Date.now; await new Promise((q) => setTimeout(q, 1100)); const m1 = r.mov; Date.now = () => real() + 7000; await new Promise((q) => setTimeout(q, 1050)); Date.now = real;
    return { on: r.on, base: m1 - m0, dm: r.mov - m1, dd: r.dist - d0, v: r.samples.length ? r.samples[r.samples.length - 1][5] : 0 }; });
  check("F67", "Auf der Rolle zählt die echte vergangene Zeit: kommt der Takt verspätet (App im Hintergrund), gehen Fahrzeit und Strecke nicht verloren", slow.on && slow.base >= 1 && slow.base <= 2 && slow.dm >= 7 && slow.dm <= 10 && slow.dd > slow.v * 7, `normal +${slow.base} s, nach 7 s Lücke +${slow.dm} s Fahrzeit`);
  await page.waitForTimeout(8000);            // der künstliche Zeitsprung der Prüfung davor muss erst abklingen
  await page.evaluate(() => { __trainer.watts = 0; }); await page.waitForTimeout(10000);
  const n1 = await page.evaluate(() => __kp.rec().samples.length); await page.waitForTimeout(2000);
  check("F37", "Ohne Tritt pausiert die Aufzeichnung von selbst", await page.evaluate((n1) => __kp.rec().samples.length === n1, n1));
  // ---- Auf der Rolle nachfahren ----
  await page.evaluate(() => { __trainer.watts = 350; }); await page.waitForTimeout(1700);
  const vr = await page.evaluate(async () => {
    const pts = []; for (let d = 0; d <= 600; d += 20) pts.push([52.4 + d / 111320, 13.05, 30 + (d > 200 && d <= 400 ? (d - 200) * 0.04 : d > 400 ? 8 : 0)]);
    const seg = KP.buildSegment({ id: "vr1", name: "Testberg", kom: 70, pts }), w0 = __trainer.writes.length, o = { ok: __kp.vrStart(seg), view: __kp.view(), title: __kp.rec().title };
    __kp.ff(3); o.d0 = Math.round(__kp.VR.d); o.st0 = __kp.S.state; o.end = getComputedStyle(vrEnd).display !== "none";
    let seen = 0; for (let i = 0; i < 40 && !__kp.VR.done; i++) { __kp.ff(4); if (__kp.S.state === 1) { seen++; o.bar = sbR.textContent; o.mode = document.getElementById("ride").className; } await new Promise((r) => setTimeout(r, 950)); }
    o.seen = seen; o.done = __kp.VR.done; o.toast = toast.textContent; o.result = __kp.S.result; o.tries = (__kp.tries().vr1 || []).length; o.trace = !!__kp.bestTrace("v:vr1");
    o.slopes = __trainer.writes.slice(w0).filter((x) => x[0] === 0x11).map((x) => { const v = x[3] + 256 * x[4]; return (v > 32767 ? v - 65536 : v) / 100; });
    __kp.ff(30); o.off = !__kp.VR.on; await new Promise((r) => setTimeout(r, 1000)); o.back = __trainer.writes[__trainer.writes.length - 1].slice(0, 5).join();
    // Training aus dem Segment
    const n0 = __train.plan().length, w = __train.fromSegment(seg), w2 = __train.fromSegment(seg), hard = w2.steps.filter((x) => x.dur === 70 && /Testberg – Versuch/.test(x.n || ""));
    o.wk = { name: w2.name, reps: hard.length, pct: Math.round(hard[0].a * 100), need: Math.round(__kp.segInfo(seg, __kp.rider(), __kp.env()).need), added: __train.plan().length - n0, why: w2.why };
    // eigene Strecke
    const enc = (P) => { let out = "", pl = 0, pn = 0; for (const [la, lo] of P) { for (const [v, pv] of [[Math.round(la * 1e5), pl], [Math.round(lo * 1e5), pn]]) { let d = (v - pv) << 1; if (v - pv < 0) d = ~d; while (d >= 0x20) { out += String.fromCharCode((0x20 | (d & 0x1f)) + 63); d >>= 5; } out += String.fromCharCode(d + 63); } pl = Math.round(la * 1e5); pn = Math.round(lo * 1e5); } return out; };
    const line = []; for (let d = 0; d <= 7000; d += 100) line.push([52.4 + d / 111320, 13.05]);
    localStorage.setItem("kp_heat", JSON.stringify([[enc(line), "Hausrunde", 42.5]]));
    const c = await __kp.rideCourse(__kp.heat()[0], 5000); o.course = c && { total: Math.round(c.total), kom: c.kom, name: c.name, course: c.course };
    document.querySelector('#tabs button[data-v="train"]').click(); __train.renderVr(); await new Promise((r) => setTimeout(r, 200));
    o.rows = [...document.querySelectorAll("#vrBox .vrRow")].map((x) => x.querySelector("b").textContent + " / " + x.querySelector("small").textContent); o.shown = vrBox.offsetHeight > 0;
    const rb = [...document.querySelectorAll("#vrBox .vrRow")].find((x) => /Hausrunde/.test(x.textContent)); if (rb) { rb.querySelector("button").click(); await new Promise((r) => setTimeout(r, 1500)); }
    o.ride = __kp.VR.on && __kp.VR.seg && __kp.VR.seg.course === true; __kp.vrStop(); return o; });
  check("F85", "Segment auf der Rolle nachfahren: Anlauf, Start an der Linie, Anzeige wie draußen, der Trainer bekommt die Steigung der Strecke; das Ergebnis zählt nicht als echter Versuch", vr.ok && vr.view === "ride" && vr.title === "Rolle: Testberg" && vr.d0 < 0 && vr.st0 === 0 && vr.end && vr.seen >= 3 && /m-seg/.test(vr.mode || "") && vr.done && /^Auf der Rolle: \d:\d\d – \d+(,\d)? s (unter|über) der Bestzeit\. Das zählt nicht für Strava\.$/.test(vr.toast) && vr.tries === 0 && vr.trace && vr.slopes.some((x) => x >= 3 && x <= 4.5) && vr.slopes.some((x) => Math.abs(x) < 0.5) && vr.off && vr.back === "17,0,0,100,0", `${vr.toast} · Steigungen ${[...new Set(vr.slopes.map((x) => x.toFixed(1)))].join("/")} %`);
  check("F86", "KOM-Training aus dem Segment: Wiederholungen in der Dauer des Segments mit der nötigen Leistung; erneutes Anlegen ersetzt das alte", vr.wk.name === "KOM-Training: Testberg" && vr.wk.reps === 8 && Math.abs(vr.wk.pct - Math.round(vr.wk.need / 250 * 100)) <= 1 && vr.wk.added === 1 && /8 × 1:10 min mit \d+ W/.test(vr.wk.why), vr.wk.why);
  check("F87", "Eigene Strecke nachfahren: aus einer Strava-Fahrt werden die ersten 5 km zur Strecke mit Zielzeit; die Liste im Training startet sie", vr.course && Math.abs(vr.course.total - 5000) < 150 && vr.course.kom > 300 && vr.course.course === true && vr.shown && vr.rows.some((x) => /^Hausrunde \/ Deine Fahrt/.test(x)) && vr.ride, vr.course ? `${vr.course.name}, Zielzeit ${vr.course.kom} s · ${vr.rows.length} Einträge` : "keine Strecke");
  // Wischen wechselt den Reiter
  const swipe = (x0, x1, sel) => page.evaluate(([x0, x1, sel]) => { const el = document.querySelector(sel), mk = (x) => new Touch({ identifier: 1, target: el, clientX: x, clientY: 300 });
    el.dispatchEvent(new TouchEvent("touchstart", { bubbles: true, touches: [mk(x0)], changedTouches: [mk(x0)] })); el.dispatchEvent(new TouchEvent("touchend", { bubbles: true, touches: [], changedTouches: [mk(x1)] })); return __kp.view(); }, [x0, x1, sel]);
  await page.click('#tabs button[data-v="dash"]');
  const sw1 = await swipe(300, 80, "#dash"), sw2 = await swipe(80, 300, "#train"), sw3 = await swipe(80, 300, "#dash"), sw4 = await swipe(300, 80, "#map");
  check("F38", "Wischen wechselt den Reiter (Daten → Training → Daten → Karte); auf der Karte verschiebt Wischen nur die Karte", sw1 === "train" && sw2 === "dash" && sw3 === "map-view" && sw4 === "map-view", [sw1, sw2, sw3, sw4].join(" → "));
  const why = await page.evaluate(() => [__kp.bleWhy(new Error("2")), __kp.bleWhy(new Error("GATT Server is disconnected"))]);
  check("N7", "Bluetooth gesperrt oder aus: verständlicher Hinweis statt einer bloßen Zahl", /Einstellungen → Bluetooth/.test(why[0]) && /Meldung: 2/.test(why[0]) && why[1] === "Verbindung nicht möglich: GATT Server is disconnected", why[0].slice(0, 60));
  check("N5", "Keine Skriptfehler", page.errs.length === 0, page.errs.join("; "));
  await ctx.close();
}

async function testStrava(browser) {
  console.log("\nStrava: Anmeldung, Token-Erneuerung, Hochladen");
  const { ctx, page } = await newPage(browser, { latitude: 52.4, longitude: 13.06 });
  await offline(page, [[13, 52], [13.001, 52]]);
  const calls = { token: [], uploads: [], polls: 0 };
  let net = true;
  await page.route(/www\.strava\.com\/oauth\/authorize/, (r) => {
    const u = new (require("url").URL)(r.request().url()); calls.auth = Object.fromEntries(u.searchParams);
    r.fulfill({ status: 302, headers: { location: `${u.searchParams.get("redirect_uri")}?state=${u.searchParams.get("state")}&code=CODE123&scope=read,activity:write` } });
  });
  await page.route(/www\.strava\.com\/oauth\/token/, (r) => {
    const p = Object.fromEntries(new URLSearchParams(r.request().postData())); calls.token.push(p);
    // erster Token läuft sofort ab -> App muss vor dem Hochladen erneuern
    r.fulfill({ contentType: "application/json", body: JSON.stringify({ access_token: "ACC" + calls.token.length, refresh_token: "REF" + calls.token.length,
      expires_at: Math.floor(Date.now() / 1000) + (calls.token.length === 1 ? 60 : 21600), athlete: { firstname: "Test", lastname: "Fahrer" } }) });
  });
  await page.route(/www\.strava\.com\/api\/v3\/uploads/, (r) => {
    if (!net) return r.abort("internetdisconnected");
    const q = r.request();
    if (q.method() === "POST") { calls.uploads.push({ auth: q.headers().authorization, body: q.postData() || "" }); return r.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ id: 7, activity_id: null, error: null }) }); }
    calls.polls++;
    r.fulfill({ contentType: "application/json", body: JSON.stringify({ id: 7, activity_id: calls.polls >= 2 ? 4711 : null, error: null }) });
  });
  await page.addInitScript(() => { window.__stFast = true; });
  await page.goto(URL);
  await menu(page);
  await page.fill("#stCid", "12345"); await page.fill("#stSecret", "geheim");
  await page.click("#stConnect");
  await page.waitForFunction(() => window.__strava && window.__strava.connected(), null, { timeout: 10000 });
  const a = calls.auth || {};
  check("F19", "Anmeldung fordert Lese- und Upload-Recht an und kehrt zur App zurück", a.scope === "read,read_all,activity:read_all,activity:write" && a.response_type === "code" && /index\.html$/.test(a.redirect_uri) && !/code=/.test(page.url()), a.scope);
  check("F19", "Code wird gegen Token getauscht, Status „Verbunden als …“", calls.token[0].grant_type === "authorization_code" && calls.token[0].code === "CODE123" && /Verbunden als Test Fahrer/.test(await txt(page, "stStatus")), await txt(page, "stStatus"));
  // kurze Fahrt aufzeichnen
  await page.click('#tabs button[data-v="dash"]');
  await page.click("#recBtn");
  for (let i = 0; i < 8; i++) { await ctx.setGeolocation({ latitude: 52.4 + i * 0.0001, longitude: 13.06, accuracy: 5 }); await page.waitForTimeout(1000); }
  await page.click("#recBtn");
  const n0 = await page.evaluate(() => __kp.rec().samples.length);
  check("F20", "Knopf nach der Fahrt heißt „Zu Strava hochladen“", (await txt(page, "saveBtn")) === "Zu Strava hochladen" && n0 >= 5, n0 + " Messpunkte");
  // ohne Netz: Aufzeichnung muss erhalten bleiben
  net = false;
  await page.click("#saveBtn"); await page.waitForTimeout(600);
  const off = await page.evaluate(() => ({ n: __kp.rec().samples.length, pending: __strava.state().pending, toast: toast.textContent }));
  check("F21", "Ohne Internet bleibt die Fahrt gespeichert und wird vorgemerkt", off.n === n0 && off.pending === true && /Kein Internet/.test(off.toast), off.toast);
  // Netz wieder da -> automatischer zweiter Versuch
  net = true;
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await page.waitForFunction(() => __kp.rec().samples.length === 0, null, { timeout: 10000 }).catch(() => {});
  const on = await page.evaluate(() => ({ n: __kp.rec().samples.length, last: __strava.state().last, toast: toast.textContent, btn: recBtn.textContent }));
  const up = calls.uploads[calls.uploads.length - 1] || { body: "" };
  check("F21", "Sobald Netz da ist, wird automatisch hochgeladen", calls.uploads.length === 1 && on.last && on.last.id === 4711, on.toast);
  check("F19", "Abgelaufener Token wird vorher automatisch erneuert", calls.token.length === 2 && calls.token[1].grant_type === "refresh_token" && calls.token[1].refresh_token === "REF1" && up.auth === "Bearer ACC2");
  check("F20", "Hochgeladene Datei ist die TCX-Fahrt mit allen Messpunkten", /name="data_type"\r\n\r\ntcx/.test(up.body) && (up.body.match(/<Trackpoint>/g) || []).length === n0 && /name="external_id"\r\n\r\nkompacer-\d+/.test(up.body), (up.body.match(/<Trackpoint>/g) || []).length + " Trackpoints");
  check("F20", "Nach Bestätigung durch Strava ist die App bereit für die nächste Fahrt", on.n === 0 && on.btn === "Start" && /Fahrt ist bei Strava/.test(on.toast), on.toast);
  // automatisch: nach langer Pause und nach einer fertigen Einheit
  const mk = (extra) => page.evaluate((extra) => { const r = __kp.rec(), t = Date.now(); r.samples.length = 0; for (let i = 0; i < 70; i++) r.samples.push([t - (70 - i) * 1000, 52.4, 13.05, 30, 0, 8, 200, 140, 90]); r.dist = 560; r.mov = 70; r.on = false; Object.assign(r, extra); }, extra);
  await mk({ pauseAt: Date.now() - 10 * 60000 });
  const a1 = await page.evaluate(() => __strava.autoCheck());
  await mk({ pauseAt: Date.now() - 31 * 60000 });
  const a2 = await page.evaluate(() => __strava.autoCheck());
  await page.waitForFunction(() => __kp.rec().samples.length === 0, null, { timeout: 10000 }).catch(() => {});
  const u2 = calls.uploads.length;
  await mk({ indoor: true, dist: 0 });
  const a3 = await page.evaluate(() => __strava.sessionDone());
  await page.waitForFunction(() => __kp.rec().samples.length === 0, null, { timeout: 10000 }).catch(() => {});
  const u3 = calls.uploads.length, b3 = (calls.uploads[u3 - 1] || { body: "" }).body;
  await mk({ indoor: false, pauseAt: Date.now() - 31 * 60000 }); await page.evaluate(() => { stAuto.click(); });
  const a4 = await page.evaluate(() => __strava.autoCheck() || __strava.sessionDone());
  check("F66", "Automatisch zu Strava: 30 Minuten nach „Pause“ und sofort nach einer fertigen Rollen-Einheit; nicht bei kurzer Pause und nicht, wenn der Schalter aus ist", a1 === false && a2 === true && u2 === 2 && a3 === true && u3 === 3 && /name="trainer"\r\n\r\n1/.test(b3) && a4 === false && calls.uploads.length === 3, `kurze Pause ${a1} · lange Pause ${a2} · Rolle ${a3} · Schalter aus ${a4} · ${calls.uploads.length} Uploads`);
  check("N5", "Keine Skriptfehler", page.errs.length === 0, page.errs.join("; "));
  await ctx.close();
}

async function testTraining(browser) {
  console.log("\nTrainingsplan: Import, Ziel-Leistung, Ablauf");
  const { ctx, page } = await newPage(browser, { latitude: 52.4, longitude: 13.06 });
  await page.addInitScript(`(${mockSensors})(300, 150)`);
  await offline(page, [[13, 52], [13.001, 52]]);
  await page.goto(URL);
  await menu(page);
  await page.click("#ble"); await page.click("#bleHr"); await page.waitForTimeout(2200); await page.fill("#ftp", "250"); await page.fill("#hrmax", "185"); await page.click('#tabs button[data-v="dash"]'); await page.waitForTimeout(1300);
  const zn = await page.evaluate(() => [dPowLbl.textContent, dPowLbl.dataset.z, dHrLbl.textContent, dHrLbl.dataset.z]);
  check("F47", "Daten-Reiter zeigt Leistungs- und Pulszone (300 W bei FTP 250 → Z6, 150 von 185 Schlägen → Z4)", zn[0] === "Z6 · Anaerob" && zn[1] === "6" && zn[2] === "Z4 · 81 %" && zn[3] === "4", zn.join(" / "));
  await page.screenshot({ path: path.join(SHOTS, "daten-zonen.png") });
  await page.click('#tabs button[data-v="train"]');
  // Eingebauter 12-Wochen-Plan
  const tp = await page.evaluate(() => { const t = __train.tp(), d0 = new Date(t[0].date + "T12:00"), tot = (w) => w.steps.reduce((a, x) => a + x.dur, 0);
    const wkH = []; for (let k = 1; k <= 12; k++) wkH.push(Math.round(t.filter((w) => w.wk === k && !w.opt).reduce((a, w) => a + tot(w), 0) / 360) / 10);
    return { n: t.length, kinds: new Set(t.map((w) => w.name)).size, dow: d0.getDay(), month: d0.getMonth(), dom: d0.getDate(), wkH, why: t.every((w) => w.why && w.steps.length && tot(w) >= 2700),
      max: Math.max(...t.flatMap((w) => w.steps.filter((x) => !x.free).map((x) => x.b))), weeks: document.querySelectorAll("#planWeeks details.week").length, open: document.querySelectorAll("#planWeeks details[open] .wk").length,
      next: planNext.textContent, info: planInfo.textContent, thr: __train.watts(t.find((w) => w.name === "Schwelle 4×8").steps[10], 0) }; });
  check("F36", "12-Wochen-Plan ab dem ersten Dienstag im Januar: 46 Einheiten, über 20 verschiedene, jede mit Begründung", tp.n === 46 && tp.kinds >= 20 && tp.dow === 2 && tp.month === 0 && tp.dom <= 8 && tp.why && tp.max === 1.6, `${tp.n} Einheiten, ${tp.kinds} Arten, Start ${tp.dom}.1.`);
  check("F36", "Belastung steigt je Block und fällt in jeder vierten Woche (Erholung)", tp.wkH[1] > tp.wkH[0] && tp.wkH[2] > tp.wkH[1] && tp.wkH[3] < tp.wkH[2] && tp.wkH[7] < tp.wkH[6] && tp.wkH[11] < tp.wkH[10] && Math.max(...tp.wkH) <= 6, tp.wkH.join(" · ") + " h");
  check("F36", "Trainings-Reiter: nächste Einheit oben, Plan nach Wochen gegliedert, Watt aus der FTP (Schwelle = 250 W)", tp.weeks === 12 && tp.open >= 3 && /Als Nächstes|Heute dran|Morgen dran/.test(tp.next) && /Trittfrequenz/.test(tp.next) && /FTP 250 W/.test(tp.info) && tp.thr === 250, tp.info);
  await page.screenshot({ path: path.join(SHOTS, "training-plan.png") });
  // FTP-Test im Zeitraffer: 20 min frei bei 300 W → Vorschlag 285 W
  await page.evaluate(() => { window.__wkSpeed = 900; __train.start(__train.tp().find((w) => w.name === "FTP-Test").id); });
  await page.waitForFunction(() => !__train.run(), null, { timeout: 20000 }).catch(() => {});
  const ft = await page.evaluate(() => ({ msg: planMsg.textContent, btn: ftpSet.style.display !== "none" && ftpSet.textContent, done: !!__train.tp().find((w) => w.name === "FTP-Test").done }));
  await page.click("#ftpSet").catch(() => {});
  check("F36", "FTP-Test schlägt 95 % des 20-Minuten-Schnitts als neue FTP vor und übernimmt sie auf Knopfdruck", ft.done && /neue FTP 285 W/.test(ft.msg) && ft.btn === "FTP auf 285 W setzen" && await page.evaluate(() => +__kp.cfg().ftp === 285 && /FTP 285 W/.test(planInfo.textContent)), ft.msg);
  await page.evaluate(() => { window.__wkSpeed = 1; if (__kp.rec().on) __kp.recToggle(); __kp.discardRide && 0; ftp.value = 250; ftp.dispatchEvent(new Event("change")); document.querySelectorAll("#train details.sec").forEach((d) => { d.open = true; }); });
  // Ausrichtung auf 2-Minuten-KOMs: Test misst die 2-Minuten-Leistung, harte Intervalle richten sich danach
  const k0 = await page.evaluate(() => { const t = __train.tp(), w = t.find((x) => x.name === "KOM-Tempo 5×2"), i = w.steps.findIndex((x) => x.a === 1.5);
    return { phases: [...new Set([...document.querySelectorAll("#planWeeks summary span")].map((x) => x.textContent.split(" · ")[1]))], n2: t.filter((x) => x.steps.some((y) => !y.free && y.dur === 120 && y.a >= 1.3)).length, tests: t.filter((x) => x.name === "2-Minuten-Test").map((x) => x.wk), before: Math.round(__train.eff(w, false).steps[i].a * 250), i, id: w.id }; });
  await page.evaluate(() => { window.__wkSpeed = 120; __train.start(__train.tp().find((w) => w.name === "2-Minuten-Test").id); });
  await page.waitForFunction(() => !__train.run(), null, { timeout: 20000 }).catch(() => {});
  await page.waitForFunction(() => !__train.run(), null, { timeout: 60000 }).catch(() => {});
  const k1 = await page.evaluate(([id, i]) => { window.__wkSpeed = 1; if (__kp.rec().on) __kp.recToggle(); return { msg: planMsg.textContent, p2: __train.p2(), after: Math.round(__train.eff(__train.tp().find((x) => x.id === id), false).steps[i].a * 250), info: planInfo.textContent }; }, [k0.id, k0.i]);
  check("F51", "Plan zielt auf 2-Minuten-KOMs: drei Blöcke, mindestens sechs Einheiten mit 2-Minuten-Intervallen, 2-Minuten-Test in Woche 1, 8 und 12", k0.phases.join("|") === "Grundlage & Motor|2-Minuten-Aufbau|KOM-Schärfe" && k0.n2 >= 6 && k0.tests.join() === "1,8,12", `${k0.phases.join(", ")} · ${k0.n2} Einheiten · Tests in Woche ${k0.tests.join(", ")}`);
  check("F51", "2-Minuten-Test misst die Leistung (300 W); KOM-Intervalle richten sich danach (375 W → 300 W, höchstens 20 % Abweichung)", k1.p2 === 300 && /2-Minuten-Test geschafft: Ø 300 W/.test(k1.msg) && k0.before === 375 && k1.after === 300 && /2-Minuten-Leistung 300 W/.test(k1.info), k1.msg);
  await page.evaluate(() => { localStorage.removeItem("kp_p2"); });
  const d1 = await page.evaluate(() => __train.tp()[5].date); page.once("dialog", (d) => d.accept());
  await page.click("#tpShift");
  check("F36", "Plan lässt sich um eine Woche verschieben; Erledigtes bleibt stehen", await page.evaluate((d1) => { const t = __train.tp(), a = new Date(d1 + "T12:00"); a.setDate(a.getDate() + 7); return new Date(t[5].date + "T12:00").getTime() === a.getTime() && !!t.find((w) => w.done); }, d1));
  // Texteingabe
  await page.fill("#planText", "Schwelle kurz\n" + new Date().toISOString().slice(0, 10) + "\n10min 60%\n3x 4min 100% / 2min 50%\nrampe 5min 60-40%\n90s 320W\n5min frei");
  await page.click("#planAdd");
  const p = await page.evaluate(() => { const w = __train.plan()[0]; return { name: w.name, n: w.steps.length, sum: w.steps.reduce((a, s) => a + s.dur, 0), w0: __train.watts(w.steps[0], 0), w1: __train.watts(w.steps[1], 0), wr: __train.watts(w.steps[7], 150), wa: __train.watts(w.steps[8], 0), wf: __train.watts(w.steps[9], 0), card: document.querySelector(".wk").className, small: document.querySelector(".wk small").textContent }; });
  check("F22", "Text-Import: Abschnitte, Wiederholungen, Rampe, Watt, frei", p.name === "Schwelle kurz" && p.n === 10 && p.sum === 600 + 3 * 360 + 300 + 90 + 300, `${p.n} Abschnitte, ${p.sum / 60} min`);
  check("F23", "Ziel-Watt aus FTP 250: 60 % = 150 W, 100 % = 250 W, Rampenmitte 125 W, 320 W fest", p.w0 === 150 && p.w1 === 250 && p.wr === 125 && p.wa === 320 && p.wf === null, [p.w0, p.w1, p.wr, p.wa, p.wf].join(", "));
  check("F24", "Training von heute ist hervorgehoben", /today/.test(p.card) && /^Heute · 40 min/.test(p.small), p.small);
  // ZWO-Datei
  const zwo = '<workout_file><name>VO2max 3x3</name><workout><Warmup Duration="600" PowerLow="0.45" PowerHigh="0.75"/><IntervalsT Repeat="3" OnDuration="180" OffDuration="180" OnPower="1.15" OffPower="0.5"/><SteadyState Duration="300" Power="0.6"/><Cooldown Duration="300" PowerLow="0.6" PowerHigh="0.4"/></workout></workout_file>';
  await page.setInputFiles("#planFile", { name: "2027-01-02-vo2.zwo", mimeType: "text/xml", buffer: Buffer.from(zwo) });
  await page.waitForFunction(() => __train.plan().length === 2);
  const z = await page.evaluate(() => { const w = __train.plan()[1]; return { name: w.name, date: w.date, n: w.steps.length, sum: w.steps.reduce((a, s) => a + s.dur, 0), on: __train.watts(w.steps[1], 0) }; });
  check("F22", "ZWO-Import: Name, Datum aus Dateiname, Intervalle", z.name === "VO2max 3x3" && z.date === "2027-01-02" && z.n === 9 && z.sum === 2280 && z.on === 288, `${z.n} Abschnitte, Intervall ${z.on} W`);
  // kurzes Workout abfahren (Zeitraffer 4x): 8 s @ 120 % (=300 W), 8 s @ 80 % (=200 W)
  await page.fill("#planText", "Test\n8s 120%\n8s 80%"); await page.click("#planAdd");
  await page.evaluate(() => { window.__wkSpeed = 4; __train.start(__train.plan()[2].id); });
  await page.waitForTimeout(1100);
  const s1 = await page.evaluate(() => ({ tg: wkTarget.textContent, ist: wkIst.textContent, step: wkStep.textContent, next: wkNext.textContent, needle: parseFloat(wkNeedle.style.left), live: livePow.textContent + "/" + liveHr.textContent, rec: __kp.rec().on, run: document.getElementById("train").classList.contains("run") }));
  const pv = await page.evaluate(() => { const r = [...document.querySelectorAll("#wkUp .stp")], wb = wkBox.getBoundingClientRect(), bt = wkBtns.getBoundingClientRect(), tb = wkTargetBox.getBoundingClientRect();
    const demo = __train.stepList({ steps: [{ dur: 720, a: 0.45, b: 0.75, ramp: true }, ...[0, 1, 2].flatMap(() => [{ dur: 120, a: 1.5, b: 1.5 }, { dur: 240, a: 0.5, b: 0.5 }]), { dur: 480, a: 0.6, b: 0.4, ramp: true }] });
    return { n: r.length, row: r[0] ? r[0].textContent : "", col: r[0] ? r[0].style.borderLeftColor : "", bars: wkProf.children.length, pos: parseFloat(wkPos.style.left), stripe: getComputedStyle(wkStep, "::before").backgroundColor, fits: bt.bottom <= innerHeight + 1 && tb.height > 120 && wkUp.getBoundingClientRect().bottom <= bt.top + 1,
      demo: [...demo.children].map((x) => x.textContent), dcol: [...demo.children].map((x) => x.style.borderLeftColor) }; });
  check("F68", "Vorschau während der Einheit: Verlauf mit Marke, nächster Abschnitt mit Zeit bis dahin, Dauer, Watt und Zonenfarbe; nichts wird verdeckt", pv.n === 1 && /^in 0:0\d8 s · 200 WZ3 · Tempo$/.test(pv.row) && pv.col === "rgb(52, 199, 89)" && pv.bars === 2 && pv.pos > 5 && pv.pos < 50 && /rgb/.test(pv.stripe) && pv.fits, `${pv.row} · Marke bei ${Math.round(pv.pos)} %`);
  check("F68", "Vorschau vorab: Ablauf als Liste mit Zeitpunkt, Dauer, Watt und Zone; Wiederholungen zusammengefasst", pv.demo.length === 4 && /^ab 0′12 min · /.test(pv.demo[0]) && /^ab 12′3× 2 min · 375 WZ6 · Anaerob$/.test(pv.demo[1]) && /^dazwischen 4 min · 125 WZ1 · Erholung$/.test(pv.demo[2]) && /^ab 30′8 min/.test(pv.demo[3]) && pv.dcol[1] === "rgb(255, 59, 48)", pv.demo.join(" | "));
  await page.screenshot({ path: path.join(SHOTS, "training-lauf.png") });
  check("F25", "Workout-Anzeige: Ziel 300 W, Ist 300 W, Zeiger mittig (grün), Vorschau", s1.run && s1.tg === "300" && s1.ist === "300" && Math.abs(s1.needle - 50) < 2 && /Abschnitt 1 von 2/.test(s1.step) && /Danach: 0:08 · 200 W/.test(s1.next), `${s1.tg} W / ${s1.ist} W, Zeiger ${s1.needle} %, ${s1.next}`);
  check("F28", "Leistung und Puls bleiben im Training sichtbar", s1.live === "300/150", s1.live);
  check("F25", "Start des Workouts startet die Aufzeichnung", s1.rec === true);
  await page.waitForTimeout(2000);
  const s2 = await page.evaluate(() => ({ tg: wkTarget.textContent, step: wkStep.textContent, needle: parseFloat(wkNeedle.style.left) }));
  check("F25", "Automatischer Wechsel in Abschnitt 2 (200 W, Zeiger rechts im Blauen)", s2.tg === "200" && /Abschnitt 2 von 2/.test(s2.step) && s2.needle === 100, `${s2.tg} W, Zeiger ${s2.needle} %`);
  await page.waitForFunction(() => !__train.run(), null, { timeout: 8000 }).catch(() => {});
  const d = await page.evaluate(() => ({ w: __train.plan()[2], msg: planMsg.textContent, title: __kp.rec().title }));
  check("F26", "Nach dem letzten Abschnitt: erledigt, Ø-Leistung gegen Ziel gespeichert", !!d.w.done && d.w.result && d.w.result.avg === 300 && Math.abs(d.w.result.target - 250) <= 15, d.msg);
  check("F26", "Aufzeichnung trägt den Namen des Trainings (für Strava)", d.title === "Test");
  // ---- Spiel zur Einheit ----
  await page.fill("#planText", "Spiel\n40s 120%\n40s 80%\n40s frei"); await page.click("#planAdd");
  await page.evaluate(() => { window.__wkSpeed = 4; __train.start(__train.plan().find((w) => w.name === "Spiel").id); });
  await page.waitForTimeout(5300);
  const g1 = await page.evaluate(() => { const g = __train.game(), tb = wkTargetBox.getBoundingClientRect(), fl = wkFly.getBoundingClientRect(); return { on: g.on, mode: g.g.mode, pts: Math.round(g.g.pts), tg: wkTarget.textContent, step: wkStep.textContent, hint: wkGHint.textContent, top: wkGTop.textContent.replace(/\s+/g, " "), tun: wkFlyG.querySelectorAll(".tun").length, coins: wkFlyG.querySelectorAll(".coin").length, trail: !!wkFlyG.querySelector(".trail"), dot: wkFlyDot.getAttribute("class"),
    fits: fl.height >= 70 && fl.width > 0.8 * tb.width && fl.bottom <= tb.bottom && getComputedStyle(document.querySelector("#wkBox .gauge")).display === "none" && wkBtns.getBoundingClientRect().bottom <= innerHeight + 1 && wkGHint.getBoundingClientRect().bottom <= wkStep.getBoundingClientRect().top + 1 }; });
  await page.screenshot({ path: path.join(SHOTS, "training-spiel.png") });
  await page.waitForFunction(() => __train.run() && __train.run().i === 1 && __train.run().t > 20, null, { timeout: 15000 }).catch(() => {});
  const g2 = await page.evaluate(() => { const g = __train.game().g, o = { tg: wkTarget.textContent, dot: wkFlyDot.getAttribute("class"), hint: wkGHint.textContent, streak: g.streak, in1: g.in[1] || 0 }; wkTargetBox.click(); o.off = !wkTargetBox.classList.contains("game") && getComputedStyle(wkFly).display === "none" && getComputedStyle(wkTLbl).display !== "none"; o.saved = localStorage.getItem("kp_gameon"); wkTargetBox.click(); o.back = wkTargetBox.classList.contains("game"); return o; });
  await page.waitForFunction(() => __train.run() && __train.run().i === 2, null, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(1200);
  const g3 = await page.evaluate(() => ({ hint: wkGHint.textContent, tun: wkFlyG.querySelectorAll(".tun").length }));
  await page.waitForFunction(() => !__train.run(), null, { timeout: 20000 }).catch(() => {});
  const g4 = await page.evaluate(() => { window.__wkSpeed = 1; const w = __train.plan().find((x) => x.name === "Spiel"); if (__kp.rec().on) __kp.recToggle(); return { msg: planMsg.textContent, best: __train.game().best.Spiel, done: !!w.done, res: w.result, steps: w.steps.map((x) => x.dur).join() }; });
  check("F91", "Spiel zur Einheit: der Tunnel folgt den Vorgaben, Punkte und Serie zählen nur im Tunnel, das Einschwingen und freie Abschnitte zählen nicht; Tippen schaltet um", g1.on && g1.mode === "pow" && g1.tg === "300" && g1.pts >= 8 && g1.tun >= 2 && g1.coins >= 5 && g1.trail && g1.dot === "" && /Im Tunnel bleiben/.test(g1.hint) && /^ ?\d+ Punkte ×1 ?[03] von 6 ★$/.test(g1.top) && g1.fits && g2.tg === "200" && g2.dot === "off" && /Etwas rausnehmen/.test(g2.hint) && g2.streak === 0 && g2.in1 === 0 && g2.off && g2.saved === "false" && g2.back && /Freier Abschnitt – keine Wertung/.test(g3.hint) && g3.tun <= 1, `${g1.top} · ${g1.hint} · ${g2.hint} · ${g3.hint}`);
  check("F91", "Die Einheit läuft mit Spiel unverändert durch; am Ende stehen Punkte, Sterne und der Rekord", g4.done && g4.steps === "40,40,40" && g4.res && g4.res.avg === 300 && /Spiel: \d+ Punkte, 3 von 6 Sternen\.$/.test(g4.msg) && g4.best && g4.best.st === 3 && g4.best.max === 6 && g4.best.pts >= 28 && g4.best.pts <= 48, g4.msg);
  await page.reload(); await page.click('#tabs button[data-v="train"]');
  check("N3", "Trainingsplan bleibt nach Neuladen erhalten", await page.evaluate(() => __train.plan().length === 4 && /Erledigt/.test(document.getElementById("planList").textContent)));
  await page.screenshot({ path: path.join(SHOTS, "training.png"), fullPage: false });
  check("N5", "Keine Skriptfehler", page.errs.length === 0, page.errs.join("; "));
  await ctx.close();
}

async function testOnline(browser) {
  console.log("\nEchte Dienste (Karte, Routing, Radar, Wetter)");
  const { ctx, page } = await newPage(browser, { latitude: 52.3989, longitude: 13.0586 });
  const status = {};
  page.on("response", (r) => { const h = new (require("url").URL)(r.url()).host; if (!/127\.0\.0\.1/.test(h)) status[h] = status[h] || r.status(); });
  await page.goto(URL);
  await page.click('#tabs button[data-v="map-view"]');
  await page.waitForTimeout(4000);
  check("F11", "Kartenkacheln von OpenStreetMap laden", status["tile.openstreetmap.org"] === 200, "HTTP " + status["tile.openstreetmap.org"]);
  await page.evaluate(() => __nav.navigateTo({ name: "Werder (Havel)", lat: 52.378, lon: 12.934 }));
  await page.waitForFunction(() => window.__nav.route(), null, { timeout: 30000 }).catch(() => {});
  const r = await page.evaluate(() => (__nav.route() ? { km: __nav.route().total / 1000, steps: __nav.route().steps.length, first: __nav.route().steps[0].text } : null));
  check("F13", "Echte Fahrradroute Potsdam → Werder (10–20 km, mit Abbiegehinweisen)", r && r.km > 10 && r.km < 20 && r.steps > 5, r ? `${r.km.toFixed(1)} km, ${r.steps} Hinweise, erster: ${r.first}` : "keine Route");
  await page.waitForTimeout(4000);
  await page.screenshot({ path: path.join(SHOTS, "karte-echt.png") });
  await page.click("#radarBtn"); await page.waitForTimeout(4000);
  check("F17", "Echtes Regenradar lädt", /Regenradar \d\d:\d\d Uhr/.test(await txt(page, "radarLbl")), await txt(page, "radarLbl"));
  await page.screenshot({ path: path.join(SHOTS, "karte-radar.png") });
  check("F2", "Wetterdienst erreichbar", status["api.open-meteo.com"] === 200, "HTTP " + status["api.open-meteo.com"]);
  await ctx.close();
}

let URL;
(async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  URL = `http://127.0.0.1:${server.address().port}/index.html`;
  fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch();
  const only = process.argv.find((a) => a.startsWith("--only="));
  const tests = { kom: testKomSimulation, rad: testBikeComputerAndKom, nav: testNavigation, live: testLiveKoms, robust: testRobust, pop: testSegPopup, native: testNative, rolle: testIndoor, plus: testPlus, strava: testStrava, plan: testTraining };
  try {
    for (const [k, t] of Object.entries(tests)) if (!only || only === "--only=" + k) await t(browser);
    if (ONLINE) await testOnline(browser);
  } catch (e) { check("–", "Testlauf abgebrochen", false, e.message.split("\n")[0]); }
  await browser.close(); server.close();
  const bad = results.filter((r) => !r.ok);
  console.log(`\n${results.length - bad.length} von ${results.length} Prüfungen bestanden.`);
  fs.writeFileSync(path.join(__dirname, "ergebnis.json"), JSON.stringify(results, null, 1));
  process.exit(bad.length ? 1 : 0);
})();
