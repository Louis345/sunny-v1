import { useEffect, useRef, useState } from "react";
import { CREATURE_CATALOG } from "../../../src/shared/capturedMonsterCatalog";
import type { PetFarmView } from "../../../src/shared/petFarmRules";
import { sendGamePlay } from "./CallGamePlayer";
import { TutorDoorPicture } from "./TutorDoorPicture";
import { WayBack } from "./WayBack";
import { LEVEL_CARD_BOTTOM_PX } from "./XPBar";
import { getGameSfxSensory } from "../utils/gameSfx";
import "./PetFarmOverlay.css";

const portrait = (id: string) => CREATURE_CATALOG.find((row) => row.id === id)?.imageSrc;

/**
 * The way to her farm: a round picture of a pet, no words (owner, 2026-12-27). It shows the pet beside her companion, else
 * her hungriest one, else the one she is working toward. A book on it means finished schoolwork is waiting to land there.
 * While a lit tutor door comes first (closedBy, decided by the server) it is grey and shows that door; a tap wiggles the door.
 */
export function FarmButton({ farm, onOpen, place, closedBy = [], onClosedTap }: { farm: PetFarmView | undefined; onOpen: () => void; place: "map" | "doors"; closedBy?: readonly string[]; onClosedTap?: () => void }) {
  const [wiggle, setWiggle] = useState(false);
  if (!farm) return null;
  const here = farm.pets.filter((pet) => !pet.gone);
  const face = here.find((pet) => pet.along) ?? [...here].sort((a, b) => a.food - b.food)[0];
  const picture = portrait(face?.id ?? farm.dreamId ?? farm.shop[0]?.id ?? "lumipuff");
  const hungry = here.some((pet) => pet.food < 0.3), closed = closedBy.length > 0;
  const tap = () => {
    if (!closed) { onOpen(); return; }
    console.log(` 🎮 [pet-farm] [button] [closed-tap] place=${place} lit=${closedBy.join(",")}`);
    setWiggle(true);
    onClosedTap?.();
  };
  return (
    <button type="button" data-testid="farm-button" data-place={place} data-hungry={String(hungry)} data-closed={String(closed)} className="farm-button" aria-label={closed ? "My pet farm, after the lit door" : "My pet farm"} onClick={tap}
      style={place === "map" ? { top: LEVEL_CARD_BOTTOM_PX + 10 } : undefined}>
      <img src={picture} alt="" draggable={false} />
      {closed ? (
        <span className="farm-button__doors" data-testid="farm-button-doors" data-wiggle={String(wiggle)} aria-hidden="true" onAnimationEnd={(event) => { if (event.target === event.currentTarget) setWiggle(false); }}>
          {closedBy.map((door) => <span key={door}><TutorDoorPicture subject={door === "math" ? undefined : door} state="glowing" /></span>)}
        </span>
      ) : farm.waitingBooks > 0 ? <span className="farm-button__book" data-testid="farm-button-book" aria-hidden="true">📘</span>
        : hungry ? <span className="farm-button__book" data-testid="farm-button-hungry" aria-hidden="true">🥕</span> : null}
    </button>
  );
}

/** The farm page, full screen. The way out is here and not in the page, so it is there while it loads and if it never does. */
export function PetFarmOverlay({ childId, onClose }: { childId: string; onClose: () => void }) {
  const frame = useRef<HTMLIFrameElement | null>(null);
  const [ready, setReady] = useState(false);
  const close = useRef(onClose);
  close.current = onClose;
  const [sound] = useState(() => JSON.stringify(getGameSfxSensory())); // read once: a new address would reload her farm
  useEffect(() => {
    const startedAt = new Date().toISOString();
    console.log(` 🎮 [pet-farm] [screen] [opened] child=${childId}`);
    const onMessage = (event: MessageEvent) => {
      if (!frame.current || event.source !== frame.current.contentWindow) return;
      const type = (event.data as { type?: string } | null)?.type;
      if (type === "pet_farm_closed") { console.log(` 🎮 [pet-farm] [screen] [closed] child=${childId} a tutor door is lit`); close.current(); return; }
      if (type !== "pet_farm_ready") return;
      console.log(` 🎮 [pet-farm] [screen] [ready] child=${childId} ms=${Date.now() - Date.parse(startedAt)}`);
      setReady(true);
    };
    window.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("message", onMessage);
      // How long she stayed goes to her record like any other play.
      sendGamePlay(childId, { gameId: "pet-farm", from: "farm", endedBy: "left", startedAt, endedAt: new Date().toISOString() });
    };
  }, [childId]);
  return (
    <div className="pet-farm" data-testid="pet-farm" data-ready={String(ready)}>
      <iframe ref={frame} title="Pet farm" allow="autoplay" src={`/games/pet-farm.html?childId=${encodeURIComponent(childId)}&sound=${encodeURIComponent(sound)}`} />
      <WayBack label="Leave the farm" onBack={onClose} />
    </div>
  );
}
