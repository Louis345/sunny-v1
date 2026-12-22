import { useCallback, useEffect, useRef, useState } from "react";
import { doorArtUrl } from "./subjectDoorArt";

/** Longest a payment or her coin count may take before the card says it did not work and lets her tap again. */
const ANSWER_LIMIT_MS = 15_000;
type Clock = { coins: number; price: number; minutes: number };
type State = "loading" | "ready" | "short" | "paying" | "paid" | "failed";

/**
 * The FaceTime door's price (owner, 2026-12-22: "whenever they want... a coin entry fee"): the coins it takes, the
 * minutes they buy, and a green button. Pictures and numbers only. The server owns the price and her coins. One card is
 * one receipt, so a second tap, or a try again after a lost answer, is never a second payment.
 */
export function FaceTimeCard({ childId, onPaid, onClose, onShort, onLook }: {
  childId: string; onPaid: (clock: Clock) => void; onClose: () => void; onShort: (clock: Clock) => void; onLook: (clock: Clock) => void;
}) {
  const [clock, setClock] = useState<Clock | null>(null);
  const [state, setState] = useState<State>("loading");
  const [shake, setShake] = useState(0);
  const receipt = useRef(`facetime-door:${childId}:${Date.now()}:${Math.random().toString(36).slice(2, 10)}`);
  const busy = useRef(false), gone = useRef(false);
  const latest = useRef({ onPaid, onShort, onLook });
  latest.current = { onPaid, onShort, onLook };
  const failed = useCallback((step: string, error: unknown) => {
    console.error(` 🎮 [facetime-door] [${step}] [failed] child=${childId}`, error);
    if (!gone.current) { setState("failed"); setShake((n) => n + 1); }
  }, [childId]);
  const tooFew = useCallback((now: Clock) => {
    console.log(` 🎮 [facetime-door] [price] [not-enough] child=${childId} coins=${now.coins} price=${now.price}`);
    setClock(now); setState("short"); latest.current.onShort(now);
  }, [childId]);
  const load = useCallback(async () => {
    const response = await fetch(`/api/rewards/call/${encodeURIComponent(childId)}`, { signal: AbortSignal.timeout(ANSWER_LIMIT_MS) });
    if (!response.ok) throw new Error(`status_${response.status}`);
    const { coins, price, minutes } = await response.json() as Clock;
    const now = { coins, price, minutes };
    if (gone.current) return;
    if (coins < price) { tooFew(now); return; }
    console.log(` 🎮 [facetime-door] [price] [shown] child=${childId} coins=${coins} price=${price}`);
    setClock(now); setState("ready"); latest.current.onLook(now);
  }, [childId, tooFew]);
  useEffect(() => {
    gone.current = false;
    load().catch((error: unknown) => failed("price", error));
    return () => { gone.current = true; };
  }, [load, failed]);

  const pay = () => {
    if (busy.current || state === "paid") return;
    if (state === "short") { setShake((n) => n + 1); return; }
    busy.current = true;
    const settle = () => { busy.current = false; };
    if (!clock) { setState("loading"); load().catch((error: unknown) => failed("price", error)).finally(settle); return; }
    setState("paying");
    fetch("/api/rewards/purchase", { method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(ANSWER_LIMIT_MS),
      body: JSON.stringify({ childId, receiptId: receipt.current, offer: { kind: "call_minutes", minutes: clock.minutes } }) })
      .then(async (response) => {
        const result = await response.json() as { ok?: boolean; reason?: string; balance?: number };
        if (result.ok) {
          const paid = { ...clock, coins: result.balance ?? clock.coins };
          console.log(` 🎮 [facetime-door] [entry] [paid] child=${childId} price=${clock.price} coins=${paid.coins}`);
          setClock(paid); setState("paid"); latest.current.onPaid(paid);
        } else if (result.reason === "not_enough_coins") tooFew({ ...clock, coins: result.balance ?? clock.coins });
        else throw new Error(result.reason ?? `status_${response.status}`);
      })
      .catch((error: unknown) => failed("entry", error))
      .finally(settle);
  };

  const price = clock?.price ?? 0, has = clock?.coins ?? 0, waiting = state === "loading" || state === "paying" || state === "paid";
  return (
    <div data-testid="facetime-card" data-state={state} role="dialog" aria-label="FaceTime" className="ft-back" onClick={(event) => { if (event.target === event.currentTarget && !busy.current && state !== "paid") onClose(); }}>
      <style>{DOOR_CARD_CSS}</style>
      <div key={shake} className={`ft-card${shake ? " ft-shake" : ""}`}>
        <button type="button" aria-label="Close" className="ft-x" disabled={state === "paying" || state === "paid"} onClick={onClose}>✕</button>
        <img src={doorArtUrl("facetime")} alt="" draggable={false} className="ft-phone" />
        <div className="ft-row" aria-hidden="true">
          <span className="ft-chip"><Coin />{clock ? price : "…"}</span>
          <span className="ft-arrow">➜</span>
          <span className="ft-chip"><Clockface />{clock ? `+${clock.minutes}:00` : "…"}</span>
        </div>
        {state === "short" ? <span className="ft-meter" aria-hidden="true"><i style={{ width: `${Math.min(100, price ? has / price * 100 : 0)}%` }} /></span> : null}
        <span className="ft-purse" aria-label={clock ? `You have ${has} coins` : "Counting your coins"}><Coin />{clock ? has : "…"}</span>
        <button type="button" className={`ft-go${state === "short" ? " ft-off" : ""}${waiting ? " ft-wait" : ""}`} disabled={waiting} onClick={pay}
          aria-label={state === "short" ? `Not enough coins: ${has} of ${price}` : clock ? `Pay ${price} coins and call` : "Try again"}>
          <svg viewBox="0 0 64 64" aria-hidden="true">{state === "short"
            ? <path d="M20 30 V22 Q20 10 32 10 Q44 10 44 22 V30 H48 V54 H16 V30Z M26 30 H38 V22 Q38 16 32 16 Q26 16 26 22Z" fillRule="evenodd" fill="#fff" />
            : <><rect x="8" y="18" width="32" height="28" rx="7" fill="#fff" /><path d="M43 28 L57 19 V45 L43 36Z" fill="#fff" /></>}</svg>
        </button>
      </div>
    </div>
  );
}

const Coin = () => <svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="18" fill="#f2b51d" /><circle cx="20" cy="20" r="13" fill="#ffd95a" /><path d="M20 11 L22.7 17 L29 17.6 L24.2 21.8 L25.7 28 L20 24.7 L14.3 28 L15.8 21.8 L11 17.6 L17.3 17Z" fill="#e09a10" /></svg>;
const Clockface = () => <svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="18" fill="#2f7df0" /><circle cx="20" cy="20" r="13" fill="#fff" /><path d="M20 11 V20 L26 24" stroke="#20284a" strokeWidth="3.4" strokeLinecap="round" fill="none" /></svg>;

/** How a door's card looks: the FaceTime door's price and the big door's chains. */
export const DOOR_CARD_CSS = `
.ft-back{position:fixed;inset:0;z-index:60;display:grid;place-items:center;background:rgba(20,24,60,.5);animation:ft-in .2s ease-out;touch-action:manipulation}
.ft-card{position:relative;display:flex;flex-direction:column;align-items:center;gap:2.4vmin;padding:4vmin 7vmin 4.5vmin;border-radius:5vmin;background:linear-gradient(165deg,#ffffff,#dcecff);box-shadow:0 3vmin 8vmin rgba(10,20,60,.45);font:900 5vmin/1 'Arial Rounded MT Bold','Baloo 2',Nunito,system-ui,sans-serif;color:#20284a;animation:ft-pop .32s cubic-bezier(.3,1.5,.5,1)}
.ft-phone{height:24vmin;width:auto}
.ft-row{display:flex;align-items:center;gap:2vmin}.ft-chip{display:inline-flex;align-items:center;gap:1.2vmin}.ft-chip svg{width:7vmin;height:7vmin}.ft-arrow{color:#8fa6cf;font-size:4vmin}
.ft-purse{display:inline-flex;align-items:center;gap:.8vmin;font-size:3vmin;color:#6a5a28;background:#fff3cd;border-radius:9vmin;padding:.8vmin 2vmin}.ft-purse svg{width:3.4vmin;height:3.4vmin}
.ft-meter{width:30vmin;height:2.4vmin;border-radius:2vmin;background:#d8dff0;overflow:hidden}.ft-meter i{display:block;height:100%;background:#f2b51d;border-radius:2vmin}
.ft-go{width:17vmin;height:17vmin;border:0;border-radius:50%;background:#34b96f;box-shadow:0 1.2vmin 0 #23935a,0 0 0 1vmin rgba(52,185,111,.22);display:grid;place-items:center;cursor:pointer;animation:ft-ring 1.5s ease-in-out infinite}
.ft-go svg{width:9.5vmin;height:9.5vmin}.ft-go:active{transform:translateY(.8vmin)}.ft-off{background:#a9b2c6;box-shadow:0 1.2vmin 0 #8690a8;animation:none}.ft-wait{opacity:.6;cursor:default}
.ft-x{position:absolute;top:1.6vmin;right:1.6vmin;width:8vmin;height:8vmin;min-width:44px;min-height:44px;border:0;border-radius:50%;background:rgba(32,40,74,.1);color:#20284a;font-size:3.4vmin;cursor:pointer}
.ft-shake{animation:ft-shake .45s ease-in-out}
@keyframes ft-in{from{opacity:0}}@keyframes ft-pop{from{transform:scale(.7);opacity:0}}
@keyframes ft-ring{0%,60%,100%{transform:rotate(0)}10%,30%{transform:rotate(-8deg)}20%,40%{transform:rotate(8deg)}}
@keyframes ft-shake{20%,60%{transform:translateX(-1.6vmin)}40%,80%{transform:translateX(1.6vmin)}}
@media (prefers-reduced-motion:reduce){.ft-back,.ft-card,.ft-go,.ft-shake{animation:none}}
`;
