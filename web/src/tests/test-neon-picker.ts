import { describe, expect, it } from "vitest";
import * as THREE from "three";
import type { VRM } from "@pixiv/three-vrm";
import { retargetMixamoClipToVrm } from "../utils/mixamoRetarget";

// Owner, 2026-12-02: the Neon FaceTime picker replaces the showroom's picker; the call screen stays the one that exists.
type NeonPickerModule = {
  neonTurntableLayout: (count: number, selectedIndex: number, angle?: number) => Array<{ x: number; z: number }>;
  resolveShowroomPickerMode: (search: string) => "neon" | "classic";
  showroomCallOpeningPhase: (source: "neon" | "button") => "calling" | "answered";
};
const loadNeon = () => import("../components/neon/neonPicker").catch(() => null) as Promise<NeonPickerModule | null>;

describe("mixamo retarget hips height", () => {
  // Human catch (owner, 12/2): companions floated off their pedestal and her face cropped during dance_victory. That
  // clip starts crouched (hips 35 cm vs 104 cm standing); the hip offset was measured from the clip's first frame, so
  // standing up lifted her ~0.7 m. Logs had nothing to say; no lab looked at a clip that does not start standing.
  it("measures hip height from the source rig's standing height, not the clip's first frame", () => {
    const root = new THREE.Group();
    const srcHips = new THREE.Bone(); srcHips.name = "mixamorigHips"; srcHips.position.set(0, 104.3, 0); root.add(srcHips);
    const hipsNode = new THREE.Object3D(); hipsNode.name = "Normalized_hips"; hipsNode.position.set(0, 0.9, 0);
    const vrm = {
      meta: { metaVersion: "1" },
      humanoid: { getNormalizedBoneNode: (bone: string) => (bone === "hips" ? hipsNode : null), normalizedRestPose: { hips: { position: [0, 0.9, 0] } } },
    } as unknown as VRM;
    const crouchThenStand = new THREE.AnimationClip("dance_victory", 1, [
      new THREE.VectorKeyframeTrack("mixamorigHips.position", [0, 1], [0, 35.3, 0, 0, 104.3, 0]),
    ]);
    const clip = retargetMixamoClipToVrm(crouchThenStand, root, vrm)!;
    const values = clip.tracks.find((track) => track.name === "Normalized_hips.position")!.values;
    expect(values[1]).toBeCloseTo(0.9 * (35.3 / 104.3), 2); // crouched at the start
    expect(values[4]).toBeCloseTo(0.9, 2); // standing = her standing height, not 0.7 m in the air
  });
});

describe("neon picker", () => {
  it("puts the selected companion in front and spaces any roster evenly", async () => {
    const neon = await loadNeon();
    expect(neon).not.toBeNull();
    for (const count of [5, 9]) {
      const spots = neon!.neonTurntableLayout(count, 2);
      expect(spots).toHaveLength(count);
      expect(spots[2].x).toBeCloseTo(0, 5);
      expect(spots[2].z).toBeCloseTo(0, 5);
      const gap = Math.hypot(spots[3].x - spots[2].x, spots[3].z - spots[2].z);
      expect(gap).toBeGreaterThan(3.2);
      expect(gap).toBeLessThan(3.6);
    }
  });

  it("is the default picker, and ?picker=classic brings back the old one for comparison", async () => {
    const neon = await loadNeon();
    expect(neon?.resolveShowroomPickerMode("")).toBe("neon");
    expect(neon?.resolveShowroomPickerMode("?child=lab-child&picker=classic")).toBe("classic");
  });

  it("a call from the neon stage opens answered: its own moment was the ring, so she never hears two", async () => {
    const neon = await loadNeon();
    expect(neon?.showroomCallOpeningPhase("neon")).toBe("answered");
    expect(neon?.showroomCallOpeningPhase("button")).toBe("calling");
  });
});

type NeonQualityModule = {
  createNeonQuality: (devicePixelRatio: number) => { pr: number; min: number };
  stepNeonQuality: (quality: unknown, rawDt: number, t: number, callMoment: boolean) => number | null;
};
const loadQuality = () => import("../components/neon/neonPicker") as unknown as Promise<NeonQualityModule>;
/** Feeds one 30-frame window of the given frame time; returns the last decision. */
const feed = (neon: NeonQualityModule, q: unknown, dt: number, t: number, callMoment = false) => {
  let out: number | null = null;
  for (let i = 0; i < 30; i++) out = neon.stepNeonQuality(q, dt, t, callMoment) ?? out;
  return out;
};

describe("neon picker adaptive resolution (owner, 12/2: keep it sharp)", () => {
  // Human catch: the owner saw the stage go soft. The first tuning floored at 1x, which is blurry on a Retina screen.
  it("starts at 1.75x and never drops below 1.5x, one notch per slow window", async () => {
    const neon = await loadQuality();
    const q = neon.createNeonQuality(2);
    expect(q.pr).toBeCloseTo(1.75);
    expect(feed(neon, q, 0.03, 5)).toBeCloseTo(1.65); // one busy window costs one notch, not three
    for (let i = 0; i < 20; i++) feed(neon, q, 0.03, 6 + i);
    expect(q.pr).toBeCloseTo(1.5, 5);
    expect(neon.createNeonQuality(1).pr).toBe(1); // a 1x screen stays at its own resolution
  });

  it("ignores the load hitch and never resizes during the call moment", async () => {
    const neon = await loadQuality();
    const q = neon.createNeonQuality(2);
    expect(feed(neon, q, 0.05, 2)).toBeNull();
    expect(feed(neon, q, 0.05, 10, true)).toBeNull();
    expect(q.pr).toBeCloseTo(1.75);
  });

  it("a failed probe lowers the ceiling, and the busy moment is forgotten after 20 s", async () => {
    const neon = await loadQuality();
    const q = neon.createNeonQuality(2);
    feed(neon, q, 0.03, 5); // 1.65
    let t = 6;
    while (q.pr < 1.7 && t < 20) feed(neon, q, 0.016, t++); // probes back up to 1.75
    expect(q.pr).toBeCloseTo(1.75);
    feed(neon, q, 0.03, t); // the probe fails within 8 s: ceiling 1.65
    expect(q.pr).toBeCloseTo(1.65);
    for (let k = 0; k < 10; k++) feed(neon, q, 0.016, t + 1 + k);
    expect(q.pr).toBeCloseTo(1.65); // held under the ceiling
    for (let k = 0; k < 20; k++) feed(neon, q, 0.016, t + 22 + k);
    expect(q.pr).toBeGreaterThan(1.7); // forgotten after 20 s: probing climbs past the old ceiling again
  });
});

describe("neon picker wiring", () => {
  it("the showroom renders the neon stage by default and keeps the classic picker behind ?picker=classic", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const source = readFileSync(resolve(__dirname, "../components/CompanionShowroom.tsx"), "utf8");
    expect(source).toContain("resolveShowroomPickerMode(");
    expect(source).toContain("<NeonPickerStage");
    expect(source).toContain("showroomCallOpeningPhase(source)");
    const stage = readFileSync(resolve(__dirname, "../components/neon/NeonPickerStage.tsx"), "utf8");
    expect(stage).toContain("stepNeonQuality(");
    expect(stage).not.toMatch(/rgba\(255,\s*255,\s*255,\s*\$\{/); // the connect glow is warm, never a white flash
    // Owner, 12/2: the synthwave loop plays on the stage (after the first tap), and stops with the stage when the call opens.
    expect(stage).toContain("startMusic()");
    expect(stage).toMatch(/if \(!live\(\)\) \{ nextStep = /);
    // Only what she can see is drawn: the back of the turntable is hidden (keeps the picture sharp).
    expect(stage).toContain("c.back = Math.cos(a) < -0.25");
  });
});

describe("dressing room from the stage", () => {
  // Owner, 12/2: she only reaches this stage after earning a call, so the stage offers the choice: call her companion or
  // dress her up. Same gate as the call screen's shop (an earned call wallet), not only the ?wardrobeLab test flag.
  it("shows the dressing-room door when she has an earned call, and opens it without a second ring on the neon stage", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const source = readFileSync(resolve(__dirname, "../components/CompanionShowroom.tsx"), "utf8");
    const button = source.slice(source.indexOf("const renderClosetDoorButton"), source.indexOf("const renderClosetDoorButton") + 120);
    expect(button).toContain("wardrobeShopEnabled ?");
    const opener = source.slice(source.indexOf("const openWardrobeStoreFromShowroom"), source.indexOf("const closeWardrobeStore"));
    expect(opener).toContain("if (!wardrobeShopEnabled || !current) return;");
    expect(opener).toContain('pickerMode === "neon" ? "neon" : "button"');
  });

  it("dressing up from the stage never spends her FaceTime minutes (the call clock stays off while she shops)", async () => {
    // Human-equivalent catch, 12/2: shopping from the stage opened a call underneath and its clock ran at once;
    // with 0:00 saved it covered the closet with "Time's up! 5 more minutes · 30 coins".
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const source = readFileSync(resolve(__dirname, "../components/CompanionShowroom.tsx"), "utf8");
    const clock = source.slice(source.indexOf("<CallClock"), source.indexOf("<CallClock") + 400);
    expect(clock).toContain('wardrobeStoreReturnTarget !== "showroom"');
  });

  it("the closet renders with either picker (the old store was inside the classic-only stage, so neon could never open it)", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const source = readFileSync(resolve(__dirname, "../components/CompanionShowroom.tsx"), "utf8");
    const classicStart = source.indexOf('{pickerMode === "classic" && (<>');
    const classicEnd = source.indexOf("</>)}", classicStart);
    const closet = source.indexOf("<ClosetStore");
    expect(classicStart).toBeGreaterThan(0);
    expect(closet).toBeGreaterThan(0);
    expect(closet < classicStart || closet > classicEnd).toBe(true);
  });
});

