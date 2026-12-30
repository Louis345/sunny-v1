/**
 * Full duplex for the companion conversation (owner 12/18), kept out of session-manager.ts (size budget): what the
 * child heard before cutting in, the shadow/live interim rule, turns heard while she talks, and the early-call
 * speculation's start and drop. Each takes the session; session-manager.ts keeps one-line hooks.
 */
import { wakeNamesFor } from "../companions/loader";
import { PRE_AUDIO_RESTART_LIMIT, estimateHeardText, isBackchannel, isEchoOfCompanion, normalizeUtterance, preAudioSpeechAction, shouldBargeIn } from "./companionTurnTaking";
import { speculateCompanionResponse } from "./companion-response-runner";
import { stopOnLiveWords } from "./companionVoiceMute";
import { stopRequest } from "../shared/stopWords";

const wordCount = (text: string) => text.trim().split(/\s+/).filter(Boolean).length;

/** The browser started playing a reply (client_audio_status playback_started). */
export function notePlaybackStarted(s: any, requestId: unknown, now = Date.now()): void {
  if (typeof requestId !== "string" || !requestId.startsWith("companion:")) return;
  s.companionPlayback = { requestId, startedAt: now };
}

/** What the child most likely heard of her current reply before cutting in (estimate, never more than was played). */
export function heardCompanionText(s: any, now = Date.now()): string {
  const sent: string = s.turnSM.spokenText();
  const delivered = s.ttsBridge?.deliveredAudio?.();
  const playback = s.companionPlayback;
  // No voice on this session: her words were only on screen, so she saw all that was sent.
  if (!delivered) return sent;
  if (!playback || delivered.requestId !== playback.requestId) {
    console.log(` 🎮 [barge-in] [heard] [none] reason=no_playback sent_words=${wordCount(sent)}`);
    return "";
  }
  const heard = estimateHeardText(sent, { playedMs: now - playback.startedAt, deliveredMs: delivered.ms, speechRate: s.ttsBridge?.getSpeechRate?.() });
  console.log(` 🎮 [barge-in] [heard] [estimated] heard_words=${wordCount(heard)} sent_words=${wordCount(sent)} played_ms=${now - playback.startedAt} delivered_ms=${delivered.ms}`);
  return heard;
}

/** The speech service ends a turn by itself after 5 s of silence, so by now nothing more is coming. */
const NOTHING_FOLLOWED_MS = 6_000;

/**
 * She paused, her companion began a reply, and she goes on before any of it is heard: the reply is dropped and what she
 * said waits for the rest, so one thought gets one answer. At most PRE_AUDIO_RESTART_LIMIT times for one thought.
 */
function holdForTheRest(s: any, text: string): void {
  if (s.heldThought) return waitForTheRest(s);
  // A judged spelling try is sent as "[verdict]", a blank line, and then her words.
  const first: string | undefined = s.inFlightReply?.split("\n\n").pop();
  if (!first || s.preAudioRestarts >= PRE_AUDIO_RESTART_LIMIT || s.activeGameNarrationRequestId || s.pendingGameNarrationPlayback) return;
  const state = s.turnSM.getState();
  if (state !== "LOADING" && state !== "PROCESSING") return;
  // The same turn can come again, whole or growing; only what is new counts.
  const [before, now] = [normalizeUtterance(first), normalizeUtterance(text)];
  const added = now.startsWith(before) ? now.slice(before.length) : before.startsWith(now) ? "" : now;
  if (!added.trim() || isBackchannel(added) || preAudioSpeechAction({ transcript: added, inFlightRequest: first, restarts: 0, wakeNames: wakeNamesFor(s.companion) }) === "repeat") return;
  s.preAudioRestarts += 1;
  console.log(` 🎮 [turn-taking] [hold] [waiting-for-the-rest] hold=${s.preAudioRestarts} state=${state} first_words=${wordCount(first)}`);
  s.inFlightReply = null; // not a cut-off exchange: it comes back as one turn
  s.bargeIn("child_speech");
  s.heldThought = { text: first };
  waitForTheRest(s);
}

function waitForTheRest(s: any): void {
  clearTimeout(s.heldThought.timer);
  s.heldThought.timer = setTimeout(() => {
    const text = s.heldThought?.text;
    if (!text || s.isEnding) return;
    s.heldThought = null;
    console.log(" 🎮 [turn-taking] [hold] [nothing-followed] answering=first_part");
    s.handleEndOfTurn(text, true).catch((error: unknown) => console.error(" 🎮 [turn-taking] [hold] [failed]", error));
  }, NOTHING_FOLLOWED_MS);
}

const joined = (first: string, rest: string) => (normalizeUtterance(rest).startsWith(normalizeUtterance(first)) ? rest : `${first} ${rest}`);

/** The rest of a held thought arrived: both parts are one turn. */
export function joinHeldThought(s: any, transcript: string): string {
  if (!s.heldThought) return transcript;
  const { text, timer } = s.heldThought;
  clearTimeout(timer);
  s.heldThought = null;
  console.log(` 🎮 [turn-taking] [hold] [joined] words=${wordCount(text)}+${wordCount(transcript)}`);
  return joined(text, transcript);
}

/** Live words. A stop cuts her at once, in every mode; words before her reply is heard hold it; while she talks, shadow only measures and live may stop her. */
export function duplexInterim(s: any, text: string): void {
  if (stopOnLiveWords(s, text)) return;
  const companionWouldAnswer = s.companionPresence === "summoned" && s.companionInteractionMode === "conversation" && !s.options?.sttOnly && !s.suppressTranscripts;
  if (!companionWouldAnswer) return;
  if (s.turnSM.getState() !== "SPEAKING") return holdForTheRest(s, text);
  const companionSpoken: string = s.turnSM.spokenText();
  const wouldBargeIn = shouldBargeIn({ interim: text, companionSpoken, speakingForMs: Date.now() - s.speakingStartedAt });
  if (s.duplexMode === "shadow") {
    // Counts only; no child words in the log.
    console.log(` 🎮 [duplex] [shadow] [interim] would_barge_in=${wouldBargeIn} echo=${isEchoOfCompanion(text, companionSpoken)} words=${wordCount(text)}`);
    return;
  }
  if (wouldBargeIn) s.bargeIn("child_speech");
}

/**
 * Shadow: a turn heard while her voice plays is measured. Her own echo, and any early end-of-turn, stop here (true);
 * a final turn of real words goes on to the old path, which saves it and answers once she finishes.
 */
export function shadowStopsTurnHeardWhileSpeaking(s: any, transcript: string, source: "eager" | "final"): boolean {
  if (s.duplexMode !== "shadow" || s.turnSM.getState() !== "SPEAKING") return false;
  // A finished stop is hers even when the companion used the same words.
  if (source === "final" && stopRequest(transcript, wakeNamesFor(s.companion))) return false;
  const echo = isEchoOfCompanion(transcript, s.turnSM.spokenText());
  console.log(` 🎮 [duplex] [shadow] [turn-heard-while-speaking] kind=${source} echo=${echo} words=${wordCount(transcript)}`);
  return echo || source === "eager";
}

/** Think early: kill switch SUNNY_COMPANION_SPECULATION=off. A newer early turn replaces an older one. */
export function speculateCompanionTurn(s: any, transcript: string): void {
  if (process.env.SUNNY_COMPANION_SPECULATION === "off") return;
  dropCompanionSpeculation(s, "new_early_turn");
  try { s.companionSpeculation = speculateCompanionResponse(s, s.heldThought ? joined(s.heldThought.text, transcript) : transcript); }
  catch (error: unknown) { console.error(" 🎮 [speculation] [start] [failed]", error); s.companionSpeculation = null; }
}

export function dropCompanionSpeculation(s: any, reason: string): void {
  s.companionSpeculation?.discard(reason);
  s.companionSpeculation = null;
}
