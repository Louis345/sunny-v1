import { useCallback, useEffect, useState } from "react";
import type { ChildExperiencePacket } from "../../../src/profiles/childExperiencePacket";
import { isBoardFinishedPacket } from "../utils/adventureBoardLaunch";

/**
 * The board she just finished, held until she opens the next one: it can publish while she is still in a game.
 * Held per homework: finishing math never puts her spelling door on a waiting screen (kiosk, 2026-12-21).
 */
export function useFinishedBoard(packet: ChildExperiencePacket | null): { finishedBoardId: string | null; clearFinishedBoard: () => void } {
  const [finished, setFinished] = useState<Readonly<Record<string, string>>>({});
  const homeworkId = packet?.activeSessionPlan?.activeHomeworkId ?? "";
  const boardId = packet?.activeSessionPlan?.adventureBoard?.boardId ?? null;
  const justFinished = isBoardFinishedPacket(packet);
  useEffect(() => {
    if (justFinished && boardId) setFinished(prev => prev[homeworkId] ? prev : { ...prev, [homeworkId]: boardId });
  }, [justFinished, boardId, homeworkId]);
  const clearFinishedBoard = useCallback(() => setFinished(({ [homeworkId]: _opened, ...rest }) => rest), [homeworkId]);
  return { finishedBoardId: finished[homeworkId] ?? null, clearFinishedBoard };
}

/**
 * While a finished board's screen is up, something must be watching for the next one. The next board may already be
 * built when she comes back through the door, so "nothing is being built" is no reason to stop: only the server's
 * published status turns the screen into "Let's go!".
 */
export function watchForNextBoard(generationPending: boolean, finishedBoardId: string | null): boolean {
  return generationPending || finishedBoardId !== null;
}
