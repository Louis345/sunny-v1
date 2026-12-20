import WebSocket from "ws";
import { noteVoiceUsage } from "./usageLedger";
import { sanitizeForTTS } from "./session-state";
import type { VoiceLatencyMark } from "./voiceTurnLatency";
import { pronounceForTts } from "./ttsPronunciation";
import { FAST_START_GENERATION_CONFIG, endsSentence } from "./elevenLabsFastStart";

const WS_BASE = "wss://api.elevenlabs.io/v1/text-to-speech";
const FLUSH_INTERVAL_MS = 50;
const STREAM_DEADLINE_MS = 10_000;
export type SpeechScope = { itemId?: string; launchToken?: string };
type StreamOutcome = "final" | "closed" | "cancelled" | "tts_provider_error" | "tts_stream_timeout";
type StreamTerminal = { outcome?: StreamOutcome; done: Promise<StreamOutcome>; settle: (outcome: StreamOutcome) => void; wordPcm: Buffer[]; wordBytes: number; atomicWord: boolean };


function normalizeForTTS(text: string): string {
  let t = text.replace(/-(?=[A-Z])/g, " ");
  // Names from each child's profile and theme words, from one lexicon shared by every speech path.
  return pronounceForTts(t);
}

function getPronunciationLocators(): object[] | undefined {
  const dictId = process.env.ELEVENLABS_PRONUNCIATION_DICT_ID;
  const versionId = process.env.ELEVENLABS_PRONUNCIATION_DICT_VERSION;
  if (!dictId || !versionId) return undefined;
  return [
    { pronunciation_dictionary_id: dictId, version_id: versionId },
  ];
}

function buildWsUrl(voiceId: string): string {
  const base = (process.env.ELEVENLABS_WS_BASE_URL ?? WS_BASE).replace(/\/$/, "");
  return (
    `${base}/${voiceId}/stream-input` +
    `?model_id=${encodeURIComponent("eleven_flash_v2_5")}` +
    `&output_format=pcm_24000` +
    `&optimize_streaming_latency=3`
  );
}

export class WsTtsBridge {
  private readonly terminals = new WeakMap<WebSocket, StreamTerminal>();
  private browserWs: WebSocket;
  private voiceId: string;
  private readonly companionVoiceId: string;
  private narratorVoiceId?: string;
  private elevenWs: WebSocket | null = null;
  private apiKey: string;
  /** When true, skip ElevenLabs — console-only TTS lines; no audio to browser. */
  private readonly disabled: boolean;
  private wsReady = false;
  private buffer = "";
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private connectingPromise: Promise<void> | null = null;
  private hasFlushedThisTurn = false;
  private audioChunksThisTurn = 0;
  /** Milliseconds of audio sent for the current reply (pcm_24000, 16-bit mono = 48 bytes a ms): caps what she could have heard. */
  private audioMsThisTurn = 0;
  private requiresCompleteAudio = false;
  private speechRate = 1;
  private companionPace = 1;
  private speechRateScope: SpeechScope = {};
  private activeSpeechRate = 1;
  private audioRatesThisTurn = new Set<number>();
  private playbackOwner?: { requestId: string; itemId?: string; launchToken?: string };

  /** Game speech (activity playback) is read in this voice; her replies keep the companion's own voice. */
  useNarratorVoice(voiceId: string): void { this.narratorVoiceId = voiceId; }

  beginPlayback(requestId: string, itemId?: string, requiresAudio = false, activity = false, launchToken?: string, testWord = false): void {
    const voice = activity && this.narratorVoiceId ? this.narratorVoiceId : this.companionVoiceId;
    if (voice !== this.voiceId) {
      // A socket is bound to one voice: the narrator never speaks through a socket warmed in her voice, or back.
      if (this.elevenWs || this.connectingPromise) this.stop();
      this.voiceId = voice;
      console.log(` 🎮 [session-audio] [voice] [${activity ? "narrator" : "companion"}] request=${requestId}`);
    }
    if (this.playbackOwner?.requestId !== requestId) {
      // A socket warmed up after the last reply finished has said nothing yet: the new reply keeps it (Reina's 11/21
      // log showed two opens per turn). One that already carried words belongs to the old reply and is cut off.
      const warmedForThisReply = this.elevenWs !== null && !this.hasFlushedThisTurn && this.audioChunksThisTurn === 0
        && this.trackTerminal(this.elevenWs).outcome === undefined;
      const rateChanged = this.wsReady && this.activeSpeechRate !== this.getSpeechRate({itemId,launchToken});
      if (rateChanged || (this.playbackOwner && !warmedForThisReply)) this.stop();
      else if (this.playbackOwner) console.log(` 🎮 [session-audio] [owner] [kept-warm-socket] request=${requestId}`);
      this.audioChunksThisTurn = 0;
      this.audioMsThisTurn = 0;
      this.audioRatesThisTurn = new Set();
    }
    this.requiresCompleteAudio = requiresAudio;
    if (this.elevenWs) this.trackTerminal(this.elevenWs).atomicWord = requiresAudio;
    this.playbackOwner = { requestId, ...(itemId ? { itemId } : {}), ...(launchToken ? { launchToken } : {}) };
    if (this.browserWs.readyState === WebSocket.OPEN) {
      // testWord: the one narrator line that plays while she has the companion muted (the browser owns the quiet button).
      this.browserWs.send(JSON.stringify({ type: "audio_start", ...this.playbackOwner, requiresAudio, testWord, source: activity ? "activity" : "companion" }));
    }
    console.log(` 🎮 [session-audio] [owner] [started] request=${requestId}`);
  }

  /** Audio delivered for the current reply, and which reply owns it. */
  deliveredAudio(): { requestId?: string; ms: number } {
    return { requestId: this.playbackOwner?.requestId, ms: Math.round(this.audioMsThisTurn) };
  }

  /** Elli's replies own "companion:" playback ids; game narration uses its own ids. */
  private isCompanionPlayback(): boolean {
    return !this.playbackOwner || this.playbackOwner.requestId.startsWith("companion:");
  }

  /** Latency stopwatch hook (logging only): first text sent / first audio delivered. */
  onLatencyMark?: (mark: Extract<VoiceLatencyMark, "tts_first_text" | "tts_first_audio">) => void;

  constructor(browserWs: WebSocket, voiceId: string, private readonly streamDeadlineMs = STREAM_DEADLINE_MS) {
    this.browserWs = browserWs;
    this.voiceId = voiceId;
    this.companionVoiceId = voiceId;
    this.disabled = process.env.TTS_ENABLED === "false";
    if (this.disabled) {
      this.apiKey = "";
      console.log("  🔇 TTS disabled (TTS_ENABLED=false) — no ElevenLabs");
    } else {
      const key = process.env.ELEVENLABS_API_KEY;
      if (!key) throw new Error("ELEVENLABS_API_KEY not set in .env");
      this.apiKey = key;
    }
  }

  isSpeechEnabled(): boolean { return !this.disabled; }
  // The pace Elli chose holds for her own talking on every next problem in the same game (11/22: Ila asked twice; it reset
  // per problem). A word the game plays is a measured stimulus, so its pace stays with its own item; another game or a
  // check starts at normal pace.
  // Reina, 2026-11-25: her own talking keeps the chosen pace across games and sessions (saved for the child).
  getSpeechRate(scope: SpeechScope = this.playbackOwner ?? {}): number {
    const selected = this.speechRateScope ?? {};
    const companionTalking = String(this.playbackOwner?.requestId ?? "").startsWith("companion");
    if (companionTalking) return this.companionPace;
    return scope.launchToken === selected.launchToken && scope.itemId === selected.itemId ? this.speechRate ?? 1 : 1;
  }
  /** The pace saved for this child, used for the companion's own talking until she chooses again. */
  useCompanionPace(speed: number): void {
    if (Number.isFinite(speed) && speed >= 0.7 && speed <= 1.2) this.companionPace = speed;
  }
  getAudioRatesThisTurn(): number[] { return [...(this.audioRatesThisTurn ?? [])]; }

  /** A provider capability chosen by Elli; it applies now and stays for every next problem in this game. */
  async setSpeechRate(speed: number, scope: SpeechScope = this.playbackOwner ?? {}): Promise<{ speed: number }> {
    if (!Number.isFinite(speed) || speed < 0.7 || speed > 1.2) throw new Error("speech_rate_out_of_range");
    if (speed === this.getSpeechRate(scope)) return { speed };
    this.speechRate = speed;
    this.speechRateScope = { itemId: scope.itemId, launchToken: scope.launchToken };
    this.companionPace = speed;
    if (this.playbackOwner?.itemId !== scope.itemId || this.playbackOwner?.launchToken !== scope.launchToken) return { speed };
    if (this.connectingPromise) { await this.connectingPromise; return { speed: this.getSpeechRate(scope) }; }
    // The live provider forbids changing settings mid-socket. Drain any speech
    // already submitted; an empty primed connection can be retired immediately.
    if (this.elevenWs && (this.hasFlushedThisTurn || this.buffer)) {
      const owner = this.playbackOwner;
      await this.finish();
      // A concurrent replay owns its own connection and reads the configured rate.
      if (this.stopped || this.playbackOwner !== owner) return { speed: this.getSpeechRate(scope) };
    }
    else if (this.elevenWs || this.connectingPromise) {
      const owner = this.playbackOwner, requiresAudio = this.requiresCompleteAudio;
      this.stop();
      this.playbackOwner = owner;
      this.requiresCompleteAudio = requiresAudio;
    }
    await this.connect();
    return { speed: this.getSpeechRate(scope) };
  }

  currentPlaybackIdentity(): { requestId: string; itemId?: string; launchToken?: string } | undefined {
    return this.playbackOwner;
  }

  /** Call this as soon as the session starts — before first token */
  async prime(): Promise<void> {
    return this.connect();
  }

  /**
   * Connect (or reuse) the ElevenLabs WebSocket for this turn.
   * Pass the last few turns of Elli's speech as previousText so ElevenLabs
   * can adapt prosody and expressiveness based on conversation flow.
   */
  async connect(previousText?: string): Promise<void> {
    if (this.elevenWs && this.elevenWs.readyState === WebSocket.OPEN) {
      this.wsReady = true;
      return;
    }

    // If a connection is already in progress, wait for it instead of opening a second one
    if (this.connectingPromise) {
      return this.connectingPromise;
    }

    this.stopped = false;
    this.buffer = "";
    this.hasFlushedThisTurn = false;
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }

    if (this.disabled) {
      this.wsReady = true;
      this.connectingPromise = null;
      this.elevenWs = null;
      return;
    }

    this.elevenWs = null;
    this.wsReady = false;

    this.connectingPromise = new Promise<void>((resolve, reject) => {
      const url = buildWsUrl(this.voiceId);
      const ws = new WebSocket(url);
      this.elevenWs = ws;
      const terminal = this.trackTerminal(ws);
      let opened = false;
      const handshakeDeadline = setTimeout(() => {
        terminal.settle("tts_stream_timeout");
        ws.terminate();
        reject(new Error("tts_stream_timeout: connection"));
      }, this.streamDeadlineMs);
      ws.once("close", () => {
        clearTimeout(handshakeDeadline);
        if (!opened) {
          if (this.elevenWs === ws) this.connectingPromise = null;
          if (terminal.outcome === "cancelled") resolve();
          else reject(new Error("tts_provider_error: connection closed"));
        }
      });

      ws.on("open", () => {
        clearTimeout(handshakeDeadline);
        opened = true;
        console.log(` 🎮 [tts] [connect] [open] model=eleven_flash_v2_5 first_chunk_chars=${FAST_START_GENERATION_CONFIG.chunk_length_schedule[0]}`);
        if (this.elevenWs !== ws) {
          ws.close();
          resolve();
          return;
        }
        this.connectingPromise = null;
        this.activeSpeechRate = this.getSpeechRate();
        const locators = getPronunciationLocators();
        ws.send(
          JSON.stringify({
            text: " ",
            voice_settings: { stability: 0.5, similarity_boost: 0.75, speed: this.activeSpeechRate },
            xi_api_key: this.apiKey,
            generation_config: FAST_START_GENERATION_CONFIG,
            ...(previousText && { previous_text: previousText }),
            ...(locators && {
              pronunciation_dictionary_locators: locators,
            }),
          })
        );
        this.wsReady = true;
        if (this.buffer) {
          this.flushBuffer(true);
        }
        resolve();
      });

      ws.on("message", (data: Buffer) => {
        if (this.stopped || this.elevenWs !== ws) return;
        let msg: { audio?: string | null; error?: unknown; isFinal?: boolean; is_final?: boolean };
        try { msg = JSON.parse(data.toString()); }
        catch { terminal.settle("tts_provider_error"); return; }
        if (!msg || typeof msg !== "object" || Array.isArray(msg)) { terminal.settle("tts_provider_error"); return; }
        if (terminal.outcome) return;
        if (msg.error) { terminal.settle("tts_provider_error"); return; }
        if (msg.audio != null && typeof msg.audio !== "string") { terminal.settle("tts_provider_error"); return; }
        if (msg.audio) {
          if (terminal.atomicWord) {
            const pcm = Buffer.from(msg.audio, "base64");
            terminal.wordBytes += pcm.length;
            if (terminal.wordBytes > 10 * 1024 * 1024) { terminal.settle("tts_provider_error"); return; }
            terminal.wordPcm.push(pcm);
          } else this.deliverAudio(msg.audio);
        }
        if (msg.isFinal === true || msg.is_final === true) terminal.settle("final");
      });

      ws.on("error", (err) => {
        clearTimeout(handshakeDeadline);
        terminal.settle(this.stopped || this.elevenWs !== ws ? "cancelled" : "tts_provider_error");
        if (this.stopped || this.elevenWs !== ws) {
          console.warn("  🔇 ElevenLabs TTS connect cancelled during shutdown");
          resolve();
          return;
        }
        this.connectingPromise = null;
        console.error("  🔴 ElevenLabs TTS error:", err.message);
        reject(err);
      });
    });

    return this.connectingPromise;
  }

  private flushBuffer(trigger: boolean): void {
    if (!this.buffer || this.stopped) return;
    const toSend = sanitizeForTTS(normalizeForTTS(this.buffer)) + " ";
    const trimmed = toSend.trim();
    if (this.disabled) {
      console.log(`  🔊 TTS (disabled): "${trimmed}"`);
      this.buffer = "";
      this.hasFlushedThisTurn = true;
      return;
    }
    if (!this.elevenWs || this.elevenWs.readyState !== WebSocket.OPEN) return;
    console.log(`  🔊 TTS: "${trimmed}"`);
    if (this.isCompanionPlayback()) this.onLatencyMark?.("tts_first_text");
    noteVoiceUsage({ kind: "tts", provider: "elevenlabs", characters: toSend.length });
    this.elevenWs.send(
      JSON.stringify({
        text: toSend,
        ...(trigger && { try_trigger_generation: true }),
        ...(trigger && endsSentence(trimmed) && { flush: true }),
      })
    );
    this.buffer = "";
    this.hasFlushedThisTurn = true;
  }

  private scheduleFlush(): void {
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      this.flushBuffer(true);
    }, FLUSH_INTERVAL_MS);
  }

  /** What this bridge sent to the speakers, one entry per playback, so the mic can tell Sunny's voice from the child's. */
  private spokenLog: Array<{ requestId: string; text: string; at: number }> = [];

  recentlySpoken(withinMs: number, now = Date.now()): string[] {
    this.spokenLog = this.spokenLog.filter((entry) => now - entry.at <= Math.max(withinMs, 60_000));
    return this.spokenLog.filter((entry) => now - entry.at <= withinMs).map((entry) => entry.text);
  }

  private rememberSpoken(chunk: string): void {
    const requestId = this.playbackOwner?.requestId ?? "";
    const last = this.spokenLog.at(-1);
    if (last && last.requestId === requestId) {
      last.text += chunk;
      last.at = Date.now();
    } else {
      this.spokenLog.push({ requestId, text: chunk, at: Date.now() });
      if (this.spokenLog.length > 20) this.spokenLog.shift();
    }
  }

  sendText(chunk: string): void {
    if (this.stopped) return;
    this.rememberSpoken(chunk);
    let piece = chunk;
    const bufTrim = this.buffer.trimEnd();
    if (bufTrim.length > 0 && piece.trim().length > 0) {
      if (!/[.!?]["']?\s*$/.test(bufTrim)) {
        piece = ". " + piece.replace(/^\s+/, "");
      }
    }
    this.buffer += piece;

    if (this.disabled) {
      if (/[.!?,;:\n]/.test(chunk)) {
        if (this.flushTimer) {
          clearTimeout(this.flushTimer);
          this.flushTimer = null;
        }
        this.flushBuffer(true);
      } else if (!this.hasFlushedThisTurn && this.buffer.length >= 10) {
        this.flushBuffer(true);
      } else {
        this.scheduleFlush();
      }
      return;
    }

    if (!this.wsReady || !this.elevenWs) return;

    if (/[.!?,;:\n]/.test(chunk)) {
      if (this.flushTimer) {
        clearTimeout(this.flushTimer);
        this.flushTimer = null;
      }
      this.flushBuffer(true);
    } else if (!this.hasFlushedThisTurn && this.buffer.length >= 10) {
      // Prime the ElevenLabs pipeline with the first text fragment
      // so audio generation starts ASAP — no timer delay.
      this.flushBuffer(true);
    } else {
      this.scheduleFlush();
    }
  }

  async finish(): Promise<void> {
    // Canvas/game release can finish a short reply before the lazy socket opens.
    const owner = this.playbackOwner;
    const socket = this.elevenWs;
    if (this.connectingPromise) await this.connectingPromise;
    if (this.playbackOwner !== owner || (socket && this.elevenWs !== socket)) return;
    if (this.stopped) return;
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    this.flushBuffer(true);
    if (this.disabled) {
      return;
    }
    const ws = this.elevenWs;
    if (!ws) return;
    const terminal = this.trackTerminal(ws);
    // Install the deadline before EOS; retain errors/final packets received before finish.
    const timeout = setTimeout(() => terminal.settle("tts_stream_timeout"), this.streamDeadlineMs);
    try {
      if (!terminal.outcome && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ text: "" }));
      const outcome = await terminal.done;
      if (outcome === "tts_provider_error" || outcome === "tts_stream_timeout") throw new Error(outcome);
    } finally {
      clearTimeout(timeout);
      if (this.elevenWs === ws) {
        this.wsReady = false;
        this.elevenWs = null;
        if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) ws.terminate();
      }
    }
  }

  private deliverAudio(data: string): void {
    if (this.browserWs.readyState !== WebSocket.OPEN) return;
    if (this.isCompanionPlayback()) this.onLatencyMark?.("tts_first_audio");
    this.browserWs.send(JSON.stringify({ type: "audio", ...this.playbackOwner, timestamp: new Date().toISOString(), speechRate: this.activeSpeechRate ?? 1, data }));
    this.audioChunksThisTurn += 1;
    this.audioMsThisTurn += Math.floor((data.length * 3) / 4) / 48;
    (this.audioRatesThisTurn ??= new Set()).add(this.activeSpeechRate ?? 1);
  }

  private trackTerminal(ws: WebSocket): StreamTerminal {
    const existing = this.terminals.get(ws);
    if (existing) return existing;
    let resolve!: (outcome: StreamOutcome) => void;
    const started = Date.now();
    const owner = this.playbackOwner;
    const terminal: StreamTerminal = {
      wordPcm: [], wordBytes: 0, atomicWord: this.requiresCompleteAudio,
      done: new Promise<StreamOutcome>(complete => { resolve = complete; }),
      settle: outcome => {
        if (terminal.outcome) return;
        terminal.outcome = outcome;
        if (terminal.atomicWord && this.elevenWs === ws && !this.stopped &&
            (outcome === "final" || outcome === "closed") && terminal.wordBytes > 0) {
          this.deliverAudio(Buffer.concat(terminal.wordPcm).toString("base64"));
        }
        terminal.wordPcm = [];
        terminal.wordBytes = 0;
        console.log(` 🎮 [session-audio] [stream-terminal] [${outcome}] request=${owner?.requestId ?? "unowned"} elapsedMs=${Date.now()-started} chunks=${this.elevenWs === ws ? this.audioChunksThisTurn : "retired"}`);
        resolve(outcome);
      },
    };
    this.terminals.set(ws, terminal);
    ws.once("close", (code: number | undefined) => terminal.settle(
      this.stopped || this.elevenWs !== ws ? "cancelled" : code === 1000 || code === 1005 || code === undefined ? "closed" : "tts_provider_error"
    ));
    return terminal;
  }

  /** Proof that this turn emitted playable PCM to the browser, not merely that the provider stream closed. */
  hadAudioThisTurn(): boolean {
    return this.audioChunksThisTurn > 0;
  }

  stop(): void {
    this.playbackOwner = undefined;
    this.requiresCompleteAudio = false;
    this.stopped = true;
    this.wsReady = false;
    this.connectingPromise = null;
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    if (this.elevenWs) {
      const ws = this.elevenWs;
      this.trackTerminal(ws).settle("cancelled");
      this.elevenWs = null;
      try {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: "clear" }));
        }
        // `close()` while CONNECTING throws in some runtimes; `terminate()` is
        // safe for barge-in teardown on in-flight sockets.
        if (
          ws.readyState === WebSocket.CONNECTING ||
          ws.readyState === WebSocket.OPEN
        ) {
          ws.terminate();
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error("  🔴 ElevenLabs TTS WebSocket terminate:", msg);
      }
    }
  }

  close(): void {
    this.stop();
  }
}
