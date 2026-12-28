// Prize reveal ceremony: a game-show curtain reveal of the prize a child is playing for.
// Framework-free so it can be wrapped in a React component later:
//   const reveal = createPrizeReveal(hostElement, { sounds });
//   await reveal.play({ prizeName, previewVideo, poster, filled, total, mode });  // resolves when she taps to continue
//   reveal.destroy();
// mode: "reveal" (the bars she has lit) | "progress" (bar `filled` lights now) | "unlock" (the win: big finale)
//   | "cheer" (she passed a test that wins no new prize: every bar lit and a small party, no lock opening).
// owned: true = she already has this prize: its lock is drawn open from the start and nothing new is promised.
// part: 0 to 1 = how full her next star already is (right answers she gave before): it fills with gold from the bottom.
// quick: true = the stage appears at once, curtains already open (the big show plays once per prize; TUTOR-02).
// wrapped: true = the prize is wrapped up with a sleeping moon (her meter is full, her test opens on a later day).
// The win is only ever "unlock", and it is never quick or wrapped.
// road: { at, from? } = the whole road under the stage (TUTOR-04): her stars, a moon (a night's sleep), the challenge, the
// prize, and her marker at `at` ("stars" = her next star | "moon" | "challenge" | "prize"), gliding there from `from`.
// The button shows where it goes: a star (to work), the challenge, a house (home: true, or the moon), or Play on the win.
// Without a road the meter is the bars and a lock. prizeIcon: the prize's picture on the road.
// spots: { right, of } = her next star as spots, one a right answer (contract 91), under the road. needsLesson: only a lesson lights it.
// next: "tomorrow" | "rest" | "making" | "lesson" | "check" | "more" = the end of a round: the golden screen shows her result
//   instead of the prize: round { right, asked } as marks, the right ones flying into her spots (before -> spots), then her door as it is now.
// won: true = that round won today's star: it stays gold on her door, and her marker rests on it.
// Until the prize is hers a padlock hangs on its picture, so it never looks like something to play now.
// The same ceremony works for any prize (game, outfit, pet) by swapping the data. Pictures and motion only:
// the prize name is used for screen readers, never drawn. No white flashes: every light is a warm, slow glow.

const HERE = new URL(".", import.meta.url);
const DEFAULT_SOUNDS = {
  drumroll: new URL("sfx/drumroll.mp3", HERE).href,
  curtain: new URL("sfx/curtain.mp3", HERE).href,
  fanfare: new URL("sfx/fanfare.mp3", HERE).href,
  chime: new URL("sfx/chime.mp3", HERE).href,
  finale: new URL("sfx/finale.mp3", HERE).href,
};
const GAIN = { drumroll: 0.8, curtain: 0.9, fanfare: 0.85, chime: 1.6, finale: 0.9 };
const NEXT = ["tomorrow", "rest", "making", "lesson", "check", "more"];
const MODES = ["reveal", "progress", "unlock", "cheer"];
const log = (action, result = "") => console.log(` 🎮 [prize-reveal] [${action}] ${result}`);

const CSS = `
.pr-root { position: fixed; inset: 0; z-index: 9000; overflow: hidden; background: #07030a; opacity: 0; cursor: default;
  font-family: ui-rounded, "SF Pro Rounded", system-ui, sans-serif; user-select: none; -webkit-user-select: none; -webkit-tap-highlight-color: transparent; }
.pr-root * { box-sizing: border-box; }
.pr-back { position: absolute; inset: 0; background:
  radial-gradient(ellipse 60% 55% at 50% 42%, #3a1430 0%, #1c0918 45%, #07030a 100%); }
.pr-has-spots .pr-screen { width: min(60vw, calc(40vh * 16 / 9)); }
.pr-has-spots .pr-lights { bottom: 4vh; }
.pr-spots { display: flex; align-items: center; justify-content: center; gap: 1.2vh; }
.pr-spots i { position: relative; width: 4.6vh; height: 4.6vh; border-radius: 50%; overflow: hidden; background: #2a1a2a; box-shadow: 0 0 0 .4vh #fff1c4; }
.pr-spots i b { position: absolute; left: 0; right: 0; bottom: 0; height: 0; background: linear-gradient(#dcff8a, #8fdc1e); transition: height .25s ease-out; }
.pr-spots .pr-goal, .pr-spots img { width: 7.5vh; height: 7.5vh; margin-left: .8vh; } .pr-spots .pr-goal .star { fill: #2a1a2a; stroke: #fff1c4; stroke-width: 1; stroke-linejoin: round; transition: fill .3s; } .pr-spots .pr-goal.lit .star { fill: #ffd04a; }
.pr-result { position: relative; width: 100%; height: 100%; border-radius: 1.4vh; background: radial-gradient(circle at 40% 40%, #43245f, #1c0d2c); display: flex; align-items: center; justify-content: space-evenly; }
.pr-result .pr-did { display: flex; flex-direction: column; align-items: center; gap: 3.6vh; } .pr-result .pr-did:empty { display: none; }
.pr-paper { display: grid; grid-template-columns: repeat(5, 4.2vh); gap: 1.1vh 2vh; padding: 2vh 3vh 1.6vh 4.6vh; rotate: -2deg; border-radius: .6vh; box-shadow: 0 .6vh 1.4vh #0008;
  background: linear-gradient(90deg, #0000 3vh, #f2a7a7 3vh calc(3vh + 2px), #0000 calc(3vh + 2px)), repeating-linear-gradient(#fffdf4 0 5.1vh, #c9d8ea 5.1vh calc(5.1vh + 2px)); }
.pr-paper svg, .pr-fly svg { display: block; width: 4.2vh; height: 4.2vh; }
.pr-screen > .pr-lock { position: absolute; right: 2.4vh; bottom: 2.4vh; margin: 0; filter: drop-shadow(0 .3vh .8vh #000c); } .pr-screen > .pr-lock .body { fill: #ffbf3a; stroke: #fff1c4; }
.pr-next { height: 64%; opacity: 0; } .pr-next svg { height: 100%; display: block; }
.pr-floor { position: absolute; left: 0; right: 0; bottom: 0; height: 17vh; background:
  linear-gradient(#2a140c, #4a2414 30%, #1b0b06); box-shadow: 0 -2px 0 #c9922f, 0 -6px 18px #0008; }
.pr-floor::after { content: ""; position: absolute; inset: 0; background:
  repeating-linear-gradient(90deg, transparent 0 11vw, #0000002e 11vw calc(11vw + 2px)); }
.pr-lights { position: absolute; left: 6vw; right: 6vw; bottom: 13.5vh; display: flex; justify-content: space-between; z-index: 6; pointer-events: none; }
.pr-bulb { width: 3.2vh; height: 1.6vh; border-radius: 50%; background: #5b3a1c; box-shadow: none; opacity: .5; }
.pr-bulb.on { background: radial-gradient(circle at 50% 40%, #fff6d8, #ffc560 55%, #d27a1c); opacity: 1;
  box-shadow: 0 0 1.2vh .3vh #ffbf5a99, 0 -3vh 6vh 1vh #ffb24a33; transition: opacity .4s, box-shadow .4s; }
.pr-spot { position: absolute; left: 50%; top: -8vh; width: 84vw; height: 112vh; translate: -50% 0; opacity: 0; pointer-events: none; z-index: 1;
  clip-path: polygon(44% 0, 56% 0, 100% 100%, 0 100%);
  background: linear-gradient(#ffe7b24d, #ffd98a26 55%, #ffd27a0d); }
.pr-pool { position: absolute; left: 50%; bottom: 4vh; width: 70vw; height: 14vh; translate: -50% 0; border-radius: 50%; opacity: 0; z-index: 1;
  background: radial-gradient(ellipse at center, #ffd98a55, #ffd98a00 70%); pointer-events: none; }
.pr-rays { position: absolute; left: 50%; top: 40%; width: 160vmax; height: 160vmax; margin: -80vmax 0 0 -80vmax; opacity: 0; z-index: 1; pointer-events: none;
  background: repeating-conic-gradient(from 0deg, #ffcf5a2e 0deg 7deg, #ffcf5a00 7deg 18deg);
  -webkit-mask: radial-gradient(circle, #000 0%, #0000 55%); mask: radial-gradient(circle, #000 0%, #0000 55%); }
.pr-center { position: absolute; left: 0; right: 0; top: 12vh; bottom: 3vh; display: flex; flex-direction: column; align-items: center; gap: 3.2vh; z-index: 2; }
.pr-screen { position: relative; width: min(60vw, calc(48vh * 16 / 9)); aspect-ratio: 16 / 9; border-radius: 2.2vh; padding: 1.1vh;
  background: linear-gradient(135deg, #ffe39a, #c98a22 40%, #ffe7a6 60%, #a86a14); box-shadow: 0 0 0 .4vh #5a3208, 0 2vh 5vh #000a; }
.pr-screen video, .pr-screen img, .pr-screen .pr-wrap { display: block; width: 100%; height: 100%; object-fit: cover; border-radius: 1.4vh; background: #120a12; }
.pr-wrap .moon { transform-box: fill-box; transform-origin: 50% 50%; animation: prMoon 4.5s ease-in-out infinite; }
@keyframes prMoon { 50% { transform: scale(1.06) rotate(-5deg); } }
@media (prefers-reduced-motion: reduce) { .pr-wrap .moon { animation: none; } }
.pr-glow { position: absolute; inset: -12vh -10vw; opacity: 0; z-index: -1; pointer-events: none;
  background: radial-gradient(ellipse closest-side, #ffcf5a70, #ffcf5a2a 60%, #ffcf5a00); }
.pr-meter { display: flex; align-items: center; gap: 1.6vh; opacity: 0; }
.pr-bar { position: relative; width: clamp(56px, 11vh, 110px); height: clamp(30px, 6.2vh, 54px); border-radius: 99px; display: grid; place-items: center;
  background: #2a1a2a; box-shadow: inset 0 .4vh .8vh #0009, 0 0 0 .35vh #6b4a2c; }
.pr-bar svg { width: 55%; height: 75%; }
.pr-bar .star { fill: #4a3446; transition: fill .3s; }
.pr-bar.lit { background: linear-gradient(#ffe9a3, #ffbf3a 55%, #e08a12); box-shadow: inset 0 -.4vh .6vh #b8650a, 0 0 0 .35vh #fff1c4, 0 0 2.4vh .4vh #ffc24a99; }
.pr-bar.lit .star { fill: #fffbe9; }
.pr-bar .pr-part { position: absolute; clip-path: inset(100% 0 0 0); transition: clip-path 1.2s ease-out; } .pr-bar .pr-part .star, .pr-road .pr-bar .pr-part .star { fill: #ffd04a; stroke: none; }
.pr-bar.lit .pr-part { display: none; }
.pr-ring { position: absolute; inset: -2.5vh; border-radius: 50%; opacity: 0; pointer-events: none;
  background: radial-gradient(closest-side, #ffe08a00 55%, #ffd76acc 70%, #ffd76a00); }
.pr-lock { width: clamp(44px, 8.5vh, 84px); height: clamp(44px, 8.5vh, 84px); margin-left: .6vh; }
.pr-lock .shackle { transform-box: fill-box; transform-origin: 85% 100%; transition: transform .5s cubic-bezier(.3,1.8,.5,1); }
.pr-lock.open .shackle { transform: translate(18%, -18%) rotate(-28deg); }
.pr-lock .body { fill: #4a3446; stroke: #6b4a2c; transition: fill .4s; }
.pr-lock.open .body { fill: #ffbf3a; stroke: #fff1c4; }
.pr-road { gap: 0; margin-top: 9vh; position: relative; }
.pr-road .pr-dash { width: 2.6vw; height: .6vh; background: repeating-linear-gradient(90deg, #c9922f 0 .7vw, #0000 .7vw 1.3vw); opacity: .55; }
.pr-road .pr-bar, .pr-stop { width: clamp(50px, 9.5vh, 96px); height: clamp(50px, 9.5vh, 96px); }
.pr-road .pr-bar { background: none; box-shadow: none; }
.pr-road .pr-bar svg { width: 100%; height: 100%; overflow: visible; }
.pr-road .pr-bar .star { fill: #2a1a2a; stroke: #7a5a3c; stroke-width: 1; stroke-linejoin: round; }
.pr-road .pr-bar.lit .star { fill: #ffd04a; stroke: #fff1c4; filter: drop-shadow(0 0 1.1px #ffc24a); }
.pr-stop { position: relative; border-radius: 50%; display: grid; place-items: center; background: #2a1a2a; box-shadow: 0 0 0 .4vh #7a5a3c; transition: background .4s, box-shadow .4s; }
.pr-stop svg { width: 62%; height: 62%; }
.pr-stop .ink { fill: #7a5a3c; transition: fill .4s; } .pr-stop .tick { stroke: #2a1a2a; fill: none; stroke-width: 2; transition: stroke .4s; }
.pr-stop.moon.on { background: #27346e; box-shadow: 0 0 0 .4vh #ffe9a3, 0 0 2.4vh .3vh #8aa0ff66; } .pr-stop.moon.on .ink { fill: #ffe9a3; }
.pr-stop.challenge.on { background: #5b1f52; box-shadow: 0 0 0 .5vh #ff5fb8, 0 0 2.6vh .5vh #ff5fb866; } .pr-stop.challenge.on .ink { fill: #fff; } .pr-stop.challenge.on .tick { stroke: #ff5fb8; }
.pr-stop.prize { width: clamp(64px, 12.5vh, 124px); height: clamp(64px, 12.5vh, 124px); border-radius: 2.4vh; box-shadow: 0 0 0 .5vh #ffcf4a; color: #ffcf4a; font-size: clamp(38px, 8vh, 80px); line-height: 1; }
.pr-stop.prize.on { background: linear-gradient(#ffe9a3, #ffbf3a); color: #3a2400; box-shadow: 0 0 0 .5vh #fff, 0 0 4vh 1vh #ffc24a99; }
.pr-kid { position: absolute; left: 0; bottom: calc(100% + .6vh); width: 7vh; height: 9.5vh; margin-left: -3.5vh; pointer-events: none; }
.pr-kid svg { width: 100%; height: 100%; animation: prKid 1.6s ease-in-out infinite; filter: drop-shadow(0 .4vh .6vh #0008); }
@keyframes prKid { 50% { transform: translateY(-1vh); } }
@media (prefers-reduced-motion: reduce) { .pr-kid svg { animation: none; } }
.pr-go { position: absolute; right: 5vw; bottom: 5vh; width: clamp(84px, 17vh, 150px); height: clamp(84px, 17vh, 150px); border-radius: 50%; border: 0; cursor: pointer; z-index: 8;
  background: radial-gradient(circle at 40% 32%, #fff3c4, #ffc23a 55%, #d9800e); box-shadow: 0 1vh 0 #8a4a06, 0 0 3vh 1vh #ffc24a66;
  display: grid; place-items: center; opacity: 0; pointer-events: none; padding: 0; }
.pr-go svg { width: 50%; height: 50%; margin-left: 8%; }
.pr-go.show { pointer-events: auto; }
/* With a road the right-hand corner is her companion's place, so the button sits above it. */
.pr-go.up { right: 4vw; bottom: auto; top: 36vh; }
.pr-go.play { width: clamp(110px, 23vh, 210px); height: clamp(110px, 23vh, 210px); top: 32vh; background: #35d07f; box-shadow: 0 0 0 .8vh #fff, 0 0 5vh 1.5vh #35d07f88; }
.pr-go.home svg, .pr-go.star svg, .pr-go.challenge svg { margin-left: 0; width: 58%; height: 58%; }
.pr-go.star .star, .pr-go.challenge .ink { fill: #fffbe9; stroke: #b8650a; stroke-width: 1; stroke-linejoin: round; } .pr-go.challenge .tick { stroke: #b8650a; fill: none; stroke-width: 2; }
.pr-door-art .star { fill: #ffd04a; stroke: #fffbe9; stroke-width: 1; } .pr-door-art .ink { fill: #ffe9a3; } .pr-door-art.lit .ink { fill: #fff; } .pr-door-art .tick { stroke: #ff5fb8; fill: none; stroke-width: 2; }
.pr-curtains { position: absolute; inset: 0; z-index: 4; pointer-events: none; }
.pr-curtain { position: absolute; top: 0; bottom: 0; width: 51%; will-change: transform; backface-visibility: hidden;
  background:
    linear-gradient(#0000 0%, #0000 82%, #00000059 100%),
    linear-gradient(#00000080, #0000 22%),
    repeating-linear-gradient(90deg, #4c0510 0, #7c0b18 1.6%, #b8192a 3.4%, #d8344a 4.1%, #a5131f 5.2%, #6a0814 6.8%, #4c0510 8%); }
.pr-curtain::after { content: ""; position: absolute; left: 0; right: 0; bottom: 0; height: 3.4vh;
  background: linear-gradient(#ffe7a0, #d39a2a 30%, #0000 31%), repeating-linear-gradient(90deg, #f1bd4a 0 .5vh, #9b6412 .5vh .8vh);
  -webkit-mask: linear-gradient(#000 30%, #000c 100%); mask: linear-gradient(#000 30%, #000c 100%); }
.pr-curtain.l { left: 0; transform-origin: 0 0; box-shadow: inset -1.4vh 0 2vh #00000070; }
.pr-curtain.r { right: 0; transform-origin: 100% 0; box-shadow: inset 1.4vh 0 2vh #00000070; }
.pr-valance { position: absolute; left: 0; top: 0; width: 100%; height: 15vh; z-index: 5; pointer-events: none; filter: drop-shadow(0 1vh 1.2vh #000a); }
.pr-beam { position: absolute; bottom: 12vh; width: 26vw; height: 110vh; opacity: 0; z-index: 5; pointer-events: none; transform-origin: 50% 100%;
  clip-path: polygon(46% 100%, 54% 100%, 100% 0, 0 0);
  background: linear-gradient(to top, #ffd98a40, #ffd98a00 85%); }
.pr-beam.a { left: 4vw; } .pr-beam.b { right: 4vw; }
.pr-confetti { position: absolute; inset: 0; z-index: 7; pointer-events: none; }
@media (prefers-reduced-motion: reduce) { .pr-rays { display: none; } }
`;

const VALANCE_SVG = (() => {
  const swags = 6, w = 1000, h = 150;
  let d = `M0 0H${w}V40`;
  for (let i = swags - 1; i >= 0; i--) { const x0 = ((i + 1) * w) / swags, x1 = (i * w) / swags; d += ` Q${(x0 + x1) / 2} ${h - 18} ${x1} 40`; }
  d += "Z";
  let trim = "M0 40";
  for (let i = 0; i < swags; i++) { const x0 = (i * w) / swags, x1 = ((i + 1) * w) / swags; trim += ` Q${(x0 + x1) / 2} ${h - 18} ${x1} 40`; }
  const tassels = Array.from({ length: swags + 1 }, (_, i) => {
    const x = (i * w) / swags;
    return `<g transform="translate(${x} 36)"><circle r="9" fill="url(#prGold)"/><path d="M-7 6 L7 6 L10 40 L-10 40Z" fill="url(#prGold)"/><path d="M-10 40h20" stroke="#8a5a10" stroke-width="3"/></g>`;
  }).join("");
  return `<svg class="pr-valance" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">
    <defs>
      <linearGradient id="prVel" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5a0812"/><stop offset=".55" stop-color="#b3192a"/><stop offset="1" stop-color="#6a0a16"/></linearGradient>
      <linearGradient id="prGold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff0b8"/><stop offset=".5" stop-color="#e2a83a"/><stop offset="1" stop-color="#9b6412"/></linearGradient>
    </defs>
    <path d="${d}" fill="url(#prVel)"/>
    <path d="${trim}" fill="none" stroke="url(#prGold)" stroke-width="7"/>
    <rect x="0" y="0" width="${w}" height="14" fill="url(#prGold)"/>
    ${tassels}
  </svg>`;
})();

const STAR = `<svg viewBox="0 0 24 24" aria-hidden="true"><path class="star" d="M12 2.5l2.9 6 6.6.8-4.9 4.5 1.3 6.5L12 17l-5.9 3.3 1.3-6.5L2.5 9.3l6.6-.8z"/></svg>`;
const LOCK = `<svg class="pr-lock" viewBox="0 0 64 64" aria-hidden="true">
  <path class="shackle" d="M20 30V20a12 12 0 0 1 24 0v10" fill="none" stroke="#c9922f" stroke-width="7" stroke-linecap="round"/>
  <rect class="body" x="10" y="28" width="44" height="30" rx="8" stroke-width="4"/>
  <circle cx="32" cy="41" r="4.5" fill="#1c0918"/><rect x="30" y="43" width="4" height="8" rx="2" fill="#1c0918"/></svg>`;
// The wrapped prize: night-blue paper, a gold ribbon, and a sleeping moon on the bow. No words.
const WRAP = `<svg class="pr-wrap" viewBox="0 0 320 180" preserveAspectRatio="none" aria-hidden="true">
  <rect width="320" height="180" fill="#2f436e"/>
  <g fill="#3a5183"><circle cx="40" cy="30" r="3"/><circle cx="95" cy="140" r="3"/><circle cx="250" cy="36" r="3"/><circle cx="285" cy="130" r="3"/><circle cx="70" cy="88" r="2"/><circle cx="235" cy="150" r="2"/></g>
  <rect x="146" width="28" height="180" fill="#e2a83a"/><rect y="76" width="320" height="28" fill="#e2a83a"/>
  <rect x="146" width="6" height="180" fill="#fff0b8" opacity=".6"/><rect y="76" width="320" height="6" fill="#fff0b8" opacity=".6"/>
  <circle cx="160" cy="90" r="46" fill="#1c2647" stroke="#e2a83a" stroke-width="4"/>
  <path class="moon" d="M172 58 A34 34 0 1 0 190 112 A27 27 0 1 1 172 58Z" fill="#ffe9a3"/>
</svg>`;
const GO = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15a1 1 0 0 0 1.5.86l12.2-7.5a1 1 0 0 0 0-1.72L8.5 3.64A1 1 0 0 0 7 4.5z" fill="#fffbe9" stroke="#b8650a" stroke-width="1.2" stroke-linejoin="round"/></svg>`;

const HOME = `<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M6 24 L24 8 L42 24" fill="none" stroke="#fffbe9" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/><path d="M12 22 V40 H36 V22" fill="#fffbe9" stroke="#b8650a" stroke-width="1.5" stroke-linejoin="round"/><rect x="20" y="28" width="8" height="12" rx="2" fill="#8a4a06"/></svg>`;
const MOON = `<svg viewBox="0 0 24 24" aria-hidden="true"><path class="ink" d="M14 2.5A9.8 9.8 0 1 0 21 16.5 8 8 0 1 1 14 2.5Z"/></svg>`;
const LIST = `<svg viewBox="0 0 24 24" aria-hidden="true"><rect class="ink" x="4" y="1.5" width="16" height="21" rx="2"/>${[6, 12, 18].map((y) => `<path class="tick" d="M8 ${y}l2.2 2 4.6-4.4"/>`).join("")}</svg>`;
const KID = `<svg viewBox="0 0 44 60" aria-hidden="true"><path d="M8 36h28L22 58z" fill="#7dffb0"/><circle cx="22" cy="21" r="20" fill="#7dffb0"/><circle cx="15" cy="18" r="3" fill="#123"/><circle cx="29" cy="18" r="3" fill="#123"/><path d="M13 26q9 9 18 0" stroke="#123" stroke-width="3" fill="none" stroke-linecap="round"/></svg>`;
/** The right ones first, then the ones that were not: marked like schoolwork, a green tick or a small calm grey cross. */
const MARK = (right) => right ? `<svg data-mark="right" viewBox="0 0 24 24"><path d="M4 13l5.500 6L20 5" fill="none" stroke="#2f9e44" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>` : `<svg data-mark="missed" viewBox="0 0 24 24"><path d="M8 8l8 8M16 8l-8 8" fill="none" stroke="#a3a9b3" stroke-width="2.400" stroke-linecap="round"/></svg>`;
const WAITING = new URL("hourglass.svg", HERE).href, INVITE = (spelling) => new URL(spelling ? "door-spelling.svg" : "door-math.svg", HERE).href;
const spotRow = (spots, needsLesson) => `<div class="pr-spots">${spots ? `${Array.from({ length: spots.of }, (_, i) => `<i data-spot="${i}"><b></b></i>`).join("")}${STAR.replace("<svg", '<svg class="pr-goal"')}` : needsLesson ? `${PAGE}${STAR.replace("<svg", '<svg class="pr-goal"')}` : ""}</div>`;
/** A lesson page, still. */
const PAGE = `<svg class="pr-goal" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="1.500" width="16" height="21" rx="2" fill="#fffdf4" stroke="#5ec8f2"/><path d="M7.500 7h9" stroke="#5ec8f2" stroke-width="3" stroke-linecap="round"/><path d="M7.500 14h9M7.500 17h9M7.500 20h5" stroke="#7b9cc4" stroke-width="1.500" stroke-linecap="round"/></svg>`;
/** Her door as she will find it: a pencil or a ruler (or what is behind it), an hourglass while her lesson is made, or asleep under the moon (beside the star she won today). A picture, not a button: it never glows. */
function doorNow(next, spelling, won) {
  const lit = next === "more" || next === "lesson" || next === "check", making = next === "making", [frame, door] = making ? ["#6d7683", "#a9b1bb"] : !lit ? ["#3a3352", "#554c74"] : spelling ? ["#b83f2a", "#ff7a59"] : ["#5a3399", "#7b4fd6"];
  const on = (art, x, y, size) => art.replace("<svg", `<svg x="${x}" y="${y}" width="${size}" height="${size}"`);
  const art = making ? `<image href="${WAITING}" x="19" y="42" width="62" height="62"/>` : next === "lesson" ? on(PAGE, 22, 44, 56) : next === "check" ? on(LIST, 24, 46, 52) : lit ? `<image href="${INVITE(spelling)}" x="19" y="42" width="62" height="62"/>` : won ? `<g data-won-star="">${on(STAR, 25, 26, 50)}</g>${on(MOON, 32, 80, 36)}` : on(MOON, 24, 44, 52);
  return `<svg viewBox="0 0 100 160" data-next="${next}" aria-hidden="true"><path d="M6 158V52Q6 6 50 6 94 6 94 52V158Z" fill="${frame}"/><path d="M14 158V54Q14 14 50 14 86 14 86 54V158Z" fill="${lit ? "#ffd77a" : frame}"/><path d="M20 158V56Q20 20 50 20 80 20 80 56V158Z" fill="${door}"/><circle cx="71" cy="118" r="4.500" fill="#ffd34d"/><g class="pr-door-art ${lit ? "lit" : ""}">${art}</g></svg>`;
}
const PLACES = ["stars", "moon", "challenge", "prize"];

export function normalize(data) {
  const total = Math.max(1, Math.min(12, Math.round(Number(data?.total) || 3)));
  let mode = MODES.includes(data?.mode) ? data.mode : "reveal";
  let filled = Math.max(0, Math.min(total, Math.round(Number(data?.filled) || 0)));
  if (mode === "unlock" || mode === "cheer") filled = total;
  if (mode === "progress" && filled === 0) { log("data", `progress with filled=0 -> reveal`); mode = "reveal"; }
  const sources = Array.isArray(data?.previewVideo) ? data.previewVideo : data?.previewVideo ? [data.previewVideo] : [];
  const win = mode === "unlock";
  const part = filled < total ? Math.max(0, Math.min(1, Number(data?.part) || 0)) : 0;
  const road = PLACES.includes(data?.road?.at) ? { at: data.road.at, ...(PLACES.includes(data.road.from) ? { from: data.road.from } : {}) } : null;
  const count = (raw) => { const of = Math.min(12, Math.round(Number(raw?.of ?? raw?.asked) || 0)); return of > 0 ? { right: Math.max(0, Math.min(of, Number(raw.right) || 0)), of } : null; };
  const did = count(data?.round);
  return { spots: count(data?.spots), before: count(data?.before), round: did && { right: did.right, asked: did.of }, next: NEXT.includes(data?.next) ? data.next : null, needsLesson: data?.needsLesson === true, won: data?.won === true, spelling: data?.subject === "spelling",
    part, road, home: data?.home === true, prizeIcon: String(data?.prizeIcon || "🎁"), prizeName: String(data?.prizeName || "prize"), sources, poster: data?.poster || "", total, filled, mode, quick: data?.quick === true && !win,
    wrapped: data?.wrapped === true && !win && mode !== "cheer", owned: data?.owned === true && !win };
}

export function createPrizeReveal(host = document.body, options = {}) {
  const soundUrls = { ...DEFAULT_SOUNDS, ...(options.sounds || {}) };
  const onStats = options.onStats || null;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!document.getElementById("pr-style")) {
    const style = document.createElement("style");
    style.id = "pr-style"; style.textContent = CSS;
    document.head.appendChild(style);
  }

  // ---- sound: decoded once, played from saved files only ----
  let ctx = null;
  const buffers = {};
  const live = new Set();
  function audio() {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    return ctx;
  }
  const loading = Promise.all(Object.entries(soundUrls).map(async ([name, url]) => {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      buffers[name] = await audio().decodeAudioData(await res.arrayBuffer());
    } catch (err) { log("sound", `load failed ${name}: ${err.message}`); }
  })).then(() => log("sound", `loaded ${Object.keys(buffers).length}/${Object.keys(soundUrls).length}`));
  function sfx(name) {
    const buf = buffers[name];
    if (!buf || !ctx) { log("sound", `skip ${name} (not loaded)`); return; }
    const src = ctx.createBufferSource(); const gain = ctx.createGain();
    gain.gain.value = GAIN[name] ?? 1;
    src.buffer = buf; src.connect(gain).connect(ctx.destination);
    src.onended = () => live.delete(src);
    live.add(src); src.start();
  }
  function stopSounds() { live.forEach((s) => { try { s.stop(); } catch (err) { log("sound", `stop failed: ${err.message}`); } }); live.clear(); }

  // ---- one run at a time: timers + animations are tracked so a replay cancels cleanly ----
  let run = null;
  let pending = null;
  let gone = false; // she left while the stage was still getting ready: it must not start after that
  function teardown(reason) {
    if (!run) return;
    run.timers.forEach(clearTimeout);
    run.anims.forEach((a) => a.cancel());
    cancelAnimationFrame(run.raf); cancelAnimationFrame(run.confettiRaf);
    stopSounds();
    run.root.remove();
    removeEventListener("keydown", run.onKey);
    if (run.resolve) run.resolve({ continued: false, reason });
    log("run", `ended (${reason})`);
    run = null;
  }

  async function play(input) {
    teardown("replaced");
    const data = normalize(input);
    const c = audio();
    if (c.state !== "running") await c.resume().catch((err) => log("sound", `resume failed: ${err.message}`));
    await loading;

    const root = document.createElement("div");
    root.className = "pr-root";
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-label", `${data.prizeName}: ${data.filled} of ${data.total}`);
    const hasSpots = Boolean(data.spots || data.needsLesson);
    const video = data.next ? `<div class="pr-result"><div class="pr-did">${data.round ? `<div class="pr-paper">${Array.from({ length: data.round.asked }, (_, i) => MARK(i < data.round.right)).join("")}</div>` : ""}${hasSpots ? spotRow(data.spots, data.needsLesson) : ""}</div><div class="pr-next">${doorNow(data.next, data.spelling, data.won)}</div></div>` : data.wrapped ? WRAP : data.sources.length
      ? `<video muted loop playsinline preload="auto" ${data.poster ? `poster="${data.poster}"` : ""}>${data.sources.map((s) => `<source src="${typeof s === "string" ? s : s.src}"${typeof s === "object" && s.type ? ` type="${s.type}"` : ""}>`).join("")}</video>`
      : `<img src="${data.poster}" alt="">`;
    const bars = Array.from({ length: data.total }, (_, i) => `<div class="pr-bar" data-i="${i}">${STAR}${i === data.filled && data.part ? STAR.replace("<svg", '<svg class="pr-part"') : ""}<i class="pr-ring"></i></div>`).join("");
    const road = data.road;
    const dash = '<i class="pr-dash"></i>';
    const meter = !road ? `<div class="pr-meter">${bars}${LOCK}</div>` : `<div class="pr-meter pr-road" data-at="${road.at}">${bars.replaceAll('<div class="pr-bar"', `${dash}<div class="pr-bar"`).slice(dash.length)}${dash}<div class="pr-stop moon">${MOON}</div>${dash}<div class="pr-stop challenge">${LIST}</div>${dash}<div class="pr-stop prize"><span></span></div><div class="pr-kid">${KID}</div></div>`;
    const goes = !road || data.mode === "unlock" ? "play" : data.home || road.at === "moon" ? "home" : road.at === "stars" ? "star" : "challenge";
    const goLook = road ? ` up ${goes}` : "";
    root.innerHTML = `
      <div class="pr-back"></div><div class="pr-rays"></div><div class="pr-spot"></div><div class="pr-pool"></div><div class="pr-floor"></div>
      <div class="pr-center"><div class="pr-screen"><div class="pr-glow"></div>${video}${road && !data.next && !data.wrapped && !data.owned && data.mode !== "unlock" && data.mode !== "cheer" ? LOCK : ""}</div>${meter}${hasSpots && !data.next ? spotRow(data.spots, data.needsLesson) : ""}</div>
      <div class="pr-curtains"><div class="pr-curtain l"></div><div class="pr-curtain r"></div></div>
      ${VALANCE_SVG}
      <div class="pr-beam a"></div><div class="pr-beam b"></div>
      <div class="pr-lights">${'<i class="pr-bulb"></i>'.repeat(11)}</div>
      <canvas class="pr-confetti"></canvas>
      <button class="pr-go${goLook}" aria-label="${data.mode === "unlock" && road ? "play" : "continue"}">${{ play: GO, home: HOME, star: STAR, challenge: LIST }[goes]}</button>`;
    root.classList.toggle("pr-has-spots", hasSpots && !data.next);
    host.appendChild(root);
    const $ = (s) => root.querySelector(s);
    const $$ = (s) => [...root.querySelectorAll(s)];
    const barEls = $$(".pr-bar");
    const preLit = road?.at === "prize" || (road?.from === "challenge" && road.at !== "stars") ? data.total : data.mode === "reveal" ? data.filled : data.filled - 1; // bars already lit before tonight's bar
    barEls.forEach((b, i) => b.classList.toggle("lit", i < preLit));
    const fillSpots = (right) => $$(".pr-spots i b").forEach((b, i) => { b.style.height = `${Math.round(Math.max(0, Math.min(1, right - i)) * 100)}%`; });
    const had = data.next && data.before ? data.before.right : data.spots?.right ?? 0;
    fillSpots(had);
    if (data.owned) $(".pr-lock")?.classList.add("open"); // already hers: the lock is open before anything plays

    // warm the video decoder while the stage is still invisible, so its first-frame stall never lands mid-animation
    const v = $(".pr-screen video");
    const token = (pending = {});
    if (v && data.quick) v.play().catch((err) => log("video", `play failed: ${err.message}`)); // the stage shows at once
    else if (v) {
      const t = performance.now();
      const playing = new Promise((r) => v.addEventListener("playing", r, { once: true }));
      v.play().catch((err) => log("video", `play failed: ${err.message}`));
      await Promise.race([playing, new Promise((r) => setTimeout(r, 1500))]);
      log("video", `warm in ${Math.round(performance.now() - t)} ms`);
    }
    if (gone || pending !== token) { root.remove(); return { continued: false, reason: "replaced" }; }

    const me = { root, timers: [], anims: [], raf: 0, confettiRaf: 0, resolve: null, onKey: null, frames: [], data };
    run = me;
    const at = (sec, fn) => me.timers.push(setTimeout(() => { if (run === me) fn(); }, sec * 1000));
    const anim = (el, frames, opts) => { if (!el) return null; const a = el.animate(frames, { fill: "forwards", ...opts }); me.anims.push(a); return a; };
    log("run", `start mode=${data.mode} ${data.filled}/${data.total} prize=${data.prizeName} quick=${data.quick} wrapped=${data.wrapped} owned=${data.owned}`);

    // frame-rate probe for the whole ceremony (owner sees it in stats; console gets a summary)
    const t0 = performance.now();
    let last = t0;
    const tick = (now) => {
      me.frames.push({ t: now - t0, dt: now - last }); last = now;
      if (me.frames.length < 20000) me.raf = requestAnimationFrame(tick); // guard: ~5 min at 60 fps
    };
    me.raf = requestAnimationFrame(tick);
    me.stats = (from = 0, to = Infinity) => {
      const f = me.frames.filter((x) => x.t >= from * 1000 && x.t <= to * 1000).slice(1);
      if (!f.length) return null;
      const span = f[f.length - 1].t - f[0].t + f[0].dt;
      const sorted = f.map((x) => x.dt).sort((a, b) => a - b);
      return { fps: +(f.length / (span / 1000)).toFixed(1), p95ms: +sorted[Math.floor(sorted.length * 0.95)].toFixed(1),
        maxMs: +sorted[sorted.length - 1].toFixed(1), slowFrames: sorted.filter((d) => d > 25).length, frames: f.length,
        hitches: f.filter((x) => x.dt > 50).map((x) => `${(x.t / 1000).toFixed(2)}s:${Math.round(x.dt)}ms`) };
    };

    // 1. lights down: stage fades in from the dim
    anim(root, [{ opacity: 0 }, { opacity: 1 }], { duration: data.quick ? 250 : 700, easing: "ease-out" });
    const bulbs = $$(".pr-bulb");
    bulbs.forEach((b, i) => (data.quick ? b.classList.add("on") : at(0.35 + Math.abs(i - 5) * 0.09, () => b.classList.add("on"))));

    // The road: each stop she has reached is bright, and her marker stands on the one she is at.
    const stops = { moon: $(".pr-stop.moon"), challenge: $(".pr-stop.challenge"), prize: $(".pr-stop.prize") };
    const kid = $(".pr-kid");
    const reach = (at) => PLACES.slice(1).forEach((name, i) => stops[name].classList.toggle("on", i + 1 <= PLACES.indexOf(at)));
    const spot = (at, star) => { const el = at === "stars" ? barEls[Math.min(star, data.total - 1)] : stops[at]; return el.offsetLeft + el.offsetWidth / 2; };
    let here = 0;
    const mine = data.won && road?.at === "stars" ? data.filled - 1 : data.filled; // after a win she stands on the star she just won
    if (road) {
      stops.prize.firstElementChild.textContent = data.prizeIcon;
      const lighting = data.mode === "progress"; // tonight's star lights first, then the marker moves on
      const from = road.from ?? (lighting ? "stars" : road.at);
      reach(from);
      here = spot(from, lighting ? data.filled - 1 : data.filled);
      kid.style.transform = `translateX(${here}px)`;
      kid.dataset.star = String(mine);
    }
    /** The marker glides to where she is now; the stops she has reached light as it arrives. */
    function glide(at0) {
      at(at0, () => {
        const to = spot(road.at, mine);
        if (to !== here) anim(kid, [{ transform: `translateX(${here}px)` }, { transform: `translateX(${to}px)` }], { duration: reduce ? 1 : 1000, easing: "ease-in-out" });
        at(to === here || reduce ? 0 : 0.9, () => { reach(road.at); log("road", `at=${road.at} stars=${data.filled}/${data.total}`); });
      });
    }

    // 2. drumroll: curtains breathe, two soft beams sweep across them
    const L = $(".pr-curtain.l"), R = $(".pr-curtain.r");
    if (data.quick) {
      // The stage at once: curtains already open, lights on, her meter in place. No drumroll, no fanfare.
      const opened = [{ transform: "skewX(0deg) scaleX(0.17)" }, { transform: "skewX(0deg) scaleX(0.17)" }];
      anim(L, reduce ? [{ opacity: 0 }, { opacity: 0 }] : opened, { duration: 1 });
      anim(R, reduce ? [{ opacity: 0 }, { opacity: 0 }] : opened, { duration: 1 });
      for (const [sel, opacity] of [[".pr-spot", 1], [".pr-pool", 1], [".pr-glow", 0.55], [".pr-meter", 1]]) anim($(sel), [{ opacity }, { opacity }], { duration: 1 });
    }
    if (!data.quick) at(0.45, () => {
      sfx("drumroll");
      if (!reduce) {
        anim(L, [{ transform: "skewX(0deg) scaleX(1)" }, { transform: "skewX(0.6deg) scaleX(0.992)" }, { transform: "skewX(0deg) scaleX(1)" }], { duration: 760, iterations: 4, easing: "ease-in-out", fill: "none" });
        anim(R, [{ transform: "skewX(0deg) scaleX(1)" }, { transform: "skewX(-0.6deg) scaleX(0.992)" }, { transform: "skewX(0deg) scaleX(1)" }], { duration: 760, iterations: 4, easing: "ease-in-out", fill: "none", delay: 120 });
        anim($(".pr-beam.a"), [{ opacity: 0, transform: "rotate(-24deg)" }, { opacity: 1, transform: "rotate(18deg)", offset: 0.45 }, { opacity: 1, transform: "rotate(-10deg)", offset: 0.8 }, { opacity: 0, transform: "rotate(6deg)" }], { duration: 3200, easing: "ease-in-out" });
        anim($(".pr-beam.b"), [{ opacity: 0, transform: "rotate(24deg)" }, { opacity: 1, transform: "rotate(-18deg)", offset: 0.45 }, { opacity: 1, transform: "rotate(10deg)", offset: 0.8 }, { opacity: 0, transform: "rotate(-6deg)" }], { duration: 3200, easing: "ease-in-out" });
      }
    });

    // 3. curtains sweep open with weight and swing; spotlight + fanfare
    const OPEN = data.quick ? 0 : 3.6;
    if (!data.quick) at(OPEN - 0.15, () => sfx("curtain"));
    // the clip has been playing behind the closed curtains; rewind so it starts as they part
    if (!data.quick) at(OPEN, () => {
      if (v) v.currentTime = 0;
      if (reduce) {
        anim(L, [{ opacity: 1 }, { opacity: 0 }], { duration: 700 });
        anim(R, [{ opacity: 1 }, { opacity: 0 }], { duration: 700 });
      } else {
        const swing = (s) => [
          { transform: "skewX(0deg) scaleX(1)", easing: "cubic-bezier(.5,0,.6,.4)" },
          { transform: `skewX(${0.5 * s}deg) scaleX(0.97)`, offset: 0.1, easing: "cubic-bezier(.3,.3,.4,1)" },
          { transform: `skewX(${5 * s}deg) scaleX(0.42)`, offset: 0.5, easing: "cubic-bezier(.3,.6,.4,1)" },
          { transform: `skewX(${-2.2 * s}deg) scaleX(0.15)`, offset: 0.76, easing: "ease-in-out" },
          { transform: `skewX(${1 * s}deg) scaleX(0.185)`, offset: 0.89, easing: "ease-in-out" },
          { transform: "skewX(0deg) scaleX(0.17)" },
        ];
        anim(L, swing(1), { duration: 1900 });
        anim(R, swing(-1), { duration: 1900 });
      }
      anim($(".pr-spot"), [{ opacity: 0 }, { opacity: 1 }], { duration: 900, delay: 350, easing: "ease-out" });
      anim($(".pr-pool"), [{ opacity: 0 }, { opacity: 1 }], { duration: 900, delay: 350, easing: "ease-out" });
      anim($(".pr-screen"), [{ transform: "scale(.9)" }, { transform: "scale(1.02)", offset: 0.7 }, { transform: "scale(1)" }], { duration: 1400, easing: "ease-out" });
      anim($(".pr-glow"), [{ opacity: 0 }, { opacity: 1 }, { opacity: 0.55 }], { duration: 1800, delay: 400, easing: "ease-out" });
    });
    if (!data.quick) at(OPEN + 0.35, () => sfx("fanfare"));
    // a clip that has its own sound is heard once the fanfare has rung; the others are silent files (owner, 2026-12-28)
    if (v && !data.quick) at(OPEN + 1.8, () => { v.volume = 0.45; v.muted = false; });

    // 4. prize meter rises under the screen
    const METER = data.quick ? 0 : OPEN + 1.5;
    at(METER, () => {
      if (!data.quick) anim($(".pr-meter"), [{ opacity: 0, transform: "translateY(3vh)" }, { opacity: 1, transform: "translateY(0)" }], { duration: 500, easing: "cubic-bezier(.3,1.4,.5,1)" });
      if (data.mode === "reveal") {
        // nothing lit yet: the first empty bar breathes so she sees where her next star goes
        const next = barEls[data.filled];
        if (next) at(0.6, () => anim(next, [{ transform: "scale(1)" }, { transform: "scale(1.12)" }, { transform: "scale(1)" }], { duration: 900, iterations: 3, easing: "ease-in-out", fill: "none" }));
      }
    });

    // 5. tonight's bar lights (progress + unlock)
    // The end of a round: her right answers fly into the spots one by one, then the star, then what comes next.
    const gained = data.next && data.spots ? Math.max(0, data.spots.right - had) : 0, flights = Math.ceil(gained), EACH = 0.28;
    for (let n = 0; n < flights; n++) at(METER + 0.7 + n * EACH, () => {
      const from = $$('[data-mark="right"]')[n], to = $$(".pr-spots i")[Math.min(data.spots.of - 1, Math.floor(had + n))], land = () => { fillSpots(Math.min(data.spots.right, had + n + 1)); sfx("chime"); };
      if (!from || !to || reduce) { land(); return; }
      const a = from.getBoundingClientRect(), b = to.getBoundingClientRect(), dot = document.createElement("div");
      dot.className = "pr-fly"; dot.innerHTML = MARK(true).replace(' data-mark="right"', ""); dot.style.cssText = `position:fixed;left:${a.left}px;top:${a.top}px;width:${a.width}px;height:${a.height}px;z-index:7;pointer-events:none`; root.appendChild(dot);
      anim(dot, [{ transform: "translate(0,0)" }, { transform: `translate(${b.left - a.left}px,${b.top - a.top}px)` }], { duration: 420, easing: "ease-in" });
      at(0.42, () => { dot.remove(); land(); });
    });
    const LANDED = METER + 0.7 + flights * EACH + (flights ? 0.4 : 0);
    if (data.next) {
      if (data.spots && data.spots.right >= data.spots.of) at(LANDED, () => $(".pr-spots .pr-goal")?.classList.add("lit"));
      const NEXT_AT = LANDED + (data.mode === "progress" ? 1.3 : 0.3);
      at(NEXT_AT, () => { anim($(".pr-next"), [{ opacity: 0, transform: "scale(.5)" }, { opacity: 1, transform: "scale(1.08)", offset: 0.7 }, { opacity: 1, transform: "scale(1)" }], { duration: 600, easing: "ease-out" }); log("next", `${data.next} right=${data.round?.right ?? "-"} asked=${data.round?.asked ?? "-"} spots=${had}->${data.spots?.right ?? "-"}`); });
    }
    const LIGHT = data.next ? LANDED + 0.2 : METER + (data.quick ? 0.6 : 0.9);
    function lightBar(i, at0) {
      const b = barEls[i];
      at(at0, () => {
        sfx("chime");
        b.classList.add("lit");
        anim(b, [{ transform: "scale(1)" }, { transform: "scale(1.35)", offset: 0.35 }, { transform: "scale(.94)", offset: 0.7 }, { transform: "scale(1)" }], { duration: 700, easing: "ease-out" });
        anim(b.querySelector(".pr-ring"), [{ opacity: 0.9, transform: "scale(1)" }, { opacity: 0, transform: "scale(1.8)" }], { duration: 750, easing: "ease-out" });
        sparkle(b);
      });
    }
    // What she already earned toward her next star rises in it (the star's shape spans 10% to 85% of its box).
    if (data.part) at(LIGHT, () => { $(".pr-part").style.clipPath = `inset(${(85 - 75 * data.part).toFixed(1)}% 0 0 0)`; log("part", `next star ${Math.round(data.part * 100)}% full`); });
    if (data.mode !== "reveal" && preLit < data.total) lightBar(data.filled - 1, LIGHT);

    // 6. unlock: lock opens, finale, confetti, rays
    let goAt = data.quick ? (data.mode === "reveal" ? 0.4 : LIGHT + 1.0) : data.mode === "reveal" ? METER + 2.2 : LIGHT + 1.4;
    if (road) { const g = data.mode === "progress" ? LIGHT + 0.7 : METER + 0.5; glide(g); if (data.mode === "progress" || road.from) goAt = Math.max(goAt, g + 1.2); }
    if (data.next) goAt = Math.max(goAt, LANDED + (data.mode === "progress" ? 2.0 : 1.0)); // never before she has seen what comes next
    // The cheer is the same party without the lock: she passed, and no prize changes hands.
    if (data.mode === "unlock" || data.mode === "cheer") {
      const FIN = LIGHT + 0.8;
      at(FIN, () => {
        sfx("finale");
        if (data.mode === "unlock") {
          $(".pr-lock")?.classList.add("open");
          anim($(".pr-lock") ?? stops.prize, [{ transform: "scale(1) rotate(0)" }, { transform: "scale(1.5) rotate(-8deg)", offset: 0.4 }, { transform: "scale(1.2) rotate(4deg)", offset: 0.7 }, { transform: "scale(1.25) rotate(0)" }], { duration: 900, easing: "ease-out" });
        }
        barEls.forEach((b, i) => anim(b, [{ transform: "translateY(0)" }, { transform: "translateY(-2.2vh)" }, { transform: "translateY(0)" }], { duration: 520, delay: i * 110, iterations: 2, easing: "ease-in-out", fill: "none" }));
        anim($(".pr-rays"), [{ opacity: 0, transform: "rotate(0deg)" }, { opacity: 1, transform: "rotate(25deg)", offset: 0.2 }, { opacity: 1, transform: "rotate(120deg)" }], { duration: 9000, easing: "linear" });
        anim($(".pr-screen"), [{ transform: "scale(1)" }, { transform: "scale(1.07)" }, { transform: "scale(1.04)" }], { duration: 900, easing: "cubic-bezier(.3,1.5,.5,1)" });
        anim($(".pr-glow"), [{ opacity: 0.55 }, { opacity: 1 }], { duration: 600 });
        bulbs.forEach((b, i) => anim(b, [{ opacity: 1 }, { opacity: 0.45 }, { opacity: 1 }], { duration: 400, delay: i * 60, iterations: 6, fill: "none" }));
        confetti(root.querySelector(".pr-confetti"), me);
      });
      goAt = FIN + 2.6;
    }

    // 7. continue: big picture button, then tap anywhere works too
    return new Promise((resolve) => {
      me.resolve = resolve;
      let ready = false;
      const go = $(".pr-go");
      at(goAt, () => {
        ready = true;
        go.classList.add("show");
        anim(go, [{ opacity: 0, transform: "scale(.4)" }, { opacity: 1, transform: "scale(1.1)", offset: 0.7 }, { opacity: 1, transform: "scale(1)" }], { duration: 500, easing: "ease-out" });
        at(0.6, () => anim(go, [{ transform: "scale(1)" }, { transform: "scale(1.08)" }, { transform: "scale(1)" }], { duration: 1100, iterations: 60, easing: "ease-in-out", fill: "none" }));
        log("run", `continue ready at ${goAt.toFixed(1)} s`);
      });
      const finish = (how) => {
        if (!ready || run !== me) return;
        ready = false;
        const stats = { all: me.stats(), curtainOpen: me.stats(OPEN, OPEN + 1.9) };
        log("fps", `all ${JSON.stringify(stats.all)} curtain ${JSON.stringify(stats.curtainOpen)}`);
        if (onStats) onStats(stats);
        log("run", `continue via ${how}`);
        if (data.quick) {
          // the quick stage just fades away
          anim(root, [{ opacity: 1 }, { opacity: 0 }], { duration: 250, easing: "ease-in" });
          at(0.27, () => { me.resolve = null; teardown("continued"); resolve({ continued: true, stats }); });
          return;
        }
        // close: curtains swing shut, lights down, then the stage fades away
        const close = (s) => [{ transform: "skewX(0deg) scaleX(0.17)" }, { transform: `skewX(${-2 * s}deg) scaleX(0.7)`, offset: 0.6 }, { transform: "skewX(0deg) scaleX(1)" }];
        anim(L, reduce ? [{ opacity: 0 }, { opacity: 1 }] : close(1), { duration: 800, easing: "ease-in-out" });
        anim(R, reduce ? [{ opacity: 0 }, { opacity: 1 }] : close(-1), { duration: 800, easing: "ease-in-out" });
        anim(go, [{ opacity: 1 }, { opacity: 0 }], { duration: 250 });
        at(0.75, () => anim(root, [{ opacity: 1 }, { opacity: 0 }], { duration: 450, easing: "ease-in" }));
        at(1.25, () => { me.resolve = null; teardown("continued"); resolve({ continued: true, stats }); });
      };
      // The win has one thing to do, so only its Play button does it (a stray tap must not start the game).
      const playOnly = Boolean(road) && data.mode === "unlock";
      (playOnly ? go : root).addEventListener("pointerdown", () => finish("tap"));
      me.onKey = (e) => { if (e.key === "Enter" || e.key === " ") finish("key"); };
      addEventListener("keydown", me.onKey);
    });
  }

  function sparkle(el) {
    const r = el.getBoundingClientRect();
    const host = run?.root; if (!host) return;
    for (let i = 0; i < 10; i++) {
      const s = document.createElement("i");
      const a = (i / 10) * Math.PI * 2, d = 40 + Math.random() * 40;
      s.style.cssText = `position:absolute;left:${r.left + r.width / 2}px;top:${r.top + r.height / 2}px;width:10px;height:10px;margin:-5px;border-radius:50%;z-index:7;pointer-events:none;background:radial-gradient(circle,#fff7d6,#ffc24a 60%,#ffc24a00 70%)`;
      host.appendChild(s);
      const a1 = s.animate([{ transform: "translate(0,0) scale(1)", opacity: 1 }, { transform: `translate(${Math.cos(a) * d}px,${Math.sin(a) * d}px) scale(.2)`, opacity: 0 }], { duration: 650 + Math.random() * 250, easing: "cubic-bezier(.2,.8,.4,1)", fill: "forwards" });
      run.anims.push(a1);
    }
  }

  function confetti(canvas, me) {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const W = canvas.clientWidth, H = canvas.clientHeight;
    canvas.width = W * dpr; canvas.height = H * dpr;
    const g = canvas.getContext("2d"); g.scale(dpr, dpr);
    const colors = ["#ffcf4a", "#ff7fa8", "#7fd6ff", "#b49bff", "#5cc98a", "#ff9a3c"];
    // two cannons from the wings, then a slow rain from the top
    const bits = Array.from({ length: 220 }, (_, i) => {
      const w = 7 + Math.random() * 7, h = 4 + Math.random() * 5, rot = Math.random() * 6, vr = (Math.random() - 0.5) * 0.3, c = colors[i % colors.length];
      if (i < 110) {
        const fromLeft = i % 2 === 0;
        return { x: fromLeft ? -10 : W + 10, y: H * (0.55 + Math.random() * 0.3), vx: (fromLeft ? 1 : -1) * (4 + Math.random() * 7), vy: -(9 + Math.random() * 8), w, h, rot, vr, c, delay: Math.random() * 0.4, drag: 0.99, g: 18 };
      }
      return { x: Math.random() * W, y: -20 - Math.random() * 60, vx: (Math.random() - 0.5) * 1.5, vy: 1 + Math.random() * 2, w, h, rot, vr, c, delay: 0.3 + Math.random() * 2.2, drag: 0.995, g: 1.2 };
    });
    let tPrev = performance.now(), age = 0, guard = 0;
    const step = (now) => {
      const dt = Math.min(0.05, (now - tPrev) / 1000); tPrev = now; age += dt;
      g.clearRect(0, 0, W, H);
      let alive = 0;
      for (const b of bits) {
        if (age < b.delay) { alive++; continue; }
        b.vy = Math.min(b.vy + b.g * dt, b.g < 5 ? 3.2 : 99); b.vx *= b.drag; b.x += Math.sin((age + b.delay) * 3) * 0.4; b.x += b.vx * dt * 60; b.y += b.vy * dt * 60; b.rot += b.vr;
        if (b.y > H + 20) continue;
        alive++;
        g.save(); g.translate(b.x, b.y); g.rotate(b.rot); g.fillStyle = b.c; g.fillRect(-b.w / 2, -b.h / 2, b.w, b.h * Math.abs(Math.cos(b.rot * 2))); g.restore();
      }
      // exit: every piece has fallen off screen, or 8 s / 1000 frames have passed
      if (alive && age < 8 && ++guard < 1000 && run === me) me.confettiRaf = requestAnimationFrame(step);
      else { g.clearRect(0, 0, W, H); log("confetti", `done after ${age.toFixed(1)} s`); }
    };
    me.confettiRaf = requestAnimationFrame(step);
  }

  return {
    play,
    ready: loading,
    stats: () => (run ? { all: run.stats(), curtainOpen: run.stats(3.6, 5.5) } : null),
    destroy() { gone = true; teardown("destroyed"); if (ctx) ctx.close().catch((err) => log("sound", `close failed: ${err.message}`)); },
  };
}
