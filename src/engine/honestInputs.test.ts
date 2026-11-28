import { describe, expect, it } from "vitest";
import { gameProblems, reportsHelpHonestly } from "./spellingGameBuilder";
import { paperExposure } from "./longitudinalLearning";

// Contract 64, honest inputs (owner 2026-11-28; Fable's blind design: fix the inputs before the loop learns from them).
// Reina 11/27: her Quest answers were saved with help "unknown" because the built game never called reportHint, so
// nothing could say whether help was on screen; "unknown" never counts as on her own, so her work vanished from
// the record. Ila 11/16: her home paper reused 12 problems Sunny had shown her on 11/10, and the paper was saved with
// exposure "unknown" for every problem.

const MATH = `<!doctype html><html><body><script>window.openItem("a","1"); window.fireAttemptEvent({target:"a",attemptedValue:"40"}); window.reportStep("go","Go"); window.sendNodeComplete({completed:true});</script></body></html>`;

describe("a built game says how it helps, so her answers are never saved as help unknown", () => {
  it("is sent back when it neither reports its hints nor declares it shows none", () => {
    expect(gameProblems(MATH, "math").some(row => /reportHint|data-sunny-no-help/.test(row))).toBe(true);
    expect(gameProblems(MATH.replace("<body>", "<body data-sunny-no-help>"), "math").some(row => /reportHint|data-sunny-no-help/.test(row))).toBe(false);
    expect(gameProblems(MATH.replace("window.reportStep", 'window.reportHint("a","the tens"); window.reportStep'), "math").some(row => /reportHint|data-sunny-no-help/.test(row))).toBe(false);
  });
  it("counts a game that declares no on-screen help as honest about help", () => {
    expect(reportsHelpHonestly(MATH)).toBe(false);
    expect(reportsHelpHonestly(MATH.replace("<body>", "<body data-sunny-no-help>"))).toBe(true);
    expect(reportsHelpHonestly(MATH.replace("window.reportStep", 'window.reportHint("a","x"); window.reportStep'))).toBe(true);
  });
});

describe("each paper problem is marked seen or unseen from what Sunny showed her before the paper", () => {
  const cycle = {
    nodes: [{ nodeId: "g1", evidenceContract: { itemContracts: { "p-24": { id: "p-24", prompt: "Round 24 to the nearest ten." } } } }],
    observations: [{ itemId: "p-24", sourceId: "activity:s:g1", observedAt: "2026-11-10T20:00:00Z", prompt: undefined },
      { itemId: "x", sourceId: "activity:s:g1", observedAt: "2026-11-20T20:00:00Z", prompt: "Round 81 to the nearest ten." }],
  } as never;
  it("marks a problem she answered in Sunny before the paper as previously practiced, and a new one as unseen", () => {
    expect(paperExposure(cycle, "Round 24 to the nearest ten.", "2026-11-16T12:00:00Z")).toBe("previously_practiced");
    expect(paperExposure(cycle, "  round 24 to the nearest TEN ", "2026-11-16T12:00:00Z")).toBe("previously_practiced");
    expect(paperExposure(cycle, "Round 37 to the nearest ten.", "2026-11-16T12:00:00Z")).toBe("unseen");
    // Shown only after the paper: still unseen when she did the paper.
    expect(paperExposure(cycle, "Round 81 to the nearest ten.", "2026-11-16T12:00:00Z")).toBe("unseen");
  });
});
