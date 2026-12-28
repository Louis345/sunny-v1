import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createNeonTurns } from "../components/neon/neonPicker";
import { COMPANION_MANIFEST } from "../companion/companions.generated";
import { canPowerUp } from "../companion/companionVfxState";

const STEP = (Math.PI * 2) / 10;

describe("cycling through her companions", () => {
  it("one calm press turns one step at today's pace and settles once", () => {
    const turns = createNeonTurns(10, 0);
    turns.press(1, 10);
    expect(turns).toMatchObject({ sel: 1, quick: false, settled: false });
    expect(turns.settle(10.59)).toBe(false);
    expect(turns.settle(10.6)).toBe(true);
    expect(turns.settle(10.7)).toBe(false);
    expect(turns.angle(10.6)).not.toBeCloseTo(STEP, 6); // still easing into place, as it does today
    expect(turns.angle(11.05)).toBeCloseTo(STEP, 6);
  });

  it("ten presses in a second lose none, queue nothing, and settle only on the last one", () => {
    const turns = createNeonTurns(10, 0);
    let settled = 0;
    for (let i = 0; i < 13; i++) {
      turns.press(1, 5 + i * 0.1);
      expect(turns.sel).toBe((i + 1) % 10); // at once, on the press itself
      for (let f = 0; f < 6; f++) if (turns.settle(5 + i * 0.1 + f / 60)) settled++;
    }
    expect(settled).toBe(0);
    const last = 5 + 12 * 0.1;
    expect(turns.quick).toBe(true);
    expect(turns.angle(last + 0.35)).toBeCloseTo(13 * STEP, 6); // there a third of a second after the last press
    expect(turns.settle(last + 0.6)).toBe(true);
    expect(turns.sel).toBe(3);
  });

  it("turning back mid-spin goes straight back, and the next calm press is calm again", () => {
    const turns = createNeonTurns(10, 0);
    turns.press(1, 1); turns.press(1, 1.1); turns.press(-1, 1.2);
    expect(turns.sel).toBe(1);
    expect(turns.angle(1.55)).toBeCloseTo(STEP, 6);
    turns.settle(1.8);
    turns.press(1, 3);
    expect(turns.quick).toBe(false);
  });

  it("the table never jumps when a press lands mid-turn", () => {
    const turns = createNeonTurns(10, 0);
    turns.press(1, 1);
    const before = turns.angle(1.2);
    turns.press(1, 1.2);
    expect(turns.angle(1.2)).toBeCloseTo(before, 9);
  });

  it("an echo of an older stop never pulls her back while she is already moving on", () => {
    const turns = createNeonTurns(10, 0);
    turns.press(1, 1); expect(turns.settle(1.6)).toBe(true); // the page is told "1"
    turns.press(1, 1.61); // she presses again before the page answers
    expect(turns.goTo(1, 1.62)).toBe(false);
    expect(turns.sel).toBe(2);
    expect(turns.goTo(9, 5)).toBe(true); // a real request from the page still turns, the short way round
    expect(turns.sel).toBe(9);
    expect(turns.angle(6.05)).toBeCloseTo(-STEP, 6);
  });
});

describe("the stage wires it that way", () => {
  const stage = readFileSync(resolve(__dirname, "../components/neon/NeonPickerStage.tsx"), "utf8");
  it("calls the companion who is in front, also when she taps before the turn settled", () => {
    const start = stage.slice(stage.indexOf("const startCall = "), stage.indexOf("// ---- frame loop"));
    expect(start).toMatch(/if \(!turns\.settled\)[^\n]*events\.onSettle\(/);
  });
  it("draws every companion once before she can turn the table", () => {
    const load = stage.slice(stage.indexOf("const warm = "), stage.indexOf("// ---- interactions"));
    expect(load.indexOf("await warm(")).toBeGreaterThan(0);
    expect(load.indexOf("await warm(")).toBeLessThan(load.indexOf("ready = true"));
  });
});

describe("who can power up", () => {
  it("is what her own file says, for every companion", () => {
    for (const entry of COMPANION_MANIFEST) {
      expect(canPowerUp(entry.id), entry.id).toBe(Boolean(entry.showroom?.signatureMove?.vfx.includes("battle_aura")));
    }
    expect(COMPANION_MANIFEST.some((entry) => canPowerUp(entry.id))).toBe(true);
    expect(canPowerUp("nobody")).toBe(false);
    expect(canPowerUp(null)).toBe(false);
  });
  it("is decided in one place, and no code names her", () => {
    for (const file of ["../companion/companionVfxState.ts", "../components/CompanionShowroom.tsx", "../components/CompanionLayer.tsx", "../components/neon/NeonPickerStage.tsx"]) {
      const source = readFileSync(resolve(__dirname, file), "utf8");
      expect(source, file).not.toMatch(/kefla/i);
      if (!file.includes("VfxState")) expect(source, file).not.toContain("battle_aura");
    }
  });
});
