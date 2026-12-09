import { describe, expect, it } from "vitest";
import { LESSON_CONTRACT, TUTOR_PROMPT, lessonContractProblems, tutorFolder, tutorPrompt, withoutPlannerThinking } from "./bonusTutor";

describe("tutor prompt", () => {
  it("is pinned: any added steering shows up as a failing test in review", () => {
    expect(TUTOR_PROMPT).toBe([
      "You are a tutor. This is your student.",
      "Goal: she can do {skill} on her own, and still can 30 days from now.",
      "You have her full record. You decide everything: what to teach, how, how much, and how often the bonus comes back.",
      "Before you teach, write down your plan, why you chose it, and what score you expect.",
    ].join("\n"));
  });

  it("fills only the skill", () => {
    expect(tutorPrompt("rounding to the nearest ten and hundred")).toContain("Goal: she can do rounding to the nearest ten and hundred on her own");
  });

  it("never mentions fun, games, format or length", () => {
    expect(TUTOR_PROMPT.toLowerCase()).not.toMatch(/fun|game|dopamine|replay|graphics|short|long|minutes/);
  });
});

describe("tutor folder wall", () => {
  it("drops the Planner's thinking at any depth", () => {
    const cleaned = withoutPlannerThinking({
      name: "x",
      academicTheory: { hypothesis: "secret" },
      nested: { plannerRationale: "secret", engagementHypothesis: "secret", score: 4, predictions: [1], journal: "secret", keep: { decisionTrace: "secret", ok: true } },
      list: [{ plannerBet: "secret", answer: 12 }],
    });
    expect(JSON.stringify(cleaned)).not.toContain("secret");
    expect(cleaned).toEqual({ name: "x", nested: { score: 4, keep: { ok: true } }, list: [{ answer: 12 }] });
  });

  it("holds her record, her day-0 scores and none of the check items", () => {
    const folder = tutorFolder({
      chart: {
        identity: { displayName: "Kid" }, demographics: { age: 9 },
        childVoice: { said: ["likes chess"] }, teachingNotes: [{ text: "needs reminders to go slow" }],
        learningCycle: { academicTheory: { hypothesis: "planner secret" } },
        activeSessionPlan: { plannerRationale: "planner secret" },
      },
      skill: "rounding",
      day0: { right: 3, total: 10, nearRight: 2, nearTotal: 6, farRight: 1, farTotal: 4 },
      ownHistory: [],
    });
    const text = JSON.stringify(folder);
    expect(text).toContain("likes chess");
    expect(text).toContain("needs reminders to go slow");
    expect(text).not.toContain("planner secret");
    expect(text).not.toMatch(/Round \d+ to the nearest/);
    expect(folder.day0).toEqual({ right: 3, total: 10, nearRight: 2, nearTotal: 6, farRight: 1, farTotal: 4 });
  });

  it("stays within the size budget", () => {
    const big = { childVoice: { said: Array.from({ length: 50000 }, (_, i) => `line ${i}`) } };
    const folder = tutorFolder({ chart: big, skill: "rounding", day0: null, ownHistory: [] });
    expect(JSON.stringify(folder).length).toBeLessThan(80000);
  });
});

describe("lessonContractProblems", () => {
  const ok = `<!doctype html><html><body><script>parent.postMessage({ type: "bonus_complete", right: 3, total: 5 }, "*");</script></body></html>`;
  it("accepts a page that reports completion to the bonus", () => {
    expect(lessonContractProblems(ok)).toEqual([]);
  });
  it("rejects a page that never reports completion", () => {
    expect(lessonContractProblems("<html><body>hi</body></html>")).toContain("missing bonus_complete postMessage");
  });
  it("rejects external scripts other than allowed CDNs", () => {
    expect(lessonContractProblems(ok.replace("<script>", `<script src="https://evil.example.com/x.js"></script><script>`))).toContain("script from a host that is not allowed: evil.example.com");
  });
  it("rejects any robotic browser voice (owner rule 2026-12-09: ElevenLabs only)", () => {
    expect(lessonContractProblems(ok.replace("</script>", "speechSynthesis.speak(new SpeechSynthesisUtterance('hi'));</script>"))).toContain("uses the browser voice (speechSynthesis); speak through bonus_say instead");
  });
  it("tells the tutor to speak through bonus_say and never the browser voice", () => {
    expect(LESSON_CONTRACT).toContain("bonus_say");
    expect(LESSON_CONTRACT).toMatch(/never use speechSynthesis/i);
  });
  it("rejects pages over the size limit", () => {
    expect(lessonContractProblems(ok + " ".repeat(600_000))).toContain("page is larger than 500000 characters");
  });
});
