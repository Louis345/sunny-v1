import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createArenaFloor } from "../components/arena/arenaFloor";

// Owner, 2026-12-22: "one companion is talking and not another one". The floor is a state machine: one companion, or the
// child, holds it; everyone else waits her turn. No code path can start a second voice or open the mic over one.
beforeEach(() => { vi.spyOn(console, "log").mockImplementation(() => {}); });
afterEach(() => vi.restoreAllMocks());
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

describe("the arena's floor", () => {
  it("holds one voice at a time, in the order they asked, even when all ask at once", async () => {
    const floor = createArenaFloor(), seen: string[] = [];
    let talking = 0, most = 0;
    const turn = (name: string) => async () => { talking += 1; most = Math.max(most, talking); seen.push(`${name}:${floor.holder()}`); await pause(5); talking -= 1; };
    await Promise.all([floor.take("L", turn("first")), floor.take("R", turn("second")), floor.take("her", turn("question"))]);
    expect(most).toBe(1);
    expect(seen).toEqual(["first:L", "second:R", "question:her"]);
    expect(floor.holder()).toBe("quiet");
  });

  it("gives the floor back when a turn fails, so the show never locks up", async () => {
    const floor = createArenaFloor();
    await expect(floor.take("L", async () => { throw new Error("no voice"); })).rejects.toThrow("no voice");
    expect(floor.holder()).toBe("quiet");
    expect(await floor.take("R", async () => "spoke")).toBe("spoke");
  });

  it("says who holds it each time it changes hands, so the other one listens", async () => {
    const floor = createArenaFloor(), holders: string[] = [];
    floor.onChange((holder) => holders.push(holder));
    await floor.take("L", async () => {}); await floor.take("her", async () => {});
    expect(holders).toEqual(["L", "quiet", "her", "quiet"]);
  });
});
