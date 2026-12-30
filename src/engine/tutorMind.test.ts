import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { openChart } from "../chart/db";
import type { ChartEvent } from "../chart/eventTypes";
import { exportEvents } from "../chart/exportEvents";
import { recordFact } from "../chart/spelling/record";
import { makeFixIt, nextToTeach, type LessonDraft } from "./fixIt";
import type { LearningCycleRecordV2 } from "./learningCycleRepository";
import { problemList, problemsForPlanner } from "./lookBack";
import { lookMissing } from "./loopWatch";
import { askTutor, LOOKS, sitDown, type TutorSubject } from "./tutorMind";

// Contract 87 (owner, 2026-12-27): every tutor, now and later, starts fresh with good notes, from one shared mind. A person
// caught mistakes that had come back for months: nothing carried a problem from one lesson to the next, and what one tutor
// learned to do the other could not. The log showed each lesson as complete, and no test asked what the next tutor knows.
const CHILD = "lab-child", GLYPHS: TutorSubject = { subject: "glyphs", answersAre: "asked is the glyph shown; wrote is its name.", sameQuestion: (a, b) => a.split(" ")[1] === b.split(" ")[1] };
type Row = [asked: string, wrote: string, right: boolean | null, day: string];
const homework = (id: string, domain: string, rows: Row[]) => ({ schemaVersion: 2, childId: CHILD, homeworkId: id, domain, createdAt: `${rows[0]![3]}T15:00:00.000Z`, assignment: { title: id, targets: [] }, nodes: [{ nodeId: "n", title: "Stop", evidenceContract: { itemContracts: Object.fromEntries(rows.map(([asked]) => [asked, { id: asked, prompt: asked }])) } }],
  observations: rows.map(([asked, wrote, correct, day], i) => ({ observationId: `${id}-${i}`, sourceId: "activity:n", itemId: asked, childResponse: wrote, constructLinks: [], result: { correct }, assistance: { status: "unassisted", scaffolds: [] }, exposure: "unseen", provenance: "practice", observedAt: `${day}T15:00:00.000Z`, confounds: [] })) }) as unknown as LearningCycleRecordV2;
const PAST: Row[] = [["turn zib", "biz", false, "2026-10-02"], ["turn mup", "mup", false, "2026-10-09"], ["name mup", "mup", true, "2026-10-09"], ["turn wug", "wug", false, "2026-10-10"]];
/** An answer nobody could mark: it proves nothing. */
const UNMARKED: Row = ["say why", "because", null, "2026-10-09"];
const cite = ([asked, wrote, , day]: Row) => ({ day, asked, wrote });
const WRONG = PAST.filter(row => !row[2]).map(cite);
type Note = { same_as: string; name: string; seems_to: string; answers: { day: string; asked: string; wrote: string }[] };
const note = (over: Partial<Note> = {}): Note => ({ same_as: "", name: "Turning means nothing yet", seems_to: "She copies the glyph", answers: WRONG, ...over });

let root = "", logs: string[] = [];
beforeEach(() => {
  logs = []; root = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-mind-"));
  for (const kind of ["log", "warn", "error"] as const) vi.spyOn(console, kind).mockImplementation((...line: unknown[]) => { logs.push(line.map(String).join(" ")); });
  vi.stubEnv("SUNNY_CHART_DIR", path.join(root, "charts")); vi.stubEnv("SUNNY_CERTIFICATION_RUN_ID", ""); vi.stubEnv("SUNNY_LESSONS_ON_PLAN", "");
  const games = path.join(root, "web/public/games/cookoff"); fs.mkdirSync(path.join(games, "elli-classroom"), { recursive: true });
  openChart(CHILD).close();
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); fs.rmSync(root, { recursive: true, force: true }); });
const events = (): ChartEvent[] => { const db = openChart(CHILD, { readonly: true }); try { return exportEvents(db); } finally { db.close(); } };
const at = (day: string) => new Date(`${day}T21:00:00.000Z`);
const sit = (rows: Row[] = PAST, day = "2026-10-12", over: Partial<Parameters<typeof sitDown>[0]> = {}) => sitDown({ childId: CHILD, tutor: GLYPHS, model: "lab", cycles: [homework("hw", "glyphs", rows)], events: events(), child: () => ({ demographics: { grade: 3 }, childVoice: { aboutHer: "Likes kites.", favorites: [] }, teachingNotes: [{ date: "2026-10-01", text: "Goes slowly in the morning." }] }), now: at(day), ...over });
const write = (problems: Note[], rows = PAST, day = "2026-10-12") => sit(rows, day).desk!.note.run(null, { problems }) as { ok: boolean; result: { kept: string[]; refused: { name: string; why: string }[] } };
const record = (type: "fix_it.made" | "fix_it.answered", payload: unknown, day: string) => { const db = openChart(CHILD); try { recordFact(db, type, payload as never, { occurred_at: at(day).toISOString() }); } finally { db.close(); } };
/** A lesson for the problem and her answers to its three checks: what closes a problem (contract 82). */
const SETS = [["right_after", 5], ["next_day", 5], ["week_later", 10]] as const;
const teach = (problemId: string, days: [string, string?, string?], miss?: string) => {
  const questions = SETS.flatMap(([set, n]) => Array.from({ length: n }, (_, i) => ({ id: `${set}-${i}`, set, kind: "cards", ask: `new ${set}${i}`, answer: "x" }))), lessonId = `${problemId}:lesson-1`;
  record("fix_it.made", { lessonId, subject: "glyphs", problemId, attempt: 1, title: "t", story: "s", picture: "p", cause: "c", approach: "a", why: "w", sources: [], model: "lab", costUsd: 0, steps: [["say", "x"]], questions }, days[0]);
  SETS.forEach(([set], i) => { if (days[i]) for (const row of questions.filter(question => question.set === set)) record("fix_it.answered", { lessonId, set, questionId: row.id, asked: row.ask, wrote: "x", correct: miss !== set }, days[i]!); });
};
const list = () => problemList(events());

describe("one list of open problems, for every tutor", () => {
  it("opens a problem that points at real answers, and shows every open one, newest answer included, with no cap", () => {
    expect(write(Array.from({ length: 45 }, (_, i) => note({ name: `Problem number ${i}` }))).result.kept).toHaveLength(45);
    const text = sit().desk!.text();
    for (let i = 0; i < 45; i++) expect(text).toContain(`Problem number ${i}:`);
    expect(text).toMatch(/newest: 2026-10-10 "turn wug" -> "wug"/); expect(text).toMatch(/the record is right/);
  });

  it("refuses and logs a problem with no real mistake behind it, and keeps the others", () => {
    const { result } = write([note({ name: "Invented", answers: [{ ...WRONG[0]!, wrote: "never written" }] }), note(), note({ name: "Nothing cited", answers: [] }), note({ name: "All right", answers: [cite(PAST[2]!)] }), note({ name: "Never marked", answers: [cite(UNMARKED)] }), note({ same_as: "nobody" })], [...PAST, UNMARKED]);
    expect(result.kept).toHaveLength(1); expect(result.refused.map(row => row.name)).toEqual(["Invented", "Nothing cited", "All right", "Never marked", "Turning means nothing yet"]);
    expect(logs.filter(line => line.includes("[tutor-mind] [note] [refused]"))).toHaveLength(5);
    expect(list()).toHaveLength(1);
  });

  it("lets a tutor reword a problem and add evidence, never remove it", () => {
    const id = write([note({ answers: WRONG.slice(0, 1) })]).result.kept[0]!;
    write([note({ same_as: id, name: "She turns by copying", answers: [] })]);
    write([note({ same_as: id, name: "She turns by copying", answers: WRONG })]);
    expect(list()).toMatchObject([{ problemId: id, name: "She turns by copying", tries: 3 }]);
    write([note({ name: "Another" })]);
    expect(list()).toHaveLength(2);
  });

  it("closes only on her own answers to new questions, right after a lesson, on a later day and a week later", () => {
    const id = write([note()]).result.kept[0]!;
    // Being right on the old questions again closes nothing: that could be memory.
    sit([...PAST, ["turn zib", "biz!", true, "2026-10-14"], ["turn zib", "biz!", true, "2026-10-20"]], "2026-10-21");
    expect(list()[0]!.fixedOn).toBeUndefined(); expect(sit().desk!.text()).toMatch(/cannot tell yet/i);
    teach(id, ["2026-10-13", "2026-10-14"]);
    expect(list()[0]!.fixedOn).toBeUndefined();
  });

  it("is closed after the last check, and code opens it again when the mistake returns, for every reader of the list", () => {
    const id = write([note()]).result.kept[0]!;
    teach(id, ["2026-10-13", "2026-10-14", "2026-10-21"]);
    expect(list()[0]!.fixedOn).toBe("2026-10-21"); expect(sit().desk!.text()).not.toContain("Turning means nothing");
    sit([...PAST, ["name tof", "x", false, "2026-10-23"]], "2026-10-24");
    expect(list()[0]!.fixedOn).toBe("2026-10-21");
    // Another wording of a question it was seen in: which questions are the same is the subject's to say.
    const back = sit([...PAST, ["again zib", "zib", false, "2026-10-23"]], "2026-10-24").desk!.text();
    expect(back).toMatch(/Turning means nothing.*again zib.*came back/s);
    expect(list()[0]).toMatchObject({ cameBack: true }); expect(list()[0]!.fixedOn).toBeUndefined();
    const saved = events().length; sit([...PAST, ["again zib", "zib", false, "2026-10-23"]], "2026-10-24"); expect(events()).toHaveLength(saved);
  });

  it("stays open when a later check fails", () => {
    const id = write([note()]).result.kept[0]!;
    teach(id, ["2026-10-13", "2026-10-14", "2026-10-21"], "week_later");
    expect(list()[0]!.fixedOn).toBeUndefined();
  });

  it("a note as narrow as one mistake is kept for tutors, and becomes a lesson or a line for the Planner only at the look-back's own measure", () => {
    const id = write([note({ answers: WRONG.slice(0, 1) })]).result.kept[0]!;
    expect(sit().desk!.text()).toContain("Turning means nothing"); expect(problemsForPlanner(list(), "glyphs")).toBe(""); expect(nextToTeach(events(), "glyphs", "2026-10-13")).toMatchObject({ none: expect.any(String) });
    write([note({ same_as: id })]);
    expect(problemsForPlanner(list(), "glyphs")).toContain("Turning means nothing"); expect(nextToTeach(events(), "glyphs", "2026-10-13")).toMatchObject({ problem: { problemId: id } });
  });

  it("a note is not a homework's look back: a missed look is still owed", () => {
    const db = openChart(CHILD); recordFact(db, "look_back.recorded", { homeworkId: "old", subject: "glyphs", from: "2026-09-01", to: "2026-10-01", answers: 1, wrong: 1, model: "lab", problems: [] }, { occurred_at: at("2026-10-01").toISOString() }); db.close();
    write([note()]);
    expect(lookMissing(events(), homework("hw", "glyphs", PAST), () => [homework("hw", "glyphs", PAST)], at("2026-10-12"))).toBe(true);
  });

  it("goes on without the list when it cannot be saved or read", () => {
    const { desk } = sit(); vi.stubEnv("SUNNY_CHART_DIR", "");
    expect(desk!.note.run(null, { problems: [note()] })).toMatchObject({ ok: false }); expect(logs.join("\n")).toContain("[tutor-mind] [note] [failed]");
    const blind = sitDown({ childId: CHILD, tutor: GLYPHS, model: "lab", child: () => { throw new Error("no file"); }, cycles: [], now: at("2026-10-12") });
    expect(blind).toMatchObject({ answers: [], aboutHer: "" }); expect(blind.desk).toBeUndefined();
  });
});

type Sent = { tools: { name: string }[]; messages: { role: string; content: unknown }[] };
const use = (name: string, input: unknown = {}, id = "t") => ({ type: "tool_use", id, name, input });
const look = (id?: string) => use("query_record", { sql: "SELECT asked, wrote FROM answers" }, id);
let sent: Sent[] = [];
/** A stand-in for the model: each turn's blocks in order, the last one again when they run out. */
const client = (turns: (unknown[] | Error)[], tokens = 10) => { sent = []; return { messages: { stream: (request: Sent) => {
  const turn = turns[Math.min(sent.push(request), turns.length) - 1]!;
  return { on: () => {}, finalMessage: async () => { if (turn instanceof Error) throw turn; return { id: "m", stop_reason: "tool_use", usage: { input_tokens: tokens, output_tokens: 1 }, content: turn }; } };
} } } as never; };
const names = (row: Sent) => row.tools.map(tool => tool.name);

describe("she looks things up before she delivers", () => {
  const deliver = use("deliver", { ok: 1 }), tool = { name: "deliver", description: "d", input_schema: { type: "object" as const, properties: {} } };
  const run = vi.fn((): unknown => ({ ok: true, result: { rows: ["zib"] } })), noted = vi.fn(() => ({ ok: true, result: {} }));
  beforeEach(() => { run.mockReset(); run.mockImplementation(() => ({ ok: true, result: { rows: ["zib"] } })); noted.mockClear(); });
  const desk = { childId: "lab", text: () => "HER NOTES", look: { name: "query_record", description: "d", schema: z.object({ sql: z.string() }), run }, note: { name: "note_problems", description: "d", schema: z.object({ problems: z.array(z.string()) }), run: noted }, audit: { name: "audit_teaching", description: "d", schema: z.object({}), run: noted } } as never;
  const ask = (turns: (unknown[] | Error)[], tokens?: number) => askTutor({ client: client(turns, tokens), model: "claude-opus-5-5", question: "Teach her.", deliver: [tool], maxTokens: 1000, stallMs: 1000, desk, missing: "nothing_delivered" });

  it("can deliver at once: looking is hers to choose", async () => {
    expect((await ask([[deliver]])).answer).toEqual({ name: "deliver", input: { ok: 1 } });
    expect(sent).toHaveLength(1); expect(names(sent[0]!)).toEqual(["query_record", "note_problems", "audit_teaching", "deliver"]);
    expect((sent[0] as unknown as { tool_choice: unknown }).tool_choice).toEqual({ type: "auto" });
    expect(JSON.stringify(sent[0]!.messages)).toContain("HER NOTES"); expect(run).not.toHaveBeenCalled();
  });
  it("is given what she looked up, keeps a note written in the same breath as the lesson, and counts every token", async () => {
    const out = await ask([[look()], [use("note_problems", { problems: ["x"] }, "n"), deliver]]);
    expect(JSON.stringify(sent[1]!.messages)).toContain("zib"); expect(noted).toHaveBeenCalledTimes(1);
    expect(out.usage).toEqual({ inputTokens: 20, outputTokens: 2 });
  });
  it("carries on when a lookup is refused, throws or is badly asked, and logs each", async () => {
    run.mockImplementationOnce(() => ({ ok: false, error: "no such column" })).mockImplementationOnce(() => { throw new Error("disk gone"); });
    expect((await ask([[look()], [look()], [use("query_record", { wrong: 1 })], [deliver]])).answer.name).toBe("deliver");
    expect(logs.filter(line => line.includes("[tutor-mind] [look] [failed]"))).toHaveLength(3); expect(sent).toHaveLength(4);
  });
  it("stops at the count, also inside one turn, and still delivers with what she has", async () => {
    await ask([...Array.from({ length: LOOKS.calls }, () => [look()]), [deliver]]);
    expect(run).toHaveBeenCalledTimes(LOOKS.calls); expect(names(sent.at(-1)!)).toEqual(["note_problems", "audit_teaching", "deliver"]);
    run.mockClear(); await ask([Array.from({ length: LOOKS.calls + 9 }, (_, i) => look(`t${i}`)), [deliver]]);
    expect(run).toHaveBeenCalledTimes(LOOKS.calls);
  });
  it("stops at the cost", async () => { await ask([[look()], [deliver]], 1_000_000); expect(names(sent[1]!)).not.toContain("query_record"); });
  it.each([["the call breaks", new Error("connection lost")], ["she only talks", [{ type: "text", text: "Let me think." }]]])("is asked once, as before, when %s", async (_why, second) => {
    expect((await ask([[look()], second, [deliver]])).answer.name).toBe("deliver");
    expect(names(sent[2]!)).toEqual(["deliver"]); expect(sent[2]!.messages).toEqual([{ role: "user", content: "Teach her." }]);
    expect(logs.join("\n")).toContain("[tutor-mind] [looks-set-aside]");
  });
  it("never runs on: one who only looks is asked a bounded number of times, then it fails as before", async () => {
    await expect(ask([[look()]])).rejects.toThrow("nothing_delivered"); expect(sent.length).toBeLessThanOrEqual(LOOKS.calls + 3);
  });
});

describe("every tutor has the same mind", () => {
  const word = (value: string) => ({ kind: "word" as const, ask: "", word: value, sentence: `Say ${value}.`, answer: "" });
  const WORDS = ["dust", "bump", "band", "drab", "lamb", "dent", "blob", "sad", "bond", "bulb", "daub", "brisk", "dusk", "bland", "dub", "rib", "grid", "bud", "dab", "bid"].map(word);
  const lesson: LessonDraft = { title: "Which Way", story: "s", picture: "p", cause: "c", approach: "a", why: "w", steps: [["showText", "cub", "b"], ["say", "Look."], ["clearBoard"], ["askWord", "tub", "A tub.", {}]], checks: { right_after: WORDS.slice(0, 5), next_day: WORDS.slice(5, 10), week_later: WORDS.slice(10) } };

  it("a subject Sunny never had brings only its small value, and gets the file, the lookup, the list and the evidence check", async () => {
    const start = sit(), { desk } = start;
    expect(start).toMatchObject({ grade: 3, aboutHer: "Likes kites.", familyNotes: ["2026-10-01: Goes slowly in the morning."] });
    expect(start.answers).toContain('turn zib | 2026-10-02 "biz" wrong'); expect(desk!.text()).toContain(GLYPHS.answersAre);
    write([note()]);
    const asked = client([[look()], [use("note_problems", { problems: [note({ name: "Invented", answers: [{ day: "2026-10-02", asked: "no", wrote: "no" }] })] }, "n")], [use("deliver_lesson", lesson)]]);
    const made = await makeFixIt({ childId: CHILD, subject: "glyphs", tutor: GLYPHS, now: at("2026-10-13"), rootDir: root, cycles: [homework("hw", "glyphs", PAST)], client: asked, speak: async () => Buffer.from("x"), research: async () => ({ notes: "", sources: [] }) });
    expect(made).toMatchObject({ title: "Which Way", subject: "glyphs" });
    const first = JSON.stringify(sent[0]!.messages);
    expect(names(sent[0]!).slice(0, 2)).toEqual(["query_record", "note_problems"]); for (const text of ["Turning means nothing", GLYPHS.answersAre!, "turn zib | 2026-10-02"]) expect(first).toContain(text);
    expect(JSON.stringify(sent[1]!.messages)).toContain("biz"); expect(JSON.stringify(sent[2]!.messages)).toContain("no mistake in her record");
    const source = fs.readFileSync(path.resolve("src/engine/tutorMind.ts"), "utf8");
    expect(source).not.toMatch(/["'`](math|spelling|reading|glyphs)["'`]/);
  });

  it("a draft for a parent to read saves nothing, not even a note", async () => {
    write([note()]); const saved = events().length;
    const made = await makeFixIt({ childId: CHILD, subject: "glyphs", tutor: GLYPHS, now: at("2026-10-13"), rootDir: root, cycles: [homework("hw", "glyphs", PAST)], draftOnly: true, client: client([[look(), use("note_problems", { problems: [note({ name: "Another" })] }, "n")], [use("deliver_lesson", lesson)]]), research: async () => ({ notes: "", sources: [] }) });
    expect(made).toMatchObject({ title: "Which Way" }); expect(events()).toHaveLength(saved);
  });

  it("no tutor asks the AI any other way: a new file that calls a model directly has to be named here as not a tutor", () => {
    const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap(row => row.isDirectory() ? files(path.join(dir, row.name)) : /\.ts$/.test(row.name) && !/\.test\.ts$|harness\.ts$/.test(row.name) ? [path.join(dir, row.name)] : []);
    const direct = files(path.resolve("src")).filter(file => /requestPlannerMessage\(|\.messages\s*\.(create|stream)\(/.test(fs.readFileSync(file, "utf8"))).map(file => path.relative(path.resolve("src"), file)).filter(file => !/^(tests|scripts)\//.test(file) && file !== "engine/tutorMind.ts");
    expect(direct.sort()).toEqual(NOT_TUTORS);
    expect(fs.readFileSync(path.resolve("src/bonus/bonusTutor.ts"), "utf8").match(/await askTutor\(/g)).toHaveLength(2);
    expect(fs.readFileSync(path.resolve("src/engine/fixIt.ts"), "utf8").match(/await askTutor\(/g)).toHaveLength(1);
  });
});
/** Planners, builders, readers and companions: they have their own ways of being asked. None of them writes a lesson at a tutor's desk. */
const NOT_TUTORS = [
  "agents/classifier/classifier.ts", "agents/psychologist/psychologist.ts", "agents/translator/translator.ts", "chart/spelling/provider.ts",
  "engine/adaptiveMathDiscovery.ts", "engine/assignmentPlanner.ts", "engine/baselineMechanicBrief.ts", "engine/baselineShellAutoAttach.ts",
  "engine/childFacingVisualGate.ts", "engine/directExperienceFeedback.ts", "engine/directMathExperience.ts", "engine/learningCycleRuntime.ts",
  "engine/longitudinalLearning.ts", "engine/lookBack.ts", "engine/patternLook.ts", "engine/plannerToolProvider.ts",
  "engine/plannerTransport.ts", "engine/returnedWorkPipeline.ts", "engine/sessionHandoff.ts", "engine/sessionLook.ts",
  "engine/spellingGameBuilder.ts", "engine/webResearch.ts", "server/childFactExtractor.ts", "server/companionInteractionMemory.ts",
  "server/roomTalk.ts", "server/routes.ts", "sunny.ts", "utils/loadHomeworkFolder.ts",
];
