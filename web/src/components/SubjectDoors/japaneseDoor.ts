import * as THREE from "three";
/** The look of her Japanese door (approved mock, 2027-01-01): paper screens, a blue curtain and two lanterns. */
export function paintFace(x: CanvasRenderingContext2D, W: number, H: number): void {
  x.fillStyle = "#4a2d1c"; x.fillRect(0, 0, W, H);
  for (const px of [0, W / 2]) {
    const m = 22, a = px + m, w = W / 2 - m * 1.5, top = 30, bot = H * .78, g = x.createLinearGradient(0, top, 0, bot);
    g.addColorStop(0, "#f7e6c4"); g.addColorStop(.55, "#f6dca6"); g.addColorStop(1, "#f2c983"); x.fillStyle = g; x.fillRect(a, top, w, bot - top);
    x.fillStyle = "#4a2d1c"; for (let i = 1; i < 3; i++) x.fillRect(a + w * i / 3 - 4, top, 8, bot - top); for (let i = 1; i < 6; i++) x.fillRect(a, top + (bot - top) * i / 6 - 4, w, 8);
    x.fillStyle = "#8a5a38"; x.fillRect(a, bot + 18, w, H - bot - 44); x.fillStyle = "rgba(255,255,255,.1)"; for (let i = 0; i < 4; i++) x.fillRect(a, bot + 26 + i * 34, w, 4);
  }
  x.fillStyle = "#2c1a10"; x.fillRect(W / 2 - 5, 0, 10, H);
  for (const px of [W / 2 - 34, W / 2 + 34]) { x.beginPath(); x.ellipse(px, H * .6, 11, 24, 0, 0, 7); x.fillStyle = "#1e120b"; x.fill(); x.strokeStyle = "#c79a4b"; x.lineWidth = 4; x.stroke(); }
}
type Tools = { scene: THREE.Scene; g: THREE.Group; tex: (c: HTMLCanvasElement) => THREE.Texture; bob: (o: THREE.Object3D, a: number, s: number, p: number) => void; x: number; w: number; h: number; out: number };
const mat = (c: THREE.ColorRepresentation, o: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: .6, ...o });
const canvas = (w: number, h: number) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return [c, c.getContext("2d")!] as const; };
export function dressDoor({ scene, g, tex, bob, x, w, h, out }: Tools): void {
  const put = (geo: THREE.BufferGeometry, m: THREE.Material, px: number, py: number, pz: number, to: THREE.Object3D = scene) => { const o = new THREE.Mesh(geo, m); o.castShadow = o.receiveShadow = true; o.position.set(px, py, pz); to.add(o); return o; };
  const edge = x + out * (w / 2 + .5);
  const plane = (draw: (c: CanvasRenderingContext2D) => void, W: number, H: number, pw: number, ph: number, y: number, z: number) => { const [c, k] = canvas(W, H); draw(k); const o = put(new THREE.PlaneGeometry(pw, ph), new THREE.MeshStandardMaterial({ map: tex(c), transparent: true, side: THREE.DoubleSide, roughness: .85 }), 0, y, z, g); return o; };
  const roof = mat("#3b4a63", { roughness: .45 });
  put(new THREE.BoxGeometry(w + .9, .09, .5), roof, 0, h + .24, .2, g); put(new THREE.BoxGeometry(w + .6, .1, .36), roof, 0, h + .33, .18, g); put(new THREE.BoxGeometry(w + .5, .07, .1), mat("#4a2d1c"), 0, h + .16, .28, g);
  for (const sd of [-1, 1]) { const L = new THREE.Group(); L.position.set(x + sd * (w / 2 + .3), h - .2, .42); scene.add(L);
    const [c, k] = canvas(256, 256); k.fillStyle = "#e5432f"; k.fillRect(0, 0, 256, 256); k.fillStyle = "rgba(120,10,0,.35)"; for (let i = 1; i < 8; i++) k.fillRect(0, i * 32, 256, 4); k.fillStyle = "#fff3d6"; k.font = "900 92px 'Hiragino Maru Gothic ProN',sans-serif"; k.textAlign = "center"; k.textBaseline = "middle"; for (const u of [64, 192]) k.fillText(sd < 0 ? "あ" : "い", u, 132); const t = tex(c);
    const b = put(new THREE.SphereGeometry(.17, 32, 24), mat(0xffffff, { map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: .75 }), 0, 0, 0, L); b.scale.y = 1.25; b.rotation.y = sd > 0 ? -.35 : -.12;
    for (const y of [.21, -.21]) put(new THREE.CylinderGeometry(.07, .07, .04, 24), mat("#2c1a10"), 0, y, 0, L); put(new THREE.CylinderGeometry(.005, .005, .2), mat("#2c1a10"), 0, .32, 0, L); bob(L, .02, 1.3, sd); }
  plane((k) => { for (let i = 0; i < 4; i++) { const a = i * 256 + 5; k.fillStyle = "#26418f"; k.beginPath(); k.roundRect(a, 0, 246, 500 + (i % 2) * 12, [0, 0, 14, 14]); k.fill(); k.fillStyle = "rgba(255,255,255,.07)"; k.fillRect(a + 60, 0, 40, 490); k.fillStyle = "#fff6e3"; k.beginPath(); k.arc(a + 123, 250, 92, 0, 7); k.fill(); k.fillStyle = ["#d9432f", "#26418f", "#d9432f", "#26418f"][i]; k.font = "900 128px 'Hiragino Maru Gothic ProN',sans-serif"; k.textAlign = "center"; k.textBaseline = "middle"; k.fillText("にほんご"[i], a + 123, 258); } }, 1024, 520, w + .04, .78, h - .36, .27);
  const P = new THREE.Group(); P.position.set(edge + out * .12, 0, .5); scene.add(P); put(new THREE.BoxGeometry(.5, .17, .3), mat("#2f6d86"), 0, .1, 0, P); const tr = put(new THREE.CylinderGeometry(.03, .055, .5, 10), mat("#5b3a26"), 0, .4, 0, P); tr.rotation.z = -.3 * out;
  for (const [a, b, c, r] of [[.1, .72, 0, .2], [-.16, .62, .04, .17], [.27, .58, .05, .15], [0, .88, -.02, .15]]) put(new THREE.IcosahedronGeometry(r, 2), mat("#f79ab8", { roughness: .9 }), a * out, b, c, P).scale.y = .7;
}
