import fs from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { stopOpensRewardScreen } from "../components/PostActivityEngagementOverlay";

// Owner-caught 2026-11-30: "when we get the reward screen, it shouldn't be for breaks" — a dopamine break is the
// reward, so its end must not open a second reward/score screen.
// Why the human caught it: they watched Ila finish a break game and land on the stop's reward screen.
// Why the logs did not: the overlay logs only in the kiosk browser, never in the server log; the server already logged
// `[node-chest] [not-earned] rewardBreak=true`, which read as "handled".
// Why the lab missed it: the chest rule (`stopEarnsChest`) was tested on the server, but nothing tested what screen the
// app shows after a break, so the client opened the overlay for every finished stop.

it("a finished break goes back to the board; a learning stop still opens its reward screen", () => {
  expect(stopOpensRewardScreen({ completed: true, rewardBreak: "finished" })).toBe(false);
  expect(stopOpensRewardScreen({ completed: true, rewardBreak: "time_up", score: 40 })).toBe(false);
  expect(stopOpensRewardScreen({ completed: true, accuracy: 0.8 })).toBe(true);
  expect(stopOpensRewardScreen({ completed: false, earlyExit: true })).toBe(true);
});

it("the board's completion path asks the rule before opening the reward screen", () => {
  const app = fs.readFileSync(path.join(__dirname, "../App.tsx"), "utf8");
  const start = app.indexOf("const completePlannerBoardActivity = useCallback");
  const body = app.slice(start, app.indexOf("const finishRewardBreak", start));
  expect(body).toContain("stopOpensRewardScreen(payload)");
  expect(body.indexOf("stopOpensRewardScreen(payload)")).toBeLessThan(body.indexOf("showPlannerBoardEngagementOverlay(launch.node"));
});
