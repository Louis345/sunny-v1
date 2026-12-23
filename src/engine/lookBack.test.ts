import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openChart } from "../chart/db";
import { exportEvents } from "../chart/exportEvents";
import type { LearningCycleRecordV2 } from "./learningCycleRepository";
import { answersBetween, lookBack, lookBackQuestion, problemList, problemReport, type LookBackReply } from "./lookBack";
import { pastNotebook, type PastWeeksArchive } from "./pastWeeks";

// LOOKBACK-01 (owner, 2026-12-23: "the same retrospection should be happening agnostically to any domain").
// A human saw one letter mix-up that had come back in ten words over six weeks; Sunny had every answer and never added
// them up. No log failed: each list was judged alone, and the old pattern finder read files that had stopped months
// before. The lab missed it because no test ever looked across lists. These tests do, for subjects that do not exist.
const CHILD = "lab-look";
const NOW = new Date("2026-12-20T15:00:00.000Z");
let n = 0;
type Row = [asked: string, wrote: string, correct: boolean | null, at: string, help?: "unassisted" | "assisted" | "unknown"];
/** Any subject: the only thing a subject brings is its saved answers. */
const cycle = (homeworkId: string, domain: string, rows: Row[], extra: Record<string, unknown> = {}) => {
  const ids = new Map(rows.map(([asked]) => [asked, `${homeworkId}:${asked}`]));
  return { schemaVersion: 2, childId: CHILD, homeworkId, domain, createdAt: rows[0]![3], assignment: { title: homeworkId, targets: [] },
    nodes: [{ nodeId: `${homeworkId}:n`, title: "Stop", evidenceContract: { itemContracts: Object.fromEntries([...ids].map(([asked, id]) => [id, { id, prompt: asked }])) } }],
    observations: rows.map(([asked, wrote, correct, at, help = "unassisted"]) => ({ observationId: `o${++n}`, sourceId: `activity:${homeworkId}:n`, itemId: ids.get(asked), childResponse: wrote,
      constructLinks: [], result: correct === null ? {} : { correct }, assistance: { status: help, scaffolds: [] }, exposure: "unseen", provenance: "practice", observedAt: at, confounds: [] })), ...extra } as unknown as LearningCycleRecordV2;
};
const at = (day: string) => `${day}T15:00:00.000Z`;
const LISTS = [
  cycle("hw-a", "spelling", [["bench", "dench", false, at("2026-11-10")], ["garden", "garden", true, at("2026-11-10")], ["ladder", "labber", false, at("2026-11-12")]]),
  cycle("hw-b", "spelling", [["cabin", "cadin", false, at("2026-12-02")], ["cabin", "cadin", false, at("2026-12-03")], ["cabin", "cabin", true, at("2026-12-04"), "assisted"]]),
  cycle("hw-e2", "spelling", [["hat", "hatt", false, at("2026-12-07")], ["run", "runn", false, at("2026-12-08")], ["sit", "sitt", false, at("2026-12-08")]]),
  cycle("hw-c", "chemistry", [["What floats on water?", "iron", false, at("2026-12-05")], ["What sinks?", "cork", false, at("2026-12-06")], ["Does oil sink in water?", "yes", false, at("2026-12-06")]]),
  cycle("hw-old", "spelling", [["bird", "dird", false, at("2026-08-01")]]),
];
const reply = (patterns: Partial<LookBackReply["patterns"][number]>[]): LookBackReply => ({ patterns: patterns.map(row => ({ same_as: "", name: "b and d swapped", seems_to: "picks the other letter", fault: "child", refs: [], ...row })) as LookBackReply["patterns"] });
/** The short number the question gave this wrong answer. */
const ref = (question: string, wrote: string) => Number(question.match(new RegExp(`#(\\d+) "${wrote}"`))![1]);

const BD = (question: string) => [ref(question, "dench"), ref(question, "labber"), ref(question, "cadin")];
const QUIET = (question: string) => [ref(question, "hatt"), ref(question, "runn"), ref(question, "sitt")];

describe("the look-back", () => {
  let root: string, logs: string[];
  beforeEach(() => {
    logs = [];
    vi.spyOn(console, "log").mockImplementation(line => { logs.push(String(line)); });
    vi.spyOn(console, "error").mockImplementation(line => { logs.push(String(line)); });
    root = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-look-"));
    vi.stubEnv("SUNNY_CHART_DIR", path.join(root, "charts")); vi.stubEnv("SUNNY_CERTIFICATION_RUN_ID", "");
    openChart(CHILD).close();
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); fs.rmSync(root, { recursive: true, force: true }); });
  const events = () => { const db = openChart(CHILD, { readonly: true }); try { return exportEvents(db); } finally { db.close(); } };
  const look = (subject: string, homeworkId: string, ask: (question: string) => Promise<LookBackReply>, now = NOW) =>
    lookBack({ childId: CHILD, subject, homeworkId, cycles: LISTS, now, ask: async question => ({ reply: await ask(question), model: "lab" }) });

  it("reads her answers across lists for one subject, inside the last two months, with the question beside each answer", () => {
    const rows = answersBetween(LISTS, { subject: "spelling", now: NOW });
    expect(rows.map(row => [row.asked, row.wrote, row.mark, row.help])).toEqual([["bench", "dench", "wrong", "alone"], ["garden", "garden", "right", "alone"], ["ladder", "labber", "wrong", "alone"],
      ["cabin", "cadin", "wrong", "alone"], ["cabin", "cadin", "wrong", "alone"], ["cabin", "cabin", "right", "helped"],
      ["hat", "hatt", "wrong", "alone"], ["run", "runn", "wrong", "alone"], ["sit", "sitt", "wrong", "alone"]]);
  });

  it("works for a subject Sunny has never had, with no code for it", async () => {
    await look("chemistry", "hw-d", async question => { expect(question).toContain("What floats on water?"); return reply([{ name: "floats and sinks reversed", refs: [ref(question, "iron"), ref(question, "cork"), ref(question, "yes")] }]); });
    expect(problemList(events(), { subject: "chemistry" })).toMatchObject([{ name: "floats and sinks reversed", tries: 3, questions: 3, days: 2, first: "2026-12-05", last: "2026-12-06" }]);
    expect(problemList(events(), { subject: "spelling" })).toEqual([]);
    const source = fs.readFileSync(path.resolve("src/engine/lookBack.ts"), "utf8");
    expect(source).not.toMatch(/["'`](spelling|math|reading)["'`]/);
  });

  it("counts in code: a pattern is the answers it points at, never a number the AI gives", async () => {
    await look("spelling", "hw-d", async question => reply([{ refs: [ref(question, "dench"), ref(question, "labber"), ref(question, "cadin"), 999] }]));
    expect(problemList(events(), { subject: "spelling" })).toMatchObject([{ name: "b and d swapped", tries: 4, questions: 3, days: 4, first: "2026-11-10", last: "2026-12-03" }]);
    expect(logs.join("\n")).toContain("[look-back] [ref] [unknown]");
  });

  it("keeps every problem open: one the next look does not name is still on the list, and a named one keeps its id and grows", async () => {
    await look("spelling", "hw-d", async question => reply([{ refs: BD(question) }, { name: "quiet problem", refs: QUIET(question) }]));
    await look("spelling", "hw-e", async question => { expect(question).toMatch(/P1: b and d swapped/); return reply([{ same_as: "P1", refs: [ref(question, "hatt")] }]); }, new Date("2026-12-21T15:00:00.000Z"));
    const list = problemList(events(), { subject: "spelling" });
    expect(list.map(row => [row.name, row.tries])).toEqual([["b and d swapped", 5], ["quiet problem", 3]]);
    expect(new Set(list.map(row => row.problemId)).size).toBe(2);
  });

  it("answers where she was on an earlier day", async () => {
    await look("spelling", "hw-d", async question => reply([{ refs: BD(question) }]));
    await look("spelling", "hw-e", async question => reply([{ same_as: "P1", refs: [ref(question, "hatt")] }]), new Date("2026-12-28T15:00:00.000Z"));
    expect(problemList(events(), { subject: "spelling", asOf: new Date("2026-12-22T00:00:00.000Z") })[0]!.tries).toBe(4);
    expect(problemList(events(), { subject: "spelling" })[0]!.tries).toBe(5);
    expect(problemReport(events(), new Date("2026-12-22T00:00:00.000Z"))).toMatch(/b and d swapped/);
  });

  it("looks once per homework, and a failed look never stops the homework: it says so and leaves the list as it was", async () => {
    let asked = 0;
    const once = async (question: string) => { asked++; return reply([{ refs: BD(question) }]); };
    await look("spelling", "hw-d", once); await look("spelling", "hw-d", once);
    expect(asked).toBe(1);
    await expect(look("spelling", "hw-e", async () => { throw new Error("provider down"); })).resolves.toBeUndefined();
    expect(logs.join("\n")).toContain("[look-back] [failed]");
    expect(problemList(events(), { subject: "spelling" })).toHaveLength(1);
  });

  it("asks nothing when she has no wrong answers to look at", async () => {
    await lookBack({ childId: CHILD, subject: "spelling", homeworkId: "hw-z", cycles: [], now: NOW, ask: async () => { throw new Error("must not ask"); } });
    expect(logs.join("\n")).toContain("[look-back] [skipped]");
  });

  it("uses the paper reader's mark when it disagrees with the teacher's", () => {
    const quiz = cycle("hw-q", "math", [["346 - 204", "550", true, at("2026-12-01")]]);
    quiz.observations![0]!.itemId = "quiz-1:6"; quiz.observations![0]!.prompt = "346 - 204";
    const read = [{ type: "paper.read", payload: { testId: "quiz-1", item: "6", readerMark: "wrong", teacherMark: "right", disagrees: true, reason: "142", modelId: "lab" } }] as never;
    expect(answersBetween([quiz], { subject: "math", now: NOW })[0]!.mark).toBe("right");
    expect(answersBetween([quiz], { subject: "math", now: NOW, events: read })[0]!.mark).toBe("wrong");
  });

  it("puts the open problems on page one of every subject's Planner, as facts and not orders", async () => {
    await look("spelling", "hw-d", async question => reply([{ refs: BD(question) }, { name: "stray keys", fault: "typing", refs: QUIET(question) }]));
    const archive: PastWeeksArchive = { version: 1, childId: CHILD, weeks: [], problems: problemList(events()) };
    const page = pastNotebook({ childId: CHILD, stage: "any-stage", subject: "spelling", archive });
    expect(page).toContain("b and d swapped"); expect(page).toContain("4 wrong tries on 3 different questions"); expect(page).not.toContain("stray keys"); expect(page).toContain("not proof");
    expect(pastNotebook({ childId: CHILD, stage: "any-stage", subject: "math", archive })).toBe("");
  });

  it("never sends her name", () => {
    expect(lookBackQuestion(answersBetween(LISTS, { subject: "spelling", now: NOW }), [], "spelling").question).not.toContain(CHILD);
  });

  // 2026-12-23, first run on real records: 28 "problems" for one subject, many of them one stuck word on one day.
  it("a problem reaches several different questions on more than one day; one stuck word is not on the list", async () => {
    await look("spelling", "hw-d", async question => reply([{ name: "one stuck word", refs: [ref(question, "cadin")] }, { name: "one day only", refs: [ref(question, "runn"), ref(question, "sitt")] }, { refs: BD(question) }]));
    expect(problemList(events(), { subject: "spelling" }).map(row => row.name)).toEqual(["b and d swapped"]);
    expect(logs.join("\n")).toMatch(/\[look-back\] \[pattern\] \[too-narrow\].*one stuck word/);
  });

  it("saves a long question cut at a space, and a report says apart what may not be her", async () => {
    const long = `${"word ".repeat(40)}end`; // the cut lands on a space, which the chart refuses untrimmed
    const lists = [cycle("hw-l", "history", [[long, "a", false, at("2026-12-01")], ["When?", "b", false, at("2026-12-02")], ["Where?", "c", false, at("2026-12-02")]])];
    await lookBack({ childId: CHILD, subject: "history", homeworkId: "hw-m", cycles: lists, now: NOW, ask: async question => ({ model: "lab", reply: reply([{ name: "half an answer saved", fault: "question", refs: [ref(question, "a"), ref(question, "b"), ref(question, "c")] }]) }) });
    expect(problemList(events(), { subject: "history" })).toHaveLength(1);
    expect(problemReport(events())).toMatch(/May not be her[\s\S]*half an answer saved/);
  });
});
