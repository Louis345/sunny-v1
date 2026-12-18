import "dotenv/config";
import { openChart } from "../chart/db";
import { recordFact } from "../chart/spelling/record";
import type { Payloads } from "../chart/spelling/schemas";
import { familyDay } from "../utils/familyCalendar";

/**
 * FREE-01 (owner 2026-12-15): did a Quest or Boss feel like a big deal? One dated yes / no / can't tell per stop from the
 * owner, and separately from the child when she is asked, written to her private chart. Recorded for the trial review
 * only; nothing in Sunny reads it to decide anything.
 *
 *   npm run sunny:rate:encounter -- --child <id> --homework <id> --node <nodeId> --role quest|boss --rating yes|no|cant_tell [--by owner|child] [--on YYYY-MM-DD] [--note "..."]
 */
export type EncounterRating = Payloads["encounter.rated"] & { childId: string };

export function recordEncounterRating(input: EncounterRating): Payloads["encounter.rated"] {
  const { childId, ...payload } = input;
  const db = openChart(childId.trim().toLowerCase());
  try {
    recordFact(db, "encounter.rated", payload, { actor: payload.ratedBy === "child" ? "child" : "parent", occurred_at: `${payload.ratedOn}T12:00:00.000Z` });
    console.log(` 🎮 [encounter-rating] [recorded] [ok] child=${childId} node=${payload.nodeId} role=${payload.role} by=${payload.ratedBy} rating=${payload.rating}`);
    return payload;
  } finally {
    db.close();
  }
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  const arg = (name: string) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1]?.trim() : undefined; };
  try {
    const childId = arg("child"), homeworkId = arg("homework"), nodeId = arg("node"), role = arg("role"), rating = arg("rating");
    if (!childId || !homeworkId || !nodeId || !role || !rating) throw new Error("usage: --child <id> --homework <id> --node <nodeId> --role quest|boss --rating yes|no|cant_tell [--by owner|child] [--on YYYY-MM-DD] [--note \"...\"]");
    recordEncounterRating({ childId, homeworkId, nodeId, role: role as EncounterRating["role"], rating: rating as EncounterRating["rating"],
      ratedBy: (arg("by") ?? "owner") as EncounterRating["ratedBy"], ratedOn: arg("on") ?? familyDay(new Date()), note: arg("note") ?? null });
  } catch (error) {
    console.error(` 🎮 [encounter-rating] [recorded] [failed] reason=${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
