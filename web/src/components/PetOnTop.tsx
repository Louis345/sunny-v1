import { useEffect, useRef, useState } from "react";
import { CREATURE_CATALOG } from "../../../src/shared/capturedMonsterCatalog";
import { PET_PERSONALITY } from "../../../src/shared/petPersonality";
import { createPetBrain, type PetWorld } from "./petOnTop/petBrain";
import { canDrawPets3D, createPetStage, PET_UNDER, petsDrawSlowly, type PetStage } from "./petOnTop/petStage";
import { playPetVoice, playWhistle } from "./petOnTop/petSounds";
import "./PetOnTop.css";

export interface CallablePet { id: string; name: string; canCome: boolean; gone: boolean }
const HOUSE_MS = 5_000;
/** The whistle first, then the pet: it heard her. */
const HEARD_MS = 900;
const pictureOf = (id: string) => CREATURE_CATALOG.find((row) => row.id === id)?.imageSrc;
const press = "button, a, input, textarea, select, [role=button], iframe";

/** Nothing she can press is under a pet standing here. */
function spotIsFree(x: number, y: number): boolean {
  if (typeof document.elementsFromPoint !== "function") return true;
  return [[0, -8], [-45, -40], [45, -40], [0, -90]].every(([dx, dy]) => !document.elementsFromPoint(x + dx, y + dy).some((node) => !node.closest("[data-pet-on-top]") && node.closest(press)));
}

/**
 * Her pet, living on top of whatever page she is on (owner, 2026-11-28 and 2027-01-02). She calls it through her companion
 * or with the whistle; it comes, wanders a little, answers a tap in its own way, sleeps while she works (`calm`), and goes
 * home by voice or with the little house a tap brings up. Pure company: it never touches learning evidence.
 */
export function PetOnTop({ pets, out, whistledAt, calm, cheerKey, companionSize, whistleLeft = 16, onCall, onHome }: {
  pets: readonly CallablePet[];
  /** The pet that is out now, as her record says. */
  out: string | null;
  /** When her companion last brought a pet: she whistles for it. */
  whistledAt: number;
  calm: boolean;
  /** Goes up with each right answer. */
  cheerKey: number;
  /** The companion portrait's size (0 when there is none), so its resting place is beside her. */
  companionSize: number;
  /** How far the whistle sits from the left edge, where a page already has something in that corner. */
  whistleLeft?: number;
  onCall: (petId: string) => void;
  onHome: () => void;
}) {
  const [shown, setShown] = useState(out), [choosing, setChoosing] = useState(false), heard = useRef(whistledAt), called = useRef(0);
  useEffect(() => {
    if (whistledAt > heard.current) { heard.current = whistledAt; if (out) { called.current = Date.now(); playWhistle(out); } }
  }, [whistledAt, out]);
  useEffect(() => { if (out && !shown) setShown(out); }, [out, shown]);
  const ready = pets.filter((pet) => pet.canCome && !pet.gone);
  const callPet = (id: string) => {
    console.log(` 🎮 [pet-on-top] [whistle] [tapped] pet=${id}`);
    setChoosing(false); called.current = Date.now(); playWhistle(id); onCall(id);
  };
  if (shown) return <PetOut key={shown} id={shown} name={pets.find((pet) => pet.id === shown)?.name ?? ""} staying={out === shown} waitMs={Math.max(0, HEARD_MS - (Date.now() - called.current))} calm={calm} cheerKey={cheerKey} companionSize={companionSize} onHome={onHome} onGone={() => setShown(null)} />;
  if (calm || !ready.length) return null;
  return (
    <div className="pet-on-top" data-pet-on-top data-testid="pet-whistle">
      <div className="pet-whistle" style={{ left: whistleLeft }}>
        {choosing ? ready.map((pet) => <button key={pet.id} type="button" aria-label={`Call ${pet.name}`} onClick={() => callPet(pet.id)}><img src={pictureOf(pet.id)} alt="" draggable={false} /></button>) : null}
        <button type="button" className="pet-whistle__call" aria-label="Whistle for a pet" onClick={() => (ready.length === 1 ? callPet(ready[0].id) : setChoosing((open) => !open))}>
          <img src={pictureOf(ready[0].id)} alt="" draggable={false} /><span aria-hidden="true">🎵</span>
        </button>
      </div>
    </div>
  );
}

function PetOut({ id, name, staying, waitMs, calm, cheerKey, companionSize, onHome, onGone }: { id: string; name: string; staying: boolean; waitMs: number; calm: boolean; cheerKey: number; companionSize: number; onHome: () => void; onGone: () => void }) {
  const [brain] = useState(() => createPetBrain(id)), [wait] = useState(waitMs), [solid] = useState(canDrawPets3D), [flat, setFlat] = useState(!solid);
  const [house, setHouse] = useState(false), [sparks, setSparks] = useState({ key: 0, kind: "✦" });
  const spot = useRef<HTMLDivElement>(null), art = useRef<HTMLDivElement>(null), shadow = useRef<HTMLSpanElement>(null);
  const live = useRef({ companionSize, onGone }); live.current = { companionSize, onGone };
  const firstCheer = useRef(cheerKey);
  const spark = (kind: string) => setSparks((was) => ({ key: was.key + 1, kind }));

  useEffect(() => { brain.calm(calm); }, [brain, calm]);
  useEffect(() => {
    if (cheerKey === firstCheer.current) return;
    firstCheer.current = cheerKey; brain.cheer(); spark("✦"); playPetVoice(id, "hello");
  }, [brain, cheerKey, id]);
  useEffect(() => { if (!staying) { brain.goHome(); setHouse(false); playPetVoice(id, "bye"); } }, [brain, staying, id]);
  useEffect(() => {
    if (!house) return;
    const timer = window.setTimeout(() => setHouse(false), HOUSE_MS);
    return () => window.clearTimeout(timer);
  }, [house]);

  // One loop for as long as it is out. Ends when it is gone or this unmounts. Asleep, it draws 12 times a second.
  useEffect(() => {
    let stage: PetStage | null = null, loading = solid, frame = 0, last = performance.now(), ended = false, skipped = 0, slow = 0, frames = 0, arrived = false;
    const began = last, log = (what: string) => console.log(` 🎮 [pet-on-top] [pet] [${what}] pet=${id} drawn=${stage ? "3d" : "picture"}`);
    if (solid && art.current) createPetStage(id, art.current).then((made) => { loading = false; if (ended) made.dispose(); else stage = made; }).catch((error: unknown) => { loading = false; console.error(` 🎮 [pet-on-top] [3d] [failed, picture instead] pet=${id}`, error); if (!ended) setFlat(true); });
    const loop = (time: number) => {
      if (ended) return;
      frame = requestAnimationFrame(loop);
      const gap = (time - last) / 1000;
      if (brain.state() === "asleep" && (skipped += 1) % 5) return;
      last = time; const dt = Math.min(0.1, gap);
      if (time - began < wait || (loading && time - began < 4000)) return; // it heard the whistle; it is on its way
      const width = window.innerWidth, height = window.innerHeight, beside = live.current.companionSize;
      const world: PetWorld = { width, height, rest: { x: width - 16 - (beside ? beside + 8 : 0) - 62, y: height - (beside > 100 ? 64 : 22) }, free: spotIsFree };
      const now = brain.tick(dt, world);
      if (brain.gone()) { ended = true; log("home"); live.current.onGone(); return; }
      if (!arrived && brain.state() !== "coming") { arrived = true; log("arrived"); playPetVoice(id, "hello"); spark("♥"); }
      if (spot.current) spot.current.style.transform = `translate(${now.x}px, ${now.y}px)`;
      if (shadow.current) { const k = Math.max(0.3, 1 - now.lift / 200) * now.size; shadow.current.style.transform = `scale(${k})`; shadow.current.style.opacity = String(k * now.alpha); }
      if (art.current) {
        art.current.style.opacity = String(now.alpha); art.current.dataset.asleep = String(now.asleep);
        art.current.style.transform = `translateY(${-now.lift}px) scale(${now.size})${stage ? "" : ` scale(${(Math.sin(now.turn) < -0.3 ? -1 : 1) * (1 - now.squash * 0.7)}, ${1 + now.squash}) rotate(${now.roll + (now.moving ? 0.08 * Math.sin(time / 90) : 0)}rad)`}`;
      }
      if (stage) {
        try { stage.draw(now, dt); } catch (error) { console.error(` 🎮 [pet-on-top] [3d] [broke, picture instead] pet=${id}`, error); stage.dispose(); stage = null; setFlat(true); return; }
        if ((frames += 1) > 30 && brain.state() !== "asleep") { slow = slow * 0.95 + gap * 0.05; if (slow > 0.06 && frames > 240) { log("slow, picture from now on"); petsDrawSlowly(); stage.dispose(); stage = null; setFlat(true); } }
      }
    };
    frame = requestAnimationFrame(loop);
    return () => { ended = true; cancelAnimationFrame(frame); stage?.dispose(); };
  }, [brain, id, solid, wait]);

  const tapped = () => {
    console.log(` 🎮 [pet-on-top] [pet] [tapped] pet=${id} does=${PET_PERSONALITY[id]?.tap}`);
    brain.tap(); setHouse(true); spark(PET_PERSONALITY[id]?.tap === "doze" ? "z" : PET_PERSONALITY[id]?.tap === "cuddle" ? "♥" : "✦"); playPetVoice(id, "hello");
  };
  return (
    <div className="pet-on-top" data-pet-on-top data-testid="pet-on-top">
      <div ref={spot} className="pet-on-top__spot" style={{ transform: "translate(-400px, 0)" }}>
        <span ref={shadow} className="pet-on-top__shadow" aria-hidden="true" />
        <div ref={art} className="pet-on-top__art" style={{ "--under": `${PET_UNDER}px` } as React.CSSProperties}>
          {flat ? <img src={pictureOf(id)} alt="" draggable={false} /> : null}
          <button type="button" className="pet-on-top__tap" aria-label={`Pet ${name}`} onClick={tapped} />
        </div>
        {sparks.key ? <span key={sparks.key} className="pet-on-top__sparks" aria-hidden="true">{[0, 1, 2, 3, 4].map((i) => <i key={i} style={{ "--i": i } as React.CSSProperties}>{sparks.kind}</i>)}</span> : null}
        {house && staying ? <button type="button" className="pet-on-top__house" aria-label={`Send ${name} home`} onClick={() => { console.log(` 🎮 [pet-on-top] [house] [tapped] pet=${id}`); setHouse(false); onHome(); }}>🏠</button> : null}
      </div>
    </div>
  );
}
