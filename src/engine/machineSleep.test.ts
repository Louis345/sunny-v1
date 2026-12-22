import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSleepWatch } from "./machineSleep";

// Lab invariant (kiosk, 2026-12-17 and 2026-12-21): the laptop lid closed during a board build. Two games died, and their
// one automatic rebuild was spent while the machine was still asleep (it wakes for a few seconds at a time), so they
// stayed dead for days. Why a human caught it: he saw the board skip two games. Why the logs did not: they said "socket
// timeout", never that the computer had slept. Why the lab missed it: no test ever stopped the clock.
describe("the machine-sleep watch", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-21T13:00:00Z")); });
  afterEach(() => vi.useRealTimers());
  const quiet = { log: vi.fn(), error: vi.fn() };
  const run = (ms: number) => vi.advanceTimersByTimeAsync(ms);
  /** Closed lid: the wall clock moves on and no timer fires. */
  const sleep = (ms: number) => vi.setSystemTime(Date.now() + ms);

  it("knows the machine slept, for how long, and reports it once it has stayed awake", async () => {
    const watch = createSleepWatch({ logger: quiet }), woke = vi.fn(async () => {});
    watch.onWake(woke); watch.start();
    const before = Date.now();
    await run(60_000);
    expect(watch.sleptSince(before)).toBe(false);
    sleep(40 * 60_000); await run(5_000);
    expect(watch.sleptSince(before)).toBe(true);
    expect(woke).not.toHaveBeenCalled();
    await run(90_000);
    expect(woke).toHaveBeenCalledTimes(1);
    expect(woke.mock.calls[0]).toEqual([expect.objectContaining({ minutes: 40 })]);
    expect(quiet.log.mock.calls.flat().join("\n")).toMatch(/\[kiosk\] \[slept\][^\n]*minutes=40/);
    expect(watch.sleptSince(Date.now())).toBe(false);
  });

  it("does not treat a few seconds awake with the lid closed as awake", async () => {
    const watch = createSleepWatch({ logger: quiet }), woke = vi.fn(async () => {}), ready = vi.fn();
    watch.onWake(woke); watch.start(); await run(5_000);
    sleep(15 * 60_000); await run(5_000);
    void watch.untilAwake().then(ready);
    for (let nap = 0; nap < 3; nap += 1) { sleep(15 * 60_000); await run(5_000); }
    expect(woke).not.toHaveBeenCalled(); expect(ready).not.toHaveBeenCalled();
    await run(90_000);
    expect(ready).toHaveBeenCalledTimes(1);
    expect(woke).toHaveBeenCalledTimes(1);
  });

  it("answers at once when it has not slept, logs a failed recovery, and starts one timer only", async () => {
    const watch = createSleepWatch({ logger: quiet });
    watch.start(); watch.start();
    expect(vi.getTimerCount()).toBe(1);
    await expect(watch.untilAwake()).resolves.toBeUndefined();
    watch.onWake(async () => { throw new Error("boom"); });
    await run(5_000); sleep(600_000); await run(95_000);
    expect(quiet.error.mock.calls.flat().join("\n")).toMatch(/\[wake-recovery\] \[failed\][^\n]*boom/);
  });
});
