// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ArenaOptions } from "../components/arena/arena";

/**
 * 2026-12-22: the result was sent only after the closing speeches and the crown, so a child who left during the
 * celebration lost her verdict, and a page that was closed said nothing in the log. The verdict is saved as soon as
 * her stars decide it, once, and leaving is always reported.
 */
const show = vi.hoisted(() => ({ options: null as unknown, finish: (_: unknown) => {} }));
vi.mock("../components/arena/arena", () => ({ runArenaShow: (_host: unknown, options: unknown) => { show.options = options; return new Promise((resolve) => { show.finish = resolve; }); } }));
vi.mock("../components/neon/NeonPickerStage", () => ({ NeonPickerStage: ({ onCall }: { onCall(): void }) => <button onClick={onCall}>battle</button> }));
vi.mock("../hooks/useDeepgramVideoCallStt", () => ({ sttChildName: (id: string) => id, useDeepgramVideoCallStt: () => ({ start: async () => {}, stop: () => {} }) }));
import { FaceOffPage } from "../FaceOffPage";

const sent: Array<{ url: string; body: Record<string, unknown>; keepalive?: boolean }> = [];
const to = (end: string) => sent.filter((row) => row.url.endsWith(end));
const result = { winner: "R" as const, stars: { L: 1, R: 5 }, seconds: 300, rounds: [] };
beforeEach(() => {
  sent.length = 0;
  vi.stubGlobal("location", { ...window.location, search: "?child=tester", assign: vi.fn() });
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") sent.push({ url, body: JSON.parse(String(init.body)), keepalive: init.keepalive });
    const who = (id: string) => ({ id, name: id, body: "/x.vrm" });
    return new Response(JSON.stringify(init?.method === "POST" ? { ok: true, changed: true } : { available: true, offerId: "o", current: who("elli"), challengers: [who("hikari")] }), { status: 200 });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const begin = async () => { render(<FaceOffPage />); (await screen.findByText("battle")).click(); await waitFor(() => expect(show.options).toBeTruthy()); return show.options as ArenaOptions; };

it("saves her verdict before the celebration, once, and in a way that survives the page closing", async () => {
  const options = await begin();
  await act(async () => { options.decided(result); });
  expect(to("/face-off")).toEqual([expect.objectContaining({ keepalive: true, body: expect.objectContaining({ winnerId: "hikari", stars: { current: 1, challenger: 5 } }) })]);
  await act(async () => { show.finish(result); });
  await waitFor(() => expect(window.location.assign).toHaveBeenCalled());
  expect(to("/face-off")).toHaveLength(1);
});

it("a page that is closed says so once, with the round she was in", async () => {
  const options = await begin();
  options.step("picked", { round: "swim-race" });
  window.dispatchEvent(new Event("pagehide")); window.dispatchEvent(new Event("pagehide"));
  expect(to("/step").filter((row) => row.body.step === "left")).toEqual([expect.objectContaining({ body: { step: "left", why: "page_closed", round: "swim-race" } })]);
});
