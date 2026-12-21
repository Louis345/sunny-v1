/**
 * The owner opens one face-off for a child before her bar is full (companion swap).
 * Usage: npx tsx src/scripts/grantFaceOff.ts --child <childId>
 * It writes one dated grant row to her chart. It never changes her reps, her bar or her companion.
 */
import { grantFaceOff, faceOffOffer } from "../server/faceOff";

const at = process.argv.indexOf("--child"), childId = at >= 0 ? process.argv[at + 1]?.trim().toLowerCase() : "";
if (!childId) { console.error("usage: grantFaceOff.ts --child <childId>"); process.exit(2); }
const result = grantFaceOff(childId);
if (!result.ok) { console.error(` 🎮 [face-off] [grant] [failed] child=${childId} reason=${result.reason}`); process.exit(1); }
const offer = faceOffOffer(childId);
console.log(` 🎮 [face-off] [grant] [done] child=${childId} offer=${result.offerId} available=${offer.available} reason=${offer.reason ?? "none"}`);
