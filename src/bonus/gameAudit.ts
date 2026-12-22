import { BLIND_CHECK_SKILLS, type BlindCheckSkill } from "./blindCheck";
import type { CheckRecord } from "./bonusPhase";
import { isRetry } from "../engine/sessionTimeline";

/**
 * Do the games teach? (TUTOR-05, owner 2026-12-21: "are the tools calibrated correctly?"). Pure, read-only: her math
 * homework games, her answers in them, and the tutor's plain checks in; one row per game out. A game's own score is its
 * first tries done alone; the instrument agrees when a plain, code-written check of the same skill at least 3 days after
 * her last play says about the same. A game is tied to a tutor skill only when its homework names exactly one; a mixed
 * homework is left out, never guessed. No model call.
 */
export type GameAuditRow = {
  homeworkId: string;
  /** The game (its board stop) within the homework: two games of one homework are graded apart. */
  nodeId: string | null;
  title: string;
  skill: BlindCheckSkill;
  lastPlayAt: string;
  game: { right: number; total: number };
  check: { checkpoint: string; right: number; total: number; takenAt: string } | null;
  verdict: "agrees" | "disagrees" | "not enough yet";
};

type Cycle = { homeworkId: string; domain?: string; assignment?: { title?: string; targets?: unknown } };
type Answer = { homeworkId: string; nodeId?: string | null; correct: boolean | null; observedAt: string; assistance: { status: string; scaffolds?: string[] }; confounds: string[] };

/** The gap before a plain check counts: a check the same day measures what she just played, not what lasted. */
export const AUDIT_GAP_DAYS = 3;
/** Fewer first tries than this is not enough to grade a game. */
export const MIN_GAME_TRIES = 6;
/** Game and check agree when their shares right are within this many points. */
export const AGREE_POINTS = 20;

/** Which tutor skill a homework title names; null = none, or more than one (a mixed homework is not graded). */
const NAMES: Array<[BlindCheckSkill, RegExp]> = [
  ["rounding", /\bround(ing|ed)?\b/i],
  ["three-digit-subtraction", /\bsubtract/i],
  ["three-digit-addition", /\badd(ing|ition)?\b/i],
  ["multiply-by-tens", /\bmultiples? of (10|ten)\b/i],
  ["multiplication-facts", /\bmultipl(y|ication|ying)\b/i],
  ["division-facts", /\bdivi(de|sion|ding)\b/i],
  ["area-of-rectangles", /\barea\b/i],
  ["elapsed-time", /\belapsed\b|\btime intervals?\b/i],
];

/** Words that put a title outside every tutor skill (adding fractions is not three-digit addition). */
const OUTSIDE = /\bfractions?\b|\bdecimals?\b|\bmoney\b/i;

export function gameSkillOf(text: string): BlindCheckSkill | null {
  if (OUTSIDE.test(text)) return null;
  const found = new Set(NAMES.filter(([, pattern]) => pattern.test(text)).map(([skill]) => skill));
  // "Multiply with multiples of 10" names one skill, not two.
  if (found.has("multiply-by-tens")) found.delete("multiplication-facts");
  return found.size === 1 ? [...found][0]! : null;
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** Contract 71's one rule for a first try done alone: no help, no answer shown, not a retry (named or numbered). */
const firstTryAlone = (a: Answer) => a.correct !== null && a.assistance.status === "unassisted" && !isRetry(a)
  && !a.confounds.some((c) => c === "answer_shown" || c === "answer_exposure" || (/^attempt:\d+$/.test(c) && c !== "attempt:1"))
  && !(a.assistance.scaffolds ?? []).includes("answer_shown");

export function gameAudit(input: { cycles: Cycle[]; answers: Answer[]; checks: CheckRecord[] }): GameAuditRow[] {
  const rows: GameAuditRow[] = [];
  for (const cycle of input.cycles) {
    if (cycle.domain !== "math" && !cycle.homeworkId.startsWith("hw-math")) continue;
    const title = cycle.assignment?.title ?? "";
    // The title alone names the skill (contract 80); a target list is not the homework's own name.
    const skill = gameSkillOf(title);
    if (!skill || !(BLIND_CHECK_SKILLS as readonly string[]).includes(skill)) continue;
    const played = input.answers.filter((a) => a.homeworkId === cycle.homeworkId);
    for (const nodeId of [...new Set(played.map((a) => a.nodeId ?? null))]) {
      const plays = played.filter((a) => (a.nodeId ?? null) === nodeId);
      const firsts = plays.filter(firstTryAlone);
      if (!firsts.length) continue;
      // The gap runs from her last play of any kind (helped, retried or alone).
      const lastPlayAt = plays.map((a) => a.observedAt).sort().at(-1)!;
      const check = input.checks
        .filter((row) => row.skill === skill && Date.parse(row.takenAt) >= Date.parse(lastPlayAt) + AUDIT_GAP_DAYS * DAY_MS)
        .sort((x, y) => Date.parse(x.takenAt) - Date.parse(y.takenAt))[0];
      const game = { right: firsts.filter((a) => a.correct).length, total: firsts.length };
      // Whole numbers, so exactly 20 points apart is 20 (never 20.000000000000007).
      const agrees = check ? Math.abs(game.right * check.total - check.right * game.total) * 100 <= AGREE_POINTS * game.total * check.total : false;
      const verdict = !check || game.total < MIN_GAME_TRIES ? "not enough yet" as const : agrees ? "agrees" as const : "disagrees" as const;
      rows.push({ homeworkId: cycle.homeworkId, nodeId, title, skill, lastPlayAt, game, check: check ? { checkpoint: check.checkpoint, right: check.right, total: check.total, takenAt: check.takenAt } : null, verdict });
    }
  }
  return rows.sort((a, b) => a.lastPlayAt.localeCompare(b.lastPlayAt));
}
