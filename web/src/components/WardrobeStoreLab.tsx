import { WARDROBE_LOOK_CHANGED_EVENT } from "../lib/boardPortraitLook";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import {
  WARDROBE_STORE_CATALOG,
  WARDROBE_STORE_STORAGE_KEY,
  clearEquippedWardrobe,
  createCompanionShoppingVisit,
  createInitialWardrobeStoreState,
  equipWardrobeItem,
  getCompatibleWardrobeItems,
  getWardrobeBalance,
  isWardrobeStoreItemCompatible,
  parseWardrobeStoreState,
  purchaseWardrobeItem,
  recordWardrobeInteraction,
  resolveCompanionStoreDesire,
  resolveEquippedWardrobeSelection,
  resolveWardrobeItemSelection,
  saveWardrobeItemForLater,
  type WardrobeSelection,
  type CompanionItemOpinion,
  type CompanionShoppingVisit,
  type WardrobeStoreItem,
  type WardrobeStoreState,
} from "../lib/wardrobeStore";
import { collectionView, goalItemState, type RewardItem } from "../../../src/shared/rewardCatalog";
import { TryOnTray, type FitsOnCompanion } from "./TryOnTray";
import { COMPANION_MANIFEST } from "../companion/companions.generated";
import { resolvePreparedWardrobePresentation } from "../lib/wardrobeBodyProfiles";
import { postChartWearing, rewardForWardrobeItem, walletShopItems, withServerWallet, type ServerWallet } from "../lib/wardrobeWallet";
import { COINS_CHANGED_EVENT, type CoinsChangedDetail } from "./CallClock";
import { RewardCollection } from "./RewardCollection";
import "./WardrobeStoreLab.css";

/** Every companion she can call, on the body the dressing room dresses (same rule as the showroom's wardrobe model). */
const WARDROBE_FIT_ROSTER = COMPANION_MANIFEST.filter((entry) => !entry.introOnly).map((entry) => ({
  id: entry.id,
  name: entry.name,
  modelUrl: resolvePreparedWardrobePresentation(entry.id)?.bodyModelUrl ?? entry.companionConfig?.vrmUrl ?? entry.vrmUrl,
}));

/** Which other companions can wear this reward, by the same fit check the shop uses (owner 11/12: only what renders). */
export function companionsWhoCanWear(reward: RewardItem, exceptCompanionId: string): FitsOnCompanion[] {
  const item = WARDROBE_STORE_CATALOG.find((row) => row.id === reward.wardrobeItemId);
  if (!item || reward.kind !== "outfit") return [];
  return WARDROBE_FIT_ROSTER
    .filter((companion) => companion.id !== exceptCompanionId && isWardrobeStoreItemCompatible(item, companion.modelUrl, companion.id))
    .map(({ id, name }) => ({ id, name }));
}

export type WardrobeStoreCompanion = {
  id: string;
  name: string;
  modelUrl: string;
};

export type WardrobeShoppingContext = {
  mode: "entrance" | "review" | "try_on";
  visitId: string;
  walletBalance: number;
  companionWish: string;
  companionMood: { id: string; label: string };
  selectedItem: {
    id: string;
    name: string;
    price: number;
    category: "accessory" | "outfit";
    styleTags: string[];
    owned: boolean;
    saved: boolean;
    preferenceMatch: boolean;
    opinionVerdict: "love" | "like" | "unsure" | "reject";
    opinionReasons: string[];
    companionConsentsToWear: boolean;
  } | null;
  ownedItemIds: string[];
  savedItemIds: string[];
  /** She just bought the companion's wish (owner, 2026-11-12): the companion celebrates it. */
  wishFulfilled?: { itemId: string; name: string };
  /** A goal item she tapped in her closet (reward goals, 2026-12-02): facts only, her companion's persona reacts. */
  goalItem?: { itemId: string; name: string; state: "locked" | "unlocked" | "owned"; price: number; coins: number };
};

export type WardrobeShoppingEvent = {
  type: "item_reviewed" | "try_on_started";
  itemId: string;
};

export type WardrobeStoreDebugEvent = {
  type:
    | "wardrobe_store_mounted"
    | "wardrobe_item_reviewed"
    | "wardrobe_try_on_started"
    | "wardrobe_voice_requested"
    | "wardrobe_store_exited";
  context: WardrobeShoppingContext;
};

export type WardrobeStoreCall = {
  talkPhase: "idle" | "listening" | "thinking" | "speaking";
  responseText: string;
  error: string | null;
  onAskVoice: () => void;
};

type WardrobeCompanionState =
  | "ready"
  | "listening"
  | "thinking"
  | "speaking"
  | "unavailable";

function CompanionStateBubble({
  companionName,
  headAnchor,
  state,
  view,
}: {
  companionName: string;
  headAnchor?: { x: number; y: number } | null;
  state: WardrobeCompanionState;
  view: "portrait" | "full-body";
}) {
  if (state === "ready") return null;
  const label = state[0]?.toUpperCase() + state.slice(1);
  const hasHeadAnchor = Boolean(headAnchor);
  const anchorSide = (headAnchor?.x ?? 0.5) > 0.72 ? "left" : "right";
  const anchorStyle = headAnchor
    ? ({
        "--companion-head-x": `${Math.round(headAnchor.x * 100)}%`,
        "--companion-head-y": `${Math.round(headAnchor.y * 100)}%`,
      } as CSSProperties)
    : undefined;
  return (
    <div
      aria-label={`${companionName} is ${state}`}
      className={`wardrobe-store-lab__companion-state is-${view} is-${state}${hasHeadAnchor ? ` is-head-anchored is-anchor-${anchorSide}` : ""}`}
      role={state === "unavailable" ? "alert" : "status"}
      style={anchorStyle}
    >
      <span aria-hidden>{state === "thinking" ? "•••" : state === "speaking" ? "◖))" : "●"}</span>
      <strong>{label}</strong>
    </div>
  );
}

export type WardrobeStoreLabProps = {
  companion: WardrobeStoreCompanion;
  companionPreview?:
    | ReactNode
    | ((view: "full_body" | "portrait") => ReactNode);
  companionHeadAnchor?: { x: number; y: number } | null;
  call?: WardrobeStoreCall;
  onWardrobeChange: (selection: WardrobeSelection) => void;
  onShoppingContextChange?: (context: WardrobeShoppingContext) => void;
  onDebugEvent?: (event: WardrobeStoreDebugEvent) => void;
  debugTraceLink?: string | null;
  debugTraceCopyStatus?: string | null;
  onCopyDebugTraceLink?: () => void;
  onExit: () => void;
  exitLabel?: string;
  visitSeed?: string;
  /** The earned call: coins and ownership come from her saved wallet on the server, never demo coins. */
  wallet?: { childId: string };
  /** Testing mode (owner 2026-11-14): every item is lent for try-on; nothing is bought or saved. */
  testingCloset?: boolean;
};

function CompanionVoiceButton({
  call,
  companionName,
  onVoiceRequested,
}: {
  call: WardrobeStoreCall | undefined;
  companionName: string;
  onVoiceRequested?: () => void;
}) {
  if (!call) return null;
  return (
    <button
      type="button"
      className="wardrobe-store-lab__voice-button"
      aria-label={`Talk to ${companionName} by voice`}
      disabled={call.talkPhase === "thinking" || call.talkPhase === "speaking"}
      onClick={() => {
        onVoiceRequested?.();
        call.onAskVoice();
      }}
    >
      <span aria-hidden>🎙</span> Talk
    </button>
  );
}

type ShopMode = "entrance" | "review" | "try-on";
type ShopFilter = "all" | "accessories" | "outfits";

type PurchaseConfirmation = {
  item: WardrobeStoreItem;
  balanceBefore: number;
  balanceAfter: number;
};

function renderCompanionPreview(
  preview: WardrobeStoreLabProps["companionPreview"],
  view: "full_body" | "portrait",
) {
  return typeof preview === "function" ? preview(view) : preview;
}

/** In the earned call the shop keeps her look per child; coins and ownership always come from the server. */
function storeStorageKey(wallet: WardrobeStoreLabProps["wallet"]): string {
  return wallet ? `${WARDROBE_STORE_STORAGE_KEY}:${wallet.childId}` : WARDROBE_STORE_STORAGE_KEY;
}

function loadStoreState(key = WARDROBE_STORE_STORAGE_KEY): WardrobeStoreState {
  if (typeof window === "undefined") return createInitialWardrobeStoreState();
  try {
    const saved = window.localStorage.getItem(key);
    if (!saved) return createInitialWardrobeStoreState();
    const parsed = parseWardrobeStoreState(JSON.parse(saved) as unknown);
    // Owner 2026-11-11: no look migration between companions; a look saved under "matilda" stays Matilda's.
    if (parsed) return parsed;
    console.error(" 🎮 [wardrobe-store-lab] state_load rejected reason=invalid_schema");
  } catch (error: unknown) {
    console.error(" 🎮 [wardrobe-store-lab] state_load failed", error);
  }
  return createInitialWardrobeStoreState();
}

function saveStoreState(state: WardrobeStoreState, key = WARDROBE_STORE_STORAGE_KEY): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(state));
  } catch (error: unknown) {
    console.error(" 🎮 [wardrobe-store-lab] state_save failed", error);
  }
  window.dispatchEvent(new Event(WARDROBE_LOOK_CHANGED_EVENT));
}

function createEventId(prefix: string): string {
  const randomPart =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  return `${prefix}-${randomPart}`;
}

/** The outfit she is building in the try-on (W9): what is drawn, and which shop item fills each slot. */
export type TryOnLook = { selection: WardrobeSelection; itemIds: { accessory?: string; outfit?: string } };

/** Each try-on goes on top of the try-on already showing, so pieces combine; the first starts from what she wears. */
export function nextTryOnLook(
  state: WardrobeStoreState,
  companion: WardrobeStoreCompanion,
  itemId: string,
  testing: boolean,
  current: TryOnLook | null,
): TryOnLook {
  const item = WARDROBE_STORE_CATALOG.find(candidate => candidate.id === itemId);
  const worn = state.equippedByCompanion[companion.id] ?? {};
  const base: TryOnLook = current ?? {
    selection: resolveEquippedWardrobeSelection(state, companion.id, companion.modelUrl, { testing }),
    itemIds: { accessory: worn.accessoryItemId, outfit: worn.outfitItemId },
  };
  if (!item) return base;
  const preview = resolveWardrobeItemSelection(item);
  return item.asset.kind === "accessory"
    ? { selection: { ...base.selection, accessoryId: preview.accessoryId }, itemIds: { ...base.itemIds, accessory: item.id } }
    : {
        selection: { ...base.selection, outfitId: preview.outfitId, outfitMaterialVariant: preview.outfitMaterialVariant },
        itemIds: { ...base.itemIds, outfit: item.id },
      };
}

/** "Wear" puts on every piece of the built outfit she owns; a piece she has not bought stays tried-on only. */
export function equipTryOnLook(
  state: WardrobeStoreState,
  companion: WardrobeStoreCompanion,
  look: TryOnLook,
  testing: boolean,
): { state: WardrobeStoreState; equipped: string[]; skipped: string[] } {
  let next = state;
  const equipped: string[] = [];
  const skipped: string[] = [];
  for (const itemId of [look.itemIds.accessory, look.itemIds.outfit]) {
    if (!itemId) continue;
    const result = equipWardrobeItem(next, companion.id, itemId, companion.modelUrl, { testing });
    if (result.status === "equipped") {
      next = result.state;
      equipped.push(itemId);
    } else {
      skipped.push(itemId);
    }
  }
  return { state: next, equipped, skipped };
}

function Wallet({ balance, real }: { balance: number; real: boolean }) {
  return (
    <div className="wardrobe-store-lab__wallet" aria-live="polite">
      <span aria-hidden>●</span> {balance} {real ? "coins" : "demo coins"}
    </div>
  );
}

function WardrobeItemThumbnail({ item }: { item: WardrobeStoreItem }) {
  if (item.asset.kind === "accessory") {
    return <span className="wardrobe-item-thumbnail is-accessory">{item.icon}</span>;
  }

  const silhouette = "dress";
  // White tint means "the fabric as is"; the ribbon dress fabric is navy, so its picture is navy.
  const tint = item.asset.materialVariant.tint;
  const color = item.templateId === "ribbon-dress" && tint.toLowerCase() === "#ffffff" ? "#26315e" : tint;
  const style = { "--wardrobe-thumbnail-color": color } as CSSProperties;

  return (
    <span
      aria-hidden
      className={`wardrobe-item-thumbnail is-${silhouette}`}
      data-testid={`wardrobe-thumbnail-${item.id}`}
      data-thumbnail-color={color}
      data-thumbnail-silhouette={silhouette}
      style={style}
    >
      <svg viewBox="0 0 64 64" focusable="false">
        {silhouette === "dress" && (
          <>
            <path d="M24 9h6v9h4V9h6l3 15-5 5 11 25H15l11-25-5-5 3-15Z" />
            <path className="wardrobe-item-thumbnail__detail" d="M26 18h12M20 47h24" />
          </>
        )}
      </svg>
    </span>
  );
}

function priceLabel(item: WardrobeStoreItem, state: WardrobeStoreState): string {
  if (state.ownedItemIds.includes(item.id)) return "Owned";
  if (state.savedItemIds.includes(item.id)) return "Saved";
  return `${item.price} coins`;
}

function createShoppingContext(input: {
  mode: WardrobeShoppingContext["mode"];
  state: WardrobeStoreState;
  item: WardrobeStoreItem | null;
  companionWish: string;
  preferenceMatch: boolean;
  visit: CompanionShoppingVisit;
  opinion: CompanionItemOpinion | null;
  wishFulfilled?: WardrobeStoreItem | null;
  goalItem?: WardrobeShoppingContext["goalItem"] | null;
}): WardrobeShoppingContext {
  return {
    ...(input.wishFulfilled ? { wishFulfilled: { itemId: input.wishFulfilled.id, name: input.wishFulfilled.name } } : {}),
    ...(input.goalItem ? { goalItem: input.goalItem } : {}),
    mode: input.mode,
    visitId: input.visit.id,
    walletBalance: getWardrobeBalance(input.state),
    companionWish: input.companionWish,
    companionMood: {
      id: input.visit.mood.id,
      label: input.visit.mood.label,
    },
    selectedItem: input.item
      ? {
          id: input.item.id,
          name: input.item.name,
          price: input.item.price,
          category: input.item.asset.kind,
          styleTags: [...input.item.styleTags],
          owned: input.state.ownedItemIds.includes(input.item.id),
          saved: input.state.savedItemIds.includes(input.item.id),
          preferenceMatch: input.preferenceMatch,
          opinionVerdict: input.opinion?.verdict ?? "unsure",
          opinionReasons: [...(input.opinion?.reasons ?? [])],
          companionConsentsToWear:
            input.opinion?.companionConsentsToWear ?? true,
        }
      : null,
    ownedItemIds: [...input.state.ownedItemIds],
    savedItemIds: [...input.state.savedItemIds],
  };
}

export function WardrobeStoreLab({
  companion,
  companionPreview,
  companionHeadAnchor,
  call,
  onWardrobeChange,
  onShoppingContextChange,
  onDebugEvent,
  debugTraceLink,
  debugTraceCopyStatus,
  onCopyDebugTraceLink,
  onExit,
  exitLabel = "Back to the call",
  visitSeed,
  wallet,
  testingCloset = false,
}: WardrobeStoreLabProps) {
  const storageKey = storeStorageKey(wallet);
  const [storeState, setStoreState] = useState<WardrobeStoreState>(() => {
    if (!testingCloset || wallet) return loadStoreState(storageKey);
    console.log(` 🎮 [wardrobe-store-lab] [testing-closet] [lent] items=${WARDROBE_STORE_CATALOG.length}`);
    return { ...createInitialWardrobeStoreState(), ownedItemIds: WARDROBE_STORE_CATALOG.map((item) => item.id) };
  });
  const [buying, setBuying] = useState(false);
  /** Her owned reward ids from the same server wallet the shop spends; null until it loads. */
  const [ownedRewardIds, setOwnedRewardIds] = useState<string[] | null>(null);
  /** Goal items she has unlocked by her own work (reward goals, 2026-12-02); the server refuses to sell the rest. */
  const [unlockedRewardIds, setUnlockedRewardIds] = useState<string[]>([]);
  /** The goal item she last tapped in her closet, for her companion's facts. */
  const [lookedAtGoal, setLookedAtGoal] = useState<RewardItem | null>(null);
  const walletChildId = wallet?.childId;
  /** The look her chart already has, so an unrelated save never re-stamps when she chose it. */
  const sentLookRef = useRef<string | null>(null);
  useEffect(() => {
    if (!walletChildId) return;
    let cancelled = false;
    fetch(`/api/rewards/wallet/${encodeURIComponent(walletChildId)}`)
      .then((response) => response.json() as Promise<ServerWallet>)
      .then((loaded) => {
        if (cancelled) return;
        setStoreState((prior) => withServerWallet(prior, loaded));
        const chartLook = loaded.wearing?.[companion.id];
        if (chartLook) sentLookRef.current = `${companion.id}|${chartLook.outfitItemId ?? ""}|${chartLook.accessoryItemId ?? ""}`;
        setOwnedRewardIds(loaded.ownedRewardIds);
        setUnlockedRewardIds(loaded.unlockedRewardIds ?? []);
        console.log(` 🎮 [wardrobe-store] [wallet] [loaded] child=${walletChildId} coins=${loaded.coins} owned=${loaded.ownedRewardIds.length}`);
      })
      .catch((error: unknown) => console.error(` 🎮 [wardrobe-store] [wallet] [failed] child=${walletChildId}`, error));
    return () => { cancelled = true; };
  }, [walletChildId]);
  const [mode, setMode] = useState<ShopMode>("entrance");
  const [filter, setFilter] = useState<ShopFilter>("all");
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [confirmation, setConfirmation] =
    useState<PurchaseConfirmation | null>(null);
  const [closetOpen, setClosetOpen] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const debugMountVisitIdRef = useRef<string | null>(null);
  const tryOnLookRef = useRef<TryOnLook | null>(null);

  // Testing mode offers every item on every companion, approved or not, so a grown-up can see what fits (owner 2026-11-14).
  const testingAll = testingCloset && !wallet;
  const compatibleItems = useMemo(
    () => testingAll ? [...WARDROBE_STORE_CATALOG]
      : getCompatibleWardrobeItems(WARDROBE_STORE_CATALOG, companion.modelUrl, companion.id),
    [companion.id, companion.modelUrl, testingAll],
  );
  const [shoppingVisit] = useState(() =>
    createCompanionShoppingVisit({
      companionId: companion.id,
      items: compatibleItems,
      state: storeState,
      visitSeed: visitSeed ?? createEventId("shopping-visit"),
    }),
  );
  const selectedItem =
    compatibleItems.find((item) => item.id === selectedItemId) ?? null;
  const shelfItems = wallet ? walletShopItems(compatibleItems, storeState.ownedItemIds) : compatibleItems;
  const visibleItems = shelfItems.filter((item) => {
    if (filter === "all") return true;
    return filter === "accessories"
      ? item.asset.kind === "accessory"
      : item.asset.kind === "outfit";
  });
  const activeDesire = resolveCompanionStoreDesire(companion.id, storeState);
  // The wish as one item she can see and work toward (owner, 2026-11-12): the cheapest one on her shelf.
  const wishItem = shelfItems
    .filter((item) => activeDesire.matchingItemIds.includes(item.id) && !storeState.ownedItemIds.includes(item.id))
    .sort((left, right) => left.price - right.price)[0] ?? null;
  const [wishGranted, setWishGranted] = useState<WardrobeStoreItem | null>(null);
  const balance = getWardrobeBalance(storeState);
  const ownedItems = WARDROBE_STORE_CATALOG.filter((item) =>
    storeState.ownedItemIds.includes(item.id),
  );
  const savedItems = WARDROBE_STORE_CATALOG.filter((item) =>
    storeState.savedItemIds.includes(item.id),
  );
  const selectedPreferenceMatch = selectedItem
    ? activeDesire.matchingItemIds.includes(selectedItem.id)
    : false;
  const selectedOpinion = selectedItem
    ? shoppingVisit.itemOpinions[selectedItem.id] ?? null
    : null;
  const shoppingContext = useMemo<WardrobeShoppingContext>(
    () => createShoppingContext({
      mode: mode === "try-on" ? "try_on" : mode,
      state: storeState,
      item: selectedItem,
      companionWish: activeDesire.label,
      preferenceMatch: selectedPreferenceMatch,
      visit: shoppingVisit,
      opinion: selectedOpinion,
      wishFulfilled: wishGranted,
      goalItem: lookedAtGoal && lookedAtGoal.price !== undefined ? {
        itemId: lookedAtGoal.id, name: lookedAtGoal.name, price: lookedAtGoal.price, coins: getWardrobeBalance(storeState),
        state: goalItemState(lookedAtGoal.id, { owned: ownedRewardIds ?? [], unlocked: unlockedRewardIds }) ?? "locked",
      } : null,
    }),
    [
      lookedAtGoal,
      ownedRewardIds,
      unlockedRewardIds,
      wishGranted,
      activeDesire.label,
      mode,
      selectedItem,
      selectedPreferenceMatch,
      selectedOpinion,
      shoppingVisit,
      storeState,
    ],
  );

  // Owner 2026-11-25: what she puts on her companion is saved to her chart, so every room (board, call, 3D games)
  // shows it. Sent only when the worn look changes, and only in her real-coin closet.
  const persist = useCallback((nextState: WardrobeStoreState) => {
    setStoreState(nextState);
    if (!testingCloset || wallet) saveStoreState(nextState, storageKey);
    if (!walletChildId) return;
    const worn = nextState.equippedByCompanion[companion.id] ?? {};
    const key = `${companion.id}|${worn.outfitItemId ?? ""}|${worn.accessoryItemId ?? ""}`;
    if (sentLookRef.current === key) return;
    sentLookRef.current = key;
    postChartWearing(walletChildId, companion.id, worn)
      .catch((error: unknown) => console.error(` 🎮 [wardrobe] [wearing] [save-failed] child=${walletChildId} companion=${companion.id}`, error));
  }, [storageKey, testingCloset, wallet, walletChildId, companion.id]);

  const contextFor = useCallback(
    (
      item: WardrobeStoreItem | null,
      nextMode: WardrobeShoppingContext["mode"],
      state: WardrobeStoreState,
    ) =>
      createShoppingContext({
        mode: nextMode,
        state,
        item,
        companionWish: activeDesire.label,
        preferenceMatch: item
          ? activeDesire.matchingItemIds.includes(item.id)
          : false,
        visit: shoppingVisit,
        opinion: item ? shoppingVisit.itemOpinions[item.id] ?? null : null,
      }),
    [activeDesire.label, activeDesire.matchingItemIds, shoppingVisit],
  );

  const restoreEquippedLook = useCallback(
    (state: WardrobeStoreState) => {
      tryOnLookRef.current = null;
      onWardrobeChange(
        resolveEquippedWardrobeSelection(
          state,
          companion.id,
          companion.modelUrl,
          { testing: testingAll },

        ),
      );
    },
    [companion.id, companion.modelUrl, onWardrobeChange, testingAll],
  );

  useEffect(() => {
    setMode("entrance");
    setFilter("all");
    setSelectedItemId(null);
    setConfirmation(null);
    setClosetOpen(false);
    setStatusMessage(null);
    onWardrobeChange(
      resolveEquippedWardrobeSelection(
        storeState,
        companion.id,
        companion.modelUrl,
          { testing: testingAll },

      ),
    );
    console.log(
      ` 🎮 [wardrobe-store-lab] companion_entered companion=${companion.id} mood=${shoppingVisit.mood.id} compatible_items=${compatibleItems.length}`,
    );
    // Persisted state is intentionally read only when the companion changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companion.id, companion.modelUrl, onWardrobeChange, testingAll]);

  useEffect(() => {
    onShoppingContextChange?.(shoppingContext);
  }, [onShoppingContextChange, shoppingContext]);

  useEffect(() => {
    if (!onDebugEvent || debugMountVisitIdRef.current === shoppingVisit.id) return;
    debugMountVisitIdRef.current = shoppingVisit.id;
    onDebugEvent({ type: "wardrobe_store_mounted", context: shoppingContext });
  }, [onDebugEvent, shoppingContext, shoppingVisit.id]);

  /** Her shop signal to the server (owner, 2026-11-12), only in her real-coin shop; never learning evidence. */
  const sendWardrobeSignal = useCallback(
    (itemId: string, action: "previewed" | "purchased" | "equipped" | "left_try_on" | "saved") => {
      if (!walletChildId) return;
      fetch(`/api/child/${encodeURIComponent(walletChildId)}/wardrobe-signal`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ companionId: companion.id, itemId, action, verdict: shoppingVisit.itemOpinions[itemId]?.verdict }),
      }).catch((error) => console.warn(` 🎮 [wardrobe-signal] [send] [failed] item=${itemId} action=${action}`, error));
    },
    [walletChildId, companion.id, shoppingVisit],
  );

  const recordInteraction = useCallback(
    (
      state: WardrobeStoreState,
      itemId: string,
      action: "previewed" | "purchased" | "equipped" | "left_try_on",
      evidenceStream: "engagement" | "companion",
    ) => {
      sendWardrobeSignal(itemId, action);
      return recordWardrobeInteraction(state, {
        id: createEventId(`wardrobe-${action}`),
        companionId: companion.id,
        itemId,
        action,
        evidenceStream,
        occurredAt: new Date().toISOString(),
      });
    },
    [companion.id, sendWardrobeSignal],
  );

  const previewItemInTryOn = (
    item: WardrobeStoreItem,
    baseState: WardrobeStoreState,
    stackOnCurrent = false,
  ) => {
    const nextState = recordInteraction(
      baseState,
      item.id,
      "previewed",
      "engagement",
    );
    persist(nextState);
    setSelectedItemId(item.id);
    setMode("try-on");
    setConfirmation(null);
    setStatusMessage(null);
    const look = nextTryOnLook(nextState, companion, item.id, testingAll, stackOnCurrent ? tryOnLookRef.current : null);
    tryOnLookRef.current = look;
    onWardrobeChange(look.selection);
    const context = contextFor(item, "try_on", nextState);
    console.log(
      ` 🎮 [wardrobe-store-lab] try_on opened companion=${companion.id} item=${item.id} variant=${item.asset.kind === "outfit" ? item.asset.materialVariant.id : "none"} mood=${shoppingVisit.mood.id} verdict=${context.selectedItem?.opinionVerdict ?? "none"} conversation=waiting_for_child`,
    );
    onDebugEvent?.({ type: "wardrobe_try_on_started", context });
  };

  const selectItem = (item: WardrobeStoreItem) => {
    if (mode === "try-on") {
      if (selectedItem?.id === item.id) return;
      const nextState = selectedItem
        ? recordInteraction(
            storeState,
            selectedItem.id,
            "left_try_on",
            "engagement",
          )
        : storeState;
      console.log(
        ` 🎮 [wardrobe-store-lab] try_on switched companion=${companion.id} from=${selectedItem?.id ?? "none"} to=${item.id}`,
      );
      previewItemInTryOn(item, nextState, true);
      return;
    }
    setSelectedItemId(item.id);
    setMode("review");
    setConfirmation(null);
    setStatusMessage(null);
    const context = contextFor(item, "review", storeState);
    console.log(
      ` 🎮 [wardrobe-store-lab] item_reviewed companion=${companion.id} item=${item.id} mood=${shoppingVisit.mood.id} verdict=${context.selectedItem?.opinionVerdict ?? "none"}`,
    );
    onDebugEvent?.({ type: "wardrobe_item_reviewed", context });
  };

  const enterTryOn = (item: WardrobeStoreItem) => {
    previewItemInTryOn(item, storeState);
  };

  const requestCompanionVoice = () => {
    onDebugEvent?.({ type: "wardrobe_voice_requested", context: shoppingContext });
    console.log(
      ` 🎮 [wardrobe-store-lab] voice_requested companion=${companion.id} mode=${shoppingContext.mode} item=${shoppingContext.selectedItem?.id ?? "none"}`,
    );
  };

  const returnToReview = () => {
    if (!selectedItem) return;
    const nextState = recordInteraction(
      storeState,
      selectedItem.id,
      "left_try_on",
      "engagement",
    );
    persist(nextState);
    restoreEquippedLook(nextState);
    setMode("review");
    setConfirmation(null);
    setStatusMessage(null);
    console.log(
      ` 🎮 [wardrobe-store-lab] try_on left companion=${companion.id} item=${selectedItem.id}`,
    );
  };

  const saveForLater = (item: WardrobeStoreItem) => {
    if (testingAll) { equipOwnedItem(item); return; }
    const saved = saveWardrobeItemForLater(
      storeState,
      item.id,
      companion.modelUrl,
      companion.id,
    );
    if (saved.status !== "saved" && saved.status !== "already_saved") {
      setStatusMessage(`Could not save this item (${saved.status}).`);
      console.error(
        ` 🎮 [wardrobe-store-lab] item_save rejected companion=${companion.id} item=${item.id} reason=${saved.status}`,
      );
      return;
    }
    persist(saved.state);
    sendWardrobeSignal(item.id, "saved");
    restoreEquippedLook(saved.state);
    setMode("review");
    setConfirmation(null);
    setStatusMessage(`${item.name} saved for later`);
    console.log(
      ` 🎮 [wardrobe-store-lab] item_saved companion=${companion.id} item=${item.id} balance=${getWardrobeBalance(saved.state)}`,
    );
  };

  /** Wear from the collection: an owned outfit that fits this companion; games are played from the map. */
  // A Wear button always works: only what fits this companion gets one (2026-11-15, Princess's cat ears).
  const canWearFromCollection = (reward: RewardItem) => reward.kind === "outfit" && compatibleItems.some((row) => row.id === reward.wardrobeItemId);
  const rewardTint = (reward: RewardItem) => { const asset = WARDROBE_STORE_CATALOG.find((row) => row.id === reward.wardrobeItemId)?.asset; return asset?.kind === "outfit" ? asset.materialVariant?.tint : undefined; };
  const wearFromCollection = (reward: RewardItem) => {
    const item = compatibleItems.find((row) => row.id === reward.wardrobeItemId);
    if (!item) {
      setStatusMessage(reward.kind === "game" ? `${reward.name} is played from your map.` : `${reward.name} does not fit ${companion.name}.`);
      console.log(` 🎮 [wardrobe-store] [collection-use] [unavailable] companion=${companion.id} reward=${reward.id}`);
      return;
    }
    equipOwnedItem(item);
  };

  const equipOwnedItem = (item: WardrobeStoreItem) => {
    const look = tryOnLookRef.current;
    if (look && (look.itemIds.accessory === item.id || look.itemIds.outfit === item.id)) {
      const worn = equipTryOnLook(storeState, companion, look, testingAll);
      if (worn.equipped.includes(item.id)) {
        const nextState = worn.equipped.reduce((state, id) => recordInteraction(state, id, "equipped", "companion"), worn.state);
        persist(nextState);
        restoreEquippedLook(nextState);
        setSelectedItemId(item.id);
        setMode("try-on");
        setConfirmation(null);
        setStatusMessage(`${item.name} equipped`);
        console.log(` 🎮 [wardrobe-store-lab] outfit_equipped companion=${companion.id} items=${worn.equipped.join(",")} tried_only=${worn.skipped.join(",") || "none"}`);
        return;
      }
    }
    const equipped = equipWardrobeItem(
      storeState,
      companion.id,
      item.id,
      companion.modelUrl,
      { testing: testingAll },
    );
    if (equipped.status !== "equipped") {
      setStatusMessage(`Could not equip this item (${equipped.status}).`);
      console.error(
        ` 🎮 [wardrobe-store-lab] equip rejected companion=${companion.id} item=${item.id} reason=${equipped.status}`,
      );
      return;
    }
    const nextState = recordInteraction(
      equipped.state,
      item.id,
      "equipped",
      "companion",
    );
    persist(nextState);
    restoreEquippedLook(nextState);
    setSelectedItemId(item.id);
    setMode("try-on");
    setConfirmation(null);
    setStatusMessage(`${item.name} equipped`);
    console.log(
      ` 🎮 [wardrobe-store-lab] item_equipped companion=${companion.id} item=${item.id}`,
    );
  };

  const buyAndWear = () => {
    if (!selectedItem) return;
    // Testing mode lends everything: "wear it" just puts it on, nothing is bought.
    if (testingAll) { equipOwnedItem(selectedItem); return; }
    if (wallet) {
      void buyWithSavedCoins(selectedItem);
      return;
    }
    completePurchase(selectedItem, storeState);
  };

  /** The earned call's purchase: the server charges her saved coins first, then the closet updates. */
  const buyWithSavedCoins = async (item: WardrobeStoreItem) => {
    if (!wallet || buying) return;
    const reward = rewardForWardrobeItem(item.id);
    if (reward?.price === undefined) {
      setStatusMessage(`${item.name} can only be found in treasure chests.`);
      return;
    }
    if (goalItemState(reward.id, { owned: ownedRewardIds ?? [], unlocked: unlockedRewardIds }) === "locked") {
      setStatusMessage(`${item.name} is still locked. Fill every goal arch in a day to unlock it.`);
      console.log(` 🎮 [wardrobe-store] [purchase] [locked] child=${wallet.childId} item=${item.id}`);
      return;
    }
    const short = reward.price - getWardrobeBalance(storeState);
    if (short > 0) {
      setStatusMessage(`You need ${short} more coins. Finish a board to earn more.`);
      console.log(` 🎮 [wardrobe-store] [purchase] [short] child=${wallet.childId} item=${item.id} short=${short}`);
      return;
    }
    setBuying(true);
    try {
      const response = await fetch("/api/rewards/purchase", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ childId: wallet.childId, receiptId: `wardrobe:${wallet.childId}:${item.id}`, offer: { kind: "outfit", itemId: reward.id } }),
      });
      const result = (await response.json()) as { ok: boolean; reason?: string; balance?: number };
      if (!result.ok) {
        setStatusMessage(result.reason === "not_enough_coins" ? "Not enough coins yet. Finish a board to earn more."
          : result.reason === "locked" ? `${item.name} is still locked. Fill every goal arch in a day to unlock it.`
          : `Purchase could not be completed (${result.reason ?? "unknown"}).`);
        console.error(` 🎮 [wardrobe-store] [purchase] [refused] child=${wallet.childId} item=${item.id} reason=${result.reason}`);
        return;
      }
      console.log(` 🎮 [wardrobe-store] [purchase] [paid] child=${wallet.childId} item=${item.id} balance=${result.balance}`);
      if (typeof result.balance === "number") {
        window.dispatchEvent(new CustomEvent<CoinsChangedDetail>(COINS_CHANGED_EVENT, { detail: { childId: wallet.childId, coins: result.balance } }));
      }
      setOwnedRewardIds((prior) => (prior && !prior.includes(reward.id) ? [...prior, reward.id] : prior));
      completePurchase(item, storeState);
    } catch (error: unknown) {
      setStatusMessage("The shop could not reach your coins. Try again.");
      console.error(` 🎮 [wardrobe-store] [purchase] [failed] child=${wallet.childId} item=${item.id}`, error);
    } finally {
      setBuying(false);
    }
  };

  const completePurchase = (selectedItem: WardrobeStoreItem, storeState: WardrobeStoreState) => {
    const balanceBefore = getWardrobeBalance(storeState);
    const purchase = purchaseWardrobeItem(storeState, {
      itemId: selectedItem.id,
      companionId: companion.id,
      companionModelUrl: companion.modelUrl,
      transactionId: createEventId("wardrobe-purchase"),
      occurredAt: new Date().toISOString(),
    });
    if (purchase.status !== "purchased") {
      setStatusMessage(
        purchase.status === "insufficient_funds"
          ? "Not enough demo coins yet. Saving is always available."
          : `Purchase could not be completed (${purchase.status}).`,
      );
      console.error(
        ` 🎮 [wardrobe-store-lab] purchase rejected companion=${companion.id} item=${selectedItem.id} reason=${purchase.status}`,
      );
      return;
    }
    const equipped = equipWardrobeItem(
      purchase.state,
      companion.id,
      selectedItem.id,
      companion.modelUrl,
    );
    if (equipped.status !== "equipped") {
      setStatusMessage(`Purchase completed, but equip failed (${equipped.status}).`);
      console.error(
        ` 🎮 [wardrobe-store-lab] purchase_equip failed companion=${companion.id} item=${selectedItem.id} reason=${equipped.status}`,
      );
      return;
    }
    const purchasedState = recordInteraction(
      recordInteraction(equipped.state, selectedItem.id, "purchased", "engagement"),
      selectedItem.id,
      "equipped",
      "companion",
    );
    persist(purchasedState);
    restoreEquippedLook(purchasedState);
    if (activeDesire.matchingItemIds.includes(selectedItem.id)) {
      setWishGranted(selectedItem);
      console.log(` 🎮 [wardrobe-store] [wish] [fulfilled] companion=${companion.id} item=${selectedItem.id}`);
    }
    setConfirmation({
      item: selectedItem,
      balanceBefore,
      balanceAfter: getWardrobeBalance(purchasedState),
    });
    setStatusMessage(null);
    console.log(
      ` 🎮 [wardrobe-store-lab] purchase completed companion=${companion.id} item=${selectedItem.id} balance=${getWardrobeBalance(purchasedState)}`,
    );
  };

  const wearOriginalLook = () => {
    const nextState = clearEquippedWardrobe(storeState, companion.id);
    persist(nextState);
    onWardrobeChange({ accessoryId: "none", outfitId: "none" });
    setMode("entrance");
    setSelectedItemId(null);
    setConfirmation(null);
    setStatusMessage(`${companion.name}’s original look restored`);
    console.log(
      ` 🎮 [wardrobe-store-lab] original_look restored companion=${companion.id}`,
    );
  };

  const exitStore = () => {
    restoreEquippedLook(storeState);
    onDebugEvent?.({ type: "wardrobe_store_exited", context: shoppingContext });
    console.log(
      ` 🎮 [wardrobe-store-lab] store_exited companion=${companion.id} mode=${mode}`,
    );
    onExit();
  };

  const callStatus =
    call?.talkPhase === "listening"
      ? "listening"
      : call?.talkPhase === "thinking"
        ? "thinking"
        : call?.talkPhase === "speaking"
          ? "speaking"
          : "ready";
  const companionState: WardrobeCompanionState = call?.error
    ? "unavailable"
    : callStatus;
  const opinionLabel =
    selectedOpinion?.verdict === "love"
      ? "I love this"
      : selectedOpinion?.verdict === "like"
        ? "I like this"
        : selectedOpinion?.verdict === "reject"
          ? "Not for me today"
          : "I’m not sure yet";

  const content = (
    <section
      aria-label="Companion shopping sandbox"
      className="wardrobe-store-lab"
      data-mode={mode}
      onPointerDown={(event) => event.stopPropagation()}
      onPointerUp={(event) => event.stopPropagation()}
    >
      <header className="wardrobe-store-lab__header">
        <div className="wardrobe-store-lab__identity">
          <span>Shopping call with</span>
          <h1>Shopping with {companion.name}</h1>
          <i><b aria-hidden /> Connected</i>
        </div>
        <div className="wardrobe-store-lab__header-actions">
          {debugTraceLink && onCopyDebugTraceLink && (
            <div className="wardrobe-store-lab__debug-trace">
              <button
                type="button"
                aria-label="Copy debug log"
                onClick={onCopyDebugTraceLink}
              >
                Copy debug log
              </button>
              {debugTraceCopyStatus && (
                <span role="status">{debugTraceCopyStatus}</span>
              )}
            </div>
          )}
          <Wallet balance={balance} real={Boolean(wallet)} />
          <button type="button" onClick={() => setClosetOpen(true)}>
            {companion.name}’s closet
          </button>
          <button type="button" onClick={exitStore}>{exitLabel}</button>
        </div>
      </header>

      <div className="wardrobe-store-lab__body">
        <main className={`wardrobe-store-lab__stage is-${mode}`}>
          {mode === "entrance" && (
            <div
              aria-label={`${companion.name} store entrance`}
              className="wardrobe-store-lab__entrance"
            >
              <div className="wardrobe-store-lab__entrance-preview">
                {renderCompanionPreview(companionPreview, "full_body") ?? (
                  <div className="wardrobe-store-lab__preview-missing">Full-body VRM preview</div>
                )}
              </div>
              <div className="wardrobe-store-lab__entrance-copy">
                <h2>What should we look at?</h2>
                {wallet && ownedRewardIds && (
                  <div className="wardrobe-store-lab__collection" data-testid="wardrobe-store-collection">
                    <RewardCollection ownedIds={ownedRewardIds} onUse={wearFromCollection} canUse={canWearFromCollection} tintOf={rewardTint} fitsOnOf={(reward) => companionsWhoCanWear(reward, companion.id)} />
                  </div>
                )}
              </div>
            </div>
          )}

          {mode === "review" && selectedItem && (
            <div className="wardrobe-store-lab__product">
              <div className="wardrobe-store-lab__product-kicker">
                {selectedItem.asset.kind === "accessory" ? "Accessory" : "Outfit"}
                {activeDesire.matchingItemIds.includes(selectedItem.id) && (
                  <span>Matches {companion.name}’s wish</span>
                )}
              </div>
              <div className="wardrobe-store-lab__product-art" aria-hidden>
                <WardrobeItemThumbnail item={selectedItem} />
              </div>
              <div className="wardrobe-store-lab__product-copy">
                <div>
                  <h2>{selectedItem.name}</h2>
                  <p>{selectedItem.styleTags.join(" · ")}</p>
                </div>
                <strong>{priceLabel(selectedItem, storeState)}</strong>
              </div>
              <div className="wardrobe-store-lab__product-actions">
                <button
                  type="button"
                  className="is-primary"
                  aria-label={`Try on ${selectedItem.name}`}
                  onClick={() => enterTryOn(selectedItem)}
                >
                  Try it on
                </button>
                <button
                  type="button"
                  aria-label={`Save ${selectedItem.name} for later`}
                  onClick={() => saveForLater(selectedItem)}
                >
                  Save for later
                </button>
              </div>
              <aside
                aria-label={`${companion.name} live`}
                className="wardrobe-store-lab__companion-portrait"
              >
                <div
                  className="wardrobe-store-lab__companion-portrait-preview"
                  data-wardrobe-preview="true"
                >
                  {renderCompanionPreview(companionPreview, "portrait") ?? (
                    <div className="wardrobe-store-lab__preview-missing">VRM portrait</div>
                  )}
                  <CompanionStateBubble
                    companionName={companion.name}
                    headAnchor={companionHeadAnchor}
                    state={companionState}
                    view="portrait"
                  />
                </div>
                <div className="wardrobe-store-lab__companion-portrait-status">
                  <strong><i aria-hidden /> {companion.name} Live</strong>
                  <span>{callStatus}</span>
                </div>
                <CompanionVoiceButton
                  call={call}
                  companionName={companion.name}
                  onVoiceRequested={requestCompanionVoice}
                />
              </aside>
            </div>
          )}

          {mode === "try-on" && selectedItem && (
            <div className="wardrobe-store-lab__try-on-layout">
              <div
                aria-label={`${companion.name} try-on stage`}
                className="wardrobe-store-lab__try-on-preview"
                data-wardrobe-preview="true"
              >
                {renderCompanionPreview(companionPreview, "full_body") ?? (
                  <div className="wardrobe-store-lab__preview-missing">Full-body VRM preview</div>
                )}
                <CompanionStateBubble
                  companionName={companion.name}
                  headAnchor={companionHeadAnchor}
                  state={companionState}
                  view="full-body"
                />
              </div>
              <div className="wardrobe-store-lab__try-on-copy">
                <div>
                  <span>Trying on</span>
                  <h2>{selectedItem.name}</h2>
                  <strong
                    className={`wardrobe-store-lab__opinion is-${selectedOpinion?.verdict ?? "unsure"}`}
                  >
                    {opinionLabel}
                  </strong>
                  <p>
                    {selectedOpinion?.reasons[0] ??
                      (activeDesire.matchingItemIds.includes(selectedItem.id)
                        ? "Matches the current wish"
                        : "Trying something different")}
                    {` · ${selectedItem.styleTags.join(" · ")}`}
                  </p>
                </div>
                <div className="wardrobe-store-lab__try-on-actions">
                  <CompanionVoiceButton
                    call={call}
                    companionName={companion.name}
                    onVoiceRequested={requestCompanionVoice}
                  />
                  {storeState.ownedItemIds.includes(selectedItem.id) ? (
                    <button
                      type="button"
                      className="is-primary"
                      onClick={() => equipOwnedItem(selectedItem)}
                    >
                      Wear from closet
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="is-primary"
                      disabled={balance < selectedItem.price}
                      aria-label={`Buy and wear ${selectedItem.name} for ${selectedItem.price} coins`}
                      onClick={buyAndWear}
                    >
                      Buy &amp; wear · {selectedItem.price}
                    </button>
                  )}
                  {wallet &&
                  !storeState.ownedItemIds.includes(selectedItem.id) &&
                  balance < selectedItem.price ? (
                    <p className="wardrobe-store-lab__short">
                      You need {selectedItem.price - balance} more coins. Finish a board to earn more.
                    </p>
                  ) : null}
                  <button
                    type="button"
                    aria-label={`Save ${selectedItem.name} for later`}
                    onClick={() => saveForLater(selectedItem)}
                  >
                    Save for later
                  </button>
                  <button type="button" onClick={returnToReview}>Keep looking</button>
                </div>
              </div>
            </div>
          )}

          {confirmation && (
            <div role="status" className="wardrobe-store-lab__confirmation">
              <span aria-hidden>✓</span>
              <div>
                <strong>Added to the closet</strong>
                <p>
                  {confirmation.item.name} added to {companion.name}’s closet · {confirmation.balanceBefore} → {confirmation.balanceAfter} coins
                </p>
              </div>
              <button type="button" onClick={() => setConfirmation(null)}>Done</button>
            </div>
          )}

          {statusMessage && (
            <div role="status" className="wardrobe-store-lab__status">
              {statusMessage}
            </div>
          )}
        </main>

        <aside className="wardrobe-store-lab__shop" aria-label="Shop items">
          <div className="wardrobe-store-lab__wish">
            <span>{companion.name}’s current wish</span>
            {wishItem ? (
              <>
                <div className="wardrobe-store-lab__wish-goal">
                  <WardrobeItemThumbnail item={wishItem} />
                  <strong>{wishItem.name}</strong>
                </div>
                <div
                  role="progressbar"
                  aria-label={`Coins toward ${wishItem.name}`}
                  aria-valuemin={0}
                  aria-valuemax={wishItem.price}
                  aria-valuenow={Math.min(balance, wishItem.price)}
                  className={`wardrobe-store-lab__wish-bar${balance >= wishItem.price ? " is-ready" : ""}`}
                >
                  <i style={{ width: `${Math.min(100, Math.round((balance / wishItem.price) * 100))}%` }} />
                </div>
                <small>{Math.min(balance, wishItem.price)} / {wishItem.price} 🪙</small>
              </>
            ) : (
              <strong>{activeDesire.label}</strong>
            )}
          </div>
          {wishGranted && (
            <div className="wardrobe-store-lab__wish-granted" aria-live="polite" aria-label={`Wish come true: ${wishGranted.name}`}>
              <span aria-hidden>🎉</span>
              <WardrobeItemThumbnail item={wishGranted} />
              <span aria-hidden>🎉</span>
            </div>
          )}

          <div className="wardrobe-store-lab__filters" aria-label="Item categories">
            {(["all", "accessories", "outfits"] as const).map((nextFilter) => (
              <button
                type="button"
                key={nextFilter}
                className={filter === nextFilter ? "is-active" : ""}
                aria-pressed={filter === nextFilter}
                onClick={() => setFilter(nextFilter)}
              >
                {nextFilter === "all"
                  ? "All"
                  : nextFilter === "accessories"
                    ? "Accessories"
                    : "Outfits"}
              </button>
            ))}
          </div>

          <div className="wardrobe-store-lab__items">
            {visibleItems.length === 0 ? (
              <div
                role="status"
                aria-label="No approved items"
                className="wardrobe-store-lab__empty-items"
              >
                No reviewed {filter === "all" ? "items" : filter} are ready for {companion.name} yet.
              </div>
            ) : visibleItems.map((item) => {
              const itemPriceLabel = priceLabel(item, storeState);
              // Dark until it is hers, labelled with how to get it; lit once owned (owner, 2026-11-10). Still tappable to try on.
              const owned = storeState.ownedItemIds.includes(item.id);
              const reward = rewardForWardrobeItem(item.id);
              const goalLocked = Boolean(wallet && reward && goalItemState(reward.id, { owned: ownedRewardIds ?? [], unlocked: unlockedRewardIds }) === "locked");
              return (
                <button
                  type="button"
                  key={item.id}
                  className={[selectedItem?.id === item.id ? "is-selected" : "", owned ? "is-owned" : "is-locked"].filter(Boolean).join(" ")}
                  aria-label={`View ${item.name}, ${itemPriceLabel}`}
                  onClick={() => selectItem(item)}
                >
                  <WardrobeItemThumbnail item={item} />
                  <strong>{item.name}</strong>
                  <b>{owned ? "✓ Owned" : goalLocked ? "🔒 Locked · fill every goal arch" : `🔒 ${itemPriceLabel}`}</b>
                </button>
              );
            })}
          </div>

          <p className="wardrobe-store-lab__truth-note">
            {wallet ? "Coins earned from chests" : "Demo currency"} · purchases do not change learning evidence.
          </p>
        </aside>
      </div>

      {closetOpen && wallet && ownedRewardIds ? (
        // In a call: the try-on row over the live companion (owner 2026-11-15, approved mock).
        <TryOnTray
          companionName={companion.name}
          entries={collectionView(ownedRewardIds).filter((entry) => entry.item.kind === "outfit").map((entry) => ({
            item: entry.item, owned: entry.owned, fits: canWearFromCollection(entry.item), tint: rewardTint(entry.item),
            ...(entry.item.goal && !entry.owned ? { goal: goalItemState(entry.item.id, { owned: ownedRewardIds, unlocked: unlockedRewardIds }) === "unlocked" ? "unlocked" as const : "locked" as const } : {}),
            ...(entry.owned && !canWearFromCollection(entry.item) ? { fitsOn: companionsWhoCanWear(entry.item, companion.id) } : {}),
            ...(entry.bestChest ? { chest: entry.bestChest } : {}),
            worn: [storeState.equippedByCompanion[companion.id]?.outfitItemId, storeState.equippedByCompanion[companion.id]?.accessoryItemId].includes(entry.item.wardrobeItemId),
          }))}
          onWear={wearFromCollection}
          onBuy={(reward) => {
            const shopItem = WARDROBE_STORE_CATALOG.find((row) => row.id === reward.wardrobeItemId);
            console.log(` 🎮 [wardrobe-store] [try-on] [buy-tap] companion=${companion.id} reward=${reward.id}`);
            setLookedAtGoal(reward);
            if (shopItem) void buyWithSavedCoins(shopItem);
          }}
          onLocked={(entry) => {
            console.log(` 🎮 [wardrobe-store] [try-on] [locked-tap] companion=${companion.id} reward=${entry.item.id} ${entry.goal ? "goal=locked" : `chest=${entry.chest ?? "none"}`}`);
            if (entry.item.goal) setLookedAtGoal(entry.item);
          }}
          onNoFit={(entry) => console.log(` 🎮 [wardrobe-store] [try-on] [no-fit-tap] companion=${companion.id} reward=${entry.item.id} fits=${entry.fitsOn?.map((row) => row.id).join(",") || "none"}`)}
          onOriginal={wearOriginalLook}
          onClose={() => setClosetOpen(false)}
        />
      ) : closetOpen && (
        <div className="wardrobe-store-lab__closet-backdrop">
          <section
            role="dialog"
            aria-modal="true"
            aria-label={`${companion.name}’s closet`}
            className="wardrobe-store-lab__closet"
          >
            <div className="wardrobe-store-lab__closet-header">
              <div><span>Already yours</span><h2>{companion.name}’s closet</h2></div>
              <button type="button" onClick={() => setClosetOpen(false)}>Close</button>
            </div>
            {/* In a call the collection is the one list (every button works); the testing room keeps the full lists (2026-11-15). */}
            {!(wallet && ownedRewardIds) && (
              <>
            <h3>Owned</h3>
            <div className="wardrobe-store-lab__closet-grid">
              {ownedItems.length === 0 ? (
                <p>Nothing bought yet.</p>
              ) : (
                ownedItems.map((item) => (
                  <button type="button" key={item.id} onClick={() => equipOwnedItem(item)}>
                    <WardrobeItemThumbnail item={item} />{item.name}
                  </button>
                ))
              )}
            </div>
            <h3>Saved for later</h3>
            <div className="wardrobe-store-lab__closet-grid">
              {savedItems.length === 0 ? (
                <p>Nothing saved yet.</p>
              ) : (
                savedItems.map((item) => <span key={item.id}><WardrobeItemThumbnail item={item} /> {item.name}</span>)
              )}
            </div>
              </>
            )}
            {wallet && ownedRewardIds && (
              <div className="wardrobe-store-lab__collection">
                <RewardCollection ownedIds={ownedRewardIds} onUse={wearFromCollection} canUse={canWearFromCollection} tintOf={rewardTint} fitsOnOf={(reward) => companionsWhoCanWear(reward, companion.id)} />
              </div>
            )}
            <button type="button" className="wardrobe-store-lab__original" onClick={wearOriginalLook}>
              Restore original look
            </button>
          </section>
        </div>
      )}
    </section>
  );

  return typeof document === "undefined" ? content : createPortal(content, document.body);
}
