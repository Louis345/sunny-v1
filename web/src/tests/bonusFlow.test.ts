import { describe, expect, it } from "vitest";
import { cleanAnswer, curtainData, shouldOpenCurtains, starAction } from "../bonus/bonusFlow";

const prize = { id: "game:chess", name: "Chess", previewVideo: "/bonus/curtain/prize/chess-demo.webm", poster: "/bonus/curtain/prize/chess-poster.jpg" };

describe("bonus flow", () => {
  it("opens the curtains once, only when there is something to do", () => {
    expect(shouldOpenCurtains({ enabled: true, phase: "check" }, false)).toBe(true);
    expect(shouldOpenCurtains({ enabled: true, phase: "ready" }, true)).toBe(false);
    expect(shouldOpenCurtains({ enabled: true, phase: "waiting" }, false)).toBe(false);
    expect(shouldOpenCurtains({ enabled: false }, false)).toBe(false);
  });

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
