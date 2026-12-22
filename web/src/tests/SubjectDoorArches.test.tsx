import { fireEvent, render, screen, waitFor, cleanup } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SubjectDoorsGate } from "../components/SubjectDoors/SubjectDoorsGate";
import type { ChildExperiencePacket } from "../../../src/profiles/childExperiencePacket";
import type { SubjectDoor, SurpriseRoom } from "../../../src/shared/subjectDoor";

// Subject doors, step 2 (owner, 2026-12-01; approved mock with gems, grand door and surprise room). REPS-01 (owner,
// 2026-12-12): the star arches over the doors are gone; her ONE bar to the tests is the only progress display and the
// only door trigger. The grand door has one gem per bar section (lit when that section is full); when the server says
// the bar is full, the kiosk asks once for the surprise room; the kiosk only displays. Human-caught: three progress
// displays with three rules (arches, two bars, the door) and the door opened from a daily goal far short of the bars.
const door = (domain: SubjectDoor["domain"], goal: number | null, reps: number, current = false, plan: { reps: number; need: number } | null = null): SubjectDoor =>
  ({ domain, ready: true, building: false, testDate: null, current, goal: goal === null ? null : { reps: goal, why: "Planner's bet." }, repsToday: reps,
    testPlan: plan ? { testDate: "2030-04-09", repsToPass: plan.need, reps: plan.reps } : null });
const full = { reps: 5, need: 5 };
const today = (ready: boolean, opened: boolean): SurpriseRoom => ({ day: "2026-12-01", ready, opened });
const chest = { homeworkId: "subject-doors:2026-12-01", nodeId: "surprise-room", kind: "epic", rarity: "epic", coins: 30, bonusChance: 0.4, callSeconds: 20 };

const fetchMock = vi.fn();
let logs: string[] = [];
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  logs = [];
  vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => { logs.push(args.map(String).join(" ")); });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function hallway(childId: string, subjects: SubjectDoor[], surpriseRoom: SurpriseRoom | null = null) {
  return render(
    <SubjectDoorsGate childId={childId} subjects={subjects} surpriseRoom={surpriseRoom} inGame={false} completedStops={0} companion={null}
      loadPacket={async () => ({ packet: {} as ChildExperiencePacket, apply: () => {} })} sendEvent={() => {}}>
      <div>her map</div>
    </SubjectDoorsGate>,
  );
}
describe("her doors and the grand door follow the one bar", () => {
  it("draws no star arches, and no grand door from a daily goal alone", () => {
    hallway("arch-a", [door("spelling", 3, 3, true), door("math", 2, 2)], today(false, false));
    expect(document.querySelector(".sd-star")).toBeNull();
    expect(screen.queryByTestId("arch-spelling")).toBeNull();
    expect(screen.queryByTestId("grand-door")).toBeNull();
    expect(surpriseRequests()).toHaveLength(0);
  });

  it("lights a gem per full bar section, not per daily goal; the room stays shut while the bar is not full", async () => {
    hallway("arch-c", [door("spelling", 2, 2, true, { reps: 1, need: 4 }), door("math", 3, 0, false, full)], today(false, false));
    expect(screen.getByTestId("gem-spelling").getAttribute("data-lit")).toBe("false");
    expect(screen.getByTestId("gem-math").getAttribute("data-lit")).toBe("true");
    expect(screen.getByTestId("grand-door").getAttribute("data-open")).toBe("false");
    await new Promise(resolve => setTimeout(resolve, 1200));
    expect(surpriseRequests()).toHaveLength(0);
  });
});

/** Requests for the surprise room itself. The open door may also ask whether a face-off is offered (companion swap). */
const surpriseRequests = () => fetchMock.mock.calls.filter((call) => String(call[0]).includes("/surprise-room"));

describe("the surprise room", () => {
  it("opens the grand door once when every goal is full, and shows the chest the server gave", async () => {
    fetchMock.mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ ok: true, granted: true, chest, balance: 130 }) });
    const first = hallway("room-a", [door("spelling", 2, 2, true, full), door("math", 1, 1, false, full)], today(true, false));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/child-experience/room-a/surprise-room", expect.objectContaining({ method: "POST" })), { timeout: 5000 });
    await waitFor(() => expect(screen.getByTestId("grand-door").getAttribute("data-open")).toBe("true"));
    await waitFor(() => expect(screen.getByTestId("surprise-chest")).toBeTruthy(), { timeout: 6000 });
    expect(screen.getByText("Epic chest")).toBeTruthy();
    // Back to the hallway the same day (the packet may not have caught up): no second request, no second ceremony.
    first.unmount();
    hallway("room-a", [door("spelling", 2, 2, true, full), door("math", 1, 1, false, full)], today(true, false));
    await new Promise(resolve => setTimeout(resolve, 1500));
    expect(surpriseRequests()).toHaveLength(1);
    expect(screen.queryByTestId("surprise-chest")).toBeNull();
    expect(screen.getByTestId("grand-door").getAttribute("data-open")).toBe("true");
  }, 15_000);

  it("a room already opened today stays open and asks for nothing", async () => {
    hallway("room-b", [door("spelling", 2, 2, true, full), door("math", 1, 1, false, full)], today(true, true));
    await new Promise(resolve => setTimeout(resolve, 1500));
    expect(surpriseRequests()).toEqual([]);
    expect(screen.getByTestId("grand-door").getAttribute("data-open")).toBe("true");
    expect(screen.queryByTestId("surprise-chest")).toBeNull();
  });

  // Reward goals (owner, 2026-12-02): when the surprise room also unlocked a goal item, she sees it light up after her chest.
  it("reveals the goal item the server unlocked once she collects her chest", async () => {
    fetchMock.mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ ok: true, granted: true, chest, balance: 130, unlocked: { itemId: "outfit:sakura-kimono", name: "Sakura Kimono" } }) });
    hallway("room-d", [door("spelling", 2, 2, true, full), door("math", 1, 1, false, full)], today(true, false));
    // (The reveal shows the unlocked item's own picture: 👘 for a kimono, 🦊 for the fox mask.)
    await waitFor(() => expect(screen.getByTestId("surprise-chest")).toBeTruthy(), { timeout: 8000 });
    expect(screen.queryByTestId("goal-unlocked")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /tap to open/i }));
    fireEvent.click(await screen.findByRole("button", { name: /^collect$/i }, { timeout: 8000 }));
    const reveal = await screen.findByTestId("goal-unlocked");
    expect(reveal.textContent).toContain("Sakura Kimono");
    expect(reveal.textContent).toContain("👘");
    expect(logs.join("\n")).toMatch(/ 🎮 \[subject-door\] \[surprise\] \[unlocked-shown\] child=room-d item=outfit:sakura-kimono/);
    fireEvent.click(reveal);
    expect(screen.queryByTestId("goal-unlocked")).toBeNull();
  }, 20_000);

  it("a hair piece's reveal shows its own picture", async () => {
    fetchMock.mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ ok: true, granted: true, chest, balance: 130, unlocked: { itemId: "outfit:fox-mask", name: "Fox Mask" } }) });
    hallway("room-e", [door("spelling", 2, 2, true, full), door("math", 1, 1, false, full)], today(true, false));
    await waitFor(() => expect(screen.getByTestId("surprise-chest")).toBeTruthy(), { timeout: 8000 });
    fireEvent.click(screen.getByRole("button", { name: /tap to open/i }));
    fireEvent.click(await screen.findByRole("button", { name: /^collect$/i }, { timeout: 8000 }));
    const reveal = await screen.findByTestId("goal-unlocked");
    expect(reveal.textContent).toContain("Fox Mask");
    expect(reveal.textContent).toContain("🦊");
    expect(reveal.textContent).not.toContain("👘");
  }, 20_000);

  it("shows no grand door when no subject has a test plan, even with today's goal full", () => {
    hallway("room-c", [door("spelling", 2, 2, true), door("math", null, 0)], today(false, false));
    expect(screen.queryByTestId("grand-door")).toBeNull();
  });
});
