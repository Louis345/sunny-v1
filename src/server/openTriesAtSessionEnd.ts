/**
 * A math game still open when her session ends sends no "closed", so its tries would stay in memory and be lost
 * (BUGS.md 2026-12-21). When she ends the session they are saved at once. When only the connection dropped, the page
 * reconnects within seconds with the game still open and its completion resends every try, so saving early would count
 * them twice: they wait, and are saved only if she does not come back. A server shutting down saves every open game first.
 */
import { shouldPersistSessionData } from "../utils/runtimeMode";
import { saveMathTriesLeftOpen } from "./game-event-handler";
import { childrenWithOpenGames, openTryCounts } from "./itemAttemptFacts";
import { getActiveVoiceSessionIdForChild } from "./voice-session-registry";

const RETURN_WAIT_MS = 2 * 60_000;
const waiting = new Map<string, ReturnType<typeof setTimeout>>();

export function saveOpenTriesNow(childId: string, sessionId: string): void {
  const held = waiting.get(childId);
  if (held) { clearTimeout(held); waiting.delete(childId); }
  if (!shouldPersistSessionData()) return;
  for (const nodeId of openTryCounts(childId).keys()) saveMathTriesLeftOpen(childId, nodeId, sessionId);
}

export function saveOpenTriesUnlessSheReturns(childId: string, sessionId: string, waitMs = RETURN_WAIT_MS): void {
  if (!shouldPersistSessionData() || !openTryCounts(childId).size) return;
  clearTimeout(waiting.get(childId));
  const timer = setTimeout(() => {
    waiting.delete(childId);
    // Back in a session: the open game's own completion, close or this session's end saves them.
    if (getActiveVoiceSessionIdForChild(childId)) { console.log(` 🎮 [open-tries] [kept-open] child=${childId} reason=she_came_back`); return; }
    saveOpenTriesNow(childId, sessionId);
  }, waitMs);
  timer.unref?.();
  waiting.set(childId, timer);
  console.log(` 🎮 [open-tries] [waiting] child=${childId} session=${sessionId} wait_ms=${waitMs}`);
}

/** The server is stopping: every open game's tries are saved, whether its session is live, closing or waiting. */
export function saveAllOpenTries(sessionId: string): void {
  for (const childId of childrenWithOpenGames()) saveOpenTriesNow(childId, sessionId);
}
