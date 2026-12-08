import { fireEvent, render, screen, waitFor, cleanup } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SubjectDoorsGate } from "../components/SubjectDoors/SubjectDoorsGate";
import type { SubjectDoor, SurpriseRoom } from "../../../src/shared/subjectDoor";

// Subject doors, step 2 (owner, 2026-12-01; approved mock with star arches, gems, grand door and surprise room). Each
// door's arch shows today's reps against the Planner's goal for that subject (no goal: no arch); a lit star pops in with
// a chime when she comes back to the hallway, and a star she has seen does not pop again. A full arch turns the door
// gold and lights that subject's gem on the grand door, which has one gem per subject with a goal today. When every
// subject with a goal is full, the server opens the surprise room once a day; the kiosk only displays.
const door = (domain: SubjectDoor["domain"], goal: number | null, reps: number, current = false): SubjectDoor =>
  ({ domain, ready: true, building: false, testDate: null, current, goal: goal === null ? null : { reps: goal, why: "Planner's bet." }, repsToday: reps });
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
      refreshPacket={async () => null} sendEvent={() => {}}>
      <div>her map</div>
    </SubjectDoorsGate>,
  );
}
const arch = (domain: string) => screen.queryByTestId(`arch-${domain}`);
const lit = (domain: string) => Number(arch(domain)?.getAttribute("data-lit"));

describe("her doors' star arches", () => {
  it("shows today's reps against the Planner's goal, and no arch on a door with no goal today", async () => {
    hallway("arch-a", [door("spelling", 3, 2, true), door("math", null, 1)]);
    expect(arch("spelling")?.getAttribute("data-goal")).toBe("3");
    expect(arch("spelling")!.querySelectorAll(".sd-star")).toHaveLength(3);
    await waitFor(() => expect(lit("spelling")).toBe(2), { timeout: 4000 });
    expect(arch("math")).toBeNull();
    expect(screen.getByRole("button", { name: "spelling door" }).getAttribute("data-gold")).toBe("false");
    // One gem per subject with a goal today.
    expect(screen.getByTestId("gem-spelling")).toBeTruthy();
    expect(screen.queryByTestId("gem-math")).toBeNull();
  });

  it("pops only the stars she has not seen yet when she comes back to the hallway", async () => {
    const first = hallway("arch-b", [door("spelling", 3, 1, true), door("math", 2, 0)]);
    await waitFor(() => expect(lit("spelling")).toBe(1), { timeout: 4000 });
    first.unmount();
    hallway("arch-b", [door("spelling", 3, 2, true), door("math", 2, 0)]);
    expect(lit("spelling")).toBe(1);
    await waitFor(() => expect(lit("spelling")).toBe(2), { timeout: 4000 });
    const popped = logs.filter(line => line.includes("[subject-door] [star] [lit]"));
    expect(popped).toEqual([expect.stringContaining("domain=spelling count=1/3"), expect.stringContaining("domain=spelling count=2/3")]);
  });

  it("turns a full door gold and lights its gem; the room stays shut while another goal is not full", async () => {
    hallway("arch-c", [door("spelling", 2, 2, true), door("math", 3, 0)], today(false, false));
    await waitFor(() => expect(screen.getByRole("button", { name: "spelling door" }).getAttribute("data-gold")).toBe("true"), { timeout: 4000 });
    expect(screen.getByTestId("gem-spelling").getAttribute("data-lit")).toBe("true");
    expect(screen.getByTestId("gem-math").getAttribute("data-lit")).toBe("false");
    expect(screen.getByTestId("grand-door").getAttribute("data-open")).toBe("false");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("the surprise room", () => {
  it("opens the grand door once when every goal is full, and shows the chest the server gave", async () => {
    fetchMock.mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ ok: true, granted: true, chest, balance: 130 }) });
    const first = hallway("room-a", [door("spelling", 2, 2, true), door("math", 1, 1)], today(true, false));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/child-experience/room-a/surprise-room", expect.objectContaining({ method: "POST" })), { timeout: 5000 });
    await waitFor(() => expect(screen.getByTestId("grand-door").getAttribute("data-open")).toBe("true"));
    await waitFor(() => expect(screen.getByTestId("surprise-chest")).toBeTruthy(), { timeout: 6000 });
    expect(screen.getByText("Epic chest")).toBeTruthy();
    // Back to the hallway the same day (the packet may not have caught up): no second request, no second ceremony.
    first.unmount();
    hallway("room-a", [door("spelling", 2, 2, true), door("math", 1, 1)], today(true, false));
    await new Promise(resolve => setTimeout(resolve, 1500));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("surprise-chest")).toBeNull();
    expect(screen.getByTestId("grand-door").getAttribute("data-open")).toBe("true");
  }, 15_000);

  it("a room already opened today stays open and asks for nothing", async () => {
    hallway("room-b", [door("spelling", 2, 2, true), door("math", 1, 1)], today(true, true));
    await waitFor(() => expect(lit("math")).toBe(1), { timeout: 4000 });
    await new Promise(resolve => setTimeout(resolve, 800));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByTestId("grand-door").getAttribute("data-open")).toBe("true");
    expect(screen.queryByTestId("surprise-chest")).toBeNull();
  });

  // Reward goals (owner, 2026-12-02): when the surprise room also unlocked a goal item, she sees it light up after her chest.
  it("reveals the goal item the server unlocked once she collects her chest", async () => {
    fetchMock.mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ ok: true, granted: true, chest, balance: 130, unlocked: { itemId: "outfit:sakura-kimono", name: "Sakura Kimono" } }) });
    hallway("room-d", [door("spelling", 2, 2, true), door("math", 1, 1)], today(true, false));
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
    hallway("room-e", [door("spelling", 2, 2, true), door("math", 1, 1)], today(true, false));
    await waitFor(() => expect(screen.getByTestId("surprise-chest")).toBeTruthy(), { timeout: 8000 });
    fireEvent.click(screen.getByRole("button", { name: /tap to open/i }));
    fireEvent.click(await screen.findByRole("button", { name: /^collect$/i }, { timeout: 8000 }));
    const reveal = await screen.findByTestId("goal-unlocked");
    expect(reveal.textContent).toContain("Fox Mask");
    expect(reveal.textContent).toContain("🦊");
    expect(reveal.textContent).not.toContain("👘");
  }, 20_000);

  it("shows no grand door when no subject has a goal today", () => {
    hallway("room-c", [door("spelling", null, 2, true), door("math", null, 0)]);
    expect(screen.queryByTestId("grand-door")).toBeNull();
  });
});
