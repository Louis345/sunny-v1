import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BonusLayer, forgetBonusSessions } from "../bonus/BonusLayer";
import { curtainData, roadAt, type BonusView } from "../bonus/bonusFlow";

// TUTOR-04 (docs/tickets/session-2026-12-20): one road from her stars to her prize, and a door that sleeps when she is
// done. Lab invariant: a screen that invites her to keep working says only what is still true today.
const played: Array<Record<string, unknown>> = [];
vi.mock("/bonus/curtain/prize-reveal.js", () => ({ createPrizeReveal: () => ({ play: async (data: Record<string, unknown>) => { played.push(data); return { continued: true }; }, destroy: () => {} }) }));
const prize = { id: "game:chess", name: "Chess", previewVideo: "/v.webm", poster: "/p.jpg" };
const base = { enabled: true, prize, showSeen: true, urgent: false };
const full = { ...base, phase: "waiting", practice: false, meter: { filled: 5, total: 5, unlocked: false, wrapped: true }, door: { state: "sleeping" } };
const items = [{ id: "i1", prompt: "Round 46 to the nearest ten.", transfer: "near" }];
const challenge = { ...base, phase: "check", kind: "mastery", checkpoint: "mastery-1", skill: "rounding", items, practice: false, meter: { filled: 5, total: 5, unlocked: false }, door: { state: "glowing" } };

afterEach(() => { forgetBonusSessions(); played.length = 0; vi.unstubAllGlobals(); vi.restoreAllMocks(); });
function serve(view: () => Record<string, unknown>, answer: Record<string, unknown> = { saved: true, finished: true }) {
  const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => new Response(JSON.stringify(url.endsWith("/answer") ? answer : view()), { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}
const door = () => screen.findByRole("button", { name: "tutor door" });
const tap = async (el: HTMLElement) => { await act(async () => { fireEvent.click(el); }); };

describe("the road", () => {
  const at = (view: Record<string, unknown>) => roadAt(view as BonusView);
  it("her marker: the next star, then the moon, then the challenge, then the prize", () => {
    expect(at({ ...base, meter: { filled: 2, total: 5, unlocked: false } })).toBe("stars");
    expect(at(full)).toBe("moon");
    expect(at(challenge)).toBe("challenge");
    expect(at({ ...base, meter: { filled: 5, total: 5, unlocked: true } })).toBe("prize");
  });
  it("is on the stage for the prize, and not for an urgent focus, whose bars win no prize", () => {
    expect(curtainData(challenge as unknown as BonusView, "reveal", true).road).toEqual({ at: "challenge" });
    expect(curtainData({ ...challenge, urgent: true } as unknown as BonusView, "reveal", true).road).toBeNull();
  });
});

describe("five stars", () => {
  it("the door sleeps; a tap only shows her the road, and never opens practice", async () => {
    const fetchMock = serve(() => full);
    render(<BonusLayer childId="road-a" inHallway onCompanion={vi.fn()} />);
    expect((await door()).getAttribute("data-state")).toBe("sleeping");
    await tap(await door());
    await waitFor(() => expect(played).toHaveLength(1));
    expect(played[0]).toMatchObject({ road: { at: "moon" }, filled: 5 });
    expect((await door()).getAttribute("data-state")).toBe("sleeping");
    expect(fetchMock.mock.calls.some(([url]) => url.endsWith("/set"))).toBe(false);
  });
  it("the next day the door wears the challenge, not the practice star", async () => {
    serve(() => challenge);
    render(<BonusLayer childId="road-b" inHallway onCompanion={vi.fn()} />);
    const shown = await door();
    expect(shown.getAttribute("data-state")).toBe("glowing");
    expect(shown.getAttribute("data-challenge")).toBe("true");
  });
});

describe("the win", () => {
  const win = async (childId: string, onCompanion = vi.fn()) => {
    let owned = false;
    serve(() => (owned ? { ...base, phase: "waiting", practice: false, meter: { filled: 0, total: 5, unlocked: true }, door: { state: "sleeping" } } : challenge), { saved: true, finished: true, outcome: "passed", unlocked: true, owned: true });
    render(<BonusLayer childId={childId} childName="Kid" companionName="Pal" inHallway onCompanion={onCompanion} />);
    await tap(await door());
    await screen.findByText("Round 46 to the nearest ten.");
    owned = true;
    await tap(screen.getByRole("button", { name: "4" }));
    await tap(screen.getByRole("button", { name: "Done" }));
    const sheet = screen.queryByRole("button", { name: /continue|next|done/i });
    if (sheet && !document.querySelector("iframe")) await tap(sheet);
    return onCompanion;
  };
  it("after the unlock her prize opens at once, outside tutor mode, and closing it leaves a sleeping door", async () => {
    const onCompanion = await win("road-c");
    const game = await waitFor(() => { const frame = document.querySelector<HTMLIFrameElement>('iframe[title="Chess"]'); expect(frame).toBeTruthy(); return frame!; });
    expect(game.getAttribute("src")).toContain("/games/chess.html");
    expect(played.at(-1)).toMatchObject({ mode: "unlock", road: { at: "prize", from: "challenge" } });
    const moments = onCompanion.mock.calls.map(([m]) => (m as { moment: string }).moment);
    expect(moments.lastIndexOf("tutor-closed")).toBeGreaterThan(moments.lastIndexOf("tutor-open"));
    expect(moments).toContain("prize-play");
    await tap(screen.getByRole("button", { name: "Back to my doors" }));
    expect(document.querySelector('iframe[title="Chess"]')).toBeNull();
    expect((await door()).getAttribute("data-state")).toBe("sleeping");
  });
  it("after a win a tap on the sleeping door does nothing", async () => {
    serve(() => ({ ...base, phase: "waiting", practice: false, meter: { filled: 0, total: 5, unlocked: true }, door: { state: "sleeping" } }));
    render(<BonusLayer childId="road-d" inHallway onCompanion={vi.fn()} />);
    await tap(await door());
    expect(played).toHaveLength(0);
  });
});

describe("the stage itself", () => {
  it("keeps the road it is told, and drops an unknown place", async () => {
    const curtainFile = "../../public/bonus/curtain/prize-reveal.js";
    const { normalize } = (await vi.importActual(/* @vite-ignore */ curtainFile)) as { normalize: (d: unknown) => Record<string, unknown> };
    expect(normalize({ mode: "reveal", filled: 5, total: 5, road: { at: "moon" } })).toMatchObject({ road: { at: "moon" } });
    expect(normalize({ mode: "reveal", filled: 5, total: 5, road: { at: "mars" } }).road).toBeNull();
    expect(normalize({ mode: "reveal", filled: 1, total: 3 }).road).toBeNull();
    expect(normalize({ mode: "progress", filled: 1, total: 5, road: { at: "stars" }, home: true })).toMatchObject({ home: true }); // the button shows a house, not a play arrow
  });
  it("App shows her companion's portrait on the road only, never at the doors", () => {
    const app = readFileSync(resolve(process.cwd(), "src/App.tsx"), "utf8");
    expect(app).toContain('const tutorRoad = tutorScreen?.stage === "curtain";');
    expect(app).toMatch(/subjectHallway\.shown && !tutorRoad \? null : \(\s*<CompanionLayerWithCare\b/);
  });
});

describe("work she did before", () => {
  it("shows on her road the moment she opens the door, and her companion is told", async () => {
    serve(() => ({ ...base, phase: "ready", practice: true, meter: { filled: 0, total: 5, unlocked: false, part: 0.38 }, door: { state: "glowing" } }));
    const onCompanion = vi.fn();
    render(<BonusLayer childId="road-part" inHallway onCompanion={onCompanion} />);
    await tap(await door());
    await waitFor(() => expect(played).toHaveLength(1));
    expect(played[0]).toMatchObject({ filled: 0, part: 0.38 });
    expect(onCompanion).toHaveBeenCalledWith(expect.objectContaining({ moment: "progress", part: 0.38 }));
  });
});
