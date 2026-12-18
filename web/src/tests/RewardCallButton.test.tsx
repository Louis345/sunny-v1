import fs from "node:fs";
import path from "node:path";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CALL_BUTTON_SETTLE_MS, RewardCallButton } from "../components/RewardCallButton";

// SES-1209-04 (owner-caught, live kiosk session 2026-12-09): a board finished, the growth-flower screen appeared and
// its Call button rendered in the same frame. Under a second later the call opened, most likely from a tap carried
// over from the game that had just closed, so the child never saw her flower. Why the human caught it: the flower
// vanished before she could look at it. Why the logs missed it: the client does not log taps, only the server's
// ticket-opened line, which reads like a normal call. Why the lab missed it: no test tapped the button as it appeared.
// The button now settles first: it is not on screen (so it cannot be hit) until the screen has had its moment.

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("cannot be tapped in the first moment after it appears; after the settle it calls", () => {
  const onCall = vi.fn();
  render(<RewardCallButton companionName="Elli" onCall={onCall} />);
  // A carry-over tap lands right as the screen appears, and again at 300 ms: nothing to hit, no call.
  expect(screen.queryByRole("button", { name: "Call Elli" })).toBeNull();
  act(() => { vi.advanceTimersByTime(300); });
  expect(screen.queryByRole("button", { name: "Call Elli" })).toBeNull();
  act(() => { vi.advanceTimersByTime(CALL_BUTTON_SETTLE_MS - 300 - 1); });
  expect(screen.queryByRole("button", { name: "Call Elli" })).toBeNull();
  expect(onCall).not.toHaveBeenCalled();
  act(() => { vi.advanceTimersByTime(1); });
  fireEvent.click(screen.getByRole("button", { name: "Call Elli" }));
  expect(onCall).toHaveBeenCalledTimes(1);
  expect(console.log).toHaveBeenCalledWith(expect.stringContaining(" 🎮 [reward-call] [button-settled] [shown]"));
});

it("settles for at least a second and a half, so she sees her flower first", () => {
  expect(CALL_BUTTON_SETTLE_MS).toBeGreaterThanOrEqual(1500);
});

it("the board-finished screen uses the settling button, and restarts the settle when that screen appears", () => {
  const app = fs.readFileSync(path.join(process.cwd(), "src/App.tsx"), "utf8");
  expect(app).toContain("<RewardCallButton");
  expect(app).toContain('key={props.callOnly ? "next-board" : "board"}');
  expect(app).not.toMatch(/onClick=\{\(\) => props\.onOpenVideoCall\(earnedTicket\)\}/);
});
