import crypto from "crypto";
import fs from "fs";
import path from "path";

/**
 * Part 5a (12/16): a JSON store is written to a temp file and renamed over the real one, so a write that dies half way
 * never leaves a torn file that would read back as empty.
 */
export function writeJsonAtomic(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(temp, JSON.stringify(value, null, 2), "utf8");
    fs.renameSync(temp, file);
  } catch (error) {
    try { fs.rmSync(temp, { force: true }); } catch { /* the temp file is never the record */ }
    throw error;
  }
}

/**
 * Reads a JSON store. A missing file is null. A file that exists but does not parse is copied aside (never deleted)
 * and logged loudly, so the caller's fresh value can never silently replace the only copy of what was there.
 */
export function readJsonKeepingCorrupt<T>(file: string, what: string): T | null {
  if (!fs.existsSync(file)) return null;
  const raw = fs.readFileSync(file, "utf8");
  try {
    return JSON.parse(raw) as T;
  } catch (error) {
    // Named by content, so reading the same broken file again keeps one copy, not one per read.
    const aside = `${file}.corrupt-${crypto.createHash("sha1").update(raw).digest("hex").slice(0, 10)}`;
    try { if (!fs.existsSync(aside)) fs.copyFileSync(file, aside); } catch { /* logged below without the copy */ }
    console.error(` 🔴 [${what}] [read] [corrupt] file=${file} kept=${fs.existsSync(aside) ? aside : "none"} reason=${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}
