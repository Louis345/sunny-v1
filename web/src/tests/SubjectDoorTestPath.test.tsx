import { render, screen, cleanup, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SubjectDoorsGate } from "../components/SubjectDoors/SubjectDoorsGate";
import type { ChildExperiencePacket } from "../../../src/profiles/childExperiencePacket";
import type { SubjectDoor } from "../../../src/shared/subjectDoor";

// REPS-01 (owner, 2026-12-12): ONE bar on the hallway, split into one coloured section per subject with a test plan.
// A section's width is its plan's reps to pass; it fills with her own reps. No numbers on her screen (icons and fill);
// a full section gets a short sparkle; no plan at all means no bar. Human-caught on the kiosk: two bars with "0/60" and
// "18/32", drawn over her companion's legs and the foot of the big door; the logs never said what the bars showed.
const door = (domain: SubjectDoor["domain"], testPlan: SubjectDoor["testPlan"]): SubjectDoor =>
  ({ domain, ready: true, building: false, testDate: testPlan?.testDate ?? null, current: domain === "math", goal: null, repsToday: 0, testPlan });

let logs: string[] = [];
beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn());
  logs = [];
  vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => { logs.push(args.map(String).join(" ")); });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function hallway(childId: string, subjects: SubjectDoor[]) {
  return render(
    <SubjectDoorsGate childId={childId} subjects={subjects} surpriseRoom={null}
      inGame={false} completedStops={0} companion={null} loadPacket={async () => ({ packet: {} as ChildExperiencePacket, apply: () => {} })} sendEvent={() => {}}>
      <div>her map</div>
    </SubjectDoorsGate>,
  );
}

describe("her one bar to the tests", () => {
  it("is one bar with a section per planned subject, sized by reps to pass and filled by her reps, with no numbers", () => {
    hallway("bar-a", [door("spelling", { testDate: "2030-04-09", repsToPass: 10, reps: 0 }), door("math", { testDate: "2030-04-08", repsToPass: 30, reps: 12 })]);
    const bars = screen.getAllByTestId("test-bar");
    expect(bars).toHaveLength(1);
    const math = screen.getByTestId("bar-section-math"), spelling = screen.getByTestId("bar-section-spelling");
    expect(math.style.flexGrow).toBe("30");
    expect(spelling.style.flexGrow).toBe("10");
    expect((math.querySelector(".sd-bar-fill") as HTMLElement).style.width).toBe("40%");
    expect((spelling.querySelector(".sd-bar-fill") as HTMLElement).style.width).toBe("0%");
    expect(bars[0].textContent ?? "").not.toMatch(/\d/);
    expect(screen.queryByTestId("test-path-math")).toBeNull();
    expect(logs.join("\n")).toMatch(/ 🎮 \[subject-door\] \[bar\] \[shown\] child=bar-a sections=spelling:0\/10,math:12\/30 full=false/);
  });

  it("has no section for a subject without a plan, and no bar when no subject has a plan (and says why)", () => {
    const first = hallway("bar-b", [door("math", { testDate: "2030-04-08", repsToPass: 30, reps: 12 }), door("spelling", null)]);
    expect(screen.getByTestId("bar-section-math")).toBeTruthy();
    expect(screen.queryByTestId("bar-section-spelling")).toBeNull();
    first.unmount();
    hallway("bar-c", [door("math", null), door("spelling", null)]);
    expect(screen.queryByTestId("test-bar")).toBeNull();
    expect(logs.join("\n")).toMatch(/ 🎮 \[subject-door\] \[bar\] \[hidden\] child=bar-c reason=no_test_plans/);
  });

  it("stops a section at full, sparkles it once, and logs it", async () => {
    const first = hallway("bar-d", [door("math", { testDate: "2030-04-08", repsToPass: 10, reps: 14 }), door("spelling", { testDate: "2030-04-09", repsToPass: 6, reps: 2 })]);
    const math = screen.getByTestId("bar-section-math");
    expect((math.querySelector(".sd-bar-fill") as HTMLElement).style.width).toBe("100%");
    expect(math.getAttribute("data-full")).toBe("true");
    await waitFor(() => expect(math.querySelector(".sd-bar-sparkle")).not.toBeNull());
    expect(logs.filter(line => line.includes("[bar] [section-full]"))).toEqual([expect.stringContaining("child=bar-d domain=math reps=14/10")]);
    first.unmount();
    // Back in the hallway: the section stays full, without a second sparkle or log.
    hallway("bar-d", [door("math", { testDate: "2030-04-08", repsToPass: 10, reps: 15 }), door("spelling", { testDate: "2030-04-09", repsToPass: 6, reps: 2 })]);
    expect(screen.getByTestId("bar-section-math").querySelector(".sd-bar-sparkle")).toBeNull();
    expect(logs.filter(line => line.includes("[bar] [section-full]"))).toHaveLength(1);
  });
});
