import { describe, expect, it } from "vitest";
import { ilaLikeIntrospectionCycle } from "../scripts/fixtures/ilaLikeIntrospectionCycle";
import { experimentLedgerSection } from "./plannerIntrospection";
import { spellingSuccessorToolkit, type SuccessorFacts } from "./spellingSuccessorTools";
import { parseCanonicalProgressionDecision } from "./learningCycleRuntime";

// Owner 2026-12-02: a child's boards shrank to two stops after she said she was tired of the app, and the tutor read
// "tired" as "give her less". The owner: "I want to know why it didn't know." It had a scored loop for her learning
// (word bets) and none for her experience: it never bet on whether she would play a board through or come back, and
// never saw how its boards were played. Logs showed every board publish and complete, so nothing looked wrong; the lab
// scored learning bets only. All values here are synthetic.

const bet = { playsEveryStop: 0.9, comesBack: 0.7, why: "Short boards keep her going." };

describe("the tutor sees how each board was played, and its experience bets scored", () => {
  it("lays out stops finished, the day she played and whether she came back, for every board", () => {
    const section = experimentLedgerSection(ilaLikeIntrospectionCycle(), "");
    expect(section).toContain("How she played each board (counted by code from her play):");
    expect(section).toContain("- Board 3: 2 of 2 stops finished; played 2026-11-04; came back on a later day: yes, 2026-11-06.");
    expect(section).toContain("- Board 4: 1 of 1 stops finished; played 2026-11-06; came back on a later day: not yet.");
  });

  it("scores an experience bet only from her play on the board it was made for", () => {
    const cycle = ilaLikeIntrospectionCycle();
    Object.assign(cycle.decisionHistory[0], { experiment: { trying: "T.", why: "W.", conclusionOnLast: "C.", experienceBet: bet } });
    const section = experimentLedgerSection(cycle, "");
    expect(section).toContain(`  Experience bet ("Short boards keep her going."): plays every stop 0.9 -> came true (2 of 2); comes back another day 0.7 -> came true (2026-11-06)`);
  });

  it("says not known yet while she can still finish or come back, and missed once she moved past an unfinished board", () => {
    const cycle = ilaLikeIntrospectionCycle();
    Object.assign(cycle.decisionHistory[1], { experiment: { trying: "T.", why: "W.", conclusionOnLast: "C.", experienceBet: bet } });
    expect(experimentLedgerSection(cycle, "")).toContain("plays every stop 0.9 -> came true (1 of 1); comes back another day 0.7 -> not known yet");
    const unfinished = ilaLikeIntrospectionCycle();
    Object.assign(unfinished.decisionHistory[0], { experiment: { trying: "T.", why: "W.", conclusionOnLast: "C.", experienceBet: bet } });
    unfinished.nodes.find(node => node.nodeId === "b3-picture")!.state = "ready";
    expect(experimentLedgerSection(unfinished, "")).toContain("- Board 3: 1 of 2 stops finished;");
    expect(experimentLedgerSection(unfinished, "")).toContain("plays every stop 0.9 -> missed (1 of 2)");
  });
});

describe("the tutor can lock an experience bet with its experiment", () => {
  const facts: SuccessorFacts = {
    builtIns: [{ nodeId: "act-1", title: "Radar", implementationType: "word-radar", wordIds: ["w-import"], responseMode: "spelling_letters", checkpoint: false }],
    activities: [{ id: "generated-game", checkpoint: false, setup: { type: "generated-game" } }],
    rerunnable: () => true, evaluationIds: [], allowedActions: ["generate_support"], idPrefix: "next", experiment: true,
  };

  it("saves it from decide, and rejects a chance outside 0 to 1", () => {
    const kit = spellingSuccessorToolkit(facts);
    const decide = kit.tools.find(row => row.name === "decide")!;
    const experiment = { trying: "T.", why: "W.", conclusion_on_last: "C.", experience_bet: { plays_every_stop: 0.9, comes_back: 0.7, why: bet.why } };
    const state = kit.initialState();
    expect(decide.run(state, decide.schema.parse({ status: "revised", reason: "R.", progression_action: "generate_support", experiment }))).toMatchObject({ ok: true });
    expect(state.decision?.experiment).toEqual({ trying: "T.", why: "W.", conclusionOnLast: "C.", experienceBet: bet });
    expect(() => decide.schema.parse({ status: "revised", reason: "R.", progression_action: "generate_support",
      experiment: { ...experiment, experience_bet: { ...experiment.experience_bet, comes_back: 2 } } })).toThrow();
  });

  it("keeps it when the saved decision is read back", () => {
    const saved = { status: "inconclusive", reason: "Saved.", progressionAction: "await_calibration", preserve: [], change: [], testNext: [], nextEvidenceRequired: [],
      experiment: { trying: "T.", why: "W.", conclusionOnLast: "C.", experienceBet: bet } };
    expect(parseCanonicalProgressionDecision(saved).experiment?.experienceBet).toEqual(bet);
  });
});
