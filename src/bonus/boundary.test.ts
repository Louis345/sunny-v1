import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";

/**
 * The bonus must stay removable in one revert (bonus-node ticket): only these files outside the bonus folders
 * may import bonus code. A new import anywhere else fails this test.
 */
const ROOT = path.resolve(__dirname, "../..");
const ALLOWED = new Set([
  "src/server.ts",
  "src/server/game-event-handler.ts",
  "web/src/App.tsx",
  "web/src/tests/bonusFlow.test.ts",
  "web/src/tests/BonusWayOut.test.tsx",
  "web/src/tests/TutorDoor.test.tsx",
  "web/src/tests/SpellingTutorDoor.test.tsx",
  "web/src/tests/japaneseDoor.test.tsx",
  "web/src/tests/PracticeLoop.test.tsx",
  "web/src/tests/ClassroomDoorLesson.test.tsx",
  "web/src/tests/tutorScreenReport.test.tsx",
  "web/src/tests/RoadToPrize.test.tsx",
  "web/src/tests/doorTellsHer.test.tsx",
  "web/src/tests/CheckReadAloud.test.tsx",
  // TUTOR-01: `valueReport --tutor-door` reads the bonus record (read-only); removing the bonus removes that one branch.
  "src/scripts/valueReport.ts",
  // The Japanese test lab plays the track with a pretend child; it is never part of the kiosk.
  "src/scripts/japaneseLabWalk.ts",
  // The pretend child (2026-12-30) opens the real tutor doors on an invented record; removing the bonus removes `openRealTutorDoors`.
  "src/scripts/fixtures/wayBackLab.ts",
]);

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

describe("bonus boundary", () => {
  it("is imported only by its three hooks (and its own test)", () => {
    const files = [...walk(path.join(ROOT, "src")), ...walk(path.join(ROOT, "web/src"))]
      .map((file) => path.relative(ROOT, file))
      .filter((rel) => !rel.startsWith("src/bonus/") && !rel.startsWith("web/src/bonus/"));
    const importers = files.filter((rel) => /from\s+["'][./]+(?:[\w-]+\/)*bonus\//.test(fs.readFileSync(path.join(ROOT, rel), "utf8")));
    expect(importers.filter((rel) => !ALLOWED.has(rel))).toEqual([]);
    expect(importers.sort()).toEqual([...ALLOWED].sort());
  });
});
