import { describe, it, expect } from "vitest";
import { CompanionRegistry } from "../prompts/companions/registry";

describe("CompanionRegistry", () => {
  it("discovers all prompt companions (elli, matilda, hikari, showroom chars)", () => {
    expect(CompanionRegistry.getAll().length).toBe(11);
  });

  it("getById returns elli", () => {
    const elli = CompanionRegistry.getById("elli");
    expect(elli.id).toBe("elli");
    expect(elli.name).toBe("Elli");
    expect(elli.voiceId).toBeTruthy();
    expect(elli.unlockCost).toBe(0);
  });

  it("getById returns matilda", () => {
    const matilda = CompanionRegistry.getById("matilda");
    expect(matilda.id).toBe("matilda");
    expect(matilda.defaultFor).toBe("reina");
  });

  it("getById returns yukari with configured voice", () => {
    const yukari = CompanionRegistry.getById("yukari");
    expect(yukari.id).toBe("yukari");
    expect(yukari.name).toBe("Yukari");
    expect(yukari.voiceId).toBe("piI8Kku0DcvcL6TTSeQt");
    expect(yukari.unlockCost).toBe(750);
  });

  it("getById throws for intro-only companion kefla (intro showroom only)", () => {
    expect(() => CompanionRegistry.getById("kefla")).toThrow(
      'CompanionRegistry: unknown companion "kefla"',
    );
  });

  it("findCallable has her, with a voice and a body", () => {
    expect(CompanionRegistry.findCallable("kefla")).toMatchObject({
      id: "kefla",
      voiceId: expect.stringMatching(/.{6}/),
      voiceModelId: expect.any(String),
      vrmPath: expect.stringMatching(/\.vrm$/),
    });
  });

  it("getById throws on unknown id", () => {
    expect(() => CompanionRegistry.getById("banana")).toThrow(
      'CompanionRegistry: unknown companion "banana"'
    );
  });

  it("every companion has personalityMarkdown", () => {
    for (const c of CompanionRegistry.getAll()) {
      expect(c.personalityMarkdown.length).toBeGreaterThan(50);
    }
  });

  it("keeps Elli child-neutral while preserving explicitly paired companions", () => {
    expect(CompanionRegistry.getById("elli").personalityMarkdown).not.toMatch(/\bIla\b|\bReina\b/);
    expect(CompanionRegistry.getById("elli").personalityMarkdown).toContain("active child");
    // 11/22 owner: no hardcoded pairing in persona text; it lives in companion.json defaultFor (switchable later).
    expect(CompanionRegistry.getById("matilda").personalityMarkdown).not.toMatch(/\bReina\b/);
    expect(CompanionRegistry.getById("matilda").personalityMarkdown).not.toMatch(
      /\bIla\b/,
    );
  });

  it("getGrowthModifier returns different strings across tiers", () => {
    const elli = CompanionRegistry.getById("elli");
    expect(elli.getGrowthModifier(1)).not.toBe(elli.getGrowthModifier(10));
  });

  it("elli defaultFor is ila", () => {
    expect(CompanionRegistry.getById("elli").defaultFor).toBe("ila");
  });
});
