/**
 * Full duplex for the companion conversation (owner 12/18), kept out of session-manager.ts (size budget): what the
 * child heard before cutting in, the shadow/live interim rule, turns heard while she talks, and the early-call
 * speculation's start and drop. Each takes the session; session-manager.ts keeps one-line hooks.
 */
import { estimateHeardText, isEchoOfCompanion, shouldBargeIn } from "./companionTurnTaking";
import { speculateCompanionResponse } from "./companion-response-runner";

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

/** Live words while she talks. Same gate as a final transcript; shadow only measures, live may stop her. */
export function duplexInterim(s: any, text: string): void {
  const companionWouldAnswer = s.companionPresence === "summoned" && s.companionInteractionMode === "conversation" && !s.options?.sttOnly && !s.suppressTranscripts;
  if (!companionWouldAnswer || s.turnSM.getState() !== "SPEAKING") return;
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
  const echo = isEchoOfCompanion(transcript, s.turnSM.spokenText());
  console.log(` 🎮 [duplex] [shadow] [turn-heard-while-speaking] kind=${source} echo=${echo} words=${wordCount(transcript)}`);
  return echo || source === "eager";
}

/** Think early: kill switch SUNNY_COMPANION_SPECULATION=off. A newer early turn replaces an older one. */
export function speculateCompanionTurn(s: any, transcript: string): void {
  if (process.env.SUNNY_COMPANION_SPECULATION === "off") return;
  dropCompanionSpeculation(s, "new_early_turn");
  try { s.companionSpeculation = speculateCompanionResponse(s, transcript); }
  catch (error: unknown) { console.error(" 🎮 [speculation] [start] [failed]", error); s.companionSpeculation = null; }
}

export function dropCompanionSpeculation(s: any, reason: string): void {
  s.companionSpeculation?.discard(reason);
  s.companionSpeculation = null;
}
