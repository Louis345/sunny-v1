/**
 * Her closet and the store (wardrobe revamp PR 2, 2026-12-07), the design the family approved in the closet sandbox.
 * Two rooms: the closet holds only what the child owns; the store holds what she can work toward, each item showing
 * how she gets it (coins, a locked goal, or a chest). Coins, purchases and wearing are her real chart's. No words on
 * the kid screen: pictures, prices and her companion's voice.
 *
 * Her body is the call's own (`companionPreview`), and her voice is the call's: this screen never speaks. It hands the
 * call facts about the screen (`onClosetFacts`) and screen moments (`onClosetEvent`); the call decides when she talks,
 * so one voice holds the floor at a time (AGENTS.md).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { WARDROBE_LOOK_CHANGED_EVENT } from "../../lib/boardPortraitLook";
import {
  WARDROBE_STORE_STORAGE_KEY,
  createInitialWardrobeStoreState,
  equipWardrobeItem,
  parseWardrobeStoreState,
  resolveEquippedWardrobeSelection,
  type WardrobeSelection,
  type WardrobeStoreState,
} from "../../lib/wardrobeStore";
import { postChartWearing, withServerWallet, type ServerWallet } from "../../lib/wardrobeWallet";
import { COINS_CHANGED_EVENT, type CoinsChangedDetail } from "../CallClock";
import { Cashier } from "./Cashier";
import { nextCashier, type CashierCue, type CashierId } from "./cashierRoster";
import { buyState, closetItems, closetShelf, companionTaste, companionWish, type ClosetItem, type ClosetSlot, type ShelfEntry } from "./closetItems";
import { closetSfx, STORE_MUSIC } from "./closetSfx";
import { Back, Check, Chest, Coin, Cross, Heart, Mic, Plus, ShapeIcon, Snow, Sparkle, Speaker, Store } from "./icons";
import "./closetStore.css";

const log = (component: string, action: string, result: string, detail = "") =>
  console.log(` 🎮 [${component}] [${action}] [${result}]${detail ? ` ${detail}` : ""}`);

/** What her model is told about this screen: facts only; her likes and wants stay her own. */
export type ClosetFactItem = {
  name: string; slot: ClosetSlot; colour: string; tier: string; price: number | null; owned: boolean;
  styleTags: string[]; season?: string; locked?: boolean;
};
export type ClosetFacts = {
  screen: "closet" | "store";
  coins: number;
  wearing: { clothes: string | null; head: string | null };
  tryingOn: string[];
  taste?: { loves: string[]; dislikes: string[] };
  wish: { name: string; colour: string; tier: string; price: number | null } | null;
  items: ClosetFactItem[];
  event?: string;
};
/** A screen moment the call may answer in her voice; a try-on also carries the store event. */
export type ClosetEvent = { text: string; facts: ClosetFacts; shoppingEvent?: { type: "try_on_started"; itemId: string } };

export type ClosetTalk = { phase: "idle" | "listening" | "thinking" | "speaking"; onAskVoice: () => void };

type Wearing = { clothes?: string; head?: string };
type SavedLook = { id: string; clothes?: string; head?: string; picture: string };

const TIER_COLOUR: Record<string, string> = { common: "#9a9aa8", rare: "#3b8cff", epic: "#a54bff", legendary: "#ff8a1f" };
/** Quick taps collapse into one moment about the last one. */
const EVENT_SETTLE_MS = 350;
const MAX_LOOKS = 8;
/** The layout is drawn for the 1470 × 860 kiosk, then stretched to fill the window. */
const DESIGN_W = 1470;
const DESIGN_H = 860;
const FIT_H = 940;
const MIN_W = 1380;
let lastCashier: CashierId | null = null;

function storageKey(childId: string | undefined): string {
  return childId ? `${WARDROBE_STORE_STORAGE_KEY}:${childId}` : WARDROBE_STORE_STORAGE_KEY;
}
function loadState(key: string): WardrobeStoreState {
  try {
    const saved = window.localStorage.getItem(key);
    const parsed = saved ? parseWardrobeStoreState(JSON.parse(saved) as unknown) : null;
    if (parsed) return parsed;
  } catch (error: unknown) {
    log("closet", "state-load", "failed", String(error));
  }
  return createInitialWardrobeStoreState({ initialCoins: 0 });
}
function saveState(key: string, state: WardrobeStoreState): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(state));
  } catch (error: unknown) {
    log("closet", "state-save", "failed", String(error));
  }
  window.dispatchEvent(new Event(WARDROBE_LOOK_CHANGED_EVENT));
}
/** Saved look cards stay in this browser, per child (pictures; nothing is written to the kiosk's disk). */
const looksKey = (childId: string | undefined) => `sunny:closet-looks:v1:${childId ?? "testing"}`;
const sameLook = (a: Wearing, b: Wearing) => a.clothes === b.clothes && a.head === b.head;
function readLooks(key: string): Record<string, SavedLook[]> {
  try {
    return JSON.parse(window.localStorage.getItem(key) ?? "{}") as Record<string, SavedLook[]>;
  } catch (error: unknown) {
    log("closet", "looks-read", "failed", String(error));
    return {};
  }
}
function writeLooks(key: string, looks: Record<string, SavedLook[]>): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(looks));
  } catch (error: unknown) {
    log("closet", "looks-write", "failed", String(error));
  }
}

export function ClosetStore({
  companion, companionPreview, wallet, testingCloset = false, talk, snapshot,
  onWardrobeChange, onClosetFacts, onClosetEvent, onExit,
}: {
  companion: { id: string; name: string; modelUrl: string };
  /** Her body, drawn by the call (her voice, face and lip-sync stay the call's). */
  companionPreview: ReactNode;
  /** Her real coins: the earned call's child. */
  wallet?: { childId: string };
  /** Testing mode (owner 2026-11-14): every item lent for try-on; nothing bought or saved. */
  testingCloset?: boolean;
  talk?: ClosetTalk;
  /** Her picture for a saved-look card (a data URL), when the call can take one. */
  snapshot?: () => string | null;
  onWardrobeChange: (selection: WardrobeSelection) => void;
  onClosetFacts?: (facts: ClosetFacts) => void;
  onClosetEvent?: (event: ClosetEvent) => void;
  onExit: () => void;
}) {
  const testing = testingCloset && !wallet;
  const childId = wallet?.childId;
  const key = storageKey(childId);
  const items = useMemo(() => closetItems({ testing }), [testing]);
  const byId = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
  const [state, setState] = useState<WardrobeStoreState>(() => {
    if (!testing) return loadState(key);
    log("closet", "testing", "lent", `items=${items.length}`);
    return { ...createInitialWardrobeStoreState({ initialCoins: 0 }), ownedItemIds: items.map((item) => item.id) };
  });
  const [unlocked, setUnlocked] = useState<Set<string>>(() => new Set());
  const [buying, setBuying] = useState(false);
  const buyingRef = useRef(false);
  const sentLookRef = useRef<string | null>(null);

  useEffect(() => {
    if (!childId) return;
    let cancelled = false;
    fetch(`/api/rewards/wallet/${encodeURIComponent(childId)}`)
      .then((response) => (response.ok ? response.json() as Promise<ServerWallet> : Promise.reject(new Error(`status ${response.status}`))))
      .then((loaded) => {
        if (cancelled) return;
        setState((prior) => withServerWallet(prior, loaded));
        setUnlocked(new Set(loaded.unlockedRewardIds ?? []));
        const chart = loaded.wearing?.[companion.id];
        if (chart) sentLookRef.current = `${companion.id}|${chart.outfitItemId ?? ""}|${chart.accessoryItemId ?? ""}`;
        log("closet", "wallet", "loaded", `child=${childId} coins=${loaded.coins} owned=${loaded.ownedRewardIds.length}`);
      })
      .catch((error: unknown) => log("closet", "wallet", "failed", `child=${childId} error=${String(error)}`));
    return () => { cancelled = true; };
  }, [childId, companion.id]);

  const coins = state.ledger.reduce((total, entry) => total + entry.amount, 0);
  const owned = useMemo(() => new Set(state.ownedItemIds), [state.ownedItemIds]);
  const equipped = state.equippedByCompanion[companion.id];
  const wearing: Wearing = useMemo(() => ({ clothes: equipped?.outfitItemId, head: equipped?.accessoryItemId }), [equipped?.outfitItemId, equipped?.accessoryItemId]);
  const wishId = companionWish(companion.id, owned);
  const wish = wishId ? byId.get(wishId) : undefined;
  const taste = useMemo(() => companionTaste(companion.id), [companion.id]);

  // Try-ons are kept per slot, so trying a crown keeps the dress she is trying (owner bug 12/6). `trial` is the one the
  // buy button is for: the last one tapped.
  const [trials, setTrials] = useState<Wearing>({});
  const [trial, setTrial] = useState<string | null>(null);
  const clearTrials = useCallback(() => { setTrials({}); setTrial(null); }, []);
  const [view, setView] = useState<"closet" | "store">("closet");
  const [tab, setTab] = useState<ClosetSlot>("clothes");
  const [muted, setMuted] = useState(false);
  const [buyShake, setBuyShake] = useState(false);
  const [cashierId, setCashierId] = useState<CashierId | null>(null);
  const [cashierCue, setCashierCue] = useState<CashierCue | null>(null);
  const [looks, setLooks] = useState<Record<string, SavedLook[]>>(() => readLooks(looksKey(childId)));
  const [newLookId, setNewLookId] = useState<string | null>(null);
  const [fit, setFit] = useState({ scale: 1, w: DESIGN_W, h: DESIGN_H });
  closetSfx.muted = muted;

  useEffect(() => {
    const refit = () => {
      const scale = Math.min(window.innerHeight / FIT_H, window.innerWidth / MIN_W);
      if (!(scale > 0)) return;
      setFit({ scale, w: window.innerWidth / scale, h: window.innerHeight / scale });
    };
    refit();
    window.addEventListener("resize", refit);
    return () => window.removeEventListener("resize", refit);
  }, []);
  useEffect(() => () => closetSfx.stopMusic(), []);

  const shown: Wearing = useMemo(() => ({ ...wearing, ...Object.fromEntries(Object.entries(trials).filter(([, id]) => id)) }), [wearing, trials]);
  // What the call draws on her: the worn look with this visit's try-ons on top (fit was checked by the shelf).
  useEffect(() => {
    const look = resolveEquippedWardrobeSelection(
      { ...createInitialWardrobeStoreState(), equippedByCompanion: { [companion.id]: { outfitItemId: shown.clothes, accessoryItemId: shown.head } } },
      companion.id, companion.modelUrl, { testing: true },
    );
    onWardrobeChange(look);
  }, [companion.id, companion.modelUrl, shown.clothes, shown.head, onWardrobeChange]);

  // ---------- facts for her model ----------
  const facts = useMemo<ClosetFacts>(() => {
    const name = (id?: string) => (id ? byId.get(id)?.name ?? null : null);
    return {
      screen: view,
      coins,
      wearing: { clothes: name(wearing.clothes), head: name(wearing.head) },
      tryingOn: Object.values(trials).filter((id): id is string => Boolean(id)).map((id) => byId.get(id)?.name ?? id),
      ...(taste ? { taste } : {}),
      wish: wish ? { name: wish.name, colour: wish.colour, tier: wish.tier, price: wish.price } : null,
      items: items.map((item) => ({
        name: item.name, slot: item.slot, colour: item.colour, tier: item.tier, price: item.price, owned: owned.has(item.id),
        styleTags: [...item.styleTags], ...(item.season ? { season: item.season } : {}),
        ...(item.unlockedBy && !owned.has(item.id) && !unlocked.has(item.rewardId) ? { locked: true } : {}),
      })),
    };
  }, [view, coins, wearing, trials, taste, wish, items, owned, unlocked, byId]);
  useEffect(() => { onClosetFacts?.(facts); }, [facts, onClosetFacts]);

  const factsRef = useRef(facts);
  factsRef.current = facts;
  const eventTimerRef = useRef<number | null>(null);
  useEffect(() => () => { if (eventTimerRef.current) window.clearTimeout(eventTimerRef.current); }, []);
  /** A screen moment: the call answers in her voice when it has the floor. Quick taps collapse into the last one. */
  const tell = useCallback((text: string, shoppingEvent?: ClosetEvent["shoppingEvent"]) => {
    if (eventTimerRef.current) window.clearTimeout(eventTimerRef.current);
    eventTimerRef.current = window.setTimeout(() => {
      eventTimerRef.current = null;
      const event: ClosetEvent = { text, facts: { ...factsRef.current, event: text }, ...(shoppingEvent ? { shoppingEvent } : {}) };
      log("closet-talk", "event", "sent", `screen=${event.facts.screen} event=${JSON.stringify(text)}`);
      onClosetEvent?.(event);
    }, EVENT_SETTLE_MS);
  }, [onClosetEvent]);

  /** Her wardrobe signal to the server (epic note 23: kept for the Studio), only on her real coins; never evidence. */
  const signal = useCallback((itemId: string, action: "previewed" | "purchased" | "equipped") => {
    if (!childId) return;
    fetch(`/api/child/${encodeURIComponent(childId)}/wardrobe-signal`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ companionId: companion.id, itemId, action }),
    }).catch((error: unknown) => log("wardrobe-signal", "send", "failed", `item=${itemId} action=${action} error=${String(error)}`));
  }, [childId, companion.id]);

  // ---------- wearing ----------
  const persist = useCallback((next: WardrobeStoreState) => {
    setState(next);
    if (testing) {
      window.dispatchEvent(new Event(WARDROBE_LOOK_CHANGED_EVENT));
      return;
    }
    saveState(key, next);
    if (!childId) return;
    const worn = next.equippedByCompanion[companion.id] ?? {};
    const sent = `${companion.id}|${worn.outfitItemId ?? ""}|${worn.accessoryItemId ?? ""}`;
    if (sentLookRef.current === sent) return;
    sentLookRef.current = sent;
    postChartWearing(childId, companion.id, worn)
      .catch((error: unknown) => log("closet", "wearing", "save-failed", `child=${childId} companion=${companion.id} error=${String(error)}`));
  }, [testing, key, childId, companion.id]);

  const setWearing = (base: WardrobeStoreState, next: Wearing) => persist({
    ...base,
    equippedByCompanion: {
      ...base.equippedByCompanion,
      [companion.id]: { ...(next.clothes ? { outfitItemId: next.clothes } : {}), ...(next.head ? { accessoryItemId: next.head } : {}) },
    },
  });

  const shake = () => {
    setBuyShake(true);
    window.setTimeout(() => setBuyShake(false), 600);
    closetSfx.play("cant-afford");
  };

  const tapItem = (entry: ShelfEntry) => {
    const { item } = entry;
    if (owned.has(item.id)) {
      if (!entry.fits) {
        // Hers, but made for another companion's body: the faces on it say who can wear it.
        shake();
        log("closet", "wore", "no-fit", `companion=${companion.id} item=${item.id}`);
        return;
      }
      const takingOff = wearing[item.slot] === item.id && !trials[item.slot];
      setTrials((rows) => ({ ...rows, [item.slot]: undefined }));
      if (trial && byId.get(trial)?.slot === item.slot) setTrial(null);
      if (takingOff) setWearing(state, { ...wearing, [item.slot]: undefined });
      else {
        setWearing(state, { ...wearing, [item.slot]: item.id });
        signal(item.id, "equipped");
      }
      closetSfx.play(takingOff ? "take-off" : "wear");
      log("closet", takingOff ? "took-off" : "wore", "ok", `companion=${companion.id} item=${item.id}`);
      tell(takingOff ? `The child took the ${item.name} off you.` : `The child put the ${item.name} on you.`);
      return;
    }
    setTrial(item.id);
    if (trials[item.slot] === item.id) return;
    setTrials((rows) => ({ ...rows, [item.slot]: item.id }));
    closetSfx.play("try-on");
    signal(item.id, "previewed");
    const how = buyState(item, { owned, unlocked, coins });
    log("closet", "tried-on", "ok", `companion=${companion.id} item=${item.id} how=${how}`);
    tell(
      how === "locked" ? `The child is trying the ${item.name} on you. It is still locked: ${item.unlockedBy === "chest" ? "she wins it from a treasure chest on her board" : "she unlocks it by her own work in the surprise room"} first, then it costs ${item.price} coins.`
        : how === "chest_only" ? `The child is trying the ${item.name} on you. It is never sold; it can only drop from a treasure chest on the child's board.`
          : `The child is trying the ${item.name} on you. It is not owned yet; it costs ${item.price} coins and the child has ${coins}.`,
      { type: "try_on_started", itemId: item.id },
    );
  };

  const buyTrial = async () => {
    const item = trial ? byId.get(trial) : undefined;
    if (!item || buyingRef.current) return;
    const how = buyState(item, { owned, unlocked, coins });
    if (how !== "buy" || !childId || item.price === null) {
      shake();
      log("closet-store", "bought", how === "buy" ? "no-wallet" : how, `item=${item.id}`);
      return;
    }
    buyingRef.current = true;
    setBuying(true);
    try {
      const response = await fetch("/api/rewards/purchase", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ childId, receiptId: `wardrobe:${childId}:${item.id}`, offer: { kind: "outfit", itemId: item.rewardId } }),
      });
      const result = (await response.json()) as { ok: boolean; reason?: string; balance?: number };
      if (!result.ok) {
        shake();
        log("closet-store", "bought", "refused", `child=${childId} item=${item.id} reason=${result.reason ?? "unknown"}`);
        return;
      }
      const balance = typeof result.balance === "number" ? result.balance : Math.max(0, coins - item.price);
      window.dispatchEvent(new CustomEvent<CoinsChangedDetail>(COINS_CHANGED_EVENT, { detail: { childId, coins: balance } }));
      closetSfx.play("buy", item.tier);
      closetSfx.play("register");
      setCashierCue((cue) => ({ move: "quick_formal_bow", n: (cue?.n ?? 0) + 1 }));
      const paid: WardrobeStoreState = {
        ...state,
        ledger: [{ id: "server-wallet", type: "opening_credit", amount: balance, occurredAt: new Date(0).toISOString() }],
        ownedItemIds: state.ownedItemIds.includes(item.id) ? state.ownedItemIds : [...state.ownedItemIds, item.id],
      };
      const worn = equipWardrobeItem(paid, companion.id, item.id, companion.modelUrl);
      persist(worn.status === "equipped" ? worn.state : paid);
      signal(item.id, "purchased");
      if (worn.status === "equipped") signal(item.id, "equipped");
      const remaining = Object.entries(trials).find(([slot, id]) => slot !== item.slot && id)?.[1] ?? null;
      setTrials((rows) => ({ ...rows, [item.slot]: undefined }));
      setTrial(remaining);
      log("closet-store", "bought", "paid", `child=${childId} item=${item.id} price=${item.price} balance=${balance}`);
      tell(`The child bought the ${item.name} for ${item.price} coins${item.id === wishId ? " as a gift for you (it was your wish)" : ""} and put it on you.`);
    } catch (error: unknown) {
      shake();
      log("closet-store", "bought", "failed", `child=${childId} item=${item.id} error=${String(error)}`);
    } finally {
      buyingRef.current = false;
      setBuying(false);
    }
  };

  // ---------- saved looks ----------
  const companionLooks = looks[companion.id] ?? [];
  const keepLooks = (next: Record<string, SavedLook[]>) => { setLooks(next); writeLooks(looksKey(childId), next); };
  const saveLook = () => {
    if (Object.values(trials).some(Boolean)) { shake(); return; }
    const existing = companionLooks.find((row) => sameLook(row, wearing));
    if (existing) {
      setNewLookId(existing.id);
      closetSfx.play("tab");
      window.setTimeout(() => setNewLookId(null), 1400);
      log("closet", "saved-look", "already-saved", `companion=${companion.id}`);
      return;
    }
    const look: SavedLook = { id: `look-${Date.now()}`, clothes: wearing.clothes, head: wearing.head, picture: snapshot?.() ?? "" };
    keepLooks({ ...looks, [companion.id]: [look, ...companionLooks].slice(0, MAX_LOOKS) });
    setNewLookId(look.id);
    closetSfx.play("save-look");
    window.setTimeout(() => setNewLookId(null), 1400);
    log("closet", "saved-look", "ok", `companion=${companion.id} clothes=${look.clothes ?? "-"} head=${look.head ?? "-"}`);
  };
  const wearLook = (look: SavedLook) => {
    // Only what she still owns is put on (a look saved in testing mode may hold borrowed items).
    const usable = (id?: string) => (id && owned.has(id) ? id : undefined);
    clearTrials();
    setWearing(state, { clothes: usable(look.clothes), head: usable(look.head) });
    closetSfx.play("wear-look");
    log("closet", "wore-look", "ok", `companion=${companion.id} look=${look.id}`);
    tell("The child put a whole saved look on you.");
  };
  const deleteLook = (look: SavedLook) => {
    keepLooks({ ...looks, [companion.id]: companionLooks.filter((row) => row.id !== look.id) });
    closetSfx.play("take-off");
    log("closet", "deleted-look", "ok", `companion=${companion.id}`);
  };

  // ---------- rooms ----------
  const openStore = () => {
    clearTrials();
    setView("store");
    const cashier = nextCashier(lastCashier, companion.id);
    lastCashier = cashier;
    setCashierId(cashier);
    setCashierCue((cue) => ({ move: "wave", n: (cue?.n ?? 0) + 1 }));
    closetSfx.play("door");
    closetSfx.startMusic(Object.keys(STORE_MUSIC)[0] as keyof typeof STORE_MUSIC);
    log("closet-store", "entered", "ok", `companion=${companion.id} cashier=${cashier}`);
    tell(`The child walked into the shop with you.${wish ? ` Your wish is the ${wish.name}${wish.price !== null ? `, ${wish.price} coins; the child has ${coins}` : ""}.` : ""}`);
  };
  const goBack = () => {
    if (view === "store") {
      clearTrials();
      setView("closet");
      closetSfx.stopMusic();
      closetSfx.play("door");
      log("closet-store", "left", "ok");
      tell("The child left the shop and came back to your closet.");
      return;
    }
    closetSfx.stopMusic();
    log("closet", "exit", "ok", `companion=${companion.id}`);
    onExit();
  };

  const shelf = closetShelf(items, { view, slot: tab, owned, companion, testing });
  const trialItem = trial ? byId.get(trial) : undefined;
  const trialHow = trialItem ? buyState(trialItem, { owned, unlocked, coins }) : null;
  const listening = talk?.phase === "listening";
  const speaking = talk?.phase === "speaking";

  // On document.body: inside the showroom a transformed ancestor made the fixed closet scroll with the page (seen in
  // the browser check 2026-12-07: the whole closet slid up after a tap).
  return createPortal(
    <div className="cs-viewport" data-testid="closet-store">
      <div className={`cs-frame${view === "store" ? " is-store" : ""}`} style={{ width: fit.w, height: fit.h, transform: `scale(${fit.scale})`, "--xw": `${fit.w - DESIGN_W}px`, "--xh": `${fit.h - DESIGN_H}px` } as CSSProperties}>
        <div className={`cs-her${listening ? " is-listening" : ""}${speaking ? " is-speaking" : ""}`} data-testid="her">
          <div className="cs-disc" />
          <div className="cs-mount">{companionPreview}</div>
          <div className="cs-fx">{talk?.phase === "thinking" && <div className="cs-thinking"><i /><i /><i /></div>}</div>
        </div>

        <button type="button" className="cs-round cs-back" aria-label="back" onClick={goBack} data-testid="back"><Back /></button>
        <button type="button" className={`cs-round cs-mute${muted ? " is-off" : ""}`} aria-label={muted ? "unmute" : "mute"} onClick={() => { setMuted((value) => !value); log("closet", "mute", muted ? "off" : "on"); }}>
          <Speaker off={muted} />
        </button>
        {talk && (
          <button type="button" className={`cs-round cs-mic-orb${listening ? " is-on" : " is-invite"}`} aria-label="talk to her" disabled={talk.phase === "thinking" || speaking} onClick={() => { log("closet-talk", "mic", "tapped"); talk.onAskVoice(); }} data-testid="mic">
            <span className="cs-mic-ripple" /><span className="cs-mic-ripple is-2" />
            <Mic off={!listening} />
          </button>
        )}
        {view === "closet" && <button type="button" className="cs-round cs-store-btn" aria-label="store" onClick={openStore} data-testid="store"><Store /></button>}
        <div className="cs-coins"><Coin /><span data-testid="coins">{coins}</span></div>

        {view === "store" && <div className="cs-awning" />}
        {view === "store" && wish && (
          <button type="button" className="cs-wish-card" aria-label="her wish" onClick={() => tapItem({ item: wish, fits: true, wornBy: [] })} style={{ "--tier": TIER_COLOUR[wish.tier] } as CSSProperties}>
            <span className="cs-wish-card-heart"><Heart /></span>
            <span className="cs-wish-card-pic"><ItemPicture item={wish} /></span>
            {wish.price === null ? (
              <span className="cs-wish-card-boss"><Chest /></span>
            ) : (
              <span className="cs-wish-bar">
                <span className="cs-wish-bar-fill" style={{ width: `${Math.min(100, Math.round((coins / wish.price) * 100))}%` }} />
                <span className="cs-wish-bar-text"><Coin /><b>{Math.min(coins, wish.price)} / {wish.price}</b></span>
              </span>
            )}
          </button>
        )}
        {view === "store" && cashierId && (
          <div className="cs-cashier">
            <Cashier key={cashierId} id={cashierId} cue={cashierCue} />
            <div className="cs-counter"><span className="cs-register"><Coin /></span></div>
          </div>
        )}

        {view === "closet" && (
          <div className="cs-looks">
            <button type="button" className="cs-card cs-plus" aria-label="save this look" onClick={saveLook}><Plus /></button>
            {companionLooks.map((look) => (
              <LookCard key={look.id} look={look} fresh={look.id === newLookId} on={!Object.values(trials).some(Boolean) && sameLook(look, wearing)} onWear={() => wearLook(look)} onDelete={() => deleteLook(look)} />
            ))}
          </div>
        )}

        <div className="cs-panel" />
        <button type="button" className={`cs-round cs-tab${tab === "clothes" ? " is-on" : ""}`} aria-label="clothes" onClick={() => { setTab("clothes"); closetSfx.play("tab"); }}><ShapeIcon shape="dress" colour="#b469e6" /></button>
        <button type="button" className={`cs-round cs-tab is-head${tab === "head" ? " is-on" : ""}`} aria-label="head" onClick={() => { setTab("head"); closetSfx.play("tab"); }}><ShapeIcon shape="crown" colour="#ffc93c" /></button>
        {trialItem && trialHow && trialHow !== "owned" && (
          trialHow === "chest_only" ? (
            <button type="button" className={`cs-buy is-boss is-waiting${buyShake ? " is-shake" : ""}`} aria-label="only from a chest" onClick={() => void buyTrial()} data-testid="buy"><Chest /></button>
          ) : trialHow === "locked" ? (
            <button type="button" className={`cs-buy is-boss is-locked${buyShake ? " is-shake" : ""}`} aria-label="locked" onClick={() => void buyTrial()} data-testid="buy"><LockIcon /><span>{trialItem.price}</span></button>
          ) : (
            <button type="button" className={`cs-buy${trialHow === "short" ? " is-short" : ""}${buyShake ? " is-shake" : ""}`} aria-label="buy" aria-busy={buying} onClick={() => void buyTrial()} data-testid="buy">
              {trialItem.id === wishId ? <Heart /> : <Coin />}<span>{trialItem.price}</span>
            </button>
          )
        )}
        <div className="cs-shelf">
          {shelf.map((entry) => {
            const { item } = entry;
            const isOwned = owned.has(item.id);
            const worn = shown[item.slot] === item.id;
            const how = isOwned ? "owned" : buyState(item, { owned, unlocked, coins });
            return (
              <button
                key={item.id}
                type="button"
                className={`cs-bubble tier-${item.tier}${isOwned && entry.fits ? "" : " is-dim"}${worn ? (isOwned ? " is-on" : " is-trial") : ""}`}
                style={{ "--tier": TIER_COLOUR[item.tier] } as CSSProperties}
                aria-label={item.name}
                data-item={item.id}
                data-how={how}
                onClick={() => tapItem(entry)}
              >
                <ItemPicture item={item} />
                {item.id === wishId && !isOwned && <span className="cs-wish"><Heart /></span>}
                {item.season && <span className="cs-season"><Snow /></span>}
                {!entry.fits && <FitsOn wornBy={entry.wornBy} />}
                {!isOwned && (how === "chest_only"
                  ? <span className="cs-price is-boss"><Chest /></span>
                  : how === "locked"
                    ? <span className="cs-price is-locked"><LockIcon /><b>{item.price}</b></span>
                    : <span className="cs-price"><Coin /><b>{item.price}</b></span>)}
              </button>
            );
          })}
          {shelf.length === 0 && view === "closet" && <button type="button" className="cs-bubble cs-shelf-store" aria-label="store" onClick={openStore}><Store /></button>}
          {shelf.length === 0 && view === "store" && <span className="cs-bubble cs-shelf-empty"><Sparkle /></span>}
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** A drawn shape in its colour, or the ledger's picture for pieces without a drawn shape. */
function ItemPicture({ item }: { item: ClosetItem }) {
  return item.shape ? <ShapeIcon shape={item.shape} colour={item.colour} /> : <span className="cs-emoji" aria-hidden="true">{item.icon}</span>;
}

/** Faces of the companions who can wear an owned item that does not fit this one (initials; no portraits exist yet). */
function FitsOn({ wornBy }: { wornBy: readonly { id: string; name: string }[] }) {
  if (wornBy.length === 0) return null;
  return (
    <span className="cs-fits-on" aria-hidden="true">
      {wornBy.slice(0, 3).map((companion) => <span key={companion.id} className="cs-fits-face" data-testid={`fits-on-${companion.id}`}>{companion.name.slice(0, 1)}</span>)}
    </span>
  );
}

const LockIcon = () => (
  <svg viewBox="0 0 100 100" aria-hidden="true"><rect x="22" y="44" width="56" height="44" rx="10" fill="#ffc93c" stroke="#b7791f" strokeWidth="4" /><path d="M34 44V32a16 16 0 0 1 32 0v12" fill="none" stroke="#b7791f" strokeWidth="9" /><circle cx="50" cy="64" r="7" fill="#7a4b06" /></svg>
);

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
