// Brücke zur nativen iPhone-App (Capacitor). Im Browser tut diese Datei nichts.
// In der App ersetzt sie Standort, Bluetooth und Wachbleiben durch die nativen Dienste,
// damit die Aufzeichnung bei gesperrtem Bildschirm weiterläuft und Sensoren ohne Bluefy koppeln.
(function () {
  "use strict";
  const cap = window.Capacitor;
  if (!cap || !cap.isNativePlatform || !cap.isNativePlatform() || !cap.Plugins) return;
  const P = cap.Plugins, call = (plugin, method, opts) => cap.nativePromise(plugin, method, opts || {});
  const has = (name) => Object.prototype.hasOwnProperty.call(P, name) || !!P[name];
  const def = (obj, key, value) => { try { Object.defineProperty(obj, key, { value, configurable: true, writable: true }); } catch (e) { try { obj[key] = value; } catch (e2) {} } };
  // Ohne Netz startet die App aus der mitgelieferten Fassung (anderer Ursprung als die Netz-Fassung)
  const LIVE = "https://nilshueckstaedt.github.io/kom-pacer/web/", local = location.protocol === "capacitor:";
  window.__native = { gps: false, ble: false, awake: false, store: false, offline: local };
  document.documentElement.classList.add("native");

  // ---------- Daten: Einstellungen, Plan und Fahrt liegen zusätzlich im Gerätespeicher ----------
  // Netz-Fassung und mitgelieferte Fassung haben getrennte Browserspeicher. Der Gerätespeicher hält beide gleich:
  // beim Start gilt der neuere Stand, danach wird jede Änderung dorthin gespiegelt.
  if (has("Preferences")) {
    const SKIP = ["kp_err", "kp_sync_at", "kp_heat"], mine = (k) => /^kp_/.test(k) && !SKIP.includes(k);
    const snap = () => { const d = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (mine(k)) d[k] = localStorage.getItem(k); } return d; };
    let last = null, ready = false;
    const push = () => {
      if (!ready || window.__kpNoFlush) return;
      const j = JSON.stringify(snap()); if (j === last) return;
      last = j; const at = Date.now();
      try { localStorage.setItem("kp_sync_at", String(at)); } catch (e) {}
      call("Preferences", "set", { key: "kp_all", value: '{"at":' + at + ',"data":' + j + "}" }).catch(() => { last = null; });
    };
    call("Preferences", "get", { key: "kp_all" }).then((r) => {
      let o = null; try { o = r && r.value ? JSON.parse(r.value) : null; } catch (e) {}
      const at = +localStorage.getItem("kp_sync_at") || 0;
      if (o && o.data && o.at > at) {
        for (const k of Object.keys(snap())) localStorage.removeItem(k);
        for (const k of Object.keys(o.data)) if (mine(k) && typeof o.data[k] === "string") localStorage.setItem(k, o.data[k]);
        localStorage.setItem("kp_sync_at", String(o.at));
        if (!sessionStorage.getItem("kp_adopted")) { sessionStorage.setItem("kp_adopted", "1"); window.__kpNoFlush = true; location.reload(); return; }   // die App hat schon den alten Stand gelesen: einmal neu laden
      }
      if (o && o.at === (+localStorage.getItem("kp_sync_at") || 0)) last = JSON.stringify(snap());
      ready = true; window.__native.store = true; push();
    }).catch(() => { ready = true; });
    setInterval(push, 30000);
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") setTimeout(push, 0); });
    window.addEventListener("pagehide", () => setTimeout(push, 0));
    window.__native.push = push;
  }
  // Ohne Netz gestartet: einmal sagen, was fehlt; „App neu laden“ holt die aktuelle Fassung, sobald wieder Netz da ist
  if (local) document.addEventListener("DOMContentLoaded", () => {
    setTimeout(() => { if (window.__kp) window.__kp.toast("Ohne Netz gestartet – Aufzeichnung, Sensoren und Training laufen. Karte, Strava und Wetter fehlen, bis wieder Netz da ist."); }, 1200);
    const b = document.getElementById("diagReload");
    if (b) b.addEventListener("click", (e) => { e.stopImmediatePropagation(); if (window.__native.push) window.__native.push(); setTimeout(() => location.replace(LIVE), 300); }, true);
  });

  // ---------- Standort: läuft im Hintergrund weiter ----------
  if (has("BackgroundGeolocation") && navigator.geolocation) {
    const watchers = {}; let seq = 0;
    def(navigator.geolocation, "watchPosition", (ok, fail) => {
      const id = ++seq; watchers[id] = { cb: null };
      watchers[id].cb = cap.nativeCallback("BackgroundGeolocation", "addWatcher", {
        backgroundTitle: "KOM Pacer zeichnet auf", backgroundMessage: "Die Fahrt läuft im Hintergrund weiter.",
        requestPermissions: true, stale: false, distanceFilter: 0,
      }, (loc, err) => {
        if (!watchers[id]) return;
        if (err || !loc || loc.latitude == null) { if (fail && err) fail({ code: err.code === "NOT_AUTHORIZED" ? 1 : 2, message: err.message || String(err) }); return; }
        ok({ timestamp: loc.time || Date.now(), coords: { latitude: loc.latitude, longitude: loc.longitude, accuracy: loc.accuracy, altitude: loc.altitude,
          altitudeAccuracy: loc.altitudeAccuracy, heading: loc.bearing, speed: loc.speed != null && loc.speed >= 0 ? loc.speed : null } });
      });
      return id;
    });
    def(navigator.geolocation, "clearWatch", (id) => {
      const w = watchers[id]; if (!w) return; delete watchers[id];
      call("BackgroundGeolocation", "removeWatcher", { id: w.cb }).catch(() => {});
    });
    window.__native.gps = true;

    // Auf der Rolle gibt es keinen Standort. Damit Aufzeichnung und Trainer-Regelung weiterlaufen, wenn eine andere App
    // vorn ist, läuft der Standortdienst dann nur zum Wachbleiben mit – grob (alle 500 m), das schont den Akku.
    let keep = null;
    setInterval(() => {
      const kp = window.__kp, tr = window.__train; if (!kp || !kp.indoor) return;
      const need = kp.indoor() && ((kp.rec && kp.rec().on) || !!(tr && tr.run && tr.run()));
      if (need && keep == null) keep = cap.nativeCallback("BackgroundGeolocation", "addWatcher", {
        backgroundTitle: "KOM Pacer läuft weiter", backgroundMessage: "Training und Aufzeichnung laufen im Hintergrund.",
        requestPermissions: true, stale: true, distanceFilter: 500 }, () => {});
      else if (!need && keep != null) { call("BackgroundGeolocation", "removeWatcher", { id: keep }).catch(() => {}); keep = null; }
      window.__native.keep = keep != null;
    }, 5000);
  }

  // ---------- Bildschirm wach halten ----------
  if (has("KeepAwake")) {
    def(navigator, "wakeLock", { request: async () => {
      await call("KeepAwake", "keepAwake");
      return { released: false, addEventListener() {}, removeEventListener() {}, async release() { this.released = true; await call("KeepAwake", "allowSleep"); } };
    } });
    window.__native.awake = true;
  }

  // ---------- Bluetooth LE: die Teile von Web Bluetooth, die die App benutzt ----------
  if (has("BluetoothLe")) {
    const NAMES = { cycling_power: 0x1818, cycling_power_measurement: 0x2a63, heart_rate: 0x180d, heart_rate_measurement: 0x2a37,
      cycling_speed_and_cadence: 0x1816, csc_measurement: 0x2a5b, battery_service: 0x180f, battery_level: 0x2a19 };
    const uuid = (x) => { if (typeof x === "string" && NAMES[x] != null) x = NAMES[x];
      return typeof x === "number" ? "0000" + x.toString(16).padStart(4, "0") + "-0000-1000-8000-00805f9b34fb" : String(x).toLowerCase(); };
    const bytes = (v) => { const s = String(v || "").replace(/[^0-9a-f]/gi, ""), b = new Uint8Array(s.length >> 1);
      for (let i = 0; i < b.length; i++) b[i] = parseInt(s.substr(i * 2, 2), 16); return new DataView(b.buffer); };
    const hex = (dv) => { let s = ""; for (let i = 0; i < dv.byteLength; i++) s += dv.getUint8(i).toString(16).padStart(2, "0"); return s; };
    let ready = null;
    const init = () => ready || (ready = call("BluetoothLe", "initialize", {}).catch((e) => { ready = null; throw e; }));
    const emitter = (o) => { const l = {}; o.addEventListener = (t, f) => (l[t] = l[t] || []).push(f); o.removeEventListener = (t, f) => { l[t] = (l[t] || []).filter((x) => x !== f); };
      o._emit = (t, ev) => (l[t] || []).slice().forEach((f) => { try { f(ev); } catch (e) {} }); return o; };

    def(navigator, "bluetooth", {
      getAvailability: async () => true,
      async requestDevice(o) {
        o = o || {}; await init();
        const f = (o.filters || [])[0] || {};
        const d = await call("BluetoothLe", "requestDevice", { services: (f.services || []).map(uuid), optionalServices: (o.optionalServices || []).map(uuid), name: f.name, namePrefix: f.namePrefix });
        const dev = emitter({ id: d.deviceId, name: d.name || "" }), subs = {};
        let off = null;
        dev.gatt = { device: dev, connected: false,
          async connect() {
            if (off) { try { off.remove(); } catch (e) {} }
            off = await P.BluetoothLe.addListener("disconnected|" + dev.id, () => { dev.gatt.connected = false; dev._emit("gattserverdisconnected", { target: dev }); });
            await call("BluetoothLe", "connect", { deviceId: dev.id, timeout: 12000 });
            dev.gatt.connected = true; return dev.gatt;
          },
          disconnect() { call("BluetoothLe", "disconnect", { deviceId: dev.id }).catch(() => {}); },
          async getPrimaryService(s) {
            const service = uuid(s);
            return { uuid: service, async getCharacteristic(c) {
              const characteristic = uuid(c), key = "notification|" + dev.id + "|" + service + "|" + characteristic, at = { deviceId: dev.id, service, characteristic };
              const ch = subs[key] || (subs[key] = emitter({ uuid: characteristic, value: null, sub: null }));
              ch.startNotifications = async () => {
                if (ch.sub) { try { ch.sub.remove(); } catch (e) {} }
                ch.sub = await P.BluetoothLe.addListener(key, (ev) => { ch.value = bytes(ev && ev.value); ch._emit("characteristicvaluechanged", { target: ch }); });
                await call("BluetoothLe", "startNotifications", at); return ch;
              };
              ch.stopNotifications = async () => { await call("BluetoothLe", "stopNotifications", at); return ch; };
              ch.readValue = async () => (ch.value = bytes((await call("BluetoothLe", "read", at)).value));
              ch.writeValue = ch.writeValueWithResponse = (v) => call("BluetoothLe", "write", Object.assign({ value: hex(v.buffer ? new DataView(v.buffer, v.byteOffset || 0, v.byteLength) : new DataView(v)) }, at));
              return ch;
            } };
          } };
        return dev;
      },
    });
    window.__native.ble = true;
  }
})();
