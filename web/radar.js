// Radar-Rücklicht: warnt vor Fahrzeugen von hinten.
// Erwartet das verbreitete Bluetooth-Radarprofil (Garmin-Varia-kompatibel): Dienst 6a4e3200-…, Meldungen auf 6a4e3203-….
// Jede Meldung: 1 Kopf-Byte, danach je Fahrzeug 3 Bytes – Kennung, Abstand in m, Annäherung in km/h.
(function () {
  "use strict";
  const kp = window.__kp, $ = (id) => document.getElementById(id);
  if (!kp || !$("radarBar")) return;
  const SVC = "6a4e3200-667b-11e3-949a-0800200c9a66", CHR = "6a4e3203-667b-11e3-949a-0800200c9a66";
  const RANGE = 150, STALE = 2500, FAST = 60;      // Anzeige bis 150 m; ab 60 km/h Annäherung rot
  const cars = new Map();                           // Kennung → { d, v, at }
  let sound = kp.store.get("kp_radar_snd", true), connected = false, level = 0, timer = null, raw = "", ctx = null, demo = null;

  // ---------- Ton ----------
  function unlock() { try { ctx = ctx || new (window.AudioContext || window.webkitAudioContext)(); if (ctx.state === "suspended") ctx.resume(); } catch (e) {} }
  function beep(freqs, len) {
    if (!sound || !ctx) return;
    try {
      freqs.forEach((f, i) => { const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + i * (len + 0.05);
        o.frequency.value = f; o.type = "square"; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
        o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + len + 0.02); });
    } catch (e) {}
  }

  // ---------- Daten ----------
  function feed(dv) {
    const now = Date.now(), n = dv.byteLength;
    raw = Array.from({ length: Math.min(n, 16) }, (_, i) => dv.getUint8(i).toString(16).padStart(2, "0")).join(" ");
    if (n < 4) cars.clear();                                                    // leere Meldung: nichts mehr hinter dir
    for (let i = 1; i + 2 < n; i += 3) { const d = dv.getUint8(i + 1); if (d > 0 && d < 255) cars.set(dv.getUint8(i), { d, v: dv.getUint8(i + 2), at: now }); else cars.delete(dv.getUint8(i)); }
    render();
  }
  function render() {
    const now = Date.now(); for (const [id, c] of cars) if (now - c.at > STALE) cars.delete(id);
    const list = [...cars.values()].sort((a, b) => a.d - b.d), near = list[0], bar = $("radarBar");
    const lv = !near ? 0 : list.some((c) => c.v >= FAST) ? 2 : 1;
    bar.style.display = connected || demo ? "block" : "none";
    bar.className = lv === 2 ? "fast" : lv === 1 ? "car" : level && !lv ? "clear" : "";
    const dots = $("radarDots");
    while (dots.children.length > list.length) dots.lastChild.remove();
    while (dots.children.length < list.length) dots.append(document.createElement("i"));
    list.forEach((c, i) => { dots.children[i].style.top = Math.min(100, c.d / RANGE * 100) + "%"; });
    $("radarNear").textContent = near ? near.d + " m" : "";
    document.body.classList.toggle("radarOn", connected || !!demo);
    if (lv && !level) beep(lv === 2 ? [1320, 1320, 1320] : [880, 1175], 0.12);
    else if (lv === 2 && level === 1) beep([1320, 1320, 1320], 0.12);
    else if (!lv && level) beep([660], 0.18);
    level = lv;
    clearTimeout(timer); if (list.length) timer = setTimeout(render, STALE + 50);   // verstummt das Radar, verschwinden die Punkte von selbst
    status();
  }
  function status(text) {
    if (text) $("radarHint").dataset.s = text;
    const n = cars.size;
    $("radarHint").textContent = ($("radarHint").dataset.s || "") + (connected ? (n ? ` · ${n} Fahrzeug${n > 1 ? "e" : ""} hinter dir` : " · frei") + (raw ? ` · Daten: ${raw}` : " · noch keine Daten") : "");
  }

  // ---------- Verbindung ----------
  async function connect() {
    unlock();
    if (!navigator.bluetooth) return;
    try {
      const dev = await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: [SVC] });
      const attach = async () => {
        const ch = await (await (await dev.gatt.connect()).getPrimaryService(SVC)).getCharacteristic(CHR);
        await ch.startNotifications();
        ch.addEventListener("characteristicvaluechanged", (ev) => feed(ev.target.value));
        connected = true; status("Verbunden: " + (dev.name || "Radar")); render();
      };
      dev.addEventListener("gattserverdisconnected", async () => {
        connected = false; cars.clear(); status("Radar getrennt – verbinde neu …"); render(); beep([440, 330], 0.2);
        for (let i = 0; i < 40; i++) { try { await attach(); return; } catch (e) { await new Promise((r) => setTimeout(r, 3000)); } }
        status("Radar getrennt.");
      });
      try { await attach(); }
      catch (e) { status(`„${dev.name || "Gerät"}“ bietet den Radar-Dienst nicht über Bluetooth an (${e.message || e}).`); }
    } catch (e) { if (!e || e.name !== "NotFoundError") status("Verbindung nicht möglich: " + (e.message || e)); }
  }

  // Probe: ein Auto nähert sich von 140 m, damit man Anzeige und Ton kennt
  function test() {
    unlock(); if (demo) return;
    let d = 140;
    demo = setInterval(() => { d -= 6;
      if (d <= 4) { clearInterval(demo); demo = null; feed(new DataView(new Uint8Array([0]).buffer)); return; }
      feed(new DataView(new Uint8Array([0, 1, d, d < 70 ? 72 : 40]).buffer)); }, 400);
  }

  $("radarSnd").checked = sound;
  $("radarSnd").onchange = () => { sound = $("radarSnd").checked; kp.store.set("kp_radar_snd", sound); unlock(); if (sound) beep([880, 1175], 0.12); };
  $("radarTest").onclick = test;
  if (navigator.bluetooth) $("bleRadar").onclick = connect;
  else { $("bleRadar").disabled = true; $("bleRadar").style.opacity = 0.4; status("Radar koppeln geht nur in der iPhone-App (oder in Bluefy)."); }
  kp.awake.push(() => connected && cars.size > 0);
  window.__radar = { feed: (bytes) => feed(new DataView(Uint8Array.from(bytes).buffer)), cars: () => [...cars.values()], level: () => level, connected: () => connected };
})();
