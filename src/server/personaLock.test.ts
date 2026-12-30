import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";

// Human-caught 2026-12-28: a companion talked too much, the fix went into one character's page, and the next companions
// the children chose had the same fault. The written rule existed and was missed, so an edit to one character's page now
// stops until the AI has said who else has the problem and why the shared page is not the place.
const root = process.cwd();
const lock = path.join(root, ".claude/hooks/persona-lock.mjs");
let project = "";
const page = (id: string) => path.join(project, "src/prompts/companions", id, "personality.md");
const run = (tool_name: string, tool_input: Record<string, unknown>, session_id = "s1") => {
  const out = spawnSync("node", [lock], { input: JSON.stringify({ session_id, cwd: project, tool_name, tool_input }), encoding: "utf8", env: { ...process.env, CLAUDE_PROJECT_DIR: project } });
  return { stopped: out.status === 2, message: out.stderr };
};
const why = (text: string) => fs.writeFileSync(path.join(project, ".persona-why.md"), text);

beforeAll(() => {
  project = fs.mkdtempSync(path.join(os.tmpdir(), "persona-lock-"));
  for (const id of ["elli", "melty"]) { fs.mkdirSync(path.dirname(page(id)), { recursive: true }); fs.writeFileSync(page(id), `# ${id}`); }
  fs.mkdirSync(path.join(project, "src/companions"), { recursive: true });
  fs.writeFileSync(path.join(project, "src/companions/elli.md"), "# Elli");
});
afterAll(() => fs.rmSync(project, { recursive: true, force: true }));

it("stops an edit to one character's page and points to the shared page", () => {
  for (const file of [page("elli"), path.join(project, "src/companions/elli.md")]) {
    const { stopped, message } = run("Edit", { file_path: file });
    expect(stopped).toBe(true);
    expect(message).toContain("src/souls/companion-base.md");
    expect(message).toContain(".persona-why.md");
  }
});

it("stops the same change made from the terminal, for one page or for all of them", () => {
  for (const command of ["sed -i '' 's/a/b/' src/prompts/companions/elli/personality.md", "for f in src/prompts/companions/*/personality.md; do echo short >> $f; done", "cat > src/companions/elli.md <<'X'\nhi\nX"]) {
    expect(run("Bash", { command }).stopped, command).toBe(true);
  }
});

it("leaves reading, the shared page, other files and a brand new character alone", () => {
  for (const command of ["cat src/prompts/companions/elli/personality.md 2>/dev/null", "grep -n waits src/prompts/companions/*/personality.md 2>&1 | head", "git diff src/companions/elli.md"]) {
    expect(run("Bash", { command }).stopped, command).toBe(false);
  }
  expect(run("Edit", { file_path: path.join(project, "src/souls/companion-base.md") }).stopped).toBe(false);
  expect(run("Edit", { file_path: path.join(project, "src/server/routes.ts") }).stopped).toBe(false);
  expect(run("Write", { file_path: page("newcomer") }).stopped).toBe(false);
});

it("opens for the companion the AI explained, in this session only", () => {
  why("session: s1\ncompanion: elli\nwho else has this: checked all ten pages, only Elli has a cat, nobody else mentions it\nwhy not the shared page: the cat's name is part of who Elli is and would be wrong for the others\n");
  expect(run("Edit", { file_path: page("elli") }).stopped).toBe(false);
  expect(run("Edit", { file_path: page("melty") }).stopped).toBe(true);
  expect(run("Edit", { file_path: page("elli") }, "s2").stopped).toBe(true);
  why("session: s1\ncompanion: elli\nwho else has this:\nwhy not the shared page:\n");
  expect(run("Edit", { file_path: page("elli") }).stopped).toBe(true);
});

it("is switched on for the project, and the rules load only for persona files", () => {
  const settings = JSON.parse(fs.readFileSync(path.join(root, ".claude/settings.json"), "utf8"));
  const hooks = settings.hooks.PreToolUse as Array<{ matcher: string; hooks: Array<{ command: string }> }>;
  expect(hooks.some((h) => /Edit/.test(h.matcher) && /Write/.test(h.matcher) && /Bash/.test(h.matcher) && h.hooks.some((x) => x.command.includes("persona-lock.mjs")))).toBe(true);
  const rules = fs.readFileSync(path.join(root, ".claude/rules/personas.md"), "utf8");
  for (const glob of ["src/souls/**", "src/companions/**", "src/prompts/companions/**"]) expect(rules).toContain(`- "${glob}"`);
});
