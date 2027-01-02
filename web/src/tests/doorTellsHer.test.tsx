import { TutorDoorsDone } from "../components/TutorDoorPicture";
import { doorLight } from "../bonus/bonusFlow";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BonusLayer, forgetBonusSessions } from "../bonus/BonusLayer";
import { curtainData, doorAction, nextThing, tutorDoorLook, type BonusView } from "../bonus/bonusFlow";
import { bothTutorScreens, type DoorLightNow, type TutorScreen } from "../utils/kioskScreenReport";

/**
 * Contract 91, her side: the door shows how far today's star is, a round ends with its result and one next thing, a door
 * whose lesson is being made is closed with that picture and lights by itself, and her companion hears it once she is out.
 */
const curtains: Array<Record<string, any>> = []; // eslint-disable-line @typescript-eslint/no-explicit-any
let holdCurtain = false;
vi.mock("/bonus/curtain/prize-reveal.js", () => ({ createPrizeReveal: () => ({ play: async (data: Record<string, unknown>) => { curtains.push(data); if (holdCurtain) await new Promise(() => {}); }, destroy: () => {} }) }));
const spots = (right: number) => ({ right, of: 7 }), nothing = { check: false, lesson: false };
const base = { enabled: true, prize: { id: "game:lab", name: "Lab Prize", previewVideo: "/v.webm", poster: "/p.jpg" }, showSeen: true, practice: true, urgent: false, readyLesson: null, phase: "complete", door: { state: "glowing" }, meter: { filled: 1, total: 5, unlocked: false, wrapped: false, spots: spots(2) } } as BonusView;
const making = { phase: "building", practice: false, door: { state: "making" } } as Partial<BonusView>;
const lessonReady = { phase: "ready", practice: false, readyLesson: { bonusId: "b2", lessonUrl: "/lesson" } } as Partial<BonusView>;
const slept = { phase: "complete", practice: false, earnedToday: true, door: { state: "sleeping", nextAt: "2027-01-11T05:00:00.000Z" }, meter: { filled: 2, total: 5, unlocked: false, wrapped: false } } as Partial<BonusView>;

let now: BonusView, answered: Record<string, unknown>, finished: Record<string, unknown>, setStatus = 200;
beforeEach(() => {
  now = base; setStatus = 200; for (const kind of ["log", "warn", "error"] as const) vi.spyOn(console, kind).mockImplementation(() => {});
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url.endsWith("/set/answer")) return new Response(JSON.stringify(answered));
    if (url.endsWith("/finish")) return new Response(JSON.stringify(finished));
    if (url.endsWith("/set") && setStatus === 409) now = { ...base, ...making };
    if (url.endsWith("/set")) return new Response(JSON.stringify({ set: { setId: "s1", index: 9, total: 10, marks: [], item: { id: "s1:9", prompt: "Round 67.", transfer: "near" } } }), { status: setStatus });
    return new Response(JSON.stringify(now));
  }));
});
afterEach(() => { forgetBonusSessions(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); curtains.length = 0; holdCurtain = false; });

const door = (name = "tutor door") => screen.findByRole("button", { name });
const mount = async (more: Record<string, unknown> = {}) => { const heard = vi.fn(), seen: Array<TutorScreen | null> = []; render(<BonusLayer childId="tells-child" inHallway onCompanion={heard} onScreen={(row) => seen.push(row)} {...more} />); return { heard, seen, rounds: () => heard.mock.calls.map(([row]) => row).filter((row) => row.moment === "round") }; };
const tap = async (button: HTMLElement) => { await act(async () => { fireEvent.click(button); }); };
async function round(after: Partial<BonusView>, result: Record<string, unknown>, stays = false) {
  await tap(await door()); await screen.findByText("Round 67."); curtains.length = 0; holdCurtain = stays;
  answered = { correct: true, finished: true, ...result }; now = { ...base, ...after } as BonusView;
  fireEvent.click(screen.getByRole("button", { name: "6" })); await tap(screen.getByRole("button", { name: "Done" }));
  await waitFor(() => expect(curtains).toHaveLength(1), { timeout: 3000 });
}

describe("one next thing", () => {
  it("says what comes next from what the door does", () => {
    const next = (more: Partial<BonusView>) => nextThing({ ...base, ...more }, nothing);
    expect(next({})).toBe("more"); expect(next(making)).toBe("making"); expect(next(lessonReady)).toBe("lesson"); expect(next(slept)).toBe("tomorrow");
    expect(next({ phase: "complete", practice: false, door: { state: "sleeping" } })).toBe("rest"); expect(next({ phase: "check", items: [] })).toBe("check");
    expect(next({ ...lessonReady, everyVisit: true, visit: "words" })).toBe("more"); expect(next({ ...lessonReady, everyVisit: true, visit: "challenge" })).toBe("check"); expect(next({ ...lessonReady, everyVisit: true, visit: "check" })).toBe("check"); expect(next({ ...lessonReady, everyVisit: true, visit: "lesson" })).toBe("lesson");
  });
  it("a door whose lesson is being made is not a glowing one, and a star lit today still sleeps", () => {
    expect(tutorDoorLook({ ...base, ...making }, nothing)).toBe("making");
    expect(tutorDoorLook({ ...base, ...slept, phase: "building" }, nothing)).toBe("sleeping");
  });
  it("a second lesson in one session opens when rounds wait for it", () => {
    expect(doorAction({ ...base, ...lessonReady }, { check: false, lesson: true })).toBe("lesson");
    expect(doorAction({ ...base, ...lessonReady, practice: true }, { check: false, lesson: true })).toBe("practice");
  });
  it("the stage gets her spots, and a lesson picture when only a lesson lights the last star", () => {
    expect(curtainData(base, "reveal")).toMatchObject({ spots: spots(2) });
    expect(curtainData({ ...base, meter: { filled: 4, total: 5, unlocked: false, needsLesson: true } }, "reveal")).toMatchObject({ spots: null, needsLesson: true });
    expect(curtainData({ ...base, urgent: true }, "reveal")).toMatchObject({ spots: null });
  });
});

describe("the door", () => {
  it("shows one spot for each right answer the star takes, the earned ones filled", async () => {
    await mount(); const pips = (await door()).querySelectorAll("[data-pip]");
    expect(Math.min(...[...pips].map((pip) => Number(pip.querySelector("circle")!.getAttribute("r"))))).toBeGreaterThanOrEqual(6.8); // twice what a reader could not make out
    expect([...pips].map((pip) => pip.getAttribute("data-pip"))).toEqual(["1", "1", "0", "0", "0", "0", "0"]);
  });
  // A fresh reader took the big star on a lit door for one already won: a star is only ever a star she won today.
  it("a lit door invites with a pencil or a ruler, never a star; a door asleep without a win has none either", async () => {
    await mount(); const math = await door(), sign = math.querySelector("[data-invite]")!; expect(sign.getAttribute("data-invite")).toBe("math"); expect(sign.getAttribute("href")).toBe("/bonus/curtain/door-math.svg"); expect(math.querySelector("polygon")).toBeNull(); cleanup();
    for (const visit of ["words", "lesson"]) {
      now = { ...base, ...lessonReady, everyVisit: true, visit } as BonusView; await mount({ subject: "spelling" }); const button = await door("spelling tutor door");
      expect(button.querySelector("[data-invite]")!.getAttribute("href")).toBe("/bonus/curtain/door-spelling.svg"); expect(button.querySelector("polygon")).toBeNull(); cleanup();
    }
    now = { ...base, phase: "waiting", practice: false, door: { state: "sleeping" } } as BonusView; await mount(); expect((await door()).dataset.state).toBe("sleeping"); expect((await door()).querySelector("polygon")).toBeNull();
  });
  it("its moving picture keeps its place: what the animation turns carries no place of its own", async () => {
    now = { ...base, ...lessonReady, everyVisit: true, visit: "words" }; await mount({ subject: "spelling" });
    const button = await door("spelling tutor door"), moving = button.querySelector(".tutor-door-star")!; expect(moving.getAttribute("transform")).toBeNull(); expect(moving.getAttribute("x")).toBeTruthy();
  });
  it("closes with the being-made picture, no moon, no glow, and lights by itself when the lesson is ready", async () => {
    now = { ...base, ...making }; vi.useFakeTimers({ shouldAdvanceTime: true }); const { seen } = await mount(); const button = await door();
    expect(button.dataset.state).toBe("making"); expect(button.querySelector('[data-testid="tutor-door-making"]')).toBeTruthy();
    expect(button.querySelector('[data-testid="tutor-door-moon"]')).toBeNull(); expect(button.querySelector("[data-pip]")).toBeNull();
    await waitFor(() => expect(seen.at(-1)).toMatchObject({ stage: "door", door: "making" }));
    now = { ...base, ...lessonReady }; await act(async () => { await vi.advanceTimersByTimeAsync(4100); });
    expect((await door()).dataset.state).toBe("glowing");
  });
  it("keeps looking for as long as a lesson may take, and then stops", async () => {
    now = { ...base, ...making }; vi.useFakeTimers({ shouldAdvanceTime: true }); await mount(); await door();
    await act(async () => { await vi.advanceTimersByTimeAsync(46 * 60_000); });
    now = { ...base, ...lessonReady }; await act(async () => { await vi.advanceTimersByTimeAsync(21_000); }); expect((await door()).dataset.state).toBe("glowing");
    now = { ...base, ...making }; await act(async () => { await vi.advanceTimersByTimeAsync(21_000); });
    expect(vi.mocked(fetch).mock.calls.length).toBeLessThan(420);
  }, 30_000);
  it("a door whose star she won today keeps it gold beside the moon", async () => {
    now = { ...base, ...slept }; await mount(); const button = await door(); expect(button.dataset.state).toBe("sleeping");
    expect(button.querySelector("[data-won-star]")).toBeTruthy(); expect(button.querySelector("[data-won-star]")!.closest("[filter],[style*=filter]")).toBeNull(); expect(button.querySelector('[data-testid="tutor-door-moon"]')).toBeTruthy();
  });
  it("a tap on it shows the waiting picture, never a round, and goes on by itself when the lesson is there", async () => {
    now = { ...base, ...making }; const { heard } = await mount(); vi.useFakeTimers({ shouldAdvanceTime: true }); await tap(await door());
    expect(await screen.findByRole("img", { name: "your lesson is being made" })).toBeTruthy(); expect(curtains).toHaveLength(0);
    expect(vi.mocked(fetch).mock.calls.some(([url]) => /\/(set|door-opened)$/.test(String(url)))).toBe(false);
    now = { ...base, ...lessonReady }; await act(async () => { await vi.advanceTimersByTimeAsync(4100); });
    await waitFor(() => expect(document.querySelector("iframe")).toBeTruthy()); expect(heard).not.toHaveBeenCalledWith(expect.objectContaining({ moment: "round" }));
  });
  it("a round the server refuses brings her back to a door that says why", async () => {
    await mount(); const button = await door(); setStatus = 409; await tap(button);
    await waitFor(async () => expect((await door()).dataset.state).toBe("making"));
  });
});

describe("the end of a round", () => {
  const low = { lit: false, round: { right: 2, asked: 10 }, before: { ...base.meter, spots: spots(2) }, meter: { ...base.meter, spots: spots(4) } };
  it("shows what was right of what was asked, the spots before and after, and the one next thing", async () => {
    await mount(); await round({ meter: low.meter as BonusView["meter"] }, low);
    expect(curtains[0]).toMatchObject({ mode: "reveal", round: { right: 2, asked: 10 }, before: spots(2), spots: spots(4), next: "more", home: true });
  });
  it("a hard one says the lesson is being made; the door is closed when she is back", async () => {
    await mount(); await round({ ...making, meter: low.meter as BonusView["meter"] }, low);
    expect(curtains[0]).toMatchObject({ next: "making" }); await waitFor(async () => expect((await door()).dataset.state).toBe("making"));
  });
  it("one that wins the star fills every spot and says tomorrow", async () => {
    await mount(); await round(slept, { lit: true, round: { right: 8, asked: 10 }, before: { ...base.meter, spots: spots(2) }, meter: slept.meter });
    expect(curtains[0]).toMatchObject({ mode: "progress", before: spots(2), spots: spots(7), next: "tomorrow", won: true });
  });
  it("her companion hears it once, after she is out of the questions", async () => {
    const { heard, rounds } = await mount(); await round({ ...making, meter: low.meter as BonusView["meter"] }, low);
    await waitFor(() => expect(rounds()).toHaveLength(1), { timeout: 3000 });
    expect(rounds()[0]).toMatchObject({ what: "practice", right: 2, asked: 10, spots: spots(4), lit: false, filled: 1, total: 5, next: "making" });
    const names = heard.mock.calls.map(([row]) => row.moment); expect(names.indexOf("round")).toBeGreaterThan(names.lastIndexOf("tutor-closed"));
  });
  it("and says nothing while the result is still up", async () => { const { rounds } = await mount(); await round({}, low, true); await new Promise((done) => setTimeout(done, 900)); expect(rounds()).toHaveLength(0); });
  it("nothing is told when she left in the middle, or is already back in", async () => {
    const { rounds } = await mount(); await tap(await door()); await screen.findByText("Round 67."); await tap(screen.getByRole("button", { name: "Leave" })); await new Promise((done) => setTimeout(done, 900)); expect(rounds()).toHaveLength(0);
    await round({}, low); await waitFor(async () => door()); await tap(await door()); await new Promise((done) => setTimeout(done, 900)); expect(rounds()).toHaveLength(0);
  });
  it("behind the spelling door the same, and an opening check brings no count", async () => {
    const words = { ...base, ...lessonReady, everyVisit: true, visit: "words" } as BonusView; now = words; const { rounds } = await mount({ subject: "spelling" });
    const play = async () => { await tap(await door("spelling tutor door")); await waitFor(() => expect(document.querySelector("iframe")).toBeTruthy(), { timeout: 3000 }); curtains.length = 0;
      const frame = document.querySelector("iframe")!; await act(async () => { window.dispatchEvent(new MessageEvent("message", { data: { type: "bonus_complete", right: 1, total: 3 }, source: frame.contentWindow })); }); await waitFor(() => expect(curtains).toHaveLength(1), { timeout: 3000 }); };
    finished = { what: "practice", round: { right: 1, asked: 3 }, before: { filled: 1, spots: spots(2) }, meter: { ...base.meter, spots: spots(3) } }; await play();
    expect(curtains[0]).toMatchObject({ round: { right: 1, asked: 3 }, before: spots(2), spots: spots(3), next: "more" }); await waitFor(() => expect(rounds()).toHaveLength(1), { timeout: 3000 }); expect(rounds()[0]).toMatchObject({ door: "spelling", what: "practice" });
    finished = { what: "check", before: { filled: 1 }, meter: { filled: 1, total: 5, unlocked: false } }; await play();
    expect(curtains[0]).toMatchObject({ round: null, spots: null }); await waitFor(() => expect(rounds()).toHaveLength(2), { timeout: 3000 }); expect(rounds()[1]).toMatchObject({ what: "check" }); expect(rounds()[1].right).toBeUndefined(); expect(rounds()[1].spots).toBeUndefined();
  });
});

describe("the pictures", () => {
  const stage = resolve(__dirname, "../../public/bonus/curtain"), normal = async (data: Record<string, unknown>) => ((await import(/* @vite-ignore */ "../../public/bonus/curtain/prize-reveal.js" as string)) as { normalize: (d: unknown) => Record<string, any> }).normalize(data); // eslint-disable-line @typescript-eslint/no-explicit-any
  it("the stage keeps her spots inside what the star takes and her result inside what was asked", async () => {
    expect(await normal({ filled: 1, total: 5, spots: spots(9), before: spots(-1), round: { right: 12, asked: 10 }, next: "making" })).toMatchObject({ spots: spots(7), before: spots(0), round: { right: 10, asked: 10 }, next: "making" });
    expect(await normal({ filled: 1, total: 5, next: "spam" })).toMatchObject({ spots: null, before: null, round: null, next: null });
  });
  it("one waiting sign, a turning hourglass, for the doors, the waiting screen and the stage; no pencil, no words", () => {
    const file = resolve(stage, "hourglass.svg"); expect(existsSync(file)).toBe(true); const drawn = readFileSync(file, "utf8"); expect(drawn).not.toMatch(/<text[\s>]/); expect(drawn).toMatch(/rotate\(180deg\)/);
    expect(readFileSync(resolve(stage, "prize-reveal.js"), "utf8")).toContain("hourglass.svg"); expect(existsSync(resolve(stage, "lesson-making.svg"))).toBe(false);
  });
  // A reader who had not seen the screens took the two green rows for one count, the empty rings for work still to do, and the glowing door for a button.
  describe("drawn on the stage", () => {
    const draw = async (data: Record<string, unknown>) => {
      vi.stubGlobal("matchMedia", () => ({ matches: true })); vi.stubGlobal("AudioContext", class { state = "running"; close = async () => {}; });
      HTMLElement.prototype.animate ??= (() => ({ cancel() {} })) as never;
      const { createPrizeReveal } = (await vi.importActual("../../public/bonus/curtain/prize-reveal.js")) as { createPrizeReveal: (host: HTMLElement, more: object) => { play: (data: unknown) => Promise<unknown>; destroy: () => void } };
      const host = document.createElement("div"); document.body.append(host); const stage = createPrizeReveal(host, { sounds: {} }); void stage.play({ poster: "/p.jpg", filled: 1, total: 5, quick: true, home: true, road: { at: "stars" }, ...data });
      await waitFor(() => expect(host.querySelector(".pr-go")).toBeTruthy()); return { host, stage };
    };
    it("her answers are marked schoolwork, not a second row of circles", async () => {
      const { host, stage } = await draw({ round: { right: 2, asked: 10 }, before: spots(0), spots: spots(2), next: "more" }), paper = host.querySelector(".pr-paper")!;
      expect(paper.querySelectorAll('[data-mark="right"]')).toHaveLength(2); expect(paper.querySelectorAll('[data-mark="missed"]')).toHaveLength(8); expect(paper.querySelector("circle")).toBeNull();
      expect(host.querySelectorAll("[data-spot]")).toHaveLength(7); stage.destroy();
    });
    it("the door is a picture that does not glow, a won star stays gold beside the moon, and the prize is locked until it is won", async () => {
      const lit = await draw({ next: "more", spots: spots(2) }); expect(lit.host.querySelector("[data-next]")!.getAttribute("style") ?? "").not.toMatch(/shadow/);
      expect(lit.host.querySelector("[data-next] .star")).toBeNull(); expect(lit.host.querySelector("[data-next] image")!.getAttribute("href")).toContain("door-math.svg"); lit.stage.destroy();
      const words = await draw({ next: "more", spots: spots(2), subject: "spelling" }); expect(words.host.querySelector("[data-next] image")!.getAttribute("href")).toContain("door-spelling.svg"); words.stage.destroy();
      const lesson = await draw({ next: "lesson" }); expect(lesson.host.querySelector("[data-next]")!.innerHTML).not.toContain("#ffd04a"); lesson.stage.destroy();
      const won = await draw({ mode: "progress", filled: 2, next: "tomorrow", won: true }); expect(won.host.querySelector("[data-next] [data-won-star]")).toBeTruthy(); won.stage.destroy();
      const not = await draw({ next: "tomorrow" }); expect(not.host.querySelector("[data-next] [data-won-star]")).toBeNull(); not.stage.destroy();
      const owed = await draw({ filled: 4, needsLesson: true }); expect(owed.host.querySelector(".pr-screen .pr-lock")).toBeTruthy(); owed.stage.destroy();
      const hers = await draw({ owned: true }); expect(hers.host.querySelector(".pr-screen .pr-lock")).toBeNull(); hers.stage.destroy();
    });
    it("her marker rests on the star she just won, not on the next one", async () => {
      const at = async (data: Record<string, unknown>) => { const { host, stage } = await draw(data); const star = host.querySelector(".pr-kid")!.getAttribute("data-star"); stage.destroy(); return star; };
      expect(await at({ mode: "progress", filled: 2, won: true })).toBe("1"); expect(await at({ mode: "reveal", filled: 2 })).toBe("2");
    });
  });
  it("both doors' spots reach the screen report", () => {
    expect(bothTutorScreens({ stage: "door", door: "making" }, { stage: "door", subject: "spelling", door: "glowing", spots: spots(3) })).toEqual({ stage: "door", door: "making", spellingDoor: "glowing", spellingSpots: spots(3) });
  });
});

describe("all done for today", () => {
  const today = new Date().toISOString(), later = new Date(Date.now() + 86_400_000).toISOString(), asleep = { ...base, practice: false, phase: "waiting", door: { state: "sleeping", nextAt: later } } as BonusView;
  it("a door is done only when it sleeps until another day: not lit, not making, not dark for this session, not unknown", () => {
    const none = { check: false, lesson: false };
    expect(doorLight(asleep, none)).toBe("rest"); expect(doorLight({ ...asleep, earnedToday: true }, none)).toBe("won"); expect(doorLight({ ...base, ...slept } as BonusView, none)).toBe("won");
    expect(doorLight({ ...asleep, door: { state: "sleeping", nextAt: today } }, none)).toBe("off"); // it lights again today
    expect(doorLight({ ...asleep, phase: "not-ready", door: { state: "sleeping" } }, none)).toBe("off"); // a lesson may still come
    expect(doorLight({ ...base, ...making } as BonusView, none)).toBe("off"); expect(doorLight(base as BonusView, none)).toBe("work"); expect(doorLight({ ...asleep, door: { state: "glowing" } }, none)).toBe("dark");
    expect(doorLight(null, none)).toBe("off"); expect(doorLight({ enabled: false } as BonusView, none)).toBe("none"); expect(doorLight({ error: "door_off" } as BonusView, none)).toBe("none");
    expect(doorLight({ error: "practice_door_failed" } as BonusView, none)).toBe("off"); // a door that could not be read is not a missing one
  });
  it("shows every door she has, ticked, with no words, only when all are done and no homework waits", () => {
    const shown = (math: DoorLightNow, spelling: DoorLightNow, homeworkDone = true) => { cleanup(); render(<TutorDoorsDone math={math} spelling={spelling} homeworkDone={homeworkDone} />); return screen.queryByRole("img", { name: "all done for today" }); };
    const both = shown("won", "rest")!; expect(both.querySelectorAll("[data-done-tick]")).toHaveLength(2); expect(both.querySelectorAll("[data-won-star]")).toHaveLength(1); expect(both.style.pointerEvents).toBe("none"); expect(both.textContent!.replace(/abc|1\+2/g, "")).toBe("");
    expect(shown("won", "none")!.querySelectorAll("[data-done-tick]")).toHaveLength(1);
    for (const open of ["work", "dark", "off"] as const) { expect(shown("won", open)).toBeNull(); expect(shown(open, "won")).toBeNull(); }
    expect(shown("none", "none")).toBeNull(); expect(shown("won", "won", false)).toBeNull();
  });
  it("hangs in her hallway, told the truth about both doors and her homework", () => {
    const app = readFileSync(resolve(__dirname, "../App.tsx"), "utf8"); expect(app).toMatch(/subjectHallway\.shown && !onDoorTrip[^\n]*\n(?:[^\n]*\n){0,4}[^\n]*<TutorDoorsDone math=\{mathLight\} spelling=\{spellingLight\} japanese=\{japaneseLight\} homeworkDone=\{homeworkAllLocked\(/);
  });
});
