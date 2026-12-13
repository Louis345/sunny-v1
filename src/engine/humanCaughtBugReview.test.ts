import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, describe, expect, it } from "vitest";
import {
  SEEDED_HUMAN_BUG_INVARIANTS,
  buildHumanCaughtBugReview,
  buildInvariantCoverage,
  renderHumanCaughtBugReviewMarkdown,
  type LabInvariant,
} from "./humanCaughtBugReview";

describe("human-caught bug review", () => {
  const roots: string[] = [];

  afterEach(() => {
    for (const root of roots.splice(0)) {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  function root(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-human-miss-"));
    roots.push(dir);
    return dir;
  }

  function writeSessionFixture(rootDir: string): string {
    const sessionDir = path.join(rootDir, "logs", "sessions", "fixture");
    fs.mkdirSync(sessionDir, { recursive: true });
    fs.writeFileSync(
      path.join(sessionDir, "transcript.md"),
      [
        "**assistant:** You crushed that Word Radar - 100 percent perfect!",
        "**user:** I thought the boxes would fill in.",
      ].join("\n"),
      "utf8",
    );
    fs.writeFileSync(
      path.join(sessionDir, "events.ndjson"),
      [
        JSON.stringify({
          component: "game_narration",
          action: "speak",
          text: "Ayla, word radar is ready.",
        }),
      ].join("\n") + "\n",
      "utf8",
    );
    fs.writeFileSync(
      path.join(sessionDir, "game-traces.ndjson"),
      [
        JSON.stringify({
          type: "node_complete",
          game: "word-radar",
          activityId: "word-radar",
          accuracy: 0.6,
          missedWords: ["thousand", "understood"],
          correctWords: ["machine", "pair", "wait"],
        }),
      ].join("\n") + "\n",
      "utf8",
    );
    return sessionDir;
  }

  it("turns a human observation into a review with evidence, lab gap, and product invariant", () => {
    const projectRoot = root();
    const sessionDir = writeSessionFixture(projectRoot);

    const review = buildHumanCaughtBugReview({
      rootDir: projectRoot,
      sessionDir,
      bug: "The Word Radar mic should play the word, the empty boxes look fillable, and Elli said 100 percent perfect when evidence was 60 percent.",
      generatedAt: "2026-05-17T18:30:00.000Z",
    });

    expect(review.humanObservation).toContain("Word Radar mic");
    expect(review.sessionEvidence.some((item) => item.code === "word_radar_narration_request_missing")).toBe(true);
    expect(review.sessionEvidence.some((item) => item.code === "word_radar_overpraise_contradicts_evidence")).toBe(true);
    expect(review.logEvidence).toContain("Word Radar completed at 60%");
    expect(review.labGap).toContain("child-perception");
    expect(review.missingAssertion).toContain("visible mic");
    expect(review.proposedInvariant).toContain("product invariant");
    expect(review.suggestedFailingTest).toContain("Word Radar");
    expect(review.suggestedOrganicFixCategory).not.toMatch(/if word is|if child is/i);

    const markdown = renderHumanCaughtBugReviewMarkdown(review);
    expect(markdown).toContain("Why did the human catch it?");
    expect(markdown).toContain("Why did the AI lab miss it?");
  });

  it("classifies spoken spelling that disappears after successful word playback", () => {
    const projectRoot = root();
    const sessionDir = path.join(projectRoot, "logs", "sessions", "voice-handoff-fixture");
    fs.mkdirSync(sessionDir, { recursive: true });
    fs.writeFileSync(path.join(sessionDir, "transcript.md"), "", "utf8");
    fs.writeFileSync(
      path.join(sessionDir, "events.ndjson"),
      [
        JSON.stringify({
          ts: "2026-09-30T20:40:00.000Z",
          type: "narration_request",
          game: "word-radar",
          word: "indicate",
          itemId: "word-3",
        }),
        JSON.stringify({
          ts: "2026-09-30T20:40:01.000Z",
          component: "game_narration",
          action: "playback_done",
          activityId: "word-radar",
          itemId: "word-3",
        }),
        JSON.stringify({
          ts: "2026-09-30T20:40:01.100Z",
          component: "speech_connection",
          action: "reconnecting",
        }),
        JSON.stringify({
          ts: "2026-09-30T20:40:02.000Z",
          component: "speech_connection",
          action: "connected",
        }),
      ].join("\n") + "\n",
      "utf8",
    );
    fs.writeFileSync(path.join(sessionDir, "game-traces.ndjson"), "", "utf8");

    const review = buildHumanCaughtBugReview({
      rootDir: projectRoot,
      sessionDir,
      bug: "She heard indicate, spelled it out loud, and no letters registered, so she could not finish the board.",
      generatedAt: "2026-09-30T20:45:00.000Z",
    });

    expect(review.sessionEvidence).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: "word_radar_spoken_response_missing_after_playback",
          severity: "high",
        }),
      ]),
    );
    expect(review.labMissCause).toEqual(
      expect.arrayContaining(["log_signal_missing", "lab_assertion_missing"]),
    );
    expect(review.missingAssertion).toContain("child-response capture proof");
  });

  it("writes the miss-review artifact set under the sandbox", () => {
    const projectRoot = root();
    const sessionDir = writeSessionFixture(projectRoot);

    const review = buildHumanCaughtBugReview({
      rootDir: projectRoot,
      sessionDir,
      bug: "Word Radar said perfect even though the evidence was not perfect.",
      generatedAt: "2026-05-17T18:35:00.000Z",
      writeFiles: true,
    });

    expect(review.outDir).toContain(path.join(".sunny-sandbox", "lab", "miss-reviews"));
    expect(fs.existsSync(path.join(review.outDir, "human-caught-bug-review.json"))).toBe(true);
    expect(fs.existsSync(path.join(review.outDir, "human-caught-bug-review.md"))).toBe(true);
  });

  it("marks known human-caught bugs as blocking until they have a matching invariant", () => {
    const known: LabInvariant[] = [
      {
        code: "word_radar_audio_affordance_requires_narration",
        source: "human_caught_bug",
        invariant: "Visible hear controls must produce audio proof.",
        suggestedFailingTest: "Word Radar mic click emits narration_request.",
      },
    ];

    expect(buildInvariantCoverage({ knownHumanBugInvariants: known, coveredInvariantCodes: [] })).toMatchObject({
      missingCount: 1,
      blockingFailures: ["word_radar_audio_affordance_requires_narration"],
    });
    expect(
      buildInvariantCoverage({
        knownHumanBugInvariants: known,
        coveredInvariantCodes: ["word_radar_audio_affordance_requires_narration"],
      }),
    ).toMatchObject({
      missingCount: 0,
      blockingFailures: [],
    });
  });

  it("keeps the freedom-first, organic and human-caught-bug rules at the top of AGENTS.md", () => {
    const text = fs.readFileSync(path.join(process.cwd(), "AGENTS.md"), "utf8");
    const lines = text.split("\n").filter((line) => line.trim()).slice(0, 3);

    expect(lines[0]).toContain("Freedom first");
    expect(lines[1]).toContain("Organic first");
    expect(lines[2]).toContain("Every human-caught child-session bug must become a lab invariant");
  });

  it("seeds lab invariants for the latest source-of-truth and pronunciation escapes", () => {
    const codes = SEEDED_HUMAN_BUG_INVARIANTS.map((invariant) => invariant.code);

    expect(codes).toContain("target_purpose_must_travel_with_selected_target");
    expect(codes).toContain("pronunciation_homophone_equivalence");
    expect(codes).toContain("single_audio_owner_per_activity");
    expect(codes).toContain("companion_unlock_claim_requires_board_truth");
    expect(codes).toContain("post_session_adaptation_diff_required");
    expect(codes).toContain("route_preview_must_match_authored_action");
    expect(codes).toContain("preview_runtime_blocks_learning_writes");
    expect(codes).toContain("companion_transcript_is_one_child_turn");
    expect(codes).toContain("companion_conversation_persists_until_dismissed");
    expect(codes).toContain("parent_preview_is_visible_and_inspectable");
    expect(codes).toContain("fun_rating_selection_is_cumulative_and_stable");
    expect(codes).toContain("companion_does_not_obscure_currency");
    expect(codes).toContain("companion_help_reserves_activity_safe_area");
    expect(codes).toContain("active_companion_identity_is_canonical");
    expect(codes).toContain("quest_requires_independent_correct_baseline_evidence");
    expect(codes).toContain("microphone_stream_requires_audible_input_proof");
    expect(codes).toContain("route_guidance_is_not_a_fake_activity");
    expect(codes).toContain("board_companion_preserves_route_visibility");
    expect(codes).toContain("missing_node_art_has_a_stable_fallback");
    expect(codes).toContain("progressive_generation_starts_ready_work_concurrently");
    expect(codes).toContain("word_radar_spoken_response_requires_capture_proof");
    expect(codes).toContain("academic_node_launch_matches_evidence_contract");
  });
});
