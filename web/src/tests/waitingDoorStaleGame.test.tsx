import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SubjectDoorsGate, subjectDoorFlags } from "../components/SubjectDoors/SubjectDoorsGate";
import type { ChildExperiencePacket } from "../../../src/profiles/childExperiencePacket";
import { BoardBuildingWait } from "../components/AdventurePreparation/BoardBuildingWait";
import type { SubjectDoor } from "../../../src/shared/subjectDoor";

// REL-03 review (2026-12-10): when her board session changes, the App drops the open game (its launch) but keeps the
// finished game's result card state. The App then counted her "in a game" with no game drawn, so the waiting screen
// covered everything and the house button stayed hidden: the same stuck screen, in production only. Her doors now read
// whether a game is really drawn (a launch is open and the session is not finished), never the leftover result state.

const ready = (domain: SubjectDoor["domain"], current = false): SubjectDoor => ({ domain, ready: true, building: false, testDate: null, current });
const twoDoors = [ready("spelling", true), ready("math")];
const staleResult = { title: "old game", outcome: { completed: true } };

const fetchMock = vi.fn();
beforeEach(() => { fetchMock.mockReset(); vi.spyOn(console, "log").mockImplementation(() => {}); vi.stubGlobal("fetch", fetchMock); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function drawn(subjects: SubjectDoor[], flags: ReturnType<typeof subjectDoorFlags>) {
  render(
    <SubjectDoorsGate childId="kid-a" subjects={subjects} inGame={flags.inGame} waiting={flags.waiting} completedStops={0} companion={null}
      loadPacket={vi.fn(async () => ({ packet: {} as ChildExperiencePacket, apply: () => {} }))} sendEvent={vi.fn()}>
      <BoardBuildingWait childId="kid-a" status={null} flower={null} rightWords={[]} blocked={false} onReady={vi.fn(async () => null)} onRest={vi.fn()} />
    </SubjectDoorsGate>,
  );
}

describe("her doors read the game that is drawn, not leftover game state", () => {
  it("a leftover result card with no open game still gives the waiting screen its house button", async () => {
    const flags = subjectDoorFlags({ subjects: twoDoors, launch: null, postActivity: staleResult, finished: false, directDiscovery: false, preparationScreen: false, boardHeld: true });
    expect(flags).toEqual({ inGame: false, waiting: true, houseButton: true });
    drawn(twoDoors, flags);
    // Two subjects: her visit starts in the hallway; she opens the building subject's door and waits there.
    fetchMock.mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ ok: true, domain: "spelling", switched: false }) });
    fireEvent.click(screen.getByRole("button", { name: "spelling door" }));
    await waitFor(() => expect(screen.getByTestId("board-building-wait")).toBeTruthy(), { timeout: 5000 });
    expect(screen.getByRole("button", { name: "back to my doors" })).toBeTruthy();
  }, 10_000);

  it("the same with one subject and the preparation screen up", () => {
    const one = [ready("spelling", true)];
    const flags = subjectDoorFlags({ subjects: one, launch: null, postActivity: staleResult, finished: false, directDiscovery: false, preparationScreen: true, boardHeld: false });
    expect(flags.houseButton).toBe(true);
    drawn(one, flags);
    expect(screen.getByRole("button", { name: "spelling door" })).toBeTruthy(); // her hallway, not a dead end
  });

  it("an open game launch in a finished session is not drawn, so it does not count as a game", () => {
    const flags = subjectDoorFlags({ subjects: twoDoors, launch: { node: "a" }, postActivity: null, finished: true, directDiscovery: false, preparationScreen: false, boardHeld: true });
    expect(flags.inGame).toBe(false);
    expect(flags.waiting).toBe(true);
  });

  it("a game she is really playing hides the house button (she leaves through the game), as before", () => {
    const flags = subjectDoorFlags({ subjects: twoDoors, launch: { node: "a" }, postActivity: null, finished: false, directDiscovery: false, preparationScreen: false, boardHeld: false });
    expect(flags).toEqual({ inGame: true, waiting: false, houseButton: false });
  });

  it("her plain map with one subject or two keeps its house button: FaceTime is behind it", () => {
    expect(subjectDoorFlags({ subjects: twoDoors, launch: null, postActivity: null, finished: false, directDiscovery: false, preparationScreen: false, boardHeld: false }).houseButton).toBe(true);
    expect(subjectDoorFlags({ subjects: [ready("spelling", true)], launch: null, postActivity: null, finished: false, directDiscovery: false, preparationScreen: false, boardHeld: false }).houseButton).toBe(true);
  });
});
