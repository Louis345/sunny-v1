/**
 * Is the reading right? (owner, 2026-12-21: confident enough to stop checking by hand.) Two models read each paper
 * without seeing each other's answer, and code compares what matters: the words, the numbers in each problem, the test
 * dates, the score, whose it is. They differ → a third model reads it alone, and a value stands only when two whole
 * readings match. Otherwise it is a doubt with the readings as the choices, and a parent picks. Never a vote per word:
 * two readers can each miss a different one.
 */
import type { PaperReader, PaperReading } from "./schoolPaperSorter";

export type Doubt = { what: string; options: Array<{ label: string; patch: Partial<PaperReading> }> };
export const isTestDate = (what: string) => /\b(test|quiz|exam|assessment)\b/i.test(what);
export const wordsOf = (reading: PaperReading) => [...new Set(reading.questions.map(q => (q.prompt ?? q.key ?? "").normalize("NFC").trim().toLowerCase()).filter(Boolean))];
const sums = (reading: PaperReading) => reading.questions.map(q => (q.prompt ?? "").match(/\d+/g)?.join(" ") ?? "").filter(Boolean).sort();
/** Readers split and word a problem differently; its numbers are what must match. The intake reads the problems again itself. */
const sameSums = (a: PaperReading, b: PaperReading) => {
  const [small, large] = [sums(a), sums(b)].sort((x, y) => x.length - y.length) as [string[], string[]], left = [...large];
  const hits = small.filter(s => { const at = left.indexOf(s); if (at < 0) return false; left.splice(at, 1); return true; }).length;
  return small.length ? hits >= small.length * 0.7 : !large.length;
};
const empty = (r: PaperReading) => !r.questions.length;
const log = (action: string, result: string, detail: string) => console.log(` 🎮 [paper-check] [${action}] [${result}] ${detail}`);

type Field = { what: string; key: (r: PaperReading) => string; same?: (a: PaperReading, b: PaperReading) => boolean; empty?: (r: PaperReading) => boolean; label: (r: PaperReading) => string; patch: (r: PaperReading) => Partial<PaperReading> };
function fieldsFor(subject: string | null, kind: string): Field[] {
  const dates: Field = { what: "test date", key: r => r.dates.filter(d => isTestDate(d.what)).map(d => d.date.slice(5)).sort().join("|"),
    label: r => r.dates.filter(d => isTestDate(d.what)).map(d => `${d.what}: ${d.date}`).join("; ") || "No test date on it", patch: r => ({ dates: r.dates }) };
  if (kind === "test") return [{ what: "score", key: r => r.score ? `${r.score.points}/${r.score.max}` : "none", label: r => r.score ? `${r.score.points} of ${r.score.max}` : "No score on it", patch: r => ({ score: r.score, questions: r.questions }) }];
  if (subject === "spelling") return [{ what: "words", key: r => wordsOf(r).sort().join(","), label: r => `${wordsOf(r).length} words: ${wordsOf(r).join(", ")}`, patch: r => ({ questions: r.questions }), empty }, dates];
  if (subject === "math") return [{ what: "problems", key: r => sums(r).join("|"), same: sameSums, empty, label: r => `${r.questions.length} problems: ${r.questions.map(q => q.prompt).filter(Boolean).join("; ").slice(0, 600)}`, patch: r => ({ questions: r.questions }) }, dates];
  return [dates];
}
/** The fullest reading that another one matches, else null. */
function shared(readings: PaperReading[], key: (r: PaperReading) => string, same = (a: PaperReading, b: PaperReading) => key(a) === key(b)): PaperReading | null {
  const marks = (r: PaperReading) => r.questions.filter(q => q.teacherMark !== "unmarked").length;
  return readings.filter((r, i) => readings.some((other, j) => i !== j && same(r, other))).sort((a, b) => b.questions.length - a.questions.length || marks(b) - marks(a))[0] ?? null;
}

export function doubleCheckedReader(first: PaperReader, second: PaperReader, referee: PaperReader): PaperReader {
  return async input => {
    const readings: PaperReading[] = [], failures: string[] = [];
    const read = async (who: string, reader: PaperReader) => {
      try { readings.push(await reader(input)); }
      catch (error) { const reason = error instanceof Error ? error.message : String(error); failures.push(reason); log("read", "failed", `reader=${who} reason=${JSON.stringify(reason)}`); }
    };
    await Promise.all([read("first", first), read("second", second)]);
    // Whose it is: which child's name the reader saw, not how it spelled the rest of the line.
    const whose = (r: PaperReading) => { const seen = (r.nameOnPaper ?? "").toLowerCase().split(/[^a-z]+/); return input.childNames.filter(name => seen.includes(name.toLowerCase())).join("+") || (r.nameOnPaper?.trim() ? "someone else" : "none"); };
    const identity: Array<(r: PaperReading) => string> = [whose, r => r.paperKind ?? "unsure", r => r.paperSubject ?? "unsure", r => String(r.readable)];
    const fields = () => { const says = (v: string | undefined) => v && v !== "unsure" ? v : null;
      const agreed = <K extends "paperKind" | "paperSubject">(k: K) => says((readings.length > 1 ? shared(readings, r => r[k] ?? "unsure") : readings[0])?.[k]);
      return fieldsFor(input.paper.subject ?? agreed("paperSubject"), input.paper.open ? agreed("paperKind") ?? "other" : input.paper.kind); };
    if (readings.length < 2 || [...identity, ...fields().map(f => f.key)].some((key, i) => !shared(readings, key, i < identity.length ? undefined : fields()[i - identity.length]!.same)) || fields().some(f => f.empty && readings.some(f.empty))) await read("referee", referee);
    if (!readings.length) throw Object.assign(new Error(failures[0] ?? "no reading"), { retry: true });
    const result: PaperReading = { ...readings[0]!, modelId: readings[0]!.modelId, doubts: [] };
    const alone = readings.length === 1;
    if (!alone) {
      const named = shared(readings, whose), own = input.paper.child.toLowerCase();
      result.nameOnPaper = named?.nameOnPaper?.trim() || null;
      // No name leaves it to the file name, so it must really be no name: not readers who differ, and nobody who saw her sister's.
      if (!named || (!result.nameOnPaper && readings.some(r => whose(r).split("+").some(seen => seen.toLowerCase() !== own && input.childNames.includes(seen))))) result.nameUnclear = true;
      result.paperKind = shared(readings, r => r.paperKind ?? "unsure")?.paperKind ?? "unsure";
      result.paperSubject = shared(readings, r => r.paperSubject ?? "unsure")?.paperSubject ?? "unsure";
      const legible = shared(readings, r => String(r.readable)); if (legible) { result.readable = legible.readable; result.unreadableReason = legible.unreadableReason; }
    }
    // Nobody to compare with: one question about the whole reading.
    if (alone) result.doubts!.push({ what: "only", options: [{ label: fields().map(f => f.label(result)).join(". "), patch: {} }] });
    else for (const field of fields()) {
      // Finding nothing is an answer only when everybody found nothing.
      const voters = field.empty && !readings.every(field.empty) ? readings.filter(r => !field.empty!(r)) : readings;
      const agreed = shared(voters, field.key, field.same) ?? (field.same && voters.length === 1 ? voters[0]! : null);
      if (agreed) { Object.assign(result, field.patch(agreed)); continue; }
      const choices = voters.filter((r, i) => voters.findIndex(other => field.key(other) === field.key(r)) === i);
      // The words that differ come first: one letter is easy to miss in a list of twenty.
      const differs = (r: PaperReading) => field.what === "words" && choices.length > 1 ? wordsOf(r).filter(w => !choices.every(c => wordsOf(c).includes(w))) : [];
      result.doubts!.push({ what: field.what, options: choices.map(r => ({ label: `${differs(r).length ? `Has "${differs(r).join('", "')}". ` : ""}${field.label(r)}`, patch: field.patch(r) })) });
    }
    log("compare", result.doubts!.length ? "unsure" : "agreed", `readings=${readings.length} models=${readings.map(r => r.modelId).join(",")} doubts=${result.doubts!.map(d => d.what).join(",") || "none"}`);
    return result;
  };
}
