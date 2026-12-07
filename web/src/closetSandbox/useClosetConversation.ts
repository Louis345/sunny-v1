/**
 * SANDBOX ONLY. Always-listening talk, like the kiosk's paid call (owner 2026-12-07: "no walkie-talkie, it should
 * just feel natural"). One tap opens the mic; after that the child just talks.
 *
 * - Her turn starts when the child finishes a sentence: Chrome's final words plus SETTLE_MS of quiet (the first
 *   build sent every partial phrase as its own turn, and each one cut the last off before she spoke).
 * - Talking over her stops her (barge-in), but her own voice coming back through the speakers does not count.
 * - The mic level drives the orb's ripple.
 *
 * Voice in is Chrome's speech recognition here; the kiosk uses Deepgram, whose sessions are tied to a child's name,
 * so the sandbox does not open one.
 */
import { useCallback, useEffect, useRef, useState } from "react";

const SETTLE_MS = 800;
/** A restart storm (Chrome ends the session every few seconds of silence) is fine; a broken mic is not. */
const MAX_RESTARTS_PER_MINUTE = 40;

type RecognitionResult = { isFinal: boolean; 0: { transcript: string } };
type RecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: { resultIndex: number; results: ArrayLike<RecognitionResult> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  abort: () => void;
};
type RecognitionCtor = new () => RecognitionLike;

const log = (action: string, result: string, detail = "") =>
  console.log(` 🎮 [closet-talk] [${action}] [${result}]${detail ? ` ${detail}` : ""}`);

const words = (text: string) => text.toLowerCase().replace(/[^a-z0-9' ]+/g, " ").split(/\s+/).filter((word) => word.length > 1);

/** Is this mostly her own words coming back through the speakers? */
export function soundsLikeHerVoice(heard: string, herWords: string): boolean {
  const heardWords = words(heard);
  if (heardWords.length === 0) return true;
  const hers = new Set(words(herWords));
  if (hers.size === 0) return false;
  const matched = heardWords.filter((word) => hers.has(word)).length;
  return matched / heardWords.length >= 0.6;
}

export function useClosetConversation(opts: {
  /** The child finished a sentence. Times are performance.now(). */
  onTurn: (heard: string, speechEndAt: number, heardAt: number) => void;
  /** The child started talking over her. */
  onBargeIn: () => void;
  /** Her words of the current or last turn and whether she is thinking/speaking now. */
  her: () => { busy: boolean; words: string };
}) {
  const [micOn, setMicOn] = useState(false);
  const [level, setLevel] = useState(0);
  const [hearing, setHearing] = useState("");
  const optsRef = useRef(opts);
  useEffect(() => { optsRef.current = opts; });
  const micOnRef = useRef(false);
  const recognitionRef = useRef<RecognitionLike | null>(null);
  const finalsRef = useRef<string[]>([]);
  const lastResultAtRef = useRef(0);
  const settleTimerRef = useRef<number | null>(null);
  const bargedRef = useRef(false);
  const restartsRef = useRef<number[]>([]);
  const meterRef = useRef<{ stream: MediaStream; ctx: AudioContext; frame: number } | null>(null);
  /** The restart after Chrome ends a session calls the latest listen() through this. */
  const listenRef = useRef<() => void>(() => undefined);

  const endUtterance = useCallback(() => {
    settleTimerRef.current = null;
    const heard = finalsRef.current.join(" ").replace(/\s+/g, " ").trim();
    finalsRef.current = [];
    bargedRef.current = false;
    setHearing("");
    if (!heard) return;
    const her = optsRef.current.her();
    if (soundsLikeHerVoice(heard, her.words)) {
      log("heard", "echo-ignored", `text=${JSON.stringify(heard)}`);
      return;
    }
    const heardAt = performance.now();
    log("heard", "turn", `text=${JSON.stringify(heard)} settleMs=${Math.round(heardAt - lastResultAtRef.current)}`);
    optsRef.current.onTurn(heard, lastResultAtRef.current, heardAt);
  }, []);

  const stopMeter = useCallback(() => {
    const meter = meterRef.current;
    if (!meter) return;
    cancelAnimationFrame(meter.frame);
    meter.stream.getTracks().forEach((track) => track.stop());
    void meter.ctx.close().catch(() => undefined);
    meterRef.current = null;
    setLevel(0);
  }, []);

  const startMeter = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      const ctx = new AudioContext();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const data = new Uint8Array(analyser.fftSize);
      let last = 0;
      const tick = (now: number) => {
        if (!meterRef.current) return;
        meterRef.current.frame = requestAnimationFrame(tick);
        if (now - last < 66) return;
        last = now;
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (const value of data) sum += ((value - 128) / 128) ** 2;
        setLevel(Math.min(1, Math.sqrt(sum / data.length) * 6));
      };
      meterRef.current = { stream, ctx, frame: requestAnimationFrame(tick) };
    } catch (error: unknown) {
      log("meter", "unavailable", String(error));
    }
  }, []);

  const stop = useCallback((reason: string) => {
    if (!micOnRef.current) return;
    micOnRef.current = false;
    setMicOn(false);
    setHearing("");
    if (settleTimerRef.current) window.clearTimeout(settleTimerRef.current);
    settleTimerRef.current = null;
    finalsRef.current = [];
    recognitionRef.current?.abort();
    recognitionRef.current = null;
    stopMeter();
    log("mic", "off", `reason=${reason}`);
  }, [stopMeter]);

  const listen = useCallback(() => {
    const Ctor = ((window as unknown as { SpeechRecognition?: RecognitionCtor }).SpeechRecognition
      ?? (window as unknown as { webkitSpeechRecognition?: RecognitionCtor }).webkitSpeechRecognition);
    if (!Ctor) {
      log("mic", "unavailable", "no SpeechRecognition in this browser (use Chrome)");
      stop("unsupported");
      return;
    }
    const recognition = new Ctor();
    recognition.lang = "en-US";
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.onresult = (event) => {
      restartsRef.current = [];
      let interim = "";
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index];
        if (result.isFinal) finalsRef.current.push(result[0].transcript);
        else interim += result[0].transcript;
      }
      lastResultAtRef.current = performance.now();
      const sofar = `${finalsRef.current.join(" ")} ${interim}`.replace(/\s+/g, " ").trim();
      setHearing(sofar);
      const her = optsRef.current.her();
      if (her.busy && !bargedRef.current && words(sofar).length >= 2 && !soundsLikeHerVoice(sofar, her.words)) {
        bargedRef.current = true;
        log("heard", "barge-in", `text=${JSON.stringify(sofar)}`);
        optsRef.current.onBargeIn();
      }
      if (settleTimerRef.current) window.clearTimeout(settleTimerRef.current);
      // Wait for quiet; while Chrome still has unfinished words, wait for them to become final.
      settleTimerRef.current = window.setTimeout(endUtterance, interim ? SETTLE_MS * 2 : SETTLE_MS);
    };
    recognition.onerror = (event) => {
      if (event.error === "not-allowed" || event.error === "service-not-allowed" || event.error === "audio-capture") {
        log("mic", "blocked", `error=${event.error}`);
        stop(`error-${event.error}`);
      } else if (event.error !== "no-speech" && event.error !== "aborted") {
        log("mic", "error", `error=${event.error}`);
      }
    };
    // Chrome ends a continuous session after silence; reopen it while the mic is on, with a guard against a loop.
    recognition.onend = () => {
      if (!micOnRef.current || recognitionRef.current !== recognition) return;
      const now = Date.now();
      restartsRef.current = [...restartsRef.current.filter((at) => now - at < 60_000), now];
      if (restartsRef.current.length > MAX_RESTARTS_PER_MINUTE) {
        log("mic", "restart-storm", `restarts=${restartsRef.current.length}`);
        stop("restart-storm");
        return;
      }
      window.setTimeout(() => { if (micOnRef.current && recognitionRef.current === recognition) listenRef.current(); }, 150);
    };
    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch (error: unknown) {
      log("mic", "start-failed", String(error));
    }
  }, [endUtterance, stop]);

  useEffect(() => { listenRef.current = listen; }, [listen]);

  const start = useCallback(() => {
    if (micOnRef.current) return;
    micOnRef.current = true;
    setMicOn(true);
    restartsRef.current = [];
    void startMeter();
    listen();
    log("mic", "on");
  }, [listen, startMeter]);

  useEffect(() => () => stop("unmount"), [stop]);

  return { micOn, level, hearing, start, stop, toggle: () => (micOnRef.current ? stop("child-muted") : start()) };
}
