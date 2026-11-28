import { fireEvent, render, screen } from "@testing-library/react";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { SidekickBuddy } from "../components/SidekickBuddy";
import { CREATURE_CATALOG } from "../../../src/shared/capturedMonsterCatalog";

vi.mock("../utils/sparkOrbSfx", () => ({ playSparkOrbSfx: vi.fn(), startSparkOrbPullTone: () => null }));

// Owner, 2026-11-28: her pet should float on top of every kiosk screen like the Codex pet, never hidden or
// covered, and go home when tapped or when the companion dismisses it.
const SRC = resolve(__dirname, "..");
const glowmoth = CREATURE_CATALOG.find((species) => species.id === "glowmoth")!;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "tests" || name === "stories" ? [] : sourceFiles(path);
    return /\.(tsx?|css)$/.test(name) ? [path] : [];
  });
}

describe("her pet floats on top of every kiosk screen", () => {
  it("shows whenever she has one out, not only when the companion is a portrait", () => {
    const app = readFileSync(join(SRC, "App.tsx"), "utf8");
    const gate = app.slice(app.lastIndexOf("{sidekickEntry && sidekickSpecies", app.indexOf("<SidekickBuddy")), app.indexOf("<SidekickBuddy"));
    expect(gate).toContain("sidekickEntry && sidekickSpecies");
    expect(gate).not.toContain("companionPortraitMode");
    expect(gate).not.toContain("effectiveCompanion");
    expect(gate).toContain("!homeworkSessionFinished");
    expect(gate).toContain("!creatureDenOpen");
  });

  it("sits on a layer above every other fixed layer in the kiosk", () => {
    const css = readFileSync(join(SRC, "components/CreatureEncounter.css"), "utf8");
    const rule = css.match(/\.sidekick-float\s*\{([^}]*)\}/);
    expect(rule).not.toBeNull();
    const petLayer = Number(rule![1].match(/z-index:\s*(\d+)/)![1]);
    const others = sourceFiles(SRC)
      .flatMap((file) => {
        const text = readFileSync(file, "utf8").replace(/\.sidekick-float\s*\{[^}]*\}/g, "");
        return [...text.matchAll(/z-?index["']?\s*:\s*["']?(\d+)/gi)].map((match) => Number(match[1]));
      });
    expect(Math.max(...others)).toBeGreaterThanOrEqual(13000);
    expect(petLayer).toBeGreaterThan(Math.max(...others));
  });

  it("never blocks taps to anything but itself, drifts while idle, and still goes home when tapped", () => {
    const onDismiss = vi.fn();
    render(<SidekickBuddy creature={glowmoth} nickname="Glow" cheerKey={0} companionSize={0} onDismiss={onDismiss} />);
    const float = screen.getByTestId("sidekick-float");
    expect(float).toHaveClass("sidekick-float");
    const css = readFileSync(join(SRC, "components/CreatureEncounter.css"), "utf8");
    const rule = css.match(/\.sidekick-float\s*\{([^}]*)\}/)![1];
    expect(rule).toMatch(/pointer-events:\s*none/);
    expect(rule).toMatch(/position:\s*fixed/);
    expect(rule).toMatch(/animation:\s*sidekickDrift/);
    expect(css).toMatch(/\.sidekick-float \.sidekick-buddy\s*\{[^}]*pointer-events:\s*auto/);
    // No portrait on this screen: it floats in the corner instead of beside a portrait that is not there.
    expect(float.style.right).toBe("16px");
    expect(float.style.bottom).toBe("16px");
    fireEvent.click(screen.getByRole("button", { name: /Send Glow home/ }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
