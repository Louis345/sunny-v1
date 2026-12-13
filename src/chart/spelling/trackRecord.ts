import type { ChartEvent } from '../eventTypes';
import { evaluateForecast, orderedFacts } from './projections';
import { scoreLockedPredictions } from './predictionBond';
import type { Payloads } from './schemas';
import { familyDay } from '../../utils/familyCalendar';

/**
 * TRACK-01 (owner 2026-12-13): every forecast of her school test beside her graded result, one row per kind of forecast
 * per graded test, so the next forecaster sees how the earlier ones compared with reality. Code computes the facts:
 * what was forecast (the latest lock before the test day, how many days before, how many locks in all), her score, the
 * signed error (forecast minus her score, in points), code's baseline beside it, and the test's recorded accommodations.
 * Nothing here ranks, recommends or hides a row; the reader decides what the record means. The cycle half (math
 * forecasts, test plans) is src/engine/forecastTrackRecord.ts.
 */
export const FORECAST_TRACK_RECORD_TITLE = 'Your forecasts against her graded tests, oldest first (computed by code from her record; error = forecast minus her score, in points: negative means the forecast was below her score; every lock is in look read_record forecast_track_record):';
/** The page-one section never grows past this; older rows that do not fit are counted in its closing line. */
export const FORECAST_TRACK_RECORD_BUDGET_CHARS = 4_000;

export type ForecastKind = 'school_test_forecast' | 'readiness_forecast' | 'test_plan';
export type TrackRecordRow = {
  subject: string; kind: ForecastKind; homeworkId: string; testDate: string;
  /** Share of the test, 0 to 1 (min = max for a single number). */
  forecast: { min: number; max: number }; lockedAt: string | null; locks: number;
  score: number; baseline: number | null; accommodations: string[];
  plan?: { repsToPass: number; repsReached: number };
  /** Spelling: how many tested words the forecast covered; the score and baseline are on those words. Absent = the whole paper. */
  coverage?: { forecast: number; tested: number };
};

const points = (share: number) => Math.round(share * 100);
const range = (r: { min: number; max: number }) => points(r.min) === points(r.max) ? `${points(r.min)}%` : `${points(r.min)}-${points(r.max)}%`;
const signed = (value: number) => (value > 0 ? `+${value}` : `${value}`);
/** Forecast minus her score, against the middle of a range, in points. */
export const signedError = (forecast: { min: number; max: number }, score: number) => points((forecast.min + forecast.max) / 2) - points(score);
const daysBefore = (lockedAt: string, testDate: string) => Math.round((Date.parse(`${testDate}T00:00:00Z`) - Date.parse(`${familyDay(lockedAt)}T00:00:00Z`)) / 86_400_000);

const KIND_LABEL: Record<ForecastKind, string> = {
  school_test_forecast: 'your school_test_forecast',
  readiness_forecast: 'day-one readiness forecast (spelling department, made once after her first check)',
  test_plan: 'your test plan',
};

/** One row as a plain line. */
export function trackRecordLine(row: TrackRecordRow): string {
  const lock = row.lockedAt ? `latest lock ${familyDay(row.lockedAt)}, ${daysBefore(row.lockedAt, row.testDate)} days before the test, ${row.locks} lock${row.locks === 1 ? '' : 's'} in all` : 'lock time not recorded';
  const inside = row.score >= row.forecast.min && row.score <= row.forecast.max ? 'inside' : 'outside';
  const conditions = row.accommodations.length ? `; test taken with: ${row.accommodations.join(', ')}` : '; accommodations: none recorded';
  const baseline = row.baseline === null ? '' : `; code baseline ${points(row.baseline)}%, error ${signed(signedError({ min: row.baseline, max: row.baseline }, row.score))} pts`;
  const plan = row.plan ? `${row.plan.repsToPass} reps to pass, she reached ${row.plan.repsReached} before the test; ` : '';
  const covered = row.coverage && row.coverage.forecast < row.coverage.tested ? ` on the ${row.coverage.forecast} of ${row.coverage.tested} tested words it covered` : '';
  return `- ${row.subject} ${row.homeworkId}, test ${row.testDate}, ${KIND_LABEL[row.kind]}: ${plan}forecast ${range(row.forecast)} (${lock}); her score${covered} ${points(row.score)}% (${inside} the forecast); error ${signed(signedError(row.forecast, row.score))} pts${baseline}${conditions}`;
}

const byTest = (a: TrackRecordRow, b: TrackRecordRow) => a.testDate.localeCompare(b.testDate) || a.homeworkId.localeCompare(b.homeworkId) || a.kind.localeCompare(b.kind);

/** The page-one section: the title, then rows oldest first within the budget; older rows that do not fit are counted. */
export function trackRecordSection(rows: readonly TrackRecordRow[], budget = FORECAST_TRACK_RECORD_BUDGET_CHARS): string {
  if (!rows.length) return '';
  const lines = [...rows].sort(byTest).map(trackRecordLine);
  const kept: string[] = [];
  let used = FORECAST_TRACK_RECORD_TITLE.length + 120;
  for (const line of [...lines].reverse()) { if (used + line.length + 1 > budget) break; kept.unshift(line); used += line.length + 1; }
  const left = lines.length - kept.length;
  return [FORECAST_TRACK_RECORD_TITLE, ...kept, ...(left ? [`(${left} older row${left === 1 ? '' : 's'} not shown: look read_record forecast_track_record)`] : [])].join('\n');
}

/** Spelling, from her chart: the Planner's per-word school forecasts as bonded to the paper, and the day-one readiness forecast, side by side. */
export function chartTrackRecordRows(events: readonly ChartEvent[], through = Infinity): TrackRecordRow[] {
  const facts = orderedFacts(events, through);
  return facts.filter(e => e.type === 'school_test.recorded').flatMap(e => {
    const school = e.payload as Payloads['school_test.recorded'];
    const id = school.assignmentId, accommodations = [...(school.accommodations ?? [])];
    // One score per paper: her marks on the words a forecast covered, from the school test row itself.
    const right = new Map(school.results.map(result => [result.word, result.correct]));
    const share = (words: readonly string[]) => words.filter(word => right.get(word)).length / words.length;
    const coverage = (words: readonly string[]) => ({ forecast: words.length, tested: school.results.length });
    const rows: TrackRecordRow[] = [];
    const day = evaluateForecast(facts, id);
    if (day.rows.length) {
      const words = day.rows.map(row => row.word), p = day.rows.reduce((sum, row) => sum + row.pCorrect, 0) / words.length;
      const made = facts.find(f => f.type === 'readiness.forecast' && f.payload.assignmentId === id);
      rows.push({ subject: 'spelling', kind: 'readiness_forecast', homeworkId: id, testDate: school.testDate, forecast: { min: p, max: p },
        lockedAt: made?.recorded_at ?? null, locks: 1, score: share(words), baseline: null, accommodations, coverage: coverage(words) });
    }
    const bond = scoreLockedPredictions(facts, id);
    if (bond?.rows.length) {
      const isBase = (modelId: string | null) => String(modelId ?? '').startsWith('code-baseline');
      const forecasts = (row: (typeof bond.rows)[number], base: boolean) => row.predictions.filter(p => p.metric === 'school_test_correct' && isBase(p.modelId) === base);
      // A word with no Planner lock before the test is not dropped silently: the row says how many words it covered.
      const covered = bond.rows.filter(row => forecasts(row, false).length);
      if (covered.length) {
        const words = covered.map(row => row.word);
        const latest = covered.map(row => forecasts(row, false).at(-1)!), base = covered.map(row => forecasts(row, true).at(-1));
        const mean = (key: 'min' | 'max') => latest.reduce((total, p) => total + p.expected[key], 0) / words.length;
        rows.push({ subject: 'spelling', kind: 'school_test_forecast', homeworkId: id, testDate: school.testDate, forecast: { min: mean('min'), max: mean('max') },
          lockedAt: latest.map(p => p.lockedAt).sort().at(-1) ?? null, locks: new Set(covered.flatMap(row => forecasts(row, false).map(p => p.lockedAt))).size,
          score: share(words), baseline: base.every(Boolean) ? base.reduce((total, p) => total + p!.expected.min, 0) / words.length : null, accommodations, coverage: coverage(words) });
      }
    }
    return rows;
  });
}

/** What the spelling forecaster's packet carries beside its raw accuracy rows. */
export function packetTrackRecord(events: readonly ChartEvent[], through = Infinity): { rows: TrackRecordRow[]; summary: string } {
  let rows: TrackRecordRow[];
  // The packet never waits on this summary: a failure is logged and said in the packet, and the stage goes on.
  try { rows = chartTrackRecordRows(events, through).sort(byTest); }
  catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.error(` 🎮 [forecast-track-record] [packet] [failed] reason=${reason}`);
    return { rows: [], summary: `Track record unavailable: ${reason}` };
  }
  return { rows, summary: rows.length ? ['Forecasts against her graded tests, oldest first (computed by code; error = forecast minus her score, in points: negative means the forecast was below her score):', ...rows.map(trackRecordLine)].join('\n') : 'No graded test scored against a forecast yet.' };
}
