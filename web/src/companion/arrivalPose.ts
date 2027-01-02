import * as THREE from "three";
import { ArrivalMove, clamp01, popIn, smooth, type ArrivalCue, type ArrivalPose } from "./arrivalMove";
import { ARRIVAL_SHOWS } from "./arrivalShows";

/** What happens when, in seconds: the stage plays its own sounds at these. */
export const ICE_BEATS = { frost: 0.35, body: 0.75, head: 1.25, face: 1.65, noseDrops: 2.35, noseLands: 2.7, melt: 3.5, end: 4.6 } as const;

/** Cut ice: every facet catches its own light, the edges glow, the middle is deep blue. No scene light is needed. */
const ICE = {
  vertexShader: `varying vec3 vView; varying vec3 vAt; void main(){ vAt=position; vec4 mv=modelViewMatrix*vec4(position,1.); vView=mv.xyz; gl_Position=projectionMatrix*mv; }`,
  fragmentShader: `uniform float uFade; varying vec3 vView; varying vec3 vAt;
    void main(){
      vec3 n=normalize(cross(dFdx(vView),dFdy(vView))), v=normalize(-vView);
      float lit=clamp(dot(n,normalize(vec3(-.45,.8,.5))),0.,1.), edge=pow(1.-clamp(dot(n,v),0.,1.),2.2), glint=pow(clamp(dot(reflect(-v,n),normalize(vec3(.3,.7,.6))),0.,1.),18.);
      vec3 c=mix(vec3(.03,.20,.62),vec3(.30,.68,.98),lit*lit); c+=vec3(.30,.75,1.)*edge*.75+vec3(1.)*glint*.8;
      gl_FragColor=vec4(c,mix(.66,.96,max(edge,lit*.8))*uFade);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
};
/** Frost that winds from her hand to the spot where the ice stands, then falls round it as snow. All on the graphics card. */
const FROST = {
  vertexShader: `uniform float uTime, uSize; uniform vec3 uFrom, uTo; attribute float seed; varying float vA;
    void main(){ float a=fract(seed*7.31), b=fract(seed*3.77), c=fract(seed*13.1); float born=.35+a*1.5, k=(uTime-born)/.75; vec3 p; float s=1.;
      if(k<1.){ float q=clamp(k,0.,1.); p=mix(uFrom,uTo+vec3(0.,.1+.5*b,0.),q); float turn=q*9.+c*6.283, r=.13*sin(q*3.1416)*(.5+b); p+=vec3(cos(turn)*r,sin(turn)*r+.16*sin(q*3.1416),sin(turn)*r); vA=step(0.,k)*smoothstep(0.,.15,k); }
      else { float q=(k-1.)*.42; float turn=c*6.283+q*2.; float r=.2+.28*b; p=uTo+vec3(cos(turn)*r,.95-.9*q+.1*a,sin(turn)*r); vA=.7*(1.-smoothstep(.75,1.,q)); s=.7; }
      vec4 mv=modelViewMatrix*vec4(p,1.); gl_Position=projectionMatrix*mv; gl_PointSize=uSize*s*projectionMatrix[1][1]*(.5+b)/-mv.z; }`,
  fragmentShader: `varying float vA; void main(){ vec2 p=gl_PointCoord-.5; float d=length(p)*2., arm=max(0.,1.-abs(p.x*p.y)*90.)*.6; float a=max(0.,1.-d)*(pow(max(0.,1.-d),1.5)+arm)*vA; gl_FragColor=vec4(vec3(.75,.93,1.)*a,a*.4);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
};

/** Crystal lifts her hand and Gerald the snowman grows out of the ice. His nose falls off. He always melts away. */
class IceSnowman extends ArrivalMove {
  readonly seconds = ICE_BEATS.end;
  override readonly cues: readonly ArrivalCue[] = [{ at: ICE_BEATS.frost, sound: "sparkle" }, { at: ICE_BEATS.head, sound: "chime" }, { at: ICE_BEATS.noseDrops, sound: "pop" }, { at: ICE_BEATS.noseLands, sound: "tap" }, { at: ICE_BEATS.melt, sound: "sparkle" }];
  /** Beside her, on her right hand's side, a little nearer the child than she is. */
  private readonly spot = new THREE.Vector3(-0.86, -0.1, 0.2);
  private readonly ice = new THREE.ShaderMaterial({ ...ICE, uniforms: { uFade: { value: 1 } }, transparent: true });
  private readonly coal = new THREE.MeshStandardMaterial({ color: 0x1b2340, roughness: 0.35, transparent: true });
  private readonly carrot = new THREE.MeshStandardMaterial({ color: 0xff8a2b, emissive: 0xff6a00, emissiveIntensity: 0.35, roughness: 0.6, transparent: true });
  private readonly frost = new THREE.ShaderMaterial({ ...FROST, uniforms: { uTime: { value: 0 }, uSize: { value: 30 }, uFrom: { value: new THREE.Vector3() }, uTo: { value: new THREE.Vector3() } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  private readonly gerald = new THREE.Group(); private readonly head = new THREE.Group(); private readonly nose: THREE.Mesh; private readonly flurry: THREE.Points;
  private readonly parts: Array<{ at: number; over: number; node: THREE.Object3D }> = [];

  constructor() {
    super();
    const mesh = (geometry: THREE.BufferGeometry, material: THREE.Material, parent: THREE.Object3D, x: number, y: number, z: number) => { const m = new THREE.Mesh(geometry, material); m.position.set(x, y, z); m.frustumCulled = false; parent.add(m); return m; };
    const grow = (node: THREE.Object3D, at: number, over = 0.45) => { this.parts.push({ node, at, over }); return node; };
    const ball = (r: number) => new THREE.IcosahedronGeometry(r, 2), shard = new THREE.ConeGeometry(0.045, 1, 6).translate(0, 0.5, 0), dot = new THREE.SphereGeometry(0.02, 12, 10);
    this.group.add(this.gerald); this.gerald.position.copy(this.spot);
    grow(mesh(ball(0.2), this.ice, this.gerald, 0, 0.17, 0), ICE_BEATS.body);
    grow(mesh(ball(0.15), this.ice, this.gerald, 0, 0.42, 0), ICE_BEATS.body + 0.22);
    grow(this.head, ICE_BEATS.head); this.head.position.set(0, 0.62, 0); this.gerald.add(this.head);
    mesh(ball(0.125), this.ice, this.head, 0, 0.02, 0);
    // A ring of crystals breaks through the floor first; the tallest stand behind him.
    for (let i = 0; i < 11; i++) {
      const a = (i / 11) * Math.PI * 2 + 0.3, back = 0.5 - 0.5 * Math.sin(a), tall = 0.13 + 0.3 * back * (i % 2 ? 1 : 0.6), holder = new THREE.Group();
      holder.position.set(Math.cos(a) * 0.25, 0, Math.sin(a) * 0.2); holder.rotation.set(Math.sin(a) * 0.45, 0, -Math.cos(a) * 0.5); this.gerald.add(holder);
      mesh(shard, this.ice, holder, 0, 0, 0).scale.set(1, tall, 1); grow(holder, ICE_BEATS.frost + 0.25 + 0.035 * i, 0.35);
    }
    const face = new THREE.Group(); this.head.add(face); grow(face, ICE_BEATS.face, 0.3);
    for (const x of [-0.045, 0.045]) mesh(dot, this.coal, face, x, 0.055, 0.112);
    for (let i = -2; i <= 2; i++) mesh(dot, this.coal, face, i * 0.022, -0.035 + 0.006 * i * i, 0.118).scale.setScalar(0.5);
    for (const y of [0.38, 0.45]) grow(mesh(dot, this.coal, this.gerald, 0, y, 0.15), ICE_BEATS.face, 0.3);
    const twig = new THREE.CylinderGeometry(0.008, 0.012, 0.24, 6).translate(0, 0.12, 0);
    for (const side of [-1, 1]) { const arm = mesh(twig, this.coal, this.gerald, side * 0.12, 0.45, 0); arm.rotation.z = -side * (side > 0 ? 0.9 : 1.25); grow(arm, ICE_BEATS.face, 0.3); }
    this.nose = mesh(new THREE.ConeGeometry(0.024, 0.13, 10).rotateX(Math.PI / 2), this.carrot, this.gerald, 0, 0, 0); grow(this.nose, ICE_BEATS.face + 0.1, 0.3);
    const specks = new THREE.BufferGeometry(), seeds = Float32Array.from({ length: 150 }, (_, i) => (i * 0.61803) % 1 + i);
    specks.setAttribute("position", new THREE.BufferAttribute(new Float32Array(150 * 3), 3)); specks.setAttribute("seed", new THREE.BufferAttribute(seeds.map((s) => s * 0.137), 1));
    this.flurry = new THREE.Points(specks, this.frost); this.flurry.frustumCulled = false; this.group.add(this.flurry);
  }
  protected override begin(): void { this.flurry.geometry.setDrawRange(0, Math.round(150 * this.motion)); }
  protected draw(t: number): void {
    const B = ICE_BEATS, gone = smooth(B.melt, B.end - 0.15, t);
    for (const { node, at, over } of this.parts) { const s = Math.max(0.0001, popIn(at, over, t)); if (node !== this.nose) node.userData.size ??= node.scale.clone(); node.scale.copy((node.userData.size as THREE.Vector3 | undefined) ?? ONE).multiplyScalar(s); }
    // He sinks and spreads as he melts.
    this.gerald.scale.set(1 + 0.35 * gone, Math.max(0.001, 1 - gone), 1 + 0.35 * gone);
    const fade = 1 - smooth(0.45, 1, gone); this.ice.uniforms.uFade.value = fade; this.coal.opacity = fade; this.carrot.opacity = fade;
    // His nose: slips, falls, bounces once, and lies there.
    const drop = clamp01((t - B.noseDrops) / (B.noseLands - B.noseDrops)), after = clamp01((t - B.noseLands) / 0.35), hop = Math.sin(after * Math.PI) * 0.1;
    this.nose.position.set(0.05 * drop + 0.07 * after, 0.645 - 0.615 * drop * drop + hop, 0.19 + 0.13 * drop + 0.05 * after);
    this.nose.rotation.set(1.2 * drop - 0.9 * after, 0.9 * after, 0);
    this.head.rotation.set(0.35 * smooth(B.noseLands, B.noseLands + 0.3, t), 0, 0.1 * Math.sin(t * 5) * smooth(B.face, B.face + 0.2, t)); // he looks down for it
    this.frost.uniforms.uTime.value = t; this.frost.uniforms.uTo.value.copy(this.spot);
    this.looking = t > 0.45 && t < B.noseLands + 0.55;
    this.look.copy(this.spot).add(this.group.position); this.look.z += 0.9; /* three quarters, so the child still sees her face */ this.look.y += t < B.noseDrops ? 0.3 + 0.4 * smooth(B.body, B.face, t) : 0.15;
  }

  /** Her hand sweeps from low to high as he grows, holds, and comes down when the nose falls. */
  protected override arms(): void {
    const t = this.t, weight = smooth(0, 0.45, t) * (1 - smooth(ICE_BEATS.noseLands - 0.1, ICE_BEATS.noseLands + 0.6, t)), up = smooth(0.5, 1.55, t);
    this.arm("right", [-0.85, -0.35 + 0.6 * up, 0.5 - 0.1 * up], [-0.8, -0.1 + 0.65 * up, 0.5], weight); // out to the side: straight up, a big head hides it
  }
  override pose(): void { super.pose(); this.frost.uniforms.uFrom.value.copy(this.hand.right); }
}
const ONE = new THREE.Vector3(1, 1, 1);

const ARRIVALS: Record<string, () => ArrivalPose> = { ...ARRIVAL_SHOWS, icequeen: () => new IceSnowman() };
export const arrivalPose = (companionId: string | null | undefined): ArrivalPose | null => (companionId ? ARRIVALS[companionId]?.() : undefined) ?? null;
