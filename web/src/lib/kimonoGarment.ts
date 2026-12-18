import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

// Kimono outfit (owner, 2026-12-02: both girls asked for a kimono, and nothing may be bought). The approved ribbon
// dress is the body of it: its fabric is printed in code (a pattern drawn in the shader, keeping the fabric's light and
// shade), with a crossed wrap collar and a hem band, and an obi sash is built around the dress's own measured waist.
// Everything is measured from the dress's bind pose, so it is the same on every visit whatever pose she is in.

export const KIMONO_PRINTS = {
  // Cherry blossoms on scarlet, a cream collar edged in gold, a gold obi with a scarlet cord.
  sakura: { base: 0xc8283c, motif: 0xffc2d6, motifHeart: 0xffe08a, hem: 0x5a0f1c, collar: 0xfff4e6, collarEdge: 0xe8b04a, obi: 0xf2c14e, obiShade: 0xc9902a, cord: 0xd8283a },
  // Seigaiha waves on indigo, a white collar edged in sky blue, a scarlet obi with a gold cord.
  wave: { base: 0x1f2b6b, motif: 0x8fb8ff, motifHeart: 0xf2f6ff, hem: 0x0d1238, collar: 0xf5f7ff, collarEdge: 0x8fb8ff, obi: 0xd8283a, obiShade: 0x9c1424, cord: 0xf2c14e },
} as const;
export type KimonoPrintId = keyof typeof KIMONO_PRINTS;
export const isKimonoPrint = (id: unknown): id is KimonoPrintId => typeof id === "string" && Object.hasOwn(KIMONO_PRINTS, id);

/**
 * Where the kimono outfit is offered (review renders, docs/wardrobe/kimono-review/kimono-outfit). Read by the store
 * catalog and enforced by kimonoOutfit.test.ts.
 */
export const KIMONO_OUTFIT_FITS = {
  fitsOn: ["sunny-standard-v1", "vroid-slim-v1", "princess-tall-v1", "yukari-long-leg-v1", "kefla-v1", "melty-compact-v1", "tene-long-arm-v1", "towa-athletic-v1"] as string[],
};

const OBI_SEGMENTS = 48;
/**
 * The ribbon dress is cut from a long-sleeved, calf-length dress layer (material 0) whose sleeves and lower skirt its
 * texture hides. The kimono shows that layer whole: real sleeves and a long skirt, already fitted and skinned to each
 * body by the dress preparation, so they bend with her arms instead of being rigid pieces that clip.
 */
export const KIMONO_REVEALED_MATERIAL = 0;
const HEM_BAND = 0.055;
const OBI_CLEARANCE = 0.008;
const OBI_THICKNESS = 0.012;

type BindFrame = {
  hips: THREE.Vector3; neck: THREE.Vector3; forward: THREE.Vector3; left: THREE.Vector3;
  boneAt: (alias: string) => THREE.Vector3 | null;
};

/** The dress's skeleton in its own bind pose, in the dress's geometry space. */
function bindFrame(garment: THREE.SkinnedMesh, scene: THREE.Object3D): BindFrame {
  const names = (scene.userData.sunnyHumanoidBoneNames ?? {}) as Record<string, string>;
  const boneAt = (alias: string) => {
    const index = garment.skeleton.bones.findIndex(bone => bone.name === alias || (names[alias] && bone.name === THREE.PropertyBinding.sanitizeNodeName(names[alias])));
    if (index < 0) return null;
    const world = garment.skeleton.boneInverses[index].clone().invert();
    return new THREE.Vector3().setFromMatrixPosition(garment.bindMatrixInverse.clone().multiply(world));
  };
  const hips = boneAt("J_Bip_C_Hips"), neck = boneAt("J_Bip_C_Neck"), left = boneAt("J_Bip_L_UpperArm"), right = boneAt("J_Bip_R_UpperArm");
  if (!hips || !neck || !left || !right) throw new Error("Kimono needs the dress's hips, neck and upper-arm joints");
  const forward = new THREE.Vector3().crossVectors(left.clone().sub(right), new THREE.Vector3(0, 1, 0)).setY(0).normalize();
  return { hips, neck, forward, left: new THREE.Vector3(forward.z, 0, -forward.x), boneAt };
}

function dressPoints(garment: THREE.SkinnedMesh) {
  const position = garment.geometry.getAttribute("position");
  return Array.from({ length: position.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(position, i));
}

/** Angle around her body, 0 straight ahead, in [-PI, PI). Matches the shader's cylinder. */
const aroundBody = (point: THREE.Vector3, frame: BindFrame) => {
  const offset = point.clone().sub(frame.hips);
  return Math.atan2(offset.dot(frame.left), offset.dot(frame.forward));
};
const slotOf = (angle: number) => Math.round(((angle + Math.PI) / (Math.PI * 2)) * OBI_SEGMENTS) % OBI_SEGMENTS;

/** The narrowest height of the dress between her hips and her chest: where an obi is tied. */
function measureWaist(points: THREE.Vector3[], frame: BindFrame) {
  const torso = frame.neck.y - frame.hips.y;
  let best = { y: frame.hips.y + torso * 0.3, girth: Infinity };
  for (let y = frame.hips.y + torso * 0.08; y <= frame.hips.y + torso * 0.5; y += 0.005) {
    const reach = new Array<number>(OBI_SEGMENTS).fill(0);
    for (const point of points) {
      if (Math.abs(point.y - y) > 0.012) continue;
      const slot = slotOf(aroundBody(point, frame));
      reach[slot] = Math.max(reach[slot], Math.hypot(point.x - frame.hips.x, point.z - frame.hips.z));
    }
    if (reach.some(r => r === 0)) continue;
    const girth = reach.reduce((a, b) => a + b, 0);
    if (girth < best.girth) best = { y, girth };
  }
  const height = THREE.MathUtils.clamp(torso * 0.27, 0.08, 0.15);
  // An obi sits a little above the natural waist, toward her chest.
  const center = best.y + height * 0.15;
  return { bottom: center - height / 2, top: center + height / 2, torso };
}

/** The obi's radius at each angle: the dress's furthest reach inside the band, smoothed, plus clearance. */
function measureRing(points: THREE.Vector3[], frame: BindFrame, band: { bottom: number; top: number }) {
  const reach = new Array<number>(OBI_SEGMENTS).fill(0);
  for (const point of points) {
    if (point.y < band.bottom - 0.01 || point.y > band.top + 0.01) continue;
    const slot = slotOf(aroundBody(point, frame));
    reach[slot] = Math.max(reach[slot], Math.hypot(point.x - frame.hips.x, point.z - frame.hips.z));
  }
  const filled = reach.map((r, i) => r || Math.max(reach[(i + 1) % OBI_SEGMENTS], reach[(i + OBI_SEGMENTS - 1) % OBI_SEGMENTS]));
  // A stiff sash: each slot takes the widest of its neighbours, so it never dips into a fold of the dress.
  return filled.map((_, i) => Math.max(...[-2, -1, 0, 1, 2].map(k => filled[(i + k + OBI_SEGMENTS) % OBI_SEGMENTS])) + OBI_CLEARANCE);
}

function colored(geometry: THREE.BufferGeometry, color: number) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  g.deleteAttribute("uv");
  const c = new THREE.Color(color), count = g.getAttribute("position").count;
  g.setAttribute("color", new THREE.Float32BufferAttribute(Array.from({ length: count }, () => [c.r, c.g, c.b]).flat(), 3));
  return g;
}

/** The sash: an outer band following the ring, rims, and a cord around its middle. In body space. */
function obiBand(frame: BindFrame, ring: number[], band: { bottom: number; top: number }, colors: typeof KIMONO_PRINTS[KimonoPrintId]) {
  const at = (slot: number, radius: number, y: number) => {
    const angle = (slot / OBI_SEGMENTS) * Math.PI * 2 - Math.PI;
    return frame.hips.clone().addScaledVector(frame.forward, Math.cos(angle) * radius).addScaledVector(frame.left, Math.sin(angle) * radius).setY(y);
  };
  const strip = (inner: (s: number) => number, outer: (s: number) => number, bottom: number, top: number, color: number) => {
    const positions: number[] = [];
    const quad = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3) => positions.push(...a.toArray(), ...b.toArray(), ...c.toArray(), ...a.toArray(), ...c.toArray(), ...d.toArray());
    for (let s = 0; s < OBI_SEGMENTS; s += 1) {
      const n = (s + 1) % OBI_SEGMENTS;
      quad(at(s, outer(s), bottom), at(n, outer(n), bottom), at(n, outer(n), top), at(s, outer(s), top));
      quad(at(s, inner(s), top), at(n, inner(n), top), at(n, inner(n), bottom), at(s, inner(s), bottom));
      quad(at(s, outer(s), top), at(n, outer(n), top), at(n, inner(n), top), at(s, inner(s), top));
      quad(at(s, inner(s), bottom), at(n, inner(n), bottom), at(n, outer(n), bottom), at(s, outer(s), bottom));
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.computeVertexNormals();
    return colored(geometry, color);
  };
  const mid = (band.bottom + band.top) / 2, height = band.top - band.bottom;
  return [
    strip(s => ring[s] - OBI_THICKNESS + OBI_CLEARANCE, s => ring[s], band.bottom, band.top, colors.obi),
    // Thin darker rims top and bottom read as the folded edges of the sash.
    strip(s => ring[s], s => ring[s] + 0.002, band.top - height * 0.08, band.top, colors.obiShade),
    strip(s => ring[s], s => ring[s] + 0.002, band.bottom, band.bottom + height * 0.08, colors.obiShade),
    // The obijime cord around the middle.
    strip(s => ring[s], s => ring[s] + 0.006, mid - height * 0.06, mid + height * 0.06, colors.cord),
  ];
}

/** A butterfly bow at her back: two wings, two tails and a knot, built facing out of her back. */
function obiBow(frame: BindFrame, ring: number[], band: { bottom: number; top: number }, colors: typeof KIMONO_PRINTS[KimonoPrintId]) {
  const back = ring[0] ?? ring[slotOf(-Math.PI)];
  const height = band.top - band.bottom, mid = (band.bottom + band.top) / 2;
  const behind = frame.forward.clone().negate();
  // Local frame: x across her back (her left), y up, z out of her back.
  const basis = new THREE.Matrix4().makeBasis(frame.left.clone().negate(), new THREE.Vector3(0, 1, 0), behind);
  const origin = frame.hips.clone().addScaledVector(behind, back).setY(mid);
  const place = (geometry: THREE.BufferGeometry, at: [number, number, number], rotation: [number, number, number], scale: [number, number, number], color: number) => {
    geometry.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)), new THREE.Vector3(...scale)));
    geometry.applyMatrix4(basis);
    geometry.translate(origin.x, origin.y, origin.z);
    return colored(geometry, color);
  };
  const s = height / 0.11;
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    parts.push(place(new THREE.SphereGeometry(0.05 * s, 16, 10), [side * 0.06 * s, 0.018 * s, 0.03 * s], [0, 0, side * -0.35], [1.25, 0.8, 0.38], colors.obi));
    parts.push(place(new THREE.SphereGeometry(0.03 * s, 12, 8), [side * 0.03 * s, -0.07 * s, 0.024 * s], [0, 0, side * 0.25], [0.7, 1.7, 0.3], colors.obiShade));
  }
  parts.push(place(new THREE.BoxGeometry(0.05 * s, 0.07 * s, 0.035 * s), [0, 0, 0.03 * s], [0, 0, 0], [1, 1, 1], colors.cord));
  return parts;
}

/** The top of the hem band at each angle: a band above the lowest edge of the revealed long skirt there. */
function measureHem(garment: THREE.SkinnedMesh, points: THREE.Vector3[], frame: BindFrame) {
  const index = garment.geometry.index;
  const revealed = new Set<number>();
  for (const group of garment.geometry.groups) {
    if (group.materialIndex !== KIMONO_REVEALED_MATERIAL) continue;
    for (let k = group.start; k < group.start + group.count; k += 1) revealed.add(index ? index.getX(k) : k);
  }
  const lowest = new Array<number>(OBI_SEGMENTS).fill(Infinity);
  const skirtTop = frame.hips.y;
  for (const vertex of revealed.size ? revealed : points.keys()) {
    const point = points[vertex];
    if (point.y > skirtTop) continue;
    const slot = slotOf(aroundBody(point, frame));
    lowest[slot] = Math.min(lowest[slot], point.y);
  }
  const fallback = Math.min(...lowest.filter(Number.isFinite));
  // Vertex columns are sparser than the slots, and a slot may catch only an inner panel that stops higher up: the
  // edge at each angle is the lowest one nearby.
  return lowest.map((_, i) => {
    const near = [-3, -2, -1, 0, 1, 2, 3].map(k => lowest[(i + k + OBI_SEGMENTS) % OBI_SEGMENTS]).filter(Number.isFinite);
    return (near.length ? Math.min(...near) : fallback) + HEM_BAND;
  });
}

/** Copies, for each new vertex, the skin influences of the nearest dress vertex, so it moves with the dress. */
function skinLikeDress(geometry: THREE.BufferGeometry, garment: THREE.SkinnedMesh, points: THREE.Vector3[]) {
  const position = geometry.getAttribute("position");
  const dressIndex = garment.geometry.getAttribute("skinIndex"), dressWeight = garment.geometry.getAttribute("skinWeight");
  const indices: number[] = [], weights: number[] = [];
  const point = new THREE.Vector3();
  for (let i = 0; i < position.count; i += 1) {
    point.fromBufferAttribute(position, i);
    let nearest = 0, best = Infinity;
    for (let j = 0; j < points.length; j += 1) {
      const d = points[j].distanceToSquared(point);
      if (d < best) { best = d; nearest = j; }
    }
    const w = [dressWeight.getX(nearest), dressWeight.getY(nearest), dressWeight.getZ(nearest), dressWeight.getW(nearest)];
    const sum = w.reduce((a, b) => a + b, 0) || 1;
    indices.push(dressIndex.getX(nearest), dressIndex.getY(nearest), dressIndex.getZ(nearest), dressIndex.getW(nearest));
    weights.push(...w.map(v => v / sum));
  }
  geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(indices, 4));
  geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute(weights, 4));
}

const PRINT_GLSL = `
uniform vec3 kimonoCenter; uniform vec2 kimonoFront; uniform float kimonoHemTop[${48}]; uniform vec4 kimonoCollar; uniform vec2 kimonoArm;
uniform vec3 kimonoBase; uniform vec3 kimonoMotif; uniform vec3 kimonoMotifHeart; uniform vec3 kimonoHem; uniform vec3 kimonoCollarColor; uniform vec3 kimonoCollarEdge;
varying vec3 vSunnyKimono;
float kimonoHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
// Cherry blossoms scattered one per cell: 1 on a petal, 2 on the heart, 0 elsewhere.
float sunnyKimonoSakura(vec2 uv) {
  vec2 cell = floor(uv / 0.075);
  float hit = 0.0;
  for (int dx = -1; dx <= 1; dx++) for (int dy = -1; dy <= 1; dy++) {
    vec2 c = cell + vec2(float(dx), float(dy));
    // 12 cells make one trip round her body, so the blossoms meet without a seam at her back.
    vec2 w = vec2(mod(c.x, 12.0), c.y);
    vec2 center = (c + 0.25 + 0.5 * vec2(kimonoHash(w), kimonoHash(w + 7.1))) * 0.075;
    float radius = 0.016 + 0.012 * kimonoHash(w + 3.3);
    vec2 p = uv - center;
    float a = atan(p.y, p.x) + kimonoHash(w + 9.7) * 6.2832;
    float edge = radius * (0.55 + 0.45 * abs(cos(2.5 * a))) * (1.0 - 0.18 * pow(abs(sin(2.5 * a)), 24.0));
    float d = length(p);
    if (d < radius * 0.22) hit = 2.0; else if (d < edge && hit < 1.0) hit = 1.0;
  }
  return hit;
}
// Seigaiha: rows of overlapping fans (15 fans round her body, 0.06 each, so they also meet without a seam), each drawn as rings; lower fans in front. 1 on a light ring, 0 on a dark one.
float sunnyKimonoWave(vec2 uv) {
  vec2 q = uv / 0.06;
  float row = floor(q.y * 2.0);
  for (int k = 0; k < 3; k++) {
    float r = row - float(k);
    float shift = mod(r, 2.0) * 0.5;
    float cx = floor(q.x + shift) - shift + 0.5;
    for (int j = -1; j <= 1; j++) {
      vec2 center = vec2(cx + float(j), r * 0.5);
      vec2 p = q - center;
      float d = length(p);
      if (p.y >= -0.02 && d < 0.5) return step(0.45, fract(d * 4.0 + 0.1));
    }
  }
  return 0.0;
}
float kimonoSegment(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0)); }
`;

type Measured = { center: THREE.Vector3; forward: THREE.Vector3; hemTop: number[]; collar: THREE.Vector4; arm: THREE.Vector2 };

function printMaterial(source: THREE.Material, print: KimonoPrintId, measured: Measured, reveal = false) {
  const colors = KIMONO_PRINTS[print];
  const map = (source as THREE.MeshBasicMaterial).map ?? null;
  const material = new THREE.MeshBasicMaterial({ map, alphaTest: 0.5, side: THREE.DoubleSide });
  material.name = `${source.name || "garment"}:kimono-${print}`;
  material.userData.sunnyKimonoPrint = print;
  const uniforms = {
    kimonoCenter: { value: measured.center.clone() },
    kimonoFront: { value: new THREE.Vector2(measured.forward.x, measured.forward.z) },
    kimonoHemTop: { value: measured.hemTop.slice() },
    kimonoArm: { value: measured.arm.clone() },
    kimonoCollar: { value: measured.collar.clone() },
    kimonoBase: { value: new THREE.Color(colors.base) },
    kimonoMotif: { value: new THREE.Color(colors.motif) },
    kimonoMotifHeart: { value: new THREE.Color(colors.motifHeart) },
    kimonoHem: { value: new THREE.Color(colors.hem) },
    kimonoCollarColor: { value: new THREE.Color(colors.collar) },
    kimonoCollarEdge: { value: new THREE.Color(colors.collarEdge) },
  };
  const pattern = print === "sakura"
    ? `float m = sunnyKimonoSakura(uv); vec3 cloth = m > 1.5 ? kimonoMotifHeart : (m > 0.5 ? kimonoMotif : kimonoBase);`
    : `float m = sunnyKimonoWave(uv); vec3 cloth = m > 0.5 ? kimonoMotif : kimonoBase;`;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vSunnyKimono;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvSunnyKimono = position;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${PRINT_GLSL}`)
      .replace("#include <map_fragment>", `
vec4 sampledDiffuseColor = vec4(1.0);
#ifdef USE_MAP
  sampledDiffuseColor = texture2D( map, vMapUv );
#endif
  float sunnyLuma = dot( sampledDiffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
  // Soft fabric shade from the dress's own texture; the revealed layer's hidden texels carry no shade, so it is flat.
  float sunnyShade = sampledDiffuseColor.a < 0.5 ? 0.9 : 0.8 + 0.2 * clamp( pow( sunnyLuma, 0.25 ) * 1.6, 0.0, 1.0 );
  vec3 kp = vSunnyKimono - kimonoCenter;
  vec2 front = normalize(kimonoFront);
  float ahead = kp.x * front.x + kp.z * front.y;
  float across = kp.x * front.y - kp.z * front.x;
  bool onArm = abs(across) > kimonoArm.x && vSunnyKimono.y > kimonoArm.y - 0.14;
  // Around her body on the torso and skirt; along and around the arm on a sleeve, so the print is never smeared.
  vec2 uv = onArm ? vec2(across, atan(vSunnyKimono.y - kimonoArm.y, ahead) * 0.06) : vec2(atan(across, ahead) * ${(0.9 / (Math.PI * 2)).toFixed(6)}, vSunnyKimono.y);
  int hemSlot = int(mod(floor((atan(across, ahead) + 3.14159265) / 6.2831853 * ${48}.0 + 0.5), ${48}.0));
  float hemTop = kimonoHemTop[hemSlot];
  ${pattern}
  if (!onArm && vSunnyKimono.y < hemTop) cloth = vSunnyKimono.y > hemTop - 0.008 ? kimonoCollarEdge : kimonoHem;
  if (ahead > 0.0 && !onArm) {
    // The wrap collar, left over right: her left panel's edge runs from her left shoulder down past the middle.
    vec2 c = vec2(across, vSunnyKimono.y);
    vec2 leftTop = vec2(kimonoCollar.x, kimonoCollar.y), rightTop = vec2(-kimonoCollar.x, kimonoCollar.y);
    vec2 low = vec2(-kimonoCollar.w, kimonoCollar.z);
    float meet = kimonoCollar.y - (kimonoCollar.y - kimonoCollar.z) * kimonoCollar.x / (kimonoCollar.x + kimonoCollar.w);
    float inside = step(meet, c.y) * step(c.x, mix(kimonoCollar.x, -kimonoCollar.w, (kimonoCollar.y - c.y) / (kimonoCollar.y - kimonoCollar.z))) * step(mix(-kimonoCollar.x, 0.0, (kimonoCollar.y - c.y) / (kimonoCollar.y - meet)), c.x);
    if (inside > 0.5) cloth = kimonoCollarColor;
    float edge = min(kimonoSegment(c, leftTop, low), kimonoSegment(c, rightTop, vec2(0.0, meet)));
    if (edge < 0.009) cloth = kimonoCollarEdge;
  }
  ${reveal ? "sampledDiffuseColor.a = 1.0;" : ""}
  diffuseColor *= vec4( cloth * sunnyShade, sampledDiffuseColor.a );
`);
  };
  material.customProgramCacheKey = () => `sunny-kimono-${print}${reveal ? "-reveal" : ""}`;
  return material;
}

/**
 * Prints the ribbon dress as a kimono and ties an obi around it. The obi is a child of the dress, skinned to the dress's
 * own skeleton, so removing the dress removes it too.
 */
export function dressKimonoGarment(garment: THREE.SkinnedMesh, scene: THREE.Object3D, print: KimonoPrintId) {
  const frame = bindFrame(garment, scene);
  const points = dressPoints(garment);
  const band = measureWaist(points, frame);
  const ring = measureRing(points, frame, band);
  let top = -Infinity;
  for (const point of points) top = Math.max(top, point.y);
  const collarTop = Math.min(top - 0.01, frame.neck.y + 0.02);
  const shoulder = frame.boneAt("J_Bip_L_UpperArm")!;
  const measured: Measured = {
    center: frame.hips.clone(),
    forward: frame.forward,
    hemTop: measureHem(garment, points, frame),
    collar: new THREE.Vector4(0.055, collarTop, band.top, 0.07),
    arm: new THREE.Vector2(Math.abs(shoulder.clone().sub(frame.hips).dot(frame.left)) + 0.045, shoulder.y),
  };
  const geometry = mergeGeometries([...obiBand(frame, ring, band, KIMONO_PRINTS[print]), ...obiBow(frame, ring, band, KIMONO_PRINTS[print])]);
  if (!geometry) throw new Error("Kimono obi geometry failed to merge");
  geometry.computeVertexNormals();
  skinLikeDress(geometry, garment, points);
  const sources = Array.isArray(garment.material) ? garment.material : [garment.material];
  const printed = sources.map((source, index) => printMaterial(source, print, measured, index === KIMONO_REVEALED_MATERIAL));
  sources.forEach(source => source.dispose());
  garment.material = Array.isArray(garment.material) ? printed : printed[0];

  const obi = new THREE.SkinnedMesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.05, side: THREE.DoubleSide }));
  obi.name = `sunny-wardrobe-kimono-obi-${print}`;
  obi.frustumCulled = false;
  obi.userData.kimonoBand = { bottom: band.bottom, top: band.top };
  obi.userData.kimonoRing = ring;
  garment.add(obi);
  obi.bind(garment.skeleton, garment.bindMatrix.clone());
  console.log(` 🎮 [wardrobe-kimono] dressed print=${print} waist=${band.bottom.toFixed(3)}..${band.top.toFixed(3)} obi_reach=${Math.min(...ring).toFixed(3)}..${Math.max(...ring).toFixed(3)}`);
  return { obi };
}

/** The dressing path's one hook: prints a variant that names a print; any other dress is left as it was. A body it
 * cannot measure keeps the plain tinted dress (never a missing one), and the failure is logged. */
export function applyGarmentPrint(garment: THREE.SkinnedMesh, scene: THREE.Object3D, variant?: { id: string; tint: string; print?: string } | null) {
  if (!variant?.print) return garment;
  if (!isKimonoPrint(variant.print)) {
    console.error(` 🎮 [wardrobe-kimono] [print] [failed] variant=${variant.id} print=${variant.print}`, new Error("Unknown print"));
    return garment;
  }
  try {
    dressKimonoGarment(garment, scene, variant.print);
  } catch (error: unknown) {
    console.error(` 🎮 [wardrobe-kimono] [print] [failed] variant=${variant.id} kept=plain-tint`, error);
  }
  return garment;
}
