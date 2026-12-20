// Lab invariant (12/18 duplex review): the stuck replay handed the model 2 tools while the kiosk hands it 4-5, so the
// lab reported 0 tool-first turns of 25 while the kiosk had 1 in 6. Why the human caught it: the owner felt the 6 s
// pauses. Why the logs did: tool_steps showed them. Why the lab missed it: no test compared the replay's tool list to
// the kiosk's. This one does, against the same names the kiosk tool-budget test pins.
import { describe, expect, it } from "vitest";
import { replayToolkit } from "./replayTools";

const sorted = (names: string[]) => [...names].sort();

describe("stuck replay hands the model the kiosk's toolkit", () => {
  it("math or an open activity: companionAct, lookUp, note, setSpeechRate", () => {
    const { tools } = replayToolkit({ snapshot: { nodeId: "n", itemId: "i" } });
    expect(sorted(Object.keys(tools))).toEqual(sorted(["companionAct", "lookUp", "note", "setSpeechRate"]));
  });

  it("a spelling check adds spellingHelp (5)", () => {
    const { tools } = replayToolkit({ snapshot: { nodeId: "n", itemId: "i", spellingSupportMode: "stimulus_only", spellingTarget: "night" }, check: true, itemId: "i" });
    expect(sorted(Object.keys(tools))).toEqual(sorted(["companionAct", "lookUp", "note", "setSpeechRate", "spellingHelp"]));
  });

  it("records each tool the model calls and writes nothing", async () => {
    const { tools, called } = replayToolkit({ snapshot: {} });
    const run = (name: string, args: unknown) => (tools[name] as { execute: (a: unknown, o: unknown) => Promise<unknown> }).execute(args, {});
    await run("note", { kind: "about_her", text: "likes owls" });
    await run("lookUp", { what: "pets" });
    expect(called).toEqual(["note", "lookUp"]);
  });
});
