import fs from "node:fs";
import { getChildChart } from "../profiles/childChart";
import os from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { readDoorRequest } from "./fixtures/plannerDoorRequest";
import { runSpellingDiscoveryIntake } from "./ingestHomework";
import { runAdaptiveMathGeneration } from "./runAdaptiveMathGeneration";
import { seedSpellingLab, writeSpellingPdfFixture } from "./fixtures/spellingEvidenceFirst";
import type { RecordedToolLab } from "./fixtures/recordedToolPlanner";
import { closeStuckFinishedBoard, getLearningCycle, projectLearningCycle, savePaintedNodeArtwork, transitionLearningCycle } from "../engine/learningCycleRepository";
import { currentBoardInstance, successorResumeAction } from "../engine/learningBoardInstances";
import { completeDiscoveryEvaluation } from "../engine/adaptiveMathDiscovery";
import { MAX_NEW_PICTURES_PER_BOARD, prepareSuccessorBoard } from "../engine/canonicalProgressionGenerator";
import { readPictureLibrary, savePictureLibrary } from "../engine/pictureLibrary";
import * as canvas from "../engine/adventureBoardCanvas";
import * as runtime from "../engine/learningCycleRuntime";

// 2026-10-25 human catch (#43): a child's next board offered a re-run of her Discovery check, and that
// stop came up Not ready. The menu's check re-pointed Discovery's setup in memory, but the re-run step
// read a saved instrument file Discovery never writes. Logs showed it only after the board published;
// the robot never chose Discovery, so no test had ever prepared every stop the menu offers.
// This guards the kitchen, not the chef: whatever the Planner picks from the menu can be prepared.
const lab = vi.hoisted(() => ({ planner: { root: "", childId: "", homeworkId: "", words: [], missedWords: [], requests: [], teachingBoards: 0, decisions: 0, everyBuiltIn: true } as RecordedToolLab }));
vi.mock("@anthropic-ai/sdk", async original => {
  const actual = await original<typeof import("@anthropic-ai/sdk")>();
  const { recordedToolReply } = await import("./fixtures/recordedToolPlanner");
  class RecordedAnthropic { messages = { stream: (request: any) => ({ finalMessage: async () => recordedToolReply(lab.planner, request) }), create: async (request: any) => recordedToolReply(lab.planner, request) }; }
  return { ...actual, default: RecordedAnthropic, Anthropic: RecordedAnthropic };
});
vi.mock("../engine/directMathExperience", async original => ({ ...await original<typeof import("../engine/directMathExperience")>(),
  generateAdaptiveProgressionActivityHtml: vi.fn(async () => { throw new Error("lab_builder_forbidden"); }),
}));
const roots: string[] = [];
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true }); });

/** Real intake, Discovery and Teaching board at $0, then the next-board decision. */
async function playToNextBoard(testDate?: string) {
  Object.assign(lab.planner, { requests: [], decisions: 0, teachingBoards: 0 });
  const childId = "ila", rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-next-board-menu-")); roots.push(rootDir);
  vi.stubEnv("SUNNY_CONTEXT_ROOT", path.join(rootDir, "src/context")); vi.stubEnv("SUNNY_ALLOW_REAL_CHILD_CONTEXT_ROOT", "true");
  vi.stubEnv("ANTHROPIC_API_KEY", "recorded-local-only"); vi.stubEnv("OPENAI_API_KEY", "");
  for (const name of ["SUNNY_CHART_DIR", "SUNNY_PREVIEW_MODE", "SUNNY_CERTIFICATION_RUN_ID", "SUNNY_ACTIVITY_RESULT_LOG_ROOT", "SUNNY_LOG_REPO_DIR", "SUNNY_IMAGE_CACHE_PATH"]) vi.stubEnv(name, "");
  vi.stubGlobal("fetch", () => { throw new Error("lab_external_network_forbidden"); });
  vi.spyOn(canvas, "verifyPreparingBoardCanvas").mockResolvedValue(undefined);
  const words = ["night", "light", "right", "sight", "might", "fight", "write", "knife", "wrong", "climb"];
  seedSpellingLab(rootDir, words, "", childId);
  // Who she is, in her family's words and her own: what a tutor would plan around.
  const childDir = path.join(rootDir, "src/context", childId);
  fs.writeFileSync(path.join(childDir, "soul.md"), "# Lab child\n\n## Who She Is\nA fictional third grader.\n\n## Her Brain\nIndex score 87 (clinical detail the board does not need).\n\n## Favorite Things\n- Pottery wheels and glazing mugs\n");
  // Her profile's favorites: what a child without a soul file still has (demo-pashley, 2026-10-26).
  const profileFile = path.join(childDir, "learning_profile.json");
  const profile = JSON.parse(fs.readFileSync(profileFile, "utf8"));
  fs.writeFileSync(profileFile, JSON.stringify({ ...profile, rewardPreferences: { ...profile.rewardPreferences, favoriteGames: ["space rockets", "puppies"] } }));
  fs.mkdirSync(path.join(childDir, "child_signals"), { recursive: true });
  fs.writeFileSync(path.join(childDir, "child_signals", "2026-10-24.ndjson"), `${JSON.stringify({ type: "child_signal", version: 1, childSignalId: "lab-signal", childId, activityId: "word-radar", domain: "spelling", signalType: "stated_preference", dimension: "novelty", valence: "negative", confidence: 0.9, evidenceText: "child said: this is boring, same game again", source: "child_statement", createdAt: "2026-10-24T18:00:00Z" })}\n`);
  Object.assign(lab.planner, { root: rootDir, childId, words, missedWords: words.slice(6) });
  const { homeworkId } = await runSpellingDiscoveryIntake({ childId, sourceFile: writeSpellingPdfFixture(rootDir, words), rootDir });
  lab.planner.homeworkId = homeworkId;
  const opts = { rootDir };
  // Discovery: six correct, four missed.
  const discovery = getLearningCycle(childId, homeworkId, opts)!.nodes.find(node => node.role === "evaluation")!;
  Object.values(discovery.evidenceContract.spellingItems!).forEach((item, index) => runtime.recordSpellingDiscoveryAttempt({ childId, homeworkId,
    attempt: { attemptId: `discovery-${index}`, itemId: item.id, attemptedValue: index >= 6 ? "zzz" : item.word, observedAt: "2026-10-25T10:00:00Z" } }, opts));
  completeDiscoveryEvaluation({ childId, homeworkId, rootDir, completedAt: "2026-10-25T10:01:00Z" });
  await runAdaptiveMathGeneration(childId, homeworkId, rootDir);
  // Teaching board: take the first route and play every stop on it.
  let cycle = getLearningCycle(childId, homeworkId, opts)!;
  const teaching = currentBoardInstance(cycle);
  const choice = teaching.definition!.choices[0];
  cycle = transitionLearningCycle(childId, homeworkId, cycle.revision, { type: "journey_choice_selected", choiceId: choice.portalId, optionId: choice.options[0].id, choiceEventId: "lab-choice" } as never, opts);
  const route = new Set([...teaching.definition!.paths.find(row => row.id === teaching.definition!.rootPathId)!.portalIds, ...teaching.definition!.paths.find(row => row.id === choice.options[0].pathId)!.portalIds]
    .map(id => teaching.definition!.portals.find(portal => portal.id === id)?.activityNodeId).filter(Boolean));
  for (const node of cycle.nodes.filter(row => teaching.nodeIds.includes(row.nodeId) && route.has(row.nodeId))) {
    // A check reports each word as she answers it, then completes, as the kiosk does.
    Object.values(node.evidenceContract.spellingItems ?? {}).forEach(item => runtime.recordSpellingDiscoveryAttempt({ childId, homeworkId, sessionId: "lab-session",
      attempt: { attemptId: `${node.nodeId}:${item.id}`, itemId: item.id, attemptedValue: item.word, observedAt: "2026-10-25T10:05:00Z" } }, opts));
    runtime.recordCanonicalNodeCompletion({ childId, homeworkId, nodeId: node.nodeId, sessionId: "lab-session", result: { completed: true, accuracy: 1, timeSpent_ms: 100,
      targetResults: Object.values(node.evidenceContract.spellingItems ?? {}).map(item => ({ target: item.id, correct: true, attemptedValue: item.word })) } }, opts);
  }
  // Her school test date as homework/current.json records it (Ila's list: Friday 2026-11-13).
  if (testDate) {
    const currentFile = path.join(childDir, "homework", "current.json");
    const current = JSON.parse(fs.readFileSync(currentFile, "utf8"));
    fs.writeFileSync(currentFile, JSON.stringify({ ...current, current: { ...current.current, testDate } }));
  }
  // The next board: the recorded Planner orders one step for every built-in the menu offers.
  await runtime.advanceCanonicalCycleFromEvidence({ childId, homeworkId }, opts);
  return { childId, homeworkId, opts, discovery };
}

// 2026-10-25 owner review: the next board could only replay games she had already played. Its menu now
// offers every game and mode the Teaching board offers, plus re-runs; every entry must still prepare.
it("prepares everything the next-board menu offers: re-runs, Discovery included, and every game and mode", async () => {
  const { childId, homeworkId, opts, discovery } = await playToNextBoard();
  // REL-01: the re-runs she played are history ids, read with one look; the request after it offers them.
  const menu: string[] = readDoorRequest(lab.planner.requests.find(request => readDoorRequest(request).offered("add_step", "built_in").length)!).offered("add_step", "built_in");
  expect(menu).toContain(discovery.nodeId);
  for (const fresh of ["word-radar:visible_read", "word-radar:partial_visual_recall", "word-radar:hidden_word_recall", "letter-rush:read-and-race", "letter-rush:hear-and-spell", "letter-rush:type-and-spell"]) expect(menu).toContain(fresh);
  const after = await prepareSuccessorBoard({ childId, homeworkId }, opts);
  const board = currentBoardInstance(after);
  expect(board.publishedAt).not.toBeNull();
  const steps = after.nodes.filter(node => board.nodeIds.includes(node.nodeId));
  expect(steps).toHaveLength(menu.length);
  expect(steps.filter(node => node.reusedFrom).map(node => node.reusedFrom).sort()).toEqual(menu.filter(id => after.nodes.some(node => node.nodeId === id)).sort());
  expect(steps.filter(node => node.notReadyReason || node.artifactBinding?.validationStatus !== "passed").map(node => `${node.reusedFrom ?? node.mechanic}: ${node.notReadyReason}`)).toEqual([]);
  // Prepared means the kiosk can launch it: unlocked, and a re-run radar keeps its recall mode.
  const plan = projectLearningCycle(after).activeSessionPlan.nodePlan.filter(row => board.nodeIds.includes(row.id));
  expect(plan.filter(row => row.locked || (row.type === "word-radar" && !row.wordRadarConfig)).map(row => row.id)).toEqual([]);
}, 120000);

// 2026-11-01: the next board could keep an old lesson's page under a new title, because it had no way to write one.
it("prepares a new explainer page on the next board for just the words it teaches", async () => {
  Object.assign(lab.planner, { newExplainer: true, everyBuiltIn: false });
  try {
    const { childId, homeworkId, opts } = await playToNextBoard();
    const after = await prepareSuccessorBoard({ childId, homeworkId }, opts);
    const board = currentBoardInstance(after);
    expect(board.publishedAt).not.toBeNull();
    const [page] = after.nodes.filter(node => board.nodeIds.includes(node.nodeId));
    expect(page).toMatchObject({ implementationType: "visual-explainer", title: "New Clues" });
    expect(page.notReadyReason).toBeUndefined();
    expect(page.reusedFrom).toBeUndefined();
    expect(page.artifactBinding).toMatchObject({ localArtifactPath: "/games/spelling-visual-explainer.html", validationStatus: "passed" });
    expect(Object.values(page.evidenceContract.spellingItems ?? {}).map(item => item.word)).toEqual(lab.planner.missedWords.slice(0, 2));
    const model = (page.evidenceContract.nativeConfig as { spellingModel: { words: Array<{ text: string; id: string }> } }).spellingModel.words;
    expect(model.map(word => word.text)).toEqual(lab.planner.missedWords.slice(0, 2));
    expect(model.every(word => page.evidenceContract.spellingItems?.[word.id])).toBe(true);
    expect(projectLearningCycle(after).activeSessionPlan.nodePlan.find(row => row.id === page.nodeId)?.locked).toBeFalsy();
  } finally { Object.assign(lab.planner, { newExplainer: false, everyBuiltIn: true }); }
}, 120000);

// 2026-10-25 owner review: the boards felt bland because the Planner and the map artist never learned who
// she is. Her interests lived in her soul file and her own words in her signals, which only Elli read.
// Logs could not show it (nothing failed); the lab never asked what the Planner was told about her.
it("tells the Planner and the map artist who she is on every board, without her clinical detail", async () => {
  await playToNextBoard();
  const told = (request: any) => JSON.stringify(request.messages ?? []);
  const asked = (tool: string) => lab.planner.requests.filter(request => readDoorRequest(request).names.includes(tool));
  for (const tool of ["record_words", "add_activity", "decide", "submit_board"]) {
    expect(asked(tool).length, tool).toBeGreaterThan(0);
    for (const request of asked(tool)) {
      expect(told(request), tool).toContain("Pottery wheels and glazing mugs");
      expect(told(request), tool).toContain("this is boring, same game again");
      expect(told(request), tool).toContain("space rockets");
      expect(told(request), tool).not.toContain("Index score 87");
    }
  }
}, 120000);

// A "do not" line is a rule. "ask_parents ... never waits for a reply" (2026-11-23) states how the tool behaves, not a rule.
const doNotLine = (line: string) => /\b(do not|don't|never|must not)\b/i.test(line.replace("it never waits for a reply", ""));

// 2026-10-25 owner review: the Planner's instructions were mostly "do not" lines guarding against old
// failures, and its only goal was academic. The owner's rule: one goal, the facts, and tools; a limit is
// what a strict tool accepts, never a sentence. This keeps the instructions from growing walls again.
it("gives every Planner one goal, that she wants to come back, and no do-not lines", async () => {
  await playToNextBoard();
  const prompts = ["record_words", "add_activity", "decide", "submit_board"].map(tool => {
    const request = lab.planner.requests.find(row => readDoorRequest(row).names.includes(tool))!;
    const first = request.messages[0].content;
    return [tool, typeof first === "string" ? first : first.filter((block: any) => block.type === "text").map((block: any) => block.text).join("\n")] as const;
  });
  for (const [tool, prompt] of prompts) {
    const instructions = (prompt as string).split("\n").filter((line: string) => !/^\s*[[{"]/.test(line) && line.length < 2000);
    expect(instructions.filter((line: string) => doNotLine(line)), tool).toEqual([]);
    if (tool !== "submit_board") expect(prompt, tool).toContain("she wants to come back");
  }
}, 120000);

// 2026-11-08 owner (Ila's session): practice should move toward test conditions as the test nears. The school
// test is full recall with no letters shown. The next-board Planner was told "by the school test" but never
// the date: homework/current.json's testDate reached no Planner prompt. Nothing failed, so no log showed it;
// the lab never asked what the Planner knows about the test. The goal and the facts, never a schedule.
it("tells the next-board Planner the school test date, days left and test conditions, as facts", async () => {
  const at = new Date(); at.setDate(at.getDate() + 5);
  const testDate = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;
  await playToNextBoard(testDate);
  const request = lab.planner.requests.find(row => readDoorRequest(row).names.includes("decide"))!;
  const first = request.messages[0].content;
  const prompt: string = typeof first === "string" ? first : first.filter((block: any) => block.type === "text").map((block: any) => block.text).join("\n");
  expect(prompt).toContain("she knows her words by the school test");
  expect(prompt).toContain("she keeps growing: once these come easy and her test work is solid, she works on harder ones that stretch her");
  const weekday = at.toLocaleDateString("en-US", { weekday: "long" });
  expect(prompt).toContain(`School test: ${weekday} ${testDate}, 5 days from today.`);
  expect(prompt).toContain("At the school test she writes each word from memory with no letters shown.");
  const instructions = prompt.split("\n").filter(line => !/^\s*[[{"]/.test(line) && line.length < 2000);
  expect(instructions.filter(line => doNotLine(line))).toEqual([]);
}, 120000);

// 2026-11-08 owner: "gut the rules". The Planner gets the goal, facts about her and the tools, and the
// rules that keep the record honest. How to teach, pace, title or offer a choice is its call.
it("sends the Planner no teaching directives, only the goal, facts, tools and record rules", async () => {
  await playToNextBoard();
  const directives = [
    "small, varied pieces", "best finds her independent starting point", "every line is short",
    "sneaky letter", "Never explains your reasoning", "Title each step as she should see it",
    "Her family wants each next board", "the way a raid has a warm-up",
  ];
  for (const request of lab.planner.requests) {
    const sent = JSON.stringify({ system: request.system, messages: request.messages, tools: request.tools });
    for (const directive of directives) expect(sent, directive).not.toContain(directive);
  }
  expect(lab.planner.requests.length).toBeGreaterThan(0);
}, 120000);

// 2026-10-25 owner review: every stop looked and sounded the same. Code filled each stop's theme with its
// title and drew its picture from one template; the Planner had no field for either. Nothing failed, so no
// log or lab noticed. Now the Planner writes each stop's story and picture, and both reach the board.
it("puts the story and picture the Planner wrote on every stop of both boards", async () => {
  const { childId, homeworkId, opts } = await playToNextBoard();
  const after = await prepareSuccessorBoard({ childId, homeworkId }, opts);
  const boards = after.boards!.filter(board => board.kind === "teaching" || board.kind === "successor");
  expect(boards.map(board => board.kind)).toEqual(["teaching", "successor"]);
  for (const board of boards) for (const node of after.nodes.filter(row => board.nodeIds.includes(row.nodeId) && row.role !== "evaluation")) {
    expect(node.theme, node.nodeId).toBe(`Story: ${node.title}`);
    expect(node.artwork.prompt, node.nodeId).toBe(`Picture: ${node.title}`);
  }
  // The picture is what the illustrator draws for the stop on her map.
  const shown = projectLearningCycle(after).adventureBoard.nodes.filter(node => node.activityNodeId);
  expect(shown.length).toBeGreaterThan(0);
  for (const node of shown) expect(node.thumbnailPrompt, node.id).toMatch(/^Picture: /);
}, 120000);

// 2026-11-13 owner-caught: next-board stops showed placeholder icons, never pictures. Each new stop copied the last
// stop's icon marked "ready", and no new board ran the painter. Now a new board's stops get pictures from her picture
// library, and only stops with nothing fitting are painted; a failed painting keeps the icon and never blocks.
it("gives every new stop a picture from her library, painting only what is missing", async () => {
  const { childId, homeworkId, opts } = await playToNextBoard();
  const paintPicture = vi.fn(async (_prompt: string, filename: string) => `/generated/direct-math/${filename}`);
  const after = await prepareSuccessorBoard({ childId, homeworkId, paintPicture }, opts);
  const board = after.boards!.find(row => row.kind === "successor")!;
  const stops = after.nodes.filter(node => board.nodeIds.includes(node.nodeId) && node.artwork.prompt);
  expect(stops.length).toBeGreaterThan(MAX_NEW_PICTURES_PER_BOARD); // this lab board runs every game, so the cap shows
  const pictured = stops.filter(stop => stop.artwork.localPath?.startsWith("/generated/direct-math/node-picture-ila-"));
  expect(pictured).toHaveLength(MAX_NEW_PICTURES_PER_BOARD);
  expect(paintPicture).toHaveBeenCalledTimes(MAX_NEW_PICTURES_PER_BOARD);
  const shown = projectLearningCycle(after).adventureBoard.nodes.filter(node => node.activityNodeId && pictured.some(stop => stop.nodeId === node.activityNodeId));
  expect(shown.length).toBeGreaterThan(0);
  for (const node of shown) expect(node.thumbnailUrl, node.id).toMatch(/node-picture-ila-/);
  expect(readPictureLibrary(childId, opts)).toHaveLength(MAX_NEW_PICTURES_PER_BOARD);
}, 120000);

// Audit 11/22 (Saori, seen): on Ila's math boards 6–9, 16 of 17 stops showed one picture. A new practice or mystery stop
// borrows the stop before it's picture, and the painter skipped any stop whose borrowed picture was already a painted
// one, silently. So after her first painted board only Quest and Boss got new pictures. Why the human caught it: the
// map looked the same every day. Why the logs missed it: the skip logged nothing. Why the lab missed it: every lab
// board started from icons, never from a board that already had painted pictures.
it("decides a picture for every new stop even when the stop before it already had a painted one", async () => {
  const { childId, homeworkId, opts } = await playToNextBoard();
  const borrowed = "/generated/direct-math/node-picture-ila-earlier.jpeg";
  savePictureLibrary(childId, [{ path: borrowed, prompt: "an earlier painted stop", keywords: ["earlier"], kind: "activity", homeworkId, createdAt: "2026-11-15T00:00:00Z" }], opts);
  for (const node of getLearningCycle(childId, homeworkId, opts)!.nodes) savePaintedNodeArtwork(childId, homeworkId, node.nodeId, borrowed, opts);
  const log = vi.spyOn(console, "log");
  const after = await prepareSuccessorBoard({ childId, homeworkId, paintPicture: async (_prompt, filename) => `/generated/direct-math/${filename}` }, opts);
  const board = after.boards!.find(row => row.kind === "successor")!;
  const withPrompt = after.nodes.filter(node => board.nodeIds.includes(node.nodeId) && node.artwork.prompt);
  const decided = log.mock.calls.map(call => String(call[0])).filter(line => /\[picture-library\] \[(reused|painted|icon-kept)\]/.test(line));
  expect(withPrompt.length).toBeGreaterThan(0);
  for (const stop of withPrompt) expect(decided.some(line => line.includes(`node=${stop.nodeId} `)), stop.nodeId).toBe(true);
}, 120000);

it("keeps a stop's icon when its picture cannot be painted, and still publishes the board", async () => {
  const { childId, homeworkId, opts } = await playToNextBoard();
  const warn = vi.spyOn(console, "warn");
  const after = await prepareSuccessorBoard({ childId, homeworkId, paintPicture: async () => { throw new Error("provider_down"); } }, opts);
  const board = after.boards!.find(row => row.kind === "successor")!;
  expect(board.publishedAt).toBeTruthy();
  expect(after.nodes.filter(node => board.nodeIds.includes(node.nodeId)).every(node => !node.artwork.localPath?.includes("node-picture-"))).toBe(true);
  expect(warn.mock.calls.some(call => String(call[0]).includes("[picture-library] [paint] [failed]"))).toBe(true);
}, 120000);

// 2026-11-13 Ila (AI-caught in the log): every stop on her board was done, but she had never tapped the fork, so the
// board stayed "ready", no next board was made, and she was left on a finished map. At startup Sunny now closes a
// finished board that never closed, so the normal next-board step runs.
it("closes a finished board that never closed, so the next board gets made", async () => {
  const { childId, homeworkId, opts } = await playToNextBoard();
  const published = await prepareSuccessorBoard({ childId, homeworkId, paintPicture: async (_prompt, filename) => `/generated/direct-math/${filename}` }, opts);
  const board = currentBoardInstance(published);
  expect(board.publishedAt).toBeTruthy();
  expect(closeStuckFinishedBoard(childId, homeworkId, opts)!.lifecycle).toBe(published.lifecycle); // nothing played yet
  const file = path.join(opts.rootDir!, "src/context", childId, "homework/cycles", `${homeworkId}.json`);
  const stuck = JSON.parse(fs.readFileSync(file, "utf8"));
  for (const node of stuck.nodes) if (board.nodeIds.includes(node.nodeId)) node.state = "completed";
  stuck.lifecycle = "baseline_ready";
  fs.writeFileSync(file, JSON.stringify(stuck, null, 2));
  const closed = closeStuckFinishedBoard(childId, homeworkId, opts)!;
  expect(closed.lifecycle).toMatch(/_evaluating$/);
  expect(successorResumeAction(closed)).toBe("decide");
}, 120000);

// 2026-10-26 parent test: demo-pashley's profile lists her favorites (space, animals, adventure), but she has
// no soul file, so nothing about her reached the Planner. Her profile's favorites now count as her voice.
it("tells the Planner a child's profile favorites even when she has no soul file", async () => {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-favorites-")); roots.push(rootDir);
  seedSpellingLab(rootDir, ["night"], "", "lab-child");
  const profileFile = path.join(rootDir, "src/context/lab-child/learning_profile.json");
  const profile = JSON.parse(fs.readFileSync(profileFile, "utf8"));
  fs.writeFileSync(profileFile, JSON.stringify({ ...profile, rewardPreferences: { ...profile.rewardPreferences, favoriteGames: ["space", "animals", "adventure"] } }));
  expect(getChildChart("lab-child", { rootDir }).childVoice).toMatchObject({ aboutHer: null, favorites: ["space", "animals", "adventure"] });
});
