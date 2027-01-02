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
  // The sound is broken: nothing may be saved as her answer, and she must get out by herself.
  const checks = () => lab.posts.filter((post) => post.url.endsWith("/check")).length;
  await page.route("**/say", (route) => route.fulfill({ status: 502, body: "{}" })); await lesson(); await page.locator('iframe[title="Bonus"]').waitFor({ state: "detached", timeout: 30_000 }).catch(() => {});
  must(!(await page.$('iframe[title="Bonus"]')) && checks() === 0, `no sound: the lesson stopped and nothing was saved (${checks()} answers)`); await shot("0-no-sound");
  await page.unroute("**/say"); await enter(); await door().click();
  let frame = await lesson(); await page.waitForTimeout(1500);
  const letters = (word: string) => [...word].length === 1 && /[\u3040-\u309f]/.test(word);
  const first = await answer(frame, letters, { 1: "3-level-check-letter", 12: "4-level-check-word" });
  must(first.includes("あ") && first.some((word) => word.length > 1), `level check asked letters, then words (${first.join(" ")})`);
  await page.waitForTimeout(4000); await shot("5-after-the-check");
  const checked = lab.events().some((row) => row.type === "door_check_done"); must(checked, "the level check ended by itself");

  // Her big door: open now. The mystery, solved with one miss.
  await enter(); await page.waitForTimeout(1500);
  const openBig = async () => { const box = (await door().boundingBox())!; await page.mouse.click(box.x + box.width / 2, page.viewportSize()!.height * 0.6); };
  await openBig();
  let mystery = await (await page.waitForSelector('iframe[title="Japanese mystery"]'))!.contentFrame() as Frame;
  const tap = (text: string) => mystery.locator("#ch button", { hasText: new RegExp(`^${text}$`) }).first().click(), done = () => mystery.locator("#ok").click();
  await mystery.getByText("さがす").click(); await page.waitForTimeout(400);
  await mystery.locator('[data-v="dog"]').click(); await mystery.locator('.room[data-n="12"]').click(); await shot("6-mystery"); await done(); await page.waitForTimeout(1800);
  // She leaves and comes back: the dog is still found.
  await page.getByRole("button", { name: "Back to my doors" }).click(); await door().waitFor(); await page.waitForTimeout(1500); await openBig(); mystery = await (await page.waitForSelector('iframe[title="Japanese mystery"]'))!.contentFrame() as Frame; await page.waitForTimeout(900);
  must((await mystery.locator("#clue").textContent())!.includes("うさぎ"), "leaving the mystery kept her place");
  await tap("2"); await tap("4"); await done(); await page.waitForTimeout(1800);
  for (const i of [2, 1, 6, 4]) await mystery.locator(`[data-v="t${i}"]`).click(); await done(); await page.waitForTimeout(1800);
  await tap("1"); await tap("2"); await done(); await page.waitForTimeout(1800);
  await mystery.locator('[data-v="cat"]').click(); for (const i of [1, 2, 4]) await mystery.locator(`[data-v="c${i}"]`).click(); await done(); await page.waitForTimeout(2500); await shot("7-mystery-solved");
  must(lab.events().some((row) => row.type === "track_game_done"), "solving the mystery was saved");
  await page.getByRole("button", { name: "Back to my doors" }).click();

  /** One reading sitting: a letter, four speakers. She picks by ear when she knows it, and taps the question mark when she does not. */
  const read = async (knows: (word: string) => boolean, picture?: string) => {
    await enter(); await door().click(); const sheet = await lesson(), seen: string[] = [];
    for (let n = 0; n < 30; n++) {
      if (!await sheet.waitForSelector("#sounds.on", { timeout: 15_000 }).catch(() => null)) break;
      const word = String(await sheet.locator("#sounds .seen").textContent()); seen.push(word);
      if (n === 0) must(await sheet.locator("#sounds [data-key=ok]").isDisabled(), "she cannot answer before she has heard a sound");
      if (knows(word)) { await sheet.locator(`#sounds [data-sound="${word}"]`).click(); await sheet.waitForSelector("#sounds [data-key=ok]:not([disabled])", { timeout: 15_000 }); if (n === 0 && picture) await shot(picture); await sheet.locator("#sounds [data-key=ok]").click(); }
      else { if (n === 0 && picture) await shot(picture); await sheet.locator("#sounds [data-key=unsure]").click(); }
      await sheet.waitForSelector("#sounds.on", { state: "detached", timeout: 1 }).catch(() => {}); await sheet.waitForFunction(() => !(globalThis as any).document.querySelector("#sounds.on"), undefined, { timeout: 10_000 }).catch(() => {});
      if (!(await page.$('iframe[title="Bonus"]'))) break;
    }
    await page.waitForTimeout(1500); return seen;
  };
  // Two days of reading checks before anything is taught.
  lab.later(1); const one = await read((word) => word === "あ", "8-reading-check"); must(one.length === 20, `first reading check asked ${one.length} letters`);
  lab.later(1); const two = await read(() => false); const groups = lab.events().find((row) => row.type === "reading_groups") as { first: string[]; waiting: string[] } | undefined;
  must(groups?.first.length === 8 && groups.waiting.length === 8 && !two.includes("あ"), `chance split her letters: first ${groups?.first.join("")} waiting ${groups?.waiting.join("")}`);
  // Three days after the mystery: what the game left behind.
  lab.later(1); await enter(); await door().click(); let frame2 = await lesson(); await page.waitForTimeout(1200);
  const late = await answer(frame2, (word) => (GAME_WORDS as readonly string[]).includes(word));
  must(new Set(late).size === 12, `all twelve words were asked three days later (${late.length})`);
  // Practice: new letters are shown beside their tiles, one half is taught, the other stays out of sight.
  lab.later(1); await enter(); await door().click(); frame2 = await lesson(); await page.waitForTimeout(1200);
  await frame2.waitForSelector("#tiles.on:not(.listening)"); const card = (await frame2.locator("#sheet .word").boundingBox())!, tray = (await frame2.locator("#tiles .slots").boundingBox())!;
  must(Boolean((await frame2.locator("#sheet .word").textContent())?.trim()) && card.x + card.width <= tray.x, "a new letter is in view beside its tiles"); await shot("8-new-letter");
  const next = await answer(frame2, () => true, { 3: "8-practice" }), practised = lab.events().filter((row) => row.type === "practice_set_answer" && String(row.setId).startsWith("japanese-words")).map((row) => String(row.itemId));
  must(practised.some((word) => groups!.first.includes(word)) && !next.some((word) => groups!.waiting.includes(word)), `practice taught the first half only (${next.join(" ")})`);
  // Two weeks on: both halves, two days.
  lab.later(10); await read((word) => groups!.first.includes([...word][0]!)); lab.later(1); const pairs = await read((word) => groups!.first.includes([...word][0]!)); must(pairs.some((word) => word.length === 2), "the second day asked new pairs of letters");
  const proof = lab.events().find((row) => row.type === "reading_proof_graded") as Record<string, any> | undefined; must(proof?.verdict === "ahead" && proof.first.read === 8 && proof.waiting.read === 0, `Sunny kept the result itself: ${proof?.verdict} ${proof?.first?.read} against ${proof?.waiting?.read}`);
  const recall = lab.results().recall; must(recall?.enough === false && recall?.partnerWords?.after?.right === 0, `compared only words asked both times: game ${recall?.gameWords?.after?.right} of ${recall?.gameWords?.after?.asked}, enough=${recall?.enough}`);
  await page.goto(`${lab.url}lab`); await shot("9-did-it-teach");
  // Both prizes open and draw.
  for (const game of ["ninja-neko", "kingyo-sukui"]) { await page.goto(`${lab.url}games/${game}.html`); await page.locator("#play").waitFor({ timeout: 20_000 }).catch(() => {}); must(await page.locator("#play").isVisible(), `${game} opens`); await shot(`prize-${game}`); }
  const errors = lab.errors.filter((line) => !/ResizeObserver/.test(line)); must(errors.length === 0, `no errors on her screen ${errors.slice(0, 2).join(" | ")}`);
  must(!lab.posts.some((post) => /tts|elevenlabs/.test(post.url)), "no paid voice call");
  console.log(said.length ? `\n${said.length} FAILED` : "\nall passed"); if (said.length) process.exitCode = 1;
}
