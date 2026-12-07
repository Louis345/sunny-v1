import { withLedgerChart } from "./ledgerWrite";
import { factId, type Payloads } from "./spelling/schemas";
import { recordFact } from "./spelling/record";
import { normalizeGameVerdict } from "../engine/gameTrackRecord";
import type { LearningCycleNodeContract, LearningCycleRecordV2 } from "../engine/learningCycleRepository";

/**
 * Her game library in her append-only chart (owner, 2026-12-07): which games were built (and by which model), placed on a
 * stop (new, or a shelf game reused, repaired or enhanced), judged by the Planner, or retired. Code mirrors each from the
 * cycle save that made it, so a report on her games stands on the record and not on an editable cycle file.
 */
type GameFact =
  | { type: "game.created"; payload: Payloads["game.created"] }
  | { type: "game.placed"; payload: Payloads["game.placed"] }
  | { type: "game.judged"; payload: Payloads["game.judged"] }
  | { type: "game.retired"; payload: Payloads["game.retired"] };
type Cycle = Pick<LearningCycleRecordV2, "childId" | "homeworkId" | "domain" | "nodes" | "decisionHistory">;
type Note = { nodeId: string; verdict: string; why: string; change?: string };

const notesOf = (cycle: Cycle): Note[] => (cycle.decisionHistory ?? []).flatMap(decision => (decision.gameNotes ?? []) as Note[]);
const subjectOf = (cycle: Cycle, node: LearningCycleNodeContract) => String(node.academicTarget?.domain ?? cycle.domain ?? "unknown");
const isGame = (node: LearningCycleNodeContract) => node.role !== "mystery" && Boolean(node.libraryGame || node.reusedFrom || node.buildFrom || node.implementationType === "generated-game");

/** A built game is one a model made for her now: not a library game served as it is, and not a played game brought back. */
function builderOf(node: LearningCycleNodeContract): string | undefined {
  const model = node.artifactBinding?.creativeProvenance?.builderModel;
  return model && model !== "replay" && model !== "recorded" && !model.startsWith("library-game:") ? model : undefined;
}

function placement(node: LearningCycleNodeContract, notes: Note[]): Pick<Payloads["game.placed"], "action" | "from"> {
  if (node.libraryGame) return { action: "reuse", from: `library:${node.libraryGame}` };
  if (node.reusedFrom) return { action: "reuse", from: node.reusedFrom };
  if (node.buildFrom) {
    if (!node.repairChange?.trim()) return { action: "reuse", from: node.buildFrom };
    const source = node.buildFrom;
    const latest = notes.filter(note => note.nodeId === source || source.endsWith(`/${note.nodeId}`)).at(-1);
    return { action: normalizeGameVerdict(latest?.verdict) === "enhance" ? "enhance" : "repair", from: source };
  }
  return { action: "new", from: null };
}

/** The game rows a save adds, in order: built, placed, judged, retired. Nothing when her games did not change. */
export function gameLibraryFacts(before: Cycle, after: Cycle): GameFact[] {
  const facts: GameFact[] = [];
  const was = new Map(before.nodes.map(node => [node.nodeId, node]));
  for (const node of after.nodes) {
    const model = builderOf(node), artifactId = node.artifactBinding?.artifactId;
    if (model && artifactId && was.get(node.nodeId)?.artifactBinding?.artifactId !== artifactId)
      facts.push({ type: "game.created", payload: { homeworkId: after.homeworkId, nodeId: node.nodeId, artifactId, title: node.title, role: node.role, subject: subjectOf(after, node), builderModel: model } });
  }
  const notes = notesOf(after);
  for (const node of after.nodes) if (!was.has(node.nodeId) && isGame(node))
    facts.push({ type: "game.placed", payload: { homeworkId: after.homeworkId, nodeId: node.nodeId, title: node.title, role: node.role, ...placement(node, notes) } });
  const key = (note: Note) => JSON.stringify([note.nodeId, note.verdict, note.why, note.change ?? null]);
  const seen = new Set(notesOf(before).map(key));
  const judged = notes.filter(note => !seen.has(key(note)));
  for (const note of judged) {
    const verdict = normalizeGameVerdict(note.verdict);
    if (!verdict || !note.why?.trim()) continue;
    facts.push({ type: "game.judged", payload: { homeworkId: after.homeworkId, nodeId: note.nodeId, verdict, why: note.why.trim(), change: note.change?.trim() || null } });
  }
  for (const row of [...facts]) if (row.type === "game.judged" && row.payload.verdict === "retire")
    facts.push({ type: "game.retired", payload: { homeworkId: row.payload.homeworkId, nodeId: row.payload.nodeId, why: row.payload.why } });
  return facts;
}

/** The one hook (learningCycleRepository, after a cycle is saved). Never throws and never blocks the save: a failure logs
 * ` 🎮 [session-ledger] [write] [failed]`. Rows already in her chart are not written again. */
export function mirrorGameLibrary(before: Cycle, after: Cycle): void {
  try {
    const facts = gameLibraryFacts(before, after);
    if (!facts.length) return;
    const written = withLedgerChart(after.childId, "game-library", db => {
      const ids = new Set<string>();
      // One row per fact: a fact already in her chart, or twice in this save, is written once.
      const missing = facts.filter(row => { const id = factId(row.type, row.payload); if (ids.has(id)) return false; ids.add(id); return !db.sql.prepare("SELECT 1 FROM events WHERE event_id=?").get(id); });
      if (missing.length) db.sql.transaction(() => { for (const row of missing) recordFact(db, row.type, row.payload as never); }).immediate();
      return missing.length;
    });
    if (written !== undefined) console.log(` 🎮 [game-library] [mirrored] [ok] child=${after.childId} homework=${after.homeworkId} rows=${written}`);
  } catch (error) {
    console.error(` 🎮 [session-ledger] [write] [failed] child=${after.childId} what=game-library reason=${error instanceof Error ? error.message : String(error)}`);
  }
}
