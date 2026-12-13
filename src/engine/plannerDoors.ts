import { z } from "zod";
import { decodeToolInput, HISTORY_VALUES, VALID_VALUES } from "./plannerTransport";
import type { PlannerTool, ToolOutcome } from "./plannerToolLoop";

/**
 * REL-01 (owner-approved 2026-12-10): the Planner works like a tutor's notebook through four tools at every stage:
 * `look`, `decide`, `build`, `finish`. Every instrument a stage has stays, as an action behind one of the four (fewer
 * doors, never fewer instruments). Allowed-value lists leave the schemas: the bounded ones go into the opening, the ones
 * that grow with her history stay one `look` away, and code still checks every answer against its instrument's own
 * schema. Every mistake comes back as { code, message, fix, retryable }.
 */
export type Door = "look" | "decide" | "build" | "finish";
export const DOORS: readonly Door[] = ["look", "decide", "build", "finish"];
/** A pick-list that grows with her history lists its values after this label: they stay behind `look allowed_values`. */
export { HISTORY_VALUES };

const DOOR_OF: Record<string, Door> = {
  decide: "decide", predict: "decide", set_daily_goal: "decide", set_test_plan: "decide", note_game: "decide", ask_parents: "decide", claim_how_she_learns: "decide",
  request_capability: "decide", record_words: "decide", record_items: "decide", choose_discovery: "decide",
};
/** Which door an instrument sits behind: reading is look, finishing is finish, the decision's parts are decide, the rest builds. */
export const doorOf = (name: string): Door => DOOR_OF[name] ?? (/^(read|query)_/.test(name) ? "look" : /^finish/.test(name) ? "finish" : "build");

export const DOOR_DESCRIPTIONS: Record<Door, string> = {
  look: `Does: Reads one part of her record a page at a time: per-item status, past attempts, your journal (past bets and results), past weeks, her shelf of games with her first-try results, the exact wording a past board showed her, her talk and interest facts, parent notes, and every list of valid ids. Lists come a page at a time (offset, limit up to 50).
Use when: the opening summary does not answer something you need for this board: why an item is shaky, what a past game made her produce, whether your last bet worked, what she said she likes.
Do not use: to reread what the opening already gives you; to page through a whole section just in case; more than once for the same page.
Returns: { section, total, offset, rows }, or { section, value } for a single fact. Every row carries its date and source.
Errors: transient: record_unavailable (retry once, then plan without it). validation: unknown_section (lists the valid sections; pick one, do not retry the same name), out_of_range (offset past the end; the total is given). permission: not_permitted (her record is read-only; stop that line).`,
  decide: `Does: Records your decision for this board: status, the reason in one or two sentences, your forecast (what score you expect and on what), the daily goal and your plan to the test, and optionally notes for her parents and your verdict on any game she played. Calling an action again replaces what it saved.
Use when: first, after reading what you need, before build; again if what you learn while building changes the plan.
Do not use: to write the board's stops (that is build); to leave notes unrelated to her learning.
Returns: { saved: true, missing: [...] } for the decision: the fields still needed before finish. Other actions return what they saved.
Errors: validation: invalid_field (names the field and the allowed values; fix and call again), forecast_missing (an academic board needs a forecast; add it and call again). transient: record_unavailable (a note could not be saved now; retry once).`,
  build: `Does: Changes the board's stops, one action per call: add a stop (a game from the menu with her items, a problem you write with its arithmetic, an explainer page, or a reward break), remove a stop (to change one, remove it and add the new one), or set the order and the choice. Code computes every answer key and checks every item against her assignment.
Use when: after decide, to place each stop the decision calls for.
Do not use: before decide; to rebuild a game she has not played (only games on her shelf can be rebuilt); to invent items outside her assignment, except problems written with add_problem and their arithmetic.
Returns: the stop's id and role, or what changed.
Errors: validation: decide_first (call decide, then this again), unknown_item / unknown_game (lists close matches; pick from them, do not retry the same id), invalid_input (names the field; fix and call again). business: not_allowed (says why, for example a Quest must be a generated game; choose differently, never resend as is).`,
  finish: `Does: Shows the board exactly as she will see it, once, next to your change list. Call it again to accept.
Use when: every stop the decision needs is placed.
Do not use: to check progress mid-build (each build reply already says what changed).
Returns: first call: the preview and any problems. Second call: { accepted: true }.
Errors: validation: incomplete (lists exactly what is missing; fix with decide or build, then call finish again).`,
};

/** The ticket's four kinds of mistake: what Sunny could not do now, wrong input, a rule that forbids it, and what the
 * Planner may not touch. */
export type ErrorCategory = "transient" | "validation" | "business" | "permission";
export type ToolError = { category: ErrorCategory; code: string; message: string; fix: string; retryable: boolean; matches?: string[] };
/** Every code a tool answers with: its category, whether the same call can be fixed and sent again, and its next step. */
export const TOOL_ERRORS: Record<string, { category: ErrorCategory; retryable: boolean; fix: string }> = {
  record_unavailable: { category: "transient", retryable: true, fix: "Call look once more; if it fails again, plan without it and go on to decide or build." },
  unknown_section: { category: "validation", retryable: true, fix: "Pick one of the valid sections in the message and call look again with that section." },
  out_of_range: { category: "validation", retryable: true, fix: "Call look again with an offset below the total, or go on to decide or build with what you have." },
  invalid_field: { category: "validation", retryable: true, fix: "Fix the named field with an allowed value and call decide again." },
  invalid_input: { category: "validation", retryable: true, fix: "Fix the named field and call {door} again." },
  forecast_missing: { category: "validation", retryable: true, fix: "Add school_test_forecast to your decision and call decide again." },
  decide_first: { category: "validation", retryable: true, fix: "Call decide with your decision, then call build again." },
  unknown_item: { category: "validation", retryable: true, fix: "Pick one of the close matches or an id from the opening's allowed values, then call build again." },
  unknown_game: { category: "validation", retryable: true, fix: "Pick a game from the menu, or a game id from look allowed_values, then call build again." },
  incomplete: { category: "validation", retryable: true, fix: "Fix what the message lists with decide or build, then call finish again." },
  not_allowed: { category: "business", retryable: false, fix: "Choose differently as the message says, then call build again; never send it again as is." },
  not_permitted: { category: "permission", retryable: false, fix: "Stop that line; if it matters, tell her parents with decide (ask_parents)." },
};
export function toolError(code: string, message: string, door: Door | "tool" = "tool", matches: string[] = []): ToolError {
  const known = TOOL_ERRORS[code] ?? TOOL_ERRORS.invalid_input;
  return { category: known.category, code: TOOL_ERRORS[code] ? code : "invalid_input", message, fix: known.fix.replace("{door}", door === "tool" ? "look, decide, build or finish" : door),
    retryable: known.retryable, ...(matches.length ? { matches } : {}) };
}

const GAME_FIELDS = /(^|\.)(built_in|build_from|library_game|game|activity|instrument)(\[\])?$/;
/** A plain-words mistake from an instrument, as a code. Instruments may name their code; the rest are read here, once. */
function codeOf(door: Door, message: string, field?: string): string {
  if (/\bdecide first\b|make your decision first/.test(message)) return door === "finish" ? "incomplete" : "decide_first";
  if (door === "finish") return "incomplete";
  if (door === "look") return /not readable now|could not be (saved|read) now|temporar/i.test(message) ? "record_unavailable" : field === "section" ? "unknown_section" : "invalid_input";
  if (door === "decide") return "invalid_field";
  if (/is not one of|^no (game|built-in) |is not an offered|is not a game Sunny built/.test(message)) {
    return (field && GAME_FIELDS.test(field)) || /^no (game|built-in) |is not an offered|is not a game Sunny built|the games/.test(message) ? "unknown_game" : "unknown_item";
  }
  // An id it was never given is unknown; any other plain mistake is a fix-and-resend. Rules say not_allowed themselves.
  return /^no (step|activity|step_id|activity_id) /.test(message) ? "unknown_item" : "invalid_input";
}
/** Up to five valid values closest to what was sent, so the fix is a pick, not a guess. */
function closeMatches(sent: string, values: readonly string[]): string[] {
  const distance = (a: string, b: string) => {
    const row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i += 1) {
      let previous = row[0]; row[0] = i;
      for (let j = 1; j <= b.length; j += 1) { const kept = row[j]; row[j] = Math.min(row[j] + 1, row[j - 1] + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1)); previous = kept; }
    }
    return row[b.length];
  };
  return sent ? [...new Set(values)].map(value => ({ value, d: distance(sent, value) })).sort((a, b) => a.d - b.d).slice(0, 5).map(row => row.value) : [];
}

/** A pick from a list that changes per question (her words, games, problems, record sections, the menu). The field is
 * text, so the strict grammar never carries the list (2026-11-10: 8 boards of games and words outgrew what the
 * provider compiles); code accepts exactly these values and answers anything else so the Planner can fix it. A history
 * list (it grows with every board) stays behind look; any other list opens the conversation. Small fixed vocabularies
 * (status, verdict, view) stay enums. */
export function listed(values: readonly string[], what: string, description: string, opts: { history?: boolean; fallback?: string } = {}) {
  const valid = values.length ? [...values] : [opts.fallback ?? "none"], accepted = new Set(valid);
  const shown = valid.length <= 40 ? valid.join(", ") : `${valid.slice(0, 40).join(", ")} and ${valid.length - 40} more (look allowed_values)`;
  return z.string().refine(value => accepted.has(value), { error: issue => `${String(issue.input)} is not one of ${what}; valid: ${shown}` })
    .describe(`${description} ${opts.history ? HISTORY_VALUES : VALID_VALUES} ${JSON.stringify(valid)}`);
}

type Json = Record<string, unknown>;
export type AllowedList = { fields: string[]; values: string[]; history: boolean };
/** Takes every allowed-value list (`listed`) out of one instrument's schema. The list is kept by field; the description
 * says where to find it. */
function withoutLists(schema: unknown, prefix: string, found: Array<{ field: string; values: string[]; history: boolean }>, field = ""): unknown {
  if (Array.isArray(schema)) return schema.map(item => withoutLists(item, prefix, found, field));
  if (!schema || typeof schema !== "object") return schema;
  const node = { ...(schema as Json) };
  const where = `${prefix}${field ? `.${field}` : ""}`;
  if (typeof node.description === "string") for (const [label, history] of [[VALID_VALUES, false], [HISTORY_VALUES, true]] as const) {
    const at = (node.description as string).lastIndexOf(label);
    if (at < 0) continue;
    found.push({ field: where, values: JSON.parse((node.description as string).slice(at + label.length)) as string[], history });
    node.description = `${(node.description as string).slice(0, at).trim()} ${history ? `(Ids: look allowed_values ${where}.)` : "(Allowed values: the opening.)"}`.trim();
  }
  for (const [key, value] of Object.entries(node)) {
    if (key === "properties") node.properties = Object.fromEntries(Object.entries(value as Json).map(([name, sub]) => [name, withoutLists(sub, prefix, found, field ? `${field}.${name}` : name)]));
    else if (key === "items") node.items = withoutLists(value, prefix, found, `${field}[]`);
    else if (key === "anyOf" || key === "oneOf" || key === "$defs") node[key] = withoutLists(value, prefix, found, field);
  }
  return node;
}

export type PlannerDoors<S> = { tools: PlannerTool<S>[]; lists: AllowedList[]; run: (state: S, name: string, input: unknown) => ToolOutcome;
  /** Whether a name is one of the instruments (a saved turn from before REL-01 may call one directly). */
  has: (name: string) => boolean;
  /** The one action behind a one-action door. */
  actionOf: (door: string) => string };
const DOOR_FIELDS = { action: "The action: one of the names listed in this tool's description.", input: "The action's fields, as that action describes them." };

/** The four doors over a stage's instruments. A door with one instrument takes that instrument's fields directly. */
export function plannerDoors<S>(instruments: ReadonlyArray<PlannerTool<S>>): PlannerDoors<S> {
  const found: Array<{ field: string; values: string[]; history: boolean }> = [];
  const rows = instruments.map(tool => {
    const json = z.toJSONSchema(tool.schema, { io: "input" }) as Json;
    const door = doorOf(tool.name);
    return { tool, door, json, sent: withoutLists(json, `${door}.${tool.name}`, found) as Json };
  });
  // One list per distinct set of values, with every field that uses it.
  const lists: AllowedList[] = [];
  for (const row of found) {
    const same = lists.find(list => list.history === row.history && list.values.join("\u0000") === row.values.join("\u0000"));
    if (same) same.fields.push(row.field); else lists.push({ fields: [row.field], values: row.values, history: row.history });
  }
  const byName = new Map(rows.map(row => [row.tool.name, row]));
  // Every list is one look away, history lists only there.
  if (lists.length && !byName.has("allowed_values")) {
    const tool: PlannerTool<S> = { name: "allowed_values", description: "allowed_values: every valid id for a field, a page at a time. field: a field named in a description (for example build.add_step.words[]), or empty for the fields' names and totals. Returns { section, field, total, offset, rows }.",
      schema: z.object({ field: z.string().describe("A field named in a description, or empty."), offset: z.number().int().min(0).describe("First row; 0 for the start."), limit: z.number().int().min(1).max(50).describe("How many rows, at most 50.") }).strict(),
      run: (_state, input: { field: string; offset: number; limit: number }) => {
        if (!input.field.trim()) return { ok: true, result: { section: "allowed_values", total: lists.length, offset: 0, rows: lists.map(list => ({ fields: list.fields, total: list.values.length })) } };
        const list = lists.find(row => row.fields.includes(input.field.trim()));
        if (!list) return { ok: false, error: toolError("unknown_section", `${input.field} is not a listed field; valid: ${lists.flatMap(row => row.fields).join(", ")}`, "look") };
        if (input.offset >= list.values.length && list.values.length) return { ok: false, error: toolError("out_of_range", `offset ${input.offset} is past the end: ${list.values.length} values`, "look") };
        return { ok: true, result: { section: "allowed_values", field: input.field.trim(), total: list.values.length, offset: input.offset, rows: list.values.slice(input.offset, input.offset + input.limit) } };
      } };
    const json = z.toJSONSchema(tool.schema, { io: "input" }) as Json;
    rows.push({ tool, door: "look", json, sent: json });
    byName.set(tool.name, rows.at(-1)!);
  }
  const valuesOf = (name: string) => lists.filter(list => list.fields.some(field => field.split(".")[1] === name)).flatMap(list => list.values);
  /** One instrument, run by code: decoded and checked against its own full schema, answered as a structured error. */
  const run = (state: S, name: string, input: unknown): ToolOutcome => {
    const row = byName.get(name);
    if (!row) return { ok: false, error: toolError("invalid_input", `unknown tool ${name}; call look, decide, build or finish`) };
    const parsed = row.tool.schema.safeParse(decodeToolInput(input ?? {}, row.json));
    if (!parsed.success) {
      const issue = parsed.error.issues[0], field = issue.path.map(part => typeof part === "number" ? "[]" : `.${String(part)}`).join("").replace(/^\./, "").replace(/\.\[\]/g, "[]");
      const message = `invalid input: ${parsed.error.issues.map(row => `${row.path.join(".") || "input"} ${row.message}`).join("; ")}`;
      const sent = (issue as { input?: unknown }).input ?? issue.message.match(/^(\S+) is not one of/)?.[1];
      const code = codeOf(row.door, issue.message, field);
      return { ok: false, error: toolError(code === "not_allowed" ? "invalid_input" : code, message, row.door, code.startsWith("unknown_") && typeof sent === "string" ? closeMatches(sent, valuesOf(name)) : []) };
    }
    // A read that throws is Sunny's trouble, not the Planner's: it can retry once or plan without it (REL-01).
    let outcome: ToolOutcome;
    try { outcome = row.tool.run(state, parsed.data); }
    catch (error) {
      if (row.door !== "look") throw error;
      console.error(` 🎮 [planner-tools] [look] [read-failed] action=${name} reason=${error instanceof Error ? error.message : String(error)}`);
      return { ok: false, error: toolError("record_unavailable", `${name} could not be read now`, "look") };
    }
    if (outcome.ok || typeof outcome.error !== "string") return outcome;
    const code = outcome.code ?? codeOf(row.door, outcome.error);
    const sent = outcome.error.match(/^(\S+) is not one of/)?.[1];
    return { ok: false, error: toolError(code, outcome.error, row.door, sent ? closeMatches(sent, valuesOf(name)) : []) };
  };
  const tools = DOORS.flatMap((door): PlannerTool<S>[] => {
    // An unlocked instrument (the lesson page: its content is too large for the strict grammar, live check 2026-10-24) is
    // its own tool, so the doors stay strict; with the four doors that is at most five tools.
    const members = rows.filter(row => row.door === door && row.tool.strict !== false);
    const own = rows.filter(row => row.door === door && row.tool.strict === false).map((row): PlannerTool<S> => ({ name: row.tool.name, strict: false, schema: z.any(), inputSchema: row.sent,
      description: `${DOOR_DESCRIPTIONS[door]}\nAction: ${row.tool.name}: ${row.tool.description}`, run: (state, input) => run(state, row.tool.name, input) }));
    if (!members.length) return own;
    const actions = members.map(row => `- ${row.tool.name}: ${row.tool.description}`).join("\n");
    if (members.length === 1) return [{ name: door, description: `${DOOR_DESCRIPTIONS[door]}\nAction: ${actions.slice(2)}`, strict: true, schema: z.any(), inputSchema: members[0].sent,
      run: (state, input) => run(state, members[0].tool.name, input) }, ...own];
    const names = members.map(row => row.tool.name);
    return [{ name: door, description: `${DOOR_DESCRIPTIONS[door]}\nActions (put the action's name in action and its fields in input):\n${actions}`, strict: true, schema: z.any(),
      inputSchema: { type: "object", additionalProperties: false, required: ["action", "input"],
        properties: { action: { type: "string", enum: names, description: DOOR_FIELDS.action }, input: { anyOf: members.map(row => row.sent), description: DOOR_FIELDS.input } } },
      run: (state, raw: { action?: unknown; input?: unknown }) => {
        // A saved turn from before REL-01 called the instrument that shares this door's name (decide) with its own fields.
        if (raw && typeof raw === "object" && !("action" in raw) && names.includes(door)) return run(state, door, raw);
        const action = typeof raw?.action === "string" ? raw.action : "";
        if (!names.includes(action)) return { ok: false, error: toolError(door === "look" ? "unknown_section" : "invalid_input", `${action || "(no action)"} is not one of ${door}'s actions; valid: ${names.join(", ")}`, door) };
        return run(state, action, raw.input);
      } }, ...own];
  });
  return { tools, lists, run, has: name => byName.has(name), actionOf: door => rows.find(row => row.door === door)?.tool.name ?? door };
}

/** The bounded lists, for the opening: one line per list with the fields that use it. History lists stay behind look. */
export function allowedValuesBlock(lists: readonly AllowedList[]): string {
  const bounded = lists.filter(list => !list.history);
  const history = lists.filter(list => list.history);
  if (!lists.length) return "";
  return ["Allowed values (code checks every answer against these; a wrong one comes back with close matches):",
    ...bounded.map(list => `- ${list.fields.join(", ")}: ${JSON.stringify(list.values)}`),
    ...(history.length ? [`- Ids from her history (look allowed_values with the field): ${history.flatMap(list => list.fields).join(", ")}`] : [])].join("\n");
}
