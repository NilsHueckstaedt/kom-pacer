// KOM Pacer – Trainingsplan: Workouts importieren (ZWO-Datei oder Text) und mit Ziel-Leistung abfahren
(function () {
  const kp = window.__kp, $ = (id) => document.getElementById(id);
  let plan = kp.store.get("kp_plan", []);   // [{id, name, date:"YYYY-MM-DD"|null, done, steps:[{dur, a, b, ramp, free, abs}]}]
  const save = () => kp.store.set("kp_plan", plan);
  const ftp = () => +kp.cfg().ftp || 250;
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
  const ZONE = [[0.56, "#9aa5b1"], [0.76, "#3b82f6"], [0.91, "#2fb86a"], [1.06, "#f5c400"], [1.21, "#f08c00"], [9, "#e5484d"]];
  function profile(w) {
    const box = document.createElement("div"); box.className = "prof";
    const T = total(w), f = ftp();
    for (const s of w.steps) {
      const frac = s.free ? 0.5 : ((s.a + s.b) / 2) / (s.abs ? f : 1), bar = document.createElement("i");
      bar.style.flex = `${s.dur / T} 0 0`;
      bar.style.height = Math.min(100, Math.max(12, frac * 62)) + "%";
      bar.style.background = s.free ? "#c8d0d9" : ZONE.find((z) => frac < z[0])[1];
      box.append(bar);
    }
    return box;
  }
  function renderList() {
    const box = $("planList"), td = today();
    box.innerHTML = "";
    const order = plan.slice().sort((x, y) => (!!x.done - !!y.done) || (x.date || "9999").localeCompare(y.date || "9999"));
    if (!order.length) { const p = document.createElement("p"); p.className = "hint"; p.textContent = "Noch kein Training gespeichert. Füge unten dein erstes Workout hinzu."; box.append(p); }
    for (const w of order) {
      const card = document.createElement("div"); card.className = "wk card" + (w.date === td && !w.done ? " today" : "");
      const top = document.createElement("div"); top.className = "top";
      const n = document.createElement("div"); n.className = "n";
      const b = document.createElement("b"); b.textContent = w.name;
      const sm = document.createElement("small");
      const when = w.done ? "Erledigt ✓" : w.date === td ? "Heute" : w.date ? new Date(w.date + "T12:00").toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "numeric" }) : "Ohne Datum";
      sm.textContent = `${when} · ${Math.round(total(w) / 60)} min` + (w.result ? ` · Ø ${w.result.avg} W (Ziel ${w.result.target} W)` : "");
      n.append(b, sm);
      const go = document.createElement("button"); go.className = "go"; go.textContent = "Starten"; go.onclick = () => start(w.id);
      const del = document.createElement("button"); del.className = "del"; del.textContent = "×"; del.setAttribute("aria-label", "Training löschen");
      del.onclick = () => { plan = plan.filter((x) => x.id !== w.id); save(); renderList(); };
      top.append(n, go, del);
      card.append(top, profile(w));
      box.append(card);
    }
  }

  // ---------- Workout fahren ----------
  let run = kp.store.get("kp_run", null);   // {id, i, t, paused, sum, n, tsum}
  let last = 0;
  const cur = () => (run ? plan.find((w) => w.id === run.id) : null);
  function speak(t) {
    if (!kp.store.get("kp_voice", true) || !window.speechSynthesis) return;
    try { const u = new SpeechSynthesisUtterance(t); u.lang = "de-DE"; speechSynthesis.speak(u); } catch (e) {}
  }
  const announce = (s) => speak(s.free ? `${mmss(s.dur)} frei fahren` : `${Math.round(s.dur / 60) || 1} ${s.dur < 90 ? "Minute" : "Minuten"} mit ${watts(s, 0)} Watt`);
  function start(id) {
    const w = plan.find((x) => x.id === id);
    if (!w) return;
    run = { id, i: 0, t: 0, paused: false, sum: 0, n: 0, tsum: 0 };
    last = Date.now();
    const rec = kp.rec();
    if (!rec.on) kp.recToggle();
    kp.rec().title = w.name;
    announce(w.steps[0]);
    render();
  }
  function finish(completed) {
    const w = cur();
    if (w && completed) {
      w.done = today();
      if (run.n) w.result = { avg: Math.round(run.sum / run.n), target: Math.round(run.tsum / run.n) };
      save(); speak("Training geschafft");
    }
    run = null; kp.store.set("kp_run", null);
    render(); renderList();
    if (w && completed) msg(`„${w.name}“ erledigt.` + (w.result ? ` Ø ${w.result.avg} W bei Ziel ${w.result.target} W.` : ""), "ok");
  }
  function next() {
    const w = cur();
    run.i++; run.t = 0;
    if (run.i >= w.steps.length) { finish(true); return false; }
    announce(w.steps[run.i]);
    return true;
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
      if (tg != null && p != null) { run.sum += p; run.tsum += tg; run.n++; }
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
    $("wkStep").textContent = (run.paused ? "Pausiert · " : "") + `Abschnitt ${run.i + 1} von ${w.steps.length}`;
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
  $("wkPause").onclick = () => { run.paused = !run.paused; render(); };
  $("wkSkip").onclick = () => { if (next()) render(); };
  $("wkStop").onclick = () => finish(false);
  document.addEventListener("kp:view", (e) => { if (e.detail === "train") { renderList(); render(); } });
  kp.hooks.push(tick);
  last = Date.now();
  if (run && !cur()) run = null;
  if (run) run.paused = true;       // nach Neuladen: pausiert fortsetzen
  renderList(); render();
  kp.awake.push(() => !!run && !run.paused);
  window.__train = { parseText, parseZwo, add, start, plan: () => plan, run: () => run, watts };
})();
