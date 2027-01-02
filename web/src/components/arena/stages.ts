import * as THREE from "three";

/**
 * Stages (owner, 2027-01-01: "the AI would create different stages"). A stage is one data file in skins/: colours, and
 * things standing around the companions. It holds no code, so a new one can be added by an AI with nobody watching:
 * `stageProblems` is what it must pass, and the scorecard (src/server/faceOffScore.ts) decides whether it stays.
 */
const SHAPES = {
  box: () => new THREE.BoxGeometry(1, 1, 1), sphere: () => new THREE.SphereGeometry(0.5, 24, 16), cone: () => new THREE.ConeGeometry(0.5, 1, 24),
  cylinder: () => new THREE.CylinderGeometry(0.5, 0.5, 1, 24), ring: () => new THREE.TorusGeometry(0.45, 0.08, 12, 40), gem: () => new THREE.OctahedronGeometry(0.5),
  star: () => {
    const shape = new THREE.Shape();
    for (let i = 0; i < 10; i++) { const r = i % 2 ? 0.22 : 0.5, a = Math.PI / 2 + (i * Math.PI) / 5; shape[i ? "lineTo" : "moveTo"](Math.cos(a) * r, Math.sin(a) * r); }
    return new THREE.ExtrudeGeometry(shape, { depth: 0.12, bevelEnabled: false });
  },
} as const;
const MOVES = ["still", "float", "spin", "sway"] as const;
/** `size` is how big it is, in metres (a companion is about 1.5); `stretch` makes it taller or wider. */
export type StageProp = { shape: keyof typeof SHAPES; color: number; at: readonly [number, number, number]; size: number; stretch?: readonly [number, number, number]; glow?: number; move?: (typeof MOVES)[number] };
export type ArenaStage = {
  id: string; name: string; sky: number; fog: number; floor: number; ring: number; crowd: number; screen: string; bloom: number;
  /** What in her record this stage was made for (Law 11). */
  why: string;
  props?: readonly StageProp[];
  /** The scorecard's rule took it out. The file stays, so the same idea is not made again. */
  retired?: boolean;
};

const MOST_PROPS = 40;
const colour = (value: unknown) => Number.isInteger(value) && (value as number) >= 0 && (value as number) <= 0xffffff;
const between = (value: unknown, low: number, high: number) => typeof value === "number" && value >= low && value <= high;
/** Where nothing may stand: the companions and everything between them and the camera, and the big screen behind them. */
const CLEAR = [{ x: 3, y: [0, 6], z: [-2, 99] }, { x: 3.5, y: [2.5, 5.9], z: [-4.6, 99] }] as const;

/** Everything wrong with a stage, in words; empty when it may be played. */
export function stageProblems(stage: ArenaStage): string[] {
  const wrong: string[] = [], props = stage.props ?? [];
  if (!/^[a-z0-9-]{3,40}$/.test(stage.id) || !stage.name?.trim()) wrong.push("needs an id and a name");
  if ((stage.why?.trim().length ?? 0) < 12) wrong.push("does not say why it was made");
  for (const key of ["sky", "fog", "floor", "ring", "crowd"] as const) if (!colour(stage[key])) wrong.push(`${key} is not a colour`);
  if (!/^#[0-9a-f]{6}$/i.test(stage.screen)) wrong.push("screen is not a colour");
  if (!between(stage.bloom, 0, 1)) wrong.push("bloom is not 0 to 1");
  if (props.length > MOST_PROPS) wrong.push(`more than ${MOST_PROPS} things`);
  else props.forEach((prop, index) => {
    const grow = prop.stretch ?? [1, 1, 1];
    if (!(prop.shape in SHAPES) || !colour(prop.color) || (prop.move && !MOVES.includes(prop.move)) || !between(prop.glow ?? 0, 0, 1) || !between(prop.size, 0.05, 6)
      || grow.length !== 3 || !grow.every((value) => between(value, 0.1, 6)) || prop.at?.length !== 3 || !prop.at.every((value) => between(value, -30, 30))) { wrong.push(`thing ${index} is not one we can draw`); return; }
    const [x, y, z] = prop.at, reach = (prop.size / 2) * Math.max(...grow) + 0.25; // it may float or turn
    if (CLEAR.some((room) => Math.abs(x) - reach < room.x && y + reach > room.y[0] && y - reach < room.y[1] && z + reach > room.z[0] && z - reach < room.z[1])) wrong.push(`thing ${index} stands in front of the companions or the screen`);
  });
  return wrong;
}

export type StageSet = { group: THREE.Group; frame(seconds: number): void; dispose(): void };
/** Puts a stage's things in the world. */
export function buildProps(props: readonly StageProp[] = []): StageSet {
  const group = new THREE.Group();
  for (const prop of props.slice(0, MOST_PROPS)) {
    const mesh = new THREE.Mesh(SHAPES[prop.shape](), new THREE.MeshStandardMaterial({ color: prop.color, emissive: prop.color, emissiveIntensity: (prop.glow ?? 0) * 0.8, roughness: 0.5 }));
    mesh.position.set(...prop.at); mesh.scale.set(...(prop.stretch ?? [1, 1, 1])).multiplyScalar(prop.size); group.add(mesh);
  }
  return {
    group,
    frame: (seconds) => group.children.forEach((mesh, i) => {
      const { move = "still", at } = props[i];
      if (move === "float") mesh.position.y = at[1] + Math.sin(seconds * 1.2 + i) * 0.2;
      if (move === "spin") mesh.rotation.y = seconds * 0.8 + i;
      if (move === "sway") mesh.rotation.z = Math.sin(seconds + i) * 0.12;
    }),
    dispose: () => group.children.forEach((child) => { const mesh = child as THREE.Mesh<THREE.BufferGeometry, THREE.Material>; mesh.geometry.dispose(); mesh.material.dispose(); }),
  };
}

/** The stage for her next battle: the one she has seen least; between equals, the one seen longest ago. `seen` is her battles, oldest first. */
export function nextStage<T extends Pick<ArenaStage, "id" | "retired">>(stages: readonly T[], seen: readonly string[]): T {
  const open = stages.filter((stage) => !stage.retired), pool = open.length ? open : stages, fresh = pool.filter((stage) => stage.id !== seen.at(-1));
  const times = (id: string) => seen.filter((other) => other === id).length;
  return [...(fresh.length ? fresh : pool)].sort((a, b) => times(a.id) - times(b.id) || seen.lastIndexOf(a.id) - seen.lastIndexOf(b.id) || a.id.localeCompare(b.id))[0];
}
