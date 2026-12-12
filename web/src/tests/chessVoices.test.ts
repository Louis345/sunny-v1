import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Owner 2026-12-09: chess has no browser text-to-speech anywhere. Every spoken line is a pre-recorded ElevenLabs clip
// saved in the game folder, and the game never calls ElevenLabs while she plays. Why this is a test: a single
// speechSynthesis call left in would make a piece speak in a robot voice, and nobody can hear that in a log.
const GAME_DIR = path.join(process.cwd(), "public/games/chess");
const chessFiles = [path.join(process.cwd(), "public/games/chess.html"),
  ...fs.readdirSync(GAME_DIR).filter((f) => f.endsWith(".js") || f.endsWith(".html")).map((f) => path.join(GAME_DIR, f))];

describe("chess speaks only in recorded voices", () => {
  it("has no browser text-to-speech and never calls ElevenLabs at runtime", () => {
    for (const file of chessFiles) {
      const source = fs.readFileSync(file, "utf8");
      expect(source, file).not.toMatch(/speechSynthesis|SpeechSynthesisUtterance/);
      expect(source, file).not.toMatch(/api\.elevenlabs\.io/);
    }
  });

  it("has a recorded clip for every line the game can say, and the clip list matches the lines", async () => {
    const { allLines, clipPath } = await import(path.join(GAME_DIR, "lines.js"));
    const lines = allLines() as Array<{ speaker: string; text: string }>;
    expect(lines.length).toBeGreaterThan(100);
    for (const row of lines) expect(fs.existsSync(path.join(GAME_DIR, clipPath(row.speaker, row.text))), `${row.speaker}: ${row.text}`).toBe(true);
    const listed = JSON.parse(fs.readFileSync(path.join(GAME_DIR, "voice/clips.json"), "utf8")) as Array<{ file: string }>;
    expect(listed.map((r) => r.file).sort()).toEqual(lines.map((r) => clipPath(r.speaker, r.text)).sort());
  });

  it("speaks every line from the shared line list, never a line typed only in the game", () => {
    const game = fs.readFileSync(path.join(GAME_DIR, "game.js"), "utf8");
    // say(...) and companionSay(...) take a line from LINES/COACH, never a quoted string
    expect(game).not.toMatch(/\b(?:say|companionSay)\(\s*["'`]/);
  });
});
