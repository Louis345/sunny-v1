import { useSyncExternalStore } from "react";
import { callRest } from "../utils/callTurnFloor";

/**
 * She was told to stop, so she is asleep until she is called by name or tapped (contract 92). On a board her small
 * portrait says so; this is the same thing where that portrait is not shown: her doors, and a call.
 */
export function CompanionRestingButton({ onWake, bottom = 20 }: { onWake: () => void; bottom?: number }) {
  return (
    <button type="button" aria-label="Wake companion" data-testid="companion-resting-button" onClick={onWake}
      style={{ position: "fixed", right: 20, bottom, zIndex: 9999, width: 96, height: 96, borderRadius: "50%", border: "4px solid #fff", background: "#312e81", fontSize: 46, lineHeight: 1, cursor: "pointer", touchAction: "manipulation", boxShadow: "0 6px 20px rgba(0,0,0,.4)" }}>
      💤
    </button>
  );
}

export function CallRestingButton() {
  const rest = useSyncExternalStore(callRest.subscribe, callRest.get);
  return rest === "until_called" ? <CompanionRestingButton bottom={96} onWake={() => callRest.set(null, "tap")} /> : null;
}
