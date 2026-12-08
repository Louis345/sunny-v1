import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { linearJourneyFixture } from "./fixtures/authoredJourney";
import { plainDraw, successorToolReply } from "./fixtures/successorToolConversation";
import { buildSpellingRecallItems } from "../engine/learningCycleIngest";
import { createLearningCycle, getLearningCycle, type LearningCycleRecordV2, type LearningCycleRepositoryOptions } from "../engine/learningCycleRepository";
import { prepareSuccessorBoard } from "../engine/canonicalProgressionGenerator";
import type { SpellingGameClient } from "../engine/spellingGameBuilder";
import { resolveAdaptiveMathDraftDir } from "../engine/adaptiveMathDiscovery";
import { resolveChildContextDir } from "../utils/contextRoot";

/** The free Quest/Boss demo (owner, 2026-11-05): "I want to see it before the kids see it" without paying
 * for generation. Only the demo child exists here; filler words, a hidden-word Radar warm-up, a recorded new game for
 * every encounter (owner, 2026-12-07), the plain map layout, and Planner decisions answered by code. The kiosk loads
 * this file for every child; each hook returns nothing for a real child. */
export const DEMO_CHILD_ID = "demo-pashley";
export const DEMO_HOMEWORK_ID = "hw-spelling-quest-boss-demo";
const WORDS = ["rocket", "garden", "puzzle", "window"];
const RADAR = "radar-check";
const sha = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

const items = () => buildSpellingRecallItems({ homeworkId: DEMO_HOMEWORK_ID, words: WORDS, evidenceIds: ["demo:filler-words"], measurementRole: "fresh_checkpoint", exposure: "practiced", occasionId: RADAR });

/** The decision a Planner would make at each stage of the demo, answered through the same locked tools. */
function demoDecision(cycle: LearningCycleRecordV2) {
  // A warm-up stop first, so finishing it unlocks the encounter in front of you: that is when the ceremony plays.
  // Owner 2026-12-07: a Quest or Boss is always a new game built for her; the demo's is built free by DEMO_GAME below.
  const step = (id: string, title: string, encounter?: "quest" | "boss") => ({ nodeId: `${DEMO_HOMEWORK_ID}:${id}`, title, academicTarget: "Spell each word from memory", openingPurpose: "Check", ...(encounter ? { encounter } : {}),
    spelling: { builtInActivityId: encounter ? "generated-game" : RADAR, wordIds: items().map(item => item.wordId) } });
  const board = (title: string, encounter: "quest" | "boss", name: string) => ({ nextInstruments: [step("warm-up", "Warm-up"), step(encounter, name, encounter)],
    boardDefinition: { ...linearJourneyFixture([`${DEMO_HOMEWORK_ID}:warm-up`, `${DEMO_HOMEWORK_ID}:${encounter}`]), title } });
  const base = { status: "supported", reason: "Demo: recorded decision for the free Quest/Boss walkthrough.", preserve: [], change: [], testNext: [], nextEvidenceRequired: ["Typed words"], predictionEvaluationIds: [] };
  if (cycle.lifecycle === "baseline_evaluating") return { ...base, progressionAction: "generate_quest", ...board("Quest Board", "quest", "Quest: Lantern Trail") };
  if (cycle.lifecycle === "quest_evaluating") return { ...base, progressionAction: "generate_boss", ...board("Boss Board", "boss", "Boss: Storm Dragon") };
  return { ...base, status: "awaiting_calibration", progressionAction: "await_calibration" };
}

/** The demo child's Planner and map, answered in code; undefined for every other child. */
export function freeDemoPlannerFor(childId: string, homeworkId: string, opts: LearningCycleRepositoryOptions = {}) {
  if (childId !== DEMO_CHILD_ID || homeworkId !== DEMO_HOMEWORK_ID) return undefined;
  const cycle = getLearningCycle(childId, homeworkId, opts);
  if (!cycle) return undefined;
  const decision = demoDecision(cycle);
  console.log(` 🎮 [quest-boss-demo] [planner] [recorded] lifecycle=${cycle.lifecycle} action=${decision.progressionAction}`);
  const client = { messages: { stream: (payload: unknown) => ({ finalMessage: async () => successorToolReply(decision, payload) }) } } as never;
  return { client, draw: plainDraw };
}

/** The demo's Quest and Boss game, answered in code so the walkthrough stays free: words hidden, typed alone. */
const DEMO_GAME = `<!doctype html><html><head><title>Storm Lantern</title></head><body data-sunny-no-help style="margin:0;background:#140c2e;color:#fff;font:24px system-ui">
<main style="padding:40px;text-align:center"><h1>Storm Lantern</h1><p data-sunny-key>Spell the word you hear.</p><input id="box" aria-label="Your spelling" style="font-size:28px"><button id="go">Check</button><p id="note"></p></main><script>
const words = window.GAME_PARAMS.words; let i = 0; const box = document.getElementById("box");
window.reportStep("listen and type", "Spell the word you hear."); window.openSpellingItem(words[i], "Lantern 1 of " + words.length);
document.getElementById("go").onclick = () => { const typed = box.value.trim(); const correct = typed === words[i];
  window.fireAttemptEvent({ domain: "spelling", target: words[i], attemptedValue: typed, correct }); box.value = "";
  document.getElementById("note").textContent = correct ? "Lit!" : "Next lantern"; i += 1;
  if (i < words.length) window.openSpellingItem(words[i], "Lantern " + (i + 1) + " of " + words.length); else window.sendNodeComplete({ completed: true }); };
</script></body></html>`;

/** The demo child's game builder, answered in code; undefined for every other child. */
export function freeDemoGameClientFor(childId: string, homeworkId: string): SpellingGameClient | undefined {
  if (childId !== DEMO_CHILD_ID || homeworkId !== DEMO_HOMEWORK_ID) return undefined;
  console.log(" 🎮 [quest-boss-demo] [game] [recorded] provider_calls=0");
  return { messages: { stream: () => ({ finalMessage: async () => ({ content: [{ type: "text", text: DEMO_GAME }], usage: { input_tokens: 0, output_tokens: 0 }, stop_reason: "end_turn" }) as never }) } };
}

/** Starts the demo over: her first check and first board are done, and the Quest board is ready. */
export async function seedQuestBossDemo(opts: LearningCycleRepositoryOptions = {}): Promise<LearningCycleRecordV2> {
  const rootDir = opts.rootDir ?? process.cwd();
  const childDir = resolveChildContextDir(DEMO_CHILD_ID, { rootDir });
  const cyclesDir = path.join(childDir, "homework", "cycles");
  const draftDir = resolveAdaptiveMathDraftDir(DEMO_CHILD_ID, DEMO_HOMEWORK_ID, { rootDir });
  for (const target of [path.join(cyclesDir, `${DEMO_HOMEWORK_ID}.json`), path.join(cyclesDir, ".planner", DEMO_HOMEWORK_ID), draftDir]) fs.rmSync(target, { recursive: true, force: true });
  const recall = items();
  const wordRadarConfig = { recallMode: "hidden_word_recall", inputMode: "keyboard" };
  const evidenceContract = { academic: true, engagement: true, companionObservations: true, spellingItems: Object.fromEntries(recall.map(item => [item.id, item])),
    itemRoles: Object.fromEntries(recall.map(item => [item.id, "fresh_checkpoint"])), nativeConfig: { activityId: "word-radar", wordRadarConfig } };
  const configFile = path.join(draftDir, "native-instruments", `${RADAR}.json`);
  const configuration = { version: 1, node: { id: RADAR, type: "word-radar", activityId: "word-radar", targets: WORDS, difficulty: 1, title: "Radar Check", wordRadarConfig }, evidenceContract };
  fs.mkdirSync(path.dirname(configFile), { recursive: true });
  fs.writeFileSync(configFile, JSON.stringify(configuration));
  const localArtifactPath = `/${path.relative(childDir, configFile).split(path.sep).join("/")}`;
  const node = (nodeId: string, role: string, state: string, skill: string) => ({
    nodeId, role, title: "Radar Check", state, implementationType: "word-radar", academicTarget: { domain: "spelling", skill, targets: WORDS }, algorithmOwner: "ai_tutor", theoryId: "demo-theory", experimentId: nodeId,
    mechanic: "word-radar", theme: "world", openingScreen: { title: "Radar Check", purpose: "Check" }, generationPrompt: null,
    artifactBinding: { contentId: `${DEMO_HOMEWORK_ID}:${nodeId}`, artifactId: `${DEMO_HOMEWORK_ID}:${nodeId}:native`, localArtifactPath, localArtworkPath: "/thumbnails/activities/word-radar.svg", contractFingerprint: sha(configuration), validationStatus: "passed" },
    artwork: { status: "ready", localPath: "/thumbnails/activities/word-radar.svg", prompt: null }, sfxContract: [], companionContract: { events: [] }, evidenceContract, evidenceIds: [] });
  createLearningCycle({ childId: DEMO_CHILD_ID, homeworkId: DEMO_HOMEWORK_ID, domain: "spelling",
    assignment: { title: "Demo words", contentFingerprint: "demo-filler", capturedEvidenceIds: ["demo:filler-words"], targets: WORDS },
    academicTheory: { theoryId: "demo-theory", revision: 1, hypothesis: "Demo only", supportCriteria: [], reviseCriteria: [], falsifyCriteria: [] }, engagementTheory: null,
    boardDefinition: linearJourneyFixture([RADAR]), initialLifecycle: "board_ready", nodes: [node(RADAR, "baseline", "ready", "spelling") as never] }, { rootDir });
  // Her first check, as the kiosk saves it: one fresh word right on her own, so Quest is earned.
  const cycleFile = path.join(cyclesDir, `${DEMO_HOMEWORK_ID}.json`);
  const saved = JSON.parse(fs.readFileSync(cycleFile, "utf8"));
  saved.nodes.push(node(`${DEMO_HOMEWORK_ID}:discovery`, "evaluation", "completed", "independent_recall"));
  saved.observations.push({ observationId: "demo-discovery-1", itemId: recall[0].id, sourceId: `evaluation:${DEMO_HOMEWORK_ID}:discovery`, childResponse: recall[0].word,
    constructLinks: [{ constructId: recall[0].constructId, role: "primary", confidence: 1 }], result: { correct: true, score: 1 }, assistance: { status: "unassisted", scaffolds: [] },
    exposure: "unseen", provenance: "independent_probe", observedAt: new Date().toISOString(), confounds: [`word_id:${recall[0].wordId}`, "measurement_role:fresh_checkpoint", "first_response"] });
  fs.writeFileSync(cycleFile, JSON.stringify(saved));
  // The kiosk opens this homework for the demo child.
  const homeworkFile = path.join(childDir, "homework", "current.json");
  fs.writeFileSync(homeworkFile, JSON.stringify({ version: 1, childId: DEMO_CHILD_ID, current: { homeworkId: DEMO_HOMEWORK_ID, weekOf: "2026-11-02", wordList: WORDS }, activeByDomain: {}, updatedAt: new Date().toISOString() }, null, 2));
  const { recordCanonicalNodeCompletion, recordSpellingDiscoveryAttempt, advanceCanonicalCycleFromEvidence } = await import("../engine/learningCycleRuntime");
  // Her first board, typed the way the kiosk records it, then finished.
  recall.forEach((item, index) => recordSpellingDiscoveryAttempt({ childId: DEMO_CHILD_ID, homeworkId: DEMO_HOMEWORK_ID,
    attempt: { attemptId: `demo-first-board-${index}`, itemId: item.id, attemptedValue: item.word, observedAt: new Date().toISOString() }, support: { status: "unassisted", scaffolds: [] } }, { rootDir }));
  recordCanonicalNodeCompletion({ childId: DEMO_CHILD_ID, homeworkId: DEMO_HOMEWORK_ID, nodeId: RADAR, sessionId: "demo-first-board",
    result: { completed: true, accuracy: 1, timeSpent_ms: 1000, targetResults: recall.map(item => ({ target: item.id, correct: true, attemptedValue: item.word })) } }, { rootDir });
  await advanceCanonicalCycleFromEvidence({ childId: DEMO_CHILD_ID, homeworkId: DEMO_HOMEWORK_ID }, { rootDir });
  const ready = await prepareSuccessorBoard({ childId: DEMO_CHILD_ID, homeworkId: DEMO_HOMEWORK_ID }, { rootDir });
  console.log(` 🎮 [quest-boss-demo] [seed] [${ready.lifecycle === "quest_ready" ? "ready" : "not-ready"}] lifecycle=${ready.lifecycle}`);
  return ready;
}

if (process.argv[1]?.endsWith("questBossDemo.ts")) {
  seedQuestBossDemo().then(cycle => { if (cycle.lifecycle !== "quest_ready") process.exitCode = 1; })
    .catch(error => { console.error(" 🎮 [quest-boss-demo] [seed] [failed]", error); process.exitCode = 1; });
}
