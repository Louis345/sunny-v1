#!/usr/bin/env node
/**
 * Stops an edit to one existing character's page until the AI has said who else has the problem and why the shared page
 * is not the place (owner, 2026-12-28). The rules are in .claude/rules/personas.md. Exit 2 stops the edit and shows the
 * text to the AI. It covers Claude's file tools and plain terminal writes; personaInheritance.test.ts covers the rest.
 */
import fs from "node:fs";
import path from "node:path";

const PAGE = /src\/(?:prompts\/companions\/([^/\s"']+)\/personality|companions\/([^/\s"']+))\.md/g;
const WRITES = /(?:^|[^0-9&=-])>>?|\bsed\s+(?:-\S+\s+)*-i|\bperl\s+-\S*i|\b(?:tee|cp|mv|rm|truncate|patch)\b|\bgit\s+(?:checkout|restore|apply)\b|write(?:_text|File|Text)?\w*\(|open\([^)]*["'][wa]/;
const NOTE = ".persona-why.md";

const pagesIn = (text) => [...text.matchAll(PAGE)].map((m) => ({ id: m[1] ?? m[2], file: m[0] }));

function explained(root, session, id) {
  const file = path.join(root, NOTE);
  if (!fs.existsSync(file)) return false;
  const note = fs.readFileSync(file, "utf8");
  const answer = (label) => note.match(new RegExp(`^${label}:[ \\t]*(.*)$`, "im"))?.[1]?.trim() ?? "";
  const long = (label) => answer(label).split(/\s+/).filter(Boolean).length >= 6;
  return answer("session") === session && answer("companion").toLowerCase() === id.toLowerCase() && long("who else has this") && long("why not the shared page");
}

try {
  const { tool_name: tool, tool_input: input = {}, session_id: session = "", cwd } = JSON.parse(fs.readFileSync(0, "utf8"));
  const root = process.env.CLAUDE_PROJECT_DIR || cwd || process.cwd();
  let pages = [];
  if (tool === "Bash") {
    const command = String(input.command ?? "").replace(/\d?>\s*(?:&\d|\/dev\/null)/g, "");
    if (WRITES.test(command)) pages = pagesIn(command);
  } else {
    pages = pagesIn(String(input.file_path ?? "")).filter(() => fs.existsSync(path.resolve(root, input.file_path)));
  }
  const stopped = pages.find((page) => !explained(root, session, page.id));
  if (stopped) {
    console.error(` 🎮 [persona-lock] [stopped] [${stopped.id}]
This is one character's page. How a companion behaves belongs on the page they all inherit: src/souls/companion-base.md.
A complaint about one companion is usually true of all of them. Read every character's page first.
If the change really is only about who ${stopped.id} is (her life, her humour, her voice), write ${NOTE} in the project root, then try again:
session: ${session}
companion: ${stopped.id}
who else has this: <what you found when you read the other companions' pages>
why not the shared page: <why this would be wrong for the other companions>`);
    process.exit(2);
  }
} catch (error) {
  console.error(" 🎮 [persona-lock] [failed] [edit allowed]", error); // a broken lock never blocks work; the test on every companion still runs
}
