/**
 * Did this computer sleep? (2026-12-21: the lid closed during board builds, twice in five days. A closed lid sleeps the
 * Mac whatever caffeinate asks for, and it then wakes for seconds at a time, so a rebuild started at once dies too.)
 * A timer that comes back far too late means the machine slept; it is awake again once the timer has kept time for a
 * minute. Facts and waiting only: what is rebuilt stays the caller's rule.
 */
const TICK_MS = 5_000;
/** Longer than any honest stall of the event loop; a lid closed for less costs a build nothing. */
const SLEPT_MS = 60_000;
/** A closed lid still wakes the Mac for seconds; only this long without another gap counts as awake. */
const STEADY_MS = 60_000;

export type SleepReport = { from: Date; to: Date; minutes: number };

export function createSleepWatch({ logger = console as Pick<Console, "log" | "error"> } = {}) {
  let timer: ReturnType<typeof setInterval> | undefined;
  let lastTick = 0, lastGapEnd = 0;
  let nap: { from: number; to: number; slept: number } | undefined;
  const wakeListeners: Array<(report: SleepReport) => Promise<void>> = [];
  let waiting: Array<() => void> = [];

  const tick = () => {
    const now = Date.now(), gap = now - lastTick - TICK_MS;
    lastTick = now;
    if (gap >= SLEPT_MS) {
      nap = { from: nap?.from ?? now - gap - TICK_MS, to: now, slept: (nap?.slept ?? 0) + gap };
      lastGapEnd = now;
      logger.log(` 🎮 [kiosk] [slept] minutes=${Math.round(gap / 60_000)} until=${new Date(now).toISOString()}`);
      return;
    }
    if (!nap || now - nap.to < STEADY_MS) return;
    const report: SleepReport = { from: new Date(nap.from), to: new Date(nap.to), minutes: Math.round(nap.slept / 60_000) };
    nap = undefined;
    logger.log(` 🎮 [kiosk] [awake-again] slept_minutes=${report.minutes}`);
    for (const resolve of waiting.splice(0)) resolve();
    for (const listener of wakeListeners) void listener(report)
      .catch((error: unknown) => logger.error(` 🎮 [kiosk] [wake-recovery] [failed] reason=${error instanceof Error ? error.message : String(error)}`));
  };

  return {
    start(): void {
      if (timer) return;
      lastTick = Date.now();
      timer = setInterval(tick, TICK_MS);
      timer.unref?.();
    },
    onWake(listener: (report: SleepReport) => Promise<void>): void { wakeListeners.push(listener); },
    /** True when the machine slept at any time since `since` (a build that ran through it was cut off by it). */
    sleptSince(since: number): boolean { return lastGapEnd > since || (timer !== undefined && Date.now() - lastTick - TICK_MS >= SLEPT_MS); },
    /** Resolves at once unless the machine has just slept; then only when it has stayed awake. */
    untilAwake(): Promise<void> {
      if (timer && Date.now() - lastTick - TICK_MS >= SLEPT_MS) tick();
      return nap ? new Promise(resolve => { waiting.push(resolve); }) : Promise.resolve();
    },
  };
}

/** One watch per process; it runs only where start() was called (the kiosk server). */
export const machineSleep = createSleepWatch();
