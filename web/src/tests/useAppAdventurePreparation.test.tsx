import { act, fireEvent, render, renderHook, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { boardReadyRaiseHand, useAppAdventurePreparation, type PreparationSurface } from "../components/AdventurePreparation/useAppAdventurePreparation";
import type { GenerationStatus } from "../hooks/useAdaptiveMathGenerationRefresh";

const packet = { activeSessionPlan: { domain: "spelling", nodePlan: [{ targets: ["night", "light"] }], adventureBoard: { nodes: [{ id: "a", kind: "activity", activityId: "word-radar" }, { id: "b", kind: "activity", activityId: "letter-rush" }] } } } as never;
const status = (phase: string, nodes: Array<[string, string]>): GenerationStatus => ({ phase, updatedAt: `${phase}:${nodes.join()}`, startedAt: new Date().toISOString(), nodes: nodes.map(([nodeId, s]) => ({ nodeId, status: s })) });

function setup(initial: { surface: PreparationSurface; status: GenerationStatus | null }) {
  const sendMessage = vi.fn(), onFinish = vi.fn(), checkNow = vi.fn();
  const hook = renderHook((props: { surface: PreparationSurface; status: GenerationStatus | null }) => useAppAdventurePreparation({
    ...props, packet, childId: "lab", homeworkId: "hw", finished: false, checkNow, onFinish, sendMessage,
  }), { initialProps: initial });
  const events = () => sendMessage.mock.calls.map(call => (call[1] as { event: { type: string; payload: Record<string, unknown> } }).event);
  const spoken = () => events().filter(event => event.type === "narration_request").map(event => event.payload.text);
  const stateUpdates = () => events().filter(event => event.type === "game_state_update").map(event => event.payload);
  return { ...hook, spoken, stateUpdates, onFinish };
}

describe("useAppAdventurePreparation", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date("2026-10-07T21:00:00.000Z")); });
  afterEach(() => { vi.useRealTimers(); });

  it("carries saved evaluation marks through to loading cards for all ten words", () => {
    const results = Array.from({ length: 10 }, (_, i) => ({ display: `word${i}`, correct: i % 2 === 0 }));
    const { result } = renderHook(() => useAppAdventurePreparation({
      surface: "chapter", packet: { activeSessionPlan: { domain: "spelling", nodePlan: [{ targets: results.map(item => item.display) }] }, spellingEvaluationResults: results } as never,
      childId: "lab", homeworkId: "hw", status: null, finished: false,
      checkNow: vi.fn(), onFinish: vi.fn(), sendMessage: vi.fn(),
    }));
    render(<>{result.current.screen}</>);
    expect(screen.getAllByRole("button", { name: /Hear word/ })).toHaveLength(10);
    expect(screen.getByRole("button", { name: "Hear word0 — Correct" })).toHaveTextContent("✓");
    expect(screen.getByRole("button", { name: "Hear word9 — To practise" })).toHaveTextContent("✕");
  });

  // Owner 2026-11-12: "it just shows spelling, but we should just show math... their progress, what they worked on."
  // The same waiting screen shows a finished math board: each problem as her answer with a check or a cross, the
  // problem read aloud on tap, and "New!" where she fixed a first miss.
  it("shows a finished math board's problems as her answers", () => {
    const math = { activeSessionPlan: { domain: "math" }, mathBoardResults: { "hw:board:3": [
      { display: "7", spoken: "42 stickers, 6 on each sheet. How many sheets?", firstTry: false, correct: true },
      { display: "8", spoken: "56 apples in 8 bags. How many in each bag?", firstTry: true, correct: false },
    ] } };
    const sendMessage = vi.fn();
    const { result } = renderHook(() => useAppAdventurePreparation({
      surface: "chapter", packet: math as never, childId: "lab", homeworkId: "hw", finishedBoardId: "hw:board:3",
      status: status("successor_preparing", []), finished: false, checkNow: vi.fn(), onFinish: vi.fn(), sendMessage,
    }));
    render(<>{result.current.screen}</>);
    expect(screen.getByRole("button", { name: "Hear 7 — Correct" })).toHaveTextContent("New!");
    expect(screen.getByRole("button", { name: "Hear 8 — To practise" })).toHaveTextContent("✕");
    expect(result.current.waiting?.step).toBe("You did it! Let me look at all your answers.");
    fireEvent.click(screen.getByRole("button", { name: "Hear 7 — Correct" }));
    expect(JSON.stringify(sendMessage.mock.calls)).toContain("42 stickers, 6 on each sheet. How many sheets?");
  });

  // 2026-11-15 (Ila): a problem she got right with a hint showed no mark at all. Right with help is still right, and
  // the card says she had help, with a picture, not words.
  it("marks a problem she got right with help as right, with a helper badge", () => {
    const math = { activeSessionPlan: { domain: "math" }, mathBoardResults: { "hw:board:5": [
      { display: "36", spoken: "Problem", firstTry: false, correct: true, helped: true },
      { display: "26", spoken: "Problem two", firstTry: false, correct: false, helped: true },
    ] } };
    const { result } = renderHook(() => useAppAdventurePreparation({
      surface: "chapter", packet: math as never, childId: "lab", homeworkId: "hw", finishedBoardId: "hw:board:5",
      status: status("successor_preparing", []), finished: false, checkNow: vi.fn(), onFinish: vi.fn(), sendMessage: vi.fn(),
    }));
    render(<>{result.current.screen}</>);
    const right = screen.getByRole("button", { name: "Hear 36 — Correct with help" });
    expect(right).toHaveTextContent("✓");
    expect(right.querySelector("[data-helped]")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Hear 26 — To practise" })).toHaveTextContent("✕");
  });

  // 2026-11-15 (owner, approved mock): the finished-board screen is a report card: her answers grouped honestly (on her
  // own, fixed it, with help, still growing) and her on-her-own count against the board before.
  it("groups her answers like a report card and shows her progress since the last board", () => {
    const math = { activeSessionPlan: { domain: "math" }, mathBoardResults: {
      "hw:board:4": [{ display: "60", spoken: "a", firstTry: true, correct: true, own: true }],
      "hw:board:5": [
        { display: "70", spoken: "b", firstTry: true, correct: true, own: true },
        { display: "500", spoken: "c", firstTry: true, correct: true, own: true },
        { display: "36", spoken: "d", firstTry: false, correct: true },
        { display: "50", spoken: "e", firstTry: true, correct: true, helped: true },
        { display: "45", spoken: "f", firstTry: false, correct: false },
      ] } };
    const { result } = renderHook(() => useAppAdventurePreparation({
      surface: "chapter", packet: math as never, childId: "lab", homeworkId: "hw", finishedBoardId: "hw:board:5",
      status: status("successor_preparing", []), finished: false, checkNow: vi.fn(), onFinish: vi.fn(), sendMessage: vi.fn(),
    }));
    render(<>{result.current.screen}</>);
    const group = (name: string) => screen.getByTestId(`ap-group-${name}`);
    expect(within(group("own")).getAllByRole("button").map(card => card.textContent)).toEqual([expect.stringContaining("70"), expect.stringContaining("500")]);
    expect(within(group("fixed")).getByRole("button").textContent).toContain("36");
    expect(within(group("helped")).getByRole("button").textContent).toContain("50");
    expect(within(group("growing")).getByRole("button").textContent).toContain("45");
    expect(screen.queryByTestId("ap-group-practised")).toBeNull();
    expect(screen.queryByTestId("ap-progress")).toBeNull();
  });

  // 2026-12-08 (owner, approved ticket docs/tickets/growth-flower-ticket.md): the "✓ 1 → 2" line becomes a flower that
  // grows from her own right answers toward a goal outline. The record decides its height, droop and bloom.
  describe("growth flower", () => {
    const board = [
      { display: "70", spoken: "b", firstTry: true, correct: true, own: true },
      { display: "36", spoken: "d", firstTry: false, correct: true },
      { display: "50", spoken: "e", firstTry: true, correct: true, helped: true },
      { display: "45", spoken: "f", firstTry: false, correct: false },
    ];
    const open = (growthFlower?: unknown) => {
      const math = { activeSessionPlan: { domain: "math" }, mathBoardResults: { "hw:board:5": board }, ...(growthFlower ? { growthFlower } : {}) };
      const hook = renderHook(() => useAppAdventurePreparation({
        surface: "chapter", packet: math as never, childId: "lab", homeworkId: "hw", finishedBoardId: "hw:board:5",
        status: status("successor_preparing", []), finished: false, checkNow: vi.fn(), onFinish: vi.fn(), sendMessage: vi.fn(),
      }));
      render(<>{hook.result.current.screen}</>);
      return hook;
    };

    it("grows from where it was before this board, one drop per answer on her own (helped and missed send none)", () => {
      open({ progress: 0.6, bloom: false, thirst: 0, beforeByBoard: { "hw:board:5": 0.4 } });
      const flower = screen.getByTestId("growth-flower");
      expect(flower.dataset.before).toBe("0.4");
      expect(flower.dataset.height).toBe("0.6");
      expect(screen.getAllByTestId("growth-drop")).toHaveLength(2);
    });

    it("tells Elli how the flower is doing, as a fact for her own words", () => {
      const { result } = open({ progress: 0.6, bloom: false, thirst: 1, beforeByBoard: {} });
      expect(result.current.waiting?.detail).toContain("Her growth flower is thirsty");
    });

    it("still shows the report card when there is no flower record", () => {
      open();
      expect(screen.queryByTestId("growth-flower")).toBeNull();
      expect(screen.getByTestId("ap-cards")).toBeInTheDocument();
    });
  });

  // 2026-11-01 Ila finished her board and nothing happened: the next board was ready but her screen still said done.
  describe("when she finishes a board", () => {
    const finished = { activeSessionPlan: { domain: "spelling", nodePlan: [{ targets: ["mailbox", "moonlight"] }] },
      spellingEvaluationResults: [{ display: "mailbox", correct: false }, { display: "moonlight", correct: true }],
      spellingBoardResults: [{ display: "mailbox", firstTry: false, correct: true }, { display: "moonlight", firstTry: true, correct: false }] };
    const open = (over: Partial<Parameters<typeof useAppAdventurePreparation>[0]> = {}) => {
      const onFinish = vi.fn(), onReveal = vi.fn();
      const hook = renderHook((props: { surface: PreparationSurface; status: GenerationStatus | null }) => useAppAdventurePreparation({
        ...props, packet: finished as never, childId: "lab", homeworkId: "hw", finishedBoardId: "hw:board:2", finished: false,
        checkNow: vi.fn(), onFinish, onReveal, sendMessage: vi.fn(), ...over,
      }), { initialProps: { surface: "chapter" as PreparationSurface, status: status("successor_preparing", []) } });
      return { ...hook, onFinish, onReveal };
    };

    it("shows her latest try and marks the words she got that she missed at the start", () => {
      const { result } = open();
      render(<>{result.current.screen}</>);
      expect(screen.getByRole("button", { name: /Hear mailbox — Correct/ })).toHaveTextContent("New!");
      expect(screen.getByRole("button", { name: /Hear moonlight — To practise/ })).not.toHaveTextContent("New!");
      expect(result.current.waiting?.detail ?? "").toContain("New since her first try: mailbox.");
    });

    // BUGS.md S23: a missed word shows what she typed with the cross, never the right spelling with a cross.
    it("shows her own spelling on a missed word, and still reads the right word aloud", () => {
      const { result } = open({ packet: { ...finished, spellingBoardResults: [{ display: "mailbox", firstTry: false, correct: true }, { display: "moonlight", firstTry: false, correct: false, typed: "monelite" }] } as never });
      render(<>{result.current.screen}</>);
      const missed = screen.getByRole("button", { name: /Hear moonlight/ });
      expect(missed).toHaveTextContent("monelite");
      expect(missed).not.toHaveTextContent("moonlight");
    });

    it("opens again after the Discovery screen was already used on this homework", async () => {
      const { result, rerender } = renderHook(({ finishedBoardId }) => useAppAdventurePreparation({
        surface: "chapter", packet: finished as never, childId: "lab", homeworkId: "hw", finishedBoardId, status: status("successor_preparing", []),
        finished: false, checkNow: vi.fn(), onFinish: vi.fn(), sendMessage: vi.fn(),
      }), { initialProps: { finishedBoardId: null as string | null } });
      await act(async () => { await vi.advanceTimersByTimeAsync(20_000); });
      rerender({ finishedBoardId: "hw:board:2" });
      const view = render(<>{result.current.screen}</>);
      expect(view.container.querySelector(".ap-root")).toHaveAttribute("data-state", "look");
    });

    // The robot caught this: a next board published before she left her last game skipped her results entirely.
    it("shows her results first even when the next board is already published", async () => {
      const hook = open();
      hook.rerender({ surface: null, status: status("successor_published", [["n1", "ready"]]) });
      await act(async () => { await vi.advanceTimersByTimeAsync(7_000); });
      const view = render(<>{hook.result.current.screen}</>);
      expect(view.container.querySelector(".ap-root")).toHaveAttribute("data-state", "look");
      expect(screen.getByText("You did it!")).toBeTruthy();
      view.unmount();
      await act(async () => { await vi.advanceTimersByTimeAsync(20_000); });
      render(<>{hook.result.current.screen}</>);
      expect(screen.getByRole("button", { name: "Let's go!" })).toBeTruthy();
    });

    it("keeps the New! mark on the words she can tap while the map is being built", async () => {
      const hook = open();
      await act(async () => { await vi.advanceTimersByTimeAsync(20_000); });
      render(<>{hook.result.current.screen}</>);
      expect(screen.getByRole("button", { name: /Hear mailbox/ })).toHaveTextContent("New!");
    });

    // 2026-11-01: a session ended on this screen and the server log could not say which button ended it.
    it("tells the server which button she tapped", async () => {
      const sendMessage = vi.fn();
      const exits = () => sendMessage.mock.calls.map(call => (call[1] as { event: { type: string; payload: { button: string } } }).event).filter(event => event.type === "preparation_exit").map(event => event.payload.button);
      const stopping = open({ sendMessage });
      await act(async () => { await vi.advanceTimersByTimeAsync(20_000); });
      let view = render(<>{stopping.result.current.screen}</>);
      fireEvent.click(screen.getByRole("button", { name: "Stop for now" }));
      expect(exits()).toEqual(["stop_for_now"]);
      await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
      view.unmount();
      view = render(<>{stopping.result.current.screen}</>);
      fireEvent.click(screen.getByRole("button", { name: "Bye for now" }));
      expect(exits()).toEqual(["stop_for_now", "bye_for_now"]);
      view.unmount();
      sendMessage.mockClear();
      const ready = open({ sendMessage, childId: "other" });
      ready.rerender({ surface: null, status: status("successor_published", [["n1", "ready"]]) });
      await act(async () => { await vi.advanceTimersByTimeAsync(20_000); });
      view = render(<>{ready.result.current.screen}</>);
      fireEvent.click(screen.getByRole("button", { name: "Save for next time" }));
      fireEvent.click(screen.getByRole("button", { name: "Let's go!" }));
      expect(exits()).toEqual(["save_for_next_time", "lets_go"]);
    });

    it("gives her two choices once the next map is ready: play it now, or save it for next time", async () => {
      const hook = open();
      hook.rerender({ surface: null, status: status("successor_published", [["n1", "ready"]]) });
      await act(async () => { await vi.advanceTimersByTimeAsync(20_000); });
      const view = render(<>{hook.result.current.screen}</>);
      expect(view.container.querySelector(".ap-root")).toHaveAttribute("data-state", "ready");
      fireEvent.click(screen.getByRole("button", { name: "Save for next time" }));
      expect(hook.onFinish).toHaveBeenCalledOnce();
      expect(hook.onReveal).not.toHaveBeenCalled();
      view.unmount();
      const again = open({ childId: "other" });
      again.rerender({ surface: null, status: status("successor_published", [["n1", "ready"]]) });
      await act(async () => { await vi.advanceTimersByTimeAsync(20_000); });
      render(<>{again.result.current.screen}</>);
      fireEvent.click(screen.getByRole("button", { name: "Let's go!" }));
      expect(again.onReveal).toHaveBeenCalledOnce();
    });
  });

  it("does not restart review on equivalent packet refreshes or mark a later held screen", async () => {
    const sendMessage = vi.fn();
    const makePacket = () => ({ activeSessionPlan: { domain: "spelling", nodePlan: [{ targets: ["night", "light"] }] },
      spellingEvaluationResults: [{ display: "night", correct: true }, { display: "light", correct: false }, { display: "old-word", correct: false }],
    });
    const { result, rerender } = renderHook(({ surface, packet }) => useAppAdventurePreparation({
      surface, packet: packet as never, childId: "lab", homeworkId: "hw", status: status("board_generating", []),
      finished: false, checkNow: vi.fn(), onFinish: vi.fn(), sendMessage,
    }), { initialProps: { surface: "chapter" as PreparationSurface, packet: makePacket() } });
    const view = render(<>{result.current.screen}</>);
    expect(screen.queryByRole("button", { name: /old-word/ })).toBeNull();
    for (let i = 0; i < 7; i++) {
      await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
      rerender({ surface: "chapter", packet: makePacket() });
    }
    view.rerender(<>{result.current.screen}</>);
    expect(view.container.querySelector(".ap-root")).toHaveAttribute("data-state", "plan");
    view.unmount();
    const held = renderHook(() => useAppAdventurePreparation({ surface: "held", packet: makePacket() as never,
      childId: "other", homeworkId: "hw", status: status("board_generating", []), finished: false,
      checkNow: vi.fn(), onFinish: vi.fn(), sendMessage: vi.fn(),
    }));
    render(<>{held.result.current.screen}</>);
    expect(screen.getByRole("button", { name: "Hear night" })).not.toHaveTextContent("✓");
  });

  // Human-caught 2026-10-07: Ila asked Elli what was happening while this
  // screen was visible, but Elli still answered from Word Radar context. The
  // preparation tests only asserted fixed narration, so the missing live
  // context bridge was invisible to the lab.
  it("keeps Elli grounded in the visible preparation phase and real progress", async () => {
    // The waiting screen describes itself through the kiosk's one screen report, never its own message.
    const { result, rerender, stateUpdates } = setup({ surface: "chapter", status: null });
    expect(result.current.waiting).toMatchObject({ step: "You did it! Let me look at all your words.", ready: 0, total: 0 });

    await act(async () => { await vi.advanceTimersByTimeAsync(8000); });
    rerender({ surface: "chapter", status: status("board_generating", [["a", "ready"], ["b", "preparing"]]) });
    expect(result.current.waiting).toMatchObject({ step: "I'm building your games. One is ready!", ready: 1, total: 2 });
    expect(stateUpdates()).toEqual([]);
  });

  // Human-caught 2026-10-07: Elli promised "a few more seconds" while the
  // backend was paused. The bridge exposed the phase but not elapsed time or
  // the fact that remaining time was unknown, so the lab never challenged the
  // unsupported estimate.
  it("gives Elli elapsed time and forbids invented completion estimates", async () => {
    const startedAt = new Date(Date.now() - 2 * 60_000).toISOString();
    const paused = { ...status("needs_attention", []), startedAt, error: "provider_unavailable" };
    const { result } = setup({ surface: "held", status: paused });
    expect(result.current.waiting).toMatchObject({ step: "Your words are saved. Building is paused." });
    expect(result.current.waiting?.detail).toContain("Elapsed: 2 min so far.");
    expect(result.current.waiting?.detail).toContain("Remaining time is not known.");
  });

  it("uses visual state updates without automatic fixed loading narration", async () => {
    const { result, rerender, spoken } = setup({ surface: "chapter", status: null });
    await act(async () => { await vi.advanceTimersByTimeAsync(8000); });
    rerender({ surface: "chapter", status: status("board_generating", [["a", "ready"], ["b", "preparing"]]) });
    expect(spoken()).toEqual([]);
    expect(result.current.waiting).toMatchObject({ ready: 1, total: 2 });
  });

  it("offers the fully verified board after Discovery and reveals it only on request", async () => {
    const { result, rerender, spoken } = setup({ surface: "chapter", status: null });
    expect(result.current.screen).not.toBeNull();
    expect(spoken()).toEqual([]);
    await act(async () => { await vi.advanceTimersByTimeAsync(8000); });
    expect(spoken()).toEqual([]);
    rerender({ surface: "chapter", status: status("board_generating", [["a", "preparing"], ["b", "preparing"]]) });
    expect(spoken()).toEqual([]);
    // Completion is not an instruction to end the child's session.
    rerender({ surface: null, status: status("board_ready", [["a", "ready"], ["b", "ready"]]) });
    expect(result.current.screen).not.toBeNull();
    expect(spoken()).toEqual([]);
    const { unmount } = render(<>{result.current.screen}</>);
    expect(screen.queryByText("Ready next time")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Let's go!" }));
    unmount();
    rerender({ surface: null, status: status("board_ready", [["a", "ready"], ["b", "ready"]]) });
    expect(result.current.screen).toBeNull();
  });

  it("resumes a building map next session and reveals it once with Let's go", () => {
    const { result, rerender, spoken } = setup({ surface: "held", status: null });
    expect(result.current.screen).toBeNull();
    rerender({ surface: "held", status: status("board_generating", [["a", "ready"], ["b", "preparing"]]) });
    expect(spoken()).toEqual([]);
    rerender({ surface: null, status: status("board_ready", [["a", "ready"], ["b", "ready"]]) });
    expect(spoken()).toEqual([]);
    const { unmount } = render(<>{result.current.screen}</>);
    fireEvent.click(screen.getByRole("button", { name: "Let's go!" }));
    unmount();
    rerender({ surface: null, status: status("board_ready", [["a", "ready"], ["b", "ready"]]) });
    expect(result.current.screen).toBeNull();
  });

  // Oct 20: Saori's active spelling practice was replaced in Elli's context
  // by a hidden preparation screen. The lab checked reveal, but never let
  // status/time updates continue after reveal as they do in a live session.
  it("stops publishing preparation context after the child reveals the board", async () => {
    const { result, rerender, stateUpdates } = setup({ surface: "chapter", status: null });
    await act(async () => { await vi.advanceTimersByTimeAsync(8000); });
    const ready = status("board_ready", [["a", "ready"], ["b", "ready"]]);
    rerender({ surface: null, status: ready });
    expect(result.current.waiting).toMatchObject({ step: "Your map is ready. Let's go!" });
    expect(stateUpdates()).toEqual([]);
    const view = render(<>{result.current.screen}</>);
    fireEvent.click(screen.getByRole("button", { name: "Let's go!" }));
    view.unmount();
    const publishedBeforePlay = stateUpdates().length;

    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    rerender({ surface: null, status: { ...ready, startedAt: new Date().toISOString() } });

    expect(result.current.screen).toBeNull();
    expect(result.current.waiting).toBeNull();
    expect(stateUpdates()).toHaveLength(publishedBeforePlay);
  });

  it("stops on request, then ends the session only on Bye for now", () => {
    const { result, onFinish } = setup({ surface: "chapter", status: null });
    const first = render(<>{result.current.screen}</>);
    fireEvent.click(screen.getByRole("button", { name: /stop for now/i }));
    expect(onFinish).not.toHaveBeenCalled();
    first.unmount();
    render(<>{result.current.screen}</>);
    fireEvent.click(screen.getByRole("button", { name: /bye for now/i }));
    expect(onFinish).toHaveBeenCalledTimes(1);
  });

  it("waits for canonical publication before offering reveal, even when all artifacts are ready", () => {
    const {result, rerender} = setup({surface:"held",status:status("board_generating",[["a","ready"],["b","ready"]])});
    const first = render(<>{result.current.screen}</>);
    expect(screen.queryByRole("button",{name:"Let's go!"})).toBeNull();
    first.unmount();
    rerender({surface:null,status:status("board_ready",[["a","ready"],["b","ready"]])});
    render(<>{result.current.screen}</>);
    expect(screen.getByRole("button",{name:"Let's go!"})).toBeTruthy();
  });

  // 2026-10-22 human catch: a timer counted from yesterday's Planner decision over a finished board.
  it("offers a published next board with Let's go and no elapsed timer, even from yesterday", () => {
    const yesterday = new Date(Date.now() - 1395 * 60_000).toISOString();
    const { result, rerender } = setup({ surface: "held", status: { phase: "successor_preparing", updatedAt: yesterday, startedAt: yesterday, nodes: [] } });
    rerender({ surface: null, status: { phase: "successor_published", updatedAt: yesterday, startedAt: yesterday, nodes: [] } });
    render(<>{result.current.screen}</>);
    expect(screen.getByRole("button", { name: "Let's go!" })).toBeTruthy();
    expect(screen.queryByText(/min/)).toBeNull();
  });

  // 2026-11-12 Ila (AI-caught in the log): she tapped "Stop for now" 11 s into the waiting screen while board 3 was
  // still being built, then stayed on "You can go. I'll finish it for next time" for 35 minutes. Board 3 was
  // published at 21:13, but the stop card ignored it, so nothing opened. Why a human would catch it: a child sat in
  // front of a finished board. Why the logs missed it: the screen kept reporting "waiting" and nothing measured how
  // long. Why the lab missed it: stop was tested only on an already-ready board (declining it, below).
  // BUGS.md S46 (owner + kiosk screenshot, 2026-11-20 02:03-02:20 UTC): board 9 was published and the screen said
  // "Your map is ready", but the kiosk's copy of the board still marked a game as building, so Let's go did nothing
  // for 17 minutes ("I press crazy"). Why the human caught it: she pressed and nothing happened. Why the logs missed
  // it: the dead press logged only in the browser console. Why the lab missed it: Let's go was tested only with a
  // board copy that already agreed with the server.
  it("never ignores Let's go: a stale board copy is refreshed, and the board opens once it is current", () => {
    const sendMessage = vi.fn(), onReveal = vi.fn(), onRefresh = vi.fn(), checkNow = vi.fn();
    const building = status("successor_preparing", [["a", "ready"], ["b", "preparing"]]);
    const published = status("successor_published", [["a", "ready"], ["b", "ready"]]);
    const { result, rerender } = renderHook((props: { surface: PreparationSurface; status: GenerationStatus }) => useAppAdventurePreparation({
      surface: props.surface, status: props.status, packet, childId: "ila", homeworkId: "hw", finished: false,
      checkNow, onFinish: vi.fn(), onReveal, onRefresh, sendMessage,
    }), { initialProps: { surface: "held" as PreparationSurface, status: building } });
    rerender({ surface: null, status: published });
    // The server says published; the kiosk's board copy still marks a game as building.
    rerender({ surface: "held", status: published });
    const view = render(<>{result.current.screen}</>);
    fireEvent.click(screen.getByRole("button", { name: "Let's go!" }));
    view.unmount();
    expect(onRefresh).toHaveBeenCalledOnce();
    expect(checkNow).toHaveBeenCalledOnce();
    expect(sendMessage.mock.calls.map(call => (call[1] as { event: { payload: { button?: string } } }).event.payload.button)).toContain("lets_go_waiting");
    expect(onReveal).not.toHaveBeenCalled();
    rerender({ surface: null, status: published });
    expect(onReveal).toHaveBeenCalledOnce();
    rerender({ surface: null, status: published });
    expect(onReveal).toHaveBeenCalledOnce();
  });

  it("offers a board that is published after she tapped Stop while it was still being built", () => {
    const { result, rerender } = setup({ surface: "held", status: status("board_generating", [["a", "ready"], ["b", "preparing"]]) });
    const first = render(<>{result.current.screen}</>);
    fireEvent.click(screen.getByRole("button", { name: /stop for now/i }));
    first.unmount();
    rerender({ surface: null, status: status("board_ready", [["a", "ready"], ["b", "ready"]]) });
    render(<>{result.current.screen}</>);
    expect(screen.getByRole("button", { name: "Let's go!" })).toBeTruthy();
    expect(result.current.waiting?.step).toBe("Your map is ready. Let's go!");
    expect(result.current.readyAt).toEqual(expect.any(Number));
  });

  it("never offers Let's go on a finished math board before the next board is published", () => {
    const math = { activeSessionPlan: { domain: "math", adventureBoard: { nodes: [{ id: "a", kind: "activity" }] } }, mathBoardResults: {} };
    const { result } = renderHook(() => useAppAdventurePreparation({
      surface: null, packet: math as never, childId: "lab", homeworkId: "hw", finishedBoardId: "hw:board:2",
      status: status("successor_preparing", []), finished: false, checkNow: vi.fn(), onFinish: vi.fn(), sendMessage: vi.fn(),
    }));
    act(() => { vi.advanceTimersByTime(20_000); });
    render(<>{result.current.screen}</>);
    expect(screen.queryByRole("button", { name: "Let's go!" })).toBeNull();
    expect(result.current.readyAt).toBeNull();
  });

  it("raises Elli's hand once when the board becomes ready, with no scripted words", () => {
    expect(boardReadyRaiseHand("ila", null)).toBeNull();
    expect(boardReadyRaiseHand("ila", 1234)).toEqual(expect.objectContaining({
      type: "check_back_in", childId: "ila", timestamp: 1234, payload: { how: "raise_hand", why: "her next map is ready" },
    }));
  });

  it("allows declining a completed board without revealing it", () => {
    const {result,rerender,onFinish} = setup({surface:"held",status:status("board_generating",[["a","ready"],["b","preparing"]])});
    rerender({surface:null,status:status("board_ready",[["a","ready"],["b","ready"]])});
    const first=render(<>{result.current.screen}</>);
    fireEvent.click(screen.getByRole("button",{name:/stop for now/i}));
    first.unmount();
    render(<>{result.current.screen}</>);
    expect(screen.queryByRole("button",{name:"Let's go!"})).toBeNull();
    expect(onFinish).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button",{name:/bye for now/i}));
    expect(onFinish).toHaveBeenCalledTimes(1);
  });
});
