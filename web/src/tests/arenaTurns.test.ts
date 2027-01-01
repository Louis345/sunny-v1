import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sayInTurn, judgeAndHear } from "../components/arena/turns";

/**
 * 2027-01-01, read back from two kiosk battles: both companions wrote their lines at once, so they told the same joke;
 * and when neither knew an answer they asked her, with no microphone open. Nobody noticed from the log: it showed
 * every round held.
 */
beforeEach(() => { vi.spyOn(console, "log").mockImplementation(() => {}); vi.spyOn(console, "warn").mockImplementation(() => {}); });
afterEach(() => vi.restoreAllMocks());
const line = (text: string) => ({ text, audio: "" });

describe("one after the other", () => {
  it("the second writes hers knowing what the first says, while the first is still speaking", async () => {
    const order: string[] = [];
    const write = vi.fn(async (side: "L" | "R", justSaid?: string) => { order.push(`write ${side} after=${justSaid ?? "-"}`); return line(`${side} line`); });
    const speak = vi.fn(async (side: "L" | "R") => { order.push(`speak ${side}`); await new Promise((r) => setTimeout(r, 5)); order.push(`done ${side}`); });
    expect(await sayInTurn("R", write, speak)).toBe(true);
    expect(order.slice(0, 2)).toEqual(["write R after=-", "write L after=R line"]);
    expect(order.indexOf("write L after=R line")).toBeLessThan(order.indexOf("done R"));
    expect(order.indexOf("done R")).toBeLessThan(order.indexOf("speak L"));
  });

  it("one with nothing to say does not stop the other, and two with nothing is no round", async () => {
    const speak = vi.fn(async () => {});
    expect(await sayInTurn("L", async (side) => (side === "R" ? line("hello") : null), speak)).toBe(true);
    expect(await sayInTurn("L", async () => null, speak)).toBe(false);
  });
});

describe("her star, and what she tells them", () => {
  let root: HTMLElement;
  const listenFor = (words: string) => async () => words;
  const mic = () => root.querySelector<HTMLButtonElement>(".ar-mic")!;
  const give = (side: "L" | "R") => root.querySelector<HTMLButtonElement>(`.ar-give[data-side="${side}"]`)!.click();
  beforeEach(() => { root = document.createElement("div"); root.innerHTML = '<button class="ar-give" data-side="L"></button><button class="ar-give" data-side="R"></button><div class="ar-ask"><input><button class="ar-mic"></button><button class="ar-done"></button></div>'; });

  it("in any other round she only gives her star: no microphone", async () => {
    const star = judgeAndHear(root);
    expect(root.querySelector(".ar-ask")!.classList.contains("on")).toBe(false);
    give("R"); expect(await star).toBe("R"); expect(root.classList.contains("judging")).toBe(false);
  });

  it("she can tell them the answer, one of them hears it, and then she gives her star", async () => {
    let finish = () => {};
    const heard = vi.fn(() => new Promise<void>((done) => { finish = done; }));
    const star = judgeAndHear(root, { listen: listenFor("It is green"), heard });
    expect(root.classList.contains("judging")).toBe(true);
    mic().click(); await vi.waitFor(() => expect(heard).toHaveBeenCalledWith("It is green"));
    expect(root.classList.contains("judging")).toBe(false); // nobody is cut off by a star
    finish(); await vi.waitFor(() => expect(root.classList.contains("judging")).toBe(true));
    expect(root.querySelector(".ar-ask")!.classList.contains("on")).toBe(false);
    give("L"); expect(await star).toBe("L");
  });

  it("a star closes the microphone, and words heard late belong to nobody", async () => {
    let signal: AbortSignal | undefined, late = (_: string) => {};
    const heard = vi.fn(async () => {});
    const star = judgeAndHear(root, { listen: (given) => { signal = given; return new Promise((r) => { late = r; }); }, heard });
    mic().click(); give("L"); expect(await star).toBe("L");
    expect(signal!.aborted).toBe(true); late("too late"); await new Promise((r) => setTimeout(r, 5));
    expect(heard).not.toHaveBeenCalled(); expect(root.querySelector(".ar-ask")!.className).toBe("ar-ask");
  });

  it("a failed reply still leaves her the star", async () => {
    const star = judgeAndHear(root, { listen: listenFor("Green"), heard: async () => { throw new Error("no voice"); } });
    mic().click(); await vi.waitFor(() => expect(root.querySelector(".ar-ask")!.classList.contains("on")).toBe(false));
    await vi.waitFor(() => expect(root.classList.contains("judging")).toBe(true)); give("R"); expect(await star).toBe("R");
  });
});
