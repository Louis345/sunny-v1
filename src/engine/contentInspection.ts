import { familyDay } from "../utils/familyCalendar";
import { normalizeGameVerdict } from "./gameTrackRecord";
import { observationNode } from "./observationNode";
import { notCounted, type Tally, type ValueAssignment } from "./valueReport";
import type { ChartEvent } from "../chart/eventTypes";
import type { LearningCycleRecordV2, LearningObservation } from "./learningCycleRepository";

/**
 * Is each piece of content earning its place? (INSPECT-01 step 1, owner 2026-12-21). A read-only report from one child's
 * learning cycles: every standing format, library game and built game she was given, counted with the value report's one
 * rule (contract 71: only first tries done alone count; help, unknown help, an answer shown and retries are left out and
 * counted beside), on the family's calendar. Facts for the monthly Inspector and the owner; code decides nothing here.
 */
export type ContentPiece = {
  piece: string; kind: "format" | "library" | "built"; title: string; subject: string; placements: number;
  /** Placements she finished, whether or not an answer was saved; `played` counts placements with a saved scored answer. */
  finished: number; played: number; lastPlayed: string | null;
  scored: number; right: number; own: Tally; excluded: ValueAssignment["excluded"];
  /** Of `excluded.unknownHelp`, the answers given in a practice role. Practice leaves help unknown on purpose (the record never upgrades practice into her own work), so these are not a recording fault. */
  practice: number; verdict: string | null;
};
/** One word or problem she missed on her own: the pieces that touched it afterwards, and her next try alone on a later family day. */
export type StoryLine = { homeworkId: string; key: string; label: string; missedOn: string; touchedBy: string[]; followUp: { day: string; right: boolean } | null };
export type ContentInspection = {
  childId: string; generatedAt: string; pieces: ContentPiece[];
  recovery: Array<{ subject: string; missed: number; followedUp: number; right: number }>; storyLines: StoryLine[];
  /** The tutor's record from her chart (contract 77): its code-written checks are the neutral test; practice answers are practice. */
  tutor: { picks: Array<{ day: string; taught: string; control: string }>;
    checks: Array<{ day: string; skill: string; checkpoint: string; kind: string; right: number; total: number; outcome: string | null }>;
    practice: Array<{ skill: string } & Tally> };
};
type Cycle = Pick<LearningCycleRecordV2, "childId" | "homeworkId" | "domain" | "nodes" | "observations" | "decisionHistory">;
type Node = Cycle["nodes"][number];

/** A library game is one piece wherever it stands; a built game is its own piece; everything else is its standing format. */
function pieceOf(cycle: Cycle, node: Node): Pick<ContentPiece, "piece" | "kind" | "title"> {
  if (node.libraryGame) return { piece: `library:${node.libraryGame}`, kind: "library", title: node.title };
  const format = String(node.implementationType ?? node.mechanic);
  return format === "generated-game" ? { piece: `${cycle.homeworkId}/${node.nodeId}`, kind: "built", title: node.title } : { piece: format, kind: "format", title: format };
}

function tutorOf(events: ChartEvent[]): ContentInspection["tutor"] {
  const rows = events.filter(row => row.type.startsWith("tutor.")).sort((a, b) => a.occurred_at.localeCompare(b.occurred_at));
  const practice = new Map<string, { skill: string } & Tally>();
  for (const row of rows.filter(row => String(row.type) === "tutor.practice_answer")) {
    const skill = String(row.payload.skill), tally = practice.get(skill) ?? { skill, right: 0, total: 0 };
    tally.total += 1; if (row.payload.correct === true) tally.right += 1;
    practice.set(skill, tally);
  }
  return {
    picks: rows.filter(row => String(row.type) === "tutor.skills_picked").map(row => ({ day: familyDay(row.occurred_at), taught: String(row.payload.taught), control: String(row.payload.control) })),
    checks: rows.filter(row => String(row.type) === "tutor.check_taken").map(row => ({ day: familyDay(row.occurred_at), skill: String(row.payload.skill), checkpoint: String(row.payload.checkpoint),
      kind: String(row.payload.kind), right: Number(row.payload.right), total: Number(row.payload.total), outcome: typeof row.payload.outcome === "string" ? row.payload.outcome : null })),
    practice: [...practice.values()],
  };
}

export function buildContentInspection(input: { childId: string; cycles: Cycle[]; events?: ChartEvent[]; now?: Date }): ContentInspection {
  const pieces = new Map<string, ContentPiece>();
  const recovery = new Map<string, { subject: string; missed: number; followedUp: number; right: number }>();
  const storyLines: StoryLine[] = [];
  // Her own cycles only: another child's answers never enter her counts.
  for (const cycle of input.cycles.filter(row => row.childId === input.childId).sort((a, b) => a.homeworkId.localeCompare(b.homeworkId))) {
    const subject = String(cycle.domain ?? "unknown");
    const words = new Map<string, { key: string; label: string }>();
    for (const node of cycle.nodes ?? []) for (const item of Object.values(node.evidenceContract?.spellingItems ?? {})) words.set(item.id, { key: item.wordId, label: item.word });
    const keyOf = (row: LearningObservation) => words.get(row.itemId)?.key ?? row.itemId;
    const verdicts = new Map<string, string>();
    for (const decision of cycle.decisionHistory ?? []) for (const note of decision.gameNotes ?? []) verdicts.set(note.nodeId, `${normalizeGameVerdict(note.verdict) ?? note.verdict}: ${note.why}`);
    const scored = (cycle.observations ?? []).filter(row => typeof row.result?.correct === "boolean" && row.provenance !== "graded_work")
      .sort((a, b) => Date.parse(a.observedAt) - Date.parse(b.observedAt)).map(row => ({ row, node: observationNode(cycle, row) }));

    for (const node of (cycle.nodes ?? []).filter(row => row.role !== "mystery")) {
      const id = pieceOf(cycle, node);
      const entry = pieces.get(id.piece) ?? { ...id, subject, placements: 0, finished: 0, played: 0, lastPlayed: null, scored: 0, right: 0, own: { right: 0, total: 0 },
        excluded: { helped: 0, unknownHelp: 0, answerShown: 0, retries: 0 }, practice: 0, verdict: null };
      const rows = scored.filter(item => item.node?.nodeId === node.nodeId).map(item => item.row);
      entry.placements += 1;
      if (node.state === "completed") entry.finished += 1;
      if (rows.length) {
        entry.played += 1;
        const last = familyDay(rows.at(-1)!.observedAt);
        if (!entry.lastPlayed || last > entry.lastPlayed) entry.lastPlayed = last;
      }
      for (const row of rows) {
        entry.scored += 1;
        if (row.result.correct) entry.right += 1;
        const why = notCounted(row);
        if (why === "unknownHelp" && (row.confounds ?? []).includes("measurement_role:practice")) entry.practice += 1;
        if (why) entry.excluded[why] += 1;
        else { entry.own.total += 1; if (row.result.correct) entry.own.right += 1; }
      }
      if (id.kind === "built") entry.verdict = verdicts.get(node.nodeId) ?? entry.verdict;
      pieces.set(id.piece, entry);
    }

    // Story lines: each key whose first try alone was a miss, followed to her first try alone on a later family day.
    const own = scored.filter(item => !notCounted(item.row));
    const firstOwn = new Map<string, LearningObservation>();
    for (const { row } of own) if (!firstOwn.has(keyOf(row))) firstOwn.set(keyOf(row), row);
    const total = recovery.get(subject) ?? { subject, missed: 0, followedUp: 0, right: 0 };
    for (const [key, miss] of firstOwn) {
      if (miss.result.correct) continue;
      const missedOn = familyDay(miss.observedAt), missedAt = Date.parse(miss.observedAt);
      const later = own.find(item => keyOf(item.row) === key && familyDay(item.row.observedAt) > missedOn)?.row;
      const until = later ? Date.parse(later.observedAt) : Infinity;
      const touchedBy = [...new Set(scored.filter(item => item.node && keyOf(item.row) === key && Date.parse(item.row.observedAt) > missedAt && Date.parse(item.row.observedAt) < until)
        .map(item => pieceOf(cycle, item.node!).piece))];
      total.missed += 1;
      if (later) { total.followedUp += 1; if (later.result.correct) total.right += 1; }
      storyLines.push({ homeworkId: cycle.homeworkId, key, label: words.get(miss.itemId)?.label ?? miss.prompt?.trim() ?? miss.itemId, missedOn, touchedBy,
        followUp: later ? { day: familyDay(later.observedAt), right: later.result.correct === true } : null });
    }
    if (total.missed) recovery.set(subject, total);
  }
  const report = { childId: input.childId, generatedAt: (input.now ?? new Date()).toISOString(), pieces: [...pieces.values()],
    recovery: [...recovery.values()].sort((a, b) => a.subject.localeCompare(b.subject)), storyLines,
    tutor: tutorOf((input.events ?? []).filter(row => row.child_id === input.childId)) };
  return report;
}

export function renderContentInspection(report: ContentInspection): string {
  const line = (row: ContentPiece) => {
    const name = row.kind === "built" ? `${row.title} (${row.piece})` : row.piece;
    if (!row.played) return `- ${name}: ${row.placements} placed, ${row.finished ? `${row.finished} finished, no answers saved` : "never opened"}.${row.verdict ? ` Verdict: ${row.verdict}` : ""}`;
    const own = row.own.total ? `${row.own.right} of ${row.own.total} right` : "none";
    return `- ${name}: ${row.placements} placed, ${row.finished} finished, ${row.played} with saved answers, last played ${row.lastPlayed}. First tries alone: ${own}. Left out: helped ${row.excluded.helped}, help unknown ${row.excluded.unknownHelp - row.practice}, practice by design ${row.practice}, `
      + `answer shown ${row.excluded.answerShown}, retries ${row.excluded.retries}.${row.verdict ? ` Verdict: ${row.verdict}` : ""}`;
  };
  const group = (kind: ContentPiece["kind"]) => report.pieces.filter(row => row.kind === kind).sort((a, b) => b.placements - a.placements || a.piece.localeCompare(b.piece)).map(line);
  const followed = report.recovery.filter(row => row.followedUp);
  return [
    `# Content inspection: ${report.childId} (${familyDay(report.generatedAt)})`, "",
    "Only first tries done alone count. Help, unknown help, an answer shown and retries are left out and counted beside.",
    "A practice game's answers are practice by design and never count as on her own: judge it by her later tries alone, below.", "",
    "## Standing formats", ...group("format"), "", "## Library games", ...group("library"), "", "## Built games", ...group("built"), "",
    "## Missed on her own, then tried alone on a later day",
    ...(followed.length ? report.recovery.map(row => `- ${row.subject}: ${row.right} of ${row.followedUp} right. ${row.followedUp} of ${row.missed} missed items got a later try alone.`)
      : ["No missed word or problem has a later try alone yet."]), "",
    "## Tutor checks (written by code; the neutral test)",
    ...report.tutor.picks.map(row => `- ${row.day}: the tutor taught ${row.taught}, left untaught ${row.control}.`),
    ...(report.tutor.checks.length ? report.tutor.checks.map(row => `- ${row.skill} ${row.checkpoint} (${row.kind}) ${row.day}: ${row.right} of ${row.total}${row.outcome ? `, ${row.outcome}` : ""}.`)
      : ["No tutor checks in her chart yet."]),
    ...report.tutor.practice.map(row => `- ${row.skill} practice sets: ${row.right} of ${row.total} right (practice, never a check).`), "",
    "## Story lines",
    ...report.storyLines.map(row => `- ${row.label} (${row.homeworkId}): missed ${row.missedOn}; then ${row.touchedBy.join(", ") || "nothing recorded"}; `
      + (row.followUp ? `${row.followUp.right ? "right" : "missed"} alone ${row.followUp.day}.` : "no later try alone.")),
  ].join("\n");
}
