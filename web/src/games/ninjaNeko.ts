/**
 * Ninja Neko, a prize game: a ninja cat runs over festival roofs at night; a tap jumps the gap and takes the coins. It
 * ends under the red gate on the last roof. Pictures, motion and small made-up sounds; no speech. Rules: matsuriRules.ts.
 * Built to /games/ninja-neko/game.js (web/vite.matsuri.config.ts), opened by web/public/games/ninja-neko.html.
 */
import * as THREE from "three";
import { canvasTex, lantern, launch, mat, petals, pluck, put, rbox, rnd, sky, sparks, thud, type Stage } from "./matsuriKit";
import type { Round } from "./matsuriRound";
import { coinAt, COINS, COINS_IN_ALL, jump, LEN, newRun, ninjaFacts, ROOFS, STAND, STEP, stepRun } from "./matsuriRules";
const N = 7;
/** Half a tiled roof: curves up at the eaves, with real rows of round tiles. */
function slope(side: number) {
  const g = new THREE.PlaneGeometry(1, 1, 16, 176), p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) { const s = p.getX(i) + 0.5, z = p.getY(i) * LEN, end = Math.max(0, Math.abs(z) / (LEN / 2) - 0.72) ** 2 * 3.2; p.setXYZ(i, side * (0.16 + s * 3.1), -1.9 * s ** 0.78 + 0.42 * s ** 4 + end * s + 0.075 * Math.abs(Math.sin(z * 7.1)) + 0.03 * Math.sin(s * 42), z); }
  if (side > 0) { const ix = g.index!; for (let i = 0; i < ix.count; i += 3) { const a = ix.getX(i); ix.setX(i, ix.getX(i + 1)); ix.setX(i + 1, a); } }
  g.computeVertexNormals(); return g;
}
/** A cat in ninja clothes. */
function ninjaCat() {
  const g = new THREE.Group(), navy = mat("#2b3a78", { roughness: 0.8 }), fur = mat("#f4a64a", { roughness: 0.85 }), cream = mat("#fff1d8", { roughness: 0.9 }), red = mat("#ff3b3b", { emissive: "#a00", emissiveIntensity: 0.35, side: THREE.DoubleSide }), ink = mat("#1d1420", { roughness: 0.2 });
  const body = new THREE.Group(); body.position.y = 0.62; g.add(body);
  put(body, new THREE.CapsuleGeometry(0.25, 0.26, 8, 24), navy); put(body, new THREE.TorusGeometry(0.255, 0.05, 10, 28), red, 0, -0.05, 0).rotation.x = Math.PI / 2;
  const sword = new THREE.Group(); sword.position.set(0, 0.1, 0.27); sword.rotation.z = -0.7; body.add(sword); put(sword, rbox(0.07, 0.72, 0.05), mat("#1d1420")); put(sword, rbox(0.06, 0.24, 0.06), mat("#ffd34d", { metalness: 0.6, roughness: 0.3 }), 0, 0.46, 0);
  const head = new THREE.Group(); head.position.y = 0.62; body.add(head); const sk = put(head, new THREE.SphereGeometry(0.37, 36, 28), navy); sk.scale.set(1.1, 0.95, 1);
  const face = put(head, new THREE.SphereGeometry(0.35, 32, 24), fur, 0, 0.03, -0.07); face.scale.set(0.95, 0.52, 0.95); for (const s of [-1, 1]) { const ear = put(head, new THREE.ConeGeometry(0.14, 0.27, 20), navy, s * 0.24, 0.37, 0); ear.rotation.z = -s * 0.3; const e = put(head, new THREE.SphereGeometry(0.055, 16, 12), ink, s * 0.14, 0.05, -0.39, false); e.scale.y = 1.35; put(head, new THREE.SphereGeometry(0.018, 8, 8), new THREE.MeshBasicMaterial({ color: "#fff" }), s * 0.14 + 0.015, 0.08, -0.437, false); }
  put(head, new THREE.SphereGeometry(0.09, 16, 12), cream, 0, -0.04, -0.37).scale.set(1.3, 0.7, 0.6); put(head, new THREE.TorusGeometry(0.36, 0.045, 10, 40), red, 0, 0.19, 0).rotation.x = Math.PI / 2 + 0.05;
  const limb = (x: number, y: number, r: number, l: number, m: THREE.Material, tip: THREE.Material) => { const p = new THREE.Group(); p.position.set(x, y, 0); body.add(p); put(p, new THREE.CapsuleGeometry(r, l, 6, 14), m, 0, -l / 2 - 0.02, 0); put(p, new THREE.SphereGeometry(r * 1.25, 16, 12), tip, 0, -l - 0.06, -0.03); return p; };
  const legs = [-1, 1].map((s) => limb(s * 0.13, -0.24, 0.085, 0.2, navy, cream)), arms = [-1, 1].map((s) => limb(s * 0.28, 0.14, 0.07, 0.2, navy, fur));
  const tail: THREE.Group[] = []; let at: THREE.Object3D = body; for (let i = 0; i < 6; i++) { const j = new THREE.Group(); j.position.set(0, i ? 0.13 : -0.2, i ? 0 : 0.22); at.add(j); put(j, new THREE.CapsuleGeometry(0.06 - i * 0.004, 0.11, 6, 12), i > 3 ? cream : fur, 0, 0.06, 0); tail.push(j); at = j; }
  const scarf = [0, 1].map((k) => { const geo = new THREE.PlaneGeometry(0.15, 1.3, 1, 14); const m = put(g, geo, red, k ? 0.1 : -0.08, 1.05, 0.25); return { geo, k, m }; });
  return { g, pose(t: number, air: boolean) {
    const a = t * 15; legs.forEach((l, i) => { l.rotation.x = air ? (i ? 0.9 : -0.9) : Math.sin(a + i * Math.PI) * 1.05; }); arms.forEach((l, i) => { l.rotation.x = air ? 2.4 : 1.0 + Math.sin(a + i * Math.PI) * 0.22; l.rotation.z = (i ? 1 : -1) * (air ? 0.7 : 0.25); });
    body.position.y = 0.62 + (air ? 0.05 : Math.abs(Math.sin(a)) * 0.07); body.rotation.x = air ? -0.1 : -0.3; head.rotation.x = air ? 0.05 : 0.24; tail.forEach((j, i) => { j.rotation.x = i ? 0.16 + Math.sin(t * 7 - i * 0.6) * 0.16 : 0.9; j.rotation.z = Math.sin(t * 5 - i * 0.7) * 0.14; });
    scarf.forEach(({ geo, k }) => { const p = geo.attributes.position as THREE.BufferAttribute; for (let i = 0; i < p.count; i++) { const row = Math.floor(i / 2), u = row / 14; p.setXYZ(i, (i % 2 ? 0.075 : -0.075) + Math.sin(t * 9 - u * 6 + k) * 0.12 * u, Math.sin(t * 11 - u * 7 + k * 2) * 0.13 * u + 0.05, u * 1.3); } p.needsUpdate = true; geo.computeVertexNormals(); });
  } };
}
function ninja(): Stage {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(46, 1, 0.1, 260); scene.background = sky([[0, "#0d1040"], [0.45, "#3a2a80"], [0.68, "#b0508f"], [0.82, "#ff9a7a"], [1, "#ffce8a"]]); scene.fog = new THREE.Fog("#8a4a90", 34, 120);
  scene.add(new THREE.HemisphereLight("#9fb0ff", "#5a2f50", 1.5)); const moonLight = new THREE.DirectionalLight("#dfe4ff", 2.6); moonLight.position.set(-7, 12, 3); moonLight.castShadow = true; moonLight.shadow.mapSize.set(2048, 2048); Object.assign(moonLight.shadow.camera, { left: -10, right: 10, top: 12, bottom: -18, far: 40 }); moonLight.shadow.normalBias = 0.03; scene.add(moonLight, moonLight.target); moonLight.target.position.set(0, 0, -5); const warm = new THREE.PointLight("#ffb060", 16, 14); warm.position.set(2.5, 2.4, 2.5); scene.add(warm);
  const moonTex = canvasTex(512, 512, (x) => { x.fillStyle = "#fff6d2"; x.fillRect(0, 0, 512, 512); x.fillStyle = "rgba(225,200,150,.35)"; for (const [a, b, r] of [[150, 170, 60], [330, 130, 38], [300, 320, 80], [140, 350, 42], [400, 250, 30]]) { x.beginPath(); x.arc(a, b, r, 0, 7); x.fill(); } });
  const moon = new THREE.Mesh(new THREE.CircleGeometry(13, 64), new THREE.MeshBasicMaterial({ map: moonTex, fog: false })); moon.position.set(-15, 25, -120); scene.add(moon);
  const stars = new THREE.BufferGeometry(); stars.setAttribute("position", new THREE.Float32BufferAttribute(Array.from({ length: 320 }, () => [rnd(-130, 130), rnd(24, 95), -150]).flat(), 3)); scene.add(new THREE.Points(stars, new THREE.PointsMaterial({ color: "#fff", size: 2, sizeAttenuation: false, fog: false })));
  const fuji = new THREE.Mesh(new THREE.ConeGeometry(42, 30, 48, 1, true), new THREE.MeshBasicMaterial({ color: "#5d3f8e", fog: false })); fuji.position.set(32, 1, -142); scene.add(fuji); const snow = new THREE.Mesh(new THREE.ConeGeometry(13, 9.4, 48, 1, true), new THREE.MeshBasicMaterial({ color: "#f5dcf2", fog: false })); snow.position.set(32, 11.6, -140.5); scene.add(snow);
  const roofMat = mat("#4c62a6", { roughness: 0.42, metalness: 0.15 }), ridgeMat = mat("#34457e", { roughness: 0.4 }), wood = mat("#6b3f2a"), wall = mat("#d9b48c"), L = slope(-1), R = slope(1);
  const shoji = canvasTex(1024, 128, (x) => { x.fillStyle = "#5a3322"; x.fillRect(0, 0, 1024, 128); for (let i = 0; i < 16; i++) { const g = x.createLinearGradient(0, 0, 0, 128); g.addColorStop(0, "#ffe9a8"); g.addColorStop(1, "#ffbf5e"); x.fillStyle = i % 5 === 3 ? "#8a5a3a" : g; x.fillRect(i * 64 + 5, 8, 54, 112); x.fillStyle = "#5a3322"; x.fillRect(i * 64 + 30, 8, 4, 112); x.fillRect(i * 64 + 5, 44, 54, 4); x.fillRect(i * 64 + 5, 82, 54, 4); } });
  const glow = new THREE.MeshStandardMaterial({ map: shoji, emissiveMap: shoji, emissive: "#fff", emissiveIntensity: 0.95 }), gold = mat("#ffd24a", { metalness: 0.85, roughness: 0.22, emissive: "#a86a00", emissiveIntensity: 0.6 }), coinGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.06, 36); coinGeo.scale(0.78, 1, 1.15); coinGeo.rotateX(Math.PI / 2);
  const house = (main: boolean, k: number) => { const g = new THREE.Group(); put(g, L, roofMat); put(g, R, roofMat); put(g, rbox(0.46, 0.3, LEN + 0.5, 0.12), ridgeMat, 0, 0.02, 0); for (const z of [-1, 1]) { const o = put(g, new THREE.SphereGeometry(0.27, 20, 16), gold, 0, 0.16, z * (LEN / 2 + 0.12)); o.scale.set(0.7, 1.1, 0.6); }
    put(g, new THREE.BoxGeometry(4.6, 7, LEN - 1.3), wall, 0, -5.1, 0, false); for (const s of [-1, 1]) { const w = put(g, new THREE.PlaneGeometry(LEN - 1.5, 1.35), glow, s * 2.32, -2.9, 0, false); w.rotation.y = s * Math.PI / 2; put(g, rbox(0.14, 0.14, LEN - 1), wood, s * 2.36, -2.1, 0); }
    if (main) for (const s of [-1, 1]) { const q = lantern("まつり"[(k + (s > 0 ? 1 : 0)) % 3], s > 0 ? "#ff5a3c" : "#ffb13c"); q.position.set(s * 3.1, -1.75, LEN / 2 - 1.4); q.rotation.y = Math.PI; g.add(q); } return g; };
  const rows = Array.from({ length: N }, (_, i) => { const g = new THREE.Group(); g.add(house(true, i)); for (const s of [-1, 1]) { const h = house(false, i); h.position.set(s * rnd(9.5, 11), rnd(-3.2, -1.6), rnd(-2, 2)); h.scale.setScalar(0.95); g.add(h); if ((i + (s > 0 ? 1 : 0)) % 3 === 0) { const far = new THREE.Group(); for (let k = 0; k < 4; k++) { put(far, rbox(4.4 - k * 0.7, 2, 4.4 - k * 0.7), mat("#c9412f"), 0, k * 2.9 - 4, 0, false); const rf = put(far, new THREE.ConeGeometry(4.6 - k * 0.6, 1.3, 4), roofMat, 0, k * 2.9 - 2.5, 0, false); rf.rotation.y = Math.PI / 4; } far.position.set(s * 21, 0, 0); g.add(far); } }
    scene.add(g); return { g, coins: Array.from({ length: COINS }, (_, c) => { const at = coinAt(c); return put(g, coinGeo, gold, 0, at.y, at.z, false); }) }; });
  // The red gate on the last roof: where the run ends, seen from far away.
  const gate = new THREE.Group(), red = mat("#e8402f", { emissive: "#a01505", emissiveIntensity: 0.5 }), ink = mat("#2a1830"); scene.add(gate); for (const s of [-1, 1]) { put(gate, new THREE.CylinderGeometry(0.17, 0.21, 5.4, 24), red, s * 1.75, 1.2, 0); put(gate, new THREE.CylinderGeometry(0.27, 0.27, 0.35, 24), ink, s * 1.75, -1.1, 0); const q = lantern("まつ"[s > 0 ? 0 : 1], "#ffb13c", 1.3); q.position.set(s * 1.1, 2.55, 0.1); q.rotation.y = Math.PI; gate.add(q); } put(gate, rbox(4.4, 0.24, 0.26), red, 0, 3.15, 0); put(gate, rbox(5.2, 0.3, 0.4, 0.1), red, 0, 3.9, 0); put(gate, rbox(5.5, 0.16, 0.5, 0.06), ink, 0, 4.12, 0);
  const cat = ninjaCat(); cat.g.scale.setScalar(1.25); scene.add(cat.g); const drift = petals(scene, 120, [13, 9, 18]), lights = sparks(scene);
  const count = document.getElementById("count")!, walked = document.getElementById("walked")!;
  let run = newRun(Infinity), turn = 0, party = 0, taps = 0; const eye = new THREE.Vector3(3.1, 3.1, 6.2), look = new THREE.Vector3(-0.4, 1.5, -5), to = new THREE.Vector3();
  const hop = () => { if (jump(run)) pluck(0, 0.07); };
  return { scene, camera, facts: (at) => ninjaFacts(at, run), state: () => run, tap: () => { taps++; hop(); }, hint: () => taps ? null : [0.02, -0.45], frame: (a) => { camera.fov = a < 1 ? 58 : 46; },
    begin() { run = newRun(); turn = party = taps = 0; count.textContent = "0"; pluck([0, 2, 4]); },
    update(t, dt) {
      if (round.scene === "door" && run.edge < 1) hop(); let quarter = Math.floor(run.dist / ((run.roofs - 1) * STEP) * 4);
      for (const e of stepRun(run, dt)) {
        if (e.kind === "coin") { lights.burst(0, e.y, 0, 7); if (round.scene === "play") { pluck(run.got.size); count.textContent = String(run.got.size); } }
        if (e.kind === "fall") { if (round.scene === "play") thud(); console.log(" 🎮 [ninja-neko] [cat] [bounced-back]"); }
        if (e.kind === "over") { pluck([0, 2, 4, 5, 7, 9]); round.finish({ result: "win", accuracy: run.got.size / COINS_IN_ALL, moves: run.jumps }); }
      }
      if (round.scene === "play") { const now = Math.floor(run.dist / ((run.roofs - 1) * STEP) * 4); if (now > quarter) { quarter = now; round.tell(); } walked.style.setProperty("--k", String(Math.max(0, run.dist / ((ROOFS - 1) * STEP)))); }
      const first = Math.ceil((run.dist - STEP - 6) / STEP); rows.forEach((r, i) => { const k = first + ((i - first) % N + N) % N; r.g.position.z = run.dist - k * STEP; r.coins.forEach((o, c) => { o.visible = k >= 1 && k < run.roofs && !run.got.has(k * COINS + c); o.rotation.y = t * 3 + o.position.z; }); });
      gate.visible = Number.isFinite(run.roofs); if (gate.visible) gate.position.z = run.dist - (run.roofs - 1) * STEP - 1.7;
      const done = round.scene === "end"; if (done) { turn = Math.min(1, turn + dt * 2); if ((party -= dt) < 0) { party = 0.35; lights.burst(rnd(-4, 4), rnd(3, 5.5), rnd(-6, -2.5), 22, 3, 1.3, 1.5, Math.floor(rnd(0, 4))); } }
      lights.move(dt); const bounce = done ? Math.abs(Math.sin(t * 5)) * 0.55 : 0; cat.g.position.y = (done ? STAND : run.y) + bounce; cat.g.rotation.set(run.tumble ? t * 12 : 0, turn * 3.4, 0); cat.pose(t, done ? bounce > 0.12 : run.air); drift(t, dt, run.speed * 0.6);
      const ease = 1 - Math.exp(-dt * 2.4); eye.lerp(done ? to.set(1.5, 2.1, 4.9) : to.set(3.1, 3.1, 6.2), ease); look.lerp(done ? to.set(0, 1.45, -1) : to.set(-0.4, 1.5, -5), ease); camera.position.set(eye.x + Math.sin(t * 0.4) * 0.3, eye.y + run.y * 0.25, eye.z); camera.lookAt(look.x, look.y + run.y * 0.2, look.z);
    } };
}
const round: Round = launch("ninja-neko", ninja(), 1.1, 0.34);
