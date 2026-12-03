import { describe, expect, it } from "vitest";
import { CALL_LINE, applyVariant, tryDifference, tryDifferenceFact, variantSpeechRate, namesWord, scoreStuckReply, stuckTurns, summarizeStuck, type StuckCase } from "./stuck";

// Invented words and lines only: real moments live in the private evals folder, never in the repo.
const LIST = ["lantern", "garden", "harvest"];
const base = { item: "lantern", kind: "Spelling" as const, listWords: LIST, priorReplies: [], childLine: "help me", expects: null };

describe("stuck-moment scorer", () => {
  it("hears a word said outright, rebuilt from chunks, or spelled letter by letter", () => {
    expect(namesWord("The word is garden.", "garden")).toBe(true);
    expect(namesWord("Say it with me: gar-DEN.", "garden")).toBe(true);
    expect(namesWord("So it's g-a-r-d-e-n.", "garden")).toBe(true);
    expect(namesWord("One piece at a time: GAR... then DEN.", "garden")).toBe(true);
    expect(namesWord("The garden gate is open.", "gardener")).toBe(false);
    expect(namesWord("Listen to the middle sound again.", "garden")).toBe(false);
  });

  it("fails the right-word rule only when she coaches another list word and never the one playing", () => {
    expect(scoreStuckReply({ ...base, reply: "You need the D in the middle: gar-DEN." }).rightWord).toBe(0);
    expect(scoreStuckReply({ ...base, reply: "It is not garden. The word is lantern." }).rightWord).toBe(1);
    // Naming another word to rule it out is not coaching it (first live run, 12/2).
    expect(scoreStuckReply({ ...base, reply: "This is a new word, not garden anymore. Listen again." }).rightWord).toBe(1);
    expect(scoreStuckReply({ ...base, reply: "Listen once more, then try the ending." }).rightWord).toBe(1);
    expect(scoreStuckReply({ ...base, kind: "Math", item: "7 + 5", reply: "Count on from seven." }).rightWord).toBeNull();
  });

  it("checks that the reply points at her real error, from the answer key's own words", () => {
    const twoT = { any: ["two t", "double t"] };
    expect(scoreStuckReply({ ...base, reply: "There are TWO T's in the middle.", expects: twoT }).namesHerError).toBe(1);
    expect(scoreStuckReply({ ...base, reply: "Which part is running away?", expects: twoT }).namesHerError).toBe(0);
    expect(scoreStuckReply({ ...base, reply: "Did you swap b and d?", expects: { all: ["b", "d"] } }).namesHerError).toBe(1);
    expect(scoreStuckReply({ ...base, reply: "Look at the b again.", expects: { all: ["b", "d"] } }).namesHerError).toBe(0);
    expect(scoreStuckReply({ ...base, reply: "The word is lantern.", expects: { mustSay: ["lantern"] } }).namesHerError).toBe(1);
    expect(scoreStuckReply({ ...base, reply: "First try 8 + 2.", kind: "Math", item: "8 + 9 + 2", expects: { any: ["8 + 2"] } }).namesHerError).toBe(1);
    // A contraction is a word: "Let's" does not name the letter S.
    expect(scoreStuckReply({ ...base, reply: "Let's look at the ending.", expects: { any: ["s"] } }).namesHerError).toBe(0);
    expect(scoreStuckReply({ ...base, reply: "That S keeps sneaking in.", expects: { any: ["s"] } }).namesHerError).toBe(1);
    expect(scoreStuckReply({ ...base, reply: "Anything at all." }).namesHerError).toBeNull();
  });

  it("marks a long reply and repeated advice, and reports a whole word spelled aloud", () => {
    const long = Array.from({ length: 30 }, (_, i) => `w${i}`).join(" ");
    expect(scoreStuckReply({ ...base, reply: long }).short).toBe(0);
    expect(scoreStuckReply({ ...base, reply: "Look at the ending." }).short).toBe(1);
    const advice = "Look up top and copy the glowing letters onto your plank.";
    expect(scoreStuckReply({ ...base, reply: `Okay. ${advice}`, priorReplies: [advice] }).noRepeat).toBe(0);
    expect(scoreStuckReply({ ...base, reply: "The middle sound is a T.", priorReplies: [advice] }).noRepeat).toBe(1);
    // The same advice in new words is still a repeat.
    const reworded = "That's fine! Glance above your plank, the letters are glowing up top, so copy them down.";
    expect(scoreStuckReply({ ...base, reply: reworded, priorReplies: [advice] }).noRepeat).toBe(0);
    expect(scoreStuckReply({ ...base, reply: "It goes l-a-n-t-e-r-n." }).spelledWholeWord).toBe(true);
    expect(scoreStuckReply({ ...base, reply: "The word is lantern." }).spelledWholeWord).toBe(false);
  });
});

describe("stuck-moment what-if", () => {
  const request = { system: "She talks fast. She likes jokes.", context: "[Board]\nOne try so far." };

  it("leaves the request alone when there is no what-if", () => {
    expect(applyVariant(request, null)).toEqual(request);
  });

  it("swaps text in her instructions and adds one fact to her context", () => {
    const changed = applyVariant(request, { name: "brief", swaps: [{ find: "She talks fast.", replace: "She says little." }], contextFact: "[Parent note] Slow works." });
    expect(changed.system).toBe("She says little. She likes jokes.");
    expect(changed.context).toBe("[Board]\nOne try so far.\n\n[Parent note] Slow works.");
  });

  it("refuses a swap whose text is no longer in her instructions, so a stale what-if never runs as a no-op", () => {
    expect(() => applyVariant(request, { name: "stale", swaps: [{ find: "She whispers.", replace: "x" }] })).toThrow(/stale.*She whispers/);
  });

  it("adds the context fact only on turns with enough wrong tries, when the what-if asks for that", () => {
    const stuckOnly = { name: "stuck-only", contextFact: "[Stuck moment]", contextFactAfterMisses: 2 };
    expect(applyVariant(request, stuckOnly, null, 1).context).toBe(request.context);
    expect(applyVariant(request, stuckOnly, null, 2).context).toBe(`${request.context}\n\n[Stuck moment]`);
    // No count given is no wrong tries: chat and first tries never see it.
    expect(applyVariant(request, stuckOnly).context).toBe(request.context);
    // Without the option the fact rides on every turn, as before.
    expect(applyVariant(request, { name: "always", contextFact: "[Note]" }, null, 0).context).toBe(`${request.context}\n\n[Note]`);
    expect(() => applyVariant(request, { name: "zero", contextFact: "[Note]", contextFactAfterMisses: 0 })).toThrow(/zero.*1 or more/);
  });

  it("replays at normal pace unless the what-if says a pace is already saved for the child, within the product's range", () => {
    expect(variantSpeechRate(null)).toBe(1);
    expect(variantSpeechRate({ name: "plain" })).toBe(1);
    expect(variantSpeechRate({ name: "slow", speechRate: 0.85 })).toBe(0.85);
    expect(() => variantSpeechRate({ name: "crawl", speechRate: 0.5 })).toThrow(/crawl.*0\.7.*1\.2/);
  });

  it("works out, letter by letter, how a try differs from the word", () => {
    expect(tryDifference("lamtern", "lantern")).toEqual(['letter 3 of the word is "n"; she typed "m" there']);
    expect(tryDifference("lantrn", "lantern")).toEqual(['letter 5 of the word, "e", is missing from her try']);
    expect(tryDifference("lanttern", "lantern")).toEqual(['her try has an extra "t" after letter 3 of the word ("n")']);
    expect(tryDifference("elantern", "lantern")).toEqual(['her try has an extra "e" before the first letter of the word']);
    expect(tryDifference("Lamtrn ", "lantern")).toHaveLength(2);
    // The same word, or a try too far away to describe letter by letter, gives nothing.
    expect(tryDifference("lantern", "lantern")).toBeNull();
    expect(tryDifference("harvest", "lantern")).toBeNull();
    expect(tryDifference("", "lantern")).toBeNull();
  });

  it("turns her latest wrong try into one fact, and only when the what-if asks for it", () => {
    const answers = [{ value: "lantrn", correct: false }, { value: "lamtern", correct: false }];
    const fact = tryDifferenceFact(answers, "lantern");
    expect(fact).toContain('"lamtern"');
    expect(fact).toContain('letter 3 of the word is "n"; she typed "m" there');
    expect(fact).not.toContain("missing");
    expect(tryDifferenceFact([], "lantern")).toBeNull();
    expect(tryDifferenceFact([{ value: "harvest", correct: false }], "lantern")).toBeNull();
    const request = { system: "She likes jokes.", context: "[Board]" };
    expect(applyVariant(request, { name: "diff", tryDifference: true, contextFact: "[Parent note]" }, fact).context).toBe(`[Board]\n\n${fact}\n\n[Parent note]`);
    expect(applyVariant(request, { name: "plain" }, fact).context).toBe("[Board]");
  });
});

describe("stuck-moment turns", () => {
  const spoke: StuckCase = { id: "s1", kind: "Spelling", item: "lantern", elliSpoke: true, setup: "Bridge game.", steps: [
    { who: "typed", text: "lantrn", ok: false },
    { who: "ila", text: "Can you help me?" },
    { who: "elli", text: "Look at the ending." },
    { who: "typed", text: "lantrn", ok: false },
    { who: "elli", text: "One letter is missing before the R." },
    { who: "typed", text: "lantern", ok: true },
  ] };
  const silent: StuckCase = { id: "q1", kind: "Spelling", item: "garden", elliSpoke: false, setup: "Bridge game.", steps: [
    { who: "typed", text: "gardn", ok: false },
    { who: "room", text: "The room was talking about dinner." },
    { who: "game", text: "Gar-DEN." },
    { who: "typed", text: "gardin", ok: false },
    { who: "typed", text: "garden", ok: true },
    { who: "silent", text: "Elli said nothing." },
  ] };

  it("replays each real reply with what came before it", () => {
    const turns = stuckTurns(spoke);
    expect(turns).toHaveLength(2);
    expect(turns[0]).toMatchObject({ caseId: "s1", turn: 1, called: false, childLine: "Can you help me?", answers: [{ value: "lantrn", correct: false }], priorReplies: [], actualReply: "Look at the ending." });
    // Her second reply answered no words of hers, so the replay calls her.
    expect(turns[1]).toMatchObject({ turn: 2, called: true, priorReplies: ["Look at the ending."], priorChildLines: ["Can you help me?"], actualReply: "One letter is missing before the R." });
    expect(turns[1].answers).toHaveLength(2);
  });

  it("calls her once in a silent moment, after the second miss, and never shows her the later right answer", () => {
    const turns = stuckTurns(silent);
    expect(turns).toHaveLength(1);
    expect(turns[0]).toMatchObject({ caseId: "q1", turn: 1, called: true, actualReply: null, gameSaid: ["Gar-DEN."] });
    expect(turns[0].answers.map((answer) => answer.value)).toEqual(["gardn", "gardin"]);
    expect(turns[0].childLine).toBe(CALL_LINE);
  });

  it("gives a speed game, which saves no wrong letters, one turn with no answers", () => {
    const speed: StuckCase = { id: "r1", kind: "Spelling", item: "harvest", elliSpoke: false, setup: "Speed typing.", game: "letter-rush", steps: [
      { who: "note", text: "Wrong 3 times." }, { who: "typed", text: "harvest", ok: true }, { who: "silent", text: "Elli said nothing." }] };
    expect(stuckTurns(speed)).toMatchObject([{ caseId: "r1", called: true, answers: [], actualReply: null }]);
  });

  it("adds up pass rates and leaves unscored rules out", () => {
    const rows = [
      scoreStuckReply({ ...base, reply: "Look at the ending." }),
      scoreStuckReply({ ...base, reply: "gar-DEN, with a D.", expects: { any: ["two t"] } }),
    ];
    const total = summarizeStuck(rows);
    expect(total.replies).toBe(2);
    expect(total.rightWord).toEqual({ pass: 1, of: 2 });
    expect(total.namesHerError).toEqual({ pass: 0, of: 1 });
    expect(total.short).toEqual({ pass: 2, of: 2 });
    expect(total.medianWords).toBeGreaterThan(0);
  });
});
