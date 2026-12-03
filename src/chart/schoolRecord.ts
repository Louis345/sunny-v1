/**
 * What school recorded about her, as outside knowledge the tutor reads (owner, 2026-12-02: "everyone's in sync").
 * Graded tests, the teacher's notes, and an AI reading of the paper only where it disagrees with the teacher's mark,
 * each dated and named by its source. Read from her chart; the chart is the only store.
 */
import { openChart } from './db';
import { exportEvents } from './exportEvents';
import type { ChartEvent } from './eventTypes';
import type { Payloads } from './spelling/schemas';
import type { TeachingNote } from '../engine/teachingNotes';

const chartReady = () => Boolean(process.env.SUNNY_CHART_DIR?.trim());

export function projectSchoolNotes(events: ChartEvent[]): TeachingNote[] {
  const tests = new Map<string, Payloads['graded_test.recorded']>();
  const notes: TeachingNote[] = [];
  // A parent's correction replaces a row's payload; the original row stays in the chart as history (owner 2026-12-03).
  const corrections = new Map<string, { reason: string; payload: unknown }>();
  for (const event of events) if (event.type === 'correction.recorded') {
    const fix = event.payload as Payloads['correction.recorded'];
    corrections.set(fix.target_event_id, { reason: fix.reason, payload: fix.replacement_payload });
  }
  for (const event of [...events].sort((a, b) => a.sequence - b.sequence)) {
    if (event.type === 'graded_test.recorded') {
      const correction = corrections.get(event.event_id);
      const test = (correction?.payload ?? event.payload) as Payloads['graded_test.recorded'];
      tests.set(test.testId, test);
      const score = test.score ? `${test.score.points} of ${test.score.max} points, ${correction ? `after a parent's correction (${correction.reason}).` : 'marked by the teacher.'}` : 'not scored.';
      const helped = test.items.filter(item => item.help.length)
        .map(item => `Q${item.n} helped (not her own): ${item.help.map(help => help.text).join('; ')}`);
      const wrong = test.items.filter(item => item.teacherMark === 'wrong' || item.teacherMark === 'partial')
        .map(item => `Q${item.n} ${item.teacherMark}${item.skill ? ` (${item.skill})` : ''}${item.response ? `: she wrote ${item.response}` : ''}`);
      notes.push({ id: `school:${test.testId}`, date: test.testDate, source: 'teacher (graded test)',
        text: [`${test.subject} ${test.title}: ${score}`, test.accommodations.length ? `Accommodations: ${test.accommodations.join(', ')}.` : '',
          ...helped, ...wrong].filter(Boolean).join(' ') });
    } else if (event.type === 'teacher.note') {
      const note = event.payload as Payloads['teacher.note'];
      const test = note.testId ? tests.get(note.testId) : undefined;
      notes.push({ id: `school:${note.noteId}`, date: test?.testDate ?? event.occurred_at.slice(0, 10),
        source: `teacher (note${test ? ` on ${test.title}` : ''}${note.item ? `, Q${note.item}` : ''})`, text: note.text });
    } else if (event.type === 'paper.read') {
      const reading = event.payload as Payloads['paper.read'];
      if (!reading.disagrees) continue;
      const test = tests.get(reading.testId);
      const teacher = reading.teacherMark === 'unmarked' ? 'the teacher left it unmarked' : `the teacher marked it ${reading.teacherMark}`;
      notes.push({ id: `school:${reading.testId}:read:${reading.item}`, date: test?.testDate ?? event.occurred_at.slice(0, 10),
        source: `AI reading of the paper (${test?.title ?? reading.testId}, Q${reading.item})`,
        text: `${reading.readerMark}, but ${teacher}. ${reading.reason}` });
    }
  }
  return notes;
}

export function readSchoolNotes(childId: string): TeachingNote[] {
  if (!chartReady()) return [];
  let db: ReturnType<typeof openChart> | undefined;
  try {
    db = openChart(childId, { readonly: true });
    const notes = projectSchoolNotes(exportEvents(db));
    console.log(` 🎮 [school-record] [read] [${notes.length ? 'found' : 'none'}] child=${childId} notes=${notes.length}`);
    return notes;
  } catch (error) {
    console.warn(` 🎮 [school-record] [read] [unavailable] child=${childId} reason=${error instanceof Error ? error.message : String(error)}`);
    return [];
  } finally {
    db?.close();
  }
}
