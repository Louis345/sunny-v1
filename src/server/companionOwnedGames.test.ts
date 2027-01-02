import { describe, expect, it } from "vitest";
import { createShowroomCompanionActivityRequest, getShowroomCompanionActivityTools } from "./companionShowroomTalk";
import { showroomCallTools } from "./companionCoreTools";

// Owner, 2026-12-22: "FaceTime should be able to tell the companion, hey, queue up chess": a game she owns can be opened
// by asking for it, not only from the Games button. A game she has not won cannot.
const ask = (activityId: string, ownedRewardIds?: string[]) => createShowroomCompanionActivityRequest({
  childId: "tester", companionId: "yukari", ownedRewardIds, now: 1,
  rawInput: { activityId, surface: "video_call_overlay", reason: "she asked" },
});
const choices = (ownedRewardIds?: string[]) => getShowroomCompanionActivityTools(ownedRewardIds)[0].input_schema.properties.activityId.enum;

describe("her companion opens a game she owns", () => {
  it("offers the games she owns beside the companion games", () => {
    expect(choices(["game:chess", "outfit:cat-ears"])).toEqual(["tic_tac_toe", "connect_four", "game:chess"]);
    expect(choices([])).toEqual(["tic_tac_toe", "connect_four"]);
    const tool = showroomCallTools({ mode: "video_call", ownedRewardIds: ["game:chess"] }).find((row) => row.name === "openCompanionActivity");
    expect(JSON.stringify(tool)).toContain("Chess");
  });

  it("opens an owned game and refuses one she has not won", () => {
    expect(ask("game:chess", ["game:chess"])?.activityId).toBe("game:chess");
    expect(ask("game:chess", [])).toBeNull();
    expect(ask("game:chess")).toBeNull();
    expect(ask("tic_tac_toe", [])?.activityId).toBe("tic_tac_toe");
  });
});

// 2026-12-27 owner: "if she were ever asked, the companion should be able to answer that". She knew only the games won.
it("tells the companion which games are still to be won and where they come from", () => {
  const said = (owned?: string[]) => getShowroomCompanionActivityTools(owned)[0]!.input_schema.properties.activityId.description;
  expect(said(["game:asteroid"])).toContain("Not won yet, so they cannot be opened: Space Frogger, Space Invaders (each can be in the treasure chest after a finished stop)");
  // Same day: a prize game is a surprise until its curtain opens, so its name is never here.
  for (const prize of ["Chess", "Sea Battle", "Air Hockey", "Ninja Neko", "Kingyo Sukui"]) expect(said(["game:asteroid"])).not.toContain(prize);
  expect(said(["game:asteroid"])).toContain("surprise prize games behind her tutor doors");
  expect(said(["game:asteroid", "game:space-frogger", "game:space-invaders", "game:chess", "game:sea-battle", "game:air-hockey", "game:space-invaders-3d", "game:ninja-neko", "game:kingyo-sukui"])).not.toContain("Not won yet");
});
