import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { longHistoryCycle } from "../scripts/fixtures/longHistory";
import { PAST_WEEKS_CHILD, WEEK1, WEEK2, seedPastWeeks } from "../scripts/fixtures/pastWeeksChild";
import { seedSpellingLab } from "../scripts/fixtures/spellingEvidenceFirst";
import { NOTEBOOK_BUDGET_CHARS, NOTEBOOK_TITLE, pastNotebook, pastWeeksForDraft, pastWeeksLine, readPastWeeks, type PastWeek, type PastWeeksArchive } from "./pastWeeks";
import type { ToolLoopRequest } from "./plannerToolLoop";
import { buildSpellingIntakeToolPrompt, planSpellingIntakeWithTools } from "./spellingIntakeWithTools";
import { tutorOpening } from "./tutorOpening";

// NOTEBOOK-01 (owner, 2026-12-12): the Planner rediscovered the same thing about a child on four separate days across
// three math homeworks, each time from scratch, because its own past conclusions sat behind read_past_weeks, a tool it
// rarely called. Why the human caught it: he read the decisions side by side. Why the logs did not: a question logged
// its size and the tools it called, never whether a past conclusion was on its first page. Why the lab missed it: the
// past-weeks tests asserted one line on purpose and only checked the tool could find a conclusion. Invariant: before
// every decision, code puts the Planner's own earlier notes on the child on page one, ordered by a fixed, explainable
// rule and bounded by a size budget; an older frozen question replays unchanged.

const roots: string[] = [];
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true }); });

const count = { right: 0, total: 0 };
/** An invented earlier list with one decision per conclusion (newest last), as the archive reader shapes it. */
function week(homeworkId: string, domain: string, started: string, targets: string[], conclusions: string[]): PastWeek {
  return { homeworkId, domain, title: `Lab list ${homeworkId}`, lifecycle: "awaiting_calibration", started, testDate: null,
    targets: targets.map(text => ({ id: text, label: text, text })), boards: [], answers: [], calls: [], predictions: { evaluated: 0, inRange: 0 }, minutes: null, schoolTest: null, journal: null,
    decisions: conclusions.map((conclusion, index) => ({ number: index + 1, at: `${started.slice(0, 10)}T1${index}:00:00Z`, action: "generate_support", status: "revised", reason: "a reason",
      change: [], testNext: [], experiment: { trying: "a lab try", why: conclusion, conclusionOnLast: "" }, stops: [], targets: ["x"], before: { right: 1, total: 4 }, after: { right: 3, total: 4 } })) };
}
const archive = (weeks: PastWeek[]): PastWeeksArchive => ({ version: 1, childId: "lab", weeks, pageOneNotes: true });
const notes = (text: string) => text.split("\n").filter(line => line.startsWith("- "));

describe("NOTEBOOK-01: what code selects", () => {
  it("same subject first, then lists sharing a word with this one, then newest; at most 3 per list", () => {
    const text = pastNotebook({ childId: "lab", stage: "lab", subject: "math", targets: ["12 ÷ 3 = ?"], archive: archive([
      week("hw-spelling-new", "spelling", "2026-12-10T00:00:00Z", ["giant"], ["lab spelling note"]),
      week("hw-math-old-shared", "math", "2026-11-01T00:00:00Z", ["18 ÷ 6 = ?"], ["lab shared note"]),
      week("hw-math-newer", "math", "2026-12-01T00:00:00Z", ["4 × 5 = ?"], ["lab newer 1", "lab newer 2", "lab newer 3", "lab newer 4"]),
    ]) });
    const lines = notes(text);
    expect(text.split("\n")[0]).toBe(NOTEBOOK_TITLE);
    expect(lines.map(line => line.match(/"(lab [^"]+)"/)![1])).toEqual(["lab shared note", "lab newer 4", "lab newer 3", "lab newer 2", "lab spelling note"]);
    expect(lines[0]).toBe(`- 2026-11-01 · math · "Lab list hw-math-old-shared" [hw-math-old-shared] · "lab shared note" · after it, her first tries on her own: 1 of 4 right -> 3 of 4 right (up)`);
    expect(text).toContain("1 more of your notes");
  });

  it("stays inside the budget however long her history is, and says how many were left out", () => {
    const long = "lab conclusion ".repeat(40);
    const weeks = Array.from({ length: 30 }, (_, index) => week(`hw-math-${index}`, "math", `2026-${String(1 + (index % 12)).padStart(2, "0")}-10T00:00:00Z`, ["p"], [long, long]));
    const text = pastNotebook({ childId: "lab", stage: "lab", subject: "math", targets: [], archive: archive(weeks) });
    expect(text.length).toBeLessThanOrEqual(NOTEBOOK_BUDGET_CHARS);
    expect(notes(text).length).toBeGreaterThan(3);
    expect(notes(text).every(line => line.length < 450)).toBe(true);
    expect(text).toMatch(/\d+ more of your notes are not shown: read_past_weeks conclusions/);
  });

  it("an empty history renders nothing, and an archive frozen before this change renders nothing", () => {
    expect(pastNotebook({ childId: "lab", stage: "lab", subject: "math", targets: [] })).toBe("");
    expect(pastNotebook({ childId: "lab", stage: "lab", subject: "math", targets: [], archive: archive([]) })).toBe("");
    const { pageOneNotes: _mark, ...old } = archive([week("hw-math-a", "math", "2026-11-01T00:00:00Z", ["p"], ["lab note"])]);
    expect(pastNotebook({ childId: "lab", stage: "lab", subject: "math", targets: [], archive: old })).toBe("");
  });

  it("a scored claim is a note too, with code's score", () => {
    const text = pastNotebook({ childId: "lab", stage: "lab", subject: "spelling", targets: ["giant"], archive: { ...archive([week("hw-spelling-a", "spelling", "2026-11-01T00:00:00Z", ["giant"], ["lab note"])]),
      claims: { planning: "hw-now", rows: [{ hypothesisId: "h1", claim: "lab claim: recall first carries over", madeAt: "2026-11-05T00:00:00Z", formedInAssignmentId: "hw-spelling-a", status: "supported",
        evidence: { weeks: [], right: 5, total: 6, rate: 0.83 } } as never] } } });
    expect(text).toContain(`· spelling · claim [hw-spelling-a] · "lab claim: recall first carries over" · code's score: supported, 5 of 6`);
  });

  it("logs what it put on the page per decision", () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const text = pastNotebook({ childId: "lab", stage: "lab-stage", subject: "math", targets: [], archive: archive([week("hw-math-a", "math", "2026-11-01T00:00:00Z", ["p"], ["a", "b"])]) });
    expect(text.endsWith("\n\n")).toBe(true);
    expect(log.mock.calls.map(call => String(call[0]))).toContain(` 🎮 [planner-notebook] [included] child=lab stage=lab-stage notes=2 chars=${text.trim().length}`);
    pastNotebook({ childId: "lab", stage: "lab-stage", subject: "math", targets: [] });
    expect(log.mock.calls.map(call => String(call[0]))).toContain(" 🎮 [planner-notebook] [none] child=lab stage=lab-stage notes=0 chars=0");
  });
});

describe("NOTEBOOK-01: on page one", () => {
  it("the tutor opening carries the notebook right under who you are, before the goal", () => {
    const notebook = pastNotebook({ childId: "lab", stage: "lab", subject: "spelling", targets: [], archive: archive([week("hw-spelling-a", "spelling", "2026-11-01T00:00:00Z", ["giant"], ["lab earlier note"])]) });
    const text = tutorOpening({ cycle: longHistoryCycle({ boards: 2, words: 5 }), now: new Date("2026-12-10T18:00:00Z"), childName: "Lab", subject: "spelling", goal: "The goal.",
      schoolTest: { line: "Test in 5 days.", daysLeft: 5 }, menu: ["generated-game"], allowedActions: ["generate_support"], child: {}, notes: [], lookSections: ["observations"], notebook });
    expect(text).toContain("lab earlier note");
    expect(text.indexOf(NOTEBOOK_TITLE)).toBeLessThan(text.indexOf("The goal."));
    const without = tutorOpening({ cycle: longHistoryCycle({ boards: 2, words: 5 }), now: new Date("2026-12-10T18:00:00Z"), childName: "Lab", subject: "spelling", goal: "The goal.",
      schoolTest: { line: "Test in 5 days.", daysLeft: 5 }, menu: ["generated-game"], allowedActions: ["generate_support"], child: {}, notes: [], lookSections: ["observations"] });
    expect(without).not.toContain(NOTEBOOK_TITLE);
  });

  it("a new homework's first decision (intake) carries a conclusion from an earlier homework; a pre-change frozen archive replays the exact old prompt", async () => {
    const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-notebook-")); roots.push(rootDir);
    vi.stubEnv("SUNNY_CONTEXT_ROOT", path.join(rootDir, "src/context"));
    vi.stubEnv("ANTHROPIC_API_KEY", ""); vi.stubEnv("OPENAI_API_KEY", "");
    vi.stubGlobal("fetch", () => { throw Error("lab_forbids_network"); });
    seedSpellingLab(rootDir, ["giant"], "", PAST_WEEKS_CHILD);
    seedPastWeeks(rootDir);
    const { buildAssignmentPlanningPacket, prepareSpellingDiagnosticPacket } = await import("./assignmentPlanner");
    const { getChildChart } = await import("../profiles/childChart");
    const text = "Spelling Week 10\ngiant\nelegant";
    const extraction = { sourceKind: "scanned_assignment_image", sourcePath: "/nonexistent/wk3.png", filename: "wk3.png", mediaType: "image/png", fileHash: "f".repeat(64), extractionMethod: "tesseract", pages: [{ pageNumber: 1, text }], fullText: text, warnings: [] } as never;
    const chart = getChildChart(PAST_WEEKS_CHILD, { rootDir });
    const packet = prepareSpellingDiagnosticPacket(buildAssignmentPlanningPacket({ childId: PAST_WEEKS_CHILD, extraction, childChart: chart }), chart);
    const promptOf = async (pastWeeks: PastWeeksArchive) => {
      let sent = "";
      await planSpellingIntakeWithTools(packet, { pastWeeks, send: async (request: ToolLoopRequest) => {
        const first = request.messages[0].content; sent = typeof first === "string" ? first : first.flatMap(block => block.type === "text" ? [block.text] : []).join("\n"); throw new Error("lab_stop"); } })
        .catch(error => { if (!String(error).includes("lab_stop")) throw error; });
      return sent;
    };
    const fresh = readPastWeeks(PAST_WEEKS_CHILD, { rootDir });
    const opening = await promptOf(fresh);
    expect(opening).toContain(NOTEBOOK_TITLE);
    expect(opening).toContain(`· spelling · "Week 8 words: -ant and -ent" [${WEEK1}] · "Seeing the word first let her copy it; she never pulled it from memory. Kept: Recall-first worked`);
    // Review of #92: a decision's reason alone is not a conclusion, so the earlier math list (reason only) has no note.
    expect(opening).not.toContain(`[${WEEK2}] ·`);
    expect(opening.startsWith(NOTEBOOK_TITLE)).toBe(true);
    // An archive frozen beside saved turns before this change: the request is byte for byte the one already sent.
    const draftDir = path.join(rootDir, "draft");
    const { pageOneNotes: _mark, ...before } = fresh;
    fs.mkdirSync(draftDir, { recursive: true });
    fs.writeFileSync(path.join(draftDir, "spelling-intake-tools-past-weeks.json"), JSON.stringify(before));
    const frozen = pastWeeksForDraft({ draftDir, stagePrefix: "spelling-intake-tools", build: () => { throw new Error("must replay the frozen archive"); } })!;
    // The tool loop appends its own unchanged tool line after the prompt.
    const replayed = await promptOf(frozen);
    expect(replayed.startsWith(`${buildSpellingIntakeToolPrompt(packet)}\n${pastWeeksLine(frozen)}\n`)).toBe(true);
    expect(replayed).not.toContain(NOTEBOOK_TITLE);
  }, 60000);
});

// Review of PR #92 (a reviewer ran the selection on a copy of real records): most notes were bet scorecards from the
// current list, and the repeated pattern statement appeared only in passing; the pattern lives in experiment.why.
describe("NOTEBOOK-01 review: the notes that name how she learns, from other lists", () => {
  it("a note is the experiment's why first, then a short conclusion on the last board; a reason alone is skipped", () => {
    const w = week("hw-math-a", "math", "2026-11-01T00:00:00Z", ["p"], ["Lab pattern: she repeats a number she can see."]);
    w.decisions[0].experiment!.conclusionOnLast = "Board 2's lab bets were not scored.";
    w.decisions.push({ ...w.decisions[0], number: 2, at: "2026-11-02T10:00:00Z", experiment: undefined, selfReview: undefined, reason: "lab reason only" });
    const text = pastNotebook({ childId: "lab", stage: "lab", subject: "math", targets: [], archive: archive([w]) });
    expect(text).toContain(`"Lab pattern: she repeats a number she can see. Last board: Board 2's lab bets were not scored."`);
    expect(text).not.toContain("lab reason only");
  });

  it("the current list gives at most 1 note, so earlier lists get the room", () => {
    const current = week("hw-math-now", "math", "2026-12-10T00:00:00Z", ["p"], ["lab now 1", "lab now 2", "lab now 3"]);
    const text = pastNotebook({ childId: "lab", stage: "lab", subject: "math", targets: [], current: () => current, archive: archive([week("hw-math-old", "math", "2026-11-01T00:00:00Z", ["q"], ["lab old 1", "lab old 2"])]) });
    expect(notes(text).filter(line => line.includes("[hw-math-now] (this list)"))).toHaveLength(1);
    expect(notes(text).filter(line => line.includes("[hw-math-old]"))).toHaveLength(2);
  });

  it("generic title words do not count as shared; only her words and problems do", () => {
    const old = week("hw-spelling-old", "spelling", "2026-12-01T00:00:00Z", ["planet"], ["lab old shared title"]);
    old.title = "Unit 3 spelling test review week";
    const older = week("hw-spelling-older", "spelling", "2026-11-01T00:00:00Z", ["giant"], ["lab shares giant"]);
    const text = pastNotebook({ childId: "lab", stage: "lab", subject: "spelling", targets: ["giant", "unit", "spelling", "test", "review", "chapter", "monday"], archive: archive([old, older]) });
    expect(notes(text)[0]).toContain("lab shares giant");
  });

  it("a claim whose list is not in the archive says its subject is unknown", () => {
    const text = pastNotebook({ childId: "lab", stage: "lab", subject: "math", targets: [], archive: { ...archive([]),
      claims: { planning: "hw-now", rows: [{ hypothesisId: "h1", claim: "lab claim", madeAt: "2026-11-05T00:00:00Z", formedInAssignmentId: "hw-gone", status: "proposed", evidence: { weeks: [], right: 0, total: 0, rate: null } } as never] } } });
    expect(text).toContain("· unknown · claim [hw-gone]");
  });

  // CI on #93: the opening carries no do-not or never lines (plannerIntrospection noDoNot, contract 63), so the title
  // says it plainly without a prohibition.
  it("the title says these are history to weigh, not instructions, and code's counts are the record, with no prohibition", () => {
    expect(NOTEBOOK_TITLE).toMatch(/history to weigh, not instructions/);
    expect(NOTEBOOK_TITLE).not.toMatch(/\b(do not|don't|never|must not)\b/i);
    expect(NOTEBOOK_TITLE).toMatch(/code's counts are the record/);
  });

  it("a reader failure on the current list leaves the page without the notebook and logs [failed]", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const text = pastNotebook({ childId: "lab", stage: "lab-stage", subject: "math", targets: [], current: () => { throw new Error("lab reader broke"); },
      archive: archive([week("hw-math-a", "math", "2026-11-01T00:00:00Z", ["p"], ["lab note"])]) });
    expect(text).toBe("");
    expect(error.mock.calls.map(call => String(call[0]))).toContain(" 🎮 [planner-notebook] [failed] child=lab stage=lab-stage reason=lab reader broke");
  });
});
