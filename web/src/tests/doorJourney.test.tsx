import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SubjectDoor } from "../../../src/shared/subjectDoor";
import type { ChildExperiencePacket } from "../../../src/profiles/childExperiencePacket";
import { linearBaselineBoard, questLockedBoard } from "../storybook/adventureBoardFixtures";

// Door to board (human-caught on the kiosk, 2026-12-19): "the animation and sound cut off very quickly".
// Why the human caught it: a white panel covered the trip before she crossed the doorway, then stood still while the
// board was fetched, and the board was simply there. Why logs did not: every step logged on time; nothing records what is
// on screen between [flight] and [board] [shown]. Why the lab missed it: its tests pinned the white panel as correct.
// Invariants here: the board is fetched when the door is accepted, the trip never finishes before the board is known
// and never freezes while it waits, a failed fetch never shows the previous subject's board, and the board arrives.
const sound = vi.hoisted(() => ({ calls: [] as string[] }));
vi.mock("../utils/doorJourneySound", () => ({
  preloadDoorJourneySounds: () => Promise.resolve(),
  createDoorJourneySound: () => ({
    tap: () => sound.calls.push("tap"), open: () => sound.calls.push("open"), fly: () => sound.calls.push("fly"),
    land: (kind: string) => sound.calls.push(`land:${kind}`), stopPop: (index: number) => sound.calls.push(`pop:${index}`), cancel: () => sound.calls.push("cancel"), close: () => sound.calls.push("close"),
  }),
}));

import { SubjectDoorsGate, SUBJECT_DOOR_OPENED_EVENT } from "../components/SubjectDoors/SubjectDoorsGate";
import { CALM_LAND_S, GLIDE_START_S, HOLD_S, LAND_S, TRIP_LIMIT_MS, TripClock, glide } from "../components/SubjectDoors/doorTrip";
import { BoardArrivalContext, ENTRANCE_MS, NEXT_BEAT_MS, entrancePlan } from "../components/boardArrival";
import { AdventureBoard } from "../components/AdventureBoard";

const ready = (domain: SubjectDoor["domain"], current = false): SubjectDoor => ({ domain, ready: true, building: false, testDate: null, current });
const doors = [ready("spelling", true), ready("math")];
const packetFor = (domain: SubjectDoor["domain"], board: unknown = linearBaselineBoard) =>
  ({ subjects: doors.map((door) => ({ ...door, current: door.domain === domain })), activeSessionPlan: { domain, adventureBoard: board } }) as unknown as ChildExperiencePacket;

type GateProps = Parameters<typeof SubjectDoorsGate>[0];
const gateView = (props: Partial<GateProps>) => (
  <SubjectDoorsGate childId="kid-a" subjects={doors} inGame={false} completedStops={0} companion={null}
    loadPacket={async () => null} sendEvent={() => {}} {...props}>{props.children ?? <div>her map</div>}</SubjectDoorsGate>
);
/** Small steps, so React draws between them as it does on the kiosk. */
const tick = async (ms: number) => { for (let left = ms; left >= 0; left -= 50) await act(async () => { await vi.advanceTimersByTimeAsync(Math.min(50, left)); }); };
const LAND_MS = LAND_S * 1000;
/** A frame or two of slack: the clock counts whole frames. */
const SLACK = 60;

describe("the trip clock", () => {
  const run = (clock: TripClock, seconds: number, isReady: boolean) => { for (let k = 0; k < seconds * 60; k++) clock.advance(1 / 60, isReady); return clock.t; };

  it("lands on time when the board is known", () => { expect(run(new TripClock(), LAND_S, true)).toBeCloseTo(LAND_S, 1); });

  it("never lands while the board is late, then goes on", () => {
    const clock = new TripClock();
    expect(run(clock, 14, false)).toBeLessThanOrEqual(HOLD_S + 0.05);
    expect(clock.done).toBe(false);
    run(clock, 1.6, true);
    expect(clock.done).toBe(true);
  });

  it("the camera never stops or turns back between the door and the board", () => {
    const steps = Array.from({ length: 40 }, (_, k) => glide(GLIDE_START_S + (LAND_S - GLIDE_START_S) * (k / 40)));
    const speeds = steps.slice(1).map((at, k) => at - steps[k]);
    expect(Math.min(...speeds)).toBeGreaterThan(0);
    // One hump: it speeds up, then slows down; the old trip had two, with a dead stop at the door.
    const turns = speeds.slice(1).filter((speed, k) => k > 0 && (speed - speeds[k]) * (speeds[k] - speeds[k - 1]) < 0).length;
    expect(turns).toBeLessThanOrEqual(1);
    expect(speeds.at(-1)!).toBeGreaterThan(0.6 * Math.max(...speeds)); // still moving as she crosses: the picture never stands still
  });
});

describe("from the tap to her board", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    vi.useFakeTimers(); sound.calls = [];
    fetchMock.mockReset(); fetchMock.mockImplementation(async () => ({ ok: true, status: 200, json: async () => ({ ok: true, domain: "math", switched: true }) }));
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(console, "log").mockImplementation(() => {}); vi.spyOn(console, "warn").mockImplementation(() => {}); vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  const mathDoor = () => screen.getByRole("button", { name: "math door" });
  const tapMath = async () => { fireEvent.pointerDown(mathDoor()); fireEvent.click(mathDoor()); await tick(0); };

  it("the door answers her finger before the server does, and settles back if it stays shut", async () => {
    fetchMock.mockImplementation(() => new Promise((resolve) => setTimeout(() => resolve({ ok: false, status: 409, json: async () => ({ ok: false, reason: "board_building" }) }), 400)));
    render(gateView({}));
    await tapMath();
    expect(mathDoor().className).toContain("sd-press");
    expect(sound.calls).toEqual(["tap"]);
    await tick(450);
    expect(mathDoor().className).not.toContain("sd-press");
    expect(sound.calls).toEqual(["tap", "cancel"]);
  });

  it("fetches the board when the door is accepted, and puts it on screen only at the end of the trip", async () => {
    const apply = vi.fn();
    const loadPacket = vi.fn(async () => ({ packet: packetFor("math"), apply }));
    render(gateView({ loadPacket }));
    await tapMath();
    expect(loadPacket).toHaveBeenCalledTimes(1);
    await tick(LAND_MS - 200);
    expect(apply).not.toHaveBeenCalled();
    expect(screen.queryByText("her map")).toBeNull();
    await tick(200 + SLACK);
    expect(apply).toHaveBeenCalledTimes(1);
    expect(screen.getByText("her map")).toBeTruthy();
    expect(loadPacket).toHaveBeenCalledTimes(1);
    expect(sound.calls).toEqual(["tap", "open", "fly", "land:board"]);
  });

  it("shows her real board picture through the door, and no white panel anywhere", async () => {
    vi.stubGlobal("Image", class { src = ""; decode() { return Promise.resolve(); } });
    const picture = { ...linearBaselineBoard, theme: { ...linearBaselineBoard.theme, background: { type: "image", value: "/pictures/hills.jpeg" } } };
    render(gateView({ loadPacket: async () => ({ packet: packetFor("math", picture), apply: () => {} }) }));
    await tapMath();
    await tick(600);
    expect(screen.getByTestId("door-portal").querySelector<HTMLElement>(".adventure-board")!.style.backgroundImage).toContain("/pictures/hills.jpeg");
    expect(document.querySelector(".sd-flash")).toBeNull();
    expect(screen.queryByTestId("board-reveal")).toBeNull();
  });

  it("a picture that cannot load never holds her up", async () => {
    vi.stubGlobal("Image", class { src = ""; decode() { return new Promise(() => {}); } });
    const picture = { ...linearBaselineBoard, theme: { ...linearBaselineBoard.theme, background: { type: "image", value: "/pictures/hangs.jpeg" } } };
    render(gateView({ loadPacket: async () => ({ packet: packetFor("math", picture), apply: () => {} }) }));
    await tapMath();
    await tick(LAND_MS + SLACK);
    expect(screen.getByText("her map")).toBeTruthy();
  });

  it("a late board: she waits in the doorway and lands soon after it comes", async () => {
    const loadPacket = () => new Promise<{ packet: ChildExperiencePacket; apply: () => void }>((resolve) => setTimeout(() => resolve({ packet: packetFor("math"), apply: () => {} }), 6000));
    render(gateView({ loadPacket }));
    await tapMath();
    await tick(5900);
    expect(screen.queryByText("her map")).toBeNull();
    await tick(1800);
    expect(screen.getByText("her map")).toBeTruthy();
  });

  it.each([
    ["the fetch failed", async () => null],
    ["the packet is still the other subject's", async () => ({ packet: packetFor("spelling"), apply: () => { throw new Error("must not be applied"); } })],
  ])("never shows the previous subject's board: %s", async (_why, loadPacket) => {
    render(gateView({ loadPacket }));
    await tapMath();
    await tick(LAND_MS + 1500);
    expect(screen.queryByText("her map")).toBeNull();
    expect(sound.calls.at(-1)).toBe("cancel");
    const before = fetchMock.mock.calls.length;
    await tapMath();
    expect(fetchMock.mock.calls.length).toBe(before + 1);
  });

  it("a waiting screen gets the same trip and a calm arrival", async () => {
    const seen: unknown[] = [];
    function Probe() { return <BoardArrivalContext.Consumer>{(arrival) => { seen.push(arrival); return <div>her map</div>; }}</BoardArrivalContext.Consumer>; }
    render(gateView({ loadPacket: async () => ({ packet: packetFor("math"), apply: () => {} }), arrivalKind: () => "waiting", children: <Probe /> }));
    await tapMath();
    await tick(LAND_MS + SLACK);
    expect(sound.calls.at(-1)).toBe("land:waiting");
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((arrival) => arrival === null)).toBe(true);
  });

  it("tells the board it was reached through a door, once", async () => {
    const seen: Array<object | null> = [];
    function Probe() { return <BoardArrivalContext.Consumer>{(arrival) => { seen.push(arrival); return <div>her map</div>; }}</BoardArrivalContext.Consumer>; }
    render(gateView({ loadPacket: async () => ({ packet: packetFor("math"), apply: () => {} }), children: <Probe /> }));
    await tapMath();
    await tick(LAND_MS + SLACK);
    expect(seen[0]).toBeTruthy();
    await tick(ENTRANCE_MS + 1500);
    expect(seen.at(-1)).toBeNull();
  });

  it("the trip clears the hallway's overlays and says so to App", async () => {
    const onTrip = vi.fn();
    const planned = doors.map((door) => ({ ...door, testPlan: { testDate: "2030-04-09", repsToPass: 10, reps: 3 } }));
    render(gateView({ subjects: planned, onTrip, loadPacket: async () => ({ packet: packetFor("math"), apply: () => {} }) }));
    await tapMath();
    expect(onTrip).toHaveBeenLastCalledWith(true);
    expect(screen.getByTestId("test-bar").getAttribute("data-away")).toBe("true");
    await tick(LAND_MS + SLACK);
    expect(onTrip).toHaveBeenLastCalledWith(false);
  });

  const voice = (domain: string) => act(() => { window.dispatchEvent(new CustomEvent(SUBJECT_DOOR_OPENED_EVENT, { detail: { domain } })); });
  const later = (ms: number, domain: SubjectDoor["domain"] = "math") => () => new Promise<{ packet: ChildExperiencePacket; apply: () => void }>((resolve) => setTimeout(() => resolve({ packet: packetFor(domain), apply: () => {} }), ms));

  it("a door chosen by voice from a board: her board stays, out of reach, until the next one fades over it", async () => {
    const seen: unknown[] = [];
    function Probe() { return <BoardArrivalContext.Consumer>{(arrival) => { seen.push(arrival); return <div>her map</div>; }}</BoardArrivalContext.Consumer>; }
    render(gateView({ subjects: [ready("spelling", true), ready("math")], loadPacket: later(300), children: <Probe /> }));
    await tapMath(); await tick(LAND_MS + 2500);
    const reachable = () => !screen.getByText("her map").closest("[inert]") && !screen.getByLabelText("back to my doors").closest("[inert]");
    expect(reachable()).toBe(true);
    sound.calls = []; seen.length = 0;
    voice("math");
    for (let ms = 0; ms < 1000; ms += 50) { await tick(0); expect(screen.getByText("her map")).toBeTruthy(); if (ms === 100) expect(reachable()).toBe(false); await act(async () => { await vi.advanceTimersByTimeAsync(50); }); }
    expect(reachable()).toBe(true);
    expect(sound.calls.filter((call) => !call.startsWith("pop"))).toEqual(["open", "land:board"]);
    expect(seen.some(Boolean)).toBe(true);
  });

  it("a voice door from a board that cannot be read goes to her doors, never back to the old board", async () => {
    const loadPacket = vi.fn(later(0)); render(gateView({ loadPacket }));
    await tapMath(); await tick(LAND_MS + 2500);
    loadPacket.mockImplementation((async () => null) as never);
    voice("spelling"); await tick(2000);
    expect(screen.queryByText("her map")).toBeNull();
    expect(mathDoor()).toBeTruthy();
  });

  it("a voice door that is not drawn in the hallway still reaches her board, and later taps work", async () => {
    render(gateView({ loadPacket: later(100, "reading" as never) }));
    voice("reading"); await tick(1500);
    expect(screen.getByText("her map")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("back to my doors")); await tick(1500);
    const before = fetchMock.mock.calls.length;
    await tapMath();
    expect(fetchMock.mock.calls.length).toBe(before + 1);
  });

  it("no trip stays open: a board that never answers turns her back, says so to the server, and her door works", async () => {
    const sendEvent = vi.fn(); render(gateView({ loadPacket: () => new Promise(() => {}), sendEvent }));
    await tapMath(); await tick(TRIP_LIMIT_MS + 100);
    expect(sendEvent).toHaveBeenCalledWith({ action: "turned_back", domain: "math", via: "tap", reason: "timed_out" });
    const before = fetchMock.mock.calls.length;
    await tapMath();
    expect(fetchMock.mock.calls.length).toBe(before + 1);
  });

  it("a failed board leaves nothing over her doors; the door shuts softly, and only then the bar returns", async () => {
    const planned = doors.map((door) => ({ ...door, testPlan: { testDate: "2030-04-09", repsToPass: 10, reps: 3 } }));
    render(gateView({ subjects: planned, loadPacket: () => new Promise((resolve) => setTimeout(() => resolve(null), 1500)) }));
    await tapMath(); await tick(1600);
    expect(screen.getByTestId("door-portal").style.zIndex).toBe("");
    expect(screen.getByTestId("test-bar").getAttribute("data-away")).toBe("true");
    await tick(1500);
    expect(screen.getByTestId("test-bar").getAttribute("data-away")).toBe("false");
    expect(sound.calls.slice(-2)).toEqual(["cancel", "close"]);
  });

  it("going home: the door shuts softly, and the bar waits for the view to settle", async () => {
    const planned = doors.map((door) => ({ ...door, testPlan: { testDate: "2030-04-09", repsToPass: 10, reps: 3 } }));
    render(gateView({ subjects: planned, loadPacket: later(0) }));
    await tapMath(); await tick(LAND_MS + 2500);
    fireEvent.click(screen.getByLabelText("back to my doors"));
    expect(screen.getByTestId("test-bar").getAttribute("data-away")).toBe("true");
    await tick(1500);
    expect(screen.getByTestId("test-bar").getAttribute("data-away")).toBe("false");
    expect(sound.calls.at(-1)).toBe("close");
  });

  it("her tutor door turns off while she walks home to one subject: her board is back in reach", async () => {
    const one = { subjects: [ready("math", true)], loadPacket: later(0) };
    const { rerender } = render(gateView({ ...one, tutorDoor: true }));
    await tapMath(); await tick(LAND_MS + 2500);
    fireEvent.click(screen.getByLabelText("back to my doors")); await tick(0);
    rerender(gateView({ ...one, tutorDoor: false })); await tick(50);
    expect(screen.getByText("her map").closest("[inert]")).toBeNull();
    expect(screen.queryByTestId("door-portal")).toBeNull();
  });

  it("the hallway goes while her board is still loading: she still lands on it", async () => {
    const one = { subjects: [ready("math", true)], loadPacket: later(1000) };
    const { rerender } = render(gateView({ ...one, tutorDoor: true }));
    await tapMath(); await tick(200);
    rerender(gateView({ ...one, tutorDoor: false })); await tick(1500);
    expect(screen.getByText("her map").closest("[inert]")).toBeNull();
    expect(screen.queryByTestId("door-portal")).toBeNull();
  });

  it("a tap answered after the doors are gone makes no sound and takes no claim", async () => {
    let answer: (value: unknown) => void = () => {};
    fetchMock.mockImplementation(() => new Promise((resolve) => { answer = resolve as typeof answer; }));
    const doorClaim = { current: null }, loadPacket = vi.fn(later(0));
    const { unmount } = render(gateView({ doorClaim, loadPacket }));
    await tapMath(); unmount(); sound.calls = [];
    answer({ ok: true, json: async () => ({ ok: true }) }); await tick(100);
    expect(sound.calls).toEqual([]);
    expect(doorClaim.current).toBeNull();
    expect(loadPacket).not.toHaveBeenCalled();
  });

  it("a waiting screen comes while the doorway is still on screen, never after an empty sky", async () => {
    render(gateView({ loadPacket: later(0), arrivalKind: () => "waiting" }));
    await tapMath(); await tick(CALM_LAND_S * 1000 + SLACK);
    expect(CALM_LAND_S).toBeLessThan(LAND_S - 0.3);
    expect(screen.getByText("her map")).toBeTruthy();
    expect(mathDoor()).toBeTruthy(); // the hallway fades off it
    await tick(700);
    expect(screen.queryByRole("button", { name: "math door" })).toBeNull();
  });

  it("a finger that lifts before the click is one latch, not two", async () => {
    render(gateView({}));
    fireEvent.pointerDown(mathDoor()); fireEvent.pointerLeave(mathDoor()); fireEvent.click(mathDoor()); await tick(0);
    expect(sound.calls.filter((call) => call === "tap")).toHaveLength(1);
  });

  it("a refused tap does not silence a voice trip already under way", async () => {
    fetchMock.mockImplementation(() => new Promise((resolve) => setTimeout(() => resolve({ ok: false, status: 409, json: async () => ({ ok: false, reason: "board_building" }) }), 400)));
    render(gateView({ loadPacket: later(0, "spelling") }));
    await tapMath(); voice("spelling"); await tick(600);
    expect(sound.calls).not.toContain("cancel");
  });

  it("the tutor door was tapped first: a subject door answers with a shake and stays shut; so does a voice door", async () => {
    const sendEvent = vi.fn(), doorClaim = { current: "tutor" as const };
    render(gateView({ doorClaim, sendEvent }));
    await tapMath();
    expect(fetchMock.mock.calls.filter((call) => String(call[0]).endsWith("/subject"))).toHaveLength(0);
    expect(mathDoor().querySelector(".sd-wobble")).toBeTruthy();
    expect(sendEvent).toHaveBeenCalledWith({ action: "refused", domain: "math", via: "tap", reason: "tutor_door_open" });
    voice("math"); await tick(LAND_MS + SLACK);
    expect(screen.queryByText("her map")).toBeNull();
    expect(sound.calls).not.toContain("open");
  });

  it("her subject door holds the claim for the whole trip and gives it back", async () => {
    const doorClaim = { current: null }; render(gateView({ doorClaim, loadPacket: later(0) }));
    await tapMath(); expect(doorClaim.current).toBe("subject");
    await tick(LAND_MS + SLACK); expect(doorClaim.current).toBeNull();
  });

  it("reduced motion: a short crossfade, no flight", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduce"), addEventListener() {}, removeEventListener() {} }));
    render(gateView({ loadPacket: async () => ({ packet: packetFor("math"), apply: () => {} }) }));
    await tapMath();
    await tick(700);
    expect(screen.getByText("her map")).toBeTruthy();
    expect(sound.calls).toEqual(["tap", "open", "land:board"]);
  });
});

describe("her board arrives", () => {
  beforeEach(() => { vi.useFakeTimers(); window.localStorage.clear(); vi.spyOn(console, "log").mockImplementation(() => {}); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  const arriving = (board: typeof linearBaselineBoard, props: Partial<Parameters<typeof AdventureBoard>[0]> = {}) => {
    const arrival = { onStop: vi.fn(), onDone: vi.fn() };
    const view = render(<BoardArrivalContext.Provider value={arrival}><AdventureBoard board={board} {...props} /></BoardArrivalContext.Provider>);
    return { arrival, section: () => view.container.querySelector(".adventure-board")! };
  };

  it("the path is one line from the start stop: no stop pops before the path reaches it, her next stop included", () => {
    const ids = linearBaselineBoard.nodes.filter((node) => node.state !== "hidden").map((node) => node.id), plan = entrancePlan(linearBaselineBoard, ids);
    const times = [...plan.values()];
    expect(Math.min(...times)).toBe(0);
    expect(new Set(times).size).toBe(times.length);
    for (const { from, to } of linearBaselineBoard.edges) if (plan.has(from) && plan.has(to)) expect(plan.get(to)!).toBeGreaterThan(plan.get(from)!);
    expect(Math.max(...times)).toBeLessThan(NEXT_BEAT_MS);
    expect(NEXT_BEAT_MS).toBeLessThan(ENTRANCE_MS);
  });

  it("the path to a stop is drawn while its time comes, starting where the last stop stood", () => {
    const { section } = arriving(linearBaselineBoard);
    const line = section().querySelector<SVGElement>(".adventure-board__path-reveal")!, [edge] = linearBaselineBoard.edges;
    const plan = entrancePlan(linearBaselineBoard, linearBaselineBoard.nodes.map((node) => node.id));
    expect(line.style.getPropertyValue("--draw-at")).toBe(`${plan.get(edge.from)}ms`);
    expect(line.style.getPropertyValue("--draw-for")).toBe(`${plan.get(edge.to)! - plan.get(edge.from)!}ms`);
  });

  it("pops every stop, then her next one once more, then ends", async () => {
    const { arrival, section } = arriving(linearBaselineBoard);
    expect(section().className).toContain("adventure-board--arriving");
    await tick(ENTRANCE_MS + 20);
    expect(arrival.onStop.mock.calls.map(([index]) => index)).toEqual(linearBaselineBoard.nodes.filter((node) => node.state !== "hidden").map((_, index) => index).concat(linearBaselineBoard.nodes.filter((node) => node.state !== "hidden").length));
    expect(arrival.onDone).toHaveBeenCalledTimes(1);
    expect(section().className).not.toContain("adventure-board--arriving");
  });

  it("a tap during the arrival finishes it at once and still opens the stop", async () => {
    const onNodeClick = vi.fn();
    const { arrival, section } = arriving(linearBaselineBoard, { onNodeClick });
    await tick(100);
    const stop = section().querySelector<HTMLElement>(".adventure-board__node--next")!;
    fireEvent.pointerDown(stop); fireEvent.click(stop);
    expect(section().className).not.toContain("adventure-board--arriving");
    expect(arrival.onDone).toHaveBeenCalledTimes(1);
    expect(onNodeClick).toHaveBeenCalledTimes(1);
  });

  it("a board drawn without a door does not play it", () => {
    const { container } = render(<AdventureBoard board={linearBaselineBoard} />);
    expect(container.querySelector(".adventure-board--arriving")).toBeNull();
  });

  it("a newly open Quest waits until the arrival has ended", async () => {
    const onUnlockCeremony = vi.fn();
    const open = { ...questLockedBoard, nodes: questLockedBoard.nodes.map((node) => (node.kind === "quest" ? { ...node, state: "available" as const, lock: undefined } : node)) };
    arriving(open, { onUnlockCeremony });
    await tick(ENTRANCE_MS - 100);
    expect(onUnlockCeremony).not.toHaveBeenCalled();
    await tick(200);
    expect(onUnlockCeremony).toHaveBeenCalledWith(expect.objectContaining({ kind: "quest" }));
  });
});
