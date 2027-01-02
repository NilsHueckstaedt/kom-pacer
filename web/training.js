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
    t2: ["2-Minuten-Test", "Dein Maßstab für KOMs: zwei Minuten alles geben. Der Schnitt ist deine 2-Minuten-Leistung – danach richten sich die harten Intervalle. Die ersten 30 Sekunden nicht überziehen.",
      [...WU2(), st(5, 60), fr(2, "alles geben – gleichmäßig hart, am Ende nichts übrig lassen", true), st(10, 50, 50, "ausrollen, ganz locker"), st(45, 60, 70, "ruhige Grundlage"), ...CD(8)]],
    an2a: ["2-Minuten-Aufbau 5×2", "Zwei Minuten deutlich über der Schwelle: genau die Dauer deiner KOM-Segmente. Noch nicht voll – jede Wiederholung gleich stark.",
      [...WU2(), ...rpt(5, st(2, 135), st(4, 50)), st(10, 60, 68), ...CD(10)]],
    an2b: ["2-Minuten-Aufbau 6×2", "Eine Wiederholung mehr, etwas härter. Die letzte soll so gut sein wie die erste.",
      [...WU2(), ...rpt(6, st(2, 135, 140), st(4, 50)), st(10, 60, 68), ...CD(10)]],
    an2c: ["2-Minuten-Aufbau 2×(4×2)", "Kürzere Pausen: der Körper lernt, mit viel Laktat weiterzufahren. Zwischen den Sätzen richtig erholen.",
      [...WU2(), ...rpt(2, ...rpt(4, st(2, 140), st(3, 50)), st(6, 50)), st(10, 60, 68), ...CD(10)]],
    an3a: ["KOM-Tempo 5×2", "Jetzt im KOM-Tempo: zwei Minuten fast voll, lange Pausen. Qualität vor Menge – bricht die Leistung ein, aufhören.",
      [...WU2(), ...rpt(5, st(2, 150), st(6, 50)), st(10, 60, 68), ...CD(10)]],
    an3b: ["KOM-Tempo 6×2", "Eine Wiederholung mehr im KOM-Tempo. Die härteste Einheit des Plans – ausgeruht angehen.",
      [...WU2(), ...rpt(6, st(2, 150), st(6, 50)), st(10, 60, 68), ...CD(10)]],
    an3c: ["KOM-Tempo 4×2 scharf", "Weniger Wiederholungen, dafür härter und mit voller Erholung: so fühlt sich der KOM-Versuch an.",
      [...WU2(), ...rpt(4, st(2, 155), st(8, 50)), st(10, 60, 68), ...CD(10)]],
    lac: ["Laktat-Härte 3×(3×1)", "Eine Minute sehr hart, nur eine Minute Pause: trainiert die zweite Hälfte eines Segments, wenn die Beine brennen.",
      [...WU2(), ...rpt(3, ...rpt(3, st(1, 160), st(1, 50)), st(6, 50)), st(10, 60, 68), ...CD(10)]],
    kom2: ["KOM-Probe 3×2 voll", "Generalprobe: dreimal zwei Minuten alles, mit zehn Minuten Pause – wie drei Segmente an einem Tag. Fahr sie wie einen echten Versuch.",
      [...WU2(), ...rpt(3, fr(2, "voll – wie ein KOM-Versuch"), st(10, 50, 55, "locker erholen")), st(10, 60, 68), ...CD(10)]],
    spr: ["Sprints 8×15 s", "Kurze Antritte aus ruhiger Fahrt: Spitzenleistung für den Anfang und das Ende eines Segments.",
      [...WU(), ...rpt(8, fr(0.25, "Sprint! Voll antreten"), st(4.75, 55, 62, "locker rollen")), st(10, 62, 68), ...CD()]],
    gaspr: ["Grundlage 2:30 h mit Antritten", "Lange Fahrt, dazwischen sechs kurze Antritte – so bleibt die Spritzigkeit auch müde erhalten.",
      [rp(10, 45, 65), st(30, 60, 70), ...rpt(6, fr(0.25, "Sprint! Voll antreten"), st(9.75, 60, 70)), st(42, 60, 70), ...CD(8)]],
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
    hunt: ["KOM-Probe auf der Rolle", "Statt der KOM-Jagd draußen: dreimal zwei Minuten voll, mit langer Pause.", LIB.kom2[2]],
  };
  // Ziel: KOMs von rund zwei Minuten. Block 1 legt Ausdauer und Sauerstoffaufnahme, Block 2 baut die 2-Minuten-Leistung auf, Block 3 schärft sie im KOM-Tempo.
  const PHASES = ["Grundlage & Motor", "2-Minuten-Aufbau", "KOM-Schärfe"];
  // je Woche: Dienstag, Donnerstag, Samstag, Sonntag (freiwillig)
  const WEEKS = [["cad", "test", "t2", "rec"], ["vo1", "ss1", "ga150", "rec"], ["vo2", "spr", "ga180", "rec"], ["rec", "ss1", "ga120", null],
    ["an2a", "thr1", "ga150", "rec"], ["an2b", "vo2", "ga180", "rec"], ["an2c", "vo4", "gaspr", "rec"], ["rec", "t2", "ga120", null],
    ["an3a", "lac", "ga120", "rec"], ["an3b", "kom2", "hunt", "rec"], ["an3c", "spr", "hunt", "rec"], ["rec", "spr", "t2", "hunt"]];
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
  const TPV = 3;
  let tp = kp.store.get("kp_tp", null);
  if (kp.store.get("kp_tpv", 0) !== TPV) {      // neu anlegen oder auf den neuen Stand bringen; Termine und Erledigtes bleiben
    if (!Array.isArray(tp) && !kp.store.get("kp_tpv", 0)) tp = buildPlan(planStart());
    else if (Array.isArray(tp) && tp.length) tp = buildPlan(planStart()).map((w) => { const o = tp.find((x) => x.id === w.id); return o ? Object.assign(w, { date: o.date, done: o.done, result: o.result, skip: o.skip, ease: o.ease }) : w; });
    kp.store.set("kp_tp", tp || []); kp.store.set("kp_tpv", TPV);
  }
  if (!Array.isArray(tp)) tp = [];
  const find = (id) => plan.find((w) => w.id === id) || tp.find((w) => w.id === id);
  // Auf der Rolle gilt für manche Einheiten eine eigene Fassung
  // … und eine erleichterte Einheit (Vorschlag bei Ermüdung) fährt mit gesenkten Vorgaben
  let p2 = +kp.store.get("kp_p2", 0) || 0;       // gemessene 2-Minuten-Leistung (draußen), 0 = noch kein Test
  const eff = (w, alt) => {
    let o = w && w.alt && (alt == null ? kp.indoor() : alt) ? Object.assign({}, w, w.alt) : w;
    // harte Intervalle (ab 130 % der FTP) richten sich nach der gemessenen 2-Minuten-Leistung, sobald es eine gibt
    const k = p2 ? Math.min(1.25, Math.max(0.8, p2 / (1.6 * ftpOut()))) : 1;
    if (o && k !== 1 && o.steps.some((x) => !x.free && !x.abs && x.a >= 1.3)) o = Object.assign({}, o, { steps: o.steps.map((x) => (!x.free && !x.abs && x.a >= 1.3 ? Object.assign({}, x, { a: x.a * k, b: x.b * k }) : x)) });
    if (o && o.ease) o = Object.assign({}, o, { steps: o.steps.map((x) => (x.free || x.abs ? x : Object.assign({}, x, { a: x.a * o.ease, b: x.b * o.ease }))) });
    return o;
  };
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
  // Ablauf einer Einheit als Liste: Farbe = Zone, dazu Dauer, Watt und Zonenname; Wiederholungen werden zusammengefasst
  const ZN = ["Z1 · Erholung", "Z2 · Grundlage", "Z3 · Tempo", "Z4 · Schwelle", "Z5 · VO2max", "Z6 · Anaerob"];
  const zoneOf = (st) => { if (st.free) return { c: "#d1d1d6", n: st.n ? st.n.replace(/ –.*/, "") : "frei" }; const fr = ((st.a + st.b) / 2) / (st.abs ? ftp() : 1), i = ZONE.findIndex((z) => fr < z[0]); return { c: ZONE[i][1], n: ZN[i] }; };
  const same = (a, b) => a && b && a.dur === b.dur && a.a === b.a && a.b === b.b && !!a.free === !!b.free && !!a.ramp === !!b.ramp;
  function stepRow(st, lead, pre) {
    const z = zoneOf(st), r = document.createElement("div"); r.className = "stp"; r.style.borderLeftColor = z.c;
    const a = document.createElement("b"); a.textContent = lead; const m = document.createElement("em"); m.textContent = (pre || "") + durT(st.dur) + " · " + label(st);
    const n = document.createElement("span"); n.textContent = z.n; r.append(a, m, n); return r;
  }
  function stepList(w) {
    const box = document.createElement("div"); box.className = "steps"; const S = w.steps; let t = 0;
    for (let i = 0; i < S.length;) {
      let k = 1; while (same(S[i], S[i + 2 * k]) && same(S[i + 1], S[i + 2 * k + 1])) k++;
      const at = "ab " + (t >= 3600 ? hrs(t) : Math.round(t / 60) + "′");
      if (k >= 2) { box.append(stepRow(S[i], at, k + "× "), stepRow(S[i + 1], "", "dazwischen ")); for (let j = 0; j < 2 * k; j++) t += S[i + j].dur; i += 2 * k; }
      else { box.append(stepRow(S[i], at)); t += S[i].dur; i++; }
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
    const when = w.skip ? "Ausgelassen" : w.done ? "Erledigt ✓" : w.date === td ? "Heute" : w.date ? day(w.date).toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "numeric" }) + (missed ? " · offen" : "") : "Ohne Datum";
    sm.textContent = `${when} · ${total(w) >= 3600 ? hrs(total(w)) : Math.round(total(w) / 60) + " min"}` + (w.opt ? " · freiwillig" : "") + (w.ease && !w.done ? ` · ${Math.round((1 - w.ease) * 100)} % leichter` : "")
      + (w.result && w.result.act ? ` · aus Strava: ${hrs(w.result.sec)}` + (w.result.avg ? `, Ø ${w.result.avg} W` : "") : w.result ? ` · Ø ${w.result.avg} W (Ziel ${w.result.target} W)` : "");
    n.append(b, sm);
    const go = document.createElement("button"); go.className = "go"; go.textContent = w.done ? "Nochmal" : "Starten"; go.onclick = () => start(w.id);
    top.append(n, go);
    if (!w.wk) { const del = document.createElement("button"); del.className = "del"; del.textContent = "×"; del.setAttribute("aria-label", "Training löschen");
      del.onclick = () => { plan = plan.filter((x) => x.id !== w.id); save(); renderList(); }; top.append(del); }
    c.append(top);
    if (w.why && !big) { n.onclick = () => { const o = c.querySelector(".why"); if (o) o.remove(); else { const y = document.createElement("p"); y.className = "why"; y.textContent = w.why; top.after(y); } }; }
    if (w.why && big) { const y = document.createElement("p"); y.className = "why"; y.textContent = w.why; c.append(y); }
    c.append(profile(w));
    const tg = document.createElement("button"); tg.className = "stpBtn"; const sl = () => { const o = c.querySelector(".steps"); if (o) { o.remove(); tg.textContent = "Ablauf ansehen"; } else { c.append(stepList(w)); tg.textContent = "Ablauf ausblenden"; } };
    tg.textContent = "Ablauf ansehen"; tg.onclick = sl; c.append(tg); if (big) sl();
    return c;
  }
  // ---------- Strava-Abgleich, Formkurve und Vorschläge ----------
  // Fahrten der letzten 180 Tage: [id, Tag, Sekunden, Watt|null, gemessen 0/1, Name, Meter, Höhenmeter]
  let acts = kp.store.get("kp_acts", null); if (!acts || !Array.isArray(acts.list)) acts = { at: 0, list: [] };
  if (acts.list.length && acts.list[0].length < 9) acts.at = 0;             // ältere Fassung ohne Strecke und Höhenmeter: neu laden
  const DAYMS = 86400000, plus = (d, n) => { const x = day(d); x.setDate(x.getDate() + n); return iso(x); };
  let syncing = false;
  async function sync(force) {
    if (syncing || !(window.__strava && window.__strava.connected())) return false;
    if (!force && Date.now() - acts.at < 3 * 3600000) return false;          // höchstens alle drei Stunden
    syncing = true;
    try {
      const l = await kp.stravaGet(`/athlete/activities?after=${Math.floor((Date.now() - 180 * DAYMS) / 1000)}&per_page=200`);
      if (!Array.isArray(l)) throw new Error("keine Liste");
      acts = { at: Date.now(), list: l.filter((a) => /Ride$/.test(a.sport_type || a.type || "") && !/EBike/.test(a.sport_type || a.type || "") && a.moving_time > 0)
        .map((a) => [a.id, String(a.start_date_local || a.start_date).slice(0, 10), a.moving_time, Math.round(a.weighted_average_watts || a.average_watts || 0) || null, a.device_watts ? 1 : 0, String(a.name || "Fahrt").slice(0, 40), Math.round(a.distance || 0), Math.round(a.total_elevation_gain || 0), a.trainer || /Virtual/.test(a.sport_type || a.type || "") ? 1 : 0]) };
      kp.store.set("kp_acts", acts);
      const n = match();
      if (n) msg(n === 1 ? "Eine Fahrt aus Strava als erledigt übernommen." : `${n} Fahrten aus Strava als erledigt übernommen.`, "ok");
      syncing = false; if ($("train").classList.contains("on")) renderList();
      return true;
    } catch (e) { syncing = false; return false; }
  }
  // Offene Planeinheiten abhaken, wenn am selben Tag (sonst am Tag davor oder danach) lang genug gefahren wurde. Der FTP-Test braucht die Messung in der App.
  function match() {
    const td = today(), used = new Set(tp.concat(plan).filter((w) => w.result && w.result.act).map((w) => w.result.act));
    const inApp = new Set(tp.concat(plan).filter((w) => w.done && !w.skip && !(w.result && w.result.act)).map((w) => w.done));   // in der App gefahren – die Fahrt dazu zählt nicht doppelt
    let n = 0;
    for (const w of tp.slice().sort((a, b) => a.date.localeCompare(b.date))) {
      if (w.done || w.date > td || w.steps.some((x) => x.test)) continue;
      const need = Math.max(1200, 0.6 * Math.min(total(w), w.alt ? total(w.alt) : Infinity));
      const ok = (d) => acts.list.find((a) => a[1] === d && !used.has(a[0]) && !inApp.has(a[1]) && a[2] >= need);
      const a = ok(w.date) || ok(plus(w.date, -1)) || ok(plus(w.date, 1));
      if (!a) continue;
      used.add(a[0]); w.done = a[1]; w.result = { act: a[0], sec: a[2], avg: a[3], name: a[5] }; n++;
    }
    if (n) save();
    return n;
  }
  // Belastung je Fahrt (wie TSS): Stunden × (Leistung/FTP)² × 100; ohne Leistungswert grob 45 je Stunde
  const load = (a) => (a[3] ? a[2] / 3600 * Math.pow(a[3] / ftpOut(), 2) * 100 : a[2] / 3600 * 45);
  function form() {
    const td = today(), by = {};
    for (const a of acts.list) by[a[1]] = (by[a[1]] || 0) + load(a);
    const out = []; let ctl = 0, atl = 0;
    for (let i = 180; i >= 0; i--) { const d = plus(td, -i), l = by[d] || 0; ctl += (l - ctl) / 42; atl += (l - atl) / 7; out.push({ d, l, ctl, atl }); }
    return out;
  }
  const tsbWord = (t) => (t < -25 ? "sehr müde" : t < -10 ? "im Aufbau" : t <= 5 ? "ausgeglichen" : t <= 20 ? "frisch" : "ausgeruht");
  const SVG = (tag, at, text) => { const e = document.createElementNS("http://www.w3.org/2000/svg", tag); for (const k in at) e.setAttribute(k, at[k]); if (text != null) e.textContent = text; return e; };
  const H = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  // ---------- Übersicht: Fahrten je Woche und Monat ----------
  let statMode = kp.store.get("kp_statm", "w") === "m" ? "m" : "w";
  function stats(mode, n) {                 // neueste Zeitspanne zuerst
    const t = today(), d0 = day(t), out = [], dm = (x) => +x.slice(8) + "." + +x.slice(5, 7) + ".";
    for (let i = 0; i < n; i++) {
      let from, to, label;
      if (mode === "m") { const a = new Date(d0.getFullYear(), d0.getMonth() - i, 1, 12), b = new Date(d0.getFullYear(), d0.getMonth() - i + 1, 0, 12); from = iso(a); to = iso(b); label = a.toLocaleDateString("de-DE", { month: "long", year: "numeric" }); }
      else { from = plus(t, -((d0.getDay() + 6) % 7) - 7 * i); to = plus(from, 6); label = i === 0 ? "Diese Woche" : i === 1 ? "Letzte Woche" : dm(from) + "–" + dm(to); }
      const o = { label, from, to, sec: 0, m: 0, up: 0, n: 0 };
      for (const a of acts.list) if (a[1] >= from && a[1] <= to) { o.sec += a[2]; o.m += a[6] || 0; o.up += a[7] || 0; o.n++; }
      out.push(o);
    }
    return out;
  }
  function renderStats() {
    const box = $("statBox"); if (!box) return; box.textContent = "";
    const conn = !!(window.__strava && window.__strava.connected());
    if (!acts.list.length) { box.append(H("p", "hint", conn ? (acts.at ? "In den letzten sechs Monaten gibt es keine Fahrten in Strava." : "Fahrten werden aus Strava geladen …") : "Verbinde Strava im Menü – dann stehen hier deine Stunden, Kilometer und Höhenmeter je Woche und Monat.")); return; }
    const hm = (s) => Math.floor(s / 3600) + ":" + String(Math.floor(s % 3600 / 60)).padStart(2, "0"), num = (x) => Math.round(x).toLocaleString("de-DE");
    const l = stats(statMode, statMode === "m" ? 5 : 8), cur = l[0], max = Math.max(1, ...l.map((o) => o.sec));
    const seg = H("div", "segc");
    for (const [k, t] of [["w", "Woche"], ["m", "Monat"]]) { const b = H("button", k === statMode ? "on" : "", t); b.type = "button"; b.onclick = () => { statMode = k; kp.store.set("kp_statm", k); renderStats(); }; seg.append(b); }
    box.append(seg);
    box.append(H("p", "now", `${cur.label} · ${cur.n === 1 ? "1 Fahrt" : cur.n + " Fahrten"}`));
    const tiles = H("div", "tiles");
    for (const [v, u] of [[hm(cur.sec), "Stunden"], [num(cur.m / 1000), "Kilometer"], [num(cur.up), "Höhenmeter"]]) { const t = H("div", "tile"); t.append(H("b", "", v), H("span", "", u)); tiles.append(t); }
    box.append(tiles);
    for (const o of l) {
      const r = H("div", "srow"), top = H("div", "top"), bar = H("div", "sbar"), f = H("i");
      top.append(H("span", "lbl", o.label), H("span", "val", o.n ? `${hm(o.sec)} h · ${num(o.m / 1000)} km · ${num(o.up)} Hm` : "keine Fahrt"));
      f.style.width = (o.sec / max * 100).toFixed(1) + "%"; bar.append(f); r.append(top, bar); box.append(r);
    }
    box.append(H("p", "hint", "Balken: Fahrzeit. Quelle: deine Radfahrten in Strava, letzte sechs Monate."));
  }
  // ---------- Auswertung: Leistungskurve, Wochenbelastung, Frische-Vorschau ----------
  // Liniendiagramm mit einer Achse: bis zu zwei Reihen, Endpunkte beschriftet, Fingerzeig zeigt die Werte einer Stelle
  function lineChart(o) {
    const W = 340, Hh = o.h || 160, L = 30, R = o.right || 78, T = 10, B = 22, n = o.n, lo = o.min || 0, hi = o.max;
    const x = (i) => L + i * (W - L - R) / (n - 1), sc = o.log ? Math.log : (v) => v, y = (v) => T + (1 - (sc(v) - sc(lo)) / (sc(hi) - sc(lo))) * (Hh - T - B);
    const wrap = H("div", "chart"), svg = SVG("svg", { viewBox: `0 0 ${W} ${Hh}`, role: "img", "aria-label": o.aria });
    for (const g of o.grid) svg.append(SVG("line", { x1: L, x2: W - R, y1: y(g), y2: y(g), class: "grid" + (g === 0 && lo < 0 ? " zero" : "") }), SVG("text", { x: L - 5, y: y(g) + 3.5, class: "ax", "text-anchor": "end" }, String(g).replace("-", "−")));
    for (const [i, t] of o.ticks) svg.append(SVG("text", { x: x(i), y: Hh - 6, class: "ax", "text-anchor": i === 0 ? "start" : "middle" }, t));
    const ok = (v) => v != null && v > (o.hide == null ? -Infinity : o.hide);
    for (const se of o.series.slice().reverse()) { let d = "", pen = false; se.v.forEach((v, i) => { if (!ok(v)) { pen = false; return; } d += (pen ? "L" : "M") + x(i).toFixed(1) + " " + y(v).toFixed(1); pen = true; }); svg.append(SVG("path", { d, class: "ln " + se.c })); }
    const ends = o.series.map((se) => { let i = n - 1; while (i >= 0 && !ok(se.v[i])) i--; return i < 0 ? null : { se, i, y: y(se.v[i]) }; }).filter(Boolean);
    if (ends.length === 2 && Math.abs(ends[0].y - ends[1].y) < 13) { const m = (ends[0].y + ends[1].y) / 2, up = ends[0].y <= ends[1].y; ends[0].ly = m + (up ? -6.5 : 6.5); ends[1].ly = m + (up ? 6.5 : -6.5); }
    for (const e of ends) svg.append(SVG("circle", { cx: x(e.i), cy: e.y, r: 4, class: "dot " + e.se.c }), SVG("text", { x: x(e.i) + 9, y: (e.ly == null ? e.y : e.ly) + 4, class: "end" }, e.se.end));
    if (o.mark) svg.append(SVG("circle", { cx: x(o.mark.i), cy: y(o.mark.v), r: 5, class: "dot " + o.series[0].c }), SVG("text", { x: x(o.mark.i), y: y(o.mark.v) - 9, class: "end", "text-anchor": "middle" }, o.mark.t));
    const hair = SVG("line", { y1: T, y2: Hh - B, class: "hair", visibility: "hidden" }); svg.append(hair);
    const tip = H("div", "tip"), idle = () => { tip.textContent = ""; tip.append(H("span", "", o.idle)); }; idle();
    const at = (e) => { const b = svg.getBoundingClientRect(), px = (e.clientX - b.left) / b.width * W, i = Math.max(0, Math.min(n - 1, Math.round((px - L) / (W - L - R) * (n - 1)))), t = o.tip(i);
      hair.setAttribute("visibility", "visible"); hair.setAttribute("x1", x(i)); hair.setAttribute("x2", x(i)); tip.textContent = ""; tip.append(H("b", "", t[0]), H("span", "", t[1])); };
    const off = () => { hair.setAttribute("visibility", "hidden"); idle(); };
    svg.addEventListener("pointerdown", at); svg.addEventListener("pointermove", (e) => { if (e.pointerType === "mouse" || e.buttons || e.pressure > 0) at(e); }); svg.addEventListener("pointerleave", off); svg.addEventListener("pointercancel", off);
    if (o.series.length > 1) { const leg = H("div", "legend"); for (const se of o.series) { const it = H("span"); it.append(H("i", se.c), document.createTextNode(se.name)); leg.append(it); } wrap.append(leg); }
    wrap.append(tip, svg); return wrap;
  }
  const durT = (d) => (d < 60 ? d + " s" : d < 3600 ? (d % 60 ? Math.floor(d / 60) + ":" + String(d % 60).padStart(2, "0") : d / 60) + " min" : "1 h");
  const sgn = (v) => (v > 0 ? "+" : v < 0 ? "−" : "±") + Math.abs(Math.round(v));
  // Erwartete Belastung einer geplanten Einheit (freie Abschnitte grob mit 60 % der FTP)
  function estLoad(w) { const v = kp.indoor() && w.alt ? w.alt : w, f = ftpOut(); let l = 0; for (const st of v.steps) { const p = watts(st, st.dur / 2); l += st.dur / 3600 * Math.pow((p == null ? 0.6 * f : p) / f, 2) * 100; } return l; }
  // Frische der nächsten Tage (jeweils morgens), wenn der Plan wie vorgesehen gefahren wird
  function forecast(n) {
    const f = form(), td = today(), by = {}, out = []; let { ctl, atl } = f[f.length - 1];
    for (const w of tp) if (!w.done && w.date > td) by[w.date] = (by[w.date] || 0) + estLoad(w);
    for (let i = 1; i <= n; i++) { const d = plus(td, i), l = by[d] || 0; out.push({ d, l, tsb: ctl - atl }); ctl += (l - ctl) / 42; atl += (l - atl) / 7; }
    return out;
  }
  function weekLoads(n) {
    return stats("w", n).map((o) => { let l = 0; for (const a of acts.list) if (a[1] >= o.from && a[1] <= o.to) l += load(a); return Object.assign(o, { load: l }); });
  }
  // Vor einem KOM-Versuch: offene Einheiten an den zwei Tagen davor 20 % leichter (nur zählen, wenn dry)
  function easeBefore(d, dry) {
    const l = tp.filter((w) => !w.done && !w.ease && (w.date === plus(d, -1) || w.date === plus(d, -2)) && w.date >= today() && !w.steps.some((x) => x.test));
    if (!dry && l.length) { for (const w of l) w.ease = 0.8; save(); if ($("train").classList.contains("on")) renderList(); }
    return l.length;
  }
  const tsbNow = () => { if (acts.list.length < 3) return null; const f = form(), c = f[f.length - 1]; return c.ctl - c.atl; };
  // ---------- Letzte Fahrten: Bericht je Fahrt ----------
  const hm = (sec) => (sec >= 3600 ? hrs(sec) : Math.round(sec / 60) + " min"), de = (v, d) => v.toFixed(d || 0).replace(".", ",");
  function reportBody(r) {
    const o = H("div", "repBody"), t = H("div", "tiles");
    for (const [v, l] of [[de(r.km, 1) + " km", "Strecke"], [hm(r.mov), "Fahrzeit"], [r.avg == null ? null : de(r.avg, 1), "Ø km/h"], [r.avgP, "Ø Watt"], [r.np, "NP Watt"], [r.kj, "Arbeit kJ"], [r.avgH, "Ø Puls"], [r.hMax, "Max Puls"], [r.elev, "Höhenmeter"]]) { if (v == null) continue; const d = H("div"); d.append(H("b", "", String(v)), H("span", "", l)); t.append(d); }
    o.append(H("p", "fz", r.fz), t);
    for (const x of r.prs || []) o.append(H("p", "pr", "★ " + x));
    if (r.pw) { const top = Math.max(...r.pw, ftpOut()), max = Math.ceil(top / 100) * 100, n = r.pw.length, mins = r.mov / 60;
      o.append(H("h4", "", "Leistung"), lineChart({ n, min: 0, max, grid: [0, Math.round(max / 2), max], ticks: [[0, "0"], [Math.round(n / 2), Math.round(mins / 2) + " min"], [n - 1, Math.round(mins) + " min"]], series: [{ name: "Leistung", c: "s1", v: r.pw, end: r.avgP ? "Ø " + r.avgP + " W" : "" }], h: 150, right: 62,
        aria: `Leistungsverlauf der Fahrt, Durchschnitt ${r.avgP} Watt`, idle: "Tippe auf die Kurve, um einen Zeitpunkt zu sehen.", tip: (i) => ["Minute " + Math.round(i / (n - 1) * mins), r.pw[i] + " W" + (r.hr && r.hr[i] ? " · Puls " + r.hr[i] : "")] })); }
    if (r.z) { const tot = r.z.reduce((a, b) => a + b, 0) || 1; o.append(H("h4", "", "Zeit in den Zonen"));
      r.z.forEach((sec, i) => { if (!sec) return; const row = H("div", "srow"), top = H("div", "top"), bar = H("div", "sbar"), f = H("i"); top.append(H("span", "", ZN[i]), H("span", "val", hm(sec) + " · " + Math.round(sec / tot * 100) + " %")); f.style.width = Math.max(2, sec / tot * 100) + "%"; f.style.background = ZONE[i][1]; bar.append(f); row.append(top, bar); o.append(row); }); }
    if (r.b) { o.append(H("h4", "", "Beste Leistungen dieser Fahrt")); const bt = H("div", "tiles"); [["5 s", 0], ["1 min", 1], ["2 min", 2], ["5 min", 3], ["20 min", 4]].forEach(([l, i]) => { if (!r.b[i]) return; const d = H("div"); d.append(H("b", "", r.b[i] + " W"), H("span", "", l)); bt.append(d); }); o.append(bt); }
    if (r.efforts && r.efforts.length) { o.append(H("h4", "", "Segmente")); for (const e of r.efforts) { const df = e.t - e.kom, row = H("div", "srow"), top = H("div", "top"); top.append(H("span", "", e.name), H("span", "val", `${Math.floor(e.t / 60)}:${String(Math.round(e.t % 60)).padStart(2, "0")} · ${df < 0 ? "−" : "+"}${de(Math.abs(df), 1)} s`)); row.append(top); o.append(row); } }
    return o;
  }
  function renderReports() {
    const box = $("repBox"); if (!box) return; box.textContent = ""; const list = kp.reps();
    if (!list.length) { box.append(H("p", "hint", "Nach jeder Fahrt, die du speicherst oder hochlädst, steht hier ein Bericht: Leistung, Zonen, Bestwerte und Segmente.")); return; }
    list.slice(0, 10).forEach((r, k) => { const c = H("div", "rep"), hd = H("button", "repHead"), d = new Date(r.at);
      const a = H("span", "n"); a.append(H("b", "", r.title), H("small", "", d.toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "numeric" }) + " · " + hm(r.mov) + (r.indoor ? " · Rolle" : " · " + de(r.km, 1) + " km") + (r.avgP ? " · Ø " + r.avgP + " W" : "") + (r.prs && r.prs.length ? " · ★" : "")));
      hd.append(a, H("i", "", "›")); hd.setAttribute("aria-expanded", "false");
      hd.onclick = () => { const b = c.querySelector(".repBody"); if (b) { b.remove(); c.classList.remove("open"); hd.setAttribute("aria-expanded", "false"); } else { c.append(reportBody(r)); c.classList.add("open"); hd.setAttribute("aria-expanded", "true"); } };
      c.append(hd); box.append(c); if (k === 0 && Date.now() - r.at < 12 * 3600000) hd.onclick(); });
  }
  // ---------- Monatsbericht ----------
  let mOff = 0;
  function monthData(off) {
    const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - off); const key = iso(d).slice(0, 7), mine = acts.list.filter((a) => a[1].slice(0, 7) === key), o = { key, name: d.toLocaleDateString("de-DE", { month: "long", year: "numeric" }), n: mine.length, sec: 0, m: 0, hm: 0, load: 0, in: 0 };
    for (const a of mine) { o.sec += a[2]; o.m += a[6] || 0; o.hm += a[7] || 0; o.load += load(a); if (a[8]) o.in++; }
    const pa = kp.pcActs(), ids = new Set(mine.map((a) => String(a[0]))); o.p2 = 0; o.p20 = 0; for (const id in pa) if (ids.has(id) && pa[id].b) { o.p2 = Math.max(o.p2, pa[id].b[8] || 0); o.p20 = Math.max(o.p20, pa[id].b[14] || 0); }
    const tr = kp.tries(); o.tries = 0; o.trSegs = 0; for (const id in tr) { const k = tr[id].filter((x) => String(x[0]).slice(0, 7) === key).length; if (k) { o.tries += k; o.trSegs++; } }
    return o;
  }
  function renderMonth() {
    const box = $("monthBox"); if (!box) return; box.textContent = "";
    if (acts.list.length < 1) { box.append(H("p", "hint", "Sobald Fahrten aus Strava vorliegen, fasst die App hier jeden Monat zusammen.")); return; }
    const m = monthData(mOff), p = monthData(mOff + 1), nav = H("div", "mnav"), prev = H("button", "", "‹"), next = H("button", "", "›"), lines = [];
    prev.setAttribute("aria-label", "Monat davor"); next.setAttribute("aria-label", "Monat danach"); next.disabled = mOff === 0; prev.disabled = mOff >= 5;
    prev.onclick = () => { mOff++; renderMonth(); }; next.onclick = () => { mOff--; renderMonth(); };
    nav.append(prev, H("b", "", m.name), next); box.append(nav);
    if (!m.n) { box.append(H("p", "hint", "In diesem Monat gibt es noch keine Fahrt.")); return; }
    const t = H("div", "tiles"); for (const [v, l] of [[m.n, m.n === 1 ? "Fahrt" : "Fahrten"], [hrs(m.sec), "Zeit"], [Math.round(m.m / 1000) + " km", "Strecke"], [m.hm.toLocaleString("de-DE") + " m", "Höhenmeter"], [Math.round(m.load), "Belastung"], [m.in, "davon Rolle"]]) { const d = H("div"); d.append(H("b", "", String(v)), H("span", "", l)); t.append(d); }
    box.append(t);
    if (p.n && p.load > 0) { const ch = Math.round((m.load / p.load - 1) * 100); lines.push(mOff === 0 ? `Bisher ${Math.round(m.load / p.load * 100)} % der Belastung vom ${p.name.split(" ")[0]}.` : ch >= 5 ? `Belastung ${ch} % höher als im ${p.name.split(" ")[0]}.` : ch <= -5 ? `Belastung ${-ch} % niedriger als im ${p.name.split(" ")[0]}.` : `Belastung etwa wie im ${p.name.split(" ")[0]}.`); }
    if (m.p2) lines.push(`Beste 2-Minuten-Leistung im Monat: ${m.p2} W` + (p.p2 ? ` (Vormonat ${p.p2} W, ${sgn(m.p2 - p.p2)} W).` : "."));
    if (m.p20) lines.push(`Beste 20-Minuten-Leistung: ${m.p20} W` + (p.p20 ? ` (Vormonat ${p.p20} W).` : "."));
    lines.push(m.tries ? `${m.tries} KOM-Versuch${m.tries === 1 ? "" : "e"} auf ${m.trSegs} Segment${m.trSegs === 1 ? "" : "en"}.` : "Kein KOM-Versuch mit der App in diesem Monat.");
    const ul = H("ul", "notes"); for (const l of lines) ul.append(H("li", "", l)); box.append(ul);
  }
  // ---------- Rolle gegen Straße: beste 20-Minuten-Leistung (ersatzweise 5 Minuten) drinnen und draußen ----------
  function indoorRatio() {
    const pa = kp.pcActs(), g = [{ n: 0, b: 0 }, { n: 0, b: 0 }], g5 = [{ n: 0, b: 0 }, { n: 0, b: 0 }];
    for (const a of acts.list) { const x = pa[a[0]]; if (!x || !x.b || !a[4]) continue; const k = a[8] ? 1 : 0; if (x.b[14]) { g[k].n++; g[k].b = Math.max(g[k].b, x.b[14]); } if (x.b[10]) { g5[k].n++; g5[k].b = Math.max(g5[k].b, x.b[10]); } }
    const u = g[0].n >= 2 && g[1].n >= 2 ? [g, "20 Minuten"] : g5[0].n >= 2 && g5[1].n >= 2 ? [g5, "5 Minuten"] : null;
    return u ? { out: u[0][0].b, in: u[0][1].b, pct: Math.round(u[0][1].b / u[0][0].b * 100), dur: u[1], nIn: u[0][1].n, nOut: u[0][0].n } : null;
  }
  function renderAna() {
    const box = $("anaBox"); if (!box) return; box.textContent = "";
    const c = kp.curve2(28), hasPc = c.recent.n + c.before.n > 0, hasActs = acts.list.length >= 3, r = Math.round, notes = [];
    if (!hasPc && !hasActs) { box.append(H("p", "hint", "Sobald Strava verbunden ist und Fahrten mit Powermeter vorliegen, stehen hier deine Leistungskurve, die Wochenbelastung und eine Vorschau deiner Frische.")); return; }
    const ins = H("ul", "notes"); box.append(ins);
    const ir = indoorRatio();
    if (ir) { notes.push(`Rolle gegen Straße: über ${ir.dur} schaffst du drinnen ${ir.in} W, draußen ${ir.out} W – das sind ${ir.pct} %. Eingestellt sind ${inPct} %.`);
      if (Math.abs(ir.pct - inPct) >= 2 && ir.pct >= 80 && ir.pct <= 100) { const bt = H("button", "btn", `Rolle auf ${ir.pct} % stellen`); bt.id = "inPctFit"; bt.onclick = () => { $("inPct").value = ir.pct; $("inPct").dispatchEvent(new Event("change")); renderAna(); }; box.append(bt); } }
    // --- Leistungskurve ---
    if (hasPc) {
      box.append(H("h4", "", "Leistungskurve"));
      const all = c.dur.map((d, i) => Math.max(c.recent.best[i], c.before.best[i])), two = c.recent.n > 0 && c.before.n > 0;
      const key = [[0, "5 s"], [8, "2 min"], [14, "20 min"]], tiles = H("div", "tiles");
      for (const [i, l] of key) { const t = H("div", "tile"), dlt = two ? c.recent.best[i] - c.before.best[i] : null; t.append(H("b", "", String(all[i])), H("span", "", "Watt · " + l), H("small", dlt == null ? "" : dlt > 0 ? "ok" : dlt < 0 ? "warn" : "", dlt == null ? "Bestwert" : sgn(dlt) + " W zu davor")); tiles.append(t); }
      box.append(tiles);
      // Watt-Achse logarithmisch: Sprint und Stundenleistung liegen weit auseinander, so bleiben beide Enden lesbar
      const ST = [50, 100, 200, 400, 800, 1600, 3200], low = Math.min(...all.filter((v) => v > 0)), min = ST.filter((v) => v <= low).pop() || 50, max = ST.find((v) => v >= Math.max(...all)) || 3200;
      const series = two ? [{ name: "Letzte 4 Wochen", c: "s1", v: c.recent.best, end: "4 Wo. " + c.recent.best[c.dur.length - 1] }, { name: "Davor", c: "s2", v: c.before.best, end: "davor " + c.before.best[c.dur.length - 1] }]
        : [{ name: "Bestwerte", c: "s1", v: all, end: all[c.dur.length - 1] + " W" }];
      box.append(lineChart({ n: c.dur.length, min, max, log: true, grid: ST.filter((v) => v >= min && v <= max), ticks: [[0, "5 s"], [4, "30 s"], [8, "2 min"], [12, "10 min"], [17, "1 h"]], series, hide: 0, right: 74,
        aria: `Leistungskurve: beste Durchschnittsleistung je Dauer von 5 Sekunden bis 1 Stunde. 2 Minuten: ${all[8]} Watt.`, idle: "Tippe auf die Kurve, um eine Dauer zu sehen.",
        tip: (i) => [durT(c.dur[i]), two ? `Letzte 4 Wochen ${c.recent.best[i] || "–"} W · davor ${c.before.best[i] || "–"} W` : `${all[i]} W`] }));
      box.append(H("p", "hint", `Beste Durchschnittsleistung je Dauer aus ${c.recent.n + c.before.n} Fahrten mit Powermeter (120 Tage)` + (two ? `, davon ${c.recent.n} in den letzten vier Wochen.` : ".") + " Die Watt-Achse ist gestaucht (jede Linie das Doppelte der vorigen)."));
      if (two) { const d = c.recent.best[8] - c.before.best[8]; notes.push(d > 0 ? `Deine 2-Minuten-Leistung liegt bei ${c.recent.best[8]} W – ${d} W mehr als in der Zeit davor. Der Plan wirkt.` : d < 0 ? `Deine 2-Minuten-Leistung der letzten vier Wochen (${c.recent.best[8]} W) liegt ${-d} W unter dem Wert davor – ein voller 2-Minuten-Versuch fehlt vermutlich noch.` : `Deine 2-Minuten-Leistung steht unverändert bei ${c.recent.best[8]} W.`); }
      else notes.push(`Deine beste 2-Minuten-Leistung: ${all[8]} W.`);
    }
    if (hasActs) {
      // --- Wochenbelastung ---
      box.append(H("h4", "", "Belastung je Woche"));
      const wl = weekLoads(8), mx = Math.max(1, ...wl.map((o) => o.load)), hm = (t) => Math.floor(t / 3600) + ":" + String(Math.floor(t % 3600 / 60)).padStart(2, "0");
      for (const o of wl) { const row = H("div", "srow"), top = H("div", "top"), bar = H("div", "sbar"), f = H("i");
        top.append(H("span", "lbl", o.label), H("span", "val", o.n ? `${r(o.load)} Punkte · ${hm(o.sec)} h` : "keine Fahrt")); f.style.width = (o.load / mx * 100).toFixed(1) + "%"; bar.append(f); row.append(top, bar); box.append(row); }
      box.append(H("p", "hint", "Punkte: Stunden × (Leistung ÷ FTP)² × 100 – eine Stunde an der Schwelle sind 100 Punkte."));
      const base = (wl[2].load + wl[3].load + wl[4].load) / 3;
      if (wl[1].load > 0 && base > 0) { const pc = r((wl[1].load / base - 1) * 100); notes.push(`Letzte Woche: ${r(wl[1].load)} Punkte, ${pc >= 0 ? pc + " % mehr" : -pc + " % weniger"} als im Schnitt der drei Wochen davor.` + (pc > 30 ? " Das ist ein großer Sprung – plane Erholung ein." : "")); }
      // --- Frische-Vorschau ---
      box.append(H("h4", "", "Frische in den nächsten 14 Tagen"));
      const fc = forecast(14), vals = fc.map((p) => p.tsb), best = fc.reduce((a, b) => (b.tsb > a.tsb ? b : a)), bi = fc.indexOf(best);
      const lo = Math.min(-10, Math.floor(Math.min(...vals) / 10) * 10), hi = Math.max(10, Math.ceil(Math.max(...vals) / 10) * 10), dl = (d, o) => day(d).toLocaleDateString("de-DE", o);
      box.append(lineChart({ n: 14, min: lo, max: hi, grid: [lo, 0, hi], ticks: [0, 4, 8, 12].map((i) => [i, dl(fc[i].d, { day: "numeric", month: "numeric" })]), series: [{ name: "Frische", c: "s1", v: vals, end: "Frische " + sgn(vals[13]) }], h: 150,
        mark: bi < 12 ? { i: bi, v: best.tsb, t: sgn(best.tsb) } : null, aria: `Vorschau der Frische für 14 Tage. Höchstwert ${sgn(best.tsb)} am ${dl(best.d, { weekday: "long", day: "numeric", month: "long" })}.`, idle: "Tippe auf die Kurve, um einen Tag zu sehen.",
        tip: (i) => [dl(fc[i].d, { weekday: "short", day: "numeric", month: "long" }), `Frische ${sgn(fc[i].tsb)} (${tsbWord(fc[i].tsb)})` + (fc[i].l ? ` · geplant: ${r(fc[i].l)} Punkte` : " · kein Training geplant")] }));
      box.append(H("p", "hint", "Vorschau unter der Annahme, dass du den Plan wie vorgesehen fährst. Über 0 bist du erholt, ab etwa +5 frisch genug für einen KOM-Versuch."));
      const fresh = fc.find((p) => p.tsb >= 5);
      notes.push(fresh ? `Nächster frischer Tag für einen KOM-Versuch: ${dl(fresh.d, { weekday: "long", day: "numeric", month: "numeric" })} (Frische ${sgn(fresh.tsb)}).` : `In den nächsten 14 Tagen wirst du nach Plan nicht richtig frisch (Höchstwert ${sgn(best.tsb)} am ${dl(best.d, { weekday: "short", day: "numeric", month: "numeric" })}) – für einen wichtigen Versuch zwei leichte Tage davor einplanen.`);
    }
    for (const t of notes) ins.append(H("li", "", t));
    if (!notes.length) ins.remove();
  }
  function renderForm() {
    const box = $("formBox"); box.textContent = "";
    const conn = !!(window.__strava && window.__strava.connected());
    if (acts.list.length < 3) { box.append(H("p", "hint", conn ? (acts.at ? "Noch zu wenige Fahrten in Strava für eine Formkurve (mindestens drei in den letzten sechs Monaten)." : "Fahrten werden aus Strava geladen …") : "Verbinde Strava im Menü – dann erscheint hier, wie sich deine Fitness entwickelt.")); return; }
    const all = form(), ser = all.slice(-57), cur = ser[ser.length - 1], tsb = cur.ctl - cur.atl, r = Math.round;
    // Kennzahlen
    const tiles = H("div", "tiles");
    for (const [v, l, sub] of [[r(cur.ctl), "Fitness", "6 Wochen"], [r(cur.atl), "Ermüdung", "7 Tage"], [(tsb > 0 ? "+" : tsb < 0 ? "−" : "") + Math.abs(r(tsb)), "Frische", tsbWord(tsb)]]) {
      const t = H("div", "tile"); t.append(H("b", "", String(v)), H("span", "", l), H("small", "", sub)); tiles.append(t); }
    box.append(tiles);
    // Verlauf der letzten acht Wochen: zwei Linien auf einer Achse (beide in Belastungspunkten je Tag)
    const W = 340, Hh = 170, L = 26, R = 86, T = 10, B = 22, max = Math.max(20, Math.ceil(Math.max(...ser.map((p) => Math.max(p.ctl, p.atl))) / 20) * 20);
    const x = (i) => L + i * (W - L - R) / (ser.length - 1), y = (v) => T + (1 - v / max) * (Hh - T - B);
    const wrap = H("div", "chart"), svg = SVG("svg", { viewBox: `0 0 ${W} ${Hh}`, role: "img", "aria-label": `Verlauf von Fitness und Ermüdung über acht Wochen. Heute: Fitness ${r(cur.ctl)}, Ermüdung ${r(cur.atl)}.` });
    for (let g = 0; g <= max; g += max / 2) { svg.append(SVG("line", { x1: L, x2: W - R, y1: y(g), y2: y(g), class: "grid" }), SVG("text", { x: L - 5, y: y(g) + 3.5, class: "ax", "text-anchor": "end" }, String(g))); }
    for (let i = 0; i < ser.length; i += 14) { const d = day(ser[i].d); svg.append(SVG("text", { x: x(i), y: Hh - 6, class: "ax", "text-anchor": i === 0 ? "start" : "middle" }, i === ser.length - 1 ? "heute" : `${d.getDate()}.${d.getMonth() + 1}.`)); }
    const path = (k) => ser.map((p, i) => (i ? "L" : "M") + x(i).toFixed(1) + " " + y(p[k]).toFixed(1)).join("");
    svg.append(SVG("path", { d: path("atl"), class: "ln s2" }), SVG("path", { d: path("ctl"), class: "ln s1" }));
    // Endpunkte mit Namen und Wert; liegen sie zu dicht, rücken die Beschriftungen auseinander
    const ex = x(ser.length - 1); let y1 = y(cur.ctl), y2 = y(cur.atl);
    if (Math.abs(y1 - y2) < 13) { const m = (y1 + y2) / 2, up = y1 <= y2; y1 = m + (up ? -6.5 : 6.5); y2 = m + (up ? 6.5 : -6.5); }
    svg.append(SVG("circle", { cx: ex, cy: y(cur.atl), r: 4, class: "dot s2" }), SVG("circle", { cx: ex, cy: y(cur.ctl), r: 4, class: "dot s1" }),
      SVG("text", { x: ex + 9, y: y1 + 4, class: "end" }, `Fitness ${r(cur.ctl)}`), SVG("text", { x: ex + 9, y: y2 + 4, class: "end" }, `Ermüdung ${r(cur.atl)}`));
    const hair = SVG("line", { y1: T, y2: Hh - B, class: "hair", visibility: "hidden" }), d1 = SVG("circle", { r: 4, class: "dot s1", visibility: "hidden" }), d2 = SVG("circle", { r: 4, class: "dot s2", visibility: "hidden" });
    svg.append(hair, d2, d1);
    const tip = H("div", "tip"), idle = () => { tip.textContent = ""; tip.append(H("span", "", "Tippe auf die Kurve, um einen Tag zu sehen.")); }; idle();
    const leg = H("div", "legend"); for (const [c, n] of [["s1", "Fitness"], ["s2", "Ermüdung"]]) { const it = H("span"); it.append(H("i", c), document.createTextNode(n)); leg.append(it); }
    // Fingerzeig: Linie rastet auf den nächsten Tag, Werte stehen darüber
    const at = (e) => { const b = svg.getBoundingClientRect(), px = (e.clientX - b.left) / b.width * W, i = Math.max(0, Math.min(ser.length - 1, Math.round((px - L) / (W - L - R) * (ser.length - 1)))), p = ser[i];
      for (const el of [hair, d1, d2]) el.setAttribute("visibility", "visible");
      hair.setAttribute("x1", x(i)); hair.setAttribute("x2", x(i)); d1.setAttribute("cx", x(i)); d1.setAttribute("cy", y(p.ctl)); d2.setAttribute("cx", x(i)); d2.setAttribute("cy", y(p.atl));
      tip.textContent = ""; tip.append(H("b", "", day(p.d).toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "long" })), H("span", "", `Fitness ${r(p.ctl)} · Ermüdung ${r(p.atl)} · Frische ${String(r(p.ctl - p.atl)).replace("-", "−")}` + (p.l ? ` · Fahrt: ${r(p.l)} Punkte` : "")));
    };
    const off = () => { for (const el of [hair, d1, d2]) el.setAttribute("visibility", "hidden"); idle(); };
    svg.addEventListener("pointerdown", at); svg.addEventListener("pointermove", (e) => { if (e.pointerType === "mouse" || e.buttons || e.pressure > 0) at(e); }); svg.addEventListener("pointerleave", off); svg.addEventListener("pointercancel", off);
    wrap.append(leg, tip, svg); box.append(wrap);
    // Dieselben Zahlen als Tabelle (Wochenwerte)
    const det = H("details", "tbl"), tb = H("table"); det.append(H("summary", "", "Als Tabelle"));
    const hr = H("tr"); for (const h of ["Woche ab", "Stunden", "Belastung", "Fitness", "Ermüdung"]) hr.append(H("th", "", h)); tb.append(hr);
    const mon0 = day(today()); mon0.setDate(mon0.getDate() - ((mon0.getDay() + 6) % 7));
    for (let k = 7; k >= 0; k--) { const a = new Date(mon0); a.setDate(a.getDate() - 7 * k); const from = iso(a), to = plus(from, 6), days = all.filter((p) => p.d >= from && p.d <= to), lastD = days[days.length - 1];
      const sec = acts.list.filter((q) => q[1] >= from && q[1] <= to).reduce((z, q) => z + q[2], 0), tr = H("tr");
      for (const c of [`${a.getDate()}.${a.getMonth() + 1}.`, (sec / 3600).toFixed(1).replace(".", ","), r(days.reduce((z, p) => z + p.l, 0)), lastD ? r(lastD.ctl) : "–", lastD ? r(lastD.atl) : "–"]) tr.append(H("td", "", String(c)));
      tb.append(tr); }
    det.append(tb); box.append(det);
    const est = acts.list.filter((a) => !a[4]).length;
    box.append(H("p", "hint", `Belastung je Fahrt aus Dauer und Leistung, bezogen auf FTP ${ftpOut()} W. Fitness steigt langsam mit dem Training, Ermüdung schnell; Frische ist der Abstand. ` + (est ? `${est} von ${acts.list.length} Fahrten haben keinen Powermeter-Wert und sind geschätzt.` : "")));
  }
  // Vorschläge: nichts ändert sich von selbst – die App schlägt vor, du entscheidest
  const isHard = (w) => eff(w).steps.some((x) => (!x.free && !x.abs && x.b >= 0.88) || x.test);
  function advice(td) {
    if (!tp.length) return null;
    const missed = tp.filter((w) => !w.done && !w.opt && w.date < td).sort((a, b) => a.date.localeCompare(b.date));
    if (missed.length >= 2) { const n = Math.ceil((day(td) - day(missed[0].date)) / (7 * DAYMS));
      return { key: "shift" + missed[0].date, text: `${missed.length} Einheiten sind offen geblieben. Der Plan kann dort weitermachen, wo du stehen geblieben bist.`, btn: n === 1 ? "Plan um eine Woche schieben" : `Plan um ${n} Wochen schieben`,
        act: () => { for (const w of tp) if (!w.done) w.date = plus(w.date, 7 * n); save(); openWk = null; msg(`Alle offenen Einheiten um ${n === 1 ? "eine Woche" : n + " Wochen"} verschoben.`, "ok"); } }; }
    if (missed.length === 1) { const w = missed[0];
      return { key: "skip" + w.id, text: `„${w.name}“ vom ${day(w.date).toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "numeric" })} ist offen. Du kannst sie nachholen – oder auslassen, wenn die Woche voll ist.`, btn: "Auslassen",
        act: () => { w.done = td; w.skip = true; save(); msg(`„${w.name}“ ausgelassen.`, "ok"); } }; }
    const nxt = tp.filter((w) => !w.done && w.date >= td && isHard(w) && !w.ease && !w.steps.some((x) => x.test)).sort((a, b) => a.date.localeCompare(b.date))[0];
    if (!nxt || (day(nxt.date) - day(td)) / DAYMS > 4) return null;
    const ease = (why) => ({ key: "ease" + nxt.id, text: `${why} „${nxt.name}“ am ${day(nxt.date).toLocaleDateString("de-DE", { weekday: "long" })} lieber etwas leichter fahren.`, btn: "10 % leichter machen",
      act: () => { nxt.ease = 0.9; save(); msg(`„${nxt.name}“ ist jetzt 10 % leichter.`, "ok"); } });
    if (acts.list.length >= 3) { const f = form(), c = f[f.length - 1], tsb = c.ctl - c.atl; if (tsb < -25) return ease(`Du bist deutlich ermüdet (Frische −${Math.abs(Math.round(tsb))}).`); }
    const last = tp.filter((w) => w.done && !w.skip && w.result && w.result.target && isHard(w) && (day(td) - day(w.done)) / DAYMS <= 7).sort((a, b) => b.done.localeCompare(a.done))[0];
    if (last && last.result.avg < 0.92 * last.result.target) return ease(`Bei „${last.name}“ lagst du ${Math.round((1 - last.result.avg / last.result.target) * 100)} % unter dem Ziel.`);
    return null;
  }
  // ---------- Heute: Form, anstehende Einheit, Wetter und die Empfehlung drinnen oder draußen ----------
  let dayFc = kp.store.get("kp_dayfc", null), dayBusy = false;
  const hmT = (ms) => { const d = new Date(ms); return d.getHours() + ":" + String(d.getMinutes()).padStart(2, "0"); };
  async function loadDayFc(force) {
    const w = kp.store.get("kp_wx", null), sg = kp.segs()[0], lat = w && w.lat != null ? w.lat : sg ? sg.lat[0] : null, lon = w && w.lon != null ? w.lon : sg ? sg.lon[0] : null;
    if (lat == null || dayBusy) return;
    if (!force && dayFc && dayFc.day === today() && Date.now() - dayFc.t < 2 * 3600000) return;      // höchstens alle zwei Stunden
    dayBusy = true;
    try {
      const j = await (await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(2)}&longitude=${lon.toFixed(2)}&hourly=temperature_2m,precipitation_probability,wind_speed_10m&daily=sunrise,sunset&wind_speed_unit=ms&forecast_days=2&timezone=auto`)).json();
      const h = j.hourly, td = today(), ms = (t) => new Date(t).getTime();
      dayFc = { t: Date.now(), day: td, h: h.time.map((t, i) => [ms(t), h.temperature_2m[i], h.precipitation_probability ? h.precipitation_probability[i] || 0 : 0, h.wind_speed_10m[i]]).filter((x) => x[0] < ms(td + "T23:59")),
        rise: j.daily && j.daily.sunrise ? ms(j.daily.sunrise[0]) : ms(td + "T08:00"), set: j.daily && j.daily.sunset ? ms(j.daily.sunset[0]) : ms(td + "T17:00") };
      kp.store.set("kp_dayfc", dayFc); renderDay(td);
    } catch (e) { /* kein Netz: die Übersicht bleibt ohne Wetter */ }
    dayBusy = false;
  }
  // Empfehlung: bestes Zeitfenster bei Tageslicht für die Dauer der Einheit; Regen, Kälte, Sturm und Dunkelheit sprechen für die Rolle
  function inOut(w, fc, now) {
    if (!fc || fc.day !== today() || !fc.h.length) return null;
    const dur = w ? total(eff(w, false)) : 5400, hard = w ? isHard(w) : false, t0 = Math.max(now, fc.rise), opts = [];
    const starts = [t0].concat(fc.h.map((x) => x[0]).filter((t) => t > t0));
    for (const st of starts) {
      if (st + dur * 1000 > fc.set) break;
      const hs = fc.h.filter((x) => x[0] + 3600000 > st && x[0] < st + dur * 1000); if (!hs.length) continue;
      const rain = Math.max(...hs.map((x) => x[2])), tc = Math.min(...hs.map((x) => x[1])), ws = Math.max(...hs.map((x) => x[3]));
      const bad = (rain >= 60 ? 3 : rain >= 35 ? 1.5 : 0) + (tc < 1 ? 3 : tc < 5 ? 1 : 0) + (ws >= 11 ? 3 : ws >= 8 ? 1 : 0);
      opts.push({ st, rain, tc, ws, bad });
    }
    const r = Math.round, wx = (o) => `${r(o.tc)} °C, Regen ${r(o.rain)} %, Wind ${r(o.ws)} m/s`;
    if (!opts.length) return { where: "in", head: "Heute drinnen", text: now > fc.set ? `Es ist schon dunkel (Sonnenuntergang ${hmT(fc.set)}).` : `Für ${hrs(dur)} reicht das Tageslicht nicht mehr – Sonnenuntergang ${hmT(fc.set)}.` };
    const best = opts.reduce((a, b) => (b.bad < a.bad - 0.01 || (Math.abs(b.bad - a.bad) < 0.01 && b.tc > a.tc + 1) ? b : a)), why = [];
    if (best.rain >= 35) why.push(`Regen ${r(best.rain)} %`); if (best.tc < 1) why.push(`Glättegefahr bei ${r(best.tc)} °C`); else if (best.tc < 5) why.push(`nur ${r(best.tc)} °C`); if (best.ws >= 8) why.push(`Wind ${r(best.ws)} m/s`);
    const score = best.bad + (hard ? 0.5 : 0) - (dur >= 7200 ? 0.5 : 0), when = best.st <= now + 600000 ? "Jetzt" : `Ab ${hmT(best.st)} Uhr`;
    if (score >= 3) return { where: "in", head: "Heute drinnen", text: `Selbst im besten Fenster (${when.toLowerCase()}): ${why.join(", ")}.` };
    if (score >= 1.5) return { where: "in", head: "Eher drinnen", text: `${why.join(", ") || "Mäßige Bedingungen"}${hard ? " – und Intervalle lassen sich auf der Rolle genauer treffen" : ""}. Draußen ginge es am ehesten ${when.toLowerCase()}.` };
    return { where: "out", head: "Heute draußen", text: `${when}: ${wx(best)}. Hell bis ${hmT(fc.set)}.` + (hard && best.bad > 0 ? " Für die Intervalle eine ruhige Strecke suchen." : "") };
  }
  function renderDay(td) {
    const box = $("dayBox"); if (!box) return; box.textContent = "";
    const r = Math.round, has = acts.list.length >= 3, f = has ? form() : null, cur = f ? f[f.length - 1] : null, tsb = cur ? cur.ctl - cur.atl : null;
    const open = tp.concat(plan).filter((w) => !w.done && w.date && w.date >= td).sort((x, y) => x.date.localeCompare(y.date)), w = open[0] && open[0].date === td ? open[0] : null, nxt = w ? null : open[0];
    const doneToday = tp.concat(plan).find((x) => x.done === td && !x.skip);
    box.append(H("div", "dHead", new Date().toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" })));
    // Kennzahlen
    const mon = day(td); mon.setDate(mon.getDate() - ((mon.getDay() + 6) % 7)); const m0 = iso(mon); let wkSec = 0, wkLoad = 0;
    for (const a of acts.list) if (a[1] >= m0 && a[1] <= td) { wkSec += a[2]; wkLoad += load(a); }
    const tiles = H("div", "tiles");
    for (const [v, l, sub] of [[tsb == null ? "–" : (tsb > 0 ? "+" : tsb < 0 ? "−" : "") + Math.abs(r(tsb)), "Frische", tsb == null ? "noch offen" : tsbWord(tsb)], [cur ? r(cur.ctl) : "–", "Fitness", cur ? "Ermüdung " + r(cur.atl) : "noch offen"], [hrs(wkSec), "diese Woche", r(wkLoad) + " Punkte"]]) {
      const t = H("div", "tile"); t.append(H("b", "", String(v)), H("span", "", l), H("small", "", sub)); tiles.append(t); }
    box.append(tiles);
    const line = (lbl, head, text, cls) => { const d = H("div", "dRow" + (cls ? " " + cls : "")); d.append(H("small", "", lbl), H("b", "", head)); if (text) d.append(H("p", "", text)); box.append(d); return d; };
    // Form in einem Satz
    if (tsb != null) line("Form", tsb < -25 ? "Sehr müde" : tsb < -10 ? "Im Aufbau" : tsb <= 5 ? "Ausgeglichen" : "Frisch",
      tsb < -25 ? "Heute locker fahren oder frei machen – harte Einheiten bringen so wenig." : tsb < -10 ? "Du trägst Ermüdung aus den letzten Tagen. Training nach Plan geht, ein KOM-Versuch eher nicht." : tsb <= 5 ? "Gut für Training nach Plan." : "Gute Beine für harte Intervalle oder einen KOM-Versuch.");
    else line("Form", "Noch unbekannt", "Sobald mindestens drei Fahrten aus Strava geladen sind, steht hier deine Frische.");
    // Training
    if (w) { const e = eff(w), peak = Math.max(...e.steps.filter((x) => !x.free).map((x) => (x.abs ? x.b : x.b * ftp())), 0);
      line("Training heute", w.name, `${hrs(total(e))}${peak ? ` · bis ${r(peak)} W` : ""}${isHard(w) ? " · harte Einheit" : " · lockere Einheit"}${w.ease ? " · 10 % leichter" : ""}`); }
    else if (doneToday) line("Training heute", "Erledigt", `„${doneToday.name}“ ist gefahren.` + (nxt ? ` Als Nächstes: „${nxt.name}“ am ${day(nxt.date).toLocaleDateString("de-DE", { weekday: "long" })}.` : ""));
    else line("Training heute", tp.length || plan.some((x) => x.date) ? "Ruhetag" : "Nichts geplant", nxt ? `Als Nächstes: „${nxt.name}“ ${Math.round((day(nxt.date) - day(td)) / DAYMS) === 1 ? "morgen" : "am " + day(nxt.date).toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "numeric" })}.` : "Lade unten einen Plan, dann steht hier jeden Tag deine Einheit.");
    // Drinnen oder draußen
    const io = inOut(w, dayFc, Date.now());
    if (io) { const d = line(w ? "Drinnen oder draußen" : "Falls du heute fährst", io.head, io.text, "io " + io.where);
      if ((io.where === "in") !== kp.indoor()) { const b = H("button", "go", io.where === "in" ? "Auf Rolle umstellen" : "Auf draußen umstellen"); b.id = "dayIo";
        b.onclick = () => { kp.setIndoor(io.where === "in"); $("indoor").checked = kp.indoor(); openWk = null; renderList(); }; d.append(b); }
      else d.append(H("p", "set", kp.indoor() ? "Die App steht schon auf Rolle." : "Die App steht schon auf draußen.")); }
    else line("Drinnen oder draußen", "Wetter fehlt noch", kp.store.get("kp_wx", null) || kp.segs().length ? "Die Vorhersage wird geladen …" : "Öffne die App einmal mit Standort, dann kommt hier die Empfehlung.");
    // KOM-Tipp an frischen Tagen mit Wetter für draußen
    const can = tsb != null && tsb > 5 && (!io || io.where === "out") ? kp.komCan().filter((x) => !(x.seg.pr > 0 && x.seg.pr <= x.seg.kom))[0] : null;
    if (can) line("KOM-Tipp", can.seg.name, `Machbar mit ${can.b.pct} % deiner Leistung – und du bist frisch.`);
    loadDayFc();
  }
  function renderAdvice(td) {
    const box = $("planAdvice"), a = advice(td); box.textContent = "";
    if (!a || kp.store.get("kp_adv", "") === a.key + td) { box.style.display = "none"; return; }
    box.style.display = "";
    const row = H("div", "row"), yes = H("button", "go", a.btn), no = H("button", "later", "Nicht jetzt");
    yes.onclick = () => { a.act(); renderList(); }; no.onclick = () => { kp.store.set("kp_adv", a.key + td); renderList(); };
    row.append(yes, no); box.append(H("b", "", "Vorschlag"), H("p", "", a.text), row);
  }
  const hrs = (sec) => Math.floor(sec / 3600) + ":" + String(Math.round(sec % 3600 / 60)).padStart(2, "0") + " h";
  let openWk = null;
  function renderList() {
    const td = today();
    renderDay(td); renderAdvice(td); renderStats(); renderForm(); renderAna(); renderReports(); renderMonth(); renderVr();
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
      const curWk = Math.floor((day(td) - mon) / (7 * 86400000)) + 1, nWk = Math.max(...tp.map((w) => w.wk)), done = tp.filter((w) => w.done && !w.skip).length;
      $("planInfo").textContent = (curWk < 1 ? `Startet am ${mon.toLocaleDateString("de-DE", { day: "numeric", month: "long" })}` : curWk > nWk ? "Plan abgeschlossen" : `Woche ${curWk} von ${nWk} · ${PHASES[Math.floor((curWk - 1) / 4)]}`)
        + ` · ${done} von ${tp.length} Einheiten erledigt · berechnet mit FTP ${ftpOut()} W` + (p2 ? ` und 2-Minuten-Leistung ${p2} W` : "") + (kp.indoor() ? `, auf der Rolle ${ftp()} W (${inPct} %)` : "");
      const show = openWk || Math.min(nWk, Math.max(1, curWk));
      for (let k = 1; k <= nWk; k++) {
        const ws = tp.filter((w) => w.wk === k); if (!ws.length) continue;
        const a = new Date(mon); a.setDate(a.getDate() + (k - 1) * 7); const b = new Date(a); b.setDate(b.getDate() + 6);
        const d = document.createElement("details"); d.className = "week" + (k === curWk ? " cur" : ""); d.open = k === show;
        const sum = document.createElement("summary");
        const t = document.createElement("b"); t.textContent = `Woche ${k}` + (k % 4 === 0 ? " · Erholung" : "");
        const m = document.createElement("span");
        m.textContent = `${a.getDate()}.${a.getMonth() + 1}.–${b.getDate()}.${b.getMonth() + 1}. · ${PHASES[Math.floor((k - 1) / 4)]} · ${hrs(ws.filter((w) => !w.opt).reduce((x, w) => x + total(eff(w)), 0))} · ${ws.filter((w) => w.done && !w.skip).length}/${ws.length} ✓`;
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
    if (kp.VR.on) kp.vrStop();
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
    let gTxt = "";
    if (w && completed && run.g && run.g.pts > 0) { const e = eff(w, !!run.alt), r = gSum(e, run.g), old = gBest[w.name]; gTxt = ` Spiel: ${r.pts.toLocaleString("de-DE")} Punkte, ${r.st} von ${r.max} Sternen` + (old ? (r.pts > old.pts ? ` – neuer Rekord (bisher ${old.pts.toLocaleString("de-DE")}).` : ` (Rekord ${old.pts.toLocaleString("de-DE")}).`) : ".");
      if (!old || r.pts > old.pts) { gBest[w.name] = { pts: r.pts, st: r.st, max: r.max }; kp.store.set("kp_game", gBest); } w.game = { pts: r.pts, st: r.st, max: r.max }; save(); }
    gHist = [];
    const roll = !!(run && run.alt), raw = completed && run.tn >= 600 ? 0.95 * run.ts / run.tn : 0, test = Math.round(roll ? raw / (inPct / 100) : raw);
    const t2 = completed && run.tn >= 100 && run.tn < 600 ? Math.round((run.ts / run.tn) / (roll ? inPct / 100 : 1)) : 0;
    run = null; kp.store.set("kp_run", null); T.at = 0; ergSet(null);
    render(); renderList();
    if (w && completed && window.__strava) setTimeout(() => window.__strava.sessionDone(), 1500);       // fertige Einheit geht von selbst zu Strava
    if (w && completed) msg(`„${w.name}“ erledigt.` + (w.result ? ` Ø ${w.result.avg} W bei Ziel ${w.result.target} W.` : "") + gTxt, "ok");
    const fb = $("ftpSet");
    if (test > 80 && test < 600) { msg(`FTP-Test geschafft: Ø ${Math.round(raw / 0.95)} W über 20 Minuten → neue FTP ${test} W` + (roll ? ` (auf der Rolle ${Math.round(raw)} W, umgerechnet mit ${inPct} %)` : "") + `, bisher ${ftpOut()} W.`, "ok");
      fb.style.display = ""; fb.textContent = `FTP auf ${test} W setzen`;
      fb.onclick = () => { $("ftp").value = test; $("ftp").dispatchEvent(new Event("change")); fb.style.display = "none"; msg(`FTP ist jetzt ${test} W. Alle Einheiten rechnen damit.`, "ok"); renderList(); }; }
    else fb.style.display = "none";
    if (t2 > 150 && t2 < 1200) { p2 = t2; kp.store.set("kp_p2", p2); renderList();
      msg(`2-Minuten-Test geschafft: Ø ${t2} W` + (roll ? " (auf draußen umgerechnet)" : "") + ` – das sind ${Math.round(t2 / ftpOut() * 100)} % deiner FTP. Die harten Intervalle richten sich jetzt danach.`, "ok"); }
  }
  function next() {
    const w = cur();
    run.i++; run.t = 0;
    if (run.i >= w.steps.length) { finish(true); return false; }
    announce(w.steps[run.i]);
    return true;
  }
  // ---------- Smart-Trainer (Bluetooth FTMS): Widerstand folgt der Ziel-Leistung ----------
  const T = { cp: null, name: "", sent: null, at: 0, on: false, own: true };
  // Abgleich mit dem Powermeter am Rad: Der Trainer regelt nach seiner eigenen Messung. Weicht die vom Powermeter ab,
  // wird die Vorgabe an den Trainer nachgeführt, bis am Powermeter die Ziel-Watt ankommen. Gerechnet wird in Trainingssekunden.
  const M = { k: Math.min(1.5, Math.max(0.7, +kp.store.get("kp_ergk", 1) || 1)), st: 0, a: 0, b: 0, n: 0, last: null };
  function ergMatch(tg, p, dt) {
    if (!T.on || T.own || tg == null) { M.a = M.b = M.n = 0; M.last = tg; return tg; }
    if (M.last == null || Math.abs(tg - M.last) > 15) { M.st = 6; M.a = M.b = M.n = 0; }     // nach einem Sprung erst einschwingen lassen
    M.last = tg;
    if (M.st > 0) M.st -= dt;
    else if (p != null && p > 0.5 * tg && p < 1.6 * tg) {                                       // nur wenn wirklich getreten wird
      M.a += p * dt; M.b += tg * dt; M.n += dt;
      if (M.n >= 5) { M.k = Math.min(1.5, Math.max(0.7, M.k * (1 + 0.5 * (M.b / M.a - 1)))); M.a = M.b = M.n = 0; kp.store.set("kp_ergk", Math.round(M.k * 1000) / 1000); }
    }
    return Math.round(tg * M.k);
  }
  const ctl = (bytes) => { if (!T.cp) return Promise.resolve(); return T.cp.writeValue(Uint8Array.from(bytes)).catch(() => {}); };
  // Steigung vorgeben (Simulationsmodus): pct in Prozent, null = zurück zur leichten Grundsteigung
  function slope(pct) {
    if (!T.on) return;
    const v = pct == null ? 100 : Math.round(Math.max(-10, Math.min(15, pct)) * 100), key = "s" + v, now = Date.now();
    if (key === T.sent || now - T.at < 900) return;
    T.sent = key; T.at = now; T.slope = v / 100;
    ctl([0x11, 0, 0, v & 255, (v >> 8) & 255, 40, 51]);
  }
  // KOM-Training aus einem Segment: Wiederholungen in der Dauer des Segments mit der nötigen Leistung, dazwischen lange Pausen
  function fromSegment(seg) {
    const need = kp.segInfo(seg, kp.rider(), kp.env()).need, Tm = Math.max(20, seg.kom), reps = Math.max(3, Math.min(8, Math.round(600 / Tm))), pct = Math.min(250, Math.round(need / ftpOut() * 100)), rest = Math.max(120, Math.round(Tm * 2.5 / 30) * 30);
    const steps = [rp(12, 45, 75), ...rpt(3, st(1, 105), st(1, 50)), st(3, 55)];
    for (let i = 0; i < reps; i++) { steps.push({ dur: Math.round(Tm), a: pct / 100, b: pct / 100, n: `${seg.name} – Versuch ${i + 1}` }); steps.push(st(rest / 60, 50)); }
    steps.pop(); steps.push(...CD());
    const w = { id: "k" + Date.now() + Math.random().toString(36).slice(2, 6), name: "KOM-Training: " + String(seg.name).slice(0, 28), date: null, seg: seg.id, why: `${reps} × ${durT(Math.round(Tm))} mit ${Math.round(need)} W – genau das verlangt der KOM. Auf der Rolle gilt dein Rollen-Prozent.`, steps };
    plan = plan.filter((x) => x.seg !== seg.id); add(w); return w;
  }
  // Auf der Rolle nachfahren: machbare Segmente und die letzten eigenen Strecken
  function renderVr() {
    const box = $("vrBox"), head = $("vrHead"); if (!box) return; const on = kp.indoor(); box.style.display = head.style.display = on ? "" : "none"; if (!on) return;
    box.textContent = "";
    const can = kp.komCan().slice(0, 4).map((x) => x.seg), rest = kp.segs().filter((x) => !can.includes(x)).slice(0, Math.max(0, 3 - can.length)), list = can.concat(rest), rides = kp.heat().filter((h) => Array.isArray(h)).slice(0, 3);
    const row = (name, sub, fn) => { const r = H("div", "vrRow"), n = H("span", "n"), b = H("button", "go", "Fahren"); n.append(H("b", "", name), H("small", "", sub)); b.onclick = () => fn(b); r.append(n, b); box.append(r); };
    for (const x of list) row(x.name, `Segment · ${kp.segBrief(x).len} · KOM ${kp.segBrief(x).kom} · Steigung am Trainer`, () => kp.vrStart(x));
    for (const h of rides) row(h[1], `Deine Fahrt · erste 5 km · gegen die Zielzeit`, async (b) => { b.disabled = true; b.textContent = "Lädt …"; const c = await kp.rideCourse(h, 5000).catch(() => null); b.disabled = false; b.textContent = "Fahren"; if (c) kp.vrStart(c); else msg("Diese Strecke lässt sich gerade nicht laden.", "bad"); });
    if (!list.length && !rides.length) box.append(H("p", "hint", "Sobald Segmente oder Fahrten aus Strava geladen sind, kannst du sie hier auf der Rolle nachfahren: Der Trainer stellt die Steigung ein, du fährst gegen die KOM-Zeit oder deinen besten Versuch."));
    else box.append(H("p", "hint", T.on ? "Der Trainer stellt die Steigung der Strecke ein. Schalten wie draußen." : "Ohne verbundenen Trainer bleibt der Widerstand gleich; Tempo und Zeit rechnet die App trotzdem mit der Steigung."));
  }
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
        T.own = kp.power() == null;
        if (!T.own) src = "Leistung von deinem Powermeter";
        else try { const ch = await (await g.getPrimaryService(0x1818)).getCharacteristic(0x2a63); await ch.startNotifications(); ch.addEventListener("characteristicvaluechanged", kp.onPower); }
        catch (e) { const ch = await fm.getCharacteristic(0x2ad2); await ch.startNotifications(); ch.addEventListener("characteristicvaluechanged", bikeData); }
        try { T.cp = await fm.getCharacteristic(0x2ad9); await T.cp.startNotifications(); await T.cp.writeValue(Uint8Array.from([0x00])); T.on = true; src += ", Widerstand wird im Training automatisch gestellt" + (T.own ? "" : " und an deinen Powermeter angeglichen"); }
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

  // ---------- Spiel zur Einheit: die Vorgaben der Einheit sind der Tunnel; Ablauf und Vorgaben bleiben unberührt ----------
  // Regelt der Trainer die Watt selbst, zählt die Trittfrequenz (sonst wäre es kein Spiel); ohne Trainer zählt die Leistung.
  let gameOn = kp.store.get("kp_gameon", true) !== false, gBest = kp.store.get("kp_game", {}), gHist = [];
  const G_BACK = 15, G_AHEAD = 45, elig = (x) => !x.free && x.dur >= 30;
  function gBand(mode, x, t) {
    const tg = watts(x, t); if (tg == null) return null;
    if (mode === "cad") { const r = tg / ftp(), b = r >= 1.06 ? [90, 105] : r < 0.6 ? [75, 95] : [85, 95]; return { lo: b[0], hi: b[1] }; }
    const tol = Math.max(12, 0.06 * tg); return { lo: tg - tol, hi: tg + tol };
  }
  const gStars = (g, i) => { const n = g.n[i] || 0; if (n < 15) return null; const f = (g.in[i] || 0) / n; return f >= 0.9 ? 3 : f >= 0.75 ? 2 : f >= 0.5 ? 1 : 0; };
  const gSum = (w, g) => ({ pts: Math.round(g.pts), st: w.steps.reduce((a, x, i) => a + (elig(x) ? gStars(g, i) || 0 : 0), 0), max: 3 * w.steps.filter(elig).length });
  const starTxt = (n) => "★".repeat(n) + "☆".repeat(3 - n);
  function gTick(w, x, dt) {
    const g = run.g || (run.g = { mode: T.on && kp.cadence() != null ? "cad" : "pow", pts: 0, streak: 0, out: 0, in: [], n: [] });
    const v = g.mode === "cad" ? kp.cadence() : kp.power(), b = gBand(g.mode, x, run.t);
    gHist.push(v == null ? null : v); if (gHist.length > G_BACK + 1) gHist.shift();
    g.ok = null;
    if (!b || v == null || run.t < Math.min(8, x.dur / 4)) return;                 // freie Abschnitte und das Einschwingen nach einem Wechsel zählen nicht
    g.ok = v >= b.lo && v <= b.hi; g.n[run.i] = (g.n[run.i] || 0) + dt;
    if (g.ok) { g.out = 0; g.in[run.i] = (g.in[run.i] || 0) + dt; g.streak += dt; g.pts += dt * (1 + Math.min(4, Math.floor(g.streak / 30))); }
    else { g.out += dt; if (g.out > 3) g.streak = 0; }                               // drei Sekunden Ausrutscher verzeiht die Serie
  }
  function gDraw(w, dt) {
    const g = run.g, box = $("wkTargetBox"); box.classList.toggle("game", gameOn);
    if (!gameOn || !g) return;
    const sum = gSum(w, g), x = w.steps[run.i], mult = 1 + Math.min(4, Math.floor(g.streak / 30)), cs = elig(x) ? gStars(g, run.i) : null, rec = gBest[w.name];
    $("wkGPts").textContent = sum.pts.toLocaleString("de-DE"); $("wkGMul").textContent = "×" + mult; $("wkGMul").className = mult > 1 ? "hot" : "";
    $("wkGStars").textContent = `${sum.st} von ${sum.max} ★` + (rec ? ` · Rekord ${rec.pts.toLocaleString("de-DE")}` : "");
    const b0 = gBand(g.mode, x, run.t);
    $("wkGHint").textContent = run.paused ? "Pausiert" : !b0 ? "Freier Abschnitt – keine Wertung" : (cs != null ? starTxt(cs) + " · " : "") + (run.t < Math.min(8, x.dur / 4) ? "Einschwingen …" : g.mode === "cad" ? `Tritt ${b0.lo}–${b0.hi} halten, die Watt regelt der Trainer` : g.ok === false ? (kp.power() < b0.lo ? "Mehr Druck – zurück in den Tunnel" : "Etwas rausnehmen – zurück in den Tunnel") : "Im Tunnel bleiben");
    // Fenster: 15 s zurück, 45 s voraus
    const before = w.steps.slice(0, run.i).reduce((a, q) => a + q.dur, 0), now = before + run.t, tot = total(w), at = (abs) => { let a = 0; for (let i = 0; i < w.steps.length; i++) { if (abs < a + w.steps[i].dur) return [w.steps[i], abs - a, i]; a += w.steps[i].dur; } return null; };
    const cols = []; let lo = Infinity, hi = -Infinity;
    for (let k = -G_BACK; k <= G_AHEAD; k++) { const q = now + k < 0 || now + k >= tot ? null : at(now + k), b = q ? gBand(g.mode, q[0], q[1]) : null; cols.push(b ? { k, b, c: zoneOf(q[0]).c, i: q[2] } : null); if (b) { lo = Math.min(lo, b.lo); hi = Math.max(hi, b.hi); } }
    for (const v of gHist) if (v != null) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    if (g.mode === "cad") { lo = Math.min(lo, 70); hi = Math.max(hi, 110); }
    if (!isFinite(lo)) { lo = 0; hi = 100; } const pad = Math.max(10, (hi - lo) * 0.25); lo = Math.max(0, lo - pad); hi += pad;
    const fly = $("wkFly"), G_W = fly.clientWidth || 300, G_H = fly.clientHeight || 110, G_X = G_W / (G_BACK + G_AHEAD);        // Zeichenfläche in echten Pixeln, damit nichts verzerrt
    fly.setAttribute("viewBox", `0 0 ${G_W} ${G_H}`); const nl = $("wkFlyNow"); nl.setAttribute("x1", G_BACK * G_X); nl.setAttribute("x2", G_BACK * G_X); nl.setAttribute("y1", 0); nl.setAttribute("y2", G_H);
    const X = (k) => ((k + G_BACK) * G_X).toFixed(1), Y = (v) => G_H - 10 - (Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo) * (G_H - 20), grp = $("wkFlyG"); grp.textContent = "";
    // Tunnel: je Abschnitt eine Fläche in der Farbe der Zone
    let seg = [];
    const flush = () => { if (seg.length > 1) grp.append(SVG("path", { d: "M" + seg.map((c) => `${X(c.k)},${Y(c.b.hi).toFixed(1)}`).join("L") + "L" + seg.slice().reverse().map((c) => `${X(c.k)},${Y(c.b.lo).toFixed(1)}`).join("L") + "Z", fill: seg[0].c, class: "tun" })); seg = []; };
    for (const c of cols) { if (!c || (seg.length && seg[0].i !== c.i)) { const lastC = seg[seg.length - 1]; flush(); if (c && lastC) seg.push(Object.assign({}, lastC, { c: c.c, i: c.i, b: c.b, k: lastC.k })); } if (c) seg.push(c); }
    flush();
    // Punkte voraus: alle fünf Sekunden einer in der Tunnelmitte
    for (const c of cols) if (c && c.k > 0 && Math.round(now + c.k) % 5 === 0) grp.append(SVG("circle", { cx: X(c.k), cy: Y((c.b.lo + c.b.hi) / 2).toFixed(1), r: 3, class: "coin" }));
    // eigene Spur
    const tr = gHist.map((v, j) => (v == null ? null : `${X(j - gHist.length + 1)},${Y(v).toFixed(1)}`)).filter(Boolean);
    if (tr.length > 1) grp.append(SVG("polyline", { points: tr.join(" "), class: "trail" }));
    const v = gHist[gHist.length - 1], dot = $("wkFlyDot"); dot.style.display = v == null ? "none" : ""; dot.setAttribute("class", g.ok === false ? "off" : "");
    if (v != null) dot.style.transform = `translate(${X(0)}px, ${Y(v).toFixed(1)}px)`;
    // gleichmäßiges Gleiten: das Bild steht eine Sekunde „zu weit rechts“ und rutscht in dieser Sekunde an seinen Platz
    if (dt > 0 && !run.paused) { grp.style.transition = "none"; grp.style.transform = `translateX(${Math.min(G_AHEAD, dt) * G_X}px)`; grp.getBoundingClientRect(); grp.style.transition = "transform 1s linear"; grp.style.transform = "translateX(0)"; }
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
      ergSet(ergMatch(tg, p, dt));
      if (tg != null && p != null) { run.sum += p; run.tsum += tg; run.n++; }
      if (s.test && p != null) { run.ts = (run.ts || 0) + p * dt; run.tn = (run.tn || 0) + dt; }
      gTick(w, s, dt); tick.dt = dt;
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
    $("wkStep").textContent = (run.paused ? "Pausiert · " : "") + `Abschnitt ${run.i + 1} von ${w.steps.length}` + (s.n ? " · " + s.n : render.zn && render.i === run.i ? " · " + render.zn : "");
    $("wkIst").textContent = p == null ? "–" : Math.round(p);
    $("wkLeft").textContent = mmss(s.dur - run.t);
    $("wkTotal").textContent = mmss(w.steps.slice(run.i).reduce((a, x) => a + x.dur, 0) - run.t);
    $("wkNext").textContent = nx ? `Danach: ${mmss(nx.dur)} · ${label(nx)}` : "Letzter Abschnitt";
    $("wkPause").textContent = run.paused ? "Weiter" : "Pause";
    // Vorschau: Verlauf der ganzen Einheit mit Marke, darunter die nächsten drei Abschnitte mit Zeit bis dahin, Dauer, Watt und Zone
    const key = run.id + "|" + run.i + "|" + w.steps.length + "|" + ftp(), T = total(w), before = w.steps.slice(0, run.i).reduce((a, x) => a + x.dur, 0);
    if (render.key !== key) {
      render.key = key;
      const pb = $("wkProf"); pb.textContent = ""; pb.append(...profile(w).childNodes);
      const up = $("wkUp"); up.textContent = "";
      w.steps.slice(run.i + 1, run.i + 4).forEach((x) => up.append(stepRow(x, "")));
      if (!up.childNodes.length) { const e = document.createElement("div"); e.className = "stp last"; e.textContent = "Letzter Abschnitt"; up.append(e); }
      $("wkStep").style.setProperty("--zc", zoneOf(s).c); render.zn = zoneOf(s).n;
    }
    $("wkPos").style.left = Math.min(100, (before + run.t) / T * 100) + "%";
    let wait = s.dur - run.t;
    $("wkUp").querySelectorAll(".stp:not(.last) b").forEach((b, k) => { b.textContent = "in " + mmss(wait); wait += w.steps[run.i + 1 + k].dur; });
    gDraw(w, tick.dt || 0); tick.dt = 0;
    const nd = $("wkNeedle");
    nd.style.display = tg == null || p == null ? "none" : "block";
    if (tg && p != null) nd.style.left = Math.max(0, Math.min(1, (p / tg - 0.8) / 0.4)) * 100 + "%";
  }

  // ---------- Bedienung ----------
  $("wkTargetBox").onclick = () => { gameOn = !gameOn; kp.store.set("kp_gameon", gameOn); render(); };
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
  document.addEventListener("kp:view", (e) => { if (e.detail === "train") { renderList(); render(); sync(); } });
  kp.hooks.push(tick);
  last = Date.now();
  if (run && !cur()) run = null;
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && $("train").classList.contains("on")) renderList(); });
  if (run) run.paused = true;       // nach Neuladen: pausiert fortsetzen
  renderList(); render();
  // Einmal am Tag öffnet die App mit der Tagesübersicht (nur wenn es Plan oder Fahrten gibt und nichts aufgezeichnet wird)
  if (kp.store.get("kp_dayseen", "") !== today() && (tp.length || acts.list.length >= 3) && !kp.rec().on) { kp.store.set("kp_dayseen", today()); const b = document.querySelector('#tabs button[data-v="train"]'); if (b) setTimeout(() => b.click(), 0); }
  kp.awake.push(() => !!run && !run.paused);
  window.__train = { game: () => ({ on: gameOn, g: run && run.g, best: gBest }), trainer: T, renderDay: () => renderDay(today()), inOut, loadDayFc, dayFc: () => dayFc, slope, fromSegment, renderVr, renderReports, renderMonth, monthData, indoorRatio, lineChart, stepList, eff, p2: () => p2, sync, match, form, advice: () => advice(today()), acts: () => acts, stats, easeBefore, tsb: tsbNow, forecast, weekLoads, renderAna, erg: () => T, ergMatch, ergK: () => M.k, parseText, parseZwo, add, start, tp: () => tp, plan: () => plan, run: () => run, watts };
})();
