import * as THREE from "three";
import type { VRM } from "@pixiv/three-vrm";
import { loadDressedCompanion } from "../../lib/dressCompanion";
import type { ChartWearing } from "../../lib/wardrobeWallet";
import { loadCompanionVrm } from "../../utils/loadCompanionVrm";
import { loadMixamoFbxRoot, retargetMixamoClipToVrm } from "../../utils/mixamoRetarget";

/** A companion's body with the movements it can make, shared by the Arena's stage and the pool. */
export type Body = { id: string; vrm: VRM; v0: boolean; clips: Record<string, THREE.AnimationClip>; win?: string };

/** Loads a body and the named movements. A movement that cannot be loaded is left out: she stands instead. */
export async function loadBody(who: { id: string; body: string; win?: string }, moves: Iterable<string>): Promise<Body> {
  const vrm = await loadCompanionVrm(who.body, { webgpu: false }), clips: Body["clips"] = {};
  vrm.scene.traverse((o) => { const mesh = o as THREE.Mesh; if (mesh.isMesh) { mesh.castShadow = true; mesh.frustumCulled = false; } });
  for (const name of new Set(moves)) {
    try {
      const root = await loadMixamoFbxRoot(`/animations/${name}.fbx`), raw = root.animations.find((clip) => clip.tracks.length > 0);
      const clip = raw ? retargetMixamoClipToVrm(raw, root, vrm) : null;
      if (clip) { clip.name = name; clips[name] = clip; }
    } catch (error) { console.warn(` 🎮 [arena] [clip] [failed] name=${name}`, error); }
  }
  return { id: who.id, vrm, v0: String((vrm as unknown as { meta?: { metaVersion?: string } }).meta?.metaVersion ?? "").startsWith("0"), clips, win: who.win };
}

/** The same, in the clothes her chart says she wears. */
export const loadDressedBody = (who: { id: string; body: string; win?: string; wearing?: ChartWearing | null }, moves: Iterable<string>, room = "arena"): Promise<Body> =>
  loadDressedCompanion({ companionId: who.id, vrmUrl: who.body, wearing: who.wearing }, (body) => loadBody({ ...who, body }, moves), (body) => body.vrm, room);

type Moving = { actions: Record<string, THREE.AnimationAction>; current: string };
/** Moves her from what she is doing into another movement. */
export function play(actor: Moving, name: string, fade = 0.3, repeat = name === "idle_stand" || name === "talking"): void {
  const next = actor.actions[name], prev = actor.actions[actor.current]; if (!next) return;
  next.reset(); next.setLoop(repeat ? THREE.LoopRepeat : THREE.LoopOnce, Infinity); next.clampWhenFinished = true;
  next.play(); if (prev && prev !== next) prev.crossFadeTo(next, fade, false); actor.current = name;
}

/** She has won: her own movement, again and again, until she is given something else to do. */
export function celebrate(actor: Moving & { happy: number; who: { win: string } }): void { actor.happy = 1; play(actor, actor.who.win, 0.3, true); }
