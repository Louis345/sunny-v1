import { useEffect, useState } from "react";

/**
 * SES-1209-04: the screen gets its moment before the Call button can be hit. A tap carried over from the game that
 * just closed has nothing to land on, because the button is not on screen until the settle ends.
 */
export const CALL_BUTTON_SETTLE_MS = 1500;

export function RewardCallButton(props: { companionName: string; onCall: () => void }) {
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSettled(true);
      console.log(` 🎮 [reward-call] [button-settled] [shown] after_ms=${CALL_BUTTON_SETTLE_MS}`);
    }, CALL_BUTTON_SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, []);
  if (!settled) return null;
  return (
    <button
      type="button"
      className="fixed right-5 top-20 z-[90] rounded-lg bg-cyan-400 px-4 py-3 text-sm font-black text-slate-950 shadow-xl"
      onClick={props.onCall}
    >
      Call {props.companionName}
    </button>
  );
}
