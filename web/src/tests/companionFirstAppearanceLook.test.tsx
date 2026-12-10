import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CompanionConfig } from "../../../src/shared/companionTypes";
import { cloneCompanionDefaults } from "../../../src/shared/companionTypes";

// SES-1209-02: the companion appeared in her default clothes, then visibly switched to her saved outfit once the wallet
// (portrait) or the outfit file (hallway) arrived. Both rooms must show her once, already in the right clothes.
// Why the lab missed it: the swap is visual-only and nothing asserted the load order of model vs look.

const lab = vi.hoisted(() => ({
  events: [] as string[],
  resolveLook: null as null | (() => Promise<{ modelUrl: string; look: { accessoryId: string; outfitId: string } }>),
  dress: null as null | (() => Promise<void>),
  isCancelled: null as null | (() => boolean),
}));

vi.mock("../utils/loadCompanionVrm", async () => {
  const THREE = await import("three");
  return {
    loadCompanionVrm: vi.fn().mockImplementation((url: string) => {
      lab.events.push(`load:${url}`);
      return Promise.resolve({
        scene: new THREE.Group(),
        update: vi.fn(),
        humanoid: { getRawBoneNode: () => null, getNormalizedBoneNode: () => null },
        expressionManager: { setValue: vi.fn(), getExpression: vi.fn(() => ({})), expressionMap: {}, update: vi.fn(), expressions: [] },
        lookAt: null,
      });
    }),
  };
});

vi.mock("../lib/dressCompanion", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/dressCompanion")>()),
  captureXwearAvatarBindPose: vi.fn(),
  dressCompanionVrm: vi.fn((_vrm: unknown, _look: unknown, modelUrl: string, isCancelled: () => boolean, room: string) => {
    lab.events.push("dress:start");
    lab.isCancelled = isCancelled;
    return (lab.dress ?? (() => Promise.resolve()))().then(() => {
      lab.events.push("dress:settled");
      console.log(` 🎮 [${room}] [look] [wearing] outfit=test-outfit accessory=none model=${modelUrl}`);
    });
  }),
}));

vi.mock("../lib/boardPortraitLook", async (importOriginal) => {
  const mod = await importOriginal<typeof import("../lib/boardPortraitLook")>();
  return { ...mod, loadBoardPortraitLook: vi.fn(() => lab.resolveLook!()) };
});

vi.mock("../utils/mixamoRetarget", () => ({
  loadMixamoFbxRoot: vi.fn(() => Promise.reject(new Error("no animations in test"))),
  retargetMixamoClipToVrm: vi.fn(),
}));

const WebGLRendererConstructor = vi.hoisted(() =>
  vi.fn().mockImplementation(() => ({
    domElement: document.createElement("canvas"),
    outputColorSpace: "",
    toneMapping: 0,
    setSize: vi.fn(),
    setPixelRatio: vi.fn(),
    setClearColor: vi.fn(),
    render: vi.fn(),
    dispose: vi.fn(),
    forceContextLoss: vi.fn(),
  })),
);

vi.mock("three", async (importOriginal) => {
  const mod = await importOriginal<typeof import("three")>();
  return { ...mod, WebGLRenderer: WebGLRendererConstructor as unknown as typeof mod.WebGLRenderer };
});

import * as THREE from "three";
import { loadCompanionVrm } from "../utils/loadCompanionVrm";
import { dressCompanionVrm } from "../lib/dressCompanion";
import { CompanionLayer } from "../components/CompanionLayer";
import { SubjectHallwayScene } from "../components/SubjectDoors/subjectHallwayScene";

const companion: CompanionConfig = { ...cloneCompanionDefaults(), companionId: "test-companion" };
const DRESSED = { modelUrl: "/companions/dressed-body.vrm", look: { accessoryId: "none", outfitId: "test-outfit" } };
const later = <T,>(ms: number, value: T) => () => new Promise<T>((resolve) => setTimeout(() => resolve(value), ms));

const never = () => new Promise<void>(() => {});

beforeEach(() => {
  lab.events = [];
  lab.dress = null;
  lab.isCancelled = null;
  vi.mocked(loadCompanionVrm).mockClear();
  vi.mocked(dressCompanionVrm).mockClear();
});
const quiet: Array<{ mockRestore: () => void }> = [];
afterEach(() => { cleanup(); vi.useRealTimers(); quiet.splice(0).forEach((spy) => spy.mockRestore()); });

describe("board portrait first appearance (SES-1209-02)", () => {
  it("waits for a slow saved look and loads only the dressed body, never the default model first", async () => {
    lab.resolveLook = later(200, DRESSED);
    const { container } = render(<CompanionLayer childId="fixture" companion={companion} toggledOff={false} mode="portrait" />);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(loadCompanionVrm).not.toHaveBeenCalled();
    expect(container.querySelector("[data-companion-model-status]")?.getAttribute("data-companion-model-status")).toBe("loading");
    await waitFor(() => expect(container.querySelector("[data-companion-model-status='ready']")).toBeTruthy(), { timeout: 2000 });
    expect(loadCompanionVrm).toHaveBeenCalledTimes(1);
    expect(loadCompanionVrm).toHaveBeenCalledWith(expect.stringContaining("dressed-body.vrm"), { webgpu: false });
  });

  it("dresses her before she is attached to the scene", async () => {
    lab.resolveLook = later(0, DRESSED);
    let release!: () => void;
    lab.dress = () => new Promise<void>((resolve) => { release = resolve; });
    const { container } = render(<CompanionLayer childId="fixture" companion={companion} toggledOff={false} mode="portrait" />);
    await waitFor(() => expect(dressCompanionVrm).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(container.querySelector("[data-companion-model-status='ready']")).toBeNull();
    release();
    await waitFor(() => expect(container.querySelector("[data-companion-model-status='ready']")).toBeTruthy());
  });

  it("a hung outfit download times out: she is shown in her own clothes and the late outfit is discarded", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const warns: string[] = [];
    quiet.push(vi.spyOn(console, "warn").mockImplementation((...args: unknown[]) => { warns.push(args.map(String).join(" ")); }));
    lab.resolveLook = later(0, DRESSED);
    lab.dress = never;
    const { container } = render(<CompanionLayer childId="fixture" companion={companion} toggledOff={false} mode="portrait" />);
    await waitFor(() => expect(dressCompanionVrm).toHaveBeenCalled());
    expect(container.querySelector("[data-companion-model-status='ready']")).toBeNull();
    expect(lab.isCancelled!()).toBe(false);
    await vi.advanceTimersByTimeAsync(4100);
    await waitFor(() => expect(container.querySelector("[data-companion-model-status='ready']")).toBeTruthy());
    expect(lab.isCancelled!()).toBe(true);
    expect(warns.some((line) => line.includes("[look] [dress-timeout] drawing=own-clothes"))).toBe(true);
  });

  it("with the wallet unreachable she appears once in her own model", async () => {
    lab.resolveLook = later(100, { modelUrl: companion.vrmUrl, look: { accessoryId: "none", outfitId: "none" } });
    const { container } = render(<CompanionLayer childId="fixture" companion={companion} toggledOff={false} mode="portrait" />);
    await waitFor(() => expect(container.querySelector("[data-companion-model-status='ready']")).toBeTruthy(), { timeout: 2000 });
    expect(loadCompanionVrm).toHaveBeenCalledTimes(1);
    expect(loadCompanionVrm).toHaveBeenCalledWith(expect.stringContaining("/companions/sample.vrm"), { webgpu: false });
  });

  it("when the look lookup itself fails she still appears in her own model, no error thrown into the room", async () => {
    quiet.push(vi.spyOn(console, "error").mockImplementation(() => {}));
    lab.resolveLook = () => Promise.reject(new Error("look lookup broke"));
    const { container } = render(<CompanionLayer childId="fixture" companion={companion} toggledOff={false} mode="portrait" />);
    await waitFor(() => expect(container.querySelector("[data-companion-model-status='ready']")).toBeTruthy(), { timeout: 2000 });
    expect(loadCompanionVrm).toHaveBeenCalledTimes(1);
    expect(loadCompanionVrm).toHaveBeenCalledWith(expect.stringContaining("/companions/sample.vrm"), { webgpu: false });
  });
});

describe("hallway first appearance (SES-1209-02)", () => {
  type LoadCompanion = (this: unknown, url: string) => Promise<void>;
  const loadCompanion = (SubjectHallwayScene.prototype as unknown as { loadCompanion: LoadCompanion }).loadCompanion;
  const fakeScene = (resolveLook?: () => Promise<typeof DRESSED>) => {
    const added: string[] = [];
    const self = {
      opts: { resolveLook },
      disposed: false,
      phase: "hall",
      companionPos: new THREE.Vector3(),
      scene: { add: vi.fn(() => { lab.events.push("scene:add"); added.push("vrm"); }) },
      play: vi.fn(),
    };
    return self;
  };

  beforeEach(() => { quiet.push(vi.spyOn(console, "warn").mockImplementation(() => {})); });

  it("adds her to the hallway only after her outfit is on", async () => {
    let release!: () => void;
    lab.dress = () => new Promise<void>((resolve) => { release = resolve; });
    const logs: string[] = [];
    quiet.push(vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => {
      const line = args.map(String).join(" ");
      logs.push(line);
      if (line.includes("[look] [wearing]")) lab.events.push("log:wearing");
    }));
    const self = fakeScene(() => Promise.resolve(DRESSED));
    const done = loadCompanion.call(self, "/companions/sample.vrm");
    await waitFor(() => expect(dressCompanionVrm).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(self.scene.add).not.toHaveBeenCalled();
    release();
    await done;
    expect(lab.events.indexOf("dress:settled")).toBeLessThan(lab.events.indexOf("scene:add"));
    expect(logs.filter((line) => line.includes(" 🎮 [subject-hallway] [look] [wearing]"))).toHaveLength(1);
    expect(lab.events.indexOf("log:wearing")).toBeLessThan(lab.events.indexOf("scene:add"));
  });

  it("a hung outfit download times out: she enters the hallway in her own clothes and the late outfit is discarded", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const warns: string[] = [];
    quiet.push(vi.spyOn(console, "warn").mockImplementation((...args: unknown[]) => { warns.push(args.map(String).join(" ")); }));
    lab.dress = never;
    const self = fakeScene(() => Promise.resolve(DRESSED));
    const done = loadCompanion.call(self, "/companions/sample.vrm");
    await waitFor(() => expect(dressCompanionVrm).toHaveBeenCalled());
    expect(self.scene.add).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(4100);
    await done;
    expect(self.scene.add).toHaveBeenCalledTimes(1);
    expect(lab.isCancelled!()).toBe(true);
    expect(warns.some((line) => line.includes("[look] [dress-timeout] drawing=own-clothes"))).toBe(true);
  });

  it("a failed dress still shows her, in her own clothes", async () => {
    lab.dress = () => Promise.reject(new Error("outfit file missing"));
    const self = fakeScene(() => Promise.resolve(DRESSED));
    await loadCompanion.call(self, "/companions/sample.vrm");
    expect(self.scene.add).toHaveBeenCalledTimes(1);
  });

  it("with no saved look she appears once in her own model", async () => {
    const self = fakeScene(() => Promise.reject(new Error("wallet down")));
    await loadCompanion.call(self, "/companions/sample.vrm");
    expect(loadCompanionVrm).toHaveBeenCalledTimes(1);
    expect(loadCompanionVrm).toHaveBeenCalledWith("/companions/sample.vrm", { webgpu: false });
    expect(self.scene.add).toHaveBeenCalledTimes(1);
  });
});
