import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SubjectDoorsGate } from "../components/SubjectDoors/SubjectDoorsGate";
import type { ChildExperiencePacket } from "../../../src/profiles/childExperiencePacket";
import type { SubjectDoor } from "../../../src/shared/subjectDoor";

// DOOR-01 (human-caught, kiosk 2026-12-12): at the subject doors an empty companion portrait sat in the corner.
// Why the human caught it: she sees the corner of the screen; an empty ring there is obvious.
// Why logs did not: nothing logged whether the portrait was drawn at the doors, only the hallway and its renderer.
// Why the lab missed it: the doors were tested alone; nothing checked what App draws beside them. App kept the portrait
// mounted and hid it with a flag (`companionInScene`) that only covers the 3D hallway.
// Owner rule: once she is at the doors there is no portrait at all; it belongs on the board and in activities.
const app = readFileSync(resolve(process.cwd(), "src/App.tsx"), "utf8");
const layerJsx = app.slice(app.lastIndexOf("\n", app.indexOf("<CompanionLayerWithCare\n")) - 200, app.indexOf("</CompanionCareProvider>"));

const ready = (domain: SubjectDoor["domain"], current = false): SubjectDoor => ({ domain, ready: true, building: false, testDate: null, current });

beforeEach(() => { vi.spyOn(console, "log").mockImplementation(() => {}); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("DOOR-01: no companion portrait at the subject doors", { timeout: 10_000 }, () => {
  it("(a) renders no companion layer while her doors are shown", () => {
    // The layer is not mounted at all at the doors (not hidden, not transparent).
    // TUTOR-04: the tutor's road screen covers the doors and has its proctor in the corner; the doors themselves have none.
    expect(layerJsx).toMatch(/subjectHallway\.shown && !tutorRoad \? null : \(\s*<CompanionLayerWithCare\b/);
    // One rule: the old 3D-only hiding flag is gone from the portrait.
    expect(app).not.toContain("subjectHallway.companionInScene");
  });

  it("(a) the doors gate reports only whether her doors are shown; the 3D-only flag is gone", () => {
    // The old flag (companionInScene) was false for the flat hallway, so the portrait stayed up there.
    const onHallwayChange = vi.fn();
    vi.stubGlobal("fetch", vi.fn());
    render(
      <SubjectDoorsGate childId="kid-a" subjects={[ready("spelling", true), ready("math")]} inGame={false} completedStops={0}
        companion={null} loadPacket={async () => ({ packet: {} as ChildExperiencePacket, apply: () => {} })} sendEvent={() => {}} onHallwayChange={onHallwayChange}>
        <div>her map</div>
      </SubjectDoorsGate>,
    );
    expect(onHallwayChange).toHaveBeenLastCalledWith(true);
    expect(app).not.toContain("companionInScene");
  });

  it("(b) the board and activities keep the same portrait rule", () => {
    expect(layerJsx).toContain('mode={companionPortraitMode ? "portrait" : "full"}');
    expect(layerJsx).toContain("toggledOff={homeworkSessionFinished || orbCompanionInScene || petFarmOpen}");
    expect(app).toMatch(/const companionPortraitMode =\s*preparationScreenActive \|\|\s*boardMapCompanionCompact \|\|\s*karaokeReadingActive \|\|\s*diagFlowGameOpen != null \|\|\s*plannerBoardLaunch != null \|\|/);
  });

  it("(c) opening a door tells App the doors are gone, so the portrait comes back without a reload", async () => {
    const onHallwayChange = vi.fn();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ ok: true, domain: "math", switched: true }) }));
    render(
      <SubjectDoorsGate childId="kid-a" subjects={[ready("spelling", true), ready("math")]} inGame={false} completedStops={0}
        companion={null} loadPacket={async () => ({ packet: {} as ChildExperiencePacket, apply: () => {} })} sendEvent={() => {}} onHallwayChange={onHallwayChange}>
        <div>her map</div>
      </SubjectDoorsGate>,
    );
    fireEvent.click(screen.getByRole("button", { name: "math door" }));
    await waitFor(() => expect(screen.getByText("her map")).toBeTruthy(), { timeout: 5000 });
    await waitFor(() => expect(onHallwayChange).toHaveBeenLastCalledWith(false));
    // App re-renders the layer from that same state; the portrait has no other gate at the doors.
    expect(app).toContain("onHallwayChange={handleSubjectHallwayChange}");
  });

  it("(d) logs when the doors take the portrait away, and when it comes back", () => {
    expect(app).toContain("console.log(` 🎮 [companion-portrait] [hidden] [subject-doors]");
    // Mounted, not "shown": at session end the gate unmounts too, and the finished session keeps the portrait off.
    expect(app).toContain("console.log(` 🎮 [companion-portrait] [mounted] [doors-gone]");
  });

  it("her look is reported from one place, where it is resolved, so the doors (no portrait) still report it", () => {
    const layer = readFileSync(resolve(process.cwd(), "src/components/CompanionLayer.tsx"), "utf8");
    const lib = readFileSync(resolve(process.cwd(), "src/lib/boardPortraitLook.ts"), "utf8");
    expect(layer).not.toContain("new CustomEvent(COMPANION_LOOK_SHOWN_EVENT");
    expect(lib.match(/new CustomEvent\(COMPANION_LOOK_SHOWN_EVENT/g)).toHaveLength(1);
  });
});
