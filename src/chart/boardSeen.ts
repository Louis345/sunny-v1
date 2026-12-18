import type { LearningCycleRecordV2 } from "../engine/learningCycleRepository";
import { withLedgerChart } from "./ledgerWrite";
import { recordFact } from "./spelling/record";
import { factId, type Payloads } from "./spelling/schemas";

/**
 * SPEED-01 (owner, 2026-12-16): the first time her kiosk reads her newest board as ready to play, one `board.seen` row
 * in her chart, so the wait between boards is measured to her screen, not only to publication. Called from the status
 * read the kiosk's waiting screen already makes. It measures and decides nothing; it never throws into that read.
 */
export function recordBoardSeen(cycle: LearningCycleRecordV2, phase: string, at: Date = new Date()): void {
  try {
    const board = cycle.boards?.at(-1);
    if (phase !== "successor_published" || !board?.publishedAt) return;
    const payload: Payloads["board.seen"] = { homeworkId: cycle.homeworkId, boardId: board.boardId, subject: cycle.domain, publishedAt: board.publishedAt };
    const written = withLedgerChart(cycle.childId, "board-seen", db => {
      if (db.sql.prepare("SELECT 1 FROM events WHERE event_id=?").get(factId("board.seen", payload))) return false;
      recordFact(db, "board.seen", payload, { occurred_at: at.toISOString() });
      return true;
    });
    if (written) console.log(` 🎮 [board] [seen] [recorded] child=${cycle.childId} board=${board.boardId} seconds_after_publish=${Math.round((at.getTime() - Date.parse(board.publishedAt)) / 1000)}`);
  } catch (error) {
    console.error(` 🎮 [board] [seen] [failed] child=${cycle.childId} reason=${error instanceof Error ? error.message : String(error)}`);
  }
}
