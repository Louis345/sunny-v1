import type Anthropic from "@anthropic-ai/sdk";
import { askTutor, type TutorDesk } from "../engine/tutorMind";
import type { BlindCheckSkill } from "./blindCheck";
import { bonusSkills, prizeLocked, runCheckpoint, runId, type BonusState } from "./bonusPhase";
import type { tutorFolder } from "./bonusTutor";
import { lessonOwed, localDay, mathStars, METER_BARS } from "./practiceLoop";

/**
 * Contract 94 (owner, 2026-12-28): once a skill is shown, her tutor writes her next rounds: harder thinking, any idea,
 * ahead of her grade when she is ready. The tutor decides what; code decides when, works out every answer and marks it.
 * Her stars, her prize and her challenge do not change. Whatever goes wrong, she gets her ordinary round.
 */
export const HARDER_QUESTIONS = 8;
/** More are written than she gets, so an unclear one can be dropped. */
const WRITTEN = 10;
/** Law 2: rounds made for one child in a day. A starting choice. */
export const ROUNDS_A_DAY = 3;
const SHOWN = 0.9;
const MAX_ANSWER = 999_999; // six digits: what her answer box holds
const STALL_MS = 300_000;
/** What fits on her screen above the number keys. */
const MAX_PROMPT = 280;

export type HarderQuestion = { prompt: string; answer: number };
export type HarderRound = { id: string; runId: string; madeAt: string; idea: string; why: string; aheadOfGrade: boolean; /** The tutor's bet: how many she gets right. */ expectedRight: number; costUsd: number; questions: HarderQuestion[]; /** The set that used it; absent = it waits for her. */ setId?: string };

/** She has shown the skill of this run: her first check, or two ordinary rounds in a row, at nine of ten. Once she has gone on, she has gone on. */
export function skillShown(state: BonusState): boolean {
  const skills = bonusSkills(state);
  // After a challenge that was not yet a pass, a lesson on the skill comes first (her last star waits for it).
  if (!skills || lessonOwed(state)) return false;
  const first = state.checks.find((row) => row.skill === skills.taught && row.checkpoint === runCheckpoint("day0", runId(state)));
  if (first && first.total > 0 && first.right >= SHOWN * first.total) return true;
  const sets = (state.practice?.sets ?? []).filter((row) => row.skill === skills.taught && !row.reviewOnly);
  if (sets.some((row) => row.harder)) return true;
  return sets.length >= 2 && sets.slice(-2).every((row) => row.total > 0 && row.right >= SHOWN * row.total);
}

/** The round that waits for her. */
export const waitingRound = (state: BonusState): HarderRound | undefined => state.harder?.find((row) => !row.setId && row.runId === runId(state));

export function harderDue(state: BonusState, now: Date): boolean {
  if (state.focus || prizeLocked(state) || !skillShown(state) || waitingRound(state) || mathStars(state, now).filled >= METER_BARS) return false;
  return (state.harder ?? []).filter((row) => localDay(new Date(row.madeAt)) === localDay(now)).length < ROUNDS_A_DAY;
}

/** The whole-number answer of a written-out sum, or null: only numbers, + - * / and brackets, at least one step, exact. */
export function workedOut(working: string): number | null {
  const text = working.replace(/[×x]/g, "*").replace(/÷/g, "/").replace(/[−–]/g, "-").replace(/\s+/g, "");
  if (text.length > 200 || !/^[\d+\-*/().]+$/.test(text) || !/\d\)*[+\-*/]\(*\d/.test(text)) return null;
  const parts = text.match(/\d+(?:\.\d+)?|[+\-*/().]/g)!;
  let at = 0;
  // Each step takes one part, so the depth is bounded by the 200 characters (Law 2).
  const one = (): number => {
    if (parts[at] === "(") { at++; const inside = sum(); if (parts[at++] !== ")") return NaN; return inside; }
    return /^\d/.test(parts[at] ?? "") ? Number(parts[at++]) : NaN;
  };
  const product = (): number => { let value = one(); while (parts[at] === "*" || parts[at] === "/") { const by = parts[at++], next = one(); value = by === "*" ? value * next : value / next; } return value; };
  const sum = (): number => { let value = product(); while (parts[at] === "+" || parts[at] === "-") { const by = parts[at++], next = product(); value = by === "+" ? value + next : value - next; } return value; };
  const value = sum(), whole = Math.round(value);
  return at === parts.length && Number.isFinite(value) && Math.abs(value - whole) < 1e-9 && whole >= 0 && whole <= MAX_ANSWER ? whole : null;
}

const flat = (text: string) => text.toLowerCase().replace(/\s+/g, " ").trim();
/** What holds up: code's answer and the reader who never saw it agree, and she has not met the question. */
export function keptQuestions(questions: readonly { prompt: string; working: string }[], blind: readonly (number | null)[], met: ReadonlySet<string>): { kept: HarderQuestion[]; dropped: string[] } {
  const seen = new Set([...met].map(flat)), kept: HarderQuestion[] = [], dropped: string[] = [];
  questions.forEach((row, i) => {
    const prompt = row.prompt.replace(/\s+/g, " ").trim(), answer = workedOut(row.working);
    const why = !prompt || prompt.length > MAX_PROMPT ? "it is empty or too long for her screen" : seen.has(flat(prompt)) ? "she has met it" : answer === null ? `its working "${row.working.slice(0, 80)}" does not come to a whole number from 0 to ${MAX_ANSWER}`
      : blind[i] === null || blind[i] === undefined ? "a reader could not find one clear answer" : blind[i] !== answer ? `a reader got ${blind[i]}, its working comes to ${answer}` : null;
    if (prompt) seen.add(flat(prompt));
    if (why) dropped.push(`"${prompt.slice(0, 120)}": ${why}`); else kept.push({ prompt, answer: answer! });
  });
  return { kept, dropped };
}

/** One earlier harder round as she played it. */
export type PlayedRound = { on: string; idea: string; aheadOfGrade: boolean; expectedRight: number; right: number; total: number; answers: { question: string; herAnswer: string; correct: boolean }[] };
export function playedRounds(state: BonusState, events: ReadonlyArray<Record<string, unknown>>): PlayedRound[] {
  return (state.harder ?? []).filter((row) => row.setId).slice(-6).map((row) => {
    const answers = events.filter((e) => e.type === "practice_set_answer" && e.setId === row.setId && e.review !== true).map((e) => ({ question: String(e.prompt), herAnswer: String(e.response ?? ""), correct: e.correct === true }));
    return { on: localDay(new Date(row.madeAt)), idea: row.idea, aheadOfGrade: row.aheadOfGrade, expectedRight: row.expectedRight, right: answers.filter((a) => a.correct).length, total: answers.length, answers };
  });
}

export type HarderAsk = { skill: BlindCheckSkill; label: string; folder: ReturnType<typeof tutorFolder>; rounds: PlayedRound[]; desk?: TutorDesk; repairNotes?: string[] };
type Usage = { inputTokens: number; outputTokens: number };
export type HarderDelivery = { idea: string; why: string; aheadOfGrade: boolean; expectedRight: number; questions: { prompt: string; working: string }[]; usage: Usage };

export const HARDER_PROMPT = [
  "You are a tutor. This is your student.",
  "She has shown you, alone, that she can do this: {skill}. That skill is looked after: its reviews and its test come back by themselves on later days. The same skill with bigger numbers or more steps would still be more of the same.",
  "Goal: she meets something that makes her stop and think in a way she has not had to yet, and finds out that she can.",
  "Look at the whole child: what she is strong at, what she likes, what her class has not reached. You decide which part of mathematics or reasoning she goes to next, how it builds from one question to the next, and whether it goes ahead of her grade. Something she is good at is as fair a place to start as something she misses.",
].join("\n");
const HARDER_FACTS = [
  "Facts about where it runs (not teaching advice):",
  `- You write ${WRITTEN} questions; she gets ${HARDER_QUESTIONS} of them, in your order, one at a time, alone on a screen. Text only, at most ${MAX_PROMPT} characters, no picture, and nobody explains. After each she sees only whether it was right.`,
  `- She answers on number keys: one whole number from 0 to ${MAX_ANSWER}, no units, signs, fractions or decimals. Say in the question what to count or in which unit.`,
  "- working is the sum that gives the answer, in numbers, + - * / and brackets. Code works it out and marks her by it. Another reader solves each question without your working; one without a single clear answer, or where the two differ, is dropped.",
  "- Seven right answers fill a star. Right answers from a round that did not fill one stay for the next.",
  "- After a round with under half right you are asked for a lesson on its idea first. Otherwise you write her next round, with what she did in this one (harderRoundsSoFar).",
  "- Her challenge for the prize stays a test of the skill above. A question she has met, on a paper or here, is dropped.",
].join("\n");

/** What the tutor is asked. */
export const harderQuestion = (ask: HarderAsk): string => [HARDER_PROMPT.replace("{skill}", ask.label), "", HARDER_FACTS, "", "Her record (JSON):", JSON.stringify(ask.folder), "", "harderRoundsSoFar (JSON):", JSON.stringify(ask.rounds),
    ...(ask.repairNotes?.length ? ["", `Too few of your last questions could be used: ${ask.repairNotes.join("; ")}`] : []), "", "Answer with the deliver_round tool."].join("\n");

export async function writeHarderRound(client: Anthropic, model: string, ask: HarderAsk): Promise<HarderDelivery> {
  const tool: Anthropic.Messages.Tool = { name: "deliver_round", description: "Deliver her next round.", input_schema: { type: "object", additionalProperties: false, required: ["idea", "why", "aheadOfGrade", "expectedRight", "questions"], properties: {
    idea: { type: "string", description: "The idea she works on, in at most ten plain words." },
    why: { type: "string", description: "Why this comes next for her, from her record." },
    aheadOfGrade: { type: "boolean", description: "Whether it goes past what her grade teaches." },
    expectedRight: { type: "integer", minimum: 0, maximum: HARDER_QUESTIONS, description: `How many of ${HARDER_QUESTIONS} you expect her to get right.` },
    questions: { type: "array", minItems: WRITTEN, maxItems: WRITTEN, items: { type: "object", additionalProperties: false, required: ["prompt", "working"], properties: { prompt: { type: "string" }, working: { type: "string", description: "For example (12 + 9) * 3" } } } },
  } } as Anthropic.Messages.Tool.InputSchema };
  const question = harderQuestion(ask);
  const { answer, usage } = await askTutor({ client, model, question, deliver: [tool], maxTokens: 32000, stallMs: STALL_MS, desk: ask.desk, missing: "bonus_harder_round_no_answer" });
  const raw = answer.input as Partial<HarderDelivery>;
  if (typeof raw.idea !== "string" || !raw.idea.trim() || !Array.isArray(raw.questions)) throw new Error("bonus_harder_round_incomplete");
  return { idea: raw.idea.replace(/\s+/g, " ").trim().slice(0, 80), why: String(raw.why ?? "").slice(0, 2000), aheadOfGrade: raw.aheadOfGrade === true, expectedRight: Math.max(0, Math.min(HARDER_QUESTIONS, Math.round(Number(raw.expectedRight) || 0))),
    questions: raw.questions.map((row) => ({ prompt: String(row?.prompt ?? ""), working: String(row?.working ?? "") })), usage };
}

export type BlindSolve = { answers: (number | null)[]; usage: Usage };
/** A second reader who gets the questions and nothing else. */
export async function solveBlind(client: Anthropic, model: string, prompts: readonly string[]): Promise<BlindSolve> {
  const tool: Anthropic.Messages.Tool = { name: "give_answers", description: "Your answer to each question, in order.", input_schema: { type: "object", additionalProperties: false, required: ["answers"], properties: {
    answers: { type: "array", minItems: prompts.length, maxItems: prompts.length, items: { type: ["integer", "null"] } } } } as Anthropic.Messages.Tool.InputSchema };
  const question = ["A child will answer each of these alone, with one whole number. Solve each exactly as it is written. Give null when it can be read in two ways, when something needed is missing, or when the answer is not one whole number.", "", ...prompts.map((row, i) => `${i + 1}. ${row}`)].join("\n");
  const { answer, usage } = await askTutor({ client, model, question, deliver: [tool], maxTokens: 16000, stallMs: STALL_MS, missing: "bonus_harder_check_no_answer" });
  const answers = (answer.input as { answers?: unknown }).answers;
  if (!Array.isArray(answers)) throw new Error("bonus_harder_check_incomplete");
  return { answers: answers.map((row) => (typeof row === "number" ? row : null)), usage };
}
