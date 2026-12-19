/** Pure rules for the bonus layer (bonus-node ticket), so the screen logic has tests. */
export type BonusView = {
  enabled: boolean;
  phase?: "check" | "building" | "ready" | "waiting" | "complete" | "not-ready";
  checkpoint?: string;
  skill?: string;
  items?: { id: string; prompt: string; transfer: "near" | "far" }[];
  /** Items of the due check she already answered (saved one by one); she resumes at the first one not here. */
  answered?: string[];
  /** BONUS-02: this check is the code-made transfer check after an urgent lesson. */
  transferCheck?: boolean;
  /** A prize granted late whose unlock ceremony has not played yet. */
  prizeCeremony?: boolean;
  prizeCeremonyId?: string;
  bonusId?: string;
  lessonUrl?: string;
  meter?: { filled: number; total: number; unlocked: boolean };
  prize?: { id: string; name: string; previewVideo: string; poster: string };
  /** TUTOR-01: the tutor door's look, from the server: glowing (a visit is due) or sleeping until nextAt. */
  door?: { state: "glowing" | "sleeping"; nextAt?: string };
  /** TUTOR-01: this check is the mastery test that ends a loop, or a retention check after a pass. */
  kind?: "mastery" | "retention";
};

/**
 * The tutor door's look (TUTOR-01): absent when the bonus is off; sleeping when the server says the next visit is days
 * away or she already had her one visit this session (resting); otherwise as the server says.
 */
export function tutorDoorLook(view: BonusView | null, resting: boolean): "glowing" | "sleeping" | null {
  if (!view?.enabled) return null;
  if (resting) return "sleeping";
  if (view.door) return view.door.state;
  return starAction(view) === "none" ? "sleeping" : "glowing";
}

/** After a mastery test (TUTOR-01): a pass plays the unlock; not yet shows the prize again with its empty bars. Never a score. */
export function masteryCurtain(outcome: unknown): "unlock" | "reveal" | null {
  return outcome === "passed" ? "unlock" : outcome === "not-yet" ? "reveal" : null;
}

/** The curtains open once per session when there is something for her to do. */
export function shouldOpenCurtains(view: BonusView | null, alreadyOpened: boolean): boolean {
  if (!view?.enabled || alreadyOpened) return false;
  return view.phase === "check" || view.phase === "building" || view.phase === "ready";
}

/**
 * "reveal" plays before she enters a bonus: the prize with the bars she has already lit (none the first time;
 * three placeholder bars until the tutor fixes the count). "progress"/"unlock" play after a bonus and light a new bar.
 */
export function curtainData(view: BonusView, mode: "reveal" | "progress" | "unlock") {
  const total = view.meter?.total || 3;
  const filled = Math.min(view.meter?.filled ?? 0, total);
  return {
    prizeName: view.prize?.name ?? "prize",
    previewVideo: [
      { src: view.prize?.previewVideo ?? "", type: "video/webm" },
      { src: (view.prize?.previewVideo ?? "").replace(/\.webm$/, ".mp4"), type: "video/mp4" },
    ],
    poster: view.prize?.poster ?? "",
    filled,
    total,
    mode,
  };
}

/** What a tap on the tutor door does (it was the star before TUTOR-01). */
export function starAction(view: BonusView | null): "check" | "wait" | "lesson" | "none" {
  if (!view?.enabled) return "none";
  if (view.phase === "check") return "check";
  if (view.phase === "building") return "wait";
  if (view.phase === "ready") return "lesson";
  return "none";
}

/** After a lesson's curtains (BONUS-02): straight into the transfer check when one is due, else the bonus rests. */
export function afterLessonStage(view: BonusView | null): "check" | "hidden" {
  // Only the urgent transfer check: an experiment check due after a lesson still waits for her next session.
  return view?.enabled && view.phase === "check" && view.transferCheck && view.items ? "check" : "hidden";
}

/** A prize granted late (its game was installed after her meter filled) plays its unlock once, on her board. */
export function shouldPlayPrizeCeremony(view: BonusView | null, at: { onBoard: boolean; playing: boolean }): boolean {
  return Boolean(view?.enabled && view.prizeCeremony && at.onBoard && !at.playing);
}

/** On the transfer check an empty ✓ is ignored (her first real try is the one that counts); the blind check is unchanged. */
export function canSubmitAnswer(view: BonusView | null, answer: string): boolean {
  return !(view?.transferCheck && !answer.trim());
}

/** A lesson's bonus_answer message, as the practice record the server saves (BONUS-02); anything else is null. */
export function practiceAnswer(data: unknown, bonusId: string): { bonusId: string; correct: boolean; prompt?: string; response?: string; itemId?: string } | null {
  const msg = data as { type?: unknown; correct?: unknown; prompt?: unknown; response?: unknown; itemId?: unknown } | null;
  if (!msg || msg.type !== "bonus_answer" || typeof msg.correct !== "boolean") return null;
  const text = (value: unknown) => (typeof value === "string" ? value : typeof value === "number" ? String(value) : undefined);
  const out: { bonusId: string; correct: boolean; prompt?: string; response?: string; itemId?: string } = { bonusId, correct: msg.correct };
  for (const key of ["prompt", "response", "itemId"] as const) {
    const value = text(msg[key]);
    if (value !== undefined) out[key] = value;
  }
  return out;
}

/** Only digits count as an answer; spaces, commas and a dollar sign are allowed while she types. */
export function cleanAnswer(raw: string): string {
  return raw.replace(/[^\d]/g, "").slice(0, 6);
}
