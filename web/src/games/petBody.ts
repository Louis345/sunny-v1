// @ts-nocheck -- plain three.js code shared by her farm and the pet on top of her pages; the shapes come from Blender.
/** What a pet is made of: how its surfaces shine, its fur, how its legs, wings and fins move, and its voice. */
import * as T from 'three';
const {sin,cos,min,max,abs,PI}=Math, S=(a,b,x)=>{const t=min(1,max(0,(x-a)/(b-a)));return t*t*(3-2*t)};

/* colours (cs: its sparkles) and how long its fur is */
export const PET_LOOK:Record<string,{fur:number}>={
 frostkit:{c:'#6fb7ec',shape:'shard',cs:['#e6fbff','#8fdcff','#fff'],fur:.085,eat:'#8fdcff'},
 dewbun:{c:'#8fe0b4',shape:'leaf',cs:['#ff9cc6','#fff0c0','#ffd0e0'],fur:.095},
 starwhal:{c:'#6a66e0',shape:'star',cs:['#ffe98a','#ff9df0','#9fe6ff'],fur:0},
 emberleaf:{c:'#9ccf62',shape:'leaf',cs:['#ff6a2a','#ffd24a','#ff3f2e'],fur:0},
 glowmoth:{c:'#a78bea',shape:'ring',cs:['#fff2b0','#d9a8ff','#8fd8ff'],fur:.09},
 lumipuff:{c:'#d99bf0',shape:'star',cs:['#ffe08a','#f7b0ff','#fff'],fur:.1},
 pumpkit:{c:'#ffa04a',shape:'leaf',cs:['#ffb52e','#8a63f0','#ff7a2a'],fur:.07},
 prismane:{c:'#d9b8ff',shape:'star',cs:['#ff9cd6','#9fe6ff','#ffe58a','#b79bff'],fur:.05}};

/** Blender names a surface, this decides how it shines. U holds the scene's time, rim light and glow. */
export function petSurface(U,SHELLS){
function std(o,{rim=0,glow=0,wind=0}={}){const m=new T.MeshStandardMaterial({vertexColors:true,...o});
  m.onBeforeCompile=s=>{Object.assign(s.uniforms,{uT:U.time,uRim:U.rim,uGlow:U.glow});
    if(wind)s.vertexShader='uniform float uT;\n'+s.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
      transformed.x+=sin(uT*1.4+position.x*.7+position.y)*.0;`);
    let f='uniform vec3 uRim;uniform float uGlow;\n'+s.fragmentShader;
    if(glow)f=f.replace('#include <emissivemap_fragment>',`totalEmissiveRadiance+=vColor.rgb*uGlow*${glow.toFixed(2)};`);
    if(rim)f=f.replace('#include <opaque_fragment>',`outgoingLight+=(uRim+vColor.rgb*.5)*${rim.toFixed(2)}*pow(1.-saturate(dot(normalize(vViewPosition),normal)),2.6);\n#include <opaque_fragment>`);
    s.fragmentShader=f};m.customProgramCacheKey=()=>[rim,glow,wind].join();return m}
const MK=()=>({ground:std({roughness:1}),matte:std({roughness:.85}),glow:std({roughness:.35,side:T.DoubleSide},{glow:1}),glowsoft:std({roughness:.7,side:T.DoubleSide},{glow:.6,rim:.2}),
  fur:std({roughness:.95},{rim:.45}),skin:std({roughness:.6},{rim:.4}),gloss:std({roughness:.28},{rim:.45}),eye:std({roughness:.08}),leaf:std({roughness:.7,side:T.DoubleSide},{rim:.2}),
  cloud:std({roughness:1},{glow:.5})});
function newFur(){const furMat=new T.MeshStandardMaterial({vertexColors:true,roughness:1});
furMat.onBeforeCompile=s=>{Object.assign(s.uniforms,{uRim:U.rim,uT:U.time});
  s.vertexShader='attribute float aS,aL;varying float vS;varying vec3 vP;uniform float uT;\n'+s.vertexShader.replace('#include <begin_vertex>',
  `vS=aS;vP=position;vec3 transformed=position+normal*aS*aL+vec3(sin(uT*1.7+position.y*5.)*.012,-.35*aL,0.)*aS*aS;`);
  s.fragmentShader='varying float vS;varying vec3 vP;uniform vec3 uRim;\nvec3 h3(vec3 p){return fract(sin(vec3(dot(p,vec3(127.1,311.7,74.7)),dot(p,vec3(269.5,183.3,246.1)),dot(p,vec3(113.5,271.9,124.6))))*43758.5453);}\n'+
  s.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
   vec3 q=vP*46.;vec3 c0=floor(q);vec3 r3=h3(c0);float d=length(fract(q)-.5-(r3-.5)*.5);
   if(d>.66*(1.-vS*vS)*(.55+.6*r3.x))discard;diffuseColor.rgb*=mix(.62,1.14,vS)*(.9+.2*r3.y);`)
  .replace('#include <opaque_fragment>','outgoingLight+=(uRim+vColor.rgb*.5)*.5*vS*pow(1.-saturate(dot(normalize(vViewPosition),normal)),2.);\n#include <opaque_fragment>')};furMat.customProgramCacheKey=()=>'fur';return furMat}
return{std,MK,newFur}}

/** Shells of fur over every furry part, shorter round the eyes and mouth. The parts must be in their resting places. */
export function growFur(part,fur,furMat,SHELLS){
  const E=Object.keys(part).filter(k=>/^eye/.test(k)||k==='mouth').map(k=>[part[k].getWorldPosition(new T.Vector3()),k==='mouth'?.16:.2]);
  for(const k in part){const m=part[k];if(m.userData.m!=='fur')continue;const g=m.geometry.clone(),ps=g.attributes.position,L=new Float32Array(ps.count),w=new T.Vector3(),len=fur*(k==='ruff'||k==='tail'?1.5:/ear/.test(k)?.55:/leg/.test(k)?.6:1);
    for(let j=0;j<ps.count;j++){w.fromBufferAttribute(ps,j).applyMatrix4(m.matrixWorld);let f=1;for(const [e,r] of E)f=min(f,S(r*.75,r*1.7,w.distanceTo(e)));L[j]=len*(k==='head'||(k==='body'&&!part.head)?.06+.94*f:1)}
    g.setAttribute('position',m.geometry.attributes.position);g.setAttribute('aL',new T.BufferAttribute(L,1));const im=new T.InstancedMesh(g,furMat,SHELLS),a=new Float32Array(SHELLS);for(let j=0;j<SHELLS;j++){a[j]=(j+1)/SHELLS;im.setMatrixAt(j,new T.Matrix4())}g.setAttribute('aS',new T.InstancedBufferAttribute(a,1));im.receiveShadow=true;im.frustumCulled=false;m.add(im)}
}

export const rot=(p,k,x=0,y=0,z=0)=>{const m=p.part[k];if(m)m.rotation.set(x,y,z)};
/** Legs, ears, wings, fins and tail for this moment; returns what the whole body does with them. */
export function limbs(p,{t,f,br,mv,run,play,eat,zz}){let y=0,sq=0,pitch=0,roll=0,yaw=0;
  if(p.gait==='trot'){const a=.65*mv+run*.25;rot(p,'legFL',sin(f)*a);rot(p,'legBR',sin(f)*a);rot(p,'legFR',-sin(f)*a);rot(p,'legBL',-sin(f)*a);y=abs(sin(f))*.07*mv;rot(p,'tail',.12*sin(t*2),.35*sin(t*(play?9:2.6)));rot(p,'earL',0,0,-.06*br);rot(p,'earR',0,0,.06*br);if(zz){y=-.22;for(const k of ['FL','FR'])rot(p,'leg'+k,-1.2);for(const k of ['BL','BR'])rot(p,'leg'+k,1.2);rot(p,'tail',-.5,1)}}
  if(p.gait==='hop'){const h=abs(sin(f*.62));y=h*.42*mv;sq+=(h-.4)*.14*mv;pitch=-cos(f*1.24)*.1*mv;const e=(.5-h)*.5*mv+.05*br;rot(p,'earL',e,0,-e-.05);rot(p,'earR',e,0,e+.05);rot(p,'legBL',h*.9*mv);rot(p,'legBR',h*.9*mv);rot(p,'legFL',eat?-.5+.2*sin(t*13):-.3*h*mv);rot(p,'legFR',eat?-.5+.2*sin(t*13):-.3*h*mv);rot(p,'sprout',.12*sin(t*3+y*5),0,.12*sin(t*2.3));if(zz)sq-=.12}
  if(p.gait==='waddle'){roll+=sin(f)*.12*mv;yaw=sin(f)*.1*mv;y=abs(sin(f))*.05*mv;rot(p,'legBL',sin(f)*.6*mv);rot(p,'legBR',-sin(f)*.6*mv);rot(p,'legFL',-sin(f)*.5*mv-(play?1.6+.4*sin(t*12):0));rot(p,'legFR',sin(f)*.5*mv-(play?1.6-.4*sin(t*12):0));rot(p,'tail',0,.35*sin(t*(play?8:2.4))-sin(f)*.2*mv);rot(p,'earL',.1*br,0,-.08*br);rot(p,'earR',.1*br,0,.08*br);rot(p,'flame',.12*sin(t*2.3),0,.18*sin(t*(play?9:2.9)));if(zz){sq-=.14;pitch=.12}}
  if(p.gait==='fly'){const w=zz?.15*sin(t*1.5)-.9:sin(t*(play||mv>.3?15:9))*.62;rot(p,'wingL',0,-w,0);rot(p,'wingR',0,w,0);rot(p,'wing2L',0,-w*.8,.08*br);rot(p,'wing2R',0,w*.8,-.08*br);y=zz?-.12:.55+.16*sin(t*2)+abs(w)*.05;rot(p,'earL',.12*sin(t*3),0,-.08*br);rot(p,'earR',.12*sin(t*3),0,.08*br);pitch=.25*mv}
  if(p.gait==='swim'){rot(p,'finL',0,.25*sin(t*3),.45*sin(t*3.2)-.1);rot(p,'finR',0,-.25*sin(t*3),-.45*sin(t*3.2)+.1);rot(p,'tail',.4*sin(t*4+mv*2));}
  return{y,sq,pitch,roll,yaw}}

/* ---------- every pet has its own voice, made here from plain tones ---------- */
export function tone(C,O,t,{type='sine',f=[440],d=.3,v=.3,vib=0,vr=6,am=0,ar=20,bp=null,q=4,a=.02}){const o=C.createOscillator(),g=C.createGain();o.type=type;o.frequency.setValueAtTime(f[0],t);f.forEach((x,i)=>i&&o.frequency.exponentialRampToValueAtTime(x,t+d*i/(f.length-1)));
  g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(v,t+a);g.gain.setValueAtTime(v,t+d*.6);g.gain.exponentialRampToValueAtTime(.0001,t+d);let e=o;
  if(vib){const l=C.createOscillator(),h=C.createGain();l.frequency.value=vr;h.gain.value=vib;l.connect(h);h.connect(o.detune);l.start(t);l.stop(t+d)}
  if(bp){const b=C.createBiquadFilter();b.type='bandpass';b.Q.value=q;b.frequency.setValueAtTime(bp[0],t);bp.forEach((x,i)=>i&&b.frequency.linearRampToValueAtTime(x,t+d*i/(bp.length-1)));e.connect(b);e=b}
  if(am){const m=C.createGain(),l=C.createOscillator(),h=C.createGain();m.gain.value=.55;l.frequency.value=ar;h.gain.value=am;l.connect(h);h.connect(m.gain);l.start(t);l.stop(t+d);e.connect(m);e=m}
  e.connect(g);g.connect(O);o.start(t);o.stop(t+d+.05)}
const VOICE={ // k: pitch and speed for the mood
 frostkit:(C,O,t,k)=>{tone(C,O,t,{type:'sawtooth',f:[560*k,860*k,520*k],d:.42/k,v:.55,bp:[900,2100,1100],q:3,vib:18});if(k>1)tone(C,O,t+.45,{type:'sawtooth',f:[760,1080,820],d:.22,v:.45,bp:[1200,2400,1400],q:3})},
 dewbun:(C,O,t,k)=>{for(let i=0;i<(k>1?4:2);i++)tone(C,O,t+i*.13/k,{f:[(1150+i*130)*k,(1620+i*130)*k,(1300+i*100)*k],d:.1/k,v:.32,a:.008})},
 starwhal:(C,O,t,k)=>{tone(C,O,t,{f:[210*k,470*k,330*k,560*k],d:1.25/k,v:.4,vib:28,vr:5});tone(C,O,t+.1,{f:[420*k,940*k,660*k,1120*k],d:1.1/k,v:.09,vib:28});if(k>1)[1568,2093,2637].forEach((f,i)=>tone(C,O,t+.8+i*.09,{f:[f],d:.35,v:.08}))},
 emberleaf:(C,O,t,k)=>{tone(C,O,t,{type:'sawtooth',f:[150*k,255*k,140*k],d:.5/k,v:.75,am:.45,ar:31,bp:[500,1150,420],q:1.4});tone(C,O,t+.08,{type:'square',f:[300*k,480*k,260*k],d:.3/k,v:.10,bp:[900,1400],q:2})},
 glowmoth:(C,O,t,k)=>{tone(C,O,t,{type:'triangle',f:[820*k,1240*k,980*k],d:.7/k,v:.28,am:.5,ar:19*k});[1318,1760,2217].forEach((f,i)=>tone(C,O,t+.15+i*.12,{f:[f*k],d:.4,v:.09}))},
 lumipuff:(C,O,t,k)=>{[0,4,7,12,7].slice(0,k>1?5:3).forEach((n,i)=>{const f=784*k*2**(n/12);tone(C,O,t+i*.095,{f:[f*.97,f],d:.24,v:.26,a:.006});tone(C,O,t+i*.095,{f:[f*3],d:.1,v:.05,a:.004})})},
 pumpkit:(C,O,t,k)=>{tone(C,O,t,{type:'triangle',f:[300*k,390*k,330*k],d:.26/k,v:.5});tone(C,O,t+.3/k,{type:'triangle',f:[390*k,520*k,360*k],d:.4/k,v:.5,vib:22});tone(C,O,t+.72/k,{type:'sawtooth',f:[88],d:.5,v:.4,am:.5,ar:25,bp:[320],q:1})},
 prismane:(C,O,t,k)=>{[0,2,4,7,9,12].forEach((n,i)=>tone(C,O,t+i*.07,{type:'triangle',f:[587*2**(n/12)],d:.55,v:.16,a:.005}));tone(C,O,t+.42,{type:'triangle',f:[640*k,900*k,720*k],d:.42,v:.3,vib:40,vr:9})}};
export const petVoice=n=>VOICE[n]||VOICE.lumipuff;
