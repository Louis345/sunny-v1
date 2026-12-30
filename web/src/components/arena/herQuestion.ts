/**
 * Her turn to ask: she taps the microphone and asks out loud, types it when it cannot hear her, or taps ✓ when she has
 * no more (an empty question). Her turn over, `listen`'s signal aborts: the microphone never stays open under the next voice.
 */
export function askHer(box: HTMLElement, listen: (signal: AbortSignal) => Promise<string>, asked: (how: string) => void = () => {}): Promise<string> {
  return new Promise((resolve) => {
    const input = box.querySelector("input")!, mic = box.querySelector<HTMLButtonElement>(".ar-mic")!, noMore = box.querySelector<HTMLButtonElement>(".ar-done")!;
    const turn = new AbortController();
    const done = (question: string, how: string) => {
      if (turn.signal.aborted) return; // words heard after her turn belong to nobody
      turn.abort(); box.classList.remove("on", "hearing", "typed");
      console.log(` 🎮 [arena] [her-question] ${how} chars=${question.trim().length}`);
      asked(how); resolve(question.trim().slice(0, 300));
    };
    const typed = () => {
      if (turn.signal.aborted) return;
      box.classList.remove("hearing"); box.classList.add("typed"); input.value = ""; input.focus();
      mic.onclick = () => done(input.value, "typed"); input.onkeydown = (event) => { if (event.key === "Enter") done(input.value, "typed"); };
    };
    box.classList.add("on");
    noMore.onclick = () => done("", "no-more");
    mic.onclick = () => {
      if (box.classList.contains("hearing")) return;
      box.classList.add("hearing");
      listen(turn.signal).then((question) => { if (question.trim()) done(question, "heard"); else typed(); })
        .catch((error: unknown) => { if (turn.signal.aborted) return; console.warn(" 🎮 [arena] [her-question] [not-heard] typed instead", error); typed(); });
    };
  });
}
