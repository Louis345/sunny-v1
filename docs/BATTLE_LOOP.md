# The battle arena improves by itself (owner, 2027-01-01)

**First principle.** She is the judge. A battle works when she wants it, stays to the end, has a real choice to make, talks, and does not get the same show again.

**What pushes it.** A finished or abandoned battle that has not been looked at yet. No new battle, no change.

**The scorecard.** `npx tsx src/scripts/faceOffReport.ts --score --child <id>` counts four things from her record, 0 to 100 each, and averages them (`src/server/faceOffScore.ts`):

| | Counted as |
|---|---|
| Finished | 100 when she saw it to the crown; a battle she left scores 0 in all |
| Close | the loser's stars, out of four |
| Talked | her questions and what she told them, out of five |
| Fresh | lines with no four-word phrase already said in a battle |

Two more need a reader, so the AI reads them and they are reported, never counted in the rule: how often a child brings up the battle by herself, and how many of her questions split the two companions. Not measured: whether "Teach me" taught anything.

**Who decides.** The AI makes a stage; code decides whether it stays. After two battles on a stage it is kept, or retired when it is more than ten points behind the others (`stageVerdicts`). The last stage is never retired. Two battles are little evidence: the rule is a guard against a bad stage, not proof of a good one.

**What the AI may change alone.** One new file in `web/src/components/arena/skins/`, or `"retired": true` in one. A stage is colours and things standing around the companions: data, no code. `stageProblems` refuses one that hides the companions. At most one stage waits for its first battle at a time. Each child gets the stage she has seen least, never the last one again.

**What it may not.** Code, prompts, rounds, stars, the door, rewards, records, or `main`. It reports an idea for those instead.

**Review:** 2027-02-01. It worked if a new stage reached a child with nobody asking, no stage broke a battle, and the average score of battles on new stages is not below the first stage's.
