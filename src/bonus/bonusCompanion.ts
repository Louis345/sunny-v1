/**
 * What her companion is told when a bonus moment plays (bonus-node ticket AC4). Facts only, in the same
 * [board_event] form as the Quest/Boss unlock ceremony; she reacts in her own words from live context.
 */
/** The one hook in the game-event handler: tell her companion, once per moment. */
export function handleBonusGameEvent(s: { handleEndOfTurn?: (text: string, system: boolean) => Promise<unknown>; bonusMomentsNoticed?: Set<string>; chartChildId?: string; childName?: string; bonusCheckOpen?: boolean; setCompanionPresence?: (state: "collapsed" | "summoned", reason: "client") => void }, event: Record<string, unknown>): void {
  const child = s.chartChildId || s.childName || "unknown";
  // A check measures what she does on her own (human catch 12/19): her companion sleeps and hears no room talk until it closes.
  if (event.moment === "check-open" || event.moment === "check-closed") {
    s.bonusCheckOpen = event.moment === "check-open";
    if (s.bonusCheckOpen) s.setCompanionPresence?.("collapsed", "client");
    console.log(` 🎮 [bonus] [companion] [${s.bonusCheckOpen ? "quiet" : "check-closed"}] child=${child}`);
    return;
  }
  const text = bonusBoardEventText(event);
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
    case "door":
      return `[board_event] Her tutor door in the hallway, beside her subject doors, is glowing: a tutor visit is ready. It has a star on it. Behind it is the prize she is practising for (${prize}) and a meter with ${filled} of ${total} bars lit.`;
    case "reveal":
      return `[board_event] She opened her tutor door. Curtains opened on a stage and showed the prize she is practising for: ${prize}. Under it is a meter with ${total} bars, ${filled} of ${total} lit. Each tutor visit she finishes lights one bar; then a short test on the skill, and when she passes it, ${prize} is hers.`;
    case "progress":
      return `[board_event] The tutor door's curtains opened again on ${prize}. Her meter shows ${filled} of ${total} bars lit.`;
    case "bar":
      return `[board_event] She just finished a tutor visit and one more bar lit up: ${filled} of ${total} toward ${prize}. The door sleeps until her next visit.`;
    case "unlock":
      return `[board_event] She passed her test on the skill her tutor taught. The curtains opened for real: ${prize} is hers now.`;
    case "not-yet":
      return `[board_event] She finished a test on the skill her tutor is teaching. It is not a pass yet, so her meter starts again from empty and ${prize} is still there for her; her tutor is planning new visits. Her screen showed her no numbers from the test.`;
    default:
      return null;
  }
}
