// node web/test_core.js  – prüft den Rechenkern gegen die importierten Segmente
require("./core.js");
const fs = require("fs"), KP = globalThis.KP;
const cat = JSON.parse(fs.readFileSync("segments/katalog.json"));
const rider = { mass: 82.5, cda: 0.37, crr: 0.005, eta: 0.975, windFactor: 0.7 };
let bad = 0;
for (const id of ["33088683", "7761614", "9024640", "37640920"]) {
  const gpx = fs.readFileSync(`segments/${id}.gpx`, "utf8");
  const pts = [...gpx.matchAll(/lat="([-\d.]+)" lon="([-\d.]+)"><ele>([-\d.]+)/g)].map((m) => [+m[1], +m[2], +m[3]]);
  const seg = KP.buildSegment({ id, name: cat[id].name, kom: cat[id].kom_time_s, dist: cat[id].distance_m, pts });
  for (const [label, ws, wd] of [["windstill", 0, 0], ["4 m/s Gegenwind", 4, seg.secs[0].b], ["4 m/s Rückenwind", 4, (seg.secs[0].b + 180) % 360]]) {
    const env = { tc: 10, pr: 1013, ws, wd }, goal = seg.kom - 1;
    KP.optimisePacing(seg.secs, goal, rider, env);
    const pSteady = KP.solveSteady(goal, seg.secs, rider, env);
    const v0 = seg.total / seg.kom;
    // virtueller Fahrer: folgt jede Sekunde der neu berechneten Soll-Leistung (0.1-s-Physik)
    let d = 0, v = v0, t = 0, target = 0, e = 0;
    const rho = KP.airDensity(env.tc, env.pr), k = 0.5 * rho * rider.cda;
    const t0 = Date.now(); let calls = 0;
    while (d < seg.total && t < 3000) {
      if (Math.abs(t - Math.round(t)) < 1e-6) {
        const P = KP.requiredPower(goal - t, seg, d, v, rider, env); calls++;
        target = P * KP.sectionAt(seg, d).f;
      }
      const s = KP.sectionAt(seg, d), va = v + KP.headwind(env.ws, env.wd, s.b, rider.windFactor);
      const F = (target * rider.eta) / Math.max(v, 1.5) - rider.mass * 9.81 * (s.s + rider.crr) - k * va * Math.abs(va);
      v = Math.max(0.5, v + (F / rider.mass) * 0.1); d += v * 0.1; t += 0.1; e += target * 0.1;
    }
    const ok = Math.abs(t - goal) <= 1.0; if (!ok) bad++;
    console.log(`${ok ? "OK " : "!! "}${seg.name.slice(0, 30).padEnd(30)} ${label.padEnd(17)} Ziel ${goal}s -> ${t.toFixed(1)}s  ` +
      `Plan ${pSteady.toFixed(0)} W, gefahren ${(e / t).toFixed(0)} W, ${((Date.now() - t0) / calls).toFixed(1)} ms/Sek.`);
  }
}
// Projektion: Punkt in der Mitte des Segments wiederfinden
console.log(bad ? `${bad} FEHLER` : "alle Fälle innerhalb 1 s");
process.exit(bad ? 1 : 0);
