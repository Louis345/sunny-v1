/**
 * What her companion is told when a bonus moment plays (bonus-node ticket AC4). Facts only, in the same
 * [board_event] form as the Quest/Boss unlock ceremony; she reacts in her own words from live context.
 */
/** The one hook in the game-event handler: returns the moment for her screen record, once per moment (it never speaks for her). */
export function handleBonusGameEvent(s: { bonusMomentsNoticed?: Set<string>; chartChildId?: string; childName?: string; bonusCheckOpen?: boolean; tutorVisit?: boolean; bargeIn?: () => void; setCompanionPresence?: (state: "collapsed" | "summoned", reason: "client") => void }, event: Record<string, unknown>): string | null {
  const child = s.chartChildId || s.childName || "unknown";
  // A check measures what she does on her own (human catch 12/19): her companion sleeps and hears no room talk until it closes.
  if (event.moment === "check-open" || event.moment === "check-closed") {
    s.bonusCheckOpen = event.moment === "check-open";
    // Sleeping stops new replies only. A line already playing (her greeting, 12/19) has to be cut off as well.
    if (s.bonusCheckOpen) { s.bargeIn?.(); s.setCompanionPresence?.("collapsed", "client"); }
    console.log(` 🎮 [bonus] [companion] [${s.bonusCheckOpen ? "quiet" : "check-closed"}] child=${child}${s.bonusCheckOpen ? " voice=cut" : ""}`);
    return null;
  }
  // Tutor mode is quiet mode (owner, 12/20): from the door's stage to the way out she is a proctor, who never speaks first.
  if (event.moment === "tutor-open" || event.moment === "tutor-closed") {
    s.tutorVisit = event.moment === "tutor-open";
    if (s.tutorVisit) s.bargeIn?.();
    s.setCompanionPresence?.("collapsed", "client");
    console.log(` 🎮 [bonus] [companion] [${s.tutorVisit ? "proctor" : "tutor-closed"}] child=${child}`);
    return null;
  }
  if (event.moment === "prize-play") {
    console.log(` 🎮 [bonus] [prize] [playing] child=${child} prize=${String(event.prize ?? "").slice(0, 40)} from=unlock`);
    return null;
  }
  const text = bonusBoardEventText(event);
  if (!text) {
    console.warn(` 🎮 [bonus] [companion] [skipped] child=${child} moment=${String(event.moment ?? "none").slice(0, 20)}`);
    return null;
  }
  const key = `${event.door === "spelling" ? "spelling:" : ""}${String(event.moment)}:${String(event.filled)}`;
  const noticed = (s.bonusMomentsNoticed ??= new Set<string>());
  if (noticed.has(key)) return null;
  noticed.add(key);
  console.log(` 🎮 [bonus] [companion] [notified] child=${child} moment=${String(event.moment)} meter=${String(event.filled)}/${String(event.total)}`);
  return text;
}

/** Which of her tutor doors it is, as a fact (contract 85): the first one keeps its plain name. */
export function bonusBoardEventText(event: Record<string, unknown>): string | null {
  const text = momentText(event);
  return event.door === "spelling" && text ? text.replace(" Her tutor door stays open for more practice.", " This door gives at most one star a day; once today's is lit its light goes off until tomorrow, and she can still open it to practise.").replace("a finished tutor lesson lights one", "one star a day is the most").replace(/tutor door/g, "spelling tutor door").replace(/ on the skill her tutor taught/g, " on words she had missed before").replace(/ on the skill(?: her tutor is teaching)?/g, " on words she had missed before") : text;
}

function momentText(event: Record<string, unknown>): string | null {
  const prize = String(event.prize ?? "a prize").replace(/[^\p{L}\p{N} '’-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 40) || "a prize";
  const filled = Math.max(0, Math.floor(Number(event.filled) || 0));
  const total = Math.max(0, Math.floor(Number(event.total) || 0));
  // She already owns the prize and no next one is ready (TUTOR-02): nothing new is promised to her.
  const owned = event.owned === true;
  const noNew = ` She already won ${prize}, and no new prize is ready yet, so nothing new is promised.`;
  // Until she has seen its curtain show the prize is a surprise, so the greeting is never handed its name (2026-12-27).
  const surprise = event.moment === "door" && !owned && event.seen !== true;
  const shown = owned ? `${prize}, which she already won` : surprise ? "a new prize she has not seen yet, a surprise that opening the door reveals (you are not told what it is)" : `the prize she is practising for (${prize})`;
  switch (event.moment) {
    case "door":
      return `[board_event] Her tutor door in the hallway, beside her subject doors, is glowing: ${total > 0 && filled >= total && !owned ? "her challenge is ready, the test that wins the prize. It has a checklist on it" : "a tutor visit is ready. It has a star on it"}. Behind it is ${shown} and a meter with ${filled} of ${total} bars lit.`;
    case "reveal":
      return `[board_event] She opened her tutor door. Curtains opened on a stage and showed ${shown}. Under it is a meter with ${total} bars, ${filled} of ${total} lit. Her right answers in a practice set fill the next bar and stay there; a finished tutor lesson lights one. A full meter opens a short test on the skill on a later day${owned ? `.${noNew}` : `, and when she passes it, ${prize} is hers.`}`;
    case "progress":
      return `[board_event] She opened her tutor door. The stage shows ${prize} and her meter: ${filled} of ${total} bars lit.${Number(event.part) > 0 ? " The next bar is partly filled by right answers she already gave, and it stays filled." : ""}${owned ? noNew : ""}`;
    case "bar":
      return `[board_event] She just finished a practice set or a tutor lesson and one more bar lit up: ${filled} of ${total}${owned ? "" : ` toward ${prize}`}. Her tutor door stays open for more practice.${owned ? noNew : ""}`;
    case "wrapped":
      return `[board_event] All ${total} bars of her meter are lit. On the stage ${prize} is wrapped up with a sleeping moon on it: it is not hers yet. She is done for today: more practice cannot bring it closer, and her tutor door sleeps. Tomorrow the door opens her challenge, a test on the skill, and passing it is what wins ${prize}.`;
    case "unlock":
      return `[board_event] She passed her test on the skill her tutor taught. The curtains opened for real: ${prize} is hers now. The big Play button opens it at once; after that it is in Games on her FaceTime calls. Her tutor door sleeps until there is a new prize.`;
    case "passed":
      return `[board_event] She passed her test on the skill her tutor taught. The stage lit all ${total} bars for her. No new prize was won: ${owned ? `she already has ${prize}` : `${prize} is not ready to play yet`}. ${owned ? "Her tutor door sleeps until there is a new prize." : "Her tutor is choosing her next skill, and a new meter starts."}`;
    case "not-yet":
      return `[board_event] She finished a test on the skill her tutor is teaching. It is not a pass yet, so her meter starts again from empty${owned ? "" : ` and ${prize} is still there for her`}; her tutor is planning new visits. Her screen showed her no numbers from the test.${owned ? noNew : ""}`;
    default:
      return null;
  }
}
