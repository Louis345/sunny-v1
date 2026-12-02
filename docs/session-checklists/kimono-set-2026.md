# Kimono set (candidate, 2026-12-02)

Owner, 2026-12-02: both girls keep asking for a kimono for their companions. Branch `wardrobe/kimono-set` (from
`christmas/drop-2026`). Not deployed, not merged. Rewards never touch learning records.

**Status: approved by the owner 2026-12-02 as goal items** ("the same procedure" as the kimonos): each is a dark
shape in her closet's goal row until a surprise-room opening unlocks it (after both kimonos: Sakura Pin, then Fan Clip,
then Fox Mask), then 500 coins. Never in chests. Still offered only on the bodies it fits (table below).

## What is in it, and why only this

A real kimono is a new garment shape. That needs a licensed clothing file and a human review
(`docs/WARDROBE_CONTENT_PIPELINE.md`), so it is not here. What is here uses only the safe paths: hair pieces built in
code, worn with the crown's measured fit.

| Piece | Icon | Planned price | Planned chest tier |
|---|---|---|---|
| Sakura Pin: cherry blossoms above one temple, gold strands with tiny blossoms | 🌸 | 45 | common |
| Fan Clip: a red and white dancer's fan tucked in her hair | 🪭 | 50 | common |
| Fox Mask: a festival fox mask pushed to the side of her head | 🦊 | 60 | rare |

Year-round, not seasonal, so once approved each piece is sold for coins and drops from chests the way the crown does.

**Left out:** a held fan (accessories attach only to the head bone today; a hand mount is new fitting work). The
kimono itself is now built: see "Kimono outfit" below.

## Fit on every dressable companion (review photos, 2026-12-02)

Photos: `docs/wardrobe/kimono-review/final/` (front, three-quarter, both sides, back, talking pose, a formal bow and a
dance) and `docs/wardrobe/kimono-review/hikari-faced/`. Kept on the dev Mac; too large for the repo.

| | Elli and Matilda | Hikari | Princess | Yukari | Kefla | Melty | Tene | Towa |
|---|---|---|---|---|---|---|---|---|
| Sakura Pin | fits | fits | fits | fits | hidden in hair | floats | fits | floats |
| Fan Clip | fits | fits | fits | fits | hidden in hair | fits | half hidden in buns | fits |
| Fox Mask | fits | fits | fits | fits | hidden in hair | floats | fits | floats |

Each piece is offered only on the bodies marked "fits" (`kimonoSet.test.ts`). Elli and Matilda share one body, so
the two girls see the same fit.

## To approve and ship

1. Saori tries each piece on Elli and Matilda in the testing closet.
2. For each approved piece: remove its id from `AWAITING_TRY_ON_ITEM_IDS` and add its reward catalog row
   (`src/shared/rewardCatalog.ts`) with the planned price and tier.
3. Owner merges and deploys.

## Kimono outfit (owner approved 2026-12-02 as goal items)

**Approved by the owner 2026-12-02** as the first goal items (`docs/specs/reward-goals-model.md` on the weekend
branch): off the try-on list, 1,500 coins each, never in chests. In her closet each is a dark named shape until the
surprise room (her first day with every goal arch full) unlocks the next one, Sakura first, then Wave; then it is in
colour with its price and she buys it with saved coins. The server refuses a locked one. The three hair pieces still
wait for Saori's try-on.

Built entirely in code on the approved ribbon dress, so no purchase, download or new garment file
(`web/src/lib/kimonoGarment.ts`):

| Item | Planned price | What she sees |
|---|---|---|
| Sakura Kimono (`sakura-kimono`) | 1,500 (goal item) | Scarlet with pink cherry blossoms, cream wrap collar edged in gold (left over right), dark hem band with a gold line, gold obi with a scarlet cord and a butterfly bow at her back |
| Wave Kimono (`wave-kimono`) | 1,500 (goal item) | Indigo with sky-blue seigaiha waves, white collar edged in sky blue, navy hem band, scarlet obi with a gold cord and bow |

How it works: the ribbon dress is cut from a long-sleeved, calf-length layer that its texture hides. The kimono shows
that layer whole, so the sleeves and long skirt are the dress's own fitted, skinned cloth and bend with her arms
(no rigid pieces). The print is drawn in the shader around her body and along each sleeve, keeping the fabric's light
and shade. The obi is measured from the dress on each body (narrowest height between hips and chest, the dress's
reach at 48 angles plus clearance) and every obi vertex moves with the dress beside it.

**Dropped:** separate rigid wide sleeves (the revealed fitted sleeves read as kimono sleeves and cannot clip the way
rigid hanging pieces would when her arms come down); zori sandals (every companion wears her own shoes as part of her
body, so sandals would sit over or through them: not trivially safe).

### Fit on every dressable companion (review renders, 2026-12-02)

Renders: `docs/wardrobe/kimono-review/kimono-outfit/` (front, three-quarter, back; talking, formal bow, hip-hop dance;
full body and torso close-up; both prints), one `sheet-<companion>.png` each and `sheet-all.png`. Kept on the dev Mac;
too large for the repo. Re-render with the uncommitted tool in `web/review/` (`kimonoOutfit.mjs`, `kimonoOutfitSheet.py`).

| | Elli and Matilda | Hikari | Princess | Yukari | Kefla | Melty | Tene | Towa |
|---|---|---|---|---|---|---|---|---|
| Printed kimono body (long sleeves, long skirt) | fits | fits | fits | fits | fits | fits | fits | fits |
| Obi and bow | fits | fits | fits (sits a little high) | fits | fits | fits (bow under her long hair from behind) | fits | fits |
| Rigid wide sleeves | not built | | | | | | | |
| Zori | not built | | | | | | | |

Kefla's tail comes out through the back of the kimono, as it does through every dress. Offered on all eight bodies
(`KIMONO_OUTFIT_FITS`, enforced by `kimonoOutfit.test.ts`); a body the obi cannot be measured on keeps the plain
tinted dress and logs `[wardrobe-kimono] [print] [failed]`.

### Saori's approval checklist

- [ ] In the testing closet, put Sakura Kimono on Elli: print, collar V, gold obi and back bow all visible.
- [ ] Same for Matilda (same body) and Wave Kimono on both.
- [ ] Watch her talk, bow and dance: sleeves move with her arms, nothing pokes through the obi or sleeves.
- [ ] Turn her round: the bow sits in the middle of her back.
- [ ] Wear it with a kimono hair piece (Sakura Pin, Fan Clip or Fox Mask).
- [ ] Say yes or no to each print separately.

### To approve and ship

1. For each approved print: remove its id from `AWAITING_TRY_ON_ITEM_IDS` (`web/src/lib/wardrobeStore.ts`) and add
   its reward catalog row (`src/shared/rewardCatalog.ts`) at the planned price; update `kimonoOutfit.test.ts`'s
   try-on test to match.
2. `cd web && npx tsc -b && npx vitest run src/tests/kimonoOutfit.test.ts src/tests/wardrobeStore.test.ts`.
3. Owner merges and deploys. Saori's prepared garment files do not change: the kimono is drawn from the existing ones.
