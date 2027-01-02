import { z } from 'zod';
import { eventId } from '../eventId';
import { PATTERN_IDS } from './patterns';
const text = z.string().trim().min(1).max(4096);
const word = text.refine(s => s === s.trim() && s === s.toLowerCase(), 'canonical lowercase word');
const date = z.iso.date();
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const probability = z.number().min(0).max(1);
const instant = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
const range = z.strictObject({ min: probability, max: probability }).refine(e => e.min <= e.max, 'expected min <= max');
const strings = z.array(text).max(1000).refine(a => new Set(a).size === a.length);
const uniqueWords = z.array(word).min(1).max(1000).refine(a => new Set(a).size === a.length);
const aid = { assignmentId: text };
const lessonCode = z.string().regex(/^\d{1,2}\.\d{1,2}$/);
export const teachingProgram = z.strictObject({title:text,cards:z.array(z.strictObject({word,instruction:text})).min(1).max(100).refine(a=>new Set(a.map(c=>c.word)).size===a.length)});
export const schemas = {
    'stimulus.played': z.strictObject({...aid,sessionId:text,itemId:text,playbackId:text,speechRates:z.array(z.number().min(0.7).max(1.2)).min(1).max(100).nullable(),delivered:z.boolean()}),
    'activity.limited': z.strictObject({...aid,sessionId:text,nodeId:text,launchId:text,sourceEventId:text,reason:z.enum(['non_spelling_response','per_word_results_unavailable']),rawChoice:z.string().max(4096).nullable(),aggregateAccuracy:probability.nullable()}),
    'test_schedule.set': z.discriminatedUnion('kind',[z.strictObject({changeId:text,kind:z.literal('weekday'),weekday:z.number().int().min(0).max(6).nullable()}),z.strictObject({changeId:text,kind:z.literal('assignment'),assignmentId:text,testDate:date.nullable()})]),
    'engagement.observed': z.strictObject({ ...aid, sessionId: text, nodeId: text, itemId: text.nullable(), observationId: text, metric: z.enum(['first_input_ms', 'idle_gap_ms', 'audio_replays', 'erase_burst', 'rapid_wrong_attempts', 'skipped', 'not_sure', 'quit_mid_node', 'help_requests', 'session_duration_ms', 'returned_later_day']), value: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER) }),
    'child.profile_set': z.strictObject({ displayName: text, interests: strings.optional(), supportNeeds: strings.optional(), companion: text.optional(), readingLevel: text.optional() }),
    'assignment.ingested': z.strictObject({ ...aid, words: uniqueWords, testDate: date.nullable(), sourcePhotoHash: hash, sourceKind: z.enum(['image','parent_transcription']).optional() }),
    'words.tagged': z.strictObject({ ...aid, taxonomyVersion: z.literal(1), tags: z.array(z.strictObject({ word, patterns: z.array(z.enum(PATTERN_IDS)).min(1).refine(a => new Set(a).size === a.length) })).min(1).max(1000) }),
    'prediction.prior': z.strictObject({ ...aid, word, pCorrect: probability, expectedError: text, confidence: probability, provenance:z.strictObject({asOfSequence:z.number().int().min(0),modelId:text}).optional() }),
    'item.presented': z.strictObject({ ...aid, provenance: z.strictObject({nodeId:text,launchId:text,sourceItemId:text}).optional(), sessionId: text, itemId: text, word, acceptedForms: uniqueWords, instrument: z.enum(['discovery', 'practice', 'recall_check']), role: z.enum(['measure', 'practice']), protocolVersion: z.literal(1), shown: z.strictObject({ lettersVisible: z.boolean().nullable(), hint: z.boolean().nullable(), companionHelp: z.boolean().nullable() }) }),
    'response.observed': z.strictObject({ ...aid, sourceResponseId:text.optional(), sessionId: text, itemId: text, attempt: z.number().int().min(1), rawResponse: z.string().max(4096).nullable(), status: z.enum(['answered', 'unknown', 'skipped', 'ambiguous']), support: z.strictObject({ audioReplays: z.number().int().min(0).nullable(), spellingShown: z.boolean().nullable(), hint: z.boolean().nullable(), companionHelp: z.boolean().nullable() }) }).refine(p => p.status !== 'answered' || p.rawResponse !== null, 'answered response requires captured text'),
    'plan.decided': z.strictObject({ ...aid, decisionIndex: z.number().int().min(1), action: z.enum(['targeted_practice', 'collect_evidence', 'await_calibration']), evaluationIds: strings.min(1), responseIds: strings.min(1), program: teachingProgram.optional() }),
    'readiness.forecast': z.strictObject({ ...aid, scheduledTestDate:date.nullable().optional(), scheduleFactId:text.nullable().optional(), probabilities: z.array(z.strictObject({ word, pCorrect: probability })).min(1).max(1000), uncertainty: text, missingEvidence: strings, responseIds: strings.min(1) }),
    // A cross-week claim about how she learns (teaching-record spec, Phase 2). The evidence query is closed and
    // code-owned: words and/or frozen pattern tags, one metric, an expected range. Code scores it; the claim never changes.
    'learner.hypothesis': z.strictObject({ hypothesisId: text, claim: text, decisionIds: strings, formedInAssignmentId: text,
        scope: z.strictObject({ patterns: z.array(z.enum(PATTERN_IDS)).max(PATTERN_IDS.length).refine(a => new Set(a).size === a.length), words: z.array(word).max(200).refine(a => new Set(a).size === a.length) })
            .refine(s => s.patterns.length + s.words.length > 0, 'a claim names words or patterns'),
        metric: z.enum(['first_try_unassisted', 'school_test']),
        expected: z.strictObject({ min: probability, max: probability }).refine(e => e.min <= e.max, 'expected min <= max'),
        falsifier: text, horizonDays: z.number().int().min(7).max(365) }),
    // Owner 2026-12-02: every graded test of any subject, with the teacher's marks, the help given and her notes, and
    // an AI reading of the paper kept beside the teacher's mark. The paper is a document; the original stays on Saori.
    'document.ingested': z.strictObject({ documentId: text, kind: z.enum(['graded_test', 'homework', 'report_card', 'iep', 'newsletter', 'conference', 'other']),
        subject: text.nullable(), documentDate: date.nullable(), author: text.nullable(), fileHash: hash, fileName: text, keptAt: text, pages: z.number().int().min(1).max(500),
        parentNote: text.optional(),
        // Where the child came from (school-paper sorter): her name on the paper, a parent's check, or a newsletter's file name.
        childFrom: z.enum(['name_on_paper', 'parent_checked', 'file_name']).optional() }),
    'graded_test.recorded': z.strictObject({ testId: text, assignmentId: text.nullable(), subject: text, title: text, testDate: date, documentId: text,
        score: z.strictObject({ points: z.number().min(0), max: z.number().positive(), markedBy: z.literal('teacher') }).refine(s => s.points <= s.max, 'points <= max').nullable(),
        accommodations: z.array(text).max(50),
        items: z.array(z.strictObject({ n: text, skill: text.nullable(), prompt: text.nullable(), points: z.number().min(0).nullable(),
            response: z.string().max(4096).nullable(), key: z.string().max(4096).nullable(),
            teacherMark: z.enum(['right', 'wrong', 'partial', 'unmarked']),
            // Stable skill codes (owner 2026-12-08): the Go Math lesson and the state standard, beside the free-text skill.
            lesson: lessonCode.nullable().optional(), standard: text.nullable().optional(),
            help: z.array(z.strictObject({ kind: z.enum(['prompted', 'told_to_redo', 'visual', 'reminders', 'broke_into_steps', 'read_aloud', 'other']), text })).max(20),
            ownWork: z.boolean() }).refine(item => !(item.ownWork && item.help.length > 0), 'an answer the teacher helped with is never her own work'))
            .min(1).max(200).refine(items => new Set(items.map(i => i.n)).size === items.length, 'unique item numbers') }),
    'teacher.note': z.strictObject({ noteId: text, documentId: text, testId: text.nullable(), item: text.nullable(), text,
        kind: z.enum(['intervention', 'observation', 'praise', 'other']), skill: text.nullable() }),
    // The school-paper sorter (owner 2026-12-08): every page's full text, each question of a non-test paper with its
    // skill codes, and each date a paper announces. An AI reading of the paper; the original stays on Saori.
    'document.page_read': z.strictObject({ documentId: text, fileHash: hash, page: z.number().int().min(1).max(500), text: z.string().max(100000), modelId: text }),
    'paper.question': z.strictObject({ documentId: text, n: text, page: z.number().int().min(1).max(500).nullable(), prompt: z.string().max(4096).nullable(),
        response: z.string().max(4096).nullable(), key: z.string().max(4096).nullable(), skill: text.nullable(), lesson: lessonCode.nullable(), standard: text.nullable(),
        readerMark: z.enum(['right', 'wrong', 'partial', 'unclear']), modelId: text }),
    'school.date_noted': z.strictObject({ documentId: text, date, what: text, subject: text.nullable(), modelId: text }),
    'paper.read': z.strictObject({ testId: text, item: text, readerMark: z.enum(['right', 'wrong', 'partial', 'unclear']),
        teacherMark: z.enum(['right', 'wrong', 'partial', 'unmarked']), disagrees: z.boolean(), reason: text, modelId: text })
        .refine(r => r.disagrees === (r.readerMark !== r.teacherMark), 'disagrees matches the two marks'),
    // Her living profile (2026-11-11): something she said about herself in a call she opened, with her exact words.
    // The newest fact on a topic is what companions and the Planner read; a parent can retract a wrong one.
    'child.fact_learned': z.strictObject({ factId: text, topic: z.string().trim().min(1).max(80), statement: text,
        kind: z.enum(['like', 'dislike', 'life_event', 'school', 'friends', 'family', 'feeling', 'health', 'other']),
        quote: z.string().trim().min(1).max(600), speaker: z.enum(['caller_child', 'companion_observation', 'unknown']), sessionId: text, companionId: text, sourceEventIds: strings.min(1),
        judgment: z.enum(['consistent', 'new', 'contradicts', 'playful']).optional(),
        // A companion's own note (12/16, Part 4): where it was noticed, and whether the mic could tell who spoke.
        // speaker 'unknown' (Part 5c): words the room mic heard, which cannot be told apart from an adult's or a sibling's.
        screen: z.string().trim().min(1).max(40).optional(), itemId: text.optional(), heardBy: z.enum(['room_mic', 'call']).optional() }),
    'child.fact_retracted': z.strictObject({ factId: text, reason: text }),
    'school_test.recorded': z.strictObject({ ...aid, testDate: date, photoHash: hash, sourceKind: z.enum(['image','parent_transcription']).optional(), results: z.array(z.strictObject({ word, correct: z.boolean(), writtenResponse: z.string().max(4096).nullable() })).min(1).max(1000),
        // TRACK-01: the conditions she took the paper under, as the parent records them (same field as graded_test.recorded); absent on older rows.
        accommodations: z.array(text).max(50).optional() }),
    // Owner 2026-11-12: the Planner's locked predictions and the graded test, bonded in her chart so any model can read
    // months later what was predicted, by which model, when, and what she actually wrote. A lock after the test is refused.
    'prediction.locked': z.strictObject({ ...aid, predictionId: text, word, metric: text, expected: range, confidence: probability.nullable(),
        predictedErrors: z.array(text).max(50), rationale: text.nullable(), horizon: text.nullable(), modelId: text.nullable(), lockedAt: instant }),
    // Written by code from the school test and the locks before it; the relation check recomputes it and refuses any difference.
    'prediction.scored': z.strictObject({ ...aid, version: z.literal(1), schoolTestEventId: text, testDate: date,
        rows: z.array(z.strictObject({ word, correct: z.boolean(), writtenResponse: z.string().max(4096).nullable(),
            predictions: z.array(z.strictObject({ predictionEventId: text, predictionId: text, metric: text, expected: range, confidence: probability.nullable(), modelId: text.nullable(), lockedAt: instant })).max(100) })).min(1).max(1000),
        summary: z.strictObject({ words: z.number().int().min(1), right: z.number().int().min(0),
            predictedRight: z.strictObject({ min: z.number().min(0), max: z.number().min(0) }).nullable(), inRange: z.boolean().nullable() }),
        // Chart clock (2026-12-02): locks not counted because they were not provably made before the test. Present only
        // when there is at least one, so earlier bonds stay exactly as written.
        excluded: z.array(z.strictObject({ predictionEventId: text, predictionId: text, word, lockedAt: instant, recordedAt: instant,
            reason: z.enum(['locked_on_or_after_test_day', 'recorded_after_test']) })).min(1).max(1000).optional() }),
    // Contract 70 (owner 2026-12-03): every session is recorded. Interaction and usage facts, never learning evidence.
    'session.started': z.strictObject({ sessionId: text, childId: text, subject: text.nullable(), homeworkId: text.nullable(), companion: text.nullable(),
        startedAt: instant, gitCommit: text.nullable(), host: text.nullable(), userAgent: text.nullable(),
        network: z.strictObject({ interface: text.nullable(), vpnLikely: z.boolean().nullable() }), source: z.enum(['live', 'recovered', 'backfilled']) }),
    'session.ended': z.strictObject({ sessionId: text, startedAt: instant, endedAt: instant, durationMs: z.number().int().min(0),
        how: z.enum(['closed', 'ended_normally', 'recovered_after_crash', 'backfilled']), result: text.nullable(),
        minutes: z.strictObject({ learning: z.number().min(0), play: z.number().min(0), call: z.number().min(0), waiting: z.number().min(0),
            map: z.number().min(0), other: z.number().min(0), unmeasured: z.number().min(0), total: z.number().min(0) }).nullable(),
        stops: z.strictObject({ played: z.number().int().min(0), completed: z.number().int().min(0) }).nullable(),
        companionLatency: z.strictObject({ count: z.number().int().min(0), p50Ms: z.number().int().min(0).nullable(), p90Ms: z.number().int().min(0).nullable() }).nullable() }),
    // One row per (session, model, part), or per call outside a session; costUsd from the dated price table, null when unknown.
    'ai_usage.recorded': z.strictObject({ sessionId: text.nullable(), familyDay: date, model: text, part: text, calls: z.number().int().min(1),
        input: z.number().int().min(0), output: z.number().int().min(0), cacheRead: z.number().int().min(0), cacheWrite: z.number().int().min(0),
        costUsd: z.number().min(0).nullable(), priceTableVersion: text, source: z.enum(['session', 'outside_session', 'daily_totals']), callId: text.nullable(),
        // FREE-01: a game build's stop and board, so cost per board reconciles to the ledger. Absent on every other call.
        nodeId: text.optional(), boardId: text.optional() }),
    'voice_usage.recorded': z.strictObject({ sessionId: text, provider: text, kind: z.enum(['tts', 'stt']), requests: z.number().int().min(1),
        characters: z.number().int().min(0).nullable(), seconds: z.number().min(0).nullable() }),
    // Which model made a saved Planner decision and hashes of what it was asked (contract 70). Provenance, not a learning claim.
    'planner.decision_recorded': z.strictObject({ homeworkId: text, decisionId: text, decidedAt: instant, modelId: text.nullable(),
        promptHash: hash.nullable(), requestHash: hash.nullable(), turns: z.number().int().min(1) }),
    // A reward receipt from her companion care plan, as saved (contract 70). Interaction fact, never learning evidence.
    'reward.recorded': z.strictObject({ companionId: text, receiptId: text, kind: z.enum(['bonus_coins', 'boss_drop', 'chest_opened', 'coin_purchase', 'store_purchase',
        'call_seconds_spent', 'arcade_minute_spent', 'video_call_earned', 'video_call_opened']), at: instant.nullable(), receipt: z.record(z.string(), z.unknown()) }),
    // Every saved math answer, mirrored from her learning cycle (contract 71). A later change (help heard, a re-score) is a
    // new row with the whole answer as it then stood; the latest row per observationId is the answer.
    'math.answer_observed': z.strictObject({ homeworkId: text, observationId: text, itemId: text, nodeId: text.nullable(), sourceId: text,
        prompt: z.string().max(4096).nullable(), childResponse: z.string().max(4096).nullable(), correct: z.boolean().nullable(), score: z.number().nullable(),
        assistance: z.strictObject({ status: z.enum(['unassisted', 'assisted', 'unknown']), scaffolds: z.array(text).max(100) }),
        exposure: text, provenance: text, measurementRole: text.nullable(), observedAt: text, confounds: z.array(text).max(500),
        // TIMING-01: how long the answer took and whose clock said so; absent when untimed.
        responseTime: z.strictObject({ ms: z.number().int().min(0).max(3_600_000), since: z.enum(['item_opened', 'previous_try', 'unknown']), measuredBy: z.enum(['sunny_server', 'game']) }).optional() }),
    // Who taught her this subject that ISO week, as a parent says (contract 71). Append-only: a later row for the same
    // child, subject and week supersedes an earlier one. Context for the value report, never learning evidence.
    'teaching.source': z.strictObject({ childId: text, subject: text, isoWeek: z.string().regex(/^\d{4}-W(0[1-9]|[1-4]\d|5[0-3])$/),
        who: z.enum(['sunny', 'parent', 'both', 'school_only']), note: text.nullable(), recordedAt: instant }),
    // FREE-01 (owner 2026-12-15): did a Quest or Boss feel like a big deal? One dated answer from the owner, and from the
    // child when she is asked, per stop. Recorded for the trial review only; nothing in Sunny acts on it.
    'encounter.rated': z.strictObject({ homeworkId: text, nodeId: text, role: z.enum(['quest', 'boss']), rating: z.enum(['yes', 'no', 'cant_tell']),
        ratedBy: z.enum(['owner', 'child']), ratedOn: date, note: text.nullable() }),
    // Her game library (owner, 2026-12-07): each game built, placed on a stop, judged by the Planner, or retired.
    'game.created': z.strictObject({ homeworkId: text, nodeId: text, artifactId: text, title: text, role: text, subject: text, builderModel: text }),
    'game.placed': z.strictObject({ homeworkId: text, nodeId: text, title: text, role: text, action: z.enum(['new', 'reuse', 'repair', 'enhance']), from: text.nullable() }),
    'game.judged': z.strictObject({ homeworkId: text, nodeId: text, verdict: z.enum(['new', 'reuse', 'repair', 'enhance', 'retire', 'watch']), why: text, change: text.nullable() }),
    'game.retired': z.strictObject({ homeworkId: text, nodeId: text, why: text }),
    // PLAY-01 (owner 2026-12-21): each game she played, as the game itself measured it. Play, never a learning claim.
    'game.played': z.strictObject({ gameId: text, from: z.enum(['prize', 'call', 'farm']), outcome: z.enum(['win', 'lose', 'draw', 'finished', 'left']), startedAt: instant, endedAt: instant,
        ms: z.number().int().min(0), moves: z.number().int().min(0).nullable(), level: z.number().int().min(0).nullable(), captures: z.number().int().min(0).nullable(),
        undos: z.number().int().min(0).nullable(), hints: z.number().int().min(0).nullable(), idleEvents: z.number().int().min(0).nullable() }),
    // SPEED-01 (owner, 2026-12-16): the first time her kiosk read her new board as ready to play (occurred_at).
    'board.seen': z.strictObject({ homeworkId: text, boardId: text, subject: text, publishedAt: instant }),
    // One memory for every companion (Part 5b, 12/16): each turn with her on any surface, each summary a companion kept,
    // each name she gave a companion and each game result. Interaction facts, never learning evidence. heardBy says
    // whether the words came from her own call turn or a room mic that cannot tell who spoke.
    'companion.turn': z.strictObject({ turnId: text, companionId: text, surface: z.enum(['call', 'showroom', 'homework']), callSource: text,
        relationshipState: text, eventType: text, childWords: z.string().max(4096), companionWords: z.string().max(4096), heardBy: z.enum(['call', 'room_mic']),
        commandCount: z.number().int().min(0), visionUsed: z.boolean(), sessionId: text.optional(),
        activityContext: z.record(z.string(), z.unknown()).optional(), visual: z.record(z.string(), z.unknown()).optional(), rewardContext: z.record(z.string(), z.unknown()).optional() }),
    'companion.memory_summarized': z.strictObject({ summaryId: text, companionId: text, source: z.enum(['compaction', 'import']), revision: z.number().int().min(0),
        coversThroughTurnId: text.nullable(), coversThroughAt: instant.nullable(), importedFrom: text.optional(), memory: z.record(z.string(), z.unknown()) }),
    'companion.name_given': z.strictObject({ companionId: text, name: z.string().trim().min(1).max(60), kind: z.enum(['nickname', 'role']), childWords: text.optional(), givenAt: instant }),
    'companion.game_result': z.strictObject({ companionId: text, activityId: z.string().trim().min(1).max(60), result: z.enum(['child_win', 'companion_win', 'draw']), at: instant }),
    // Who her companion is from this moment (companion swap). The newest row is current; older rows are dated history.
    'companion.assigned': z.strictObject({ companionId: text, fromCompanionId: text.optional(), via: z.enum(['door_swap', 'operator']), at: instant }),
    // A face-off she judged behind the big door: one per bar she fills (offerId). A dated fact for her companions.
    // The owner opened one face-off for her before her bar was full. His grant; it never changes her reps or her bar.
    'companion.face_off_granted': z.strictObject({ offerId: text, by: z.enum(['owner']), at: instant }),
    'companion.face_off': z.strictObject({ offerId: text, currentId: text, challengerId: text, winnerId: text, starsCurrent: z.number().int().min(0).max(9), starsChallenger: z.number().int().min(0).max(9), at: instant,
        // How the show went (2026-12-22): each round, who got its star and her own question. Older rows have none.
        rounds: z.array(z.strictObject({ id: text, chosenBy: text, held: z.boolean(), star: z.enum(['current', 'challenger']).optional(), decidedBy: z.enum(['her', 'race', 'page']).optional(), seconds: z.number().int().min(0), question: z.string().max(300).optional() })).max(20).optional(),
        // The stage it was played on (2027-01-01). Older rows have none: there was only one.
        stage: z.string().regex(/^[a-z0-9-]{3,40}$/).optional(),
        seconds: z.number().int().min(0).optional() }),
    // The tutor's own record (INSPECT-01, owner 2026-12-21): the skill it picked to teach and the untaught comparison, each
    // code-written check it gave (blind, mastery or retention) and each practice answer. Checks are the neutral test of
    // whether she learned; practice answers are practice and never a check.
    // TUTOR-05: control is null for every pick after the untaught comparison was retired (2026-12-21).
    'tutor.skills_picked': z.strictObject({ runId: text, taught: text, control: text.nullable(), why: text.nullable() }),
    'tutor.check_taken': z.strictObject({ skill: text, checkpoint: text, runId: text, kind: z.enum(['blind', 'mastery', 'retention']),
        right: z.number().int().min(0), total: z.number().int().min(0), nearRight: z.number().int().min(0).nullable(), farRight: z.number().int().min(0).nullable(), outcome: text.nullable(),
        // TUTOR-05: questions the narrator read to her (only for a child whose chart asks for read-aloud).
        readAloud: z.number().int().min(0).optional() }),
    'tutor.practice_answer': z.strictObject({ runId: text, setId: text, itemId: text, skill: text, reviewId: text.nullable(), transfer: text.nullable(),
        prompt: z.string().max(4096).nullable(), response: z.string().max(4096).nullable(), correct: z.boolean() }),
    // Contract 89 (owner 2026-12-27): a tutor's marks on what school and Sunny taught, each resting on answers given alone on a
    // later day, and what she chose to look at now or later. `watch` may rest on none.
    'tutor.audited': z.strictObject({ auditId: text, subject: text, model: text, rows: z.array(z.strictObject({ id: text, mark: z.enum(['reuse', 'repair', 'enhance', 'retire', 'watch']).nullable(), choice: z.enum(['now', 'later', 'not needed']).nullable(),
        why: text, change: z.string(), answers: z.array(z.strictObject({ id: text, on: date, asked: text, wrote: text, right: z.boolean() })) })).min(1) }),
    // LOOKBACK-01 (owner 2026-12-23): one AI look back over two months of one subject. The names are its reading; the answers
    // each problem points at are hers, and every count is code's. The same row for every subject.
    // Contract 87: `by` marks a row that is not a homework's look: a tutor's note on the same list, or code saying a mistake came back.
    'look_back.recorded': z.strictObject({ by: z.enum(['tutor', 'code']).optional(), homeworkId: text, subject: text, from: date, to: date, answers: z.number().int().min(0), wrong: z.number().int().min(0), model: text,
        problems: z.array(z.strictObject({ problemId: text, name: text, seemsTo: text, fault: z.enum(['child', 'question', 'typing', 'unsure']),
            answers: z.array(z.strictObject({ id: text, on: date, asked: text, wrote: text })).min(1) })) }),
    // Contract 82 (owner 2026-12-23): one lesson an AI made for one problem on her list, whole, so it can be read months later;
    // each first answer to its new questions, marked by code; and a lesson that could not be made. The same rows for every subject.
    'fix_it.made': z.strictObject({ lessonId: text, subject: text, problemId: text, attempt: z.number().int().min(1), title: text, story: text, picture: text, cause: text, approach: text, why: text,
        sources: z.array(z.strictObject({ title: text, url: text })), model: text, costUsd: z.number().min(0).nullable(), steps: z.array(z.unknown()).min(1),
        questions: z.array(z.strictObject({ id: text, set: z.enum(['right_after', 'next_day', 'week_later']), kind: z.enum(['word', 'number', 'cards']), ask: z.string(), word: text.optional(), sentence: z.string().optional(),
            choices: z.array(text).optional(), answer: text })).min(1) }),
    'fix_it.answered': z.strictObject({ lessonId: text, set: z.enum(['right_after', 'next_day', 'week_later']), questionId: text, asked: text, wrote: text, correct: z.boolean() }),
    'fix_it.not_made': z.strictObject({ subject: text, problemId: text, on: date, outcome: z.enum(['declined', 'failed']), reason: text }),
    // Contract 84 (owner 2026-12-23): one AI's look at a whole session, in any subject. The readings are its own; every count is
    // code's, and a quote is kept only when it was really heard. `earlier` is its verdict on the changes it asked for before.
    'session_look.recorded': z.strictObject({ sessionId: text, from: instant, to: instant, model: text, costUsd: z.number().min(0).nullable(),
        answers: z.number().int().min(0), right: z.number().int().min(0), alone: z.number().int().min(0), aloneRight: z.number().int().min(0), helpedAnswers: z.array(text),
        feeling: z.enum(['enjoying', 'steady', 'tired', 'frustrated', 'unclear']), feelingWhy: z.string(),
        notices: z.array(z.strictObject({ noticeId: text, what: text, quote: z.string(), rows: z.array(text), sure: z.enum(['sure', 'likely', 'guess']), who: z.enum(['teaching', 'app', 'person']), subject: z.string(), change: z.string(), expect: z.string() })),
        earlier: z.array(z.strictObject({ noticeId: text, verdict: z.enum(['helped', 'did_not_help', 'no_chance_yet']), because: z.string() })),
        lessons: z.array(z.strictObject({ id: text, answered: z.number().int().min(0), minutes: z.number().min(0), finished: z.boolean() })),
        lesson: z.enum(['none', 'keep', 'change']), forParent: z.string(), couldNotTell: z.string() }),
    'session_look.failed': z.strictObject({ sessionId: text, reason: text }),
    // Contract 88 (owner 2026-12-25): one tutor's weekly look at everything she ever answered, in every subject. Each idea is a bet
    // with the answers it rests on; `earlier` is the verdict on its older bets, resting on answers she gave after them.
    'pattern_look.recorded': z.strictObject({ on: date, model: text, costUsd: z.number().min(0).nullable(), answers: z.number().int().min(0), from: date,
        ideas: z.array(z.strictObject({ ideaId: text, kind: z.enum(['not_yet', 'works', 'not_hers']), idea: text, because: z.string(), others: z.string(), subjects: z.array(text), sure: z.enum(['sure', 'likely', 'guess']),
            would_also: z.array(z.strictObject({ asked: text, would_write: text })), test: z.string(), change: z.string(),
            answers: z.array(z.strictObject({ id: text, on: date, subject: text, asked: text, wrote: text, mark: z.enum(['right', 'wrong', 'not graded']) })).min(1) })),
        earlier: z.array(z.strictObject({ ideaId: text, verdict: z.enum(['held', 'broke', 'learned', 'no_chance_yet']), because: z.string(), answers: z.array(text) })), forParent: z.string(), couldNotTell: z.string() }),
    'pattern_look.failed': z.strictObject({ on: date, reason: text }),
    // Replacement schema is validated against the target type inside the transaction.
    'correction.recorded': z.strictObject({ target_event_id: text, reason: text, replacement_payload: z.record(z.string(), z.unknown()) }),
} as const;
export type FactType = keyof typeof schemas;
export type Payloads = {
    [K in FactType]: z.infer<(typeof schemas)[K]>;
};
export const actors: Record<FactType, readonly string[]> = {
    'stimulus.played': ['system'],
    'activity.limited': ['system'],
    'test_schedule.set': ['parent', 'child'], // child: her own correction of an assumed date, told to her companion
    'engagement.observed': ['room', 'system'],
    'child.profile_set': ['parent'], 'assignment.ingested': ['system'], 'words.tagged': ['planner'],
    'prediction.prior': ['planner'], 'item.presented': ['system'], 'response.observed': ['system'],
    'plan.decided': ['planner'], 'readiness.forecast': ['planner'], 'school_test.recorded': ['parent'],
    'learner.hypothesis': ['planner'],
    'prediction.locked': ['planner'], 'prediction.scored': ['system'],
    'child.fact_learned': ['system'], 'child.fact_retracted': ['parent'],
    'correction.recorded': ['parent', 'system'],
    'document.ingested': ['parent'], 'graded_test.recorded': ['parent'], 'teacher.note': ['parent'], 'paper.read': ['system'],
    'document.page_read': ['system'], 'paper.question': ['system'], 'school.date_noted': ['system'],
    'session.started': ['system'], 'session.ended': ['system'], 'ai_usage.recorded': ['system'], 'voice_usage.recorded': ['system'],
    'planner.decision_recorded': ['system'], 'reward.recorded': ['system'], 'math.answer_observed': ['system'], 'teaching.source': ['parent'],
    'encounter.rated': ['parent', 'child'], 'game.created': ['creator'], 'game.placed': ['system'], 'game.judged': ['planner'], 'game.retired': ['planner', 'parent'], 'game.played': ['system'],
    'board.seen': ['system'],
    'companion.turn': ['system'], 'companion.memory_summarized': ['system'], 'companion.name_given': ['system'], 'companion.game_result': ['system'], 'companion.assigned': ['system'], 'companion.face_off': ['system'], 'companion.face_off_granted': ['system'],
    'tutor.skills_picked': ['system'], 'tutor.check_taken': ['system'], 'tutor.practice_answer': ['system'], 'tutor.audited': ['planner'], 'look_back.recorded': ['planner'], 'fix_it.made': ['planner'], 'fix_it.not_made': ['planner'], 'fix_it.answered': ['system'], 'session_look.recorded': ['planner'], 'session_look.failed': ['planner'], 'pattern_look.recorded': ['planner'], 'pattern_look.failed': ['planner'],
};
/** Profiles retain caller IDs so a parent can record multiple distinct profile revisions. */
export function factId(type: FactType, p: Record<string, unknown>): string {
    let key: unknown;
    switch (type) {
        case 'stimulus.played': key=[p.sessionId,p.itemId,p.playbackId]; break;
        case 'activity.limited': key=[p.sessionId,p.launchId,p.sourceEventId]; break;
        case 'test_schedule.set': key=p.changeId; break;
        case 'engagement.observed':
            key = [p.sessionId, p.observationId];
            break;
        case 'assignment.ingested':
        case 'words.tagged':
        case 'readiness.forecast':
        case 'school_test.recorded':
            key = p.assignmentId;
            break;
        case 'prediction.prior':
            key = [p.assignmentId, p.word];
            break;
        case 'item.presented':
            key = [p.sessionId, p.itemId];
            break;
        case 'response.observed':
            key = [p.sessionId, p.itemId, p.attempt];
            break;
        case 'plan.decided':
            key = [p.assignmentId, p.decisionIndex];
            break;
        case 'correction.recorded':
            key = [p.target_event_id, p.replacement_payload];
            break;
        case 'prediction.locked':
            key = [p.assignmentId, p.predictionId];
            break;
        case 'prediction.scored':
            key = [p.assignmentId, p.schoolTestEventId];
            break;
        case 'learner.hypothesis':
            key = p.hypothesisId;
            break;
        case 'child.fact_learned':
        case 'child.fact_retracted':
            key = p.factId;
            break;
        case 'child.profile_set':
            key = p;
            break;
        case 'document.ingested':
            key = p.fileHash;
            break;
        case 'graded_test.recorded':
            key = p.testId;
            break;
        case 'teacher.note':
            key = p.noteId;
            break;
        case 'paper.read':
            key = [p.testId, p.item];
            break;
        case 'document.page_read':
            key = [p.fileHash, p.page];
            break;
        case 'paper.question':
            key = [p.documentId, p.n];
            break;
        case 'school.date_noted':
            key = [p.documentId, p.date, p.what];
            break;
        case 'session.started':
        case 'session.ended':
            key = p.sessionId;
            break;
        case 'ai_usage.recorded':
            // A build's stop and board join the key only when present, so every earlier row keeps its id.
            key = [p.sessionId, p.familyDay, p.model, p.part, p.source, p.callId, ...(p.nodeId || p.boardId ? [p.nodeId ?? null, p.boardId ?? null] : [])];
            break;
        case 'voice_usage.recorded':
            key = [p.sessionId, p.provider, p.kind];
            break;
        case 'planner.decision_recorded':
            key = [p.homeworkId, p.decisionId];
            break;
        case 'reward.recorded':
            key = [p.companionId, p.receiptId];
            break;
        case 'teaching.source':
            key = [p.childId, p.subject, p.isoWeek, p.recordedAt];
            break;
        case 'math.answer_observed':
            key = p; // the whole answer as it stood: re-mirroring is a duplicate, a change is a new row
            break;
        case 'encounter.rated': key = [p.homeworkId, p.nodeId, p.ratedBy, p.ratedOn, p.rating]; break;
        case 'game.created': key = [p.homeworkId, p.nodeId, p.artifactId]; break;
        case 'game.placed': key = [p.homeworkId, p.nodeId]; break;
        case 'game.judged': key = [p.homeworkId, p.nodeId, p.verdict, p.why, p.change]; break;
        case 'game.retired': key = [p.homeworkId, p.nodeId, p.why]; break;
        case 'game.played': key = [p.gameId, p.from, p.startedAt, p.endedAt]; break;
        case 'board.seen': key = [p.homeworkId, p.boardId]; break;
        case 'companion.turn': key = p.turnId; break;
        case 'companion.memory_summarized': key = p.summaryId; break;
        case 'companion.name_given': key = [p.companionId, p.name, p.givenAt]; break;
        case 'companion.game_result': key = [p.companionId, p.activityId, p.at]; break;
        case 'companion.assigned': key = [p.companionId, p.at]; break;
        case 'companion.face_off': key = p.offerId; break;
        case 'companion.face_off_granted': key = p.offerId; break;
        case 'tutor.skills_picked': key = [p.runId, p.taught, p.control]; break;
        case 'tutor.check_taken': key = [p.skill, p.checkpoint]; break;
        case 'tutor.practice_answer': key = [p.setId, p.itemId]; break;
        case 'tutor.audited': key = p.auditId; break;
        case 'look_back.recorded': key = [p.subject, p.homeworkId]; break;
        case 'fix_it.made': key = p.lessonId; break;
        case 'fix_it.answered': key = [p.lessonId, p.questionId]; break;
        case 'fix_it.not_made': key = [p.problemId, p.on]; break;
        case 'session_look.recorded': case 'session_look.failed': key = p.sessionId; break;
        case 'pattern_look.recorded': case 'pattern_look.failed': key = p.on; break;
    }
    return eventId(type, key);
}
