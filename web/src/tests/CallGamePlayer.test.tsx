import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CallGamePlayer } from "../components/CallGamePlayer";

// Owner 2026-11-12: "FaceTime is still extremely buggy." In a call, Space Invaders sat on "Waiting for Sunny to start
// your reward" forever: it starts only on a {type:"start"} message, and the call's game frame never sent one (the
// board's Canvas does). Asteroid and Space Frogger listen for the same message. Why the human caught it: the game
// never moved. Why logs missed it: nothing logged the frame load. Why the lab missed it: no test opened a call game.
const GAME = { gameId: "space-invaders", name: "Space Invaders", icon: "👾", file: "space-invaders.html" };

it("starts the game it opens, with her name and her companion's", () => {
  render(<CallGamePlayer game={GAME} childId="ila" childName="Ila" companionName="Elli" onBack={vi.fn()} />);
  const frame = screen.getByTitle("Space Invaders") as HTMLIFrameElement;
  expect(frame.getAttribute("src")).toBe("/games/space-invaders.html?child=ila");
  const post = vi.spyOn(frame.contentWindow!, "postMessage");
  fireEvent.load(frame);
  expect(post).toHaveBeenCalledTimes(1);
  expect(post).toHaveBeenCalledWith({ type: "start", childName: "Ila", companionName: "Elli", config: {} }, "*");
});

it("goes back to the game list", () => {
  const onBack = vi.fn();
  render(<CallGamePlayer game={GAME} childId="ila" childName="Ila" companionName="Elli" onBack={onBack} />);
  fireEvent.click(screen.getByRole("button", { name: "Back to games" }));
  expect(onBack).toHaveBeenCalledTimes(1);
});

// BUGS.md S5 (AI-caught in a browser check): "Back to games" floated over the game frame and covered the score row.
// Every arcade game draws its HUD across the top (Space Invaders spans the full width), so no corner is safe; the
// button gets its own bar outside the game frame. Why logs missed it: layout is not logged. Why the lab missed it:
// tests only clicked the button, never checked that it sits outside the frame.
it("keeps the back button off the game, in its own bar", () => {
  render(<CallGamePlayer game={GAME} childId="ila" childName="Ila" companionName="Elli" onBack={vi.fn()} />);
  const button = screen.getByRole("button", { name: "Back to games" });
  const frame = screen.getByTitle("Space Invaders");
  for (let el: HTMLElement | null = button; el && !el.contains(frame); el = el.parentElement) {
    expect(el.style.position).not.toBe("absolute");
  }
  expect(button.compareDocumentPosition(frame) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

// CHESS-01 (owner 2026-12-09): chess takes over the whole screen in a call, with the companion in 3D at the table, and
// the call comes back when the game is done. A full-screen game is drawn on the page itself (not inside the call's
// tray), and its finished game returns to the call on its own.
const CHESS = { gameId: "chess", name: "Chess", icon: "♟️", file: "chess.html", fullScreen: true };

it("opens a full-screen game over the whole call, outside the tray", () => {
  const { container } = render(<div data-testid="tray"><CallGamePlayer game={CHESS} childId="demo-child" childName="Kid" companionName="Elli" onBack={vi.fn()} /></div>);
  const frame = screen.getByTitle("Chess");
  expect(container.contains(frame)).toBe(false);
  let layer: HTMLElement | null = frame;
  while (layer && layer.style.position !== "fixed") layer = layer.parentElement;
  expect(layer?.style.inset).toBe("0px");
  expect(screen.getByRole("button", { name: "Back to games" })).toBeTruthy();
});

it("returns to the call by itself when a full-screen game is finished", () => {
  vi.useFakeTimers();
  const onFinished = vi.fn();
  render(<CallGamePlayer game={CHESS} childId="demo-child" childName="Kid" companionName="Elli" onBack={vi.fn()} onFinished={onFinished} />);
  const frame = screen.getByTitle("Chess") as HTMLIFrameElement;
  window.dispatchEvent(new MessageEvent("message", { data: { type: "game_complete", payload: {} }, source: frame.contentWindow }));
  expect(onFinished).not.toHaveBeenCalled(); // her end screen shows first
  vi.advanceTimersByTime(8000);
  expect(onFinished).toHaveBeenCalledTimes(1);
  vi.useRealTimers();
});

it("ignores a finished message from any other frame", () => {
  vi.useFakeTimers();
  const onFinished = vi.fn();
  render(<CallGamePlayer game={CHESS} childId="demo-child" childName="Kid" companionName="Elli" onBack={vi.fn()} onFinished={onFinished} />);
  window.dispatchEvent(new MessageEvent("message", { data: { type: "game_complete", payload: {} }, source: window }));
  vi.advanceTimersByTime(8000);
  expect(onFinished).not.toHaveBeenCalled();
  vi.useRealTimers();
});

// PLAY-01 (owner 2026-12-21: "everything should be recorded"). Chess measures each game and posts it to this player;
// the player only used that message to close itself, so an hour of prize chess left one log line. Each game she plays
// here is now sent to her chart: a finished game with the game's own numbers, a game she leaves early as left.
describe("every game she plays here is recorded", () => {
  const sent = () => (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls
    .filter(([url]) => url === "/api/game-play/demo-child")
    .map(([, init]) => JSON.parse((init as RequestInit).body as string));
  beforeEach(() => { vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response("{}")))); });
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

  it("a finished game is sent once, with the game's own result and where she played it", () => {
    vi.useFakeTimers();
    render(<CallGamePlayer game={CHESS} childId="demo-child" childName="Kid" companionName="Elli" from="prize" onBack={vi.fn()} onFinished={vi.fn()} />);
    const frame = screen.getByTitle("Chess") as HTMLIFrameElement;
    fireEvent.load(frame);
    const result = { completed: true, result: "win", moves: 31, level: 2 };
    window.dispatchEvent(new MessageEvent("message", { data: { type: "node_complete", payload: result }, source: frame.contentWindow }));
    window.dispatchEvent(new MessageEvent("message", { data: { type: "game_complete", payload: result }, source: frame.contentWindow }));
    vi.advanceTimersByTime(8000);
    expect(sent()).toEqual([expect.objectContaining({ gameId: "chess", from: "prize", endedBy: "finished", result })]);
    expect(Date.parse(sent()[0].startedAt)).toBeLessThanOrEqual(Date.parse(sent()[0].endedAt));
  });

  it("leaving before the game ends is sent as left, and only once", () => {
    const { unmount } = render(<CallGamePlayer game={CHESS} childId="demo-child" childName="Kid" companionName="Elli" onBack={vi.fn()} />);
    fireEvent.load(screen.getByTitle("Chess"));
    fireEvent.click(screen.getByRole("button", { name: "Back to games" }));
    unmount();
    expect(sent()).toEqual([expect.objectContaining({ gameId: "chess", from: "call", endedBy: "left" })]);
  });

  it("a game she finished and then left is not sent twice", () => {
    const { unmount } = render(<CallGamePlayer game={GAME} childId="demo-child" childName="Kid" companionName="Elli" onBack={vi.fn()} />);
    const frame = screen.getByTitle("Space Invaders") as HTMLIFrameElement;
    fireEvent.load(frame);
    window.dispatchEvent(new MessageEvent("message", { data: { type: "game_complete", payload: { completed: true } }, source: frame.contentWindow }));
    unmount();
    expect(sent().map(row => row.endedBy)).toEqual(["finished"]);
  });

  it("a message from any other frame is not recorded", () => {
    const { unmount } = render(<CallGamePlayer game={CHESS} childId="demo-child" childName="Kid" companionName="Elli" onBack={vi.fn()} />);
    fireEvent.load(screen.getByTitle("Chess"));
    window.dispatchEvent(new MessageEvent("message", { data: { type: "game_complete", payload: { result: "win" } }, source: window }));
    unmount();
    expect(sent().map(row => row.endedBy)).toEqual(["left"]);
  });
});

// Owner, 2026-12-23: chess covers the call, so it hides her picture and the call's thought bubble. The game shows
// her thinking and talking. Who she is has one source: the child's chart.
it("tells a full-screen game when she thinks and talks, and never who she is", () => {
  const show = (talkPhase: "listening" | "thinking" | "speaking") => <CallGamePlayer game={CHESS} childId="demo-child" childName="Kid" companionName="Melty" talkPhase={talkPhase} onBack={vi.fn()} />;
  const view = render(show("listening"));
  const frame = screen.getByTitle("Chess") as HTMLIFrameElement;
  expect(frame.getAttribute("src")).toBe("/games/chess.html?child=demo-child");
  const post = vi.spyOn(frame.contentWindow!, "postMessage");
  view.rerender(show("thinking"));
  expect(post).toHaveBeenLastCalledWith({ type: "companion_phase", phase: "thinking" }, "*");
  view.rerender(show("speaking"));
  expect(post).toHaveBeenLastCalledWith({ type: "companion_phase", phase: "speaking" }, "*");
});

// 2026-12-24: a full-screen game hides the call's own buttons, so there was no way to mute from inside it.
it("mutes from inside a game, and offers a tap to talk only while her companion is quiet", () => {
  const onToggleMute = vi.fn(), onTalk = vi.fn();
  const player = (hearing: "open" | "quiet" | "asking" | "answering" | "muted") => (
    <CallGamePlayer game={CHESS} childId="demo-child" childName="Kid" companionName="Elli" onBack={vi.fn()} hearing={hearing} onToggleMute={onToggleMute} onTalk={onTalk} />
  );
  const view = render(player("open"));
  expect(screen.queryByRole("button", { name: "Talk to Elli" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Mute" }));
  expect(onToggleMute).toHaveBeenCalledTimes(1);
  view.rerender(player("quiet"));
  fireEvent.click(screen.getByRole("button", { name: "Talk to Elli" }));
  expect(onTalk).toHaveBeenCalledTimes(1);
  // Tapping the companion at the table does the same.
  const frame = screen.getByTitle("Chess") as HTMLIFrameElement;
  window.dispatchEvent(new MessageEvent("message", { source: frame.contentWindow, data: { type: "companion_tapped" } }));
  expect(onTalk).toHaveBeenCalledTimes(2);
  view.rerender(player("asking"));
  expect(screen.getByRole("button", { name: "Talk to Elli" }).getAttribute("aria-pressed")).toBe("true");
  view.rerender(player("muted"));
  expect(screen.queryByRole("button", { name: "Talk to Elli" })).toBeNull();
  expect(screen.getByRole("button", { name: "Unmute" })).toBeTruthy();
});
