import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SubjectDoorsGate, subjectDoorFlags } from "../components/SubjectDoors/SubjectDoorsGate";
import { BoardBuildingWait } from "../components/AdventurePreparation/BoardBuildingWait";
import type { SubjectDoor } from "../../../src/shared/subjectDoor";

// REL-03 review (2026-12-10): when her board session changes, the App drops the open game (its launch) but keeps the
// finished game's result card state. The App then counted her "in a game" with no game drawn, so the waiting screen
// covered everything and the house button stayed hidden: the same stuck screen, in production only. Her doors now read
// whether a game is really drawn (a launch is open and the session is not finished), never the leftover result state.

const ready = (domain: SubjectDoor["domain"], current = false): SubjectDoor => ({ domain, ready: true, building: false, testDate: null, current });
const twoDoors = [ready("spelling", true), ready("math")];
const staleResult = { title: "old game", outcome: { completed: true } };

beforeEach(() => { vi.spyOn(console, "log").mockImplementation(() => {}); vi.stubGlobal("fetch", vi.fn()); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function drawn(subjects: SubjectDoor[], flags: ReturnType<typeof subjectDoorFlags>) {
  render(
    <SubjectDoorsGate childId="kid-a" subjects={subjects} inGame={flags.inGame} waiting={flags.waiting} completedStops={0} companion={null}
      refreshPacket={vi.fn(async () => null)} sendEvent={vi.fn()}>
      <BoardBuildingWait childId="kid-a" status={null} flower={null} rightWords={[]} blocked={false} onReady={vi.fn(async () => null)} onRest={vi.fn()} />
    </SubjectDoorsGate>,
  );
}

describe("her doors read the game that is drawn, not leftover game state", () => {
  it("a leftover result card with no open game still gives the waiting screen its house button", () => {
    const flags = subjectDoorFlags({ subjects: twoDoors, launch: null, postActivity: staleResult, finished: false, directDiscovery: false, preparationScreen: false, boardHeld: true });
    expect(flags).toEqual({ inGame: false, waiting: true, houseButton: true });
    drawn(twoDoors, flags);
    expect(screen.getByRole("button", { name: "back to my doors" })).toBeTruthy();
  });

  it("the same with one subject and the preparation screen up", () => {
    const one = [ready("spelling", true)];
    const flags = subjectDoorFlags({ subjects: one, launch: null, postActivity: staleResult, finished: false, directDiscovery: false, preparationScreen: true, boardHeld: false });
    expect(flags.houseButton).toBe(true);
    drawn(one, flags);
    expect(screen.getByRole("button", { name: "back to my doors" })).toBeTruthy();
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

  it("her plain map with two subjects keeps its house button, and one subject has none, as before", () => {
    expect(subjectDoorFlags({ subjects: twoDoors, launch: null, postActivity: null, finished: false, directDiscovery: false, preparationScreen: false, boardHeld: false }).houseButton).toBe(true);
    expect(subjectDoorFlags({ subjects: [ready("spelling", true)], launch: null, postActivity: null, finished: false, directDiscovery: false, preparationScreen: false, boardHeld: false }).houseButton).toBe(false);
  });
});
