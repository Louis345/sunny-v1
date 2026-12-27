/**
 * Blind checks for the bonus experiment (bonus-node ticket AC13).
 *
 * Written by code, never by a tutor: neither the Planner nor the bonus tutor writes or sees these items.
 * Same child + skill + checkpoint gives the same items; each checkpoint draws from its own number pool,
 * so no item repeats across day 0, 7, 14 and 30. Each check is 6 near-transfer items (the skill itself,
 * new numbers) and 4 far-transfer items (the skill used inside a word problem).
 */

/** The menu the bonus tutor picks a taught and an untaught skill from (BONUS-03). Each has a code-written check below. */
export const BLIND_CHECK_SKILLS = [
  "rounding", "three-digit-subtraction", "three-digit-addition", "multiplication-facts",
  "division-facts", "multiply-by-tens", "area-of-rectangles", "elapsed-time",
] as const;
export type BlindCheckSkill = (typeof BLIND_CHECK_SKILLS)[number];
export const BLIND_CHECKPOINTS = ["day0", "day7", "day14", "day30"] as const;
export type BlindCheckpoint = (typeof BLIND_CHECKPOINTS)[number];
/** TUTOR-01: the mastery test of each loop, and the retention checks at day 30 and day 60 after a pass. */
export type MasteryCheckpoint = `mastery-${number}`;
export const RETENTION_CHECKPOINTS = ["retain30", "retain60", "retain180"] as const;
export type RetentionCheckpoint = (typeof RETENTION_CHECKPOINTS)[number];
export type BaseCheckpoint = BlindCheckpoint | MasteryCheckpoint | RetentionCheckpoint;
/** A check of a later run, or of a repeat round after a missed day-30/60 check, carries a tag after "@" (TUTOR-02), so no two checks ever share an identity. */
export type CheckpointId = BaseCheckpoint | `${BaseCheckpoint}@${string}`;
export const checkpointBase = (id: string): string => id.split("@")[0]!;
export const isBlindCheckpoint = (value: string): value is BlindCheckpoint => (BLIND_CHECKPOINTS as readonly string[]).includes(value);

export type BlindCheckItem = {
  id: string;
  skill: BlindCheckSkill;
  transfer: "near" | "far";
  prompt: string;
  answer: number;
};

export type BlindCheck = {
  childId: string;
  skill: BlindCheckSkill;
  checkpoint: BlindCheckpoint;
  items: BlindCheckItem[];
};

const MAX_DRAWS = 5000;

function hashSeed(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function makeRandom(seed: number): (min: number, max: number) => number {
  let state = seed || 1;
  return (min, max) => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    const unit = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    return min + Math.floor(unit * (max - min + 1));
  };
}

const roundTo = (value: number, place: number) => Math.floor(value / place + 0.5) * place;

/** Draws a number in [min, max] from this checkpoint's pool (value % 4 === lane), so checkpoints never share numbers. */
function drawInLane(rand: (min: number, max: number) => number, min: number, max: number, lane: number, ok: (n: number) => boolean): number {
  for (let i = 0; i < MAX_DRAWS; i++) {
    const n = rand(min, max);
    if (n % 4 === lane && ok(n)) return n;
  }
  throw new Error(`blind_check_draw_exhausted range=${min}-${max} lane=${lane}`);
}

type Draft = Omit<BlindCheckItem, "id" | "skill">;

function roundingItems(rand: (min: number, max: number) => number, lane: number): Draft[] {
  const near: Draft[] = [];
  const used = new Set<number>();
  for (const place of [10, 10, 10, 100, 100, 100]) {
    const n = drawInLane(rand, 101, 989, lane, (v) => v % place !== 0 && !used.has(v));
    used.add(n);
    near.push({ transfer: "near", prompt: `Round ${n} to the nearest ${place === 10 ? "ten" : "hundred"}.`, answer: roundTo(n, place) });
  }
  const a = drawInLane(rand, 21, 89, lane, (v) => v % 10 !== 0);
  const b = rand(11, 89);
  const c = drawInLane(rand, 120, 880, lane, (v) => v % 100 !== 0);
  const d = rand(110, 880);
  const e = drawInLane(rand, 52, 98, lane, (v) => v % 10 !== 0);
  const f = rand(11, e - 20);
  const g = drawInLane(rand, 450, 980, lane, (v) => v % 100 !== 0);
  const h = rand(110, g - 220);
  const far: Draft[] = [
    { transfer: "far", prompt: `A toy costs $${a} and a book costs $${b}. About how much do they cost together? Round each to the nearest ten first.`, answer: roundTo(a, 10) + roundTo(b, 10) },
    { transfer: "far", prompt: `A jar has ${c} red beads and ${d} blue beads. About how many beads are there in all? Round each to the nearest hundred first.`, answer: roundTo(c, 100) + roundTo(d, 100) },
    { transfer: "far", prompt: `A tower is ${e} feet tall and a tree is ${f} feet tall. About how much taller is the tower? Round each to the nearest ten first.`, answer: roundTo(e, 10) - roundTo(f, 10) },
    { transfer: "far", prompt: `A store has ${g} apples and sells ${h} of them. About how many apples are left? Round each to the nearest hundred first.`, answer: roundTo(g, 100) - roundTo(h, 100) },
  ];
  return [...near, ...far];
}

function subtractionItems(rand: (min: number, max: number) => number, lane: number): Draft[] {
  const pair = () => {
    const top = drawInLane(rand, 320, 989, lane, (v) => v % 10 < 9);
    for (let i = 0; i < MAX_DRAWS; i++) {
      const bottom = rand(101, top - 60);
      if (bottom % 10 > top % 10) return [top, bottom] as const; // needs regrouping
    }
    throw new Error(`blind_check_subtraction_pair_exhausted top=${top}`);
  };
  const near: Draft[] = [];
  const seen = new Set<string>();
  while (near.length < 6) {
    const [top, bottom] = pair();
    const prompt = `${top} - ${bottom} = ?`;
    if (seen.has(prompt)) continue;
    seen.add(prompt);
    near.push({ transfer: "near", prompt, answer: top - bottom });
  }
  const [a, b] = pair();
  const [c, d] = pair();
  const [e, f] = pair();
  const [g, h] = pair();
  const far: Draft[] = [
    { transfer: "far", prompt: `A library has ${a} books. ${b} are checked out. How many books are still on the shelves?`, answer: a - b },
    { transfer: "far", prompt: `A game needs ${c} points to win. You have ${d} points. How many more points do you need?`, answer: c - d },
    { transfer: "far", prompt: `A farm had ${e} eggs. It sold ${f}. How many eggs are left?`, answer: e - f },
    { transfer: "far", prompt: `A trail is ${g} meters long. You walked ${h} meters. How many meters are left?`, answer: g - h },
  ];
  return [...near, ...far];
}

type Rand = (min: number, max: number) => number;
type Problem = { key: number; near: string; far: string; answer: number; crosses?: boolean };

/**
 * Six near and four far items from one problem maker. Each problem's key (its numbers) falls in this checkpoint's lane
 * (key % 4 === lane), so no item repeats across day 0, 7, 14 and 30; no key repeats inside a check. Bounded draws.
 */
/** TUTOR-05 review: a clock check spreads on its own, not only across children: 10 different answers, 3+ across the hour. */
const MIN_HOUR_CROSSINGS = 3;

function laneItems(rand: Rand, lane: number, make: (rand: Rand, farIndex: number) => Problem, spread = false): Draft[] {
  const keys = new Set<number>();
  const answers = new Set<number>();
  let crossings = 0;
  const out: Draft[] = [];
  for (let i = 0; i < MAX_DRAWS && out.length < 10; i++) {
    const problem = make(rand, Math.max(0, out.length - 6));
    if (problem.key % 4 !== lane || keys.has(problem.key)) continue;
    if (spread && (answers.has(problem.answer) || (!problem.crosses && 10 - out.length <= MIN_HOUR_CROSSINGS - crossings))) continue;
    keys.add(problem.key);
    answers.add(problem.answer);
    if (problem.crosses) crossings++;
    out.push({ transfer: out.length < 6 ? "near" : "far", prompt: out.length < 6 ? problem.near : problem.far, answer: problem.answer });
  }
  if (out.length < 10) throw new Error(`blind_check_draw_exhausted lane=${lane} items=${out.length}`);
  return out;
}

function additionProblem(rand: Rand, farIndex: number): Problem {
  for (let i = 0; i < MAX_DRAWS; i++) {
    const a = rand(101, 799);
    const b = rand(101, 899 - (a - 101));
    if ((a % 10) + (b % 10) < 10 || a + b > 999) continue;
    const far = [
      `A school has ${a} girls and ${b} boys. How many children is that in all?`,
      `You read ${a} pages last month and ${b} pages this month. How many pages did you read?`,
      `A farm picked ${a} apples on Monday and ${b} apples on Tuesday. How many apples were picked?`,
      `A game gives ${a} points for the first level and ${b} points for the second. How many points in all?`,
    ][farIndex % 4]!;
    return { key: a * 1000 + b, near: `${a} + ${b} = ?`, far, answer: a + b };
  }
  throw new Error("blind_check_addition_exhausted");
}

function multiplicationProblem(rand: Rand, farIndex: number): Problem {
  const a = rand(2, 10);
  const b = rand(2, 10);
  const far = [
    `There are ${a} bags with ${b} marbles in each bag. How many marbles in all?`,
    `A garden has ${a} rows of ${b} flowers. How many flowers are there?`,
    `Each of ${a} friends has ${b} stickers. How many stickers do they have together?`,
    `A box holds ${a} packs of ${b} crayons. How many crayons are in the box?`,
  ][farIndex % 4]!;
  return { key: a * 11 + b, near: `${a} × ${b} = ?`, far, answer: a * b };
}

function divisionProblem(rand: Rand, farIndex: number): Problem {
  const d = rand(2, 10);
  const q = rand(2, 10);
  const n = d * q;
  const far = [
    `${n} cookies are shared equally by ${d} friends. How many cookies does each friend get?`,
    `${n} chairs are put in ${d} equal rows. How many chairs are in each row?`,
    `A teacher puts ${n} pencils into ${d} cups, the same number in each. How many pencils go in each cup?`,
    `${n} stickers go on ${d} pages, the same number on each page. How many stickers are on each page?`,
  ][farIndex % 4]!;
  return { key: d * 11 + q, near: `${n} ÷ ${d} = ?`, far, answer: q };
}

function tensProblem(rand: Rand, farIndex: number): Problem {
  const a = rand(2, 9);
  const m = rand(1, 9) * 10;
  const far = [
    `There are ${a} boxes with ${m} crayons in each box. How many crayons in all?`,
    `A bus has ${m} seats. How many seats are on ${a} buses?`,
    `You save ${m} cents each day for ${a} days. How many cents did you save?`,
    `Each shelf holds ${m} books. How many books fit on ${a} shelves?`,
  ][farIndex % 4]!;
  return { key: a * 10 + m / 10, near: `${a} × ${m} = ?`, far, answer: a * m };
}

function areaProblem(rand: Rand, farIndex: number): Problem {
  const l = rand(2, 12);
  const w = rand(2, 12);
  const far = [
    `A garden is ${l} feet long and ${w} feet wide. How many square feet of garden is that?`,
    `A rug is ${l} feet long and ${w} feet wide. How many square feet does it cover?`,
    `A wall of tiles is ${l} tiles long and ${w} tiles tall. How many tiles are on the wall?`,
    `A poster is ${l} inches long and ${w} inches wide. What is its area in square inches?`,
  ][farIndex % 4]!;
  return { key: l * 13 + w, near: `A rectangle is ${l} units long and ${w} units wide. What is its area in square units?`, far, answer: l * w };
}

const clock = (minutes: number) => `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;

function elapsedProblem(rand: Rand, farIndex: number): Problem {
  const start = rand(1, 10) * 60 + rand(0, 11) * 5;
  const length = rand(2, 11) * 5;
  const end = start + length;
  const far = [
    `A movie starts at ${clock(start)} and ends at ${clock(end)}. How many minutes long is it?`,
    `Soccer practice goes from ${clock(start)} to ${clock(end)}. How many minutes is practice?`,
    `You start reading at ${clock(start)} and stop at ${clock(end)}. How many minutes did you read?`,
    `The bus leaves at ${clock(start)} and gets to school at ${clock(end)}. How many minutes is the ride?`,
  ][farIndex % 4]!;
  // TUTOR-05: the lane rides on the start hour, never the length or the minutes (start * 100 + length filtered on the
  // length alone, so a check could only have 2 or 3 different answers). Same problem, same key; every length and every
  // minute can come up in every lane, so any length can cross the hour.
  return { key: length * 100000 + (start % 60) * 100 + Math.floor(start / 60), near: `From ${clock(start)} to ${clock(end)} is how many minutes?`, far, answer: length, crosses: Math.floor(end / 60) !== Math.floor(start / 60) };
}

const MAKERS: Partial<Record<BlindCheckSkill, (rand: Rand, farIndex: number) => Problem>> = {
  "three-digit-addition": additionProblem,
  "multiplication-facts": multiplicationProblem,
  "division-facts": divisionProblem,
  "multiply-by-tens": tensProblem,
  "area-of-rectangles": areaProblem,
  "elapsed-time": elapsedProblem,
};

function draftsFor(skill: BlindCheckSkill, seed: string, lane: number): Draft[] {
  const rand = makeRandom(hashSeed(seed));
  return skill === "rounding" ? roundingItems(rand, lane) : skill === "three-digit-subtraction" ? subtractionItems(rand, lane) : laneItems(rand, lane, MAKERS[skill]!, skill === "elapsed-time");
}

export function generateBlindCheck(input: { childId: string; skill: BlindCheckSkill; checkpoint: BlindCheckpoint }): BlindCheck {
  const lane = BLIND_CHECKPOINTS.indexOf(input.checkpoint);
  const drafts = draftsFor(input.skill, `${input.childId}|${input.skill}|${input.checkpoint}`, lane);
  return {
    childId: input.childId,
    skill: input.skill,
    checkpoint: input.checkpoint,
    items: drafts.map((draft, index) => ({ id: `${input.skill}:${input.checkpoint}:${index + 1}`, skill: input.skill, ...draft })),
  };
}

const FRESH_ROUNDS = 40;
/** How far the search goes on for a question that is not one she missed (Law 2: bounded). */
const LAST_ROUNDS = 400;

/** One fact, whichever way round it is written (TUTOR-02): the numbers of a prompt, sorted, so 3 × 7 and 7 × 3 are the same. */
export const factKey = (prompt: string): string => (prompt.match(/\d+/g) ?? []).map(Number).sort((a, b) => a - b).join(",");

/**
 * The draft for one slot (0-5 drill, 6-9 word problems) whose fact is not in `seenKeys`, over a bounded number of seeded
 * rounds. A skill with too few facts left reuses a fact (`reused`; the caller counts and logs it), but never an exact
 * question in `never` (the ones she missed on a test). `repeated` = even that could not be kept: every question the
 * rounds could write was in `never`. It is counted on its own and logged as an error by the caller, never hidden.
 */
function freshDraft(skill: BlindCheckSkill, seed: string, slot: number, seenKeys: ReadonlySet<string>, never: ReadonlySet<string>): { draft: Draft; reused: boolean; repeated: boolean } {
  let spare: Draft | null = null;
  let last: Draft | null = null;
  for (let round = 0; round < LAST_ROUNDS && !(round >= FRESH_ROUNDS && spare); round++) {
    last = draftsFor(skill, `${seed}|${round}`, round % 4)[slot]!;
    if (never.has(last.prompt)) continue;
    if (!seenKeys.has(factKey(last.prompt))) return { draft: last, reused: false, repeated: false };
    spare = last;
  }
  return spare ? { draft: spare, reused: true, repeated: false } : { draft: last!, reused: true, repeated: true };
}

const NONE: ReadonlySet<string> = new Set();

/**
 * TUTOR-01: a check that is not one of the first run's day 0/7/14/30 checks (a mastery test, a retention check, any check
 * of a later run). Written by code, never by a tutor. Same shape as a blind check (6 drill, 4 word problems), and every
 * item is a fact she has not met (`seen`: the prompts of her earlier checks and practice on this skill), when the skill has
 * that many; a reused fact is counted (`reused`). No item is a question in `never` or one already in this check.
 */
export function generateFreshCheck(input: { childId: string; skill: BlindCheckSkill; checkpoint: CheckpointId; seen: ReadonlySet<string>; never?: ReadonlySet<string> }): { items: BlindCheckItem[]; reused: number; repeated: number } {
  const keys = new Set([...input.seen].map(factKey));
  const never = new Set(input.never ?? NONE);
  let reused = 0;
  let repeated = 0;
  const drafts = Array.from({ length: 10 }, (_, slot) => {
    // The same seeds as before TUTOR-02, so a test she is partway through keeps its questions.
    const got = freshDraft(input.skill, `${input.childId}|${input.skill}|${input.checkpoint}`, slot, keys, never);
    if (got.reused) reused += 1;
    if (got.repeated) repeated += 1;
    keys.add(factKey(got.draft.prompt));
    never.add(got.draft.prompt);
    return got.draft;
  });
  return { items: drafts.map((draft, index) => ({ id: `${input.skill}:${input.checkpoint}:${index + 1}`, skill: input.skill, ...draft })), reused, repeated };
}

/** TUTOR-02: one practice question of a type (slot), written by code on numbers she has not met; `tag` names its place. */
export function practiceDraft(input: { childId: string; skill: BlindCheckSkill; tag: string; slot: number; seen: ReadonlySet<string>; never?: ReadonlySet<string> }): { prompt: string; transfer: "near" | "far"; answer: number; reused: boolean; repeated: boolean } {
  const got = freshDraft(input.skill, `${input.childId}|${input.skill}|practice|${input.tag}`, input.slot, new Set([...input.seen].map(factKey)), input.never ?? NONE);
  return { ...got.draft, reused: got.reused, repeated: got.repeated };
}

export function gradeBlindAnswer(item: Pick<BlindCheckItem, "answer">, response: string): boolean {
  const cleaned = response.replace(/[$,\s]/g, "");
  if (!/^-?\d+$/.test(cleaned)) return false;
  return Number(cleaned) === item.answer;
}

// ---- BONUS-02: transfer checks after an urgent lesson. Written by code, never by a tutor; numbers she has never seen. ----

export const TRANSFER_SKILLS = ["division-rules"] as const;
export type TransferSkill = (typeof TRANSFER_SKILLS)[number];
export type TransferRule = "n/n" | "n/1" | "0/n" | "n/?=n" | "huge n/n" | "0/huge";
export type TransferItem = { id: string; skill: TransferSkill; rule: TransferRule; transfer: "near" | "far"; prompt: string; answer: number };

/** Large numbers for the rule at scale (owner, 12/12: the rule must hold for a million too). Answers stay 0 or 1. */
const HUGE = [1000000, 2000000, 3000000, 5000000, 10000000, 100000, 250000, 500000, 750000, 600000, 90000, 20000, 75000, 8000, 5000, 4000];
const SHARES = ["bags", "boxes", "plates", "baskets", "jars"];
const withCommas = (n: number) => n.toLocaleString("en-US");

export function isTransferSkill(value: unknown): value is TransferSkill {
  return typeof value === "string" && (TRANSFER_SKILLS as readonly string[]).includes(value);
}

/**
 * Six items, one per rule: n÷n, n÷1, 0÷n (in words), n÷?=n, a huge n÷n, and 0÷huge. Every number above 1 is one she
 * has never seen (seenNumbers), and none repeats inside the check. Same seed, same items.
 */
export function generateTransferCheck(input: { seed: string; checkId: string; skill: TransferSkill; seenNumbers: ReadonlySet<number> }): TransferItem[] {
  const rand = makeRandom(hashSeed(input.seed));
  const used = new Set<number>();
  const open = (n: number) => !input.seenNumbers.has(n) && !used.has(n);
  // A few seeded draws, then every number in the range in order, then the next wider range (all bounded).
  const fresh = (...ranges: Array<[number, number]>) => {
    for (const [min, max] of ranges) {
      for (let i = 0; i < 200; i++) {
        const n = rand(min, max);
        if (open(n)) { used.add(n); return n; }
      }
      for (let n = min; n <= max; n++) if (open(n)) { used.add(n); return n; }
    }
    throw new Error(`transfer_check_draw_exhausted ranges=${ranges.map(([a, b]) => `${a}-${b}`).join(",")}`);
  };
  const freshHuge = () => {
    const pool = HUGE.filter(open);
    if (pool.length) {
      const n = pool[rand(0, pool.length - 1)]!;
      used.add(n);
      return n;
    }
    for (let k = 2; k <= 999; k++) if (open(k * 1000)) { used.add(k * 1000); return k * 1000; }
    throw new Error("transfer_check_huge_exhausted");
  };
  const a = fresh([2, 99], [100, 999], [1000, 9999]);
  const b = fresh([11, 999], [1000, 9999]);
  const c = fresh([2, 30], [31, 99], [100, 999], [1000, 9999]);
  const d = fresh([11, 999], [1000, 9999]);
  const h1 = freshHuge();
  const h2 = freshHuge();
  const drafts: Array<Omit<TransferItem, "id" | "skill">> = [
    { rule: "n/n", transfer: "near", prompt: `${a} ÷ ${a} = ?`, answer: 1 },
    { rule: "n/1", transfer: "near", prompt: `${b} ÷ 1 = ?`, answer: b },
    { rule: "0/n", transfer: "far", prompt: `There are 0 muffins to share into ${c} ${SHARES[rand(0, SHARES.length - 1)]}. How many muffins go in each one?`, answer: 0 },
    { rule: "n/?=n", transfer: "near", prompt: `${d} ÷ ? = ${d}`, answer: 1 },
    { rule: "huge n/n", transfer: "near", prompt: `${withCommas(h1)} ÷ ${withCommas(h1)} = ?`, answer: 1 },
    { rule: "0/huge", transfer: "near", prompt: `0 ÷ ${withCommas(h2)} = ?`, answer: 0 },
  ];
  return drafts.map((draft, index) => ({ id: `${input.skill}:${input.checkId}:${index + 1}`, skill: input.skill, ...draft }));
}
