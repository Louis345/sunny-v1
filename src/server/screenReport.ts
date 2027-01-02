/**
 * The kiosk's report of what the child is looking at is the only screen description Elli receives.
 * It is checked against the server's current board; anything unconfirmed is reported as unknown or
 * updating, never guessed.
 */
export type ScreenKind = "loading" | "unavailable" | "evaluation" | "waiting" | "board" | "activity" | "resting" | "hallway" | "tutor" | "farm" | "session" | "japanese_mystery";
/**
 * The tutor door's visible stage (12/19 lab invariant): a check carries only its progress, never questions or answers.
 * A practice set (TUTOR-02) is not a check: it carries the question on her screen, never its answer.
 */
export type TutorStage = "door" | "curtain" | /** She is choosing which of two prizes to play for. */ "pick" | "check" | "score_sheet" | "waiting" | "lesson" | "practice" | "prize";
export type TutorScreen = { stage: TutorStage; door?: DoorLook; answered?: number; total?: number; question?: string;
  /** The road to her prize on the stage (TUTOR-04): her stars, and where her marker stands. */
  road?: TutorRoad;
  /** Contract 85: the visit is behind her spelling tutor door; and that door's look in her hallway, beside the first one. */
  subject?: "spelling" | "japanese"; spellingDoor?: DoorLook;
  /** The same for her Japanese tutor door, when she has one. */
  japaneseDoor?: DoorLook; japaneseSpots?: Spots; japaneseLight?: "earned" | "nothing-new";
  /** Contract 91: how many right answers her next star holds, of how many it takes; and the same behind her spelling door. */
  spots?: Spots; spellingSpots?: Spots;
  /** Why that door's light is off while it still opens (today's star is lit, or nothing new waits), and that what is open is her last lesson again. */
  light?: "earned"; spellingLight?: "earned" | "nothing-new"; again?: true };
/** making: closed while her next lesson is made; it lights by itself. */
export type DoorLook = "glowing" | "sleeping" | "making";
type Spots = { right: number; of: number };
export type TutorRoad = { stars: number; total: number; at: "stars" | "moon" | "challenge" | "prize"; prize: string };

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
  /** Server-side only, never from the kiosk: the newest system moment on this screen (a fact, never her words). */
  moment?: { text: string; at: string };
};

const KINDS = new Set<ScreenKind>(["loading", "unavailable", "evaluation", "waiting", "board", "activity", "resting", "hallway", "tutor", "farm", "session", "japanese_mystery"]);
const TUTOR_STAGES = new Set<TutorStage>(["door", "curtain", "pick", "check", "score_sheet", "waiting", "lesson", "practice", "prize"]);
const DOOR_LOOKS = new Set(["glowing", "sleeping", "making"]);
const ROAD_PLACES = new Set(["stars", "moon", "challenge", "prize"]);
const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim().slice(0, 160) : undefined);
const count = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.floor(value) : undefined);

const spotsOf = (name: "spots" | "spellingSpots" | "japaneseSpots", raw: unknown) => { const { right, of } = (raw ?? {}) as Record<string, unknown>; return typeof right === "number" && right >= 0 && count(of) ? { [name]: { right: Math.min(right, count(of)!), of: count(of)! } } : {}; };

export function normalizeScreenReport(raw: unknown): ScreenReport | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  if (!KINDS.has(row.screen as ScreenKind)) return null;
  const waiting = row.waiting && typeof row.waiting === "object" ? row.waiting as Record<string, unknown> : undefined;
  const look = row.companionLook && typeof row.companionLook === "object" ? row.companionLook as Record<string, unknown> : undefined;
  const tutor = row.tutor && typeof row.tutor === "object" ? row.tutor as Record<string, unknown> : undefined;
  const stage = TUTOR_STAGES.has(tutor?.stage as TutorStage) ? tutor!.stage as TutorStage : undefined;
  const name = (value: unknown) => (typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60) : "");
  const rawRoad = tutor?.road && typeof tutor.road === "object" ? tutor.road as Record<string, unknown> : undefined;
  const road = stage === "curtain" && rawRoad && ROAD_PLACES.has(String(rawRoad.at)) && count(rawRoad.total) && count(rawRoad.stars) !== undefined
    ? { stars: count(rawRoad.stars)!, total: count(rawRoad.total)!, at: rawRoad.at as TutorRoad["at"], prize: name(rawRoad.prize) || "her prize" } : undefined;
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
    ...(stage ? { tutor: { stage, ...(road ? { road } : {}),
      ...(stage === "door" && DOOR_LOOKS.has(String(tutor!.door)) ? { door: tutor!.door as DoorLook } : {}),
      ...(stage === "door" && DOOR_LOOKS.has(String(tutor!.japaneseDoor)) ? { japaneseDoor: tutor!.japaneseDoor as DoorLook, ...spotsOf("japaneseSpots", tutor!.japaneseSpots),
        ...(tutor!.japaneseLight === "earned" || tutor!.japaneseLight === "nothing-new" ? { japaneseLight: tutor!.japaneseLight } : {}) } : {}),
      ...(stage === "door" && DOOR_LOOKS.has(String(tutor!.spellingDoor)) ? { spellingDoor: tutor!.spellingDoor as DoorLook } : {}),
      ...(stage === "door" || stage === "curtain" ? { ...spotsOf("spots", tutor!.spots), ...spotsOf("spellingSpots", tutor!.spellingSpots) } : {}),
      ...(stage === "door" && tutor!.light === "earned" ? { light: "earned" as const } : {}),
      ...(stage === "door" && (tutor!.spellingLight === "earned" || tutor!.spellingLight === "nothing-new") ? { spellingLight: tutor!.spellingLight } : {}),
      ...((stage === "lesson" || stage === "practice") && tutor!.again === true ? { again: true as const } : {}),
      ...(tutor!.subject === "spelling" || tutor!.subject === "japanese" ? { subject: tutor!.subject } : {}),
      ...((stage === "practice" || stage === "lesson") && typeof tutor!.question === "string" && name(tutor!.question) ? { question: tutor!.question.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 300) } : {}),
      ...((stage === "check" || stage === "practice") && count(tutor!.answered) !== undefined && count(tutor!.total) ? { answered: count(tutor!.answered), total: count(tutor!.total) } : {}) } } : {}),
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
  const outfit = look?.outfit ? JSON.stringify(look.outfit) : "your own clothes";
  const accessory = look?.accessory ? `accessory ${JSON.stringify(look.accessory)}` : "no accessory";
  return [screen, look && `On her screen you are wearing: ${outfit}, ${accessory}.`,
    input.report?.moment && `\n[Just happened on her screen]\n${input.report.moment.text}`].filter(Boolean).join("\n");
}

/** A new report keeps the moment only when it shows the same surface and stage the moment happened on. */
export function carryScreenMoment(previous: ScreenReport | null, next: ScreenReport): ScreenReport {
  const surface = (r: ScreenReport) => [r.screen, r.boardId, r.nodeId, r.tutor?.stage].join("|");
  return previous?.moment && surface(previous) === surface(next) ? { ...next, moment: previous.moment } : next;
}

type MomentSession = { screenReport?: ScreenReport | null; companionPresence?: string; bonusCheckOpen?: boolean; tutorVisit?: boolean; chartChildId?: string; childName?: string;
  turnSM?: { getState(): string }; runCompanionResponse?: (text: string, source: "system") => Promise<void> };

/**
 * The one path for a system moment (tutor door, curtain, unlock, a shut door tapped; 12/19 lab invariant): it rides on
 * the screen record, never through her speech pipeline. Her companion speaks to it only when awake, idle and no check is open.
 * A moment inside tutor mode is never spoken to: she is a quiet proctor there (owner, 2026-12-20).
 */
export function noteScreenMoment(s: MomentSession, fact: string, tutorMode = false): void {
  const text = fact.replace(/^\[board_event\]\s*/, "").trim().slice(0, 600);
  const child = s.chartChildId || s.childName || "unknown";
  if (!text) return void console.warn(` 🎮 [screen] [moment] [skipped] child=${child} reason=empty`);
  if (s.screenReport) s.screenReport = { ...s.screenReport, moment: { text, at: new Date().toISOString() } };
  const state = s.turnSM?.getState() ?? "IDLE";
  const held = s.bonusCheckOpen ? "check_open" : tutorMode || s.tutorVisit ? "tutor_quiet" : s.companionPresence !== "summoned" ? "asleep" : state !== "IDLE" ? `busy_${state.toLowerCase()}`
    : typeof s.runCompanionResponse !== "function" ? "no_companion" : null;
  console.log(` 🎮 [screen] [moment] [${held ? "held" : "spoken"}] child=${child} on_screen_record=${Boolean(s.screenReport)}${held ? ` reason=${held}` : ""}`);
  if (!held) void s.runCompanionResponse!(`[board_event] ${text}`, "system").catch((err: unknown) => console.error("  🔴 [screen] [moment] [speak-failed]", err));
}

/** The whole road to her prize, as her screen draws it, and what is next from where she stands (TUTOR-04). */
function roadFacts({ stars, total, at, prize }: TutorRoad, spelling = false): string {
  const next = {
    stars: `Next: ${total - stars} more ${total - stars === 1 ? "star" : "stars"}; ${spelling ? "right answers light one, at most one a day" : "a practice set with enough right answers or a finished tutor lesson lights one, at most one a day"}.`,
    moon: "She is done for today. More practice cannot bring the prize closer, and the tutor door sleeps until tomorrow, when it opens the challenge.",
    challenge: "Next: the challenge. It is ready for her.",
    prize: `She passed the challenge and ${prize} is hers. She plays it from the big Play button now, and later from Games on a FaceTime call. The tutor door plays for the next prize when there is one, and sleeps only while there is none.`,
  }[at];
  return `It shows the road to her prize, ${prize}, in pictures: ${total} stars, then a moon (a night's sleep), then the challenge, then ${prize}. She has ${stars} of ${total} stars.
${spelling ? "The challenge is up to 10 words she did not meet that day, on her own. Passing is 8 of every 10." : "The challenge is 10 questions on the skill she practised, on her own. Passing is 8 of 10 with at least 3 of the 4 word problems right."} If it is not a pass ${spelling ? "she fills new stars before another try, and the words she missed come back" : "she gets a lesson on it, and fills new stars before another try"}.
${next}`;
}

/** Her spelling door, as facts for when she asks why its light is off (owner, 2026-12-24): the star is spaced out, the practice is not. */
const SPELLING_STARS = "Its stars come from right answers, one star a day at most, because coming back on another day is what makes a word stay.";
/** Why any tutor door's light is off, one wording for every door. */
const LIGHT_OFF = { earned: "its light is off because she already lit today's star, and one a day is the most; the light comes back tomorrow. She can still open it to practise, for no star", "nothing-new": "its light is off because nothing new is waiting now. She can still open it to practise, for no star", none: "sleeping, nothing is ready now" };
const doorFacts = (door: DoorLook, open: string, light?: keyof typeof LIGHT_OFF) => door === "glowing" ? open : door === "making" ? "closed, with a turning hourglass on it, while her next lesson is being made; it lights up by itself when the lesson is ready" : LIGHT_OFF[light ?? "none"];
const spotFacts = (spots?: Spots) => spots ? ` Its next star holds ${Math.round(spots.right)} of the ${spots.of} right answers it takes.` : "";

/** Her companion's part in tutor mode (owner, 2026-12-20): it finds out what she knows on her own. */
const PROCTOR = `[Tutor mode: you are the proctor]
Tutor mode is quiet: it finds out what she really knows on her own. Answer only what she asked about how this works, truthfully and in one or two short sentences, then be quiet. Give no hints, no answers and no teaching on the skill, and do not say how she is doing. If she reports something wrong in Sunny, note takes it down and she carries on.`;

/** What each tutor-door stage shows, as facts (no lines to say). A check's questions and answers are never here. */
const TUTOR_FACTS: Record<TutorStage, (tutor?: TutorScreen) => string> = {
  door: () => "Her tutor door is showing.",
  curtain: tutor => ["The tutor door's stage is showing over her hallway.", tutor?.road && roadFacts(tutor.road, Boolean(tutor.subject)), spotFacts(tutor?.spots), PROCTOR].filter(Boolean).join("\n"),
  pick: () => "She is choosing which of two prizes to play for, from two pictures. The choice is hers; do not steer it.",
  check: tutor => `The tutor door's check is open over her hallway${tutor?.total ? ` (${tutor.answered ?? 0} of ${tutor.total} answered)` : ""}. She answers it on her own; its questions and her answers are not shown to you.`,
  score_sheet: () => "Her tutor check has ended and her score sheet is showing each question with her answer marked right or wrong. Its contents are not shown to you.",
  waiting: () => "Her next lesson is still being made; a big turning hourglass is showing over her hallway. It opens by itself when it is ready, and she can go back to her doors.",
  lesson: tutor => `Her tutor's lesson is open over her hallway; it speaks its own lines.${tutor?.again ? " She has done this one before and chose to play it again; it earns no star." : ""}${tutor?.question ? ` The line on her screen now: ${JSON.stringify(tutor.question)}.` : ""}`,
  prize: () => "She has left the tutor room and is playing the prize she won, full screen over her hallway. This first game uses no call time.",
  practice: tutor => `Her practice set is open over her hallway${tutor?.total ? ` (${tutor.answered ?? 0} of ${tutor.total} answered)` : ""}. It is practice, not a check or a test.${tutor?.again ? " Today's star is already lit, so this one earns no star." : ""}${tutor?.question ? ` The question on her screen: ${JSON.stringify(tutor.question)}.` : ""} Its answer is not on her screen and is not shown to you; her screen marks each answer right or wrong after she gives it.`,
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
      report.tutor?.door && `Her tutor door is there too: ${doorFacts(report.tutor.door, "glowing, a tutor visit is ready", report.tutor.light)}.${spotFacts(report.tutor.spots)}`,
      report.tutor?.spellingDoor && `Her spelling tutor door is there: ${doorFacts(report.tutor.spellingDoor, "its light is on, so there is a star to earn now", report.tutor.spellingLight)}.${spotFacts(report.tutor.spellingSpots)} ${SPELLING_STARS}`,
      report.tutor?.japaneseDoor && `Her Japanese tutor door is there: ${doorFacts(report.tutor.japaneseDoor, "its light is on, so there is a star to earn now", report.tutor.japaneseLight)}.${spotFacts(report.tutor.japaneseSpots)} ${SPELLING_STARS}`].filter(Boolean).join("\n");
    case "tutor": return `${header}\n${TUTOR_FACTS[report.tutor?.stage ?? "door"](report.tutor)}${report.tutor?.subject ? ` This is behind her ${report.tutor.subject === "japanese" ? "Japanese" : "spelling"} tutor door.` : ""} No board is open.`;
    case "farm": return `${header}\nHer pet farm is open, full screen: her pets on their island, their food, and the pet shop. No board is open. How the farm works and how a pet is won: look up pets.`;
    case "japanese_mystery": return `${header}\nThe mystery behind her Japanese door is open, full screen: who ate the dango? She reads short clues in hiragana, works out small sums and finds who did it. Its question mark reads a clue to her. No board is open.`;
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
