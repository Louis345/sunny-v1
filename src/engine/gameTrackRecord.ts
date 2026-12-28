import fs from "node:fs";
import path from "node:path";
import { resolveChildContextDir } from "../utils/contextRoot";
import type { LearningCycleRecordV2, LearningCycleRepositoryOptions } from "./learningCycleRepository";
import { observationNode } from "./observationNode";
import { auditMarksOf, markLine } from "./tutorAudit";

/** What can happen to a game next: one list for every game (owner, 2026-12-07). new: a game she has never seen; reuse: the same game with new content behind it; repair: one named problem fixed; enhance: one named
 * improvement; retire: off her shelf; watch: too little to tell. The Planner picks from her evidence. */
export const GAME_VERDICTS = ["new", "reuse", "repair", "enhance", "retire", "watch"] as const;
export type GameVerdict = typeof GAME_VERDICTS[number];
/** Verdicts saved before 2026-12-07 keep their meaning when read. */
const LEGACY_VERDICTS: Record<string, GameVerdict> = { keep: "reuse", fix: "repair", rebuild: "new", demote: "retire", not_enough_yet: "watch" };
export type SavedGameVerdict = GameVerdict | "keep" | "fix" | "rebuild" | "demote" | "not_enough_yet";
export function normalizeGameVerdict(verdict: unknown): GameVerdict | undefined {
  const value = String(verdict);
  return (GAME_VERDICTS as readonly string[]).includes(value) ? value as GameVerdict : LEGACY_VERDICTS[value];
}
/** The Planner's own note on a game she played, and why (2026-11-10), with the one change a repair or enhance makes and a
 * two-line bet: a play line (interaction only) and a learning line (scored only by her later first tries on her own). */
export type GameNote = { nodeId: string; verdict: SavedGameVerdict; why: string; change?: string; playLine?: string; learningLine?: string };
type Obs = LearningCycleRecordV2["observations"][number];
export type FirstTries = { items: number; alone: number; aloneRight: number; helped: number; unknown: number };

/** Each item's first try, split by who helped. Unknown help never counts as on her own (contract 64). */
export function firstTriesOf(observations: Obs[]): FirstTries {
  const first = new Map<string, Obs>();
  for (const row of [...observations].filter(row => typeof row.result?.correct === "boolean").sort((a, b) => a.observedAt.localeCompare(b.observedAt)))
    if (!first.has(row.itemId)) first.set(row.itemId, row);
  const rows = [...first.values()], alone = rows.filter(row => row.assistance.status === "unassisted");
  return { items: rows.length, alone: alone.length, aloneRight: alone.filter(row => row.result.correct).length,
    helped: rows.filter(row => row.assistance.status === "assisted").length, unknown: rows.filter(row => row.assistance.status === "unknown").length };
}

/** What she has to produce in this game, read by code from its answer contract (Fable 2026-11-28: game skill vs paper skill). */
export function answerFormOf(node: { evidenceContract?: unknown; academicTarget?: { domain?: string } }): string {
  const contract = (node.evidenceContract ?? {}) as { itemContracts?: Record<string, { response?: { mode?: string } }>; spellingItems?: Record<string, { response?: { mode?: string } }> };
  const modes = new Set([...Object.values(contract.itemContracts ?? {}), ...Object.values(contract.spellingItems ?? {})].map(item => item.response?.mode).filter(Boolean));
  const named = [...modes].map(mode => mode === "numeric" ? "types a number" : mode === "spelling_letters" ? "spells the word" : mode === "tap_selection" || mode === "choice" ? "taps a choice" : String(mode));
  return named.length ? [...new Set(named)].sort().join(" + ") : "unknown";
}

/**
 * Each game she played on this homework, with its track record (2026-11-10, both audits: the builder invented a new
 * world every time, never told which game she finished fast, which walled her, or what the Planner concluded).
 * Answers and right answers from the saved score; minutes to her first answer from the session scorecards; the
 * Planner's latest keep / fix / retire note. Facts for the Planner and the builder; code decides nothing here.
 */
export function gameTrackRecord(cycle: LearningCycleRecordV2, opts: Pick<LearningCycleRepositoryOptions, "rootDir"> = {}) {
  const file = path.join(resolveChildContextDir(cycle.childId, { rootDir: opts.rootDir }), "homework", "scorecards", `${cycle.homeworkId.replace(/[^a-zA-Z0-9_.-]+/g, "_")}.ndjson`);
  const minutes = new Map<string, number>();
  if (fs.existsSync(file)) for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    try { for (const game of (line.trim() ? JSON.parse(line).games ?? [] : []) as Array<{ title: string; minutesToFirstAnswer: number | null }>) if (typeof game.minutesToFirstAnswer === "number") minutes.set(game.title, game.minutesToFirstAnswer); }
    catch { /* A damaged line is skipped; the rest still count. */ }
  }
  const notes = new Map<string, GameNote>();
  for (const decision of cycle.decisionHistory ?? []) for (const note of decision.gameNotes ?? []) notes.set(note.nodeId, note);
  const audited = auditMarksOf(cycle.childId);
  return cycle.nodes.filter(node => node.state === "completed").map(node => {
    const outside = audited.get(`${cycle.homeworkId}/${node.nodeId}`);
    const answers = cycle.observations.filter(row => observationNode(cycle, row)?.nodeId === node.nodeId && typeof row.result?.correct === "boolean");
    const note = notes.get(node.nodeId);
    return { nodeId: node.nodeId, title: node.title, game: String(node.implementationType ?? node.mechanic), answers: answers.length, right: answers.filter(row => row.result.correct).length,
      firstTries: firstTriesOf(answers), answerForm: answerFormOf(node),
      minutesToFirstAnswer: minutes.get(node.title) ?? null, ...(note ? { tutorNote: `${normalizeGameVerdict(note.verdict) ?? note.verdict}: ${note.why}` } : {}),
      ...(outside ? { outsideTutor: markLine(outside) } : {}) };
  });
}

export type ShelfGame = { ref: string; title: string; homeworkId: string; playedOn: string; answerForm: string; answers: number; right: number; firstTries: FirstTries; latestVerdict?: string; /** Contract 89: her outside tutor's own mark, from later answers. */ outsideTutor?: string };

/** The shared 3D games that no longer work for this child: her tutor's latest verdict on each is retire, or a parent
 * retired a stop that played it. Only her own cycles count; a later verdict of her tutor brings its own retirement back. */
export function retiredLibraryGames(cycles: LearningCycleRecordV2[], childId: string, parentRetired: ReadonlySet<string> = new Set()): Set<string> {
  const latest = new Map<string, { at: string; retired: boolean }>(), byParent = new Set<string>();
  for (const cycle of cycles.filter(row => row.childId === childId)) {
    const gameOf = new Map(cycle.nodes.flatMap(node => node.libraryGame ? [[node.nodeId, node.libraryGame] as const] : []));
    for (const [nodeId, game] of gameOf) if (parentRetired.has(`${cycle.homeworkId}/${nodeId}`)) byParent.add(game);
    for (const decision of cycle.decisionHistory ?? []) for (const note of decision.gameNotes ?? []) {
      const game = gameOf.get(note.nodeId), at = decision.createdAt ?? "";
      if (game && at >= (latest.get(game)?.at ?? "")) latest.set(game, { at, retired: normalizeGameVerdict(note.verdict) === "retire" });
    }
  }
  return new Set([...byParent, ...[...latest].flatMap(([game, row]) => row.retired ? [game] : [])]);
}

/** Her shelf (contract 64): the games Sunny built for her that she played on her earlier homework in this subject,
 * as a view over her own cycles, never her twin's. A game the Planner's latest verdict retired, or a parent retired, is left off; code never retires one. Her finished Quest and Boss games join it (owner, 2026-12-07) and may
 * come back on any stop (FREE-01, owner 2026-12-15). Code lists; the Planner chooses. A game is named
 * `<homeworkId>/<nodeId>`. */
export function shelfFrom(cycles: LearningCycleRecordV2[], current: { childId: string; homeworkId: string; domain?: string }, parentRetired: ReadonlySet<string> = new Set()): ShelfGame[] {
  const audited = auditMarksOf(current.childId);
  return cycles.filter(cycle => cycle.childId === current.childId && cycle.homeworkId !== current.homeworkId && (cycle.domain ?? "") === (current.domain ?? ""))
    .flatMap(cycle => {
      const notes = new Map<string, GameNote>();
      for (const decision of cycle.decisionHistory ?? []) for (const note of decision.gameNotes ?? []) notes.set(note.nodeId, note);
      return cycle.nodes.filter(node => node.state === "completed" && node.implementationType === "generated-game" && node.artifactBinding?.localArtifactPath
        && node.role !== "mystery"
        // A retired game has no standing (INSPECT-01): the Planner's latest verdict on it, or a parent's retirement in her chart.
        && normalizeGameVerdict(notes.get(node.nodeId)?.verdict) !== "retire" && !parentRetired.has(`${cycle.homeworkId}/${node.nodeId}`))
        .map(node => {
          const answers = cycle.observations.filter(row => observationNode(cycle, row)?.nodeId === node.nodeId && typeof row.result?.correct === "boolean");
          const note = notes.get(node.nodeId), outside = audited.get(`${cycle.homeworkId}/${node.nodeId}`);
          return { ref: `${cycle.homeworkId}/${node.nodeId}`, title: node.title, homeworkId: cycle.homeworkId,
            playedOn: answers.map(row => row.observedAt).sort()[0]?.slice(0, 10) ?? "", answerForm: answerFormOf(node), answers: answers.length,
            right: answers.filter(row => row.result.correct).length, firstTries: firstTriesOf(answers), ...(note ? { latestVerdict: `${normalizeGameVerdict(note.verdict) ?? note.verdict}: ${note.why}` } : {}), ...(outside ? { outsideTutor: markLine(outside) } : {}) };
        });
    }).sort((a, b) => b.playedOn.localeCompare(a.playedOn));
}

export type EncounterCard = { title: string; role: string; subject: string; homeworkId: string; mechanic: string; reusedFrom: string;
  play: "built, not played" | "played, not finished" | "finished"; answers: number; right: number; firstTriesAlone: string };
/** Her Quest and Boss games in this subject (her latest 20), as facts from her own record (FREE-01): what each says she
 * does, whether it was new or reused, how far she played, and her first tries on her own. A game built but never played
 * is said so; another child's games never appear. Code lists; the builder decides what to make of them. */
export function encounterHistory(cycles: LearningCycleRecordV2[], current: { childId: string; domain?: string }): EncounterCard[] {
  return cycles.filter(cycle => cycle.childId === current.childId && (cycle.domain ?? "") === (current.domain ?? ""))
    .flatMap(cycle => cycle.nodes.filter(node => (node.role === "quest" || node.role === "boss") && node.artifactBinding).map((node): EncounterCard => {
      const answers = cycle.observations.filter(row => observationNode(cycle, row)?.nodeId === node.nodeId && typeof row.result?.correct === "boolean");
      const tries = firstTriesOf(answers);
      return { title: node.title, role: node.role, subject: cycle.domain ?? "", homeworkId: cycle.homeworkId, mechanic: node.artifactBinding?.creativeProvenance?.mechanic ?? "unknown",
        reusedFrom: node.libraryGame ? `library:${node.libraryGame}` : node.buildFrom ? `build_from:${node.buildFrom}` : node.reusedFrom ? `re-run:${node.reusedFrom}` : "new",
        play: node.state === "completed" ? "finished" : answers.length ? "played, not finished" : "built, not played",
        answers: answers.length, right: answers.filter(row => row.result.correct).length, firstTriesAlone: `${tries.aloneRight} right of ${tries.alone}` };
    })).slice(-20);
}

/** Her saved cycles in one subject, read from her folder, for the shelf. A damaged file is skipped. */
export function childCycles(childId: string, opts: Pick<LearningCycleRepositoryOptions, "rootDir"> = {}): LearningCycleRecordV2[] {
  const dir = path.join(resolveChildContextDir(childId, { rootDir: opts.rootDir }), "homework", "cycles");
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(name => name.endsWith(".json")).flatMap(name => {
    try { return [JSON.parse(fs.readFileSync(path.join(dir, name), "utf8")) as LearningCycleRecordV2]; }
    catch { console.warn(` 🎮 [shelf] [cycle] [skipped] child=${childId} file=${name}`); return []; }
  });
}

/** The verdicts' track record (contract 64): for each kind of verdict, her first tries on the noted game's items
 * before the note and on the same items after it. Facts the Planner reads as an observation, never as proof. */
export function verdictTrackRecord(cycles: LearningCycleRecordV2[]) {
  const tally = new Map<string, { notes: number; before: Obs[]; after: Obs[] }>();
  for (const cycle of cycles) for (const decision of cycle.decisionHistory ?? []) for (const note of decision.gameNotes ?? []) {
    const node = cycle.nodes.find(row => row.nodeId === note.nodeId);
    if (!node) continue;
    const own = cycle.observations.filter(row => observationNode(cycle, row)?.nodeId === node.nodeId);
    const items = new Set(own.map(row => row.itemId));
    const verdict = normalizeGameVerdict(note.verdict) ?? note.verdict;
    const row = tally.get(verdict) ?? { notes: 0, before: [], after: [] };
    row.notes += 1;
    row.before.push(...own.filter(obs => obs.observedAt < decision.createdAt));
    row.after.push(...cycle.observations.filter(obs => items.has(obs.itemId) && obs.observedAt >= decision.createdAt));
    tally.set(verdict, row);
  }
  const summary = (rows: Obs[]) => { const t = firstTriesOf(rows); return { alone: t.alone, aloneRight: t.aloneRight, of: t.items }; };
  return [...tally.entries()].map(([verdict, row]) => ({ verdict, notes: row.notes, before: summary(row.before), after: summary(row.after) }));
}
