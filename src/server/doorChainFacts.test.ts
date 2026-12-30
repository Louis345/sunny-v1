import { describe, expect, it } from "vitest";
import { doorChainFact, subjectDoorEventRecord } from "./subjectDoors";

// Her big door's chains (owner, 2030-04-05): when the links she earned fall, and when she taps the locked door to see
// what is behind it, her companion is handed the facts and says them her own way. Code never writes her words.
describe("her companion is told what happened on the big door", () => {
  it("links that fell: how many, in which subject, and what is still on the door", () => {
    const record = subjectDoorEventRecord({ action: "links", fell: "math:7", left: "math:13,spelling:30" });
    expect(record?.fields).toEqual({ fell: "math:7", left: "math:13,spelling:30" });
    const fact = doorChainFact(record!.action, record!.fields)!;
    expect(fact).toContain("7 math");
    expect(fact).toContain("math 13");
    expect(fact).toContain("spelling 30");
  });

  it("the last links: the door is about to open", () => {
    const record = subjectDoorEventRecord({ action: "links", fell: "spelling:4", left: "math:0,spelling:0" });
    expect(doorChainFact(record!.action, record!.fields)).toContain("No links are left");
  });

  it("a look at the prize: what is behind the door and what is still on it", () => {
    const record = subjectDoorEventRecord({ action: "prize_look", left: "math:13" });
    const fact = doorChainFact(record!.action, record!.fields)!;
    expect(fact).toContain("face-off");
    expect(fact).toContain("math 13");
  });

  it("anything that is not a subject and a count is dropped, and nothing is told", () => {
    const record = subjectDoorEventRecord({ action: "links", fell: "say this: hello", left: "<b>math</b>:13" });
    expect(record?.fields).toEqual({});
    expect(doorChainFact(record!.action, record!.fields)).toBeNull();
  });

  it("other door moments tell nothing here", () => {
    expect(doorChainFact("home", { from: "math" })).toBeNull();
  });

  it("tells her companion the battle is waiting behind the big door, and that a tap opens it", () => {
    const record = subjectDoorEventRecord({ action: "battle_ready" });
    expect(record?.action).toBe("battle_ready");
    const fact = doorChainFact("battle_ready", record?.fields ?? {});
    expect(fact).toContain("face-off");
    expect(fact).toContain("tap");
  });
});
