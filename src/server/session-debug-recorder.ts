import { buildCompanionSessionBaseline, renderCompanionSessionBaseline } from "./companionSessionBaseline";
import fs from "fs";
import os from "os";
import path from "path";
import { execSync, spawn } from "child_process";
import { ttsLogLabel } from "./audit-log";
import { shouldPersistSessionData } from "../utils/runtimeMode";
import { writeSessionHandoff } from "../engine/sessionHandoff";
import { writeSessionScorecard } from "../engine/sessionScorecard";
import { openTryCounts } from "./itemAttemptFacts";
import { getLearningCycle } from "../engine/learningCycleRepository";
import { bondWeekPredictionsAtSessionEnd } from "../engine/predictionBond";
import { getChildChart } from "../profiles/childChart";
import { recordSessionEnded, recordSessionStarted } from "./sessionLedger";
import { currentUsageContext } from "./usageContext";
import { bindUsageSession, flushSessionUsage } from "./usageLedger";

type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

export type SessionDebugRecorderOptions = {
  rootDir?: string;
  sessionId: string;
  childName: string;
  /** The chart child (contract 70): lets a saved folder be matched to her chart after a crash. */
  chartChildId?: string;
  homeworkId?: string;
  subject: string;
  mode: string;
  enabled?: boolean;
  startedAt?: Date;
  command?: string;
  gitCommit?: string;
  envFlags?: Record<string, string | undefined>;
};

export type CreateProcessRecorderInput = {
  sessionId: string;
  childName: string;
  chartChildId?: string;
  homeworkId?: string;
  /** Her companion, for the session's start row (contract 70). */
  companion?: string;
  subject: string;
  mode: string;
};

export type SessionDebugFinalizeInput = {
  endedAt?: Date;
  result: "completed" | "errored" | "disconnected" | "stopped";
  finalState: Record<string, unknown>;
  artifacts: Record<string, unknown>;
};

export type GameTraceEvent = Record<string, unknown>;
export type GameSummaryEvent = Record<string, unknown>;

type StoredEvent = {
  ts: string;
  sessionId: string;
  child: string;
  subject: string;
  component: string;
  action: string;
  [key: string]: JsonValue;
};

function safeSegment(value: string): string {
  const cleaned = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned || "unknown";
}

function toJsonValue(value: unknown): JsonValue {
  if (value === null) return null;
  const t = typeof value;
  if (t === "string" || t === "number" || t === "boolean") return value as JsonValue;
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(toJsonValue);
  if (t === "object") {
    const out: Record<string, JsonValue> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (typeof v === "undefined" || typeof v === "function") continue;
      out[k] = toJsonValue(v);
    }
    return out;
  }
  return String(value);
}

function writeJson(file: string, value: unknown): void {
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

const BLOCKED_GAME_TRACE_KEYS = new Set([
  "apiKey",
  "api_key",
  "authorization",
  "token",
  "secret",
  "rawAudio",
  "audio",
  "audioBase64",
  "providerPayload",
  "rawProviderPayload",
  "answer",
  "secretAnswer",
  "targetAnswer",
]);

function sanitizeGameTraceValue(value: unknown, parentKey = ""): JsonValue | undefined {
  if (typeof value === "undefined" || typeof value === "function") return undefined;
  if (BLOCKED_GAME_TRACE_KEYS.has(parentKey)) return undefined;
  if (value === null) return null;
  const t = typeof value;
  if (t === "string") {
    const text = value as string;
    if (text.length > 1000) return `${text.slice(0, 1000)}…`;
    return text;
  }
  if (t === "number" || t === "boolean") return value as JsonValue;
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) {
    return value
      .slice(0, 80)
      .map((item) => sanitizeGameTraceValue(item, parentKey))
      .filter((item): item is JsonValue => typeof item !== "undefined");
  }
  if (t === "object") {
    const out: Record<string, JsonValue> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const sanitized = sanitizeGameTraceValue(v, k);
      if (typeof sanitized !== "undefined") out[k] = sanitized;
    }
    return out;
  }
  return String(value);
}

export function defaultSessionLogRoot(
  env: NodeJS.ProcessEnv = process.env,
  cwd = process.cwd(),
): string {
  return env.SUNNY_SESSION_LOG_ROOT?.trim()
    ? path.resolve(cwd, env.SUNNY_SESSION_LOG_ROOT)
    : env.SUNNY_CONTEXT_ROOT?.trim()
      ? path.join(path.resolve(cwd, env.SUNNY_CONTEXT_ROOT), ".runtime", "logs", "sessions")
    : env.VITEST === "true"
      ? path.join(os.tmpdir(), "sunny-vitest-session-logs")
    : path.join(cwd, "logs", "sessions");
}

export function buildSessionLogFolderName(input: {
  startedAt: Date;
  childName: string;
  subject: string;
  sessionId: string;
}): string {
  const stamp = input.startedAt.toISOString().slice(0, 19).replace(/:/g, "-");
  const sid = safeSegment(input.sessionId).slice(0, 6);
  return [
    stamp,
    safeSegment(input.childName),
    safeSegment(input.subject),
    sid,
  ].join("_");
}

export function currentGitCommit(): string {
  try {
    return execSync("git rev-parse --short HEAD", {
      cwd: process.cwd(),
      stdio: ["ignore", "pipe", "ignore"],
      encoding: "utf8",
    }).trim();
  } catch {
    return "unknown";
  }
}

export function currentSessionCommand(): string {
  const lifecycle = process.env.npm_lifecycle_event;
  return lifecycle ? `npm run ${lifecycle}` : process.argv.join(" ");
}

export function currentSessionEnvFlags(): Record<string, string | undefined> {
  return {
    TTS_ENABLED: process.env.TTS_ENABLED,
    SUNNY_MODE: process.env.SUNNY_MODE,
    SUNNY_CHILD: process.env.SUNNY_CHILD,
    SUNNY_SUBJECT: process.env.SUNNY_SUBJECT,
    SUNNY_PREVIEW_MODE: process.env.SUNNY_PREVIEW_MODE,
    ADVENTURE_MAP: process.env.ADVENTURE_MAP,
    SUNNY_STATELESS: process.env.SUNNY_STATELESS,
  };
}

export function createProcessSessionDebugRecorder(
  input: CreateProcessRecorderInput,
): SessionDebugRecorder {
  const { companion, ...options } = input;
  const recorder = new SessionDebugRecorder({
    ...options,
    enabled: shouldPersistSessionData(),
    command: currentSessionCommand(),
    gitCommit: currentGitCommit(),
    envFlags: currentSessionEnvFlags(),
  });
  // Contract 70: her session's start row and usage accounting (never awaited, never throws into the session).
  if (input.chartChildId) startSessionLedger(recorder, { childId: input.chartChildId, sessionId: input.sessionId, homeworkId: input.homeworkId ?? null,
    companion: companion ?? null, subject: input.subject || null });
  return recorder;
}

export function buildSessionDebugFinalState(session: any): Record<string, unknown> {
  const pendingTranscript =
    (session.turnSM as { pendingTranscript?: string | null }).pendingTranscript ?? null;
  return {
    turnState: session.turnSM.getState(),
    roundNumber: session.roundNumber,
    isEnding: session.isEnding,
    childName: session.childName,
    sessionId: session.sessionId,
    canvasMode: (session.currentCanvasState as { mode?: unknown } | null)?.mode ?? "idle",
    activeGame:
      (session.currentCanvasState as { game?: unknown } | null)?.game ??
      (session.pendingGameStart ? session.pendingGameStart.gameUrl : null),
    pendingTranscript: pendingTranscript !== null,
    pendingTranscriptLength: pendingTranscript?.length ?? 0,
    wbActive: session.wbActive,
    wbRound: session.wbRound,
    spellCheckSessionActive: session.spellCheckSessionActive,
    activeSpellCheckWord: session.activeSpellCheckWord || null,
    tts: ttsLogLabel(),
    conversationTurns: session.conversationHistory.length,
  };
}

export function finalizeSessionDebugPacket(
  session: any,
  result: "completed" | "errored" | "disconnected" | "stopped",
  artifacts: Record<string, unknown>,
): void {
  if (session.debugPacketFinalized) return;
  if (session.debugRecorder.enabled === false) {
    session.debugPacketFinalized = true;
    console.log("  🎮 [debug] [preview-skip] session packet not written");
    return;
  }
  session.debugRecorder.finalize({
    result,
    finalState: buildSessionDebugFinalState(session),
    artifacts: {
      ...artifacts,
      shouldPersistSessionData: shouldPersistSessionData(),
      conversationTurns: session.conversationHistory.length,
      rewardLogEntries: session.rewardEngine.getRewardLog().length,
    },
  });
  session.debugPacketFinalized = true;
  console.log(`  🎮 [debug] session packet saved: ${session.debugRecorder.sessionDir}`);
  // Contract 70: the session's end row in her chart. Never throws; a failure is logged by the ledger.
  if (session.chartChildId) recordSessionEnded({ childId: session.chartChildId, sessionDir: session.debugRecorder.sessionDir,
    how: result === "completed" ? "ended_normally" : "closed", result, cycle: readSessionCycle(session) });
  if (typeof session.sessionId === "string") flushSessionUsage(session.sessionId);
  enqueueSessionLogUpload();
  startSessionHandoff(session);
}

/** Contract 70: her session's start row, from the recorder's own start time and commit. Fire and forget, logged. */
export function startSessionLedger(recorder: SessionDebugRecorder, input: { childId: string; sessionId: string; homeworkId: string | null; companion: string | null; subject: string | null }): void {
  if (!recorder.enabled) return;
  bindUsageSession(input.sessionId, input.childId);
  const { startedAt, gitCommit } = recorder.startFacts();
  recordSessionStarted({ ...input, startedAt, gitCommit, userAgent: currentUsageContext()?.userAgent ?? null })
    .catch(error => console.error(` 🎮 [session-ledger] [write] [failed] child=${input.childId} what=session.started reason=${error instanceof Error ? error.message : String(error)}`));
}

/** The shift handoff for the Planner (owner, 2026-11-09): written from the saved packet, never blocking the end. */
export function startSessionHandoff(session: any, write = writeSessionHandoff,
  deps: { lanes?: (childId: string) => string[]; scorecard?: typeof writeSessionScorecard; bond?: typeof bondWeekPredictionsAtSessionEnd; stops?: (homeworkId: string) => string[] } = {}): void {
  if (!shouldPersistSessionData() || !session.chartChildId || !session.debugRecorder?.sessionDir) return;
  const { lanes = readLaneHomeworkIds, scorecard = writeSessionScorecard, bond = bondWeekPredictionsAtSessionEnd } = deps;
  const stops = deps.stops ?? ((homeworkId: string) => readStops(session.chartChildId, homeworkId));
  const childId: string = session.chartChildId, sessionDir: string = session.debugRecorder.sessionDir;
  const heldTries = openTryCounts(childId);
  const homeworkId = session.spellingLaunch?.homeworkId ?? session.options?.homeworkId ?? readCurrentHomeworkId(childId);
  const handoff = (id?: string) => void write({ childId, sessionDir, ...(id ? { homeworkId: id } : {}) })
    .catch(error => console.error(` 🎮 [handoff] [failed] child=${childId} reason=${error instanceof Error ? error.message : String(error)}`));
  const allLanes = homeworkId ? [homeworkId, ...lanes(childId).filter(id => id !== homeworkId)] : [];
  // Her other subjects' stops, so each card's minutes never count them as its play (2026-12-02).
  const othersOf = (id: string) => allLanes.filter(other => other !== id).flatMap(stops);
  if (homeworkId) scorecard({ childId, homeworkId, sessionDir, otherSubjectStops: othersOf(homeworkId), heldTries });
  // Owner 2026-11-12: the week's locked predictions on record in her chart before any graded test.
  if (homeworkId) bond(childId, homeworkId);
  handoff(homeworkId);
  // 2026-12-02: she can switch subject doors mid-session; every other subject she answered in gets its own card and handoff.
  for (const other of allLanes.slice(1)) {
    if (!scorecard({ childId, homeworkId: other, sessionDir, onlyIfAnswered: true, otherSubjectStops: othersOf(other), heldTries })) continue;
    bond(childId, other);
    handoff(other);
  }
}

/** A homework's stop ids, or none when its record can't be read. */
function readStops(childId: string, homeworkId: string): string[] {
  try { return (getLearningCycle(childId, homeworkId)?.nodes ?? []).map(node => node.nodeId); }
  catch (error) {
    console.error(` 🎮 [scorecard] [stops-unread] child=${childId} homework=${homeworkId} reason=${error instanceof Error ? error.message : String(error)}`);
    return [];
  }
}

/** Every subject lane's homework on her chart (the subject doors' lanes). */
function readLaneHomeworkIds(childId: string): string[] {
  try {
    const lanes = Object.values(getChildChart(childId).homework?.activeByDomain ?? {}) as Array<{ homeworkId?: string; weekOf?: string } | undefined>;
    return [...new Set(lanes.map(lane => lane?.homeworkId ?? lane?.weekOf).filter((id): id is string => Boolean(id)))];
  } catch (error) {
    console.error(` 🎮 [handoff] [lanes-unread] child=${childId} reason=${error instanceof Error ? error.message : String(error)}`);
    return [];
  }
}

function enqueueSessionLogUpload(): void {
  if (process.env.VITEST === "true") return;
  if (process.env.SUNNY_LOG_UPLOAD_ON_END === "false") return;
  const child = spawn("npx", [
    "tsx",
    "src/scripts/uploadSessionLogs.ts",
    "--delete-local-after-days=7",
  ], {
    cwd: process.cwd(),
    detached: true,
    stdio: "ignore",
    env: {
      ...process.env,
      SUNNY_LOG_REPO_URL:
        process.env.SUNNY_LOG_REPO_URL ?? "https://github.com/Louis345/sunny-logs.git",
      SUNNY_LOG_REPO_DIR:
        process.env.SUNNY_LOG_REPO_DIR ?? path.resolve(process.cwd(), "..", "sunny-logs"),
    },
  });
  child.unref();
  console.log("  🎮 [debug] session log upload queued");
}

export class SessionDebugRecorder {
  readonly sessionDir: string;
  readonly enabled: boolean;

  private readonly startedAt: Date;
  private readonly sessionId: string;
  private readonly childName: string;
  private readonly chartChildId?: string;
  private readonly homeworkId?: string;
  private readonly subject: string;
  private readonly mode: string;
  private readonly command: string;
  private readonly gitCommit: string;
  private readonly envFlags: Record<string, string | undefined>;
  private readonly events: StoredEvent[] = [];
  private readonly errors: string[] = [];
  private finalized = false;

  constructor(options: SessionDebugRecorderOptions) {
    this.enabled = options.enabled ?? true;
    this.startedAt = options.startedAt ?? new Date();
    this.sessionId = options.sessionId;
    this.childName = options.childName;
    this.chartChildId = options.chartChildId;
    this.homeworkId = options.homeworkId;
    this.subject = options.subject || "unknown";
    this.mode = options.mode || "unknown";
    this.command = options.command || process.env.npm_lifecycle_event || "unknown";
    this.gitCommit = options.gitCommit || "unknown";
    this.envFlags = options.envFlags ?? {};

    if (!this.enabled) {
      this.sessionDir = "";
      return;
    }

    const dayDir = path.join(
      options.rootDir ?? defaultSessionLogRoot(),
      String(this.startedAt.getUTCFullYear()),
      String(this.startedAt.getUTCMonth() + 1).padStart(2, "0"),
    );
    this.sessionDir = path.join(
      dayDir,
      buildSessionLogFolderName({
        startedAt: this.startedAt,
        childName: this.childName,
        subject: this.subject,
        sessionId: this.sessionId,
      }),
    );

    fs.mkdirSync(this.sessionDir, { recursive: true });
    writeJson(path.join(this.sessionDir, "metadata.json"), this.metadata());
    fs.writeFileSync(path.join(this.sessionDir, "events.ndjson"), "", "utf8");
    fs.writeFileSync(path.join(this.sessionDir, "game-traces.ndjson"), "", "utf8");
    fs.writeFileSync(path.join(this.sessionDir, "transcript.md"), "", "utf8");
    fs.writeFileSync(path.join(this.sessionDir, "errors.log"), "", "utf8");
    writeJson(path.join(this.sessionDir, "upload-status.json"), {
      uploaded: false,
      message: "Session saved locally. Upload not configured yet.",
      updatedAt: new Date().toISOString(),
    });
  }

  startFacts(): { startedAt: string; gitCommit: string } {
    return { startedAt: this.startedAt.toISOString(), gitCommit: this.gitCommit };
  }

  recordGameTrace(fields: GameTraceEvent): void {
    if (!this.enabled || this.finalized) return;
    const trace: Record<string, JsonValue> = {
      ts: new Date().toISOString(),
      sessionId: this.sessionId,
      child: this.childName,
      subject: this.subject,
    };
    for (const [k, v] of Object.entries(fields)) {
      const sanitized = sanitizeGameTraceValue(v, k);
      if (typeof sanitized !== "undefined") trace[k] = sanitized;
    }
    this.append("game-traces.ndjson", `${JSON.stringify(trace)}\n`);
  }

  recordGameSummary(fields: GameSummaryEvent): void {
    if (!this.enabled || this.finalized) return;
    const dir = path.join(this.sessionDir, "game-summaries");
    fs.mkdirSync(dir, { recursive: true });
    const summary: Record<string, JsonValue> = {
      ts: new Date().toISOString(),
      sessionId: this.sessionId,
      child: this.childName,
      subject: this.subject,
    };
    for (const [k, v] of Object.entries(fields)) {
      const sanitized = sanitizeGameTraceValue(v, k);
      if (typeof sanitized !== "undefined") summary[k] = sanitized;
    }
    const game = safeSegment(String(fields.game ?? fields.activityId ?? "game"));
    const node = safeSegment(String(fields.nodeId ?? Date.now()));
    writeJson(
      path.join(dir, `${String(Date.now())}-${game}-${node}.json`),
      summary,
    );
  }

  recordEvent(
    component: string,
    action: string,
    fields: Record<string, unknown> = {},
  ): void {
    if (!this.enabled || this.finalized) return;
    const event: StoredEvent = {
      ts: new Date().toISOString(),
      sessionId: this.sessionId,
      child: this.childName,
      subject: this.subject,
      component,
      action,
    };
    for (const [k, v] of Object.entries(fields)) {
      if (typeof v === "undefined" || typeof v === "function") continue;
      event[k] = toJsonValue(v);
    }
    this.events.push(event);
    this.append("events.ndjson", `${JSON.stringify(event)}\n`);
  }

  recordTranscript(role: "user" | "assistant" | "system", text: string): void {
    if (!this.enabled || this.finalized) return;
    const clean = text.trim();
    if (!clean) return;
    this.append("transcript.md", `\n### ${new Date().toISOString()}\n\n**${role}:** ${clean}\n`);
  }

  private writeFailed = false;
  /** A debug log never breaks a session: a failed write is logged once, and the in-memory record stays. */
  private append(file: string, text: string): void {
    try {
      fs.appendFileSync(path.join(this.sessionDir, file), text, "utf8");
    } catch (error) {
      if (this.writeFailed) return;
      this.writeFailed = true;
      console.warn(` 🎮 [session-log] [write] [failed] file=${file} error=${error instanceof Error ? error.message : String(error)}`);
    }
  }

  recordError(message: string, detail?: unknown): void {
    if (!this.enabled || this.finalized) return;
    const line = [
      `[${new Date().toISOString()}] ${message}`,
      detail instanceof Error ? detail.stack || detail.message : detail,
    ]
      .filter(Boolean)
      .join("\n");
    this.errors.push(line);
    this.append("errors.log", `${line}\n`);
  }

  finalize(input: SessionDebugFinalizeInput): void {
    if (!this.enabled || this.finalized) return;
    const endedAt = input.endedAt ?? new Date();
    const durationMs = endedAt.getTime() - this.startedAt.getTime();
    writeJson(path.join(this.sessionDir, "final-state.json"), input.finalState);
    writeJson(path.join(this.sessionDir, "artifacts.json"), input.artifacts);
    fs.writeFileSync(
      path.join(this.sessionDir, "summary.md"),
      this.buildSummary(input, endedAt, durationMs),
      "utf8",
    );
    const baseline = buildCompanionSessionBaseline(this.events);
    writeJson(path.join(this.sessionDir, "companion-baseline.json"), baseline);
    fs.writeFileSync(path.join(this.sessionDir, "companion-baseline.md"), renderCompanionSessionBaseline(baseline), "utf8");
    this.finalized = true;
  }

  private metadata(): Record<string, unknown> {
    return {
      sessionId: this.sessionId,
      child: this.childName,
      ...(this.chartChildId ? { chartChildId: this.chartChildId } : {}),
      ...(this.homeworkId ? { homeworkId: this.homeworkId } : {}),
      subject: this.subject,
      mode: this.mode,
      startedAt: this.startedAt.toISOString(),
      command: this.command,
      gitCommit: this.gitCommit,
      envFlags: this.envFlags,
    };
  }

  private buildSummary(
    input: SessionDebugFinalizeInput,
    endedAt: Date,
    durationMs: number,
  ): string {
    const recentEvents = this.events.slice(-80);
    const timeline = recentEvents
      .map((event) => {
        const rel = Math.max(
          0,
          Math.round((Date.parse(event.ts) - this.startedAt.getTime()) / 1000),
        );
        const fields = Object.entries(event)
          .filter(
            ([k]) =>
              !["ts", "sessionId", "child", "subject", "component", "action"].includes(k),
          )
          .map(([k, v]) => `${k}=${JSON.stringify(v)}`)
          .join(" ");
        return `- +${rel}s ${event.component}.${event.action}${fields ? ` ${fields}` : ""}`;
      })
      .join("\n");
    const errors = this.errors.length
      ? this.errors.map((e) => `- ${e.split("\n")[0]}`).join("\n")
      : "- none recorded";

    return `# Sunny Session Debug Summary

sessionId: ${this.sessionId}
date: ${this.startedAt.toISOString()}
endedAt: ${endedAt.toISOString()}
child: ${this.childName}
subject: ${this.subject}
mode: ${this.mode}
gitCommit: ${this.gitCommit}
command: ${this.command}
duration_ms: ${durationMs}
result: ${input.result}

## Env Flags
${Object.entries(this.envFlags)
  .map(([k, v]) => `- ${k}: ${v ?? ""}`)
  .join("\n")}

## Timeline
${timeline || "- no events recorded"}

## Errors
${errors}

## Final State
\`\`\`json
${JSON.stringify(input.finalState, null, 2)}
\`\`\`

## Relevant Artifacts
\`\`\`json
${JSON.stringify(input.artifacts, null, 2)}
\`\`\`

## Upload
Session saved locally. Upload not configured yet.
`;
  }
}

/** This session's learning cycle, so the end row can tell learning stops from play; none when unreadable. */
function readSessionCycle(session: any) {
  try {
    const homeworkId = session.spellingLaunch?.homeworkId ?? session.options?.homeworkId;
    return homeworkId ? getLearningCycle(session.chartChildId, homeworkId) : null;
  } catch (error) {
    console.log(` 🎮 [session-ledger] [cycle] [unread] child=${session.chartChildId} reason=${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

/** The child's current homework, for the scorecard when the session object no longer names it. */
function readCurrentHomeworkId(childId: string): string | undefined {
  try { return getChildChart(childId).learningCycle?.homeworkId; } catch { return undefined; }
}
