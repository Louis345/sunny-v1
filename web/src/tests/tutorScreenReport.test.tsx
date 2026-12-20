import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BonusLayer, forgetBonusSessions } from "../bonus/BonusLayer";
import { kioskScreenReport, type TutorScreen } from "../utils/kioskScreenReport";

/**
 * Lab invariant "renders => reports" (child session at the tutor door, December 2026): the companion talked about an old
 * board while the child was inside the tutor door's curtain and check. The human caught it because the companion named
 * things that were not on the child's screen. Logs showed a single screen report (hallway) for the whole visit: the
 * tutor door kept its stage to itself, so nothing looked wrong in any one log line. The AI lab missed it because screen
 * tests listed screens by hand and the tutor door was not on the list. This checker looks at what is rendered instead:
 * any full-screen surface (position fixed, inset 0) or the tutor door means the report cannot be the plain hallway.
 * A check reports only its progress, never its questions or answers.
 */
let finishCurtain: () => void = () => {};
/** She can only tap a curtain that is playing: its module loads first, so a tap sent right after the door went nowhere. */
const tapCurtain = async () => {
  await waitFor(() => expect(fullScreenSurfaces().length).toBeGreaterThan(0));
  await act(async () => { finishCurtain(); });
};
vi.mock("/bonus/curtain/prize-reveal.js", () => ({
  createPrizeReveal: () => ({ play: () => new Promise<void>((resolve) => { finishCurtain = resolve; }), destroy: () => {} }),
}));

const packet = { activeSessionPlan: { adventureBoard: { boardId: "b2", title: "Lantern Trail" } } } as never;
const hallwayInput = { packet, packetLoading: false, sessionReady: true, directDiscovery: false, waiting: null, heldStatusShown: false, launch: null, hallway: true };
const PLAIN_HALLWAY = kioskScreenReport(hallwayInput);
const prize = { id: "game:lab", name: "Lab Prize", previewVideo: "/v.webm", poster: "/p.jpg" };
const items = [
  { id: "lab:1", prompt: "Round 46 to the nearest ten.", transfer: "near" as const },
  { id: "lab:2", prompt: "Round 83 to the nearest ten.", transfer: "near" as const },
];

/** Every rendered surface that covers her whole screen. */
function fullScreenSurfaces(root: HTMLElement = document.body): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>("*")].filter((el) => el.style.position === "fixed" && el.style.inset === "0px");
}
/** Problems with a report for what is rendered right now: a covering surface or the tutor door reported as plain hallway. */
function unreportedSurfaces(report: unknown): string[] {
  const plain = JSON.stringify(report) === JSON.stringify(PLAIN_HALLWAY);
  const problems: string[] = [];
  if (plain && fullScreenSurfaces().length) problems.push(`full-screen surface rendered but reported as ${JSON.stringify(report)}`);
  if (plain && screen.queryByRole("button", { name: "tutor door" })) problems.push("tutor door rendered but reported as plain hallway");
  return problems;
}

function stubBonus(view: Record<string, unknown>, answers: Array<Record<string, unknown>> = []) {
  let current = view;
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url.endsWith("/answer")) {
      const next = answers.shift() ?? { saved: true, finished: false };
      return new Response(JSON.stringify(next), { status: 200 });
    }
    if (/\/(door-opened|start|say|practice|ceremony-shown)$/.test(url)) return new Response("{}", { status: 200 });
    const body = { enabled: true, meter: { filled: 0, total: 3, unlocked: false }, prize, ...current };
    return new Response(JSON.stringify(body), { status: 200 });
  }));
  return { set: (next: Record<string, unknown>) => { current = next; } };
}

function mountLayer(childId: string) {
  const seen: Array<TutorScreen | null> = [];
  render(<BonusLayer childId={childId} inHallway onCompanion={() => {}} onScreen={(s) => seen.push(s)} />);
  const report = () => kioskScreenReport({ ...hallwayInput, tutor: seen.at(-1) ?? null });
  return { seen, report };
}

afterEach(() => { forgetBonusSessions(); vi.unstubAllGlobals(); finishCurtain = () => {}; });

describe("every tutor-door surface that renders reports itself", () => {
  it("door, curtain, check (progress only), score sheet, then the sleeping door", async () => {
    stubBonus({ phase: "check", checkpoint: "day0", skill: "rounding", items, door: { state: "glowing" } },
      [{ saved: true, finished: false }, { saved: true, finished: true, sheet: [{ prompt: items[0].prompt, response: "50", correct: true }, { prompt: items[1].prompt, response: "70", correct: false }] }]);
    const { report } = mountLayer("demo-child-a");
    const tap = await screen.findByRole("button", { name: "tutor door" });
    await waitFor(() => expect(report()).toEqual({ screen: "hallway", tutor: { stage: "door", door: "glowing" } }));
    expect(unreportedSurfaces(report())).toEqual([]);

    await act(async () => { fireEvent.click(tap); });
    await waitFor(() => expect(report()).toEqual({ screen: "tutor", tutor: { stage: "curtain", road: expect.objectContaining({ at: expect.any(String), total: expect.any(Number) }) } }));
    await waitFor(() => expect(fullScreenSurfaces().length).toBeGreaterThan(0));
    expect(unreportedSurfaces(report())).toEqual([]);

    await tapCurtain();
    await screen.findByText(items[0].prompt);
    await waitFor(() => expect(report()).toEqual({ screen: "tutor", tutor: { stage: "check", answered: 0, total: 2 } }));
    fireEvent.click(screen.getByRole("button", { name: "4" }));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Done" })); });
    await screen.findByText(items[1].prompt);
    await waitFor(() => expect(report()).toEqual({ screen: "tutor", tutor: { stage: "check", answered: 1, total: 2 } }));
    expect(JSON.stringify(report())).not.toMatch(/Round|46|83/);
    expect(unreportedSurfaces(report())).toEqual([]);

    fireEvent.click(screen.getByRole("button", { name: "7" }));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Done" })); });
    await screen.findByRole("list", { name: "score sheet" });
    await waitFor(() => expect(report()).toEqual({ screen: "tutor", tutor: { stage: "score_sheet" } }));
    expect(JSON.stringify(report())).not.toMatch(/Round|50|70|correct/);
    expect(unreportedSurfaces(report())).toEqual([]);

    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Next" })); });
    await waitFor(() => expect(report()).toEqual({ screen: "hallway", tutor: { stage: "door", door: "sleeping" } }));
  });

  it("the tutor's waiting star and its lesson report themselves", async () => {
    const bonus = stubBonus({ phase: "building", door: { state: "glowing" } });
    const { report } = mountLayer("demo-child-b");
    { const tap = await screen.findByRole("button", { name: "tutor door" }); await act(async () => { fireEvent.click(tap); }); }
    await tapCurtain();
    await waitFor(() => expect(report()).toEqual({ screen: "tutor", tutor: { stage: "waiting" } }));
    expect(unreportedSurfaces(report())).toEqual([]);
    bonus.set({ phase: "ready", lessonUrl: "/lesson.html", bonusId: "bonus-1", door: { state: "glowing" } });
    fireEvent.click(screen.getByRole("button", { name: "Leave" }));
    { const tap = await screen.findByRole("button", { name: "tutor door" }); await act(async () => { fireEvent.click(tap); }); }
    await tapCurtain();
    await waitFor(() => expect(report()).toEqual({ screen: "tutor", tutor: { stage: "lesson" } }));
    expect(screen.getByTitle("Bonus")).toBeTruthy();
    expect(unreportedSurfaces(report())).toEqual([]);
  });

  it("a late prize curtain, which plays without opening the door, reports itself too", async () => {
    stubBonus({ phase: "waiting", prizeCeremony: true, prizeCeremonyId: "prize-1", door: { state: "sleeping" } });
    const { report } = mountLayer("demo-child-c");
    await waitFor(() => expect(report()).toEqual({ screen: "tutor", tutor: { stage: "curtain", road: expect.objectContaining({ at: expect.any(String), total: expect.any(Number) }) } }));
    expect(unreportedSurfaces(report())).toEqual([]);
  });

  it("unmounting the layer clears its report", async () => {
    stubBonus({ phase: "check", checkpoint: "day0", skill: "rounding", items, door: { state: "glowing" } });
    const seen: Array<TutorScreen | null> = [];
    const view = render(<BonusLayer childId="demo-child-d" inHallway onCompanion={() => {}} onScreen={(s) => seen.push(s)} />);
    await screen.findByRole("button", { name: "tutor door" });
    view.unmount();
    expect(seen.at(-1)).toBeNull();
  });

  it("the checker catches a deliberately unreported overlay", () => {
    render(<div style={{ position: "fixed", inset: 0, zIndex: 300 }}>a surface nobody reported</div>);
    expect(unreportedSurfaces(PLAIN_HALLWAY)).toHaveLength(1);
  });
});

describe("one screen record in every mode", () => {
  it("the tutor overlay wins over the hallway under it; the door rides on the hallway", () => {
    expect(kioskScreenReport({ ...hallwayInput, tutor: { stage: "check", answered: 3, total: 10 } }))
      .toEqual({ screen: "tutor", tutor: { stage: "check", answered: 3, total: 10 } });
    expect(kioskScreenReport({ ...hallwayInput, tutor: { stage: "door", door: "glowing" } }))
      .toEqual({ screen: "hallway", tutor: { stage: "door", door: "glowing" } });
    expect(kioskScreenReport({ ...hallwayInput, finished: true, tutor: { stage: "lesson" } })).toEqual({ screen: "resting" });
  });

  it("outside the homework board the kiosk still reports its screen (the talk session screen)", () => {
    expect(kioskScreenReport({ ...hallwayInput, packet: null, hallway: false, homeworkBoard: false })).toEqual({ screen: "session" });
  });
});
