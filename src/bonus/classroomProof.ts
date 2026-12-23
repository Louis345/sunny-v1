import { factKey, practiceDraft, type BlindCheckSkill } from "./blindCheck";

/**
 * Does a Classroom lesson work? (CLASSROOM-01; owner, 2026-12-23: "everything needs to be measured".) Pure.
 * - Right after the lesson she answers 6 new questions on her own: 3 asked the same way as her first check, so the two
 *   compare, and 3 asked a different way, so remembering a trick is not enough. Code writes them; no AI sees them.
 * - The verdict judges the lesson, never the child. "It worked" needs the check right after AND the test on a later day.
 * - Only these answers and her later tests count. Her score inside the lesson and games never do.
 * The numbers (2 of 3, 3 skills, more than half) are starting choices, not research findings.
 */
export type ProofWay = "same" | "different";
export type ProofItem = { id: string; way: ProofWay; prompt: string; answer: number };
export type ProofAnswer = { way: ProofWay; correct: boolean; /** Someone helped: it is not her own answer. */ helped?: boolean };
type LaterTest = { right: number; total: number; passed: boolean };
export type LessonProof = {
  childId?: string;
  lessonId: string;
  skill: BlindCheckSkill;
  /** 1 for the first lesson on the skill, then one more for each rework. */
  version: number;
  status: "ready" | "finished" | "broken";
  before: { right: number; total: number };
  after: ProofAnswer[];
  nextTest?: LaterTest;
  day30?: LaterTest;
  day60?: LaterTest;
  costUsd: number;
};
export type ProofVerdict =
  | "worked" | "did-not-last" | "did-not-hold" | "no-transfer" | "did-not-teach" | "practice-did-it"
  | "taught-so-far" | "not-measured-yet" | "cannot-tell";

const EACH_WAY = 3;
const ENOUGH = 2;
/** At least this share right before the lesson: she could already do it, so the lesson cannot be judged. */
const ALREADY = 0.8;
/** A same-way question's type in blindCheck's 10 slots: two drill, one word problem. */
const SAME_SLOTS = [0, 1, 6];
const MAX_TRIES = 200;

type Rand = (min: number, max: number) => number;
type Asked = { prompt: string; answer: number };

function tileRows(rand: Rand): Asked {
  const rows = rand(3, 9);
  const each = rand(3, 9);
  return { prompt: `A floor is covered with square tiles. There are ${rows} rows with ${each} tiles in each row. How many square tiles is that?`, answer: rows * each };
}

function missingSide(rand: Rand): Asked {
  const side = rand(3, 9);
  // Never a square: its given side would be the answer.
  const other = 3 + ((side - 3 + rand(1, 6)) % 7);
  return { prompt: `A rectangle has an area of ${side * other} square units. One side is ${side} units long. How many units long is the side next to it?`, answer: other };
}

function twoParts(rand: Rand): Asked {
  const a = rand(2, 6);
  const b = rand(2, 6);
  const side = rand(2, 5);
  return { prompt: `One rug is ${a} feet long and ${side} feet wide. Another rug is ${b} feet long and ${side} feet wide. How many square feet do the two rugs cover together?`, answer: a * side + b * side };
}

function smallestThatRounds(rand: Rand): Asked {
  const ten = rand(12, 98) * 10;
  return { prompt: `Rounded to the nearest ten, a number becomes ${ten}. What is the smallest whole number it could be?`, answer: ten - 5 };
}

function halfway(rand: Rand): Asked {
  const low = rand(2, 9) * 100 + rand(0, 8) * 10;
  return { prompt: `What number is exactly halfway between ${low} and ${low + 10}?`, answer: low + 5 };
}

function howFarItMoves(rand: Rand): Asked {
  const ten = rand(12, 98) * 10;
  const up = rand(0, 1) === 1;
  const by = rand(1, 4);
  return { prompt: `Round ${up ? ten - by : ten + by} to the nearest ten. How far did the number move?`, answer: by };
}

/** The skill asked in another way: the same idea, but the trick she can remember (multiply the two numbers, copy the tens) does not solve all three. */
const DIFFERENT_WAYS: Partial<Record<BlindCheckSkill, ((rand: Rand) => Asked)[]>> = {
  "area-of-rectangles": [tileRows, missingSide, twoParts],
  rounding: [smallestThatRounds, halfway, howFarItMoves],
};

/** A small seeded generator, so a check she left partway has the same questions after a restart. */
function seeded(text: string): Rand {
  let state = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) state = Math.imul(state ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return (min, max) => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return min + (((t ^ (t >>> 14)) >>> 0) % (max - min + 1));
  };
}

/** The 6 questions, the two ways taking turns. Null when the skill has no different-way questions yet: say so, never pretend. */
export function proofCheck(input: { childId: string; skill: BlindCheckSkill; lessonId: string; seen: ReadonlySet<string> }): ProofItem[] | null {
  const ways = DIFFERENT_WAYS[input.skill];
  if (!ways) return null;
  const seen = new Set(input.seen);
  const out: ProofItem[] = [];
  const add = (way: ProofWay, asked: Asked) => {
    seen.add(asked.prompt);
    out.push({ id: `${input.lessonId}:proof:${out.length + 1}`, way, prompt: asked.prompt, answer: asked.answer });
  };
  for (let i = 0; i < EACH_WAY; i++) {
    add("same", practiceDraft({ childId: input.childId, skill: input.skill, tag: `proof|${input.lessonId}|${i}`, slot: SAME_SLOTS[i]!, seen, never: seen }));
    const met = new Set([...seen].map(factKey));
    const rand = seeded(`${input.childId}|${input.skill}|proof|${input.lessonId}|${i}`);
    let asked = ways[i]!(rand);
    for (let n = 0; n < MAX_TRIES && met.has(factKey(asked.prompt)); n++) asked = ways[i]!(rand);
    add("different", asked);
  }
  return out;
}

export function proofVerdict(row: LessonProof): ProofVerdict {
  if (row.status === "broken" || row.before.right >= row.before.total * ALREADY) return "cannot-tell";
  if (row.status === "ready" || !row.after.length) return "not-measured-yet";
  const own = row.after.filter((a) => !a.helped);
  if (own.length < EACH_WAY * 2) return "cannot-tell";
  const right = (way: ProofWay) => own.filter((a) => a.way === way && a.correct).length;
  const same = right("same");
  const different = right("different");
  if (different >= ENOUGH && same + different >= ENOUGH * 2) {
    if (!row.nextTest) return "taught-so-far";
    if (!row.nextTest.passed) return "did-not-hold";
    return row.day30?.passed === false || row.day60?.passed === false ? "did-not-last" : "worked";
  }
  if (same >= ENOUGH) return "no-transfer";
  return row.nextTest?.passed ? "practice-did-it" : "did-not-teach";
}

/** Skills that must have a real answer before the Classroom itself is judged. */
const SKILLS_NEEDED = 3;
const UNMEASURED: ReadonlySet<ProofVerdict> = new Set<ProofVerdict>(["not-measured-yet", "cannot-tell"]);
export type ProofScoreboard = { measured: number; worked: number; waiting: number; costUsd: number; decision: "too-early" | "keep" | "turn-off" | "owner-decides" };

/** One vote per child and skill: the newest version with an answer. Every version's cost counts, the failed ones too. */
export function proofScoreboard(rows: LessonProof[]): ProofScoreboard {
  const newest = new Map<string, LessonProof>();
  for (const row of rows) {
    const key = `${row.childId ?? ""}|${row.skill}`;
    if (!UNMEASURED.has(proofVerdict(row)) && (newest.get(key)?.version ?? 0) < row.version) newest.set(key, row);
  }
  const verdicts = [...newest.values()].map(proofVerdict);
  const waiting = verdicts.filter((v) => v === "taught-so-far").length;
  const measured = verdicts.length - waiting;
  const worked = verdicts.filter((v) => v === "worked").length;
  const costUsd = Math.round(rows.reduce((sum, row) => sum + row.costUsd, 0) * 100) / 100;
  if (measured < SKILLS_NEEDED) return { measured, worked, waiting, costUsd, decision: "too-early" };
  if (worked * 2 > measured) return { measured, worked, waiting, costUsd, decision: "keep" };
  return { measured, worked, waiting, costUsd, decision: worked === 0 ? "turn-off" : "owner-decides" };
}

const PLAIN: Record<ProofVerdict, string> = {
  worked: "It worked",
  "did-not-last": "Did not last (day 30 or 60)",
  "did-not-hold": "Taught, but gone by the later test",
  "no-transfer": "Did not transfer: only right when asked the same way",
  "did-not-teach": "Did not teach it",
  "practice-did-it": "Practice did it, not the lesson",
  "taught-so-far": "Taught so far, waiting for the later test",
  "not-measured-yet": "Not measured yet",
  "cannot-tell": "Can't tell",
};
const DECISION: Record<ProofScoreboard["decision"], string> = {
  "too-early": `Too early to say: it takes ${SKILLS_NEEDED} measured skills.`,
  keep: "Keep it: more than half of the skills worked.",
  "turn-off": "Turn it off: no skill worked.",
  "owner-decides": "Mixed: the owner decides.",
};

const later = (test?: LaterTest): string => (test ? `${test.right}/${test.total}` : "-");
function wayScore(row: LessonProof, way: ProofWay): string {
  const own = row.after.filter((a) => a.way === way && !a.helped);
  return `${way} way ${own.filter((a) => a.correct).length}/${own.length}`;
}

export function renderProofScoreboard(rows: LessonProof[]): string {
  const board = proofScoreboard(rows);
  const lines = ["Does the Classroom work?", "", "| skill | version | before | right after | later test | day 30 | day 60 | result |", "|---|---|---|---|---|---|---|---|"];
  for (const row of rows) {
    const after = row.after.length ? `${wayScore(row, "same")}, ${wayScore(row, "different")}` : "-";
    lines.push(`| ${row.skill} | ${row.version} | ${row.before.right}/${row.before.total} | ${after} | ${later(row.nextTest)} | ${later(row.day30)} | ${later(row.day60)} | ${PLAIN[proofVerdict(row)]} |`);
  }
  lines.push("", `${board.worked} of ${board.measured} measured skills worked, ${board.waiting} waiting. Lessons cost $${board.costUsd.toFixed(2)}. ${DECISION[board.decision]}`);
  lines.push("What this cannot show: practice between the lesson and the later test helps too, and there are only two children.");
  return lines.join("\n");
}
