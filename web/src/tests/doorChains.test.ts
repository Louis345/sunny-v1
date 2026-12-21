import { beforeEach, describe, expect, it } from "vitest";
import { chainLayout, chainsGone, doorChains, forgetDoorChains, rememberDoorChains } from "../components/SubjectDoors/doorChains";
import type { BarSection } from "../../../src/shared/subjectDoor";

// The big door's chains (owner, 2030-04-05): one link is one of her own right answers still needed in a subject, ten
// links to a chain. Links fall when she comes back to her hallway, one for each right answer she got since she last
// saw the door; the door she sees first is simply drawn as it stands.
const section = (domain: BarSection["domain"], reps: number, need: number): BarSection => ({ domain, reps, need, full: reps >= need });
const CHILD = "lab-child";

describe("her door's chains", () => {
  beforeEach(() => forgetDoorChains());

  it("draws ten links to a chain, so the Planner's count is the number of links", () => {
    expect(chainLayout(20)).toEqual({ chains: 2, per: 10 });
    expect(chainLayout(30)).toEqual({ chains: 3, per: 10 });
    expect(chainLayout(7)).toEqual({ chains: 1, per: 7 });
  });

  it("keeps a big count to four chains with more links on each", () => {
    expect(chainLayout(60)).toEqual({ chains: 4, per: 15 });
  });

  it("the first time she sees the door it is drawn as it stands, and nothing falls", () => {
    expect(doorChains(CHILD, [section("math", 6, 20)])).toEqual([{ domain: "math", need: 20, left: 14, drop: 0 }]);
  });

  it("back from a board, the links she earned there are still on the door and fall now", () => {
    rememberDoorChains(CHILD, [section("math", 6, 20), section("spelling", 0, 30)]);
    expect(doorChains(CHILD, [section("math", 13, 20), section("spelling", 0, 30)])).toEqual([
      { domain: "math", need: 20, left: 14, drop: 7 },
      { domain: "spelling", need: 30, left: 30, drop: 0 },
    ]);
  });

  it("never drops more links than are on the door", () => {
    rememberDoorChains(CHILD, [section("math", 18, 20)]);
    expect(doorChains(CHILD, [section("math", 25, 20)])).toEqual([{ domain: "math", need: 20, left: 2, drop: 2 }]);
  });

  it("a count the Planner lowered shows fewer links, with nothing owed twice", () => {
    rememberDoorChains(CHILD, [section("spelling", 10, 30)]);
    expect(doorChains(CHILD, [section("spelling", 10, 20)])).toEqual([{ domain: "spelling", need: 20, left: 10, drop: 0 }]);
  });

  it("new homework in a subject starts its chains afresh", () => {
    rememberDoorChains(CHILD, [section("spelling", 28, 30)]);
    expect(doorChains(CHILD, [section("spelling", 0, 20)])).toEqual([{ domain: "spelling", need: 20, left: 20, drop: 0 }]);
  });

  it("one child's door is not another's", () => {
    rememberDoorChains(CHILD, [section("math", 6, 20)]);
    expect(doorChains("other-child", [section("math", 13, 20)])[0].drop).toBe(0);
  });

  it("counts whole chains gone, for the prize curtain's meter", () => {
    expect(chainsGone([{ domain: "math", need: 20, left: 9, drop: 0 }, { domain: "spelling", need: 30, left: 30, drop: 0 }])).toEqual({ gone: 1, total: 5 });
  });
});
