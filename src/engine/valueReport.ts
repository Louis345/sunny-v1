import type { ChartEvent } from "../chart/eventTypes";
import type { Payloads } from "../chart/spelling/schemas";
import { latestMathAnswers } from "../chart/mathAnswers";
import { isoWeek, teachingSources } from "../chart/teachingSource";
import { familyDay } from "../utils/familyCalendar";
import { BASELINE_FORECASTER, lockedBeforeTestDay } from "./schoolForecast";
import { observationNode } from "./observationNode";
import { isRetry } from "./sessionTimeline";
import type { LearningCycleRecordV2, LearningObservation } from "./learningCycleRepository";

/**
 * Does Sunny work? (contract 71, owner 2026-12-03). A read-only report generated from the record (her learning cycles and
 * her append-only chart) over every assignment in range, oldest first. Only first tries done alone count: help, unknown
 * help, an answer shown on screen and retries are left out and counted beside. Missing data is printed as missing.
 */
export type Tally = { right: number; total: number };
export type ValueAssignment = {
  homeworkId: string; title: string; subject: string; from: string; to: string;
  firstCheck: (Tally & { from: string; to: string }) | null;
  later: (Tally & { from: string; to: string }) | null;
  quest: Tally | null; boss: Tally | null;
  excluded: { helped: number; unknownHelp: number; answerShown: number; retries: number };
  graded: Array<{ title: string; date: string; points: number | null; max: number | null }>;
  items: Array<{ itemId: string; label: string; firstCheck: boolean | null; latestOwn: boolean | null; latestOwnDate: string | null; paper: boolean | null }>;
  sessions: { count: number; minutes: number; learningMinutes: number | null; costUsd: number | null; unpricedRows: number } | null | "none_named";
  whoTaught: Array<{ week: string; who: string }>;
  forecast: { planner: number | null; arithmetic: number | null; paper: number | null; closer: "planner" | "arithmetic" | "tie" | null } | null;
  answersInChart: { mirrored: number; saved: number } | null;
};
export type ValueReport = { childId: string; subject: string | null; since: string | null; generatedAt: string; chartAvailable: boolean; assignments: ValueAssignment[] };

type Cycle = Pick<LearningCycleRecordV2, "childId" | "homeworkId" | "domain" | "createdAt" | "updatedAt" | "nodes" | "observations"> & {
  assignment?: { title?: string }; schoolForecasts?: LearningCycleRecordV2["schoolForecasts"] };

const ANSWER_SHOWN = "answer_shown";
const day = (value: string | undefined) => familyDay(value ?? "") || "unknown";
const norm = (value: unknown) => typeof value === "string" ? value.trim().toLowerCase().replace(/\s+/g, " ") : "";
const role = (row: LearningObservation) => row.confounds?.find(value => value.startsWith("measurement_role:"))?.slice("measurement_role:".length);
const isPaper = (row: LearningObservation) => row.provenance === "graded_work";
const shown = (row: LearningObservation) => (row.assistance?.scaffolds ?? []).includes(ANSWER_SHOWN) || (row.confounds ?? []).some(value => value === ANSWER_SHOWN || value === "answer_exposure");

/** Why a scored try is not counted, or null when it is a first try done alone. One rule for every count in the report. */
export function notCounted(row: LearningObservation): keyof ValueAssignment["excluded"] | null {
  if (isRetry(row)) return "retries";
  if (shown(row)) return "answerShown";
  if (row.assistance?.status === "assisted") return "helped";
  if (row.assistance?.status !== "unassisted") return "unknownHelp";
  return null;
}

const tally = (rows: LearningObservation[]): Tally => ({ right: rows.filter(row => row.result.correct === true).length, total: rows.length });
const span = (rows: LearningObservation[]) => rows.length ? { ...tally(rows), from: day(rows[0].observedAt), to: day(rows.at(-1)!.observedAt) } : null;

function correctedPayloads<T>(events: ChartEvent[], type: string): T[] {
  const fixes = new Map<string, unknown>();
  for (const event of events) if (event.type === "correction.recorded") fixes.set(String(event.payload.target_event_id), event.payload.replacement_payload);
  return events.filter(event => event.type === type).map(event => (fixes.get(event.event_id) ?? event.payload) as T);
}

function forecastOf(cycle: Cycle, testDate: string, paper: number | null): ValueAssignment["forecast"] {
  const locked = (cycle.schoolForecasts ?? []).filter(row => lockedBeforeTestDay(row, testDate));
  const latest = (rows: typeof locked) => {
    if (!rows.length) return null;
    const at = rows.map(row => row.lockedAt ?? row.createdAt).sort().at(-1);
    const batch = rows.filter(row => (row.lockedAt ?? row.createdAt) === at);
    const mean = batch.reduce((sum, row) => sum + (row.expectedMetric.min + row.expectedMetric.max) / 2, 0) / batch.length;
    return Math.round((mean > 1 ? mean / 100 : mean) * 1000) / 1000;
  };
  const planner = latest(locked.filter(row => row.modelId !== BASELINE_FORECASTER));
  const arithmetic = latest(locked.filter(row => row.modelId === BASELINE_FORECASTER));
  if (planner === null && arithmetic === null) return null;
  let closer: "planner" | "arithmetic" | "tie" | null = null;
  if (planner !== null && arithmetic !== null && paper !== null) {
    const a = Math.abs(planner - paper), b = Math.abs(arithmetic - paper);
    closer = Math.abs(a - b) < 1e-9 ? "tie" : a < b ? "planner" : "arithmetic";
  }
  return { planner, arithmetic, paper, closer };
}

function assignmentOf(cycle: Cycle, events: ChartEvent[]): ValueAssignment {
  const nodes = cycle.nodes ?? [];
  const roleOf = (row: LearningObservation) => row.sourceId?.startsWith("evaluation:") ? "evaluation" : observationNode({ nodes }, row)?.role;
  const words = new Map<string, { key: string; label: string }>();
  for (const node of nodes) for (const item of Object.values(node.evidenceContract?.spellingItems ?? {})) words.set(item.id, { key: item.wordId, label: item.word });
  const keyOf = (row: LearningObservation) => words.get(row.itemId)?.key ?? row.itemId;
  const scored = [...(cycle.observations ?? [])].filter(row => typeof row.result?.correct === "boolean").sort((a, b) => Date.parse(a.observedAt) - Date.parse(b.observedAt));
  const inSunny = scored.filter(row => !isPaper(row));
  const excluded = { helped: 0, unknownHelp: 0, answerShown: 0, retries: 0 };
  for (const row of inSunny) { const why = notCounted(row); if (why) excluded[why] += 1; }
  const own = inSunny.filter(row => !notCounted(row));
  const encounter = (row: LearningObservation) => ["quest", "boss"].includes(roleOf(row) ?? "");
  // Teaching starts at her first answer that is not a check: a stop that is not a first check (contract 68), an item
  // that is not a fresh checkpoint, or any helped answer. Before it, her first tries alone are the first check.
  const isCheck = (row: LearningObservation) => roleOf(row) === "evaluation" || role(row) === "fresh_checkpoint" || row.provenance === "delayed_reassessment";
  const teaching = inSunny.find(row => !isCheck(row) || row.assistance?.status === "assisted");
  const teachingAt = teaching ? Date.parse(teaching.observedAt) : Infinity;
  const before = own.filter(row => !encounter(row) && Date.parse(row.observedAt) < teachingAt);
  const after = own.filter(row => !encounter(row) && Date.parse(row.observedAt) >= teachingAt && (row.exposure === "unseen" || row.provenance === "delayed_reassessment"));
  const ofRole = (name: string) => { const rows = own.filter(row => roleOf(row) === name); return rows.length ? tally(rows) : null; };

  const graded: ValueAssignment["graded"] = [];
  const paperByKey = new Map<string, boolean>();
  const tests = correctedPayloads<Payloads["graded_test.recorded"]>(events, "graded_test.recorded").filter(row => row.assignmentId === cycle.homeworkId);
  const spellingTests = correctedPayloads<Payloads["school_test.recorded"]>(events, "school_test.recorded").filter(row => row.assignmentId === cycle.homeworkId);
  const labels = new Map<string, string>();
  for (const row of scored) if (!labels.has(keyOf(row))) labels.set(keyOf(row), words.get(row.itemId)?.label ?? row.prompt?.trim() ?? row.itemId);
  const keyByText = new Map([...labels].map(([key, label]) => [norm(label), key]));
  for (const test of tests) {
    graded.push({ title: test.title, date: test.testDate, points: test.score?.points ?? null, max: test.score?.max ?? null });
    for (const item of test.items) {
      const key = keyByText.get(norm(item.prompt)) ?? keyByText.get(norm(item.key));
      if (key && (item.teacherMark === "right" || item.teacherMark === "wrong") && item.ownWork) paperByKey.set(key, item.teacherMark === "right");
    }
  }
  for (const test of spellingTests) {
    graded.push({ title: "school spelling test", date: test.testDate, points: test.results.filter(row => row.correct).length, max: test.results.length });
    for (const result of test.results) { const key = keyByText.get(norm(result.word)); if (key) paperByKey.set(key, result.correct); }
  }
  const paperRows = scored.filter(isPaper);
  if (!graded.length && paperRows.length) {
    for (const sourceId of new Set(paperRows.map(row => row.sourceId))) {
      const rows = paperRows.filter(row => row.sourceId === sourceId);
      graded.push({ title: `paper (${sourceId})`, date: day(rows[0].observedAt), points: tally(rows).right, max: rows.length });
    }
  }
  for (const row of paperRows) paperByKey.set(keyOf(row), row.result.correct === true);

  const items = [...labels].map(([key, label]) => {
    const first = before.find(row => keyOf(row) === key);
    const last = own.filter(row => keyOf(row) === key).at(-1);
    return { itemId: key, label: label.slice(0, 80), firstCheck: first ? first.result.correct === true : null,
      latestOwn: last ? last.result.correct === true : null, latestOwnDate: last ? day(last.observedAt) : null, paper: paperByKey.get(key) ?? null };
  });

  // Sessions that name this assignment (contract 70); before those rows existed the report says "not recorded".
  const started = events.filter(event => event.type === "session.started");
  let sessions: ValueAssignment["sessions"] = null;
  if (started.length) {
    const ids = new Set(started.filter(event => event.payload.homeworkId === cycle.homeworkId).map(event => String(event.payload.sessionId)));
    if (!ids.size) sessions = "none_named";
    else {
      const ended = events.filter(event => event.type === "session.ended" && ids.has(String(event.payload.sessionId))).map(event => event.payload as Payloads["session.ended"]);
      const usage = events.filter(event => event.type === "ai_usage.recorded" && ids.has(String(event.payload.sessionId))).map(event => event.payload as Payloads["ai_usage.recorded"]);
      const priced = usage.filter(row => typeof row.costUsd === "number");
      const learning = ended.filter(row => typeof row.minutes?.learning === "number");
      sessions = { count: ids.size, minutes: Math.round(ended.reduce((sum, row) => sum + (row.minutes?.total ?? row.durationMs / 60_000), 0) * 10) / 10,
        learningMinutes: learning.length ? Math.round(learning.reduce((sum, row) => sum + row.minutes!.learning, 0) * 10) / 10 : null,
        costUsd: priced.length ? Math.round(priced.reduce((sum, row) => sum + row.costUsd!, 0) * 100) / 100 : null, unpricedRows: usage.length - priced.length };
    }
  }

  const who = teachingSources(events);
  const weeks = [...new Set([cycle.createdAt, ...scored.map(row => row.observedAt)].map(value => day(value)).filter(value => value !== "unknown").map(isoWeek))].sort();
  const whoTaught = weeks.flatMap(week => { const row = who.get(`${cycle.domain}|${week}`); return row ? [{ week, who: row.who }] : []; });

  const scoredTest = graded.find(row => row.points !== null && row.max);
  const forecast = scoredTest ? forecastOf(cycle, scoredTest.date, Math.round((scoredTest.points! / scoredTest.max!) * 1000) / 1000) : null;
  const mirrored = cycle.domain === "math" ? latestMathAnswers(events).filter(row => row.homeworkId === cycle.homeworkId).length : null;

  return {
    homeworkId: cycle.homeworkId, title: cycle.assignment?.title?.trim() || cycle.homeworkId, subject: cycle.domain,
    from: day(cycle.createdAt), to: day(scored.at(-1)?.observedAt ?? cycle.updatedAt),
    firstCheck: span(before), later: span(after), quest: ofRole("quest"), boss: ofRole("boss"), excluded, graded, items, sessions, whoTaught, forecast,
    answersInChart: mirrored === null ? null : { mirrored, saved: (cycle.observations ?? []).length },
  };
}

export function buildValueReport(input: { childId: string; cycles: Cycle[]; events: ChartEvent[]; subject?: string; since?: string; chartAvailable?: boolean; now?: Date }): ValueReport {
  const assignments = input.cycles
    .filter(cycle => !input.subject || cycle.domain === input.subject)
    .map(cycle => assignmentOf(cycle, input.events))
    .filter(row => !input.since || row.to >= input.since || row.from >= input.since)
    .sort((a, b) => a.from.localeCompare(b.from) || a.homeworkId.localeCompare(b.homeworkId));
  return { childId: input.childId, subject: input.subject ?? null, since: input.since ?? null, generatedAt: (input.now ?? new Date()).toISOString(),
    chartAvailable: input.chartAvailable ?? input.events.length > 0, assignments };
}

const pct = (value: number) => `${Math.round(value * 100)}%`;
const share = (row: Tally) => `${row.right} of ${row.total} right (${pct(row.right / row.total)})`;
const mark = (value: boolean | null) => value === null ? "—" : value ? "right" : "missed";

export function renderValueReport(report: ValueReport): string {
  const out: string[] = [`# Does Sunny work? ${report.childId}`, "",
    `Generated ${report.generatedAt} from her learning record${report.chartAvailable ? " and her chart" : " (her chart was not available: sessions, graded tests and who taught show as not recorded)"}.` +
    ` Subject: ${report.subject ?? "all"}. Since: ${report.since ?? "the start"}. Every assignment in range is listed, oldest first.`, "",
    "How it counts: only first tries done alone count (no help, help known, answer not on her screen, not a retry). The first check is her first tries alone before any teaching on that assignment; later is her first tries alone on unseen problems or delayed checks after teaching started.", ""];
  for (const row of report.assignments) {
    out.push(`## ${row.title} (${row.subject}, ${row.from} to ${row.to})`, "");
    out.push(`- First check: ${row.firstCheck ? `${share(row.firstCheck)}, ${row.firstCheck.from}${row.firstCheck.to !== row.firstCheck.from ? ` to ${row.firstCheck.to}` : ""}` : "none recorded"}`);
    out.push(`- Later, alone on unseen or delayed checks: ${row.later ? `${share(row.later)}, ${row.later.from} to ${row.later.to}` : "none recorded"}`);
    out.push(`- Quest: ${row.quest ? share(row.quest) : "none recorded"}; Boss: ${row.boss ? share(row.boss) : "none recorded"}`);
    const x = row.excluded;
    out.push(`- Not counted: ${x.helped} helped, ${x.unknownHelp} with unknown help, ${x.answerShown} with the answer shown, ${x.retries} retries`);
    out.push(`- Graded test: ${row.graded.length ? row.graded.map(test => `${test.title}, ${test.date}: ${test.points === null ? "not scored" : `${test.points} of ${test.max}`}`).join("; ") : "not recorded"}`);
    out.push(`- Minutes and AI cost: ${row.sessions === null ? "not recorded (session records begin with contract 70, 2026-12-03)"
      : row.sessions === "none_named" ? "no recorded session names this assignment"
      : `${row.sessions.count} session${row.sessions.count === 1 ? "" : "s"}, ${row.sessions.minutes} min${row.sessions.learningMinutes === null ? "" : ` (${row.sessions.learningMinutes} learning)`}, AI cost ${row.sessions.costUsd === null ? "not recorded" : `$${row.sessions.costUsd.toFixed(2)}`}${row.sessions.unpricedRows ? ` plus ${row.sessions.unpricedRows} unpriced usage rows` : ""}`}`);
    out.push(`- Who taught: ${row.whoTaught.length ? row.whoTaught.map(w => `${w.week} ${w.who}`).join(", ") : "not recorded"}`);
    const f = row.forecast;
    out.push(`- Forecast: ${!f ? "not both a forecast and a scored graded test" : `Planner forecast ${f.planner === null ? "not recorded" : pct(f.planner)}, arithmetic ${f.arithmetic === null ? "not recorded" : pct(f.arithmetic)}, paper ${f.paper === null ? "not scored" : pct(f.paper)}${f.closer ? `: closer was ${f.closer === "tie" ? "a tie" : f.closer}` : ""}`}`);
    if (row.answersInChart) out.push(`- Answers also in her append-only chart: ${row.answersInChart.mirrored} of ${row.answersInChart.saved}`);
    if (row.items.length) {
      out.push("", "| Word or problem | First check | Latest try alone | Graded paper |", "| --- | --- | --- | --- |");
      for (const item of row.items) out.push(`| ${item.label.replace(/\|/g, "/")} | ${mark(item.firstCheck)} | ${mark(item.latestOwn)}${item.latestOwnDate ? ` (${item.latestOwnDate})` : ""} | ${mark(item.paper)} |`);
    }
    out.push("");
  }
  out.push("## Summary", "", ...summaryLines(report), "");
  out.push("What this cannot show: there is no held-back comparison (no child skipped Sunny on the same work), there are only two children, the first check is the tutor's own choice of problems, seeing a problem again can raise a score by itself, and who taught is a parent's own record. It shows what happened, not what would have happened without Sunny.");
  return out.join("\n");
}

function summaryLines(report: ValueReport): string[] {
  const rows = report.assignments;
  const both = rows.filter(row => row.firstCheck && row.later);
  const up = both.filter(row => row.later!.right / row.later!.total > row.firstCheck!.right / row.firstCheck!.total).length;
  const down = both.filter(row => row.later!.right / row.later!.total < row.firstCheck!.right / row.firstCheck!.total).length;
  const sum = (pick: (row: ValueAssignment) => Tally | null) => rows.reduce((acc, row) => { const t = pick(row); return t ? { right: acc.right + t.right, total: acc.total + t.total } : acc; }, { right: 0, total: 0 });
  const pooled = (name: string, t: Tally) => `${name}: ${t.total ? share(t) : "none recorded"}`;
  const graded = rows.flatMap(row => row.graded.filter(test => test.points !== null && test.max));
  const forecasts = rows.map(row => row.forecast?.closer).filter(Boolean);
  const excluded = rows.reduce((acc, row) => acc + row.excluded.helped + row.excluded.unknownHelp + row.excluded.answerShown + row.excluded.retries, 0);
  const sessions = rows.flatMap(row => row.sessions && row.sessions !== "none_named" ? [row.sessions] : []);
  const cost = sessions.filter(row => row.costUsd !== null);
  return [
    `- Assignments listed: ${rows.length}.`,
    `- With both a first check and later tries alone: ${both.length}. Later share higher on ${up}, the same on ${both.length - up - down}, lower on ${down}.`,
    `- ${pooled("First checks, all assignments", sum(row => row.firstCheck))}. ${pooled("Later tries alone", sum(row => row.later))}.`,
    `- ${pooled("Quest", sum(row => row.quest))}. ${pooled("Boss", sum(row => row.boss))}.`,
    `- Graded tests with a score: ${graded.length}${graded.length ? `, ${graded.reduce((a, t) => a + t.points!, 0)} of ${graded.reduce((a, t) => a + t.max!, 0)} points in all` : ""}.`,
    `- Forecasts checked against paper: ${forecasts.length}${forecasts.length ? ` (Planner closer ${forecasts.filter(c => c === "planner").length}, arithmetic closer ${forecasts.filter(c => c === "arithmetic").length}, ties ${forecasts.filter(c => c === "tie").length})` : ""}.`,
    `- Tries not counted (help, unknown help, answer shown, retries): ${excluded}.`,
    `- Recorded time and cost: ${sessions.length ? `${sessions.reduce((a, s) => a + s.count, 0)} sessions, ${Math.round(sessions.reduce((a, s) => a + s.minutes, 0))} min${cost.length ? `, $${cost.reduce((a, s) => a + s.costUsd!, 0).toFixed(2)} AI cost` : ", AI cost not recorded"}` : "not recorded"}.`,
  ];
}

/**
 * FREE-01 (trial review 2027-01-15): the free game builder's rows for one child over a window, read from the same record.
 * Every row prints its n, what is missing and what is "unknown"; a row with too few observations says inconclusive.
 * It decides nothing. S2 is a proxy: each later-day unseen first try alone is credited to the newest game she played
 * before that day, split by whether that game was new or familiar (build_from, a library game or a re-run).
 */
type FreeCycle = Cycle & { boards?: Array<{ boardId: string; nodeIds: string[] }> };
type Rated = Record<"yes" | "no" | "cant_tell" | "missing", number>;
type Arm = { games: number; right: number; n: number; verdict: "inconclusive" | "reported" };
export type FreeBuilderReport = {
  childId: string; from: string; through: string;
  mechanics: { games: number; declared: number; unknown: number; distinct: number; largest: { mechanic: string; count: number } | null };
  laterDay: Record<"new" | "familiar", Arm>;
  completion: { started: number; everyItemTried: number; gameReported: number };
  sessions: number;
  cost: { boards: Array<{ boardId: string; usd: number; games: number }>; median: number | null; p90: number | null; unpricedRows: number; unlinkedRows: number };
  bigDeal: Record<"quest" | "boss", { played: number; owner: Rated; child: Rated }>;
};
const FREE_MIN_N = 10;

export function buildFreeBuilderReport(input: { childId: string; cycles: FreeCycle[]; events: ChartEvent[]; from: string; through: string }): FreeBuilderReport {
  const inWindow = (value: string | undefined) => { const d = day(value); return d !== "unknown" && d >= input.from && d <= input.through; };
  type Game = { cycle: FreeCycle; node: Cycle["nodes"][number]; answers: LearningObservation[]; firstDay: string | null; familiar: boolean };
  const games: Game[] = input.cycles.filter(cycle => cycle.childId === input.childId).flatMap(cycle => cycle.nodes
    .filter(node => node.implementationType === "generated-game" && inWindow(node.artifactBinding?.creativeProvenance?.builtAt))
    .map(node => {
      const answers = cycle.observations.filter(row => observationNode(cycle, row)?.nodeId === node.nodeId && typeof row.result?.correct === "boolean");
      return { cycle, node, answers, firstDay: answers.length ? day(answers[0].observedAt) : null, familiar: Boolean(node.buildFrom || node.libraryGame || node.reusedFrom) };
    }));
  const mechanicOf = (game: Game) => game.node.artifactBinding?.creativeProvenance?.mechanic ?? "unknown";
  const counts = new Map<string, number>();
  for (const game of games) if (mechanicOf(game) !== "unknown") counts.set(mechanicOf(game), (counts.get(mechanicOf(game)) ?? 0) + 1);
  const largest = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  const unknown = games.filter(game => mechanicOf(game) === "unknown").length;
  // S2: later-day unseen first tries done alone, credited to the newest game she played before that day.
  const arms = { new: { games: 0, right: 0, n: 0 }, familiar: { games: 0, right: 0, n: 0 } };
  for (const game of games) if (game.firstDay) arms[game.familiar ? "familiar" : "new"].games += 1;
  for (const cycle of new Set(games.map(game => game.cycle))) {
    const seen = new Set<string>();
    for (const row of [...cycle.observations].sort((a, b) => a.observedAt.localeCompare(b.observedAt))) {
      if (seen.has(row.itemId) || typeof row.result?.correct !== "boolean") continue;
      seen.add(row.itemId);
      if (row.exposure !== "unseen" || notCounted(row) || !inWindow(row.observedAt)) continue;
      const today = day(row.observedAt);
      const before = games.filter(game => game.cycle === cycle && game.firstDay && game.firstDay < today).sort((a, b) => b.firstDay!.localeCompare(a.firstDay!))[0];
      if (!before) continue;
      const arm = arms[before.familiar ? "familiar" : "new"];
      arm.n += 1; arm.right += row.result.correct ? 1 : 0;
    }
  }
  const verdict = (arm: { games: number; right: number; n: number }): Arm => ({ ...arm, verdict: arm.n < FREE_MIN_N ? "inconclusive" : "reported" });
  const started = games.filter(game => game.answers.length || game.node.state === "completed");
  const itemIds = (node: Cycle["nodes"][number]) => Object.keys({ ...(node.evidenceContract.itemContracts ?? {}), ...(node.evidenceContract.spellingItems ?? {}) });
  const everyItemTried = (game: Game) => { const tried = new Set(game.answers.map(row => row.itemId)), ids = itemIds(game.node); return ids.length > 0 && ids.every(id => tried.has(id)); };
  const windowEvents = input.events.filter(event => inWindow(event.occurred_at));
  const usage = correctedPayloads<Payloads["ai_usage.recorded"]>(windowEvents, "ai_usage.recorded");
  const byBoard = new Map<string, number>();
  for (const row of usage) if (row.boardId) byBoard.set(row.boardId, (byBoard.get(row.boardId) ?? 0) + (row.costUsd ?? 0));
  const boardOf = (game: Game) => game.cycle.boards?.find(board => board.nodeIds.includes(game.node.nodeId))?.boardId;
  const boards = [...byBoard.entries()].map(([boardId, usd]) => ({ boardId, usd: Math.round(usd * 1e4) / 1e4, games: games.filter(game => boardOf(game) === boardId).length }));
  const sorted = boards.map(board => board.usd).sort((a, b) => a - b);
  const quantile = (q: number) => sorted.length ? sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)] : null;
  const ratings = correctedPayloads<Payloads["encounter.rated"]>(windowEvents, "encounter.rated");
  const rated = (played: Game[], role: string, by: "owner" | "child"): Rated => {
    const latest = new Map(ratings.filter(row => row.role === role && row.ratedBy === by).map(row => [row.nodeId, row.rating]));
    const out: Rated = { yes: 0, no: 0, cant_tell: 0, missing: 0 };
    for (const game of played) out[latest.get(game.node.nodeId) ?? "missing"] += 1;
    return out;
  };
  const bigDeal = (role: "quest" | "boss") => { const played = started.filter(game => game.node.role === role); return { played: played.length, owner: rated(played, role, "owner"), child: rated(played, role, "child") }; };
  return {
    childId: input.childId, from: input.from, through: input.through,
    mechanics: { games: games.length, declared: games.length - unknown, unknown, distinct: counts.size, largest: largest ? { mechanic: largest[0], count: largest[1] } : null },
    laterDay: { new: verdict(arms.new), familiar: verdict(arms.familiar) },
    completion: { started: started.length, everyItemTried: started.filter(everyItemTried).length, gameReported: started.filter(game => game.node.state === "completed").length },
    sessions: windowEvents.filter(event => event.type === "session.started").length,
    cost: { boards, median: quantile(0.5), p90: quantile(0.9), unpricedRows: usage.filter(row => row.costUsd === null).length, unlinkedRows: usage.filter(row => !row.boardId).length },
    bigDeal: { quest: bigDeal("quest"), boss: bigDeal("boss") },
  };
}

export function renderFreeBuilderReport(report: FreeBuilderReport): string {
  const usd = (value: number | null) => value === null ? "missing" : `$${value.toFixed(2)}`;
  const rated = (row: Rated) => `yes ${row.yes}, no ${row.no}, can't tell ${row.cant_tell}, missing ${row.missing}`;
  const arm = (name: string, row: Arm) => `${name}: ${row.right} right of ${row.n} (after ${row.games} games)${row.verdict === "inconclusive" ? `, inconclusive (n < ${FREE_MIN_N})` : ""}`;
  const m = report.mechanics, c = report.completion;
  const linked = report.cost.boards.map(board => `${board.boardId} ${usd(board.usd)} for ${board.games} games`).join("; ") || "none linked";
  return [
    `# Free game builder trial: ${report.childId}, ${report.from} to ${report.through}`,
    "",
    "Facts from her record. This report decides nothing; the owner reads it at review.",
    "",
    `- S1 mechanic variety: ${m.games} new games, ${m.declared} declared a mechanic, ${m.unknown} unknown; ${m.distinct} distinct${m.largest ? `; largest "${m.largest.mechanic}" ${m.largest.count} of ${m.declared}` : ""}.`,
    `- S2 later-day unseen first tries alone (proxy: credited to the newest game played before that day): ${arm("after a new game", report.laterDay.new)}; ${arm("after a familiar game", report.laterDay.familiar)}.`,
    `- S3 completion: ${c.everyItemTried} of ${c.started} games started had every bound item tried in the record; the game reported finished on ${c.gameReported} of ${c.started}.`,
    `- S4 human-caught content bugs: not in the record (counted by hand from BUGS.md); ${report.sessions} sessions started in the window.`,
    `- S5 cost per board (ledger rows linked to a board): ${report.cost.boards.length} boards, median ${usd(report.cost.median)}, p90 ${usd(report.cost.p90)}; ${linked}. Ledger rows with no board: ${report.cost.unlinkedRows}; unpriced rows: ${report.cost.unpricedRows}.`,
    ...(["quest", "boss"] as const).map(role => `- S6 ${role} felt like a big deal (${report.bigDeal[role].played} played): owner ${rated(report.bigDeal[role].owner)}; child ${rated(report.bigDeal[role].child)}.`),
  ].join("\n");
}
