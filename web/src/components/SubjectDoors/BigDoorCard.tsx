import type { DoorChain } from "./doorChains";
import { DOOR_CARD_CSS } from "./FaceTimeCard";
import { DOOR_LOOK, doorArtUrl } from "./subjectDoorArt";

/**
 * Her big door while its chains are on (owner, 2026-12-22: chains mean locked, and nothing on it may look like "play").
 * What is behind it, under a lock, and one button for each chain left: the picture of the door whose right answers
 * break it, and how many. A tap on a chain goes to that door.
 */
export function BigDoorCard({ chains, onPick, onClose }: { chains: DoorChain[]; onPick: (domain: DoorChain["domain"]) => void; onClose: () => void }) {
  return (
    <div data-testid="big-door-card" role="dialog" aria-label="The big door is locked" className="ft-back" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <style>{DOOR_CARD_CSS}{CSS}</style>
      <div className="ft-card">
        <button type="button" aria-label="Close" className="ft-x" onClick={onClose}>✕</button>
        <div className="bd-behind" aria-hidden="true">
          <video autoPlay muted loop playsInline disablePictureInPicture poster="/door-prize/arena-poster.jpg">
            <source src="/door-prize/arena.webm" type="video/webm" /><source src="/door-prize/arena.mp4" type="video/mp4" />
          </video>
          <svg viewBox="0 0 64 64"><path d="M20 30 V22 Q20 8 32 8 Q44 8 44 22 V30" fill="none" stroke="#e6e9f2" strokeWidth="6" /><rect x="12" y="28" width="40" height="30" rx="7" fill="#ffd23f" /><circle cx="32" cy="41" r="4.5" fill="#8a5a10" /><rect x="30" y="42" width="4" height="9" rx="2" fill="#8a5a10" /></svg>
        </div>
        <div className="bd-row">
          {chains.map((chain) => (
            <button key={chain.domain} type="button" aria-label={`${chain.domain}: ${chain.left} left`} onClick={() => onPick(chain.domain)} style={{ background: DOOR_LOOK[chain.domain].color }}>
              <img src={doorArtUrl(chain.domain)} alt="" draggable={false} /><span aria-hidden="true">🔗 {chain.left}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

const CSS = `
.bd-behind{position:relative;width:64vmin;aspect-ratio:16/9;border-radius:3vmin;overflow:hidden;background:#1a0b38;margin-top:5vmin}
.bd-behind video{width:100%;height:100%;object-fit:cover;filter:saturate(.55) brightness(.6)}
.bd-behind svg{position:absolute;left:50%;top:50%;width:17vmin;transform:translate(-50%,-50%);filter:drop-shadow(0 1vmin 2vmin rgba(0,0,0,.5))}
.bd-row{display:flex;gap:3vmin}
.bd-row button{display:flex;flex-direction:column;align-items:center;gap:1vmin;border:0;border-radius:3vmin;padding:1.6vmin 3vmin;color:#fff;font:inherit;font-size:4.4vmin;cursor:pointer;box-shadow:0 1vmin 0 rgba(0,0,0,.22)}
.bd-row button:active{transform:translateY(.7vmin)}
.bd-row img{width:13vmin;height:13vmin;border-radius:50%;background:#fff}
`;
