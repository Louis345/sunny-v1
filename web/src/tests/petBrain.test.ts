import { describe, expect, it } from "vitest";
import { PET_PERSONALITY } from "../../../src/shared/petPersonality";
import { createPetBrain, PET_HOME_SECONDS, type PetWorld } from "../components/petOnTop/petBrain";

const world: PetWorld = { width: 1280, height: 720, rest: { x: 1000, y: 690 }, free: () => true };
const run = (brain: ReturnType<typeof createPetBrain>, seconds: number, each?: (pet: ReturnType<typeof brain.tick>) => void) => {
  let pet = brain.tick(0, world);
  for (let i = 0; i < seconds * 30; i++) { pet = brain.tick(1 / 30, world); each?.(pet); }
  return pet;
};

describe.each(Object.keys(PET_PERSONALITY))("%s on top of her page", (id) => {
  it("comes in from outside the page and settles on it", () => {
    const brain = createPetBrain(id, () => 0.5), first = brain.tick(0, world);
    expect(first.x < 0 || first.x > world.width || first.y < 0).toBe(true);
    const pet = run(brain, 9);
    expect(pet.x).toBeGreaterThan(0); expect(pet.x).toBeLessThan(world.width);
    expect(brain.state()).not.toBe("coming");
  });
  it("wanders, stays on the page, and rests more than it moves", () => {
    let seed = 7; const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const brain = createPetBrain(id, random); run(brain, 9);
    let moving = 0, all = 0; const seen = new Set<number>(), offPage: number[][] = [];
    run(brain, 120, (pet) => { all++; if (pet.moving) moving++; seen.add(Math.round(pet.x / 40));
      if (!(pet.x >= 0 && pet.x <= world.width && pet.y <= world.height)) offPage.push([pet.x, pet.y]); });
    expect(offPage).toEqual([]);
    expect(seen.size).toBeGreaterThan(3);
    expect(moving / all).toBeLessThan(0.45);
  });
  it("answers a tap in its own way", () => {
    const brain = createPetBrain(id, () => 0.5); run(brain, 9); brain.tap();
    expect(brain.state()).toBe(PET_PERSONALITY[id].tap);
    run(brain, 6); expect(["resting", "walking"]).toContain(brain.state());
  });
  it("goes home off the page, and is gone in a few seconds", () => {
    const brain = createPetBrain(id, () => 0.5); run(brain, 9); brain.goHome();
    run(brain, PET_HOME_SECONDS + 0.2); expect(brain.gone()).toBe(true);
  });
});

describe("it never gets in the way of work", () => {
  it("during schoolwork it lies down by her companion and stays there", () => {
    const brain = createPetBrain("lumipuff", () => 0.5); run(brain, 9); brain.calm(true); run(brain, 6);
    expect(brain.state()).toBe("asleep");
    const at = run(brain, 1); let moved = false;
    run(brain, 60, (pet) => { if (Math.abs(pet.x - at.x) > 2) moved = true; });
    expect(moved).toBe(false);
  });
  it("looks up for a right answer, then sleeps again", () => {
    const brain = createPetBrain("lumipuff", () => 0.5); run(brain, 9); brain.calm(true); run(brain, 6); brain.cheer();
    expect(brain.state()).toBe("cheering"); run(brain, 4); expect(brain.state()).toBe("asleep");
  });
  it("does not stop to rest on top of something she can press", () => {
    let seed = 3; const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const left: PetWorld = { ...world, free: (x) => x > 640 }, brain = createPetBrain("dewbun", random);
    for (let i = 0; i < 30 * 9; i++) brain.tick(1 / 30, left);
    for (let i = 0; i < 30 * 120; i++) { const pet = brain.tick(1 / 30, left); if (brain.state() === "resting" && !pet.moving) expect(pet.x).toBeGreaterThan(600); }
  });
});
