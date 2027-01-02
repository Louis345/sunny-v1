import * as THREE from "three";
import type { VRM } from "@pixiv/three-vrm";
import { playSfxFile } from "../utils/gameSfx";
import { powerUpMove } from "./companionVfxState";

/** How long a power-up burns before it fades by itself; the recorded sound is as long. */
export const POWER_UP_SECONDS = 5.4;

/** Plays her own power-up sound at the child's sound settings; returns what stops it. */
export function playPowerUpSound(companionId: string): () => void {
  const src = powerUpMove(companionId)?.audioUrl, controller: { stop?: () => void } = {};
  if (src) playSfxFile(src, { label: `power-up:${companionId}`, volume: 0.9, controller });
  return () => controller.stop?.();
}

const NOISE = `
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
float fbm(vec2 p){ return noise(p)*.55 + noise(p*2.1+3.7)*.29 + noise(p*4.3+9.1)*.16; }`;

/** Fire drawn as moving noise, not as a picture: it thins out to nothing long before the edge of what it is drawn on. */
const FLAME = {
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
  fragmentShader: `uniform float uTime, uPower, uFront; varying vec2 vUv; ${NOISE}
    void main(){
      float h=vUv.y, x=(vUv.x-.5)*2., side=abs(x);
      float room=smoothstep(0.,.05+.12*noise(vec2(x*7., uTime*1.1)),h)*(1.-smoothstep(.70,.97,h))*(1.-smoothstep(.74,.98,side));
      if(uFront>.5) room*=smoothstep(.20,.42,side)*(1.-smoothstep(.10,.36,h))*.45;
      if(room*uPower<.004) discard;
      float sx=x+(noise(vec2(h*3.2-uTime*1.6, 4.))-.5)*.30*h;
      float big=fbm(vec2(sx*4.4, h*1.9-uTime*1.35)), small=noise(vec2(sx*11.+7., h*4.6-uTime*3.));
      float w=mix(.40,.52,smoothstep(0.,.22,h))*(1.-.86*smoothstep(.30,mix(.60,.96,uPower),h));
      float tongue=1.-abs(2.*noise(vec2(sx*6.5+3., h*1.5-uTime*1.9))-1.);
      float body=1.-abs(sx)/max(w,.02)+(big-.5)*2.3+(small-.5)*.5+(tongue-.5)*.8*smoothstep(.15,.6,h);
      float fire=smoothstep(.10,.34,body), mid=smoothstep(.30,.85,body), core=smoothstep(.85,1.7,body)*(1.-smoothstep(.40,.62,h));
      vec3 c=mix(vec3(1.,.24,.0), vec3(1.4,.60,.02), mid); c=mix(c, vec3(1.7,1.15,.22), core);
      float rim=smoothstep(.10,.20,body)*(1.-smoothstep(.20,.42,body)); c+=vec3(.55,.34,.08)*rim;
      float a=mix(.55,.95,mid)*fire*room*uPower;
      gl_FragColor=vec4(c*a, a*.95);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
};

/** Her light: a soft gold glow close round her body, and thin blue lightning that crawls through it. Each bolt swells and fades; none of it blinks. */
const GLOW = {
  vertexShader: FLAME.vertexShader,
  fragmentShader: `uniform float uTime, uPower, uFront; varying vec2 vUv; ${NOISE}
    float bolt(vec2 p, float k){ float beat=uTime*.9+k*.37, n=floor(beat), life=fract(beat), x0=(hash(vec2(n,k))-.5)*.95, y0=.16+.42*hash(vec2(k,n+3.)), h=p.y-y0, tall=.13+.12*hash(vec2(n+9.,k));
      float way=x0+(noise(vec2(h*17.+n*7., k*5.+uTime*1.4))-.5)*.24+(noise(vec2(h*48.+n*3., k+uTime*2.))-.5)*.07, on=smoothstep(0.,.03,h)*(1.-smoothstep(tall*.7,tall,h))*sin(life*3.1416);
      float d=abs(p.x-way); return on*(smoothstep(.011,.002,d)+.30*smoothstep(.06,0.,d)); }
    void main(){ vec2 p=vec2((vUv.x-.5)*2., vUv.y); vec3 c=vec3(0.);
      if(uFront<.5) c=vec3(1.,.62,.14)*.42*exp(-pow(abs(p.x)/.36,2.)-pow((p.y-.42)/.34,2.))*(.9+.1*sin(uTime*3.));
      else { float b=0.; for(int i=0;i<4;i++) b+=bolt(p,float(i)+1.); c=vec3(.50,.85,1.25)*min(b,1.2); }
      c*=uPower*smoothstep(0.,.05,vUv.y); gl_FragColor=vec4(c,0.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
};
/** Gold light running out over the floor from her feet. */
const FLOOR = {
  vertexShader: FLAME.vertexShader,
  fragmentShader: `uniform float uTime, uPower; varying vec2 vUv; ${NOISE}
    void main(){ vec2 p=(vUv-.5)*2.; float r=length(p), a=atan(p.y,p.x), wave=fract(r*1.6-uTime*.8), ring=smoothstep(.0,.25,wave)*(1.-smoothstep(.25,.6,wave));
      float k=(.45*exp(-r*r*6.)+.5*ring*(1.-r)+.3*noise(vec2(a*5.,r*4.-uTime*1.6))*exp(-r*r*4.))*(1.-smoothstep(.7,1.,r))*uPower;
      gl_FragColor=vec4(vec3(1.,.58,.12)*max(0.,k),0.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
};

/** Sparks climb around her on the graphics card, so they cost the page nothing. */
const EMBERS = {
  vertexShader: `uniform float uTime, uPower, uSize; attribute float seed; varying float vA;
    void main(){ float life=fract(seed*7.31+uTime*(.22+.2*fract(seed*3.7))), turn=seed*6.283+uTime*(.5+fract(seed*5.1))*.7;
      float r=.34+.22*fract(seed*11.3)+.12*sin(life*9.+seed*20.); vec3 p=vec3(cos(turn)*r, life*1.25, sin(turn)*r);
      vA=uPower*smoothstep(0.,.12,life)*(1.-smoothstep(.6,1.,life)); vec4 mv=modelViewMatrix*vec4(p,1.);
      gl_Position=projectionMatrix*mv; gl_PointSize=uSize*projectionMatrix[1][1]*(.5+fract(seed*13.7))/-mv.z; }`,
  fragmentShader: `varying float vA; void main(){ float d=length(gl_PointCoord-.5)*2.; float a=pow(max(0.,1.-d),1.6)*vA; gl_FragColor=vec4(vec3(1.,.72,.22)*a*1.2,a*.6);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
};

const RIM = new THREE.Color(0.8, 0.46, 0.08), UP = new THREE.Vector3(0, 1, 0);
type RimUniforms = { parametricRimColorFactor: { value: THREE.Color }; parametricRimFresnelPowerFactor: { value: number }; rimLightingMixFactor: { value: number } };

/**
 * The power-up: fire around her body, light on her hair and edges, her hair lifting. One effect for every room (the first
 * screen, the About card, a streak on the board). It only swells and fades, over most of a second: never a flash.
 */
export class PowerUpEffect {
  readonly group = new THREE.Group();
  /** 0 = off and undrawn, 1 = full. */
  power = 0;
  private target = 0;
  private readonly uniforms = { uTime: { value: 0 }, uPower: { value: 0 } };
  private readonly fire = new THREE.Group();
  private body: VRM | null = null;
  private height = 1.5;
  private rims: Array<{ u: RimUniforms; color: THREE.Color; fresnel: number; mix: number; share: number }> = [];
  private hair: Array<{ s: { gravityPower: number; gravityDir: THREE.Vector3 }; power: number; dir: THREE.Vector3 }> = [];
  private readonly at = new THREE.Vector3();
  private readonly eye = new THREE.Vector3();

  constructor() {
    this.group.name = "sunny-power-up"; this.group.visible = false;
    const flat = new THREE.PlaneGeometry(2.1, 1.75); flat.translate(0, 0.86, 0);
    const layer = (front: number, z: number, look = FLAME) => {
      const mesh = new THREE.Mesh(flat, new THREE.ShaderMaterial({ ...look, uniforms: { ...this.uniforms, uFront: { value: front } }, ...PowerUpEffect.blend }));
      mesh.position.z = z; mesh.frustumCulled = false; this.fire.add(mesh);
    };
    layer(0, -0.34); layer(1, 0.3); layer(0, -0.3, GLOW); layer(1, 0.32, GLOW);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 1.7).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ ...FLOOR, uniforms: this.uniforms, ...PowerUpEffect.blend })); floor.position.y = 0.012; floor.frustumCulled = false; this.group.add(floor);
    const count = 120, seeds = new Float32Array(count); for (let i = 0; i < count; i++) seeds[i] = (i * 0.61803398875) % 1;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3)); geometry.setAttribute("seed", new THREE.BufferAttribute(seeds, 1));
    const embers = new THREE.Points(geometry, new THREE.ShaderMaterial({ ...EMBERS, uniforms: { ...this.uniforms, uSize: { value: 0 } }, ...PowerUpEffect.blend }));
    // Sparks keep their real size (4 cm) in a big stage and in a small card alike.
    const canvas = new THREE.Vector2();
    embers.onBeforeRender = (renderer) => { embers.material.uniforms.uSize.value = 0.02 * (renderer.getRenderTarget()?.height ?? renderer.getDrawingBufferSize(canvas).y); };
    embers.frustumCulled = false; this.group.add(this.fire, embers);
  }

  private static readonly blend = { transparent: true, premultipliedAlpha: true, depthWrite: false, side: THREE.DoubleSide } as const;

  /** Whose power-up it is. Her own edge light and hair are remembered, and given back when the fire is out. */
  setBody(vrm: VRM | null): void {
    if (vrm === this.body) return;
    this.apply(0); this.body = vrm; this.rims = []; this.hair = [];
    if (!vrm) return;
    vrm.scene.updateWorldMatrix(true, true);
    const head = vrm.humanoid?.getRawBoneNode("head");
    if (head) this.height = Math.max(0.4, (head.getWorldPosition(this.at).y - vrm.scene.getWorldPosition(this.eye).y) * 1.12);
    const seen = new Set<unknown>();
    vrm.scene.traverse((node) => {
      const material = (node as THREE.Mesh).material; if (!material) return;
      for (const one of Array.isArray(material) ? material : [material]) {
        const u = (one as THREE.ShaderMaterial).uniforms as unknown as RimUniforms | undefined;
        if (seen.has(one) || !u?.parametricRimColorFactor || !u.parametricRimFresnelPowerFactor || !u.rimLightingMixFactor) continue;
        seen.add(one);
        const share = /eye|mouth|brow/i.test(one.name) ? 0 : /face/i.test(one.name) ? 0.35 : /hair/i.test(one.name) ? 1 : 0.8;
        if (share) this.rims.push({ u, color: u.parametricRimColorFactor.value.clone(), fresnel: u.parametricRimFresnelPowerFactor.value, mix: u.rimLightingMixFactor.value, share });
      }
    });
    vrm.springBoneManager?.joints.forEach((joint) => {
      if (seen.has(joint.settings) || !/hair/i.test(joint.bone.name)) return;
      seen.add(joint.settings); this.hair.push({ s: joint.settings, power: joint.settings.gravityPower, dir: joint.settings.gravityDir.clone() });
    });
  }

  /** How strongly it should burn; it swells there by itself. */
  setPower(target: number): void { this.target = Math.max(0, Math.min(1, target)); }

  /** Out at once: she left the room, or the screen is closing. */
  clear(): void { this.target = 0; this.power = 0; this.apply(0); }

  tick(dt: number, camera: THREE.Camera): void {
    if (!this.target && !this.power) return;
    const step = Math.min(dt, 0.05);
    this.uniforms.uTime.value += step;
    this.power = this.target > this.power ? Math.min(this.target, this.power + step / 0.9) : Math.max(this.target, this.power - step / 0.6);
    if (this.body) {
      this.body.scene.getWorldPosition(this.at); this.group.parent?.worldToLocal(this.at); this.group.position.copy(this.at);
    }
    this.group.scale.setScalar(this.height);
    camera.getWorldPosition(this.eye).sub(this.at); this.fire.rotation.y = Math.atan2(this.eye.x, this.eye.z);
    // In a narrow card the fire is drawn narrower, so the card's edge never cuts it.
    const lens = camera as THREE.PerspectiveCamera, seen = lens.isPerspectiveCamera ? Math.tan((lens.fov * Math.PI) / 360) * this.eye.length() * lens.aspect : Infinity;
    this.fire.scale.x = Math.max(0.45, Math.min(1, seen / (0.8 * this.height)));
    this.apply(this.power * this.power * (3 - 2 * this.power));
  }

  private apply(k: number): void {
    this.group.visible = k > 0; this.uniforms.uPower.value = k;
    for (const { u, color, fresnel, mix, share } of this.rims) {
      u.parametricRimColorFactor.value.copy(color).lerp(RIM, k * share);
      u.parametricRimFresnelPowerFactor.value = k > 0 ? 2.6 : fresnel; u.rimLightingMixFactor.value = mix * (1 - k);
    }
    for (const { s, power, dir } of this.hair) { s.gravityPower = power + 0.28 * k; if (k > 0) s.gravityDir.copy(dir).lerp(UP, Math.min(1, k * 2)); else s.gravityDir.copy(dir); }
  }

  dispose(): void {
    this.clear(); this.setBody(null); this.group.removeFromParent();
    this.group.traverse((node) => { const mesh = node as THREE.Mesh; mesh.geometry?.dispose(); (mesh.material as THREE.Material | undefined)?.dispose(); });
  }
}
