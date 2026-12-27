import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CallGamePlayer } from "../components/CallGamePlayer";
import { createShowroomTalkPayload } from "../components/CompanionShowroom";
import { hockeyFacts } from "../games/airHockeyRules";
import { seaFacts } from "../games/seaBattleRules";
// @ts-expect-error the chess page is plain JavaScript
import { chessFacts } from "../../public/games/chess/facts.js";

const SEA = { gameId: "sea-battle", name: "Sea Battle", icon: "⚓︎", file: "sea-battle.html", fullScreen: true };
const tell = (frame: HTMLIFrameElement, payload: unknown) => act(() => { window.dispatchEvent(new MessageEvent("message", { source: frame.contentWindow, data: { type: "game_state_update", payload } })); });

describe("her companion sees the game on the call", () => {
  it("passes on what the game says, and forgets it when the game closes", () => {
    const onFacts = vi.fn();
    const view = render(<CallGamePlayer game={SEA} childId="demo-child" childName="Kid" companionName="Elli" onBack={vi.fn()} onFacts={onFacts} />);
    expect(onFacts).toHaveBeenLastCalledWith({ name: "Sea Battle", fullScreen: true, facts: [] });
    const frame = screen.getByTitle("Sea Battle") as HTMLIFrameElement;
    tell(frame, { progress: "x", companionFacts: ["It is the child's turn to fire."] });
    expect(onFacts).toHaveBeenLastCalledWith({ name: "Sea Battle", fullScreen: true, facts: ["It is the child's turn to fire."] });
    act(() => { window.dispatchEvent(new MessageEvent("message", { source: window, data: { type: "game_state_update", payload: { companionFacts: ["not from this game"] } } })); });
    expect(onFacts).not.toHaveBeenCalledWith(expect.objectContaining({ facts: ["not from this game"] }));
    view.unmount();
    expect(onFacts).toHaveBeenLastCalledWith(null);
  });

  // 2026-12-24: two children shared the screen; their talk was answered as if one child were talking to her.
  it("passes on that two people are playing each other", () => {
    const onFacts = vi.fn();
    render(<CallGamePlayer game={SEA} childId="demo-child" childName="Kid" companionName="Elli" onBack={vi.fn()} onFacts={onFacts} />);
    tell(screen.getByTitle("Sea Battle") as HTMLIFrameElement, { players: 2, companionFacts: ["It is cream's turn."] });
    expect(onFacts).toHaveBeenLastCalledWith({ name: "Sea Battle", fullScreen: true, facts: ["It is cream's turn."], players: 2 });
  });

  it("chess says two are playing only while their game is on the table", () => {
    const game = readFileSync(resolve(__dirname, "../../public/games/chess/game.js"), "utf8");
    expect(game).toMatch(/players: !state\.study && state\.mode === "two" && \$\("start"\)\.classList\.contains\("hidden"\) \? 2 : 1/);
    expect(game.slice(game.indexOf("function goHome"), game.indexOf("function undo"))).toContain("report();");
  });

  it("goes out with what the child says", () => {
    const callGame = { name: "Chess", fullScreen: true, facts: ["The child is in check."] };
    expect(createShowroomTalkPayload({ childId: "demo-child", companionId: "elli", voiceId: "v", showroomTheme: "aurora", question: "hi", callGame }).callGame).toEqual(callGame);
    const page = readFileSync(resolve(__dirname, "../components/CompanionShowroom.tsx"), "utf8");
    expect(page).toMatch(/onFacts=\{/);
    expect(page).toMatch(/callGameRef\.current && \{ callGame: callGameRef\.current \}/);
  });
});

describe("sea battle's facts", () => {
  const sea = { phase: "mine" as const, atHers: { shots: 5, hits: 3, sunk: 1 }, atMine: { shots: 4, hits: 1, sunk: 0 }, last: { by: "child" as const, result: "sunk" as const, size: 3 } };
  it("says whose turn it is, the score and the last shot", () => {
    const text = seaFacts(sea).join(" ");
    expect(text).toContain("child's turn");
    expect(text).toContain("5 shots at your ships: 3 hits, 1 of your 4 ships sunk");
    expect(text).toContain("4 shots at the child's ships: 1 hit, 0 of the child's 4 ships sunk");
    expect(text).toMatch(/Last shot: the child sank your ship of 3 squares/);
  });
  it("a miss passes the turn at once, so she never says it is still hers", () => {
    const missed = seaFacts({ ...sea, phase: "hers", last: { by: "you", result: "miss" } }).join(" ");
    expect(missed).toContain("child's turn");
    expect(missed).not.toContain("It is your turn");
  });
  it("says who won", () => {
    expect(seaFacts({ ...sea, phase: "over", won: true }).join(" ")).toContain("The child won");
    expect(seaFacts({ ...sea, phase: "over", won: false }).join(" ")).toContain("You won");
  });
  it("is fair: it is handed counts, never where a ship is", () => {
    const game = readFileSync(resolve(__dirname, "../games/seaBattle.ts"), "utf8");
    const call = game.match(/seaFacts\(\{[\s\S]*?\}\)/)?.[0] ?? "";
    expect(call).not.toBe("");
    expect(call).not.toMatch(/\bcells\b|\.c\b|\.r\b|\.v\b|\bmine\b|\bhers\b/);
    expect(seaFacts(sea).join(" ")).toContain("You cannot see where the child's ships are");
  });
});

describe("air hockey's facts", () => {
  const score = (child: number, hers: number) => ({ child, hers });
  it("says the score, who is ahead and who scored last, always from the companion's side of the table", () => {
    const text = hockeyFacts({ scene: "play", score: score(2, 1), last: { what: "goal", by: "child" } }).join(" ");
    expect(text).toContain("The child 2, you 1"); expect(text).toContain("The child is ahead by 1");
    expect(text).toContain("The last goal: the child scored on you"); expect(text).toMatch(/first to 5/i);
    const behind = hockeyFacts({ scene: "play", score: score(1, 3), last: { what: "goal", by: "hers" } }).join(" ");
    expect(behind).toContain("You are ahead by 2"); expect(behind).toContain("you scored on the child");
    expect(hockeyFacts({ scene: "play", score: score(2, 2) }).join(" ")).toContain("The score is level");
  });
  it("says a close call, before the game, and who won", () => {
    expect(hockeyFacts({ scene: "play", score: score(0, 0), last: { what: "post", by: "child" } }).join(" ")).toContain("the puck hit the post of your goal");
    expect(hockeyFacts({ scene: "door", score: score(0, 0) }).join(" ")).toContain("has not started");
    expect(hockeyFacts({ scene: "end", score: score(5, 3) }).join(" ")).toContain("The game is over. The child won 5 to 3.");
    expect(hockeyFacts({ scene: "end", score: score(4, 5) }).join(" ")).toContain("The game is over. You won 5 to 4.");
  });
  it("fits what the call keeps, and never claims she sees the puck", () => {
    const facts = hockeyFacts({ scene: "play", score: score(4, 4), last: { what: "goal", by: "child" } });
    expect(facts.length).toBeLessThanOrEqual(12); expect(Math.max(...facts.map((f) => f.length))).toBeLessThanOrEqual(400);
    expect(facts.join(" ")).toMatch(/not told where the puck is/);
  });
});

describe("chess's facts", () => {
  // The page loads chess.js from the web, so this is a stand-in with the same shape; the real one is checked in the browser.
  const play = (moves: string[] = [], end: { check?: boolean; mate?: boolean } = {}) => {
    const at = new Map<string, { square: string; type: string; color: string }>();
    const put = (square: string, type: string, color: string) => at.set(square, { square, type, color });
    [..."rnbqkbnr"].forEach((t, i) => { const f = "abcdefgh"[i]!; put(f + "1", t, "w"); put(f + "2", "p", "w"); put(f + "8", t, "b"); put(f + "7", "p", "b"); });
    const past = moves.map((m) => {
      const from = m.slice(0, 2), to = m.slice(2), p = at.get(from)!, captured = at.get(to)?.type;
      at.delete(from); put(to, p.type, p.color);
      return { color: p.color, piece: p.type, from, to, captured };
    });
    return { board: () => [[...at.values(), null]], history: () => past, turn: () => (past.length % 2 ? "b" : "w"), isCheck: () => Boolean(end.check || end.mate), isCheckmate: () => Boolean(end.mate), isGameOver: () => Boolean(end.mate) };
  };
  it("says who plays which colour, whose turn it is, and the last moves with what they took", () => {
    const text = chessFacts(play(["e2e4", "d7d5", "e4d5"]), { mode: "ai", human: "w", playing: true, level: 1 }).join(" ");
    expect(text).toContain("The child plays cream, you play purple");
    expect(text).toContain("It is your turn");
    expect(text).toContain("The child moved a pawn from e4 to d5 and took your pawn");
    expect(text).toContain("You moved a pawn from d7 to d5");
  });
  it("lists the real pieces, so she never names one that is gone", () => {
    const text = chessFacts(play(["e2e4", "d7d5", "e4d5"]), { mode: "ai", human: "w", playing: true, level: 1 }).join(" ");
    expect(text).toMatch(/Your pieces: [^.]*queen d8/);
    expect(text.match(/Your pieces: ([^.]*)/)![1]).not.toContain("d5");
    expect(text).toContain("The child is ahead by 1");
  });
  it("says check and checkmate", () => {
    expect(chessFacts(play(["e2e4", "f7f6", "d1h5"], { check: true }), { mode: "ai", human: "w", playing: true, level: 1 }).join(" ")).toContain("Your king is in check");
    const mate = chessFacts(play(["f2f3", "e7e5", "g2g4", "d8h4"], { mate: true }), { mode: "ai", human: "w", playing: true, level: 1 }).join(" ");
    expect(mate).toContain("Checkmate: you won");
    expect(mate).not.toContain("turn");
  });
  it("knows a lesson, a game between two people, and the start screen", () => {
    expect(chessFacts(play(), { mode: "ai", human: "w", playing: false }).join(" ")).toContain("start screen");
    const two = chessFacts(play(["e2e4"]), { mode: "two", human: "w", playing: true }).join(" ");
    expect(two).toContain("You are not playing");
    expect(two).not.toContain("your turn");
    expect(two).toContain("The child on this call is most likely one of them");
    const lesson = chessFacts(play(), { mode: "ai", human: "w", playing: false, lesson: { name: "Knight", board: 2, boards: 4 } }).join(" ");
    expect(lesson).toContain("lesson about the knight, board 2 of 4");
  });
});
