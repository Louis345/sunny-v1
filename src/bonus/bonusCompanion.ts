/**
 * What her companion is told when a bonus moment plays (bonus-node ticket AC4). Facts only, in the same
 * [board_event] form as the Quest/Boss unlock ceremony; she reacts in her own words from live context.
 */
/** The one hook in the game-event handler: tell her companion, once per moment. */
export function handleBonusGameEvent(s: { handleEndOfTurn?: (text: string, system: boolean) => Promise<unknown>; bonusMomentsNoticed?: Set<string>; chartChildId?: string; childName?: string }, event: Record<string, unknown>): void {
  const text = bonusBoardEventText(event);
  const child = s.chartChildId || s.childName || "unknown";
  if (!text || typeof s.handleEndOfTurn !== "function") {
    console.warn(` 🎮 [bonus] [companion] [skipped] child=${child} moment=${String(event.moment ?? "none").slice(0, 20)}`);
    return;
  }
  const key = `${String(event.moment)}:${String(event.filled)}`;
  const noticed = (s.bonusMomentsNoticed ??= new Set<string>());
  if (noticed.has(key)) return;
  noticed.add(key);
  console.log(` 🎮 [bonus] [companion] [notified] child=${child} moment=${String(event.moment)} meter=${String(event.filled)}/${String(event.total)}`);
  void s.handleEndOfTurn(text, true).catch((err: unknown) => console.error("  🔴 [bonus] [companion] [notify-failed]", err));
}

export function bonusBoardEventText(event: Record<string, unknown>): string | null {
  const prize = String(event.prize ?? "a prize").replace(/[^\p{L}\p{N} '’-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 40) || "a prize";
  const filled = Math.max(0, Math.floor(Number(event.filled) || 0));
  const total = Math.max(0, Math.floor(Number(event.total) || 0));
  switch (event.moment) {
    case "star":
      return `[board_event] A beam of light just dropped a glowing bonus star onto her board. It is new; she has never seen one. Tapping it shows the prize she can play for (${prize}) and starts a bonus round. Meter: ${filled} of ${total} bars lit.`;
    case "reveal":
      return `[board_event] Right now a bonus is being revealed on her board for the first time. Curtains opened on a stage and showed the prize she is playing for: ${prize}. Under it is a meter with ${total} bars, ${filled} of ${total} lit. Each bonus she finishes lights one bar; when all are lit, ${prize} is hers. A bonus star has just appeared on her board.`;
    case "progress":
      return `[board_event] The bonus curtains opened again on ${prize}. Her meter shows ${filled} of ${total} bars lit. A new bonus star is on her board.`;
    case "bar":
      return `[board_event] She just finished a bonus and one more bar lit up: ${filled} of ${total} toward ${prize}.`;
    case "unlock":
      return `[board_event] She lit the last bar (${filled} of ${total}). The curtains opened for real: ${prize} is hers now.`;
    default:
      return null;
  }
}
