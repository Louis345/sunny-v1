/** Claude models that accept `effort` (Opus 4.5+, Sonnet 4.6, and the 5.x family). */
export function supportsEffort(model: string): boolean {
  return /^claude-(?:(?:fable|mythos|opus|sonnet|haiku)-[5-9]|opus-4-[5-9]|sonnet-4-6)/.test(model);
}

/**
 * Room for one spoken call reply. Private thinking counts toward it: at 180 she could think through the whole limit and
 * say nothing (2026-12-23: 7 of 31 kiosk replies). A ceiling, not a target: her replies stay about as long as before.
 */
export const CALL_REPLY_MAX_TOKENS = 400;

/**
 * How hard she thinks before a call reply: a little, so she speaks soon. Replayed 2026-12-23 on eight call moments: low effort
 * spoke at once in 44 of 48 (the rest gestured first, then spoke in the follow-up); thinking switched off gestured first in
 * 26 of 32. SUNNY_CALL_EFFORT changes it without a deploy.
 */
export function callEffort(model: string): { output_config?: { effort: string } } {
  return supportsEffort(model) ? { output_config: { effort: process.env.SUNNY_CALL_EFFORT?.trim() || "low" } } : {};
}
