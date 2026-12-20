import { createContext } from "react";
import type { AdventureBoardJson } from "../../../src/shared/adventureBoardJson";

/** Set only while a board is being reached through a subject door; the board then plays its entrance once. */
export type BoardArrival = { onStop: (index: number) => void; onDone: () => void };
export const BoardArrivalContext = createContext<BoardArrival | null>(null);

/** The whole entrance: the path is drawn from the start, stops pop as it reaches them, then her next stop once more. */
export const ENTRANCE_MS = 1600;
/** Her next stop's own, bigger beat, when the whole path is there. */
export const NEXT_BEAT_MS = 1120;
const LAST_STOP_MS = 960, STOP_GAP_MS = 170;

/** When the path reaches each visible stop (ms), along it from the start. */
export function entrancePlan(board: Pick<AdventureBoardJson, "edges">, nodeIds: readonly string[]): Map<string, number> {
  const depth = new Map(nodeIds.map((id) => [id, board.edges.some((edge) => edge.to === id) ? Infinity : 0]));
  // One pass per stop is enough to reach the end of any path (bounded: Law 2).
  for (let pass = 0; pass < nodeIds.length; pass++) {
    for (const { from, to } of board.edges) {
      const reached = (depth.get(from) ?? Infinity) + 1;
      if (depth.has(to) && reached < depth.get(to)!) depth.set(to, reached);
    }
  }
  const order = [...nodeIds].sort((a, b) => (depth.get(a)! === depth.get(b)! ? 0 : depth.get(a)! - depth.get(b)!));
  const gap = Math.min(STOP_GAP_MS, LAST_STOP_MS / Math.max(1, order.length - 1));
  return new Map(order.map((id, index) => [id, Math.round(index * gap)]));
}
