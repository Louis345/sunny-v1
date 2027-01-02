import fs from "node:fs";
import path from "node:path";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BonusLayer, forgetBonusSessions } from "../bonus/BonusLayer";
import { JapaneseMystery } from "../components/JapaneseMystery";
import { SubjectHallway } from "../components/SubjectDoors/SubjectHallway";
import { FACETIME_DOOR, hallOrder, type HallDoor } from "../components/SubjectDoors/subjectDoorArt";
import { bothTutorScreens, type TutorScreen } from "../utils/kioskScreenReport";

/** The Japanese doors on her screen (docs/tickets/japanese-track/PLAN.md). The child is invented. */
/** The words its recall test asks about, read from their one list (the bonus is imported nowhere outside itself). */
const GAME_WORDS = [.../GAME_WORDS = \[(.*?)\]/.exec(fs.readFileSync(path.resolve(__dirname, "../../../src/bonus/japaneseTrack.ts"), "utf8"))![1]!.matchAll(/"(.+?)"/g)].map((row) => row[1]!);
const subject = (domain: HallDoor["domain"]): HallDoor => ({ ...FACETIME_DOOR, domain });
const prize = (id: string, name: string) => ({ id, name, previewVideo: `/${name}.webm`, poster: `/${name}.jpg` });
const two = [prize("game:ninja-neko", "Ninja Neko"), prize("game:kingyo-sukui", "Kingyo Sukui")];
afterEach(() => { forgetBonusSessions(); vi.unstubAllGlobals(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe("her hallway", () => {
  it("is unchanged for a child who does not learn Japanese", () => expect(hallOrder([subject("math"), subject("spelling")], null).map((door) => door.domain)).toEqual(["facetime", "math", "spelling"]));
  it("adds the Japanese door beside FaceTime, shut until her level check is done", () => {
    const doors = hallOrder([subject("math"), subject("spelling")], false);
    expect(doors.map((door) => door.domain)).toEqual(["spelling", "math", "japanese", "facetime"]); expect(doors[2]!.ready).toBe(false); expect(hallOrder([], true)[0]!.ready).toBe(true);
  });
  it("says where each door stands, so each small tutor door can stand right under its own", () => {
    const places = vi.fn(); vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) { const at = ["spelling", "math", "japanese", "facetime"].indexOf(this.dataset.door ?? ""); return { left: at * 200, width: 100 } as DOMRect; });
    vi.stubGlobal("innerWidth", 1000);
    render(<SubjectHallway doors={hallOrder([subject("math"), subject("spelling")], true)} companion={null} opening={null} refused={null} returningFrom={null} onDoorTap={() => {}} onOpened={() => {}} onRenderer={() => {}} onDoorPlaces={places} />);
    expect(places).toHaveBeenLastCalledWith({ spelling: 5, math: 25, japanese: 45, facetime: 65 });
  });
  it("tells her companion about all three tutor doors, and a visit behind any one covers them", () => {
    const door: TutorScreen = { stage: "door", door: "glowing" };
    expect(bothTutorScreens(door, door, { ...door, spots: { right: 2, of: 7 } })).toMatchObject({ spellingDoor: "glowing", japaneseDoor: "glowing", japaneseSpots: { right: 2, of: 7 } });
    expect(bothTutorScreens(door, door, { stage: "lesson", subject: "japanese" })).toEqual({ stage: "lesson", subject: "japanese" });
  });
});

describe("two prizes to pick from", () => {
  it("shows both at her first tap, saves the one she takes, and goes on to her road", async () => {
    let picked = ""; const big = vi.fn();
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/prize")) { picked = (JSON.parse(String(init?.body)) as { prizeId: string }).prizeId; return new Response("{}", { status: 200 }); }
      if (init?.method === "POST") return new Response("{}", { status: 200 });
      return new Response(JSON.stringify({ enabled: true, phase: "complete", everyVisit: true, showSeen: true, visit: "check", bigDoor: { open: false }, meter: { filled: 0, total: 5, unlocked: false }, prize: two[0], ...(picked ? {} : { choose: two }), door: { state: "glowing" }, readyLesson: { bonusId: "j1", lessonUrl: "/l", kind: "classroom" } }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<BonusLayer subject="japanese" childId="demo-child" inHallway onCompanion={() => {}} onBigDoor={big} centre={70.5} />);
    const door = await screen.findByRole("button", { name: "japanese tutor door" });
    expect(door.style.left).toBe("70.5%"); expect(big).toHaveBeenLastCalledWith({ open: false });
    await act(async () => { fireEvent.click(door); });
    const cards = [...(await screen.findByTestId("prize-pick")).querySelectorAll("button")];
    expect(cards.map((card) => card.dataset.prize)).toEqual(two.map((row) => row.id)); expect(cards.every((card) => card.textContent === "")).toBe(true);
    expect(screen.getByRole("button", { name: "Leave" })).toBeTruthy();
    fireEvent.click(cards[1]!);
    await vi.waitFor(() => expect(picked).toBe("game:kingyo-sukui"), { timeout: 3000 });
    await vi.waitFor(() => expect(screen.queryByTestId("prize-pick")).toBeNull(), { timeout: 3000 });
    await vi.waitFor(() => expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith("/door-opened"))).toBe(true), { timeout: 3000 });
  });
});

describe("the mystery behind the big door", () => {
  const page = fs.readFileSync(path.resolve(__dirname, "../../public/japanese/dango-mystery/index.html"), "utf8");
  it("has a picture way out, and saves that she solved it, only from its own page", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => { void url; void init; return new Response("{}", { status: 200 }); }), close = vi.fn(); vi.stubGlobal("fetch", fetchMock);
    render(<JapaneseMystery childId="demo-child" onClose={close} />);
    const frame = screen.getByTitle("Japanese mystery") as HTMLIFrameElement, data = { type: "track_game_done", game: "dango-mystery", clues: [] };
    const sent = (route: string) => fetchMock.mock.calls.filter(([url]) => String(url).endsWith(route)); expect(sent("/game-opened")).toHaveLength(1);
    window.dispatchEvent(new MessageEvent("message", { data, source: window })); expect(sent("/game-done")).toHaveLength(0);
    window.dispatchEvent(new MessageEvent("message", { data, source: frame.contentWindow }));
    expect(String(sent("/game-done")[0]![0])).toBe("/api/bonus/demo-child/door/japanese/game-done"); expect(JSON.parse(String(sent("/game-done")[0]![1]?.body)).playId).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back to my doors" })); expect(close).toHaveBeenCalledOnce();
  });
  it("keeps her place when she leaves, gives it back, and forgets it once it is solved", () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 }))); const say = (frame: HTMLIFrameElement, data: unknown) => window.dispatchEvent(new MessageEvent("message", { data, source: frame.contentWindow }));
    const first = render(<JapaneseMystery childId="demo-child" onClose={() => {}} />), place = { i: 2, det: false, miss: [], help: [], fast: [], done: ["dog", "rabbit"], at: {} };
    say(screen.getByTitle("Japanese mystery") as HTMLIFrameElement, { type: "track_game_place", state: place }); first.unmount();
    const again = render(<JapaneseMystery childId="demo-child" onClose={() => {}} />), frame = screen.getByTitle("Japanese mystery") as HTMLIFrameElement, back = vi.spyOn(frame.contentWindow!, "postMessage");
    say(frame, { type: "track_game_ready" }); expect(back).toHaveBeenCalledWith({ type: "track_game_place", state: place }, "*");
    say(frame, { type: "track_game_done", game: "dango-mystery", clues: [] }); back.mockClear(); say(frame, { type: "track_game_ready" }); expect(back).toHaveBeenCalledWith({ type: "track_game_place", state: null }, "*"); again.unmount();
  });
  // The first walk in a real browser (2027-01-02): the page's own start screen wiped the place she had left.
  it("never sends an empty place from its start screen", () => { expect(page).toContain("if(s.i>0&&s.i<Q.length)parent.postMessage({type:'track_game_place'"); expect(page.match(/type:'track_game_place'/g)).toHaveLength(1); });
  it("draws as many skewers as its sum says", () => { const many = Number(/くしが (\d)ほん。1ぽんに おだんごが 3こ。',ask:'ぜんぶで なんこ？',kind:'num',a:'12'/.exec(page)![1]); expect(/<g id="skew"[^\n]*?<\/g>`|id="skew"[^\n]*/.exec(page)![0].match(/sk\(/g)).toHaveLength(many); });
  // The recall test asks about these words, so each has to be met by every child who solves it, not only after a miss.
  it("shows every word its recall test asks about, outside the extra questions for a miss", () => {
    const met = page.split("\n").filter((line) => !/^\s*d:\{/.test(line) && !line.includes("aria-label',{")).join("\n");
    expect(GAME_WORDS).toHaveLength(6);
    for (const word of GAME_WORDS) expect(met, word).toContain(word);
  });
  it("carries no part made for grown-ups, and every voice file it names is there", () => {
    expect(page).not.toMatch(/grown-ups|claude/i);
    for (const name of ["story", "dog", "rabbit", "feet", "dango", "who", "word", "yes", "again", "detour", "sorry", "solved", "d-dog", "d-rabbit", "d-feet", "d-dango"]) expect(fs.existsSync(path.resolve(__dirname, `../../public/japanese/dango-mystery/audio/${name}.mp3`)), name).toBe(true);
  });
});

describe("letter tiles on the test sheet", () => {
  const page = fs.readFileSync(path.resolve(__dirname, "../../public/games/cookoff/elli-classroom/index.html"), "utf8");
  it("never writes the word she hears into the page's progress line or evidence", () => {
    const tiles = page.slice(page.indexOf("async askTiles("), page.indexOf("/** A column sum"));
    expect(tiles).toContain("askAloud('\u{1F50A}', line, 'a Japanese word she hears', true)"); expect(tiles).not.toMatch(/askAloud\(q\.word|askAloud\(line/);
  });
});

describe("sound that does not play", () => {
  const say = async (play: () => Promise<void>, end?: "ended" | "error") => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => String(url).endsWith("/say") ? { ok: true, status: 200, blob: async () => new Blob(["x"]) } as unknown as Response : new Response(JSON.stringify({ enabled: true, phase: "complete", everyVisit: true, showSeen: true, visit: "check", meter: { filled: 0, total: 5, unlocked: false }, prize: two[0], door: { state: "glowing" }, readyLesson: { bonusId: "j1", lessonUrl: "/l", kind: "classroom" } }), { status: 200 })));
    vi.stubGlobal("Audio", class { onended: (() => void) | null = null; onerror: (() => void) | null = null; pause() {} play() { const out = play(); if (end) setTimeout(() => (end === "ended" ? this.onended : this.onerror)?.(), 5); return out; } });
    URL.createObjectURL = () => "blob:x"; URL.revokeObjectURL = () => {};
    render(<BonusLayer subject="japanese" childId="demo-child" inHallway onCompanion={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: "japanese tutor door" }));
    await vi.waitFor(() => { const go = document.querySelector(".pr-go"); if (go) fireEvent.click(go); expect(screen.queryByTitle("Bonus")).toBeTruthy(); }, { timeout: 8000 });
    const frame = screen.getByTitle("Bonus") as HTMLIFrameElement, back = vi.spyOn(frame.contentWindow!, "postMessage");
    window.dispatchEvent(new MessageEvent("message", { data: { type: "bonus_say", id: "c1", text: "ねこ" }, source: frame.contentWindow }));
    await vi.waitFor(() => expect(back).toHaveBeenCalled(), { timeout: 3000 }); return back.mock.calls[0]![0];
  };
  it("is told to the page as not played: refused or broken", async () => { expect(await say(() => Promise.reject(new Error("NotAllowed")))).toMatchObject({ type: "bonus_said", id: "c1", failed: true }); }, 15_000);
  it("is told to the page as not played: a broken file", async () => { expect(await say(() => Promise.resolve(), "error")).toMatchObject({ failed: true }); }, 15_000);
  it("and as played when it was", async () => { expect(await say(() => Promise.resolve(), "ended")).toEqual({ type: "bonus_said", id: "c1" }); }, 15_000);
});
