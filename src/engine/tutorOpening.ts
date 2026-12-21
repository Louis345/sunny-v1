import { listBoardInstances } from "./learningBoardInstances";
import type { LearningCycleRecordV2 } from "./learningCycleRepository";
import { answers, scorePlannerCalls } from "./plannerIntrospection";
import { isFirstTryOnHerOwn } from "./sessionTimeline";
import { testPlanProgress } from "./testPlan";
import { familyDay } from "../utils/familyCalendar";

/**
 * REL-01: the next-board opening is a tutor's one-page summary, the way a good tutor plans a session: the goal and the
 * clock, where she stands on each word or problem, the last bet and what happened, the child, and what is due for
 * review. It is bounded by her list, never by her history: everything else in her record is one `look` away.
 */
/** Half of the 86k-character opening seen in the 2026-12-10 logs: the most a new opening may be. */
export const OPENING_BUDGET_CHARS = 43_000;
export type ItemStatus = "solid" | "shaky" | "missed" | "unseen";
export type ItemStatusRow = { id: string; label: string; status: ItemStatus; lastPracticed: string | null; alone: number; aloneRight: number; helped: number };
const RANK: Record<ItemStatus, number> = { missed: 0, shaky: 1, unseen: 2, solid: 3 };
/** A solid item comes back after this many days without practice (shaky and missed ones come back every board). */
export const SOLID_REVIEW_DAYS = 3;
/** In the last days before the test, every item that is not solid is due on every board. */
export const TEST_WEEK_DAYS = 3;
const clip = (text: string, max = 300) => text.length > max ? `${text.slice(0, max - 1)}…` : text;

/** One row per item on her list, from every recorded answer: solid (her latest tries on her own right), missed (her
 * latest try on her own wrong), shaky (right with help only, or mixed), unseen (never answered). Counted by code. */
export function itemStatusRows(cycle: LearningCycleRecordV2, now: Date): ItemStatusRow[] {
  const items = new Map<string, { id: string; label: string }>();
  for (const node of cycle.nodes) {
    for (const item of Object.values(node.evidenceContract?.spellingItems ?? {})) if (!items.has(item.word)) items.set(item.word, { id: item.wordId, label: item.word });
    if (cycle.domain !== "spelling") for (const item of Object.values(node.evidenceContract?.itemContracts ?? {})) if (!items.has(item.id)) items.set(item.id, { id: item.id, label: clip(item.prompt.replace(/\s+/g, " "), 200) });
  }
  const all = answers(cycle).filter(row => Date.parse(row.row.observedAt) <= now.getTime());
  return [...items].map(([key, item]) => {
    const rows = all.filter(row => row.word === key);
    const own = rows.filter(row => isFirstTryOnHerOwn(row.row));
    const latest = own.slice(-2);
    const status: ItemStatus = !rows.length ? "unseen" : own.at(-1) && !own.at(-1)!.row.result.correct ? "missed"
      : latest.length && latest.every(row => row.row.result.correct) && (latest.length === 2 || own.every(row => row.row.result.correct)) ? "solid" : "shaky";
    return { ...item, status, lastPracticed: rows.at(-1)?.row.observedAt.slice(0, 10) ?? null, alone: own.length, aloneRight: own.filter(row => row.row.result.correct).length, helped: rows.length - own.length };
  });
}

/** What is due on this board, weakest first: every missed and shaky item, solid ones not practiced for a few days, and
 * in test week every item that is not solid yet. A fact for the Planner, never a forced stop. */
export function dueForReview(rows: readonly ItemStatusRow[], at: { now: Date; daysLeft: number | null }): string[] {
  const testWeek = at.daysLeft !== null && at.daysLeft <= TEST_WEEK_DAYS;
  const stale = (row: ItemStatusRow) => row.lastPracticed !== null && (at.now.getTime() - Date.parse(`${row.lastPracticed}T00:00:00Z`)) / 86_400_000 >= SOLID_REVIEW_DAYS;
  return rows.filter(row => row.status === "missed" || row.status === "shaky" || (testWeek && row.status === "unseen") || (row.status === "solid" && stale(row)))
    .sort((a, b) => RANK[a.status] - RANK[b.status]).map(row => row.id);
}

/** Row 6, checked by code on any boards: due items the boards leave out, and (in test week) list items never retrieved. */
export function reviewCoverage(input: { due: readonly string[]; listItems: readonly string[]; testWeek: boolean; boards: ReadonlyArray<{ itemIds: readonly string[] }> }): { missingDue: string[]; notRetrieved: string[] } {
  const placed = new Set(input.boards.flatMap(board => board.itemIds));
  return { missingDue: input.due.filter(id => !placed.has(id)), notRetrieved: input.testWeek ? input.listItems.filter(id => !placed.has(id)) : [] };
}

/** Her last experiment, in the tutor's words, with the bets code scored on the board it built. */
function lastBet(cycle: LearningCycleRecordV2): string {
  const decision = [...cycle.decisionHistory].reverse().find(row => row.eventType === "theory_decided" && (row.experiment || row.expectations?.length));
  if (!decision) return "- No bet yet: this is your first experiment on this list.";
  const board = listBoardInstances(cycle).findIndex(row => row.plannerDecisionId === decision.decisionId) + 1;
  const bets = scorePlannerCalls(cycle).filter(call => call.decision.decisionId === decision.decisionId)
    .map(call => `${call.label} ${call.onHerOwn ? "right" : "not yet"} -> ${!call.answer ? "not on that board on her own" : call.hit ? "came true" : "missed"}`);
  return [`- ${board ? `Board ${board}` : "No board built"} (decided ${decision.createdAt.slice(0, 10)}): ${decision.experiment ? `trying "${clip(decision.experiment.trying)}"; why "${clip(decision.experiment.why)}"` : `reason "${clip(decision.reason)}"`}`,
    `  Bets: ${bets.length ? bets.join("; ") : "none made"}`].join("\n");
}

/** Who she is now, newest and most specific first: her recent signals and favorites always fit; only her long
 * about-her text is trimmed (the rest is in look read_record chart). Bounded at about 2,000 characters. */
function childLine(child: Record<string, unknown>): string {
  const { childVoice, ...rest } = child as { childVoice?: { aboutHer?: string | null; favorites?: string[]; recentSignals?: Array<Record<string, unknown>> } };
  const signals = (childVoice?.recentSignals ?? []).slice(-8).map(row => clip(`${String(row.at ?? "").slice(0, 10)} ${row.about ?? ""} (${row.feeling ?? ""}): ${row.text ?? ""}`, 160));
  const head = [...(signals.length ? [`recent signals: ${signals.join("; ")}`] : []), ...(childVoice?.favorites?.length ? [`favorites: ${childVoice.favorites.join(", ")}`] : []),
    ...(Object.keys(rest).length ? [JSON.stringify(rest)] : [])].join(" | ");
  const room = Math.max(200, 2_000 - head.length);
  const about = childVoice?.aboutHer ? `about her: ${childVoice.aboutHer.length > room ? `${childVoice.aboutHer.slice(0, room - 1)}… (the rest: look read_record chart)` : childVoice.aboutHer}` : "";
  return [head, about].filter(Boolean).join(" | ") || "nothing recorded yet";
}

/** Her graded school tests in one line: right of returned, and the day (the items are in look read_record school_tests). */
function gradedLine(cycle: LearningCycleRecordV2): string {
  const graded = (cycle.observations ?? []).filter(row => row.provenance === "graded_work" && typeof row.result?.correct === "boolean");
  if (!graded.length) return "Graded school test: none returned yet.";
  const days = [...new Set(graded.map(row => row.observedAt.slice(0, 10)))].sort();
  return `Graded school test: ${graded.filter(row => row.result.correct).length} of ${graded.length} right (${days.join(", ")}); look read_record school_tests for each item.`;
}

export type TutorOpeningInput = {
  cycle: LearningCycleRecordV2; now: Date; childName: string; subject: "spelling" | "math";
  /** The goal sentence(s), without the test date line. */
  goal: string; schoolTest: { line: string; daysLeft: number | null };
  menu: readonly string[]; allowedActions: readonly string[];
  /** Who she is now: grade, interests, accommodations (bounded facts from her chart). */
  child: Record<string, unknown>;
  /** Parent and tutor notes, oldest first; the newest five are shown. */
  notes: readonly string[];
  /** The record sections behind look read_record. */
  lookSections: readonly string[];
  /** Bounded rules and dated facts for this subject (menu notes, Quest and Boss, an owner note). */
  rules?: readonly string[];
  /** Stops Sunny planned and failed to deliver (systemBlockedSection): said as Sunny's failure, never hers. */
  systemBlocked?: string;
  /** NOTEBOOK-01: her earlier conclusions in its own words (pastNotebook), right under who the tutor is. */
  notebook?: string;
  /** TRACK-01: her forecasts against her graded tests (forecastTrackRecordPage), beside the graded line; empty when none is scored. */
  trackRecord?: string;
};

export function tutorOpening(input: TutorOpeningInput): string {
  const rows = itemStatusRows(input.cycle, input.now);
  const due = dueForReview(rows, { now: input.now, daysLeft: input.schoolTest.daysLeft });
  const label = new Map(rows.map(row => [row.id, row.label]));
  const unit = input.subject === "spelling" ? "word" : "problem";
  const door = testPlanProgress(input.cycle, familyDay(input.now.toISOString()));
  return [
    `You're ${input.childName}'s tutor. You've taught for twenty years: kids with ADHD and dyslexia, anxious kids, perfectionists, kids who learned to follow steps so no one would notice they were lost. You know her from everything here: her work, her words, her family's notes, and every week you have worked with her.`,
    ...(input.notebook?.trim() ? [input.notebook.trim()] : []),
    `${input.goal} ${input.schoolTest.line}`,
    "Your four tools: look reads any part of her record, a page at a time (this page is the summary; look only for what it does not answer). decide records your call for this board: status, reason, forecast, daily goal, notes for her parents, verdicts on games. build places each stop. finish shows the board as she will see it, once; call it again to accept. Decide first, then build, then finish.",
    "Sunny runs each stop as you write it. The board she has now stays as it is; yours opens when she chooses it. The kiosk shows up to 7 stops along any one path, counting the start, the choice and the finish. She sees each stop's title; her companion talks with her during each activity. Her companion can take any part you give her in a stop: a character in a game, a rival, a reader, a quiet presence. Feel free to use her if it is warranted; say so in the stop's story, which the game builder and her companion both read.",
    `Games Sunny can run or build for her: ${JSON.stringify(input.menu)}`,
    ...(input.rules ?? []).filter(Boolean),
    ...(input.systemBlocked?.trim() ? [input.systemBlocked.trim()] : []),
    `Where she stands, one line per ${unit} (code counted every answer; on her own means a first try with no help recorded):`,
    ...rows.map(row => `- ${row.label} [${row.id}]: ${row.status}, last practiced ${row.lastPracticed ?? "never"}, on her own ${row.aloneRight}/${row.alone}, with help ${row.helped}`),
    "Your last bet and what happened (look read_record decisions and ledger for every earlier one):",
    lastBet(input.cycle),
    ...(door?.asked ? [`Her door shows ${door.repsToPass} for this homework (it never grows); your latest plan asked for ${door.asked}.`] : []),
    `Due for review on this board, weakest first${input.schoolTest.daysLeft !== null && input.schoolTest.daysLeft <= TEST_WEEK_DAYS ? " (test week: every item not solid yet)" : ""}: ${due.length ? due.map(id => label.get(id) ?? id).join(", ") : "nothing due"}`,
    `The child now: ${childLine(input.child)}`,
    gradedLine(input.cycle),
    ...(input.trackRecord?.trim() ? [input.trackRecord.trim()] : []),
    `Notes from her parents and tutors (newest ${Math.min(5, input.notes.length)} of ${input.notes.length}; look read_record teaching_notes for all):`,
    ...(input.notes.length ? input.notes.slice(-5).map(note => `- ${note}`) : ["- None yet."]),
    `Allowed progression actions: ${input.allowedActions.join(", ")}`,
    `Everything else is one look away. read_record sections: ${input.lookSections.join(", ")}. Also read_board_wording (the exact words a board showed her), read_past_weeks (her earlier weeks), read_shelf (games she played, with first tries), query_record and allowed_values when offered.`,
  ].join("\n");
}
