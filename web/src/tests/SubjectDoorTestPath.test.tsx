import { render, screen, cleanup } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SubjectDoorsGate } from "../components/SubjectDoors/SubjectDoorsGate";
import type { SubjectDoor } from "../../../src/shared/subjectDoor";

// Plan to the test (ticket docs/tickets/2030-04-05-plan-to-the-test.md). When the Planner has a plan to the school
// test, her hallway shows it as a path that fills toward a flag: her own reps since the plan against the reps it says
// she needs. A picture, not text; no plan means no path.
const door = (domain: SubjectDoor["domain"], testPlan: SubjectDoor["testPlan"]): SubjectDoor =>
  ({ domain, ready: true, building: false, testDate: testPlan?.testDate ?? null, current: domain === "math", goal: null, repsToday: 0, testPlan });

beforeEach(() => { vi.stubGlobal("fetch", vi.fn()); vi.spyOn(console, "log").mockImplementation(() => {}); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("her path to the test", () => {
  it("fills toward the flag with her reps against the Planner's reps to pass, only on a subject with a plan", () => {
    render(
      <SubjectDoorsGate childId="path-a" subjects={[door("math", { testDate: "2030-04-08", repsToPass: 30, reps: 12 }), door("spelling", null)]} surpriseRoom={null}
        inGame={false} completedStops={0} companion={null} refreshPacket={async () => null} sendEvent={() => {}}>
        <div>her map</div>
      </SubjectDoorsGate>,
    );
    const path = screen.getByTestId("test-path-math");
    expect(path.getAttribute("data-reps")).toBe("12");
    expect(path.getAttribute("data-need")).toBe("30");
    expect((path.querySelector(".sd-path-fill") as HTMLElement).style.width).toBe("40%");
    expect(path.querySelector(".sd-path-flag")).not.toBeNull();
    expect(screen.queryByTestId("test-path-spelling")).toBeNull();
  });

  it("stops at the flag when she has more reps than the plan said she needs", () => {
    render(
      <SubjectDoorsGate childId="path-b" subjects={[door("math", { testDate: "2030-04-08", repsToPass: 10, reps: 14 }), door("spelling", null)]} surpriseRoom={null}
        inGame={false} completedStops={0} companion={null} refreshPacket={async () => null} sendEvent={() => {}}>
        <div>her map</div>
      </SubjectDoorsGate>,
    );
    const path = screen.getByTestId("test-path-math");
    expect((path.querySelector(".sd-path-fill") as HTMLElement).style.width).toBe("100%");
    expect(path.getAttribute("data-reached")).toBe("true");
  });
});
