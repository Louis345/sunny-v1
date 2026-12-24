import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SubjectDoorsGate, type SubjectDoorEvent } from "../components/SubjectDoors/SubjectDoorsGate";
import type { ChildExperiencePacket } from "../../../src/profiles/childExperiencePacket";
import type { SubjectDoor, SurpriseRoom } from "../../../src/shared/subjectDoor";

// 2026-12-22: a child whose homework was all finished had a battle waiting, but her big door was drawn only while she
// had homework reps to earn, so there was no door to open. The server log said the battle was offered; nothing said it
// was out of reach. The door now stands whenever a battle is waiting, and she opens it herself with a tap.
const door = (domain: SubjectDoor["domain"], plan: { reps: number; need: number } | null, current = false): SubjectDoor =>
  ({ domain, ready: true, building: false, testDate: null, current, goal: null, repsToday: 0, testPlan: plan ? { testDate: "2030-04-09", repsToPass: plan.need, reps: plan.reps } : null });
const today = (opened: boolean): SurpriseRoom => ({ day: "2030-04-05", ready: false, opened });
const assign = vi.fn();
let sent: SubjectDoorEvent[] = [], available = true;
beforeEach(() => {
  sent = []; available = true; assign.mockReset();
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ available, offerId: available ? "owner:2030-04-05" : null, reason: available ? undefined : "no_bar" }) })));
  vi.stubGlobal("location", { ...window.location, search: "?child=tester", assign });
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const gate = (childId: string, subjects: SubjectDoor[], room: SurpriseRoom, atTutor = false) => (
  <SubjectDoorsGate childId={childId} subjects={subjects} surpriseRoom={room} inGame={false} completedStops={0} companion={null} atTutor={atTutor}
    loadPacket={async () => ({ packet: {} as ChildExperiencePacket, apply: () => {} })} sendEvent={(event) => { sent.push(event); }}><div>her map</div></SubjectDoorsGate>);
const hallway = (childId: string, subjects: SubjectDoor[], room: SurpriseRoom) => render(gate(childId, subjects, room));

describe("her big door when a battle is waiting", () => {
  it("stands there with no homework left, waits for her tap, then opens into the battle", async () => {
    hallway("battle-a", [door("spelling", null, true), door("math", null)], today(false));
    const big = await screen.findByTestId("grand-door");
    expect(big.getAttribute("data-open")).toBe("false");
    await new Promise((resolve) => setTimeout(resolve, 1600));
    expect(assign).not.toHaveBeenCalled(); // never pulled in: the door is hers to open
    expect(sent.some((event) => event.action === "battle_ready")).toBe(true);
    // A door she can open wears no lock and no chains.
    expect(screen.getByTestId("grand-door").getAttribute("data-ready")).toBe("true");
    expect(screen.queryByTestId("grand-lock")).toBeNull();
    fireEvent.click(screen.getByTestId("grand-door")); fireEvent.click(screen.getByTestId("grand-door"));
    await waitFor(() => expect(screen.getByTestId("grand-door").getAttribute("data-open")).toBe("true"));
    await waitFor(() => expect(assign).toHaveBeenCalledTimes(1), { timeout: 5000 });
    expect(String(assign.mock.calls[0][0])).toContain("/face-off?child=battle-a");
  }, 10_000);

  it("a door that already gave today's chest goes straight in on a tap", async () => {
    hallway("battle-b", [door("spelling", { reps: 5, need: 5 }, true), door("math", { reps: 5, need: 5 })], today(true));
    await waitFor(() => expect(sent.some((event) => event.action === "battle_ready")).toBe(true));
    fireEvent.click(screen.getByTestId("grand-door"));
    await waitFor(() => expect(assign).toHaveBeenCalledTimes(1), { timeout: 1000 });
  });

  // 2026-12-24: a battle was opened for a child while she was behind her tutor door. She came back to a locked door,
  // because the hallway had asked once, before the visit; only a page reload opened it.
  it("looks again when she comes back from her tutor door", async () => {
    available = false;
    const doors = [door("spelling", null, true), door("math", null)], view = hallway("battle-d", doors, today(false));
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    view.rerender(gate("battle-d", doors, today(false), true));
    available = true;
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(fetch).toHaveBeenCalledTimes(1); // never in the middle of a lesson
    view.rerender(gate("battle-d", doors, today(false)));
    expect((await screen.findByTestId("grand-door")).getAttribute("data-ready")).toBe("true");
  });

  it("no battle and no homework: no door that promises nothing", async () => {
    available = false;
    hallway("battle-c", [door("spelling", null, true), door("math", null)], today(false));
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(screen.queryByTestId("grand-door")).toBeNull();
  });
});
