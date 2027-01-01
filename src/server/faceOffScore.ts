import { FIRST_STAGE, readFaceOffs } from "../chart/companionAssignment";
import { readCompanionInteractionEvents } from "./companionInteractionMemory";
import { FACE_OFF_SOURCE, faceOffSession } from "./faceOffMemory";

/**
 * The battle's scorecard (owner, 2027-01-01). First principle: she is the judge, so a battle works when she stays, when
 * her star is a real choice, when she talks, and when it is not the same show again. Code counts each from her record
 * and decides what happens to a stage, so the AI that makes stages never marks its own work. It says nothing about
 * learning: no battle is evidence that she learned a word.
 */
export type FaceOffScore = { offerId: string; at: string; stage: string; finished: number; close: number; talked: number; fresh: number; score: number };
/** Stars the loser needs for a battle that could have gone either way, and how often she speaks in a talkative one. */
const CLOSE_STARS = 4, TALKATIVE = 5, PHRASE = 4;
/** Rounds where the companions choose their own words. Two right answers to her question are not a repeat. */
const OWN_WORDS = new Set(["opening", "why", "teach"]);

const phrases = (text: string) => {
  const words = text.toLowerCase().match(/\p{L}[\p{L}']+/gu) ?? []; // single letters are a word being spelled
  return words.slice(0, Math.max(0, words.length - PHRASE + 1)).map((_, i) => words.slice(i, i + PHRASE).join(" "));
};
export const sharedPhrase = (a: string, b: string): boolean => { const said = new Set(phrases(a)); return phrases(b).some((phrase) => said.has(phrase)); };
const percent = (part: number, whole: number) => Math.round(100 * Math.min(1, part / whole));

/** Every battle she started, oldest first. One she left before the end scores nothing. */
export function faceOffScores(childId: string, opts: { rootDir?: string } = {}): FaceOffScore[] {
  const turns = readCompanionInteractionEvents(childId, null, opts).filter((turn) => turn.callSource === FACE_OFF_SOURCE);
  const held = new Map(readFaceOffs(childId).map((row) => [faceOffSession(row.offerId), row]));
  const saidBefore: string[] = [], scores: FaceOffScore[] = [];
  for (const session of new Set([...turns.flatMap((turn) => turn.sessionId ?? []), ...held.keys()])) {
    const row = held.get(session), mine = turns.filter((turn) => turn.sessionId === session);
    const own = mine.filter((turn) => OWN_WORDS.has(turn.activityContext?.eventType ?? ""));
    let repeated = 0;
    for (const turn of own) { if (saidBefore.some((line) => sharedPhrase(line, turn.companionText))) repeated += 1; saidBefore.push(turn.companionText); }
    const base = { offerId: session.slice(faceOffSession("").length), at: row?.at ?? mine[0].createdAt, stage: row?.stage ?? FIRST_STAGE };
    if (row && !row.rounds) continue; // held before rounds were kept: what she said is unknown, not nothing
    if (!row) { scores.push({ ...base, finished: 0, close: 0, talked: 0, fresh: 0, score: 0 }); continue; }
    const asked = row.rounds!.flatMap((round) => round.question ?? []), told = new Set(mine.map((turn) => turn.questionText).filter((words) => words && !asked.includes(words)));
    const close = percent(Math.min(row.starsCurrent, row.starsChallenger), CLOSE_STARS), talked = percent(asked.length + told.size, TALKATIVE), fresh = own.length ? 100 - percent(repeated, own.length) : 100;
    scores.push({ ...base, finished: 100, close, talked, fresh, score: Math.round((100 + close + talked + fresh) / 4) });
  }
  return scores.sort((a, b) => a.at.localeCompare(b.at));
}

/** Battles before a stage is judged, and how far behind the others it must be: a few points are chance. */
const ENOUGH = 2, CLEARLY_WORSE = 10;
const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
export type StageVerdict = { stage: string; battles: number; score: number; verdict: "too early" | "keep" | "retire" };
/** Keep or retire: a fixed rule. A stage is retired only when it did clearly worse than the others that were judged. */
export function stageVerdicts(scores: ReadonlyArray<Pick<FaceOffScore, "stage" | "score">>): StageVerdict[] {
  const rows = [...new Set(scores.map((row) => row.stage))].map((stage) => { const own = scores.filter((row) => row.stage === stage).map((row) => row.score); return { stage, battles: own.length, score: Math.round(mean(own)) }; });
  return rows.map((row) => {
    const others = rows.filter((other) => other !== row && other.battles >= ENOUGH).map((other) => other.score);
    return { ...row, verdict: row.battles < ENOUGH ? "too early" as const : others.length && row.score < mean(others) - CLEARLY_WORSE ? "retire" as const : "keep" as const };
  });
}
