# The Japanese track (owner, 2027-01-01: "let's get all that stuff built ... in the morning, we'll test it out")

Japanese is one more subject on the shared tutor door, spacing engine, stars and records. Off for every child until her id is in `SUNNY_JAPANESE`.

| # | Part | This track |
|---|---|---|
| 1 | Setting | `SUNNY_JAPANESE=child`, off by default |
| 2 | Tutor door | `japanese` joins `DOOR_SUBJECTS`; quiet, no games |
| 3 | Level check | Its own questions: 11 letters, then 12 words. Each part stops by itself after a few misses |
| 4 | Big door | Opens the dango mystery once the level check is done. No map: there is only one stop, and no placeholder is shown |
| 5 | Spaced repetition | Every letter and word, also one right the first time, on the one engine |
| 6 | Proof it lasted | Three days after the mystery: its words, beside words just like them that no game used |
| 7 | Teach again | **Not built.** After a miss she sees it, hears it and does it again. No tutor writes Japanese lessons yet |
| 8 | Prize | She picks one of two games at the door |
| 9 | Record | Every answer, as on the other doors |
| 10 | Prediction | **Not built.** |
| 11 | Companion | Told which door it is; silent in checks as on every tutor door |
| 12 | Voice | ElevenLabs recordings in the repo, checked by machine; a fluent person still has to hear them |
| 13 | Way out | The shared way back on every screen |

## One item and its answer
An item is one letter or one word. She hears it and builds it from letter tiles, one tile for a letter. More tiles than she needs, chosen to look alike, so tapping at random rarely builds a word; a single letter is still right 1 time in 6, so one right answer never proves it. Code marks it. Nothing is asked by voice: a child's speech cannot be marked reliably.

## Does the game teach, or is it only fun?
Six words are in the mystery. Six partners of the same length are not. All twelve are in the level check and are kept out of practice until the recall test, so the game is the only difference. Three days or more after she finishes it she is asked all twelve. `game_recall_graded` holds both scores, before and after.
- **It taught something:** the game's words rose more than their partners did.
- **Only fun:** both rose the same, or neither did.
- Six words and two children show a direction, not a proof. Repeat it with every game.

## Does Sunny teach her to read?
Behind the same tutor door: she sees a letter, no sound, and picks its sound. Two sittings before teaching, a split by chance, both halves asked again after about two weeks. The rules are in contract 95. Starting choices, to tune: 20 letters a sitting, 8 pairs, 12 to 16 days.

## In 30 days
Worked: she builds at least 20 letters or words from their sound alone, after a wait of a week or more, that she missed or was never asked at the start. Stop and rethink: fewer than 5, or she leaves the door without an answer on most visits.
