// What her companion is told about this chess game on a call: plain facts from the real board, no advice and no lines.
const NAME = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" };
const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const ORDER = "kqrbnp";

/** `chess` is the chess.js game; `now` is { mode: "ai" | "two", human: "w" | "b", playing, level, lesson? }. */
export function chessFacts(chess, now) {
  if (now.lesson) return [`She is in a chess lesson about the ${now.lesson.name.toLowerCase()}, board ${now.lesson.board} of ${now.lesson.boards}. It is not a game against you.`];
  const moves = chess.history({ verbose: true });
  if (!now.playing && !moves.length) return ["Chess is at its start screen; no game has begun."];
  const two = now.mode === "two";
  const colour = (c) => (c === "w" ? "cream" : "purple");
  const who = (c) => (two ? colour(c) : c === now.human ? "the child" : "you");
  const whose = (c) => (two ? `${colour(c)}'s` : c === now.human ? "the child's" : "your");
  const up = (text) => text[0].toUpperCase() + text.slice(1);
  const other = (c) => (c === "w" ? "b" : "w");
  const pieces = chess.board().flat().filter(Boolean);
  const list = (c) => pieces.filter((p) => p.color === c).sort((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type)).map((p) => `${NAME[p.type]} ${p.square}`).join(", ");
  const points = (c) => pieces.filter((p) => p.color === c).reduce((sum, p) => sum + VAL[p.type], 0);
  const lead = points("w") - points("b"), ahead = lead > 0 ? "w" : "b";
  const turn = chess.turn();
  return [
    two ? "Two people sit at this screen playing each other, cream and purple. The child on this call is most likely one of them; you hear both and cannot tell which spoke. You are not playing; you are watching, and they are in the middle of their game." : `${up(who("w"))} ${who("w") === "you" ? "play" : "plays"} cream, ${who("b")} ${who("b") === "you" ? "play" : "plays"} purple.`,
    chess.isCheckmate() ? `Checkmate: ${who(other(turn))} won.`
      : chess.isGameOver() ? "The game ended in a draw."
        : `It is ${whose(turn)} turn.${chess.isCheck() ? ` ${up(whose(turn))} king is in check.` : ""}`,
    ...moves.slice(-2).reverse().map((m, i) => `${i ? "Before that" : "Last move"}: ${up(who(m.color))} moved a ${NAME[m.piece]} from ${m.from} to ${m.to}${m.captured ? ` and took ${whose(other(m.color))} ${NAME[m.captured]}` : ""}.`),
    lead ? `${up(who(ahead))} ${who(ahead) === "you" ? "are" : "is"} ahead by ${Math.abs(lead)} in piece points.` : "The pieces are even.",
    `${up(whose(now.human))} pieces: ${list(now.human)}.`,
    `${up(whose(other(now.human)))} pieces: ${list(other(now.human))}.`,
  ];
}
