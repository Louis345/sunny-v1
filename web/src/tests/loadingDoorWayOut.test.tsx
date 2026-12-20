import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SubjectDoorsGate } from "../components/SubjectDoors/SubjectDoorsGate";
import type { ChildExperiencePacket } from "../../../src/profiles/childExperiencePacket";
import { BoardBuildingWait } from "../components/AdventurePreparation/BoardBuildingWait";
import type { SubjectDoor } from "../../../src/shared/subjectDoor";
import type { GenerationStatus } from "../hooks/useAdaptiveMathGenerationRefresh";

// REL-03 (owner, 2026-12-10): while a subject's next board builds, opening its door shows her progress and a loading
// picture, and she can always walk out to her hallway and play something else; the build goes on. The way out was the
// home door, shown only with two subjects and hidden whenever the App thought a game was open; a waiting screen had no
// way out of its own. Now a waiting screen always carries the house button (one rule, in the gate), with one subject too.

const ready = (domain: SubjectDoor["domain"], current = false): SubjectDoor => ({ domain, ready: true, building: false, testDate: null, current });
const building = (domain: SubjectDoor["domain"]): SubjectDoor => ({ domain, ready: false, building: true, testDate: null, current: false });
const status = (phase: string, nodes: GenerationStatus["nodes"] = []): GenerationStatus => ({ phase, updatedAt: "t", nodes });

const fetchMock = vi.fn();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function waitingGate(subjects: SubjectDoor[], waitStatus: GenerationStatus | null, opts: { blocked?: boolean; inGame?: boolean } = {}) {
  const loadPacket = vi.fn(async () => ({ packet: {} as ChildExperiencePacket, apply: () => {} }));
  const sendEvent = vi.fn();
  const view = render(
    <SubjectDoorsGate childId="kid-a" subjects={subjects} inGame={opts.inGame ?? false} waiting completedStops={3} companion={null}
      loadPacket={loadPacket} sendEvent={sendEvent}>
      <BoardBuildingWait childId="kid-a" status={waitStatus} flower={null} rightWords={["lantern"]} blocked={opts.blocked ?? false} onReady={vi.fn()} onRest={vi.fn()} />
    </SubjectDoorsGate>,
  );
  return { ...view, loadPacket, sendEvent };
}

/** Her visit starts in the hallway: she opens the building subject's door (its old board is published) and waits. */
async function enterWaiting(domain: SubjectDoor["domain"] = "spelling") {
  fetchMock.mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ ok: true, domain, switched: false }) });
  fireEvent.click(screen.getByRole("button", { name: `${domain} door` }));
  await waitFor(() => expect(screen.getByTestId("board-building-wait")).toBeTruthy(), { timeout: 5000 });
}

describe("the loading screen always shows a way out to the hallway (row 1)", { timeout: 10_000 }, () => {
  const states: Array<[string, GenerationStatus | null, boolean]> = [
    ["no status yet", null, false],
    ["planning", status("targeted_planning"), false],
    ["designing", status("board_designing"), false],
    ["building", status("board_generating", [{ nodeId: "a", status: "preparing" }]), false],
    ["needs attention", status("needs_attention"), false],
    ["blocked for good", status("needs_attention"), true],
  ];

  it.each(states)("with two subjects: %s", async (_name, waitStatus, blocked) => {
    waitingGate([ready("spelling", true), ready("math")], waitStatus, { blocked });
    await enterWaiting();
    fireEvent.click(screen.getByRole("button", { name: "back to my doors" }));
    expect(screen.getByRole("button", { name: "math door" })).toBeTruthy();
  });

  it.each(states)("with one subject: %s", (_name, waitStatus, blocked) => {
    waitingGate([ready("spelling", true)], waitStatus, { blocked });
    expect(screen.getByTestId("board-building-wait")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "back to my doors" }));
    expect(screen.queryByTestId("board-building-wait")).toBeNull();
    expect(screen.getByRole("button", { name: "spelling door" })).toBeTruthy();
  });

  it("the house button stays even when a stale game flag is set, because the waiting screen is what she sees", async () => {
    waitingGate([ready("spelling", true), ready("math")], status("board_generating"), { inGame: true });
    await enterWaiting();
    expect(screen.getByRole("button", { name: "back to my doors" })).toBeTruthy();
  });

  it("with one subject and no waiting screen there is still no hallway (unchanged)", () => {
    render(
      <SubjectDoorsGate childId="kid-a" subjects={[ready("spelling", true)]} inGame={false} completedStops={0} companion={null}
        loadPacket={vi.fn(async () => ({ packet: {} as ChildExperiencePacket, apply: () => {} }))} sendEvent={vi.fn()}>
        <div>her map</div>
      </SubjectDoorsGate>,
    );
    expect(screen.queryByRole("button", { name: "back to my doors" })).toBeNull();
  });
});

describe("other doors stay usable while one subject builds (row 2)", { timeout: 15_000 }, () => {
  it("she leaves the building subject, opens another door, and plays that board", async () => {
    const { loadPacket, sendEvent } = waitingGate([ready("spelling", true), ready("math"), building("reading")], status("board_generating"));
    await enterWaiting();
    fireEvent.click(screen.getByRole("button", { name: "back to my doors" }));
    expect(sendEvent).toHaveBeenCalledWith(expect.objectContaining({ action: "home" }));
    // The building subject is still a door in her hallway, not hidden.
    expect(screen.getByRole("button", { name: "reading door" })).toBeTruthy();
    fetchMock.mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ ok: true, domain: "math", switched: true }) });
    fireEvent.click(screen.getByRole("button", { name: "math door" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/child-experience/kid-a/subject", expect.objectContaining({ body: JSON.stringify({ domain: "math", via: "tap" }) })));
    await waitFor(() => expect(loadPacket).toHaveBeenCalledTimes(2), { timeout: 5000 });
  });

  it("coming back to the building subject's door opens it again (nothing is locked)", async () => {
    const { loadPacket } = waitingGate([ready("spelling", true), ready("math")], status("board_generating"));
    await enterWaiting();
    fireEvent.click(screen.getByRole("button", { name: "back to my doors" }));
    await enterWaiting();
    expect(loadPacket).toHaveBeenCalledTimes(2);
  });
});
