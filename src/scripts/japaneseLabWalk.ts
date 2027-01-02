import fs from "node:fs";
import path from "node:path";
import type { Frame, Page } from "playwright";
import type { openJapaneseLab } from "./japaneseLab";
import { GAME_WORDS } from "../bonus/japaneseTrack";

/** Two weeks of the track, played in a real browser by an invented child who reads hiragana and learns only the game's words. */
type Lab = Awaited<ReturnType<typeof openJapaneseLab>>;
const OUT = path.join(process.cwd(), "outputs/japanese-lab");

export async function walkJapaneseLab(lab: Lab): Promise<void> {
  fs.mkdirSync(OUT, { recursive: true });
  const said: string[] = [], page = await lab.newPage({ reducedMotion: true });
  const must = (ok: boolean, what: string) => { console.log(` ${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) said.push(what); };
  const shot = (name: string) => page.screenshot({ path: path.join(OUT, `${name}.png`) });
  const enter = async () => { await page.goto(lab.url); await page.getByRole("button", { name: /Moss/ }).click(); await door().waitFor(); };
  const door = () => page.getByRole("button", { name: "japanese tutor door" });
  const lesson = async (): Promise<Frame> => { const go = page.locator(".pr-go.show"); await go.waitFor({ timeout: 30_000 }).then(() => go.click({ force: true })).catch(() => {}); await page.locator('iframe[title="Bonus"]').waitFor({ timeout: 30_000 }); return (await (await page.$('iframe[title="Bonus"]'))!.contentFrame())!; };
  /** Answers until the sheet is over; `knows` says which words she can build. */
  const answer = async (frame: Frame, knows: (word: string) => boolean, shots: Record<number, string> = {}) => {
    const heard: string[] = [];
    for (let n = 0; n < 40; n++) {
      const asked = lab.posts.filter((post) => post.url.endsWith("/say")).length;
      const state = await frame.waitForSelector("#tiles.on:not(.listening)", { timeout: 25_000 }).catch(() => null);
      if (!state) break;
      const word = String((lab.posts.filter((post) => post.url.endsWith("/say")).at(-1)?.body as { text?: string })?.text ?? ""); void asked;
      heard.push(word); if (shots[n]) await shot(shots[n]!);
      const size = await frame.locator("#tiles .slots span").count(), tiles = frame.locator("#tiles .keys button");
      if (knows(word) && [...word].length === size) for (const letter of word) await tiles.locator(`xpath=self::*[not(@disabled) and @data-tile="${letter}"]`).first().click();
      else for (let i = 0; i < size; i++) await tiles.locator("xpath=self::*[not(@disabled)]").last().click();
      await frame.locator("#tiles [data-key=ok]").click();
      await frame.waitForSelector("#tiles.on:not(.listening)", { state: "detached", timeout: 10_000 }).catch(() => {});
      await frame.waitForFunction(() => !(globalThis as any).document.querySelector("#tiles.on:not(.listening)"), undefined, { timeout: 10_000 }).catch(() => {});
      if (!(await page.$('iframe[title="Bonus"]'))) break;
    }
    return heard;
  };
  await enter(); await page.waitForTimeout(2500); await shot("1-hallway");
  await door().click(); await page.getByTestId("prize-pick").waitFor(); await page.waitForTimeout(900); await shot("2-pick-a-prize");
  await page.locator('[data-prize="game:ninja-neko"]').click();
  let frame = await lesson(); await page.waitForTimeout(1500);
  const letters = (word: string) => [...word].length === 1 && /[\u3040-\u309f]/.test(word);
  const first = await answer(frame, letters, { 1: "3-level-check-letter", 12: "4-level-check-word" });
  must(first.includes("あ") && first.some((word) => word.length > 1), `level check asked letters, then words (${first.join(" ")})`);
  await page.waitForTimeout(4000); await shot("5-after-the-check");
  const checked = lab.events().some((row) => row.type === "door_check_done"); must(checked, "the level check ended by itself");

  // Her big door: open now. The mystery, solved with one miss.
  await enter(); await page.waitForTimeout(1500);
  const big = page.getByRole("button", { name: /japanese door/i });
  if (await big.count()) await big.click(); else { const box = page.viewportSize()!; await page.mouse.click((await door().boundingBox())!.x + (await door().boundingBox())!.width / 2, box.height * 0.6); }
  const mystery = await (await page.waitForSelector('iframe[title="Japanese mystery"]'))!.contentFrame() as Frame;
  const tap = (text: string) => mystery.locator("#ch button", { hasText: new RegExp(`^${text}$`) }).first().click(), done = () => mystery.locator("#ok").click();
  await mystery.getByText("さがす").click(); await page.waitForTimeout(400);
  await mystery.locator('[data-v="dog"]').click(); await mystery.locator('.room[data-n="12"]').click(); await shot("6-mystery"); await done(); await page.waitForTimeout(1800);
  await tap("2"); await tap("4"); await done(); await page.waitForTimeout(1800);
  for (const i of [2, 1, 6, 4]) await mystery.locator(`[data-v="t${i}"]`).click(); await done(); await page.waitForTimeout(1800);
  await tap("1"); await tap("2"); await done(); await page.waitForTimeout(1800);
  await mystery.locator('[data-v="cat"]').click(); for (const i of [1, 2, 4]) await mystery.locator(`[data-v="c${i}"]`).click(); await done(); await page.waitForTimeout(2500); await shot("7-mystery-solved");
  must(lab.events().some((row) => row.type === "track_game_done"), "solving the mystery was saved");
  await page.getByRole("button", { name: "Back to my doors" }).click();

  // The next day: what she had right comes back too, and the game's words stay out.
  lab.later(1); await enter(); await door().click(); frame = await lesson(); await page.waitForTimeout(1200);
  const next = await answer(frame, () => true, { 1: "8-practice" });
  must(next.some((word) => first.includes(word)), `words she had right came back the next day (${next.join(" ")})`); must(!next.some((word) => word.length > 1), "the mystery's words stayed out of practice");
  // Three days after the mystery.
  lab.later(2); await enter(); await door().click(); frame = await lesson(); await page.waitForTimeout(1200);
  const late = await answer(frame, (word) => (GAME_WORDS as readonly string[]).includes(word));
  must(new Set(late).size === 12, `all twelve words were asked three days later (${late.length})`);
  const recall = lab.results().recall; must(recall?.gameWords?.after?.right === 6 && recall?.partnerWords?.after?.right === 0, `game words ${recall?.gameWords?.after?.right} of 6, other words ${recall?.partnerWords?.after?.right} of 6`);
  await page.goto(`${lab.url}lab`); await shot("9-did-it-teach");
  // Both prizes open and draw.
  for (const game of ["ninja-neko", "kingyo-sukui"]) { await page.goto(`${lab.url}games/${game}.html`); await page.locator("#play").waitFor({ timeout: 20_000 }).catch(() => {}); must(await page.locator("#play").isVisible(), `${game} opens`); await shot(`prize-${game}`); }
  const errors = lab.errors.filter((line) => !/ResizeObserver/.test(line)); must(errors.length === 0, `no errors on her screen ${errors.slice(0, 2).join(" | ")}`);
  must(!lab.posts.some((post) => /tts|elevenlabs/.test(post.url)), "no paid voice call");
  console.log(said.length ? `\n${said.length} FAILED` : "\nall passed"); if (said.length) process.exitCode = 1;
}
