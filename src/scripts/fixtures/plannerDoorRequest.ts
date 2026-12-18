import fs from "node:fs";
import path from "node:path";
import { offeredValues } from "../../engine/plannerTransport";

/** The opening text of one Planner request. */
export const openingOf = (request: any): string => { const first = request.messages[0].content; return typeof first === "string" ? first : first.filter((block: any) => block.type === "text").map((block: any) => block.text).join("\n"); };
/** Everything a next-board Planner can see for one request (REL-01): its one-page opening, and every record section
 * one look away, read from the frozen question that request asked. */
export function plannerCanSee(request: any, rootDir: string): string {
  const opening = openingOf(request);
  const frozen = (fs.readdirSync(rootDir, { recursive: true }) as string[]).map(String).filter(name => name.endsWith("tools.question.json"))
    .map(name => JSON.parse(fs.readFileSync(path.join(rootDir, name), "utf8")) as { prompt: string; facts?: { record?: Record<string, unknown> } })
    .find(question => opening.startsWith(question.prompt));
  const sections = Object.values(frozen?.facts?.record ?? {}).map(value => typeof value === "string" ? value : JSON.stringify(value));
  return [opening, ...sections].join("\n");
}

/**
 * How a recorded Planner reads one request through the four tools (REL-01), using only what the request offers: the
 * actions behind each door, their fields, the allowed values the opening lists, and the history ids a `look
 * allowed_values` answer earlier in the same conversation returned. A recorded Planner asks for those ids the way the
 * model does: one look on its first turn.
 */
export type DoorRequest = {
  /** Every action the request offers (instrument names), and plain tools for a request without doors. */
  names: string[];
  /** An action's whole input schema, and its fields with their descriptions. */
  schema: (name: string) => any;
  properties: (name: string) => Record<string, any> | undefined;
  /** The values a field offers: the opening's allowed values, a looked-up history list, or the field's own enum. */
  offered: (name: string, field: string) => string[];
  /** The call that runs an action through its door. */
  call: (name: string, input: unknown) => { name: string; input: unknown };
  /** The look calls for history lists not read yet in this conversation, or none. */
  lookFirst: () => Array<{ name: string; input: unknown }>;
  /** Assistant turns so far, not counting the turn that looked up history lists. */
  turn: number;
  /** The results of the last turn's calls that succeeded, parsed. */
  results: any[];
};

const text = (block: any) => typeof block?.content === "string" ? block.content : Array.isArray(block?.content) ? block.content.map((row: any) => row.text ?? "").join("") : "";
export function readDoorRequest(request: any): DoorRequest {
  const instruments = new Map<string, { door: string; multi: boolean; schema: any }>();
  for (const tool of request.tools ?? []) {
    const props = tool.input_schema?.properties ?? {};
    if (Array.isArray(props.action?.enum) && Array.isArray(props.input?.anyOf)) props.action.enum.forEach((name: string, index: number) => instruments.set(name, { door: tool.name, multi: true, schema: props.input.anyOf[index] }));
    else instruments.set(/\nAction: ([a-z_]+):/.exec(tool.description ?? "")?.[1] ?? tool.name, { door: tool.name, multi: false, schema: tool.input_schema });
  }
  const first = request.messages?.[0]?.content;
  const opening = typeof first === "string" ? first : Array.isArray(first) ? first.map((block: any) => block.text ?? "").join("\n") : "";
  const allowed = new Map<string, string[]>();
  for (const line of opening.split("\n")) {
    const match = /^- ([^:]+(?:, [^:]+)*): (\[.*\])$/.exec(line);
    if (match) for (const field of match[1].split(", ")) allowed.set(field, JSON.parse(match[2]));
  }
  const historyFields = (/^- Ids from her history \(look allowed_values with the field\): (.+)$/m.exec(opening)?.[1] ?? "").split(", ").filter(Boolean);
  // The turn that looked up history lists, and what it returned.
  const messages: any[] = request.messages ?? [];
  const lookAt = messages.findIndex(row => row.role === "assistant" && Array.isArray(row.content) && row.content.some((block: any) => block.type === "tool_use" && block.input?.action === "allowed_values"));
  if (lookAt >= 0) for (const block of messages[lookAt + 1]?.content ?? []) {
    if (block.is_error) continue;
    const answer = JSON.parse(text(block));
    if (answer?.field) allowed.set(answer.field, answer.rows);
  }
  const fieldOf = (name: string, field: string) => {
    const door = instruments.get(name)?.door;
    return [`${door}.${name}.${field}`, `${door}.${name}.${field}[]`];
  };
  const assistantTurns = messages.filter(row => row.role === "assistant").length;
  const last = messages.at(-1);
  return {
    names: [...instruments.keys()],
    schema: name => instruments.get(name)?.schema,
    properties: name => instruments.get(name)?.schema?.properties,
    offered: (name, field) => {
      for (const key of fieldOf(name, field)) if (allowed.has(key)) return allowed.get(key)!;
      const schema = instruments.get(name)?.schema?.properties?.[field];
      return offeredValues(schema) ?? offeredValues(schema?.items) ?? [];
    },
    call: (name, input) => { const row = instruments.get(name); return !row ? { name, input } : row.multi ? { name: row.door, input: { action: name, input } } : { name: row.door, input }; },
    lookFirst: () => lookAt >= 0 || !historyFields.length ? [] : historyFields.map(field => ({ name: "look", input: { action: "allowed_values", input: { field, offset: 0, limit: 50 } } })),
    turn: assistantTurns - (lookAt >= 0 ? 1 : 0),
    results: assistantTurns === 0 || last?.role !== "user" || !Array.isArray(last.content) ? [] : last.content.filter((block: any) => block.type === "tool_result" && !block.is_error).map((block: any) => JSON.parse(text(block))),
  };
}
