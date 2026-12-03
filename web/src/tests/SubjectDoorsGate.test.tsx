import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SubjectDoorsGate, SUBJECT_DOOR_OPENED_EVENT } from "../components/SubjectDoors/SubjectDoorsGate";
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

describe("her subject doors on the kiosk", () => {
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
    await waitFor(() => expect(screen.getByText("her map")).toBeTruthy(), { timeout: 3000 });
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
    await waitFor(() => expect(screen.getByText("her map")).toBeTruthy(), { timeout: 3000 });
    expect(played.mock.calls.map(([label]) => label)).toContain("subject-door-reveal");
  });

  it("the announcer's door line starts when a door opens, by tap or voice, and never for a door that stays shut", async () => {
    answer(200, { ok: true, domain: "math", switched: true });
    const onDoorOpening = vi.fn();
    gate([ready("spelling", true), ready("math"), building("reading")], { onDoorOpening });
    fireEvent.click(screen.getByRole("button", { name: "math door" }));
    await waitFor(() => expect(onDoorOpening).toHaveBeenCalledWith("math"));
    await waitFor(() => expect(screen.getByText("her map")).toBeTruthy(), { timeout: 3000 });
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
    await waitFor(() => expect(screen.getByText("her map")).toBeTruthy(), { timeout: 3000 });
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
    await waitFor(() => expect(screen.getByText("her map")).toBeTruthy(), { timeout: 3000 });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(refreshPacket).toHaveBeenCalledTimes(1);
    expect(sendEvent).toHaveBeenCalledWith(expect.objectContaining({ action: "chosen", domain: "math", via: "voice", words: "math please" }));
  });
});
