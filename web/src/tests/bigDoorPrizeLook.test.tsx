import { fireEvent, render, screen, waitFor, cleanup } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SubjectDoorsGate, type SubjectDoorEvent } from "../components/SubjectDoors/SubjectDoorsGate";
import { forgetDoorChains } from "../components/SubjectDoors/doorChains";
import type { ChildExperiencePacket } from "../../../src/profiles/childExperiencePacket";
import type { SubjectDoor, SurpriseRoom } from "../../../src/shared/subjectDoor";

// Her big door shows what she is working for (owner, 2030-04-05): a tap on the locked door plays the tutor's prize
// curtain with a clip of what is behind it and a bar for each chain already gone, and her companion is handed the
// facts. An open door has nothing left to promise.
const played: Array<Record<string, unknown>> = [];
vi.mock("/bonus/curtain/prize-reveal.js", () => ({ createPrizeReveal: () => ({ play: async (data: Record<string, unknown>) => { played.push(data); }, destroy: () => {} }) }));

const door = (domain: SubjectDoor["domain"], reps: number, need: number, current = false): SubjectDoor =>
  ({ domain, ready: true, building: false, testDate: null, current, goal: null, repsToday: 0, testPlan: { testDate: "2030-04-09", repsToPass: need, reps } });
const today = (opened: boolean): SurpriseRoom => ({ day: "2030-04-05", ready: false, opened });

let sent: SubjectDoorEvent[] = [];
beforeEach(() => {
  played.length = 0; sent = []; forgetDoorChains();
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ available: false }) })));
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

describe("a tap on her locked big door shows the prize", () => {
  it("plays the curtain with the door's clip and a bar for each chain gone, and tells her companion what is left", async () => {
    hallway("look-a", [door("spelling", 11, 20, true), door("math", 0, 30)], today(false));
    fireEvent.click(screen.getByTestId("grand-door"));
    await waitFor(() => expect(played).toHaveLength(1));
    expect(played[0]).toMatchObject({ mode: "reveal", road: null, filled: 1, total: 5, poster: "/door-prize/arena-poster.jpg" });
    expect(JSON.stringify(played[0].previewVideo)).toContain("/door-prize/arena.webm");
    expect(sent.find((event) => event.action === "prize_look")).toMatchObject({ left: "spelling:9,math:30" });
  });

  it("one look at a time: a second tap while it plays does not start another", async () => {
    hallway("look-b", [door("spelling", 0, 20, true), door("math", 0, 30)], today(false));
    fireEvent.click(screen.getByTestId("grand-door"));
    fireEvent.click(screen.getByTestId("grand-door"));
    await waitFor(() => expect(played).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(played).toHaveLength(1);
  });

  it("an open door plays nothing", async () => {
    hallway("look-c", [door("spelling", 20, 20, true), door("math", 30, 30)], today(true));
    fireEvent.click(screen.getByTestId("grand-door"));
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(played).toHaveLength(0);
    expect(sent.some((event) => event.action === "prize_look")).toBe(false);
  });
});
