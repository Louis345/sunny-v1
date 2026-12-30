/**
 * A bare stop: she only told the companion to stop or wait (Ila 11/22: "she doesn't listen when I say stop"). One rule for
 * the call screen (web callTurnFloor) and for her companion in a game (session-manager): her turn ends the companion's,
 * and a bare stop is never sent to the companion as a question.
 */
const STOP_WORDS = new Set(["stop", "wait", "pause", "shh", "shhh", "hush", "quiet", "enough", "hold", "on", "be", "please", "okay", "ok", "no", "hey", "um", "uh", "it", "just", "talking"]);
const STOP_CORE = new Set(["stop", "wait", "pause", "shh", "shhh", "hush", "quiet", "enough", "hold"]);

export function isOnlyStopWords(text: string): boolean {
  const words = text.toLowerCase().replace(/[^a-z\s']/g, " ").split(/\s+/).filter(Boolean);
  return words.length > 0 && words.length <= 6 && words.every((word) => STOP_WORDS.has(word)) && words.some((word) => STOP_CORE.has(word));
}

const PAUSE = /\b(?:wait|pause|hold)\b/, END = /\b(?:stop|shh+|hush|quiet|enough)\b/;
const SAID_IN_A_SENTENCE = /\b(?:go away|leave me alone|stop talking|be quiet|shut up)\b/;

/**
 * What a stop asks for. "wait" is the floor: silence until her next words. Every other one is silence until she calls.
 * A companion's name may stand beside it, and a short sentence around it ("can you please stop talking") is still a stop.
 */
export function stopRequest(text: string, names: readonly string[] = []): "wait" | "stop" | null {
  const called = new Set(names.map((name) => name.toLowerCase()));
  const words = text.toLowerCase().replace(/[^\p{L}\s']/gu, " ").split(/\s+/).filter((word) => word && !called.has(word));
  const said = words.join(" ");
  if (isOnlyStopWords(said)) return PAUSE.test(said) && !END.test(said) ? "wait" : "stop";
  return words.length <= 8 && SAID_IN_A_SENTENCE.test(said) && !/\b(?:don't|dont|not|never)\b/.test(said) ? "stop" : null;
}
