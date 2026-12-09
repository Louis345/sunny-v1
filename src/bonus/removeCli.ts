/**
 * npm run bonus:remove: reverts the one squash-merged "[bonus-node]" commit, then runs the build and tests and
 * reports whether the removal is clean. Run only after the owner approves a KILL. Children's records are untouched.
 */
import { execSync } from "child_process";

const run = (cmd: string) => execSync(cmd, { stdio: "inherit" });
const hash = execSync(`git log --grep="\\[bonus-node\\]" --format=%H -n 1`, { encoding: "utf8" }).trim();
if (!hash) {
  console.error(" 🎮 [bonus-remove] [not-found] no commit with [bonus-node] in its message");
  process.exit(1);
}
console.log(` 🎮 [bonus-remove] [reverting] ${hash}`);
try {
  run(`git revert --no-edit ${hash}`);
  run("npm run build");
  run("npm test");
  console.log(" 🎮 [bonus-remove] [clean] reverted, build and tests pass. Review and push the revert commit.");
} catch (error) {
  console.error(" 🎮 [bonus-remove] [not-clean] the revert, build or tests failed; nothing was pushed.", error instanceof Error ? error.message : error);
  process.exit(1);
}
