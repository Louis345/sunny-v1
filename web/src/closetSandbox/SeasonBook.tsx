/**
 * SANDBOX ONLY. The season book (owner and family pick, 2026-12-07, mock "Option 4"): a picture book of the newest
 * items, one page per season or drop, two pages to a spread, swiped like a sticker album. No words.
 *
 * Each item shows its tier colour and one of three states:
 * - waiting: a dark silhouette with a badge for where it drops from (chest = her board's nodes, sword = a Boss);
 * - in the store: full colour with its coin price;
 * - hers: full colour with a green tick.
 * Tapping any of them tries it on her.
 */
import { useRef, useState, type CSSProperties, type PointerEvent, type ReactElement } from "react";
import type { BookPage, BookState } from "./seasonBookRules";
import { Blossom, Chest, Check, Coin, Cross, Heart, ShapeIcon, Snow, Sparkle, Sword, Tree } from "./icons";

export type BookItem = { id: string; name: string; shape: string; colour: string; tier: string; price: number; source?: string };

const PAGE_ICON: Record<string, () => ReactElement> = { snow: Snow, tree: Tree, blossom: Blossom };
const SWIPE_PX = 60;

export function SeasonBook(props: {
  pages: BookPage[];
  item: (id: string) => BookItem | undefined;
  stateOf: (id: string) => BookState;
  tierColour: (tier: string) => string;
  shownOn: (id: string) => boolean;
  wishId: string;
  justDropped: string | null;
  spread: number;
  onSpread: (spread: number) => void;
  onTap: (item: BookItem) => void;
  onClose: () => void;
}) {
  const spreads = Math.ceil(props.pages.length / 2);
  const dragRef = useRef<{ x: number; moved: boolean } | null>(null);
  /** The click that ends a swipe must not also try an item on. */
  const swipedRef = useRef(false);
  const [drag, setDrag] = useState(0);

  const go = (to: number) => props.onSpread(Math.max(0, Math.min(spreads - 1, to)));
  const down = (event: PointerEvent) => { dragRef.current = { x: event.clientX, moved: false }; };
  const move = (event: PointerEvent) => {
    if (!dragRef.current) return;
    const dx = event.clientX - dragRef.current.x;
    if (Math.abs(dx) > 8) dragRef.current.moved = true;
    setDrag(dx);
  };
  const up = (event: PointerEvent) => {
    const start = dragRef.current;
    dragRef.current = null;
    setDrag(0);
    if (!start) return;
    swipedRef.current = start.moved;
    const dx = event.clientX - start.x;
    if (dx <= -SWIPE_PX) go(props.spread + 1);
    else if (dx >= SWIPE_PX) go(props.spread - 1);
  };
  const tap = (item: BookItem) => {
    if (swipedRef.current) { swipedRef.current = false; return; }
    props.onTap(item);
  };

  return (
    <div className="cs-book" data-testid="season-book">
      <div className="cs-book-viewport" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={(event) => { if (dragRef.current) up(event); }}>
        <div className="cs-book-track" style={{ transform: `translateX(calc(${-props.spread * 100}% + ${drag}px))`, transition: drag ? "none" : undefined }}>
          {Array.from({ length: spreads }, (_, spread) => (
            <div key={spread} className="cs-book-spread">
              {[0, 1].map((side) => {
                const page = props.pages[spread * 2 + side];
                return page ? <Page key={page.id} page={page} {...props} onTapItem={tap} /> : <div key={side} className="cs-book-page is-blank"><span className="cs-book-soon"><Sparkle /></span></div>;
              })}
            </div>
          ))}
        </div>
      </div>
      {props.spread > 0 && <button type="button" className="cs-book-turn is-left" aria-label="previous page" onClick={() => go(props.spread - 1)} />}
      {props.spread < spreads - 1 && <button type="button" className="cs-book-turn is-right" aria-label="next page" onClick={() => go(props.spread + 1)} />}
      <div className="cs-book-dots">
        {Array.from({ length: spreads }, (_, spread) => <button key={spread} type="button" aria-label={`spread ${spread + 1}`} className={spread === props.spread ? "is-on" : ""} onClick={() => go(spread)} />)}
      </div>
      <button type="button" className="cs-book-close" aria-label="close book" onClick={props.onClose}><Cross /></button>
    </div>
  );
}

function Page({ page, item, stateOf, tierColour, shownOn, wishId, justDropped, onTapItem }: {
  page: BookPage; item: (id: string) => BookItem | undefined; stateOf: (id: string) => BookState; tierColour: (tier: string) => string;
  shownOn: (id: string) => boolean; wishId: string; justDropped: string | null; onTapItem: (item: BookItem) => void;
}) {
  const Icon = PAGE_ICON[page.icon] ?? Sparkle;
  return (
    <div className="cs-book-page" data-page={page.id}>
      <div className="cs-book-banner" style={{ background: `linear-gradient(90deg, ${page.colours[0]}, ${page.colours[1]})` }}>
        <span className="cs-book-banner-icon"><Icon /></span>
      </div>
      <div className="cs-book-grid">
        {page.items.map((id) => {
          const entry = item(id);
          if (!entry) return null;
          const state = stateOf(id);
          return (
            <button
              key={id}
              type="button"
              className={`cs-sticker is-${state}${shownOn(id) ? " is-trial" : ""}${justDropped === id ? " is-dropping" : ""}`}
              style={{ "--tier": tierColour(entry.tier) } as CSSProperties}
              aria-label={entry.name}
              data-item={id}
              data-state={state}
              onClick={() => onTapItem(entry)}
            >
              <ShapeIcon shape={entry.shape} colour={entry.colour} />
              {state === "owned" && <span className="cs-sticker-tick"><Check /></span>}
              {state === "in-store" && <span className="cs-price"><Coin /><b>{entry.price}</b></span>}
              {state === "waiting" && <span className="cs-sticker-src">{entry.source === "boss_quest" ? <Sword /> : <Chest />}</span>}
              {id === wishId && state !== "owned" && <span className="cs-wish"><Heart /></span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
