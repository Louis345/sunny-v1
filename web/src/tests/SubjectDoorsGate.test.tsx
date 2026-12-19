import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SubjectDoorsGate, SUBJECT_DOOR_OPENED_EVENT, REVEAL_FADE_MS } from "../components/SubjectDoors/SubjectDoorsGate";
import { DOOR_FLIGHT_S, DOOR_OPEN_S } from "../components/SubjectDoors/SubjectHallway";
import type { SubjectDoor } from "../../../src/shared/subjectDoor";
import * as gameSfx from "../utils/gameSfx";

// Subject doors (owner, 2026-12-01): after her companion greets her, a child with two or more subjects sees a hallway of
// picture doors and picks one; with one subject she goes straight to her map as before. A ready door opens through the
// server (which alone decides), plays the opening and then shows that subject's real board. A building door shimmers
// and does not switch her. On the map a home door takes her back to the hallway, but never while a game is open.
const ready = (domain: SubjectDoor["domain"], current = false): SubjectDoor => ({ domain, ready: true, building: false, testDate: null, current });
const building = (domain: SubjectDoor["domain"]): SubjectDoor => ({ domain, ready: false, building: true, testDate: null, current: false });

function gate(subjects: SubjectDoor[], overrides: Partial<Parameters<typeof SubjectDoorsGate>[0]> = {}) {
  const refreshPacket = vi.fn(async () => null);
  const sendEvent = vi.fn();
  const view = render(
    <SubjectDoorsGate childId="ila" subjects={subjects} inGame={false} completedStops={0} companion={null}
      refreshPacket={refreshPacket} sendEvent={sendEvent} {...overrides}>
      <div>her map</div>
    </SubjectDoorsGate>,
  );
  return { ...view, refreshPacket, sendEvent };
}

const fetchMock = vi.fn();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const answer = (status: number, body: unknown) => fetchMock.mockResolvedValueOnce({ ok: status < 300, status, json: async () => body });

describe("her subject doors on the kiosk", { timeout: 10_000 }, () => {
  it("goes straight to her map when she has one subject", () => {
    gate([ready("spelling", true)]);
    expect(screen.getByText("her map")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "spelling door" })).toBeNull();
    expect(screen.queryByRole("button", { name: "back to my doors" })).toBeNull();
  });

  it("shows the hallway when she has two subjects, and records the doors shown", () => {
    const { sendEvent } = gate([ready("spelling", true), ready("math")]);
    expect(screen.queryByText("her map")).toBeNull();
    expect(screen.getByRole("button", { name: "spelling door" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "math door" })).toBeTruthy();
    expect(sendEvent).toHaveBeenCalledWith(expect.objectContaining({ action: "shown", subjects: [
      { domain: "spelling", ready: true, building: false }, { domain: "math", ready: true, building: false }] }));
  });

  it("a lane with no board at all is not a door", () => {
    gate([ready("spelling", true), { domain: "math", ready: false, building: false, testDate: null, current: false }]);
    expect(screen.getByText("her map")).toBeTruthy();
  });

  it("tapping a ready door opens it through the server, then shows that subject's board", async () => {
    answer(200, { ok: true, domain: "math", switched: true });
    const { refreshPacket, sendEvent } = gate([ready("spelling", true), ready("math")]);
    fireEvent.click(screen.getByRole("button", { name: "math door" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/child-experience/ila/subject", expect.objectContaining({ method: "POST", body: JSON.stringify({ domain: "math", via: "tap" }) })));
    await waitFor(() => expect(screen.getByText("her map")).toBeTruthy(), { timeout: 5000 });
    expect(refreshPacket).toHaveBeenCalledTimes(1);
    expect(sendEvent).toHaveBeenCalledWith(expect.objectContaining({ action: "chosen", domain: "math", via: "tap", order: 1 }));
  });

  // Owner 2026-12-02 (Saori kiosk, Reina): "the door room should have a magical sound when seeing the board, it's a new
  // experience". The board appeared in silence after the door's creak and whoosh.
  it("plays a magical reveal the moment her board appears after a door", async () => {
    const played = vi.spyOn(gameSfx, "playSynth").mockImplementation(() => undefined as never);
    answer(200, { ok: true, domain: "math", switched: true });
    gate([ready("spelling", true), ready("math")]);
    fireEvent.click(screen.getByRole("button", { name: "math door" }));
    await waitFor(() => expect(screen.getByText("her map")).toBeTruthy(), { timeout: 5000 });
    expect(played.mock.calls.map(([label]) => label)).toContain("subject-door-reveal");
  });

  it("the announcer's door line starts when a door opens, by tap or voice, and never for a door that stays shut", async () => {
    answer(200, { ok: true, domain: "math", switched: true });
    const onDoorOpening = vi.fn();
    gate([ready("spelling", true), ready("math"), building("reading")], { onDoorOpening });
    fireEvent.click(screen.getByRole("button", { name: "math door" }));
    await waitFor(() => expect(onDoorOpening).toHaveBeenCalledWith("math"));
    await waitFor(() => expect(screen.getByText("her map")).toBeTruthy(), { timeout: 5000 });
    expect(onDoorOpening).toHaveBeenCalledTimes(1);
  });

  it("no door line for a building door", async () => {
    answer(409, { ok: false, domain: "math", reason: "board_building" });
    const onDoorOpening = vi.fn();
    const { sendEvent } = gate([ready("spelling", true), building("math")], { onDoorOpening });
    fireEvent.click(screen.getByRole("button", { name: "math door" }));
    await waitFor(() => expect(sendEvent).toHaveBeenCalledWith(expect.objectContaining({ action: "refused" })));
    expect(onDoorOpening).not.toHaveBeenCalled();
  });

  it("tapping a building door does not switch her", async () => {
    answer(409, { ok: false, domain: "math", reason: "board_building" });
    const { refreshPacket, sendEvent } = gate([ready("spelling", true), building("math")]);
    const door = screen.getByRole("button", { name: "math door" });
    expect(door.getAttribute("data-state")).toBe("building");
    fireEvent.click(door);
    await waitFor(() => expect(sendEvent).toHaveBeenCalledWith(expect.objectContaining({ action: "refused", domain: "math", reason: "board_building", via: "tap" })));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByText("her map")).toBeNull();
    expect(refreshPacket).not.toHaveBeenCalled();
  });

  it("the home door takes her back to the hallway, and is hidden while a game is open", async () => {
    answer(200, { ok: true, domain: "spelling", switched: false });
    const { rerender, sendEvent, refreshPacket } = gate([ready("spelling", true), ready("math")]);
    fireEvent.click(screen.getByRole("button", { name: "spelling door" }));
    await waitFor(() => expect(screen.getByText("her map")).toBeTruthy(), { timeout: 5000 });
    const subjects = [ready("spelling", true), ready("math")];
    rerender(<SubjectDoorsGate childId="ila" subjects={subjects} inGame completedStops={2} companion={null} refreshPacket={refreshPacket} sendEvent={sendEvent}><div>her map</div></SubjectDoorsGate>);
    expect(screen.queryByRole("button", { name: "back to my doors" })).toBeNull();
    rerender(<SubjectDoorsGate childId="ila" subjects={subjects} inGame={false} completedStops={2} companion={null} refreshPacket={refreshPacket} sendEvent={sendEvent}><div>her map</div></SubjectDoorsGate>);
    fireEvent.click(screen.getByRole("button", { name: "back to my doors" }));
    expect(screen.queryByText("her map")).toBeNull();
    expect(screen.getByRole("button", { name: "math door" })).toBeTruthy();
    expect(sendEvent).toHaveBeenCalledWith(expect.objectContaining({ action: "home", from: "spelling", stopsDone: 2 }));
  });

  it("a door her companion opened by voice plays and shows the board, with her words saved", async () => {
    const { refreshPacket, sendEvent } = gate([ready("spelling", true), ready("math")]);
    act(() => { window.dispatchEvent(new CustomEvent(SUBJECT_DOOR_OPENED_EVENT, { detail: { domain: "math", switched: true, words: "math please" } })); });
    await waitFor(() => expect(screen.getByText("her map")).toBeTruthy(), { timeout: 5000 });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(refreshPacket).toHaveBeenCalledTimes(1);
    expect(sendEvent).toHaveBeenCalledWith(expect.objectContaining({ action: "chosen", domain: "math", via: "voice", words: "math please" }));
  });
});

// SES-1209-01 (owner, kiosk 2026-12-09): the door opened, the flight ended on a full white-gold flash, and the board
// appeared in one frame: she was "plopped" onto it. The trip through the door is now long enough to feel, and the board
// mounts under the same flash, which fades away to reveal it. Visual only, so no log line caught it; the lab had no test
// on the moment after the flight.
describe("going through a door eases into her board", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
  // The server says the door opens; React commits the opening (and its timer starts) when this act ends.
  const tapMathDoor = async () => { fireEvent.click(screen.getByRole("button", { name: "math door" })); await tick(0); };
  const TRIP_MS = (DOOR_OPEN_S + DOOR_FLIGHT_S) * 1000;

  it("the trip through the door (open, then fly) lasts at least 2.5 s with motion on", () => {
    expect(TRIP_MS).toBeGreaterThanOrEqual(2500);
  });

  it("the flat hallway does not drop her on the board before the trip is over", async () => {
    answer(200, { ok: true, domain: "math", switched: true });
    gate([ready("spelling", true), ready("math")]);
    await tapMathDoor();
    await tick(2400);
    expect(screen.queryByText("her map")).toBeNull();
    await tick(TRIP_MS - 2400 + 50);
    expect(screen.getByText("her map")).toBeTruthy();
  });

  it("the board mounts under the flash, which fades away over at least 600 ms, then is gone", async () => {
    answer(200, { ok: true, domain: "math", switched: true });
    gate([ready("spelling", true), ready("math")]);
    await tapMathDoor();
    await tick(TRIP_MS + 50);
    expect(screen.getByText("her map")).toBeTruthy();
    const veil = screen.getByTestId("board-reveal");
    expect(veil.style.background).toContain("radial-gradient");
    expect(REVEAL_FADE_MS).toBeGreaterThanOrEqual(600);
    expect(veil.style.animationDuration).toBe(`${REVEAL_FADE_MS}ms`);
    await tick(REVEAL_FADE_MS - 100);
    expect(screen.queryByTestId("board-reveal")).toBeTruthy();
    await tick(200);
    expect(screen.queryByTestId("board-reveal")).toBeNull();
    expect(screen.getByText("her map")).toBeTruthy();
  });

  it("with one subject there is no flight and no flash over her board", () => {
    gate([ready("spelling", true)]);
    expect(screen.getByText("her map")).toBeTruthy();
    expect(screen.queryByTestId("board-reveal")).toBeNull();
  });
});

// DONE-01 (human catch 2026-12-18): a subject whose homework was all played opened onto a waiting screen where nothing
// could ever come. Owner: "if there are no assignments the door is locked." The door stays in the hallway, locked.
describe("a subject with no new homework", { timeout: 10_000 }, () => {
  const locked = (domain: SubjectDoor["domain"]): SubjectDoor => ({ domain, ready: false, building: false, testDate: null, current: false, done: "waiting_for_graded_work" });
  it("is a locked door, shown with a lock and recorded as locked", () => {
    const { sendEvent } = gate([ready("spelling", true), locked("math")]);
    const door = screen.getByRole("button", { name: "math door" });
    expect(door.getAttribute("data-state")).toBe("locked");
    expect(door.querySelector(".sd-door-lock")).toBeTruthy();
    expect(door.querySelector(".sd-shimmer")).toBeNull();
    expect(sendEvent).toHaveBeenCalledWith(expect.objectContaining({ action: "shown", subjects: [
      { domain: "spelling", ready: true, building: false }, { domain: "math", ready: false, building: false, locked: true }] }));
  });
  it("tapping it wobbles and never switches her or opens a waiting screen", async () => {
    answer(409, { ok: false, domain: "math", reason: "no_new_homework" });
    const { refreshPacket, sendEvent } = gate([ready("spelling", true), locked("math")]);
    fireEvent.click(screen.getByRole("button", { name: "math door" }));
    await waitFor(() => expect(sendEvent).toHaveBeenCalledWith(expect.objectContaining({ action: "refused", domain: "math", reason: "no_new_homework", via: "tap" })));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByText("her map")).toBeNull();
    expect(refreshPacket).not.toHaveBeenCalled();
  });
});

// DONE-01 review: the kiosk normally draws the 3D hallway, which read only `ready` and drew a locked door as one about
// to open. Both hallways and the doors-shown record must take a door's state from the one shared rule.
describe("one door state for every hallway", () => {
  it("ready, building or locked, from the shared rule", async () => {
    const { doorState } = await import("../../../src/shared/subjectDoor");
    expect(doorState({ domain: "math", ready: true, building: false, testDate: null, current: false })).toBe("ready");
    expect(doorState({ domain: "math", ready: false, building: true, testDate: null, current: false })).toBe("building");
    expect(doorState({ domain: "math", ready: false, building: false, testDate: null, current: false, done: "assignment_complete" })).toBe("locked");
  });
  it("the 3D hallway uses it: a locked door gets a lock and no almost-ready shimmer", async () => {
    const fs = await import("node:fs");
    const scene = fs.readFileSync("src/components/SubjectDoors/subjectHallwayScene.ts", "utf8");
    expect(scene).toContain("state: doorState(door)");
    expect(scene).toContain('const building = d.state === "building", locked = d.state === "locked";');
    expect(scene).toContain('if (rig.state === "locked") this.addDoorLock');
  });
});

// DONE-01 review: with her only subject locked, the house button on a waiting screen led to a hallway with nothing to open.
describe("the house button needs a door she can open", () => {
  it("is not drawn when every door is locked, and is drawn when one can open", async () => {
    const { houseButtonDrawn, homeDoorVisible } = await import("../components/SubjectDoors/SubjectDoorsGate");
    const lockedMath: SubjectDoor = { domain: "math", ready: false, building: false, testDate: null, current: true, done: "waiting_for_graded_work" };
    expect(houseButtonDrawn([lockedMath], false, true)).toBe(false);
    expect(houseButtonDrawn([ready("spelling"), lockedMath], false, true)).toBe(true);
    expect(homeDoorVisible([ready("spelling"), lockedMath], false)).toBe(true);
  });
});

// TUTOR-01 lab invariant: a child whose homework doors were all locked had nothing to do, and the bonus could not reach
// her. Logs said `[subject-door] [refused]`, which looks correct; nothing said this child had nothing at all to do.
// With the tutor door on, her hallway always has a door she can open, even with one subject and that one locked.
describe("the tutor door keeps her hallway open (TUTOR-01)", () => {
  const lockedMath: SubjectDoor = { domain: "math", ready: false, building: false, testDate: null, current: true, done: "waiting_for_graded_work" };
  it("one locked subject plus the tutor door is a hallway (the bonus layer draws the door there; TutorDoor.test.tsx)", () => {
    const onHallwayChange = vi.fn();
    gate([lockedMath], { tutorDoor: true, onHallwayChange });
    expect(screen.queryByText("her map")).toBeNull();
    expect(screen.getByRole("button", { name: "math door" }).getAttribute("data-state")).toBe("locked");
    expect(onHallwayChange).toHaveBeenLastCalledWith(true);
  });

  it("the tutor door arriving after the gate drew her board (one subject) opens her hallway, before she chose anything", () => {
    const view = gate([lockedMath]);
    expect(screen.getByText("her map")).toBeTruthy();
    view.rerender(
      <SubjectDoorsGate childId="demo-child" subjects={[lockedMath]} inGame={false} completedStops={0} companion={null}
        refreshPacket={vi.fn(async () => null)} sendEvent={vi.fn()} tutorDoor>
        <div>her map</div>
      </SubjectDoorsGate>,
    );
    expect(screen.queryByText("her map")).toBeNull();
    expect(screen.getByRole("button", { name: "math door" })).toBeTruthy();
  });

  it("knows when every homework door is locked", async () => {
    const { homeworkAllLocked } = await import("../components/SubjectDoors/SubjectDoorsGate");
    expect(homeworkAllLocked([lockedMath])).toBe(true);
    expect(homeworkAllLocked([lockedMath, ready("spelling")])).toBe(false);
    expect(homeworkAllLocked([])).toBe(false);
  });

  it("one subject and no tutor door still goes straight to her map, as before", () => {
    gate([ready("spelling", true)]);
    expect(screen.getByText("her map")).toBeTruthy();
  });

  it("the tutor door counts as a door she can open for the house button and the home door", async () => {
    const { houseButtonDrawn, homeDoorVisible } = await import("../components/SubjectDoors/SubjectDoorsGate");
    expect(houseButtonDrawn([lockedMath], false, true, true)).toBe(true);
    expect(homeDoorVisible([ready("spelling")], false, true)).toBe(true);
    expect(homeDoorVisible([ready("spelling")], false, false)).toBe(false);
  });
});
