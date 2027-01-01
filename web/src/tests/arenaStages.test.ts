import { describe, expect, it } from "vitest";
import { buildProps, nextStage, stageProblems, type ArenaStage } from "../components/arena/stages";

/** A stage is a data file the AI can add by itself (owner, 2027-01-01). These rules are all that stands between a new file and a child's battle. */
const files = Object.values(import.meta.glob<ArenaStage>("../components/arena/skins/*.json", { eager: true, import: "default" }));
const plain = files[0];

describe("every stage file", () => {
  it("is complete, safe to draw and says why it was made", () => { for (const stage of files) expect(stageProblems(stage), stage.id).toEqual([]); });
  it("leaves at least one to play on", () => expect(files.some((stage) => !stage.retired)).toBe(true));
});

describe("a stage that would spoil a battle is refused", () => {
  const prop = { shape: "sphere", color: 0xffffff, at: [6, 1, -3], size: 0.5 } as const;
  const bad = (change: object) => stageProblems({ ...plain, ...change } as ArenaStage);
  it("in front of the companions, too many, or not a shape we know", () => {
    expect(bad({ props: [prop] })).toEqual([]);
    expect(bad({ props: [{ ...prop, at: [0, 1, 2] }] })).toHaveLength(1);
    expect(bad({ props: [{ ...prop, at: [0, 4, -2] }] })).toHaveLength(1); // over the big screen
    expect(bad({ props: [{ ...prop, at: [3.5, 1, 0], size: 2 }] })).toHaveLength(1); // its edge reaches them
    expect(bad({ props: Array(41).fill(prop) })).toHaveLength(1);
    expect(bad({ props: [{ ...prop, shape: "script" }] })).toHaveLength(1);
    expect(bad({ bloom: 9 })).toHaveLength(1); expect(bad({ why: "" })).toHaveLength(1);
  });
  it("draws what the file says, moves it, and keeps it in its place", () => {
    const set = buildProps([{ ...prop, move: "float" }, { ...prop, shape: "star", move: "spin" }]);
    expect(set.group.children).toHaveLength(2); set.frame(1.3);
    expect(Math.abs(set.group.children[0].position.y - 1)).toBeLessThan(0.3); expect(set.group.children[0].position.x).toBe(6);
    set.dispose();
  });
});

describe("which stage she gets", () => {
  const stage = (id: string, retired = false) => ({ ...plain, id, retired });
  it("the one she has seen least, never a retired one, and never the last one again while there is another", () => {
    expect(nextStage([stage("a"), stage("b")], ["a", "a"]).id).toBe("b");
    expect(nextStage([stage("a"), stage("b")], ["b", "a", "b"]).id).toBe("a");
    expect(nextStage([stage("a"), stage("b")], ["a", "b"]).id).toBe("a");
    expect(nextStage([stage("a"), stage("b", true)], ["a"]).id).toBe("a");
  });
});
