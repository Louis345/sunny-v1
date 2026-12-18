import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { plannerCanSee, readDoorRequest } from "../scripts/fixtures/plannerDoorRequest";
import { linearJourneyFixture } from "../scripts/fixtures/authoredJourney";
import { seedSpellingLab } from "../scripts/fixtures/spellingEvidenceFirst";
import { plainDraw, successorToolReply } from "../scripts/fixtures/successorToolConversation";
import { buildSpellingRecallItems } from "./learningCycleIngest";
import { createLearningCycle, getLearningCycle, type LearningCycleNodeContract } from "./learningCycleRepository";
import { advanceCanonicalCycleFromEvidence, recordCanonicalNodeCompletion } from "./learningCycleRuntime";
import { preparingBoardInstance, publishBoardInstance } from "./learningBoardInstances";
import { prepareSuccessorBoard } from "./canonicalProgressionGenerator";
import type { SpellingGameClient } from "./spellingGameBuilder";
import { recordProductIssue } from "./productIssues";
import { spellingActivityMenu } from "./spellingTeachingTools";
import { spellingActivityCatalog } from "./assignmentPlanner";
import { NODE_REGISTRY } from "../shared/nodeRegistry";

// 2026-11-03 dinner test: games built from each girl's own profile and play history were picked over
// Sunny's hand-made games 3 of 3 times. The owner asked for that builder inside Sunny: one card on the
// next board, beside the hand-made games, so her picks become a taste signal and her answers count.
const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true }); });

const GOOD = `<!doctype html><html><head><title>Lantern Harbor</title></head><body data-sunny-no-help><p>Spell the word Elli says.</p><input id="box"><script>
const words = window.GAME_PARAMS.words; let i = 0;
window.reportStep("listen and type", "Spell the word Elli says."); window.openSpellingItem(words[i], "Lantern 1");
document.getElementById("box").onchange = event => { window.fireAttemptEvent({ domain: "spelling", target: words[i], attemptedValue: event.target.value, correct: event.target.value === words[i] });
  i += 1; if (i < words.length) window.openSpellingItem(words[i], "Lantern " + (i + 1)); else window.sendNodeComplete({ completed: true }); };
</script></body></html>`;
// Reports answers but never opens a word through the contract, so no answer could bind to her items.
const UNBOUND = GOOD.replace(/window\.openSpellingItem\(/g, "console.log(");

function fixture(played?: { title: string; path: string }, artwork = "/generated/practice.png") {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-spelling-game-builder-")); roots.push(rootDir);
  const childId = "builder-child", homeworkId = "school-words";
  seedSpellingLab(rootDir, ["night", "light"], "", childId);
  const items = buildSpellingRecallItems({ homeworkId, words: ["night", "light"], evidenceIds: ["school:one"], measurementRole: "practice", exposure: "unseen" });
  const node: LearningCycleNodeContract = {
    nodeId: "practice", role: "baseline", title: played?.title ?? "Word workshop", state: "ready", implementationType: played ? "generated-game" : "word-radar",
    academicTarget: { domain: "spelling", skill: "school words", targets: items.map(item => item.word) },
    algorithmOwner: "retrieval-practice", theoryId: "theory", experimentId: "practice", mechanic: "guided spelling", theme: "harbor",
    openingScreen: { title: "Word workshop", purpose: "Practice school words" }, generationPrompt: null,
    artifactBinding: { contentId: "practice", artifactId: "practice", localArtifactPath: played?.path ?? "/games/practice.html", localArtworkPath: artwork, contractFingerprint: "recorded", validationStatus: "passed" },
    artwork: { status: "ready", localPath: artwork, prompt: null }, sfxContract: [], companionContract: { events: ["completion"] },
    evidenceContract: { academic: true, engagement: true, companionObservations: true, spellingItems: Object.fromEntries(items.map(item => [item.id, item])),
      nativeConfig: { activityId: "word-radar", wordRadarConfig: { recallMode: "hidden_word_recall", inputMode: "keyboard" } } }, evidenceIds: [],
  };
  const base = { childId, homeworkId, domain: "spelling", assignment: { title: "School spelling", contentFingerprint: "recorded", capturedEvidenceIds: ["school:one"], targets: ["night", "light"] }, academicTheory: { theoryId: "theory", revision: 1, hypothesis: "Test the spelling gap", supportCriteria: [], reviseCriteria: [], falsifyCriteria: [] }, engagementTheory: null, nodes: [node], initialLifecycle: "board_ready" as const };
  const board = publishBoardInstance({ ...base, boards: [] } as never, { kind: "teaching", predecessorBoardId: null, plannerDecisionId: "original-plan", evidenceIds: ["school:one"], nodeIds: [node.nodeId], publishedAt: "2026-10-01T00:00:00Z" });
  createLearningCycle({ ...base, boards: [board] }, { rootDir });
  recordCanonicalNodeCompletion({ childId, homeworkId, sessionId: "recorded", nodeId: node.nodeId, result: { completed: true, accuracy: 0, timeSpent_ms: 1000, targetResults: items.map(item => ({ target: item.id, correct: false, attemptedValue: "unknown" })) } }, { rootDir });
  const instrument = { nodeId: "her-game", title: "Lantern Harbor", academicTarget: "school words", openingPurpose: "Practice the missed words in a world made for her", spelling: { builtInActivityId: "generated-game", wordIds: items.map(item => item.wordId) } };
  const decision = { boardDefinition: linearJourneyFixture([instrument.nodeId]), status: "revised", reason: "Practice the gap in a game made for her", progressionAction: "generate_support", preserve: [], change: ["a game made for her"], testNext: ["recall"], nextEvidenceRequired: ["later recall"], nextInstruments: [instrument] };
  return { rootDir, childId, homeworkId, items, decision };
}

const plannerRequests: any[] = [];
async function plannedBoard(f: ReturnType<typeof fixture>) {
  const stream = (payload: any) => { plannerRequests.push(payload); return { finalMessage: async () => successorToolReply(f.decision as never, payload) }; };
  return advanceCanonicalCycleFromEvidence({ childId: f.childId, homeworkId: f.homeworkId, client: { messages: { stream } } as never, draw: plainDraw }, { rootDir: f.rootDir });
}

/** A recorded builder: each request gets the next reply, and every request is kept for inspection. */
function recordedBuilder(replies: string[]): { requests: any[]; client: SpellingGameClient } {
  const requests: any[] = [];
  return { requests, client: { messages: { stream: (request: any) => { requests.push(request); const text = replies[Math.min(requests.length - 1, replies.length - 1)]!;
    return { finalMessage: async () => ({ content: [{ type: "text", text }], usage: { input_tokens: 10, output_tokens: 10 }, stop_reason: "end_turn" }) as never }; } } } };
}

it("offers her own generated game on the next-board menu, as practice", () => {
  const f = fixture();
  const menu = spellingActivityMenu(spellingActivityCatalog(f.childId));
  expect(menu.choices).toContain("generated-game");
  expect(menu.roles("generated-game")).toEqual(["practice"]);
});

it("builds her game from her chart and the Planner's story, binds every word, and launches it from her folder", async () => {
  const f = fixture();
  const planned = await plannedBoard(f);
  const node = planned.nodes.find(row => preparingBoardInstance(planned)!.nodeIds.includes(row.nodeId))!;
  expect(node.implementationType).toBe("generated-game");
  // The Planner is told what her game is; whether to offer it is its call (owner, 2026-11-08).
  expect(plannerRequests[0].messages[0].content[0].text).toMatch(/generated-game is a new game Sunny builds for her/);
  const builder = recordedBuilder([GOOD]);
  const ready = await prepareSuccessorBoard({ childId: f.childId, homeworkId: f.homeworkId, spellingGameClient: builder.client }, { rootDir: f.rootDir });
  const built = ready.nodes.find(row => row.nodeId === node.nodeId)!;
  // One model call, asked through Sunny's model rule, with her words and the Planner's story for this stop.
  expect(builder.requests).toHaveLength(1);
  const ask = builder.requests[0].messages[0].content as string;
  expect(builder.requests[0].model).toBe("claude-sonnet-5-5");
  expect(ask).toContain("night"); expect(ask).toContain("Story: Lantern Harbor");
  expect(built.notReadyReason).toBeUndefined();
  expect(built.artifactBinding).toMatchObject({ validationStatus: "passed", localArtifactPath: expect.stringMatching(/^\/homework\/games\/school-words\/.+\.html$/) });
  expect(built.artifactBinding!.creativeProvenance).toMatchObject({ builderModel: "claude-sonnet-5-5" });
  const file = path.join(f.rootDir, "src/context", f.childId, built.artifactBinding!.localArtifactPath);
  const html = fs.readFileSync(file, "utf8");
  // Code, not the model, loads Sunny's contract and locks the game off the internet.
  expect(html).toContain('<script src="/games/_contract.js"></script>');
  expect(html).toMatch(/Content-Security-Policy[^>]*connect-src 'none'/);
  // Every one of her frozen items stays on the node, so each answer can bind to its item.
  expect(Object.keys(built.evidenceContract.spellingItems ?? {})).toHaveLength(2);
  const url = NODE_REGISTRY["generated-game"]!.getUrl!({ id: built.nodeId, type: "generated-game", words: ["night", "light"], gameHtmlPath: built.artifactBinding!.localArtifactPath, date: f.homeworkId,
    spellingItemBindings: [{ itemId: "item-night", word: "night" }] } as never, { childId: f.childId, companion: "elli", previewParam: "" } as never);
  expect(url).toMatch(new RegExp(`^/api/homework/game/${f.childId}/school-words/[^?]+\\.html\\?`));
  expect(new URL(url, "http://kiosk").searchParams.get("spellingItemBindings")).toContain("item-night");
});

// BUGS.md S5, 2026-11-08: Ila's board 5 choice card "Letter Keeper" (her generated game) showed the visual-explainer
// picture. A next-board stop borrows the last stop's look, and the builder kept that borrowed look even when it was
// another game type's icon. Why the human caught it: the card showed the wrong game. Why logs missed it: artwork is
// not logged at bind. Why the lab missed it: fixtures always used a painted picture, never a type icon.
it("gives her built game its own game icon, not the icon of the stop it borrowed a look from", async () => {
  const f = fixture(undefined, "/thumbnails/activities/visual-explainer.svg");
  await plannedBoard(f);
  const ready = await prepareSuccessorBoard({ childId: f.childId, homeworkId: f.homeworkId, spellingGameClient: recordedBuilder([GOOD]).client }, { rootDir: f.rootDir });
  const built = ready.nodes.find(row => row.implementationType === "generated-game")!;
  expect(built.artifactBinding!.localArtworkPath).toBe("/thumbnails/activities/generated-game.svg");
  expect(built.artwork.localPath).toBe("/thumbnails/activities/generated-game.svg");
});

it("sends a game whose answers could not bind back once, with the problem, and keeps the repaired game", async () => {
  const f = fixture();
  await plannedBoard(f);
  const builder = recordedBuilder([UNBOUND, GOOD]);
  const ready = await prepareSuccessorBoard({ childId: f.childId, homeworkId: f.homeworkId, spellingGameClient: builder.client }, { rootDir: f.rootDir });
  expect(builder.requests).toHaveLength(2);
  expect(JSON.stringify(builder.requests[1].messages.at(-1).content)).toMatch(/openSpellingItem/);
  const built = ready.nodes.find(row => row.implementationType === "generated-game")!;
  expect(built.notReadyReason).toBeUndefined();
  expect(fs.readFileSync(path.join(f.rootDir, "src/context", f.childId, built.artifactBinding!.localArtifactPath), "utf8")).toContain("openSpellingItem");
});

it("degrades only her game to Not ready when the repair still cannot bind answers, and never buys it again", async () => {
  const f = fixture();
  await plannedBoard(f);
  const builder = recordedBuilder([UNBOUND]);
  const ready = await prepareSuccessorBoard({ childId: f.childId, homeworkId: f.homeworkId, spellingGameClient: builder.client }, { rootDir: f.rootDir });
  expect(builder.requests).toHaveLength(2);
  const built = ready.nodes.find(row => row.implementationType === "generated-game")!;
  expect(built.notReadyReason).toMatch(/generated_game_problems/);
  expect(preparingBoardInstance(getLearningCycle(f.childId, f.homeworkId, { rootDir: f.rootDir })!)).toBeUndefined();
  await prepareSuccessorBoard({ childId: f.childId, homeworkId: f.homeworkId, spellingGameClient: builder.client }, { rootDir: f.rootDir });
  expect(builder.requests).toHaveLength(2);
});

// 2026-11-08 owner (Ila's "inport"): her game could only be described by a story, so the Planner had no way to
// build a game aimed at the m before p it kept seeing. The focus it names now reaches the builder's ask.
it("aims her game at the one error the Planner names", async () => {
  const f = fixture();
  (f.decision.nextInstruments[0] as Record<string, unknown>).focus = "the m before p in import";
  const planned = await plannedBoard(f);
  expect(readDoorRequest(plannerRequests.at(-1)).properties("add_step")?.focus).toBeTruthy();
  expect(planned.nodes.find(row => row.implementationType === "generated-game")).toMatchObject({ focus: "the m before p in import" });
  const builder = recordedBuilder([GOOD]);
  await prepareSuccessorBoard({ childId: f.childId, homeworkId: f.homeworkId, spellingGameClient: builder.client }, { rootDir: f.rootDir });
  expect(builder.requests[0].messages[0].content as string).toContain("- What this game is aimed at: the m before p in import");
});

// 2026-11-08 Reina (math Boss, stop 4): "the hints, I tried them all, and they kind of were too long. They didn't
// make sense." Matilda saved it as a product issue, but no builder ever read it, so her next games were written
// blind. The human heard it; the logs recorded it ([product-issue] [recorded]); the lab never asked whether what
// she says about Sunny's games reaches the one who builds them. Facts only: her words, where, when.
it("shows the builder what she said about Sunny's games, in her own words, and leaves the conclusion to it", async () => {
  const f = fixture();
  recordProductIssue({ childId: f.childId, activityId: "generated-game", nodeId: "practice", issueType: "flow_complaint", severity: "medium", source: "child_utterance", confidence: 0.9,
    childUtterance: "the hints were too long, they didn't make sense", evidenceText: "Hints too long.", createdAt: "2026-11-08T22:20:00Z" }, { rootDir: f.rootDir });
  recordProductIssue({ childId: f.childId, activityId: "pronunciation", issueType: "companion_lag", severity: "medium", source: "observed_behavior", confidence: 0.7,
    childUtterance: "session transcript contained product complaint", evidenceText: "Audit.", createdAt: "2026-11-08T22:49:00Z" }, { rootDir: f.rootDir });
  await plannedBoard(f);
  const builder = recordedBuilder([GOOD]);
  await prepareSuccessorBoard({ childId: f.childId, homeworkId: f.homeworkId, spellingGameClient: builder.client }, { rootDir: f.rootDir });
  const ask = builder.requests[0].messages[0].content as string;
  expect(ask).toContain(`2026-11-08, at \\"Word workshop\\": \\"the hints were too long, they didn't make sense\\"`);
  expect(ask).not.toContain("session transcript contained product complaint");
});

// 2026-11-09 Ila: a built game hid its keyboard behind an unexplained step; the companion could not see the step.
it("asks every built game to report each step and its on-screen instruction", async () => {
  const { buildSpellingGameAsk, buildMathGameAsk } = await import("./spellingGameBuilder");
  const f = fixture();
  const cycle = getLearningCycle(f.childId, f.homeworkId, { rootDir: f.rootDir })!;
  const node = cycle.nodes[0];
  for (const ask of [buildSpellingGameAsk({ cycle, node, rootDir: f.rootDir }), buildMathGameAsk({ cycle, node, rootDir: f.rootDir })]) {
    expect(ask).toContain('window.reportStep("<short step name>", "<the instruction on screen>")');
  }
});

// Reina 2026-11-22 ("it talks too much and doesn't follow up"): built games sent chat and praise ("Ray-nah, first puzzle
// is up…", "check yourself like a champ") as narration, spoken in her companion's voice over her live replies. Why the
// human caught it: lines repeated word for word and never answered her. Why logs missed it: narration was logged as
// speech, not as who wrote it. Why the lab missed it: the ask told every game its companion "speaks for the game".
it("asks every built game for narration of on-screen text only; her companion does the talking", async () => {
  const { buildSpellingGameAsk, buildMathGameAsk } = await import("./spellingGameBuilder");
  const f = fixture();
  const cycle = getLearningCycle(f.childId, f.homeworkId, { rootDir: f.rootDir })!;
  for (const ask of [buildSpellingGameAsk({ cycle, node: cycle.nodes[0], rootDir: f.rootDir }), buildMathGameAsk({ cycle, node: cycle.nodes[0], rootDir: f.rootDir })]) {
    expect(ask).not.toMatch(/speaks for the game/);
    expect(ask).not.toMatch(/companion reads the instruction aloud/i);
    expect(ask).toContain('text: "<the same on-screen text>"');
  }
});

// Owner 2026-11-23 (board 13, "Tap the peek digit"): the ask told every game a narrator reads its instructions, so
// every game was narrated and the designer never chose. The narrator is one tool the designer may use or not; the
// Planner sees what each game said (read_board_wording) and what it yielded, and keeps or drops it.
it("offers the narrator as the designer's choice, not a requirement", async () => {
  const { buildSpellingGameAsk, buildMathGameAsk } = await import("./spellingGameBuilder");
  const f = fixture();
  const cycle = getLearningCycle(f.childId, f.homeworkId, { rootDir: f.rootDir })!;
  for (const ask of [buildSpellingGameAsk({ cycle, node: cycle.nodes[0], rootDir: f.rootDir }), buildMathGameAsk({ cycle, node: cycle.nodes[0], rootDir: f.rootDir })]) {
    expect(ask).toMatch(/narrator.*(your choice|if you want)/i);
    expect(ask).not.toMatch(/The narrator reads the instruction aloud/);
    expect(ask).not.toMatch(/A narrator reads aloud only what is on screen/);
    expect(ask).not.toMatch(/never chat, praise or her name/);
  }
});

// BUGS.md 2026-11-09 (human-caught): a child typed a word and one more dashed box remained; she and her parent counted
// the boxes as letters and read it as a missing letter. Steering audit 2026-12-13: the ask carried that day as a dated
// table scene with a child's name and one of her list words, in every child's prompt (public repo). The builder keeps
// the fact about how boxes on screen are read; no child's name, word or day rides along.
it("states the box fact to the spelling builder without any child's name, list word or dated scene", async () => {
  const { buildSpellingGameAsk } = await import("./spellingGameBuilder");
  const f = fixture();
  const cycle = getLearningCycle(f.childId, f.homeworkId, { rootDir: f.rootDir })!;
  const ask = buildSpellingGameAsk({ cycle, node: cycle.nodes[0], rootDir: f.rootDir });
  expect(ask).toMatch(/count each dash or box on screen as one letter/i);
  expect(ask).not.toContain("dormant");
  expect(ask).not.toMatch(/Seen at this family/);
});

// Steering audit 2026-12-13 (owner: "feel free to use the companion in any type of game if it's warranted"). Both asks
// told the builder only that the companion can react to events; nothing said she may take part in the game, so no
// built game ever considered it. Both asks also asserted one diagnosis for every child, beside the chart that already
// states her demographics when they are recorded. The door is open, named from her chart; the diagnosis line is gone.
it("opens the companion door in both game asks and states no diagnosis for every child", async () => {
  const { buildSpellingGameAsk, buildMathGameAsk } = await import("./spellingGameBuilder");
  const f = fixture();
  const cycle = getLearningCycle(f.childId, f.homeworkId, { rootDir: f.rootDir })!;
  for (const ask of [buildSpellingGameAsk({ cycle, node: cycle.nodes[0], rootDir: f.rootDir }), buildMathGameAsk({ cycle, node: cycle.nodes[0], rootDir: f.rootDir })]) {
    expect(ask).toMatch(/Feel free to use her in the game if it is warranted/);
    expect(ask).toContain("window.GAME_PARAMS.companionName");
    expect(ask).toMatch(/never write her lines on screen/);
    expect(ask).not.toMatch(/She is dyslexic/);
  }
});

// BUGS.md 2026-11-08 / owner 2026-11-13 ("garbage in, garbage out"): built games never reported hints, and the ask told
// them Sunny keeps only her first answer, so retries and help went unreported. Every built game is now asked to report
// every answer and every hint, and Sunny records whether the game it got can report hints.
it("asks every built game to report every answer and every hint, and records whether it does", async () => {
  const { buildSpellingGameAsk, buildMathGameAsk } = await import("./spellingGameBuilder");
  const f = fixture();
  const cycle = getLearningCycle(f.childId, f.homeworkId, { rootDir: f.rootDir })!;
  const spelling = buildSpellingGameAsk({ cycle, node: cycle.nodes[0], rootDir: f.rootDir }), math = buildMathGameAsk({ cycle, node: cycle.nodes[0], rootDir: f.rootDir });
  expect(spelling).toContain('window.reportHint("<the word>", "<what the hint showed her>")');
  expect(math).toContain('window.reportHint("<itemId>", "<what the hint showed her>")');
  expect(math).not.toContain("keeps her first answer");
  expect(math).toContain("every answer she gives, retries too");
  const planned = await plannedBoard(f);
  const node = planned.nodes.find(row => preparingBoardInstance(planned)!.nodeIds.includes(row.nodeId))!;
  const builder = recordedBuilder([GOOD.replace("</script>", 'function showHint(id){ window.reportHint(id, "Count by tens"); }</script>')]);
  const ready = await prepareSuccessorBoard({ childId: f.childId, homeworkId: f.homeworkId, spellingGameClient: builder.client }, { rootDir: f.rootDir });
  expect(ready.nodes.find(row => row.nodeId === node.nodeId)!.artifactBinding!.creativeProvenance).toMatchObject({ reportsHints: true });
});

// 2026-11-09 owner, after Ila's Spelling Voice Gate (the highlight of her day; she wanted to see what was behind the
// door): a game she loved could only be replayed with its own words, because its words were written into it. The
// Planner was missing a tool, not a rule: build from a game she played, so she keeps the mechanic she already
// learned and gets new content behind the door. Whether and when to reuse stays the Planner's call.
it("builds her next game from a game she played when the Planner names it, keeping what she already learned", async () => {
  const playedPath = "/homework/games/school-words/voice-gate.html";
  const f = fixture({ title: "Spelling Voice Gate", path: playedPath });
  // Her completed game is a built-for-her game with its finished HTML in her folder.
  fs.mkdirSync(path.join(f.rootDir, "src/context", f.childId, "homework/games/school-words"), { recursive: true });
  fs.writeFileSync(path.join(f.rootDir, "src/context", f.childId, playedPath), `<!doctype html><html><body data-sunny-no-help><div id="door">Voice Gate door</div></body></html>`);
  (f.decision.nextInstruments[0] as Record<string, unknown>).buildFrom = "practice";
  const planned = await plannedBoard(f);
  const prompt = plannerCanSee(plannerRequests.at(-1), f.rootDir);
  expect(prompt).toMatch(/games Sunny built for her[^\n]*build_from/);
  expect(prompt).toContain('"title":"Spelling Voice Gate"');
  expect(readDoorRequest(plannerRequests.at(-1)).offered("add_step", "build_from")).toContain("practice");
  expect(planned.nodes.find(row => row.implementationType === "generated-game" && row.nodeId !== "practice")).toMatchObject({ buildFrom: "practice" });
  const builder = recordedBuilder([GOOD]);
  await prepareSuccessorBoard({ childId: f.childId, homeworkId: f.homeworkId, spellingGameClient: builder.client }, { rootDir: f.rootDir });
  const ask = builder.requests[0].messages[0].content as string;
  expect(ask).toContain('Start from "Spelling Voice Gate", a game she already played');
  expect(ask).toContain("Voice Gate door");
  expect(ask).toContain("night");
});

// 2026-11-10, both audits: the builder was told to invent a new world every time and never told which games she
// finished fast, which walled her, or what the Planner concluded about them; lessons about a game went to BUGS.md,
// which only engineers read. Each played game now carries its track record (answers, right, minutes to her first
// answer from the scorecards) and the Planner's own keep / fix / retire note, for the Planner and the builder.
it("gives the Planner and the builder each played game's track record and the Planner's keep, fix or retire note", async () => {
  const playedPath = "/homework/games/school-words/voice-gate.html";
  const f = fixture({ title: "Spelling Voice Gate", path: playedPath });
  fs.mkdirSync(path.join(f.rootDir, "src/context", f.childId, "homework/games/school-words"), { recursive: true });
  fs.writeFileSync(path.join(f.rootDir, "src/context", f.childId, playedPath), "<!doctype html><html><body data-sunny-no-help>gate</body></html>");
  fs.mkdirSync(path.join(f.rootDir, "src/context", f.childId, "homework/scorecards"), { recursive: true });
  fs.writeFileSync(path.join(f.rootDir, "src/context", f.childId, "homework/scorecards/school-words.ndjson"),
    `${JSON.stringify({ sessionId: "s1", startedAt: "2026-11-10T00:22:00Z", homeworkId: "school-words", answers: {}, games: [{ title: "Spelling Voice Gate", answers: 11, right: 5, finished: true, minutesToFirstAnswer: 14.9 }], helpRequests: 4, bugsReported: 1, predictions: { checked: 0, inRange: 0 } })}\n`);
  (f.decision as Record<string, unknown>).gameNotes = [{ game: "practice", verdict: "reuse", why: "She loved the doors once she understood them." }];
  await plannedBoard(f);
  const prompt = plannerCanSee(plannerRequests.at(-1), f.rootDir);
  expect(prompt).toContain('"minutesToFirstAnswer":14.9');
  // Contract 64: the note is its own small write, note_game, not part of decide.
  expect(readDoorRequest(plannerRequests.at(-1)).names).toContain("note_game");
  const builder = recordedBuilder([GOOD]);
  await prepareSuccessorBoard({ childId: f.childId, homeworkId: f.homeworkId, spellingGameClient: builder.client }, { rootDir: f.rootDir });
  const ask = builder.requests[0].messages[0].content as string;
  expect(ask).toContain("14.9");
  expect(ask).toContain("She loved the doors once she understood them.");
});

// 2026-11-10, both audits: the step-report line was added to the builder's ask on 11/9, but no built game had it
// (0 of 16), because the pre-publish check never asked for it. Ila's 15-minute wall stayed invisible to Elli. A game
// that never reports its step is now sent back once with that problem, like a game that cannot save her answers.
it("sends back a built game that never reports its step to her companion", async () => {
  const { spellingGameProblems, gameProblems } = await import("./spellingGameBuilder");
  const silent = GOOD.replace(/window\.reportStep\([^)]*\);?/g, "");
  expect(spellingGameProblems(silent)).toContain("it never reports her step with window.reportStep, so her companion cannot see where she is");
  expect(spellingGameProblems(GOOD)).toEqual([]);
  expect(gameProblems(silent.replace(/openSpellingItem/g, "openItem"), "math")).toContain("it never reports her step with window.reportStep, so her companion cannot see where she is");
});


// S40 (Kappa Pond, 11/20): the built game's own instruction banner covered its rule sign. Every built game is now
// rendered once at the kiosk's size; text that hides a control or a `data-sunny-key` piece goes back for repair, and a
// cover that survives the repair is logged, never a reason to hold back the board.
const COVERED = GOOD.replace("<p>Spell the word Elli says.</p>", '<div data-sunny-key style="position:absolute;top:40px;left:40px;width:300px;height:60px">Rule: listen first</div><div style="position:fixed;top:0;left:0;width:600px;height:200px;background:#fff">Spell the word Elli says, then type it in the box below.</div>');
it("sends back a built game whose text covers its key sign, and keeps the repaired game", async () => {
  const before = process.env.SUNNY_GAME_LAYOUT_CHECK;
  process.env.SUNNY_GAME_LAYOUT_CHECK = "on";
  try {
    const f = fixture();
    await plannedBoard(f);
    const builder = recordedBuilder([COVERED, GOOD]);
    const ready = await prepareSuccessorBoard({ childId: f.childId, homeworkId: f.homeworkId, spellingGameClient: builder.client }, { rootDir: f.rootDir });
    expect(builder.requests).toHaveLength(2);
    expect(JSON.stringify(builder.requests[1].messages.at(-1).content)).toMatch(/covers \\"Rule: listen first\\"/);
    expect(ready.nodes.find(row => row.implementationType === "generated-game")!.notReadyReason).toBeUndefined();
  } finally { if (before === undefined) delete process.env.SUNNY_GAME_LAYOUT_CHECK; else process.env.SUNNY_GAME_LAYOUT_CHECK = before; }
}, 60_000);

it("publishes the game when only a covered piece survives the repair", async () => {
  const before = process.env.SUNNY_GAME_LAYOUT_CHECK;
  process.env.SUNNY_GAME_LAYOUT_CHECK = "on";
  try {
    const f = fixture();
    await plannedBoard(f);
    const builder = recordedBuilder([COVERED, COVERED]);
    const ready = await prepareSuccessorBoard({ childId: f.childId, homeworkId: f.homeworkId, spellingGameClient: builder.client }, { rootDir: f.rootDir });
    expect(builder.requests).toHaveLength(2);
    expect(ready.nodes.find(row => row.implementationType === "generated-game")!.notReadyReason).toBeUndefined();
  } finally { if (before === undefined) delete process.env.SUNNY_GAME_LAYOUT_CHECK; else process.env.SUNNY_GAME_LAYOUT_CHECK = before; }
}, 60_000);

// FREE-01 (owner 2026-12-15, "turn the Sonnet free"): the builder's asks told it what to make and how (genre, mood,
// novelty orders, clue form, input, a universal look). Those orders are gone; every honesty and safety guarantee stays,
// the builder gets facts instead of orders, and what is needed to measure the trial is recorded. Invented words only.
const STEERING = [
  "Make it an adventure she wants to finish", "real stakes", "Impress her any way you can", "Invent something new for her",
  "one fight against a boss", "Make it intense", "a moment of triumph", "most exciting", "Size the page with viewport units or flex",
  "what she does counts more than what she says", "something she will gasp at", "Invent a world", "avoid the first idea",
  "give a clue instead", "a picture or emoji, or a sentence with a blank", "by typing or tapping letters", "A wrong answer never ends the game",
  "(for example listen, tap, type, check)", "Do not repeat or copy them",
  "pictures and motion over words", "big things to tap", "she knows right or wrong the moment she answers", "whether the picture she needs is on screen",
];
const asksFor = async (f: ReturnType<typeof fixture>) => {
  const { buildSpellingGameAsk, buildMathGameAsk } = await import("./spellingGameBuilder");
  const cycle = getLearningCycle(f.childId, f.homeworkId, { rootDir: f.rootDir })!;
  const node = cycle.nodes[0]!;
  const asks: Record<string, string> = {};
  for (const role of ["baseline", "quest", "boss"] as const) {
    asks[`spelling-${role}`] = buildSpellingGameAsk({ cycle, node: { ...node, role }, rootDir: f.rootDir });
    asks[`math-${role}`] = buildMathGameAsk({ cycle, node: { ...node, role }, rootDir: f.rootDir });
  }
  return asks;
};

it("FREE-01 AC1: no ask and no self-look tells the builder what to make or how", async () => {
  const { selfLookAsk } = await import("./spellingGameBuilder");
  const asks = { ...(await asksFor(fixture())), look: selfLookAsk({ fill: 0.9, brief: "A child, age 8." }) };
  for (const [name, ask] of Object.entries(asks)) for (const order of STEERING) expect(`${name}: ${ask.includes(order) ? order : ""}`).toBe(`${name}: `);
  expect(asks.look).toMatch(/describe what the screenshots actually show/);
});

it("FREE-01 AC2: every ask still says how Sunny keeps her answers honest, safe and in its own voice", async () => {
  const asks = await asksFor(fixture());
  for (const [name, ask] of Object.entries(asks)) {
    for (const kept of ["GAME_PARAMS", "fireAttemptEvent", "reportHint", "data-sunny-no-help", "reportStep", "sendNodeComplete", "narration_request", "https://cdn.jsdelivr.net", "https://unpkg.com", "https://cdnjs.cloudflare.com"])
      expect(`${name}: ${ask.includes(kept) ? kept : "missing"}`).toBe(`${name}: ${kept}`);
    if (name.startsWith("spelling")) {
      expect(ask).toContain("window.openSpellingItem(");
      expect(ask).toContain("do not show that word on screen");
      expect(ask).toContain("She spells each word at least once");
      expect(ask).toContain("speechSynthesis is not Sunny's voice");
    } else {
      expect(ask).toContain("window.openItem(");
      expect(ask).toContain("an answer already showing counts as help");
    }
  }
  // A Quest or Boss still checks her own items on her own; the owner's dated wish is a fact, not an order.
  expect(asks["spelling-quest"]).toMatch(/a check of what she can now do on her own with things she has not seen before/);
  expect(asks["math-boss"]).toContain("Owner, 2026-12-15: wants Quest and Boss to be big ordeals");
  expect(asks["spelling-baseline"]).not.toContain("Owner, 2026-12-15");
});

it("FREE-01 AC4: a game that speaks with the browser's own voice goes back, in either subject; Web Audio sound passes", async () => {
  const { spellingGameProblems, gameProblems } = await import("./spellingGameBuilder");
  const robot = GOOD.replace("</script>", "speechSynthesis.speak(new SpeechSynthesisUtterance('hi'));</script>");
  const utterance = GOOD.replace("</script>", "const u = new SpeechSynthesisUtterance('hi');</script>");
  expect(spellingGameProblems(robot).join(" ")).toMatch(/speechSynthesis/);
  expect(spellingGameProblems(utterance).join(" ")).toMatch(/speechSynthesis/);
  expect(gameProblems(robot.replace(/openSpellingItem/g, "openItem"), "math").join(" ")).toMatch(/speechSynthesis/);
  expect(spellingGameProblems(GOOD.replace("</script>", "const ctx = new AudioContext(); const osc = ctx.createOscillator();</script>"))).toEqual([]);
});

it("FREE-01 AC5, AC8: records the mechanic the game declares, saves the ask beside its receipt, and ties its cost to the stop", async () => {
  const { currentUsageContext } = await import("../server/usageContext");
  for (const [html, mechanic] of [[GOOD.replace("<body data-sunny-no-help>", '<body data-sunny-no-help data-sunny-mechanic="sort lanterns into boats">'), "sort lanterns into boats"], [GOOD, "unknown"]] as const) {
    const f = fixture();
    const planned = await plannedBoard(f);
    const node = planned.nodes.find(row => preparingBoardInstance(planned)!.nodeIds.includes(row.nodeId))!;
    const requests: any[] = [], contexts: any[] = [];
    const client: SpellingGameClient = { messages: { stream: (request: any) => { requests.push(request); contexts.push({ ...currentUsageContext() });
      return { finalMessage: async () => ({ content: [{ type: "text", text: html }], usage: { input_tokens: 10, output_tokens: 10 }, stop_reason: "end_turn" }) as never }; } } };
    const ready = await prepareSuccessorBoard({ childId: f.childId, homeworkId: f.homeworkId, spellingGameClient: client }, { rootDir: f.rootDir });
    const built = ready.nodes.find(row => row.nodeId === node.nodeId)!;
    // Recorded, never enforced: a missing mechanic is "unknown" and costs no repair call.
    expect(requests).toHaveLength(1);
    const provenance = built.artifactBinding!.creativeProvenance as Record<string, unknown>;
    expect(provenance.mechanic).toBe(mechanic);
    const askFile = path.join(f.rootDir, "src/context", f.childId, String(provenance.builderAskPath));
    expect(fs.readFileSync(askFile, "utf8")).toBe(requests[0].messages[0].content);
    expect(fs.existsSync(path.join(path.dirname(askFile), "generated-game-1.stage.json"))).toBe(true);
    const boardId = preparingBoardInstance(planned)?.boardId ?? (ready.boards ?? []).find(board => board.nodeIds.includes(node.nodeId))!.boardId;
    expect(contexts[0]).toMatchObject({ childId: f.childId, nodeId: node.nodeId, boardId });
  }
}, 30_000);

it("FREE-01 AC6: a Quest ask lists her earlier Quest and Boss games as cards, unplayed ones as unplayed, never another child's", async () => {
  const { buildSpellingGameAsk } = await import("./spellingGameBuilder");
  const f = fixture();
  const dir = path.join(f.rootDir, "src/context", f.childId, "homework/cycles");
  const bound = (nodeId: string, role: string, title: string, state: string, mechanic?: string) => ({ nodeId, role, title, state, implementationType: "generated-game",
    artifactBinding: { localArtifactPath: `/homework/games/old/${nodeId}.html`, ...(mechanic ? { creativeProvenance: { mechanic } } : {}) }, evidenceContract: {} });
  const answer = (nodeId: string, item: string, correct: boolean) => ({ observationId: `${nodeId}-${item}`, sourceId: `activity:s1:${nodeId}`, itemId: item, constructLinks: [],
    result: { correct }, assistance: { status: "unassisted", scaffolds: [] }, exposure: "unseen", provenance: "independent_probe", observedAt: "2026-11-20T10:00:00Z", confounds: [] });
  fs.writeFileSync(path.join(dir, "old-words.json"), JSON.stringify({ childId: f.childId, homeworkId: "old-words", domain: "spelling", decisionHistory: [], boards: [],
    nodes: [bound("q-old", "quest", "Lantern Ferry", "completed", "sort lanterns into boats"), bound("b-old", "boss", "Fog Tower", "ready")],
    observations: [answer("q-old", "w1", true), answer("q-old", "w2", false)] }));
  fs.writeFileSync(path.join(dir, "misfiled.json"), JSON.stringify({ childId: "other-child", homeworkId: "misfiled", domain: "spelling", decisionHistory: [], boards: [],
    nodes: [bound("q-x", "quest", "Someone Else's Quest", "completed", "x")], observations: [] }));
  const cycle = getLearningCycle(f.childId, f.homeworkId, { rootDir: f.rootDir })!;
  const ask = buildSpellingGameAsk({ cycle, node: { ...cycle.nodes[0]!, role: "quest" }, rootDir: f.rootDir });
  expect(ask).toMatch(/"title":"Lantern Ferry","role":"quest"[^\n]*"mechanic":"sort lanterns into boats"[^\n]*"play":"finished"[^\n]*"answers":2,"right":1[^\n]*"firstTriesAlone":"1 right of 2"/);
  expect(ask).toMatch(/"title":"Fog Tower","role":"boss"[^\n]*"mechanic":"unknown"[^\n]*"play":"built, not played"/);
  expect(ask).not.toContain("Someone Else's Quest");
});

// COST-02 (owner 2026-12-14, "reuse games she already played well, isn't that the point"): math games she played come
// back with new problems at no cost since 11/24, but a spelling game never could: replaySourceFor refused every spelling
// game, so the Planner saw "a full build" on every spelling game she loved and each reuse bought a new build. Why the
// human caught it: the credit ran out in a day. Why logs did not: a reuse logged as an ordinary [build] [received]. Why
// the lab missed it: the build_from test above checks the builder SAW the old game, never that no build was bought.
// Same rule as math: a game that reads her words at play time, with none of its old words in its code, comes back as it is.
const WRITTEN_IN = GOOD.replace("const words = window.GAME_PARAMS.words;", 'const words = ["night", "light"];');
function playedSpellingGame(html: string) {
  const playedPath = "/homework/games/school-words/lantern-harbor.html";
  const f = fixture({ title: "Lantern Harbor", path: playedPath });
  fs.mkdirSync(path.join(f.rootDir, "src/context", f.childId, "homework/games/school-words"), { recursive: true });
  fs.writeFileSync(path.join(f.rootDir, "src/context", f.childId, playedPath), html);
  (f.decision.nextInstruments[0] as Record<string, unknown>).buildFrom = "practice";
  return { f, played: path.join(f.rootDir, "src/context", f.childId, playedPath) };
}

it("tells the spelling builder her words arrive at play time, so the game can come back later with new words (COST-02)", async () => {
  const f = fixture();
  await plannedBoard(f);
  const builder = recordedBuilder([GOOD]);
  await prepareSuccessorBoard({ childId: f.childId, homeworkId: f.homeworkId, spellingGameClient: builder.client }, { rootDir: f.rootDir });
  const ask = builder.requests[0].messages[0].content as string;
  expect(ask).toMatch(/read (them|her words) from (there|window\.GAME_PARAMS)/i);
  expect(ask).toMatch(/never write them into the game's code/i);
  expect(ask).toMatch(/new words/i);
});

it("shows the Planner a played spelling game that reads its words at play time comes back with no build cost (COST-02)", async () => {
  const { f } = playedSpellingGame(GOOD);
  await plannedBoard(f);
  expect(plannerCanSee(plannerRequests.at(-1), f.rootDir)).toContain("no build cost");
});

it("brings back a played spelling game with this step's words and buys no build (COST-02)", async () => {
  const { f, played } = playedSpellingGame(GOOD);
  const planned = await plannedBoard(f);
  const step = planned.nodes.find(row => row.implementationType === "generated-game" && row.nodeId !== "practice")!;
  expect(step.buildFrom).toBe("practice");
  const log = vi.spyOn(console, "log");
  const builder = recordedBuilder([GOOD]);
  const ready = await prepareSuccessorBoard({ childId: f.childId, homeworkId: f.homeworkId, spellingGameClient: builder.client }, { rootDir: f.rootDir });
  expect(builder.requests).toHaveLength(0);
  expect(log.mock.calls.flat().join("\n")).toMatch(/\[library\] \[replay\] \[bound\][^\n]*provider_calls=0/);
  const bound = ready.nodes.find(row => row.nodeId === step.nodeId)!;
  expect(bound.artifactBinding?.validationStatus).toBe("passed");
  const contextDir = path.join(f.rootDir, "src/context", f.childId);
  expect(fs.readFileSync(path.join(contextDir, bound.artifactBinding!.localArtifactPath), "utf8")).toBe(fs.readFileSync(played, "utf8"));
  // Her answers bind to this step's words: the step's own spelling items are what the game is served.
  expect(Object.values(bound.evidenceContract.spellingItems ?? {}).map(item => item.word).sort()).toEqual([...bound.academicTarget.targets].sort());
  log.mockRestore();
});

it("rebuilds a played spelling game whose old words are written into its code, so no answer lands under the wrong word (COST-02)", async () => {
  const { f } = playedSpellingGame(WRITTEN_IN);
  await plannedBoard(f);
  expect(plannerCanSee(plannerRequests.at(-1), f.rootDir)).toContain("a full build");
  const builder = recordedBuilder([GOOD]);
  await prepareSuccessorBoard({ childId: f.childId, homeworkId: f.homeworkId, spellingGameClient: builder.client }, { rootDir: f.rootDir });
  expect(builder.requests).toHaveLength(1);
});
