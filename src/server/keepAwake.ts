import { spawn as nodeSpawn, type SpawnOptions } from "child_process";

// REL-05: the kiosk Mac slept mid board build. While this server runs, macOS holds a power assertion:
// caffeinate -i (no idle sleep) -s (no system sleep on AC) -w <pid> (exits when this server exits).
type KeepAwakeChild = { unref(): void; on(event: "error", listener: (error: Error) => void): unknown };
export type KeepAwakeSpawner = (command: string, args: string[], options: SpawnOptions) => KeepAwakeChild;
type KeepAwakeLogger = { log(line: string): void; error(line: string): void };

export function startKeepAwake({
  platform = process.platform,
  pid = process.pid,
  spawn = nodeSpawn as KeepAwakeSpawner,
  logger = console,
}: { platform?: NodeJS.Platform; pid?: number; spawn?: KeepAwakeSpawner; logger?: KeepAwakeLogger } = {}): void {
  if (platform !== "darwin") {
    logger.log(` 🎮 [kiosk] [keep-awake] [skipped] platform=${platform}`);
    return;
  }
  const failed = (error: unknown) =>
    logger.error(` 🎮 [kiosk] [keep-awake] [failed] reason=${error instanceof Error ? error.message : String(error)}`);
  try {
    const child = spawn("caffeinate", ["-i", "-s", "-w", String(pid)], { stdio: "ignore" });
    // A missing binary arrives as an async error event; log it, never crash the server.
    child.on("error", failed);
    // Never keep the server's event loop alive; -w ends caffeinate when the server exits.
    child.unref();
    logger.log(` 🎮 [kiosk] [keep-awake] [on] pid=${pid}`);
  } catch (error) {
    failed(error);
  }
}
