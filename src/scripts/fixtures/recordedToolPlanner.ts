import { getLearningCycle } from "../../engine/learningCycleRepository";
import { readDoorRequest } from "./plannerDoorRequest";
import { recordedCount } from "./recordedIntake";

/** What the robot knows about its run, and what it saw at the provider boundary. */
export type RecordedToolLab = {
  root: string; childId: string; homeworkId: string; words: string[]; missedWords: string[];
  requests: any[]; teachingBoards: number; decisions: number;
  /** Order one next-board step for every built-in the menu offers, instead of the robot's three. */
  everyBuiltIn?: boolean;
  /** Write one new explainer page for two missed words on the next board. */
  newExplainer?: boolean;
};

/** One recorded Planner, artist and next-board Planner at the Anthropic client boundary. It answers
 * each real tool conversation the way the model would, using only what the request offers (its tool
 * names, pick-lists and Sunny's own tool results), so the real handlers, checks and receipts all run at $0.
 * A request it does not recognise fails the run: no paid call can hide behind the robot. */
/** A small game the builder could have made: one word at a time, opened through the contract, typed and reported. */
export const RECORDED_SPELLING_GAME = `<!doctype html><html><head><title>Recorded game</title></head><body data-sunny-no-help><p id="clue">Spell the word Elli says.</p><input id="box" data-testid="generated-game-input" aria-label="Spell it"><script>
const words = window.GAME_PARAMS.words; let i = 0;
window.openSpellingItem(words[i], "Word 1 of " + words.length);
document.getElementById("box").addEventListener("change", event => { const typed = event.target.value.trim();
  window.fireAttemptEvent({ domain: "spelling", target: words[i], attemptedValue: typed, correct: typed.toLowerCase() === words[i] });
  event.target.value = ""; i += 1;
  if (i < words.length) window.openSpellingItem(words[i], "Word " + (i + 1) + " of " + words.length); else { window.reportStep("done", "All answered."); window.sendNodeComplete({ completed: true }); } });
</script></body></html>`;

export function recordedToolReply(lab: RecordedToolLab, request: any): any {
  lab.requests.push(structuredClone(request));
  // REL-01: the request offers four doors; the robot reads their actions, the opening's allowed values and the history
  // ids it looked up, and calls each action through its door.
  const conv = readDoorRequest(request);
  const names = conv.names;
  const properties = (name: string) => conv.properties(name) ?? {};
  const offered = (name: string, field: string): string[] => conv.offered(name, field);
  const message = (calls: Array<{ name: string; input: unknown }>) => ({ id: `recorded-${lab.requests.length}`, type: "message", role: "assistant", model: request.model,
    stop_reason: "tool_use", stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 },
    content: calls.map((call, index) => ({ type: "tool_use", id: `tool-${lab.requests.length}-${index}`, ...conv.call(call.name, withNoEncounter(call)) })) });
  // A request with history lists: the robot looks them up first, as the model does.
  const looks = conv.lookFirst();
  if (looks.length && (names.includes("decide") || names.includes("add_activity"))) return { ...message([]), content: looks.map((call, index) => ({ type: "tool_use", id: `tool-${lab.requests.length}-${index}`, ...call })) };
  const turn = conv.turn;
  const results: any[] = conv.results;
  // Like the real Planner, fill the required encounter field with "none" when the tool offers Quest or Boss.
  const withNoEncounter = (call: { name: string; input: any }) => call.name === "add_step" && properties("add_step")?.encounter && !("encounter" in call.input) ? { ...call.input, encounter: "none" } : call.input;
  const pick = (values: string[], wanted: string) => { const value = values.find(row => row === wanted || row.endsWith(wanted)); if (!value) throw new Error(`recorded_planner_offer_missing:${wanted} offered=${values.join(",")}`); return value; };

  // Discovery intake: the assigned words, then the hidden-word radar that finds her starting point.
  if (names.includes("record_words")) return message([
    { name: "record_words", input: { words: lab.words.map(word => ({ word, page_number: 1 })), uncertainty: [], source_notes: [] } },
    { name: "choose_discovery", input: { action: "select", instrument: pick(offered("choose_discovery", "instrument"), "independent_spelling_discovery"), check_words: [...lab.words], reason: "Independent recall shows where she starts.",
      evidence_ids: offered("choose_discovery", "evidence_ids").slice(0, 1), uncertainty: ["One occasion."], next_evidence_needed: ["Independent recall of each word."] } },
    { name: "finish_intake", input: { title: "School spelling", portal_label: "Word Check", endpoint_label: "Finish" } },
    ...recordedCount(/School test: (\d{4}-\d{2}-\d{2})/.exec(JSON.stringify(request.messages?.[0] ?? ""))?.[1]),
  ]);

  // The map artist submits without placing stops, so each board is drawn on the plain layout.
  if (names.includes("submit_board")) return message([{ name: "submit_board", input: { whatISee: "A simple trail.", pattern: "plain trail", rationale: "Recorded artist." } }]);

  // Teaching board: two practice routes for the missed words, then a fresh check of every word.
  if (names.includes("add_activity")) {
    const activities = offered("add_activity", "activity");
    const rows = [
      { activity: pick(activities, "word-radar:visible_read"), role: "practice", words: lab.missedWords, title: "Recall Practice" },
      { activity: pick(activities, "letter-rush:read-and-race"), role: "practice", words: lab.missedWords, title: "Letter Rush" },
      { activity: pick(activities, "word-radar:partial_visual_recall"), role: "practice", words: lab.missedWords, title: "Sound Steps" },
      { activity: pick(activities, "word-radar:hidden_word_recall"), role: "fresh_checkpoint", words: lab.words, title: "Recall Checkpoint" },
    ];
    if (turn === 0) { lab.teachingBoards += 1; return message(rows.map(input => ({ name: "add_activity", input: { ...input, story: `Story: ${input.title}`, picture: `Picture: ${input.title}` } }))); }
    const ids: string[] = results.map(row => row.activity_id).filter(Boolean);
    if (ids.length !== rows.length) throw new Error(`recorded_planner_expected_activity_ids:${JSON.stringify(results)}`);
    const evidence = offered("predict", "evidence_ids").slice(0, 1);
    const predict = (activity_id: string, checkpoint: boolean) => ({ name: "predict", input: { activity_id, expected_accuracy_min: checkpoint ? 0.5 : 0.6, expected_accuracy_max: 1, confidence: 0.5,
      reason: "Focused practice on the clean misses.", uncertainty: "One immediate occasion.", support_criteria: "Most missed words recalled.", revise_criteria: "Mixed recall.", falsify_criteria: "No improvement.",
      evidence_ids: evidence, max_delay_days: 7 } });
    return message([
      ...ids.map((id, index) => predict(id, index === 3)),
      { name: "set_order", input: { opening: [], closing: [ids[3]] } },
      { name: "add_choice", input: { purpose: "How do you want to practice?", label: "Choose your path", options: [
        { label: "Speed It", hypothesis: "Fast practice keeps her engaged.", ids: [ids[0], ids[1]] },
        { label: "Slow Steps", hypothesis: "Partial cues build recall.", ids: [ids[2]] },
      ] } },
      { name: "finish_board", input: { title: "Spelling Practice", endpoint_label: "Finish", single_path_reason: "",
        plan_theory: { hypothesis: "Practice on the clean misses may improve immediate independent recall.", evidence_summary: evidence, intervention: "Two practice routes, then a fresh check.",
          support_criteria: ["Missed words recalled."], revise_criteria: ["Mixed recall."], falsify_criteria: ["No improvement."] }, review_questions: [] } },
    ]);
  }

  // Next board: re-run the Speed route and the final check; after that board, wait for graded work.
  if (names.includes("decide")) {
    if (turn === 0) lab.decisions += 1;
    const decide = (status: string, action: string) => ({ name: "decide", input: { status, reason: "From her recorded answers.", progression_action: pick(offered("decide", "progression_action"), action),
      preserve: [], change: [], test_next: [], next_evidence_required: ["Independent recall."], prediction_evaluation_ids: offered("decide", "prediction_evaluation_ids"), revised_hypothesis: "",
      // A new question offers the experiment (owner 2026-11-24); a frozen older one asks for the self-review.
      ...(properties("decide").experiment ? { experiment: { trying: "This board.", why: "From her answers.", conclusion_on_last: "From the ledger.", experience_bet: { plays_every_stop: 0.7, comes_back: 0.6, why: "She finished her last boards." } } } : {}),
      ...(properties("decide").self_review ? { self_review: { what_i_tried: "From my journal.", what_happened: "From her track record.", why: "From her answers.", what_i_keep: "What worked.", what_i_change_now: "This board." } } : {}),
      // REL-01: a new question's academic board carries a forecast.
      ...(properties("decide").school_test_forecast && action !== "await_calibration" ? { school_test_forecast: properties("decide").school_test_forecast.type === "array"
        ? offered("add_step", "words").slice(0, 1).map(word => ({ word, chance: 0.6, why: "From her recorded answers." })) : { min: 0.5, max: 0.8, why: "From her recorded answers." } } : {}) } });
    if (lab.decisions > 1) return message([decide("inconclusive", "await_calibration"), { name: "finish_board", input: { title: "Waiting", endpoint_label: "Finish", single_path_reason: "Awaiting graded work." } }]);
    if (turn === 0) {
      const cycle = getLearningCycle(lab.childId, lab.homeworkId, { rootDir: lab.root })!;
      const builtIns = offered("add_step", "built_in");
      const step = (title: string) => {
        const node = cycle.nodes.find(row => row.title === title && builtIns.includes(row.nodeId));
        if (!node) throw new Error(`recorded_planner_built_in_missing:${title} offered=${builtIns.join(",")}`);
        return { name: "add_step", input: { built_in: node.nodeId, words: [], title: `${title} Again`, purpose: "Practice again.", story: `Story: ${title} Again`, picture: `Picture: ${title} Again` } };
      };
      if (lab.everyBuiltIn) return message([decide("revised", "generate_support"), ...builtIns.map((built_in, index) => ({ name: "add_step", input: { built_in,
        // A re-run takes all of its own words; a fresh game from the menu practices her missed words.
        words: cycle.nodes.some(node => node.nodeId === built_in) ? [] : [...new Set(cycle.nodes.flatMap(node => Object.values(node.evidenceContract.spellingItems ?? {})).filter(item => lab.missedWords.includes(item.word)).map(item => item.wordId))],
        title: `Again ${index + 1}`, purpose: "Practice again.", story: `Story: Again ${index + 1}`, picture: `Picture: Again ${index + 1}` } }))]);
      if (lab.newExplainer) {
        const [first, second] = lab.missedWords;
        const row = (text: string) => ({ text, chunks: [text.slice(0, 2), text.slice(2)], spoken_chunks: [text.slice(0, 2), text.slice(2)], focus_chunk: text.slice(2), tip: `Listen for ${text.slice(2)}.` });
        return message([decide("revised", "generate_support"), { name: "add_explainer", input: { title: "New Clues", story: "Story: New Clues", picture: "Picture: New Clues", topic: "A new pattern", learning_goal: "Spot the pattern.", misconception: "She spells what she hears.",
          strategy: { title: "Find the tricky part", steps: ["Say the word.", "Find the tricky part."] }, words: [row(first), row(second)],
          check: { target_word: first, prompt: "Which part is tricky?", options: [{ label: first.slice(2), correct: true }, { label: first.slice(0, 2), correct: false }] } } }]);
      }
      // The first step is a fresh game from the menu, so the robot plays one the board set up new.
      const missed = [...new Set(cycle.nodes.flatMap(node => Object.values(node.evidenceContract.spellingItems ?? {})).filter(item => lab.missedWords.includes(item.word)).map(item => item.wordId))];
      const fresh = { name: "add_step", input: { built_in: pick(builtIns, "word-radar:visible_read"), words: missed, title: "Fresh Radar", purpose: "Practice the missed words.", story: "Story: Fresh Radar", picture: "Picture: Fresh Radar" } };
      return message([decide("revised", "generate_support"), fresh, step("Letter Rush"), step("Recall Checkpoint")]);
    }
    // The Planner's one look at its board: the recorded Planner is content with what it built.
    if (results.some(row => row.board_as_served)) return message([{ name: "finish_board", input: { title: "Next Practice", endpoint_label: "Finish", single_path_reason: "One path re-runs what she practiced." } }]);
    const steps: string[] = results.map(row => row.step_id).filter(Boolean);
    return message([{ name: "set_order", input: { opening: steps, closing: [] } },
      { name: "finish_board", input: { title: "Next Practice", endpoint_label: "Finish", single_path_reason: "One path re-runs what she practiced." } }]);
  }
  // Sunny's spelling builder asks for one game with no tools: a recorded game that opens every word through the contract.
  if (!names.length && /^Build one spelling game/.test(String(request.messages?.[0]?.content ?? ""))) {
    return { id: `recorded-game-${lab.requests.length}`, type: "message", role: "assistant", model: request.model, stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: "text", text: RECORDED_SPELLING_GAME }] };
  }
  throw new Error(`recorded_planner_unscripted_request:${names.join(",") || "no_tools"}`);
}
