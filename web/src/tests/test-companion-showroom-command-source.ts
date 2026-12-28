import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  createShowroomAnimateCommand,
  createShowroomCameraCommand,
  shouldRunShowroomSlotLoop,
} from "../components/CompanionShowroom";

describe("CompanionShowroom command source", () => {
  it("creates validated animate commands from the same contract path as diag", () => {
    const cmd = createShowroomAnimateCommand("talking", { loop: true });

    expect(cmd).toMatchObject({
      apiVersion: "1.0",
      type: "animate",
      childId: "showroom",
      source: "diag",
      payload: { animation: "talking", loop: true },
    });
    expect(typeof cmd.timestamp).toBe("number");
  });

  it("creates validated camera commands instead of calling the motor directly", () => {
    const cmd = createShowroomCameraCommand("mid-shot");

    expect(cmd).toMatchObject({
      apiVersion: "1.0",
      type: "camera",
      childId: "showroom",
      source: "diag",
      payload: { angle: "mid-shot" },
    });
    expect(typeof cmd.timestamp).toBe("number");
  });

  it("does not enable the showroom-only pose writer", () => {
    const source = readFileSync(
      resolve(__dirname, "../components/CompanionShowroom.tsx"),
      "utf8",
    );

    expect(source).not.toContain(".setShowroomIdle(");
  });

  it("does not keep a second showroom-only idle pose path in CompanionMotor", () => {
    const source = readFileSync(
      resolve(__dirname, "../companion/CompanionMotor.ts"),
      "utf8",
    );

    expect(source).not.toContain("setShowroomIdle(");
    expect(source).not.toContain("applyShowroomIdlePose");
  });

  it("does not bypass the validated command path with direct motor animations", () => {
    const source = readFileSync(
      resolve(__dirname, "../components/CompanionShowroom.tsx"),
      "utf8",
    );

    expect(source).not.toContain(".playAnimation(");
  });

  it("does not restart the same VRM animation when render churn sends a fresh command", () => {
    const source = readFileSync(
      resolve(__dirname, "../companion/CompanionMotor.ts"),
      "utf8",
    );

    expect(source).toContain("currentAnimationName");
    expect(source).toContain("currentAnimationLoop");
    expect(source).toContain("[skip] already playing");
  });

  it("does not restart idle from a showroom mount/index effect", () => {
    const source = readFileSync(
      resolve(__dirname, "../components/CompanionShowroom.tsx"),
      "utf8",
    );

    expect(source).not.toContain("useLayoutEffect");
    expect(source).not.toContain("Object.values(motorsRef.current).forEach");
  });

  it("does not let hidden companion slots block the showroom opening curtain", () => {
    const source = readFileSync(
      resolve(__dirname, "../components/CompanionShowroom.tsx"),
      "utf8",
    );

    expect(source).toContain(".filter((slot) => slot.slot !== \"hidden\")");
    expect(source).toContain("visibleSlotKeys.every((slotKey)");
    expect(source).not.toContain("expectedSlotKeys.every((slotKey)");
  });

  it("lights the About card's power-up with her own move and sound, and a second tap puts it out", () => {
    const source = readFileSync(resolve(__dirname, "../components/CompanionShowroom.tsx"), "utf8");
    const body = source.match(/const togglePowerUp = useCallback\([\s\S]*?\n  \}, \[/)?.[0];
    expect(body).toContain("powerUpMove(current.id)");
    expect(body).toContain("playPowerUpSound(current.id)");
    expect(body).toContain("if (stopPowerUpRef.current) {");
    expect(body).toContain("POWER_UP_SECONDS");
    expect(source).not.toContain("power-shake");
    // Owner, 2026-12-28: a picture she taps, never an underlined name; the first screen has its own.
    expect(source).toContain("<PowerUpButton");
    expect(source).not.toContain("signatureMove.name");
  });

  it("does not add generic humanoid bone pose writers that can break existing companions", () => {
    const source = readFileSync(
      resolve(__dirname, "../companion/CompanionMotor.ts"),
      "utf8",
    );

    expect(source).not.toContain("applyNeutralPresentationPoseToVrm");
    expect(source).not.toContain("setRawPose");
    expect(source).not.toContain("setNormalizedPose");
    expect(source).toContain("resolveHumanoidBounds");
  });

  it("opens with the meet gesture but restores idle before the card reveal", () => {
    const source = readFileSync(
      resolve(__dirname, "../components/CompanionShowroom.tsx"),
      "utf8",
    );
    const openSpotlightBody = source.match(
      /const openSpotlight = useCallback\([\s\S]*?\n  \}, \[/,
    )?.[0];

    expect(openSpotlightBody).toBeDefined();
    expect(openSpotlightBody).toContain('playShowroomGesture("meet")');
    expect(openSpotlightBody).toContain('playSlotAnimation("prev", "wave"');
    expect(openSpotlightBody).toContain('playSlotAnimation("next", "wave"');
    expect(openSpotlightBody).toContain(
      'playCurrentCompanionAnimation("idle", { loop: true })',
    );
  });

  it("uses diag's mid-shot framing for showroom slots instead of a showroom-only full-body pose view", () => {
    const source = readFileSync(
      resolve(__dirname, "../components/CompanionShowroom.tsx"),
      "utf8",
    );

    expect(source).toContain('cameraAngle: "mid-shot"');
    expect(source).toContain(
      "motor?.setCameraAngle(previewCameraAngle, 680)",
    );
    expect(source).toContain(
      "motor.setCameraAngle(previewCameraAngle, 0)",
    );
    expect(source).not.toContain('contained ? "mid-shot" : "full-body"');
  });

  it("honors companion displayScale without adding pose writers", () => {
    const source = readFileSync(
      resolve(__dirname, "../components/CompanionShowroom.tsx"),
      "utf8",
    );

    expect(source).toContain("companionConfig.displayScale");
    expect(source).toContain("transformOrigin: \"50% 92%\"");
  });

  it("does not expand displayScale companion slots off the showroom stage", () => {
    const source = readFileSync(
      resolve(__dirname, "../components/CompanionShowroom.tsx"),
      "utf8",
    );

    expect(source).not.toContain('width: "min(64vw, 620px)"');
    expect(source).not.toContain('height: "min(76vh, 660px)"');
    expect(source).not.toContain('top: "0%"');
  });

  it("caps oversized displayScale values in the showroom motor config", () => {
    const source = readFileSync(
      resolve(__dirname, "../components/CompanionShowroom.tsx"),
      "utf8",
    );

    expect(source).toContain("SHOWROOM_MAX_DISPLAY_SCALE");
    expect(source).toContain("showroomCompanionConfig");
    expect(source).toContain(
      "motorDisplayScale: Math.min(displayScale, SHOWROOM_MAX_DISPLAY_SCALE)",
    );
    expect(source).toContain("displayScale: motorDisplayScale");
    expect(source).toContain(
      "motor.attachVrm(vrm, scene, size.w, size.h, showroomCompanionConfig)",
    );
  });

  it("ticks showroom motors with a companion config instead of null like the diag path", () => {
    const source = readFileSync(
      resolve(__dirname, "../components/CompanionShowroom.tsx"),
      "utf8",
    );

    expect(source).toContain("mergeCompanionConfigWithDefaults");
    expect(source).toContain("entry.companionConfig");
    expect(source).toContain("resolveModelUrl(showroomCompanionConfig.vrmUrl)");
    expect(source).toContain("companion: showroomCompanionConfig");
    expect(source).not.toContain("companion: null");
  });

  it("uses a stable analyser callback so card readiness does not recreate motors", () => {
    const source = readFileSync(
      resolve(__dirname, "../components/CompanionShowroom.tsx"),
      "utf8",
    );

    expect(source).toContain("const getSpeechAnalyser = useCallback");
    expect(source).not.toContain("getAnalyser={() => speechAnalyserRef.current}");
  });

  it("keeps the video chat portrait slot mounted across talk renders", () => {
    const source = readFileSync(
      resolve(__dirname, "../components/CompanionShowroom.tsx"),
      "utf8",
    );
    const portraitSlot = source.match(/portrait=\{[\s\S]*?<CompanionSlot[\s\S]*?\/>/)?.[0];

    expect(portraitSlot).toBeDefined();
    expect(source).toContain("const noopShowroomSlotSettled = useCallback");
    expect(portraitSlot).toContain("onLoadSettled={noopShowroomSlotSettled}");
    expect(portraitSlot).not.toContain("onLoadSettled={() => {}}");
  });

  it("only runs render loops for slots visible enough to compare with diag", () => {
    expect(shouldRunShowroomSlotLoop("hidden", true)).toBe(false);
    expect(shouldRunShowroomSlotLoop("prev", false)).toBe(false);
    expect(shouldRunShowroomSlotLoop("next", false)).toBe(false);
    expect(shouldRunShowroomSlotLoop("prev", true)).toBe(true);
    expect(shouldRunShowroomSlotLoop("current", false)).toBe(true);
    expect(shouldRunShowroomSlotLoop("hidden", false, true)).toBe(true);
  });
});
