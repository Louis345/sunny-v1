import { describe, expect, it } from "vitest";
import { callCompanionIndex } from "../utils/callCompanion";

// Seen 2026-11-08: Ila's earned call greeted her as Matilda (Reina's companion). The call address named the
// child but not her companion, so the call opened on the first companion in the list.
describe("the earned call opens on her own companion", () => {
  const entries = [{ id: "matilda" }, { id: "elli" }];
  it("picks the companion the call address names", () => {
    expect(callCompanionIndex(entries, "?child=ila&callSource=game_reward&companion=elli")).toBe(1);
    expect(callCompanionIndex(entries, "?child=reina&companion=matilda")).toBe(0);
  });
  it("keeps the first companion when none or an unknown one is named", () => {
    expect(callCompanionIndex(entries, "?child=ila")).toBe(0);
    expect(callCompanionIndex(entries, "?companion=zorro")).toBe(0);
  });
});

