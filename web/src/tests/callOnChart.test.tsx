import { renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useCallOnChart } from "../utils/callOnChart";

afterEach(() => vi.unstubAllGlobals());
const bodies = (fetchMock: ReturnType<typeof vi.fn>) => fetchMock.mock.calls.map(([url, init]) => [url, JSON.parse(init.body)]);

it("writes who she is calling on her chart when the call opens, and clears it when it closes", () => {
  const fetchMock = vi.fn(async () => ({ ok: true }));
  vi.stubGlobal("fetch", fetchMock);
  const view = renderHook(({ open }) => useCallOnChart(open, "demo-child", "melty"), { initialProps: { open: false } });
  expect(fetchMock).not.toHaveBeenCalled();
  view.rerender({ open: true });
  view.rerender({ open: true });
  view.rerender({ open: false });
  expect(bodies(fetchMock)).toEqual([
    ["/api/companion/call/demo-child", { companionId: "melty", open: true }],
    ["/api/companion/call/demo-child", { companionId: "melty", open: false }],
  ]);
});

it("clears it when she leaves the page in the middle of a call", () => {
  const fetchMock = vi.fn(async () => ({ ok: true }));
  vi.stubGlobal("fetch", fetchMock);
  renderHook(() => useCallOnChart(true, "demo-child", "melty"));
  window.dispatchEvent(new Event("pagehide"));
  expect(bodies(fetchMock).at(-1)).toEqual(["/api/companion/call/demo-child", { companionId: "melty", open: false }]);
});
