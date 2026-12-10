/** Pure rules for the bonus layer (bonus-node ticket), so the screen logic has tests. */
export type BonusView = {
  enabled: boolean;
  phase?: "check" | "building" | "ready" | "waiting" | "complete" | "not-ready";
  checkpoint?: string;
  skill?: string;
  items?: { id: string; prompt: string; transfer: "near" | "far" }[];
  /** Items of the due check she already answered (saved one by one); she resumes at the first one not here. */
  answered?: string[];
  bonusId?: string;
  lessonUrl?: string;
  meter?: { filled: number; total: number; unlocked: boolean };
  prize?: { id: string; name: string; previewVideo: string; poster: string };
};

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

/** What a tap on the star does. */
export function starAction(view: BonusView | null): "check" | "wait" | "lesson" | "none" {
  if (!view?.enabled) return "none";
  if (view.phase === "check") return "check";
  if (view.phase === "building") return "wait";
  if (view.phase === "ready") return "lesson";
  return "none";
}

/** Only digits count as an answer; spaces, commas and a dollar sign are allowed while she types. */
export function cleanAnswer(raw: string): string {
  return raw.replace(/[^\d]/g, "").slice(0, 6);
}
