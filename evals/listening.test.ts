import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";

vi.mock("../src/agents/elli/run", () => ({ runAgent: vi.fn() }));
vi.mock("../src/deepgram-turn", () => ({ connectFlux: vi.fn(async (callbacks: unknown) => { ears = callbacks as Ears; return { close: () => {} }; }) }));

import { runAgent } from "../src/agents/elli/run";
import { handleBonusGameEvent } from "../src/bonus/bonusCompanion";
import { noteScreenMoment } from "../src/server/screenReport";
import { SessionManager } from "../src/server/session-manager";

/**
 * Does she listen? The turn half of the listening eval (evals/README.md): the real turn code, with the speech service's
 * events and an AI reply that takes as long as a real one. Every line is invented. The words half is listeningReplay.ts.
 *
 * Why a child caught it: she said stop and was talked over. Why the log did not: a turned-down companion that is still
 * playing her sentence logs "dismissed". Why the lab did not: it tested the word "stop" at the end of a turn, never
 * "stop talking", never the live words, and never what an event on the screen did ten seconds later.
 */
type Ears = { onStartOfTurn(): void; onInterim(text: string): void; onEagerEndOfTurn(text: string): void; onTurnResumed(): void; onEndOfTurn(text: string): void };
let ears: Ears;

const folder = path.join(process.cwd(), "src/prompts/companions");
const companions = fs.readdirSync(folder).filter((id) => fs.existsSync(path.join(folder, id, "personality.md")));
const LINE = "Once upon a time a small fox walked all the way to the sea. ";

async function talk(id: string, more: Record<string, unknown> = {}) {
  const messages: Array<{ type: string; [key: string]: unknown }> = [];
  const ws = { readyState: WebSocket.OPEN, OPEN: WebSocket.OPEN, send: (raw: string) => messages.push(JSON.parse(raw)) };
  const s = new SessionManager(ws as unknown as WebSocket, "creator") as any;
  s.companion = { ...s.companion, name: id, wakeNames: [id] };
  s.companionPresence = "summoned";
  s.companionInteractionMode = "conversation";
  Object.assign(s, more);
  await s.connectDeepgram();
  /** Her words as the speech service sends them: live, growing, then the finished turn. */
  const says = async (text: string) => { hears(text); await vi.advanceTimersByTimeAsync(300); ears.onEndOfTurn(text); await vi.advanceTimersByTimeAsync(50); };
  const hears = (text: string) => { ears.onStartOfTurn(); const words = text.split(" "); words.forEach((_, i) => ears.onInterim(words.slice(0, i + 1).join(" "))); };
  const cuts = () => messages.filter((m) => m.type === "audio_cancel").length;
  const event = async () => { noteScreenMoment(s, "A star lit up."); await s.reactToRewardDrop({ homeworkId: "h", nodeId: "n" }).catch(() => {}); await s.runCompanionCheckIn("[System event: she finished a game]"); await vi.advanceTimersByTimeAsync(4_000); };
  return { s, says, hears, cuts, event, messages };
}
const asked = () => vi.mocked(runAgent).mock.calls.map(([options]) => String((options as { userMessage: string }).userMessage));
let log: string[];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date", "setImmediate", "clearImmediate"] });
  log = [];
  vi.spyOn(console, "log").mockImplementation((...line) => { log.push(line.join(" ")); });
  // First word after 2 s, and then she keeps talking until she is cut off.
  vi.mocked(runAgent).mockImplementation(async (options: any) => {
    await new Promise((done) => setTimeout(done, 2_000));
    if (options.signal?.aborted) return "";
    options.onToken(LINE);
    return LINE;
  });
});
afterEach(() => { vi.mocked(runAgent).mockReset(); vi.useRealTimers(); vi.restoreAllMocks(); });

const STOPS = (name: string) => ["Stop.", "Stop talking.", "Be quiet.", `${name}, stop.`, "Go away.", "Shh.", "Can you please stop talking?", "Enough."];

describe.each(companions)("%s", (id) => {
  describe.each([["on a board", {}], ["at a tutor door", { tutorVisit: true }]])("%s", (_place, where) => {
    it.each(STOPS(id))("%s: silent on the live words, and until she is called", async (stop) => {
      const { s, says, hears, cuts, event } = await talk(id, where);
      await says(`${id}, tell me a story?`);
      await vi.advanceTimersByTimeAsync(2_500);
      expect(s.turnSM.getState()).toBe("SPEAKING");
      hears(stop);
      expect(cuts()).toBe(1); // before her turn is over
      ears.onEndOfTurn(stop);
      await vi.advanceTimersByTimeAsync(5_000);
      await event();
      await says("Can I have the blue one?"); // said to someone else, and a question
      await vi.advanceTimersByTimeAsync(30_000);
      expect(asked()).toHaveLength(1);
      expect(s.companionPresence).toBe("collapsed");
      await says(`${id}, are you there?`);
      expect(asked()).toHaveLength(2);
    });
  });

  it("stops while she is still thinking", async () => {
    const { says, event } = await talk(id);
    await says("Tell me a story.");
    await says("Be quiet.");
    await event();
    expect(log.join("\n")).not.toMatch(/token\(/);
    expect(asked()).toHaveLength(1);
  });

  it("wait: silent for the screen, and the child's next words are heard without a name", async () => {
    const { says, cuts, event } = await talk(id);
    await says("Tell me a story.");
    await vi.advanceTimersByTimeAsync(2_500);
    await says("Wait.");
    expect(cuts()).toBe(1);
    await event();
    expect(asked()).toHaveLength(1);
    await says("I want to tell you about my fish.");
    expect(asked()).toHaveLength(2);
  });

  it("no is an answer", async () => {
    const { s, says } = await talk(id);
    await says("Ask me something.");
    await vi.advanceTimersByTimeAsync(2_500);
    s.turnSM.onSpeakingDone();
    await says("No.");
    expect(asked()).toHaveLength(2);
    expect(s.companionPresence).toBe("summoned");
  });

  it("her own voice in the room does not stop her", async () => {
    const { s, says, hears, cuts } = await talk(id);
    vi.mocked(runAgent).mockImplementation(async (options: any) => { options.onToken("Wait, wait, the fox had to stop at the red gate first. "); return ""; });
    await says("Tell me a story.");
    hears("wait wait the fox had to stop at the red gate");
    expect(cuts()).toBe(0);
    expect(s.turnSM.getState()).toBe("SPEAKING");
  });

  it("she goes on before the reply is heard: one reply, to all of it", async () => {
    const { says, hears } = await talk(id);
    await says("Can we do the one with");
    await vi.advanceTimersByTimeAsync(700);
    hears("the dragons and the ice");
    await vi.advanceTimersByTimeAsync(3_000); // she is still talking when the first reply would have started
    expect(log.join("\n")).not.toMatch(/token\(/);
    ears.onEndOfTurn("the dragons and the ice");
    await vi.advanceTimersByTimeAsync(3_000);
    expect(log.filter((line) => line.includes("token("))).toHaveLength(1);
    expect(asked().at(-1)).toContain("Can we do the one with the dragons and the ice");
    expect(log.filter((line) => line.includes("[waiting-for-the-rest]"))).toHaveLength(1);
  });

  it("a report during a check starts no reply, and is kept for the evening review", async () => {
    const { s, says } = await talk(id);
    handleBonusGameEvent(s, { moment: "check-open" });
    await says("The button does not work.");
    expect(asked()).toHaveLength(0);
    expect(s.roomTalk.lines().map((line: { text: string }) => line.text)).toEqual(["The button does not work."]);
  });
});

describe("the edges, once", () => {
  it("the log says how fast she was silent, and whether she still was 30 seconds later", async () => {
    const { says } = await talk("elli");
    await says("Tell me a story.");
    await vi.advanceTimersByTimeAsync(2_500);
    await says("Stop talking.");
    await vi.advanceTimersByTimeAsync(30_000);
    expect(log.filter((line) => /\[companion\] \[stopped\] \[by-child\] heard=live .*silent_ms=\d+/.test(line))).toHaveLength(1);
    expect(log.filter((line) => /\[companion\] \[stop-check\] \[silent\] after_ms=30000/.test(line))).toHaveLength(1);
  });

  it("holds a reply twice for one thought, then answers whatever happens next", async () => {
    const { says, hears } = await talk("elli");
    await says("One");
    for (const part of ["and then two", "and then three", "and then four"]) { await vi.advanceTimersByTimeAsync(300); await says(part); }
    expect(log.filter((line) => line.includes("[waiting-for-the-rest]"))).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(log.filter((line) => line.includes("token("))).not.toHaveLength(0);
    hears("x"); // no throw after the cap
  });

  it("answers the first part when nothing follows it", async () => {
    const { says, hears } = await talk("elli");
    await says("What is a volcano");
    hears("um so the");
    await vi.advanceTimersByTimeAsync(12_000);
    expect(asked().at(-1)).toContain("What is a volcano");
    expect(log.filter((line) => line.includes("token("))).toHaveLength(1);
  });

  it("the finished turn may repeat the first part: it is said once", async () => {
    const { says, hears } = await talk("elli");
    await says("What is a volcano");
    hears("What is a volcano made of");
    ears.onEndOfTurn("What is a volcano made of?");
    await vi.advanceTimersByTimeAsync(3_000);
    expect(asked().at(-1)).toMatch(/^What is a volcano made of\?/);
  });

  it("a lesson's own line is not hers and plays on", async () => {
    const { s, says, cuts } = await talk("elli", { activeGameNarrationRequestId: "word-1" });
    s.turnSM.getState = () => "SPEAKING";
    await says("Stop talking.");
    expect(cuts()).toBe(0);
    expect(s.activeGameNarrationRequestId).toBe("word-1");
  });

  it("a spelling word that is a stop word stays her answer", async () => {
    const { s, says } = await talk("elli", { activeWord: "enough" });
    await says("Enough.");
    expect(s.companionPresence).toBe("summoned");
    expect(asked()).toHaveLength(1);
  });

  it("a screen that wants her awake does not wake her; the child's tap does", async () => {
    const { s, says, messages } = await talk("elli");
    await says("Stop talking.");
    s.setCompanionPresence("summoned", "client");
    expect(s.companionPresence).toBe("collapsed");
    expect(messages.filter((m) => m.type === "companion_presence").at(-1)).toMatchObject({ state: "collapsed", resting: true });
    s.setCompanionPresence("summoned", "tap");
    expect(s.companionPresence).toBe("summoned");
    expect(messages.filter((m) => m.type === "companion_presence").at(-1)).not.toHaveProperty("resting");
  });
});
