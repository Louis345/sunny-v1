/**
 * What her companion is told when a bonus moment plays (bonus-node ticket AC4). Facts only, in the same
 * [board_event] form as the Quest/Boss unlock ceremony; she reacts in her own words from live context.
 */
/** The one hook in the game-event handler: returns the moment for her screen record, once per moment (it never speaks for her). */
export function handleBonusGameEvent(s: { bonusMomentsNoticed?: Set<string>; chartChildId?: string; childName?: string; bonusCheckOpen?: boolean; bargeIn?: () => void; setCompanionPresence?: (state: "collapsed" | "summoned", reason: "client") => void }, event: Record<string, unknown>): string | null {
  const child = s.chartChildId || s.childName || "unknown";
  // A check measures what she does on her own (human catch 12/19): her companion sleeps and hears no room talk until it closes.
  if (event.moment === "check-open" || event.moment === "check-closed") {
    s.bonusCheckOpen = event.moment === "check-open";
    // Sleeping stops new replies only. A line already playing (her greeting, 12/19) has to be cut off as well.
    if (s.bonusCheckOpen) { s.bargeIn?.(); s.setCompanionPresence?.("collapsed", "client"); }
    console.log(` 🎮 [bonus] [companion] [${s.bonusCheckOpen ? "quiet" : "check-closed"}] child=${child}${s.bonusCheckOpen ? " voice=cut" : ""}`);
    return null;
  }
  const text = bonusBoardEventText(event);
  if (!text) {
    console.warn(` 🎮 [bonus] [companion] [skipped] child=${child} moment=${String(event.moment ?? "none").slice(0, 20)}`);
    return null;
  }
  const key = `${String(event.moment)}:${String(event.filled)}`;
  const noticed = (s.bonusMomentsNoticed ??= new Set<string>());
  if (noticed.has(key)) return null;
  noticed.add(key);
  console.log(` 🎮 [bonus] [companion] [notified] child=${child} moment=${String(event.moment)} meter=${String(event.filled)}/${String(event.total)}`);
  return text;
}

export function bonusBoardEventText(event: Record<string, unknown>): string | null {
  const prize = String(event.prize ?? "a prize").replace(/[^\p{L}\p{N} '’-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 40) || "a prize";
  const filled = Math.max(0, Math.floor(Number(event.filled) || 0));
  const total = Math.max(0, Math.floor(Number(event.total) || 0));
  // She already owns the prize and no next one is ready (TUTOR-02): nothing new is promised to her.
  const owned = event.owned === true;
  const noNew = ` She already won ${prize}, and no new prize is ready yet, so nothing new is promised.`;
  const shown = owned ? `${prize}, which she already won` : `the prize she is practising for (${prize})`;
  switch (event.moment) {
    case "door":
      return `[board_event] Her tutor door in the hallway, beside her subject doors, is glowing: a tutor visit is ready. It has a star on it. Behind it is ${shown} and a meter with ${filled} of ${total} bars lit.`;
    case "reveal":
      return `[board_event] She opened her tutor door. Curtains opened on a stage and showed ${shown}. Under it is a meter with ${total} bars, ${filled} of ${total} lit. Each practice set or tutor lesson she finishes lights one bar. A full meter opens a short test on the skill on a later day${owned ? `.${noNew}` : `, and when she passes it, ${prize} is hers.`}`;
    case "progress":
      return `[board_event] She opened her tutor door. The stage shows ${prize} and her meter: ${filled} of ${total} bars lit.${owned ? noNew : ""}`;
    case "bar":
      return `[board_event] She just finished a practice set or a tutor lesson and one more bar lit up: ${filled} of ${total}${owned ? "" : ` toward ${prize}`}. Her tutor door stays open for more practice.${owned ? noNew : ""}`;
    case "wrapped":
      return `[board_event] All ${total} bars of her meter are lit. On the stage ${prize} is wrapped up with a sleeping moon on it: it is not hers yet. Her test on the skill opens on a later day, and passing it is what wins ${prize}. Her tutor door stays open for more practice.`;
    case "unlock":
      return `[board_event] She passed her test on the skill her tutor taught. The curtains opened for real: ${prize} is hers now.`;
    case "passed":
      return `[board_event] She passed her test on the skill her tutor taught. The stage lit all ${total} bars for her. No new prize was won: ${owned ? `she already has ${prize}` : `${prize} is not ready to play yet`}. Her tutor is choosing her next skill, and a new meter starts.`;
    case "not-yet":
      return `[board_event] She finished a test on the skill her tutor is teaching. It is not a pass yet, so her meter starts again from empty${owned ? "" : ` and ${prize} is still there for her`}; her tutor is planning new visits. Her screen showed her no numbers from the test.${owned ? noNew : ""}`;
    default:
      return null;
  }
}
