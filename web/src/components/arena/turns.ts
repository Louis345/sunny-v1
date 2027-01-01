import type { SideId } from "./contract";
import { askHer } from "./herQuestion";
import type { Line } from "./voices";

/**
 * Who hears whom in the Arena (2027-01-01, from two kiosk battles read back). Both companions used to write at once, so
 * they made the same joke; and when neither knew an answer they asked her, with no microphone open to hear it.
 */
const other = (side: SideId): SideId => (side === "L" ? "R" : "L");

/** Both speak, one after the other. The second writes while the first is talking, and knows what she said. False when neither had anything to say. */
export async function sayInTurn(first: SideId, write: (side: SideId, justSaid?: string) => Promise<Line | null>, speak: (side: SideId, line: Line | null) => Promise<void>, pause: () => Promise<void> = async () => {}): Promise<boolean> {
  const one = await write(first), two = write(other(first), one?.text);
  await speak(first, one); await pause(); await speak(other(first), await two);
  return Boolean(one || await two);
}

/** After her own question she can tell them the real answer: how she is heard, and who reacts to it. */
export type HearHer = { listen(signal: AbortSignal): Promise<string>; heard(words: string): Promise<void>; told?(how: string): void };

/**
 * She gives her star. After her own question the microphone is there too, once: she may tell them the answer first.
 * A star closes the microphone; the stars wait while a companion reacts, so nobody is cut off.
 */
export function judgeAndHear(root: HTMLElement, hear?: HearHer): Promise<SideId> {
  return new Promise((resolve) => {
    const box = root.querySelector<HTMLElement>(".ar-ask")!; let given = false;
    root.classList.add("judging");
    root.querySelectorAll<HTMLButtonElement>(".ar-give").forEach((button) => {
      button.onclick = () => {
        if (given || !root.classList.contains("judging")) return;
        given = true; root.classList.remove("judging");
        if (hear && box.classList.contains("on")) box.querySelector<HTMLButtonElement>(".ar-done")!.click(); // her turn to talk is over
        box.classList.remove("telling"); resolve(button.dataset.side as SideId);
      };
    });
    if (!hear) return;
    box.classList.add("telling");
    askHer(box, hear.listen, hear.told).then(async (words) => {
      box.classList.remove("telling");
      if (given || !words) return;
      root.classList.remove("judging");
      await hear.heard(words);
    }).catch((error: unknown) => console.warn(" 🎮 [arena] [told] [no-reaction]", error))
      .finally(() => { if (!given) root.classList.add("judging"); });
  });
}
