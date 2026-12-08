import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { resolveChildContextDir } from "../utils/contextRoot";
import { gameTrackRecord, shelfFrom, verdictTrackRecord } from "./gameTrackRecord";
import { buildFromSection, replaySourceFor } from "./spellingGameBuilder";
import { spellingSuccessorToolkit, type SuccessorFacts } from "./spellingSuccessorTools";

// Owner 2026-11-28 (contract 64): games that improve with her. After a board the Planner reads each played game's
// factual card, records a verdict per game as its own small write (keep, repair, rebuild, demote, retire, not enough
// yet) with an optional two-line bet, can order a repair (same game, one stated change) or build on a game from her
// shelf (her games on earlier homework), and code keeps the track record. Code owns every fact; the Planner owns
// every teaching choice. Ila 11/27: help before every try on board 18; Reina 11/27: answers saved as help "unknown".

const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true }); });

const obs = (node: string, item: string, at: string, status: "unassisted" | "assisted" | "unknown", correct: boolean) =>
  ({ observationId: `${node}-${item}-${at}`, sourceId: `activity:s1:${node}`, itemId: item, constructLinks: [], result: { correct }, assistance: { status, scaffolds: [] },
    exposure: "unseen", provenance: "practice", observedAt: at, confounds: [] });
const node = (nodeId: string, extra: Record<string, unknown> = {}) => ({ nodeId, title: `Game ${nodeId}`, state: "completed", implementationType: "generated-game",
  artifactBinding: { localArtifactPath: `homework/games/${nodeId}.html` }, evidenceContract: { itemContracts: { a: { id: "a", prompt: "Round 41.", response: { mode: "numeric" } } } }, ...extra });
const cycle = (homeworkId: string, nodes: unknown[], observations: unknown[], decisionHistory: unknown[] = [], childId = "lab-ila", domain = "math") =>
  ({ childId, homeworkId, domain, nodes, observations, decisionHistory, boards: [] }) as never;

describe("a played game's card counts her first tries, honestly", () => {
  it("splits each item's first try into on her own, with help, or unknown, and unknown never counts as her own", () => {
    const c = cycle("hw-1", [node("g1")], [
      obs("g1", "i1", "2026-11-27T10:00:00Z", "unassisted", true), obs("g1", "i1", "2026-11-27T10:01:00Z", "assisted", true),
      obs("g1", "i2", "2026-11-27T10:02:00Z", "assisted", true), obs("g1", "i3", "2026-11-27T10:03:00Z", "unknown", true)]);
    const [row] = gameTrackRecord(c, { rootDir: os.tmpdir() });
    expect(row.firstTries).toEqual({ items: 3, alone: 1, aloneRight: 1, helped: 1, unknown: 1 });
  });
});

describe("the Planner's verdict on each game is its own small write", () => {
  const played = [{ nodeId: "g1", title: "Snow Road", answers: 6, right: 2 }, { nodeId: "g2", title: "Hill Houses", answers: 4, right: 4 }];
  const facts = (extra: Partial<SuccessorFacts> = {}): SuccessorFacts => ({ builtIns: [], activities: [{ id: "generated-game", checkpoint: false, setup: { type: "generated-game" } }],
    rerunnable: () => true, evaluationIds: [], allowedActions: ["generate_support"], idPrefix: "next", playedGames: played, gameVerdicts: true,
    problems: [{ id: "p1", prompt: "Round 41 to the nearest ten.", response: { mode: "numeric", expected: 40, acceptedForms: ["40"] }, lineage: { exposure: "unseen", measurementRole: "practice" } }] as never, ...extra });
  const kit = (extra?: Partial<SuccessorFacts>) => spellingSuccessorToolkit(facts(extra));
  const toolOf = (k: ReturnType<typeof kit>, name: string) => k.tools.find(row => row.name === name)!;

  it("offers note_game and takes game notes out of the one big decide answer", () => {
    const k = kit();
    expect(k.tools.map(row => row.name)).toContain("note_game");
    expect(Object.keys((toolOf(k, "decide").schema as any).shape)).not.toContain("game_notes");
    // An older frozen question keeps its exact tools.
    const old = spellingSuccessorToolkit(facts({ gameVerdicts: undefined }));
    expect(old.tools.map(row => row.name)).not.toContain("note_game");
    expect(Object.keys((old.tools.find(row => row.name === "decide")!.schema as any).shape)).toContain("game_notes");
  });

  // Owner 2026-12-07: one list for every game: new, reuse, repair, enhance, retire, watch.
  it("saves new, reuse, repair, enhance, retire or watch with a two-line bet; a repair or enhance names its change; a second note replaces the first", () => {
    const k = kit(), note = toolOf(k, "note_game"), state = k.initialState();
    const ok = (input: Record<string, unknown>) => note.run(state, note.schema.parse(input));
    expect(ok({ game: "g1", verdict: "repair", why: "Help came before every try." }).ok).toBe(false);
    expect(ok({ game: "g1", verdict: "repair", why: "Help came before every try.", change: "Help appears only after her first answer.",
      play_line: "She types before opening help on 3 of 5.", learning_line: "Sunday, alone, 4 of 5 new rounding problems." }).ok).toBe(true);
    expect(ok({ game: "g2", verdict: "watch", why: "One play." }).ok).toBe(true);
    expect(ok({ game: "g2", verdict: "reuse", why: "4 of 4 on her own." }).ok).toBe(true);
    expect(ok({ game: "g1", verdict: "enhance", why: "She is coasting." }).ok).toBe(false);
    for (const verdict of ["new", "retire"]) expect(note.schema.safeParse({ game: "g1", verdict, why: "x" }).success).toBe(true);
    for (const verdict of ["keep", "rebuild", "demote", "not_enough_yet"]) expect(note.schema.safeParse({ game: "g1", verdict, why: "x" }).success).toBe(false);
    expect(state.gameNotes).toEqual({
      g1: { nodeId: "g1", verdict: "repair", why: "Help came before every try.", change: "Help appears only after her first answer.", playLine: "She types before opening help on 3 of 5.", learningLine: "Sunday, alone, 4 of 5 new rounding problems." },
      g2: { nodeId: "g2", verdict: "reuse", why: "4 of 4 on her own." } });
  });

  it("carries the notes into the finished decision, and a board with no notes still finishes", () => {
    for (const withNote of [true, false]) {
      const k = kit(), state = k.initialState();
      toolOf(k, "decide").run(state, toolOf(k, "decide").schema.parse({ status: "revised", reason: "Teach the meaning.", progression_action: "generate_support" }));
      if (withNote) toolOf(k, "note_game").run(state, toolOf(k, "note_game").schema.parse({ game: "g1", verdict: "retire", why: "She stalled on every problem." }));
      const step = toolOf(k, "add_step"); step.run(state, step.schema.parse({ built_in: "generated-game", problems: ["p1"], check_first: false, title: "Road", purpose: "Practice", story: "A road.", picture: "A fox." }));
      toolOf(k, "set_order").run(state, toolOf(k, "set_order").schema.parse({ opening: [state.steps[0].id], closing: [] }));
      const finish = toolOf(k, "finish_board");
      for (let i = 0; i < 2; i++) { const out = finish.run(state, finish.schema.parse({ title: "Board", endpoint_label: "Home", single_path_reason: "One aim." })); if (!out.ok) throw new Error(String(out.error)); }
      const decision = k.result(state).decision as { gameNotes?: unknown[] };
      expect(decision.gameNotes).toEqual(withNote ? [{ nodeId: "g1", verdict: "retire", why: "She stalled on every problem." }] : undefined);
    }
  });

  it("orders a repair on a step: build_from a game she played plus the one change; a change with nothing to change is refused", () => {
    const k = kit(), state = k.initialState(), step = toolOf(k, "add_step");
    const base = { built_in: "generated-game", problems: ["p1"], check_first: false, title: "Road", purpose: "Practice", story: "A road.", picture: "A fox." };
    expect(step.run(state, step.schema.parse({ ...base, change: "Help after her first answer." })).ok).toBe(false);
    expect(step.run(state, step.schema.parse({ ...base, build_from: "g1", change: "Help after her first answer." })).ok).toBe(true);
    expect((state.steps[0] as { repairChange?: string }).repairChange).toBe("Help after her first answer.");
  });

  it("lets the Planner look up her shelf (her games on earlier homework) and build on one of them", () => {
    const shelf = [{ ref: "hw-old/g9", title: "Lantern Count", homeworkId: "hw-old", playedOn: "2026-11-20", answerForm: "types a number", answers: 8, right: 6,
      firstTries: { items: 8, alone: 6, aloneRight: 5, helped: 2, unknown: 0 }, latestVerdict: "keep: she typed first every time" }];
    const k = kit({ shelf }), state = k.initialState();
    const read = toolOf(k, "read_shelf");
    const listed = read.run(state, read.schema.parse({}));
    expect(listed).toMatchObject({ ok: true, result: { total: 1, rows: [{ ref: "hw-old/g9" }] } });
    const grouped = read.run(state, read.schema.parse({ view: "by_answer_form" }));
    expect(grouped).toMatchObject({ ok: true, result: { groups: [{ answerForm: "types a number", games: 1, firstTriesAlone: 6, aloneRight: 5, firstTries: 8 }] } });
    const step = toolOf(k, "add_step");
    expect(step.run(state, step.schema.parse({ built_in: "generated-game", problems: ["p1"], check_first: false, title: "Road", purpose: "Practice", story: "A road.", picture: "A fox.", build_from: "hw-old/g9" })).ok).toBe(true);
    expect(state.steps[0].buildFrom).toBe("hw-old/g9");
  });
});

// Owner 2026-11-28 ("we all agreed Quest and Boss should always be new games; that's how we keep the content fresh"):
// Reina's board 7 Boss was board 6's game replayed with new problems, and the girls noticed. A Quest or Boss step
// never builds from or replays a game she played; the builder never replays one either.
describe("a Quest or Boss is always a new game", () => {
  it("refuses build_from on the Quest or Boss step, in math and spelling", () => {
    const played = [{ nodeId: "g1", title: "Title Match", answers: 8, right: 7 }];
    const math = spellingSuccessorToolkit({ builtIns: [], activities: [{ id: "generated-game", checkpoint: false, setup: { type: "generated-game" } }], rerunnable: () => true,
      evaluationIds: [], allowedActions: ["generate_boss"], idPrefix: "next", playedGames: played, gameVerdicts: true,
      problems: [{ id: "p1", prompt: "63 ÷ 9", response: { mode: "numeric", expected: 7, acceptedForms: ["7"] }, lineage: { exposure: "unseen", measurementRole: "practice" } }] as never });
    const state = math.initialState(), tool = (name: string) => math.tools.find(row => row.name === name)!;
    tool("decide").run(state, tool("decide").schema.parse({ status: "supported", reason: "Boss.", progression_action: "generate_boss" }));
    const base = { built_in: "generated-game", problems: ["p1"], check_first: true, title: "Title Match", purpose: "Boss", story: "A match.", picture: "A ring.", encounter: "boss" };
    const refused = tool("add_step").run(state, tool("add_step").schema.parse({ ...base, build_from: "g1" }));
    expect(refused.ok).toBe(false);
    expect(refused.ok ? "" : refused.error).toMatch(/new game/i);
    expect(tool("add_step").run(state, tool("add_step").schema.parse(base)).ok).toBe(true);
  });
  it("never replays or builds a Quest or Boss node from an old game, even one saved before this rule", () => {
    const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "game-loop-")); roots.push(rootDir);
    const c = cycle("hw-1", [node("g1", { title: "Title Match" }), node("boss-1", { state: "ready", role: "boss", buildFrom: "g1" })], []) as any;
    const file = path.join(resolveChildContextDir(c.childId, { rootDir }), "homework/games/g1.html");
    fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, "<html><script>GAME_PARAMS.itemBindings</script></html>");
    expect(replaySourceFor(c, c.nodes[1], rootDir)).toBeUndefined();
    expect(buildFromSection({ cycle: c, node: c.nodes[1], rootDir }, "her problems for this game")).toBe("");
  });
});

describe("the verdicts' track record is a lookup, not loaded into the question", () => {
  it("read_shelf view verdicts returns what came after each kind of verdict", () => {
    const verdictRecord = [{ verdict: "repair", notes: 2, before: { alone: 1, aloneRight: 0, of: 4 }, after: { alone: 3, aloneRight: 2, of: 4 } }];
    const kit = spellingSuccessorToolkit({ builtIns: [], activities: [{ id: "generated-game", checkpoint: false, setup: { type: "generated-game" } }], rerunnable: () => true, evaluationIds: [],
      allowedActions: ["generate_support"], idPrefix: "next", gameVerdicts: true, verdictRecord,
      shelf: [{ ref: "hw-old/g9", title: "Lantern Count", homeworkId: "hw-old", playedOn: "2026-11-20", answerForm: "types a number", answers: 1, right: 1, firstTries: { items: 1, alone: 1, aloneRight: 1, helped: 0, unknown: 0 } }] });
    const read = kit.tools.find(row => row.name === "read_shelf")!;
    expect(read.run(kit.initialState(), read.schema.parse({ view: "verdicts" }))).toEqual({ ok: true, result: { verdicts: verdictRecord } });
  });
});

describe("the shelf and the track record are views code computes over her own cycles", () => {
  const two = () => [
    cycle("hw-old", [node("g9", { title: "Lantern Count" }), node("q1", { encounter: "quest" })],
      [obs("g9", "a", "2026-11-20T10:00:00Z", "unassisted", true), obs("q1", "a", "2026-11-20T10:05:00Z", "unassisted", true)],
      [{ createdAt: "2026-11-20T11:00:00Z", gameNotes: [{ nodeId: "g9", verdict: "keep", why: "she typed first" }] }]),
    cycle("hw-now", [node("g1")], [obs("g1", "a", "2026-11-27T10:00:00Z", "assisted", false)]),
    cycle("hw-twin", [node("t1")], [obs("t1", "a", "2026-11-27T10:00:00Z", "unassisted", true)], [], "lab-reina"),
    cycle("hw-spell", [node("s1")], [obs("s1", "a", "2026-11-27T10:00:00Z", "unassisted", true)], [], "lab-ila", "spelling"),
  ];
  // Owner 2026-12-07: her finished Quest and Boss games join her shelf (for practice stops only).
  it("lists her games from earlier homework in this subject, Quest and Boss included, never her twin's", () => {
    const shelf = shelfFrom(two(), { childId: "lab-ila", homeworkId: "hw-now", domain: "math" });
    expect(shelf.map(row => row.ref).sort()).toEqual(["hw-old/g9", "hw-old/q1"]);
    expect(shelf.find(row => row.ref === "hw-old/g9")).toMatchObject({ title: "Lantern Count", answerForm: "types a number", latestVerdict: "reuse: she typed first", firstTries: { alone: 1, aloneRight: 1 } });
  });
  it("tallies what came after each kind of verdict: her later first tries on her own on the same items", () => {
    const c = cycle("hw-1", [node("g1"), node("g2")], [
      obs("g1", "i1", "2026-11-20T10:00:00Z", "assisted", false), obs("g1", "i2", "2026-11-20T10:01:00Z", "unassisted", false),
      obs("g2", "i1", "2026-11-22T10:00:00Z", "unassisted", true), obs("g2", "i2", "2026-11-22T10:01:00Z", "unassisted", false)],
      [{ createdAt: "2026-11-21T00:00:00Z", gameNotes: [{ nodeId: "g1", verdict: "repair", why: "help first", change: "help after a try" }] }]);
    expect(verdictTrackRecord([c])).toEqual([{ verdict: "repair", notes: 1, before: { alone: 1, aloneRight: 0, of: 2 }, after: { alone: 2, aloneRight: 1, of: 2 } }]);
  });
});

describe("the builder repairs a game she played: same game, one stated change", () => {
  function played(rootDir: string, html: string) {
    const c = cycle("hw-1", [node("g1", { title: "Snow Road" }), node("next-1", { state: "ready", buildFrom: "g1", repairChange: "Help appears only after her first answer." })], []) as any;
    const file = path.join(resolveChildContextDir(c.childId, { rootDir }), "homework/games/g1.html");
    fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, html);
    return c;
  }
  it("asks for exactly that change and keeps everything else, and never replays it unchanged", () => {
    const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "game-loop-")); roots.push(rootDir);
    const replayable = "<html><script>GAME_PARAMS.itemBindings</script></html>";
    const c = played(rootDir, replayable);
    const section = buildFromSection({ cycle: c, node: c.nodes[1], rootDir }, "her problems for this game");
    expect(section).toContain("Help appears only after her first answer.");
    expect(section).toMatch(/change only this/i);
    expect(replaySourceFor(c, c.nodes[1], rootDir)).toBeUndefined();
    expect(replaySourceFor(c, { ...c.nodes[1], repairChange: undefined }, rootDir)?.from).toBe("g1");
  });
  it("reads a shelf game from her earlier homework when the step builds on it", () => {
    const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "game-loop-")); roots.push(rootDir);
    const old = cycle("hw-old", [node("g9", { title: "Lantern Count" })], []) as any;
    const dir = path.join(resolveChildContextDir("lab-ila", { rootDir }), "homework", "cycles");
    fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, "hw-old.json"), JSON.stringify(old));
    const file = path.join(resolveChildContextDir("lab-ila", { rootDir }), "homework/games/g9.html");
    fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, "<html>lantern game</html>");
    const c = cycle("hw-1", [node("next-1", { state: "ready", buildFrom: "hw-old/g9" })], []) as any;
    expect(buildFromSection({ cycle: c, node: c.nodes[0], rootDir }, "her problems for this game")).toContain("lantern game");
  });
});
