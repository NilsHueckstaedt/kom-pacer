// KOM Pacer – Trainingsplan: Workouts importieren (ZWO-Datei oder Text) und mit Ziel-Leistung abfahren
(function () {
  const kp = window.__kp, $ = (id) => document.getElementById(id);
  let plan = kp.store.get("kp_plan", []);   // [{id, name, date:"YYYY-MM-DD"|null, done, steps:[{dur, a, b, ramp, free, abs}]}]
  const save = () => { kp.store.set("kp_plan", plan); kp.store.set("kp_tp", tp); };
  const iso = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  const day = (s) => new Date(s + "T12:00");

  // ---------- Eingebauter Trainingsplan: 12 Wochen ab dem ersten Montag im Januar ----------
  // Aufbau: 3 Blöcke à 4 Wochen (3 Wochen steigern, 1 Woche erholen). Dienstag und Donnerstag je eine gezielte Einheit
  // von rund einer Stunde, Samstag die lange Ausfahrt, Sonntag freiwillig locker. Alle Vorgaben in Prozent der FTP.
  const st = (min, a, b, n) => ({ dur: Math.round(min * 60), a: a / 100, b: (b == null ? a : b) / 100, n });
  const rp = (min, a, b) => ({ dur: Math.round(min * 60), a: a / 100, b: b / 100, ramp: true });
  const fr = (min, n, test) => ({ dur: Math.round(min * 60), free: true, n, test });
  const rpt = (k, ...steps) => { const o = []; for (let i = 0; i < k; i++) o.push(...steps.map((x) => Object.assign({}, x))); return o; };
  const WU = () => [rp(12, 45, 75)], WU2 = () => [rp(10, 45, 75), ...rpt(3, st(1, 105), st(1, 50)), st(3, 55)], CD = (m) => [rp(m || 8, 60, 40)];
  const ga = (min) => [rp(10, 45, 65), st(min - 18, 60, 70, "ruhig und gleichmäßig, Nase atmen geht noch"), ...CD(8)];
  const LIB = {
    test: ["FTP-Test", "Standortbestimmung: 20 Minuten so hart wie gleichmäßig möglich. 95 % des Schnitts sind deine neue FTP – danach richten sich alle Einheiten.",
      [...WU2(), st(5, 60), fr(20, "alles geben, aber gleichmäßig – nicht zu schnell starten", true), ...CD(12)]],
    rec: ["Lockere Runde", "Erholung: Beine bewegen, nichts fordern. Lieber zu langsam als zu schnell.", [st(45, 50, 58, "ganz locker")]],
    cad: ["Trittfrequenz", "Du fährst meist um 70 Umdrehungen. Höhere Frequenz schont die Muskeln und macht dich im Antritt schneller.",
      [...WU(), ...rpt(6, st(3, 72, 78, "leichter Gang, 95–105 Umdrehungen"), st(2, 55, 55, "locker, normale Frequenz")), st(15, 62, 68), ...CD()]],
    ga120: ["Grundlage 2:00 h", "Lange ruhige Fahrt: baut die Ausdauer, auf der alles andere aufsetzt.", ga(120)],
    ga150: ["Grundlage 2:30 h", "Lange ruhige Fahrt: baut die Ausdauer, auf der alles andere aufsetzt.", ga(150)],
    ga180: ["Grundlage 3:00 h", "Die längste Fahrt der Woche. Gleichmäßig bleiben, unterwegs essen und trinken.", ga(180)],
    ga90: ["Grundlage 1:30 h", "Ruhige Ausdauer zum Wochenausklang.", ga(90)],
    ss1: ["Sweet Spot 3×10", "Knapp unter der Schwelle: viel Trainingsreiz bei überschaubarer Ermüdung. Hebt die FTP.", [...WU(), ...rpt(3, st(10, 88, 92), st(5, 50)), ...CD()]],
    ss2: ["Sweet Spot 3×12", "Wie letzte Woche, zwei Minuten länger je Block.", [...WU(), ...rpt(3, st(12, 88, 92), st(5, 50)), ...CD()]],
    ss3: ["Sweet Spot 2×20", "Zwei lange Blöcke knapp unter der Schwelle – übt das gleichmäßige Durchziehen.", [...WU(), ...rpt(2, st(20, 88, 92), st(8, 50)), ...CD()]],
    thr1: ["Schwelle 4×8", "An der FTP fahren: genau die Leistung, die längere Segmente entscheidet.", [...WU2(), ...rpt(4, st(8, 100), st(4, 50)), ...CD()]],
    thr2: ["Schwelle 3×12", "Längere Blöcke an der Schwelle.", [...WU2(), ...rpt(3, st(12, 98), st(5, 50)), ...CD()]],
    thr3: ["Schwelle 2×20", "Der Klassiker: zweimal 20 Minuten knapp unter der FTP.", [...WU2(), ...rpt(2, st(20, 95), st(8, 50)), ...CD()]],
    vo1: ["VO2max 5×3", "Kurze, harte Intervalle über der Schwelle: vergrößert den Motor für Segmente von 3 bis 6 Minuten.", [...WU2(), ...rpt(5, st(3, 115), st(3, 50)), ...CD()]],
    vo2: ["VO2max 5×4", "Eine Minute länger je Intervall. Die letzten beiden sollen weh tun.", [...WU2(), ...rpt(5, st(4, 112), st(4, 50)), ...CD()]],
    vo3: ["VO2max 6×4", "Die härteste Einheit des Plans. Ausgeruht angehen.", [...WU2(), ...rpt(6, st(4, 112), st(4, 50)), ...CD()]],
    vo4: ["30/30-Intervalle", "30 Sekunden hart, 30 Sekunden locker: viel Zeit bei hoher Sauerstoffaufnahme, übt schnelles Erholen.",
      [...WU2(), ...rpt(3, ...rpt(8, st(0.5, 130), st(0.5, 50)), st(5, 50)), ...CD()]],
    an1: ["KOM-Kraft 6×1 min", "Eine Minute voll: genau die Dauer vieler kurzer Segmente. Lange Pausen, damit jede Wiederholung sitzt.", [...WU2(), ...rpt(6, st(1, 150), st(4, 50)), ...CD(10)]],
    an2: ["KOM-Kraft 8×1 min", "Zwei Wiederholungen mehr. Wenn die Leistung einbricht, lieber aufhören als schlecht weiterfahren.", [...WU2(), ...rpt(8, st(1, 150), st(4, 50)), ...CD(10)]],
    spr: ["Sprints 8×15 s", "Kurze Antritte aus ruhiger Fahrt: Spitzenleistung für den Anfang und das Ende eines Segments.",
      [...WU(), ...rpt(8, fr(0.25, "Sprint! Voll antreten"), st(4.75, 55, 62, "locker rollen")), st(10, 62, 68), ...CD()]],
    gaspr: ["Grundlage 2:30 h mit Antritten", "Lange Fahrt, dazwischen sechs kurze Antritte – so bleibt die Spritzigkeit auch müde erhalten.",
      [rp(10, 45, 65), st(30, 60, 70), ...rpt(6, fr(0.25, "Sprint! Voll antreten"), st(9.75, 60, 70)), st(42, 60, 70), ...CD(8)]],
    kom: ["KOM-Probe", "Wie ein Segment-Tag: zwei lange und vier kurze Angriffe mit voller Erholung dazwischen.",
      [...WU2(), ...rpt(2, st(5, 110), st(6, 50)), ...rpt(4, st(1, 150), st(4, 50)), st(10, 60, 68), ...CD()]],
    hunt: ["KOM-Jagd", "Freie Ausfahrt: Such dir auf der Karte zwei oder drei machbare KOMs und greif sie ausgeruht an. Dazwischen locker.",
      [rp(15, 45, 70), fr(90, "frei – KOMs angreifen, dazwischen locker"), ...CD(10)]],
  };
  // Auf der Rolle sind drei Stunden Grundlage kaum durchzuhalten: kürzer, dafür mit Tempoblöcken und Frequenzwechseln.
  const roll = (min, k, blk) => [rp(10, 45, 65), ...rpt(k, st(blk, 76, 82, "Tempo – zügig, aber noch gut zu halten"), st((min - 18 - k * blk) / k, 60, 68, "locker, 90–95 Umdrehungen")), ...CD(8)];
  const ALT = {
    ga90: ["Grundlage Rolle 1:00 h", "Kurze Ausdauer auf der Rolle mit zwei Tempoblöcken gegen die Eintönigkeit.", roll(60, 2, 8)],
    ga120: ["Grundlage Rolle 1:15 h", "Ersetzt die lange Fahrt: kürzer, dafür mit Tempoblöcken – auf der Rolle rollt nichts von allein.", roll(75, 3, 8)],
    ga150: ["Grundlage Rolle 1:30 h", "Ersetzt die lange Fahrt: kürzer, dafür mit Tempoblöcken – auf der Rolle rollt nichts von allein.", roll(90, 3, 10)],
    ga180: ["Grundlage Rolle 1:45 h", "Die längste Einheit auf der Rolle. Ventilator an, Flasche in Reichweite.", roll(105, 3, 12)],
    gaspr: ["Grundlage Rolle 1:30 h mit Antritten", "Ausdauer mit sechs kurzen Antritten.",
      [rp(10, 45, 65), st(15, 62, 70), ...rpt(6, fr(0.25, "Sprint! Voll antreten"), st(7.75, 62, 70)), st(9, 62, 70), ...CD(8)]],
    hunt: ["KOM-Probe auf der Rolle", "Statt der KOM-Jagd draußen: zwei lange und vier kurze Angriffe mit voller Erholung.", LIB.kom[2]],
  };
  const PHASES = ["Grundlage", "Aufbau", "KOM-Schärfe"];
  // je Woche: Dienstag, Donnerstag, Samstag, Sonntag (freiwillig)
  const WEEKS = [["cad", "test", "ga120", "rec"], ["ss1", "cad", "ga150", "rec"], ["ss2", "spr", "ga180", "rec"], ["rec", "ss1", "ga120", null],
    ["thr1", "ss3", "ga150", "rec"], ["vo1", "thr2", "ga180", "rec"], ["vo2", "thr3", "ga180", "rec"], ["rec", "test", "ga120", null],
    ["vo3", "an1", "ga150", "rec"], ["vo4", "an2", "gaspr", "ga90"], ["vo3", "kom", "hunt", "rec"], ["rec", "spr", "test", "hunt"]];
  function planStart() {     // erster Montag im Januar; ab Juli zählt schon der nächste Winter
    const now = new Date(), d = new Date(now.getFullYear() + (now.getMonth() >= 6 ? 1 : 0), 0, 1, 12);
    while (d.getDay() !== 1) d.setDate(d.getDate() + 1);
    return d;
  }
  function buildPlan(start) {
    const out = [], off = [1, 3, 5, 6];
    WEEKS.forEach((wk, i) => wk.forEach((key, j) => {
      if (!key) return;
      const d = new Date(start); d.setDate(d.getDate() + i * 7 + off[j]);
      const [name, why, steps] = LIB[key];
      const w = { id: `p${i + 1}-${j}`, name, why, date: iso(d), wk: i + 1, opt: j === 3, steps: steps.map((x) => Object.assign({}, x)) };
      if (ALT[key]) w.alt = { name: ALT[key][0], why: ALT[key][1], steps: ALT[key][2].map((x) => Object.assign({}, x)) };
      out.push(w);
    }));
    return out;
  }
  const TPV = 2;
  let tp = kp.store.get("kp_tp", null);
  if (kp.store.get("kp_tpv", 0) !== TPV) {      // neu anlegen oder auf den neuen Stand bringen; Termine und Erledigtes bleiben
    if (!Array.isArray(tp) && !kp.store.get("kp_tpv", 0)) tp = buildPlan(planStart());
    else if (Array.isArray(tp) && tp.length) tp = buildPlan(planStart()).map((w) => { const o = tp.find((x) => x.id === w.id); return o ? Object.assign(w, { date: o.date, done: o.done, result: o.result }) : w; });
    kp.store.set("kp_tp", tp || []); kp.store.set("kp_tpv", TPV);
  }
  if (!Array.isArray(tp)) tp = [];
  const find = (id) => plan.find((w) => w.id === id) || tp.find((w) => w.id === id);
  // Auf der Rolle gilt für manche Einheiten eine eigene Fassung
  const eff = (w, alt) => (w && w.alt && (alt == null ? kp.indoor() : alt) ? Object.assign({}, w, w.alt) : w);
  // Auf der Rolle liegt die Leistung meist 5–10 % unter draußen (Hitze, kein Fahrtwind, starres Rad): Vorgaben entsprechend senken.
  let inPct = Math.min(100, Math.max(70, +kp.store.get("kp_inpct", 93) || 93));
  const ftpOut = () => +kp.cfg().ftp || 250;
  const ftp = () => Math.round(ftpOut() * (kp.indoor() ? inPct / 100 : 1));
  const today = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
  const mmss = (s) => { s = Math.max(0, Math.ceil(s)); return (s >= 3600 ? Math.floor(s / 3600) + ":" + String(Math.floor(s / 60) % 60).padStart(2, "0") : Math.floor(s / 60)) + ":" + String(s % 60).padStart(2, "0"); };
  const total = (w) => w.steps.reduce((a, s) => a + s.dur, 0);
  // Ziel in Watt zum Zeitpunkt t innerhalb des Abschnitts (null = freies Fahren)
  function watts(s, t) {
    if (s.free) return null;
    const f = s.ramp ? s.a + (s.b - s.a) * Math.min(1, t / s.dur) : (s.a + s.b) / 2;
    return Math.round(s.abs ? f : f * ftp());
  }
  const label = (s) => (s.free ? "frei" : s.a === s.b ? watts(s, 0) + " W" : `${Math.round(s.abs ? s.a : s.a * ftp())}${s.ramp ? "→" : "–"}${Math.round(s.abs ? s.b : s.b * ftp())} W`);

  // ---------- Import ----------
  function parseDur(t) {
    let m;
    if ((m = t.match(/^(\d+):(\d\d)$/))) return +m[1] * 60 + +m[2];
    if ((m = t.match(/^([\d.,]+)\s*(h|std|min|m|'|s|sek)?$/i))) {
      const v = parseFloat(m[1].replace(",", ".")), u = (m[2] || "min").toLowerCase();
      return Math.round(v * (u === "h" || u === "std" ? 3600 : u === "s" || u === "sek" ? 1 : 60));
    }
    return null;
  }
  function parseStep(t) {
    const m = t.trim().match(/^(rampe\s+)?(\d+:\d\d|[\d.,]+\s*(?:h|std|min|m|'|s|sek)?)\s+(?:@\s*)?(frei|locker|[\d.,]+(?:\s*-\s*[\d.,]+)?\s*(?:%|w(?:att)?))$/i);
    if (!m) return null;
    const dur = parseDur(m[2].trim());
    if (!dur) return null;
    if (/frei|locker/i.test(m[3])) return { dur, free: true };
    const abs = /w/i.test(m[3]), n = m[3].match(/[\d.,]+/g).map((x) => parseFloat(x.replace(",", ".")) / (abs ? 1 : 100));
    return { dur, a: n[0], b: n[n.length - 1], ramp: !!m[1], abs };
  }
  function parseText(text) {
    const w = { id: "t" + Date.now() + Math.random().toString(36).slice(2, 6), name: "", date: null, steps: [] }, bad = [];
    for (const raw of text.split(/\n/)) {
      const line = raw.trim();
      if (!line) continue;
      let m;
      if ((m = line.match(/^(\d{4})-(\d\d)-(\d\d)$/))) { w.date = line; continue; }
      if ((m = line.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})?$/))) { w.date = `${m[3] || new Date().getFullYear()}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`; continue; }
      if ((m = line.match(/^(\d+)\s*x\s*\(?(.+?)\)?$/i))) {
        const parts = m[2].split(/\s*[\/,+]\s*/).map(parseStep);
        if (parts.every(Boolean)) { for (let i = 0; i < +m[1]; i++) w.steps.push(...parts.map((p) => Object.assign({}, p))); continue; }
      }
      const s = parseStep(line);
      if (s) w.steps.push(s);
      else if (!w.name && !w.steps.length) w.name = line;
      else bad.push(line);
    }
    if (!w.name) w.name = "Training";
    return { w, bad };
  }
  function parseZwo(xml, fileName) {
    const doc = new DOMParser().parseFromString(xml, "text/xml"), wk = doc.querySelector("workout");
    if (!wk) return null;
    const num = (el, a, d) => (el.hasAttribute(a) ? parseFloat(el.getAttribute(a)) : d);
    const dm = (fileName || "").match(/(\d{4})-(\d\d)-(\d\d)/);
    const w = { id: "z" + Date.now() + Math.random().toString(36).slice(2, 6), date: dm ? dm[0] : null, steps: [],
      name: (doc.querySelector("name") && doc.querySelector("name").textContent.trim()) || (fileName || "Training").replace(/\.\w+$/, "") };
    for (const el of wk.children) {
      const dur = num(el, "Duration", 0), tag = el.tagName;
      if (tag === "SteadyState") { const p = num(el, "Power", num(el, "PowerLow", 0.5)); w.steps.push({ dur, a: p, b: num(el, "PowerHigh", p) }); }
      else if (tag === "Warmup" || tag === "Cooldown" || tag === "Ramp") w.steps.push({ dur, a: num(el, "PowerLow", 0.4), b: num(el, "PowerHigh", 0.7), ramp: true });
      else if (tag === "IntervalsT") for (let i = 0; i < num(el, "Repeat", 1); i++) {
        const on = num(el, "OnPower", num(el, "PowerOnLow", 1)), offP = num(el, "OffPower", num(el, "PowerOffLow", 0.5));
        w.steps.push({ dur: num(el, "OnDuration", 60), a: on, b: num(el, "PowerOnHigh", on) }, { dur: num(el, "OffDuration", 60), a: offP, b: num(el, "PowerOffHigh", offP) });
      }
      else if (tag === "FreeRide" || tag === "MaxEffort") w.steps.push({ dur, free: true });
    }
    w.steps = w.steps.filter((s) => s.dur > 0);
    return w.steps.length ? w : null;
  }
  function add(w) { plan.push(w); save(); renderList(); }
  function msg(t, cls) { $("planMsg").className = cls || ""; $("planMsg").textContent = t; }

  // ---------- Liste ----------
  const ZONE = [[0.56, "#c7c7cc"], [0.76, "#5ac8fa"], [0.91, "#34c759"], [1.06, "#ffcc00"], [1.21, "#ff9500"], [9, "#ff3b30"]];
  function profile(w) {
    const box = document.createElement("div"); box.className = "prof";
    const T = total(w), f = ftp();
    for (const s of w.steps) {
      const frac = s.free ? 0.5 : ((s.a + s.b) / 2) / (s.abs ? f : 1), bar = document.createElement("i");
      bar.style.flex = `${s.dur / T} 0 0`;
      bar.style.height = Math.min(100, Math.max(12, frac * 62)) + "%";
      bar.style.background = s.free ? "#d1d1d6" : ZONE.find((z) => frac < z[0])[1];
      box.append(bar);
    }
    return box;
  }
  function card(w0, td, big) {
    const w = eff(w0);
    const c = document.createElement("div"); c.className = "wk card" + (w.date === td && !w.done ? " today" : "") + (w.done ? " done" : "") + (big ? " big" : "");
    const top = document.createElement("div"); top.className = "top";
    const n = document.createElement("div"); n.className = "n";
    const b = document.createElement("b"); b.textContent = w.name;
    const sm = document.createElement("small");
    const missed = !w.done && w.date && w.date < td;
    const when = w.done ? "Erledigt ✓" : w.date === td ? "Heute" : w.date ? day(w.date).toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "numeric" }) + (missed ? " · offen" : "") : "Ohne Datum";
    sm.textContent = `${when} · ${total(w) >= 3600 ? hrs(total(w)) : Math.round(total(w) / 60) + " min"}` + (w.opt ? " · freiwillig" : "") + (w.result ? ` · Ø ${w.result.avg} W (Ziel ${w.result.target} W)` : "");
    n.append(b, sm);
    const go = document.createElement("button"); go.className = "go"; go.textContent = w.done ? "Nochmal" : "Starten"; go.onclick = () => start(w.id);
    top.append(n, go);
    if (!w.wk) { const del = document.createElement("button"); del.className = "del"; del.textContent = "×"; del.setAttribute("aria-label", "Training löschen");
      del.onclick = () => { plan = plan.filter((x) => x.id !== w.id); save(); renderList(); }; top.append(del); }
    c.append(top);
    if (w.why && !big) { n.onclick = () => { const o = c.querySelector(".why"); if (o) o.remove(); else { const y = document.createElement("p"); y.className = "why"; y.textContent = w.why; top.after(y); } }; }
    if (w.why && big) { const y = document.createElement("p"); y.className = "why"; y.textContent = w.why; c.append(y); }
    c.append(profile(w));
    return c;
  }
  const hrs = (sec) => Math.floor(sec / 3600) + ":" + String(Math.round(sec % 3600 / 60)).padStart(2, "0") + " h";
  let openWk = null;
  function renderList() {
    const td = today();
    // 1) Was steht an?
    const nextBox = $("planNext"); nextBox.innerHTML = "";
    const todo = tp.concat(plan).filter((w) => !w.done && w.date && w.date >= td).sort((x, y) => x.date.localeCompare(y.date))[0];
    if (todo) {
      const h = document.createElement("div"); h.className = "lbl2";
      const days = Math.round((day(todo.date) - day(td)) / 86400000);
      h.textContent = days === 0 ? "Heute dran" : days === 1 ? "Morgen dran" : `Als Nächstes · in ${days} Tagen`;
      nextBox.append(h, card(todo, td, true));
    }
    // 2) Der Plan, Woche für Woche
    const box = $("planWeeks"); box.innerHTML = "";
    $("planHead").style.display = tp.length ? "" : "none";
    if (tp.length) {
      const first = tp.reduce((a, w) => (w.date < a ? w.date : a), tp[0].date), mon = day(first); mon.setDate(mon.getDate() - ((mon.getDay() + 6) % 7));
      const curWk = Math.floor((day(td) - mon) / (7 * 86400000)) + 1, nWk = Math.max(...tp.map((w) => w.wk)), done = tp.filter((w) => w.done).length;
      $("planInfo").textContent = (curWk < 1 ? `Startet am ${mon.toLocaleDateString("de-DE", { day: "numeric", month: "long" })}` : curWk > nWk ? "Plan abgeschlossen" : `Woche ${curWk} von ${nWk} · ${PHASES[Math.floor((curWk - 1) / 4)]}`)
        + ` · ${done} von ${tp.length} Einheiten erledigt · berechnet mit FTP ${ftpOut()} W` + (kp.indoor() ? `, auf der Rolle ${ftp()} W (${inPct} %)` : "");
      const show = openWk || Math.min(nWk, Math.max(1, curWk));
      for (let k = 1; k <= nWk; k++) {
        const ws = tp.filter((w) => w.wk === k); if (!ws.length) continue;
        const a = new Date(mon); a.setDate(a.getDate() + (k - 1) * 7); const b = new Date(a); b.setDate(b.getDate() + 6);
        const d = document.createElement("details"); d.className = "week" + (k === curWk ? " cur" : ""); d.open = k === show;
        const sum = document.createElement("summary");
        const t = document.createElement("b"); t.textContent = `Woche ${k}` + (k % 4 === 0 ? " · Erholung" : "");
        const m = document.createElement("span");
        m.textContent = `${a.getDate()}.${a.getMonth() + 1}.–${b.getDate()}.${b.getMonth() + 1}. · ${PHASES[Math.floor((k - 1) / 4)]} · ${hrs(ws.filter((w) => !w.opt).reduce((x, w) => x + total(eff(w)), 0))} · ${ws.filter((w) => w.done).length}/${ws.length} ✓`;
        sum.append(t, m); d.append(sum);
        d.addEventListener("toggle", () => { if (d.open) { openWk = k; if (!d.dataset.f) { d.dataset.f = 1; ws.forEach((w) => d.append(card(w, td))); } } });
        if (d.open) { d.dataset.f = 1; ws.forEach((w) => d.append(card(w, td))); }
        box.append(d);
      }
    }
    // 3) Eigene Trainings
    const own = $("planList"); own.innerHTML = "";
    const order = plan.slice().sort((x, y) => (!!x.done - !!y.done) || (x.date || "9999").localeCompare(y.date || "9999"));
    $("ownHead").style.display = order.length ? "" : "none";
    for (const w of order) own.append(card(w, td));
    $("tpShift").style.display = $("tpDrop").style.display = tp.length ? "" : "none";
    $("tpLoad").style.display = tp.length ? "none" : "";
  }

  // ---------- Workout fahren ----------
  let run = kp.store.get("kp_run", null);   // {id, i, t, paused, sum, n, tsum}
  let last = 0;
  const cur = () => (run ? eff(find(run.id), !!run.alt) : null);
  function speak(t) {
    if (!kp.store.get("kp_voice", true) || !window.speechSynthesis) return;
    try { const u = new SpeechSynthesisUtterance(t); u.lang = "de-DE"; speechSynthesis.speak(u); } catch (e) {}
  }
  const announce = (s) => speak(s.free ? (s.n ? s.n.replace(/ –.*/, "") + ", " + (s.dur < 60 ? s.dur + " Sekunden" : Math.round(s.dur / 60) + " Minuten") : `${mmss(s.dur)} frei fahren`) : s.dur < 60 ? `${s.dur} Sekunden mit ${watts(s, 0)} Watt` : `${Math.round(s.dur / 60) || 1} ${s.dur < 90 ? "Minute" : "Minuten"} mit ${watts(s, 0)} Watt`);
  function start(id) {
    const w = eff(find(id));
    if (!w) return;
    run = { id, i: 0, t: 0, paused: false, sum: 0, n: 0, tsum: 0, alt: kp.indoor() };
    last = Date.now();
    const rec = kp.rec();
    if (!rec.on) kp.recToggle();
    kp.rec().title = w.name;
    announce(w.steps[0]);
    render();
  }
  function finish(completed) {
    const w = run ? find(run.id) : null;
    if (w && completed) {
      w.done = today();
      if (run.n) w.result = { avg: Math.round(run.sum / run.n), target: Math.round(run.tsum / run.n) };
      save(); speak("Training geschafft");
    }
    const roll = !!(run && run.alt), raw = completed && run.tn >= 600 ? 0.95 * run.ts / run.tn : 0, test = Math.round(roll ? raw / (inPct / 100) : raw);
    run = null; kp.store.set("kp_run", null); T.at = 0; ergSet(null);
    render(); renderList();
    if (w && completed) msg(`„${w.name}“ erledigt.` + (w.result ? ` Ø ${w.result.avg} W bei Ziel ${w.result.target} W.` : ""), "ok");
    const fb = $("ftpSet");
    if (test > 80 && test < 600) { msg(`FTP-Test geschafft: Ø ${Math.round(raw / 0.95)} W über 20 Minuten → neue FTP ${test} W` + (roll ? ` (auf der Rolle ${Math.round(raw)} W, umgerechnet mit ${inPct} %)` : "") + `, bisher ${ftpOut()} W.`, "ok");
      fb.style.display = ""; fb.textContent = `FTP auf ${test} W setzen`;
      fb.onclick = () => { $("ftp").value = test; $("ftp").dispatchEvent(new Event("change")); fb.style.display = "none"; msg(`FTP ist jetzt ${test} W. Alle Einheiten rechnen damit.`, "ok"); renderList(); }; }
    else fb.style.display = "none";
  }
  function next() {
    const w = cur();
    run.i++; run.t = 0;
    if (run.i >= w.steps.length) { finish(true); return false; }
    announce(w.steps[run.i]);
    return true;
  }
  // ---------- Smart-Trainer (Bluetooth FTMS): Widerstand folgt der Ziel-Leistung ----------
  const T = { cp: null, name: "", sent: null, at: 0, on: false };
  const ctl = (bytes) => { if (!T.cp) return Promise.resolve(); return T.cp.writeValue(Uint8Array.from(bytes)).catch(() => {}); };
  function ergSet(w) {          // w = Watt, null = frei fahren (leichte Steigung, Leistung über Gang und Tritt)
    if (!T.on) return;
    const now = Date.now();
    if (w === T.sent || (w != null && T.sent != null && Math.abs(w - T.sent) < 3 && now - T.at < 5000) || now - T.at < 900) return;
    T.sent = w; T.at = now;
    if (w == null) ctl([0x11, 0, 0, 100, 0, 40, 51]); else ctl([0x05, w & 255, (w >> 8) & 255]);
  }
  function bikeData(ev) {       // Indoor Bike Data: Leistung und Trittfrequenz, falls der Trainer keinen Powermeter-Dienst hat
    const dv = ev.target.value, f = dv.getUint16(0, true); let o = 2, rpm = null;
    if (!(f & 1)) o += 2; if (f & 2) o += 2;
    if (f & 4) { rpm = dv.getUint16(o, true) / 2; o += 2; } if (f & 8) o += 2; if (f & 16) o += 3; if (f & 32) o += 2;
    if (f & 64 && dv.byteLength >= o + 2) kp.feedPower(dv.getInt16(o, true), rpm);
  }
  async function trainerConnect() {
    const hint = $("trainerHint");
    try {
      const dev = await navigator.bluetooth.requestDevice({ filters: [{ services: [0x1826] }], optionalServices: [0x1818] });
      const attach = async () => {
        const g = await dev.gatt.connect(), fm = await g.getPrimaryService(0x1826);
        let src = "Leistung vom Trainer";
        // Ist schon ein Powermeter am Rad verbunden (z. B. beim KICKR ROLLR), zählt nur der – sonst würden sich zwei Quellen mischen.
        if (kp.power() != null) src = "Leistung von deinem Powermeter";
        else try { const ch = await (await g.getPrimaryService(0x1818)).getCharacteristic(0x2a63); await ch.startNotifications(); ch.addEventListener("characteristicvaluechanged", kp.onPower); }
        catch (e) { const ch = await fm.getCharacteristic(0x2ad2); await ch.startNotifications(); ch.addEventListener("characteristicvaluechanged", bikeData); }
        try { T.cp = await fm.getCharacteristic(0x2ad9); await T.cp.startNotifications(); await T.cp.writeValue(Uint8Array.from([0x00])); T.on = true; src += ", Widerstand wird im Training automatisch gestellt"; }
        catch (e) { T.cp = null; T.on = false; src += ", Widerstand lässt sich nicht steuern"; }
        T.name = dev.name || "Trainer"; T.sent = null; T.at = 0;
        hint.textContent = `Verbunden: ${T.name} · ${src}.`;
        if (!kp.indoor()) { kp.setIndoor(true); $("indoor").checked = true; renderList(); }
      };
      dev.addEventListener("gattserverdisconnected", async () => {
        T.on = false; T.cp = null; hint.textContent = "Trainer getrennt – verbinde neu …";
        for (let i = 0; i < 40; i++) { try { await attach(); return; } catch (e) { await new Promise((r) => setTimeout(r, 3000)); } }
        hint.textContent = "Trainer getrennt.";
      });
      await attach();
    } catch (e) { hint.textContent = kp.bleWhy(e); }
  }

  function tick() {
    const now = Date.now(), dt = Math.min(5, (now - last) / 1000) * (window.__wkSpeed || 1);
    last = now;
    const w = cur();
    if (!run) return;
    if (!w) { run = null; render(); return; }
    if (!run.paused) {
      run.t += dt;
      const s = w.steps[run.i], tg = watts(s, run.t), p = kp.power();
      ergSet(tg);
      if (tg != null && p != null) { run.sum += p; run.tsum += tg; run.n++; }
      if (s.test && p != null) { run.ts = (run.ts || 0) + p * dt; run.tn = (run.tn || 0) + dt; }
      while (run && run.t >= w.steps[run.i].dur) { const over = run.t - w.steps[run.i].dur; if (!next()) return; run.t = over; }
      kp.store.set("kp_run", run);
    }
    render();
  }
  function render() {
    const w = cur();
    $("train").classList.toggle("run", !!w);
    if (!w) return;
    const s = w.steps[run.i], tg = watts(s, run.t), p = kp.power(), nx = w.steps[run.i + 1];
    $("wkName").textContent = w.name;
    $("wkTarget").textContent = tg == null ? "frei" : tg;
    if (render.i !== run.i || render.id !== run.id) { render.i = run.i; render.id = run.id; kp.pulse($("wkTargetBox")); }
    $("wkStep").textContent = (run.paused ? "Pausiert · " : "") + `Abschnitt ${run.i + 1} von ${w.steps.length}` + (s.n ? " · " + s.n : "");
    $("wkIst").textContent = p == null ? "–" : Math.round(p);
    $("wkLeft").textContent = mmss(s.dur - run.t);
    $("wkTotal").textContent = mmss(w.steps.slice(run.i).reduce((a, x) => a + x.dur, 0) - run.t);
    $("wkNext").textContent = nx ? `Danach: ${mmss(nx.dur)} · ${label(nx)}` : "Letzter Abschnitt";
    $("wkPause").textContent = run.paused ? "Weiter" : "Pause";
    const nd = $("wkNeedle");
    nd.style.display = tg == null || p == null ? "none" : "block";
    if (tg && p != null) nd.style.left = Math.max(0, Math.min(1, (p / tg - 0.8) / 0.4)) * 100 + "%";
  }

  // ---------- Bedienung ----------
  $("planFileBtn").onclick = () => $("planFile").click();
  $("planFile").onchange = async (e) => {
    let n = 0;
    for (const f of e.target.files) { const w = parseZwo(await f.text(), f.name); if (w) { add(w); n++; } }
    msg(n ? `${n} Training(s) geladen.` : "In der Datei wurde kein Workout gefunden.", n ? "ok" : "bad");
    e.target.value = "";
  };
  $("planAdd").onclick = () => {
    const { w, bad } = parseText($("planText").value);
    if (!w.steps.length) { msg("Kein Abschnitt erkannt. Beispiel: „10min 55%“ oder „4x 8min 100% / 4min 50%“.", "bad"); return; }
    if (bad.length) { msg(`Nicht verstanden: „${bad[0]}“`, "bad"); return; }
    add(w); $("planText").value = "";
    msg(`„${w.name}“ gespeichert (${Math.round(total(w) / 60)} min).`, "ok");
  };
  $("tpShift").onclick = () => { for (const w of tp) if (!w.done) { const d = day(w.date); d.setDate(d.getDate() + 7); w.date = iso(d); } save(); openWk = null; renderList(); msg("Alle offenen Einheiten um eine Woche verschoben.", "ok"); };
  $("tpDrop").onclick = () => { if (!confirm("Den Trainingsplan wirklich entfernen? Eigene Trainings bleiben.")) return; tp = []; kp.store.set("kp_tpv", TPV); save(); renderList(); };
  $("tpLoad").onclick = () => { tp = buildPlan(planStart()); save(); openWk = null; renderList(); msg("Trainingsplan geladen.", "ok"); };
  $("wkPause").onclick = () => { run.paused = !run.paused; if (run.paused) { T.at = 0; ergSet(null); } render(); };
  $("inPct").value = inPct;
  $("inPct").onchange = () => { inPct = Math.min(100, Math.max(70, parseFloat($("inPct").value.replace(",", ".")) || 93)); $("inPct").value = inPct; kp.store.set("kp_inpct", inPct); renderList(); };
  $("indoor").checked = kp.indoor();
  $("indoor").onchange = () => { kp.setIndoor($("indoor").checked); openWk = null; renderList(); };
  if (navigator.bluetooth) $("bleTrainer").onclick = trainerConnect;
  else { $("bleTrainer").disabled = true; $("bleTrainer").style.opacity = 0.4; $("trainerHint").textContent = "Koppeln geht nur in der iPhone-App (oder in Bluefy)."; }
  $("wkSkip").onclick = () => { if (next()) render(); };
  $("wkStop").onclick = () => finish(false);
  document.addEventListener("kp:view", (e) => { if (e.detail === "train") { renderList(); render(); } });
  kp.hooks.push(tick);
  last = Date.now();
  if (run && !cur()) run = null;
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && $("train").classList.contains("on")) renderList(); });
  if (run) run.paused = true;       // nach Neuladen: pausiert fortsetzen
  renderList(); render();
  kp.awake.push(() => !!run && !run.paused);
  window.__train = { erg: () => T, parseText, parseZwo, add, start, tp: () => tp, plan: () => plan, run: () => run, watts };
})();
