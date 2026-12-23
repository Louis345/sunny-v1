import { describe, expect, it } from "vitest";
import * as THREE from "three";
import type { VRM } from "@pixiv/three-vrm";
import { borrow } from "../components/arena/swimPool";
import { celebrate } from "../components/arena/bodies";
import { asContestant } from "../components/arena/faceOffEntry";
import { cheer, cheerReady, newPractice, newRace, POOL_LENGTH, practiceStep, practiceTap, raceStep, refereeFor, type Race } from "../components/arena/swimRules";

/**
 * The swim race (owner, 2026-12-23: "how does the system determine who wins"). It used to be two random speeds, so the
 * star was luck. Now both swim at one speed and only the child's cheering makes a difference; too close to call is hers.
 */
const swim = (cheers: (seconds: number, race: Race) => void = () => {}, dt = 1 / 60) => {
  const race = newRace(); let steps = 0;
  while (!race.over) { cheers(race.seconds, race); raceStep(race, dt); if (++steps > 5000) throw new Error("the race never ends"); }
  return race;
};
const every = (gap: number, side: "L" | "R") => { let next = 0; return (seconds: number, race: Race) => { if (seconds >= next) { cheer(race, side); next = seconds + gap; } }; };

describe("who wins the swim race", () => {
  it("nobody has a head start: with no cheering, or the same cheering, it is too close to call and she decides", () => {
    expect(swim().winner).toBeNull();
    const l = every(1.5, "L"), r = every(1.5, "R");
    expect(swim((s, race) => { l(s, race); r(s, race); }).winner).toBeNull();
  });
  it("the one she cheers for more touches first, on either side", () => {
    expect(swim(every(1.5, "L")).winner).toBe("L");
    expect(swim(every(1.5, "R")).winner).toBe("R");
    const l = every(3, "L"), r = every(1.5, "R");
    expect(swim((s, race) => { l(s, race); r(s, race); }).winner).toBe("R");
  });
  it("hammering the button is no better than cheering in time: a cheer counts once the last one is nearly used up", () => {
    const race = newRace();
    expect(cheer(race, "L")).toBe(true); expect(cheer(race, "L")).toBe(false);
    expect(race.lanes.L.cheers).toBe(1);
    expect(swim(every(0, "L")).lanes.L.cheers).toBeLessThan(25);
  });
  it("cheering once the race is over changes nothing", () => {
    const race = swim(every(1.5, "L"));
    expect(cheer(race, "R")).toBe(false); expect(race.winner).toBe("L");
  });
  it("always ends, in about the same time on a slow screen", () => {
    const fast = swim(), slow = swim(undefined, 0.2);
    expect(fast.seconds).toBeLessThan(18); expect(Math.abs(fast.seconds - slow.seconds)).toBeLessThan(0.5);
    expect(fast.lanes.L.x).toBeLessThanOrEqual(POOL_LENGTH);
  });
});

describe("the referee", () => {
  const all = ["elli", "matilda", "yukari", "doozy"].map((id) => ({ id, body: `/${id}.vrm` }));
  it("is drawn by chance from everyone who is not swimming", () => {
    const drawn = new Set(Array.from({ length: 50 }, (_, i) => refereeFor(all, ["elli", "yukari"], () => i / 50)?.id));
    expect([...drawn].sort()).toEqual(["doozy", "matilda"]);
  });
  it("is nobody when everyone is swimming: the race is held without one", () => {
    expect(refereeFor(all.slice(0, 2), ["elli", "matilda"], () => 0.5)).toBeNull();
  });
});

// Found in a play-through, 2026-12-23: after the race one companion stood on the stage with her back to the child.
describe("the companions are handed back exactly as they were", () => {
  it("still faces the child when the stage turns her, and stands where she stood", () => {
    const stage = new THREE.Scene(), pool = new THREE.Scene(), root = new THREE.Group(), hips = new THREE.Group(); root.add(hips); stage.add(root);
    root.position.set(1.7, 0.25, 0.6); root.rotation.y = Math.PI - 0.28; hips.quaternion.setFromEuler(new THREE.Euler(0.1, 0.2, 0));
    const humanoid = { humanBones: { hips: {} }, getNormalizedBoneNode: () => hips, getRawBoneNode: () => hips, resetNormalizedPose: () => hips.quaternion.identity(), update: () => {} };
    const held = borrow({ id: "a", v0: true, clips: {}, vrm: { scene: root, humanoid } as unknown as VRM }, pool, "hips");
    expect(root.parent).toBe(held.group);
    held.giveBack();
    root.rotation.y = Math.PI + 0.28; // what the stage does on every frame
    const front = new THREE.Vector3(0, 0, -1).applyQuaternion(root.quaternion);
    expect(front.z).toBeGreaterThan(0.9);
    expect(root.parent).toBe(stage); expect(root.position.x).toBe(1.7); expect(hips.quaternion.x).toBeCloseTo(new THREE.Quaternion().setFromEuler(new THREE.Euler(0.1, 0.2, 0)).x);
  });
});

// Owner, 2026-12-23: "it has to apply to don't make me think". Nothing is written or said, so she learns it by doing it once.
describe("she tries each cheer before the race", () => {
  it("a hand points at one, then the other, and the race waits until she has tried both", () => {
    const practice = newPractice();
    expect(practice.pointsAt).toBe("L");
    practiceTap(practice, "L"); expect(practice.pointsAt).toBe("R");
    practiceTap(practice, "R"); expect(practice.pointsAt).toBeNull();
  });
  it("she may start with the other one, and trying one twice changes nothing", () => {
    const practice = newPractice();
    practiceTap(practice, "R"); practiceTap(practice, "R"); expect(practice.pointsAt).toBe("L");
    practiceTap(practice, "L"); expect(practice.pointsAt).toBeNull();
  });
  it("never holds up the race when she does not tap", () => {
    const practice = newPractice(); let seconds = 0;
    while (practice.pointsAt) { practiceStep(practice, 0.1); seconds += 0.1; if (seconds > 60) throw new Error("the race never starts"); }
    expect(seconds).toBeGreaterThan(6); expect(seconds).toBeLessThan(14);
  });
  it("the ring around a button is full exactly when a cheer will count", () => {
    const race = newRace(); expect(cheerReady(race.lanes.L)).toBe(1);
    cheer(race, "L"); expect(cheerReady(race.lanes.L)).toBe(0);
    let last = 0; for (let i = 0; i < 200 && cheerReady(race.lanes.L) < 1; i++) { expect(cheer(race, "L")).toBe(false); raceStep(race, 1 / 60); expect(cheerReady(race.lanes.L)).toBeGreaterThanOrEqual(last); last = cheerReady(race.lanes.L); }
    expect(cheer(race, "L")).toBe(true);
  });
});

// 2026-12-23: watched on screen, "surprise_jump" is a thinking pose and "silly_laugh" is another dance, both copied under a
// wrong name, so a winner stood and thought. A win must be a movement that really is one.
describe("how each one celebrates", () => {
  const files = Object.entries(import.meta.glob<{ faceOff?: boolean }>("../../../src/prompts/companions/*/companion.json", { eager: true, import: "default" })).filter(([, value]) => value.faceOff).map(([path]) => path.split("/").at(-2)!);
  const owned = Object.keys(import.meta.glob("../../public/animations/*.json")).map((path) => path.split("/").at(-1)!.replace(".json", ""));
  it("everyone who can compete really celebrates, in her own chosen way", () => {
    expect(files.length).toBeGreaterThan(5);
    for (const id of files) {
      const { win } = asContestant({ id, name: id, body: "/x.vrm" }, 0);
      expect(owned, id).toContain(win);
      expect(["surprise_jump", "silly_laugh", "ponder_moment", "thinking_2", "idle_stand", "talking"], id).not.toContain(win);
    }
    expect(new Set(files.map((id) => asContestant({ id, name: id, body: "/x.vrm" }, 0).win)).size).toBeGreaterThanOrEqual(6);
  });
  it("the breakdance is only for someone in trousers", () => {
    expect(files.filter((id) => asContestant({ id, name: id, body: "/x.vrm" }, 0).win === "dance_victory")).toEqual(["doozy"]);
  });
  // 2026-12-23, watched on screen: her movement was shorter than the crowning, so she was crowned standing still.
  it("she keeps celebrating for as long as the crowning lasts", () => {
    const body = new THREE.Object3D(), mixer = new THREE.AnimationMixer(body);
    const clip = (name: string) => new THREE.AnimationClip(name, 2, [new THREE.NumberKeyframeTrack(".position[x]", [0, 2], [0, 1])]);
    const actor = { mixer, actions: { idle_stand: mixer.clipAction(clip("idle_stand")), salsa_dancing: mixer.clipAction(clip("salsa_dancing")) }, current: "idle_stand", happy: 0, who: { win: "salsa_dancing" } };
    actor.actions.idle_stand.play();
    celebrate(actor);
    for (let i = 0; i < 80; i++) mixer.update(0.1);
    expect(actor.actions.salsa_dancing.isRunning()).toBe(true); expect(actor.current).toBe("salsa_dancing"); expect(actor.happy).toBe(1);
  });
});
