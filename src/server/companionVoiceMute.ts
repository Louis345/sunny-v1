/**
 * What a child can say to end her companion's talk without an AI call: the code word that mutes her (2026-12-27) and a
 * bare stop that ends one reply. Both take the session; session-manager.ts keeps one-line hooks.
 */
import { wakeNamesFor } from "../companions/loader";
import { muteRequest } from "../shared/muteWords";
import { isOnlyStopWords } from "../shared/stopWords";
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

/** Her bare stop ends her companion's turn in a game too (a5811f4c did the call screen); it is never a question. */
export function handleBareStop(session: any, transcript: string): boolean {
  const state = session.turnSM.getState();
  if (!isOnlyStopWords(transcript) || !(session.companionPresence === "summoned" || state === "PROCESSING" || state === "SPEAKING")) return false;
  if (TURN_OPEN.includes(state)) session.bargeIn("child_speech");
  session.turnSM.clearPendingTranscript("child_said_stop");
  session.debugRecorder.recordTranscript("user", transcript);
  session.send("final", { text: transcript });
  console.log(` 🎮 [companion] [stopped] [by-child] reason=bare_stop state=${state}`);
  session.voiceLatency?.discardLatest("ignored");
  return true;
}
