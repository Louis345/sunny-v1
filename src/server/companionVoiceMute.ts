/**
 * What a child can say to end her companion's talk without an AI call: the code word that mutes her (2026-12-27) and a
 * stop, which puts her to sleep (contract 93). Both take the session; session-manager.ts keeps one-line hooks.
 */
import { wakeNamesFor } from "../companions/loader";
import { muteRequest } from "../shared/muteWords";
import { stopRequest } from "../shared/stopWords";
import { gameListeningForHerVoice } from "./urgentLearningRuntime";

const TURN_OPEN = ["PROCESSING", "SPEAKING", "CANVAS_PENDING"];

/** "Mute" could be her answer: something on her screen is listening, or "mute" is the word she is working on. */
function couldBeHerAnswer(session: any): boolean {
  const board = session.currentBoardSnapshot;
  if (board?.speechCaptureArmed === true || session.worksheetPlayerState) return true;
  if ([board?.spellingTarget, session.activeWord].some((word) => typeof word === "string" && word.trim().toLowerCase() === "mute")) return true;
  const reading = session.currentCanvasState?.mode === "karaoke" && !session.karaokeReadingComplete;
  return reading || Boolean(gameListeningForHerVoice(session)); // her companion being awake does not make it less of an answer
}

/**
 * The code word. Her screen owns the mute, so this asks it to press its own mute button, and its answer
 * (client_audio_status) is what sets the server: the button, the server and the voice cannot disagree.
 */
export function handleSpokenMute(session: any, transcript: string): boolean {
  const request = muteRequest(transcript, wakeNamesFor(session.companion));
  if (!request || session.bonusCheckOpen === true) return false; // while she works on her own her companion is silent already
  const state = session.turnSM.getState(), talking = TURN_OPEN.includes(state);
  if (!request.named) {
    const awake = session.companionPresence === "summoned" && session.tutorVisit !== true;
    const ignored = couldBeHerAnswer(session) ? "could_be_her_answer" : !awake && !talking ? "nobody_is_talking" : null;
    if (ignored) {
      console.log(` 🎮 [companion-mute] [code-word] [ignored] reason=${ignored}`);
      return false;
    }
  }
  // A test word or a game's own line still plays while muted, so only her companion's own turn is cut off.
  if (talking && !session.activeGameNarrationRequestId && !session.pendingGameNarrationPlayback) session.bargeIn("child_speech");
  session.turnSM.clearPendingTranscript("child_said_mute");
  session.debugRecorder.recordTranscript("user", transcript);
  session.send("final", { text: transcript });
  session.send("companion_mute", { by: "code_word" });
  console.log(` 🎮 [companion-mute] [code-word] [sent-to-screen] state=${state}`);
  session.voiceLatency?.discardLatest("ignored");
  return true;
}

/** A stop is her answer when it is the very word she is working on. */
const isHerWord = (session: any, text: string) => [session.currentBoardSnapshot?.spellingTarget, session.activeWord]
  .some((word) => typeof word === "string" && word.trim().toLowerCase() === text.toLowerCase().replace(/[^\p{L}]/gu, ""));
const stopKind = (session: any, text: string) => (isHerWord(session, text) ? null : stopRequest(text, wakeNamesFor(session.companion)));
/** The companion has the floor, and what plays is hers: a test word or a lesson's own line is never cut. */
const hasTheFloor = (session: any) => (session.turnSM.getState() === "LOADING" || TURN_OPEN.includes(session.turnSM.getState()))
  && !session.activeGameNarrationRequestId && !session.pendingGameNarrationPlayback;

const SILENCE_CHECK_MS = 30_000;
/** Cuts her now, and looks again in 30 seconds: the two numbers contract 93 is measured by. */
function cutHerVoice(session: any, heard: "live" | "turn"): void {
  const at = Date.now();
  console.log(` 🎮 [companion] [stopped] [by-child] heard=${heard} state=${session.turnSM.getState()} silent_ms=${at - (session.childSpeechStartedAt || at)}`);
  session.bargeIn("child_speech");
  clearTimeout(session.stopCheckTimer);
  session.stopCheckTimer = setTimeout(() => {
    const spoke = (session.companionSpokeAt ?? 0) > at;
    console.log(` 🎮 [companion] [stop-check] [${!spoke ? "silent" : session.companionRest ? "spoke-uncalled" : "called-back"}] after_ms=${SILENCE_CHECK_MS}`);
  }, SILENCE_CHECK_MS);
  session.stopCheckTimer.unref?.();
}

/** Live words: a stop cuts her voice before the sentence is over. What it asked for is settled when the turn ends. */
export function stopOnLiveWords(session: any, text: string): boolean {
  if (session.options?.sttOnly || !hasTheFloor(session) || !stopKind(session, text)) return false;
  // Her own voice through the speakers: the same words, in the same order, in what she just said.
  const flat = (words: string) => ` ${words.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
  if (flat(session.turnSM.spokenText()).includes(flat(text))) return false;
  cutHerVoice(session, "live");
  session.companionRest ??= "until_next_words";
  return true;
}

/**
 * Her stop, or her goodbye (`dismissed`), at the end of a turn: on a board, in a game and at a tutor door. It is never a
 * question. After "wait" her next words are heard; after any other she is asleep until she is called or tapped.
 */
export function handleStop(session: any, transcript: string, dismissed: boolean): boolean {
  if (session.bonusCheckOpen === true) return false;
  const kind = dismissed ? "stop" : stopKind(session, transcript), talking = hasTheFloor(session);
  if (!kind || !(dismissed || talking || session.companionPresence === "summoned")) {
    if (session.companionRest === "until_next_words") session.companionRest = null; // these are her next words
    return false;
  }
  if (talking) cutHerVoice(session, "turn");
  session.turnSM.clearPendingTranscript("child_said_stop");
  clearTimeout(session.heldThought?.timer);
  session.heldThought = null;
  session.companionRest = kind === "wait" ? "until_next_words" : "until_called";
  if (kind === "stop") session.setCompanionPresence("collapsed", "voice");
  session.debugRecorder.recordTranscript("user", transcript);
  session.send("final", { text: transcript });
  console.log(` 🎮 [companion] [quiet] [${session.companionRest}] talking=${talking}`);
  session.voiceLatency?.discardLatest("ignored");
  return true;
}

/** After a stop only her name or her tap wakes her: a screen that opens her door, or a pet she caught, does not. */
export function staysAsleep(session: any, reason: string): boolean {
  if (session.companionRest !== "until_called" || reason === "read_instruction") return false; // a lesson's line read to her
  if (reason === "voice" || reason === "tap") {
    session.companionRest = null;
    console.log(` 🎮 [companion] [quiet] [over] by=${reason}`);
    return false;
  }
  session.send("companion_presence", { state: "collapsed", reason, resting: true });
  console.log(` 🎮 [companion-presence] [summoned] [held] reason=child_said_stop from=${reason}`);
  return true;
}

/** The same rule for a reply: one the screen asked for does not start. */
export function replyHeldByStop(session: any, source: "user" | "system"): boolean {
  const readingToHer = session.companionPresence === "summoned" && session.companionInteractionMode === "activity_help";
  return source === "system" && Boolean(session.companionRest) && !readingToHer;
}
