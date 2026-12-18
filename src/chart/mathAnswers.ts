import type { ChartDatabase } from "./db";
import type { ChartEvent } from "./eventTypes";
import { withLedgerChart } from "./ledgerWrite";
import { factId, type Payloads } from "./spelling/schemas";
import { recordFact } from "./spelling/record";
import { observationNode } from "../engine/observationNode";
import type { LearningCycleRecordV2, LearningObservation } from "../engine/learningCycleRepository";

/**
 * Contract 71: every saved math answer is also a row in her append-only chart (`math.answer_observed`), so a value report
 * stands on the record and not on an editable cycle file. One row per state of an answer: mirroring it again writes
 * nothing; a later change (help heard in the room, a re-score) appends the answer as it then stood.
 */
export type MathAnswer = Payloads["math.answer_observed"];
type Cycle = Pick<LearningCycleRecordV2, "childId" | "homeworkId" | "nodes">;

const clean = (value: unknown) => typeof value === "string" ? value.trim().slice(0, 4096) : "";
const list = (values: unknown) => Array.isArray(values) ? values.map(clean).filter(Boolean) : [];
const instant = (value: string) => { const ms = Date.parse(value); return Number.isFinite(ms) ? new Date(ms).toISOString() : null; };

export function mathAnswerPayload(cycle: Cycle, observation: LearningObservation): MathAnswer {
  const confounds = list(observation.confounds);
  const role = confounds.find(value => value.startsWith("measurement_role:"))?.slice("measurement_role:".length).trim();
  const status = observation.assistance?.status;
  return {
    homeworkId: clean(cycle.homeworkId), observationId: clean(observation.observationId), itemId: clean(observation.itemId) || "unknown",
    nodeId: observationNode(cycle, observation)?.nodeId ?? null, sourceId: clean(observation.sourceId) || "unknown",
    prompt: typeof observation.prompt === "string" ? observation.prompt.slice(0, 4096) : null,
    childResponse: typeof observation.childResponse === "string" ? observation.childResponse.slice(0, 4096) : null,
    correct: typeof observation.result?.correct === "boolean" ? observation.result.correct : null,
    score: typeof observation.result?.score === "number" && Number.isFinite(observation.result.score) ? observation.result.score : null,
    assistance: { status: status === "unassisted" || status === "assisted" ? status : "unknown", scaffolds: list(observation.assistance?.scaffolds).slice(0, 100) },
    exposure: clean(observation.exposure) || "unknown", provenance: clean(observation.provenance) || "unknown",
    measurementRole: role || null, observedAt: clean(observation.observedAt) || "unknown", confounds: confounds.slice(0, 500),
    // TIMING-01: only when the answer has a time, so an untimed answer's row stays exactly as before.
    ...(observation.responseTime ? { responseTime: { ...observation.responseTime } } : {}),
  };
}

/** Rows not yet in her chart; written in one transaction. Returns how many were missing. */
export function writeMathAnswers(db: ChartDatabase, cycle: Cycle, observations: LearningObservation[], dryRun = false): number {
  const missing = observations.filter(row => row.observationId?.trim()).map(row => mathAnswerPayload(cycle, row))
    .filter(payload => !db.sql.prepare("SELECT 1 FROM events WHERE event_id=?").get(factId("math.answer_observed", payload)));
  if (!dryRun && missing.length) db.sql.transaction(() => {
    for (const payload of missing) recordFact(db, "math.answer_observed", payload, { occurred_at: instant(payload.observedAt) ?? new Date().toISOString() });
  }).immediate();
  return missing.length;
}

/** The one hook (learningCycleRepository, after a math cycle is saved): mirror the answers this save added or changed.
 * Never throws and never blocks the save: a failure logs ` 🎮 [session-ledger] [write] [failed]`. */
export function mirrorMathAnswers(before: Pick<LearningCycleRecordV2, "observations">, after: LearningCycleRecordV2): void {
  if (after.domain !== "math") return;
  try {
    const was = new Map(before.observations.map(row => [row.observationId, JSON.stringify(row)]));
    const changed = after.observations.filter(row => was.get(row.observationId) !== JSON.stringify(row));
    if (!changed.length) return;
    const written = withLedgerChart(after.childId, "math-answers", db => writeMathAnswers(db, after, changed));
    if (written !== undefined) console.log(` 🎮 [math-answers] [mirrored] [ok] child=${after.childId} homework=${after.homeworkId} rows=${written}`);
  } catch (error) {
    console.error(` 🎮 [session-ledger] [write] [failed] child=${after.childId} what=math-answers reason=${error instanceof Error ? error.message : String(error)}`);
  }
}

/** The latest row per answer, oldest answer first. */
export function latestMathAnswers(events: ChartEvent[]): MathAnswer[] {
  const latest = new Map<string, MathAnswer>();
  for (const event of [...events].sort((a, b) => a.sequence - b.sequence)) {
    if (event.type !== "math.answer_observed") continue;
    const answer = event.payload as MathAnswer;
    latest.set(`${answer.homeworkId}|${answer.observationId}`, answer);
  }
  return [...latest.values()].sort((a, b) => Date.parse(a.observedAt) - Date.parse(b.observedAt));
}
