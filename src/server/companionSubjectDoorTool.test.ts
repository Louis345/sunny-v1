import { afterEach, describe, expect, it, vi } from "vitest";

// Subject doors by voice (owner, 2026-12-01): her companion hears her and decides when to open a door; no code reads
// her words for subject names. The tool opens the door through the same rule as a tap, and its result says ok or why
// not, so her companion can explain in her own words. It exists only where a door can be reached (the hallway, or her
// board with its home door), never inside a game, so the kiosk companion keeps at most five tools.
const open = vi.hoisted(() => vi.fn());
vi.mock("./subjectDoors", async (original) => ({ ...await original<typeof import("./subjectDoors")>(), openSubjectDoor: open }));

import { createSubjectDoorTools } from "./companionSubjectDoorTool";
import { describeSubjectDoorsForCompanion } from "./subjectDoors";
import { describeScreenForCompanion, normalizeScreenReport } from "./screenReport";

type DoorTool = { description?: string; execute?: (input: object, options: never) => Promise<unknown> };
function host(screen: Record<string, unknown> | null, words = "can we do math now") {
  const opened: unknown[] = [], recorded: unknown[] = [];
  const tools = createSubjectDoorTools({
    childId: () => "lab-child", screen: () => normalizeScreenReport(screen), childWords: () => words,
    opened: (result, said) => opened.push({ result, said }), record: (action, fields) => recorded.push({ action, fields }),
  }) as Record<string, DoorTool>;
  return { tools, opened, recorded };
}

afterEach(() => open.mockReset());

describe("her companion's door tool", () => {
  it("is offered on the hallway and on a board that shows the home door, and nowhere else", () => {
    expect(Object.keys(host({ screen: "hallway" }).tools)).toEqual(["openSubjectDoor"]);
    expect(Object.keys(host({ screen: "board", boardId: "b1", homeDoor: true }).tools)).toEqual(["openSubjectDoor"]);
    expect(host({ screen: "board", boardId: "b1" }).tools).toEqual({});
    expect(host({ screen: "activity", boardId: "b1", nodeId: "n1", homeDoor: true }).tools).toEqual({});
    expect(host(null).tools).toEqual({});
  });

  it("opens the door she asked for and tells the kiosk, with her words", async () => {
    open.mockReturnValue({ ok: true, domain: "math", switched: true });
    const { tools, opened, recorded } = host({ screen: "hallway" });
    expect(tools.openSubjectDoor.description).not.toMatch(/say|tell her/i);
    await expect(tools.openSubjectDoor.execute!({ subject: "math" }, undefined as never)).resolves.toEqual({ ok: true, domain: "math", switched: true });
    expect(open).toHaveBeenCalledWith("lab-child", "math", { via: "voice", words: "can we do math now" });
    expect(opened).toEqual([{ result: { ok: true, domain: "math", switched: true }, said: "can we do math now" }]);
    expect(recorded).toEqual([{ action: "voice-request", fields: { domain: "math", ok: true, words: "can we do math now" } }]);
  });

  it("returns the refusal so her companion can explain, and the kiosk does not move", async () => {
    open.mockReturnValue({ ok: false, domain: "math", reason: "board_building" });
    const { tools, opened, recorded } = host({ screen: "hallway" });
    await expect(tools.openSubjectDoor.execute!({ subject: "math" }, undefined as never)).resolves.toEqual({ ok: false, domain: "math", reason: "board_building" });
    expect(opened).toEqual([]);
    expect(recorded).toEqual([{ action: "voice-request", fields: { domain: "math", ok: false, reason: "board_building", words: "can we do math now" } }]);
  });
});

describe("what her companion is told", () => {
  it("names her subjects, which boards are ready or building and the open one; test dates only on lookUp (Part 6)", () => {
    const doors = [
      { domain: "spelling" as const, ready: true, building: false, testDate: "2026-12-04", current: true },
      { domain: "math" as const, ready: false, building: true, testDate: null, current: false },
    ];
    const facts = describeSubjectDoorsForCompanion(doors);
    expect(facts).toContain("spelling: board ready (open now)");
    expect(facts).toContain("math: board still being built");
    expect(describeSubjectDoorsForCompanion(doors, { detail: true })).toContain("spelling: board ready, school test 2026-12-04 (open now)");
    expect(describeSubjectDoorsForCompanion([{ domain: "spelling", ready: true, building: false, testDate: null, current: true }])).toBe("");
  });

  it("describes the hallway as her doors with no board open", () => {
    const report = normalizeScreenReport({ screen: "hallway" });
    expect(report).toEqual({ screen: "hallway" });
    expect(describeScreenForCompanion({ report, boards: { published: [], newest: undefined }, activityContext: "", activityNodeId: undefined }))
      .toMatch(/subject doors are showing.*No board is open/s);
  });
});
