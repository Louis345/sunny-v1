import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import type { VRM } from "@pixiv/three-vrm";

const attach = vi.hoisted(() => vi.fn());
vi.mock("../lib/xwearDress", async (original) => ({ ...await original<typeof import("../lib/xwearDress")>(), attachXwearOutfit: attach, captureXwearAvatarBindPose: vi.fn() }));
import { loadDressedCompanion, planCompanionLook } from "../lib/dressCompanion";
import { captureXwearAvatarBindPose } from "../lib/xwearDress";

/** 2026-12-24: the children saw their companions in the arena and its picker without the clothes they had put on them. */
const vrm = () => ({ scene: new THREE.Group(), humanoid: { getRawBoneNode: () => null } }) as unknown as VRM;
const dressed = () => ({ companionId: "elli", vrmUrl: "/own.vrm", wearing: { outfitItemId: "sleeveless-dress" } });
beforeEach(() => { attach.mockReset().mockImplementation(async () => new THREE.Group()); for (const how of ["log", "warn", "error"] as const) vi.spyOn(console, how).mockImplementation(() => {}); });
afterEach(() => vi.restoreAllMocks());

describe("a companion walks into a room in the clothes she was given", () => {
  it("loads the body that can wear them and puts them on", async () => {
    const card = dressed(), load = vi.fn(async (_url: string) => vrm());
    await loadDressedCompanion(card, load, (body) => body, "lab");
    expect(planCompanionLook(card).look.outfitId).not.toBe("none");
    expect(load.mock.calls).toEqual([[planCompanionLook(card).modelUrl]]);
    expect(captureXwearAvatarBindPose).toHaveBeenCalled(); expect(attach).toHaveBeenCalledTimes(1);
  });
  it("draws her in her own clothes when that body will not load", async () => {
    const load = vi.fn(async (url: string) => { if (url !== "/own.vrm") throw new Error("gone"); return vrm(); });
    await expect(loadDressedCompanion(dressed(), load, (body) => body, "lab")).resolves.toBeTruthy();
    expect(load.mock.calls.at(-1)).toEqual(["/own.vrm"]); expect(attach).not.toHaveBeenCalled();
  });
  it("wears nothing from the shop when she was given nothing, and a body that is simply missing is an error once", async () => {
    const load = vi.fn(async (_url: string) => vrm());
    await loadDressedCompanion({ companionId: "elli", vrmUrl: "/own.vrm", wearing: null }, load, (body) => body, "lab");
    expect(load.mock.calls).toEqual([["/own.vrm"]]); expect(attach).not.toHaveBeenCalled();
    const gone = vi.fn(async (_url: string): Promise<VRM> => { throw new Error("gone"); });
    await expect(loadDressedCompanion({ companionId: "elli", vrmUrl: "/own.vrm" }, gone, (body) => body, "lab")).rejects.toThrow("gone");
    expect(gone).toHaveBeenCalledTimes(1);
  });
});
