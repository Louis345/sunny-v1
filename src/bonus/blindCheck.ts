/**
 * Blind checks for the bonus experiment (bonus-node ticket AC13).
 *
 * Written by code, never by a tutor: neither the Planner nor the bonus tutor writes or sees these items.
 * Same child + skill + checkpoint gives the same items; each checkpoint draws from its own number pool,
 * so no item repeats across day 0, 7, 14 and 30. Each check is 6 near-transfer items (the skill itself,
 * new numbers) and 4 far-transfer items (the skill used inside a word problem).
 */

export const BLIND_CHECK_SKILLS = ["rounding", "three-digit-subtraction"] as const;
export type BlindCheckSkill = (typeof BLIND_CHECK_SKILLS)[number];
export const BLIND_CHECKPOINTS = ["day0", "day7", "day14", "day30"] as const;
export type BlindCheckpoint = (typeof BLIND_CHECKPOINTS)[number];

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

export function generateBlindCheck(input: { childId: string; skill: BlindCheckSkill; checkpoint: BlindCheckpoint }): BlindCheck {
  const lane = BLIND_CHECKPOINTS.indexOf(input.checkpoint);
  const rand = makeRandom(hashSeed(`${input.childId}|${input.skill}|${input.checkpoint}`));
  const drafts = input.skill === "rounding" ? roundingItems(rand, lane) : subtractionItems(rand, lane);
  return {
    childId: input.childId,
    skill: input.skill,
    checkpoint: input.checkpoint,
    items: drafts.map((draft, index) => ({ id: `${input.skill}:${input.checkpoint}:${index + 1}`, skill: input.skill, ...draft })),
  };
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
