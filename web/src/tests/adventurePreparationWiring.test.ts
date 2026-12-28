import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// Regression guard: only the full-screen hold between Discovery and the targeted
// board changes; the on-board overlay and the hold decision stay as they were.
describe("App integration", () => {
const app = readFileSync(resolve(process.cwd(), "src/App.tsx"), "utf8");

it("does not claim a targeted map is ready from packet existence alone", () => {
  expect(app).toMatch(/const mapReady = homeworkBoardMode\s*\? Boolean\(plannerBoardPacket\) && \(directDiscoveryMode \|\| probeBoardMode \|\| !targetedBoardHeldForPreparation\)/);
});

it("renders the preparation screen for the spelling Discovery chapter end and the held board", () => {
  const surfaces = app.slice(app.indexOf("main = subjectDoors(directDiscoveryMode ? ("), app.indexOf("<AdventureBoardExperience"));
  // Spelling uses the new screen at both points; it is checked before the old surfaces.
  expect(surfaces).toContain("effectiveDiscoveryCompletionHandoff ? preparation.screen ?? (");
  expect(surfaces).toContain(") : preparation.screen ? preparation.screen : targetedBoardHeldForPreparation ? (");
  // Previews keep the existing chapter ending.
  expect(surfaces).toContain("<DiscoveryCompletionChapter");
  // REL-03: the full-screen held board is the picture waiting door (no words to read), not the status card.
  expect(surfaces).toContain("<BoardBuildingWait");
  expect(surfaces).not.toContain("<LearningPreparationStatus");
});

it("REL-03: her doors get one set of flags from what is drawn, so the house button is always on a waiting screen", () => {
  // The decision itself is tested in waitingDoorStaleGame.test.tsx; here: App feeds it the real state and uses all three flags.
  expect(app).toMatch(/const subjectDoorState = subjectDoorFlags\(\{[^}]*launch: plannerBoardLaunch,[^}]*postActivity: postActivityEngagement,[^}]*finished: homeworkSessionFinished,[^}]*\}\);/s);
  expect(app).toContain("inGame={subjectDoorState.inGame}");
  expect(app).toContain("waiting={subjectDoorState.waiting}");
  expect(app).toMatch(/const subjectHomeDoorShown = [^;]*subjectDoorState\.houseButton[^;]*;/s);
  expect(app).toMatch(/<BoardBuildingWait[^>]*onReady=\{refreshPlannerBoardPacket\}/s);
});

it("keeps the small on-board overlay unchanged", () => {
  expect(app).toContain("targetedMathGenerationPending && !plannerBoardLaunch && !postActivityEngagement && <div className=\"absolute top-4 z-20 max-w-sm\" style={{ left: WAY_BACK_CLEAR_PX }}><LearningPreparationStatus");
});
});

// Human-caught 2026-10-05: on Saori the waiting screen sat under Elli's bookbag,
// economy controls and her full-screen figure. Source tests only checked which
// screen rendered, not what else stayed on top of it.
describe("only the preparation UI and Elli's portrait while it is up", () => {
  const app = readFileSync(resolve(process.cwd(), "src/App.tsx"), "utf8");
  it("hides the bookbag, economy and level-path controls; a call is her FaceTime door's, never the board's (owner, 2026-12-22)", () => {
    expect(app).toContain("const preparationScreenActive = preparation.screen != null;");
    expect(app).not.toContain("callOnly");
    expect(app).toMatch(/showTrigger=\{[^}]*!preparationScreenActive/s);
  });
  it("shows Elli as her portrait, without a second speech bubble", () => {
    const from = app.indexOf("const companionPortraitMode =");
    const portrait = app.slice(from, app.indexOf(";", from));
    expect(portrait).toContain("preparationScreenActive");
    expect(app).toContain("speechBubbleText={preparationScreenActive ? null : companionBubbleText}");
  });
});
