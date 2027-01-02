import { useState } from "react";

type Prize = { id: string; name: string; previewVideo: string; poster: string };
const TAKEN_MS = 700;

/** Two prizes, each playing its own film; she taps the one she wants (owner, 2027-01-01: "them picking something is a huge signal"). Pictures only. */
export function PrizePick({ prizes, onPick }: { prizes: Prize[]; onPick: (id: string) => void }) {
  const [taken, setTaken] = useState<string | null>(null);
  const take = (id: string) => { if (taken) return; setTaken(id); setTimeout(() => onPick(id), TAKEN_MS); };
  return (
    <div role="group" aria-label="choose your prize" data-testid="prize-pick" style={{ position: "fixed", inset: 0, zIndex: 300, display: "flex", alignItems: "center", justifyContent: "center", gap: "5vw", padding: "12vh 6vw", background: "radial-gradient(circle at 50% 35%, #7a2a5e, #2a1030)" }}>
      <style>{"@media (prefers-reduced-motion:no-preference){.prize-pick{animation:prizePickFloat 3s ease-in-out infinite}.prize-pick:nth-of-type(2){animation-delay:-1.5s}@keyframes prizePickFloat{50%{transform:translateY(-1.2vmin)}}}"}</style>
      {prizes.map((prize) => (
        <button key={prize.id} type="button" aria-label={prize.name} data-prize={prize.id} onClick={() => take(prize.id)} className="prize-pick"
          style={{ flex: "1 1 0", maxWidth: 620, aspectRatio: "16 / 11", padding: 0, overflow: "hidden", borderRadius: 36, border: "8px solid", borderColor: taken === prize.id ? "#b6ff3b" : "#ffd34d", background: "#1b0b33", cursor: "pointer", boxShadow: taken === prize.id ? "0 0 90px #b6ff3b" : "0 18px 60px rgba(0,0,0,.5)", opacity: taken && taken !== prize.id ? 0.25 : 1, scale: taken === prize.id ? "1.06" : "1", transition: "opacity .3s, scale .3s, box-shadow .3s" }}>
          <video src={prize.previewVideo} poster={prize.poster} autoPlay muted loop playsInline style={{ display: "block", width: "100%", height: "100%", objectFit: "cover", pointerEvents: "none" }} />
        </button>
      ))}
    </div>
  );
}
