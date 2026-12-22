import { useCallback, useEffect, useRef, useState } from "react";
import { BoardHomeButton } from "./components/BoardHomeButton";
import { NeonPickerStage } from "./components/neon/NeonPickerStage";
import { asContestant, boardUrlFromFaceOff, type FaceOffOffer } from "./components/arena/faceOffEntry";
import type { Contestant } from "./components/arena/contract";
import { sttChildName, useDeepgramVideoCallStt } from "./hooks/useDeepgramVideoCallStt";

/** Longest the microphone waits for her question before she may type it. */
const LISTEN_LIMIT_MS = 20_000;

/**
 * The face-off behind the big door (companion swap): its own place, like the call page. She picks a challenger on the
 * turntable, judges the show in the Arena, and the server records her verdict. Then she goes back to her board.
 */
const log = (action: string, result: string) => console.log(` 🎮 [face-off] [${action}] ${result}`);

export function FaceOffPage() {
  const search = window.location.search, params = new URLSearchParams(search);
  const childId = params.get("child")?.trim().toLowerCase() ?? "", captions = params.get("captions") === "1";
  const boardUrl = boardUrlFromFaceOff(search) ?? "/";
  const [offer, setOffer] = useState<FaceOffOffer | null>(null);
  const [index, setIndex] = useState(0);
  const [phase, setPhase] = useState<"loading" | "picking" | "arena">("loading");
  const arenaHost = useRef<HTMLDivElement | null>(null);
  const started = useRef(false);
  const leave = useCallback((why: string) => { log("leave", `child=${childId} why=${why}`); window.location.assign(boardUrl); }, [boardUrl, childId]);

  useEffect(() => {
    if (!childId) { leave("no_child"); return; }
    fetch(`/api/child-experience/${encodeURIComponent(childId)}/face-off`)
      .then(async (response) => {
        const body = await response.json().catch(() => null) as FaceOffOffer | null;
        if (!response.ok || !body?.available || !body.offerId || !body.challengers.length) { leave(`not_offered:${body?.reason ?? response.status}`); return; }
        log("offered", `child=${childId} offer=${body.offerId} challengers=${body.challengers.length}`);
        setOffer(body); setPhase("picking");
      })
      .catch((error: unknown) => { console.error(" 🎮 [face-off] [offer] [failed]", error); leave("offer_failed"); });
  }, [childId, leave]);

  // Only challengers: her own companion is already in the battle, and the house is the way out.
  const challengers: Contestant[] = offer ? offer.challengers.map((companion, i) => asContestant(companion, i + 1)) : [];
  // Her question is heard on the call page's microphone, open only while she asks (the Arena's floor decides when).
  const heard = useRef<{ resolve(text: string): void; reject(error: Error): void } | null>(null);
  const { start: openMic, stop: closeMic } = useDeepgramVideoCallStt({ assistantAudioPlaying: false,
    onFinalTranscript: (text) => heard.current?.resolve(text), onError: (message) => heard.current?.reject(new Error(message)) });
  const listen = useCallback((signal: AbortSignal) => {
    const asked = new Promise<string>((resolve, reject) => { heard.current = { resolve, reject }; });
    const mine = heard.current, giveUp = (reason: string) => mine?.reject(new Error(reason));
    const timer = setTimeout(() => giveUp("heard_nothing"), LISTEN_LIMIT_MS);
    signal.addEventListener("abort", () => giveUp("her_turn_ended"), { once: true });
    // It may still be opening when her turn ends: closed again as soon as it has opened.
    openMic({ childName: sttChildName(childId), chartChildId: childId })
      .then(() => { if (heard.current !== mine) closeMic(); })
      .catch((error: unknown) => giveUp(error instanceof Error ? error.message : String(error)));
    return asked.finally(() => { clearTimeout(timer); if (heard.current === mine) heard.current = null; closeMic(); });
  }, [childId, openMic, closeMic]);

  const hold = useCallback((challenger: Contestant) => {
    if (!offer || started.current || !arenaHost.current) return;
    started.current = true; setPhase("arena");
    const current = asContestant(offer.current, 0);
    log("start", `child=${childId} current=${current.id} challenger=${challenger.id}`);
    import("./components/arena/arena")
      .then(({ runArenaShow }) => runArenaShow(arenaHost.current!, { childId, left: current, right: challenger, showId: "swap-tryout", skinId: "neon-night", captions,
        listen, onLeave: () => leave("house"), note: (text) => log("note", text) }))
      .then(async (result) => {
        const winnerId = result.winner === "L" ? current.id : challenger.id;
        const response = await fetch(`/api/child-experience/${encodeURIComponent(childId)}/face-off`, { method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ offerId: offer.offerId, challengerId: challenger.id, winnerId, stars: { current: result.stars.L, challenger: result.stars.R } }) });
        const saved = await response.json().catch(() => null) as { ok?: boolean; changed?: boolean; reason?: string } | null;
        log("result", `child=${childId} winner=${winnerId} saved=${Boolean(saved?.ok)} changed=${Boolean(saved?.changed)} reason=${saved?.reason ?? "none"}`);
        leave(saved?.ok ? "verdict_recorded" : "verdict_not_recorded");
      })
      .catch((error: unknown) => { console.error(" 🎮 [face-off] [show] [failed]", error); leave("show_failed"); });
  }, [offer, childId, captions, leave, listen]);

  return (
    <div style={{ position: "fixed", inset: 0, background: "#05010f" }} data-testid="face-off-page">
      {phase === "picking" && offer && (
        <>
          <NeonPickerStage action="battle" entries={challengers.map((companion) => ({ id: companion.id, name: companion.name, vrmUrl: companion.body }))} selectedIndex={index} onSelect={setIndex}
            onCall={() => { const picked = challengers[index]; if (picked) hold(picked); }} paused={false} />
          <BoardHomeButton url={boardUrl} />
        </>
      )}
      <div ref={arenaHost} style={{ position: "absolute", inset: 0, display: phase === "arena" ? "block" : "none" }} />
    </div>
  );
}
