import type Anthropic from "@anthropic-ai/sdk";
import { askTutor, type TutorDesk } from "../engine/tutorMind";
import type { BlindCheckSkill } from "./blindCheck";
import type { UrgentBrief } from "./bonusFocus";
import type { PlayedRound } from "./harderRounds";
import { CLASSROOM_CONTRACT, type ClassroomScript, type InterventionFacts } from "./classroomLesson";

/**
 * The bonus tutor: a second opinion on Opus 5.5 (bonus-node ticket). It gets one neutral goal and her whole
 * record, and never the Planner's thinking. What it teaches and how is its call; code only checks that the page
 * it writes can report back when she finishes.
 */
export const TUTOR_MODEL = process.env.SUNNY_BONUS_TUTOR_MODEL ?? "claude-opus-5-5";

export const TUTOR_PROMPT = [
  "You are a tutor. This is your student.",
  "Goal: she can do {skill} on her own, and still can 30 days from now.",
  "You have her record, and leftOut names every part of it you were not given. You decide everything: what to teach, how, how much, and how often the bonus comes back.",
  "Before you teach, write down your plan, why you chose it, and what score you expect.",
].join("\n");

/** BONUS-02: the owner's urgent ask, in his words ("teach it the most efficient way possible"). Pinned by a test. */
export const URGENT_PROMPT = [
  "You are a tutor. This is your student.",
  "Urgent: she has a test on her current homework soon.",
  "Goal: find the main misconception in her current homework from her wrong answers, and teach it the most efficient way possible so she can do it on her own.",
  "You have her homework record. You decide everything: what the misconception is, how to teach it, how much, and how often the bonus comes back before the test.",
  "Give her a few practice items taken from her homework.",
  "Before you teach, write down your plan, why you chose it, and what score you expect.",
].join("\n");

export const SKILL_LABELS: Record<BlindCheckSkill, string> = {
  rounding: "rounding whole numbers to the nearest ten and the nearest hundred, and using rounding to estimate",
  "three-digit-subtraction": "subtracting three-digit numbers with regrouping",
  "three-digit-addition": "adding three-digit numbers with regrouping",
  "multiplication-facts": "multiplication facts with factors from 2 to 10",
  "division-facts": "division facts that divide evenly, with quotients from 2 to 10",
  "multiply-by-tens": "multiplying a one-digit number by a multiple of ten",
  "area-of-rectangles": "finding the area of a rectangle from its length and width",
  "elapsed-time": "finding how many minutes pass between two clock times, including across the hour",
};

/**
 * BONUS-03: the owner's ask, "let the ai determine what she needs to learn". TUTOR-05 (owner, 2026-12-21): look at the
 * whole child; a child who is behind closes a gap before anything new, a child who is solid moves ahead of her class. No
 * untaught comparison skill: every skill can be taught. Pinned by a test.
 */
export const PICK_PROMPT = [
  "You are a tutor. This is your student.",
  "Look at the whole child: her school work done alone, her tutor checks and lessons, and her answers on her boards. leftOut names every part of her record you were not given.",
  "If she is behind on a skill her class has already taught, choose the one gap that most holds her back, before anything new.",
  "If her foundations are solid, choose a skill that moves her ahead of her class.",
  "Choose the one skill from the menu that she most needs next. You will teach it in bonus lessons, she practices it in sets written by code, and code checks on later days whether it lasted.",
  "Write down why you chose it, from her record.",
].join("\n");

/** What the pick returns. A string, not yet trusted: the routes check it against the menu. */
export type SkillPickDelivery = { taught: string; why: string; usage: { inputTokens: number; outputTokens: number } };

/** TUTOR-05: what the tutor door itself has seen of her, beside her chart: each check, the skills she passed, and the games' own numbers. */
export type TutorRecord = {
  checks: Array<{ skill: string; checkpoint: string; right: number; total: number; notAnswered: number; takenAt: string }>;
  passed: Array<{ skill: string; passedAt: string; status: string; reviewsRight: number; reviewsTotal: number }>;
  /** Every answer she has given in math, a line per question (2026-12-25). */
  everyAnswerSheGave?: string[];
};

export async function runSkillPick(input: { client: Anthropic; chart: Record<string, unknown>; menu: readonly BlindCheckSkill[]; record?: TutorRecord; desk?: TutorDesk }): Promise<SkillPickDelivery> {
  const tool: Anthropic.Messages.Tool = {
    name: "pick_skills",
    description: "Pick the skill you will teach next, from the menu.",
    input_schema: {
      type: "object",
      properties: {
        taughtSkill: { type: "string", enum: [...input.menu], description: "The skill you will teach." },
        why: { type: "string", description: "Why, from her record." },
      },
      required: ["taughtSkill", "why"],
      additionalProperties: false,
    } as Anthropic.Messages.Tool.InputSchema,
  };
  const { student, leftOut } = tutorFolder({ chart: input.chart, skill: input.menu[0]!, day0: null, ownHistory: [] });
  const user = [
    PICK_PROMPT, "",
    "Menu:", ...input.menu.map((skill) => `- ${skill}: ${SKILL_LABELS[skill]}`), "",
    "Her record (JSON):", JSON.stringify({ ...student, leftOut }), "",
    ...(input.record ? ["What the tutor door has seen of her (JSON):", JSON.stringify(input.record), ""] : []),
    "Answer with the pick_skills tool.",
  ].join("\n");
  const { answer, usage } = await askTutor({ client: input.client, model: TUTOR_MODEL, question: user, deliver: [tool], maxTokens: 16000, stallMs: TUTOR_STALL_MS, desk: input.desk, missing: "bonus_skill_pick_no_answer" });
  const raw = answer.input as { taughtSkill?: unknown; why?: unknown };
  return {
    taught: String(raw.taughtSkill ?? ""),
    why: String(raw.why ?? "").slice(0, 2000),
    usage,
  };
}

export function tutorPrompt(skillLabel: string): string {
  return TUTOR_PROMPT.replace("{skill}", skillLabel);
}

/**
 * How a loop ends, as facts (owner, 2026-12-19; TUTOR-02). Code runs the meter and writes and grades the test: the full
 * meter opens the test, and the test wins the prize. Pinned by a test so no order creeps in.
 */
export const MASTERY_FACTS = [
  "Facts about how this ends (code runs this part, not you):",
  "- Her prize meter has 5 bars. Each lesson of yours that she finishes lights one bar. So does each practice set: 10 questions on this skill written and graded by code, which she can do as often as she likes, on any day. A day lights one bar at most, so practice is spread over days. A set with 7 right lights one at once; in a lower one, and in a lesson she has not finished, her right answers fill the next bar and stay there.",
  "- Once she has answered practice sets on this skill, her first-try answers are in her record below (herPracticeSetsThisRun), with the questions she missed and what she answered.",
  "- A full meter opens a mastery test, on a later day than the day the meter filled. Her prize is hers only when she passes that test; finishing your lessons does not win it.",
  "- The test is 10 new items on this skill written by code, 6 drill and 4 word problems. You do not see them before she takes it.",
  "- She passes with at least 8 of 10, including at least 3 of the 4 word problems.",
  "- If it is not yet a pass, her bars reset, the prize stays in sight, and you plan again. You get each question she missed with the answer she gave (yourMasteryTests); code does not show her those questions again. In that new meter, practice sets light 4 of the 5 bars and one bar waits for a finished lesson of yours. After 3 plans on one skill you pick a different skill.",
  "- After a very low first check, or a not-yet, a lesson of yours can run in the Classroom: her companion stands at a chalkboard and a narrator reads your script (the technical facts below say whether this lesson is one). Each Classroom lesson leaves a record (yourClassroomLessons): what she missed, what you wrote was behind it, how you taught it, the test before, 6 questions right after it (3 asked the way her checks ask, 3 in a different way) and what they say about the lesson, the next test after, the practice sets and other lessons between those two tests, and, once that run is passed, her checks 30 and 60 days after the pass. \"unknown\" means not observed yet. A better score after a lesson is a sign, not proof: the practice in between can help too.",
  "- After a pass, you pick her next skill and a new meter starts. The passed skill comes back as 3 review questions inside her practice sets when the spacing engine says (a longer wait each time she remembers it, the next day after a miss), and code checks it in full 30 and 60 days after the pass, and again at 180. Passing them all marks it mastered; a miss starts its reviews again, and it is back on your menu.",
].join("\n");

/** How the page talks to Sunny. Plumbing facts only; nothing about how to teach. */
export const LESSON_CONTRACT = [
  "Technical facts about where your lesson runs (not teaching advice):",
  "- Deliver the lesson as one complete HTML page. It opens full screen inside Sunny's kiosk app, in an iframe, on a Mac mini with a touch-friendly screen, mouse and keyboard.",
  "- When she is done, the page must call parent.postMessage({ type: \"bonus_complete\", right: <number>, total: <number> }, \"*\") exactly once. right/total are your own count of what she got right; they are recorded as your own view and never decide anything.",
  "- After each answer the page must call parent.postMessage({ type: \"bonus_answer\", correct: <boolean>, prompt: <the question>, response: <what she answered> }, \"*\"). What she answered shows how she thinks; without it nobody can learn from the lesson.",
  "- She can leave at any moment and come back. After each step the page must call parent.postMessage({ type: \"bonus_save\", state: <any JSON that says where she is and her right/total so far> }, \"*\"), under 100 KB. When she comes back, that same JSON is in window.sunnySaved before your code runs (null the first time): start there, never at the beginning again.",
  "- Length: one idea in a lesson, and about five questions. That is a starting guess, not a law: yourOwnPastBonuses shows how many she answered and how many minutes she stayed, and what was noticed in her sessions (watchedSessions) comes before it. When she misses the same kind of step twice, do not go on asking it. A lesson that ends while she still wants more is a good one; what she did is read after her session, and your next lesson is made from that.",
  "- Scripts may load only from cdn.jsdelivr.net, cdnjs.cloudflare.com or unpkg.com. No other network calls.",
  "- Speaking: never use speechSynthesis or any built-in browser voice (the page is rejected if it does). To say something aloud, call parent.postMessage({ type: \"bonus_say\", id: <unique string>, text: <what to say> }, \"*\"). Sunny reads it aloud in a narrator's voice, not her companion's, and, when it has finished, posts back to your window { type: \"bonus_said\", id } (with failed: true if it could not play). Lines are spoken one at a time in the order sent.",
  "- Her companion is outside the page and hears about your bonus separately; the page cannot talk to her.",
].join("\n");

/** Urgent lessons also report each practice answer with what she answered; they are saved as practice, never as checks. */
export const URGENT_CONTRACT = [
  LESSON_CONTRACT,
  "- In this lesson, after each practice answer call parent.postMessage({ type: \"bonus_answer\", correct: <boolean>, prompt: <short string>, response: <what she answered>, itemId: <the homework item id when it is one> }, \"*\").",
].join("\n");

/**
 * How long the tutor's stream may be silent before it is cut (BONUS-02). The old fixed 300 s wall clock killed a lesson
 * that was still being written (12/12: aborted at 300006 ms); a page plus its thinking can take longer than that.
 * 120 s then cut a healthy think twice (2 events, then silence): thinking is now streamed summarized, and the limit
 * still covers a fully silent think as long as the one that succeeded (265 s), under the 15-minute ceiling.
 */
export const TUTOR_STALL_MS = 300000;

const PLANNER_THINKING = /(theory|hypothes|prediction|rationale|journal|planner|decisiontrace|forecast|assumption|experiment|^bets?$|bet$)/i;
const MAX_ARRAY = 40;
const MAX_STRING = 8000;

export function withoutPlannerThinking(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutPlannerThinking);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
      if (PLANNER_THINKING.test(key)) continue;
      out[key] = withoutPlannerThinking(inner);
    }
    return out;
  }
  return value;
}

/** Long lists keep their newest rows; `cut` names each place that happened. */
function trimmed(value: unknown, at: string, cut: Map<string, string>): unknown {
  if (Array.isArray(value)) {
    if (value.length > MAX_ARRAY) cut.set(at, `${at}: the oldest ${value.length - MAX_ARRAY} of ${value.length}`);
    return value.slice(-MAX_ARRAY).map((row) => trimmed(row, at, cut));
  }
  if (typeof value === "string" && value.length > MAX_STRING) { cut.set(at, `${at}: the end of a long text`); return `${value.slice(0, MAX_STRING)}…`; }
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, trimmed(v, `${at}.${k}`, cut)]));
  return value;
}

export type Day0Summary = { right: number; total: number; nearRight: number; nearTotal: number; farRight: number; farTotal: number };
export type OwnBonusHistory = { bonusId: string; bet?: { plan: string; why: string; expectedScore: number }; finished: boolean; ownScore?: { right: number; total: number };
  /** Contract 84: how far she got and how long she stayed; why the lesson was put away. */ whatSheDid?: { answered: number; firstTryRight: number; minutes: number }; putAwayBecause?: string };

const CHART_KEYS = ["identity", "demographics", "childVoice", "teachingNotes", "learningProfile", "learningHistory", "factBank", "attention", "latestAttentionVitals", "learningCycle"] as const;
const DROPPABLE = ["learningCycle", "learningHistory", "learningProfile", "factBank", "attention"] as const;
const FOLDER_BUDGET = 70000;
const OWN_IDEAS_NOTE = "the homework Planner's own theories and predictions, so that yours are your own";

/** One earlier mastery test on this skill in this run, as the tutor gets it: the score, and each question she missed with her answer (TUTOR-02). */
export type MasteryMiss = {
  loop: number; skill: BlindCheckSkill; passed: boolean; right: number; total: number;
  nearRight: number; nearTotal: number; farRight: number; farTotal: number;
  items: { position: number; transfer: "near" | "far"; correct: boolean }[];
  missed: { question: string; herAnswer: string; kind: "drill" | "word problem" }[];
};

const MAX_PRACTICE_ROWS = 30;
type PracticeRow = { question: string; herAnswer: string; correct: boolean };
/** TUTOR-02: her practice-set answers on this skill in this run, as facts. Every answer is a first try. Bounded: the counts cover all of them, the lists the latest. */
export type PracticeFacts = { skill: BlindCheckSkill; answered: number; right: number; missed: Omit<PracticeRow, "correct">[]; latest: PracticeRow[] };

export function practiceFacts(skill: BlindCheckSkill, rows: PracticeRow[]): PracticeFacts | null {
  if (!rows.length) return null;
  const short = (row: PracticeRow) => ({ question: row.question.slice(0, 200), herAnswer: row.herAnswer.slice(0, 20) });
  return {
    skill, answered: rows.length, right: rows.filter((row) => row.correct).length,
    missed: rows.filter((row) => !row.correct).slice(-MAX_PRACTICE_ROWS).map(short),
    latest: rows.slice(-MAX_PRACTICE_ROWS).map((row) => ({ ...short(row), correct: row.correct })),
  };
}

export function tutorFolder(input: { chart: Record<string, unknown>; skill: BlindCheckSkill; day0: Day0Summary | null; ownHistory: OwnBonusHistory[]; masteryTests?: MasteryMiss[]; practice?: PracticeFacts | null; classroomLessons?: InterventionFacts; watchedSessions?: string; wholeRecordLook?: string; everyAnswer?: string[]; harderRounds?: PlayedRound[] }) {
  const student: Record<string, unknown> = {}, leftOut: string[] = [], cut = new Map<string, string>();
  for (const key of CHART_KEYS) {
    const all = input.chart[key];
    if (all === undefined) continue;
    const open = withoutPlannerThinking(all);
    student[key] = trimmed(open, key, cut);
    if (!leftOut.includes(OWN_IDEAS_NOTE) && JSON.stringify(open) !== JSON.stringify(all)) leftOut.push(OWN_IDEAS_NOTE);
  }
  const folder = {
    ...(input.wholeRecordLook ? { wholeRecordLook: input.wholeRecordLook } : {}),
    ...(input.watchedSessions ? { watchedSessions: input.watchedSessions } : {}),
    student, leftOut, skill: input.skill, day0: input.day0, yourOwnPastBonuses: input.ownHistory,
    ...(input.masteryTests?.length ? { yourMasteryTests: input.masteryTests } : {}),
    ...(input.everyAnswer?.length ? { everyAnswerSheGave: input.everyAnswer } : {}),
    ...(input.practice ? { herPracticeSetsThisRun: input.practice } : {}),
    ...(input.harderRounds?.length ? { harderRoundsSoFar: input.harderRounds } : {}),
    ...(input.classroomLessons?.length ? { yourClassroomLessons: input.classroomLessons } : {}),
  };
  // Over budget, the biggest pieces of her record go first, one at a time, and each is named: never a whole part of it, never in silence.
  const pieces = DROPPABLE.flatMap((part) => {
    const inside = student[part];
    if (!inside || typeof inside !== "object" || Array.isArray(inside)) return [];
    return Object.entries(inside).map(([name, value]) => ({ part, name, size: JSON.stringify(value ?? null).length }));
  }).sort((a, b) => b.size - a.size);
  for (const { part, name } of pieces) {
    if (JSON.stringify(folder).length <= FOLDER_BUDGET) break;
    const { [name]: _dropped, ...rest } = student[part] as Record<string, unknown>;
    student[part] = rest;
    leftOut.push(`${part}.${name}: too big to fit`);
    for (const at of [...cut.keys()]) if (`${at}.`.startsWith(`${part}.${name}.`)) cut.delete(at);
  }
  leftOut.push(...cut.values());
  console.log(` 🎮 [bonus] [tutor-folder] [made] chars=${JSON.stringify(folder).length} left_out=${leftOut.length}`);
  return folder;
}

/** What a page should do and does not. Never a reason to refuse her a lesson: it is logged, and the watch on her sessions sees the result. */
export const lessonWishes = (html: string): string[] => [["bonus_save", "never saves her place (bonus_save)"], ["sunnySaved", "never reads her saved place (window.sunnySaved)"], ["response", "never says what she answered (response)"]]
  .flatMap(([word, wish]) => html.includes(word!) ? [] : [wish!]);

const ALLOWED_SCRIPT_HOSTS = new Set(["cdn.jsdelivr.net", "cdnjs.cloudflare.com", "unpkg.com"]);
const MAX_PAGE = 500000;

export function lessonContractProblems(html: string): string[] {
  const problems: string[] = [];
  if (html.length > MAX_PAGE) problems.push(`page is larger than ${MAX_PAGE} characters`);
  if (!/postMessage\s*\(/.test(html) || !/bonus_complete/.test(html)) problems.push("missing bonus_complete postMessage");
  // No robotic voices, ever (owner, 2026-12-09): every spoken word goes through ElevenLabs via bonus_say.
  if (/speechSynthesis|SpeechSynthesisUtterance/.test(html)) problems.push("uses the browser voice (speechSynthesis); speak through bonus_say instead");
  for (const match of html.matchAll(/<script[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi)) {
    const src = match[1]!;
    if (!/^https?:\/\//i.test(src)) continue;
    const host = new URL(src).host;
    if (!ALLOWED_SCRIPT_HOSTS.has(host)) problems.push(`script from a host that is not allowed: ${host}`);
  }
  return problems;
}

export type TutorDelivery = {
  plan?: { plannedBonuses: number; spacingDays: number[] };
  bet: { plan: string; why: string; expectedScore: number };
  /** The tutor's page; absent when a Classroom script was asked for. */
  lessonHtml?: string;
  /** TUTOR-02 part 3: the Classroom script, as delivered. Not yet trusted: the routes check it (classroomScriptProblems). */
  classroom?: ClassroomScript;
  usage: { inputTokens: number; outputTokens: number };
};

function deliverTool(firstBonus: boolean, urgent: boolean, classroom: boolean): Anthropic.Messages.Tool {
  const bet = {
    type: "object",
    properties: {
      plan: { type: "string", description: "What you will teach in this bonus and how." },
      why: { type: "string", description: "Why you chose it, from her record." },
      expectedScore: { type: "integer", minimum: 0, maximum: 10, description: "Your expected score out of 10 on a check of this skill at the end of the cycle." },
    },
    required: ["plan", "why", "expectedScore"],
    additionalProperties: false,
  };
  const plan = {
    type: "object",
    properties: {
      plannedBonuses: { type: "integer", minimum: 1, maximum: 6, description: urgent
        ? "How many bonuses this cycle has. Fixed once chosen; she wins her prize when she finishes this many."
        : "How many lessons you plan for this loop. Fixed once chosen. Each one she finishes lights one of her 5 bars; practice sets written by code light the rest. The full meter opens the mastery test, and passing the test wins her prize." },
      spacingDays: { type: "array", items: { type: "integer", minimum: 0, maximum: 30 }, description: "For each bonus, how many days after today it opens. First is usually 0." },
    },
    required: ["plannedBonuses", "spacingDays"],
    additionalProperties: false,
  };
  return {
    name: "deliver_bonus",
    description: `Deliver this bonus: your bet, the ${classroom ? "Classroom lesson" : "lesson page"}` + (firstBonus ? ", and your plan for the whole cycle." : "."),
    input_schema: {
      type: "object",
      properties: {
        ...(firstBonus ? { cyclePlan: plan } : {}), bet,
        ...(classroom ? { classroomLesson: {
          type: "object",
          properties: {
            cause: { type: "string", description: "What you think is behind her misses." },
            approach: { type: "string", description: "How this lesson teaches it." },
            steps: { type: "array", items: { type: "array" }, description: "The Classroom steps, in order." },
          },
          required: ["cause", "approach", "steps"],
          additionalProperties: false,
        } } : { lessonHtml: { type: "string", description: "The complete HTML page." } }),
      },
      required: [...(firstBonus ? ["cyclePlan"] : []), "bet", classroom ? "classroomLesson" : "lessonHtml"],
      additionalProperties: false,
    } as Anthropic.Messages.Tool.InputSchema,
  };
}

/** What the tutor is asked: the experiment's skill with her folder, or (BONUS-02) an urgent homework brief. */
export type TutorAsk = { firstBonus: boolean; repairNotes?: string[]; /** Contract 87: her notes and the lookup. Without it she is asked once, as before. */ desk?: TutorDesk } & (
  /** classroom (TUTOR-02 part 3): her last test on this run was a not-yet, so the lesson is a Classroom script, not a page. */
  | { skill: BlindCheckSkill; /** Contract 94: the idea of a harder round she could not do yet, taught instead of the skill. */ idea?: string; folder: ReturnType<typeof tutorFolder>; urgent?: undefined; classroom?: boolean }
  | { urgent: UrgentBrief; skill?: undefined; folder?: undefined; classroom?: undefined }
);

export async function runTutor(input: { client: Anthropic } & TutorAsk): Promise<TutorDelivery> {
  const classroom = Boolean(input.classroom);
  const tool = deliverTool(input.firstBonus, Boolean(input.urgent), classroom);
  const ask = input.urgent
    ? [URGENT_PROMPT, "", URGENT_CONTRACT, "", "Her current homework record (JSON):", JSON.stringify(input.urgent)]
    : [tutorPrompt(input.idea ?? SKILL_LABELS[input.skill]), "", MASTERY_FACTS, "", classroom ? CLASSROOM_CONTRACT : LESSON_CONTRACT, "", "Her record (JSON):", JSON.stringify(input.folder)];
  const user = [
    ...ask,
    ...(input.repairNotes?.length ? ["", (classroom ? "Your last Classroom script was not accepted because: " : "Your last page could not run because: ") + input.repairNotes.join("; ")] : []),
    "",
    "Deliver this bonus with the deliver_bonus tool.",
  ].join("\n");
  const { answer, usage } = await askTutor({ client: input.client, model: TUTOR_MODEL, question: user, deliver: [tool], maxTokens: 64000, stallMs: TUTOR_STALL_MS, desk: input.desk, missing: "bonus_tutor_no_delivery" });
  const raw = answer.input as { cyclePlan?: { plannedBonuses: number; spacingDays: number[] }; bet: TutorDelivery["bet"]; lessonHtml?: string; classroomLesson?: ClassroomScript };
  if (!raw.bet || (classroom ? !raw.classroomLesson : typeof raw.lessonHtml !== "string")) throw new Error("bonus_tutor_delivery_incomplete");
  if (input.firstBonus) {
    const plan = raw.cyclePlan;
    if (!plan || !Number.isInteger(plan.plannedBonuses) || plan.plannedBonuses < 1 || plan.plannedBonuses > 6) throw new Error("bonus_tutor_bad_cycle_plan");
  }
  return {
    ...(raw.cyclePlan ? { plan: raw.cyclePlan } : {}),
    bet: raw.bet,
    ...(classroom ? { classroom: raw.classroomLesson! } : { lessonHtml: raw.lessonHtml! }),
    usage,
  };
}

/** Dollars per million tokens, set in env so the cost line matches the account's real price. */
export function tutorCostUsd(usage: { inputTokens: number; outputTokens: number }, env: Partial<Record<string, string | undefined>> = process.env): number {
  const inRate = Number(env.SUNNY_BONUS_USD_PER_MTOK_IN ?? 15);
  const outRate = Number(env.SUNNY_BONUS_USD_PER_MTOK_OUT ?? 75);
  return (usage.inputTokens * inRate + usage.outputTokens * outRate) / 1_000_000;
}
