import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openChart } from "../chart/db";
import { exportEvents } from "../chart/exportEvents";
import { recordFact } from "../chart/spelling/record";
import { answerFixIt, checkDraft, fixItPage, fixItStop, lessonQuestion, makeFixIt, saveFixIt, wordLine, type LessonDraft } from "./fixIt";
import { fixItReport, treatments } from "./fixItRecord";
import type { LearningCycleRecordV2 } from "./learningCycleRepository";
import { problemList, problemsForPlanner } from "./lookBack";
import { spellingSuccessorToolkit, type SuccessorFacts } from "./spellingSuccessorTools";

// LOOKBACK-01 phase B, contract 82 (owner, 2026-12-23: "if I ever have to write something only for [one mix-up], the
// design has failed"). A human had to ask before anyone treated a mistake that had come back for six weeks. The logs
// showed no failure: the problem was listed and nothing acted on it. The lab missed it because no test asked what
// happens after a problem is named. These do, in subjects Sunny has and one it does not.
const CHILD = "lab-fix";
const day = (n: number) => new Date(Date.UTC(2026, 11, n, 17));
type Q = LessonDraft["checks"]["right_after"][number];
const word = (value: string): Q => ({ kind: "word", ask: "", word: value, sentence: `Say ${value}.`, answer: "" });
const number = (ask: string, answer: string): Q => ({ kind: "number", ask, answer });
const WORDS = ["dust", "bump", "band", "drab", "lamb", "dent", "blob", "sad", "bond", "bulb", "daub", "brisk", "dusk", "bland", "dub", "rib", "grid", "bud", "dab", "bid"];
const draft = (over: Partial<LessonDraft> = {}): LessonDraft => ({ title: "Which Way Round?", story: "Two letters lost their way.", picture: "Two signposts", cause: "She pictures one shape for both.", approach: "Trace the shape, then say it.",
  why: "Tracing while saying it is what the sources suggest.", steps: [["showText", "cub", "b"], ["say", "Look at the end."], ["clearBoard"], ["askWord", "tub", "A tub of water.", { wrong: [["showText", "tub", "b"]] }]],
  checks: { right_after: WORDS.slice(0, 5).map(word), next_day: WORDS.slice(5, 10).map(word), week_later: WORDS.slice(10).map(word) }, ...over });
const sums = (from: number, n: number) => Array.from({ length: n }, (_, i) => number(`Share ${(from + i) * 3} pens between 3 cups. How many in each?`, `${(from + i) * 3} / 3`));
const mathDraft = () => draft({ title: "Fair Shares", steps: [["showGroups", 4, 3], ["say", "Each cup gets the same."], ["clearBoard"], ["askNumber", "Share 12 pens between 4 cups. How many in each?", "12 / 4"]],
  checks: { right_after: sums(5, 5), next_day: sums(20, 5), week_later: sums(40, 10) } });
const asked = (homeworkId: string, domain: string, items: string[]) => ({ childId: CHILD, homeworkId, domain, createdAt: day(1).toISOString(), assignment: { title: homeworkId, targets: [] }, observations: [],
  nodes: [{ nodeId: "n", evidenceContract: { itemContracts: Object.fromEntries(items.map(prompt => [prompt, { id: prompt, prompt }])) } }] }) as unknown as LearningCycleRecordV2;

describe("the fix-it stop", () => {
  let root: string, logs: string[];
  beforeEach(() => {
    logs = [];
    for (const kind of ["log", "warn", "error"] as const) vi.spyOn(console, kind).mockImplementation((...line: unknown[]) => { logs.push(line.map(String).join(" ")); });
    root = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-fix-"));
    vi.stubEnv("SUNNY_CHART_DIR", path.join(root, "charts")); vi.stubEnv("SUNNY_CERTIFICATION_RUN_ID", "");
    const games = path.join(root, "web/public/games/cookoff"); fs.mkdirSync(path.join(games, "elli-classroom"), { recursive: true });
    for (const file of ["_library.js", "elli-classroom/index.html"]) fs.copyFileSync(path.resolve("web/public/games/cookoff", file), path.join(games, file));
    openChart(CHILD).close();
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); fs.rmSync(root, { recursive: true, force: true }); });
  const db = <T,>(work: (chart: ReturnType<typeof openChart>) => T): T => { const chart = openChart(CHILD); try { return work(chart); } finally { chart.close(); } };
  const events = () => db(exportEvents);
  const found = (subject: string, names: string[], on = day(2), fault: "child" | "question" = "child") => db(chart => recordFact(chart, "look_back.recorded", { homeworkId: `hw-${subject}-${on.getUTCDate()}`, subject, from: "2026-10-01", to: "2026-12-02", answers: 30, wrong: 9, model: "lab",
    problems: names.map((name, i) => ({ problemId: `${subject}:p${i + 1}`, name, seemsTo: "picks the other one", fault, answers: [1, 2, 3].map(n => ({ id: `${name}${n}${on.getUTCDate()}`, on: `2026-12-${String(on.getUTCDate()).padStart(2, "0")}`, asked: `asked ${n}`, wrote: `wrote ${n}` })) })) }, { occurred_at: on.toISOString() }));
  type Told = { research: string[]; write: string[] };
  const make = (subject: string, now: Date, lesson: () => LessonDraft = draft, told: Told = { research: [], write: [] }, extra: Partial<Parameters<typeof makeFixIt>[0]> = {}) => makeFixIt({ childId: CHILD, subject, now, rootDir: root, cycles: [asked("hw", subject, ["bend", "Share 9 pens between 3 cups. How many in each?"])],
    research: async question => { told.research.push(question); return { notes: "Practise one at a time.", sources: [{ title: "A study", url: "https://example.org/a" }] }; },
    write: async question => { told.write.push(question); return lesson(); }, speak: async () => Buffer.from("mp3"), ...extra });
  const answer = (subject: string, set: string, right: number, now: Date) => {
    const lesson = treatments(events(), subject).at(-1)!, rows = lesson.questions.filter(row => row.set === set);
    rows.forEach((row, i) => answerFixIt({ childId: CHILD, lessonId: lesson.lessonId, questionId: row.id, wrote: i < right ? String(row.answer) : "9999", now }));
  };

  it.each([["spelling", draft], ["math", mathDraft]] as const)("teaches the first open %s problem and puts it on her next board, with no code for that problem", async (subject, lesson) => {
    found(subject, ["mixes two up", "another"]);
    expect(fixItStop(CHILD, subject, day(2))).toBeUndefined();
    const told: Told = { research: [], write: [] };
    await make(subject, day(3), lesson, told);
    expect(told.write[0]).toContain("mixes two up"); for (const n of [1, 2, 3]) expect(told.write[0]).toContain(`"asked ${n}" -> "wrote ${n}"`); expect(told.write[0]).toContain("Practise one at a time.");
    expect(fixItStop(CHILD, subject, day(3))).toMatchObject({ set: "right_after", title: lesson().title, story: lesson().story });
    expect(treatments(events(), subject)).toMatchObject([{ problemId: `${subject}:p1`, attempt: 1, state: "ready", sources: [{ url: "https://example.org/a" }] }]);
    for (const file of ["fixIt.ts", "fixItRecord.ts"]) expect(fs.readFileSync(path.resolve("src/engine", file), "utf8")).not.toMatch(/["'`](spelling|math|reading)["'`]/);
  });

  it("never sends who she is or what she wrote to the web search, and asks nothing when there is nothing to treat", async () => {
    const told: Told = { research: [], write: [] };
    await make("spelling", day(3), draft, told);
    found("spelling", ["a confusing question"], day(2), "question");
    await make("spelling", day(3), draft, told);
    expect(told.write).toEqual([]);
    found("spelling", ["mixes two up"], day(4));
    await make("spelling", day(4), draft, told);
    expect(told.research[0]).toContain("mixes two up"); expect(told.research[0]).not.toMatch(/lab-fix|wrote 1|asked 1|picks the other one/);
  });

  it("makes one lesson at a time and none while hers is waiting to be played", async () => {
    found("spelling", ["mixes two up", "another"]);
    const told: Told = { research: [], write: [] };
    await Promise.all([make("spelling", day(3), draft, told), make("spelling", day(3), draft, told)]);
    await make("spelling", day(5), draft, told);
    expect(told.write).toHaveLength(1);
  });

  it("marks her answers in code, keeps her first try, and never tells the page the answer to a number", async () => {
    found("math", ["mixes two up"]); await make("math", day(3), mathDraft);
    const lesson = treatments(events(), "math")[0]!, first = lesson.questions[0]!;
    const page = fixItPage({ childId: CHILD, homeworkId: "hw", nodeId: "n1", lessonId: lesson.lessonId, set: "right_after", rootDir: root });
    const steps = JSON.parse(/id="classroom-lesson">(.*?)<\/script>/s.exec(page.html)![1]!).steps as unknown[][];
    expect(steps.filter(step => step[0] === "check")).toHaveLength(5);
    expect(steps.filter(step => step[0] === "check").every(step => !("answer" in (step[1] as object)))).toBe(true);
    expect(answerFixIt({ childId: CHILD, lessonId: lesson.lessonId, questionId: first.id, wrote: "1", now: day(3) })).toMatchObject({ saved: true });
    expect(answerFixIt({ childId: CHILD, lessonId: lesson.lessonId, questionId: first.id, wrote: String(first.answer), now: day(3) })).toMatchObject({ saved: false });
    expect(answerFixIt({ childId: CHILD, lessonId: lesson.lessonId, questionId: "nope", wrote: "1", now: day(3) })).toMatchObject({ saved: false });
    expect(treatments(events(), "math")[0]!.sets.right_after).toMatchObject({ answered: 1, right: 0, of: 5 });
  });

  it("a lesson that did not teach is thrown away: the next one is told what was tried and what she got wrong", async () => {
    found("spelling", ["mixes two up", "another"]); await make("spelling", day(3));
    answer("spelling", "right_after", 3, day(3));
    expect(treatments(events(), "spelling")[0]!.state).toBe("did not teach it");
    expect(fixItStop(CHILD, "spelling", day(3))).toBeUndefined();
    const told: Told = { research: [], write: [] };
    const next = () => draft({ approach: "Build it from clay.", checks: { right_after: ["bled", "drub", "stab", "bad", "bird"].map(word), next_day: ["abed", "tidb", "crib", "drib", "bide"].map(word), week_later: ["barb", "dread", "bread", "board", "adobe", "robed", "bribed", "tubed", "cubed", "ebbed"].map(word) } });
    await make("spelling", day(4), next, told);
    expect(told.write[0]).toContain("Trace the shape, then say it."); expect(told.write[0]).toContain("9999"); expect(told.write[0]).toMatch(/different way/i);
    expect(treatments(events(), "spelling").map(row => [row.problemId, row.attempt])).toEqual([["spelling:p1", 1], ["spelling:p1", 2]]);
  });

  it("a lesson that taught is checked the next day and a week later, on questions she has not seen, before the problem closes", async () => {
    found("spelling", ["mixes two up"]); await make("spelling", day(3));
    answer("spelling", "right_after", 5, day(3));
    expect(fixItStop(CHILD, "spelling", day(3))).toBeUndefined();
    expect(fixItStop(CHILD, "spelling", day(4))).toMatchObject({ set: "next_day" });
    answer("spelling", "next_day", 4, day(4));
    expect(fixItStop(CHILD, "spelling", day(9))).toBeUndefined();
    expect(problemsForPlanner(problemList(events()), "spelling")).toMatch(/fix-it stop.*5 of 5.*4 of 5/i);
    expect(fixItStop(CHILD, "spelling", day(10))).toMatchObject({ set: "week_later" });
    answer("spelling", "week_later", 8, day(10));
    expect(treatments(events(), "spelling")[0]!.state).toBe("fixed");
    expect(problemsForPlanner(problemList(events()), "spelling")).toBe("");
    expect(fixItReport(events())).toMatch(/fixed.*Trace the shape/is);
    // It comes back in later homework: the problem is open again.
    found("spelling", ["mixes two up"], new Date(Date.UTC(2026, 11, 14, 17)));
    expect(problemsForPlanner(problemList(events()), "spelling")).toContain("mixes two up");
  });

  // Contract 90. Four AIs read the record (2026-12-28): a lesson that failed was never asked about again, so a week later only the
  // lessons that had worked were counted. The log said which checks were due and never which would not come.
  it("asks about every lesson a week later, one that failed too, once, and its verdict stays", async () => {
    found("spelling", ["mixes two up"]); await make("spelling", day(3));
    answer("spelling", "right_after", 5, day(3)); answer("spelling", "next_day", 3, day(6));
    expect(treatments(events(), "spelling")[0]!.state).toBe("did not last a day");
    expect(fixItStop(CHILD, "spelling", day(9))).toBeUndefined();
    expect(fixItStop(CHILD, "spelling", day(10))).toMatchObject({ set: "week_later" });
    answer("spelling", "week_later", 9, day(10));
    expect(treatments(events(), "spelling")[0]!).toMatchObject({ state: "did not last a day", sets: { week_later: { right: 9, of: 10 } } });
    expect(fixItStop(CHILD, "spelling", day(20))).toBeUndefined();
  });

  it("starts the next problem while one waits for its later check, and a later check that fails reopens the first", async () => {
    found("spelling", ["mixes two up", "another"]); await make("spelling", day(3));
    answer("spelling", "right_after", 5, day(3));
    const told: Told = { research: [], write: [] };
    await make("spelling", day(4), () => draft({ title: "Second", checks: { right_after: ["cat", "pig", "sun", "hop", "net"].map(word), next_day: ["cot", "pit", "fun", "hot", "nut"].map(word), week_later: ["cap", "pin", "run", "mop", "vet", "cut", "pan", "gum", "top", "jet"].map(word) } }), told);
    expect(told.write[0]).toContain("another"); expect(told.write[0]).toContain("Trace the shape");
    expect(fixItStop(CHILD, "spelling", day(4))).toMatchObject({ set: "next_day" });
  });

  it("stops after three tries on one problem and says so", async () => {
    found("spelling", ["mixes two up"]);
    const letters = "abcdefghijklmnopqrstuvwxyz";
    for (let n = 0; n < 4; n++) {
      const fresh = (from: number, count: number) => Array.from({ length: count }, (_, i) => word(`q${letters[n]}${letters[from + i]}`));
      await make("spelling", day(3 + n), () => draft({ checks: { right_after: fresh(0, 5), next_day: fresh(5, 5), week_later: fresh(10, 10) } }));
      answer("spelling", "right_after", 0, day(3 + n));
    }
    expect(treatments(events(), "spelling")).toHaveLength(3);
    expect(logs.join("\n")).toMatch(/\[fix-it\] \[needs-a-person\]/);
  });

  it("refuses a lesson whose checks she has seen, that the lesson gave away, or whose sum does not work, and asks for a repair", async () => {
    const problems = (over: Partial<LessonDraft>, seen: string[] = []) => checkDraft(draft(over), seen).problems.join("\n");
    expect(problems({})).toBe("");
    expect(problems({}, ["dust"])).toMatch(/dust.*seen/);
    expect(problems({ steps: [["say", "Here is dust."], ["askWord", "tub"]] })).toMatch(/dust.*lesson/);
    expect(problems({ steps: [["showText", "tub"], ["askWord", "tub"]] })).toMatch(/tub is on the board/);
    expect(problems({ checks: { ...draft().checks, next_day: [] } })).toMatch(/next_day/);
    expect(checkDraft({ ...mathDraft(), steps: [["askNumber", "How many?", "4 / 0"]] }, []).problems.join()).toMatch(/does not give a whole number/);
    expect(checkDraft({ ...mathDraft(), checks: { ...mathDraft().checks, right_after: [number("What is 6 and 0?", "6"), ...sums(6, 4)] } }, []).problems.join()).toMatch(/own words/);
    // Found on the first real lesson of numbers (2026-12-23): a later check told the lesson's own sum as a story.
    expect(checkDraft({ ...mathDraft(), checks: { ...mathDraft().checks, right_after: [number("A box of 12 pens is split over 4 tins. How many in one?", "12 / 4"), ...sums(6, 4)] } }, []).problems.join()).toMatch(/same numbers as a question in the lesson/);
    found("spelling", ["mixes two up"]);
    const told: Told = { research: [], write: [] }; let call = 0;
    await make("spelling", day(3), () => call++ ? draft() : draft({ steps: [] }), told);
    expect(told.write).toHaveLength(2); expect(told.write[1]).toContain("no question with an answer");
    expect(treatments(events(), "spelling")).toHaveLength(1);
  });

  it("never throws: a maker that fails is recorded once and tried again another day", async () => {
    found("spelling", ["mixes two up"]);
    const told: Told = { research: [], write: [] };
    const broken = () => { throw new Error("provider down"); };
    await make("spelling", day(3), broken, told); await make("spelling", day(3), broken, told);
    expect(told.write).toHaveLength(1);
    expect(logs.join("\n")).toMatch(/\[fix-it\] \[not-made\].*provider down/);
    await make("spelling", day(4), draft, told);
    expect(treatments(events(), "spelling")).toHaveLength(1);
  });

  it("still teaches when the web search or the voice fails", async () => {
    found("spelling", ["mixes two up"]);
    await make("spelling", day(3), draft, undefined, { research: async () => { throw new Error("search off"); }, speak: async () => { throw new Error("no voice"); } });
    expect(treatments(events(), "spelling")).toMatchObject([{ state: "ready", sources: [] }]);
  });

  it("lets a parent pick the problem, and use on her kiosk the very lesson he looked at", async () => {
    found("spelling", ["mixes two up", "another"]);
    const made = await make("spelling", day(3), draft, undefined, { problemId: "spelling:p2", draftOnly: true });
    expect(made?.problemId).toBe("spelling:p2"); expect(treatments(events(), "spelling")).toEqual([]);
    await saveFixIt({ childId: CHILD, made: JSON.parse(JSON.stringify(made)), now: day(4), rootDir: root, speak: async () => Buffer.from("mp3") });
    expect(treatments(events(), "spelling")).toMatchObject([{ problemId: "spelling:p2", state: "ready" }]);
  });

  it("voices every line in the narrator's recordings, beside the page", async () => {
    found("spelling", ["mixes two up"]); await make("spelling", day(3));
    const lesson = treatments(events(), "spelling")[0]!;
    const page = fixItPage({ childId: CHILD, homeworkId: "hw", nodeId: "n1", lessonId: lesson.lessonId, set: "right_after", rootDir: root });
    const { voice } = JSON.parse(/id="classroom-lesson">(.*?)<\/script>/s.exec(page.html)![1]!) as { voice: Record<string, string> };
    expect(voice["Look at the end."]).toMatch(/^\/api\/homework\/game\/lab-fix\/hw\//);
    expect(Object.keys(voice)).toContain("tub. A tub of water. tub.");
    expect(page.assets.length).toBe(Object.keys(voice).length);
  });

  it("the room can play every step the AI is told about, and asks a word with the line that was recorded", () => {
    const engine = fs.readFileSync(path.resolve("web/public/games/cookoff/elli-classroom/index.html"), "utf8");
    const problem = { name: "n", seemsTo: "s", subject: "x", wrong: [], tries: 1, questions: 1, days: 1, first: "", last: "" } as never;
    const steps = [...lessonQuestion({ problem, grade: 3, tried: [], learned: [], research: "", seen: [] }).matchAll(/^ {2}\["(\w+)"/gm)].map(match => match[1]);
    expect(steps).toEqual(expect.arrayContaining(["say", "askNumber", "showText", "askWord"]));
    for (const step of [...steps, "check", "sheet"]) expect(engine).toMatch(new RegExp(`async ${step}\\(`));
    const inPage = Function(`return ${/const wordLine = (.*);/.exec(engine)![1]}`)() as typeof wordLine;
    for (const [word, sentence] of [["tub", "A tub of water."], ["tub", ""], ["tub", undefined]] as const) expect(inPage(word, sentence)).toBe(wordLine(word, sentence));
  });

  describe("on her board", () => {
    const facts = (fixIt?: SuccessorFacts["fixIt"]): SuccessorFacts => ({ builtIns: [], activities: [{ id: "generated-game", checkpoint: false, setup: { type: "generated-game" } }], rerunnable: () => true, evaluationIds: [], allowedActions: ["generate_support"], idPrefix: "next",
      problems: [{ id: "q1", prompt: "What is 2 + 2?", response: { mode: "numeric", expected: 4 }, lineage: { sourceEvidenceIds: [], exposure: "unseen", measurementRole: "practice" } } as never], ...(fixIt ? { fixIt } : {}) });
    const finish = (given: SuccessorFacts) => {
      const kit = spellingSuccessorToolkit(given), state = kit.initialState(), run = (name: string, input: Record<string, unknown>) => { const out = kit.tools.find(tool => tool.name === name)!.run(state, input as never); expect(out, JSON.stringify(out)).toMatchObject({ ok: true }); };
      state.decision = { status: "supported", reason: "r", progressionAction: "generate_support", preserve: [], change: [], testNext: [], nextEvidenceRequired: [], predictionEvaluationIds: [], revisedHypothesis: "" } as never;
      for (const title of ["One", "Two"]) run("add_step", { built_in: "generated-game", problems: ["q1"], check_first: false, title, purpose: "p", story: "s", picture: "p" });
      run("set_order", { opening: ["next-1", "next-2"], closing: [] });
      for (let i = 0; i < 2; i++) run("finish_board", { title: "Board", endpoint_label: "Done", single_path_reason: "one path" });
      return kit.result(state);
    };
    it("is placed by code after her first stop, whatever the Planner does, and only when there is one", () => {
      const fixIt = { lessonId: "L1", set: "right_after" as const, title: "Which Way Round?", story: "s", picture: "p", purpose: "teach" };
      const { decision, journey } = finish(facts(fixIt)) as unknown as { decision: { nextInstruments: Array<Record<string, unknown>> }; journey: { portals: Array<{ activityNodeId?: string }> } };
      expect(decision.nextInstruments.at(-1)).toMatchObject({ title: "Which Way Round?", libraryGame: "elli-classroom", fixIt: { lessonId: "L1", set: "right_after" } });
      expect(journey.portals.map(row => row.activityNodeId).filter(Boolean)).toEqual(["next-1", "next-fix-it", "next-2"]);
      expect((finish(facts()) as unknown as { decision: { nextInstruments: unknown[] } }).decision.nextInstruments).toHaveLength(2);
    });
  });
});
