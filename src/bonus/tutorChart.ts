import { withLedgerChart } from "../chart/ledgerWrite";
import { factId, type Payloads } from "../chart/spelling/schemas";
import { recordFact } from "../chart/spelling/record";

/**
 * The tutor's record in her append-only chart (INSPECT-01 step 2; owner 2026-12-02: "everything gets in the database").
 * The tutor keeps its own files, which the bonus needs to stay removable; code mirrors the learning facts from each
 * saved tutor event so her chart, its nightly backup and every report can see them: which skill it picked and which it
 * left untaught, each code-written check, and each practice answer. Facts only; nothing here decides anything.
 */
type TutorFact =
  | { type: "tutor.skills_picked"; payload: Payloads["tutor.skills_picked"] }
  | { type: "tutor.check_taken"; payload: Payloads["tutor.check_taken"] }
  | { type: "tutor.practice_answer"; payload: Payloads["tutor.practice_answer"] };
type TutorEvent = Record<string, unknown>;

const str = (value: unknown) => typeof value === "string" && value.trim() ? value.trim() : null;
/** TUTOR-05: questions read to her, only when the event carries the count. */
const readAloudOf = (event: Record<string, unknown>): { readAloud?: number } => { const n = count(event.readAloud); return n === null ? {} : { readAloud: n }; };
const count = (value: unknown) => typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : null;
/** The run is in the check's own name ("retain30@r2"); a plain name is the first run's. */
const runOfCheck = (checkpoint: string) => checkpoint.split("@")[1]?.split(".")[0] ?? "r1";

/** The chart rows one saved tutor event becomes. Events that are not learning facts (doors, prizes, builds) make none. */
export function tutorFacts(event: TutorEvent): TutorFact[] {
  const skill = str(event.skill), checkpoint = str(event.checkpoint), right = count(event.right), total = count(event.total);
  switch (event.type) {
    case "skills_picked": {
      // TUTOR-05: a pick after the comparison was retired has no control (null in her chart).
      const taught = str(event.taught), control = str(event.control) ?? null;
      return taught ? [{ type: "tutor.skills_picked", payload: { runId: str(event.runId) ?? "r1", taught, control, why: str(event.why) } }] : [];
    }
    case "check_taken":
    case "mastery_test_graded": {
      if (!skill || !checkpoint || right === null || total === null) return [];
      const mastery = event.type === "mastery_test_graded", retention = str(event.retention);
      return [{ type: "tutor.check_taken", payload: { skill, checkpoint, runId: str(event.runId) ?? runOfCheck(checkpoint), kind: mastery ? "mastery" : retention ? "retention" : "blind",
        right, total, nearRight: count(event.nearRight), farRight: count(event.farRight), outcome: mastery ? str(event.outcome) : retention,
        ...readAloudOf(event) } }];
    }
    case "practice_set_answer": {
      const setId = str(event.setId), itemId = str(event.itemId);
      if (!skill || !setId || !itemId || typeof event.correct !== "boolean") return [];
      return [{ type: "tutor.practice_answer", payload: { runId: str(event.runId) ?? "r1", setId, itemId, skill, reviewId: event.review === true ? str(event.reviewId) ?? "review" : null, transfer: str(event.transfer),
        prompt: str(event.prompt), response: str(event.response), correct: event.correct } }];
    }
    default: return [];
  }
}

/** Writes the rows of these events that her chart does not hold yet, each dated when it happened. Returns how many were written. */
function writeTutorFacts(childId: string, events: TutorEvent[]): number | undefined {
  const facts = events.flatMap(event => tutorFacts(event).map(fact => ({ fact, at: str(event.at) })));
  if (!facts.length) return 0;
  return withLedgerChart(childId, "tutor-record", db => {
    const seen = new Set<string>();
    const missing = facts.filter(({ fact }) => { const id = factId(fact.type, fact.payload); if (seen.has(id)) return false; seen.add(id); return !db.sql.prepare("SELECT 1 FROM events WHERE event_id=?").get(id); });
    if (missing.length) db.sql.transaction(() => { for (const { fact, at } of missing) recordFact(db, fact.type, fact.payload as never, at ? { occurred_at: at } : {}); }).immediate();
    return missing.length;
  });
}

/** The one hook (bonusStore.appendBonusEvent). Never throws and never blocks the tutor: a failure logs ` 🎮 [session-ledger] [write] [failed]`. */
export function mirrorTutorEvent(childId: string, event: TutorEvent): void {
  const written = writeTutorFacts(childId, [event]);
  if (written) console.log(` 🎮 [tutor-record] [mirrored] [ok] child=${childId} type=${String(event.type)} rows=${written}`);
}

/** Her earlier tutor history into her chart, once: rows already there are not written again. */
export function backfillTutorChart(childId: string, events: TutorEvent[]): number {
  const written = writeTutorFacts(childId, events) ?? 0;
  console.log(` 🎮 [tutor-record] [backfill] [ok] child=${childId} events=${events.length} rows=${written}`);
  return written;
}
