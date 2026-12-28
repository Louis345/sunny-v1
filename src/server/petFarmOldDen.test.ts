import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStarterCompanionCarePlan } from "../engine/companionCareEngine";

/** A child who had a den before the farm existed (invented records), read and written through the real care file. */
const at = vi.hoisted(() => ({ dir: "" }));
vi.mock("../profiles/childChart", async () => {
  const { loadCompanionCarePlanForChart: load } = await vi.importActual<typeof import("../profiles/companionCarePlan")>("../profiles/companionCarePlan");
  const chart = () => {
    const base = { childId: "lab-child", links: { companionCareDir: at.dir, learningProfile: `${at.dir}/learning_profile.json` }, companion: { presetId: "elli" }, learningProfile: {}, economy: { coinBalance: 0 } } as never;
    return { ...(base as object), companionCare: { plan: load(base).plan } };
  };
  return { getChildChart: vi.fn(chart) };
});
import { getChildChart } from "../profiles/childChart";
import { farmAction, recordTutorWorkForFarm } from "./petFarm";

afterEach(() => fs.rmSync(at.dir, { recursive: true, force: true }));

describe("a den from before the farm", () => {
  it("keeps every pet, name, bond, coin and leftover food; the farm is only added beside them", () => {
    at.dir = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-old-den-"));
    const file = path.join(at.dir, "elli.json");
    const starter = createStarterCompanionCarePlan({ childId: "lab-child", companionId: "elli" });
    const den = {
      creatures: [
        { creatureId: "lumipuff", nickname: "Button", bond: 72, caughtAt: "2026-11-09T21:00:00.000Z", named: true },
        { creatureId: "starwhal", nickname: "Starry", bond: 31, caughtAt: "2026-11-21T21:00:00.000Z" },
      ],
      sidekickId: "lumipuff", lastVisitAt: "2026-12-20T21:00:00.000Z",
    };
    const old = { ...starter, economy: { ...starter.economy, coins: 47 },
      inventory: { ...starter.inventory, food: [{ ...starter.inventory.food[0], id: "apple_bite", quantity: 3 }] },
      creatures: { den, seenIds: ["lumipuff", "starwhal"], boardsCompleted: 9, countedBoardIds: ["hw:b1"], encounterBoardIds: ["hw:b1"], lastTryAt: { starwhal: "2026-11-21T21:00:00.000Z" }, pending: [], resolvedEncounterIds: ["hw:b1:s1"] } };
    fs.writeFileSync(file, JSON.stringify(old));
    fs.writeFileSync(path.join(at.dir, "learning_profile.json"), JSON.stringify({ childId: "lab-child" }));

    const view = farmAction("lab-child", { action: "dream", petId: "prismane" })!.view;
    expect(view.pets.map(({ id, name, bond, along, gone }) => ({ id, name, bond, along, gone }))).toEqual([
      { id: "lumipuff", name: "Button", bond: 72, along: true, gone: false },
      { id: "starwhal", name: "Starry", bond: 31, along: false, gone: false },
    ]);
    expect(view.coins).toBe(47);
    recordTutorWorkForFarm("lab-child", "math");

    const now = JSON.parse(fs.readFileSync(file, "utf8"));
    const { farm, ...creatures } = now.creatures;
    expect(farm).toMatchObject({ dreamId: "prismane", waitingBooks: [expect.stringContaining("tutor:math:")] });
    expect(creatures).toEqual(old.creatures);
    expect(now.inventory.food).toEqual(old.inventory.food);
    expect(now.economy.coins).toBe(47);
    expect(getChildChart("lab-child").companionCare.plan.creatures?.farm).toEqual(farm);
  });
});
