/**
 * The dance lab (a page for a grown-up or an AI making a dance, never for a child): dance-lab.html plays any
 * companion's dance; `?c=princess&sheet=16` draws that many moments of it side by side, to check every pose at once
 * (`&from=` and `&to=` in beats look closer, `&side=1` looks from her left).
 */
import * as THREE from "three";
import { loadBody, type Body } from "./bodies";
import { bakeDance, DANCE_FILES, danceProblems, danceSeconds, playDanceBeat } from "./dances";

const query = new URLSearchParams(location.search), sheet = Number(query.get("sheet") ?? 0), title = document.querySelector<HTMLElement>("#style")!, bar = document.querySelector<HTMLElement>("#bar")!;
const people = Object.entries(import.meta.glob<{ name: string; vrmPath?: string; faceOff?: boolean }>("../../../../src/prompts/companions/*/companion.json", { eager: true, import: "default" }))
  .filter(([, file]) => file.faceOff).map(([path, file]) => ({ id: path.split("/").at(-2)!, name: file.name, body: file.vrmPath! }));
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); renderer.shadowMap.enabled = true; document.body.prepend(renderer.domElement);
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x3a2466);
scene.add(new THREE.HemisphereLight(0xffffff, 0x8866cc, 1.6)); const sun = new THREE.DirectionalLight(0xffffff, 1.5); sun.position.set(2, 5, 4); sun.castShadow = true; scene.add(sun);
const floor = new THREE.Mesh(new THREE.CircleGeometry(2.4, 48), new THREE.MeshStandardMaterial({ color: 0x7a55c8 })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
const camera = new THREE.PerspectiveCamera(sheet ? 23 : 30, 1, 0.1, 50);
let shown: { body: Body; mixer: THREE.AnimationMixer } | null = null, stop = () => {}, asked = 0;
const look = (tall: number) => { const at = query.get("side") ? [5.2, 0.4] : [0, 5.2]; camera.position.set(at[0] * tall / 1.5, tall * 0.68, at[1] * tall / 1.5); camera.lookAt(0, tall * 0.56, 0); };

async function show(id: string, sound: boolean) {
  const turn = ++asked, who = people.find((one) => one.id === id)!, dance = DANCE_FILES.get(id); stop();
  for (const button of bar.children) button.classList.toggle("on", (button as HTMLElement).dataset.id === id);
  title.textContent = dance ? `${who.name}: ${dance.style}` : `${who.name}: no dance yet`;
  const wrong = dance ? danceProblems(dance) : []; if (wrong.length) { title.textContent = wrong.join("; "); return; }
  const body = await loadBody(who, []); if (turn !== asked) return;
  if (shown) scene.remove(shown.body.vrm.scene);
  body.vrm.scene.rotation.y = body.v0 ? Math.PI : 0; scene.add(body.vrm.scene); const mixer = new THREE.AnimationMixer(body.vrm.scene); shown = { body, mixer };
  const tall = new THREE.Box3().setFromObject(body.vrm.scene).max.y, clip = dance && bakeDance(dance, body.vrm);
  if (clip) mixer.clipAction(clip).play();
  look(tall);
  if (sheet && dance) {
    const w = innerWidth, h = innerHeight, columns = Math.ceil(Math.sqrt(sheet * (w / h) * 1.15)), rows = Math.ceil(sheet / columns), cw = w / columns, ch = h / rows, beats = dance.moves.at(-1)!.at, from = Number(query.get("from") ?? 0), to = Number(query.get("to") ?? beats);
    renderer.setSize(w, h); renderer.setScissorTest(true); camera.aspect = cw / ch; camera.updateProjectionMatrix(); bar.hidden = true; bar.style.display = "none"; title.style.display = "none";
    for (let i = 0; i < sheet; i++) {
      const beat = from + ((to - from) * i) / Math.max(1, sheet - 1), x = (i % columns) * cw, y = Math.floor(i / columns) * ch;
      mixer.setTime(Math.min(danceSeconds(dance) - 0.01, (beat * 60) / dance.bpm)); for (let k = 0; k < 20; k++) body.vrm.update(1 / 30); // hair and skirt settle
      renderer.setViewport(x, h - y - ch, cw, ch); renderer.setScissor(x, h - y - ch, cw, ch); renderer.render(scene, camera);
      const label = document.createElement("div"); label.textContent = beat.toFixed(1); label.style.cssText = `position:fixed;left:${x + 6}px;top:${y + 4}px;font-size:15px`; document.body.append(label);
    }
    document.body.dataset.ready = "1"; console.log(` 🎮 [dance-lab] [sheet] [done] id=${id}`); return;
  }
  if (sound && dance) stop = playDanceBeat(dance);
}
for (const who of people) { const button = document.createElement("button"); button.textContent = who.name; button.dataset.id = who.id; button.onclick = () => void show(who.id, true).catch(failed); bar.append(button); }
const failed = (error: unknown) => { title.textContent = String(error); console.error(" 🎮 [dance-lab] [failed]", error); };
void show(query.get("c") ?? "princess", false).catch(failed);
let last = performance.now();
if (!sheet) renderer.setAnimationLoop(() => {
  const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (renderer.domElement.width !== innerWidth * devicePixelRatio) { renderer.setPixelRatio(devicePixelRatio); renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
  if (shown) { shown.mixer.update(dt); shown.body.vrm.expressionManager?.setValue("happy", 0.6); shown.body.vrm.update(dt); }
  renderer.render(scene, camera);
});
