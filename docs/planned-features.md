# Planned features (not dead code)

Code that serves anything on this list is **wanted**, even if nothing runs it today. A reviewer or cleanup must
never delete it as "unused". If code looks unused and is not on this list, ask the owner "dead or planned?" before
deleting it. The owner adds and removes rows; an agent may add a row only with the owner's words and date.

| Feature | What it is | Code to keep (examples, not exhaustive) |
| --- | --- | --- |
| Spark Orb | Orb-catching learning shell and reward scenes | `web/src/components/SparkOrbLearningShell.tsx`, `sparkOrbScenes.ts`, `BirthdayOrbGift.tsx`, `docs/spark-orb-learning-contract.md` |
| Monsters and creatures | Catchable creatures, encounters, the den | `LiveCreatureEncounter.tsx`, `capturedMonsterReward.ts`, creature den and creature server code |
| Quest and Boss | Mastery proofs on a board: Quest first, Boss second; new experiments each time, then keep / fix / improve / retire | Quest/Boss encounter code, 3D boss arena, unlock ceremonies |
| Shared game library | Kept games, child-agnostic, offered to practice stops only, with their proven track record | library game catalog, `library_game` tool field, shelf and verdict code |
| Hidden containers and loot | Ideas revealed from nodes and chests with loot tables | node chests, loot tables, surprise room |
| Reward goals | See an item greyed, unlock by a milestone of own work, then buy it; teasers | wardrobe economy, store, coins |
| Review door | Spaced-repetition review across old lists, with bonus rewards | review and spaced-repetition scheduling code |
| Practice mode | Sunny writes its own practice for gaps the chart finds, with delayed checks | practice assignment code |
| Progress view | A child sees her own per-word or per-skill progress, honest evidence only | progress view code |
| Story pet and room listening | A story character becomes a catchable pet; room talk becomes saved facts | room-talk and fact extraction code |
| Companion relationship | Companions remember the last talk, miss the child, carry dated interest facts | living profile, companion memory, heart loop |
| Game library rotation | 3D games rotated like seasons; reuse, remix or new is the Planner's call | 3D game library code |
| Studio agent | Designer agent for accessories, pets and fun content; economy-gated | creation studio concept and code |
| Inventor loop | Spawn a fresh inventor when learning stalls; independent re-check judges | experiment ledger, inventor code |
| Seasonal content | Holiday themes and seasonal wardrobe editions | holiday theme and seasonal wardrobe code |
| Parked for later (owner's say needed) | Companion dance teacher; real-world rewards | none yet |

Last updated 2026-12-03 from the owner's planning notes.
