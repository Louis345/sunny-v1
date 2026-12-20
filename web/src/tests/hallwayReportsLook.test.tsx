import { render, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { COMPANION_LOOK_SHOWN_EVENT } from "../lib/boardPortraitLook";

// DOOR-01 review (2026-12-12): with no portrait at her doors, the board portrait no longer told the screen report what
// her companion wears, so a session that starts at the doors reported look=unknown while the 3D hallway visibly drew
// her in her saved look. The look is reported where it is resolved, so every room that draws her says so.
const lab = vi.hoisted(() => ({ opts: [] as Array<{ resolveLook?: () => Promise<unknown> }> }));
vi.mock("../components/SubjectDoors/subjectHallwayScene", () => ({
  SubjectHallwayScene: class {
    constructor(_host: unknown, opts: { resolveLook?: () => Promise<unknown> }) { lab.opts.push(opts); }
    measureFps() { return Promise.resolve(58); }
    setQualityLevel() {}
    open() {}
    press() {}
    retreat() {}
    refuse() {}
    startFinale() {}
    dispose() {}
  },
}));

import { SubjectHallway } from "../components/SubjectDoors/SubjectHallway";

const doors = [
  { domain: "spelling" as const, ready: true, building: false, testDate: null, current: true },
  { domain: "math" as const, ready: true, building: false, testDate: null, current: false },
];

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it("the 3D hallway reports the look it draws her in, so the screen report is never look=unknown at the doors", async () => {
  vi.stubGlobal("WebGLRenderingContext", class {});
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ coins: 0, ownedRewardIds: [] }) })));
  vi.spyOn(console, "log").mockImplementation(() => {});
  const shown: unknown[] = [];
  const onShown = (event: Event) => shown.push((event as CustomEvent).detail);
  window.addEventListener(COMPANION_LOOK_SHOWN_EVENT, onShown);
  try {
    render(<SubjectHallway doors={doors} companion={{ name: "Story Friend", vrmUrl: "/companions/story-friend.vrm", companionId: "story-friend", childId: "kid-a" }}
      opening={null} refused={null} returningFrom={null} onDoorTap={() => {}} onOpened={() => {}} onRenderer={() => {}} />);
    await waitFor(() => expect(lab.opts.at(-1)?.resolveLook).toBeTypeOf("function"), { timeout: 5000 });
    await lab.opts.at(-1)!.resolveLook!();
    expect(shown).toEqual([{ outfit: "", accessory: "" }]);
  } finally {
    window.removeEventListener(COMPANION_LOOK_SHOWN_EVENT, onShown);
  }
});
