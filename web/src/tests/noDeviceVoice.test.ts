import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Owner rule (12/9): every word a child hears is an ElevenLabs voice, never the browser's device voice.
 * The 12/18 duplex review found four app paths that could still reach speechSynthesis (orb games, the
 * pronunciation 🔊 button, a Word Radar fallback and a debug flag in the session hook). Only Storybook QA
 * harnesses, which a child never opens, may touch it.
 */
const SRC = join(__dirname, "..");
const ALLOWED = [/^storybook\//, /\.stories\.tsx?$/, /(^|\/)tests?\//, /\.test\.tsx?$/];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

describe("no device voice in child-facing code", () => {
  it("never constructs a SpeechSynthesisUtterance or calls speechSynthesis.speak outside Storybook and tests", () => {
    const offenders = files(SRC)
      .map((path) => relative(SRC, path))
      .filter((rel) => !ALLOWED.some((pattern) => pattern.test(rel)))
      .filter((rel) => /SpeechSynthesisUtterance|speechSynthesis\.speak/.test(readFileSync(join(SRC, rel), "utf8")));
    expect(offenders).toEqual([]);
  });
});
