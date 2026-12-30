import { describe, expect, it } from 'vitest';
import { validateEvent, validatePayload, EVENT_TYPES } from '../chart/eventTypes';
import { actors, factId, schemas, type FactType } from '../chart/spelling/schemas';
const samples: Record<FactType, Record<string, unknown>> = {
    'stimulus.played': {assignmentId:'a',sessionId:'s',itemId:'i',playbackId:'audio-1',speechRates:[0.7],delivered:true},
    'activity.limited': {assignmentId:'a',sessionId:'s',nodeId:'n',launchId:'l',sourceEventId:'e',reason:'non_spelling_response',rawChoice:'ight',aggregateAccuracy:null},
    'test_schedule.set': {changeId:'schedule-1',kind:'weekday',weekday:5},
    'engagement.observed': { assignmentId:'a', sessionId:'s', nodeId:'n', itemId:null, observationId:'o', metric:'audio_replays', value:1 },
    'child.profile_set': { displayName: 'Synthetic' },
    'assignment.ingested': { assignmentId: 'a', words: ['able'], testDate: '2026-10-09', sourcePhotoHash: 'a'.repeat(64) },
    'words.tagged': { assignmentId: 'a', taxonomyVersion: 1, tags: [{ word: 'able', patterns: ['spelling.irregular'] }] },
    'prediction.prior': { assignmentId: 'a', word: 'able', pCorrect: 0.5, confidence: 0.5, expectedError: 'unknown' },
    'item.presented': { assignmentId: 'a', sessionId: 's', itemId: 'i', word: 'able', acceptedForms: ['able'], instrument: 'discovery', role: 'measure', protocolVersion: 1, shown: { lettersVisible: false, hint: false, companionHelp: false } },
    'response.observed': { assignmentId: 'a', sessionId: 's', itemId: 'i', attempt: 1, rawResponse: 'able', status: 'answered', support: { audioReplays: 0, spellingShown: false, hint: false, companionHelp: false } },
    'plan.decided': { assignmentId: 'a', decisionIndex: 1, action: 'collect_evidence', evaluationIds: ['eval'], responseIds: ['response'] },
    'readiness.forecast': { assignmentId: 'a', probabilities: [{ word: 'able', pCorrect: 0.5 }], uncertainty: 'unknown', missingEvidence: [], responseIds: ['response'] },
    'school_test.recorded': { assignmentId: 'a', testDate: '2026-10-09', photoHash: 'a'.repeat(64), results: [{ word: 'able', correct: true, writtenResponse: null }] },
    'learner.hypothesis': { hypothesisId: 'h', claim: 'She drops silent letters on a new list.', decisionIds: [], formedInAssignmentId: 'a', scope: { patterns: ['spelling.silent_letters'], words: [] }, metric: 'first_try_unassisted', expected: { min: 0, max: 0.5 }, falsifier: 'Most right on two new lists.', horizonDays: 42 },
    'prediction.locked': { assignmentId: 'a', predictionId: 'p', word: 'able', metric: 'unassisted_recall_accuracy', expected: { min: 0.5, max: 0.75 }, confidence: 0.45, predictedErrors: ['drops the e'], rationale: 'checkpoint', horizon: 'immediate', modelId: null, lockedAt: '2026-10-03T12:00:00.000Z' },
    'prediction.scored': { assignmentId: 'a', version: 1, schoolTestEventId: 'school', testDate: '2026-10-09', rows: [{ word: 'able', correct: true, writtenResponse: 'able', predictions: [] }], summary: { words: 1, right: 1, predictedRight: null, inRange: null } },
    'child.fact_learned': { factId: 'f', topic: 'wrestling', statement: 'She does not like wrestling now.', kind: 'dislike', quote: 'I got hurt', speaker: 'caller_child', sessionId: 'call', companionId: 'hikari', sourceEventIds: ['e'] },
    'child.fact_retracted': { factId: 'f', reason: 'her sister said it' },
    'correction.recorded': { target_event_id: 'target', reason: 'typo', replacement_payload: { displayName: 'New' } },
    'document.ingested': { documentId: 'd', kind: 'graded_test', subject: 'math', documentDate: '2026-12-01', author: 'teacher', fileHash: 'a'.repeat(64), fileName: 'q.pdf', keptAt: 'archive/q.pdf', pages: 1 },
    'graded_test.recorded': { testId: 't', assignmentId: null, subject: 'math', title: 'Quiz', testDate: '2026-12-01', documentId: 'd', score: null, accommodations: [], items: [{ n: '1', skill: null, prompt: null, points: 1, response: '5', key: '5', teacherMark: 'right', help: [], ownWork: true }] },
    'teacher.note': { noteId: 'n', documentId: 'd', testId: 't', item: '1', text: 'broke down into steps', kind: 'intervention', skill: null },
    'document.page_read': { documentId: 'd', fileHash: 'a'.repeat(64), page: 1, text: 'Lesson 6.1', modelId: 'm' },
    'paper.question': { documentId: 'd', n: '1', page: 1, prompt: '3 x 4', response: '12', key: null, skill: 'equal groups', lesson: '6.1', standard: '3.OA.A.1', readerMark: 'right', modelId: 'm' },
    'school.date_noted': { documentId: 'd', date: '2026-12-11', what: 'math test', subject: 'math', modelId: 'm' },
    'paper.read': { testId: 't', item: '1', readerMark: 'wrong', teacherMark: 'right', disagrees: true, reason: 'she added', modelId: 'm' },
    'session.started': { sessionId: 's', childId: 'c', subject: null, homeworkId: null, companion: 'elli', startedAt: '2026-12-03T15:00:00.000Z', gitCommit: 'abc', host: 'h', userAgent: null, network: { interface: 'en0', vpnLikely: false }, source: 'live' },
    'ai_usage.recorded': { sessionId: 's', familyDay: '2026-12-03', model: 'claude-sonnet-4-5', part: 'tools:x', calls: 1, input: 1, output: 1, cacheRead: 0, cacheWrite: 0, costUsd: 0.001, priceTableVersion: '2026-12-03', source: 'session', callId: null },
    'voice_usage.recorded': { sessionId: 's', provider: 'elevenlabs', kind: 'tts', requests: 1, characters: 10, seconds: null },
    'planner.decision_recorded': { homeworkId: 'hw', decisionId: 'hw:r1', decidedAt: '2026-12-03T15:00:00.000Z', modelId: 'claude-opus-5-5', promptHash: 'a'.repeat(64), requestHash: 'b'.repeat(64), turns: 1 },
    'reward.recorded': { companionId: 'elli', receiptId: 'chest:hw:n1', kind: 'chest_opened', at: '2026-12-03T15:00:00.000Z', receipt: { coins: 5 } },
    'encounter.rated': { homeworkId: 'synthetic-hw', nodeId: 'q1', role: 'quest', rating: 'yes', ratedBy: 'owner', ratedOn: '2026-12-16', note: null },
    'teaching.source': { childId: 'synthetic-schema', subject: 'spelling', isoWeek: '2026-W49', who: 'sunny', note: null, recordedAt: '2026-12-03T15:00:00.000Z' },
    'game.created': { homeworkId: 'synthetic-hw', nodeId: 'b1', artifactId: 'b1-v1', title: 'Moon Titan', role: 'boss', subject: 'math', builderModel: 'claude-opus-5-5' },
    'game.placed': { homeworkId: 'synthetic-hw', nodeId: 'p2', title: 'Counter Camp', role: 'baseline', action: 'reuse', from: 'hw-0/p1' },
    'game.judged': { homeworkId: 'synthetic-hw', nodeId: 'p1', verdict: 'enhance', why: 'she is coasting', change: 'a harder level' },
    'game.retired': { homeworkId: 'synthetic-hw', nodeId: 'p1', why: 'no gain in two plays' },
    'game.played': { gameId: 'chess', from: 'prize', outcome: 'win', startedAt: '2026-01-01T00:00:00.000Z', endedAt: '2026-01-01T00:09:30.000Z', ms: 570000, moves: 31, level: 2, captures: 9, undos: 3, hints: 1, idleEvents: 2 },
    'board.seen': { homeworkId: 'synthetic-hw', boardId: 'synthetic-hw:board:2', subject: 'math', publishedAt: '2026-12-16T15:00:00.000Z' },
    'fix_it.made': { lessonId: 'l1', subject: 'any subject', problemId: 'p1', attempt: 1, title: 'Which Way?', story: 's', picture: 'p', cause: 'c', approach: 'a', why: 'w', sources: [{ title: 't', url: 'https://example.org' }], model: 'lab', costUsd: 0.25, steps: [['say', 'Hello.']], questions: [{ id: 'q1', set: 'right_after', kind: 'word', ask: '', word: 'cabin', answer: 'cabin' }] },
    'fix_it.answered': { lessonId: 'l1', set: 'right_after', questionId: 'q1', asked: 'cabin', wrote: 'cadin', correct: false },
    'session_look.recorded': { sessionId: 's', from: '2026-12-10T20:00:00.000Z', to: '2026-12-10T20:10:00.000Z', model: 'lab', costUsd: 0.2, answers: 3, right: 2, alone: 2, aloneRight: 1, helpedAnswers: ['a3'], feeling: 'frustrated', feelingWhy: 'w',
        notices: [{ noticeId: 's:1', what: 'w', quote: '', rows: ['r'], sure: 'sure', who: 'teaching', subject: '', change: 'c', expect: 'e' }], earlier: [{ noticeId: 'r:1', verdict: 'did_not_help', because: 'b' }],
        lessons: [{ id: 'b1', answered: 3, minutes: 4, finished: false }], lesson: 'change', forParent: 'p', couldNotTell: '' },
    'session_look.failed': { sessionId: 's', reason: 'provider down' },
    'pattern_look.recorded': { on: '2026-12-10', model: 'lab', costUsd: 0.4, answers: 3, from: '2026-10-02', ideas: [{ ideaId: 'i', kind: 'not_yet', idea: 'i', because: 'b', others: '', subjects: ['glyphs'], sure: 'guess', would_also: [{ asked: 'q', would_write: 'w' }], test: 't', change: 'c',
        answers: [{ id: 'a1', on: '2026-10-02', subject: 'glyphs', asked: 'q', wrote: 'w', mark: 'wrong' }] }], earlier: [{ ideaId: 'j', verdict: 'held', because: 'b', answers: ['a3'] }], forParent: 'p', couldNotTell: '' },
    'tutor.audited': { auditId: 'a', subject: 'any subject', model: 'lab', rows: [{ id: 'hw/n', mark: 'repair', choice: null, why: 'w', change: 'c', answers: [{ id: 'a1', on: '2026-10-02', asked: 'q', wrote: 'w', right: false }] }] },
    'pattern_look.failed': { on: '2026-12-10', reason: 'provider down' },
    'fix_it.not_made': { subject: 'any subject', problemId: 'p1', on: '2026-12-20', outcome: 'failed', reason: 'provider down' },
    'look_back.recorded': { homeworkId: 'hw', subject: 'any subject', from: '2026-10-20', to: '2026-12-20', answers: 40, wrong: 9, model: 'lab', problems: [{ problemId: 'any subject:hw:1', name: 'two letters swapped', seemsTo: 'picks the other one', fault: 'child', answers: [{ id: 'o1', on: '2026-12-01', asked: 'cabin', wrote: 'cadin' }] }] },
    'math.answer_observed': { homeworkId: 'hw', observationId: 'o1', itemId: 'p1', nodeId: 'b1', sourceId: 'activity:s:b1', prompt: '2 + 2 = ?', childResponse: '4', correct: true, score: 1, assistance: { status: 'unassisted', scaffolds: [] }, exposure: 'unseen', provenance: 'independent_probe', measurementRole: 'fresh_checkpoint', observedAt: '2026-12-03T15:00:00.000Z', confounds: ['first_response'] },
    'companion.turn': { turnId: 't1', companionId: 'elli', surface: 'call', callSource: 'showroom', relationshipState: 'selected', eventType: 'companion_talk_completed', childWords: 'I like kites', companionWords: 'Me too!', heardBy: 'call', commandCount: 0, visionUsed: true },
    'companion.memory_summarized': { summaryId: 'elli:compaction:1', companionId: 'elli', source: 'compaction', revision: 1, coversThroughTurnId: 't1', coversThroughAt: '2026-12-03T15:00:00.000Z', memory: { lastSessionSummary: 'Kites.' } },
    'companion.name_given': { companionId: 'elli', name: 'Captain Sprout', kind: 'nickname', givenAt: '2026-12-03T15:00:00.000Z' },
    'companion.game_result': { companionId: 'elli', activityId: 'tic-tac-toe', result: 'child_win', at: '2026-12-03T15:00:00.000Z' },
    'companion.assigned': { companionId: 'hikari', via: 'door_swap', at: '2026-01-05T10:00:00.000Z' },
    'companion.face_off_granted': { offerId: 'owner:2026-01-05', by: 'owner', at: '2026-01-05T10:00:00.000Z' },
    'companion.face_off': { offerId: 'bar:math@2027-01-15', currentId: 'elli', challengerId: 'hikari', winnerId: 'hikari', starsCurrent: 1, starsChallenger: 3, at: '2026-01-05T10:00:00.000Z' },
    'tutor.skills_picked': { runId: 'r1', taught: 'division-facts', control: 'rounding', why: 'her record' },
    'tutor.check_taken': { skill: 'rounding', checkpoint: 'day7', runId: 'r1', kind: 'blind', right: 7, total: 10, nearRight: 5, farRight: 2, outcome: null },
    'tutor.practice_answer': { runId: 'r1', setId: 's1', itemId: 's1-1', skill: 'rounding', reviewId: null, transfer: 'near', prompt: 'Round 47 to the nearest ten', response: '50', correct: true },
    'session.ended': { sessionId: 's', startedAt: '2026-12-03T15:00:00.000Z', endedAt: '2026-12-03T15:30:00.000Z', durationMs: 1800000, how: 'ended_normally', result: 'completed', minutes: null, stops: { played: 2, completed: 1 }, companionLatency: { count: 0, p50Ms: null, p90Ms: null } },
};
describe.each(Object.entries(samples) as [
    FactType,
    Record<string, unknown>
][])('%s strict fact schema', (type, payload) => {
    const event = () => ({ event_id: factId(type, payload), child_id: 'synthetic-schema', type, actor: actors[type][0] as any, occurred_at: '2026-10-03T12:00:00.000Z', cites: [], payload });
    it('accepts valid shape and actor', () => expect(() => validateEvent(event())).not.toThrow());
    it('rejects extra fields, wrong actor and bad values', () => {
        expect(() => validateEvent({ ...event(), actor: actors[type].includes('room') ? 'planner' : 'room' })).toThrow('actor');
        expect(() => validatePayload(type, { ...payload, correctness: 'invented' })).toThrow();
        for (const key of Object.keys(payload))
            expect(() => validatePayload(type, { ...payload, [key]: key === "delivered" || key === "correct" || key === "visionUsed" ? "invalid" : false })).toThrow();
    });
    it('rejects every missing required field', () => {
        for (const key of Object.keys(payload)) {
            const copy = { ...payload };
            delete copy[key];
            expect(() => validatePayload(type, copy)).toThrow();
        }
    });
});
it('unimplemented registered types cannot smuggle arbitrary spelling facts', () => {
    for (const type of EVENT_TYPES.filter(t => !(t in schemas)))
        expect(() => validatePayload(type, { assignmentId: 'a', mastered: true })).toThrow('not_implemented');
});
it('nested extras, unknown patterns, protocol versions and bad probabilities are rejected', () => {
    expect(() => validatePayload('words.tagged', { ...samples['words.tagged'], tags: [{ word: 'able', patterns: ['invented'] }] })).toThrow();
    expect(() => validatePayload('item.presented', { ...samples['item.presented'], protocolVersion: 99 })).toThrow();
    for (const p of [-0.1, 1.1, NaN, Infinity])
        expect(() => validatePayload('prediction.prior', { ...samples['prediction.prior'], pCorrect: p })).toThrow();
    expect(() => validatePayload('response.observed', { ...samples['response.observed'], support: { audioReplays: 1, spellingShown: false, hint: false, companionHelp: false, correct: true } })).toThrow();
});
it('reference lists cannot repeat evidence to inflate coverage', () => {
    expect(() => validatePayload('readiness.forecast', { ...samples['readiness.forecast'], responseIds: ['same', 'same'] })).toThrow();
    expect(() => validatePayload('plan.decided', { ...samples['plan.decided'], evaluationIds: ['same', 'same'] })).toThrow();
});
