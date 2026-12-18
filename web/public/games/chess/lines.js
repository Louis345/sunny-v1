// Every spoken line in chess, in one place. The game reads its lines from here, and
// scripts that pre-record the voices read the same list, so each line has exactly one recorded clip.
// No line is ever spoken by the browser; a line with no clip shows only its picture bubble.

export const NAME = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" };

export const LINES = {
  intro: {
    p: ["I'm a pawn! I march forward, and I tag pieces on the diagonal!", "Pawn power! One step forward. On my very first move I can take two!"],
    n: ["I'm the knight! I jump in an L shape, right over everybody!", "Boing! Knights hop in an L. Two steps, then one to the side!"],
    b: ["I'm the bishop! I slide on the diagonals, as far as I like!", "Bishops love diagonals. Zoom, zoom, corner to corner!"],
    r: ["I'm the rook! I zoom in straight lines, up, down, and sideways!", "Rook here! Straight lines only. I'm super strong!"],
    q: ["I'm the queen! Straight lines and diagonals. I can go almost anywhere!", "Queen power! I move like a rook and a bishop together!"],
    k: ["I'm the king! One little step at a time. Keep me safe!", "King here! If I get trapped, the game is over. Please protect me!"],
  },
  hop: { p: ["Hup!", "Step!", "Forward!"], n: ["Boing!", "Wheee!", "L jump!"], b: ["Swoosh!", "Zoom!"], r: ["Vroom!", "Coming through!"], q: ["Here I come!", "Ta-da!"], k: ["Step, step.", "Careful now."] },
  tagged: ["Aww, see you later!", "Bench time!", "Good one!", "Oh! You got me!"],
  kidTakes: ["Nice catch!", "Ooh, good one!", "Hey! That was my piece!", "Wow, you tagged it!"],
  compTakes: ["Gotcha! Hee hee.", "Tag! You're out!", "I caught one!"],
  compCheck: ["Check! Your king is in danger. Can you save him?", "Check! Help your king escape!"],
  kidCheck: ["Whoa, check! My king has to run!", "Check! Oh no, my king!"],
  sureWarn: ["Hmm, are you sure? Look at my piece over there!", "Wait, wait! I think I can tag that one. Want to take it back?"],
  danger: (t) => [`Watch out! I can tag your ${NAME[t]}!`, `Psst. Look at your ${NAME[t]}. It's in danger!`],
  start: ["Let's play chess! You're the cream team. You go first! Tap a piece.", "Ready? You're cream, I'm purple. Tap a piece to see where it can go!"],
  startTwo: ["Two players! Cream goes first. I'll cheer for both of you!"],
  win: ["Checkmate! You won! You're amazing!", "Checkmate! You beat me! Great thinking!"],
  lose: ["Checkmate! Good game! Want a rematch?", "Checkmate! That was fun. Let's play again!"],
  draw: ["It's a tie! Nobody can win. Good game!"],
  hint: ["Psst. How about this move?", "Ooh, try this one!"],
  mustSave: ["Your king is in check! Save the king first!", "Help the king first! He's in danger."],
  cantMove: ["That piece is stuck right now. Try another one!"],
  twoTurn: ["Purple's turn!", "Cream's turn!"],
  twoWin: { b: "Checkmate! Purple wins! Great game, both of you!", w: "Checkmate! Cream wins! Great game, both of you!" },
  promoted: "I grew into a queen!",
  kingCheck: "Check! Help me!",
};

// The companion coaches every lesson (lesson lines from the Fable 5.2 version).
export const COACH = {
  r: "This is the rook. It zooms in straight lines. Can you grab all the stars?",
  rook2: "Uh oh, a sleepy pawn is in the way. The rook can't jump. Go around!",
  b: "Meet the bishop. It slides on diagonals, and always stays on the same color.",
  q: "The queen is the strongest piece. She goes straight, and diagonal, as far as she likes!",
  k: "This is the king. He takes one little step, in any direction.",
  n: "The knight jumps in an L shape. Two steps, then one to the side. It can hop right over the pawns!",
  p: "Pawns walk forward. But they capture diagonally! Get to the far side for a surprise.",
  promoted: "Wow! Your pawn turned into a queen!",
  check: "When a piece attacks the king, that's called check. Can you attack my king?",
  checkYes: ["Yes! That's check! My king is under attack.", "Check! Nice one."],
  checkNo: "Hmm, that doesn't attack my king. Try another move!",
  escape: "Now your king is in check! You can move away, block, or capture the attacker.",
  safe: "Phew! Your king is safe again.",
  mate: "Checkmate means the king is attacked, and cannot escape. Find the winning move!",
  mateNext: "Here's another one. Trap my king!",
  mateEscape: "So close! My king can still run away, see? Try again!",
  mateNoCheck: "Remember, first you have to attack the king. Try again!",
  mateYes: ["Checkmate! My king is trapped!", "That's checkmate! You got me!"],
  levelDone: ["You did it!", "Great job!", "Yes! All of them!"],
  sleepy: "Shh, that pawn is sleeping. It can't move today.",
};

// Voices (ElevenLabs). Each piece kind has its own; the companion's lines are recorded in each companion's voice and
// the game plays the set that matches her companion card. A companion with no recorded set uses Elli's.
export const PIECE_VOICE_NAME = { p: "Mimi", n: "Charlie", b: "Dorothy", r: "Josh", q: "Glinda", k: "George" };
export const COMPANION_SETS = ["elli", "matilda"];

/** Where a line's clip lives: voice/<speaker>/<slug>-<hash>.mp3, speaker = a piece kind or a companion set. */
export function clipPath(speaker, text) {
  const slug = text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 36);
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return `voice/${speaker}/${slug}-${h.toString(16)}.mp3`;
}

/** Every line that can be spoken, with who says it. */
export function allLines() {
  const out = [];
  const companionTexts = new Set();
  const addC = (t) => (Array.isArray(t) ? t : [t]).forEach((x) => companionTexts.add(x));
  ["kidTakes", "compTakes", "compCheck", "kidCheck", "sureWarn", "start", "startTwo", "win", "lose", "draw", "hint", "mustSave", "cantMove", "twoTurn"].forEach((k) => addC(LINES[k]));
  ["n", "b", "r", "q"].forEach((t) => addC(LINES.danger(t)));
  addC(Object.values(LINES.twoWin));
  Object.values(COACH).forEach(addC);
  for (const set of COMPANION_SETS) for (const text of companionTexts) out.push({ speaker: set, text });
  for (const t of Object.keys(NAME)) {
    for (const text of [...LINES.intro[t], ...LINES.hop[t], ...LINES.tagged]) out.push({ speaker: t, text });
  }
  out.push({ speaker: "q", text: LINES.promoted });
  out.push({ speaker: "k", text: LINES.kingCheck });
  const seen = new Set();
  return out.filter((row) => { const key = row.speaker + "|" + row.text; if (seen.has(key)) return false; seen.add(key); return true; });
}
