/**
 * The one rule for entering her pet farm (contract 55; owner, 2026-12-28): it is closed while a lit tutor door has work
 * she can do now, and opens by itself when none has. Her screen, the farm's own routes and what her companions know all
 * read it here. It never traps her: doors that cannot be read, or that are dark on her screen, do not close it, and a
 * child already inside stays until she leaves.
 */
let litDoors: (childId: string) => string[] = () => [];
/** The tutor doors say here which of them are lit with work to do (src/bonus is removable, so it calls in; nothing here imports it). */
export function tutorDoorsLitBy(read: (childId: string) => string[]): void { litDoors = read; }

/** Doors dark on her screen though they still hold work: a door rests after one check or lesson a session, or she has no hallway to reach it from. */
const dark = new Map<string, readonly string[]>();
const inside = new Set<string>();
const last = new Map<string, { at: number; closedBy: string[] }>();
/** Her screen asks again whenever a door changes, so a companion's turn may use that answer and not read her whole record again. */
const ANSWER_GOOD_MS = 60_000;

/** The lit tutor doors that keep her farm closed now; none = open. */
export function farmClosedBy(childId: string, darkOnScreen?: readonly string[]): string[] {
  if (darkOnScreen) dark.set(childId, darkOnScreen);
  let closedBy: string[] = [];
  try {
    closedBy = litDoors(childId).filter((door) => !dark.get(childId)?.includes(door));
    console.log(` 🎮 [pet-farm] [gate] [${closedBy.length ? "closed" : "open"}] child=${childId} lit=${closedBy.join(",") || "none"} dark-on-screen=${dark.get(childId)?.join(",") || "none"}`);
  } catch (error) {
    console.error(` 🎮 [pet-farm] [gate] [unreadable, open] child=${childId}`, error);
  }
  last.set(childId, { at: Date.now(), closedBy });
  return closedBy;
}

export const enterFarm = (childId: string): void => { inside.add(childId); };
export const leaveFarm = (childId: string): void => { inside.delete(childId); };
export const insideFarm = (childId: string): boolean => inside.has(childId);
/** A new session: nobody is inside, and no door has rested yet. */
export function farmGateNewSession(childId: string): void { leaveFarm(childId); dark.delete(childId); }

/** The live fact for every companion, so she can say why the farm is grey when she is asked. */
export function farmGateFact(childId: string): { closed: boolean; line: string } {
  const known = last.get(childId), fresh = known && Math.abs(Date.now() - known.at) < ANSWER_GOOD_MS;
  const closedBy = insideFarm(childId) ? [] : fresh ? known.closedBy : farmClosedBy(childId);
  return closedBy.length
    ? { closed: true, line: `Her pet farm is closed to her right now, and its picture is grey: her tutor doors come before it. Still lit: ${closedBy.map((door) => `her ${door} tutor door`).join(" and ")}. It opens by itself when no tutor door is lit. This is here for when she asks; her screen already shows it.` }
    : { closed: false, line: "Her pet farm is open to her now. It closes while a tutor door is lit with work she can do." };
}

/** Tests start with no doors and nobody inside. */
export function resetFarmGate(): void { litDoors = () => []; dark.clear(); inside.clear(); last.clear(); }
