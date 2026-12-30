/** Her tools for abilitiesReplay.ts, over MCP: the product's names, descriptions and shapes, and no effect. Argument: the tools as a JSON file. */
import fs from "node:fs";
import readline from "node:readline";
const { tools, types } = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const answer = ({ name, arguments: given }) => (name === "lookUp" ? "Her pets: Biscuit, a small green dragon." : name === "note" ? { saved: true }
  : name === "companionAct" && !types.includes(given?.type) ? { ok: false, error: "invalid_or_unknown_companion_command" } : { ok: true, ...(given?.type && { type: given.type }) });
readline.createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, method, params } = JSON.parse(line);
  if (id === undefined) return;
  const result = method === "initialize" ? { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "sunny", version: "1" } }
    : method === "tools/list" ? { tools } : method === "tools/call" ? { content: [{ type: "text", text: JSON.stringify(answer(params)) }] } : {};
  process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id, result })}\n`);
});
