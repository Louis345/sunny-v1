import { describe, expect, it } from "vitest";
import { growthFlowerFacts, REVIEW_GAP_DAYS, WILT_GAP_DAYS } from "./growthFlower";
import type { LearningObservation } from "./learningCycleRepository";

// Invented items only (public repo). The flower reads her record; it never writes it (Law 14).
let seq = 0;
function obs(skill: string, day: string, correct: boolean, over: Partial<LearningObservation> = {}): LearningObservation {
  seq += 1;
  return {
    observationId: `o${seq}`, sourceId: over.sourceId ?? "practice:node-a", itemId: `${skill}-item-${seq}`,
    constructLinks: [{ constructId: skill, role: "primary", confidence: 1 }],
    result: { correct }, assistance: { status: "unassisted", scaffolds: [] }, exposure: "unknown",
    provenance: "practice", observedAt: `${day}T15:00:00.000Z`, confounds: [], ...over,
  };
}
const helped = { assistance: { status: "assisted" as const, scaffolds: ["hint"] } };
const at = (day: string) => new Date(`${day}T18:00:00.000Z`);

describe("growthFlowerFacts", () => {
  it("has no flower before she has answered anything", () => {
    expect(growthFlowerFacts({ observations: [] }, at("2026-12-01"))).toBeNull();
    expect(growthFlowerFacts({}, at("2026-12-01"))).toBeNull();
  });

  it("skips partial or older rows instead of throwing, so the board never breaks", () => {
    const partial = [
      { observationId: "x1", sourceId: "s", itemId: "lamp" },
      { observationId: "x2", sourceId: "s", itemId: "kite", result: { correct: true } },
      obs("reef", "2026-12-01", true),
    ] as unknown as LearningObservation[];
    expect(() => growthFlowerFacts({ observations: partial }, at("2026-12-01"))).not.toThrow();
    expect(growthFlowerFacts({ observations: partial }, at("2026-12-01"))!.progress).toBe(1);
  });

  it("grows only from answers she got right on her own", () => {
    const facts = growthFlowerFacts({ observations: [
      obs("lamp", "2026-12-01", true),
      obs("kite", "2026-12-01", true, helped),
      obs("moss", "2026-12-01", false),
      obs("reef", "2026-12-01", true),
    ] }, at("2026-12-01"))!;
    expect(facts.progress).toBe(0.5);
    expect(facts.bloom).toBe(false);
  });

  it("a board of helped answers leaves it where it was", () => {
    const facts = growthFlowerFacts({ observations: [obs("lamp", "2026-12-01", true, helped), obs("kite", "2026-12-01", true, helped)] }, at("2026-12-01"))!;
    expect(facts.progress).toBe(0);
  });

  it("is the same for math and spelling: it only sees skills and her answers", () => {
    const math = growthFlowerFacts({ observations: [obs("7x8", "2026-12-01", true), obs("half-of-10", "2026-12-01", false)] }, at("2026-12-01"))!;
    const spelling = growthFlowerFacts({ observations: [obs("lamp", "2026-12-01", true), obs("kite", "2026-12-01", false)] }, at("2026-12-01"))!;
    expect(math).toEqual(spelling);
  });

  it("blooms only when every skill is hers and she still had it on a later day", () => {
    const sameDay = [obs("lamp", "2026-12-01", true), obs("kite", "2026-12-01", true)];
    expect(growthFlowerFacts({ observations: sameDay }, at("2026-12-01"))!.bloom).toBe(false);
    const later = [...sameDay, obs("lamp", "2026-12-02", true), obs("kite", "2026-12-02", true)];
    const facts = growthFlowerFacts({ observations: later }, at("2026-12-02"))!;
    expect(facts.progress).toBe(1);
    expect(facts.bloom).toBe(true);
  });

  it("is healthy right after practice", () => {
    expect(growthFlowerFacts({ observations: [obs("lamp", "2026-12-01", true)] }, at("2026-12-01"))!.thirst).toBe(0);
  });

  it(`gets thirsty when a skill she earned goes ${REVIEW_GAP_DAYS} days without practice`, () => {
    const facts = growthFlowerFacts({ observations: [obs("lamp", "2026-12-01", true)] }, at("2026-12-03"))!;
    expect(facts.thirst).toBe(1);
    expect(facts.progress).toBe(1);
  });

  it(`wilts after ${WILT_GAP_DAYS} days away, but never loses height`, () => {
    const facts = growthFlowerFacts({ observations: [obs("lamp", "2026-12-01", true), obs("kite", "2026-12-01", true)] }, at("2026-12-06"))!;
    expect(facts.thirst).toBe(2);
    expect(facts.progress).toBe(1);
  });

  it("wilts when she missed half her skills on a later-day check, and keeps its height", () => {
    const facts = growthFlowerFacts({ observations: [
      obs("lamp", "2026-12-01", true), obs("kite", "2026-12-01", true),
      obs("lamp", "2026-12-02", false, { provenance: "delayed_reassessment" }),
    ] }, at("2026-12-02"))!;
    expect(facts.thirst).toBe(2);
    expect(facts.progress).toBe(1);
    expect(facts.bloom).toBe(false);
  });

  it("comes back after one practice board", () => {
    const facts = growthFlowerFacts({ observations: [
      obs("lamp", "2026-12-01", true), obs("kite", "2026-12-01", true),
      obs("lamp", "2026-12-07", true), obs("kite", "2026-12-07", true),
    ] }, at("2026-12-07"))!;
    expect(facts.thirst).toBe(0);
    expect(facts.bloom).toBe(true);
  });

  it("remembers where the flower was before each board, so the card can grow it", () => {
    const facts = growthFlowerFacts({
      observations: [
        obs("lamp", "2026-12-01", true, { sourceId: "evaluation:n1" }), obs("kite", "2026-12-01", false, { sourceId: "evaluation:n1" }),
        obs("kite", "2026-12-02", true, { sourceId: "practice:n2" }),
      ],
      boards: [{ boardId: "b1", nodeIds: ["n1"] }, { boardId: "b2", nodeIds: ["n2"] }],
    }, at("2026-12-02"))!;
    expect(facts.beforeByBoard).toEqual({ b1: 0, b2: 0.5 });
    expect(facts.progress).toBe(1);
  });
});
