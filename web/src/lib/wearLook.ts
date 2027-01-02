import * as THREE from "three";
import type { VRM } from "@pixiv/three-vrm";

import type { Look, LookFabric, LookPiece } from "./companionLooks";
import { characterForward } from "./wardrobeAccessory";

/**
 * Puts a look on a companion: her own clothes in new cloth, and big pieces made here (cape, wings, crown...). Code knows
 * how each piece is cut, hangs and moves; which ones, in which colours, and why, is the look's own (companionLooks.ts).
 */
const hex = (color: number) => `#${color.toString(16).padStart(6, "0")}`;
/** One repeat of a fabric, drawn over the cloth's own folds. */
function pattern(g: CanvasRenderingContext2D, fabric: LookFabric, color: string, w: number, h: number) {
  const step = w / 14; g.fillStyle = g.strokeStyle = color;
  const star = (x: number, y: number, r: number) => { g.beginPath(); for (let i = 0; i < 10; i++) { const a = (i * Math.PI) / 5 - Math.PI / 2, k = i % 2 ? r * 0.45 : r; g.lineTo(x + Math.cos(a) * k, y + Math.sin(a) * k); } g.fill(); };
  const heart = (x: number, y: number, r: number) => { g.beginPath(); g.moveTo(x, y + r); g.bezierCurveTo(x - r * 2, y - r * 0.4, x - r * 0.8, y - r * 1.5, x, y - r * 0.4); g.bezierCurveTo(x + r * 0.8, y - r * 1.5, x + r * 2, y - r * 0.4, x, y + r); g.fill(); };
  if (fabric === "stripes") for (let x = 0; x < w; x += step) g.fillRect(x, 0, step * 0.4, h);
  if (fabric === "checks") { g.globalAlpha = 0.45; for (let x = 0; x < w; x += step) g.fillRect(x, 0, step * 0.5, h); for (let y = 0; y < h; y += step) g.fillRect(0, y, w, step * 0.5); g.globalAlpha = 1; }
  if (fabric === "galaxy") for (let i = 0; i < 900; i++) { const r = Math.random(); g.globalAlpha = 0.4 + r * 0.6; if (r > 0.94) star(Math.random() * w, Math.random() * h, step * 0.3); else g.fillRect(Math.random() * w, Math.random() * h, step * 0.09 * (1 + r), step * 0.09 * (1 + r)); }
  if (fabric === "stars" || fabric === "dots" || fabric === "hearts") for (let y = 0, row = 0; y < h; y += step, row++) for (let x = (row % 2) * step * 0.5; x < w; x += step) { if (fabric === "stars") star(x, y, step * 0.3); else if (fabric === "hearts") heart(x, y, step * 0.2); else { g.beginPath(); g.arc(x, y, step * 0.2, 0, 7); g.fill(); } }
  g.globalAlpha = 1;
}
/** Her own clothes, cut the same, in new cloth: the folds stay, the colour and the print change. Skin, hair and face are never touched. */
function dye(vrm: VRM, look: Look) {
  const made = new Map<THREE.Texture, THREE.Texture>();
  const redo = (map: THREE.Texture, whole: boolean) => {
    if (made.has(map)) return made.get(map)!;
    const image = map.image as ImageBitmap, scale = Math.min(1, 1024 / image.width), w = Math.round(image.width * scale), h = Math.round(image.height * scale), canvas = document.createElement("canvas"); canvas.width = w; canvas.height = h;
    const g = canvas.getContext("2d", { willReadFrequently: true })!; g.drawImage(image, 0, 0, w, h);
    const data = g.getImageData(0, 0, w, h), px = data.data, print = document.createElement("canvas"); print.width = w; print.height = h;
    const pg = print.getContext("2d", { willReadFrequently: true })!; pg.fillStyle = hex(look.cloth[0]); pg.fillRect(0, 0, w, h); pattern(pg, look.fabric, hex(look.cloth[1]), w, h);
    const cloth = pg.getImageData(0, 0, w, h).data; let sum = 0, seen = 0;
    const isCloth = (i: number) => { const top = Math.max(px[i], px[i + 1], px[i + 2]), low = Math.min(px[i], px[i + 1], px[i + 2]); return px[i + 3] > 8 && (whole || (top > 40 && (top - low) / top < 0.22 && px[i + 2] >= px[i] - 6)); };
    for (let i = 0; i < px.length; i += 16) if (isCloth(i)) { sum += px[i] * 0.3 + px[i + 1] * 0.6 + px[i + 2] * 0.1; seen++; }
    const mean = Math.max(30, sum / Math.max(1, seen));
    for (let i = 0; i < px.length; i += 4) if (isCloth(i)) { const fold = Math.min(1.35, Math.max(0.35, 0.45 + 0.55 * ((px[i] * 0.3 + px[i + 1] * 0.6 + px[i + 2] * 0.1) / mean))); for (let k = 0; k < 3; k++) px[i + k] = Math.min(255, cloth[i + k] * fold); }
    g.putImageData(data, 0, 0);
    const out = new THREE.CanvasTexture(canvas); out.flipY = map.flipY; out.colorSpace = map.colorSpace; out.wrapS = map.wrapS; out.wrapT = map.wrapT; out.channel = map.channel; out.offset.copy(map.offset); out.repeat.copy(map.repeat); made.set(map, out); return out;
  };
  vrm.scene.traverse((o) => { const mesh = o as THREE.Mesh; if (!mesh.isMesh) return; for (const raw of [mesh.material].flat()) {
    const material = raw as THREE.Material & { map?: THREE.Texture | null; shadeMultiplyTexture?: THREE.Texture | null }, whole = /_CLOTH/.test(material.name) && !/CatEar/.test(material.name), gown = /^(materialref|hands)/.test(material.name);
    if ((!whole && !gown) || !material.map) continue;
    const own = material.map, shade = material.shadeMultiplyTexture; material.map = redo(own, whole); if (shade) material.shadeMultiplyTexture = shade === own ? material.map : redo(shade, whole); material.needsUpdate = true;
  } });
}

type Made = { object: THREE.Object3D; bone: "head" | "upperChest" | "hips"; move?(t: number): void };
const shiny = (color: number, glow = 0.15, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) => new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: glow * (glow < 0.9 && ((color >> 8) & 255) > 200 ? 0.35 : 1), roughness: 0.45, side: THREE.DoubleSide, ...extra });
const mirrored = (build: (side: 1 | -1) => THREE.Object3D) => { const group = new THREE.Group(), pair = ([1, -1] as const).map(build); group.add(...pair); return { group, pair }; };
/** Cloth hanging from two corners: gathers at the top, swings more the lower it is. */
function hanging(width: number, flare: number, length: number, material: THREE.Material, at: (u: number, v: number, t: number) => number) {
  const geometry = new THREE.PlaneGeometry(1, 1, 24, 24), p = geometry.getAttribute("position") as THREE.BufferAttribute, mesh = new THREE.Mesh(geometry, material); mesh.castShadow = true; mesh.frustumCulled = false;
  const uv = geometry.getAttribute("uv");
  return { mesh, move: (t: number) => { for (let i = 0; i < p.count; i++) { const u = uv.getX(i) * 2 - 1, v = 1 - uv.getY(i); p.setXYZ(i, u * (width + (flare - width) * v) / 2, -v * length, at(u, v, t)); } p.needsUpdate = true; geometry.computeVertexNormals(); } };
}
function wing(points: readonly (readonly [number, number])[], material: THREE.Material) { const shape = new THREE.Shape(); shape.moveTo(0, 0); shape.splineThru(points.map(([x, y]) => new THREE.Vector2(x, y))); shape.closePath(); return new THREE.Mesh(new THREE.ShapeGeometry(shape, 24), material); }

/** `m` is the length from her hips to her head, so every piece fits a tall body and a small one. */
function cut(piece: LookPiece, m: number): Made {
  const k = m * (piece.size ?? 1), second = piece.second ?? piece.color, group = new THREE.Group();
  switch (piece.kind) {
    case "cape": {
      const cape = hanging(0.62 * k, 2.1 * k, 2.15 * k, shiny(piece.color, 0.12), (u, v, t) => -0.02 - v * 0.5 * k - Math.sin(u * 7 + t * 2.2) * 0.07 * v * k - Math.sin(t * 1.6 + v * 4) * 0.08 * v * k + (1 - u * u) * -0.06 * k);
      const collar = new THREE.Mesh(new THREE.TorusGeometry(0.24 * k, 0.045 * k, 10, 30, Math.PI), shiny(second, 0.35, { metalness: 0.4 })); collar.rotation.set(Math.PI / 2 + 0.35, 0, Math.PI); collar.position.set(0, 0.06 * k, 0.05 * k);
      cape.mesh.position.set(0, 0.1 * k, -0.14 * k); group.add(cape.mesh, collar); return { object: group, bone: "upperChest", move: cape.move };
    }
    case "angel-wings": case "butterfly-wings": case "bat-wings": {
      const { group: both, pair } = mirrored((side) => {
        const half = new THREE.Group();
        if (piece.kind === "angel-wings") for (let i = 0; i < 9; i++) { const feather = new THREE.Mesh(new THREE.SphereGeometry(0.5, 14, 10), shiny(i % 2 ? piece.color : second, 0.35)); const a = 1.15 - i * 0.24, far = (0.85 - Math.abs(i - 2) * 0.07) * k; feather.scale.set(far, 0.17 * k, 0.05 * k); feather.position.set(Math.cos(a) * far * 0.55, Math.sin(a) * far * 0.55, -i * 0.004); feather.rotation.z = a; half.add(feather); }
        else if (piece.kind === "butterfly-wings") { const clear = { transparent: true, opacity: 0.82 }; const upper = wing([[0.25, 0.55], [0.75, 0.95], [1.1, 0.75], [0.9, 0.2], [0.3, 0]], shiny(piece.color, 0.55, clear)), lower = wing([[0.4, -0.1], [0.8, -0.3], [0.75, -0.75], [0.35, -0.8], [0.1, -0.35]], shiny(second, 0.55, clear)); const spot = new THREE.Mesh(new THREE.CircleGeometry(0.14, 24), shiny(second, 0.9)); spot.position.set(0.78, 0.62, 0.01); const low = new THREE.Mesh(new THREE.CircleGeometry(0.1, 24), shiny(piece.color, 0.9)); low.position.set(0.55, -0.5, 0.01); half.add(upper, lower, spot, low); half.scale.setScalar(k); }
        else { const shape = new THREE.Shape(); shape.moveTo(0, 0); shape.lineTo(0.35, 0.6); shape.lineTo(1.25, 0.85); shape.quadraticCurveTo(1.0, 0.45, 1.1, 0.05); shape.quadraticCurveTo(0.85, 0.2, 0.72, -0.25); shape.quadraticCurveTo(0.5, 0.02, 0.3, -0.4); shape.quadraticCurveTo(0.2, -0.1, 0, -0.15); half.add(new THREE.Mesh(new THREE.ShapeGeometry(shape, 16), shiny(piece.color, 0.3))); for (const [x, y] of [[1.25, 0.85], [1.1, 0.05], [0.72, -0.25], [0.3, -0.4]]) { const bone = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.022, Math.hypot(x - 0.3, y - 0.5), 8), shiny(second, 0.7)); bone.position.set((x + 0.3) / 2, (y + 0.5) / 2, 0.012); bone.rotation.z = Math.atan2(y - 0.5, x - 0.3) - Math.PI / 2; half.add(bone); } half.scale.setScalar(k); }
        const hinge = new THREE.Group(); half.scale.x *= side; hinge.add(half); hinge.position.set(side * 0.05 * k, 0, 0); return hinge;
      });
      both.position.z = -0.2 * k; return { object: both, bone: "upperChest", move: (t) => { const flap = 0.3 + Math.sin(t * (piece.kind === "butterfly-wings" ? 4.5 : 2.4)) * 0.26; pair[0].rotation.y = flap; pair[1].rotation.y = -flap; } };
    }
    case "crown": { const gold = shiny(piece.color, 0.4, { metalness: 0.5, roughness: 0.25 }); group.add(new THREE.Mesh(new THREE.CylinderGeometry(0.2 * k, 0.18 * k, 0.09 * k, 32, 1, true), gold)); for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2, tall = i % 2 ? 0.14 : 0.22, tip = new THREE.Mesh(new THREE.ConeGeometry(0.05 * k, tall * k, 8), gold), gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.035 * k), shiny(second, 0.9)); tip.position.set(Math.cos(a) * 0.19 * k, (0.04 + tall / 2) * k, Math.sin(a) * 0.19 * k); gem.position.set(Math.cos(a) * 0.19 * k, (0.06 + tall) * k, Math.sin(a) * 0.19 * k); group.add(tip, gem); } return { object: group, bone: "head" }; }
    case "halo": { const ring = new THREE.Mesh(new THREE.TorusGeometry(0.34 * k, 0.03 * k, 12, 48), shiny(piece.color, 1)); ring.rotation.x = Math.PI / 2 - 0.2; group.add(ring); for (let i = 0; i < 8; i++) { const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.045 * k), shiny(second, 1)); star.position.set(Math.cos(i * 0.785) * 0.34 * k, 0, Math.sin(i * 0.785) * 0.34 * k); group.add(star); } return { object: group, bone: "head", move: (t) => { group.rotation.y = t * 0.9; group.children[0].position.y = Math.sin(t * 2) * 0.01; } }; }
    case "bow": { const cloth = shiny(piece.color, 0.2); const { group: both } = mirrored((side) => { const loop = new THREE.Mesh(new THREE.SphereGeometry(0.5, 20, 14), cloth); loop.scale.set(0.46 * k, 0.32 * k, 0.13 * k); loop.position.x = side * 0.22 * k; loop.rotation.z = side * 0.35; const tail = new THREE.Mesh(new THREE.ConeGeometry(0.1 * k, 0.5 * k, 4, 1), cloth); tail.scale.z = 0.25; tail.position.set(side * 0.13 * k, -0.27 * k, 0); tail.rotation.z = side * 0.35; const pair = new THREE.Group(); pair.add(loop, tail); return pair; }); const knot = new THREE.Mesh(new THREE.SphereGeometry(0.085 * k, 16, 12), shiny(second, 0.35)); both.add(knot); return { object: both, bone: "head" }; }
    case "scarf": { const wool = shiny(piece.color, 0.1, { roughness: 0.95 }), ring = new THREE.Mesh(new THREE.TorusGeometry(0.18 * k, 0.065 * k, 14, 32), wool); ring.rotation.x = Math.PI / 2 - 0.15; ring.position.set(0, 0.05 * k, 0.03 * k); const long = hanging(0.24 * k, 0.28 * k, 2.3 * k, shiny(second, 0.12, { roughness: 0.95 }), (_u, v, t) => v * 0.3 * k + Math.sin(v * 5 - t * 2.5) * 0.05 * v * k), behind = hanging(0.24 * k, 0.34 * k, 1.5 * k, shiny(piece.color, 0.12, { roughness: 0.95 }), (_u, v, t) => -v * 2.3 * k - Math.sin(v * 6 - t * 3) * 0.2 * v * k); long.mesh.position.set(0.13 * k, 0.12 * k, 0.2 * k); behind.mesh.position.set(-0.13 * k, 0.15 * k, -0.18 * k); behind.mesh.rotation.y = 0.5; group.add(ring, long.mesh, behind.mesh); return { object: group, bone: "upperChest", move: (t) => { long.move(t); behind.move(t); } }; }
    case "orbs": { for (let i = 0; i < 10; i++) { const orb = new THREE.Mesh(new THREE.SphereGeometry(0.05 * k * (1 + (i % 3) * 0.4), 14, 10), shiny(i % 2 ? piece.color : second, 1)); group.add(orb); } return { object: group, bone: "hips", move: (t) => group.children.forEach((orb, i) => { const a = t * 0.9 + (i * Math.PI) / 5; orb.position.set(Math.cos(a) * 1.0 * k, (0.1 + Math.sin(t * 1.3 + i * 1.7) * 0.75) * k, Math.sin(a) * 1.0 * k); }) }; }
    case "ruffle": { for (let layer = 0; layer < 3; layer++) { const geometry = new THREE.CylinderGeometry((0.22 + layer * 0.03) * k, (0.62 + layer * 0.14) * k, 0.42 * k, 72, 4, true), p = geometry.getAttribute("position") as THREE.BufferAttribute; for (let i = 0; i < p.count; i++) { const a = Math.atan2(p.getZ(i), p.getX(i)), low = 0.5 - p.getY(i) / (0.42 * k), r = 1 + Math.sin(a * 14 + layer) * 0.1 * low; p.setX(i, p.getX(i) * r); p.setZ(i, p.getZ(i) * r); } geometry.computeVertexNormals(); const skirt = new THREE.Mesh(geometry, shiny(layer % 2 ? second : piece.color, 0.2)); skirt.position.y = (-0.12 - layer * 0.17) * k; skirt.castShadow = true; group.add(skirt); } return { object: group, bone: "hips", move: (t) => group.children.forEach((skirt, i) => { skirt.rotation.y = Math.sin(t * 2 + i) * 0.12; skirt.rotation.x = Math.sin(t * 3 + i) * 0.025; }) }; }
    case "petals": { for (let i = 0; i < 26; i++) { const petal = new THREE.Mesh(new THREE.CircleGeometry(0.055 * k, 10), shiny(i % 2 ? piece.color : second, 0.5)); petal.scale.y = 0.6; group.add(petal); } return { object: group, bone: "hips", move: (t) => group.children.forEach((petal, i) => { const fall = (t * 0.35 + i * 0.137) % 1, a = i * 2.4 + t * 0.5; petal.position.set(Math.cos(a) * (0.5 + (i % 5) * 0.18) * k, (1.5 - fall * 2.7) * k, Math.sin(a) * (0.5 + (i % 5) * 0.18) * k); petal.rotation.set(t * 2 + i, t + i, 0); }) }; }
  }
}

/**
 * Dresses her in a look, before she is posed. Returns the pieces added to her. They move by themselves whenever a room
 * draws her, so no room needs code for them. With a hat on, the look's own headpiece stays off.
 */
export function wearLook(vrm: VRM, look: Look, options: { hat?: boolean } = {}): THREE.Object3D[] {
  const bone = (name: string) => vrm.humanoid?.getRawBoneNode(name as never) ?? null, left = bone("leftUpperArm"), right = bone("rightUpperArm"), chest = bone("upperChest") ?? bone("chest"), head = bone("head"), hips = bone("hips");
  if (!left || !right || !chest || !head || !hips) throw new Error("wear_look_bones_missing");
  dye(vrm, look);
  // Measured and fitted with her at the middle of the world facing the child, then put back where the room has her.
  const scene = vrm.scene, parent = scene.parent, was = { position: scene.position.clone(), turn: scene.quaternion.clone(), scale: scene.scale.clone() }, worn: THREE.Object3D[] = [];
  scene.removeFromParent(); scene.position.set(0, 0, 0); scene.quaternion.identity(); scene.scale.setScalar(1); scene.updateMatrixWorld(true);
  const forward = characterForward(left, right); scene.rotation.y = -Math.atan2(forward.x, forward.z); scene.updateMatrixWorld(true);
  try {
    const at = (node: THREE.Object3D) => node.getWorldPosition(new THREE.Vector3()), tall = at(head).y - at(hips).y, top = new THREE.Box3().setFromObject(scene).max.y, start = performance.now();
    for (const piece of look.pieces) {
      const made = cut(piece, Math.min(0.5, Math.max(0.42, tall))); if (made.bone === "head" && options.hat) continue;
      const host = made.bone === "head" ? head : made.bone === "hips" ? hips : chest, holder = new THREE.Group(); holder.add(made.object);
      holder.position.copy(made.bone === "upperChest" ? at(left).add(at(right)).multiplyScalar(0.5) : at(host));
      if (made.bone === "head") holder.position.y = piece.kind === "halo" ? top + 0.09 : piece.kind === "bow" ? top - 0.05 : top - 0.045;
      holder.updateMatrixWorld(true); host.attach(holder); worn.push(holder);
      const { move } = made; if (!move) continue;
      let clock: THREE.Mesh | undefined, last = start; move(0); holder.traverse((o) => { const mesh = o as THREE.Mesh; if (mesh.isMesh) clock ??= mesh; });
      // Drawing her first mesh is the clock. Shadows and glow draw a frame several times; it moves once.
      if (clock) { clock.frustumCulled = false; clock.onBeforeRender = () => { const now = performance.now(); if (now - last < 8) return; last = now; move((now - start) / 1000); }; }
    }
  } finally { scene.position.copy(was.position); scene.quaternion.copy(was.turn); scene.scale.copy(was.scale); parent?.add(scene); scene.updateMatrixWorld(true); }
  return worn;
}
