import { describe, expect, it, vi } from "vitest";
import { STREAM_CEILING_MS } from "../engine/plannerTransport";
import { BLIND_CHECK_SKILLS } from "./blindCheck";
import { LESSON_CONTRACT, MASTERY_FACTS, NEXT_PICK_PROMPT, PICK_PROMPT, practiceFacts, SKILL_LABELS, runSkillPick, TUTOR_PROMPT, TUTOR_STALL_MS, URGENT_CONTRACT, URGENT_PROMPT, lessonContractProblems, runTutor, tutorFolder, tutorPrompt, withoutPlannerThinking } from "./bonusTutor";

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

describe("urgent focus tutor (BONUS-02)", () => {
  it("pins the urgent prompt: the homework's main misconception, taught the most efficient way, its own call", () => {
    expect(URGENT_PROMPT).toBe([
      "You are a tutor. This is your student.",
      "Urgent: she has a test on her current homework soon.",
      "Goal: find the main misconception in her current homework from her wrong answers, and teach it the most efficient way possible so she can do it on her own.",
      "You have her homework record. You decide everything: what the misconception is, how to teach it, how much, and how often the bonus comes back before the test.",
      "Give her a few practice items taken from her homework.",
      "Before you teach, write down your plan, why you chose it, and what score you expect.",
    ].join("\n"));
  });

  it("asks for practice answers with what she answered, through bonus_answer", () => {
    expect(URGENT_CONTRACT).toContain(LESSON_CONTRACT);
    expect(URGENT_CONTRACT).toMatch(/bonus_answer[^\n]*response/);
  });

  const brief = { homework: { homeworkId: "hw-math-demo", recordFound: true }, why: "test soon", wrongAnswers: [{ itemId: "i1", prompt: "Round 47", herAnswer: "40" }], items: [], plannerLatest: null, stopFocus: [], tried: [], resultsByStop: {}, student: {} } as never;

  it("sends the urgent brief and prompt, never the rounding skill goal", async () => {
    const sent: Array<{ messages: Array<{ content: string }> }> = [];
    const message = { id: "m", stop_reason: "tool_use", usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: "tool_use", name: "deliver_bonus", input: { cyclePlan: { plannedBonuses: 2, spacingDays: [0, 1] }, bet: { plan: "p", why: "w", expectedScore: 8 }, lessonHtml: "<html>bonus_complete postMessage(</html>" } }] };
    const stream = vi.fn((request: (typeof sent)[number]) => { sent.push(request); return { on: () => {}, finalMessage: async () => message }; });
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const out = await runTutor({ client: { messages: { stream } } as never, urgent: brief, firstBonus: true });
      expect(out.plan).toEqual({ plannedBonuses: 2, spacingDays: [0, 1] });
      const text = sent[0]!.messages[0]!.content;
      expect(text).toContain("Urgent: she has a test on her current homework soon.");
      expect(text).toContain("\"herAnswer\":\"40\"");
      expect(text).not.toContain("rounding whole numbers");
    } finally { log.mockRestore(); }
  });

  it("is cut only when the stream goes silent, not at a fixed 300 s", async () => {
    vi.useFakeTimers({ now: 0 });
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      let signal: AbortSignal | undefined;
      const stream = vi.fn((_r: unknown, options: { signal: AbortSignal }) => { signal = options.signal; return { on: () => {}, finalMessage: () => new Promise((_res, rej) => signal!.addEventListener("abort", () => rej(signal!.reason))) }; });
      const caught = runTutor({ client: { messages: { stream } } as never, urgent: brief, firstBonus: true }).catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(TUTOR_STALL_MS + 1000);
      expect(String(await caught)).toContain("planner_stream_stalled");
    } finally { vi.useRealTimers(); log.mockRestore(); err.mockRestore(); }
  });

  // Kiosk 12/12: two stream events, then 120 s of silence, twice. Opus 5.5 streams its thinking with empty text unless
  // the request asks for summarized display, and the SDK drops pings, so a long think looked like a dead stream.
  it("asks for summarized thinking so thinking time streams as activity", async () => {
    const sent: Array<Record<string, unknown>> = [];
    const message = { id: "m", stop_reason: "tool_use", usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: "tool_use", name: "deliver_bonus", input: { cyclePlan: { plannedBonuses: 1, spacingDays: [0] }, bet: { plan: "p", why: "w", expectedScore: 8 }, lessonHtml: "<html>bonus_complete postMessage(</html>" } }] };
    const stream = vi.fn((request: Record<string, unknown>) => { sent.push(request); return { on: () => {}, finalMessage: async () => message }; });
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      await runTutor({ client: { messages: { stream } } as never, urgent: brief, firstBonus: true });
      expect(sent[0]).toMatchObject({ thinking: { type: "adaptive", display: "summarized" } });
    } finally { log.mockRestore(); }
  });

  it("tolerates a silent think as long as the one that succeeded (265 s), under the 15-minute ceiling", () => {
    expect(TUTOR_STALL_MS).toBeGreaterThanOrEqual(300000);
    expect(TUTOR_STALL_MS).toBeLessThan(STREAM_CEILING_MS);
  });
});

describe("the tutor picks the skill (BONUS-03)", () => {
  it("pins the pick prompt: her need from her record, an untaught comparison, and why; nothing else", () => {
    expect(PICK_PROMPT).toBe([
      "You are a tutor. This is your student.",
      "Choose the one skill from the menu that she most needs to learn, from her record. You will teach it in a few bonus lessons over about a month.",
      "Also choose a second skill from the menu that you will not teach. It is the untaught comparison: her blind checks on both skills show whether your teaching worked, so choose one she could also still improve on.",
      "Write down why you chose them.",
    ].join("\n"));
    expect(PICK_PROMPT.toLowerCase()).not.toMatch(/fun|game|rounding|dopamine/);
  });

  it("has a plain label for every skill on the menu", () => {
    for (const skill of BLIND_CHECK_SKILLS) expect(SKILL_LABELS[skill]).toMatch(/\w{4,}/);
  });

  it("sends her record and the menu with labels, and returns what the tutor picked with its usage", async () => {
    const sent: Array<{ model: string; messages: Array<{ content: string }>; tools: Array<{ name: string; input_schema: { properties: Record<string, { enum?: string[] }> } }> }> = [];
    const message = { id: "m", stop_reason: "tool_use", usage: { input_tokens: 900, output_tokens: 80 }, content: [{ type: "tool_use", name: "pick_skills", input: { taughtSkill: "division-facts", controlSkill: "elapsed-time", why: "misses sharing problems" } }] };
    const stream = vi.fn((request: (typeof sent)[number]) => { sent.push(request); return { on: () => {}, finalMessage: async () => message }; });
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const out = await runSkillPick({ client: { messages: { stream } } as never, chart: { childVoice: { said: ["likes owls"] }, planner: { theory: "secret" } }, menu: BLIND_CHECK_SKILLS });
      expect(out).toEqual({ taught: "division-facts", control: "elapsed-time", why: "misses sharing problems", usage: { inputTokens: 900, outputTokens: 80 } });
      const text = sent[0]!.messages[0]!.content;
      expect(text).toContain(PICK_PROMPT);
      expect(text).toContain("likes owls");
      expect(text).not.toContain("secret");
      for (const skill of BLIND_CHECK_SKILLS) expect(text).toContain(`${skill}: ${SKILL_LABELS[skill]}`);
      expect(sent[0]!.tools[0]!.input_schema.properties.taughtSkill!.enum).toEqual([...BLIND_CHECK_SKILLS]);
    } finally { log.mockRestore(); }
  });
});

describe("the tutor door's facts (TUTOR-01)", () => {
  const folder = tutorFolder({ chart: {}, skill: "division-facts", day0: null, ownHistory: [] });

  it("gives the tutor no way to call the test (TUTOR-02): the meter opens it", async () => {
    const sent: Array<{ messages: Array<{ content: string }>; tools: Array<{ input_schema: { properties: Record<string, unknown>; required: string[] } }> }> = [];
    const message = { id: "m", stop_reason: "tool_use", usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: "tool_use", name: "deliver_bonus", input: { bet: { plan: "p", why: "w", expectedScore: 9 }, readyForTest: true, lessonHtml: "<html>bonus_complete postMessage(</html>" } }] };
    const stream = vi.fn((request: (typeof sent)[number]) => { sent.push(request); return { on: () => {}, finalMessage: async () => message }; });
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const out = await runTutor({ client: { messages: { stream } } as never, skill: "division-facts", folder, firstBonus: false });
      expect(out).not.toHaveProperty("readyForTest");
      const schema = sent[0]!.tools[0]!.input_schema;
      expect(schema.properties).not.toHaveProperty("readyForTest");
      expect(schema.required).not.toContain("readyForTest");
      expect(sent[0]!.messages[0]!.content).toContain(MASTERY_FACTS);
    } finally { log.mockRestore(); }
  });

  it("states the test and the pass rule as facts, with no order about when to call it", () => {
    expect(MASTERY_FACTS).toContain("8 of 10");
    expect(MASTERY_FACTS).toContain("3 of the 4 word problems");
    expect(MASTERY_FACTS).toMatch(/You do not see them before she takes it/);
    expect(MASTERY_FACTS).not.toMatch(/\b(must|always|should)\b/i);
  });

  // TUTOR-02: the tutor was told that finishing its lessons wins the prize. The meter opens the test; the test wins it.
  it("says the meter opens the test and only the test wins the prize", async () => {
    expect(MASTERY_FACTS).toContain("5 bars");
    expect(MASTERY_FACTS).toMatch(/practice set/);
    expect(MASTERY_FACTS).toMatch(/later day/);
    expect(MASTERY_FACTS).toMatch(/finishing your lessons does not win it/);
    expect(MASTERY_FACTS).not.toContain("readyForTest");
    const sent: Array<{ tools: Array<{ input_schema: { properties: { cyclePlan: { properties: { plannedBonuses: { description: string } } } } } }> }> = [];
    const message = { id: "m", stop_reason: "tool_use", usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: "tool_use", name: "deliver_bonus", input: { cyclePlan: { plannedBonuses: 2, spacingDays: [0, 1] }, bet: { plan: "p", why: "w", expectedScore: 9 }, lessonHtml: "<html>bonus_complete postMessage(</html>" } }] };
    const stream = vi.fn((request: (typeof sent)[number]) => { sent.push(request); return { on: () => {}, finalMessage: async () => message }; });
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      await runTutor({ client: { messages: { stream } } as never, skill: "division-facts", folder, firstBonus: true });
      const told = sent[0]!.tools[0]!.input_schema.properties.cyclePlan.properties.plannedBonuses.description;
      expect(told).toMatch(/passing the test wins her prize/);
      expect(told).not.toMatch(/wins her prize when she finishes/);
    } finally { log.mockRestore(); }
  });
});


describe("what the tutor is told about what follows a test (TUTOR-02 parts 2 and 3)", () => {
  it("no longer says it never sees the items or that nothing is taught after a pass", () => {
    expect(MASTERY_FACTS).not.toMatch(/You never see them/);
    expect(MASTERY_FACTS).not.toMatch(/no teaching on it in between/);
    expect(MASTERY_FACTS).toMatch(/each question she missed with the answer she gave/);
    expect(MASTERY_FACTS).toMatch(/does not show her those questions again/);
    expect(MASTERY_FACTS).toMatch(/practice sets light 4 of the 5 bars/);
    expect(MASTERY_FACTS).toMatch(/3 review questions inside her practice sets after about 3, 7 and 14 days/);
    expect(MASTERY_FACTS).toMatch(/30 and 60 days after the pass/);
    expect(MASTERY_FACTS).toMatch(/herPracticeSetsThisRun/);
    expect(MASTERY_FACTS).not.toMatch(/\b(must|always|should)\b/i);
  });

  it("her practice answers reach the folder as bounded facts: counts for all of them, lists for the latest", () => {
    const rows = Array.from({ length: 400 }, (_, i) => ({ question: `Round ${100 + i} to the nearest ten.`, herAnswer: String(i), correct: i % 4 !== 0 }));
    const facts = practiceFacts("rounding", rows)!;
    expect(facts).toMatchObject({ skill: "rounding", answered: 400, right: 300 });
    expect(facts.missed).toHaveLength(30);
    expect(facts.latest).toHaveLength(30);
    expect(facts.latest[29]).toEqual({ question: "Round 499 to the nearest ten.", herAnswer: "399", correct: true });
    expect(facts.missed[29]).toEqual({ question: "Round 496 to the nearest ten.", herAnswer: "396" });
    expect(practiceFacts("rounding", [])).toBeNull();
    const folder = tutorFolder({ chart: {}, skill: "rounding", day0: null, ownHistory: [], practice: facts });
    expect(folder.herPracticeSetsThisRun).toEqual(facts);
    expect(JSON.stringify(facts).length).toBeLessThan(8000);
    expect(tutorFolder({ chart: {}, skill: "rounding", day0: null, ownHistory: [] })).not.toHaveProperty("herPracticeSetsThisRun");
  });

  it("pins the next-skill pick: only the skill to teach is asked for, and the comparison skill stays", async () => {
    expect(NEXT_PICK_PROMPT).toBe([
      "You are a tutor. This is your student.",
      "Choose the one skill from the menu that she most needs to learn next, from her record. You will teach it in bonus lessons, and she also practices it in sets written by code.",
      "The untaught comparison skill is already chosen and stays the same: {control}. It is not on the menu.",
      "Write down why you chose it.",
    ].join("\n"));
    const sent: Array<{ messages: Array<{ content: string }>; tools: Array<{ input_schema: { properties: Record<string, unknown>; required: string[] } }> }> = [];
    const message = { id: "m", stop_reason: "tool_use", usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: "tool_use", name: "pick_skills", input: { taughtSkill: "elapsed-time", why: "next" } }] };
    const stream = vi.fn((request: (typeof sent)[number]) => { sent.push(request); return { on: () => {}, finalMessage: async () => message }; });
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const out = await runSkillPick({ client: { messages: { stream } } as never, chart: {}, menu: ["elapsed-time", "division-facts"], control: "rounding" });
      expect(out).toMatchObject({ taught: "elapsed-time", control: "rounding", why: "next" });
      const schema = sent[0]!.tools[0]!.input_schema;
      expect(schema.properties).not.toHaveProperty("controlSkill");
      expect(schema.required).toEqual(["taughtSkill", "why"]);
      expect(sent[0]!.messages[0]!.content).toContain("stays the same: rounding (");
      expect(sent[0]!.messages[0]!.content).not.toContain("Also choose a second skill");
    } finally { log.mockRestore(); }
  });
});
