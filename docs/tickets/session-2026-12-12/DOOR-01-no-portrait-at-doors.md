# DOOR-01: No companion portrait at the subject doors

## User story
As a child who has just opened Sunny, I want the subject doors to show only the doors (and my companion standing in
the hallway with me), so that nothing empty or confusing sits in the corner while I pick math or spelling. I talk to my
companion directly at the doors; her portrait belongs on my board and in my activities.

## Steps to reproduce
1. A child with two subjects that both have a board (for example spelling and math) opens Sunny on the kiosk.
2. The subject-doors hallway appears.
3. Look at the bottom-right corner, where the board shows the companion portrait.

## Expected
- At the doors there is no portrait element at all: not hidden, not transparent, not an empty ring.
- After she opens a door into a subject, the portrait is back on her board exactly as before, with no page reload.

## Actual (owner, kiosk, 2026-12-12)
A portrait slot sits at the doors with nothing visible in it.

## Cause
Seen (code, `origin/main` f668225d; the kiosk branch `deploy/saori-test-plan` has the same lines):
- `web/src/App.tsx:2660-2664` always renders `<CompanionLayerWithCare>`. At the doors the board packet is loaded and no
  game is open, so `boardMapCompanionCompact` is true and the layer renders in `mode="portrait"` (`App.tsx:2525-2543`).
- The only thing that keeps it off at the doors is `toggledOff={... || subjectHallway.companionInScene || ...}`
  (`App.tsx:2663`). `companionInScene` is true only for the 3D hallway; the gate reports `false` for the flat hallway
  (`web/src/components/SubjectDoors/SubjectDoorsGate.tsx:113`). So:
  - flat hallway: the portrait is drawn at the doors;
  - 3D hallway: the portrait element stays in the DOM and is hidden only by an imperative
    `wrap.style.display = "none"` (`web/src/components/CompanionLayer.tsx:404-418`), with its draw loop stopped.
- Kiosk server log 2026-12-12: the hallway drew in 3D (`[subject-door] [renderer] [3d] fps=58`). A read-only DOM read of
  the kiosk at a later moment (board, not doors) found `companion-portrait-stack` with one canvas, as expected there.

Guessed (not reproduced on the kiosk): why the hidden 3D-case portrait became visible but empty. The display effect in
`CompanionLayer.tsx:404` reruns only when `toggledOff` or `mode` change. If the portrait wrap mounts while `toggledOff` is
already true (for example the companion or child id arrives after the hallway is up), the wrap keeps its inline
`display: flex`, and the model never starts drawing because the loop only starts when not toggled off
(`CompanionLayer.tsx:626`). That gives a white ring with an empty canvas: the symptom the owner saw.

Either way the rule "hide it with a flag that only covers the 3D hallway" is the bug. The owner's rule is simpler.

## Fix (one rule, one place)
`App.tsx`: the companion layer is not rendered while her doors are shown (`subjectHallway.shown`). The
`subjectHallway.companionInScene` term leaves `toggledOff` (the new rule covers it). One log line when the doors take
the portrait away: ` 🎮 [companion-portrait] [hidden] [subject-doors]` (and `[mounted] [doors-gone]` when the doors go away, including at session end). Her look is reported where it is resolved (`loadBoardPortraitLook`), so the 3D hallway reports it too and the screen report never says `look=unknown` at the doors; the 3D-only `companionInScene` flag is deleted from App and the doors gate.

Lines that change: the `CompanionLayerWithCare` render becomes conditional; `toggledOff` loses one term; one small
effect logs the change. Nothing else in the board, activities, or portrait component changes.

## Acceptance criteria
| # | Criterion | Test |
|---|-----------|------|
| a | At the subject doors no portrait element is rendered (not merely hidden or transparent), in both the 3D and flat hallway | `web/src/tests/noPortraitAtDoors.test.tsx` "renders no companion layer while her doors are shown" + "the flat hallway never put her in the scene" |
| b | The portrait still renders on the board and in activities exactly as before (same mode rule, same props) | `noPortraitAtDoors.test.tsx` "the board and activities keep the same portrait rule"; existing `boardPortraitLook`, `portraitCorner`, `SidekickFloatsOnTop` tests stay green |
| c | Leaving the doors into a subject shows the portrait again without a page reload | `noPortraitAtDoors.test.tsx` "opening a door tells App the doors are gone, so the portrait comes back" |
| d | A log line when the doors hide the portrait, Law 5 format | `noPortraitAtDoors.test.tsx` "logs when the doors take the portrait away" |
| e | At the doors the screen report still says what her companion wears (never `look=unknown` when the 3D hallway draws her) | `web/src/tests/hallwayReportsLook.test.tsx`; `noPortraitAtDoors.test.tsx` "her look is reported from one place" |
