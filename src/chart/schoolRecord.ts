/**
 * What school recorded about her, as outside knowledge the tutor reads (owner, 2026-12-02: "everyone's in sync").
 * One note per graded paper, whole (owner 2026-12-19: "the tutor sees everything"): every question, her answer, the key,
 * the mark, the help, the teacher's words, and an AI reading only where it disagrees. Dated and named by its source. Read from her chart; the chart is the only store.
 */
import { openChart } from './db';
import { exportEvents } from './exportEvents';
import type { ChartEvent } from './eventTypes';
import type { Payloads } from './spelling/schemas';
import type { TeachingNote } from '../engine/teachingNotes';

const chartReady = () => Boolean(process.env.SUNNY_CHART_DIR?.trim());

export function projectSchoolNotes(events: ChartEvent[]): TeachingNote[] {
  const rows = [...events].sort((a, b) => a.sequence - b.sequence);
  const payloads = <T extends keyof Payloads>(type: T) => rows.filter(event => event.type === type).map(event => event.payload as Payloads[T]);
  const teacherNotes = payloads('teacher.note'), readings = payloads('paper.read').filter(reading => reading.disagrees);
  // A parent's correction replaces a row's payload; the original row stays in the chart as history (owner 2026-12-03).
  const corrections = new Map(payloads('correction.recorded').map(fix => [fix.target_event_id, fix]));
  const notes: TeachingNote[] = [], papers = new Set<string>();
  for (const event of rows.filter(event => event.type === 'graded_test.recorded')) {
    const correction = corrections.get(event.event_id);
    const test = (correction?.replacement_payload ?? event.payload) as Payloads['graded_test.recorded'];
    papers.add(test.testId);
    const score = test.score ? `${test.score.points} of ${test.score.max} points, ${correction ? `after a parent's correction (${correction.reason}).` : 'marked by the teacher.'}` : 'not scored.';
    const wrote = (n: string | null) => teacherNotes.filter(note => note.testId === test.testId && note.item === n).map(note => note.text);
    const questions = new Set(test.items.map(item => item.n));
    const loose = teacherNotes.filter(note => note.testId === test.testId && note.item !== null && !questions.has(note.item)).map(note => `Q${note.item}: ${note.text}`);
    const overall = [...wrote(null), ...loose];
    notes.push({ id: `school:${test.testId}`, date: test.testDate, source: 'teacher (graded test)', text: [
      [`${test.subject} ${test.title}: ${score}`, test.accommodations.length ? `Accommodations: ${test.accommodations.join(', ')}.` : '', overall.length ? `Teacher wrote: ${overall.join('; ')}` : ''].filter(Boolean).join(' '),
      ...test.items.map(item => {
        const help = item.help.map(row => row.text), said = wrote(item.n).filter(text => !help.includes(text));
        const reading = readings.find(row => row.testId === test.testId && row.item === item.n);
        return [`Q${item.n} (${item.skill ? `${item.skill}, ` : ''}${item.points} point${item.points === 1 ? '' : 's'})${item.prompt ? `: ${item.prompt}` : ''}`,
          `she wrote: ${item.response ?? 'not recorded'}`, `answer: ${item.key ?? 'not recorded'}`, `teacher marked: ${item.teacherMark}`,
          help.length ? `helped (not her own): ${help.join('; ')}` : '', said.length ? `teacher wrote: ${said.join('; ')}` : '',
          reading ? `AI reading disagrees: ${reading.readerMark}. ${reading.reason}` : ''].filter(Boolean).join(' | ');
      })].join('\n') });
  }
  for (const event of rows) if (event.type === 'teacher.note') {
    const note = event.payload as Payloads['teacher.note'];
    if (!note.testId || !papers.has(note.testId)) notes.push({ id: `school:${note.noteId}`, date: event.occurred_at.slice(0, 10), source: 'teacher (note)', text: note.text });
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
