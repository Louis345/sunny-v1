import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { askHer } from "../components/arena/herQuestion";

// The microphone belongs to her turn only. If it stays open after she is done, it listens over the next companion.
let box: HTMLElement;
beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {}); vi.spyOn(console, "warn").mockImplementation(() => {});
  box = document.createElement("div");
  box.innerHTML = '<input><button class="ar-mic"></button><button class="ar-done"></button>';
});
afterEach(() => vi.restoreAllMocks());
const tap = (name: string) => box.querySelector<HTMLButtonElement>(name)!.click();

describe("her question", () => {
  it("closes the microphone when she taps that she has no more", async () => {
    let signal: AbortSignal | undefined;
    const asked = askHer(box, (given) => { signal = given; return new Promise<string>(() => {}); });
    tap(".ar-mic");
    expect(signal!.aborted).toBe(false);
    tap(".ar-done");
    expect(await asked).toBe("");
    expect(signal!.aborted).toBe(true);
    expect(box.className).toBe("");
  });

  it("words heard late do not touch the next question", async () => {
    let late = (_text: string) => {};
    const first = askHer(box, () => new Promise<string>((resolve) => { late = resolve; }));
    tap(".ar-mic"); tap(".ar-done"); await first;
    let settled = false;
    void askHer(box, () => new Promise<string>(() => {})).then(() => { settled = true; });
    late("too late"); await new Promise((resolve) => setTimeout(resolve, 5));
    expect(settled).toBe(false);
    expect(box.classList.contains("on")).toBe(true);
  });

  it("gives back what she said, and lets her type when it cannot hear her", async () => {
    const spoken = askHer(box, async () => "What do I love most?"); tap(".ar-mic");
    expect(await spoken).toBe("What do I love most?");
    const typed = askHer(box, async () => { throw new Error("no microphone"); }); tap(".ar-mic");
    await vi.waitFor(() => expect(box.classList.contains("typed")).toBe(true));
    box.querySelector("input")!.value = "What am I good at?"; tap(".ar-mic");
    expect(await typed).toBe("What am I good at?");
  });
});
