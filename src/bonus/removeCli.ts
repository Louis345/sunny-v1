/**
 * npm run bonus:remove: reverts every "[bonus-node]" commit (newest first, as one revert commit), then runs the
 * build and tests and reports whether the removal is clean. On main the PR is squash-merged, so that is one commit.
 * Run only after the owner approves a KILL. Children's records are untouched.
 */
import { execSync } from "child_process";

const run = (cmd: string) => execSync(cmd, { stdio: "inherit" });
const hashes = execSync(`git log --grep="\\[bonus-node\\]" --format=%H`, { encoding: "utf8" }).trim().split("\n").filter(Boolean);
if (!hashes.length) {
  console.error(" 🎮 [bonus-remove] [not-found] no commit with [bonus-node] in its message");
  process.exit(1);
}
console.log(` 🎮 [bonus-remove] [reverting] ${hashes.length} commit(s): ${hashes.map((h) => h.slice(0, 8)).join(" ")}`);
try {
  run(`git revert --no-commit ${hashes.join(" ")}`);
  run(`git commit -m "Remove the bonus experiment (keep-or-kill verdict: KILL)" -m "Reverts ${hashes.join(", ")}. Children's bonus records are kept."`);
  run("npm run build");
  run("npm test");
  console.log(" 🎮 [bonus-remove] [clean] reverted, build and tests pass. Review and push the revert commit.");
} catch (error) {
  console.error(" 🎮 [bonus-remove] [not-clean] the revert, build or tests failed; nothing was pushed.", error instanceof Error ? error.message : error);
  process.exit(1);
}
