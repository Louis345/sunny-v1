import type { CurrentBoardSnapshot } from "./currentBoardSnapshot";
import type { SpellingAssessmentState } from "./game-event-handler";
import type { CompanionHelpTarget } from "./urgentLearningSupport";
import { recordPresentedAudio, withOriginalSpellingChart } from "../chart/spelling/originalResponses";

/** Help binds to the actual item; practice can receive teaching before response entry. */
export function snapshotOnSpellingItem(assessment: SpellingAssessmentState, snapshot: CurrentBoardSnapshot | null): boolean {
  return snapshot?.itemId === assessment.itemId
    && (snapshot.phase === "response" || assessment.instrument === "practice" && ["flash", "presentation", "playing", "feedback"].includes(snapshot.phase ?? ""));
}

/**
 * True when Elli's reply gives the word's spelling: spelled letters ("n, i, g"),
 * chunks that rebuild it ("Li... ght"), any named letter that is in it ("a C",
 * "two L's"), or a part of it ("rain" in raincoat). Saying the whole word is a
 * replay, not help. Contractions ("don't", "it's") are words, not letters.
 */
export function replyGivesSpelling(reply: string, word: string): boolean {
  const target = word.normalize("NFC").toLowerCase().replace(/[^a-z]/g, "");
  const tokens = reply.normalize("NFC").toLowerCase()
    .replace(/\b([a-z]+)['’]([a-z]+)/g, (_, base: string, tail: string) => base.length === 1 && tail === "s" ? base : " ")
    .match(/[a-z]+/g) ?? [];
  if (!target) return false;
  for (let start = 0; start < tokens.length; start++) {
    let joined = tokens[start]!;
    for (let end = start + 1; end < tokens.length && joined.length < target.length; end++) {
      joined += tokens[end];
      if (joined === target) return true;
    }
  }
  for (let start = 0; start < tokens.length; start++) {
    let run = "";
    for (let end = start; end < tokens.length && tokens[end]!.length === 1; end++) run += tokens[end];
    if (run.length >= 2 && !/^[ai]+$/.test(run) && target.includes(run)) return true;
  }
  return tokens.some((token, index) => {
    if (token.length >= 3) return token !== target && target.includes(token);
    if (token.length !== 1 || !target.includes(token)) return false;
    // "a" and "i" are also plain words: they count only where they are named as letters.
    const before = tokens[index - 1] ?? "";
    return !"ai".includes(token) || before === "an" || before === "letter"
      || (before === "with" && (target.startsWith(token) || target.endsWith(token)));
  });
}

export function markCurrentSpellingSupport(assessment: SpellingAssessmentState | undefined, snapshot: CurrentBoardSnapshot | null): boolean {
  const matches = Boolean(assessment && snapshotOnSpellingItem(assessment, snapshot));
  if (matches && assessment && !assessment.supportIds.length) {
    assessment.supportIds.push(`support:${snapshot!.sessionId}:${assessment.itemId}`);
    console.log(` 🎮 [spelling-assessment] [support] [recorded] item=${assessment.itemId}`);
  }
  return matches;
}

/** A reply's help target (review M1): the open item, plus the spelling item open when the turn started. */
export type SpokenHelpTarget = CompanionHelpTarget & { spelling?: { assessment: SpellingAssessmentState; snapshot: CurrentBoardSnapshot | null } };

/** The words spoken so far assist the spelling item open when she asked, only when they give its spelling (or it is practice). */
export function markSpokenSpellingSupport(word: SpokenHelpTarget["spelling"], spoken: string, current: CurrentBoardSnapshot | null): void {
  if (word && (word.assessment.instrument === "practice" || replyGivesSpelling(spoken, word.assessment.word)))
    markCurrentSpellingSupport(word.assessment, current?.itemId === word.assessment.itemId ? current : word.snapshot);
}

/** She asked for help on the word on screen (contract 54): record it as helped now, whatever the companion then
 * says, and let the companion teach that word. Returns whether help was granted. */
export function grantSpellingHelpOnRequest(assessment: SpellingAssessmentState | undefined, snapshot: CurrentBoardSnapshot | null): boolean {
  if (!assessment || !snapshot || snapshot.itemId !== assessment.itemId) return false;
  if (!assessment.supportIds.length) assessment.supportIds.push(`support:${snapshot.sessionId}:${assessment.itemId}`);
  assessment.helpRequested = true;
  if (snapshot.spellingTarget) snapshot.spellingSupportMode = "pronunciation_model";
  console.log(` 🎮 [spelling-assessment] [help-on-request] [granted] item=${assessment.itemId} recorded=assisted`);
  return true;
}

/** Typed audio receipt is separate from responses, engagement and academic conclusions. */
export function recordSpellingAudio(childId: string, sessionId: string, assessment: SpellingAssessmentState, playbackId: string, rates: unknown, delivered: boolean): void {
  if (delivered) assessment.lastStimulusRates = Array.isArray(rates) && rates.length ? [...rates] as number[] : null;
  if (!assessment.chartItemId) { console.log(" 🎮 [spelling-audio] [record] [unavailable] reason=typed_presentation_unavailable"); return; }
  try {
  const recorded = withOriginalSpellingChart(childId, db => recordPresentedAudio(db, {
    sessionId, itemId: assessment.chartItemId!, playbackId, delivered,
    speechRates: Array.isArray(rates) && rates.length ? rates as number[] : null,
  }));
  if (!recorded) console.log(" 🎮 [spelling-audio] [record] [unavailable] reason=typed_chart_inactive");
  } catch(error) { console.error(" 🎮 [spelling-audio] [record] [failed]",error); }
}
