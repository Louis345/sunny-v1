import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openChart } from "../chart/db";
import { exportEvents } from "../chart/exportEvents";
import { validatePayload } from "../chart/eventTypes";
import { gameLibraryFacts, mirrorGameLibrary } from "../chart/gameLibrary";
import type { LearningCycleRecordV2 } from "./learningCycleRepository";

// Owner, 2026-12-07: "is this all stored in a database?" Her answers were; her games were not. Which games she played,
// which were built new, reused, repaired, enhanced or retired, by which model, lived only in editable cycle files.
// Each is now a row in her append-only chart: game.created, game.placed, game.judged, game.retired.
const CHILD = "lab-child", HOMEWORK = "lab-math";
const game = (nodeId: string, role: string, extra: Record<string, unknown> = {}) => ({ nodeId, role, title: `Game ${nodeId}`, state: "ready", implementationType: "generated-game",
  academicTarget: { domain: "math" }, artifactBinding: null, ...extra });
const built = (nodeId: string, role: string, extra: Record<string, unknown> = {}) => game(nodeId, role, {
  artifactBinding: { artifactId: `${nodeId}-v1`, localArtifactPath: `/homework/games/${nodeId}.html`, creativeProvenance: { builderModel: role === "baseline" ? "claude-sonnet-5-5" : "claude-opus-5-5" } }, ...extra });
const cycle = (nodes: unknown[], decisionHistory: unknown[] = []) => ({ childId: CHILD, homeworkId: HOMEWORK, domain: "math", nodes, decisionHistory, observations: [] }) as unknown as LearningCycleRecordV2;

describe("which game rows a save adds", () => {
  it("writes game.created when a game is built, with its model and role", () => {
    const facts = gameLibraryFacts(cycle([game("b1", "boss")]), cycle([built("b1", "boss")]));
    expect(facts).toEqual([{ type: "game.created", payload: { homeworkId: HOMEWORK, nodeId: "b1", artifactId: "b1-v1", title: "Game b1", role: "boss", subject: "math", builderModel: "claude-opus-5-5" } }]);
  });

  it("writes game.placed when a stop is set: new, or a shelf game reused, repaired or enhanced", () => {
    const before = cycle([], [{ decisionId: "d0", gameNotes: [{ nodeId: "hw-0/p1", verdict: "enhance", why: "she is coasting", change: "a harder level" }] }]);
    const after = cycle([game("q1", "quest"), game("p2", "baseline", { buildFrom: "hw-0/p1", repairChange: "a harder level" }), game("p3", "baseline", { buildFrom: "hw-0/p4" }), game("p5", "baseline", { libraryGame: "opus-reina" })], before.decisionHistory);
    const placed = gameLibraryFacts(before, after).filter(row => row.type === "game.placed").map(row => [row.payload.nodeId, row.payload.action, row.payload.from]);
    expect(placed).toEqual([["q1", "new", null], ["p2", "enhance", "hw-0/p1"], ["p3", "reuse", "hw-0/p4"], ["p5", "reuse", "library:opus-reina"]]);
  });

  it("writes game.judged for each new verdict, and game.retired when the verdict is retire", () => {
    const before = cycle([built("p1", "baseline")]);
    const after = cycle([built("p1", "baseline")], [{ decisionId: "d1", gameNotes: [{ nodeId: "p1", verdict: "retire", why: "no gain in two plays" }, { nodeId: "p9", verdict: "keep", why: "she finished it" }] }]);
    const facts = gameLibraryFacts(before, after);
    expect(facts.filter(row => row.type === "game.judged").map(row => [row.payload.nodeId, row.payload.verdict])).toEqual([["p1", "retire"], ["p9", "reuse"]]);
    expect(facts.filter(row => row.type === "game.retired").map(row => row.payload.nodeId)).toEqual(["p1"]);
  });

  it("writes nothing when nothing about her games changed", () => {
    const same = cycle([built("p1", "baseline")]);
    expect(gameLibraryFacts(same, structuredClone(same))).toEqual([]);
  });

  it("every row it writes is a valid chart fact", () => {
    const before = cycle([game("b1", "boss")]);
    const after = cycle([built("b1", "boss")], [{ decisionId: "d1", gameNotes: [{ nodeId: "b1", verdict: "retire", why: "x" }] }]);
    for (const row of gameLibraryFacts(before, after)) expect(() => validatePayload(row.type, row.payload)).not.toThrow();
  });
});

describe("mirrored into her chart", () => {
  let root: string;
  beforeEach(() => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    root = fs.mkdtempSync(path.join(os.tmpdir(), "game-library-"));
    vi.stubEnv("SUNNY_CHART_DIR", path.join(root, "charts"));
    vi.stubEnv("SUNNY_CERTIFICATION_RUN_ID", "");
    openChart(CHILD).close();
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); fs.rmSync(root, { recursive: true, force: true }); });
  const rows = () => { const db = openChart(CHILD, { readonly: true }); try { return exportEvents(db).filter(row => row.type.startsWith("game.")); } finally { db.close(); } };

  it("appends the rows once, and saving the same state again adds nothing", () => {
    const before = cycle([game("b1", "boss")]), after = cycle([built("b1", "boss")]);
    mirrorGameLibrary(before, after);
    mirrorGameLibrary(before, after);
    expect(rows().map(row => row.type)).toEqual(["game.created"]);
  });

  it("writes a game that was replayed or recorded without a model call as recorded, never as a model's build", () => {
    const replayed = built("b1", "boss", { artifactBinding: { artifactId: "b1-v1", localArtifactPath: "/x", creativeProvenance: { builderModel: "recorded" } } });
    expect(gameLibraryFacts(cycle([game("b1", "boss")]), cycle([replayed]))).toEqual([]);
  });

  it("keeps a later note with a new change as its own row, and never writes one row twice in a batch", () => {
    const before = cycle([built("p1", "baseline")]);
    const after = cycle([built("p1", "baseline")], [{ decisionId: "d1", gameNotes: [{ nodeId: "p1", verdict: "repair", why: "covered button", change: "move the button" }] },
      { decisionId: "d2", gameNotes: [{ nodeId: "p1", verdict: "repair", why: "covered button", change: "bigger button" }, { nodeId: "p1", verdict: "repair", why: "covered button", change: "bigger button" }] }]);
    mirrorGameLibrary(before, after);
    expect(rows().map(row => (row.payload as { change?: string }).change)).toEqual(["move the button", "bigger button"]);
  });

  it("never throws into the save when the chart write fails", () => {
    vi.stubEnv("SUNNY_CHART_DIR", path.join(root, "missing", "\u0000bad"));
    expect(() => mirrorGameLibrary(cycle([game("b1", "boss")]), cycle([built("b1", "boss")]))).not.toThrow();
  });
});
