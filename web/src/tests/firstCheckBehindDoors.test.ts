import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// Human-caught 2026-12-03: a child with a math test the next day tapped her avatar and landed straight in the
// first check of a new spelling list; no doors were shown. The first-check (Discovery) surface was rendered outside
// the subject doors, so a new list in one subject took the whole session. Logs showed only the spelling game
// starting; no test looked at which surfaces the doors wrap.
describe("a first check sits behind her subject doors", () => {
  const app = readFileSync(resolve(process.cwd(), "src/App.tsx"), "utf8");
  const branch = app.slice(app.indexOf("} else if (plannerBoardPacket) {"), app.indexOf("} else if (plannerBoardPacketState.loading) {"));

  it("wraps the first-check surface and the board in the same doors gate", () => {
    const gate = branch.indexOf("subjectDoors(");
    const discovery = branch.indexOf("directDiscoveryMode ? (");
    expect(gate).toBeGreaterThanOrEqual(0);
    expect(discovery).toBeGreaterThan(gate);
    expect(branch).toContain("<DiscoveryCompletionChapter");
    expect(branch).toContain("<AdventureBoardExperience");
  });

  it("hides the home door while the first-check game is open", () => {
    expect(app).toMatch(/inGame=\{directDiscoveryMode \|\| plannerBoardInGame\}/);
  });
});
