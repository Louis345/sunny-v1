import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { writeActiveHomeworkLane } from "../engine/homeworkLanes";
import { createLearningCycle, getLearningCycle, lockDailyGoal, type LearningObservation } from "../engine/learningCycleRepository";
import { getChildChart } from "../profiles/childChart";
import { seedSpellingLab } from "../scripts/fixtures/spellingEvidenceFirst";
import { resolveChildContextDir } from "../utils/contextRoot";
import { openSurpriseRoom, subjectDoorsFromChart, surpriseRoomFromChart } from "./subjectDoors";
import { GOAL_ITEM_IDS, REWARD_CATALOG, eligibleDrops, goalItemState } from "../shared/rewardCatalog";
import { purchaseWithCoins } from "../engine/companionCareEngine";
import { purchaseForChild, walletForChild } from "./currencyAward";
import { saveCompanionCarePlan } from "../profiles/companionCarePlan";

// Reward goals (owner, 2026-12-02, docs/specs/reward-goals-model.md): big items she can see, unlock by her own work
// (the surprise room), then save for. Built on the subject-door lab below.
// Subject doors, step 2 (owner, 2026-12-01). Each door's star arch shows today's reps against the goal the Planner set
// for that subject today; with no goal there is no arch (code never invents a number). When every subject with a goal
// today is full, the grand door opens once per family day and she gets a chest from the existing loot table, with its
// receipt; a second open the same day gives nothing more.
const roots: string[] = [];
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true }); });

const CHILD = "lab-child";
const NOW = new Date("2026-12-01T18:00:00.000Z");
const right = (id: string, observedAt = NOW.toISOString()): LearningObservation => ({ observationId: id, sourceId: "activity:s1:n1", itemId: `item-${id}`, constructLinks: [],
  result: { correct: true, score: 1 }, assistance: { status: "unassisted", scaffolds: [] }, exposure: "unseen", provenance: "practice", observedAt, confounds: [] });

function lab() {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-door-goals-")); roots.push(rootDir);
  vi.stubEnv("SUNNY_CONTEXT_ROOT", path.join(rootDir, "src/context"));
  vi.stubEnv("SUNNY_FAMILY_TIME_ZONE", "America/New_York");
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(NOW);
  seedSpellingLab(rootDir, ["night", "light"], "", CHILD);
  const subject = (domain: "spelling" | "math", homeworkId: string, answers: LearningObservation[]) => {
    createLearningCycle({ childId: CHILD, homeworkId, domain, assignment: { title: domain, contentFingerprint: `fp-${domain}`, capturedEvidenceIds: [], targets: [] },
      academicTheory: { theoryId: "t", revision: 1, hypothesis: "h", supportCriteria: [], reviseCriteria: [], falsifyCriteria: [] }, engagementTheory: null, nodes: [] }, { rootDir });
    const file = path.join(resolveChildContextDir(CHILD, { rootDir }), "homework", "cycles", `${homeworkId}.json`);
    const saved = JSON.parse(fs.readFileSync(file, "utf8")); saved.observations = answers; fs.writeFileSync(file, JSON.stringify(saved));
    writeActiveHomeworkLane(CHILD, domain, { homeworkId, weekOf: "2026-11-30", testDate: null, wordList: [], nodes: [] } as never, { rootDir, select: domain === "spelling" });
  };
  const doors = () => subjectDoorsFromChart(getChildChart(CHILD, { rootDir }));
  return { rootDir, subject, doors };
}
afterEach(() => { vi.useRealTimers(); });


const SAKURA = "outfit:sakura-kimono", WAVE = "outfit:wave-kimono";
const PIN = "outfit:sakura-pin", FAN = "outfit:fan-clip", MASK = "outfit:fox-mask";

describe("goal items in the catalog", () => {
  it("lists the kimonos (1,500 coins) then the kimono hair pieces (500 coins) as goal items, in unlock order", () => {
    expect(GOAL_ITEM_IDS).toEqual([SAKURA, WAVE, PIN, FAN, MASK]);
    for (const [id, wardrobeItemId] of [[PIN, "sakura-pin"], [FAN, "fan-clip"], [MASK, "fox-mask"]]) {
      expect(REWARD_CATALOG.find(row => row.id === id)).toMatchObject({ kind: "outfit", price: 500, goal: true, slot: "head", wardrobeItemId });
    }
    for (const id of [SAKURA, WAVE]) {
      const item = REWARD_CATALOG.find(row => row.id === id)!;
      expect(item).toMatchObject({ kind: "outfit", price: 1500, goal: true, slot: "body" });
    }
    expect(REWARD_CATALOG.find(row => row.id === SAKURA)!.wardrobeItemId).toBe("sakura-kimono");
    expect(REWARD_CATALOG.find(row => row.id === WAVE)!.wardrobeItemId).toBe("wave-kimono");
  });

  it("never drops from a chest: she unlocks it, then buys it", () => {
    for (const chest of ["common", "rare", "epic", "legendary"] as const) {
      const drops = eligibleDrops(chest, [], "2026-12-02T18:00:00.000Z").map(row => row.id);
      for (const id of [SAKURA, WAVE, PIN, FAN, MASK]) expect(drops).not.toContain(id);
    }
  });

  it("has three states: locked, unlocked, owned", () => {
    expect(goalItemState(SAKURA, { owned: [], unlocked: [] })).toBe("locked");
    expect(goalItemState(SAKURA, { owned: [], unlocked: [SAKURA] })).toBe("unlocked");
    expect(goalItemState(SAKURA, { owned: [SAKURA], unlocked: [SAKURA] })).toBe("owned");
    expect(goalItemState("outfit:cat-ears", { owned: [], unlocked: [] })).toBeNull();
  });
});

describe("buying a goal item", () => {
  it("is refused by the server while it is locked, even with coins enough", () => {
    const { rootDir } = lab();
    const chart = getChildChart(CHILD, { rootDir });
    const rich = { ...chart.companionCare.plan, economy: { ...chart.companionCare.plan.economy, coins: 2000 } };
    expect(purchaseWithCoins(rich, { receiptId: "r1", offer: { kind: "outfit", itemId: SAKURA }, nowIso: NOW.toISOString() }))
      .toMatchObject({ ok: false, reason: "locked" });
    const unlocked = { ...rich, economy: { ...rich.economy, unlockedItemIds: [SAKURA] } };
    const bought = purchaseWithCoins(unlocked, { receiptId: "r2", offer: { kind: "outfit", itemId: SAKURA }, nowIso: NOW.toISOString() });
    expect(bought).toMatchObject({ ok: true, price: 1500 });
    if (bought.ok) {
      expect(bought.plan.economy.coins).toBe(500);
      expect(bought.plan.inventory.rewards).toContain(SAKURA);
    }
    const short = { ...unlocked, economy: { ...unlocked.economy, coins: 1499 } };
    expect(purchaseWithCoins(short, { receiptId: "r3", offer: { kind: "outfit", itemId: SAKURA }, nowIso: NOW.toISOString() }))
      .toMatchObject({ ok: false, reason: "not_enough_coins", price: 1500, balance: 1499 });
  });

  it("goes through the purchase route's server check, and the wallet says what is unlocked", () => {
    const { rootDir } = lab();
    const chart = getChildChart(CHILD, { rootDir });
    saveCompanionCarePlan(chart, { ...chart.companionCare.plan, economy: { ...chart.companionCare.plan.economy, coins: 1600 } });
    expect(purchaseForChild(CHILD, { receiptId: "w1", offer: { kind: "outfit", itemId: WAVE } }, { rootDir })).toMatchObject({ ok: false, reason: "locked" });
    expect(walletForChild(CHILD, { rootDir })).toMatchObject({ coins: 1600, unlockedRewardIds: [] });
  });
});

describe("the surprise room unlocks the next goal item", () => {
  const fullDay = (rootDir: string, subject: ReturnType<typeof lab>["subject"], day: string, n: number) => {
    vi.setSystemTime(new Date(`${day}T18:00:00.000Z`));
    subject("spelling", `hw-spell-${n}`, [right(`a${n}`, `${day}T18:00:00.000Z`), right(`b${n}`, `${day}T18:00:00.000Z`)]);
    // REPS-01: the door follows the one bar, so each full day is a full test plan.
    lockDailyGoal(CHILD, `hw-spell-${n}`, { reps: 2, why: "w", plan: { testDate: "2030-01-01", repsToPass: 2, testScore: { min: 0.5, max: 0.9 }, days: [] } }, "teaching", { rootDir });
  };

  it("Sakura Kimono, Wave Kimono, then the three hair pieces, one per full day, then only the chest; saved and logged", () => {
    const { rootDir, subject } = lab();
    const log = vi.spyOn(console, "log");
    fullDay(rootDir, subject, "2026-12-01", 1);
    const first = openSurpriseRoom(CHILD, { rootDir, roll: () => 0.5 });
    expect(first).toMatchObject({ ok: true, granted: true, unlocked: { itemId: SAKURA, name: "Sakura Kimono" } });
    expect(getChildChart(CHILD, { rootDir }).companionCare.plan.economy.unlockedItemIds).toEqual([SAKURA]);
    expect(log.mock.calls.flat().join("\n")).toMatch(/ 🎮 \[subject-door\] \[surprise\] \[unlocked\] child=lab-child item=outfit:sakura-kimono/);
    // A second open the same day unlocks nothing more.
    expect(openSurpriseRoom(CHILD, { rootDir })).toMatchObject({ ok: true, granted: false });
    // Each new chest, and only a new one, checks what is left to win (2026-12-27: her chests ran dry and nobody was told).
    expect(log.mock.calls.flat().filter(line => String(line).includes("[reward-stock] [checked]"))).toHaveLength(1);
    expect((openSurpriseRoom(CHILD, { rootDir }) as { unlocked?: unknown }).unlocked).toBeUndefined();
    expect(getChildChart(CHILD, { rootDir }).companionCare.plan.economy.unlockedItemIds).toEqual([SAKURA]);

    fullDay(rootDir, subject, "2026-12-02", 2);
    expect(openSurpriseRoom(CHILD, { rootDir, roll: () => 0.5 })).toMatchObject({ ok: true, granted: true, unlocked: { itemId: WAVE, name: "Wave Kimono" } });

    // Then the hair pieces, one per full day: Sakura Pin, Fan Clip, Fox Mask.
    for (const [n, day, id, name] of [[3, "2026-12-03", PIN, "Sakura Pin"], [4, "2026-12-04", FAN, "Fan Clip"], [5, "2026-12-05", MASK, "Fox Mask"]] as const) {
      fullDay(rootDir, subject, day, n);
      expect(openSurpriseRoom(CHILD, { rootDir, roll: () => 0.5 })).toMatchObject({ ok: true, granted: true, unlocked: { itemId: id, name } });
    }
    fullDay(rootDir, subject, "2026-12-06", 6);
    const last = openSurpriseRoom(CHILD, { rootDir, roll: () => 0.5 });
    expect(last).toMatchObject({ ok: true, granted: true });
    expect((last as { unlocked?: unknown }).unlocked).toBeUndefined();
    expect(getChildChart(CHILD, { rootDir }).companionCare.plan.economy.unlockedItemIds).toEqual([SAKURA, WAVE, PIN, FAN, MASK]);
    expect(walletForChild(CHILD, { rootDir }).unlockedRewardIds).toEqual([SAKURA, WAVE, PIN, FAN, MASK]);
  });
});
