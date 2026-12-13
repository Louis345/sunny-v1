// Gentle chess opponent: small negamax + alpha-beta on chess.js, run off the main thread so the 3D scene never stutters.
// Levels trade depth for noise: level 1 looks one move ahead and is very forgiving, level 3 looks three moves ahead.
import { Chess } from "https://cdn.jsdelivr.net/npm/chess.js@1.4.0/dist/esm/chess.js";

const VAL = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
const LEVELS = {
  1: { depth: 1, noise: 220 },
  2: { depth: 2, noise: 70 },
  3: { depth: 3, noise: 12 },
  hint: { depth: 3, noise: 0 },
};
const MATE = 100000;
const MAX_NODES = 200000; // bounded search: never let a deep position freeze the worker
let nodes = 0;

const center = (f, r) => 3.5 - Math.max(Math.abs(f - 3.5), Math.abs(r - 3.5)); // 0 edge .. 3 middle
const sqName = (i) => "abcdefgh"[i & 15] + (8 - (i >> 4));

// Search runs on chess.js internals (0x88 board, _moves/_makeMove/_undoMove): the public API builds move
// notation for every move and costs ~2 ms per node, which made the 3-star level think for 10+ seconds.
function evalWhite(ch) {
  let s = 0;
  const b = ch._board;
  for (let i = 0; i < 128; i++) {
    if (i & 0x88) { i += 7; continue; }
    const p = b[i];
    if (!p) continue;
    const f = i & 15, rank = 7 - (i >> 4);
    let v = VAL[p.type];
    if (p.type === "n" || p.type === "b") v += center(f, rank) * 10;
    else if (p.type === "p") v += (p.color === "w" ? rank - 1 : 6 - rank) * 7 + (f >= 2 && f <= 5 ? center(f, rank) * 5 : 0);
    else if (p.type === "q") v += center(f, rank) * 3;
    else if (p.type === "k") v -= center(f, rank) * 6;
    s += p.color === "w" ? v : -v;
  }
  return s;
}

const mvv = (m) => (m.captured ? VAL[m.captured] * 10 - VAL[m.piece] : 0) + (m.promotion ? 800 : 0);
const ordered = (moves) => moves.sort((a, b) => mvv(b) - mvv(a));

function search(ch, depth, alpha, beta, ply) {
  nodes++;
  if (depth === 0 || nodes > MAX_NODES) return (ch._turn === "w" ? 1 : -1) * evalWhite(ch);
  const moves = ch._moves({ legal: true });
  if (moves.length === 0) return ch._isKingAttacked(ch._turn) ? -MATE + ply : 0;
  let best = -Infinity;
  for (const m of ordered(moves)) {
    ch._makeMove(m);
    const score = -search(ch, depth - 1, -beta, -alpha, ply + 1);
    ch._undoMove();
    if (score > best) best = score;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
  }
  return best;
}

self.onmessage = ({ data }) => {
  const { id, fen, level } = data;
  const t0 = performance.now();
  try {
    const cfg = LEVELS[level] ?? LEVELS[1];
    const ch = new Chess(fen);
    const moves = ordered(ch._moves({ legal: true }));
    if (!moves.length) { self.postMessage({ id, move: null }); return; }
    nodes = 0;
    let best = null, bestScore = -Infinity;
    for (const m of moves) {
      ch._makeMove(m);
      // Always take a mate in one, even at level 1, so the game can end; noise only blurs ordinary moves.
      const mateNow = ch._isKingAttacked(ch._turn) && ch._moves({ legal: true }).length === 0;
      let score = mateNow ? MATE : -search(ch, cfg.depth - 1, -Infinity, Infinity, 1);
      ch._undoMove();
      if (!mateNow) score += (Math.random() * 2 - 1) * cfg.noise;
      if (score > bestScore) { bestScore = score; best = m; }
    }
    self.postMessage({ id, move: { from: sqName(best.from), to: sqName(best.to), promotion: best.promotion }, ms: Math.round(performance.now() - t0), nodes });
  } catch (err) {
    self.postMessage({ id, move: null, error: String(err) });
  }
};
