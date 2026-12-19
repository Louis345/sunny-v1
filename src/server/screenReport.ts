/**
 * The kiosk's report of what the child is looking at is the only screen description Elli receives.
 * It is checked against the server's current board; anything unconfirmed is reported as unknown or
 * updating, never guessed.
 */
export type ScreenKind = "loading" | "unavailable" | "evaluation" | "waiting" | "board" | "activity" | "resting" | "hallway" | "tutor" | "session";
/** The tutor door's visible stage (12/19 lab invariant): a check carries only its progress, never questions or answers. */
export type TutorStage = "door" | "curtain" | "check" | "score_sheet" | "waiting" | "lesson";
export type TutorScreen = { stage: TutorStage; door?: "glowing" | "sleeping"; answered?: number; total?: number };

export type ScreenReport = {
  screen: ScreenKind;
  boardId?: string;
  boardTitle?: string;
  nodeId?: string;
  activityTitle?: string;
  waiting?: { step?: string; detail?: string; ready?: number; total?: number };
  /** What the board portrait draws her wearing, by store name; "" is her own clothes / no accessory (2026-11-15, W8). */
  companionLook?: { outfit: string; accessory: string };
  /** Her board shows the home door back to her subject doors (2026-12-01). */
  homeDoor?: true;
  /** The tutor door: on the hallway (stage door) or covering it (every other stage). */
  tutor?: TutorScreen;
};

const KINDS = new Set<ScreenKind>(["loading", "unavailable", "evaluation", "waiting", "board", "activity", "resting", "hallway", "tutor", "session"]);
const TUTOR_STAGES = new Set<TutorStage>(["door", "curtain", "check", "score_sheet", "waiting", "lesson"]);
const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim().slice(0, 160) : undefined);
const count = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.floor(value) : undefined);

export function normalizeScreenReport(raw: unknown): ScreenReport | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  if (!KINDS.has(row.screen as ScreenKind)) return null;
  const waiting = row.waiting && typeof row.waiting === "object" ? row.waiting as Record<string, unknown> : undefined;
  const look = row.companionLook && typeof row.companionLook === "object" ? row.companionLook as Record<string, unknown> : undefined;
  const tutor = row.tutor && typeof row.tutor === "object" ? row.tutor as Record<string, unknown> : undefined;
  const stage = TUTOR_STAGES.has(tutor?.stage as TutorStage) ? tutor!.stage as TutorStage : undefined;
  const name = (value: unknown) => (typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60) : "");
  return {
    screen: row.screen as ScreenKind,
    ...(text(row.boardId) ? { boardId: text(row.boardId) } : {}),
    ...(text(row.boardTitle) ? { boardTitle: text(row.boardTitle) } : {}),
    ...(text(row.nodeId) ? { nodeId: text(row.nodeId) } : {}),
    ...(text(row.activityTitle) ? { activityTitle: text(row.activityTitle) } : {}),
    ...(waiting ? { waiting: { step: text(waiting.step), detail: text(waiting.detail), ready: count(waiting.ready), total: count(waiting.total) } } : {}),
    ...(look ? { companionLook: { outfit: name(look.outfit), accessory: name(look.accessory) } } : {}),
    ...(row.homeDoor === true ? { homeDoor: true as const } : {}),
    // Allowlisted fields only: whatever else a check sends (its questions, her answers, the sheet) is dropped here.
    ...(stage ? { tutor: { stage,
      ...(stage === "door" && (tutor!.door === "glowing" || tutor!.door === "sleeping") ? { door: tutor!.door } : {}),
      ...(stage === "check" && count(tutor!.answered) !== undefined && count(tutor!.total) ? { answered: count(tutor!.answered), total: count(tutor!.total) } : {}) } } : {}),
  };
}

/** The homework's published boards (the kiosk may show any of them) and the newest one, when known. */
export type ServerBoards = { published: string[]; newest: string | undefined };
type ScreenCheck = { report: ScreenReport | null; boards: ServerBoards; activityNodeId: string | undefined };

/** A board the server has not published for this homework cannot be described. */
function boardUnknown(report: ScreenReport, boards: ServerBoards): boolean {
  return Boolean(report.boardId) && boards.published.length > 0 && !boards.published.includes(report.boardId!);
}

/** True only when the kiosk reports this exact board (or one of its activities) on her screen. */
export function boardOnScreen(report: ScreenReport | null | undefined, boardId: string): boolean {
  return Boolean(report && ["board", "activity", "evaluation"].includes(report.screen) && report.boardId === boardId);
}

/** True only when the kiosk reports, on a known board, the exact activity the live state belongs to. */
export function screenShowsActivity(input: ScreenCheck): boolean {
  const { report } = input;
  if (!report || (report.screen !== "activity" && report.screen !== "evaluation")) return false;
  if (boardUnknown(report, input.boards)) return false;
  return Boolean(report.nodeId) && report.nodeId === input.activityNodeId;
}

/**
 * For help writes only (review S1): the kiosk has not confirmed what is on screen: no report yet, loading, waiting,
 * unavailable, a board the server has not published, or an activity report that does not name this node yet. A
 * reported board, hallway or resting screen is known: no activity is open.
 */
export function screenUnconfirmed(input: ScreenCheck): boolean {
  const { report } = input;
  if (!report || ["loading", "waiting", "unavailable", "session"].includes(report.screen) || boardUnknown(report, input.boards)) return true;
  return (report.screen === "activity" || report.screen === "evaluation") && report.nodeId !== input.activityNodeId;
}

/** The received-report log line, with the look the companion is told she wears (W8: provable from the log). */
export function screenReportLogLine(report: ScreenReport): string {
  const look = report.companionLook ? `${JSON.stringify(report.companionLook.outfit)}/${JSON.stringify(report.companionLook.accessory)}` : "unknown";
  return ` 🎮 [screen] [report] [received] screen=${report.screen} board=${report.boardId ?? "none"} node=${report.nodeId ?? "none"}${report.tutor ? ` tutor=${report.tutor.stage}` : ""} look=${look}`;
}

/** Her screen, plus what she is wearing on it when the kiosk said (she cannot see herself otherwise). */
export function describeScreenForCompanion(input: Parameters<typeof describeScreen>[0]): string {
  const screen = describeScreen(input);
  const look = input.report?.companionLook;
  if (!look) return screen;
  const outfit = look.outfit ? JSON.stringify(look.outfit) : "your own clothes";
  const accessory = look.accessory ? `accessory ${JSON.stringify(look.accessory)}` : "no accessory";
  return `${screen}\nOn her screen you are wearing: ${outfit}, ${accessory}.`;
}

/** What each tutor-door stage shows, as facts (no lines to say). A check's questions and answers are never here. */
const TUTOR_FACTS: Record<TutorStage, (tutor?: TutorScreen) => string> = {
  door: () => "Her tutor door is showing.",
  curtain: () => "The tutor door's curtain is playing over her hallway: her prize and how many of its bars she has lit.",
  check: tutor => `The tutor door's check is open over her hallway${tutor?.total ? ` (${tutor.answered ?? 0} of ${tutor.total} answered)` : ""}. She answers it on her own; its questions and her answers are not shown to you.`,
  score_sheet: () => "Her tutor check has ended and her score sheet is showing each question with her answer marked right or wrong. Its contents are not shown to you.",
  waiting: () => "The tutor is still making her lesson; a waiting star is showing over her hallway.",
  lesson: () => "Her tutor's lesson is open over her hallway; it speaks its own lines.",
};

function describeScreen(input: {
  report: ScreenReport | null;
  boards: ServerBoards;
  /** Live state of the activity the server last heard from, and which node it belongs to. */
  activityContext: string;
  activityNodeId: string | undefined;
}): string {
  const { report } = input;
  const header = "[Screen: what the child sees, reported by the kiosk]";
  if (!report) return `${header}\nThe screen is unknown (the kiosk has not reported yet). Do not describe the screen.`;
  if (boardUnknown(report, input.boards)) return `${header}\nThe screen is updating. Do not describe the screen yet.`;
  // The kiosk keeps the finished board for this visit; by contract the newer board opens at the next visit.
  const nextVisit = report.boardId && input.boards.newest && report.boardId !== input.boards.newest
    ? "The next board is ready for the next visit." : undefined;
  switch (report.screen) {
    case "loading": return `${header}\nSunny is still loading.`;
    case "unavailable": return `${header}\nThe board could not be loaded.`;
    case "resting": return `${header}\nThe session has ended and the kiosk is resting.`;
    case "hallway": return [header, "Her subject doors are showing, one picture door per subject. No board is open.",
      report.tutor?.door && `Her tutor door is there too: ${report.tutor.door === "glowing" ? "glowing, a tutor visit is ready" : "sleeping, no tutor visit is ready now"}.`].filter(Boolean).join("\n");
    case "tutor": return `${header}\n${TUTOR_FACTS[report.tutor?.stage ?? "door"](report.tutor)} No board is open.`;
    case "session": return [header, "Her talk session screen is showing (no homework board).", input.activityContext].filter(Boolean).join("\n\n");
    case "waiting": {
      const progress = report.waiting?.total ? `${report.waiting.ready ?? 0} of ${report.waiting.total} activities ready.` : undefined;
      return [header, "The waiting screen is showing.", report.waiting?.step, report.waiting?.detail, progress].filter(Boolean).join("\n");
    }
    case "board":
      return [header, `The board is showing${report.boardTitle ? `: ${report.boardTitle}` : ""}. No activity is open.`, nextVisit].filter(Boolean).join("\n");
    case "evaluation":
    case "activity": {
      const title = report.activityTitle ?? (report.screen === "evaluation" ? "The spelling check" : "An activity");
      // Activity details describe the screen only when they come from the activity that is actually open.
      if (!screenShowsActivity(input) || !input.activityContext) return `${header}\n${title} is opening.`;
      return `${header}\n${title} is open.\n\n${input.activityContext}`;
    }
  }
}
