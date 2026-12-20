import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

// Subject doors (owner, 2026-12-01): the hallway is 3D when the kiosk draws it smoothly. It measures its frame rate on
// load. Below 40 fps it first steps its quality down (pixel ratio 1, then no bloom, then no shadows), re-measuring
// after each step, at most 3 steps and never back up. Only when the lowest 3D step is still below 30 fps is the same
// screen drawn as flat picture doors, logged and recorded, and it stays flat afterwards. (Coordinator, 2026-12-01: the
// first cut measured 24-36 fps on the dev Mac and dropped straight to flat.)
const lab = vi.hoisted(() => ({ fps: [] as number[], events: [] as string[], scenes: [] as Array<{ disposed: boolean; levels: number[] }> }));
vi.mock("../components/SubjectDoors/subjectHallwayScene", () => ({
  SubjectHallwayScene: class {
    state = { disposed: false, levels: [] as number[] };
    constructor() { lab.scenes.push(this.state); }
    measureFps() { const fps = lab.fps.shift() ?? 0; lab.events.push(`measure:${fps}`); return Promise.resolve(fps); }
    setQualityLevel(level: number) { this.state.levels.push(level); lab.events.push(`level:${level}`); }
    open() {}
    press() {}
    retreat() {}
    refuse() {}
    startFinale() {}
    dispose() { this.state.disposed = true; lab.events.push("dispose"); }
  },
}));

import { SubjectHallway } from "../components/SubjectDoors/SubjectHallway";

const doors = [
  { domain: "spelling" as const, ready: true, building: false, testDate: null, current: true },
  { domain: "math" as const, ready: true, building: false, testDate: null, current: false },
];
const hallway = (onRenderer = vi.fn()) => render(<SubjectHallway doors={doors} companion={{ name: "Matilda", vrmUrl: "/companions/matilda.vrm" }} opening={null} refused={null}
  returningFrom={null} onDoorTap={() => {}} onOpened={() => {}} onRenderer={onRenderer} />);
function setup(fps: number[]) {
  vi.stubGlobal("WebGLRenderingContext", class {});
  const logs: string[] = [];
  vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => { logs.push(args.map(String).join(" ")); });
  lab.fps = [...fps]; lab.events = [];
  return logs;
}

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it("keeps full-quality 3D when it runs smoothly", async () => {
  setup([58]);
  const onRenderer = vi.fn();
  hallway(onRenderer);
  await waitFor(() => expect(onRenderer).toHaveBeenCalledWith("3d", 58, 0), { timeout: 5000 });
  expect(lab.scenes.at(-1)!.levels).toEqual([]);
  expect(screen.getByTestId("subject-hallway-3d")).toBeTruthy();
});

it("steps quality down in order and stops at the first step that is smooth enough", async () => {
  const logs = setup([32, 44]);
  const onRenderer = vi.fn();
  hallway(onRenderer);
  await waitFor(() => expect(onRenderer).toHaveBeenCalledWith("3d", 44, 1), { timeout: 5000 });
  expect(lab.events).toEqual(["measure:32", "level:1", "measure:44"]);
  expect(logs).toContain(" 🎮 [subject-door] [renderer] [step-down] level=1 fps=32");
  expect(screen.getByTestId("subject-hallway-3d")).toBeTruthy();
});

it("keeps the lowest 3D step when it reaches 30 fps", async () => {
  setup([25, 28, 29, 33]);
  const onRenderer = vi.fn();
  hallway(onRenderer);
  await waitFor(() => expect(onRenderer).toHaveBeenCalledWith("3d", 33, 3), { timeout: 5000 });
  expect(lab.scenes.at(-1)!.levels).toEqual([1, 2, 3]);
  expect(screen.getByTestId("subject-hallway-3d")).toBeTruthy();
});

it("falls back to flat only after the last step is still below 30 fps, logs it, and stays flat", async () => {
  const logs = setup([24, 25, 26, 22]);
  const onRenderer = vi.fn();
  const first = hallway(onRenderer);
  await waitFor(() => expect(screen.getByTestId("subject-hallway-flat")).toBeTruthy(), { timeout: 5000 });
  expect(lab.events).toEqual(["measure:24", "level:1", "measure:25", "level:2", "measure:26", "level:3", "measure:22", "dispose"]);
  expect(onRenderer).toHaveBeenCalledWith("flat", 22, 3);
  expect(logs.filter((line) => line.includes("[step-down]"))).toEqual([
    " 🎮 [subject-door] [renderer] [step-down] level=1 fps=24",
    " 🎮 [subject-door] [renderer] [step-down] level=2 fps=25",
    " 🎮 [subject-door] [renderer] [step-down] level=3 fps=26",
  ]);
  expect(logs).toContain(" 🎮 [subject-door] [renderer] [flat-fallback] fps=22");
  expect(screen.getByRole("button", { name: "math door" })).toBeTruthy();
  first.unmount();
  const made = lab.scenes.length;
  hallway();
  expect(screen.getByTestId("subject-hallway-flat")).toBeTruthy();
  expect(lab.scenes.length).toBe(made);
});
