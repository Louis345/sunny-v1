import * as THREE from "three";
import { chainLayout, type DoorChain } from "./doorChains";
import { DOOR_LOOK, type DoorDomain } from "./subjectDoorArt";

type Falling = { mesh: THREE.Mesh; v: THREE.Vector3; spin: THREE.Vector3; age: number };
type Strand = { domain: DoorDomain; color: number; per: number; need: number; next: number; owed: number; links: Array<THREE.Mesh | null> };
export type DoorChainHooks = {
  /** A spray of sparks at a point in the hallway (the scene's own burst). */
  burst(at: THREE.Vector3, color: number, count: number, speed: number, life: number): void;
  clink(step: number): void;
  chainFall(): void;
};

const SPAN = 2.8, TOP = 2.9, BOTTOM = 0.4, Z = 0.27, STEP_S = 0.26;

/**
 * The chains on her big door (doorChains.ts is the rule; this draws it): a ring for each right answer still needed,
 * in rows across the door in each subject door's colour. drop() pops the links she just earned, one at a time.
 */
export class DoorChainLinks {
  private readonly strands: Strand[] = [];
  private readonly falling: Falling[] = [];
  private readonly made: Array<THREE.BufferGeometry | THREE.Material> = [];
  private dropping = false; private wait = 0; private step = 0;
  private done: (() => void) | null = null;

  private readonly hooks: DoorChainHooks;

  constructor(door: THREE.Group, chains: DoorChain[], hooks: DoorChainHooks) {
    this.hooks = hooks;
    const rows = chains.reduce((sum, chain) => sum + chainLayout(chain.need).chains, 0), gap = Math.min(0.36, (TOP - BOTTOM) / Math.max(1, rows));
    let row = 0;
    for (const chain of chains) {
      const { chains: count, per } = chainLayout(chain.need), color = new THREE.Color(DOOR_LOOK[chain.domain].color).getHex();
      const r = Math.min(0.13, (SPAN / per) * 0.42), geo = new THREE.TorusGeometry(r, r * 0.3, 10, 20);
      const mat = new THREE.MeshStandardMaterial({ color, metalness: 0.75, roughness: 0.3, emissive: color, emissiveIntensity: 0.2 });
      this.made.push(geo, mat);
      const gone = chain.need - chain.left, links: Array<THREE.Mesh | null> = [];
      for (let j = 0; j < chain.need; j++) {
        if (j < gone) { links.push(null); continue; }
        const strand = Math.floor(j / per), i = j % per, q = per > 1 ? i / (per - 1) : 0.5;
        const y = (TOP + BOTTOM) / 2 + ((rows - 1) / 2 - (row + strand)) * gap, tilt = ((row + strand) % 2 ? 1 : -1) * 0.05;
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set((q - 0.5) * SPAN, y + tilt * (q - 0.5) * 2 - Math.sin(Math.PI * q) * 0.05, Z);
        mesh.scale.set(1.3, 1, 1); mesh.rotation.x = i % 2 ? 0.95 : 0; mesh.castShadow = true; // every link shows as its own ring
        door.add(mesh); links.push(mesh);
      }
      this.strands.push({ domain: chain.domain, color, per, need: chain.need, next: gone, owed: chain.drop, links });
      row += count;
    }
  }

  /** The links she earned fall now, one at a time; then done. With nothing owed, or no motion, done at once. */
  drop(done: () => void, still = false): void {
    if (still) { for (const strand of this.strands) while (strand.owed > 0) { strand.links[strand.next]?.removeFromParent(); strand.links[strand.next] = null; strand.next += 1; strand.owed -= 1; } }
    if (!this.strands.some((strand) => strand.owed > 0)) { done(); return; }
    this.dropping = true; this.wait = 0.35; this.step = 0; this.done = done;
  }

  update(dt: number): void {
    if (this.dropping) {
      this.wait -= dt;
      // Bounded: at most one link a frame, and no more than the links owed.
      if (this.wait <= 0) {
        const strand = this.strands.find((candidate) => candidate.owed > 0);
        if (strand) { this.pop(strand); this.wait = STEP_S; }
        else { this.dropping = false; const done = this.done; this.done = null; done?.(); }
      }
    }
    for (let i = this.falling.length - 1; i >= 0; i--) {
      const link = this.falling[i]; link.age += dt;
      link.v.y -= 9.8 * dt; link.mesh.position.addScaledVector(link.v, dt);
      link.mesh.rotation.x += link.spin.x * dt; link.mesh.rotation.y += link.spin.y * dt; link.mesh.rotation.z += link.spin.z * dt;
      if (link.mesh.position.y < 0.06) { link.mesh.position.y = 0.06; link.v.y *= -0.3; link.v.x *= 0.6; link.v.z *= 0.6; link.spin.multiplyScalar(0.5); }
      if (link.age > 2.4) link.mesh.scale.multiplyScalar(Math.max(0, 1 - dt * 3));
      if (link.age > 3.4) { link.mesh.removeFromParent(); this.falling.splice(i, 1); }
    }
  }

  private pop(strand: Strand): void {
    const j = strand.next, mesh = strand.links[j];
    strand.links[j] = null; strand.next += 1; strand.owed -= 1;
    if (!mesh) return;
    const at = mesh.getWorldPosition(new THREE.Vector3());
    this.falling.push({ mesh, v: new THREE.Vector3((Math.random() - 0.5) * 1.6, 1.6 + Math.random() * 1.4, 0.9 + Math.random() * 1.2), spin: new THREE.Vector3(Math.random() * 9, Math.random() * 9, Math.random() * 9), age: 0 });
    this.hooks.burst(at, strand.color, 14, 1.3, 0.6); this.hooks.burst(at, 0xffffff, 6, 0.9, 0.4);
    this.hooks.clink(this.step++);
    // The last link of a chain (or of the subject): the whole chain is gone.
    if ((j + 1) % strand.per === 0 || j + 1 === strand.need) { this.hooks.chainFall(); this.hooks.burst(at, strand.color, 60, 2.4, 1.1); }
  }

  dispose(): void {
    for (const strand of this.strands) for (const mesh of strand.links) mesh?.removeFromParent();
    for (const link of this.falling) link.mesh.removeFromParent();
    this.made.forEach((thing) => thing.dispose());
  }
}
