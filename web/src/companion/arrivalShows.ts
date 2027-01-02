import * as THREE from "three";
import { ArrivalMove, clamp01, during, fall, popIn, size, smooth, type ArrivalCue, type ArrivalPose } from "./arrivalMove";

/** Each of these is one small joke from her own personality file (src/prompts/companions/<id>/personality.md). Nothing in them is aimed at the child. */
const TAU = Math.PI * 2;
const arc = (from: THREE.Vector3, to: THREE.Vector3, k: number, high: number, out: THREE.Vector3) => { out.lerpVectors(from, to, k); out.y += Math.sin(k * Math.PI) * high; return out; };

/** Kefla's greatest enemy is the rice she keeps burning. She powers up against the pot, and it is still burnt. */
class KeflaRice extends ArrivalMove {
  readonly seconds = 5.4;
  override readonly cues: readonly ArrivalCue[] = [{ at: 0.5, sound: "land" }, { at: 0.9, sound: "riser" }, { at: 2.45, sound: "boom", sparks: 0xffc23a }, { at: 3.05, sound: "pop" }, { at: 3.45, clip: "shrug" }, { at: 3.5, sound: "tap" }];
  private readonly pot = this.put(this.set, new THREE.Group()); private readonly lid = this.put(this.pot, new THREE.Group(), 0, 0.3, 0);
  private readonly rice = this.put(this.set, new THREE.Group()); private readonly energy = this.put(this.group, new THREE.Group());
  private readonly puffs: THREE.Mesh[] = []; private readonly from = new THREE.Vector3(); private readonly to = new THREE.Vector3(); private readonly rings: THREE.Mesh[] = [];
  constructor() {
    super(-0.95, -0.1, 0.15);
    const shell = new THREE.LatheGeometry([[0, 0], [0.17, 0], [0.22, 0.05], [0.235, 0.16], [0.225, 0.27], [0.21, 0.3]].map(([x, y]) => new THREE.Vector2(x, y)), 40);
    this.mesh(this.pot, shell, this.paint(0xff5d73)); this.mesh(this.pot, new THREE.TorusGeometry(0.222, 0.014, 10, 48).rotateX(Math.PI / 2), this.paint(0xfff1d6), 0, 0.29, 0);
    this.ball(this.lid, 0.215, 0xfff1d6, 0, 0, 0, [1, 0.38, 1]); this.ball(this.lid, 0.035, 0xff5d73, 0, 0.095, 0);
    for (const s of [-1, 1]) { this.ball(this.pot, 0.045, 0xfff1d6, s * 0.245, 0.2, 0, [0.7, 0.6, 1]); const brow = this.mesh(this.pot, new THREE.CapsuleGeometry(0.009, 0.05, 4, 8).rotateZ(Math.PI / 2), this.paint(0x1a1428, 0), s * 0.07, 0.235, 0.225); brow.rotation.z = s * 0.45; }
    this.eyes(this.pot, 0.07, 0.026, 0.18, 0.228);
    const smirk = this.mesh(this.pot, new THREE.TorusGeometry(0.035, 0.007, 8, 20, Math.PI * 0.8).rotateZ(Math.PI * 1.15), this.paint(0x1a1428, 0), 0.01, 0.14, 0.235); smirk.rotation.y = 0.05;
    // The rice ball that comes out: charcoal, one wisp, not sorry.
    const onigiri = new THREE.Shape(); onigiri.moveTo(-0.13, -0.09); onigiri.quadraticCurveTo(-0.17, -0.1, -0.15, -0.03); onigiri.quadraticCurveTo(-0.06, 0.15, 0, 0.15); onigiri.quadraticCurveTo(0.06, 0.15, 0.15, -0.03); onigiri.quadraticCurveTo(0.17, -0.1, 0.13, -0.09); onigiri.closePath();
    this.mesh(this.rice, new THREE.ExtrudeGeometry(onigiri, { depth: 0.07, bevelEnabled: true, bevelSize: 0.025, bevelThickness: 0.03, bevelSegments: 5, curveSegments: 16 }).center(), this.paint(0x3a3140, 0.35));
    this.eyes(this.rice, 0.045, 0.017, 0.01, 0.072); this.mesh(this.rice, new THREE.CapsuleGeometry(0.005, 0.035, 4, 8).rotateZ(Math.PI / 2), this.paint(0xfff1d6, 0.5), 0, -0.035, 0.075);
    for (let i = 0; i < 6; i++) this.puffs.push(this.ball(this.set, 0.075 + 0.02 * (i % 3), 0x5b5470, 0, 0, 0, [1, 0.9, 1], 0.5));
    this.energy.name = "energy"; this.ball(this.energy, 0.6, 0xfff6c8, 0, 0, 0, [1, 1, 1], 3);
    const halo = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexShader: "varying float vEdge; void main(){ vec3 n=normalize(normalMatrix*normal); vec4 mv=modelViewMatrix*vec4(position,1.); vEdge=max(0.,dot(n,normalize(-mv.xyz))); gl_Position=projectionMatrix*mv; }", fragmentShader: "varying float vEdge; void main(){ gl_FragColor=vec4(vec3(1.,.62,.10)*pow(vEdge,2.2)*1.3,1.); }" });
    this.mesh(this.energy, new THREE.SphereGeometry(1.25, 24, 16), halo);
    for (let i = 0; i < 3; i++) { const ring = this.mesh(this.energy, new THREE.TorusGeometry(0.95, 0.028, 6, 48), this.paint(0x9fe8ff, 1.8)); ring.rotation.set(i * 1.1, i * 0.8, 0); this.rings.push(ring); }
  }
  protected draw(t: number): void {
    const hit = 2.45, out = 3.05;
    this.aura = 0.95 * during(0.75, 3.7, t, 0.9);
    // The pot drops in, rattles at her, takes the hit, swells, and lets go of its lid.
    const shake = Math.sin(t * 46) * (during(1.2, hit, t) * 0.012 + during(hit, out, t, 0.1) * 0.03), swell = during(hit, out + 0.12, t, 0.12), squash = Math.sin(clamp01((t - 0.48) / 0.22) * Math.PI) * 0.18;
    this.pot.position.set(shake, 1.5 * fall(0.2, 0.55, t), 0); this.pot.scale.set(1 + squash + 0.14 * swell, 1 - squash + 0.1 * swell, 1 + squash + 0.14 * swell); if (t < 0.2) size(this.pot, 0);
    const up = clamp01((t - out) / 0.75); this.lid.position.set(-0.28 * up, 0.3 + 2.2 * up * (1 - up) - 0.3 * up, 0.06 * up); this.lid.rotation.set(0, 0, 1.2 * Math.sin(up * Math.PI * 0.5) + up * TAU);
    if (up >= 1) this.lid.rotation.z = 1.2;
    const pop = popIn(out, 0.4, t); size(this.rice, pop); this.rice.position.set(0, 0.3 + 0.22 * smooth(out, out + 0.3, t) + 0.02 * Math.sin(t * 4), 0.02); this.rice.rotation.set(0, 0.25 * Math.sin(t * 2.2), 0.06 * Math.sin(t * 3));
    this.puffs.forEach((p, i) => { const k = clamp01((t - out - 0.05 * i) / (1.1 + 0.12 * i)), a = i * 1.7; size(p, Math.sin(k * Math.PI) * 1.25); p.position.set(Math.cos(a) * (0.08 + 0.2 * k), 0.36 + 0.75 * k, Math.sin(a) * 0.12 - 0.08); });
    // Energy gathers over her hand, then goes into the pot.
    const k = clamp01((t - 2.18) / (hit - 2.18)); this.from.copy(this.hand.right); this.from.y += 0.2 * smooth(1, 2, t); this.to.copy(this.set.position); this.to.y += 0.2;
    arc(this.from, this.to, k * k, 0.12, this.energy.position); size(this.energy, t < hit ? 0.17 * smooth(1, 2, t) * (1 + 0.06 * Math.sin(t * 30)) : 0);
    this.rings.forEach((r, i) => { r.rotation.x += 0.09 + 0.03 * i; r.rotation.y += 0.07; });
    if (t > 0.3 && t < 4.1) this.watch(0, t < 3 ? 0.4 : 0.65);
  }
  protected override arms(): void {
    const t = this.t, charge = during(0.8, 2.3, t, 0.45), push = during(2.1, 3.3, t, 0.2);
    this.arm("right", [-0.75, 0.55, 0.35], [-0.35, 1, 0.3], charge); this.arm("right", [-0.95, -0.25, 0.35], [-1, -0.45, 0.3], push);
    this.arm("left", [0.75, -0.6, -0.1], [0.1, 0.15, 1], Math.max(charge, push) * 0.9); // a fist at her side
  }
}

/** Elli shows her island, where every animal has a job. Mochi the cat sits on it. Again. */
class ElliIsland extends ArrivalMove {
  readonly seconds = 5.2;
  override readonly cues: readonly ArrivalCue[] = [{ at: 0.35, sound: "chime" }, { at: 0.8, sound: "sparkle", sparks: 0x8affc1 }, { at: 2.1, sound: "land" }, { at: 2.55, clip: "silly_laugh" }, { at: 3.1, sound: "pop" }];
  private readonly isle = this.put(this.set, new THREE.Group()); private readonly palm = this.put(this.isle, new THREE.Group(), 0.11, 0.04, -0.04); private readonly cat = this.put(this.set, new THREE.Group());
  private readonly tail: THREE.Group; private readonly things: THREE.Object3D[] = []; private readonly head: THREE.Group;
  constructor() {
    super(-0.84, 0.62, 0.25);
    this.mesh(this.isle, new THREE.ConeGeometry(0.24, 0.3, 9).rotateX(Math.PI), this.paint(0xa06a48), 0, -0.15, 0); this.ball(this.isle, 0.27, 0xffe3a3, 0, 0, 0, [1, 0.16, 1]); this.ball(this.isle, 0.22, 0x5fd68a, 0, 0.02, 0, [1, 0.26, 1]);
    this.mesh(this.palm, new THREE.CylinderGeometry(0.012, 0.018, 0.2, 8), this.paint(0xb27a4e), 0, 0.1, 0); for (let i = 0; i < 6; i++) { const leaf = this.ball(this.put(this.palm, new THREE.Group(), 0, 0.2, 0), 0.07, 0x36c27a, 0.06, -0.012, 0, [1, 0.16, 0.4]); leaf.parent!.rotation.y = (i / 6) * TAU; leaf.rotation.z = -0.35; }
    // The post office, and the hedgehog who runs it.
    const post = this.put(this.isle, new THREE.Group(), -0.1, 0.05, -0.02); this.mesh(post, new THREE.BoxGeometry(0.1, 0.09, 0.08), this.paint(0xfff1d6), 0, 0.045, 0); this.mesh(post, new THREE.ConeGeometry(0.085, 0.06, 4).rotateY(Math.PI / 4), this.paint(0xff6b81), 0, 0.12, 0); this.mesh(post, new THREE.BoxGeometry(0.03, 0.045, 0.01), this.paint(0x6b4bb8), 0, 0.022, 0.042);
    const hog = this.put(this.isle, new THREE.Group(), 0.015, 0.075, 0.13); this.mesh(hog, new THREE.IcosahedronGeometry(0.036, 1), this.paint(0x7a5138)); this.ball(hog, 0.022, 0xffdcb5, 0, -0.004, 0.024); this.eyes(hog, 0.009, 0.004, 0.003, 0.044);
    this.things.push(this.palm, post, hog);
    // Mochi: a loaf with a face.
    const fur = 0xffe9d2, patch = 0xf2a65a; this.ball(this.cat, 0.17, fur, 0, 0.12, 0, [1.15, 0.78, 0.95]); this.ball(this.cat, 0.1, patch, -0.07, 0.17, -0.03, [1, 0.8, 1]);
    this.head = this.put(this.cat, new THREE.Group(), 0.06, 0.25, 0.09); this.ball(this.head, 0.105, fur, 0, 0, 0, [1.12, 0.92, 0.95]);
    for (const s of [-1, 1]) { const ear = this.mesh(this.head, new THREE.ConeGeometry(0.038, 0.065, 4), this.paint(s > 0 ? patch : fur), s * 0.068, 0.095, 0); ear.rotation.z = -s * 0.25; const lid = this.mesh(this.head, new THREE.TorusGeometry(0.02, 0.0045, 6, 16, Math.PI), this.paint(0x1a1428, 0), s * 0.045, 0.0, 0.098); lid.rotation.y = s * 0.3; this.ball(this.head, 0.018, 0xffb3b3, s * 0.07, -0.032, 0.082, [1, 0.7, 0.4]); this.ball(this.cat, 0.035, fur, s * 0.06 + 0.04, 0.03, 0.14, [1, 0.7, 1.2]); }
    this.ball(this.head, 0.01, 0xff8fa3, 0, -0.018, 0.105, [1.3, 0.8, 0.6]);
    this.tail = this.put(this.cat, new THREE.Group(), -0.17, 0.08, -0.02); this.mesh(this.tail, new THREE.TorusGeometry(0.09, 0.022, 10, 20, Math.PI * 0.8).rotateZ(Math.PI * 1.1), this.paint(patch), -0.06, 0.06, 0);
  }
  protected draw(t: number): void {
    const sat = smooth(2.05, 2.15, t), since = Math.max(0, t - 2.1), bob = sat * Math.exp(-since * 2.6) * Math.cos(since * 11) * 0.1;
    size(this.isle, popIn(0.3, 0.55, t)); this.isle.position.y = 0.02 * Math.sin(t * 2.4) - 0.07 * sat - bob; this.isle.rotation.set(0, 0.5 + 0.35 * t * (1 - sat * 0.6) * (t < 2.1 ? 1 : 0) + (t >= 2.1 ? 0.735 : 0), -0.08 * sat);
    this.things.forEach((x, i) => { const s = Math.max(0.0001, popIn(0.7 + 0.16 * i, 0.35, t)); x.scale.set(s * (1 + 0.5 * sat), s * (1 - 0.8 * sat), s * (1 + 0.5 * sat)); });
    const squash = Math.sin(clamp01(since / 0.3) * Math.PI) * 0.3; this.cat.visible = t > 1.55; this.cat.position.set(0, this.isle.position.y + 0.06 + 1.3 * (1 - smooth(1.55, 2.1, t)), 0); this.cat.scale.set(1 + squash, 1 - squash, 1 + squash); this.cat.rotation.z = -0.08 * sat;
    this.tail.rotation.z = 0.3 * Math.sin(t * 3.2); this.head.rotation.set(0.08 * Math.sin(t * 1.7), 0.25, 0.1 * smooth(3.1, 3.5, t));
    if (t > 0.3 && t < 2.5) this.watch(0, t < 1.5 ? 0.2 : 0.35);
  }
  protected override arms(): void { this.arm("right", [-0.7, -0.75, 0.4], [-0.9, 0.05, 0.5], during(0.1, 2.6, this.t, 0.45)); this.arm("left", [0.6, -0.7, 0.3], [-0.35, 0.3, 0.9], during(0.3, 1.9, this.t, 0.45)); }
}

/** Matilda is teaching a pencil to roll by staring at it. It rolls when she gives up and looks away. */
class MatildaPencil extends ArrivalMove {
  readonly seconds = 5.2;
  override readonly cues: readonly ArrivalCue[] = [{ at: 0.3, sound: "tap" }, { at: 0.42, sound: "tap" }, { at: 0.54, sound: "tap" }, { at: 0.66, sound: "tap" }, { at: 0.95, sound: "pop" }, { at: 2.45, clip: "shrug" }, { at: 3.95, sound: "tap" }, { at: 4.1, sound: "sparkle", sparks: 0xb48cff }];
  private readonly books: THREE.Group[] = []; private readonly pencil = this.put(this.set, new THREE.Group()); private top = 0;
  constructor() {
    super(-0.84, -0.1, 0.25);
    const covers = [0x6b4bb8, 0xff6b81, 0x2fa8a0, 0xf2a65a, 0x4f7be8, 0xd1478c]; let y = 0;
    covers.forEach((c, i) => { const h = 0.1 + 0.025 * (i % 3), w = 0.42 - 0.03 * (i % 2), g = this.put(this.set, new THREE.Group(), 0.012 * (i % 3 - 1), y, 0); g.rotation.y = [0.1, -0.18, 0.05, 0.22, -0.1, 0.02][i]; g.userData.y = y;
      for (const s of [0, 1]) this.mesh(g, new THREE.BoxGeometry(w, 0.014, 0.3), this.paint(c), 0, 0.007 + s * (h - 0.014), 0); this.mesh(g, new THREE.BoxGeometry(0.014, h, 0.3), this.paint(c), -w / 2, h / 2, 0); this.mesh(g, new THREE.BoxGeometry(w - 0.03, h - 0.02, 0.28), this.paint(0xfff4dc), 0.002, h / 2, 0); this.mesh(g, new THREE.BoxGeometry(w * 0.45, 0.02, 0.004), this.paint(0xffe14d, 0.5), 0, h - 0.008, 0.151);
      this.books.push(g); y += h; });
    this.top = y + 0.029;
    const stick = (geometry: THREE.BufferGeometry, color: number, z: number) => this.mesh(this.pencil, geometry.rotateZ(-Math.PI / 2).scale(1.6, 1.6, 1.6), this.paint(color, 0.45), z * 1.6, 0, 0);
    stick(new THREE.CylinderGeometry(0.018, 0.018, 0.22, 6), 0xffc83d, 0); stick(new THREE.ConeGeometry(0.018, 0.045, 6), 0xffe3bd, 0.132); stick(new THREE.ConeGeometry(0.007, 0.018, 6), 0x1a1428, 0.148); stick(new THREE.CylinderGeometry(0.019, 0.019, 0.02, 12), 0xc9d2e8, -0.12); stick(new THREE.CylinderGeometry(0.018, 0.018, 0.03, 12), 0xff8fa3, -0.144);
  }
  protected draw(t: number): void {
    this.books.forEach((g, i) => { const at = 0.15 + 0.12 * i, k = popIn(at, 0.3, t); size(g, k); g.position.y = (g.userData.y as number) + 0.5 * (1 - smooth(at, at + 0.2, t)); });
    size(this.pencil, popIn(0.9, 0.3, t));
    const strain = during(1.3, 2.4, t) * 0.0025 * Math.sin(t * 60), roll = smooth(3.0, 3.6, t) * 0.25, drop = clamp01((t - 3.55) / 0.4), lie = clamp01((t - 3.95) / 0.5);
    this.pencil.position.set(0, this.top + (0.03 - this.top) * drop * drop + 0.07 * Math.sin(lie * Math.PI), 0.02 + strain + roll * 0.6 + 0.1 * drop + 0.05 * lie); this.pencil.rotation.set((strain + roll * 0.6 + 0.1 * drop + 0.05 * lie) / 0.029, 0.12, 0, "YXZ");
    if (t > 0.4 && t < 2.4) this.watch(0, this.top - 0.1, -0.2); else if (t > 3.75) this.watch(0, 0.1);
  }
  protected override arms(): void { const t = this.t, w = during(1, 2.5, t, 0.4), j = 0.02 * Math.sin(t * 50) * during(1.5, 2.3, t); this.arm("right", [-0.8, -0.35 + j, 0.5], [-0.85, 0.05 + j, 0.45], w); this.arm("left", [0.35, -0.55, 0.5], [-0.2, 1, 0.25], w); /* two fingers to her temple */ }
}

/** Hikari keeps Earth things in her cloud jar. The spork does not fit. */
class HikariJar extends ArrivalMove {
  readonly seconds = 5.4;
  override readonly cues: readonly ArrivalCue[] = [{ at: 0.3, sound: "chime" }, { at: 1.15, sound: "pop" }, { at: 1.6, sound: "pop" }, { at: 2.05, sound: "pop" }, { at: 2.65, sound: "tap" }, { at: 3.15, sound: "tap" }, { at: 3.45, sound: "tap" }, { at: 3.6, clip: "shrug" }, { at: 4.1, sound: "sparkle", sparks: 0xffe9a8 }];
  private readonly jar = this.put(this.set, new THREE.Group()); private readonly lid = this.put(this.set, new THREE.Group()); private readonly things: THREE.Group[] = []; private readonly to = new THREE.Vector3(); private readonly from = new THREE.Vector3();
  constructor() {
    super(-0.84, 0.5, 0.25);
    [[0, 0, 0.13], [0.15, 0.01, 0.1], [-0.15, 0.01, 0.1], [0.08, 0.02, 0.11, 0.08], [-0.08, 0.02, 0.1, 0.09]].forEach(([x, y, r, z = 0]) => this.ball(this.jar, r, 0xffffff, x, y - 0.06, z, [1, 0.75, 1], 0.35));
    const glass = new THREE.MeshStandardMaterial({ color: 0xbfe9ff, emissive: 0x7fd0ff, emissiveIntensity: 0.35, transparent: true, opacity: 0.24, roughness: 0.1, depthWrite: false, side: THREE.DoubleSide });
    this.mesh(this.jar, new THREE.LatheGeometry([[0, 0], [0.13, 0], [0.155, 0.03], [0.155, 0.24], [0.115, 0.29], [0.115, 0.32]].map(([x, y]) => new THREE.Vector2(x, y)), 36), glass, 0, 0.03, 0).renderOrder = 2; this.mesh(this.jar, new THREE.TorusGeometry(0.116, 0.008, 8, 36).rotateX(Math.PI / 2), this.paint(0xe9fbff, 0.7), 0, 0.35, 0);
    this.mesh(this.lid, new THREE.CylinderGeometry(0.125, 0.125, 0.035, 32), this.paint(0xffc1dc)); this.mesh(this.lid, this.star(0.04), this.paint(0xffe14d, 0.8), 0, 0.04, 0);
    const thing = () => { const g = this.put(this.group, new THREE.Group()); this.things.push(g); return g; };
    const button = thing(); this.mesh(button, new THREE.CylinderGeometry(0.05, 0.05, 0.016, 28).rotateX(Math.PI / 2), this.paint(0xff6b81)); for (const x of [-1, 1]) for (const y of [-1, 1]) this.ball(button, 0.008, 0x1a1428, x * 0.015, y * 0.015, 0.008, [1, 1, 0.3], 0);
    const leaf = thing(); this.ball(leaf, 0.06, 0x63d471, 0, 0, 0, [0.55, 1, 0.12]); this.mesh(leaf, new THREE.CylinderGeometry(0.004, 0.004, 0.15, 6), this.paint(0x2f8f4e), 0, -0.02, 0.006);
    const cap = thing(); this.mesh(cap, new THREE.CylinderGeometry(0.04, 0.05, 0.026, 14).rotateX(Math.PI / 2), this.paint(0x4f9dff)); this.mesh(cap, this.star(0.02, 0.004), this.paint(0xffffff, 0.6), 0, 0, 0.016);
    const spork = thing(); this.mesh(spork, new THREE.CapsuleGeometry(0.013, 0.3, 6, 12), this.paint(0xdfe6ff, 0.4), 0, -0.06, 0); this.ball(spork, 0.05, 0xdfe6ff, 0, 0.15, 0, [0.85, 1.05, 0.3], 0.4); for (const x of [-1, 0, 1]) this.mesh(spork, new THREE.ConeGeometry(0.01, 0.05, 8), this.paint(0xdfe6ff, 0.4), x * 0.023, 0.205, 0);
  }
  protected draw(t: number): void {
    const s = this.set.position; this.set.position.y = 0.5 + 0.015 * Math.sin(t * 2.2); size(this.jar, popIn(0.25, 0.5, t)); const gone = 1 - smooth(this.seconds - 0.4, this.seconds - 0.05, t);
    this.things.forEach((g, i) => {
      const at = 0.75 + 0.45 * i, k = smooth(at, at + 0.45, t), long = i === 3; this.from.copy(this.hand.right); this.from.y += 0.1;
      this.to.set(s.x + [-0.05, 0.05, 0, 0.035][i], s.y + [0.09, 0.13, 0.22, 0.3][i], s.z + [0, 0.03, -0.02, 0][i]); arc(this.from, this.to, k, 0.3, g.position);
      size(g, 1.25 * popIn(at - 0.25, 0.25, t) * gone); g.rotation.set(0, (1 - k) * 5, long ? -0.16 * k + (1 - k) * 2 : 0.5 * i + (1 - k) * 4);
    });
    // The lid: down, bonk, up, bonk, and stays on the spork like a hat.
    const bonk = (a: number) => Math.sin(clamp01((t - a) / 0.3) * Math.PI) * 0.09; size(this.lid, popIn(2.3, 0.3, t));
    this.lid.position.set(0.05 * smooth(3.1, 3.5, t), 0.85 - 0.29 * smooth(2.8, 3.15, t) + bonk(3.15), 0); this.lid.rotation.z = -0.28 * smooth(3.4, 3.6, t) + 0.04 * Math.sin(t * 7) * smooth(3.5, 3.7, t);
    if (t > 0.3 && t < 3.55) this.watch(0, 0.3);
  }
  protected override arms(): void { const t = this.t; this.arm("right", [-0.75, -0.5 + 0.3 * during(0.6, 2.6, t), 0.45], [-0.6, 0.6, 0.5], during(0.4, 2.75, t, 0.4)); this.arm("left", [0.45, -0.75, 0.35], [-0.5, 0.45, 0.75], during(2.6, 3.6, t, 0.35)); }
}

/** Doozy knows a yokai: an umbrella that hops. It sticks out its tongue and she cannot stop laughing. */
class DoozyUmbrella extends ArrivalMove {
  readonly seconds = 5.4;
  override readonly cues: readonly ArrivalCue[] = [{ at: 0.55, sound: "tap" }, { at: 0.95, sound: "tap" }, { at: 1.35, sound: "land" }, { at: 2.0, sound: "chime" }, { at: 2.4, sound: "pop", sparks: 0xff8fa3 }, { at: 2.6, clip: "silly_laugh" }, { at: 3.5, sound: "pop" }];
  private readonly kasa = this.put(this.set, new THREE.Group()); private readonly top = this.put(this.kasa, new THREE.Group(), 0, 0.2, 0); private readonly eye: THREE.Group; private readonly lid: THREE.Mesh; private readonly tongue = this.put(this.top, new THREE.Group(), 0, 0.1, 0.19);
  constructor() {
    super(-0.84, -0.1, 0.3);
    const ribs = 12, points = [[0.245, 0], [0.225, 0.07], [0.16, 0.28], [0.07, 0.46], [0, 0.53]].map(([x, y]) => new THREE.Vector2(x, y)); this.mesh(this.top, new THREE.LatheGeometry(points, ribs), new THREE.MeshStandardMaterial({ color: 0xc065e8, emissive: 0x9a3fd0, emissiveIntensity: 0.3, flatShading: true, side: THREE.DoubleSide, roughness: 0.7 }));
    this.mesh(this.top, new THREE.TorusGeometry(0.244, 0.013, 8, 40).rotateX(Math.PI / 2), this.paint(0xffe3a3)); this.mesh(this.top, new THREE.CylinderGeometry(0.012, 0.018, 0.09, 8), this.paint(0xffe3a3), 0, 0.56, 0); this.mesh(this.top, new THREE.TorusGeometry(0.105, 0.009, 8, 32).rotateX(Math.PI / 2), this.paint(0xffe3a3), 0, 0.39, 0);
    this.eye = this.put(this.top, new THREE.Group(), 0, 0.235, 0.16); this.eye.rotation.x = -0.3; this.ball(this.eye, 0.078, 0xffffff, 0, 0, 0, [1, 1, 0.45], 0.45); this.ball(this.eye, 0.042, 0x2a1b4a, 0, -0.005, 0.03, [1, 1, 0.3], 0); this.ball(this.eye, 0.014, 0xffffff, 0.015, 0.015, 0.045, [1, 1, 0.4], 0.9);
    this.lid = this.mesh(this.top, new THREE.SphereGeometry(0.083, 20, 12), this.paint(0xa84fd6), 0, 0.235, 0.158);
    const lick = new THREE.Shape(); lick.moveTo(-0.038, 0); lick.lineTo(-0.042, -0.15); lick.quadraticCurveTo(-0.04, -0.205, 0, -0.205); lick.quadraticCurveTo(0.04, -0.205, 0.042, -0.15); lick.lineTo(0.038, 0); this.mesh(this.tongue, new THREE.ExtrudeGeometry(lick, { depth: 0.012, bevelSize: 0.005, bevelThickness: 0.005, bevelSegments: 2 }), this.paint(0xff6f91, 0.45)); this.mesh(this.tongue, new THREE.BoxGeometry(0.005, 0.13, 0.004), this.paint(0xd94a70), 0, -0.08, 0.018);
    const mouth = this.ball(this.top, 0.045, 0x4a1a4f, 0, 0.1, 0.19, [1.2, 0.45, 0.5], 0); mouth.rotation.x = -0.3;
    this.mesh(this.kasa, new THREE.CylinderGeometry(0.022, 0.018, 0.2, 10), this.paint(0xffdcb5), 0, 0.13, 0); this.mesh(this.kasa, new THREE.BoxGeometry(0.09, 0.016, 0.15), this.paint(0xb27a4e), 0, 0.045, 0.025); for (const z of [-0.02, 0.065]) this.mesh(this.kasa, new THREE.BoxGeometry(0.085, 0.035, 0.014), this.paint(0x8f5c38), 0, 0.02, z); this.ball(this.kasa, 0.032, 0xffdcb5, 0, 0.06, 0.05, [1, 0.6, 1.4]);
  }
  protected draw(t: number): void {
    const hops = t < 1.35 ? (t - 0.15) / 0.4 : 3, hop = hops < 3 && hops > 0 ? hops % 1 : 0, land = [0.55, 0.95, 1.35].reduce((m, a) => Math.max(m, Math.sin(clamp01((t - a) / 0.2) * Math.PI)), 0), bounce = Math.abs(Math.sin((t - 2.6) * 7)) * during(2.6, 4.3, t) * 0.07;
    this.kasa.position.set(-0.75 * (1 - clamp01(hops / 3)), 4 * hop * (1 - hop) * 0.3 + bounce, 0); this.kasa.scale.set(1 + 0.14 * land, 1 - 0.18 * land, 1 + 0.14 * land); this.kasa.rotation.set(0, 0.35 - 0.1 * smooth(1.5, 2, t), hop ? -0.16 * Math.cos(hop * Math.PI) : 0.05 * Math.sin(t * 8) * during(2.4, 4.3, t)); if (t < 0.15) size(this.kasa, 0);
    // One eye opens, slowly; it winks at the end.
    const shut = Math.max(1 - smooth(1.75, 2.05, t), Math.sin(clamp01((t - 3.45) / 0.3) * Math.PI)); this.lid.scale.set(1.03, 1.03, Math.max(0.0001, 0.62 * smooth(0, 0.3, shut))); this.eye.scale.y = Math.max(0.08, 1 - 0.9 * shut);
    const out = popIn(2.35, 0.35, t) * (1 - smooth(4.4, 4.7, t)); this.tongue.scale.set(1, Math.max(0.0001, out), 1); this.tongue.rotation.set(-0.55 + 0.25 * Math.sin(t * 12), 0, 0.14 * Math.sin(t * 9));
    if (t > 0.3 && t < 2.55) this.watch(0, 0.45);
  }
  protected override arms(): void { this.arm("right", [-0.8, -0.35, 0.5], [-0.9, 0.1, 0.5], during(0.9, 2.55, this.t, 0.4)); }
}

/** Melty's cake of the week is a strawberry tower. It collapses. Pudding the hamster was inside. */
class MeltyCake extends ArrivalMove {
  readonly seconds = 5.4;
  override readonly cues: readonly ArrivalCue[] = [{ at: 0.3, sound: "pop" }, { at: 0.6, sound: "pop" }, { at: 0.9, sound: "pop" }, { at: 1.2, sound: "pop" }, { at: 1.5, sound: "chime" }, { at: 2.35, clip: "surprise_jump" }, { at: 2.7, sound: "land" }, { at: 2.85, sound: "land" }, { at: 3.25, sound: "sparkle", sparks: 0xff9ec4 }];
  private readonly tiers: THREE.Group[] = []; private readonly berry = this.put(this.set, new THREE.Group()); private readonly pet = this.put(this.set, new THREE.Group()); private readonly plate: THREE.Mesh;
  constructor() {
    super(-0.86, -0.08, 0.2);
    this.plate = this.mesh(this.set, new THREE.CylinderGeometry(0.29, 0.25, 0.025, 48), this.paint(0xbfe9ff)); const cream = 0xfff4ee;
    [[0.24, 0xff9ec4], [0.19, 0xfff0b8], [0.145, 0xff9ec4], [0.1, 0xd7b6ff]].forEach(([r, c], i) => { const g = this.put(this.set, new THREE.Group()); this.mesh(g, new THREE.CylinderGeometry(r, r, 0.15, 40), this.paint(c), 0, 0.075, 0); this.ball(g, r * 1.03, cream, 0, 0.15, 0, [1, 0.16, 1]); const n = 8 - i; for (let k = 0; k < n; k++) { const a = (k / n) * TAU; this.ball(g, 0.028, cream, Math.cos(a) * r, 0.125 - 0.025 * (k % 2), Math.sin(a) * r, [1, 1.3, 1]); this.ball(g, 0.02, 0xff4d6d, Math.cos(a + 0.35) * r, 0.05, Math.sin(a + 0.35) * r); } this.tiers.push(g); });
    this.ball(this.berry, 0.055, 0xff3355, 0, 0, 0, [1, 1.2, 1], 0.4); for (let i = 0; i < 5; i++) { const leaf = this.ball(this.put(this.berry, new THREE.Group(), 0, 0.06, 0), 0.026, 0x4fcf70, 0.02, 0, 0, [1, 0.3, 0.5]); leaf.parent!.rotation.y = (i / 5) * TAU; } for (let i = 0; i < 9; i++) { const a = i * 2.4; this.ball(this.berry, 0.005, 0xffe9a8, Math.cos(a) * 0.05, -0.03 + 0.008 * i, Math.sin(a) * 0.05, [1, 1, 1], 0.6); }
    const fur = 0xf7c98b; this.ball(this.pet, 0.1, fur, 0, 0.08, 0, [1, 0.95, 0.9]); this.ball(this.pet, 0.072, 0xfff4e4, 0, 0.065, 0.032, [1, 1, 0.9]); this.eyes(this.pet, 0.038, 0.015, 0.125, 0.08); this.ball(this.pet, 0.009, 0xff7f96, 0, 0.1, 0.1);
    for (const s of [-1, 1]) { this.ball(this.pet, 0.03, fur, s * 0.06, 0.175, 0, [1, 1, 0.5]); this.ball(this.pet, 0.018, 0xffb3b3, s * 0.06, 0.175, 0.01, [1, 1, 0.5]); this.ball(this.pet, 0.032, 0xfff4e4, s * 0.045, 0.09, 0.072); this.ball(this.pet, 0.018, fur, s * 0.03, 0.05, 0.1); }
  }
  protected draw(t: number): void {
    size(this.plate, popIn(0.1, 0.3, t)); const sway = 0.02 * Math.sin(t * 6) * smooth(1.2, 2.3, t) * 3, go = 2.3;
    this.tiers.forEach((g, i) => {
      const at = 0.3 + 0.3 * i, grown = popIn(at, 0.35, t), k = clamp01((t - go - 0.05 * (3 - i)) / 0.5), y = 0.012 + 0.165 * i; size(g, grown);
      if (i === 0) { g.position.set(0, y, 0); g.rotation.z = 0; return; }
      const side = [0, -1, 1, -1][i], far = [0, 0.33, 0.24, 0.1][i]; g.position.set(sway * i * (1 - k) + side * far * k, y + (0.03 - y) * k * k + 0.12 * Math.sin(k * Math.PI), [0, 0.02, 0.22, 0.38][i] * k); g.rotation.z = -sway * 1.5 * i * (1 - k) + side * k * [0, 0.3, 0.25, 0.5][i];
      const splat = Math.sin(clamp01((t - go - 0.5) / 0.25) * Math.PI) * 0.18; g.scale.multiply(SPLAT.set(1 + splat, 1 - splat, 1 + splat));
    });
    // Pudding comes up out of what is left, with the strawberry, like a king.
    const up = popIn(3.15, 0.45, t), jump = Math.sin(clamp01((t - 3.15) / 0.45) * Math.PI) * 0.16; size(this.pet, up); this.pet.position.set(0, 0.15 + jump, 0); this.pet.rotation.y = 0.2 + 0.15 * Math.sin(t * 3); const munch = 0.03 * Math.sin(t * 22) * during(3.8, 5, t); this.pet.scale.y *= 1 + munch;
    const k = clamp01((t - go) / 0.85); size(this.berry, popIn(1.45, 0.3, t)); this.berry.position.set(sway * 3.6 * (1 - k), (0.735 + 1.1 * k * (1 - k)) * (1 - k) + 0.36 * k + jump * smooth(3.1, 3.2, t), 0.0 + 0.02 * k); this.berry.rotation.z = k * TAU;
    if (t > 0.2 && t < 4.3) this.watch(0, t < 2.4 ? 0.25 + 0.3 * smooth(0.2, 1.4, t) : 0.25);
  }
  protected override arms(): void { const t = this.t, up = smooth(0.3, 1.4, t); this.arm("right", [-0.8, -0.6 + 0.6 * up, 0.45], [-0.85, 0.1 + 0.5 * up, 0.45], during(0.15, 2.35, t, 0.35)); }
}
const SPLAT = new THREE.Vector3();

/** Princess curtsies over her party invitation. Sir Biscuit does not follow royal rules. */
class PrincessCorgi extends ArrivalMove {
  readonly seconds = 5.4;
  override readonly cues: readonly ArrivalCue[] = [{ at: 0.05, clip: "quick_formal_bow" }, { at: 0.5, sound: "sparkle" }, { at: 1.95, sound: "pop" }, { at: 2.45, sound: "chime", sparks: 0xffe14d }, { at: 2.75, clip: "silly_laugh" }, { at: 4.2, sound: "pop" }];
  private readonly card = this.put(this.set, new THREE.Group()); private readonly dog = this.put(this.set, new THREE.Group()); private readonly legs: THREE.Group[] = []; private readonly head = this.put(this.dog, new THREE.Group(), 0, 0.27, 0.17); private readonly rump: THREE.Group;
  constructor() {
    super(-0.82, -0.1, 0.35);
    this.mesh(this.card, new THREE.BoxGeometry(0.24, 0.155, 0.012), this.paint(0xfff4e4, 0.4)); const flap = new THREE.Shape(); flap.moveTo(-0.12, 0.078); flap.lineTo(0.12, 0.078); flap.lineTo(0, -0.02); this.mesh(this.card, new THREE.ExtrudeGeometry(flap, { depth: 0.006, bevelEnabled: false }), this.paint(0xffd9e6, 0.4), 0, 0, 0.006); this.mesh(this.card, this.star(0.024, 0.008), this.paint(0xffc83d, 0.7), 0, -0.01, 0.018);
    const tan = 0xf2a24a, white = 0xfff8ec; this.ball(this.dog, 0.13, tan, 0, 0.17, 0, [0.95, 0.9, 1.5]); this.ball(this.dog, 0.105, white, 0, 0.16, 0.1, [1, 1, 1]); this.rump = this.put(this.dog, new THREE.Group(), 0, 0.18, -0.17); for (const s of [-1, 1]) this.ball(this.rump, 0.062, white, s * 0.04, 0, 0, [1, 1.05, 0.8]); this.ball(this.rump, 0.028, tan, 0, 0.06, -0.03);
    for (const x of [-1, 1]) for (const z of [-1, 1]) { const leg = this.put(this.dog, new THREE.Group(), x * 0.065, 0.1, z * 0.12); this.mesh(leg, new THREE.CapsuleGeometry(0.024, 0.045, 6, 12), this.paint(white), 0, -0.045, 0); this.legs.push(leg); }
    this.ball(this.head, 0.1, tan, 0, 0.04, 0, [1, 0.92, 0.9]); this.ball(this.head, 0.05, white, 0, 0.01, 0.075, [0.95, 0.8, 1.2]); this.ball(this.head, 0.03, white, 0, 0.075, 0.068, [0.6, 1.3, 0.7]); this.ball(this.head, 0.015, 0x1a1428, 0, 0.028, 0.133, [1.2, 0.9, 0.8], 0.1); this.eyes(this.head, 0.043, 0.014, 0.06, 0.08);
    for (const s of [-1, 1]) { const ear = this.mesh(this.head, new THREE.ConeGeometry(0.036, 0.1, 12).scale(1, 1, 0.5), this.paint(tan), s * 0.065, 0.15, -0.01); ear.rotation.z = -s * 0.28; this.mesh(ear, new THREE.ConeGeometry(0.02, 0.065, 10).scale(1, 1, 0.5), this.paint(0xffc1b3), 0, -0.008, 0.014); }
    const crown = this.put(this.head, new THREE.Group(), 0, 0.14, -0.005); crown.rotation.z = 0.18; this.mesh(crown, new THREE.CylinderGeometry(0.038, 0.034, 0.024, 20, 1, true), new THREE.MeshStandardMaterial({ color: 0xffc83d, emissive: 0xffa800, emissiveIntensity: 0.55, side: THREE.DoubleSide })); for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU; this.mesh(crown, new THREE.ConeGeometry(0.01, 0.03, 6), this.paint(0xffc83d, 0.6), Math.cos(a) * 0.034, 0.024, Math.sin(a) * 0.034); }
  }
  protected draw(t: number): void {
    // In from the side, up, got it, a victory lap, away.
    const inn = clamp01((t - 1.5) / 0.7), leap = clamp01((t - 2.2) / 0.5), lap = clamp01((t - 2.8) / 1.35), off = smooth(4.3, 5.1, t); let x = -0.75 * (1 - inn), z = 0, turn = Math.PI / 2;
    if (lap > 0) { const a = -Math.PI / 2 + lap * TAU; x = Math.cos(a) * 0.22; z = Math.sin(a) * 0.2 + 0.2; turn = Math.PI / 2 - lap * TAU; } if (off > 0) { x = -0.9 * off; z = 0; turn = -Math.PI / 2; } else if (lap >= 1) turn = THREE.MathUtils.lerp(0.5, -Math.PI / 2, smooth(4.15, 4.3, t)); 
    const running = (t < 2.2 ? inn > 0 : true) && (lap > 0 && lap < 1 || off > 0 || t < 2.2) ? 1 : 0, step = t * 26;
    this.dog.visible = t > 1.5; this.dog.position.set(x, 0.24 * Math.sin(leap * Math.PI) + running * 0.02 * Math.abs(Math.sin(step / 2)), z); this.dog.rotation.set(-0.5 * Math.sin(leap * Math.PI), turn, 0); size(this.dog, 1.15 * (1 - smooth(4.95, 5.1, t))); this.legs.forEach((l, i) => { l.rotation.x = running * 0.75 * Math.sin(step + (i % 2 ? 0 : Math.PI) + (i > 1 ? 0.6 : 0)); }); this.rump.rotation.y = 0.3 * Math.sin(t * 22);
    this.head.rotation.set(-0.1 - 0.2 * Math.sin(leap * Math.PI), 0, 0.06 * Math.sin(t * 9));
    // The invitation waits in the air until he has it in his mouth.
    const mine = t > 2.45, home = mine ? this.head : this.set; if (this.card.parent !== home) home.add(this.card);
    if (mine) { this.card.position.set(0, -0.03, 0.15); this.card.rotation.set(0, 0, 0.12); size(this.card, 1.05); } else { this.card.position.set(0.16, 0.62 + 0.02 * Math.sin(t * 3), 0); this.card.rotation.set(0, 0.35 * Math.sin(t * 1.6), 0.05); size(this.card, 1.45 * popIn(0.45, 0.45, t)); }
    if (t > 1.3 && t < 2.8) this.watch(0, 0.4); else if (t > 3.6 && t < 4.8) this.watch(x, 0.25);
  }
}

/** Stella hangs her stars and loses count. One is a moth. The shy one comes out while she yawns. */
class StellaStars extends ArrivalMove {
  readonly seconds = 5.8;
  override readonly cues: readonly ArrivalCue[] = [{ at: 0.55, sound: "pop" }, { at: 0.9, sound: "pop" }, { at: 1.25, sound: "pop" }, { at: 1.6, sound: "pop" }, { at: 2.0, sound: "sparkle" }, { at: 2.6, sound: "tap" }, { at: 4.55, sound: "chime" }];
  private readonly stars: THREE.Group[] = []; private readonly moth = this.put(this.set, new THREE.Group()); private readonly wings: THREE.Group[] = []; private readonly lines: THREE.Mesh[] = [];
  private static readonly AT = [[-0.86, 0.72], [-0.76, 1.16], [-0.42, 1.56], [0.42, 1.56], [0.76, 1.16]] as const;
  constructor() {
    super(0, 0, 0.1);
    StellaStars.AT.forEach(([x, y], i) => { const g = this.put(this.set, new THREE.Group(), x, y, 0); this.mesh(g, this.star(0.1, 0.03), this.paint(i === 4 ? 0xffc1dc : 0xffe14d, 0.75)); const e = this.eyes(g, 0.03, 0.011, 0.012, 0.03); e.visible = true; this.stars.push(g); });
    for (let i = 0; i < 3; i++) { const [a, b] = [StellaStars.AT[i], StellaStars.AT[i + 1]], d = Math.hypot(b[0] - a[0], b[1] - a[1]); const l = this.mesh(this.set, new THREE.CylinderGeometry(0.005, 0.005, d - 0.24, 6), this.paint(0xbfe9ff, 1.1), (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, -0.01); l.rotation.z = Math.atan2(b[1] - a[1], b[0] - a[0]) - Math.PI / 2; this.lines.push(l); }
    this.ball(this.moth, 0.03, 0xd9c3a5, 0, 0, 0, [0.8, 1.5, 0.8]); this.eyes(this.moth, 0.014, 0.01, 0.03, 0.024); for (const s of [-1, 1]) { const w = this.put(this.moth, new THREE.Group()); this.ball(w, 0.06, 0xf4e3c8, s * 0.06, 0.02, 0, [1, 0.75, 0.1], 0.45); this.ball(w, 0.04, 0xe3c79c, s * 0.045, -0.035, 0, [1, 0.8, 0.1], 0.45); this.wings.push(w); const feeler = this.mesh(this.moth, new THREE.CapsuleGeometry(0.003, 0.045, 4, 6), this.paint(0x8f7350), s * 0.015, 0.065, 0); feeler.rotation.z = -s * 0.45; }
  }
  protected draw(t: number): void {
    this.stars.forEach((g, i) => { const at = 0.45 + 0.35 * i, k = i < 4 ? popIn(at, 0.4, t) : popIn(4.5, 0.45, t), [x, y] = StellaStars.AT[i]; size(g, k * (1 + 0.05 * Math.sin(t * 4 + i))); g.position.set(x, y + 0.012 * Math.sin(t * 2 + i), 0); g.rotation.z = 0.12 * Math.sin(t * 2.3 + i * 1.4); g.scale.y *= i === 1 ? 1 - 0.1 * smooth(3.2, 3.8, t) : 1; });
    this.lines.forEach((l, i) => { l.scale.set(1, Math.max(0.0001, smooth(1.9 + 0.12 * i, 2.2 + 0.12 * i, t)), 1); });
    const k = smooth(2.05, 2.75, t), away = smooth(4.1, 4.7, t), [x, y] = StellaStars.AT[4]; this.moth.visible = t > 2.05; this.moth.position.set(x + 0.5 * (1 - k) + 0.05 * Math.sin(t * 5) * (1 - k) + 0.45 * away, y - 0.35 * (1 - k) + 0.07 * Math.sin(t * 9) * (1 - k) + 0.4 * away, 0.06); size(this.moth, 1.15 * smooth(2.05, 2.3, t) * (1 - smooth(4.45, 4.7, t))); this.wings.forEach((w, i) => { w.rotation.y = (i ? -1 : 1) * (0.25 + 0.75 * Math.abs(Math.sin(t * 16))); });
    this.mouth = during(3.4, 4.5, t, 0.35);
    if (t < 0.4) return; if (t < 2.0) { const i = Math.min(3, Math.floor((t - 0.4) / 0.35)); this.watch(StellaStars.AT[i][0], StellaStars.AT[i][1]); } else if (t > 2.2 && t < 3.3) this.watch(x, y);
  }
  protected override arms(): void {
    const t = this.t, k = smooth(0.4, 1.8, t); this.arm("right", [-0.9 + 0.55 * k, 0.1 + 0.7 * k, 0.4], [-0.75 + 0.6 * k, 0.5 + 0.5 * k, 0.35], during(0.25, 2.15, t, 0.35));
    this.arm("left", [0.9, 0.25, 0.4], [0.8, 0.6, 0.4], during(2.1, 3.2, t, 0.35)); this.arm("right", [-0.45, -0.45, 0.6], [0.35, 0.7, 0.45], during(3.35, 4.6, t, 0.35));
  }
}

/** Tene finds the beat and the lights answer her. One note of the second verse is still missing. */
class TeneBeat extends ArrivalMove {
  readonly seconds = 5.8; override readonly clips = ["hip_hop_dancing_2"];
  override readonly cues: readonly ArrivalCue[] = [{ at: 0.05, clip: "hip_hop_dancing_2" }, { at: 0.4, sound: "chime" }, { at: 1.55, sound: "sparkle", sparks: 0xb48cff }, { at: 3.86, sound: "sparkle", sparks: 0x34e7ff }, { at: 5.35, clip: "idle_stand" }];
  private readonly bars: THREE.Mesh[] = []; private readonly notes: THREE.Group[] = [];
  constructor() {
    super(0, 0, 0); const colours = [0xff4fa3, 0xb48cff, 0x34e7ff]; const bar = new THREE.BoxGeometry(0.075, 1, 0.075).translate(0, 0.5, 0);
    for (let i = 0; i < 15; i++) { const a = Math.PI * (1.02 + 0.96 * (i / 14)); const m = this.mesh(this.set, bar, this.paint(colours[i % 3], 1.1), Math.cos(a) * 0.92, 0, Math.sin(a) * 0.55 + 0.1); m.rotation.y = -a; this.bars.push(m); }
    for (let i = 0; i < 6; i++) { const g = this.put(this.set, new THREE.Group()), p = this.paint(colours[i % 3], 0.9); const head = this.mesh(g, new THREE.SphereGeometry(0.038, 18, 12).scale(1.25, 0.9, 0.7), p); head.rotation.z = 0.35; this.mesh(g, new THREE.CylinderGeometry(0.007, 0.007, 0.17, 8), p, 0.04, 0.085, 0); if (i % 2) { const second = this.mesh(g, new THREE.SphereGeometry(0.038, 18, 12).scale(1.25, 0.9, 0.7), p, 0.13, 0.02, 0); second.rotation.z = 0.35; this.mesh(g, new THREE.CylinderGeometry(0.007, 0.007, 0.17, 8), p, 0.17, 0.105, 0); const beam = this.mesh(g, new THREE.BoxGeometry(0.14, 0.026, 0.012), p, 0.105, 0.18, 0); beam.rotation.z = 0.15; } else { const flag = this.mesh(g, new THREE.TorusGeometry(0.04, 0.008, 6, 14, Math.PI * 0.6), p, 0.045, 0.13, 0); flag.rotation.z = -0.35; } this.notes.push(g); }
  }
  protected draw(t: number): void {
    const beat = (t * 104) / 60, kick = Math.pow(1 - (beat % 1), 2.2); // the stage's own tempo
    this.bars.forEach((b, i) => { const mid = 1 - Math.abs(i - 7) / 7, wave = 0.5 + 0.5 * Math.sin(t * 5 + i * 0.9); b.scale.set(1, Math.max(0.0001, popIn(0.1 + 0.03 * Math.abs(i - 7), 0.4, t) * (0.1 + (0.14 + 0.3 * mid) * wave * (0.55 + 0.45 * this.motion) + 0.28 * kick * (0.4 + mid) * this.motion)), 1); });
    this.notes.forEach((n, i) => { const at = 0.5 + 0.55 * i, k = clamp01((t - at) / 2.3), side = i % 2 ? 1 : -1; n.position.set(side * (0.55 + 0.12 * (i % 3)) + 0.06 * Math.sin(k * 9 + i), 0.45 + 1.05 * k, 0.3); size(n, 1.15 * popIn(at, 0.3, t) * (1 - smooth(0.78, 1, k)) * (1 + 0.15 * kick)); n.rotation.z = 0.2 * Math.sin(k * 8 + i); });
  }
}

/** Towa cannot choose between moon earrings and lantern earrings. Kage the bat takes both. */
class TowaEarrings extends ArrivalMove {
  readonly seconds = 5.6;
  override readonly cues: readonly ArrivalCue[] = [{ at: 0.3, sound: "sparkle" }, { at: 0.65, sound: "tap" }, { at: 1.35, sound: "tap" }, { at: 2.0, sound: "tap" }, { at: 2.45, sound: "tap" }, { at: 3.3, sound: "pop" }, { at: 3.75, clip: "shrug" }, { at: 4.3, sound: "chime" }];
  private readonly moon = this.put(this.set, new THREE.Group()); private readonly lamp = this.put(this.set, new THREE.Group()); private readonly bat = this.put(this.set, new THREE.Group()); private readonly wings: THREE.Group[] = [];
  constructor() {
    super(0, 0, 0.3);
    const crescent = new THREE.Shape(); crescent.absarc(0, 0, 0.1, Math.PI * 0.35, Math.PI * 1.65, false); crescent.absarc(0.055, 0, 0.0995, Math.PI * 1.43, Math.PI * 0.57, true); this.mesh(this.moon, new THREE.ExtrudeGeometry(crescent, { depth: 0.02, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.01, bevelSegments: 3, curveSegments: 28 }).center(), this.paint(0xffe9a8, 0.9)); this.mesh(this.moon, this.star(0.026, 0.01), this.paint(0xbfe9ff, 1), 0.045, -0.01, 0);
    this.ball(this.lamp, 0.085, 0xff8a4f, 0, 0, 0, [1, 1.1, 1], 0.95); for (const y of [-1, 1]) this.mesh(this.lamp, new THREE.CylinderGeometry(0.045, 0.045, 0.02, 20), this.paint(0x3a2a5c), 0, y * 0.092, 0); for (let i = -1; i < 2; i++) this.mesh(this.lamp, new THREE.TorusGeometry(0.086 - 0.008 * Math.abs(i), 0.0035, 6, 32).rotateX(Math.PI / 2), this.paint(0xc2542a, 0.5), 0, i * 0.035, 0); this.mesh(this.lamp, new THREE.CylinderGeometry(0.006, 0.01, 0.06, 6), this.paint(0xffc83d, 0.7), 0, -0.135, 0);
    for (const g of [this.moon, this.lamp]) this.mesh(g, new THREE.TorusGeometry(0.022, 0.004, 8, 20), this.paint(0xffc83d, 0.7), 0, 0.125, 0);
    const plush = 0x6a4bc0; this.ball(this.bat, 0.1, plush, 0, 0, 0, [1, 0.95, 0.85]); this.ball(this.bat, 0.055, 0xb9a2f2, 0, -0.03, 0.05, [1, 1, 0.7]); this.eyes(this.bat, 0.036, 0.017, 0.025, 0.08); for (const s of [-1, 1]) { const ear = this.mesh(this.bat, new THREE.ConeGeometry(0.034, 0.08, 10).scale(1, 1, 0.5), this.paint(plush), s * 0.055, 0.1, 0); ear.rotation.z = -s * 0.25; this.mesh(this.bat, new THREE.ConeGeometry(0.007, 0.02, 6).rotateX(Math.PI), this.paint(0xffffff, 0.7), s * 0.014, -0.018, 0.088); this.ball(this.bat, 0.014, 0xff9ec4, s * 0.062, 0, 0.07, [1, 0.7, 0.5]);
      const wing = new THREE.Shape(); wing.moveTo(0, 0.04); wing.quadraticCurveTo(0.1, 0.13, 0.23, 0.07); wing.quadraticCurveTo(0.21, -0.01, 0.205, -0.05); wing.quadraticCurveTo(0.17, -0.01, 0.135, -0.05); wing.quadraticCurveTo(0.1, -0.015, 0.065, -0.055); wing.quadraticCurveTo(0.03, -0.03, 0, -0.04); const w = this.put(this.bat, new THREE.Group(), s * 0.075, 0, -0.01); this.mesh(w, new THREE.ExtrudeGeometry(wing, { depth: 0.01, bevelEnabled: false }).scale(s, 1, 1), new THREE.MeshStandardMaterial({ color: 0x5136a0, emissive: 0x5136a0, emissiveIntensity: 0.4, side: THREE.DoubleSide })); this.wings.push(w); }
  }
  /** -1 she wants the moon, +1 the lantern; she changes her mind faster and faster. */
  private choice(t: number): number { return t < 0.55 ? 0 : t < 1.25 ? -1 : t < 1.95 ? 1 : t < 2.4 ? -1 : t < 2.85 ? 1 : 0; }
  private readonly want = { moon: 0, lamp: 0 };
  protected override begin(): void { this.want.moon = this.want.lamp = 0; }
  protected draw(t: number): void {
    const c = this.choice(t); this.want.moon += ((c < 0 ? 1 : 0) - this.want.moon) * 0.14; this.want.lamp += ((c > 0 ? 1 : 0) - this.want.lamp) * 0.14;
    const come = smooth(2.75, 3.3, t), leave = smooth(4.5, 5.5, t), bx = 1.5 * (1 - come) + 0.66 * come + 0.7 * leave /* beside her, never over her face */, by = 1.52 + 0.35 * (1 - come) + 0.03 * Math.sin(t * 9) + 0.35 * leave;
    this.bat.visible = t > 2.75; this.bat.position.set(bx, by, 0.05); this.bat.rotation.z = -0.25 * (1 - come) - 0.2 * during(4.5, 5.5, t); size(this.bat, 1.1); this.wings.forEach((w, i) => { w.rotation.y = (i ? 1 : -1) * 0.75 * Math.sin(t * 24); });
    const held = smooth(3.25, 3.7, t), hang = (g: THREE.Group, x: number, y: number, want: number, s: number, at: number) => { size(g, popIn(at, 0.4, t) * (1 + 0.35 * want) * (1 - 0.15 * held)); g.position.set(x + (bx + s * 0.11 - x) * held, y + 0.05 * want + (by - 0.3 - y) * held + Math.sin(held * Math.PI) * 0.05, 0.02); g.rotation.set(0, 0.5 * Math.sin(t * 1.8 + s), 0.14 * Math.sin(t * 6 + s) * held); };
    hang(this.moon, -0.66, 1.02, this.want.moon, -1, 0.25); hang(this.lamp, 0.66, 1.02, this.want.lamp, 1, 0.4);
    if (c) this.watch(c * 0.66, 1.05); else if (t > 2.85 && t < 3.8) this.watch(bx, by);
  }
  protected override arms(): void { const w = during(0.2, 3.5, this.t, 0.4); this.arm("right", [-0.65, -0.7 + 0.25 * this.want.moon, 0.4], [-0.65, 0.45, 0.5], w); this.arm("left", [0.65, -0.7 + 0.25 * this.want.lamp, 0.4], [0.65, 0.45, 0.5], w); }
}

/** Yukari's scarf is longer than she is. It has plans. It is also polite, so they bow to each other. */
class YukariScarf extends ArrivalMove {
  readonly seconds = 5.8;
  override readonly cues: readonly ArrivalCue[] = [{ at: 0.3, sound: "pop" }, { at: 0.7, sound: "sparkle" }, { at: 2.5, sound: "chime" }, { at: 3.3, clip: "quick_formal_bow" }, { at: 3.4, sound: "tap" }, { at: 4.6, sound: "pop", sparks: 0xc9a7ff }];
  private static readonly N = 150; private readonly yarn = this.put(this.set, new THREE.Group()); private readonly ends = this.put(this.set, new THREE.Group()); private readonly ribbon: THREE.Mesh; private readonly at = new THREE.Vector3(); private readonly next = new THREE.Vector3();
  constructor() {
    super(0, 0, 0); const N = YukariScarf.N, g = new THREE.BufferGeometry(), colour = new Float32Array((N + 1) * 6), index: number[] = [], stripes = [0xa884f0, 0xa884f0, 0xfff1e0, 0xff9ec4].map((c) => new THREE.Color(c));
    for (let i = 0; i <= N; i++) { const c = stripes[Math.floor(i / 5) % 4]; for (const k of [0, 1]) colour.set([c.r, c.g, c.b], (i * 2 + k) * 3); if (i < N) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); }
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array((N + 1) * 6), 3)); g.setAttribute("normal", new THREE.BufferAttribute(new Float32Array((N + 1) * 6), 3)); g.setAttribute("color", new THREE.BufferAttribute(colour, 3)); g.setIndex(index);
    this.ribbon = this.mesh(this.set, g, new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.9, emissive: 0x6a4f9c, emissiveIntensity: 0.35 }));
    this.ball(this.yarn, 0.13, 0xa884f0); for (let i = 0; i < 7; i++) { const loop = this.mesh(this.yarn, new THREE.TorusGeometry(0.128, 0.009, 6, 36), this.paint(i % 2 ? 0xc9a7ff : 0x8f68e0)); loop.rotation.set(i * 0.9, i * 1.3, 0); }
    for (const s of [-1, 1]) { const needle = this.mesh(this.yarn, new THREE.CylinderGeometry(0.007, 0.007, 0.38, 8), this.paint(0xffe3a3, 0.4), 0, 0.08, 0); needle.rotation.z = s * 0.6; }
    for (let i = -2; i <= 2; i++) this.mesh(this.ends, new THREE.CapsuleGeometry(0.008, 0.055, 4, 8), this.paint(0xfff1e0, 0.4), i * 0.03, 0.035, 0);
    const face = this.eyes(this.ends, 0.032, 0.014, -0.05, 0.012); face.name = "scarf-eyes";
  }
  /** From the yarn, once round her feet, then up beside her; the last part bends the way it is looking. */
  private path(s: number, t: number, bow: number, out: THREE.Vector3): THREE.Vector3 {
    const round = clamp01(s / 0.66), rise = clamp01((s - 0.66) / 0.34), a = Math.PI * 1.08 - round * TAU * 1.04, r = 0.62 + 0.1 * round + 0.02 * Math.sin(s * 30 + t * 3);
    out.set(Math.cos(a) * r, 0.07 + 0.015 * Math.sin(s * 26 - t * 4) * (1 - rise), Math.sin(a) * r * 0.62 + 0.1);
    if (rise > 0) { const lean = rise * rise; out.x = -0.72 - 0.13 * Math.sin(rise * 3.4 + t * 1.6) * rise; out.z += 0.16 * rise; out.y += 0.98 * rise - bow * 0.34 * lean; out.z += bow * 0.16 * Math.sin(rise * Math.PI * 0.5); out.x += bow * 0.26 * lean; }
    return out;
  }
  protected draw(t: number): void {
    const N = YukariScarf.N, grown = smooth(0.5, 2.7, t), bow = Math.sin(clamp01((t - 3.35) / 1.1) * Math.PI), pos = this.ribbon.geometry.getAttribute("position") as THREE.BufferAttribute, nor = this.ribbon.geometry.getAttribute("normal") as THREE.BufferAttribute;
    size(this.yarn, popIn(0.2, 0.4, t) * (1 - 0.35 * grown)); this.yarn.position.set(-0.64, 0.1, 0.28); this.yarn.rotation.set(t * 2.2 * (1 - 0.8 * smooth(2.5, 2.8, t)), 0, -t * 1.6);
    for (let i = 0; i <= N; i++) {
      const s = (i / N) * grown; this.path(s, t, bow, this.at); this.path(s + 0.004, t, bow, this.next).sub(this.at); const up = clamp01((s - 0.64) / 0.12), flat = up * up * (3 - 2 * up), half = 0.072;
      // On the floor it stands on its edge; going up it turns its flat side to the child.
      const wx = half * flat, wy = half * (1 - flat); pos.setXYZ(i * 2, this.at.x - wx, this.at.y - wy + 0.012, this.at.z); pos.setXYZ(i * 2 + 1, this.at.x + wx, this.at.y + wy + 0.012, this.at.z); const d = Math.max(1e-5, Math.hypot(this.next.x, this.next.z)); for (const k of [0, 1]) nor.setXYZ(i * 2 + k, (this.next.z / d) * (1 - flat), 0.15, Math.abs(this.next.x / d) * (1 - flat) + flat);
    }
    pos.needsUpdate = nor.needsUpdate = true; this.path(grown, t, bow, this.at); this.ends.position.copy(this.at); this.ends.position.z += 0.01; size(this.ends, smooth(2.2, 2.6, t)); const blink = Math.sin(clamp01((t - 3) / 0.18) * Math.PI); this.ends.children[this.ends.children.length - 1].scale.y = Math.max(0.1, 1 - blink); this.ends.rotation.set(1.1 * bow * 0.5, 0, -0.9 * bow - 0.08 * Math.sin(t * 1.6));
    if (t > 0.4 && t < 2) this.watch(-0.5, 0.15, 0.1); else if (t >= 2 && t < 3.3) this.watch(-0.7, 0.95);
  }
  protected override arms(): void { const t = this.t, knit = 0.09 * Math.sin(t * 18), w = during(0.2, 2.5, t, 0.4); this.arm("right", [-0.4, -0.85, 0.3], [0.25, 0.25 + knit, 0.9], w); this.arm("left", [0.4, -0.85, 0.3], [-0.25, 0.25 - knit, 0.9], w); /* she cannot stop knitting */ }
}

export const ARRIVAL_SHOWS: Record<string, () => ArrivalPose> = {
  kefla: () => new KeflaRice(), elli: () => new ElliIsland(), matilda: () => new MatildaPencil(), hikari: () => new HikariJar(), doozy: () => new DoozyUmbrella(), melty: () => new MeltyCake(),
  princess: () => new PrincessCorgi(), starangel: () => new StellaStars(), tene: () => new TeneBeat(), towa: () => new TowaEarrings(), yukari: () => new YukariScarf(),
};
