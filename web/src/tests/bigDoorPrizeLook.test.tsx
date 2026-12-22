import { fireEvent, render, screen, waitFor, cleanup } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SubjectDoorsGate, type SubjectDoorEvent } from "../components/SubjectDoors/SubjectDoorsGate";
import { forgetDoorChains } from "../components/SubjectDoors/doorChains";
import type { ChildExperiencePacket } from "../../../src/profiles/childExperiencePacket";
import type { SubjectDoor, SurpriseRoom } from "../../../src/shared/subjectDoor";

// Her locked big door (owner, 2026-12-22: "there's chains on it... there's like a play button, which is confusing"). A tap
// used to part a curtain with a green play button that only closed it, so a chained door looked open and playable. A
// chained door now stays shut: a card shows what is behind it, a lock, and the chains left, each one the way to its door.
const door = (domain: SubjectDoor["domain"], reps: number, need: number, current = false): SubjectDoor =>
  ({ domain, ready: true, building: false, testDate: null, current, goal: null, repsToday: 0, testPlan: { testDate: "2030-04-09", repsToPass: need, reps } });
const today = (opened: boolean): SurpriseRoom => ({ day: "2030-04-05", ready: false, opened });

let sent: SubjectDoorEvent[] = [];
beforeEach(() => {
  sent = []; forgetDoorChains();
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ ok: true, available: false }) })));
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function hallway(childId: string, subjects: SubjectDoor[], surpriseRoom: SurpriseRoom) {
  return render(
    <SubjectDoorsGate childId={childId} subjects={subjects} surpriseRoom={surpriseRoom} inGame={false} completedStops={0} companion={null}
      loadPacket={async () => ({ packet: {} as ChildExperiencePacket, apply: () => {} })} sendEvent={(event) => { sent.push(event); }}>
      <div>her map</div>
    </SubjectDoorsGate>,
  );
}

describe("a tap on her locked big door", () => {
  it("stays shut: a lock, what is behind it, and what is left on each chain, with nothing to play", () => {
    hallway("look-a", [door("spelling", 11, 20, true), door("math", 0, 30)], today(false));
    fireEvent.click(screen.getByTestId("grand-door"));
    const card = screen.getByTestId("big-door-card");
    expect(card.querySelector("video")?.hasAttribute("controls")).toBe(false);
    expect(screen.getByRole("button", { name: "spelling: 9 left" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "math: 30 left" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /play|continue/i })).toBeNull();
    expect(screen.getByTestId("grand-door").getAttribute("data-open")).toBe("false");
    expect(sent.filter((event) => event.action === "prize_look")).toEqual([expect.objectContaining({ left: "spelling:9,math:30" })]);
  });

  it("a chain takes her to the door that breaks it", async () => {
    hallway("look-b", [door("spelling", 0, 20, true), door("math", 0, 30)], today(false));
    fireEvent.click(screen.getByTestId("grand-door"));
    fireEvent.click(screen.getByRole("button", { name: "spelling: 20 left" }));
    expect(screen.queryByTestId("big-door-card")).toBeNull();
    await waitFor(() => expect(sent.find((event) => event.action === "chosen")).toMatchObject({ domain: "spelling" }));
  });

  it("a finished chain is not listed, and an open door shows no card", () => {
    const first = hallway("look-c", [door("spelling", 20, 20, true), door("math", 0, 30)], today(false));
    fireEvent.click(screen.getByTestId("grand-door"));
    expect(screen.queryByRole("button", { name: /^spelling: / })).toBeNull();
    first.unmount();
    hallway("look-d", [door("spelling", 20, 20, true), door("math", 30, 30)], today(true));
    fireEvent.click(screen.getByTestId("grand-door"));
    expect(screen.queryByTestId("big-door-card")).toBeNull();
  });
});
