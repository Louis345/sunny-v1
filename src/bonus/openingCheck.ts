import { key } from "../engine/wordsDue";
import { japaneseCheck } from "./japaneseTrack";

/**
 * The check a tutor door starts with (contract 90, owner 2026-12-28): what can she not do yet, before anything is taught?
 * Words go from easy patterns to hard ones. She spells some, each said in a sentence, and finds some she hears among
 * words that look alike. Each part stops by itself after a few misses. Pure; code marks every answer. The words are
 * ordinary ones written for this check, the same for every child; a word she has met is never asked.
 */
type Band = { pattern: string; /** How many to spell. */ ask: number; spell: [word: string, sentence: string][]; /** Reading cards: the word she hears first, then three that look like it. */ read?: string[][] };
export const CHECK_BANK: readonly Band[] = [
  { pattern: "short vowels, b and d", ask: 1, spell: [["grub", "The bird ate a fat grub."], ["drab", "The gray room looked drab."], ["blob", "A blob of paint fell on the floor."], ["stub", "Keep your ticket stub."]] },
  { pattern: "c, k, ck, sh and ch", ask: 2, spell: [["shrink", "Hot water can shrink a sweater."], ["crunch", "I love the crunch of an apple."], ["sketch", "She drew a quick sketch of her cat."], ["flock", "A flock of birds flew over us."], ["chunk", "He ate a chunk of cheese."]] },
  { pattern: "long vowels", ask: 1, spell: [["float", "Ducks float on the pond."], ["steam", "Steam came out of the kettle."], ["scrape", "Do not scrape your knee."], ["throat", "My throat is sore."], ["greedy", "The greedy dog ate it all."]] },
  { pattern: "er, ir and ur", ask: 2, spell: [["swirl", "Watch the leaves swirl in the wind."], ["blurt", "Try not to blurt out the answer."], ["perch", "The parrot sat on its perch."], ["squirt", "Squirt some soap on the sponge."], ["burst", "The balloon burst."]] },
  { pattern: "double letters", ask: 2, spell: [["drizzle", "There was only a drizzle of rain."], ["clapped", "Everyone clapped at the end."], ["puddle", "She jumped in the puddle."], ["skipping", "They were skipping down the road."], ["wobble", "The table has a wobble."]],
    read: [["paddle", "puddle", "poodle", "pebble"], ["saddle", "sadly", "settle", "sandal"]] },
  { pattern: "sounds like another word", ask: 2, spell: [["whether", "I do not know whether to stay or go."], ["brake", "Press the brake to stop the bike."], ["peace", "The two teams made peace."], ["whole", "He ate the whole pizza."], ["steel", "The bridge is made of steel."]] },
  { pattern: "the quiet vowel in the middle", ask: 2, spell: [["cabinet", "The cups are in the cabinet."], ["hospital", "The nurse works at the hospital."], ["octopus", "An octopus has eight arms."], ["medicine", "The doctor gave me medicine."], ["celebrate", "We will celebrate your birthday."]],
    read: [["clarinet", "cabinet", "climate", "carnival"], ["opposite", "opponent", "apposite", "operate"]] },
  { pattern: "beginnings and endings", ask: 2, spell: [["invention", "The light bulb was a great invention."], ["powerful", "The lion is a powerful animal."], ["misplaced", "I misplaced my keys again."], ["breathless", "Running left her breathless."], ["unbeatable", "Our team was unbeatable."]],
    read: [["invitation", "imitation", "intention", "irritation"], ["protection", "projection", "production", "profession"]] },
  { pattern: "long and tricky", ask: 2, spell: [["mysterious", "A mysterious box was at the door."], ["temperature", "The temperature dropped at night."], ["courageous", "The courageous girl spoke up."], ["ancient", "They found an ancient coin."], ["rhythm", "Clap to the rhythm of the song."]],
    read: [["contagious", "courteous", "continuous", "conscious"], ["enthusiasm", "enormous", "enthusiast", "euphemism"]] },
];

export type OpeningItem = { id: string; kind: "word" | "read" | /** Japanese: one letter, or a word, built from tiles. */ "letter" | "built"; pattern: string; word: string; sentence?: string; choices?: string[] };
export type OpeningAnswer = { id: string; correct: boolean };
/** Starting choices: enough misses to know this part has become too hard for now, few enough that it does not wear her out. */
const MISSES = { word: 5, read: 2, letter: 4, built: 4 } as const;

/** Her check: words she has not met, easy patterns first. */
export function openingItems(met: readonly string[], subject: string): OpeningItem[] {
  if (subject === "japanese") return japaneseCheck();
  const seen = new Set(met.map(key));
  return CHECK_BANK.flatMap(({ pattern, ask, spell, read = [] }) => [
    ...spell.filter(([word]) => !seen.has(word)).slice(0, ask).map(([word, sentence]): OpeningItem => ({ id: word, kind: "word", pattern, word, sentence })),
    ...read.filter(([word]) => !seen.has(word!)).slice(0, 1).map((choices): OpeningItem => ({ id: `read:${choices[0]}`, kind: "read", pattern, word: choices[0]!, choices: [...choices].sort() })),
  ]);
}
/** The same check again, from the ids that were saved. */
export const openingFrom = (ids: readonly string[], subject: string): OpeningItem[] => {
  if (subject === "japanese") return japaneseCheck().filter((row) => ids.includes(row.id));
  const all = new Map(CHECK_BANK.flatMap(({ pattern, spell, read = [] }) => [...spell.map(([word, sentence]): OpeningItem => ({ id: word, kind: "word", pattern, word, sentence })), ...read.map((choices): OpeningItem => ({ id: `read:${choices[0]}`, kind: "read", pattern, word: choices[0]!, choices: [...choices].sort() }))]).map((row) => [row.id, row]));
  return ids.flatMap((id) => all.get(id) ?? []);
};

/** What is still to ask: a part ends when she has missed enough in it. */
export function checkLeft(items: readonly OpeningItem[], answers: readonly OpeningAnswer[]): OpeningItem[] {
  const correct = new Map(answers.map((row) => [row.id, row.correct])), missed = (kind: OpeningItem["kind"]) => items.filter((row) => row.kind === kind && correct.get(row.id) === false).length;
  return items.filter((row) => !correct.has(row.id) && missed(row.kind) < MISSES[row.kind]);
}

/** What she could do, by pattern. A pattern she was never asked is not there: nothing is known about it. */
export function openingResult(items: readonly OpeningItem[], answers: readonly OpeningAnswer[]): { pattern: string; kind: OpeningItem["kind"]; right: number; of: number }[] {
  const correct = new Map(answers.map((row) => [row.id, row.correct])), rows = new Map<string, { pattern: string; kind: OpeningItem["kind"]; right: number; of: number }>();
  for (const { id, kind, pattern } of items) if (correct.has(id)) { const row = rows.get(kind + pattern) ?? { pattern, kind, right: 0, of: 0 }; rows.set(kind + pattern, { ...row, right: row.right + (correct.get(id) ? 1 : 0), of: row.of + 1 }); }
  return [...rows.values()];
}
