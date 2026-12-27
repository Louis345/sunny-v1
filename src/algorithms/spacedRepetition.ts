import type {
  SM2Track,
  SM2Params,
  ChildQuality,
  WordEntry,
  Domain,
  AttemptInput,
} from "./types";
import { familyDay } from "../utils/familyCalendar";

export const SM2_DEFAULTS: SM2Params = { defaultEasinessFactor: 2.5, minEasinessFactor: 1.3, intervalModifier: 1.0, maxNewWordsPerSession: 5, maxReviewWordsPerSession: 12 };

export const freshTrack = (today: string): SM2Track => ({
  quality: 0, easinessFactor: SM2_DEFAULTS.defaultEasinessFactor, interval: 0, repetition: 0, nextReviewDate: today, lastReviewDate: today,
  scaffoldLevel: 0, history: [], mastered: false, regressionCount: 0,
});

/**
 * The one spacing engine: homework words and facts, and what comes back behind every tutor door (contract 85).
 * A right answer before its review is due proves nothing about remembering, so it never makes the wait longer.
 */
export function computeSM2(
  track: SM2Track,
  quality: ChildQuality,
  params: SM2Params,
  today: string = familyDay(new Date()),
): SM2Track {
  if (quality >= 3 && track.interval > 0 && track.nextReviewDate > today) return { ...track, quality, lastReviewDate: today };
  let { easinessFactor, interval, repetition, mastered, masteredDate, regressionCount } = track;

  // EF update (standard SM-2 formula)
  easinessFactor = easinessFactor + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02));
  easinessFactor = Math.max(params.minEasinessFactor, easinessFactor);

  if (quality < 3) {
    if (mastered) {
      // Regression: mastered word fails. Don't reset to 1 — demoralizing.
      interval = Math.max(1, Math.floor(interval / 4));
      mastered = false;
      regressionCount++;
    } else {
      repetition = 0;
      interval = 1;
    }
  } else {
    if (repetition === 0) {
      interval = 1;
    } else if (repetition === 1) {
      interval = 4; // Child-adapted: 4 not 6
    } else {
      interval = Math.round(interval * easinessFactor * params.intervalModifier);
    }
    repetition++;
  }

  interval = Math.min(interval, 60);

  if (!mastered && interval > LONG_WAIT) {
    mastered = true;
    masteredDate = today;
  }

  const nextReviewDate = addDays(today, interval);

  return {
    quality,
    easinessFactor,
    interval,
    repetition,
    nextReviewDate,
    lastReviewDate: today,
    scaffoldLevel: track.scaffoldLevel,
    history: track.history,
    mastered,
    masteredDate,
    regressionCount,
  };
}

/** Mastered here means remembered after a wait of more than this many days. */
const LONG_WAIT = 21;

/** When something comes back, from her tries on her own in order: kept once she had it right after a long wait. */
export function reviewSchedule(tries: readonly { day: string; correct: boolean }[]): { wait: number; dueOn?: string; kept: boolean } {
  let track = freshTrack(tries[0]?.day ?? ""), kept = false;
  for (const { day, correct } of tries) {
    kept = correct && (kept || (track.interval > LONG_WAIT && day >= track.nextReviewDate));
    track = computeSM2(track, correct ? 5 : 0, SM2_DEFAULTS, day);
  }
  return { wait: track.interval, kept, ...(kept ? {} : { dueOn: track.nextReviewDate }) };
}

export function getWordsDueForReview(
  wordBank: WordEntry[],
  domain: Domain,
  today: string,
  mood?: "energetic" | "neutral" | "fatigued",
): WordEntry[] {
  return wordBank.filter((entry) => {
    const track = entry.tracks[domain];
    if (!track) return false;
    if (track.nextReviewDate > today) return false;
    if (mood === "fatigued" && track.interval < 3) return false;
    return true;
  });
}

/** Hardest reviews first (lowest easiness factor) for session scheduling. */
export function sortDueWordEntriesByEasinessAscending(
  entries: WordEntry[],
  domain: Domain,
): WordEntry[] {
  return [...entries].sort((a, b) => {
    const ea = a.tracks[domain]?.easinessFactor ?? 2.5;
    const eb = b.tracks[domain]?.easinessFactor ?? 2.5;
    return ea - eb;
  });
}

export function getNewWordsForSession(
  wordBank: WordEntry[],
  domain: Domain,
  wilsonStep: number,
  maxNew: number,
): WordEntry[] {
  const candidates = wordBank.filter((entry) => {
    if (entry.tracks[domain]) return false;
    if (entry.wilsonStep !== undefined && entry.wilsonStep !== wilsonStep) return false;
    return true;
  });
  return candidates.slice(0, maxNew);
}

export function computeQualityFromAttempt(attempt: AttemptInput): ChildQuality {
  if (attempt.correct) {
    if (attempt.scaffoldLevel === 0) return 5;
    if (attempt.scaffoldLevel === 1) return 4;
    return 3;
  }
  if (attempt.scaffoldLevel > 0) return 2;
  return 0;
}

function addDays(isoDate: string, days: number): string {
  const d = new Date(isoDate + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
