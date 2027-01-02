// KOM Pacer – Strava-Anmeldung (OAuth) und Hochladen der aufgezeichneten Fahrt
(function () {
  const kp = window.__kp, $ = (id) => document.getElementById(id);
  const API = "https://www.strava.com";
  let st = kp.store.get("kp_strava", {});      // {cid, secret, access, refresh, exp, name, auto, pending}
  const save = () => kp.store.set("kp_strava", st);
  const here = () => location.origin + location.pathname;
  const connected = () => !!st.refresh;
  let busy = false;

  async function tokenCall(params) {
    const res = await fetch(API + "/oauth/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(Object.assign({ client_id: st.cid, client_secret: st.secret }, params)) });
    if (!res.ok) throw new Error(res.status === 400 || res.status === 401 ? "Strava lehnt die Anmeldung ab (Client-ID/Secret prüfen)" : "Strava-Fehler " + res.status);
    const j = await res.json();
    st.access = j.access_token; st.refresh = j.refresh_token; st.exp = j.expires_at;
    if (j.athlete) st.name = [j.athlete.firstname, j.athlete.lastname].filter(Boolean).join(" ");
    save();
  }
  // Gültigen Zugriffstoken liefern; läuft er in < 5 min ab, wird er erneuert
  // rejected: ein Token, den Strava gerade abgelehnt hat – dann wird auf jeden Fall erneuert
  let renewing = null;
  async function token(rejected) {
    if (!connected()) throw new Error("Strava ist nicht verbunden");
    if ((rejected && rejected === st.access) || !st.access || (st.exp || 0) - Date.now() / 1000 < 300) {
      // nie zwei Erneuerungen gleichzeitig: Strava tauscht dabei auch den Erneuerungs-Token aus
      if (!renewing) renewing = tokenCall({ grant_type: "refresh_token", refresh_token: st.refresh }).finally(() => { renewing = null; });
      await renewing;
    }
    return st.access;
  }

  function connect() {
    st.cid = $("stCid").value.trim(); st.secret = $("stSecret").value.trim();
    if (!/^\d+$/.test(st.cid) || !st.secret) { status("Bitte Client-ID und Client-Secret eintragen.", "bad"); return; }
    st.state = Math.random().toString(36).slice(2);
    save();
    location.href = API + "/oauth/authorize?" + new URLSearchParams({ client_id: st.cid, redirect_uri: here(), response_type: "code",
      approval_prompt: "auto", scope: "read,read_all,activity:read_all,activity:write", state: st.state });
  }
  // Rückkehr von der Strava-Anmeldeseite: ?code=…&scope=…
  async function handleReturn() {
    const q = new URLSearchParams(location.search);
    if (!q.has("code") && !q.has("error")) return;
    history.replaceState(null, "", here());
    kp.show("setup");
    $("secStrava").open = true;
    if (q.has("error")) { status("Anmeldung bei Strava abgebrochen.", "bad"); return; }
    if (q.get("state") !== st.state) { status("Anmeldung ungültig – bitte erneut verbinden.", "bad"); return; }
    if (!/activity:write/.test(q.get("scope") || "")) { status("Ohne die Erlaubnis „Aktivitäten hochladen“ kann nichts synchronisiert werden. Bitte erneut verbinden und den Haken gesetzt lassen.", "bad"); return; }
    try { st.scope = q.get("scope"); await tokenCall({ grant_type: "authorization_code", code: q.get("code") }); if (st.auto == null) st.auto = true; save(); render(); }
    catch (e) { status(e.message, "bad"); }
  }
  function disconnect() {
    st = { cid: st.cid, secret: st.secret };
    save(); render();
  }

  // ---------- Hochladen ----------
  async function uploadRide() {
    const rec = kp.rec();
    if (busy) return;
    if (!rec.samples.length) { status("Keine Aufzeichnung vorhanden.", "warn"); return; }
    if (rec.on) kp.recToggle();
    busy = true;
    status("Fahrt wird zu Strava hochgeladen …");
    try {
      const t = await token(), start = rec.samples[0][0];
      const fd = new FormData();
      fd.append("file", new Blob([kp.tcx()], { type: "application/xml" }), "fahrt.tcx");
      fd.append("data_type", "tcx");
      fd.append("external_id", "kompacer-" + start);
      fd.append("trainer", rec.indoor ? "1" : "0");
      if (rec.indoor) fd.append("sport_type", "VirtualRide");
      if (rec.title) fd.append("name", rec.title);
      let res = await fetch(API + "/api/v3/uploads", { method: "POST", headers: { Authorization: "Bearer " + t }, body: fd });
      if (res.status === 401) throw new Error("Strava lehnt den Zugriff ab – bitte neu verbinden");
      let j = await res.json().catch(() => ({}));
      if (!res.ok && !j.error) throw new Error("Strava-Fehler " + res.status);
      // Strava verarbeitet die Datei im Hintergrund: Status abfragen
      for (let i = 0; i < 15 && j.id && !j.activity_id && !j.error; i++) {
        await new Promise((r) => setTimeout(r, window.__stFast ? 50 : 2000));
        res = await fetch(API + "/api/v3/uploads/" + j.id, { headers: { Authorization: "Bearer " + t } });
        j = await res.json();
      }
      const dup = j.error && /duplicate/i.test(j.error);
      if (j.error && !dup) throw new Error("Strava: " + j.error);
      st.pending = false;
      st.last = { at: Date.now(), id: j.activity_id || null, km: +(rec.dist / 1000).toFixed(1) };
      save();
      if (j.activity_id || dup) { const rp = kp.finishRide(), pr = rp && rp.prs.length ? " " + rp.prs[0] + "." : ""; status((dup ? "Diese Fahrt ist schon bei Strava." : `Fahrt ist bei Strava (${st.last.km} km).`) + pr + (rp ? " Der Bericht steht im Training unter „Letzte Fahrten“." : ""), "ok"); }
      else status("Hochgeladen – Strava verarbeitet die Fahrt noch.", "ok");
    } catch (e) {
      // Kein Netz o. Ä.: Aufzeichnung bleibt erhalten, später erneut versuchen
      const offline = e instanceof TypeError;
      st.pending = offline; save();
      status(offline ? "Kein Internet – die Fahrt bleibt gespeichert und wird hochgeladen, sobald wieder Netz da ist." : e.message, offline ? "warn" : "bad");
    }
    busy = false;
    render(true);
  }
  // Automatisch hochladen: nach einer beendeten Einheit auf der Rolle sofort, sonst 30 Minuten nach „Pause“ ohne Weiterfahren
  const AUTO_MS = 30 * 60000;
  const worth = (rec) => rec.samples.length >= 60 && (rec.indoor || rec.dist > 500);      // kurze Fehlstarts bleiben liegen
  function autoCheck() {
    const rec = kp.rec();
    if (busy || !st.auto || !connected() || rec.on || !worth(rec) || !rec.pauseAt || Date.now() - rec.pauseAt < AUTO_MS) return false;
    uploadRide(); return true;
  }
  function sessionDone() {
    const rec = kp.rec();
    if (busy || !st.auto || !connected() || !worth(rec)) return false;
    uploadRide(); return true;
  }
  setInterval(autoCheck, 60000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) autoCheck(); });
  setTimeout(autoCheck, 5000);
  function retryPending() { if (st.pending && connected() && !kp.rec().on && kp.rec().samples.length) uploadRide(); }

  // ---------- Anzeige ----------
  function status(t, cls) {
    $("stStatus").className = "hint " + (cls || ""); $("stStatus").textContent = t;
    kp.toast(t);
  }
  function render(keepStatus) {
    const on = connected();
    $("stForm").style.display = on ? "none" : "block";
    $("stUpload").style.display = $("stDisconnect").style.display = on ? "block" : "none";
    $("stAutoRow").style.display = on ? "flex" : "none";
    $("stAutoHint").style.display = on && st.auto ? "" : "none";
    $("tokenRow").style.display = on ? "none" : "block";
    $("stAuto").checked = !!st.auto;
    $("stCid").value = st.cid || ""; $("stSecret").value = st.secret || "";
    $("stDomain").textContent = location.host;
    $("saveBtn").textContent = on && st.auto ? "Zu Strava hochladen" : "Fahrt speichern";
    if (!keepStatus) {
      $("stStatus").className = "hint " + (on ? "ok" : "");
      $("stStatus").textContent = on ? `Verbunden${st.name ? " als " + st.name : ""}.` + (st.last ? ` Zuletzt hochgeladen: ${new Date(st.last.at).toLocaleDateString("de-DE")}, ${st.last.km} km.` : "") : "Nicht verbunden.";
    }
  }

  $("stConnect").onclick = connect;
  $("stDisconnect").onclick = () => { if (confirm("Strava wirklich trennen? KOMs, Bestwerte und der Abgleich des Plans kommen dann nicht mehr von selbst.")) disconnect(); };
  $("stUpload").onclick = uploadRide;
  $("stAuto").onchange = () => { st.auto = $("stAuto").checked; save(); render(); };
  window.addEventListener("online", retryPending);
  window.__strava = { autoCheck, sessionDone, connected, token, uploadRide, auto: () => !!st.auto, state: () => st };
  render();
  handleReturn().then(retryPending);
})();
