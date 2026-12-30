import { describe, expect, it } from "vitest";
import { afterLessonStage, canSubmitAnswer, cleanAnswer, curtainData, doorAction, practiceAnswer, shouldPlayPrizeCeremony, starAction } from "../bonus/bonusFlow";

const prize = { id: "game:chess", name: "Chess", previewVideo: "/bonus/curtain/prize/chess-demo.webm", poster: "/bonus/curtain/prize/chess-poster.jpg" };

describe("bonus flow", () => {
  it("the reveal before a bonus shows the bars already lit, without lighting a new one", () => {
    expect(curtainData({ enabled: true, prize }, "reveal")).toMatchObject({ filled: 0, total: 3, mode: "reveal" });
    expect(curtainData({ enabled: true, prize, meter: { filled: 1, total: 4, unlocked: false } }, "reveal")).toMatchObject({ filled: 1, total: 4, mode: "reveal" });
    expect(curtainData({ enabled: true, prize, meter: { filled: 2, total: 4, unlocked: false } }, "progress")).toMatchObject({ filled: 2, total: 4, mode: "progress" });
  });

  it("offers both video formats", () => {
    expect(curtainData({ enabled: true, prize }, "reveal").previewVideo.map((s) => s.src)).toEqual(["/bonus/curtain/prize/chess-demo.webm", "/bonus/curtain/prize/chess-demo.mp4"]);
  });

  it("maps a star tap to the right step", () => {
    expect(starAction({ enabled: true, phase: "check" })).toBe("check");
    expect(starAction({ enabled: true, phase: "building" })).toBe("wait");
    expect(starAction({ enabled: true, phase: "ready" })).toBe("lesson");
    expect(starAction({ enabled: true, phase: "complete" })).toBe("none");
  });

  it("keeps only digits", () => {
    expect(cleanAnswer(" $1,200 ")).toBe("1200");
    expect(cleanAnswer("abc")).toBe("");
  });
});

describe("the six questions right after a Classroom lesson", () => {
  const six = { enabled: true, phase: "check" as const, lessonCheck: true, checkpoint: "after-b1", skill: "rounding", items: [] };
  it("come straight after the lesson, and an empty box is never an answer", () => {
    expect(afterLessonStage(six)).toBe("check");
    expect(canSubmitAnswer(six, " ")).toBe(false);
    expect(canSubmitAnswer(six, "0")).toBe(true);
  });
  it("open even if she already took a check this session: they judge the lesson, not her day", () => {
    expect(doorAction({ ...six, items: [{ id: "a", prompt: "p" }] } as never, { check: true } as never)).toBe("check");
  });
});

describe("practiceAnswer (BONUS-02)", () => {
  it("turns a lesson's bonus_answer into a practice record for this lesson", () => {
    expect(practiceAnswer({ type: "bonus_answer", correct: false, prompt: "Round 47", response: "40", itemId: "i1" }, "u1-1"))
      .toEqual({ bonusId: "u1-1", correct: false, prompt: "Round 47", response: "40", itemId: "i1" });
    expect(practiceAnswer({ type: "bonus_answer", correct: true, prompt: "x" }, "b1")).toEqual({ bonusId: "b1", correct: true, prompt: "x" });
  });
  it("ignores anything else", () => {
    expect(practiceAnswer({ type: "bonus_complete", right: 1, total: 2 }, "b1")).toBeNull();
    expect(practiceAnswer({ type: "bonus_answer", prompt: "no verdict" }, "b1")).toBeNull();
    expect(practiceAnswer(null, "b1")).toBeNull();
  });
});

describe("afterLessonStage (BONUS-02)", () => {
  it("goes straight to the transfer check when one is due after the lesson, else rests", () => {
    expect(afterLessonStage({ enabled: true, phase: "check", transferCheck: true, checkpoint: "t1-1", skill: "division-rules", items: [] })).toBe("check");
    expect(afterLessonStage({ enabled: true, phase: "check", checkpoint: "day7", skill: "rounding", items: [] })).toBe("hidden");
    expect(afterLessonStage({ enabled: true, phase: "ready" })).toBe("hidden");
    expect(afterLessonStage(null)).toBe("hidden");
  });
});

describe("prize ceremony and empty answers (BONUS-02 review)", () => {
  it("plays a late prize ceremony once, only on her board", () => {
    const view = { enabled: true, phase: "complete" as const, prizeCeremony: true };
    expect(shouldPlayPrizeCeremony(view, { onBoard: true, playing: false })).toBe(true);
    expect(shouldPlayPrizeCeremony(view, { onBoard: false, playing: false })).toBe(false);
    expect(shouldPlayPrizeCeremony(view, { onBoard: true, playing: true })).toBe(false);
    expect(shouldPlayPrizeCeremony({ enabled: true, phase: "complete" }, { onBoard: true, playing: false })).toBe(false);
  });
  it("ignores an empty ✓ on the transfer check", () => {
    expect(canSubmitAnswer({ enabled: true, phase: "check", transferCheck: true }, "")).toBe(false);
    expect(canSubmitAnswer({ enabled: true, phase: "check", transferCheck: true }, "0")).toBe(true);
    expect(canSubmitAnswer({ enabled: true, phase: "check" }, "")).toBe(true); // the experiment's check is unchanged
  });
});

describe("the mastery test's curtains (TUTOR-01)", () => {
  it("a pass plays the unlock; not yet shows the prize again with empty bars; a plain check plays none", async () => {
    const { masteryCurtain } = await import("../bonus/bonusFlow");
    expect(masteryCurtain("passed", true)).toBe("unlock");
    expect(masteryCurtain("not-yet", false)).toBe("reveal");
    expect(masteryCurtain(undefined, false)).toBeNull();
  });

  // TUTOR-02 part 2: the win plays only when the server granted the prize. A pass without a grant (she already owns it)
  // still gets its own happy picture, which never says she won it again.
  it("a pass with no prize granted is a cheer, never the unlock", async () => {
    const { masteryCurtain } = await import("../bonus/bonusFlow");
    expect(masteryCurtain("passed", false)).toBe("cheer");
    expect(masteryCurtain("passed", undefined)).toBe("cheer");
    expect(masteryCurtain("not-yet", true)).toBe("reveal");
  });

  it("the stage is told when she already owns the prize, and an owned prize is never shown wrapped", () => {
    const owned = { enabled: true, prize, meter: { filled: 5, total: 5, unlocked: true, wrapped: true } };
    expect(curtainData(owned, "reveal", true)).toMatchObject({ owned: true, wrapped: false, quick: true });
    expect(curtainData(owned, "cheer", true)).toMatchObject({ mode: "cheer", owned: true, quick: true });
    expect(curtainData({ enabled: true, prize, meter: { filled: 5, total: 5, unlocked: false, wrapped: true } }, "reveal", true)).toMatchObject({ owned: false, wrapped: true });
  });
});
