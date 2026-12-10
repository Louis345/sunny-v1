import { EventEmitter } from "events";
import { describe, expect, it, vi } from "vitest";
import { startKeepAwake, type KeepAwakeSpawner } from "./keepAwake";

function fakeChild() {
  const child = new EventEmitter() as EventEmitter & { pid: number; unref: () => void };
  child.pid = 4242;
  child.unref = vi.fn();
  return child;
}

function logSpy() {
  return { log: vi.fn(), error: vi.fn() };
}

describe("REL-05 kiosk keep-awake", () => {
  it("row 1: on macOS spawns caffeinate -i -s -w <server pid> exactly once and logs on", () => {
    const child = fakeChild();
    const spawner = vi.fn(() => child) as unknown as KeepAwakeSpawner;
    const logger = logSpy();

    startKeepAwake({ platform: "darwin", pid: 777, spawn: spawner, logger });

    expect(spawner).toHaveBeenCalledTimes(1);
    expect(spawner).toHaveBeenCalledWith("caffeinate", ["-i", "-s", "-w", "777"], expect.objectContaining({ stdio: "ignore" }));
    expect(child.unref).toHaveBeenCalledTimes(1);
    expect(logger.log).toHaveBeenCalledWith(" 🎮 [kiosk] [keep-awake] [on] pid=777");
  });

  it("row 2: a spawner that throws is logged as failed and startup continues", () => {
    const spawner = vi.fn(() => { throw new Error("spawn caffeinate ENOENT"); }) as unknown as KeepAwakeSpawner;
    const logger = logSpy();

    expect(() => startKeepAwake({ platform: "darwin", pid: 777, spawn: spawner, logger })).not.toThrow();
    expect(logger.error).toHaveBeenCalledWith(" 🎮 [kiosk] [keep-awake] [failed] reason=spawn caffeinate ENOENT");
  });

  it("row 2: a later spawn error event (caffeinate missing) is logged as failed, not thrown", () => {
    const child = fakeChild();
    const spawner = vi.fn(() => child) as unknown as KeepAwakeSpawner;
    const logger = logSpy();

    startKeepAwake({ platform: "darwin", pid: 777, spawn: spawner, logger });
    expect(() => child.emit("error", new Error("spawn caffeinate ENOENT"))).not.toThrow();
    expect(logger.error).toHaveBeenCalledWith(" 🎮 [kiosk] [keep-awake] [failed] reason=spawn caffeinate ENOENT");
  });

  it("row 3: not macOS means no spawn and a skipped log", () => {
    const spawner = vi.fn() as unknown as KeepAwakeSpawner;
    const logger = logSpy();

    startKeepAwake({ platform: "linux", pid: 777, spawn: spawner, logger });

    expect(spawner).not.toHaveBeenCalled();
    expect(logger.log).toHaveBeenCalledWith(" 🎮 [kiosk] [keep-awake] [skipped] platform=linux");
  });
});
