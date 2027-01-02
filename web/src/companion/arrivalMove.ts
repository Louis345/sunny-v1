import * as THREE from "three";
import type { VRM } from "@pixiv/three-vrm";

/** A sound of the stage, one of her clips, or a puff of sparks where the prop is, at a moment of the move. */
export type ArrivalCue = { at: number; sound?: "tap" | "land" | "chime" | "sparkle" | "pop" | "boom" | "riser"; clip?: string; sparks?: number };
/**
 * The move that is hers alone when the screen turns to a companion (owner, 2027-01-01: "when you click them, it shows
 * their personality"): a few seconds taken from her own personality file. A companion with none waves. The stage calls
 * `tick` every frame, and `pose` after her animation, so the move sits on top of it and lets go by itself.
 */
export interface ArrivalPose {
  readonly group: THREE.Group; readonly seconds: number; readonly active: boolean; readonly cues: readonly ArrivalCue[];
  /** Clips only she needs; the stage loads them for her. */
  readonly clips: readonly string[];
  /** Where she looks now, in the world; null = back to the child. */
  readonly lookAt: THREE.Vector3 | null;
  /** Where its sparks fly from, in the world. */
  readonly focus: THREE.Vector3;
  /** How strongly her fire burns now, 0..1, and how wide her mouth is open. */
  readonly aura: number; readonly mouth: number;
  /** `motion` is the stage's motion dial, 0..1: calm children get the story without the flurry. */
  start(vrm: VRM, motion: number): void;
  tick(dt: number): void;
  pose(): void;
  /** One moment of the move, drawn while loading so its first frame on stage is not a slow one. */
  preview(vrm: VRM): void;
  stop(): void;
  dispose(): void;
}

export const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
export const smooth = (a: number, b: number, t: number) => { const k = clamp01((t - a) / (b - a)); return k * k * (3 - 2 * k); };
/** Up at a, down again at b. */
export const during = (a: number, b: number, t: number, over = 0.35) => smooth(a, a + over, t) * (1 - smooth(b - over, b, t));
/** Grows a little past its size and settles, like something set down. */
export const popIn = (a: number, d: number, t: number) => { const k = clamp01((t - a) / d); return k === 0 ? 0 : 1 + 2.2 * Math.pow(k - 1, 3) + 1.2 * Math.pow(k - 1, 2); };
/** Falls from 1 to 0, then bounces twice, lower each time. */
export const fall = (a: number, d: number, t: number) => { const k = clamp01((t - a) / d); return k < 0.5 ? 1 - 4 * k * k : k < 0.8 ? 0.16 * (1 - Math.pow((k - 0.65) / 0.15, 2)) : 0.04 * (1 - Math.pow((k - 0.9) / 0.1, 2)); };
const NEVER_ZERO = 0.0001;
/** A scale of exactly nothing breaks a prop's own light, so it is never quite nothing. */
export const size = (node: THREE.Object3D, s: number) => node.scale.setScalar(Math.max(NEVER_ZERO, s));

type Side = "right" | "left";
/** What every move shares: its clock, its place beside her, its props, her arms. */
export abstract class ArrivalMove implements ArrivalPose {
  readonly group = new THREE.Group(); abstract readonly seconds: number; readonly cues: readonly ArrivalCue[] = []; readonly clips: readonly string[] = [];
  readonly focus = new THREE.Vector3(); aura = 0; mouth = 0;
  /** The props stand here: beside her, on her right hand's side, a little nearer the child than she is. */
  protected readonly set = new THREE.Group();
  protected vrm: VRM | null = null; protected t = 0; protected motion = 1; private running = false;
  protected readonly look = new THREE.Vector3(); protected looking = false;
  private readonly paints = new Map<string, THREE.MeshStandardMaterial>();
  private readonly scratch = { q: new THREE.Quaternion(), parent: new THREE.Quaternion(), rest: new THREE.Vector3(), aim: new THREE.Vector3() };
  /** Her hands, seen from the move's own group. Read after her animation, so one frame old when drawn. */
  protected readonly hand = { right: new THREE.Vector3(-0.5, 1, 0.3), left: new THREE.Vector3(0.5, 1, 0.3) };

  constructor(x = -0.86, y = -0.1, z = 0.2) { this.set.position.set(x, y, z); this.group.add(this.set); this.group.visible = false; }
  get active() { return this.running; }
  get lookAt() { return this.running && this.looking ? this.look : null; }

  start(vrm: VRM, motion: number): void { this.vrm = vrm; this.t = 0; this.motion = clamp01(motion); this.running = true; this.group.visible = true; this.begin(); this.frame(); }
  tick(dt: number): void { if (!this.running) return; this.t += dt; if (this.t >= this.seconds) this.stop(); else this.frame(); }
  preview(vrm: VRM): void { this.start(vrm, 1); this.t = this.seconds * 0.55; this.frame(); this.pose(); }
  stop(): void { this.running = false; this.looking = false; this.aura = 0; this.mouth = 0; this.group.visible = false; }
  dispose(): void { this.stop(); this.group.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); (Array.isArray(m.material) ? m.material : [m.material]).forEach((one) => one?.dispose()); }); }
  pose(): void {
    if (!this.running || !this.vrm) return;
    this.arms();
    for (const side of ["right", "left"] as const) { const node = this.vrm.humanoid?.getNormalizedBoneNode(`${side}Hand`); if (node) node.getWorldPosition(this.hand[side]).sub(this.group.position); }
  }

  protected begin(): void {}
  protected abstract draw(t: number): void;
  protected arms(): void {}
  private frame(): void {
    if (this.vrm) this.group.position.copy(this.vrm.scene.position);
    this.looking = false; this.focus.copy(this.set.position).add(this.group.position); this.focus.y += 0.45;
    // Whatever is still standing at the end tucks itself away.
    size(this.set, 1 - smooth(this.seconds - 0.4, this.seconds - 0.05, this.t));
    this.draw(this.t);
  }
  /** She looks at a point of the set; a little toward the child, who still sees her face. */
  protected watch(x: number, y: number, z = 0): void { this.looking = true; this.look.set(x, y, z + 0.7).add(this.set.position).add(this.group.position); }
  /** Her arm, by where its two halves point in the room: x is the child's right, z toward the child. Works for bodies built facing either way. */
  protected arm(side: Side, upper: readonly [number, number, number], lower: readonly [number, number, number], weight: number): void {
    if (weight <= 0) return;
    this.aim(`${side}UpperArm`, `${side}LowerArm`, upper, weight); this.aim(`${side}LowerArm`, `${side}Hand`, lower, weight);
  }
  private aim(bone: `${Side}UpperArm` | `${Side}LowerArm`, next: `${Side}LowerArm` | `${Side}Hand`, to: readonly [number, number, number], weight: number): void {
    const node = this.vrm?.humanoid?.getNormalizedBoneNode(bone), tip = this.vrm?.humanoid?.getNormalizedBoneNode(next); if (!node?.parent || !tip) return;
    const { q, parent, rest, aim } = this.scratch;
    node.parent.getWorldQuaternion(parent).invert();
    aim.set(...to).normalize().applyQuaternion(parent); rest.copy(tip.position).normalize();
    node.quaternion.slerp(q.setFromUnitVectors(rest, aim), weight);
  }

  // ---- props ----
  /** One paint per colour, a little lit from inside so a prop reads in the dark arcade. `glow` makes it a lamp. */
  protected paint(color: number, glow = 0.28): THREE.MeshStandardMaterial {
    const key = `${color}:${glow}`; let m = this.paints.get(key);
    if (!m) { m = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: glow, roughness: 0.6 }); this.paints.set(key, m); }
    return m;
  }
  protected put<T extends THREE.Object3D>(parent: THREE.Object3D, node: T, x = 0, y = 0, z = 0): T { node.position.set(x, y, z); parent.add(node); return node; }
  protected mesh(parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh { const m = new THREE.Mesh(geometry, material); m.frustumCulled = false; return this.put(parent, m, x, y, z); }
  protected ball(parent: THREE.Object3D, r: number, color: number, x = 0, y = 0, z = 0, squash: readonly [number, number, number] = [1, 1, 1], glow?: number): THREE.Mesh { const m = this.mesh(parent, new THREE.SphereGeometry(r, 24, 16).scale(...squash), this.paint(color, glow), x, y, z); return m; }
  /** Two eyes with a light in them, the way the girls draw them. */
  protected eyes(parent: THREE.Object3D, apart: number, r: number, y: number, z: number): THREE.Group {
    const g = this.put(parent, new THREE.Group(), 0, y, z);
    for (const s of [-1, 1]) { this.ball(g, r, 0x1a1428, s * apart, 0, 0, [1, 1.15, 0.5], 0); this.ball(g, r * 0.35, 0xffffff, s * apart + r * 0.3, r * 0.4, r * 0.45, [1, 1, 0.5], 0.8); }
    return g;
  }
  protected star(r: number, depth = 0.02): THREE.BufferGeometry {
    const s = new THREE.Shape(); for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2 + Math.PI / 2, d = i % 2 ? r * 0.5 : r; if (i) s.lineTo(Math.cos(a) * d, Math.sin(a) * d); else s.moveTo(Math.cos(a) * d, Math.sin(a) * d); }
    return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelSize: r * 0.1, bevelThickness: r * 0.1, bevelSegments: 3 }).center();
  }
}
