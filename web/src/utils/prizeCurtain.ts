/**
 * The prize curtain (a static file in web/public, loaded at runtime): the tutor door's road to its prize, and her big
 * door's look at what is behind it. One load, shared; a failed one is tried again next time.
 */
type RevealApi = { play: (data: unknown) => Promise<unknown>; destroy: () => void };
const CURTAIN_URL: string = "/bonus/curtain/prize-reveal.js";
type CurtainModule = { createPrizeReveal: (h: HTMLElement) => RevealApi };
let curtainLoad: Promise<CurtainModule> | null = null;
export const loadCurtain = () => curtainLoad ??= (import(/* @vite-ignore */ CURTAIN_URL) as Promise<CurtainModule>).catch((error: unknown) => { curtainLoad = null; throw error; });

/** Plays the curtain over the whole screen and resolves when it ends; a load slower than limitMs is given up on. */
export async function playCurtain(data: unknown, limitMs: number): Promise<void> {
  const mod = await Promise.race([loadCurtain(), new Promise<never>((_, reject) => setTimeout(() => reject(new Error("curtain_timed_out")), limitMs))]);
  const host = document.createElement("div");
  host.style.cssText = "position:fixed;inset:0;z-index:400;";
  document.body.appendChild(host);
  try {
    const reveal = mod.createPrizeReveal(host);
    await reveal.play(data);
    reveal.destroy();
  } finally {
    host.remove();
  }
}
