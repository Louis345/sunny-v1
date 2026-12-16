// Owner, 2026-11-25: each companion keeps a small toolkit — no more than 5 tools at any moment.
// Saori logs (11/18–11/25) showed 6 of 11 tools ever called; the rest were noise in every turn.
//
// Lab invariant (12/16, one companion everywhere, Part 4): the board with a door, a spelling check and a video call each
// handed the model 6 tools. Why the human caught it: the owner counted the tools in a turn the companion fumbled. Why the
// logs did not: they name the tools called, never the tools offered. Why the lab missed it: this test counted the
// toolkit BEFORE the runner added the side-talk clock, and no test counted a call at all. It now counts the final list
// each surface hands the model.
import { afterEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { SessionManager } from "./session-manager";
import { createSessionContext } from "./session-context";
import { generateAdventureMapVoiceToolDocs } from "../agents/elli/tools/generateToolDocs";
import { companionTurnTools, showroomCallTools } from "./companionCoreTools";

vi.mock("../agents/elli/run", () => ({ runAgent: vi.fn().mockResolvedValue(""), buildAgentTools: vi.fn(() => ({})) }));

const MAX_COMPANION_TOOLS = 5;
const CORE = ["companionAct", "lookUp", "note"];

function mockWs(): WebSocket {
  return { readyState: WebSocket.OPEN, OPEN: WebSocket.OPEN, send: vi.fn(), close: vi.fn(), on: vi.fn(), removeAllListeners: vi.fn() } as unknown as WebSocket;
}

/** The final tool list a kiosk homework turn hands the model (what the runner passes to runAgent). */
function kioskTurnTools(sessionType: "spelling" | "math" | "homework" | null,
  opts: { snapshot?: Record<string, unknown>; screenReport?: Record<string, unknown>; speech?: boolean } = {}): string[] {
  vi.stubEnv("ADVENTURE_MAP", "true");
  const sm = new SessionManager(mockWs(), "Ila") as unknown as Record<string, unknown> & { buildAgentToolkit(): Record<string, unknown> };
  sm.isSpellingSession = sessionType === "spelling";
  sm.ctx = createSessionContext({ childName: "Ila", sessionType: sessionType as never });
  sm.ttsBridge = opts.speech === false ? null : { setSpeechRate: vi.fn(async (speed: number) => ({ speed })), getSpeechRate: () => 1 };
  if (opts.snapshot) sm.currentBoardSnapshot = opts.snapshot;
  if (opts.screenReport) sm.screenReport = opts.screenReport;
  return Object.keys(companionTurnTools(sm)).sort();
}

const sorted = (names: string[]) => [...names].sort();
const spellingCheck = { nodeId: "n1", itemId: "i1", launchToken: "t1", itemIndex: 0, phase: "response", spellingTarget: "night", spellingSupportMode: "stimulus_only" };

describe("companion tool budget: the final list each surface hands the model", () => {
  afterEach(() => vi.unstubAllEnvs());

  for (const sessionType of ["spelling", "math", "homework", null] as const) {
    it(`kiosk board (${sessionType ?? "no session type"}): companionAct, lookUp, note, setSpeechRate`, () => {
      expect(kioskTurnTools(sessionType, { screenReport: { screen: "board", boardId: "b1" } })).toEqual(sorted([...CORE, "setSpeechRate"]));
    });
  }

  it("board with a door: the door is the one place tool (5)", () => {
    expect(kioskTurnTools("homework", { screenReport: { screen: "hallway" } })).toEqual(sorted([...CORE, "setSpeechRate", "openSubjectDoor"]));
    expect(kioskTurnTools("homework", { screenReport: { screen: "board", boardId: "b1", homeDoor: true } })).toEqual(sorted([...CORE, "setSpeechRate", "openSubjectDoor"]));
  });

  it("open activity: no place tool fits (4)", () => {
    expect(kioskTurnTools("math", { snapshot: { nodeId: "n1", itemId: "i1" }, screenReport: { screen: "activity", boardId: "b1", nodeId: "n1" } }))
      .toEqual(sorted([...CORE, "setSpeechRate"]));
  });

  it("spelling check: spelling help is the one place tool, never beside the door (5)", () => {
    expect(kioskTurnTools("spelling", { snapshot: spellingCheck })).toEqual(sorted([...CORE, "setSpeechRate", "spellingHelp"]));
    expect(kioskTurnTools("spelling", { snapshot: spellingCheck, screenReport: { screen: "board", homeDoor: true } })).toEqual(sorted([...CORE, "setSpeechRate", "spellingHelp"]));
  });

  it("speech disabled: setSpeechRate is gone, nothing takes its place", () => {
    expect(kioskTurnTools("homework", { screenReport: { screen: "hallway" }, speech: false })).toEqual(sorted([...CORE, "openSubjectDoor"]));
  });

  it("video call: companionAct, lookUp, note, lookAtMyself, openCompanionActivity (5); the self-look turn drops lookAtMyself", () => {
    const names = (input: Parameters<typeof showroomCallTools>[0]) => showroomCallTools(input).map(tool => tool.name).sort();
    expect(names({ mode: "video_call" })).toEqual(sorted([...CORE, "lookAtMyself", "openCompanionActivity"]));
    expect(names({ mode: "video_call", visualSnapshot: { reason: "self_look" } as never })).toEqual(sorted([...CORE, "openCompanionActivity"]));
    expect(names({ mode: "showroom" })).toEqual(sorted([...CORE, "openCompanionActivity"]));
  });

  it("no surface hands the model more than five tools, and none of the retired record tools", () => {
    const retired = ["recordChildSignal", "recordProductIssue", "rememberWhatChildCallsMe", "recallAboutHer", "keepTimeOnSideTalk"];
    const lists = [
      kioskTurnTools("spelling", { snapshot: spellingCheck, screenReport: { screen: "board", homeDoor: true } }),
      kioskTurnTools("homework", { screenReport: { screen: "hallway" } }),
      showroomCallTools({ mode: "video_call" }).map(tool => tool.name),
    ];
    for (const list of lists) {
      expect(list.length, list.join(",")).toBeLessThanOrEqual(MAX_COMPANION_TOOLS);
      for (const name of retired) expect(list).not.toContain(name);
    }
  });

  it("describes only tools the companion actually has", () => {
    const toolkit = kioskTurnTools("spelling", { snapshot: spellingCheck });
    const described = [...generateAdventureMapVoiceToolDocs().matchAll(/^### (\w+)/gm)].map((m) => m[1]);
    expect(described).toEqual(expect.arrayContaining(["lookUp", "note"]));
    for (const name of described) expect(toolkit).toContain(name);
  });
});
