import * as THREE from "three";
import { add, addCrownFitAnchor, mat, rod } from "./christmasAccessories";

// Kimono set (owner, 2026-12-02: both girls keep asking for a kimono). Hair pieces built in code like the Christmas
// headwear: drawn around the crown's band (radius 0.105 at y = 0, front toward -Z), worn with the crown's fit. A new
// garment shape needs a licensed clothing file and a human review (docs/WARDROBE_CONTENT_PIPELINE.md); the kimono
// itself is the approved ribbon dress printed in code (kimonoGarment.ts). These are what it is worn with: a sakura
// hairpin, a dancer's fan clip and a festival fox mask.

export const KIMONO_ACCESSORY_IDS = ["sakura-pin", "fan-clip", "fox-mask"] as const;
export type KimonoAccessoryId = typeof KIMONO_ACCESSORY_IDS[number];

const SAKURA = () => mat(0xffb7d0, { roughness: 0.55, emissive: 0xff6fa3, emissiveIntensity: 0.12 });
const BLOSSOM_HEART = () => mat(0xffe08a, { emissive: 0xc77d00, emissiveIntensity: 0.3 });
const GOLD = () => mat(0xffc83d, { emissive: 0x8a4b00, emissiveIntensity: 0.25, metalness: 0.6, roughness: 0.3 });
const SCARLET = () => mat(0xd8283a, { roughness: 0.5 });
const PORCELAIN = () => mat(0xfaf7f2, { roughness: 0.45 });
const INK = () => mat(0x241a2e, { roughness: 0.5 });

/** A group placed at `at`, turned so its front (-Z) faces `turnY` around her head, for pieces drawn face-on. */
function facing(group: THREE.Group, at: [number, number, number], turnY: number, tilt = 0): THREE.Group {
  const part = new THREE.Group();
  part.position.set(...at);
  part.rotation.set(0, turnY, tilt);
  group.add(part);
  return part;
}

/** One five-petal cherry blossom in its own plane, facing -Z. */
function blossom(group: THREE.Group, at: [number, number, number], radius: number) {
  const flower = new THREE.Group();
  flower.position.set(...at);
  const petal = SAKURA();
  for (let i = 0; i < 5; i += 1) {
    const turn = (i / 5) * Math.PI * 2;
    add(flower, new THREE.SphereGeometry(radius * 0.55, 10, 8), petal,
      [Math.sin(turn) * radius * 0.62, Math.cos(turn) * radius * 0.62, 0], [0, 0, -turn], [0.75, 1, 0.3]);
  }
  add(flower, new THREE.SphereGeometry(radius * 0.26, 8, 6), BLOSSOM_HEART(), [0, 0, -radius * 0.12]);
  group.add(flower);
}

const BUILDERS: Record<KimonoAccessoryId, (group: THREE.Group) => void> = {
  // Kanzashi: a cluster of blossoms above one temple, with short strands of gold petals hanging beside her ear.
  "sakura-pin": (g) => {
    const cluster = facing(g, [0.11, -0.05, -0.04], -0.85);
    blossom(cluster, [0, 0, 0], 0.036);
    blossom(cluster, [0.03, 0.034, 0.01], 0.028);
    blossom(cluster, [-0.034, 0.03, 0.012], 0.026);
    blossom(cluster, [0.004, -0.04, 0.008], 0.022);
    // Strands hang down and slightly out, over her hair rather than into it.
    const gold = GOLD();
    for (const [dz, length] of [[-0.022, 0.07], [0, 0.09], [0.022, 0.07]] as const) {
      const top = new THREE.Vector3(0.122, -0.085, -0.035 + dz);
      const bottom = top.clone().add(new THREE.Vector3(0.02, -length, 0));
      rod(g, top, bottom, 0.0025, gold);
      const tip = facing(g, [bottom.x + 0.002, bottom.y - 0.008, bottom.z], -Math.PI / 2);
      blossom(tip, [0, 0, 0], 0.012);
    }
  },
  // A dancer's folding fan tucked in her hair: red and white paper over gold ribs, opened like a half sun.
  "fan-clip": (g) => {
    const fan = facing(g, [-0.105, -0.035, 0.005], 0.8, 0.7);
    const ribs = 10, spread = Math.PI * 0.8, start = Math.PI / 2 - spread / 2;
    const red = mat(0xd8283a, { roughness: 0.55, side: THREE.DoubleSide });
    const white = mat(0xfff4f4, { roughness: 0.6, side: THREE.DoubleSide });
    for (let i = 0; i < ribs; i += 1) {
      const leaf = new THREE.Mesh(new THREE.RingGeometry(0.026, 0.082, 3, 1, start + (spread * i) / ribs, spread / ribs), i % 2 ? white : red);
      fan.add(leaf);
    }
    const gold = GOLD();
    for (let i = 0; i <= ribs; i += 1) {
      const turn = start + (spread * i) / ribs;
      rod(fan, new THREE.Vector3(0, 0, -0.002), new THREE.Vector3(Math.cos(turn) * 0.084, Math.sin(turn) * 0.084, -0.002), 0.0022, gold);
    }
    add(fan, new THREE.SphereGeometry(0.011, 10, 8), gold, [0, 0, -0.003]);
    blossom(fan, [0, 0.008, -0.01], 0.016);
  },
  // A festival fox mask worn pushed to the side of her head, the way it is worn with a summer yukata.
  "fox-mask": (g) => {
    const mask = facing(g, [0.122, -0.04, -0.005], -0.8, -0.25);
    const face = PORCELAIN(), red = SCARLET(), ink = INK();
    add(mask, new THREE.SphereGeometry(0.06, 20, 14), face, [0, 0, 0], undefined, [1, 1.05, 0.42]);
    add(mask, new THREE.ConeGeometry(0.028, 0.042, 16), face, [0, -0.02, -0.03], [-Math.PI / 2 - 0.35, 0, 0], [1, 1, 0.8]);
    add(mask, new THREE.SphereGeometry(0.0065, 8, 6), ink, [0, -0.027, -0.05]);
    for (const side of [-1, 1]) {
      add(mask, new THREE.ConeGeometry(0.026, 0.06, 4), face, [side * 0.036, 0.06, 0.004], [0, 0, side * -0.35]);
      add(mask, new THREE.ConeGeometry(0.015, 0.038, 4), red, [side * 0.035, 0.056, -0.009], [0, 0, side * -0.35]);
      add(mask, new THREE.SphereGeometry(0.011, 10, 6), red, [side * 0.022, 0.012, -0.024], [0, side * 0.35, side * 0.5], [1.5, 0.45, 0.4]);
      add(mask, new THREE.SphereGeometry(0.009, 8, 6), red, [side * 0.03, -0.016, -0.023], [0, side * 0.4, side * -0.35], [1.6, 0.35, 0.4]);
    }
    add(mask, new THREE.SphereGeometry(0.008, 8, 6), red, [0, 0.036, -0.022], undefined, [0.6, 1.4, 0.5]);
  },
};

export function isKimonoAccessory(id: string): id is KimonoAccessoryId {
  return (KIMONO_ACCESSORY_IDS as readonly string[]).includes(id);
}

/** Builds one kimono piece with the crown's invisible fit anchor. */
export function buildKimonoAccessory(id: KimonoAccessoryId, group: THREE.Group): void {
  addCrownFitAnchor(group);
  BUILDERS[id](group);
}
