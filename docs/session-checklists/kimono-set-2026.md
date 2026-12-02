# Kimono set (candidate, 2026-12-02)

Owner, 2026-12-02: both girls keep asking for a kimono for their companions. Branch `wardrobe/kimono-set` (from
`christmas/drop-2026`). Not deployed, not merged. Rewards never touch learning records.

**Status: candidate. Every piece waits for Saori's try-on** (`AWAITING_TRY_ON_ITEM_IDS`): the testing closet lends
it; the kids' shop and chests do not have it until it is approved.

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

**Left out:** a held fan and an obi bow at the waist (accessories attach only to the head bone today; a hand or waist
mount is new fitting work); sakura and indigo ribbon dresses (`wardrobeDye` only tints, it has no patterns, so they
would be one more plain western dress next to Rose and Sky, not a kimono).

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
