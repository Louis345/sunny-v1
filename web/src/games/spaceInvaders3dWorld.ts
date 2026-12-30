/**
 * The small world under the big Space Invaders: the floating island of the pet farm, at the edge of space. Every surface
 * reads one picture of where the colour is gone, so a drop leaves a grey patch and a cleared wave paints the island again.
 */
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshSurfaceSampler } from "three/addons/math/MeshSurfaceSampler.js";

import type { Cast } from "./spaceInvaders3dCast";

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), rnd = (a = 0, b = 1) => a + Math.random() * (b - a), { sin, cos, hypot, atan2, exp, abs, PI } = Math;
const S = THREE.MathUtils.smoothstep;
/** The island's size in the game, and where its middle is. */
export const ISLE = { scale: 0.8, at: V(0, -6.2, -9.5) };
/** How the island's ground rises: the same formula its Blender script uses (x right, z towards the ships). */
const rim = (t: number) => 16 + 0.9 * sin(3 * t + 1) + 0.6 * sin(5 * t + 2.2) + 0.25 * sin(11 * t);
export function ground(x: number, z: number): number {
  const y = -z; let h = 0.22 * sin(x * 0.4 + 1) * cos(y * 0.35) + 0.12 * sin(x * 0.9 - y * 0.7) + 3.2 * exp(-((x - 8.5) ** 2 + (y - 7) ** 2) / 14) + 0.9 * exp(-((x - 1.5) ** 2 + (y - 10) ** 2) / 9);
  for (const [a, b, f, v] of [[-7, 7.5, 3, 0.25], [2, -9, 3.3, 0.12], [-1.8, 5, 2.2, 0.2]]) { const k = 1 - S(hypot(x - a, y - b), f, f + 1.8); h = h * (1 - k) + v * k; }
  let k = 1 - S(hypot(x + 7, y + 4.5), 2.6, 4.4); h = h * (1 - k) - 1.3 * k; k = (1 - S(abs(y + 4.5 + 0.5 * sin(x * 0.6)), 0.6, 1.6)) * (1 - S(x, -9, -7)); h = h * (1 - k) - k;
  return h - 1.2 * S(hypot(x, y) / rim(atan2(y, x)), 0.93, 1) ** 2;
}
/** The middle of the star in front of the barn, where the pets wait and everyone dances at the end. */
export const STAGE = { x: 2, z: 9 };
export const onIsle = (x: number, z: number, up = 0) => V(x, ground(x, z) + up, z).multiplyScalar(ISLE.scale).add(ISLE.at);
/** The town everybody is saving: which model, where, which way it looks and how big. */
const TOWN: ReadonlyArray<[string, number, number, number, number]> = [["house0", 3.3, 5.3, 0.25, 1.05], ["house1", 5.6, 5.2, -0.2, 1.1], ["house2", 7.4, 1.2, -0.35, 1.05], ["house0", 5.1, -0.5, -0.1, 1], ["house1", -2.4, 4.4, 0.3, 1.05], ["house2", -3.9, 3.4 + 3.6, 0.45, 1], ["tower", 4.6, 1.05, -0.1, 0.95], ["fountain", 6.9, 6.9, 0, 0.8]];
const PATHS = [[[-6, 5], [-3.5, 1.5], [0, -1], [1.5, -5.5]], [[0, -1], [3.5, 1.5], [6.5, 4]], [[0, -1], [5, -2.5], [8.5, -3.5]], [[-3.5, 1.5], [-9, 2]]];
function pathAway(x: number, z: number) { const y = -z; let d = 9; for (const p of PATHS) for (let i = 1; i < p.length; i++) { const [ax, ay] = p[i - 1], [bx, by] = p[i], t = THREE.MathUtils.clamp(((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2), 0, 1); d = Math.min(d, hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay))); } return d; }
/** Open grass: not the pond, the garden, the barn, the paths or the snow. */
export function openGrass(x: number, z: number): boolean { return !TOWN.some(([, a, b]) => hypot(x - a, z - b) < 1.25) && !(hypot(x, z) / rim(atan2(-z, x)) > 0.93 || pathAway(x, z) < 0.7 || hypot(x + 7, z - 4.5) < 4.3 || (x < -7 && abs(z - 4.5) < 2) || (abs(x + 1.8) < 2.3 && abs(z + 5) < 2) || hypot(x + 7, z + 7.7) < 3.1 || hypot(x - 1.5, z + 10.2) < 1.5); }

export type World = Awaited<ReturnType<typeof buildWorld>>;
export async function buildWorld(scene: THREE.Scene, url: string, cast: Cast) {
  const U = { time: { value: 0 }, grey: { value: 0 }, heal: { value: 99 }, map: { value: null as THREE.Texture | null }, night: { value: 0 }, storm: { value: 0 }, px: { value: 1 }, rim: { value: new THREE.Color(0xffd9a8) } };
  // ---------- where the colour is gone ----------
  const N = 64, SPAN = 36, gone = new Uint8Array(N * N), fade = new Float32Array(N * N), map = new THREE.DataTexture(gone, N, N, THREE.RedFormat); map.magFilter = map.minFilter = THREE.LinearFilter; U.map.value = map;
  const greyCode = `uniform sampler2D uGone;uniform float uGrey,uHeal;varying vec3 vIsle;
    vec3 paled(vec3 c){float r=length(vIsle.xz);float g=max(texture2D(uGone,vIsle.xz/${SPAN.toFixed(1)}+.5).r,uGrey);g*=smoothstep(uHeal-1.5,uHeal+.5,r);float ring=smoothstep(1.6,.0,abs(r-uHeal))*step(uHeal,30.);
    return mix(c,vec3(dot(c,vec3(.32,.55,.13)))*vec3(.62,.58,.82)+vec3(.012,.01,.03),clamp(g,0.,1.)*.96)+ring*vec3(1.,.85,.5)*.7;}\n`;
  /** Lets a material lose its colour with the island. The island's meshes are drawn in island units, so their own place is enough. */
  function paling<T extends THREE.Material>(m: T, o: { glow?: number; rim?: number; sway?: number } = {}): T {
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { uGone: U.map, uGrey: U.grey, uHeal: U.heal, uT: U.time, uRim: U.rim });
      s.vertexShader = "varying vec3 vIsle;uniform float uT;\n" + s.vertexShader.replace("#include <project_vertex>", `vec4 isle=vec4(transformed,1.);
        #ifdef USE_INSTANCING
        isle=instanceMatrix*isle; ${o.sway ? `{float w=sin(uT*1.9+isle.x*.55+isle.z*.4)+.5*sin(uT*3.7+isle.x*1.7+isle.y*2.);isle.xz+=vec2(w*.10,w*.05)*${o.sway.toFixed(2)}*${o.sway > 0.5 ? "position.y" : "1."};}` : ""}
        #endif
        vIsle=(modelMatrix*isle).xyz; vIsle=(vIsle-vec3(${ISLE.at.toArray().map((n) => n.toFixed(3)).join(",")}))/${ISLE.scale.toFixed(3)};
        vec4 mvPosition=modelViewMatrix*isle; gl_Position=projectionMatrix*mvPosition;`);
      let f = greyCode + "uniform vec3 uRim;\n" + s.fragmentShader; if (o.sway && o.sway > 0.5) f = f.replace("#include <normal_fragment_begin>", "vec3 normal=normalize((viewMatrix*vec4(0.,1.,0.,0.)).xyz);vec3 nonPerturbedNormal=normal;");
      if (o.rim) f = f.replace("#include <opaque_fragment>", `outgoingLight+=(uRim+diffuseColor.rgb*.5)*${o.rim.toFixed(2)}*pow(1.-saturate(dot(normalize(vViewPosition),normal)),2.6);\n#include <opaque_fragment>`);
      s.fragmentShader = f.replace("#include <opaque_fragment>", `${o.glow ? `outgoingLight+=diffuseColor.rgb*${o.glow.toFixed(2)};` : ""} outgoingLight=paled(outgoingLight);\n#include <opaque_fragment>`);
    }; m.customProgramCacheKey = () => `isle${o.glow ?? 0}-${o.rim ?? 0}-${o.sway ?? 0}`; return m;
  }
  const std = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ vertexColors: true, ...p }), both = THREE.DoubleSide;
  /** The island fills most of the screen, so its surfaces are the plain, quick kind. */
  const plain = (p: THREE.MeshLambertMaterialParameters = {}) => new THREE.MeshLambertMaterial({ vertexColors: true, ...p });
  const kinds: Record<string, () => THREE.Material> = { ground: () => paling(plain()), matte: () => paling(plain()), glow: () => paling(plain({ side: both }), { glow: 0.55 }), leaf: () => paling(plain({ side: both }), { rim: 0.2 }), cloud: () => plain({ emissive: 0x8f86c4, emissiveIntensity: 0.28 }) };
  /** The pets keep their colour whatever happens, so they are easy to find. */
  const shine = (p: THREE.MeshStandardMaterialParameters, k: number) => { const m = std(p); m.onBeforeCompile = (s) => { s.uniforms.uRim = U.rim; s.fragmentShader = "uniform vec3 uRim;\n" + s.fragmentShader.replace("#include <opaque_fragment>", `outgoingLight+=(uRim+diffuseColor.rgb*.6)*${k.toFixed(2)}*pow(1.-saturate(dot(normalize(vViewPosition),normal)),2.6);\n#include <opaque_fragment>`); }; m.customProgramCacheKey = () => `pet${k}`; return m; };
  const petKinds: Record<string, THREE.Material> = { fur: shine({ roughness: 0.95 }, 0.5), skin: shine({ roughness: 0.6 }, 0.4), gloss: shine({ roughness: 0.28 }, 0.45), eye: shine({ roughness: 0.08 }, 0), leaf: shine({ roughness: 0.7, side: both }, 0.25), glow: std({ roughness: 0.35, side: both, emissive: 0xffffff, emissiveIntensity: 0.12 }), glowsoft: std({ roughness: 0.7, side: both }), matte: shine({ roughness: 0.85 }, 0.2) };

  const isle = new THREE.Group(); isle.scale.setScalar(ISLE.scale); isle.position.copy(ISLE.at); scene.add(isle);
  const glb = (await new GLTFLoader().loadAsync(url)).scene, node: Record<string, THREE.Object3D> = {}, made: Record<string, THREE.Material> = {}; glb.traverse((o) => { node[o.name] = o; });
  glb.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh) return; const kind = (m.material as THREE.Material).name, pet = /^(frostkit|dewbun|emberleaf)/.test(m.name); m.material = pet ? petKinds[kind] ?? petKinds.matte : made[kind] ??= (kinds[kind] ?? kinds.matte)(); m.castShadow = !pet && !["rock", "terrain", "glow"].includes(m.name) && kind !== "cloud"; m.receiveShadow = !pet && kind !== "cloud"; });
  const pets = Object.fromEntries(["frostkit", "dewbun", "emberleaf"].map((n) => { const o = node[`pet_${n}`]; o.removeFromParent(); return [n, o]; })) as Record<"frostkit" | "dewbun" | "emberleaf", THREE.Object3D>;
  const clouds: THREE.Object3D[] = [], cloudKinds = [0, 1, 2].map((k) => { const c = node[`cloud${k}`]; c.removeFromParent(); return c; }); isle.add(glb);
  for (let i = 0; i < 16; i++) { const c = cloudKinds[i % 3].clone(), a = rnd(0, 6.28), r = rnd(22, 44); c.userData = { a, r, s: rnd(0.004, 0.011) }; c.position.y = rnd(-15, -6); c.scale.setScalar(rnd(1.6, 3.6)); isle.add(c); clouds.push(c); }

  for (const [name, x, z, turn, size] of TOWN) { const o = cast.get(name); o.position.set(x, ground(x, z) - 0.02, z); o.rotation.y = turn; o.scale.setScalar(size); o.traverse((k) => { const m = k as THREE.Mesh; if (!m.isMesh) return; const kind = m.material instanceof THREE.MeshBasicMaterial ? "glow" : "matte"; m.material = made[kind] ??= kinds[kind](); m.castShadow = kind === "matte"; m.receiveShadow = true; }); isle.add(o); }

  // ---------- leaves, grass and flowers ----------
  const at = new THREE.Object3D(), tint = new THREE.Color(), quad = (v: number[], i: number[], c?: number[]) => { const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(v, 3)); g.setIndex(i); if (c) g.setAttribute("color", new THREE.Float32BufferAttribute(c, 3)); g.computeVertexNormals(); return g; };
  { const n = 6500, sampler = new MeshSurfaceSampler(node.canopy as THREE.Mesh).build(), im = new THREE.InstancedMesh(quad([0, -0.5, 0, 0.34, 0, 0.08, 0, 0.5, 0, -0.34, 0, 0.08], [0, 1, 2, 0, 2, 3]), paling(new THREE.MeshLambertMaterial({ side: both }), { sway: 0.35 }), n), p = V(), up = V(), q = V();
    for (let i = 0; i < n; i++) { sampler.sample(p, up, tint); at.position.copy(p).addScaledVector(up, 0.05); q.copy(up).add(V(rnd(-0.7, 0.7), rnd(-0.5, 0.7), rnd(-0.7, 0.7))).add(at.position); at.up.set(rnd(-1, 1), 1, rnd(-1, 1)); at.lookAt(q); at.scale.setScalar(rnd(0.3, 0.55)); at.updateMatrix(); im.setMatrixAt(i, at.matrix); im.setColorAt(i, tint.multiplyScalar(rnd(0.85, 1.35))); }
    im.castShadow = im.receiveShadow = true; isle.add(im); at.up.set(0, 1, 0); }
  const spot = (): [number, number, number] => { for (let k = 0; k < 400; k++) { const a = rnd(0, 6.283), r = 15.5 * Math.sqrt(Math.random()), x = cos(a) * r, z = sin(a) * r; if (!openGrass(x, z) || hypot(x - STAGE.x, z - STAGE.z) < 3.5) continue; const h = ground(x, z); if (x > 3 && z < -1 && h > 0.85) continue; return [x, h, z]; } return [0, 0, 4]; };
  { const blades: number[] = [], idx: number[] = [], shade: number[] = []; for (let k = 0; k < 4; k++) { const a = k * 1.7, dx = cos(a) * 0.05, dz = sin(a) * 0.05, ox = cos(a * 2.3) * 0.09, oz = sin(a * 2.3) * 0.09, b = blades.length / 3, h = 0.7 + 0.3 * sin(k * 4); blades.push(ox - dx, 0, oz - dz, ox + dx, 0, oz + dz, ox * 1.6 - dx * 0.6, h * 0.6, oz * 1.6 - dz * 0.6, ox * 1.6 + dx * 0.6, h * 0.6, oz * 1.6 + dz * 0.6, ox * 2.8, h, oz * 2.8); idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2, b + 2, b + 3, b + 4); }
    for (let i = 1; i < blades.length; i += 3) { const k = 0.62 + 0.63 * blades[i]; shade.push(k, k, k); }
    const n = 8000, grass = new THREE.InstancedMesh(quad(blades, idx, shade), paling(plain({ side: both }), { sway: 1 }), n), [A, B, C, D] = ["#6cc04a", "#a5e35f", "#e6a548", "#58b59a"].map((c) => new THREE.Color(c));
    for (let i = 0; i < n; i++) { const [x, h, z] = spot(); at.position.set(x, h - 0.03, z); at.rotation.set(0, rnd(0, 6), 0); at.scale.set(1.2, rnd(0.24, 0.46), 1.2); at.updateMatrix(); grass.setMatrixAt(i, at.matrix); grass.setColorAt(i, tint.copy(A).lerp(B, Math.random()).lerp(C, (1 - S(hypot(x - 9.5, z - 4), 3, 5.5)) * 0.9).lerp(D, 1 - S(hypot(x + 11.5, z + 2.5), 2.4, 4.6))); } grass.receiveShadow = true; isle.add(grass);
    const petal: number[] = [], pi: number[] = [], pc: number[] = []; for (let k = 0; k < 6; k++) { const a = k * PI / 3, b = petal.length / 3; petal.push(0, 1, 0, cos(a - 0.4) * 0.3, 1.06, sin(a - 0.4) * 0.3, cos(a) * 0.42, 1.1, sin(a) * 0.42, cos(a + 0.4) * 0.3, 1.06, sin(a + 0.4) * 0.3); pi.push(b, b + 1, b + 2, b, b + 2, b + 3); pc.push(1, 0.8, 0.3, 1, 1, 1, 1, 1, 1, 1, 1, 1); }
    const f = 520, flowers = new THREE.InstancedMesh(quad(petal, pi, pc), paling(plain({ side: both }), { sway: 1 }), f); for (let i = 0; i < f; i++) { const [x, h, z] = spot(); at.position.set(x, h, z); at.rotation.set(0, rnd(0, 6), 0); at.scale.setScalar(rnd(0.34, 0.56)); at.updateMatrix(); flowers.setMatrixAt(i, at.matrix); flowers.setColorAt(i, tint.set(["#ff7fb0", "#ffffff", "#ffd84f", "#b592ff", "#ff9a5c"][i % 5])); } isle.add(flowers); }

  // ---------- the pond and its waterfall ----------
  const noise = "float hh(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5);}float ns(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hh(i),hh(i+vec2(1,0)),f.x),mix(hh(i+vec2(0,1)),hh(i+vec2(1,1)),f.x),f.y);}";
  const place = `vIsle=((modelMatrix*vec4(position,1.)).xyz-vec3(${ISLE.at.toArray().map((n) => n.toFixed(3)).join(",")}))/${ISLE.scale.toFixed(3)};`, wet = { uGone: U.map, uGrey: U.grey, uHeal: U.heal, time: U.time, night: U.night }, WY = -0.35;
  { const g = new THREE.PlaneGeometry(16, 10, 96, 60).rotateX(-PI / 2).translate(-10.2, WY, 4.5), p = g.attributes.position, d: number[] = []; for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), inside = hypot(x + 7, z - 4.5) < 4.9 || (x < -8 && abs(z - 4.5) < 2.4); d.push(inside && hypot(x, z) / rim(atan2(-z, x)) < 1 ? WY - ground(x, z) : -1); } g.setAttribute("dep", new THREE.Float32BufferAttribute(d, 1));
    const pond = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, uniforms: wet, vertexShader: `attribute float dep;varying float D;varying vec3 vIsle,W;void main(){D=dep;${place}W=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying float D;varying vec3 W;uniform float time,night;${noise}${greyCode}void main(){if(D<0.)discard;vec2 u=vIsle.xz;float n=ns(u*1.6+vec2(time*.35,time*.12))+ns(u*3.1-vec2(time*.2,time*.3))*.5;vec3 c=mix(vec3(.36,.88,.86),vec3(.07,.45,.76),smoothstep(.1,.95,D));c=mix(c,c*vec3(.55,.5,.95),night*.6);c+=smoothstep(.06,.0,abs(n-.78))*.22;c=mix(c,vec3(1.),smoothstep(.16+.06*sin(time*1.6+u.x*2.+u.y*2.),.0,D-.05*n)*.85);vec3 v=normalize(cameraPosition-W);c=mix(c,vec3(.7,.75,1.),pow(1.-max(v.y,0.),3.)*.4)+step(1.33,n)*.45;gl_FragColor=vec4(paled(c*c),.9);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      }` })); pond.renderOrder = 1; isle.add(pond);
    const th = atan2(-4.5, -15.4), ex = rim(th) * cos(th), fg = new THREE.PlaneGeometry(1, 1, 16, 30), q = fg.attributes.position; for (let i = 0; i < q.count; i++) { const s = q.getX(i) * 2, t = 0.5 - q.getY(i); q.setXYZ(i, ex + 0.35 + abs(s) * 0.1 - 0.95 * Math.min(1, t * 7) - t * 0.7, WY - 10 * Math.pow(t, 1.7), 4.5 + s * (1.15 + t * 0.35)); }
    const fall = new THREE.Mesh(fg, new THREE.ShaderMaterial({ transparent: true, side: both, depthWrite: false, uniforms: wet, vertexShader: `varying vec2 u;varying vec3 vIsle;void main(){u=uv;${place}gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`, fragmentShader: `varying vec2 u;uniform float time,night;${noise}${greyCode}void main(){float n=ns(vec2(u.x*14.,u.y*5.+time*2.6))*.6+ns(vec2(u.x*30.,u.y*8.+time*3.6))*.4;vec3 c=mix(vec3(.3,.72,.92),vec3(1.),smoothstep(.42,.72,n));float a=smoothstep(0.,.55,u.y)*smoothstep(0.,.12,u.x)*smoothstep(1.,.88,u.x);gl_FragColor=vec4(paled(c*c),a*.92);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      }` })); fall.renderOrder = 2; isle.add(fall); }

  // ---------- the sky: day at the horizon, space above ----------
  // The clouds of space are painted once (red: how much, green: which colour), the stars are points, and the sky is drawn after everything solid, only where it shows.
  const mist = (() => { const w = 1024, h = 256, d = new Uint8Array(w * h * 4), h2 = (x: number, y: number) => { const s = sin(x * 127.1 + y * 311.7) * 43758.5; return s - Math.floor(s); }, soft = (x: number, y: number) => { const i = Math.floor(x), j = Math.floor(y), u = S(x - i, 0, 1), v = S(y - j, 0, 1); return THREE.MathUtils.lerp(THREE.MathUtils.lerp(h2(i, j), h2(i + 1, j), u), THREE.MathUtils.lerp(h2(i, j + 1), h2(i + 1, j + 1), u), v); }, many = (x: number, y: number) => { let v = 0, k = 0.52; for (let i = 0; i < 5; i++) { v += soft(x, y) * k; k *= 0.48; const t = x * 1.62 - y * 1.18; y = x * 1.18 + y * 1.62 + 3; x = t; } return v; }; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const a = x / w * 26, b = y / h * 10, k = (y * w + x) * 4; const wx = many(a * 0.6 + 5, b * 0.6 + 2) * 3.4, wy = many(a * 0.6 + 17, b * 0.6 + 9) * 3.4; d[k] = 255 * many(a * 0.55 + wx, b * 0.7 + wy); d[k + 1] = 255 * many(a * 0.3 + wy + 9, b * 0.3 + wx); d[k + 3] = 255; } const t = new THREE.DataTexture(d, w, h); t.magFilter = t.minFilter = THREE.LinearFilter; t.wrapS = THREE.RepeatWrapping; t.needsUpdate = true; return t; })();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(160, 48, 32), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: { time: U.time, night: U.night, storm: U.storm, mist: { value: mist } }, vertexShader: "varying vec3 d;void main(){d=position;vec4 q=projectionMatrix*modelViewMatrix*vec4(position,1.);gl_Position=q.xyww;}",
    fragmentShader: `varying vec3 d;uniform float time,night,storm;uniform sampler2D mist;
    void main(){vec3 n=normalize(d);float y=n.y;
    vec3 low=mix(vec3(1.,.70,.52),vec3(.50,.36,.80),night),mid=mix(vec3(.60,.38,.80),vec3(.22,.21,.56),night),top=mix(vec3(.20,.15,.46),vec3(.07,.07,.25),night),deep=mix(vec3(.62,.80,1.),vec3(.30,.27,.62),night);
    low=mix(low,vec3(.92,.36,.62),storm*.7);mid=mix(mid,vec3(.46,.15,.58),storm*.7);
    vec3 c=mix(low,mid,smoothstep(-.14,.1,y));c=mix(c,top,smoothstep(.02,.32,y));c=mix(c,deep,smoothstep(-.16,-.6,y));c=pow(c,vec3(2.2));
    vec2 u=vec2(atan(n.x,-n.z)*.159+.5,y*.9);vec3 m=texture2D(mist,u).rgb;c+=smoothstep(.02,.35,y)*smoothstep(.44,.78,m.r)*mix(vec3(.34,.08,.38),vec3(.05,.19,.38),m.g)*(.8+storm);
    float wave=texture2D(mist,vec2(u.x*2.+time*.004,time*.006)).r,band=smoothstep(.055,.0,abs(y-.2-.05*sin(n.x*5.+time*.12)-.05*wave))*night*(1.-storm);c+=band*vec3(.05,.34,.26)*(.35+.65*wave);gl_FragColor=vec4(c,1.);
    #include <colorspace_fragment>
    }` })); sky.renderOrder = -1; sky.frustumCulled = false; (sky.material as THREE.Material).transparent = true; scene.add(sky);
  { const n = 900, p: number[] = [], k: number[] = []; for (let i = 0; i < n; i++) { const a = rnd(-1.5, 1.5), y = rnd(0.04, 0.85), r = 150 * Math.sqrt(1 - y * y); p.push(sin(a) * r, y * 150, -cos(a) * r); k.push(Math.random() ** 5, rnd(0, 90)); } const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3)); g.setAttribute("k", new THREE.Float32BufferAttribute(k, 2));
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { time: U.time, night: U.night, px: U.px }, vertexShader: "attribute vec2 k;uniform float time,night,px;varying vec3 c;void main(){vec4 q=projectionMatrix*modelViewMatrix*vec4(position,1.);gl_Position=q.xyww;gl_PointSize=px*(2.2+k.x*7.);c=mix(vec3(.7,.82,1.),vec3(1.,.86,.72),fract(k.y))*(.55+.45*sin(time*(1.+fract(k.y*3.)*2.)+k.y))*smoothstep(0.,45.,position.y+night*20.)*(.6+k.x);}", fragmentShader: "varying vec3 c;void main(){float r=length(gl_PointCoord-.5);gl_FragColor=vec4(c*smoothstep(.5,.05,r),1.);}" }); const stars = new THREE.Points(g, m); stars.renderOrder = -1; stars.frustumCulled = false; scene.add(stars); }
  const planet = (r: number, a: number, b: number, x: number, y: number, z: number) => { const m = new THREE.Mesh(new THREE.SphereGeometry(r, 48, 32), new THREE.ShaderMaterial({ uniforms: { a: { value: new THREE.Color(a) }, b: { value: new THREE.Color(b) } }, vertexShader: "varying vec3 n,p;void main(){n=normalize(normalMatrix*normal);p=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}", fragmentShader: `varying vec3 n,p;uniform vec3 a,b;${noise}void main(){float s=ns(vec2(p.y*${(5 / r).toFixed(3)}+ns(p.xy*${(2.5 / r).toFixed(3)}),2.))*.7+ns(p.xy*${(6 / r).toFixed(3)})*.3;vec3 c=mix(a,b,smoothstep(.3,.7,s));float l=smoothstep(-.25,.8,dot(n,normalize(vec3(-.6,.5,.45))));c=c*(.12+l)+pow(1.-n.z,3.)*vec3(.5,.45,.9)*.6*l;gl_FragColor=vec4(c,1.);\n#include <colorspace_fragment>\n}` })); m.position.set(x, y, z); scene.add(m); return m; };
  const big = planet(11, 0xf2a7c8, 0x9a6fe0, 52, 34, -118), ring = new THREE.Mesh(new THREE.RingGeometry(14, 21, 96), new THREE.ShaderMaterial({ transparent: true, side: both, depthWrite: false, vertexShader: "varying vec3 p;void main(){p=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}", fragmentShader: "varying vec3 p;void main(){float r=length(p.xy);float a=smoothstep(14.,14.6,r)*smoothstep(21.,19.8,r)*(.45+.35*sin(r*5.)+.2*sin(r*13.));gl_FragColor=vec4(mix(vec3(1.,.82,.72),vec3(.75,.65,1.),(r-14.)/7.),a*.7);}" })); ring.rotation.set(1.25, 0.32, 0); big.add(ring);
  const moon = planet(4.2, 0xf6efd8, 0xcfc3e8, -26, 41, -118);

  let healing = false, target = 0;
  return {
    isle, node, pets, U, moon, big,
    /** A grey patch where a drop came down; `x` is the ships' x. */
    splat(x: number): THREE.Vector3 { let px = x / ISLE.scale * 0.95, pz = rnd(-3, 9); for (let k = 0; k < 30 && hypot(px, pz) > 13.5; k++) { px *= 0.93; pz = rnd(-2, 8); } const cx = (px / SPAN + 0.5) * N, cz = (pz / SPAN + 0.5) * N, r = 6.5; for (let j = Math.max(0, cz - r | 0); j < Math.min(N, cz + r); j++) for (let i = Math.max(0, cx - r | 0); i < Math.min(N, cx + r); i++) fade[j * N + i] = Math.min(1.3, fade[j * N + i] + 1.5 * Math.max(0, 1 - hypot(i - cx, j - cz) / r)); return onIsle(px, pz, 0.3); },
    /** Paints the whole island again, from its middle outwards. */
    heal() { healing = true; U.heal.value = 0; },
    update(dt: number, t: number, colour: number, night: number, storm: number) {
      U.time.value = t; const ease = 1 - exp(-dt * 1.6); target = Math.pow(1 - colour, 1.35); if (!healing) U.grey.value += (target - U.grey.value) * ease * 2; U.night.value += (night - U.night.value) * ease * 0.6; U.storm.value += (storm - U.storm.value) * ease * 0.6;
      if (healing) { U.heal.value += dt * 13; if (U.heal.value > 22) { healing = false; U.heal.value = 99; U.grey.value = 0; fade.fill(0); } }
      const back = dt * (0.03 + 0.05 * colour); for (let i = 0; i < fade.length; i++) { fade[i] = Math.max(0, fade[i] - back); gone[i] = Math.min(255, fade[i] * 255); } map.needsUpdate = true; if (!healing) U.heal.value = -9;
      node.sail.rotateZ(dt * 0.7); for (const c of clouds) { const d = c.userData as { a: number; r: number; s: number }; d.a += d.s * dt; c.position.x = cos(d.a) * d.r; c.position.z = sin(d.a) * d.r; }
      for (let k = 0; k < 3; k++) node[`islet${k}`].position.y += sin(t * 0.7 + k * 2) * dt * 0.12; big.rotation.y = t * 0.01;
    },
  };
}
