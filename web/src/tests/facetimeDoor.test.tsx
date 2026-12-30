import fs from "node:fs";
import path from "node:path";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SubjectDoorsGate, type SubjectDoorEvent } from "../components/SubjectDoors/SubjectDoorsGate";
import type { ChildExperiencePacket } from "../../../src/profiles/childExperiencePacket";
import type { SubjectDoor } from "../../../src/shared/subjectDoor";

// Owner, 2026-12-22: FaceTime was reachable only from a board she had just finished, so with no homework there was no
// FaceTime, no games she owned and no closet. It is a door of its own now, always there, with a coin entry fee: the
// fee buys call time, so she never pays to walk into an empty call.
const door = (domain: SubjectDoor["domain"], over: Partial<SubjectDoor> = {}): SubjectDoor =>
  ({ domain, ready: true, building: false, testDate: null, current: false, goal: null, repsToday: 0, testPlan: null, ...over });
const assign = vi.fn();
let sent: SubjectDoorEvent[] = [], coins = 100, purchase: () => Promise<unknown> = async () => ({}), buys: Array<Record<string, unknown>> = [];
const reply = (body: unknown, ok = true) => ({ ok, status: ok ? 200 : 500, json: async () => body });
beforeEach(() => {
  sent = []; coins = 100; buys = []; assign.mockReset();
  purchase = async () => reply({ ok: true, balance: coins - 30, price: 30, duplicate: false });
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { body?: string }) => {
    if (url === "/api/rewards/purchase") { buys.push(JSON.parse(init?.body ?? "{}")); return purchase(); }
    if (url.startsWith("/api/rewards/call/")) return reply({ minutesLeft: 2, secondsLeft: 120, coins, price: 30, minutes: 5, warnAtSecondsLeft: 60 });
    return reply({ available: false, offerId: null, reason: "no_bar" });
  }));
  vi.stubGlobal("location", { ...window.location, search: "?child=tester&sunnyKioskToken=abc", assign });
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const hallway = (subjects: SubjectDoor[]) => render(
  <SubjectDoorsGate childId="tester" subjects={subjects} inGame={false} completedStops={0} companion={{ name: "Yukari", vrmUrl: "/x.vrm", companionId: "yukari", childId: "tester" }}
    loadPacket={async () => ({ packet: {} as ChildExperiencePacket, apply: () => {} })} sendEvent={(event) => { sent.push(event); }}><div>her map</div></SubjectDoorsGate>);
const facetime = () => screen.getByRole("button", { name: "facetime door" });
const pay = async () => { const go = await screen.findByRole("button", { name: /^Pay 30 coins/ }); await waitFor(() => expect((go as HTMLButtonElement).disabled).toBe(false)); return go; };

describe("the FaceTime door", () => {
  it("stands open in her hallway even when every homework door is locked", () => {
    hallway([door("spelling", { ready: false, done: "assignment_complete" }), door("math", { ready: false, done: "assignment_complete" })]);
    expect(facetime().getAttribute("data-state")).toBe("ready");
  });

  it("is there for a child with one subject too", () => {
    hallway([door("spelling")]);
    expect(facetime()).toBeTruthy();
  });

  it("shows the price first, and looking costs nothing", async () => {
    hallway([door("spelling"), door("math")]);
    fireEvent.click(facetime());
    await pay();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByTestId("facetime-card")).toBeNull();
    expect(buys).toHaveLength(0);
    expect(assign).not.toHaveBeenCalled();
  });

  it("a double tap pays once, then her own companion's call opens with the way back kept", async () => {
    hallway([door("spelling"), door("math")]);
    fireEvent.click(facetime());
    const go = await pay();
    fireEvent.click(go); fireEvent.click(go);
    await waitFor(() => expect(assign).toHaveBeenCalledTimes(1), { timeout: 6000 });
    expect(buys).toHaveLength(1);
    expect(buys[0]).toMatchObject({ childId: "tester", offer: { kind: "call_minutes", minutes: 5 } });
    const query = new URL(String(assign.mock.calls[0][0]), "http://x").searchParams;
    expect(String(assign.mock.calls[0][0])).toMatch(/^\/companions\?/);
    expect(Object.fromEntries(query)).toMatchObject({ child: "tester", companion: "yukari", callSource: "game_reward", sunnyKioskToken: "abc" });
  }, 10_000);

  it("a payment that fails can be tried again on the same receipt, so it is never paid twice", async () => {
    purchase = async () => { throw new Error("offline"); };
    hallway([door("spelling"), door("math")]);
    fireEvent.click(facetime());
    fireEvent.click(await pay());
    await waitFor(() => expect(screen.getByTestId("facetime-card").getAttribute("data-state")).toBe("failed"));
    expect(assign).not.toHaveBeenCalled();
    purchase = async () => reply({ ok: true, balance: 70, price: 30, duplicate: true });
    fireEvent.click(await pay());
    await waitFor(() => expect(assign).toHaveBeenCalledTimes(1), { timeout: 6000 });
    expect(buys).toHaveLength(2);
    expect(buys[0].receiptId).toBe(buys[1].receiptId);
  }, 10_000);

  it("with too few coins it shows how many she has, takes none, and her companion is told", async () => {
    coins = 12;
    hallway([door("spelling"), door("math")]);
    fireEvent.click(facetime());
    await waitFor(() => expect(screen.getByTestId("facetime-card").getAttribute("data-state")).toBe("short"));
    fireEvent.click(screen.getByRole("button", { name: /not enough/i }));
    expect(buys).toHaveLength(0);
    expect(sent).toContainEqual(expect.objectContaining({ action: "facetime_short", coins: 12, price: 30 }));
  });
});

it("no board offers FaceTime any more: the door is the one way in", () => {
  const app = fs.readFileSync(path.join(__dirname, "../App.tsx"), "utf8");
  expect(app).not.toMatch(/RewardCallButton|CallProgressBadge|onOpenVideoCall|videoCallTicket/);
  const routes = fs.readFileSync(path.join(__dirname, "../../../src/server/routes.ts"), "utf8");
  expect(routes).not.toMatch(/grantVideoCallTicket|reward\/open/);
});
