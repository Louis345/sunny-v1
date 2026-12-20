import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BonusLayer, forgetBonusSessions } from "../bonus/BonusLayer";
import { doorAction, tutorDoorLook } from "../bonus/bonusFlow";
import type { DoorClaim } from "../components/SubjectDoors/doorTrip";
import type { TutorScreen } from "../utils/kioskScreenReport";

/**
 * TUTOR-02 part 1 (docs/tickets/session-2026-12-19/TUTOR-02-practice-as-much-as-she-wants.md): the tutor door stays open
 * for practice. At most one check or test and one tutor lesson per session; every other tap is a practice set.
 */
const curtains: Array<Record<string, unknown>> = [];
let curtainBroken = false;
// Slow on purpose: her tap comes while the glowing door is still loading the curtain. Two imports at once made vitest drop
// this mock under load (2026-12-19); one shared load is the rule, and the first test checks that its curtain played.
vi.mock("/bonus/curtain/prize-reveal.js", async () => (await new Promise((done) => setTimeout(done, 150)), {
  createPrizeReveal: () => ({ play: async (data: Record<string, unknown>) => { if (curtainBroken) throw new Error("curtain broke"); curtains.push(data); }, destroy: () => {} }),
}));

const prize = { id: "game:lab", name: "Lab Prize", previewVideo: "/v.webm", poster: "/p.jpg" };
const nothing = { check: false, lesson: false };
const item = (n: number, prompt: string) => ({ id: `s1:${n}`, prompt, transfer: "near" as const });
const base = { enabled: true, prize, showSeen: true, practice: true, urgent: false, readyLesson: null, meter: { filled: 2, total: 5, unlocked: false, wrapped: false }, door: { state: "glowing" as const } };

afterEach(() => { forgetBonusSessions(); vi.unstubAllGlobals(); vi.restoreAllMocks(); curtains.length = 0; curtainBroken = false; });

describe("what a tap on the door does this session", () => {
  const check = { ...base, phase: "check" as const, checkpoint: "day0", skill: "rounding", items: [] };
  const lesson = { bonusId: "b1", lessonUrl: "/lesson" };

  it("a due check or test first, then a ready lesson, then practice", () => {
    expect(doorAction({ ...check, readyLesson: lesson }, nothing)).toBe("check");
    expect(doorAction({ ...check, readyLesson: lesson }, { check: true, lesson: false })).toBe("lesson");
    expect(doorAction({ ...check, readyLesson: lesson }, { check: true, lesson: true })).toBe("practice");
    expect(doorAction({ ...base, phase: "ready", readyLesson: lesson }, nothing)).toBe("lesson");
  });

  it("a check or test she left partway is finished first, even after her one check this session", () => {
    expect(doorAction({ ...check, answered: ["rounding:day0:1"] }, { check: true, lesson: true })).toBe("check");
  });

  it("a lesson being built, one that failed, or one already had this session never blocks practice", () => {
    expect(doorAction({ ...base, phase: "building" }, nothing)).toBe("practice");
    expect(doorAction({ ...base, phase: "not-ready" }, nothing)).toBe("practice");
    expect(doorAction({ ...base, phase: "ready", readyLesson: lesson }, { check: false, lesson: true })).toBe("practice");
    expect(doorAction({ ...base, phase: "building", practice: false }, nothing)).toBe("wait");
  });

  it("with nothing left the door sleeps; with practice open it keeps glowing", () => {
    expect(tutorDoorLook({ ...base, phase: "complete" }, { check: true, lesson: true })).toBe("glowing");
    expect(tutorDoorLook({ ...base, phase: "waiting", practice: false }, nothing)).toBe("sleeping");
    expect(tutorDoorLook({ ...check, practice: false }, { check: true, lesson: false })).toBe("sleeping");
  });

  it("an urgent homework focus keeps one visit per session", () => {
    const urgent = { ...base, urgent: true, practice: false, phase: "ready" as const, bonusId: "u1-1", lessonUrl: "/lesson" };
    expect(doorAction(urgent, nothing)).toBe("lesson");
    expect(doorAction(urgent, { check: false, lesson: true })).toBe("none");
  });
});

type Reply = { status?: number; body: Record<string, unknown> };
function stubPractice(view: Record<string, unknown>, answers: Reply[], firstSet = { setId: "s1", index: 0, total: 10, marks: [] as boolean[], item: item(1, "Round 67 to the nearest ten.") }) {
  const sent: Array<{ url: string; body: any }> = [];
  let current = view;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    sent.push({ url, body: init?.body ? JSON.parse(String(init.body)) : null });
    if (url.endsWith("/set/answer")) { const next = answers.shift() ?? { status: 500, body: { error: "none left" } }; return new Response(JSON.stringify(next.body), { status: next.status ?? 200 }); }
    if (url.endsWith("/set")) return new Response(JSON.stringify({ set: firstSet, meter: base.meter }), { status: 200 });
    if (/\/(door-opened|show-seen)$/.test(url)) return new Response("{}", { status: 200 });
    return new Response(JSON.stringify({ ...base, ...current }), { status: 200 });
  }));
  return { sent, set: (next: Record<string, unknown>) => { current = next; } };
}

async function openDoor() {
  const tap = await screen.findByRole("button", { name: "tutor door" });
  await act(async () => { fireEvent.click(tap); });
}
const type = async (digits: string) => {
  for (const digit of digits) fireEvent.click(screen.getByRole("button", { name: digit }));
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Done" })); });
};

describe("a practice set on her screen", () => {
  it("shows right or wrong after each answer, and the next question only after the save", async () => {
    const next = { setId: "s1", index: 1, total: 10, marks: [false], item: item(2, "Round 83 to the nearest ten.") };
    const { sent } = stubPractice({ phase: "complete" }, [{ body: { correct: false, finished: false, set: next } }, { body: { correct: true, finished: false, set: { ...next, index: 2, marks: [false, true], item: item(3, "Round 12 to the nearest ten.") } } }]);
    const screens: Array<TutorScreen | null> = [];
    const onCompanion = vi.fn();
    render(<BonusLayer childId="practice-child-a" inHallway onCompanion={onCompanion} onScreen={(s) => screens.push(s)} />);
    await openDoor();
    await screen.findByText("Round 67 to the nearest ten.");
    expect(curtains).toHaveLength(1);
    // Her companion has the question (not an answer) on her screen record, and is mute while she studies (owner, 12/19).
    await waitFor(() => expect(screens.at(-1)).toEqual({ stage: "practice", question: "Round 67 to the nearest ten.", answered: 0, total: 10 }));
    expect(onCompanion).toHaveBeenCalledWith(expect.objectContaining({ moment: "check-open" }));
    expect(onCompanion).not.toHaveBeenCalledWith(expect.objectContaining({ moment: "check-closed" }));
    await type("60");
    expect(await screen.findByLabelText("wrong")).toBeTruthy();
    expect(sent.find((row) => row.url.endsWith("/set/answer"))!.body).toEqual({ setId: "s1", itemId: "s1:1", response: "60" });
    await screen.findByText("Round 83 to the nearest ten.", undefined, { timeout: 3000 });
    await waitFor(() => expect(screens.at(-1)).toEqual({ stage: "practice", question: "Round 83 to the nearest ten.", answered: 1, total: 10 }));
    await type("80");
    expect(await screen.findByLabelText("right")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Leave" })).toBeTruthy();
    expect(JSON.stringify(screens)).not.toMatch(/"60"|"80"|response|correct/);
  });

  it("a blank answer is not sent", async () => {
    const { sent } = stubPractice({ phase: "complete" }, []);
    render(<BonusLayer childId="practice-child-b" inHallway onCompanion={vi.fn()} />);
    await openDoor();
    await screen.findByText("Round 67 to the nearest ten.");
    await type("");
    expect(sent.some((row) => row.url.endsWith("/set/answer"))).toBe(false);
    expect(screen.getByText("Round 67 to the nearest ten.")).toBeTruthy();
  });

  it("when the save fails she stays on the question, keeps what she typed, and can send it again", async () => {
    const next = { setId: "s1", index: 1, total: 10, marks: [true], item: item(2, "Round 83 to the nearest ten.") };
    const { sent } = stubPractice({ phase: "complete" }, [{ status: 500, body: { error: "disk" } }, { body: { correct: true, finished: false, set: next } }]);
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(<BonusLayer childId="practice-child-c" inHallway onCompanion={vi.fn()} />);
    await openDoor();
    await screen.findByText("Round 67 to the nearest ten.");
    await type("70");
    await waitFor(() => expect(sent.filter((row) => row.url.endsWith("/set/answer"))).toHaveLength(1));
    expect(screen.getByText("Round 67 to the nearest ten.")).toBeTruthy();
    expect(screen.queryByLabelText("right")).toBeNull();
    expect(screen.getByLabelText("answer").textContent).toBe("70");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Done" })); });
    await screen.findByText("Round 83 to the nearest ten.", undefined, { timeout: 3000 });
  });

  it("a finished set lights the new bar on the stage at once (no big show), and the door stays open for another set", async () => {
    const last = { setId: "s1", index: 9, total: 10, marks: Array(9).fill(true), item: item(10, "Round 67 to the nearest ten.") };
    stubPractice({ phase: "complete" }, [{ body: { correct: true, finished: true, lit: true, before: { ...base.meter, filled: 2 }, meter: { ...base.meter, filled: 3 } } }], last);
    const onCompanion = vi.fn();
    render(<BonusLayer childId="practice-child-d" inHallway onCompanion={onCompanion} />);
    await openDoor();
    await waitFor(() => expect(curtains[0]).toMatchObject({ mode: "reveal", quick: true, filled: 2, total: 5 })); // she has seen the big show: the stage, at once
    await screen.findByText("Round 67 to the nearest ten.");
    await type("70");
    await waitFor(() => expect(curtains[1]).toMatchObject({ mode: "progress", quick: true, filled: 3, total: 5, wrapped: false }), { timeout: 3000 });
    expect(onCompanion).toHaveBeenCalledWith({ moment: "bar", prize: "Lab Prize", filled: 3, total: 5 });
    expect((await screen.findByRole("button", { name: "tutor door" })).getAttribute("data-state")).toBe("glowing");
  });

  it("the fifth bar shows the wrapped prize with the moon, never the win", async () => {
    const last = { setId: "s5", index: 9, total: 10, marks: Array(9).fill(true), item: item(10, "Round 67 to the nearest ten.") };
    stubPractice({ phase: "complete", meter: { ...base.meter, filled: 4 } }, [{ body: { correct: true, finished: true, lit: true, before: { ...base.meter, filled: 4 }, meter: { filled: 5, total: 5, unlocked: false, wrapped: true } } }], last);
    const onCompanion = vi.fn();
    render(<BonusLayer childId="practice-child-e" inHallway onCompanion={onCompanion} />);
    await openDoor();
    await screen.findByText("Round 67 to the nearest ten.");
    await type("70");
    await waitFor(() => expect(curtains[1]).toMatchObject({ mode: "progress", quick: true, filled: 5, wrapped: true }), { timeout: 3000 });
    expect(curtains.some((data) => data.mode === "unlock")).toBe(false);
    expect(onCompanion).toHaveBeenCalledWith({ moment: "wrapped", prize: "Lab Prize", filled: 5, total: 5 });
    expect(onCompanion).not.toHaveBeenCalledWith(expect.objectContaining({ moment: "unlock" }));
  });
});

describe("the curtains", () => {
  it("the big show plays the first time and is then remembered on the server", async () => {
    const { sent } = stubPractice({ phase: "complete", showSeen: false }, []);
    render(<BonusLayer childId="practice-child-f" inHallway onCompanion={vi.fn()} />);
    await openDoor();
    await waitFor(() => expect(curtains[0]).toMatchObject({ mode: "reveal", quick: false }));
    await waitFor(() => expect(sent.find((row) => row.url.endsWith("/show-seen"))?.body).toEqual({ prizeId: "game:lab" }));
  });

  it("a passed test plays the win only when the server says the prize was granted; otherwise a cheer, and the door stays open for her next skill", async () => {
    const items = [{ id: "rounding:mastery-1:1", prompt: "Round 46 to the nearest ten.", transfer: "near" as const }];
    const view = { ...base, practice: false, phase: "check", kind: "mastery", checkpoint: "mastery-1", skill: "rounding", items, meter: { filled: 5, total: 5, unlocked: false, wrapped: false } };
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.endsWith("/answer")) return new Response(JSON.stringify({ saved: true, finished: true, outcome: "passed", unlocked: false, owned: true }), { status: 200 });
      return new Response(JSON.stringify(view), { status: 200 });
    }));
    const onCompanion = vi.fn();
    render(<BonusLayer childId="practice-child-g" inHallway onCompanion={onCompanion} />);
    await openDoor();
    await screen.findByText("Round 46 to the nearest ten.");
    await type("50");
    await waitFor(() => expect(curtains.length).toBeGreaterThanOrEqual(2));
    expect(curtains.some((data) => data.mode === "unlock")).toBe(false);
    expect(onCompanion).not.toHaveBeenCalledWith(expect.objectContaining({ moment: "unlock" }));
    // An honest positive moment: every bar lit, the prize shown as already hers, and her companion told she passed.
    expect(curtains[curtains.length - 1]).toMatchObject({ mode: "cheer", owned: true, filled: 5, total: 5 });
    expect(onCompanion).toHaveBeenCalledWith(expect.objectContaining({ moment: "passed", owned: true }));
    // The pass does not use up her one check this session: her next skill's first check can open, then practice.
    await waitFor(async () => expect((await screen.findByRole("button", { name: "tutor door" })).getAttribute("data-state")).toBe("glowing"));
  });
});

/** One door at a time (door to board, 2026-12-19): her tutor door has the claim through her whole visit, and always gives it back. */
describe("the claim on her doors during a tutor visit", () => {
  const first = "Round 67 to the nearest ten.";
  const visit = async (name: string) => {
    const claim: { current: DoorClaim } = { current: null };
    render(<BonusLayer childId={name} inHallway onCompanion={vi.fn()} doorClaim={claim} />);
    await openDoor();
    return claim;
  };

  it("a practice set holds it, and her way out gives it back", async () => {
    stubPractice({ phase: "complete" }, []);
    const claim = await visit("claim-child-a");
    await screen.findByText(first);
    expect(claim.current).toBe("tutor");
    fireEvent.click(screen.getByRole("button", { name: "Leave" }));
    await waitFor(() => expect(claim.current).toBeNull());
  });

  it("a finished practice set gives it back after its stage", async () => {
    stubPractice({ phase: "complete" }, [{ body: { correct: true, finished: true, lit: true, meter: { ...base.meter, filled: 3 } } }]);
    const claim = await visit("claim-child-b");
    await screen.findByText(first);
    await type("70");
    expect(claim.current).toBe("tutor");
    await waitFor(() => expect(curtains).toHaveLength(2), { timeout: 3000 });
    await waitFor(() => expect(claim.current).toBeNull());
  });

  it("a practice set that cannot open, and a broken curtain, give it back", async () => {
    curtainBroken = true;
    const { set } = stubPractice({ phase: "building", practice: false }, []);
    const claim = await visit("claim-child-c");
    await screen.findByRole("button", { name: "Leave" }); // the broken curtain did not stop her visit
    expect(claim.current).toBe("tutor");
    set({ phase: "waiting", practice: false });
    await waitFor(() => expect(claim.current).toBeNull(), { timeout: 6000 }); // nothing to open: back at her doors
  }, 10_000);

  it("she left a finished set for a subject door: its stage never drops over her trip", async () => {
    stubPractice({ phase: "complete" }, [{ body: { correct: true, finished: true, lit: true, meter: { ...base.meter, filled: 3 } } }]);
    const claim = await visit("claim-child-d");
    await screen.findByText(first);
    const answer = fetch; let reply: () => void = () => {}, asked = false;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (/claim-child-d$/.test(url)) { asked = true; await new Promise<void>((resolve) => { reply = resolve; }); }
      return answer(url, init);
    }));
    await type("70");
    await waitFor(() => expect(asked).toBe(true), { timeout: 3000 });
    fireEvent.click(screen.getByRole("button", { name: "Leave" }));
    await waitFor(() => expect(claim.current).toBeNull());
    claim.current = "subject";
    await act(async () => { reply(); await new Promise((resolve) => setTimeout(resolve, 50)); });
    expect(curtains).toHaveLength(1); // the stage at the door only
    expect(claim.current).toBe("subject");
  });

  it("a check with nothing to draw is no visit: the doors open again", async () => {
    stubPractice({ phase: "check", checkpoint: "day0", skill: "rounding" }, []); // no items
    const claim = await visit("claim-child-e");
    await waitFor(() => expect(curtains).toHaveLength(1));
    await waitFor(() => expect(claim.current).toBeNull(), { timeout: 3000 });
  });
});
