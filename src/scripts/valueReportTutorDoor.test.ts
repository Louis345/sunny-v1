import { expect, it } from "vitest";
import { tutorDoorFor } from "./valueReport";

// TUTOR-05: `--tutor-door` adds the games column: each math homework game that names one tutor skill, her first tries
// alone in it, and the plain check of that skill at least 3 days after her last play. Invented child, fake dates.
const answer = (correct: boolean, observedAt: string) => ({ homeworkId: "hw-math-1", observationId: `o-${observedAt}-${correct}`, itemId: "i", nodeId: null, sourceId: "s", prompt: null, childResponse: null, correct, score: null,
  assistance: { status: "unassisted", scaffolds: [] }, exposure: "first", provenance: "p", measurementRole: null, observedAt, confounds: [] });

it("puts her math games beside the tutor's later plain check in the tutor-door report", () => {
  const plays = Array.from({ length: 8 }, (_, i) => answer(i < 6, `2026-12-01T15:0${i}:00.000Z`));
  const events = plays.map((payload, i) => ({ eventId: `e${i}`, type: "math.answer_observed", payload, recordedAt: payload.observedAt }));
  const state = { childId: "lab-child", cycle: null, plan: null, bonuses: [], skills: null,
    checks: [{ skill: "rounding", checkpoint: "day0", right: 8, total: 10, takenAt: "2026-12-06T15:00:00.000Z", answers: [] }] };
  const cycles = [{ homeworkId: "hw-math-1", domain: "math", assignment: { title: "Round to the nearest ten", targets: [] } }];
  const report = tutorDoorFor(state as never, [], cycles as never, events as never);
  expect(report.games).toEqual([expect.objectContaining({ homeworkId: "hw-math-1", skill: "rounding", game: { right: 6, total: 8 }, verdict: "agrees" })]);
});
