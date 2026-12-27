import { describe, expect, it } from "vitest";
import { longHistoryCycle, longHistoryFacts } from "../scripts/fixtures/longHistory";
import { learningPlannerInstructions, tutorPersona } from "./learningPlannerInstructions";
import { runPlannerToolLoop } from "./plannerToolLoop";
import { spellingSuccessorToolkit } from "./spellingSuccessorTools";
import { dueForReview, itemStatusRows, OPENING_BUDGET_CHARS, reviewCoverage, tutorOpening } from "./tutorOpening";

// REL-01 (2026-12-10 logs): the next-board opening was about 86k characters and grew with every board (board 15 carried
// 14 boards of history), so the plan got worse as her history grew. Why a human caught it: slower, vaguer boards late in
// the week. Why the logs did not: only the prompt's total size was logged, never compared across boards. Why the lab
// missed it: no fixture had more than a few boards. Invariant: the opening is a one-page tutor's summary (goal and
// days left, one line per word, last bet and result, the child, items due) whose size does not grow with board count;
// everything else is one `look` away.

const now = new Date("2026-12-10T18:00:00Z");
const opening = (boards: number, daysLeft: number | null = 5) => tutorOpening({
  cycle: longHistoryCycle({ boards, words: 60 }), now, childName: "Lab", subject: "spelling",
  goal: "The goal: she wants to come back to Sunny and knows her words by the school test.", schoolTest: { line: daysLeft === null ? "No school test date recorded." : `Her school test is in ${daysLeft} days.`, daysLeft },
  menu: ["word-radar:hidden_word_recall", "word-radar:visible_read", "generated-game"], allowedActions: ["generate_support", "generate_quest", "collect_more_evidence"],
  child: { grade: 3, interests: ["horses", "drawing"], accommodations: ["words read aloud", "short breaks"] }, notes: ["2026-12-01: a parent says short rounds work best."],
  lookSections: ["observations", "decisions", "every_answer", "played_games", "track_record", "ledger"],
});
/** The whole opening as the loop sends it: the summary plus the allowed values it moved out of the tools. */
async function sentOpening(boards: number) {
  const kit = spellingSuccessorToolkit(longHistoryFacts({ boards, words: 60 }));
  let text = "";
  await runPlannerToolLoop({ label: "lab-opening", prompt: opening(boards), model: "claude-sonnet-5", maxTokens: 1000, tools: kit.tools, state: kit.initialState(), finished: kit.finished,
    send: async request => { text = (request.messages[0].content as Array<{ text?: string }>).map(block => block.text ?? "").join(""); throw new Error("lab_stop"); } }).catch(error => { if (!String(error).includes("lab_stop")) throw error; });
  return text;
}

describe("REL-01 rows 3 and 4: a one-page opening that does not grow with her history", () => {
  it("board 15's opening is within 20% of board 3's, and under the budget (half of today's 86k)", async () => {
    const three = await sentOpening(3), fifteen = await sentOpening(15);
    console.log(` 🎮 [rel-01] [opening-size] boards3=${three.length} boards15=${fifteen.length} budget=${OPENING_BUDGET_CHARS}`);
    expect(fifteen.length).toBeLessThanOrEqual(three.length * 1.2);
    expect(fifteen.length).toBeLessThanOrEqual(OPENING_BUDGET_CHARS);
    expect(OPENING_BUDGET_CHARS).toBeLessThanOrEqual(43_000);
  });
  it("reads like a tutor's summary: goal and days left, one line per word, last bet and result, the child, items due", () => {
    const text = opening(15);
    expect(text).toContain("Her school test is in 5 days.");
    const lines = text.split("\n").filter(line => /^- word\d+ \[/.test(line));
    expect(lines).toHaveLength(60);
    expect(text).toContain("Experiment 15: shorter rounds.");
    expect(text).not.toContain("Experiment 14: shorter rounds.");
    expect(text).toContain("horses");
    expect(text).toContain("words read aloud");
    expect(text).toMatch(/Due for review/);
    for (const section of ["observations", "decisions", "every_answer"]) expect(text).toContain(section);
  });
});

// Review 2026-12-10: three facts the old question carried must stay on the one page.
describe("REL-01 review: what stays on the one page", () => {
  const base = (over: Partial<Parameters<typeof tutorOpening>[0]>) => tutorOpening({
    cycle: longHistoryCycle({ boards: 4, words: 20 }), now, childName: "Lab", subject: "spelling", goal: "The goal.", schoolTest: { line: "Test in 5 days.", daysLeft: 5 },
    menu: ["generated-game"], allowedActions: ["generate_support"], child: {}, notes: [], lookSections: ["observations"], ...over });
  it("shows a graded paper whole on page one: a note is never cut mid-paper (owner 2026-12-19)", () => {
    const paper = `[school:q1] 2026-12-01, teacher (graded test): ${Array.from({ length: 10 }, (_, i) => `Q${i + 1}: a made-up question about shells | she wrote: ${i} | answer: ${i} | teacher marked: right`).join(" / ")}`;
    expect(base({ notes: [paper] })).toContain(paper);
  });
  it("a stop Sunny failed to deliver is said as Sunny's failure, before her standing, so it is never read as hers", () => {
    const blocked = "Stops you planned that Sunny failed to deliver (system failures, counted by code; not her choice and not your plan):\n- Board 3: Lab Stop, blocked";
    const text = base({ systemBlocked: blocked });
    expect(text).toContain(blocked);
    expect(text.indexOf(blocked)).toBeLessThan(text.indexOf("Where she stands"));
    expect(base({ systemBlocked: "" })).not.toContain("failed to deliver");
  });
  it("the runtime hands the opening its system-blocked stops", async () => {
    const { readFileSync } = await import("node:fs");
    const source = readFileSync(`${__dirname}/learningCycleRuntime.ts`, "utf8");
    expect(source.slice(source.indexOf("const openingFor="), source.indexOf("const openingFor=") + 1500)).toContain("systemBlocked");
  });
  it("her favorites and newest signals survive a long about-her in the shape the runtime passes", () => {
    const childVoice = { aboutHer: `Who she is: ${"x".repeat(6000)}`, favorites: ["lab favorite game"], recentSignals: [{ at: "2026-12-09", kind: "stated_preference", about: "games", feeling: "likes", text: "lab signal: more racing" }] };
    const text = base({ child: { demographics: { grade: 3 }, childVoice } });
    expect(text).toContain("lab favorite game");
    expect(text).toContain("lab signal: more racing");
    expect(text).toContain('"grade":3');
    expect(text.length).toBeLessThan(base({}).length + 3_000);
  });
  it("her graded school-test results are one line", () => {
    const cycle = longHistoryCycle({ boards: 2, words: 20 });
    (cycle.observations as any[]).push(
      { observationId: "school-1", sourceId: "returned-work:lab", itemId: "hw-lab:list:word0", childResponse: "word0", result: { correct: true }, assistance: { status: "unassisted", scaffolds: [] }, exposure: "previously_practiced", provenance: "graded_work", observedAt: "2026-11-20T12:00:00Z", confounds: [], constructLinks: [] },
      { observationId: "school-2", sourceId: "returned-work:lab", itemId: "hw-lab:list:word1", childResponse: "wurd1", result: { correct: false }, assistance: { status: "unassisted", scaffolds: [] }, exposure: "previously_practiced", provenance: "graded_work", observedAt: "2026-11-20T12:00:00Z", confounds: [], constructLinks: [] });
    expect(base({ cycle })).toMatch(/Graded school test: 1 of 2 right \(2026-11-20\)/);
    expect(base({})).toContain("Graded school test: none returned yet");
  });
});

describe("REL-01 row 6: review coverage, checked by code on the board", () => {
  const cycle = longHistoryCycle({ boards: 6, words: 20 });
  it("each word's status comes from her answers: solid, shaky, missed or unseen, with the day last practiced", () => {
    const rows = itemStatusRows(longHistoryCycle({ boards: 2, words: 60 }), now);
    expect(new Set(rows.map(row => row.status))).toEqual(new Set(["solid", "shaky", "missed", "unseen"]));
    expect(rows.find(row => row.status === "unseen")?.lastPracticed).toBeNull();
    expect(rows.find(row => row.status !== "unseen")?.lastPracticed).toMatch(/^2026-11-0\d$/);
  });
  it("shaky and missed words are due; in test week every list word not yet retrieved on her own is due", () => {
    const rows = itemStatusRows(cycle, now);
    const due = dueForReview(rows, { now, daysLeft: 10 });
    expect(due.length).toBeGreaterThan(0);
    expect(due.every(id => ["shaky", "missed"].includes(rows.find(row => row.id === id)!.status) || rows.find(row => row.id === id)!.status === "solid")).toBe(true);
    const testWeek = dueForReview(rows, { now, daysLeft: 3 });
    expect(testWeek.length).toBeGreaterThanOrEqual(due.length);
    for (const row of rows.filter(row => row.status !== "solid")) expect(testWeek).toContain(row.id);
  });
  it("finds every due word missing from a board, and every list word not retrieved before the test", () => {
    const rows = itemStatusRows(cycle, now);
    const due = dueForReview(rows, { now, daysLeft: 3 });
    const all = rows.map(row => row.id);
    expect(reviewCoverage({ due, listItems: all, testWeek: true, boards: [{ itemIds: all }] })).toEqual({ missingDue: [], notRetrieved: [] });
    const partial = reviewCoverage({ due, listItems: all, testWeek: true, boards: [{ itemIds: due.slice(1) }] });
    expect(partial.missingDue).toEqual([due[0]]);
    expect(partial.notRetrieved).toContain(due[0]);
    expect(reviewCoverage({ due, listItems: all, testWeek: false, boards: [{ itemIds: due }] }).notRetrieved).toEqual([]);
  });
});

// Steering audit 2026-12-13 (owner: "feel free to use the companion in any type of game if it's warranted"). The opening
// told the tutor only that her companion talks with her during each activity; nothing said the tutor may give her a part
// in a stop, so no board ever asked for one. The door is open, and the opening says where the wish goes: the stop's story,
// which the game builder and her companion both read. Whether to use it stays the tutor's.
describe("steering audit: the companion door in the tutor's opening", () => {
  it("tells the tutor her companion can take any part in a stop, and that the stop's story is where to say so", () => {
    const text = opening(3);
    expect(text).toMatch(/Her companion can take any part you give her in a stop/);
    expect(text).toMatch(/Feel free to use her if it is warranted/);
    expect(text).toMatch(/stop's story/);
  });
});

// 2026-12-25 (owner: "the persona was one failure point. It really needs to look for patterns"). The page told the tutor to
// "look only for what it does not answer", and a new homework was planned by "Sunny's assignment planner", not her tutor.
describe("one tutor, who looks for patterns", () => {
  it("is the same person at a new homework and at the next board", () => {
    const who = tutorPersona("Lab").replace("You're Lab's tutor.", "");
    expect(opening(3)).toContain(who);
    expect(learningPlannerInstructions("spelling").text).toContain(who);
    expect(learningPlannerInstructions("geology").text).toContain(who);
  });
  it("wants the idea behind the mistakes, and is never told to look less", () => {
    expect(tutorPersona("Lab")).toMatch(/pattern/);
    expect(tutorPersona("Lab")).toMatch(/doesn't understand yet/);
    expect(opening(3)).not.toMatch(/look only for/);
    expect(opening(3)).toMatch(/every subject, month by month/);
  });
  it("is a person, not a procedure: no orders in it", () => {
    expect(tutorPersona("Lab")).not.toMatch(/\b(must|always|never do|first,|step \d|make sure|do not)\b/i);
  });
});
