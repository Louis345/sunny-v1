import type { WordEntry, Domain, SM2Track } from "../../algorithms/types";

export interface WordBankFile {
  childId: string;
  version: number;
  lastUpdated: string;
  words: WordEntry[];
}

export function createEmptyWordBank(childId: string): WordBankFile {
  return {
    childId,
    version: 1,
    lastUpdated: new Date().toISOString(),
    words: [],
  };
}

export { freshTrack as createFreshSM2Track } from "../../algorithms/spacedRepetition";

export type { WordEntry, Domain, SM2Track };
