/**
 * Look back at a child's face-offs. Read-only. Usage: npx tsx src/scripts/faceOffReport.ts --child <childId>
 */
import { faceOffReport } from "../server/faceOffReport";

const at = process.argv.indexOf("--child"), childId = at >= 0 ? process.argv[at + 1]?.trim().toLowerCase() : "";
if (!childId) { console.error("usage: faceOffReport.ts --child <childId>"); process.exit(2); }
console.log(faceOffReport(childId));
