import path from "node:path";
import type { AdventureBoardComposition, AdventureJourneyDefinition } from "../../shared/adventureBoardDefinition";
import { DEFAULT_THEME_PRESET, layoutJourney } from "../../shared/boardLayout";
import { readDoorRequest } from "./plannerDoorRequest";

/** Tests draw the next board on the plain layout; the map artist has its own tests. */
export async function plainDraw(journey: AdventureJourneyDefinition): Promise<{ composition: AdventureBoardComposition }> {
  const positions = layoutJourney(journey).positions;
  return { composition: { theme: { background: DEFAULT_THEME_PRESET.background, palette: { ...DEFAULT_THEME_PRESET.palette } },
    portals: journey.portals.map(portal => ({ id: portal.id, position: positions[portal.id] })), edges: journey.edges.map(edge => ({ id: edge.id })) } };
}

type Recorded = { dailyGoal?: { reps: number; why: string }; readyOnPaper?: Array<{ concept: string; chance: number; why: string; proof: string }>; gameNotes?: Array<{ game: string; verdict: string; why: string }>; expectations?: Array<{ item: string; right: boolean }>; progressionAction: string; status: string; reason: string; preserve?: string[]; change?: string[]; testNext?: string[]; nextEvidenceRequired?: string[]; predictionEvaluationIds?: string[]; revisedHypothesis?: string;
  selfReview?: { whatITried: string; whatHappened: string; why: string; whatIKeep?: string; whatIChangeNow: string };
  nextInstruments?: Array<{ nodeId: string; title: string; academicTarget?: string; openingPurpose?: string; encounter?: string; reward?: boolean; creatureEncounter?: { reason: string }; focus?: string; buildFrom?: string; spelling?: { builtInActivityId?: string; wordIds?: string[] } }>;
  boardDefinition?: { title?: string; rootPathId: string; portals: Array<{ id: string; kind: string; activityNodeId?: string }>; paths: Array<{ id: string; portalIds: string[] }>; choices: Array<{ portalId: string; purpose: string; options: Array<{ label: string; hypothesis: string; pathId: string }> }> } };
const last = (id: string) => id.split(":").pop();
let replies = 0;

/** Answers one Planner request the way the model would through the next-board tools, from a
 * recorded decision: decide and add each step, then set the recorded order and choice, and finish.
 * Step IDs come from Sunny's own tool results. A request for the old single form gets the old form. */
export function successorToolReply(recorded: unknown, request: any): any {
  const decision = recorded as Recorded;
  const conv = readDoorRequest(request);
  const message = (content: Array<{ name: string; input: unknown }>) => ({ id: `recorded-tools-${++replies}`, type: "message", role: "assistant", model: request.model, stop_reason: "tool_use", stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 },
    content: content.map((block, index) => ({ type: "tool_use", id: `tool-${replies}-${index}`, ...conv.call(block.name, block.input) })) });
  const names = conv.names;
  if (!names.includes("decide")) return { ...message([]), content: [{ type: "tool_use", id: `tool-${replies}-0`, name: "decide_learning_cycle_progression", input: decision }] };
  // REL-01: the ids from her history are one look away; the recorded Planner reads them first, as the model does.
  const looks = conv.lookFirst();
  if (looks.length) return { ...message([]), content: looks.map((call, index) => ({ type: "tool_use", id: `tool-${replies}-${index}`, ...call })) };
  const schema = (name: string) => conv.properties(name)!;
  const builtIns: string[] = conv.offered("add_step", "built_in");
  const offeredEvaluations: string[] = conv.offered("decide", "prediction_evaluation_ids");
  const cited = (decision.predictionEvaluationIds ?? []).filter(id => offeredEvaluations.includes(id));
  const offeredWords: string[] = conv.offered("add_step", "words");
  // REL-01: a new question's academic board carries a forecast; a recorded decision without one gives a plain one.
  const forecastField = schema("decide").school_test_forecast;
  const forecast = !forecastField || decision.progressionAction === "await_calibration" ? {}
    : { school_test_forecast: forecastField.type === "array" ? offeredWords.slice(0, 1).map(word => ({ word, chance: 0.6, why: "From her recorded answers." })) : { min: 0.5, max: 0.8, why: "From her recorded answers." } };
  const decide = { name: "decide", input: { status: decision.status, reason: decision.reason, progression_action: decision.progressionAction, preserve: decision.preserve ?? [], change: decision.change ?? [],
    test_next: decision.testNext ?? [], next_evidence_required: decision.nextEvidenceRequired ?? [],
    prediction_evaluation_ids: offeredEvaluations.length ? (cited.length ? cited : offeredEvaluations.slice(0, 1)) : [], revised_hypothesis: decision.revisedHypothesis ?? "",
    // Contract 56: a new question asks for the self-review; a recorded decision without one answers with its reason.
    ...(schema("decide").self_review ? { self_review: { what_i_tried: decision.selfReview?.whatITried ?? "Recorded decision.", what_happened: decision.selfReview?.whatHappened ?? decision.reason,
      why: decision.selfReview?.why ?? decision.reason, what_i_keep: decision.selfReview?.whatIKeep ?? "What she enjoyed.", what_i_change_now: decision.selfReview?.whatIChangeNow ?? (decision.change?.join(" ") || "The recorded board.") } } : {}),
    // Owner 2026-11-24: a new question offers the experiment; a recorded decision's self-review answers it.
    ...(schema("decide").experiment ? { experiment: { trying: decision.selfReview?.whatIChangeNow ?? (decision.change?.join(" ") || "The recorded board."), why: decision.selfReview?.why ?? decision.reason,
      conclusion_on_last: decision.selfReview?.whatHappened ?? "First experiment.", experience_bet: { plays_every_stop: 0.7, comes_back: 0.6, why: "She finished her last boards." } } } : {}),
    ...(schema("decide").expect_on_her_own && decision.expectations ? { expect_on_her_own: decision.expectations } : {}),
    ...(schema("decide").game_notes && decision.gameNotes ? { game_notes: decision.gameNotes } : {}),
    ...(schema("decide").ready_on_paper && decision.readyOnPaper ? { ready_on_paper: decision.readyOnPaper } : {}), ...forecast } };
  const steps = (decision.nextInstruments ?? []).flatMap((row): Array<{ nodeId: string; name: string; input: Record<string, unknown> }> => {
    // A recorded reward break is placed with the one reward tool, when the question offers it.
    if (row.reward) return names.includes("add_reward") ? [{ nodeId: row.nodeId, name: "add_reward", input: { title: row.title, story: `Story: ${row.title}`, picture: `Picture: ${row.title}` } }] : [];
    const wanted = [row.spelling?.builtInActivityId, row.nodeId].filter((id): id is string => Boolean(id));
    const builtIn = builtIns.find(id => wanted.some(want => id === want || last(id) === last(want)));
    const words = (row.spelling?.wordIds ?? []).filter(word => offeredWords.includes(word));
    // When Quest/Boss are offered, every step says whether it is the encounter.
    const encounter = schema("add_step").encounter ? { encounter: row.encounter ?? "none" } : {};
    // A recorded creature encounter is placed the way the Planner places it, when the tool offers it.
    const creature = schema("add_step").creature_encounter && row.creatureEncounter ? { creature_encounter: row.creatureEncounter.reason } : {};
    const focus = schema("add_step").focus && row.focus ? { focus: row.focus } : {};
    const buildFrom = schema("add_step").build_from && row.buildFrom ? { build_from: row.buildFrom } : {};
    return builtIn ? [{ nodeId: row.nodeId, name: "add_step", input: { built_in: builtIn, words, title: row.title, purpose: row.academicTarget || row.openingPurpose || "Practice.", story: `Story: ${row.title}`, picture: `Picture: ${row.title}`, ...encounter, ...creature, ...focus, ...buildFrom } }] : [];
  });
  // A recorded daily goal is set with the one goal tool, when the question offers it (subject doors).
  const goal = names.includes("set_daily_goal") && decision.dailyGoal ? [{ name: "set_daily_goal", input: decision.dailyGoal }] : [];
  if (decision.progressionAction === "await_calibration") return message([decide, ...goal, { name: "finish_board", input: { title: "Waiting", endpoint_label: "Finish", single_path_reason: "Awaiting graded work." } }]);
  // Contract 64: a new question saves each game note with its own note_game call. A recorded older verdict is sent in the
  // one list (owner, 2026-12-07): keep → reuse, fix → repair, rebuild → new, demote → retire, not_enough_yet → watch.
  const older: Record<string, string> = { keep: "reuse", fix: "repair", rebuild: "new", demote: "retire", not_enough_yet: "watch" };
  const notes = names.includes("note_game") ? (decision.gameNotes ?? []).map(note => ({ name: "note_game", input: { game: note.game, verdict: older[note.verdict] ?? note.verdict, why: note.why, ...(older[note.verdict] === "repair" ? { change: note.why } : {}) } })) : [];
  if (conv.turn === 0) return message([decide, ...goal, ...notes, ...steps.map(step => ({ name: step.name, input: step.input }))]);
  const answers = conv.results;
  // The Planner's one look at its board: a recorded decision accepts what it built.
  if (answers.some(row => row?.board_as_served)) return message([{ name: "finish_board", input: { title: decision.boardDefinition?.title ?? "Next board", endpoint_label: "Finish", single_path_reason: "The recorded order." } }]);
  const results = answers.filter(row => row?.step_id);
  const stepOf = new Map(steps.map((step, index) => [step.nodeId, results[index]?.step_id as string]));
  const board = decision.boardDefinition;
  const portals = new Map((board?.portals ?? []).map(portal => [portal.id, portal]));
  const stepsOn = (portalIds: string[]) => portalIds.flatMap(id => { const node = portals.get(id)?.activityNodeId ?? id; const step = stepOf.get(node); return step ? [step] : []; });
  const root = board?.paths.find(path => path.id === board.rootPathId)?.portalIds ?? [];
  const choice = board?.choices.find(row => root.includes(row.portalId));
  const split = choice ? root.indexOf(choice.portalId) : root.length;
  const opening = board ? stepsOn(root.slice(0, split)) : [...stepOf.values()];
  const closing = board ? stepsOn(root.slice(split + 1)) : [];
  // As the old reader did, an option's copy of a shared closing stop resumes on the root path.
  const options = (choice?.options ?? []).map(option => ({ label: option.label, hypothesis: option.hypothesis, ids: stepsOn((board!.paths.find(path => path.id === option.pathId)?.portalIds ?? []).filter(id => !root.includes(id))) })).filter(option => option.ids.length);
  return message([
    { name: "set_order", input: { opening, closing } },
    ...(options.length >= 2 ? [{ name: "add_choice", input: { purpose: choice!.purpose, label: "Choose", options } }] : []),
    { name: "finish_board", input: { title: board?.title ?? "Next board", endpoint_label: "Finish", single_path_reason: options.length >= 2 ? "" : "The recorded order." } },
  ]);
}

/** Where an older homework keeps its next-board decision: the same batch rule as `plannerCheckpoint`. */
export async function oldFormDecisionStage(input: { rootDir: string; childId: string; homeworkId: string }) {
  const { getLearningCycle } = await import("../../engine/learningCycleRepository");
  const { resolveChildContextDir } = await import("../../utils/contextRoot");
  const cycle = getLearningCycle(input.childId, input.homeworkId, { rootDir: input.rootDir })!;
  const entry = [...cycle.decisionHistory].reverse().find(row => row.toLifecycle === cycle.lifecycle && row.fromLifecycle !== cycle.lifecycle);
  const batchId = entry?.decisionId ?? `${input.homeworkId}:r${cycle.revision}`;
  const recorded = Number(entry?.decisionId.match(/:r(\d+)$/)?.[1]);
  const revision = Number.isSafeInteger(recorded) ? recorded : cycle.revision;
  const draftDir = path.join(resolveChildContextDir(input.childId, { rootDir: input.rootDir }), "homework", "cycles", ".planner", input.homeworkId, batchId.replace(/[^a-zA-Z0-9_-]+/g, "_"));
  return { cycle, batchId, revision, draftDir, stage: `progression-decision-r${revision}` };
}

/** Saves a next-board decision exactly as an older homework holds it on disk: received through the
 * old single form, keyed by its batch snapshot. Board 3 then replays it without a new purchase. */
export async function saveOldFormDecision(input: { rootDir: string; childId: string; homeworkId: string; decision: unknown }): Promise<void> {
  const { runMathProviderStage } = await import("../../engine/adaptiveMathDiscovery");
  const { cycle, batchId, revision, draftDir, stage } = await oldFormDecisionStage(input);
  const snapshot = { childId: input.childId, homeworkId: input.homeworkId, batchId, lifecycle: cycle.lifecycle, cycleRevision: revision,
    observationIds: cycle.observations.filter(row => row.provenance !== "practice").map(row => row.observationId), model: process.env.SUNNY_EXPERIENCE_PLANNER_MODEL ?? process.env.SUNNY_INGEST_MODEL ?? "claude-sonnet-5" };
  await runMathProviderStage({ draftDir, stage, model: snapshot.model, request: snapshot, execute: async () => ({ plannerMessage: { id: "saved-old-form", stop_reason: "tool_use", content: [{ type: "tool_use", name: "decide_learning_cycle_progression", input: input.decision }] } }) });
}
