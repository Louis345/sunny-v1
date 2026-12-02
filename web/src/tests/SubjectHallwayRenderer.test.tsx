import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

// Subject doors (owner, 2026-12-01): the hallway is 3D when the kiosk draws it smoothly. It measures its frame rate on
// load; below 40 fps the same screen is drawn as flat picture doors, logged and recorded, and it stays flat afterwards.
const lab = vi.hoisted(() => ({ fps: 60, scenes: [] as Array<{ disposed: boolean; opened: string[] }> }));
vi.mock("../components/SubjectDoors/subjectHallwayScene", () => ({
  SubjectHallwayScene: class {
    state = { disposed: false, opened: [] as string[] };
    constructor() { lab.scenes.push(this.state); }
    measureFps() { return Promise.resolve(lab.fps); }
    open(domain: string) { this.state.opened.push(domain); }
    refuse() {}
    dispose() { this.state.disposed = true; }
  },
}));

import { SubjectHallway } from "../components/SubjectDoors/SubjectHallway";

const doors = [
  { domain: "spelling" as const, ready: true, building: false, testDate: null, current: true },
  { domain: "math" as const, ready: true, building: false, testDate: null, current: false },
];
const hallway = (onRenderer = vi.fn()) => render(<SubjectHallway doors={doors} companion={{ name: "Matilda", vrmUrl: "/companions/matilda.vrm" }} opening={null} refused={null}
  returningFrom={null} onDoorTap={() => {}} onOpened={() => {}} onRenderer={onRenderer} />);

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it("keeps the 3D hallway when it runs smoothly", async () => {
  vi.stubGlobal("WebGLRenderingContext", class {});
  vi.spyOn(console, "log").mockImplementation(() => {});
  lab.fps = 58;
  const onRenderer = vi.fn();
  hallway(onRenderer);
  await waitFor(() => expect(onRenderer).toHaveBeenCalledWith("3d", 58), { timeout: 5000 });
  expect(screen.getByTestId("subject-hallway-3d")).toBeTruthy();
  expect(screen.queryByTestId("subject-hallway-flat")).toBeNull();
});

it("falls back to flat picture doors below 40 fps, logs it, and stays flat", async () => {
  vi.stubGlobal("WebGLRenderingContext", class {});
  const logs: string[] = [];
  vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => { logs.push(args.map(String).join(" ")); });
  lab.fps = 24;
  const onRenderer = vi.fn();
  const first = hallway(onRenderer);
  await waitFor(() => expect(screen.getByTestId("subject-hallway-flat")).toBeTruthy(), { timeout: 5000 });
  expect(onRenderer).toHaveBeenCalledWith("flat", 24);
  expect(logs).toContain(" 🎮 [subject-door] [renderer] [flat-fallback] fps=24");
  expect(lab.scenes.at(-1)!.disposed).toBe(true);
  expect(screen.getByRole("button", { name: "math door" })).toBeTruthy();
  first.unmount();
  const made = lab.scenes.length;
  hallway();
  expect(screen.getByTestId("subject-hallway-flat")).toBeTruthy();
  expect(lab.scenes.length).toBe(made);
});
