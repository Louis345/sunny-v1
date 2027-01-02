import * as THREE from "three";
import type { VRM } from "@pixiv/three-vrm";
import { playSynth, tone } from "../../utils/gameSfx";
import { puff } from "./poolSound";

/**
 * Dances (owner, 2027-01-01: "give each character their own things"). A dance is one data file in dances/: where her
 * hands, feet, hips, chest and head are on a beat, and the music it is danced to. It holds no code. `bakeDance` bends
 * the arms and legs to get there, so one dance fits a tall body and a small one, and a planted foot stays planted.
 *
 * Everything is from the dancer's own side: x is towards HER left, y is up, z is forwards (towards the child).
 * - hands: from that hand's shoulder, in arm lengths ([0, 1, 0] is straight up, [0.15, -0.95, 0.08] hangs down);
 * - feet: from where that foot stands, in leg lengths; hips: from where they are when she stands, in leg lengths;
 * - chest, pelvis, head: degrees [forwards, towards her left, leaning to her left]; turn: the whole body, in degrees.
 * A move names only what changes; the rest stays as it was. "sharp" snaps there and holds, "even" keeps one speed (a walk), otherwise it glides.
 */
type Triple = readonly [number, number, number];
type Channels = { leftHand: Triple; rightHand: Triple; leftFoot: Triple; rightFoot: Triple; hips: Triple; chest: Triple; pelvis: Triple; head: Triple; turn: number; bob: number; fists: number };
export type DanceMove = { at: number; how?: "smooth" | "sharp" | "even" } & Partial<Channels>;
/** One letter or note is half a beat; each line repeats until the dance ends. "x" sounds, "-" rests. */
export type DanceBeat = { kick: string; clap: string; hat: string; notes: readonly string[]; voice?: "sine" | "triangle" | "square" | "sawtooth" };
export type Dance = { id: string; for: string; style: string; why: string; bpm: number; beat: DanceBeat; moves: readonly DanceMove[] };

const STAND: Channels = { leftHand: [0.15, -0.95, 0.08], rightHand: [-0.15, -0.95, 0.08], leftFoot: [0, 0, 0], rightFoot: [0, 0, 0], hips: [0, 0, 0], chest: [0, 0, 0], pelvis: [0, 0, 0], head: [0, 0, 0], turn: 0, bob: 0, fists: 0.25 };
export const DANCE_FILES: ReadonlyMap<string, Dance> = new Map(Object.values(import.meta.glob<Dance>("./dances/*.json", { eager: true, import: "default" })).map((dance) => [dance.for, dance]));
export const danceSeconds = (dance: Dance): number => ((dance.moves.at(-1)?.at ?? 0) * 60) / dance.bpm;

const inBox = (value: unknown, low: Triple, high: Triple) => Array.isArray(value) && value.length === 3 && value.every((v, i) => typeof v === "number" && v >= low[i] && v <= high[i]);
const LIMITS: Record<Exclude<keyof Channels, "turn" | "bob" | "fists">, [Triple, Triple]> = {
  leftHand: [[-1, -1, -1], [1, 1, 1]], rightHand: [[-1, -1, -1], [1, 1, 1]], leftFoot: [[-0.5, 0, -0.9], [0.9, 0.9, 0.9]], rightFoot: [[-0.9, 0, -0.9], [0.5, 0.9, 0.9]],
  hips: [[-0.5, -0.6, -0.5], [0.5, 0.35, 0.5]], chest: [[-35, -60, -35], [60, 60, 35]], pelvis: [[-30, -45, -25], [30, 45, 25]], head: [[-40, -70, -35], [40, 70, 35]],
};
/** Everything wrong with a dance, in words; empty when it may be danced. */
export function danceProblems(dance: Dance): string[] {
  const wrong: string[] = [], seconds = danceSeconds(dance);
  if (!/^[a-z0-9-]{3,40}$/.test(dance.id) || !dance.for || !dance.style?.trim()) wrong.push("needs an id, a dancer and a style");
  if ((dance.why?.trim().length ?? 0) < 12) wrong.push("does not say why it fits her");
  if (!(dance.bpm >= 50 && dance.bpm <= 180)) wrong.push("bpm is not 50 to 180");
  if (!(seconds >= 10 && seconds <= 16)) wrong.push(`lasts ${seconds.toFixed(1)} s, not 10 to 16`);
  if (dance.moves[0]?.at !== 0) wrong.push("does not start at beat 0");
  dance.moves.forEach((move, index) => {
    if (index && !(move.at - dance.moves[index - 1].at >= 0.25)) wrong.push(`move ${index} is not at least a quarter beat after the one before`);
    for (const [name, [low, high]] of Object.entries(LIMITS) as Array<[keyof typeof LIMITS, [Triple, Triple]]>) {
      if (move[name] && !inBox(move[name], low, high)) wrong.push(`move ${index}: ${name} is out of reach`);
      else if (move[name] && name.endsWith("Hand") && Math.hypot(...move[name]!) > 1.05) wrong.push(`move ${index}: ${name} is further than her arm`);
    }
    if (move.bob !== undefined && !(move.bob >= 0 && move.bob <= 0.15)) wrong.push(`move ${index}: bob is not 0 to 0.15`);
    if (move.fists !== undefined && !(move.fists >= 0 && move.fists <= 1)) wrong.push(`move ${index}: fists is not 0 to 1`);
  });
  if ((dance.moves.findLast((move) => move.turn !== undefined)?.turn ?? 0) % 360 !== 0) wrong.push("ends without facing the child");
  const { kick, clap, hat, notes } = dance.beat;
  if (![kick, clap, hat].every((line) => /^[x-]{1,32}$/.test(line))) wrong.push("a drum line is not x and -");
  if (!notes.length || notes.length > 64 || !notes.every((note) => note === "-" || /^[A-G]#?[2-6]$/.test(note))) wrong.push("a note is not one we can play");
  return wrong;
}

/** The pose at a beat: every channel, between the move before and the move after. */
function poseAt(moves: readonly Required<DanceMove>[], beat: number): Channels {
  let i = 0; while (i < moves.length - 2 && moves[i + 1].at <= beat) i++;
  const a = moves[i], b = moves[Math.min(i + 1, moves.length - 1)], span = b.at - a.at, raw = span > 0 ? Math.min(1, Math.max(0, (beat - a.at) / span)) : 1;
  const x = b.how === "sharp" ? Math.min(1, raw / 0.35) : raw, q = b.how === "even" ? raw : x * x * (3 - 2 * x), mix = (p: number, r: number) => p + (r - p) * q;
  return Object.fromEntries((Object.keys(STAND) as Array<keyof Channels>).map((key) => { const p = a[key], r = b[key]; return [key, typeof p === "number" ? mix(p, r as number) : (p as Triple).map((v, k) => mix(v, (r as Triple)[k]))]; })) as unknown as Channels;
}

const FPS = 30, RAD = Math.PI / 180, UP = new THREE.Vector3(0, 1, 0);
const TORSO = ["spine", "chest", "upperChest"], ARM = { left: 1, right: -1 } as const;
const FINGERS = ["Index", "Middle", "Ring", "Little"].flatMap((finger) => ["Proximal", "Intermediate", "Distal"].map((joint) => `${finger}${joint}`));
const turned = ([forwards, left, lean]: Triple, share = 1) => new THREE.Quaternion().setFromEuler(new THREE.Euler(forwards * share * RAD, left * share * RAD, -lean * share * RAD, "YXZ"));
/** The rotation that takes one limb direction, with its elbow or knee pointing one way, to another. */
function aim(from: THREE.Vector3, fromPole: THREE.Vector3, to: THREE.Vector3, toPole: THREE.Vector3): THREE.Quaternion {
  const basis = (dir: THREE.Vector3, pole: THREE.Vector3) => { const x = dir.clone().normalize(), y = pole.clone().addScaledVector(x, -pole.dot(x)).normalize(); return new THREE.Matrix4().makeBasis(x, y, x.clone().cross(y)); };
  return new THREE.Quaternion().setFromRotationMatrix(basis(to, toPole).multiply(basis(from, fromPole).transpose()));
}
/** Where the elbow or knee goes so that the limb's end reaches its target. Out of reach: as far as it goes. */
function bend(root: THREE.Vector3, target: THREE.Vector3, upper: number, lower: number, pole: THREE.Vector3) {
  const line = target.clone().sub(root), far = Math.min((upper + lower) * 0.999, Math.max(Math.abs(upper - lower) * 1.05 + 0.02 * upper, line.length())), dir = line.normalize();
  const along = (upper * upper - lower * lower + far * far) / (2 * far), out = Math.sqrt(Math.max(0, upper * upper - along * along));
  const side = pole.clone().addScaledVector(dir, -pole.dot(dir)).normalize(), joint = root.clone().addScaledVector(dir, along).addScaledVector(side, out), end = root.clone().addScaledVector(dir, far);
  return { upper: joint.clone().sub(root), lower: end.sub(joint), side };
}

/** Her dance as a movement for this one body. Null when the body has no skeleton we know. */
export function bakeDance(dance: Dance, vrm: VRM): THREE.AnimationClip | null {
  const node = (name: string) => vrm.humanoid?.getNormalizedBoneNode(name as never) ?? null;
  const needed = ["hips", ...(["left", "right"] as const).flatMap((s) => ["UpperArm", "LowerArm", "Hand", "UpperLeg", "LowerLeg", "Foot"].map((b) => s + b))];
  if (needed.some((name) => !node(name))) { console.warn(` 🎮 [arena] [dance] [no-skeleton] dance=${dance.id}`); return null; }
  // The older kind of body looks the other way: it is danced facing us, then every turn and step is mirrored back.
  const old = node("leftLowerArm")!.position.x < 0, flip = old ? -1 : 1;
  const names = [...needed, ...TORSO, "neck", "head", "leftShoulder", "rightShoulder"].filter(node), nameOf = new Map(names.map((name) => [node(name)!, name]));
  const offset = (name: string) => { const p = node(name)!.position; return new THREE.Vector3(p.x * flip, p.y, p.z * flip); };
  const parentOf = (name: string) => { let up = node(name)!.parent; while (up && !nameOf.has(up)) up = up.parent; return up ? nameOf.get(up)! : null; };
  const rest = (name: string): THREE.Vector3 => { const parent = parentOf(name); return parent ? rest(parent).add(offset(name)) : offset(name); };
  const parents = new Map(names.map((name) => [name, parentOf(name)])), offsets = new Map(names.map((name) => [name, offset(name)]));
  const limb = (s: string, a: string, b: string, c: string) => ({ a: s + a, b: s + b, c: s + c, up: offsets.get(s + b)!, low: offsets.get(s + c)! });
  const leg = offsets.get("leftLowerLeg")!.length() + offsets.get("leftFoot")!.length(), arm = offsets.get("leftLowerArm")!.length() + offsets.get("leftHand")!.length();
  const standing = { left: rest("leftFoot"), right: rest("rightFoot") }, torso = TORSO.filter(node), neck = ["neck", "head"].filter(node);
  const full: Required<DanceMove>[] = []; let last = STAND;
  for (const move of dance.moves) { last = { ...last, ...move }; full.push({ ...last, at: move.at, how: move.how ?? "smooth" }); }

  const seconds = danceSeconds(dance), count = Math.round(seconds * FPS), times = Array.from({ length: count + 1 }, (_, i) => (i / count) * seconds);
  const tracks = new Map<string, number[]>(), hipsAt: number[] = [], fists: number[] = [];
  for (const time of times) {
    const beat = (time * dance.bpm) / 60, pose = poseAt(full, beat), yaw = new THREE.Quaternion().setFromAxisAngle(UP, pose.turn * RAD);
    const world = new Map<string, THREE.Quaternion>(), place = new Map<string, THREE.Vector3>();
    const put = (name: string, rotation: THREE.Quaternion) => {
      const parent = parents.get(name), turn = parent ? world.get(parent)!.clone().invert().multiply(rotation) : rotation;
      if (parent && !place.has(name)) where(name);
      world.set(name, rotation); (tracks.get(name) ?? tracks.set(name, []).get(name)!).push(turn.x * flip, turn.y, turn.z * flip, turn.w);
    };
    const where = (name: string): THREE.Vector3 => { const parent = parents.get(name)!; const at = offsets.get(name)!.clone().applyQuaternion(world.get(parent)!).add(place.get(parent)!); place.set(name, at); return at; };
    const dip = pose.bob * (0.5 + 0.5 * Math.cos(beat * 2 * Math.PI));
    const moved = new THREE.Vector3(pose.hips[0], pose.hips[1] - dip, pose.hips[2]).multiplyScalar(leg).applyQuaternion(yaw);
    place.set("hips", offsets.get("hips")!.clone().add(moved)); hipsAt.push(node("hips")!.position.x + moved.x * flip, node("hips")!.position.y + moved.y, node("hips")!.position.z + moved.z * flip);
    put("hips", yaw.clone().multiply(turned(pose.pelvis)));
    // The chest is where the file says, seen from the body, however the pelvis swings under it.
    torso.forEach((name, i) => put(name, yaw.clone().multiply(turned(pose.pelvis).slerp(turned(pose.chest), (i + 1) / torso.length))));
    neck.forEach((name, i) => put(name, yaw.clone().multiply(turned(torso.length ? pose.chest : pose.pelvis).slerp(turned(pose.head), (i + 1) / neck.length))));
    for (const side of ["left", "right"] as const) {
      const s = ARM[side]; if (parents.has(`${side}Shoulder`)) put(`${side}Shoulder`, world.get(parents.get(`${side}Shoulder`)!)!.clone());
      const hand = new THREE.Vector3(...pose[`${side}Hand`]).multiplyScalar(arm).applyQuaternion(yaw), a = limb(side, "UpperArm", "LowerArm", "Hand"), shoulder = where(a.a);
      const elbow = bend(shoulder, shoulder.clone().add(hand), a.up.length(), a.low.length(), new THREE.Vector3(s * 0.5, -0.7, -0.9).applyQuaternion(yaw)), back = new THREE.Vector3(0, 0, -1);
      put(a.a, aim(a.up, back, elbow.upper, elbow.side)); const fore = aim(a.low, back, elbow.lower, elbow.side); put(a.b, fore); put(a.c, fore.clone());
      const lift = pose[`${side}Foot`], foot = standing[side].clone().add(new THREE.Vector3(...lift).multiplyScalar(leg)).applyQuaternion(yaw), l = limb(side, "UpperLeg", "LowerLeg", "Foot"), ahead = new THREE.Vector3(0, 0, 1);
      const knee = bend(where(l.a), foot, l.up.length(), l.low.length(), new THREE.Vector3(s * 0.15, 0, 1).applyQuaternion(yaw));
      put(l.a, aim(l.up, ahead, knee.upper, knee.side)); put(l.b, aim(l.low, ahead, knee.lower, knee.side));
      put(l.c, yaw.clone().multiply(turned([Math.min(40, lift[1] * 110), s * 8, 0])));
    }
    fists.push(pose.fists);
  }
  const clip: THREE.KeyframeTrack[] = [new THREE.VectorKeyframeTrack(`${node("hips")!.name}.position`, times, hipsAt)];
  for (const [name, values] of tracks) clip.push(new THREE.QuaternionKeyframeTrack(`${node(name)!.name}.quaternion`, times, values));
  for (const side of ["left", "right"] as const) for (const finger of FINGERS) {
    const joint = node(side + finger); if (!joint) continue;
    clip.push(new THREE.QuaternionKeyframeTrack(`${joint.name}.quaternion`, times, fists.flatMap((fist) => { const q = turned([0, 0, ARM[side] * fist * 85]); return [0, 0, q.z * flip, q.w]; })));
  }
  return new THREE.AnimationClip("dance", seconds, clip);
}

const SEMITONES: Record<string, number> = { C: 0, "C#": 1, D: 2, "D#": 3, E: 4, F: 5, "F#": 6, G: 7, "G#": 8, A: 9, "A#": 10, B: 11 };
const pitch = (note: string) => 440 * 2 ** ((SEMITONES[note.slice(0, -1)] + 12 * (Number(note.at(-1)) - 4) - 9) / 12);
/** Her music, from now until the dance ends. Returns how to stop it early. */
export function playDanceBeat(dance: Dance): () => void {
  let stop = () => {};
  playSynth(`dance-${dance.id}`, (context, out) => {
    const own = context.createGain(); own.connect(out); stop = () => own.disconnect();
    const half = 30 / dance.bpm, steps = Math.min(200, Math.round(danceSeconds(dance) / half)), { kick, clap, hat, notes, voice } = dance.beat;
    for (let i = 0; i < steps; i++) {
      const at = i * half, note = notes[i % notes.length];
      if (kick[i % kick.length] === "x") tone(context, own, 130, at, 0.2, 0.4, "sine", 46);
      if (clap[i % clap.length] === "x") puff(context, own, at, 0.14, 0.28, 2400, 1100);
      if (hat[i % hat.length] === "x") puff(context, own, at, 0.05, 0.1, 9000, 7000);
      if (note !== "-") tone(context, own, pitch(note), at, half * 1.7, voice === "square" || voice === "sawtooth" ? 0.06 : 0.16, voice ?? "triangle");
    }
  });
  return () => stop();
}
