/**
 * Is the model provider reachable from this machine? (2026-12-02: Saori's network dropped and a repair fired into it.)
 * A plain TCP connect to the provider's port: no request, nothing paid. Waits up to an hour, checking every 30 seconds.
 */
import net from "node:net";

const HOST = "api.anthropic.com";

export function providerReachable(timeoutMs = 5_000): Promise<boolean> {
  return new Promise(resolve => {
    const socket = net.connect({ host: HOST, port: 443 });
    const done = (ok: boolean) => { socket.destroy(); resolve(ok); };
    socket.setTimeout(timeoutMs, () => done(false));
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
  });
}

export async function waitForProviderNetwork(
  options: { checks?: number; everyMs?: number; reachable?: () => Promise<boolean>; sleep?: (ms: number) => Promise<void> } = {},
): Promise<boolean> {
  if (process.env.VITEST && !options.reachable) return true;
  const { checks = 120, everyMs = 30_000, reachable = providerReachable, sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)) } = options;
  for (let check = 1; check <= checks; check += 1) {
    if (await reachable()) {
      if (check > 1) console.log(` 🎮 [network] [back] host=${HOST} after_checks=${check}`);
      return true;
    }
    if (check === 1) console.warn(` 🎮 [network] [down] host=${HOST} waiting up to ${Math.round(checks * everyMs / 60_000)} min`);
    if (check < checks) await sleep(everyMs);
  }
  console.warn(` 🎮 [network] [still-down] host=${HOST} checks=${checks}`);
  return false;
}
