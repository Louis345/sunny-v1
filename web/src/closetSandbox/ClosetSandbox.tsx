/**
 * SANDBOX ONLY: a clickable demo of the wardrobe revamp closet, for the owner's design feedback. Never merged to
 * main, never deployed to the kiosk. Coins, purchases, looks and chests are local make-believe; no chart writes.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { COMPANION_MANIFEST, type CompanionManifestEntry } from "../companion/companions.generated";
import type { WardrobeSelection } from "../lib/wardrobeStore";
import { ClosetStage, type AccessoryColours } from "./ClosetStage";
import { Book, Check, Chest, Coin, Heart, Mic, Plus, ShapeIcon, Snow, Sparkle, Speaker, Store, Back, Cross, Sword } from "./icons";
import { SeasonBook } from "./SeasonBook";
import { bookState as bookStateOf, releasedToStore, spreadOf, type BookPage, type BookState } from "./seasonBookRules";
import ledgerJson from "./sandboxLedger.json";
import { closetSfx, STORE_MUSIC, type StoreMusic } from "./closetSfx";
import { getCompanionTalkAudioContextCtor, streamCompanionTalk } from "../utils/companionTalkStream";
import { useClosetConversation } from "./useClosetConversation";
import { Cashier } from "./Cashier";
import { CASHIER_IDS, type CashierCue, type CashierId } from "./cashierRoster";
import { EMOTE_PAIRINGS, pickAnimation, STUB_REACTION, isSandboxEmote, type BodyEffect, type SandboxEmote } from "./sandboxEmotes";
import "./closetSandbox.css";

type Tier = "common" | "rare" | "epic" | "legendary";
type Slot = "clothes" | "head";
type LedgerItem = {
  id: string; name: string; slot: Slot; shape: string; colour: string; tier: Tier; price: number;
  season: string | null; source?: string; styleTags: string[];
  look: { outfitId: "sleeveless-dress" | "comet-hoodie" | "constellation-blazer"; tint: string } | { accessoryId: "crown" | "cat-ears" | "halo"; colours?: AccessoryColours };
};
type LedgerGame = { id: string; name: string; shape: string; colour: string; tier: Tier };
type Taste = { loves: string[]; dislikes: string[]; source: string; since: string };
const ledger = ledgerJson as unknown as {
  tiers: Record<Tier, { colour: string; rank: number }>;
  items: LedgerItem[];
  games: LedgerGame[];
  child: { coins: number; owned: string[]; dropped: string[] };
  book: { pages: BookPage[] };
  companions: Record<string, { taste: Taste; wishes: string[] }>;
  chests: { normal: { hitChance: number; gameChance: number; tiers: Partial<Record<Tier, number>> }; bossQuest: { legendaryStart: number; legendaryStep: number } };
};
const ITEMS = new Map(ledger.items.map((item) => [item.id, item]));
/** Season-book items: the Studio's newest. Each must drop from her board before the store sells it. */
const BOOK_PAGE = new Map(ledger.book.pages.flatMap((page) => page.items.map((id) => [id, page] as const)));
const ROSTER: CompanionManifestEntry[] = ["elli", "matilda", "princess"]
  .map((id) => COMPANION_MANIFEST.find((entry) => entry.id === id))
  .filter((entry): entry is CompanionManifestEntry => Boolean(entry));

type Wearing = { clothes?: string; head?: string };
type SavedLook = { id: string; clothes?: string; head?: string; picture: string };
type Particle = { id: number; effect: BodyEffect; seed: number };
type ChestRun = { kind: "normal" | "boss"; phase: "rattle" | "open"; result?: { type: "item"; item: LedgerItem } | { type: "game"; game: LedgerGame } | { type: "miss" } };
/** One of her turns, for the dev latency readout. Times run from the end of the child's speech (or the send). */
type TalkTurn = {
  seq: number; heard: string | null; event: string | null; said: string; emote: SandboxEmote | null;
  sttMs: number | null; firstWordMs: number | null; firstAudioMs: number | null; totalMs: number | null;
  state: "waiting" | "speaking" | "done" | "stopped" | "failed";
};
/** The talk path's no-child id (the stage showroom's own): no girl's record is read or written by these tests. */
const TALK_CHILD_ID = "showroom";
/** Quick taps collapse into one turn about the last one. */
const EVENT_SETTLE_MS = 350;

const log = (component: string, action: string, result: string, detail = "") =>
  console.log(` 🎮 [${component}] [${action}] [${result}]${detail ? ` ${detail}` : ""}`);

const LOOKS_KEY = "closet-sandbox-looks-v1";
const sameLook = (a: { clothes?: string; head?: string }, b: { clothes?: string; head?: string }) => a.clothes === b.clothes && a.head === b.head;
function readLooks(): Record<string, SavedLook[]> {
  try {
    const stored = JSON.parse(localStorage.getItem(LOOKS_KEY) ?? "{}") as Record<string, SavedLook[]>;
    // Older sandbox builds let the same look be saved many times; keep the newest copy of each.
    return Object.fromEntries(Object.entries(stored).map(([id, rows]) => [id, rows.filter((row, index) => rows.findIndex((other) => sameLook(other, row)) === index)]));
  } catch (error: unknown) {
    log("closet", "looks-read", "failed", String(error));
    return {};
  }
}
function writeLooks(looks: Record<string, SavedLook[]>): void {
  try {
    localStorage.setItem(LOOKS_KEY, JSON.stringify(looks));
  } catch (error: unknown) {
    log("closet", "looks-write", "failed", String(error));
  }
}

function lookFor(wearing: Wearing): WardrobeSelection {
  const clothes = wearing.clothes ? ITEMS.get(wearing.clothes) : undefined;
  const head = wearing.head ? ITEMS.get(wearing.head) : undefined;
  const selection: WardrobeSelection = { accessoryId: "none", outfitId: "none" };
  if (clothes && "outfitId" in clothes.look) {
    selection.outfitId = clothes.look.outfitId;
    selection.outfitMaterialVariant = { id: clothes.id, tint: clothes.look.tint };
  }
  if (head && "accessoryId" in head.look) selection.accessoryId = head.look.accessoryId;
  return selection;
}

/** Sandbox-only colourways of the three fitted accessory shapes (a silver crown, fox ears…). */
function headColoursFor(wearing: Wearing): AccessoryColours | undefined {
  const head = wearing.head ? ITEMS.get(wearing.head) : undefined;
  return head && "accessoryId" in head.look ? head.look.colours : undefined;
}

const secs = (ms: number | null) => (ms === null ? "–" : `${(ms / 1000).toFixed(2)}s`);

function pickWeighted<T>(rows: { value: T; weight: number }[]): T | undefined {
  const total = rows.reduce((sum, row) => sum + row.weight, 0);
  let roll = Math.random() * total;
  for (const row of rows) {
    roll -= row.weight;
    if (roll <= 0) return row.value;
  }
  return rows.at(-1)?.value;
}

/** The layout is drawn for a 1470 × 860 kiosk. FIT_H > 860 zooms out a little; the frame then stretches to
 * fill the whole window, and the right-hand side (chests, looks, shelf) follows the right edge. */
const DESIGN_W = 1470;
const DESIGN_H = 860;
const FIT_H = 940;
const MIN_W = 1380;

export function ClosetSandbox() {
  const [companionId, setCompanionId] = useState("elli");
  const companion = ROSTER.find((entry) => entry.id === companionId) ?? ROSTER[0];
  const [coins, setCoins] = useState(ledger.child.coins);
  const [owned, setOwned] = useState(() => new Set(ledger.child.owned));
  const [dropped, setDropped] = useState(() => new Set(ledger.child.dropped));
  const [bookOpen, setBookOpen] = useState(false);
  const [bookSpread, setBookSpread] = useState(0);
  const [justDropped, setJustDropped] = useState<string | null>(null);
  /** Two barriers (owner and family, 12/7): a book item drops first, then the store sells it. */
  const released = useCallback((item: LedgerItem) => releasedToStore(item.id, ledger.book.pages, dropped), [dropped]);
  const bookState = useCallback((id: string): BookState => bookStateOf(id, owned, dropped), [owned, dropped]);
  /** Only items no one can buy at all are null-priced: a Boss item outside the book. A book item, once dropped, sells. */
  const forSale = (item: LedgerItem) => item.source !== "boss_quest" || BOOK_PAGE.has(item.id);
  const seed = ledger.companions[companion.id];
  // One wish at a time: the first of her wishes the child does not own yet.
  const persona = { taste: seed.taste, wish: seed.wishes.find((id) => !owned.has(id)) ?? "" };
  const [ownedGames, setOwnedGames] = useState<string[]>([]);
  const [wearingBy, setWearingBy] = useState<Record<string, Wearing>>({ elli: { clothes: "teal-ribbon-dress" }, matilda: { clothes: "sleeveless-dress" }, princess: { head: "star-halo" } });
  const wearing = wearingBy[companion.id] ?? {};
  // Try-ons are kept per slot, so trying a crown keeps the dress she is trying (owner bug 12/6: "I clicked the
  // crown and it changed her entire uniform"). `trial` is the one the buy button is for: the last one tapped.
  const [trials, setTrials] = useState<Wearing>({});
  const [trial, setTrial] = useState<string | null>(null);
  const clearTrials = useCallback(() => { setTrials({}); setTrial(null); }, []);
  const [tab, setTab] = useState<Slot>("clothes");
  const [looks, setLooks] = useState<Record<string, SavedLook[]>>(readLooks);
  const [muted, setMuted] = useState(false);
  // Live talk is on: the owner tests her agency and latency here (2026-12-06, paid calls approved for this).
  const [talkLive, setTalkLive] = useState(true);
  const [turns, setTurns] = useState<TalkTurn[]>([]);
  const [force, setForce] = useState<"auto" | "hit" | "miss" | "game">("auto");
  const [bossMisses, setBossMisses] = useState(0);
  const [chest, setChest] = useState<ChestRun | null>(null);
  const [particles, setParticles] = useState<Particle[]>([]);
  const [bodyClass, setBodyClass] = useState("");
  const [thinking, setThinking] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [showWish, setShowWish] = useState(false);
  const [stageState, setStageState] = useState<"loading" | "ready" | "fallback">("loading");
  const [newLookId, setNewLookId] = useState<string | null>(null);
  const [buyShake, setBuyShake] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [ownerLog, setOwnerLog] = useState<string[]>([]);
  const [lastPrompt, setLastPrompt] = useState("");
  const [typed, setTyped] = useState("");
  const [fit, setFit] = useState({ scale: 1, w: DESIGN_W, h: DESIGN_H });
  const [view, setView] = useState<"closet" | "store">("closet");
  const [cashierId, setCashierId] = useState<CashierId>("hikari");
  const [cashierCue, setCashierCue] = useState<CashierCue | null>(null);
  const [music, setMusic] = useState<StoreMusic>("cart");
  const [storeVisited, setStoreVisited] = useState(false);
  const mountRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<ClosetStage | null>(null);
  const idRef = useRef(1);
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  closetSfx.muted = muted;

  const note = useCallback((line: string) => setOwnerLog((rows) => [`${new Date().toLocaleTimeString()} ${line}`, ...rows].slice(0, 40)), []);

  // Fill the window edge to edge, zoomed out a little from the kiosk size.
  useEffect(() => {
    const refit = () => {
      const scale = Math.min(window.innerHeight / FIT_H, window.innerWidth / MIN_W);
      // A hidden or collapsed window reports zero size; keep the last fit instead of dividing by zero.
      if (!(scale > 0)) return;
      setFit({ scale, w: window.innerWidth / scale, h: window.innerHeight / scale });
    };
    refit();
    window.addEventListener("resize", refit);
    return () => window.removeEventListener("resize", refit);
  }, []);

  useEffect(() => {
    if (!mountRef.current) return;
    const stage = new ClosetStage(mountRef.current);
    stageRef.current = stage;
    (window as unknown as { __closetStage?: ClosetStage }).__closetStage = stage;
    return () => {
      stage.dispose();
      stageRef.current = null;
    };
  }, []);

  const shownWearing: Wearing = useMemo(() => {
    return { ...wearing, ...Object.fromEntries(Object.entries(trials).filter(([, id]) => id)) };
  }, [wearing, trials]);
  const lookKey = `${companion.id}|${shownWearing.clothes ?? "-"}|${shownWearing.head ?? "-"}`;

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    setStageState("loading");
    stage.show(companion, lookFor(shownWearing), false, headColoursFor(shownWearing))
      .then((result) => { if (result !== "stale") setStageState(result); })
      .catch((error: unknown) => {
        console.error(" 🎮 [closet-sandbox] [look] [failed]", error);
        setStageState("fallback");
      });
    // lookKey captures companion + look.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lookKey]);

  // ---------- emotes ----------
  /** `move`: false keeps her face and sparkles but skips the body animation. Dressing and buying use that:
   * a dance on every outfit change got annoying (owner, 12/6). */
  const playEmote = useCallback((emote: SandboxEmote, source: string, move = true) => {
    const pairing = EMOTE_PAIRINGS[emote];
    stageRef.current?.setFace(pairing.face, pairing.faceWeight, 2600);
    const picked = move ? pickAnimation(emote) : null;
    // The stage refuses a new move while she is mid-move (cutting in looks unnatural); her face and sparkles still show.
    const animation = picked && stageRef.current?.playAnimation(picked) ? picked : null;
    if (move && (pairing.effect === "bounce" || pairing.effect === "shake-flash")) {
      setBodyClass(`is-${pairing.effect}`);
      window.setTimeout(() => setBodyClass(""), 1300);
    }
    if (pairing.effect !== "none") {
      const id = idRef.current++;
      setParticles((rows) => [...rows, { id, effect: pairing.effect, seed: Math.random() }]);
      window.setTimeout(() => setParticles((rows) => rows.filter((row) => row.id !== id)), 2600);
    }
    log("closet-emote", emote, "shown", `effect=${pairing.effect} face=${pairing.face} move=${animation ?? "-"} source=${source}`);
  }, []);

  // ---------- facts for her model (owner 2026-12-06: facts only, her opinions are her own) ----------
  const closetFacts = useCallback((event?: string) => {
    const wish = ITEMS.get(persona.wish);
    const name = (id?: string) => (id ? ITEMS.get(id)?.name ?? null : null);
    const fact = (item: LedgerItem) => ({
      name: item.name, slot: item.slot, colour: item.colour, tier: item.tier,
      price: forSale(item) ? item.price : null, owned: owned.has(item.id), styleTags: item.styleTags,
      ...(item.season ? { season: item.season } : {}),
      ...(BOOK_PAGE.has(item.id) ? { book: { page: BOOK_PAGE.get(item.id)!.name, dropped: dropped.has(item.id) } } : {}),
    });
    return {
      screen: bookOpen ? "book" : view,
      coins,
      wearing: { clothes: name(wearing.clothes), head: name(wearing.head) },
      tryingOn: Object.values(trials).filter((id): id is string => Boolean(id)).map((id) => ITEMS.get(id)!.name),
      taste: { loves: persona.taste.loves, dislikes: persona.taste.dislikes },
      wish: wish ? { name: wish.name, colour: wish.colour, tier: wish.tier, price: forSale(wish) ? wish.price : null } : null,
      items: ledger.items.map(fact),
      ...(event ? { event } : {}),
    };
  }, [view, bookOpen, coins, wearing, trials, persona, owned, dropped]);

  /** One shared audio path: Sunny's PCM player → lip-sync analyser → mute gain → speakers. */
  const audioPathRef = useRef<{ ctx: AudioContext; analyser: AnalyserNode; gain: GainNode } | null>(null);
  const audioPath = useCallback(() => {
    if (!audioPathRef.current) {
      const Ctor = getCompanionTalkAudioContextCtor();
      if (!Ctor) return null;
      const ctx = new Ctor();
      const analyser = ctx.createAnalyser();
      const gain = ctx.createGain();
      analyser.connect(gain).connect(ctx.destination);
      audioPathRef.current = { ctx, analyser, gain };
    }
    const path = audioPathRef.current;
    if (path.ctx.state === "suspended") void path.ctx.resume().catch((error: unknown) => log("closet-talk", "audio", "resume-failed", String(error)));
    path.gain.gain.value = mutedRef.current ? 0 : 1;
    return path;
  }, []);
  useEffect(() => {
    if (audioPathRef.current) audioPathRef.current.gain.gain.value = muted ? 0 : 1;
  }, [muted]);

  const stopTurnRef = useRef<(() => void) | null>(null);
  /** Her words this turn and whether she has the floor, for barge-in and echo checks. */
  const herRef = useRef({ busy: false, words: "" });
  const turnSeqRef = useRef(0);
  const eventTimerRef = useRef<number | null>(null);

  /**
   * One turn of hers on Sunny's real streaming call path (/api/companions/:id/talk/stream, the kiosk's own): her
   * model answers from the closet facts and her persona; ElevenLabs speaks it. One voice at a time: a new turn stops
   * the one before. `heard` is the child's words; screen events send the event as a fact, not as her words.
   */
  const runTurn = useCallback(async (input: { event?: string; heard?: string; stubKey: string; speechEndAt?: number; heardAt?: number; shoppingEvent?: { type: "try_on_started"; itemId: string } }) => {
    const withMove = !input.stubKey.startsWith("wore:") && !input.stubKey.startsWith("bought:");
    const path = audioPath();
    if (!path) {
      log("closet-talk", "turn", "no-audio", "this browser has no AudioContext");
      return;
    }
    stopTurnRef.current?.();
    const seq = ++turnSeqRef.current;
    const facts = closetFacts(input.event);
    const payload = {
      childId: TALK_CHILD_ID,
      companionId: companion.id,
      question: input.heard ?? "(something just happened on the screen)",
      mode: "video_call",
      callSource: "dev_preview",
      relationshipState: "selected",
      showroomTheme: "crystal",
      closetFacts: facts,
      ...(input.shoppingEvent ? { shoppingEvent: input.shoppingEvent } : {}),
    };
    setLastPrompt(JSON.stringify(payload, null, 2));
    herRef.current = { busy: true, words: "" };
    const sentAt = performance.now();
    let firstWordAt: number | null = null;
    let firstAudioAt: number | null = null;
    let text = "";
    setThinking(true);
    const row: TalkTurn = { seq, heard: input.heard ?? null, event: input.event ?? null, said: "", sttMs: input.speechEndAt && input.heardAt ? Math.round(input.heardAt - input.speechEndAt) : null, firstWordMs: null, firstAudioMs: null, totalMs: null, emote: null, state: "waiting" };
    setTurns((rows) => [row, ...rows].slice(0, 6));
    const update = (patch: Partial<TalkTurn>) => setTurns((rows) => rows.map((r) => (r.seq === seq ? { ...r, ...patch } : r)));
    // Times run from the moment her words are needed: the end of the child's speech when she spoke, else the send.
    const from = input.speechEndAt ?? sentAt;
    log("closet-talk", "turn", "sent", `seq=${seq} companion=${companion.id} screen=${facts.screen} heard=${JSON.stringify(input.heard ?? null)} event=${JSON.stringify(input.event ?? null)}`);
    try {
      const result = await streamCompanionTalk({
        url: `/api/companions/${encodeURIComponent(companion.id)}/talk/stream`,
        payload,
        context: path.ctx,
        sink: path.analyser,
        onStart: (stop) => { stopTurnRef.current = stop; },
        onTextDelta: (delta) => {
          if (firstWordAt === null) {
            firstWordAt = performance.now();
            setThinking(false);
            update({ firstWordMs: Math.round(firstWordAt - from), state: "speaking" });
          }
          text += delta;
          herRef.current.words = text;
          update({ said: text });
        },
        onFirstAudio: () => {
          firstAudioAt = performance.now();
          const stage = stageRef.current;
          if (stage) { stage.analyser = path.analyser; stage.speaking = true; }
          setSpeaking(true);
          update({ firstAudioMs: Math.round(firstAudioAt - from) });
        },
      });
      setThinking(false);
      if (result.interrupted) {
        if (turnSeqRef.current === seq) herRef.current.busy = false;
        update({ state: "stopped" });
        log("closet-talk", "turn", "interrupted", `seq=${seq}`);
        return;
      }
      const said = result.data.text ?? text;
      const commanded = (result.data.companionCommands ?? [])
        .map((command) => (command && typeof command === "object" ? command as { type?: string; payload?: Record<string, unknown> } : {}))
        .find((command) => command.type === "emote" && isSandboxEmote(command.payload?.emote));
      const emote: SandboxEmote = commanded ? (commanded.payload!.emote as SandboxEmote) : STUB_REACTION[input.stubKey] ?? "neutral";
      playEmote(emote, commanded ? "model" : "stub-no-model-emote", withMove);
      const totalMs = Math.round(performance.now() - from);
      update({ said, emote, totalMs, state: "done" });
      log("closet-talk", "turn", "done", `seq=${seq} sttMs=${row.sttMs ?? "n/a"} firstWordMs=${firstWordAt !== null ? Math.round(firstWordAt - from) : "n/a"} firstAudioMs=${firstAudioAt !== null ? Math.round(firstAudioAt - from) : "n/a"} totalMs=${totalMs} serverFirstTokenMs=${result.data.latencySpans?.firstTokenMs ?? "n/a"} serverFirstAudioMs=${result.data.latencySpans?.firstAudioMs ?? "n/a"} emote=${emote} said=${JSON.stringify(said)}`);
      note(`${input.heard ? `child: "${input.heard}"` : `event: ${input.event}`} → [${emote}] ${said}`);
      void result.waitForPlaybackEnd().then(() => {
        if (turnSeqRef.current !== seq) return;
        herRef.current.busy = false;
        setSpeaking(false);
        const stage = stageRef.current;
        if (stage) { stage.speaking = false; stage.analyser = null; }
      });
    } catch (error: unknown) {
      herRef.current.busy = false;
      setThinking(false);
      setSpeaking(false);
      update({ state: "failed", said: String(error) });
      log("closet-talk", "turn", "failed", `seq=${seq} error=${String(error)}`);
      note(`talk failed: ${String(error)}`);
      playEmote(STUB_REACTION[input.stubKey] ?? "neutral", "stub-after-failure", withMove);
    }
  }, [audioPath, closetFacts, companion, playEmote, note]);

  /** A screen moment (a tap, a purchase). Live: she reacts on the real path; quick taps collapse into the last one. */
  const react = useCallback((event: string, stubKey: string, shoppingEvent?: { type: "try_on_started"; itemId: string }) => {
    const withMove = !stubKey.startsWith("wore:") && !stubKey.startsWith("bought:");
    if (!talkLive) {
      const stub = STUB_REACTION[stubKey] ?? "neutral";
      playEmote(stub, `stub:${stubKey}`, withMove);
      note(`event: ${event} → stub emote ${stub} (live talk off)`);
      return;
    }
    if (eventTimerRef.current) window.clearTimeout(eventTimerRef.current);
    eventTimerRef.current = window.setTimeout(() => { eventTimerRef.current = null; void runTurn({ event, stubKey, shoppingEvent }); }, EVENT_SETTLE_MS);
  }, [talkLive, playEmote, note, runTurn]);

  // ---------- closet actions ----------
  const tasteOf = (item: LedgerItem) =>
    item.styleTags.some((tag) => persona.taste.dislikes.includes(tag)) ? "disliked" : item.styleTags.some((tag) => persona.taste.loves.includes(tag)) ? "loved" : "other";

  const setWearing = (next: Wearing) => setWearingBy((rows) => ({ ...rows, [companion.id]: next }));

  const tapItem = (item: LedgerItem) => {
    if (chest) return;
    if (owned.has(item.id)) {
      const takingOff = wearing[item.slot] === item.id && !trials[item.slot];
      // Only this slot's try-on ends; a try-on in the other slot stays on her.
      setTrials((rows) => ({ ...rows, [item.slot]: undefined }));
      if (trial && ITEMS.get(trial)?.slot === item.slot) setTrial(null);
      setWearing({ ...wearing, [item.slot]: takingOff ? undefined : item.id });
      closetSfx.play(takingOff ? "take-off" : "wear");
      log("closet", takingOff ? "took-off" : "wore", "ok", `companion=${companion.id} item=${item.id}`);
      void react(takingOff ? `The child took the ${item.name} off you.` : `The child put the ${item.name} on you.`, takingOff ? "wore:other" : `wore:${tasteOf(item)}`);
      return;
    }
    setTrial(item.id);
    if (trials[item.slot] === item.id) return;
    setTrials((rows) => ({ ...rows, [item.slot]: item.id }));
    closetSfx.play("try-on");
    log("closet", "tried-on", "ok", `companion=${companion.id} item=${item.id} price=${item.price}`);
    void react(released(item)
      ? `The child is trying the ${item.name} on you. It is not owned yet; it costs ${item.price} coins and the child has ${coins}.`
      : `The child is trying the ${item.name} on you from the season book. It has not dropped yet, so it is not in the store and cannot be bought until it drops from the child's board.`, `wore:${tasteOf(item)}`);
  };

  const buyTrial = () => {
    const item = trial ? ITEMS.get(trial) : undefined;
    if (!item) return;
    if (!released(item)) {
      // Still in the book: it has to drop from her board first. The chest on the button says so.
      setBuyShake(true);
      window.setTimeout(() => setBuyShake(false), 600);
      closetSfx.play("cant-afford");
      log("closet-store", "bought", "not-dropped", `item=${item.id}`);
      return;
    }
    if (!forSale(item)) {
      // Boss and Quest items are earned, never sold; the sword on the button says where it comes from.
      setBuyShake(true);
      window.setTimeout(() => setBuyShake(false), 600);
      closetSfx.play("cant-afford");
      log("closet-store", "bought", "boss-only", `item=${item.id}`);
      return;
    }
    if (coins < item.price) {
      setBuyShake(true);
      window.setTimeout(() => setBuyShake(false), 600);
      closetSfx.play("cant-afford");
      log("closet", "bought", "refused", `item=${item.id} price=${item.price} coins=${coins}`);
      return;
    }
    setCoins((value) => value - item.price);
    closetSfx.play("buy", item.tier);
    if (view === "store") {
      closetSfx.play("register");
      setCashierCue((cue) => ({ move: "quick_formal_bow", n: (cue?.n ?? 0) + 1 }));
    }
    setOwned((rows) => new Set(rows).add(item.id));
    setWearing({ ...wearing, [item.slot]: item.id });
    const remaining = Object.entries(trials).find(([slot, id]) => slot !== item.slot && id)?.[1] ?? null;
    setTrials((rows) => ({ ...rows, [item.slot]: undefined }));
    setTrial(remaining);
    log("closet", "bought", "ok", `item=${item.id} price=${item.price} coins_left=${coins - item.price}`);
    void react(`The child bought the ${item.name} for ${item.price} coins${item.id === persona.wish ? " as a gift for you (it was your wish)" : ""} and put it on you.`, "bought:any");
  };

  const saveLook = () => {
    if (Object.values(trials).some(Boolean) || chest) {
      setBuyShake(true);
      window.setTimeout(() => setBuyShake(false), 600);
      closetSfx.play("cant-afford");
      return;
    }
    const existing = (looks[companion.id] ?? []).find((row) => sameLook(row, wearing));
    if (existing) {
      // Already saved: point at that card instead of making a copy.
      setNewLookId(existing.id);
      closetSfx.play("tab");
      window.setTimeout(() => setNewLookId(null), 1400);
      log("closet", "saved-look", "already-saved", `companion=${companion.id} look=${existing.id}`);
      return;
    }
    const picture = stageRef.current?.snapshot() ?? "";
    const look: SavedLook = { id: `look-${Date.now()}`, clothes: wearing.clothes, head: wearing.head, picture };
    const next = { ...looks, [companion.id]: [look, ...(looks[companion.id] ?? [])] };
    setLooks(next);
    writeLooks(next);
    setNewLookId(look.id);
    closetSfx.play("save-look");
    window.setTimeout(() => setNewLookId(null), 1400);
    log("closet", "saved-look", "ok", `companion=${companion.id} clothes=${look.clothes ?? "-"} head=${look.head ?? "-"}`);
    void react("The child saved your current look as a picture card.", "wore:loved");
  };

  const wearLook = (look: SavedLook) => {
    clearTrials();
    setWearing({ clothes: look.clothes, head: look.head });
    closetSfx.play("wear-look");
    log("closet", "wore-look", "ok", `companion=${companion.id} look=${look.id}`);
    void react("The child put a whole saved look on you.", "wore:loved");
  };
  const deleteLook = (look: SavedLook) => {
    const next = { ...looks, [companion.id]: (looks[companion.id] ?? []).filter((row) => row.id !== look.id) };
    setLooks(next);
    writeLooks(next);
    closetSfx.play("take-off");
    log("closet", "deleted-look", "ok", `look=${look.id}`);
  };

  // ---------- season book ----------
  const openBook = () => {
    setBookOpen(true);
    const wish = ITEMS.get(persona.wish);
    setBookSpread(wish && BOOK_PAGE.has(wish.id) ? spreadOf(ledger.book.pages, wish.id) : 0);
    closetSfx.play("wear-look");
    log("closet-book", "opened", "ok");
    void react("The child opened the season book with you.", "wore:loved");
  };
  const closeBook = () => {
    setBookOpen(false);
    closetSfx.play("tab");
    log("closet-book", "closed", "ok");
  };
  const turnBook = (spread: number) => {
    if (spread === bookSpread) return;
    setBookSpread(spread);
    closetSfx.play("tab");
    log("closet-book", "page", "turned", `spread=${spread}`);
  };
  /** DEV ONLY (owner drawer): stands in for a random drop from a finished node on her board. */
  const dropBookItem = (id?: string) => {
    const waiting = ledger.book.pages.flatMap((page) => page.items).filter((itemId) => !owned.has(itemId) && !dropped.has(itemId));
    const pick = id ?? waiting[Math.floor(Math.random() * waiting.length)];
    const item = pick ? ITEMS.get(pick) : undefined;
    if (!item || !waiting.includes(item.id)) { note("nothing left to drop"); return; }
    setDropped((rows) => new Set(rows).add(item.id));
    setJustDropped(item.id);
    window.setTimeout(() => setJustDropped((row) => (row === item.id ? null : row)), 1800);
    if (bookOpen) setBookSpread(spreadOf(ledger.book.pages, item.id));
    closetSfx.play("chest-hit", item.tier);
    log("closet-book", "dropped", "ok", `item=${item.id} page=${BOOK_PAGE.get(item.id)?.id} source=dev-control`);
    note(`dropped ${item.name} into the store`);
    void react(`The ${item.name} just dropped from a node the child finished on her board. It has left the season book's waiting list and is in the store now for ${item.price} coins; the child has ${coins}.${item.id === persona.wish ? " It is your wish." : ""}`, "chest:hit");
  };

  // ---------- back ----------
  const [backNudge, setBackNudge] = useState(false);
  const goBack = () => {
    if (view === "store" && bookOpen) {
      closeBook();
      return;
    }
    if (view === "store") {
      clearTrials();
      setView("closet");
      closetSfx.stopMusic();
      closetSfx.play("door");
      log("closet-store", "left", "ok");
      void react("The child left the shop and came back to your closet.", "wore:other");
      return;
    }
    // STUB: in Sunny this returns to the hallway; the sandbox has nothing behind the closet, so it only wiggles.
    closetSfx.play("tab");
    setBackNudge(true);
    window.setTimeout(() => setBackNudge(false), 600);
    log("closet", "back", "not-built");
    note("back tapped (goes to the hallway in Sunny)");
  };

  // ---------- store ----------
  const openStore = () => {
    if (chest) return;
    clearTrials();
    setView("store");
    setStoreVisited(true);
    closetSfx.play("door");
    closetSfx.startMusic(music);
    setCashierCue((cue) => ({ move: "wave", n: (cue?.n ?? 0) + 1 }));
    log("closet-store", "entered", "ok", `music=${music} cashier=${cashierId}`);
    const wish = ITEMS.get(persona.wish);
    const wishLine = !wish ? "" : released(wish)
      ? ` Your wish, the ${wish.name}, is on sale here for ${wish.price} coins; the child has ${coins}.`
      : ` Your wish, the ${wish.name}, is in the season book and has not dropped yet, so the shop does not sell it yet.`;
    void react(`The child walked into the shop with you.${wishLine}`, "wore:loved");
  };

  // ---------- chests ----------
  const openChest = (kind: "normal" | "boss") => {
    if (chest) return;
    clearTrials();
    setChest({ kind, phase: "rattle" });
    setShowWish(true);
    closetSfx.play("chest-rattle");
    playEmote("thinking", "chest-rattle");
    log("closet-chest", "rattle", "started", `kind=${kind}`);
    window.setTimeout(() => {
      const unowned = ledger.items.filter((item) => !owned.has(item.id));
      let result: NonNullable<ChestRun["result"]>;
      if (kind === "boss") {
        const odds = Math.min(1, ledger.chests.bossQuest.legendaryStart + ledger.chests.bossQuest.legendaryStep * bossMisses);
        const legendary = unowned.filter((item) => item.tier === "legendary");
        const hit = force === "hit" || (force === "auto" && Math.random() < odds);
        result = hit && legendary.length ? { type: "item", item: legendary[0] } : { type: "miss" };
        setBossMisses((value) => (result.type === "miss" ? value + 1 : 0));
        log("closet-chest", "roll", result.type, `kind=boss odds=${odds.toFixed(2)} misses_before=${bossMisses}`);
      } else {
        const roll = Math.random();
        const game = ledger.games.find((row) => !ownedGames.includes(row.id));
        const tiers = ledger.chests.normal.tiers;
        const pool = unowned.filter((item) => item.tier !== "legendary").map((item) => ({ value: item, weight: tiers[item.tier] ?? 0 }));
        if ((force === "game" || (force === "auto" && roll < ledger.chests.normal.gameChance)) && game) result = { type: "game", game };
        else if ((force === "hit" || (force === "auto" && roll < ledger.chests.normal.gameChance + ledger.chests.normal.hitChance)) && pool.length) result = { type: "item", item: pickWeighted(pool)! };
        else result = { type: "miss" };
        log("closet-chest", "roll", result.type, `kind=normal roll=${roll.toFixed(2)} force=${force}`);
      }
      setChest({ kind, phase: "open", result });
      const wish = ITEMS.get(persona.wish);
      const chestName = kind === "boss" ? "Boss/Quest" : "treasure";
      if (result.type === "item") {
        const item = result.item;
        closetSfx.play("chest-hit", item.tier);
        setOwned((rows) => new Set(rows).add(item.id));
        setWearing({ ...wearing, [item.slot]: item.id });
        void react(`A ${chestName} chest opened and dropped the ${item.name} (${item.tier}). It is the child's now, and the child put it on you straight away.${item.id === persona.wish ? " It was your wish." : ""}`, "chest:hit");
      } else if (result.type === "game") {
        setOwnedGames((rows) => [...rows, result.game.id]);
        closetSfx.play("chest-game");
        void react(`A ${chestName} chest opened and dropped a game: ${result.game.name}. You and the child can play it together later.`, "chest:game");
      } else {
        closetSfx.play("chest-miss");
        void react(`A ${chestName} chest opened and nothing dropped this time.${wish && !owned.has(wish.id) ? ` You were hoping for your wish, the ${wish.name}.` : ""}`, "chest:miss");
      }
      window.setTimeout(() => setShowWish(false), 600);
    }, 1800);
  };
  const closeChest = () => {
    if (chest?.phase !== "open") return;
    setChest(null);
    log("closet-chest", "closed", "ok");
  };

  // ---------- talking to her ----------
  /** Always listening once the child taps the mic (or her): she answers each finished sentence. */
  const conversation = useClosetConversation({
    onTurn: (heard, speechEndAt, heardAt) => {
      if (!talkLive) { note(`heard "${heard}" (live talk off)`); return; }
      void runTurn({ heard, stubKey: "child:heart", speechEndAt, heardAt });
    },
    onBargeIn: () => {
      stopTurnRef.current?.();
      herRef.current.busy = false;
      setSpeaking(false);
      setThinking(false);
      const stage = stageRef.current;
      if (stage) { stage.speaking = false; stage.analyser = null; }
    },
    her: () => herRef.current,
  });
  const toggleMic = () => {
    audioPath();
    conversation.toggle();
  };

  // She opens the closet: one first reaction per companion visit.
  useEffect(() => {
    clearTrials();
    stopTurnRef.current?.();
    // A face and sparkles only: no paid turn before the child's first tap (the browser cannot play her voice yet).
    playEmote(STUB_REACTION["wore:loved"], "closet-opened", false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companion.id]);

  // Her closet holds only what the child owns; everything for sale lives in the store (owner + Saori review, 12/6).
  // The store holds everything not owned yet.
  // The store holds only what has been released: everything outside the book, and book items that dropped.
  const shelfItems = ledger.items.filter((item) => item.slot === tab && (view === "store" ? !owned.has(item.id) && released(item) : owned.has(item.id)));
  const trialItem = trial ? ITEMS.get(trial) : undefined;
  const wishItem = ITEMS.get(persona.wish);
  const bossOdds = Math.min(1, ledger.chests.bossQuest.legendaryStart + ledger.chests.bossQuest.legendaryStep * bossMisses);
  const companionLooks = looks[companion.id] ?? [];

  return (
    <div className="cs-viewport">
      <div className={`cs-frame${view === "store" ? " is-store" : ""}`} style={{ width: fit.w, height: fit.h, transform: `scale(${fit.scale})`, "--xw": `${fit.w - DESIGN_W}px`, "--xh": `${fit.h - DESIGN_H}px` } as CSSProperties}>
        {/* her body, emotes around her */}
        {/* She draws in front of the panel so a dance never slips behind the shelf; only the strip around her body
            takes taps, so the shelf under her arms stays tappable. */}
        <div className={`cs-her ${bodyClass}${conversation.micOn && !speaking ? " is-listening" : ""}${speaking ? " is-speaking" : ""}`} style={{ "--level": conversation.level } as CSSProperties} data-testid="her">
          <div className="cs-her-hit" onClick={() => { if (!conversation.micOn) toggleMic(); }} />
          <div className="cs-disc" />
          <div ref={mountRef} className="cs-mount" />
          {stageState === "loading" && <div className="cs-loading"><Sparkle /></div>}
          <div className="cs-fx">
            {particles.map((particle) => <Effect key={particle.id} particle={particle} />)}
            {thinking && <div className="cs-dots"><i /><i /><i /></div>}
            {showWish && wishItem && <div className="cs-wish-bubble"><Heart /><ShapeIcon shape={wishItem.shape} colour={wishItem.colour} /></div>}
          </div>
        </div>

        {/* top: back, mute, store, coins */}
        <button type="button" className={`cs-round cs-back${backNudge ? " is-nudge" : ""}`} aria-label="back" onClick={goBack} data-testid="back"><Back /></button>
        <button type="button" className={`cs-round cs-mute${muted ? " is-off" : ""}`} aria-label={muted ? "unmute" : "mute"} onClick={() => { setMuted((value) => !value); log("closet", "mute", muted ? "off" : "on"); }}>
          <Speaker off={muted} />
        </button>
        <button type="button" className={`cs-round cs-mic-orb${conversation.micOn ? " is-on" : turns.length === 0 ? " is-invite" : " is-off"}`} style={{ "--level": conversation.level } as CSSProperties} aria-label={conversation.micOn ? "stop talking" : "talk to her"} onClick={toggleMic} data-testid="mic">
          <span className="cs-mic-ripple" /><span className="cs-mic-ripple is-2" />
          <Mic off={!conversation.micOn} />
        </button>
        {/* The store door. Chests left the kid screen (2026-12-06 owner review: nobody could tell what they did);
            the reward moment will reuse them after a board. Owners can still open one from the drawer. */}
        {view === "closet" && <button type="button" className="cs-round cs-store-btn" aria-label="store" onClick={openStore} data-testid="store"><Store /></button>}
        {/* The season book lives in the store, where the store door sits in the closet. */}
        {view === "store" && <button type="button" className={`cs-round cs-book-btn${bookOpen ? " is-on" : ""}`} aria-label="season book" onClick={() => (bookOpen ? closeBook() : openBook())} data-testid="book"><Book /></button>}
        <div className="cs-coins" data-testid="coins"><Coin /><span>{coins}</span></div>

        {/* store: awning, her wish with a coin bar, the cashier at her counter (kept loaded once visited) */}
        {view === "store" && <div className="cs-awning" />}
        {view === "store" && wishItem && (
          <button type="button" className="cs-wish-card" aria-label="her wish" onClick={() => tapItem(wishItem)} style={{ "--tier": ledger.tiers[wishItem.tier].colour } as CSSProperties}>
            <span className="cs-wish-card-heart"><Heart /></span>
            <span className={`cs-wish-card-pic${released(wishItem) ? "" : " is-waiting"}`}><ShapeIcon shape={wishItem.shape} colour={wishItem.colour} /></span>
            {!released(wishItem) ? (
              <span className="cs-wish-card-boss is-book"><Book /></span>
            ) : !forSale(wishItem) ? (
              <span className="cs-wish-card-boss"><Sword /></span>
            ) : (
              <span className="cs-wish-bar">
                <span className="cs-wish-bar-fill" style={{ width: `${Math.min(100, Math.round((coins / wishItem.price) * 100))}%` }} />
                <span className="cs-wish-bar-text"><Coin /><b>{Math.min(coins, wishItem.price)} / {wishItem.price}</b></span>
              </span>
            )}
          </button>
        )}
        {storeVisited && (
          <div className="cs-cashier" style={{ visibility: view === "store" ? "visible" : "hidden" }}>
            <Cashier id={cashierId} cue={cashierCue} active={view === "store"} />
            <div className="cs-counter"><span className="cs-register"><Coin /></span></div>
          </div>
        )}

        {/* saved looks */}
        {view === "closet" && <div className="cs-looks">
          <button type="button" className="cs-card cs-plus" aria-label="save this look" onClick={saveLook}><Plus /></button>
          {companionLooks.map((look) => (
            <LookCard key={look.id} look={look} fresh={look.id === newLookId} on={!Object.values(trials).some(Boolean) && sameLook(look, wearing)} onWear={() => wearLook(look)} onDelete={() => deleteLook(look)} />
          ))}
        </div>}

        {/* shelf */}
        <div className="cs-panel" />
        <button type="button" className={`cs-round cs-tab${tab === "clothes" ? " is-on" : ""}`} aria-label="clothes" onClick={() => { setTab("clothes"); closetSfx.play("tab"); }}><ShapeIcon shape="dress" colour="#b469e6" /></button>
        <button type="button" className={`cs-round cs-tab is-head${tab === "head" ? " is-on" : ""}`} aria-label="head" onClick={() => { setTab("head"); closetSfx.play("tab"); }}><ShapeIcon shape="crown" colour="#ffc93c" /></button>
        {trialItem && (!released(trialItem) ? (
          <button type="button" className={`cs-buy is-boss is-waiting${bookOpen ? " in-book" : ""}${buyShake ? " is-shake" : ""}`} aria-label="not dropped yet" onClick={buyTrial} data-testid="buy"><Chest /></button>
        ) : !forSale(trialItem) ? (
          <button type="button" className={`cs-buy is-boss${buyShake ? " is-shake" : ""}`} aria-label="boss only" onClick={buyTrial} data-testid="buy"><Sword /></button>
        ) : (
          <button type="button" className={`cs-buy${coins < trialItem.price ? " is-short" : ""}${bookOpen ? " in-book" : ""}${buyShake ? " is-shake" : ""}`} aria-label="buy" onClick={buyTrial} data-testid="buy">
            {trialItem.id === persona.wish ? <Heart /> : <Coin />}<span>{trialItem.price}</span>
          </button>
        ))}
        <div className="cs-shelf">
          {shelfItems.map((item) => {
            const isOwned = owned.has(item.id);
            const worn = shownWearing[item.slot] === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={`cs-bubble tier-${item.tier}${isOwned ? "" : " is-dim"}${worn ? (isOwned ? " is-on" : " is-trial") : ""}`}
                style={{ "--tier": ledger.tiers[item.tier].colour } as CSSProperties}
                aria-label={item.name}
                data-item={item.id}
                onClick={() => tapItem(item)}
              >
                <ShapeIcon shape={item.shape} colour={item.colour} />
                {/* No check mark here: it read as "bought". The gold ring alone says "she has it on". */}
                {item.id === persona.wish && !isOwned && <span className="cs-wish"><Heart /></span>}
                {item.season && <span className="cs-season"><Snow /></span>}
                {!isOwned && (!forSale(item)
                  ? <span className="cs-price is-boss"><Sword /></span>
                  : <span className="cs-price"><Coin /><b>{item.price}</b></span>)}
              </button>
            );
          })}
          {shelfItems.length === 0 && view === "closet" && (
            <button type="button" className="cs-bubble cs-shelf-store" aria-label="store" onClick={openStore}><Store /></button>
          )}
          {shelfItems.length === 0 && view === "store" && <span className="cs-bubble cs-shelf-empty"><Sparkle /></span>}
        </div>

        {view === "store" && bookOpen && (
          <SeasonBook
            pages={ledger.book.pages}
            item={(id) => ITEMS.get(id)}
            stateOf={bookState}
            tierColour={(tier) => ledger.tiers[tier as Tier]?.colour ?? "#9a9aa8"}
            shownOn={(id) => Object.values(trials).includes(id) || (owned.has(id) && Object.values(shownWearing).includes(id))}
            wishId={persona.wish}
            justDropped={justDropped}
            spread={bookSpread}
            onSpread={turnBook}
            onTap={(entry) => tapItem(ITEMS.get(entry.id)!)}
            onClose={closeBook}
          />
        )}

        {/* chest moment */}
        {chest && (
          <div className="cs-chest-stage" onClick={closeChest} data-testid="chest-stage">
            <div className={`cs-big-chest${chest.phase === "rattle" ? " is-rattle" : " is-open"}${chest.kind === "boss" ? " is-boss" : ""}`}><Chest boss={chest.kind === "boss"} /></div>
            {chest.phase === "open" && chest.result?.type === "item" && (
              <div className={`cs-drop tier-${chest.result.item.tier}`} style={{ "--tier": ledger.tiers[chest.result.item.tier].colour } as CSSProperties}>
                <ShapeIcon shape={chest.result.item.shape} colour={chest.result.item.colour} />
              </div>
            )}
            {chest.phase === "open" && chest.result?.type === "game" && (
              <div className="cs-drop tier-epic" style={{ "--tier": ledger.tiers.epic.colour } as CSSProperties}><ShapeIcon shape="chess" colour="#2b2340" /></div>
            )}
            {chest.phase === "open" && chest.result?.type === "miss" && (
              <>
                <div className="cs-puff"><i /><i /><i /><i /><i /></div>
                {wishItem && <div className="cs-missed-wish"><ShapeIcon shape={wishItem.shape} colour={wishItem.colour} /></div>}
              </>
            )}
          </div>
        )}

        {/* dev-only latency readout while the owner talks to her (not part of the kid screen) */}
        {talkLive && (
          <div className="cs-latency" data-testid="latency">
            {conversation.hearing && <div className="cs-latency-hint">hearing: {conversation.hearing}</div>}
            {turns.length === 0 && !conversation.hearing && <div className="cs-latency-hint">{conversation.micOn ? "listening: just talk" : "tap the mic once, then just talk"}</div>}
            {turns.slice(0, 3).map((turn) => (
              <div key={turn.seq} className={`cs-latency-row is-${turn.state}`}>
                <div className="cs-latency-times">
                  {turn.sttMs !== null && <span>heard {secs(turn.sttMs)}</span>}
                  <span>word {secs(turn.firstWordMs)}</span>
                  <span>voice {secs(turn.firstAudioMs)}</span>
                  <span>end {secs(turn.totalMs)}</span>
                  {turn.emote && <span>[{turn.emote}]</span>}
                </div>
                <div className="cs-latency-text">{turn.heard ? `“${turn.heard}” → ` : turn.event ? "· " : ""}{turn.said || "…"}</div>
              </div>
            ))}
          </div>
        )}

        {/* owner drawer: not part of the kid screen */}
        <button type="button" className="cs-owner-tab" aria-label="owner controls" onClick={() => setDrawer((value) => !value)}>⚙</button>
        {drawer && (
          <div className="cs-owner">
            <div className="cs-owner-row">
              {ROSTER.map((entry) => (
                <button key={entry.id} type="button" className={entry.id === companion.id ? "is-on" : ""} onClick={() => setCompanionId(entry.id)}>{entry.name}</button>
              ))}
            </div>
            <div className="cs-owner-row">Cashier:
              {CASHIER_IDS.map((id) => (
                <button key={id} type="button" className={id === cashierId ? "is-on" : ""} onClick={() => setCashierId(id)}>{id}</button>
              ))}
            </div>
            <div className="cs-owner-row">Store music:
              {([...Object.keys(STORE_MUSIC), "off"] as StoreMusic[]).map((track) => (
                <button key={track} type="button" className={track === music ? "is-on" : ""} onClick={() => { setMusic(track); if (view === "store") closetSfx.startMusic(track); }}>{track}</button>
              ))}
            </div>
            <label className="cs-owner-row"><input type="checkbox" checked={talkLive} onChange={(event) => setTalkLive(event.target.checked)} /> Live talk (paid: Claude + ElevenLabs)</label>
            <div className="cs-owner-row">Next chest:
              {(["auto", "hit", "miss", "game"] as const).map((value) => (
                <button key={value} type="button" className={force === value ? "is-on" : ""} onClick={() => setForce(value)}>{value}</button>
              ))}
              <span>boss odds {Math.round(bossOdds * 100)}%</span>
              <button type="button" onClick={() => openChest("normal")}>Open chest</button>
              <button type="button" onClick={() => openChest("boss")}>Open Boss chest</button>
            </div>
            <div className="cs-owner-row">Season book, drop it:
              <button type="button" onClick={() => dropBookItem()}>random</button>
              {ledger.book.pages.flatMap((page) => page.items).filter((id) => !owned.has(id) && !dropped.has(id)).map((id) => (
                <button key={id} type="button" onClick={() => dropBookItem(id)}>{ITEMS.get(id)?.name}</button>
              ))}
            </div>
            <form className="cs-owner-row" onSubmit={(event) => { event.preventDefault(); if (typed.trim()) void runTurn({ heard: typed.trim(), stubKey: "child:heart" }); setTyped(""); }}>
              <input value={typed} onChange={(event) => setTyped(event.target.value)} placeholder="Say something to her as the child" />
              <button type="submit">Say</button>
            </form>
            <div className="cs-owner-row">
              <button type="button" onClick={() => { setCoins(ledger.child.coins); setOwned(new Set(ledger.child.owned)); setDropped(new Set(ledger.child.dropped)); setOwnedGames([]); setBossMisses(0); clearTrials(); setLooks({}); writeLooks({}); note("reset"); }}>Reset coins, items, drops, looks</button>
              <button type="button" onClick={() => setCoins((value) => value + 500)}>+500 coins</button>
              <span>model: {stageState}</span>
            </div>
            <details><summary>Her last request (facts only; the server adds her persona)</summary><pre>{lastPrompt}</pre></details>
            <div className="cs-owner-log">{ownerLog.map((line, index) => <div key={index}>{line}</div>)}</div>
          </div>
        )}
      </div>
    </div>
  );
}


function LookCard({ look, fresh, on, onWear, onDelete }: { look: SavedLook; fresh: boolean; on: boolean; onWear: () => void; onDelete: () => void }) {
  return (
    <div className={`cs-card${fresh ? " is-new" : ""}${on ? " is-on" : ""}`}>
      <button type="button" className="cs-card-wear" aria-label="saved look" onClick={onWear}>
        {look.picture ? <img src={look.picture} alt="" /> : <Sparkle />}
      </button>
      {on && <span className="cs-check"><Check /></span>}
      <button type="button" className="cs-card-x" aria-label="remove look" onClick={onDelete}><Cross /></button>
    </div>
  );
}

function Effect({ particle }: { particle: Particle }) {
  const count = { hearts: 8, sparkle: 10, bounce: 14, "shake-flash": 1, "sad-drop": 1, "thinking-dots": 0, wow: 1, wink: 1, none: 0 }[particle.effect];
  const pieces = Array.from({ length: count }, (_, index) => {
    const r = (Math.sin(particle.seed * 1000 + index * 7.3) + 1) / 2;
    return { index, x: 15 + r * 70, delay: index * 0.08 + r * 0.2, size: 44 + r * 34 };
  });
  if (particle.effect === "shake-flash") return <div className="cs-flash" />;
  if (particle.effect === "sad-drop") return <div className="cs-sad"><div className="cs-cloud" /><div className="cs-drop-tear" /></div>;
  if (particle.effect === "wow") return <div className="cs-wow"><span>!</span></div>;
  if (particle.effect === "wink") return <div className="cs-wink"><Sparkle colour="#ff7ab6" /></div>;
  return (
    <>
      {pieces.map((piece) => (
        <div
          key={piece.index}
          className={`cs-p cs-p-${particle.effect}`}
          style={{ left: `${piece.x}%`, animationDelay: `${piece.delay}s`, width: piece.size, height: piece.size, "--hue": `${Math.round(piece.x * 4)}deg` } as CSSProperties}
        >
          {particle.effect === "hearts" ? <Heart /> : particle.effect === "sparkle" ? <Sparkle /> : <i />}
        </div>
      ))}
    </>
  );
}
