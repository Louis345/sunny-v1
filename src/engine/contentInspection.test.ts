import { beforeEach, expect, it, vi } from "vitest";
import { buildContentInspection, renderContentInspection } from "./contentInspection";

// INSPECT-01 step 1 (owner 2026-12-21): "are they working or are they not? How are we auditing our stuff?" The first
// hand audit miscounted: it counted retries as new evidence, pooled two children, used UTC days, collapsed math items
// onto one skill key and printed a creation date as "last used". Each test below pins one of those corrections.
// Why a human caught it: he asked whether old games still work and nobody could answer. Why logs did not: every
// placement logs correctly one at a time and nothing looks across a month. Why the lab missed it: no invariant said a
// content count must use the same "first try alone" rule as the value report.
beforeEach(() => { vi.stubEnv("SUNNY_FAMILY_TIME_ZONE", "UTC"); vi.spyOn(console, "log").mockImplementation(() => {}); });

const words = (...list: string[]) => ({ spellingItems: Object.fromEntries(list.map(word => [`i-${word}`, { id: `i-${word}`, wordId: `w-${word}`, word }])) });
const node = (nodeId: string, type: string, extra: Record<string, unknown> = {}) =>
  ({ nodeId, role: "baseline", title: nodeId, state: "completed", implementationType: type, evidenceContract: words("lantern", "pebble"), ...extra });
let n = 0;
const obs = (nodeId: string, itemId: string, correct: boolean, at: string, extra: Record<string, unknown> = {}) => ({
  observationId: `o${++n}`, sourceId: `activity:s1:${nodeId}`, itemId, prompt: itemId, childResponse: "x", constructLinks: [], result: { correct },
  assistance: { status: "unassisted", scaffolds: [] }, exposure: "unseen", provenance: "practice", observedAt: at, confounds: ["first_response"], ...extra });
const at = (d: number, h = 15) => `2026-11-${String(d).padStart(2, "0")}T${String(h).padStart(2, "0")}:00:00.000Z`;
const cycle = (childId: string, nodes: unknown[], observations: unknown[], extra: Record<string, unknown> = {}) =>
  ({ schemaVersion: 2, childId, homeworkId: "hw-spell-lab", domain: "spelling", createdAt: at(1), updatedAt: at(9), assignment: { title: "Lab words" }, nodes, observations, decisionHistory: [], ...extra }) as never;
const piece = (report: ReturnType<typeof buildContentInspection>, id: string) => report.pieces.find(row => row.piece === id)!;

it("counts a retry as a retry, never as a new first try", () => {
  const report = buildContentInspection({ childId: "lab-child", cycles: [cycle("lab-child", [node("g1", "letter-rush")], [
    obs("g1", "i-lantern", false, at(2)), obs("g1", "i-lantern", true, at(2, 16), { confounds: ["retry"] }), obs("g1", "i-pebble", true, at(2, 17)),
  ])] });
  expect(piece(report, "letter-rush")).toMatchObject({ scored: 3, right: 2, own: { right: 1, total: 2 }, excluded: { retries: 1 } });
});

it("never counts unknown help as on her own", () => {
  const unknown = { assistance: { status: "unknown", scaffolds: [] } };
  const report = buildContentInspection({ childId: "lab-child", cycles: [cycle("lab-child", [node("g1", "monster-stampede")], [
    obs("g1", "i-lantern", true, at(2), unknown), obs("g1", "i-pebble", true, at(2, 16), unknown),
  ])] });
  expect(piece(report, "monster-stampede")).toMatchObject({ scored: 2, own: { right: 0, total: 0 }, excluded: { unknownHelp: 2 } });
});

it("calls a practice game's answers practice, not a recording fault", () => {
  // Contract line 27: an answer is recorded as independent, assisted or practice as it happened, and code never upgrades
  // one into another. A practice format leaves help unknown on purpose, so the report must not read as a defect.
  const practice = { assistance: { status: "unknown", scaffolds: [] }, confounds: ["first_response", "measurement_role:practice"] };
  const report = buildContentInspection({ childId: "lab-child", cycles: [cycle("lab-child", [node("g1", "letter-rush")], [
    obs("g1", "i-lantern", true, at(2), practice), obs("g1", "i-pebble", true, at(2, 16), { assistance: { status: "unknown", scaffolds: [] } }),
  ])] });
  expect(piece(report, "letter-rush")).toMatchObject({ own: { right: 0, total: 0 }, excluded: { unknownHelp: 2 }, practice: 1 });
  expect(renderContentInspection(report)).toContain("practice by design 1");
});

it("never pools two children", () => {
  const mine = cycle("lab-child", [node("g1", "letter-rush")], [obs("g1", "i-lantern", true, at(2))]);
  const twin = cycle("lab-twin", [node("g1", "letter-rush")], [obs("g1", "i-lantern", false, at(2)), obs("g1", "i-pebble", false, at(2, 16))]);
  const report = buildContentInspection({ childId: "lab-child", cycles: [mine, twin] });
  expect(piece(report, "letter-rush")).toMatchObject({ placements: 1, scored: 1, right: 1 });
});

it("counts two math problems on one skill as two first tries", () => {
  const skill = [{ constructId: "math.skill.division", role: "primary", confidence: 1 }];
  const report = buildContentInspection({ childId: "lab-child", cycles: [cycle("lab-child", [node("g1", "generated-game", { evidenceContract: {} })], [
    obs("g1", "p1", true, at(2), { constructLinks: skill }), obs("g1", "p2", false, at(2, 16), { constructLinks: skill }),
  ], { homeworkId: "hw-math-lab", domain: "math" })] });
  expect(piece(report, "hw-math-lab/g1")).toMatchObject({ kind: "built", own: { right: 1, total: 2 } });
});

it("tells a game she finished that saved no answers from one she never opened, and keeps its log out of the data", () => {
  // The first monthly inspection (2026-12-21) found the report calling a reward "never played" when she had finished it
  // many times and it had saved nothing, and found a log line in front of the --json output.
  const out = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const report = buildContentInspection({ childId: "lab-child", cycles: [cycle("lab-child", [node("g1", "wheel-of-fortune"), node("g2", "wheel-of-fortune", { state: "ready" }), node("g3", "speed-catcher", { state: "ready" })], [])] });
  expect(piece(report, "wheel-of-fortune")).toMatchObject({ placements: 2, finished: 1, played: 0 });
  const text = renderContentInspection(report);
  expect(text).toContain("wheel-of-fortune: 2 placed, 1 finished, no answers saved.");
  expect(text).toContain("speed-catcher: 1 placed, never opened.");
  expect(log).not.toHaveBeenCalled();
  expect(out).not.toHaveBeenCalled();
});

it("shows no last-played day for a game that was placed and never answered", () => {
  const report = buildContentInspection({ childId: "lab-child", cycles: [cycle("lab-child", [node("g1", "wheel-of-fortune"), node("g2", "letter-rush")], [obs("g2", "i-lantern", true, at(4))])] });
  expect(piece(report, "wheel-of-fortune")).toMatchObject({ placements: 1, played: 0, lastPlayed: null });
  expect(piece(report, "letter-rush")).toMatchObject({ played: 1, lastPlayed: "2026-11-04" });
});

it("groups library games by their library id and shows the Planner's latest verdict on a built game", () => {
  const report = buildContentInspection({ childId: "lab-child", cycles: [cycle("lab-child",
    [node("q1", "generated-game", { libraryGame: "opus-lab" }), node("g1", "generated-game")],
    [obs("q1", "i-lantern", true, at(2)), obs("g1", "i-pebble", true, at(3))],
    { decisionHistory: [{ createdAt: at(4), gameNotes: [{ nodeId: "g1", verdict: "keep", why: "came back right" }] }] })] });
  expect(piece(report, "library:opus-lab")).toMatchObject({ kind: "library", verdict: null });
  expect(piece(report, "hw-spell-lab/g1")).toMatchObject({ kind: "built", verdict: "reuse: came back right" });
});

it("follows a missed word to her next try alone on a later day, once per word, and names the games in between", () => {
  const helped = { assistance: { status: "assisted", scaffolds: ["hint_shown"] } };
  const report = buildContentInspection({ childId: "lab-child", cycles: [cycle("lab-child",
    [node("check", "word-radar", { role: "evaluation" }), node("g1", "monster-stampede"), node("g2", "letter-rush"), node("check2", "word-radar")],
    [
      obs("check", "i-lantern", false, at(2)), obs("check", "i-pebble", false, at(2, 16)),
      obs("g1", "i-lantern", true, at(3), helped), obs("g2", "i-lantern", true, at(3, 16), helped),
      obs("check2", "i-lantern", true, at(5)), obs("check2", "i-lantern", true, at(6)),
    ])] });
  expect(report.recovery).toEqual([{ subject: "spelling", missed: 2, followedUp: 1, right: 1 }]);
  expect(report.storyLines).toEqual([
    { homeworkId: "hw-spell-lab", key: "w-lantern", label: "lantern", missedOn: "2026-11-02", touchedBy: ["monster-stampede", "letter-rush"], followUp: { day: "2026-11-05", right: true } },
    { homeworkId: "hw-spell-lab", key: "w-pebble", label: "pebble", missedOn: "2026-11-02", touchedBy: [], followUp: null },
  ]);
});

it("does not call the same family evening a later day", () => {
  vi.stubEnv("SUNNY_FAMILY_TIME_ZONE", "America/New_York");
  const report = buildContentInspection({ childId: "lab-child", cycles: [cycle("lab-child", [node("check", "word-radar"), node("check2", "word-radar")], [
    obs("check", "i-lantern", false, "2026-11-02T22:53:00.000Z"), obs("check2", "i-lantern", true, "2026-11-03T00:55:00.000Z"),
  ])] });
  expect(report.recovery).toEqual([{ subject: "spelling", missed: 1, followedUp: 0, right: 0 }]);
});

it("prints counts, what is left out and what is missing, in plain lines", () => {
  const report = buildContentInspection({ childId: "lab-child", now: new Date(at(9)), cycles: [cycle("lab-child", [node("g1", "wheel-of-fortune"), node("g2", "letter-rush")], [
    obs("g2", "i-lantern", true, at(4), { assistance: { status: "unknown", scaffolds: [] } }),
  ])] });
  const text = renderContentInspection(report);
  expect(text).toContain("wheel-of-fortune");
  expect(text).toContain("1 finished, no answers saved");
  expect(text).toContain("help unknown 1, practice by design 0");
  expect(text).toContain("No missed word or problem has a later try alone yet.");
});

it("sets the tutor's checks beside her games: the neutral test, from her chart", () => {
  const ev = (type: string, payload: Record<string, unknown>, occurred_at: string) => ({ event_id: `e-${type}-${occurred_at}`, child_id: "lab-child", type, occurred_at, recorded_at: occurred_at, actor: "system", cites: [], payload, sequence: 1 }) as never;
  const report = buildContentInspection({ childId: "lab-child", cycles: [], events: [
    ev("tutor.skills_picked", { runId: "r1", taught: "division-facts", control: "rounding", why: "her record" }, at(1)),
    ev("tutor.check_taken", { skill: "division-facts", checkpoint: "day0", runId: "r1", kind: "blind", right: 3, total: 10, nearRight: 3, farRight: 0, outcome: null }, at(1, 16)),
    ev("tutor.check_taken", { skill: "division-facts", checkpoint: "mastery-1", runId: "r1", kind: "mastery", right: 9, total: 10, nearRight: 6, farRight: 3, outcome: "passed" }, at(8)),
    ev("tutor.practice_answer", { runId: "r1", setId: "s1", itemId: "s1-1", skill: "division-facts", reviewId: null, transfer: "near", prompt: "24 ÷ 6", response: "4", correct: true }, at(3)),
    ev("session.started", { sessionId: "s" }, at(3)),
  ] });
  expect(report.tutor.picks).toEqual([{ day: "2026-11-01", taught: "division-facts", control: "rounding" }]);
  expect(report.tutor.checks).toEqual([
    { day: "2026-11-01", skill: "division-facts", checkpoint: "day0", kind: "blind", right: 3, total: 10, outcome: null },
    { day: "2026-11-08", skill: "division-facts", checkpoint: "mastery-1", kind: "mastery", right: 9, total: 10, outcome: "passed" },
  ]);
  expect(report.tutor.practice).toEqual([{ skill: "division-facts", right: 1, total: 1 }]);
  const text = renderContentInspection(report);
  expect(text).toContain("division-facts day0 (blind) 2026-11-01: 3 of 10");
  expect(text).toContain("taught division-facts, left untaught rounding");
});

it("says so when her chart holds no tutor checks", () => {
  expect(renderContentInspection(buildContentInspection({ childId: "lab-child", cycles: [] }))).toContain("No tutor checks in her chart yet.");
});

