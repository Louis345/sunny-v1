import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { PET_PERSONALITY } from "../../../../src/shared/petPersonality";
import { growFur, limbs, PET_LOOK, petSurface, rot } from "../../games/petBody";
import type { PetNow } from "./petBrain";

/** The little square the pet is drawn in, in page pixels, and how tall the pet stands in it. */
export const PET_BOX = 240;
const PET_TALL = 118, SHELLS = 12;
/** Room under its feet, so a pet that turns over is not cut off. */
export const PET_UNDER = 44;
let drawsWell: boolean | null = null;

/** Only where the computer's graphics do the work. When he turns them off to mirror the screen, her pet is its picture, and moves the same. */
export function canDrawPets3D(): boolean {
  if (drawsWell !== null) return drawsWell;
  try {
    const gl = document.createElement("canvas").getContext("webgl2"), info = gl?.getExtension("WEBGL_debug_renderer_info");
    const name = gl ? String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : "none";
    drawsWell = Boolean(gl) && !/swiftshader|software|llvmpipe|basic render/i.test(name);
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    console.log(` 🎮 [pet-on-top] [graphics] [${drawsWell ? "3d" : "picture"}] ${name}`);
  } catch (error) { drawsWell = false; console.warn(" 🎮 [pet-on-top] [graphics] [picture]", error); }
  return drawsWell;
}
/** It drew too slowly here: pictures from now on. */
export const petsDrawSlowly = (): void => { drawsWell = false; };

export interface PetStage { draw: (now: PetNow, dt: number) => void; dispose: () => void }

/** One pet from her farm, with its own fur and way of moving, in a small see-through canvas. */
export async function createPetStage(id: string, host: HTMLElement): Promise<PetStage> {
  const root = (await new GLTFLoader().loadAsync(`/games/pet-farm/pets/${id}.glb`)).scene, look = PET_LOOK[id];
  // Its own canvas each time: one whose drawing was ended cannot be drawn on again, and shows as a white box.
  const canvas = Object.assign(document.createElement("canvas"), { className: "pet-on-top__canvas" }), renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setSize(PET_BOX, PET_BOX, false); renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1)); renderer.toneMapping = THREE.NeutralToneMapping;
  const scene = new THREE.Scene(), high = PET_BOX / PET_TALL, camera = new THREE.PerspectiveCamera(20, 1, 0.1, 60);
  camera.position.set(0, high / 2 - PET_UNDER / PET_TALL, high / 2 / Math.tan(Math.PI / 18));
  const room = new THREE.PMREMGenerator(renderer), light = room.fromScene(new RoomEnvironment(), 0.04); room.dispose();
  scene.environment = light.texture; scene.environmentIntensity = 0.45;
  const sun = new THREE.DirectionalLight("#fff0cf", 2.4); sun.position.set(-2, 4, 5); scene.add(new THREE.HemisphereLight("#cfeaff", "#c79b7a", 1.5), sun);
  const U = { time: { value: 0 }, rim: { value: new THREE.Color("#8a7fb0") }, glow: { value: 0.35 } }, { MK, newFur } = petSurface(U, SHELLS);
  const materials = MK() as Record<string, THREE.Material>, fur = newFur(), part: Record<string, THREE.Object3D> = {}, body = new THREE.Box3();
  root.updateMatrixWorld(true);
  root.traverse((node) => {
    if (!node.name.startsWith(`${id}_`)) return;
    const name = node.name.slice(id.length + 1), mesh = node as THREE.Mesh; part[name] = node;
    if (/^s[23]_/.test(name)) { node.visible = false; return; }
    if (mesh.isMesh) { node.userData.m = (mesh.material as THREE.Material).name; mesh.material = materials[node.userData.m] ?? materials.matte; body.expandByObject(mesh); }
  });
  if (look.fur) growFur(part, look.fur, fur, SHELLS);
  // It turns round its middle, not round its feet. The whale's horn makes it tall, so it is drawn a little bigger.
  const tall = body.max.y - body.min.y, size = (id === "starwhal" ? 1.2 : 1) / tall, holder = new THREE.Group(); root.position.y = -body.min.y - tall / 2; holder.add(root); scene.add(holder);
  const pet = { gait: PET_PERSONALITY[id].gait, part }; let step = 0, blink = 2;
  host.prepend(canvas);
  return {
    draw(now, dt) {
      const t = (U.time.value += dt), moving = now.moving ? 1 : 0, run = Math.min(1.2, now.speed / 300); step += dt * (5 + run * 14);
      const m = limbs(pet, { t, f: step, br: Math.sin(t * 2.2), mv: moving, run, play: now.lift > 5 && !now.moving, eat: false, zz: now.asleep }), squash = now.squash + m.sq + Math.sin(t * 2.2) * 0.012;
      // Its farm flies it half a body up; here the page says how high it is.
      holder.position.y = Math.max(-0.1, (pet.gait === "fly" ? m.y - 0.55 : m.y) * size) + (tall / 2) * size * (1 + squash);
      holder.rotation.set(m.pitch, now.turn + m.yaw, now.roll + m.roll, "YXZ");
      holder.scale.set(size * (1 - squash * 0.7), size * (1 + squash), size * (1 - squash * 0.7));
      rot(pet, "head", now.asleep ? 0.35 : 0.02 * Math.sin(t * 2.2), 0, 0.05 * Math.sin(t * 1.3));
      blink -= dt; if (blink < -0.13) blink = 1.6 + Math.random() * 3;
      for (const eye of ["eyeL", "eyeR"]) if (part[eye]) part[eye].scale.y += ((now.asleep || blink < 0 ? 0.07 : 1) - part[eye].scale.y) * Math.min(1, dt * 28);
      renderer.render(scene, camera);
    },
    dispose() {
      canvas.remove();
      root.traverse((node) => (node as THREE.Mesh).geometry?.dispose());
      for (const material of [...Object.values(materials), fur]) material.dispose();
      light.dispose(); renderer.dispose(); renderer.forceContextLoss();
    },
  };
}
