// @ts-nocheck -- a hand-drawn three.js scene kept as plain code; every number about her pets comes from the server.
/**
 * Her pet farm and pet shop in 3D (owner, 2026-12-27). It draws what /api/pet-farm answers and asks it for every change:
 * nothing about her pets, coins or books is decided or kept here. The way out belongs to the app around it
 * (PetFarmOverlay), so it works even when this page does not load. Built by web/vite.pet-farm.config.ts.
 */
import * as T from 'three';
import {getGameSfxSensory,getSharedAudioContext,setGameSfxSensory,sfxOutput} from '../utils/gameSfx';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {MeshSurfaceSampler} from 'three/addons/math/MeshSurfaceSampler.js';

const $=s=>document.querySelector(s), {sin,cos,PI,hypot,atan2,exp,min,max,abs,random}=Math;
const V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z), rnd=(a,b)=>a+random()*(b-a), pick=a=>a[random()*a.length|0];
const S=(a,b,x)=>{const t=min(1,max(0,(x-a)/(b-a)));return t*t*(3-2*t)}, lerp=(a,b,t)=>a+(b-a)*t;
const calm=matchMedia('(prefers-reduced-motion:reduce)').matches, small=min(innerWidth,innerHeight)<600;

/* ---------- the island's shape: the same formula the Blender script uses ---------- */
const edge=t=>16+.9*sin(3*t+1)+.6*sin(5*t+2.2)+.25*sin(11*t);
const FLAT=[[-7,7.5,3,.25],[2,-9,3.3,.12],[-1.8,5,2.2,.2]];
const SX=90;
function H(x,z){if(x>45)return 0;const y=-z,R=edge(atan2(y,x));let h=.22*sin(x*.4+1)*cos(y*.35)+.12*sin(x*.9-y*.7);
  h+=3.2*exp(-((x-8.5)**2+(y-7)**2)/14)+.9*exp(-((x-1.5)**2+(y-10)**2)/9);
  for(const [a,b,f,v] of FLAT){const k=1-S(f,f+1.8,hypot(x-a,y-b));h=h*(1-k)+v*k}
  let k=1-S(2.6,4.4,hypot(x+7,y+4.5));h=h*(1-k)-1.3*k;
  k=(1-S(.6,1.6,abs(y+4.5+.5*sin(x*.6))))*(1-S(-9,-7,x));h=h*(1-k)-k;
  return h-1.2*S(.93,1,hypot(x,y)/R)**2}
const PATHS=[[[-6,5],[-3.5,1.5],[0,-1],[1.5,-5.5]],[[0,-1],[3.5,1.5],[6.5,4]],[[0,-1],[5,-2.5],[8.5,-3.5]],[[-3.5,1.5],[-9,2]]];
function pathDist(x,z){const y=-z;let d=9;for(const p of PATHS)for(let i=1;i<p.length;i++){const [ax,ay]=p[i-1],[bx,by]=p[i],
  t=min(1,max(0,((x-ax)*(bx-ax)+(y-ay)*(by-ay))/((bx-ax)**2+(by-ay)**2)));d=min(d,hypot(x-ax-t*(bx-ax),y-ay-t*(by-ay)))}return d}
const SOLID=[[-7,-7.7,3.1],[1.5,-10.2,1.7],[8.7,-7.4,1.6],[-1.8,-5,2.8],[1.6,-3.3,1.1],[-12.4,-3.6,1],[-11.2,-4.6,.8],
  [-11.5,-7.2,.7],[-4.3,-11.3,.7],[-12.3,1,.7],[-3.2,9.6,.7],[12.2,1.2,.7],[12,5.6,.7],[9.6,7.8,.7],[7.2,8.3,.6],[-7.6,10.2,.7],[10.5,-6.4,.7]];
const POND=[-7,4.5,4.3];

/* ---------- stage ---------- */
const R=new T.WebGLRenderer({canvas:$('#view'),antialias:true,powerPreference:'high-performance'});
R.toneMapping=T.NeutralToneMapping;R.shadowMap.enabled=true;R.shadowMap.type=T.PCFShadowMap;
const scene=new T.Scene(), cam=new T.PerspectiveCamera(42,1,.1,400);
const ctl=new OrbitControls(cam,R.domElement);
Object.assign(ctl,{enableDamping:true,dampingFactor:.07,enablePan:false,minDistance:4.5,maxDistance:58,maxPolarAngle:1.5,autoRotate:!calm,autoRotateSpeed:.55});
const U={time:{value:0},night:{value:0},rim:{value:new T.Color()},pets:{value:[...Array(8)].map(()=>V(0,-99,0))},glow:{value:.35}};
const sun=new T.DirectionalLight('#fff0cf',3), hemi=new T.HemisphereLight('#cfeaff','#c79b7a',1.6);
sun.castShadow=true;sun.shadow.mapSize.set(small?1536:2048,small?1536:2048);sun.shadow.bias=-.0006;sun.shadow.normalBias=.05;sun.shadow.radius=3;
Object.assign(sun.shadow.camera,{left:-18,right:18,top:18,bottom:-18,near:5,far:80});scene.add(sun,sun.target,hemi);
const skyMat=new T.ShaderMaterial({side:T.BackSide,depthWrite:false,uniforms:{time:U.time,night:U.night},
 vertexShader:`varying vec3 d;void main(){d=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
 fragmentShader:`varying vec3 d;uniform float time,night;
 float h(vec3 p){return fract(sin(dot(p,vec3(12.9,78.2,37.7)))*43758.5);}
 void main(){vec3 n=normalize(d);float y=n.y;
 vec3 day=mix(vec3(.42,.74,.97),mix(vec3(.90,.97,1.),mix(vec3(.60,.86,.99),vec3(.16,.50,.90),smoothstep(.1,.9,y)),smoothstep(0.,.2,y)),smoothstep(-.75,.02,y));
 vec3 dusk=mix(vec3(.98,.50,.55),mix(vec3(.62,.32,.72),vec3(.13,.10,.36),smoothstep(.1,.7,y)),smoothstep(-.25,.25,y));
 vec3 nt=mix(vec3(.34,.24,.62),mix(vec3(.13,.13,.42),vec3(.03,.03,.16),smoothstep(0.,.7,y)),smoothstep(-.35,.2,y));
 vec3 c=night<.5?mix(day,dusk,night*2.):mix(dusk,nt,night*2.-1.);
 vec3 sd=normalize(vec3(-.55,.42,-.72));float s=dot(n,sd);
 c+=mix(vec3(1.,.8,.5),vec3(.6,.6,1.),night)*(pow(max(s,0.),18.)*.28);c=mix(c,mix(vec3(1.,.97,.85),vec3(1.,.98,.9),night),smoothstep(.9965,.9972,s)*.95);
 vec3 g=floor(n*90.);float st=step(.985,h(g))*smoothstep(.45,.1,length(fract(n*90.)-.5));
 c+=st*smoothstep(.45,1.,night)*(.6+.4*sin(time*2.+h(g+3.)*40.))*step(-.25,y);
 gl_FragColor=vec4(pow(c,vec3(2.2)),1.);
 #include <colorspace_fragment>
 }`});
const sky=new T.Mesh(new T.SphereGeometry(180,40,24),skyMat);sky.frustumCulled=false;scene.add(sky);
{const s=new T.Scene();s.add(new T.Mesh(new T.SphereGeometry(50,24,16),skyMat));const p=new T.PMREMGenerator(R);scene.environment=p.fromScene(s,.03).texture;scene.environmentIntensity=.35}

/* ---------- materials: Blender names a surface, this decides how it shines ---------- */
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
  cloud:std({roughness:1},{glow:.5})});const M=MK();
const SHELLS=small?10:14;
function newFur(){const furMat=new T.MeshStandardMaterial({vertexColors:true,roughness:1});
furMat.onBeforeCompile=s=>{Object.assign(s.uniforms,{uRim:U.rim,uT:U.time});
  s.vertexShader='attribute float aS,aL;varying float vS;varying vec3 vP;uniform float uT;\n'+s.vertexShader.replace('#include <begin_vertex>',
  `vS=aS;vP=position;vec3 transformed=position+normal*aS*aL+vec3(sin(uT*1.7+position.y*5.)*.012,-.35*aL,0.)*aS*aS;`);
  s.fragmentShader='varying float vS;varying vec3 vP;uniform vec3 uRim;\nvec3 h3(vec3 p){return fract(sin(vec3(dot(p,vec3(127.1,311.7,74.7)),dot(p,vec3(269.5,183.3,246.1)),dot(p,vec3(113.5,271.9,124.6))))*43758.5453);}\n'+
  s.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
   vec3 q=vP*46.;vec3 c0=floor(q);vec3 r3=h3(c0);float d=length(fract(q)-.5-(r3-.5)*.5);
   if(d>.66*(1.-vS*vS)*(.55+.6*r3.x))discard;diffuseColor.rgb*=mix(.62,1.14,vS)*(.9+.2*r3.y);`)
  .replace('#include <opaque_fragment>','outgoingLight+=(uRim+vColor.rgb*.5)*.5*vS*pow(1.-saturate(dot(normalize(vViewPosition),normal)),2.);\n#include <opaque_fragment>')};furMat.customProgramCacheKey=()=>'fur';return furMat}

/* ---------- load ---------- */
async function bytes(u){const r=await fetch(u);if(!r.ok)throw Error(u+' '+r.status);const rd=r.body.getReader(),a=[];let n=0;for(;;){const {done,value}=await rd.read();if(done)break;a.push(value);n+=value.length;$('#bar').style.width=min(96,n/97700)+'%'}
  const o=new Uint8Array(n);let i=0;for(const c of a){o.set(c,i);i+=c.length}return o.buffer}
const glb=(await new GLTFLoader().parseAsync(await bytes('/games/pet-farm/farm.glb'),'')).scene;
const node={};glb.traverse(o=>{node[o.name]=o;if(o.isMesh){const n=o.material.name;o.material=M[n]||M.matte;o.userData.m=n;const lit=n==='cloud';o.castShadow=!lit&&o.name!=='rock'&&o.name!=='terrain';o.receiveShadow=!lit&&n!=='eye'}});
node.shop.material=std({roughness:.85},{glow:1.5});node.shop.castShadow=false;scene.add(glb);
const petRoots=['frostkit','dewbun','starwhal','emberleaf','glowmoth','lumipuff','pumpkit','prismane'];

/* ---------- leaves on the trees, grass and flowers in the wind ---------- */
const dummy=new T.Object3D(), col=new T.Color();
function windy(o){const m=new T.MeshStandardMaterial({roughness:.9,side:T.DoubleSide,...o.mat});
  m.onBeforeCompile=s=>{Object.assign(s.uniforms,{uT:U.time,uPets:U.pets});s.vertexShader='uniform float uT;uniform vec3 uPets[8];\n'+s.vertexShader.replace('#include <begin_vertex>',`vec3 transformed=position;
    vec3 ip=(instanceMatrix*vec4(0.,0.,0.,1.)).xyz;float w=sin(uT*1.9+ip.x*.55+ip.z*.4)+.5*sin(uT*3.7+ip.x*1.7+ip.y*2.);`).replace('#include <project_vertex>',`
    vec4 wp=instanceMatrix*vec4(transformed,1.);${o.grass?`float b=position.y;wp.x+=w*.10*b;wp.z+=w*.05*b;for(int i=0;i<8;i++){vec2 e=wp.xz-uPets[i].xz;float l=length(e);float k=(1.-smoothstep(.35,1.1,l))*step(abs(uPets[i].y-ip.y),1.);wp.xz+=e/max(l,.05)*k*.3*b;wp.y-=k*.3*b;}`:`wp.xyz+=vec3(w*.035,w*.02,w*.03);`}
    vec4 mvPosition=modelViewMatrix*wp;gl_Position=projectionMatrix*mvPosition;`);
    if(o.grass)s.fragmentShader=s.fragmentShader.replace('#include <normal_fragment_begin>','vec3 normal=normalize((viewMatrix*vec4(0.,1.,0.,0.)).xyz);vec3 nonPerturbedNormal=normal;')};
  m.customProgramCacheKey=()=>'w'+!!o.grass;return m}
{ const can=node.canopy, N=small?6500:9000, sm=new MeshSurfaceSampler(can).build();
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute([0,-.5,0,.34,0,.08,0,.5,0,-.34,0,.08],3));g.setIndex([0,1,2,0,2,3]);g.setAttribute('normal',new T.Float32BufferAttribute([0,0,1,0,0,1,0,0,1,0,0,1],3));
  const im=new T.InstancedMesh(g,windy({mat:{}}),N),p=V(),n=V(),e=V();
  for(let i=0;i<N;i++){sm.sample(p,n,col);dummy.position.copy(p).addScaledVector(n,.05);e.copy(n).add(V(rnd(-.7,.7),rnd(-.5,.7),rnd(-.7,.7)));dummy.up.set(rnd(-1,1),1,rnd(-1,1));dummy.lookAt(e.add(dummy.position));dummy.scale.setScalar(rnd(.26,.48));dummy.updateMatrix();im.setMatrixAt(i,dummy.matrix);col.multiplyScalar(rnd(.85,1.35));im.setColorAt(i,col)}
  im.castShadow=true;im.receiveShadow=true;scene.add(im);dummy.up.set(0,1,0) }
function lawn(x,z){const r=hypot(x,z)/edge(atan2(-z,x));if(r>.95||pathDist(x,z)<.68||hypot(x+7,z-4.5)<4.2||(x<-7&&abs(z-4.5)<2)||hypot(x-2,z-9)<3.4||(abs(x+1.8)<2.2&&abs(z+5)<1.9)||hypot(x+7,z+7.7)<2.9||hypot(x-1.5,z+10.2)<1.3)return null;
  const h=H(x,z);return x>3&&z<-1&&h>.85?null:h}
{ const N=small?9000:15000,bl=[],ix=[];for(let k=0;k<4;k++){const a=k*1.7,dx=cos(a)*.05,dz=sin(a)*.05,ox=cos(a*2.3)*.09,oz=sin(a*2.3)*.09,b=bl.length/3,h=.7+.3*sin(k*4);bl.push(ox-dx,0,oz-dz,ox+dx,0,oz+dz,ox*1.6-dx*.6,h*.6,oz*1.6-dz*.6,ox*1.6+dx*.6,h*.6,oz*1.6+dz*.6,ox*2.8,h,oz*2.8);ix.push(b,b+1,b+2,b+1,b+3,b+2,b+2,b+3,b+4)}
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(bl,3));g.setIndex(ix);g.computeVertexNormals();
  const c=[];for(let i=0;i<bl.length;i+=3){const k=lerp(.62,1.25,bl[i+1]);c.push(k,k,k)}g.setAttribute('color',new T.Float32BufferAttribute(c,3));
  const im=new T.InstancedMesh(g,windy({grass:1,mat:{vertexColors:true}}),N);let i=0;
  const A=new T.Color('#6cc04a'),B=new T.Color('#a5e35f'),Au=new T.Color('#e6a548'),Mo=new T.Color('#58b59a');
  while(i<N){const a=rnd(0,2*PI),r=16.5*random()**.5,x=cos(a)*r,z=sin(a)*r,h=lawn(x,z);if(h===null)continue;
    dummy.position.set(x,h-.03,z);dummy.rotation.set(0,rnd(0,6),0);const s=rnd(.2,.42);dummy.scale.set(1,s,1);dummy.updateMatrix();im.setMatrixAt(i,dummy.matrix);
    col.copy(A).lerp(B,random()).lerp(Au,(1-S(3,5.5,hypot(x-9.5,z-4)))*.9).lerp(Mo,1-S(2.4,4.6,hypot(x+11.5,z+2.5)));im.setColorAt(i++,col)}
  im.receiveShadow=true;scene.add(im);
  const F=420,fv=[],fi=[],fc=[];for(let k=0;k<6;k++){const a=k*PI/3,b=fv.length/3;fv.push(0,1,0,cos(a-.4)*.3,1.06,sin(a-.4)*.3,cos(a)*.42,1.1,sin(a)*.42,cos(a+.4)*.3,1.06,sin(a+.4)*.3);fi.push(b,b+1,b+2,b,b+2,b+3);fc.push(1,.8,.3,1,1,1,1,1,1,1,1,1)}
  const fg=new T.BufferGeometry();fg.setAttribute('position',new T.Float32BufferAttribute(fv,3));fg.setAttribute('color',new T.Float32BufferAttribute(fc,3));fg.setIndex(fi);fg.computeVertexNormals();
  const fm=new T.InstancedMesh(fg,windy({grass:1,mat:{vertexColors:true}}),F);i=0;const pal=['#ff7fb0','#fff','#ffd84f','#b592ff','#ff9a5c'];
  while(i<F){const ca=rnd(0,2*PI),cr=15*random()**.5,cx=cos(ca)*cr,cz=sin(ca)*cr,pc=pick(pal);for(let k=0;k<7&&i<F;k++){const x=cx+rnd(-.8,.8),z=cz+rnd(-.8,.8),h=lawn(x,z);if(h===null)continue;dummy.position.set(x,h,z);dummy.rotation.set(0,rnd(0,6),0);dummy.scale.setScalar(rnd(.3,.46));dummy.updateMatrix();fm.setMatrixAt(i,dummy.matrix);fm.setColorAt(i++,col.set(pc))}}
  scene.add(fm) }

/* ---------- water ---------- */
const WY=-.35, noiseG=`float hh(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5);}float ns(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hh(i),hh(i+vec2(1,0)),f.x),mix(hh(i+vec2(0,1)),hh(i+vec2(1,1)),f.x),f.y);}`;
{ const g=new T.PlaneGeometry(16,10,128,80).rotateX(-PI/2).translate(-10.2,WY,4.5),p=g.attributes.position,d=[];
  for(let i=0;i<p.count;i++){const x=p.getX(i),z=p.getZ(i),in_=hypot(x+7,z-4.5)<4.9||(x<-8&&abs(z-4.5)<2.4),r=hypot(x,z)/edge(atan2(-z,x));d.push(in_&&r<1.0?WY-H(x,z):-1)}
  g.setAttribute('dep',new T.Float32BufferAttribute(d,1));
  const m=new T.ShaderMaterial({transparent:true,uniforms:{time:U.time,night:U.night},vertexShader:`attribute float dep;varying float D;varying vec3 W;void main(){D=dep;W=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader:`varying float D;varying vec3 W;uniform float time,night;${noiseG}
  void main(){if(D<0.)discard;vec2 u=W.xz;float n=ns(u*1.6+vec2(time*.35,time*.12))+ns(u*3.1-vec2(time*.2,time*.3))*.5;
  vec3 c=mix(vec3(.36,.88,.86),vec3(.07,.45,.76),smoothstep(.1,.95,D));c=mix(c,c*vec3(.45,.4,.95),night*.75);
  float ca=smoothstep(.06,.0,abs(n-.78));c+=ca*.22;float f=smoothstep(.16+.06*sin(time*1.6+u.x*2.+u.y*2.),.0,D-.05*n);c=mix(c,vec3(1.),f*.85);
  vec3 v=normalize(cameraPosition-W);float fr=pow(1.-max(v.y,0.),3.);c=mix(c,mix(vec3(.8,.93,1.),vec3(.45,.35,.75),night),fr*.45);c+=step(1.33,n)*.45;
  gl_FragColor=vec4(c*c,.88);
  #include <colorspace_fragment>
  }`});const w=new T.Mesh(g,m);w.renderOrder=1;scene.add(w);
  const th=atan2(-4.5,-15.4),ex=edge(th)*cos(th),fg=new T.PlaneGeometry(1,1,16,30),q=fg.attributes.position;
  for(let i=0;i<q.count;i++){const s=q.getX(i)*2,t=.5-q.getY(i),z=4.5+s*(1.15+t*.35),R0=ex+.35+abs(s)*.1;q.setXYZ(i,R0-.95*min(1,t*7)-t*.7,WY-10*Math.pow(t,1.7),z)}
  const fm=new T.ShaderMaterial({transparent:true,side:T.DoubleSide,depthWrite:false,uniforms:{time:U.time,night:U.night},vertexShader:`varying vec2 u;void main(){u=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader:`varying vec2 u;uniform float time,night;${noiseG}void main(){float n=ns(vec2(u.x*14.,u.y*5.+time*2.6))*.6+ns(vec2(u.x*30.,u.y*8.+time*3.6))*.4;vec3 c=mix(vec3(.3,.72,.92),vec3(1.),smoothstep(.42,.72,n));c=mix(c,c*vec3(.55,.5,1.),night*.7);
  float a=smoothstep(0.,.55,u.y)*smoothstep(0.,.12,u.x)*smoothstep(1.,.88,u.x);gl_FragColor=vec4(c*c,a*.92);
  #include <colorspace_fragment>
  }`});const fa=new T.Mesh(fg,fm);fa.renderOrder=2;fa.frustumCulled=false;scene.add(fa) }

/* ---------- drifting clouds, lamp pools, fireflies ---------- */
const clouds=[];for(let i=0;i<13;i++){const c=node['cloud'+i%3].clone();const a=i*2.4,r=rnd(24,48);c.position.set(cos(a)*r,rnd(-13,-4)+(i%4===0?18:0),sin(a)*r);c.scale.setScalar(rnd(1.6,3.4));c.userData={a,r,s:rnd(.006,.014)};scene.add(c);clouds.push(c)}
for(let k=0;k<3;k++)node['cloud'+k].visible=false;
function disc(stops){const c=document.createElement('canvas');c.width=c.height=64;const g=c.getContext('2d'),q=g.createRadialGradient(32,32,0,32,32,32);stops.forEach(([o,s])=>q.addColorStop(o,s));g.fillStyle=q;g.fillRect(0,0,64,64);return new T.CanvasTexture(c)}
const soft=disc([[0,'#fff'],[.4,'#fff6'],[1,'#fff0']]);
const poolMat=new T.SpriteMaterial({map:soft,color:'#ffb347',blending:T.AdditiveBlending,depthWrite:false,transparent:true});
for(const [x,y] of [[-4.9,3.8],[-1.6,.6],[1.9,.4],[-.4,-4.2],[4.3,-1],[5.2,3.9],[-8.4,3.1],[-4.6,-1.2]]){const s=new T.Sprite(poolMat);s.position.set(x+.36,H(x,-y)+1.3,-y);s.scale.setScalar(2.6);scene.add(s)}
const FN=90,fp=[...Array(FN)].map(()=>[rnd(-13,13),rnd(.4,2.6),rnd(-12,12),rnd(0,9)]),fgeo=new T.BufferGeometry();fgeo.setAttribute('position',new T.BufferAttribute(new Float32Array(FN*3),3));
const fmat=new T.PointsMaterial({map:soft,color:'#e8ff8a',size:.34,transparent:true,depthWrite:false,blending:T.AdditiveBlending});const flies=new T.Points(fgeo,fmat);flies.frustumCulled=false;scene.add(flies);

/* ---------- particles ---------- */
function shape(pts){const s=new T.Shape();pts.forEach(([x,y],i)=>i?s.lineTo(x,y):s.moveTo(x,y));return new T.ShapeGeometry(s)}
const starPts=[...Array(10)].map((_,i)=>{const a=PI/2+i*PI/5,r=i%2?.45:1;return[cos(a)*r,sin(a)*r]});
const heartPts=[...Array(28)].map((_,i)=>{const t=i/28*2*PI;return[sin(t)**3,(13*cos(t)-5*cos(2*t)-2*cos(3*t)-cos(4*t))/16]});
const GEO={star:shape(starPts),heart:shape(heartPts),leaf:shape([[0,-1],[.45,-.2],[.4,.3],[0,1],[-.4,.3],[-.45,-.2]]),shard:shape([[0,1],[.35,.2],[.2,-1],[-.2,-1],[-.35,.2]]),drop:new T.CircleGeometry(.6,14),ring:new T.RingGeometry(.65,1,24)};
const pools={};for(const k in GEO){const n=140,im=new T.InstancedMesh(GEO[k],new T.MeshBasicMaterial({side:T.DoubleSide,transparent:true,depthWrite:false,toneMapped:false}),n);im.frustumCulled=false;im.renderOrder=5;for(let i=0;i<n;i++){im.setColorAt(i,col.set('#fff'));im.setMatrixAt(i,new T.Matrix4().makeScale(0,0,0))}scene.add(im);pools[k]={im,i:0,p:Array(n).fill(null)}}
function spit(k,o){const P=pools[k],i=P.i++%P.p.length;P.p[i]={v:V(),g:0,s:.12,life:1,t:0,rot:rnd(0,6),spin:rnd(-4,4),...o};P.im.setColorAt(i,col.set(o.c||'#fff'));P.im.instanceColor.needsUpdate=true}
function burst(k,pos,n,cs,{sp=2.4,g=-4,s=.14,life=1,up=1.5}={}){for(let i=0;i<n;i++){const a=rnd(0,2*PI),e=rnd(-.4,1);spit(k,{pos:pos.clone(),v:V(cos(a)*sp*random(),up*random()+e*sp*.5,sin(a)*sp*random()),g,s:s*rnd(.6,1.3),life:life*rnd(.6,1.1),c:pick(cs)})}}
function stepParticles(dt){for(const k in pools){const P=pools[k];let ch=0;P.p.forEach((q,i)=>{if(!q)return;ch=1;q.t+=dt;if(q.t>q.life){P.p[i]=null;dummy.scale.setScalar(0);dummy.updateMatrix();P.im.setMatrixAt(i,dummy.matrix);return}
  if(q.t<0){return}
  if(q.path)q.path(min(1,q.t/q.life),q.pos);else{q.v.y+=q.g*dt;q.pos.addScaledVector(q.v,dt)}
  dummy.position.copy(q.pos);dummy.quaternion.copy(cam.quaternion);dummy.rotateZ(k==='heart'?sin(q.t*5)*.2:q.rot+q.spin*q.t);const u=q.t/q.life;dummy.scale.setScalar(q.s*min(1,u*8)*(1-S(.65,1,u))*(q.grow?1+u*q.grow:1));dummy.updateMatrix();P.im.setMatrixAt(i,dummy.matrix)});if(ch)P.im.instanceMatrix.needsUpdate=true}dummy.rotation.set(0,0,0)}
const later=[];const after=(t,f)=>later.push({t,f});

/* ---------- her saved farm: the server answers, this page draws ---------- */
const CHILD=encodeURIComponent(new URLSearchParams(location.search).get('childId')||'');
let view=null;
async function ask(route,body={}){const q=await fetch(`/api/pet-farm/${CHILD}${route}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});if(q.status===423&&route==='/open')parent.postMessage({type:'pet_farm_closed'},location.origin);if(!q.ok)throw Error(`pet farm ${route} ${q.status}`);return q.json()}
/** One change on the server. The new numbers are shown when `later` runs, or at once. A failure changes nothing here. */
async function act(action,body={},hold=false){try{const a=await ask('/act',{action,...body});if(!hold||!a.ok)apply(a.view);return a}catch(e){console.error(' 🎮 [pet-farm] [act] [failed]',action,e);return{ok:false,reason:'failed'}}}

/* ---------- pets ---------- */
const INFO={
 frostkit:{home:[6.2,-3.6,2.6],gait:'trot',c:'#6fb7ec',shape:'shard',cs:['#e6fbff','#8fdcff','#fff'],fur:.085,eat:'#8fdcff'},
 dewbun:{home:[1.2,2.0,3.2],gait:'hop',c:'#8fe0b4',shape:'leaf',cs:['#ff9cc6','#fff0c0','#ffd0e0'],fur:.095},
 starwhal:{home:[-7,4.5,2.3],gait:'swim',c:'#6a66e0',shape:'star',cs:['#ffe98a','#ff9df0','#9fe6ff'],fur:0},
 emberleaf:{home:[8.6,3.0,2.6],gait:'waddle',c:'#9ccf62',shape:'leaf',cs:['#ff6a2a','#ffd24a','#ff3f2e'],fur:0},
 glowmoth:{home:[-9.4,-1.6,2.6],gait:'fly',c:'#a78bea',shape:'ring',cs:['#fff2b0','#d9a8ff','#8fd8ff'],fur:.09},
 lumipuff:{home:[-2.2,1.2,2.8],gait:'hop',c:'#d99bf0',shape:'star',cs:['#ffe08a','#f7b0ff','#fff'],fur:.1,steps:4,luck:1},
 pumpkit:{home:[3.8,-3.2,2.6],gait:'waddle',c:'#ffa04a',shape:'leaf',cs:['#ffb52e','#8a63f0','#ff7a2a'],fur:.07,steps:6,luck:1},
 prismane:{home:[1.5,3.6,3.2],gait:'trot',c:'#d9b8ff',shape:'star',cs:['#ff9cd6','#9fe6ff','#ffe58a','#b79bff'],fur:.05,steps:10,luck:1}};
/* fading ("kieru"): a forgotten pet goes pale and see-through */
function ghost(m,p){const old=m.onBeforeCompile,key=m.customProgramCacheKey?.()||'';m.onBeforeCompile=q=>{old(q);q.uniforms.uFade=p.fadeU;q.fragmentShader='uniform float uFade;\n'+q.fragmentShader.replace('#include <dithering_fragment>',`#include <dithering_fragment>
  if(uFade>.001){ivec2 b=ivec2(gl_FragCoord.xy)&3;float d=float(((b.x^b.y)&1)*8+(b.y&1)*4+(((b.x^b.y)>>1)&1)*2+((b.y>>1)&1))/16.;if(d<uFade*.78)discard;gl_FragColor.rgb=mix(gl_FragColor.rgb,vec3(dot(gl_FragColor.rgb,vec3(.3,.6,.1)))*.45+vec3(.5,.56,.62),uFade*.85);}`)};m.customProgramCacheKey=()=>key+'g';return m}
const pets=petRoots.map((n,i)=>{const o=node['pet_'+n],p={n,i,o,...INFO[n],part:{},stack:0,grow:{s2:0,s3:0},love:.4,state:'idle',t:rnd(0,2),x:0,z:0,y:0,ry:rnd(-1,1),sp:0,ph:rnd(0,9),jump:0,blink:rnd(1,4),sq:0,hurt:0,dizzy:0,size:1,lean:0,owned:false,done:0,name:'',along:false,canCome:false,round:0,thin:0,sugar:0,zoom:0,shape0:0,fadeU:{value:0},lift:0};
  const mats=MK();for(const k in mats)ghost(mats[k],p);const furMat=ghost(newFur(),p);
  [p.x,p.z]=p.home;const eyes=[];
  o.traverse(m=>{if(!m.name.startsWith(n+'_'))return;const k=m.name.slice(n.length+1);p.part[k]=m;if(m.isMesh)m.material=mats[m.userData.m]||mats.matte;m.userData.r=m.rotation.clone();if(/^eye/.test(k)||k==='mouth')eyes.push([m,k]);if(/^s[23]_/.test(k)){m.scale.setScalar(.001);m.visible=false}});
  o.updateMatrixWorld(true);
  const E=eyes.map(([m,k])=>[m.getWorldPosition(V()),k==='mouth'?.16:.2]);
  if(p.fur)for(const k in p.part){const m=p.part[k];if(m.userData.m!=='fur')continue;const g=m.geometry.clone(),ps=g.attributes.position,L=new Float32Array(ps.count),w=V(),len=p.fur*(k==='ruff'||k==='tail'?1.5:/ear/.test(k)?.55:/leg/.test(k)?.6:1);
    for(let j=0;j<ps.count;j++){w.fromBufferAttribute(ps,j).applyMatrix4(m.matrixWorld);let f=1;for(const [e,r] of E)f=min(f,S(r*.75,r*1.7,w.distanceTo(e)));L[j]=len*(k==='head'||(k==='body'&&!p.part.head)?.06+.94*f:1)}
    g.setAttribute('position',m.geometry.attributes.position);g.setAttribute('aL',new T.BufferAttribute(L,1));const im=new T.InstancedMesh(g,furMat,SHELLS),a=new Float32Array(SHELLS);for(let j=0;j<SHELLS;j++){a[j]=(j+1)/SHELLS;im.setMatrixAt(j,new T.Matrix4())}g.setAttribute('aS',new T.InstancedBufferAttribute(a,1));im.receiveShadow=true;im.frustumCulled=false;m.add(im)}
  p.orbs=[0,1,2].map(j=>{const s=new T.Mesh(new T.OctahedronGeometry(.13),new T.MeshBasicMaterial({color:p.cs[j%3],toneMapped:false}));s.visible=false;scene.add(s);return s});
  p.halo=new T.Mesh(new T.RingGeometry(.86,1,48).rotateX(-PI/2),new T.MeshBasicMaterial({color:p.cs[0],transparent:true,opacity:0,depthWrite:false,blending:T.AdditiveBlending,side:T.DoubleSide,toneMapped:false}));scene.add(p.halo);
  p.food=1;p.care=1;p.droop=0;
  p.bub=new T.Sprite(new T.SpriteMaterial({transparent:true,depthWrite:false,toneMapped:false}));p.bub.center.set(.5,0);p.bub.scale.setScalar(.001);p.bub.renderOrder=6;scene.add(p.bub);return p});
/* what a pet needs, shown by its body and a picture bubble; it only fades while she is here, never while she is away */
function apply(v){view=v;dream=pets.find(p=>p.n===v.dreamId)||null;
  for(const p of pets){const m=v.pets.find(q=>q.id===p.n),w=v.shop.find(q=>q.id===p.n);if(m){if(!p.won)p.owned=true;Object.assign(p,{food:m.food,round:m.round,thin:m.thin,stack:m.stars,name:m.name,along:m.along,canCome:m.canCome});if(!p.leaving&&!p.back)p.gone=m.gone}if(w){p.owned=false;p.done=w.books;p.steps=w.needs}}
  drawActs();drawDock();drawRoad();if(tray)drawTray()}
const need=p=>p.food<.3?'berry':p.care<.3?'heart':null;
const BUB={};function bubbles(){for(const k of ['berry','heart']){const im=new Image();im.onload=()=>{const c=document.createElement('canvas');c.width=c.height=192;c.getContext('2d').drawImage(im,0,0,192,192);const t=BUB[k]=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace};
  im.src='data:image/svg+xml,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="192" height="192" viewBox="0 0 96 96"><g fill="#fff" stroke="#2b1f4d" stroke-width="3"><circle cx="40" cy="90" r="4"/><circle cx="45" cy="79" r="6"/><path d="M48 4c24 0 40 13 40 33S72 71 48 71 8 57 8 37 24 4 48 4z"/></g><g transform="translate(23 12) scale(1.05)">${I[k]}</g></svg>`)}}
function needs(p,dt,t){if(p.zoom>0){p.zoom-=dt;if(random()<dt*8)spit('star',{pos:top_(p),v:V(rnd(-1,1),1,rnd(-1,1)),s:.08,c:pick(['#ff9cc6','#fff']),life:.6});if(p.zoom<=0){p.crash=1;p.t=0}}const k=shop||p.state==='sleep'||p.state==='eat'||(berry&&berry.p===p)?null:need(p);p.droop=lerp(p.droop,need(p)&&!p.arena&&p.state!=='play'?1:0,min(1,dt*3));
  if(k&&BUB[k]&&p.bub.material.map!==BUB[k]){p.bub.material.map=BUB[k];p.bub.material.needsUpdate=true}const s=k&&BUB[k]?(1.15+.07*sin(t*4)):.001;p.bub.scale.setScalar(lerp(p.bub.scale.x,s,min(1,dt*9)));p.bub.visible=p.bub.scale.x>.02;p.bub.position.copy(top_(p)).y+=.45*p.size+.2;
  const q=k+'|'+Math.round(p.food*30);if(p.btn&&q!==p.dq){p.dq=q;p.btn.style.setProperty('--f',Math.round(p.food*100)+'%');p.btn.classList.toggle('want',!!k);p.btn.dataset.n=k||'';}
  if(p===sel){const b=$('#act-bag');if(b)b.classList.toggle('call',k==='berry')}}
function plump(p,f){const m=p.part.body;if(p.n==='starwhal'){m.scale.set(1+.26*f,1+.12*f,1+.05*f);return}
  const a=m.geometry.attributes.position;if(!p.orig){p.orig=a.array.slice();m.geometry.computeBoundingBox();p.bb=m.geometry.boundingBox.clone();p.legs=['legFL','legFR','legBL','legBR','wingL','wingR'].filter(k=>p.part[k]).map(k=>[p.part[k],p.part[k].position.x])}
  const o=p.orig,b=p.bb,cy=lerp(b.min.y,b.max.y,p.gait==='trot'?.45:.4),h=(b.max.y-b.min.y)*.5,cz=(b.min.z+b.max.z)/2,k=f>0?(p.gait==='trot'?1.25:.85):.34;if(p.part.head)p.part.head.scale.set(1+.13*max(0,f),1+.03*max(0,f),1+.08*max(0,f));
  for(let i=0;i<o.length;i+=3){const e=exp(-(((o[i+1]-cy)/h)**2)*1.1)*f*k;a.array[i]=o[i]*(1+e);a.array[i+1]=o[i+1]+(p.gait==='trot'?max(0,f)*.12*(o[i+1]-cy)/h:-max(0,f)*.05)*e;a.array[i+2]=cz+(o[i+2]-cz)*(1+e*(p.gait==='trot'?.25:.75))}
  a.needsUpdate=true;m.geometry.computeVertexNormals();for(const c of m.children)if(c.isInstancedMesh)c.geometry.setAttribute('normal',m.geometry.attributes.normal);for(const [l,x] of p.legs)l.position.x=x*(1+f*(f>0?.4:.2))}
const top_=p=>V(p.x,p.y+(p.n==='starwhal'?1.3:1.5)*p.size,p.z);
function free(p,x,z){if(p.gait==='swim')return hypot(x+7,z-4.5)<2.3;if(hypot(x,z)/edge(atan2(-z,x))>.84||hypot(x-POND[0],z-POND[1])<POND[2]||(x<-7&&abs(z-4.5)<2.2))return false;return SOLID.every(([a,b,r])=>hypot(x-a,z-b)>r+.6)}
function goal(p){for(let k=0;k<30;k++){const a=rnd(0,2*PI),r=p.home[2]*random()**.5,x=p.home[0]+cos(a)*r,z=p.home[1]+sin(a)*r;if(free(p,x,z))return[x,z]}return[p.home[0],p.home[1]]}
let sel=pets[1],follow=false,berry=null,shop=null;
const mine=()=>pets.filter(p=>p.owned&&!p.gone),pageOf=i=>Math.floor(i/3),shown=p=>p.owned?!p.gone:!!shop&&shop.list.includes(p)&&pageOf(shop.list.indexOf(p))===pageOf(shop.k);
function think(p,dt){p.t-=dt;
  if(p.state==='walk'||p.state==='come'){const dx=p.goal[0]-p.x,dz=p.goal[1]-p.z,d=hypot(dx,dz),want=atan2(dx,dz);let da=((want-p.ry+PI)%(2*PI)+2*PI)%(2*PI)-PI;p.ry+=da*min(1,dt*5);p.lean=lerp(p.lean,da*.25,dt*5);
    const v=(p.zoom>0?3.4:p.state==='come'?2.6-p.round*1.2:p.droop>.5||p.round>.5?.7:1.25)*max(.15,cos(da));p.sp=lerp(p.sp,v,dt*6);p.x+=sin(p.ry)*p.sp*dt;p.z+=cos(p.ry)*p.sp*dt;
    if(p.gait!=='swim'){for(const [a,b,r] of [...SOLID,POND]){const q=hypot(p.x-a,p.z-b),k=r+.35;if(q<k){p.x=a+(p.x-a)/q*k;p.z=b+(p.z-b)/q*k}}for(const q of pets)if(q!==p&&shown(q)&&q.gait!=='swim'){const e=hypot(p.x-q.x,p.z-q.z);if(e<1.2&&e>.01){p.x+=(p.x-q.x)/e*(1.2-e)*.5;p.z+=(p.z-q.z)/e*(1.2-e)*.5}}}
    if(d<(p.state==='come'?.75:.3)||p.t<0){if(p.state==='come'&&berry&&berry.p===p&&d<1.4){p.state='eat';p.t=2.2}else{p.state='idle';p.t=rnd(1,3)}}return}
  p.sp=lerp(p.sp,0,dt*8);p.lean=lerp(p.lean,0,dt*5);
  if(p.t>0)return;
  if(p.crash){p.crash=0;p.state='sleep';p.t=5;return}if(p.zoom>0){p.state='walk';p.goal=goal(p);p.t=2.5;return}
  if(p.state==='eat'&&berry&&berry.p===p){const b0=berry.kind;scene.remove(berry.m);berry=null;p.love=min(1,p.love+.2);eaten(p,b0);p.jump=1;burst('heart',top_(p),9,['#ff5f93','#ff9cc0'],{g:.6,sp:1.2,up:1.6,s:.17,life:1.5});p.state='play';p.t=1.6;return}
  if(need(p)==='berry'&&p.gait!=='swim'){const w=[.2,-1.9];if(hypot(p.x-w[0],p.z-w[1])>1.3){p.state='walk';p.goal=[w[0]+rnd(-.4,.4),w[1]+rnd(-.3,.3)];p.t=14}else{p.ry=atan2(cam.position.x-p.x,cam.position.z-p.z);p.state='idle';p.t=3}return}
  const r=random();
  if(p.gait==='swim'&&r<.4){p.state='leap';p.t=1.5;p.leap=0;return}
  if(U.night.value>.6&&p.n!=='glowmoth'?r<.7:r<.12){p.state='sleep';p.t=rnd(5,9);return}
  if(p.n==='glowmoth'&&U.night.value<.3&&r<.4){p.state='sleep';p.t=rnd(4,7);return}
  if(r<.3){p.state='play';p.t=2;return}
  if(r<.45&&p.gait!=='swim'){p.state='graze';p.t=2.6;return}
  p.state='walk';p.goal=goal(p);p.t=7}
const rot=(p,k,x=0,y=0,z=0)=>{const m=p.part[k];if(m)m.rotation.set(x,y,z)};
function pose(p,dt,t){const P=p.part,b=P.body,mv=min(1,p.sp/1.2),run=p.sp/2.4;p.ph+=dt*(5+p.sp*4.2);const f=p.ph,br=sin(t*2.2+p.i);
  if(p.jump>0){p.jump=max(0,p.jump-dt*1.7)}const J=sin((1-p.jump)*PI)*(p.jump>0?1:0);
  let y=0,sq=br*.012,pitch=0,roll=0,yaw=0;const zz=p.state==='sleep',play=p.state==='play',eat=p.state==='eat'||p.state==='graze',atk=p.atk||0;
  if(p.atk)p.atk=max(0,p.atk-dt*1.8);
  if(p.hurt>0){p.hurt=max(0,p.hurt-dt*1.5);roll+=sin(p.hurt*26)*.22*p.hurt;pitch-=p.hurt*.35}
  const dr=p.droop,rum=dr*max(0,sin(t*1.6+p.i))**8*sin(t*34)*.03;sq+=rum-.03*dr;
  const hx=.26*dr+(eat?.45+.12*sin(t*13):0)+(zz?.35:0)+br*.02, hy=p.look||0;
  const base=p.gait==='swim'&&!p.arena?0:H(p.x,p.z);
  if(p.gait==='trot'){const a=.65*mv+run*.25;rot(p,'legFL',sin(f)*a);rot(p,'legBR',sin(f)*a);rot(p,'legFR',-sin(f)*a);rot(p,'legBL',-sin(f)*a);y=abs(sin(f))*.07*mv;rot(p,'tail',.12*sin(t*2),.35*sin(t*(play?9:2.6)));rot(p,'earL',0,0,-.06*br);rot(p,'earR',0,0,.06*br);if(zz){y=-.22;for(const k of ['FL','FR'])rot(p,'leg'+k,-1.2);for(const k of ['BL','BR'])rot(p,'leg'+k,1.2);rot(p,'tail',-.5,1)}}
  if(p.gait==='hop'){const h=abs(sin(f*.62));y=h*.42*mv;sq+=(h-.4)*.14*mv;pitch=-cos(f*1.24)*.1*mv;const e=(.5-h)*.5*mv+.05*br;rot(p,'earL',e,0,-e-.05);rot(p,'earR',e,0,e+.05);rot(p,'legBL',h*.9*mv);rot(p,'legBR',h*.9*mv);rot(p,'legFL',eat?-.5+.2*sin(t*13):-.3*h*mv);rot(p,'legFR',eat?-.5+.2*sin(t*13):-.3*h*mv);rot(p,'sprout',.12*sin(t*3+y*5),0,.12*sin(t*2.3));if(zz)sq-=.12}
  if(p.gait==='waddle'){roll+=sin(f)*.12*mv;yaw=sin(f)*.1*mv;y=abs(sin(f))*.05*mv;rot(p,'legBL',sin(f)*.6*mv);rot(p,'legBR',-sin(f)*.6*mv);rot(p,'legFL',-sin(f)*.5*mv-(play?1.6+.4*sin(t*12):0));rot(p,'legFR',sin(f)*.5*mv-(play?1.6-.4*sin(t*12):0));rot(p,'tail',0,.35*sin(t*(play?8:2.4))-sin(f)*.2*mv);rot(p,'earL',.1*br,0,-.08*br);rot(p,'earR',.1*br,0,.08*br);rot(p,'flame',.12*sin(t*2.3),0,.18*sin(t*(play?9:2.9)));if(zz){sq-=.14;pitch=.12}}
  if(p.gait==='fly'){const w=zz?.15*sin(t*1.5)-.9:sin(t*(play||mv>.3?15:9))*.62;rot(p,'wingL',0,-w,0);rot(p,'wingR',0,w,0);rot(p,'wing2L',0,-w*.8,.08*br);rot(p,'wing2R',0,w*.8,-.08*br);y=zz?-.12:.55+.16*sin(t*2)+abs(w)*.05;rot(p,'earL',.12*sin(t*3),0,-.08*br);rot(p,'earR',.12*sin(t*3),0,.08*br);pitch=.25*mv}
  if(p.gait==='swim'){rot(p,'finL',0,.25*sin(t*3),.45*sin(t*3.2)-.1);rot(p,'finR',0,-.25*sin(t*3),-.45*sin(t*3.2)+.1);rot(p,'tail',.4*sin(t*4+mv*2));y=p.arena?.25+.12*sin(t*2):-.82+.07*sin(t*1.8)+(zz?-.1:0);
    if(p.state==='leap'){const was=p.leap;p.leap+=dt/1.4;const u=min(1,p.leap);y+=sin(u*PI)*3.3;pitch=-cos(u*PI)*1.05;p.x+=sin(p.ry)*dt*1.3*(hypot(p.x+7+sin(p.ry),p.z-4.5+cos(p.ry))<2.8?1:0);p.z+=cos(p.ry)*dt*1.3*(hypot(p.x+7+sin(p.ry),p.z-4.5+cos(p.ry))<2.8?1:0);if(u>.2&&u<.8&&random()<.4)spit('star',{pos:V(p.x+rnd(-.5,.5),base+y+.6,p.z+rnd(-.5,.5)),v:V(0,-.3,0),g:-1,s:.1,c:pick(p.cs)});for(const e of [.1,.9])if(was<e&&p.leap>=e)burst('drop',V(p.x,WY+.1,p.z),26,['#fff','#c8f3ff','#8fe0f5'],{sp:3,up:4.2,g:-9,s:.11,life:.9})}}
  if(play&&p.gait!=='swim'&&p.gait!=='fly'){y+=abs(sin(t*7))*.32;yaw+=sin(t*3.5)*.5}
  if(play&&p.gait==='fly')yaw+=sin(t*4)*.8;
  y+=J*.8;sq+=J*.1-(p.jump>.85||(p.jump>0&&p.jump<.12)?.12:0);
  if(p.win)y+=abs(sin(t*6+p.i))*.5;
  if(p.dizzy){roll+=sin(t*5)*.18;if(random()<.12){const a=t*4;spit('star',{pos:top_(p).add(V(cos(a)*.5,.35,sin(a)*.5)),s:.09,c:'#ffd84f',life:.6})}}
  const lunge=atk>0?sin((1-atk)*PI):0;pitch+=lunge*(p.gait==='swim'?.3:.18);
  p.size=lerp(p.size,[.82,.9,.98,1.06][p.stack],dt*4);const sf=lerp(p.shape0,p.round-p.thin,min(1,dt*2.5));if(abs(sf-p.shape0)>.002){p.shape0=sf;plump(p,sf)}p.fadeU.value=lerp(p.fadeU.value,p.gone?1:p.thin*.85,min(1,dt*2));if(p.round>.45&&!zz)roll+=sin(f*.8)*.06*mv;
  p.y=base+p.lift+y*p.size;p.o.position.set(p.x+sin(p.ry)*lunge*.7,p.y,p.z+cos(p.ry)*lunge*.7);p.o.rotation.set(pitch,p.ry+yaw+(p.spin||0),roll-p.lean*.6,'YXZ');
  if(p.spin)p.spin=max(0,p.spin-dt*9);
  p.o.scale.set(p.size*(1-sq),p.size*(1+sq),p.size*(1-sq));
  rot(p,'head',hx,hy,eat?0:.05*sin(t*1.3+p.i)+.1*dr*sin(t*.9));
  if(dr>.02)for(const [k,q] of [['earL',1],['earR',-1]]){const m=P[k];if(m){m.rotation.z-=q*dr*(p.gait==='hop'?.45:.75);m.rotation.x+=dr*.25}}
  if(dr>.02&&P.tail&&p.gait!=='swim')P.tail.rotation.x+=dr*.55;if(dr>.02&&P.sprout)P.sprout.rotation.x+=dr*.8;
  p.blink-=dt;if(p.blink<-.13)p.blink=rnd(1.6,5);const closed=zz||p.blink<0||p.hurt>.3||p.dizzy;for(const k of ['eyeL','eyeR'])P[k].scale.y=lerp(P[k].scale.y,closed?.07:1,min(1,dt*28));
  if(zz&&random()<dt*.9)spit('ring',{pos:top_(p).add(V(.3,0,0)),v:V(.15,.45,0),s:.12,c:'#fff',life:2,grow:1});
  if(p.state==='eat'&&random()<dt*14)burst('drop',V(p.x+sin(p.ry)*.7,p.y+.5,p.z+cos(p.ry)*.7),2,berry?FOOD[berry.kind].cs:['#e8437a'],{sp:1,up:1.5,s:.05,life:.5});
  for(const [k,need] of [['s2',1],['s3',2]]){const on=p.stack>=need;p.grow[k]=on?min(1,p.grow[k]+dt*1.3):max(0,p.grow[k]-dt*3);const u=p.grow[k],e=u<=0?.001:u>=1?1:1+2.7*(u-1)**3+1.7*(u-1)**2;for(const q in P)if(q.startsWith(k)){P[q].visible=u>0;P[q].scale.setScalar(max(.001,e*(1-.35*p.droop)));if(k==='s3'&&/L$|R$/.test(q)){const s=/L$/.test(q)?1:-1;P[q].rotation.set(.0,s*(-.3+.32*sin(t*(p.stack>2?5:3))),0)}}}
  p.orbs.forEach((o,j)=>{o.visible=p.stack>j;const a=t*1.8+j*2*PI/3;o.position.set(p.x+cos(a)*1.25*p.size,p.y+.75+.25*sin(t*2+j*2),p.z+sin(a)*1.25*p.size);o.rotation.y=t*3});
  const on=p===sel&&!shop;p.halo.position.set(p.x,(p.gait==='swim'&&!p.arena?WY:base)+.2+p.lift,p.z);p.halo.scale.setScalar((p.stack>2?1.35:1.0)+.05*sin(t*4));p.halo.material.opacity=on?.75:p.stack>2?.5:0;
  if(p.stack>2&&random()<dt*9)spit(p.shape,{pos:V(p.x+rnd(-.8,.8),p.y+rnd(0,.5),p.z+rnd(-.8,.8)),v:V(0,rnd(.6,1.4),0),s:.09,c:pick(p.cs),life:1.1});
  U.pets.value[p.i].set(p.x,base,p.z)}

/* ---------- power-ups ---------- */
const beam=new T.Mesh(new T.CylinderGeometry(1,1.25,9,32,1,true).translate(0,4.5,0),new T.ShaderMaterial({transparent:true,depthWrite:false,side:T.DoubleSide,blending:T.AdditiveBlending,uniforms:{time:U.time,k:{value:0},c:{value:new T.Color()}},vertexShader:'varying vec2 u;void main(){u=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',fragmentShader:'varying vec2 u;uniform float time,k;uniform vec3 c;void main(){float s=.55+.45*sin(u.x*50.+time*3.)*sin(u.x*23.-time*5.);gl_FragColor=vec4(c*(.6+s),pow(1.-u.y,1.6)*k*(.35+.5*s));}'}));beam.visible=false;scene.add(beam);
let beamT=0,shake=0;
/* her care grew its bond past a star: lights, then the new gems or wings */
function power(p){if(p.gone)return;sfx('up');after(.5,()=>voice(p,'atk'));wake(p);if(p.state!=='leap')faceMe(p);beam.visible=true;beamT=1;beam.material.uniforms.c.value.set(p.cs[0]);p.beam=1;p.spin=4*PI;p.jump=1;beam.userData=p;
  burst(p.shape,top_(p),34,p.cs,{sp:4.5,up:4,g:-3,s:.2,life:1.5});burst('star',top_(p),14,['#fff','#ffe98a'],{sp:3.5,up:4,g:-2.5,s:.16,life:1.4});shake=.25;drawDock()}
function wake(p){if(p.state==='sleep'){p.state='idle';p.t=1.5}}
function feed(p,kind='berry'){if(berry||p.gone||!p.owned)return false;wake(p);p.zoom=0;let g=null;for(let k=0;k<20&&!g;k++){const a=p.ry+rnd(-.9,.9),x=p.x+sin(a)*1.9,z=p.z+cos(a)*1.9;if(free(p,x,z))g=[x,z]}g=g||goal(p);
  const m=foodMesh(kind);
  m.position.set(g[0],5,g[1]);scene.add(m);berry={m,p,kind,v:0,gy:p.gait==='swim'?WY-.05:H(...g)};p.state='come';p.goal=g;p.t=8;return true}

/* ---------- food: energy lasts, sugar does not ---------- */
const FOOD={candy:{e:.25,s:3,name:'Candy',cs:['#ff7fb0','#fff']},berry:{e:.5,s:1,name:'Berries',cs:['#e8437a','#ff8fb8']},carrot:{e:.75,s:0,name:'Carrot',cs:['#ff8a2b','#ffc27a']},soup:{e:1,s:0,name:'Soup',cs:['#ffd27a','#7cc04a']}};
function foodMesh(k){const g=new T.Group(),mt=(c,o={})=>new T.MeshStandardMaterial({color:c,roughness:.3,...o}),ad=(geo,c,x,y,z,o)=>{const m=new T.Mesh(geo,mt(c,o));m.position.set(x,y,z);m.castShadow=true;g.add(m);return m};
  if(k==='berry'){for(const [x,y,z] of [[0,.16,0],[.17,.14,.06],[-.13,.14,.12],[.03,.14,-.16],[.04,.36,.02]])ad(new T.SphereGeometry(.16,16,12),'#e8437a',x,y,z);ad(new T.ConeGeometry(.1,.16,5),'#5fc04a',.04,.56,.02)}
  if(k==='candy'){ad(new T.SphereGeometry(.2,20,14),'#ff7fb0',0,.24,0);for(const q of [-1,1]){const c=ad(new T.ConeGeometry(.15,.2,8),'#fff',q*.28,.24,0);c.rotation.z=q*PI/2}ad(new T.TorusGeometry(.2,.03,8,24),'#fff',0,.24,0)}
  if(k==='carrot'){const c=ad(new T.ConeGeometry(.15,.62,14),'#ff8a2b',0,.18,0);c.rotation.z=PI/2-.15;for(let q=-1;q<2;q++){const l=ad(new T.ConeGeometry(.05,.3,5),'#5fc04a',.42,.24+q*.05,q*.08);l.rotation.z=-PI/2+q*.4}}
  if(k==='soup'){ad(new T.SphereGeometry(.34,24,12,0,2*PI,PI/2,PI/2),'#7fb8ff',0,.36,0,{side:T.DoubleSide});ad(new T.CylinderGeometry(.31,.31,.03,24),'#ffc45a',0,.33,0);for(let q=0;q<6;q++)ad(new T.SphereGeometry(.06,8,6),['#ff8a2b','#7cc04a'][q%2],cos(q)*.18,.36,sin(q)*.18)}
  g.scale.setScalar(1.15);return g}
function eaten(p,k){const f=FOOD[k],was=p.stack;if(p.meal){apply(p.meal);p.meal=null}if(p.stack>was)after(1,()=>power(p));sfx('munch');after(.35,()=>voice(p,'happy'));if(f.s>1)p.zoom=5}
function leave(p){p.leaving=1;p.state='arena';p.t=1e9;p.arena=true;voice(p,'sad');after(2.6,()=>{p.gone=true;p.leaving=0;void act('bye',{petId:p.n});p.lift=0;p.arena=false;if(sel===p){const m=mine();sel=m[0]||p;overview()}drawDock()})}
function comeBack(p){Object.assign(p,{gone:false,care:1,state:'idle',t:1});p.fadeU.value=1;[p.x,p.z]=p.home;power1(p);go(p);voice(p,'happy');drawDock()}
const power1=p=>{beam.visible=true;beamT=1;beam.material.uniforms.c.value.set(p.cs[0]);beam.userData=p;p.jump=1;burst('star',top_(p),24,p.cs,{sp:3.5,up:4,g:-3,s:.18,life:1.4})};

/* ---------- every pet has its own voice, made here from plain tones ---------- */
let AC=null,OUT=null,mute=false;
try{setGameSfxSensory(JSON.parse(new URLSearchParams(location.search).get('sound')||'null'))}catch(e){console.warn(' 🎮 [pet-farm] [sound] [settings-unreadable]',e)}
function audio(ctx){const g=ctx.createGain(),c=ctx.createDynamicsCompressor(),d=ctx.createDelay(1),f=ctx.createGain(),w=ctx.createGain();g.gain.value=.5;d.delayTime.value=.17;f.gain.value=.3;w.gain.value=.22;g.connect(c);g.connect(d);d.connect(f);f.connect(d);d.connect(w);w.connect(c);c.connect(sfxOutput(ctx));return g}
function wakeAudio(){if(!AC){try{if(!getGameSfxSensory().soundEnabled)return;AC=getSharedAudioContext();if(!AC)return;OUT=audio(AC)}catch{return}}if(AC.state==='suspended')AC.resume()}
addEventListener('pointerdown',wakeAudio,true);
function tone(C,O,t,{type='sine',f=[440],d=.3,v=.3,vib=0,vr=6,am=0,ar=20,bp=null,q=4,a=.02}){const o=C.createOscillator(),g=C.createGain();o.type=type;o.frequency.setValueAtTime(f[0],t);f.forEach((x,i)=>i&&o.frequency.exponentialRampToValueAtTime(x,t+d*i/(f.length-1)));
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
const SFX={munch:(C,O,t)=>{for(let i=0;i<3;i++)tone(C,O,t+i*.13,{type:'square',f:[170+rnd(0,40),80],d:.07,v:.3,bp:[900],q:1})},coin:(C,O,t)=>{tone(C,O,t,{f:[988],d:.09,v:.25,a:.004});tone(C,O,t+.08,{f:[1319],d:.35,v:.25,a:.004})},step:(C,O,t)=>[523,659,784].forEach((f,i)=>tone(C,O,t+i*.08,{type:'triangle',f:[f],d:.25,v:.25,a:.005})),win:(C,O,t)=>[523,659,784,1047,1319,1568].forEach((f,i)=>tone(C,O,t+i*.11,{type:'triangle',f:[f],d:.7,v:.24,a:.006})),boom:(C,O,t)=>{tone(C,O,t,{f:[210,48],d:.35,v:.8,a:.004});tone(C,O,t,{type:'sawtooth',f:[900,120],d:.18,v:.2})},up:(C,O,t)=>tone(C,O,t,{type:'triangle',f:[260,1300],d:.65,v:.3,vib:30})};
const play=f=>{if(AC&&!mute&&AC.state==='running')f(AC,OUT,AC.currentTime+.01)};
function voice(p,m){if(p.vt&&performance.now()-p.vt<500)return;p.vt=performance.now();play((C,O,t)=>VOICE[p.n](C,O,t,m==='sad'?.72:m==='atk'?1.25:1.1))}
const sfx=k=>play(SFX[k]);

/* ---------- pet shop: look, fall in love, then earn ---------- */
let dream=null;/* three domes at a time; arrows walk on to the next three */const SPOT=[[SX-3.3,-1.2],[SX,-2.1],[SX+3.3,-1.2]];
const domeM=new T.ShaderMaterial({transparent:true,depthWrite:false,blending:T.AdditiveBlending,uniforms:{},vertexShader:'varying vec3 n,v;void main(){vec4 m=modelViewMatrix*vec4(position,1.);n=normalMatrix*normal;v=-m.xyz;gl_Position=projectionMatrix*m;}',fragmentShader:'varying vec3 n,v;void main(){vec3 N=normalize(n);float f=pow(1.-abs(dot(N,normalize(v))),3.);float g=smoothstep(.93,.97,dot(N,normalize(vec3(-.5,.55,.6))));gl_FragColor=vec4(vec3(.75,.93,1.),f*.5+g*.5);}'});
const domes=SPOT.map(([x,z])=>{const g=new T.LatheGeometry([...Array(20)].map((_,i)=>{const u=i/19;return new T.Vector2(u<.5?1.08:1.08*cos((u-.5)*PI)+.0001,u<.5?u*3.0:1.5+1.08*sin((u-.5)*PI))}),48),m=new T.Mesh(g,domeM);m.position.set(x,.56,z);m.renderOrder=4;scene.add(m);return m});
function openShop(){if(shop)return;closeTray();wipe(()=>{const list=pets.filter(p=>!p.owned);shop={list,k:max(0,list.indexOf(dream||list[list.length-1])),food:!list.length};pets.forEach(p=>p.keep=[p.x,p.z]);list.forEach((p,i)=>{const s=SPOT[i%3];Object.assign(p,{x:s[0],z:s[1],lift:.56,arena:true,state:'arena',t:1e9,ry:.2-(i%3)*.2,food:1,care:1,stack:p.n==='prismane'?2:0,gt:rnd(1,3)})});setDomes();
  ctl.autoRotate=false;ctl.enabled=false;follow=false;document.body.classList.add('shop');shopCam(1);drawActs();drawRoad();look(0);if(shop.food)openTray(true)})}
const setDomes=()=>domes.forEach((d,i)=>{d.visible=pageOf(shop.k)*3+i<shop.list.length;d.position.y=.56});
function closeShop(then){wipe(()=>{closeTray();shop.list.forEach(p=>{p.lift=0;p.arena=false;p.state='idle';p.t=1;p.stack=0;[p.x,p.z]=p.home});shop=null;ctl.enabled=true;document.body.classList.remove('shop');apply(view);overview(1);then&&then()})}
function shopCam(snap){const po=innerWidth<innerHeight,n=shop.list.length,s=n?SPOT[shop.k%3]:[SX,-1],g=V(s[0]*.93+SX*.07,2.0,s[1]+(po?7.4:6.2)),l=V(s[0],po?1.05:1.2,s[1]);if(shop.food){l.y-=po?1.0:.5}if(snap){cam.position.copy(g);ctl.target.copy(l)}return[g,l]}
function look(d){if(!shop||!shop.list.length)return;const n=shop.list.length,was=pageOf(shop.k);shop.k=(shop.k+d+n)%n;const p=shop.list[shop.k];if(was!==pageOf(shop.k)){setDomes();for(const [x,z] of SPOT)burst('star',V(x,1.4,z),10,['#fff','#ffe98a','#9fe6ff'],{sp:2,up:2,g:-2,s:.13})}p.gt=.35;drawRoad();drawActs()}
const GEST=['wave','jump','spin','kiss','tilt'];
function charm(p,g){p.gest=g||GEST[(p.gi=(p.gi??-1)+1)%GEST.length];p.gT=0;voice(p,'happy');if(p.gest==='jump')p.jump=1;if(p.gest==='spin'){p.spin=2*PI;p.jump=.8}if(p.gest==='kiss')for(let i=0;i<5;i++)after(i*.16,()=>{const a=top_(p),to=cam.position.clone().lerp(a,.35);spit('heart',{pos:a.clone(),path:(u,o)=>{o.lerpVectors(a,to,u);o.y+=sin(u*PI)*.4;o.x+=sin(u*7+i)*.15},s:.16,life:1.5,c:pick(['#ff5f93','#ff9cc0']),grow:.4})});if(p.gest==='wave')burst(p.shape,top_(p),6,p.cs,{sp:1.4,up:1.6,g:-1,s:.1})}
function shopStep(dt,t){shop.list.forEach((p,i)=>{const on=i===shop.k&&!shop.win;p.gt-=dt;p.ry=lerp(p.ry,on?atan2(cam.position.x-p.x,cam.position.z-p.z)+(p.gait==='trot'?.55+.25*sin(t*.5):0):[.35,0,-.35][i%3],min(1,dt*4));if(on&&p.gt<0){charm(p);p.gt=3.1}
  if(p.gest){p.gT+=dt/1.7;const u=p.gT,k=sin(min(1,u)*PI),P=p.part;if(p.gest==='wave'){const l=P.legFL||P.wingL;if(l&&P.legFL){l.rotation.x=-2.1*k;l.rotation.z=(.5+.45*sin(t*13))*k}if(P.head)P.head.rotation.z=.22*k}if(p.gest==='tilt'||p.gest==='kiss'){(P.head||P.body).rotation.z=.32*k*(p.gest==='tilt'?1:-.6);(P.head||P.body).rotation.x=-.12*k}if(u>=1)p.gest=null}});
  if(shop.win){const d=domes[shop.wi%3];d.position.y+=dt*3.2;if(d.position.y>9)d.visible=false}}
/* finished schoolwork: each waiting book flies in and lands, one at a time, and the server says what it did */
const wait=t=>new Promise(f=>after(t,f));let landing=false;
async function landBooks(){if(landing||!view?.waitingBooks)return;landing=true;try{for(let k=0;k<20&&view.waitingBooks;k++){
  if(!dream&&!pets.some(p=>p.gone)){if(!shop)openShop();await wait(.8);$('#road').classList.add('ask');return}
  const a=await act('book',{},true);if(!a.ok||!a.book)return;const p=pets.find(q=>q.n===a.book.petId);if(a.book.kind==='none'||a.book.kind==='choose_first'){apply(a.view);return}
  flyBook();sfx('coin');await wait(.8);
  if(a.book.kind==='came_back'){p.back=0;apply(a.view);comeBack(p);await wait(2.6);continue}
  if(a.book.kind==='won'){p.won=1;p.done=a.book.books;sfx('step');drawRoad(p.done-1);await wait(.8);win(p,a.view);return}
  apply(a.view);sfx('step');drawRoad(p.done-1);await wait(1.1)}}finally{landing=false}}
function flyBook(){const e=document.createElement('div');e.className='fly';e.innerHTML=svg('book');document.body.append(e);setTimeout(()=>e.remove(),900)}
function win(p,v){const go2=()=>{shop.k=shop.wi=shop.list.indexOf(p);shop.win=true;closeTray();drawActs();after(.9,()=>{power1(p);sfx('win');voice(p,'happy');p.win=true;for(let i=0;i<6;i++)after(i*.3,()=>burst(i%2?'star':'heart',V(p.x+rnd(-1.6,1.6),3.2,p.z+rnd(-.5,1)),14,[...p.cs,'#fff'],{sp:3,up:2,g:-3,s:.17,life:1.5}))});
   after(3.6,()=>{p.win=false;p.won=0;closeShop(()=>{apply(v);p.x=p.home[0];p.z=p.home[1];sel=p;after(.5,()=>{go(p);hello(p)})})})};if(shop)go2();else{openShop();after(1.3,go2)}}

const wipe=f=>{$('#wipe').classList.add('on');after(.5,()=>{f();$('#wipe').classList.remove('on')})};
/* late in the day the farm is golden; full night is hers to switch on (most pets sleep then) */
const hour=new Date().getHours();let nightTo=hour>=18||hour<6?.32:0;

/* ---------- buttons are pictures ---------- */
const I={along:'<g fill="#fff"><ellipse cx="24" cy="33" rx="11" ry="9"/><ellipse cx="9" cy="22" rx="4.500" ry="6"/><ellipse cx="19" cy="13" rx="5" ry="7"/><ellipse cx="31" cy="13" rx="5" ry="7"/><ellipse cx="40" cy="22" rx="4.500" ry="6"/></g>',berry:'<path d="M24 10c4-6 10-6 13-4-2 5-7 7-13 5" fill="#6fd05a"/><circle cx="16" cy="23" r="9" fill="#fff"/><circle cx="32" cy="23" r="9" fill="#fff"/><circle cx="24" cy="35" r="9" fill="#fff"/><circle cx="16" cy="23" r="7" fill="#ff4f86"/><circle cx="32" cy="23" r="7" fill="#ff4f86"/><circle cx="24" cy="35" r="7" fill="#ff4f86"/>',
 up:'<path d="M24 4l6 12 13 2-9 9 2 13-12-6-12 6 2-13-9-9 13-2z" fill="#fff"/><path d="M24 17v14M18 23l6-6 6 6" stroke="#e59a00" stroke-width="4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
 moon:'<path d="M32 6a18 18 0 1 0 10 27A16 16 0 0 1 32 6z" fill="#fff"/><path d="M36 13l1.6 4 4 1.6-4 1.6-1.6 4-1.6-4-4-1.6 4-1.6z" fill="#ffe27a"/>',
 sun:'<circle cx="24" cy="24" r="9" fill="#fff"/><g stroke="#fff" stroke-width="4" stroke-linecap="round"><path d="M24 5v4M24 39v4M5 24h4M39 24h4M10.500 10.500l3 3M34.500 34.500l3 3M37.500 10.500l-3 3M13.500 34.500l-3 3"/></g>',
 home:'<path d="M6 24L24 8l18 16" stroke="#fff" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M12 24v16h24V24L24 14z" fill="#fff"/><path d="M20 40V29h8v11z" fill="#7a5be0"/>',
 all:'<path d="M5 25c6-9 32-9 38 0-5 5-9 14-19 18C14 39 10 30 5 25z" fill="#fff"/><path d="M7 24c6-8 28-8 34 0-9 5-25 5-34 0z" fill="#7ed957"/><path d="M17 20v-5M31 20v-7" stroke="#8b5a3a" stroke-width="3"/><circle cx="17" cy="12" r="5" fill="#ffb0d0"/><circle cx="31" cy="9" r="6" fill="#3f9a4b"/>',
 shop:'<path d="M8 20h32v22H8z" fill="#fff"/><path d="M5 8h38l3 11a5 5 0 0 1-9 2 6 6 0 0 1-9 0 6 6 0 0 1-9 0 6 6 0 0 1-9 0 5 5 0 0 1-8-2z" fill="#ffd84f"/><circle cx="24" cy="34" r="4.500" fill="#ff6f8f"/><circle cx="17.500" cy="29" r="2.300" fill="#ff6f8f"/><circle cx="22" cy="26.500" r="2.300" fill="#ff6f8f"/><circle cx="26.500" cy="26.500" r="2.300" fill="#ff6f8f"/><circle cx="30.500" cy="29" r="2.300" fill="#ff6f8f"/>',
 bag:'<path d="M9 20h30l-4 22H13z" fill="#fff"/><path d="M15 20c0-14 18-14 18 0" stroke="#fff" stroke-width="4" fill="none"/><circle cx="20" cy="15" r="6" fill="#ff4f86"/><path d="M26 21l3-13 5 13z" fill="#ff8a2b"/>',
 left:'<path d="M30 9L15 24l15 15" stroke="#fff" stroke-width="7" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',right:'<path d="M18 9l15 15-15 15" stroke="#fff" stroke-width="7" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
 book:'<path d="M24 12C18 7 10 7 5 9v29c6-2 13-1 19 3 6-4 13-5 19-3V9c-5-2-13-2-19 3z" fill="#fff" stroke="#4a7bd8" stroke-width="3" stroke-linejoin="round"/><path d="M24 12v28M11 17c3-.5 6 0 8 1M11 24c3-.5 6 0 8 1M37 17c-3-.5-6 0-8 1M37 24c-3-.5-6 0-8 1" stroke="#4a7bd8" stroke-width="2.500" fill="none"/>',
 clover:'<g fill="#4fc25a"><circle cx="17" cy="16" r="8.500"/><circle cx="31" cy="16" r="8.500"/><circle cx="17" cy="29" r="8.500"/><circle cx="31" cy="29" r="8.500"/></g><path d="M24 24c1 8 3 13 8 19" stroke="#2f8f40" stroke-width="4" fill="none" stroke-linecap="round"/>',
 coin:'<circle cx="24" cy="24" r="19" fill="#ffc83d"/><circle cx="24" cy="24" r="13" fill="#ffe27a"/><path d="M24 15l2.700 5.700 6.300.8-4.600 4.300 1.200 6.200-5.600-3-5.600 3 1.200-6.200-4.600-4.300 6.300-.8z" fill="#e59a00"/>',
 candy:'<path d="M15 24L4 15v18zM33 24l11-9v18z" fill="#ffb0d0"/><circle cx="24" cy="24" r="12" fill="#ff6fa5"/><path d="M16 18c5 0 12 5 15 13M22 12c6 2 12 8 13 14" stroke="#fff" stroke-width="3.500" fill="none"/>',
 carrot:'<path d="M30 16c6 6 2 11-3 14L8 42c-2 1-3 0-2-2l11-20c3-5 8-9 13-4z" fill="#ff8a2b"/><path d="M31 17c0-6 2-10 5-12 1 4 0 7-1 9 3-2 6-2 9-1-3 4-7 6-13 4z" fill="#5fc04a"/><path d="M20 22l4 4M14 31l4 4" stroke="#d9660f" stroke-width="2.500" stroke-linecap="round"/>',
 soup:'<path d="M5 23h38c0 11-7 18-19 18S5 34 5 23z" fill="#5aa0f0"/><ellipse cx="24" cy="23" rx="19" ry="6" fill="#ffc45a"/><circle cx="18" cy="22" r="3" fill="#ff8a2b"/><circle cx="27" cy="24" r="3" fill="#5fc04a"/><path d="M18 13c-3-3 3-4 0-8M28 13c-3-3 3-4 0-8" stroke="#9db4c9" stroke-width="3" fill="none" stroke-linecap="round"/>',
 bolt:'<path d="M28 2L8 27h13l-3 19 22-27H26z" fill="#36b34a"/>',sugar:'<path d="M6 15l18-9 18 9v19l-18 9-18-9z" fill="#ff9cc6"/><path d="M6 15l18 9 18-9M24 24v19" stroke="#fff" stroke-width="3.500" fill="none"/>',
 sound:'<path d="M6 18h8l12-10v32L14 30H6z" fill="#fff"/><path d="M32 17c4 4 4 10 0 14M37 11c8 7 8 19 0 26" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round"/>',mute:'<path d="M6 18h8l12-10v32L14 30H6z" fill="#fff"/><path d="M32 18l11 12M43 18L32 30" stroke="#fff" stroke-width="4" stroke-linecap="round"/>',
 mega:'<path d="M27 2L9 27h12l-3 19 20-27H26z" fill="#fff"/>',heart:'<path d="M24 43C6 30 3 20 6 13c4-8 14-8 18 0 4-8 14-8 18 0 3 7 0 17-18 30z" fill="#ff5f93"/><path d="M12 15c1-3 4-4 6-3" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round"/>'};
const svg=(k,c='')=>`<svg viewBox="0 0 48 48" class="${c}" aria-hidden="true">${I[k]}</svg>`;
function drawActs(){const here=!!mine().length&&!sel.gone&&sel.owned;let L=[['all','See the whole island','#45b0a0',()=>overview()],[nightTo>.5?'sun':'moon','Day or night',nightTo>.5?'#ffb020':'#4a4a9c',()=>{nightTo=nightTo>.5?0:1;drawActs()}],
  ...(here?[['bag','Feed','#ff9cc0',()=>{if(tray)closeTray();else{go(sel);openTray(false)}}],['along',sel.along?'Stay on the farm':'Come along with me',sel.along?'#ffb020':'#7a5be0',()=>along(sel)]]:[]),['shop','Pet shop','#ff6f8f',openShop]];
  if(shop){const p=shop.list[shop.k];L=[['home','Back to the farm','#7a5be0',()=>closeShop()],...(p?[['left','Look left','#45b0a0',()=>look(-1)],['heart',p===dream?'This is my dream pet':'Make this my dream pet',p===dream?'#ff4f86':'#d9c3e8',()=>choose(p)],['right','Look right','#45b0a0',()=>look(1)]]:[]),['bag','Food shelf','#ffb020',()=>{shop.food=!shop.food;shop.food?openTray(true):closeTray();drawRoad()}]]}
  const el=$('#acts');el.innerHTML='';for(const [k,l,c,f] of L){const b=document.createElement('button');b.style.setProperty('--b',c);b.ariaLabel=l;b.className=k;b.id='act-'+(k==='sun'?'moon':k);b.innerHTML=svg(k);if(shop?.win)b.disabled=true;b.onclick=f;el.append(b)}}
async function choose(p){sfx('step');charm(p,'kiss');p.gt=3;if(p!==dream)await act('dream',{petId:p.n});if(view.waitingBooks)await landBooks()}
async function along(p){go(p);const a=await act(p.along?'stay':'along',{petId:p.n});if(a.ok&&p.along){hello(p);burst('heart',top_(p),14,['#ff5f93','#ffd84f'],{g:.6,sp:1.6,up:2,s:.18,life:1.6})}else if(!a.ok){p.hurt=.6;voice(p,'sad')}}
function drawDock(){for(const p of pets){p.btn.hidden=!p.owned;p.btn.classList.toggle('gone',!!p.gone);p.btn.classList.toggle('on',p===sel&&follow);p.btn.lastChild.innerHTML=p.gone?svg('book'):'<s></s>'.repeat(p.stack);if(p===sel)$('#tag').textContent=follow&&p.owned&&!p.gone&&!shop?p.name:''}}
const lights=e=>{const n=Math.round(e*4);return `<i class="en">${[0,1,2,3].map(i=>svg('bolt',i<n?'':'off')).join('')}</i>`},cubes=n=>`<i class="su">${n?svg('sugar').repeat(n):''}</i>`;
let tray=null;function closeTray(){tray=null;$('#tray').hidden=true}
function openTray(buy){tray=buy?'buy':'feed';drawTray()}
function drawTray(){const el=$('#tray');el.hidden=!tray;if(!tray)return;const buy=tray==='buy';el.innerHTML='';for(const k in FOOD){const f=FOOD[k],cost=view.prices[k],have=view.food[k],b=document.createElement('button');b.id='food-'+k;b.ariaLabel=`${f.name}: energy ${Math.round(f.e*4)} of 4, sugar ${f.s} of 3`+(buy?`, costs ${cost} coins`:`, you have ${have}`);
  b.innerHTML=svg(k,'pic')+lights(f.e)+cubes(f.s)+`<b>${buy?svg('coin')+cost:'×'+have}</b>`;b.disabled=buy?view.coins<cost:!have;b.onclick=()=>buy?void purchase(k,b):void serve(k);el.append(b)}
  /* an empty bag points at the shop shelf */if(!buy&&!Object.values(view.food).some(Boolean)){const b=document.createElement('button');b.id='food-shop';b.ariaLabel='Buy food in the shop';b.innerHTML=svg('shop','pic');b.onclick=()=>{closeTray();openShop();after(1,()=>{if(shop&&!shop.food){shop.food=true;openTray(true)}})};el.append(b)}}
let busy=false;const once=async f=>{if(busy)return;busy=true;try{await f()}finally{busy=false}};
const purchase=(k,b)=>once(async()=>{b.disabled=true;const a=await act('buy',{foodId:k,receiptId:`pet-food:${Date.now()}:${Math.floor(random()*1e6)}`});if(a.ok)sfx('coin')});
const serve=k=>once(async()=>{const p=sel;if(berry||!p.owned||p.gone)return;const a=await act('feed',{petId:p.n,foodId:k},true);if(!a.ok)return;p.meal=a.view;closeTray();go(p);if(!feed(p,k))eaten(p,k)});

function drawRoad(hot){$('#coins').innerHTML=svg('coin')+(view?.coins??0);const p=shop?shop.list[shop.k]:dream,el=$('#road');el.classList.remove('ask');el.hidden=!p;if(!p)return;const yes=p===dream;
  el.className=yes?'yes':'';el.innerHTML=[...Array(p.steps)].map((_,i)=>`<s class="${i<p.done?'f':''}${i===hot?' hot':''}">${svg('book')}</s>`).join('')+`<img alt="${p.n}" src="${p.pic}">`+`<em style="--w:${Math.round((p.done>=p.steps?1:p.done/p.steps)*100)}%">${svg('clover')}</em>`;el.setAttribute('aria-label',`${p.done} of ${p.steps} pieces of work done for this pet`)}
function thumbs(){const s=new T.Scene();s.environment=scene.environment;s.environmentIntensity=.5;s.add(new T.HemisphereLight('#fff','#d8b8c8',2.4));const l=new T.DirectionalLight('#fff',2.6);l.position.set(-2,4,5);s.add(l);const c=new T.PerspectiveCamera(26,1,.1,30);R.setPixelRatio(1);R.setSize(168,168,false);
  for(const p of pets){const h={frostkit:1.35,dewbun:1.3,starwhal:.98,emberleaf:1.45,glowmoth:1.5,lumipuff:.95,pumpkit:1.25,prismane:1.75}[p.n];p.o.visible=true;p.o.position.set(0,0,0);p.o.rotation.set(0,.32,0);s.add(p.o);c.position.set(0,h+.1,p.n==='starwhal'?6:p.n==='prismane'?6.4:5);c.lookAt(0,h,0);s.background=new T.Color(p.c).lerp(col.set('#fff'),.45);R.render(s,c);const u=R.domElement.toDataURL('image/png');
    p.pic=u;p.o.visible=false;const b=document.createElement('button');b.style.setProperty('--c',p.c);b.ariaLabel=p.n;b.id='pet-'+p.n;b.innerHTML=`<img alt="" src="${u}"><span></span>`;b.onclick=()=>{if(p.gone)return;go(p);hello(p);if(tray)drawTray()};$('#dock').append(b);p.btn=b;scene.add(p.o)}}
function hello(p){wake(p);p.jump=1-.25*p.round;voice(p,need(p)?'sad':'happy');faceMe(p);p.love=min(1,p.love+.05);if(p.care<.3&&p.state==='idle'){p.state='play';p.t=1.8;burst('heart',top_(p),10,['#ff5f93','#ff9cc0'],{g:.6,sp:1.4,up:1.8,s:.18,life:1.6})}p.care=1;burst('heart',top_(p),6,['#ff5f93','#ff9cc0'],{g:.6,sp:1,up:1.4,s:.15,life:1.3})}
let fly=null;
/* things tall enough to hide a pet: x, z, radius, bottom, top */
const TALL=[...[[-11.5,-7.2,1.15],[-4.3,-11.3,1.3],[-12.3,1,.95],[-3.2,9.6,1.05],[4.8,-11.3,1],[12.2,1.2,1.15],[12,5.6,1.25],[9.6,7.8,1.05],[7.2,8.3,.8],[-7.6,10.2,1.2],[-10.4,8.6,.85],[-10.2,-10,1]].map(([x,z,k])=>[x,z,1.75*k,1.3*k,4.2*k]),[-7,-7.7,2.9,0,4],[1.5,-10.2,1.3,0,5],[-12.4,-3.6,1.2,1,2.6]];
function clear(a,d,p){const y0=p.y+.8;for(let u=.12;u<=1.05;u+=.07){const x=p.x+sin(a)*d*.86*u,z=p.z+cos(a)*d*.86*u,y=y0+d*.42*u;if(TALL.some(([q,w,r,b,t])=>hypot(x-q,z-w)<r&&y>H(q,w)+b-.3&&y<H(q,w)+t+.3))return false}return true}
function angle(a,d,p){for(let k=0;k<13;k++){const b=a+(k%2?1:-1)*Math.ceil(k/2)*.26;if(clear(b,d,p))return b}return a}
const faceMe=p=>{if(p.state==='come'||p.state==='eat')return;p.ry=(fly&&fly.p===p?atan2(fly.off.x,fly.off.z):atan2(cam.position.x-p.x,cam.position.z-p.z));p.state='idle';p.t=3.2;p.sp=0};
function go(p){if(p.gone)return;sel=p;follow=true;ctl.autoRotate=false;const d=innerWidth<innerHeight?9.5:7.6,a0=atan2(cam.position.x-p.x,cam.position.z-p.z),a=angle(a0,d,p);if(cam.position.distanceTo(V(p.x,p.y,p.z))>d+2||a!==a0)fly={t:0,from:cam.position.clone(),ft:ctl.target.clone(),off:V(sin(a)*d*.86,d*.42,cos(a)*d*.86),p};drawDock()}
function overview(snap){follow=false;const k=max(1,1.3/cam.aspect),to=V(-5.4*k,14.5*k,29.5*k),tt=V(0,innerWidth<innerHeight?-1.5:-.2,.6);if(snap){cam.position.copy(to);ctl.target.copy(tt);fly=null}else fly={t:0,from:cam.position.clone(),ft:ctl.target.clone(),to,tt};ctl.autoRotate=!calm;drawDock()}
let down=null,block=0;for(const e of ['pointerup','pointercancel'])addEventListener(e,()=>setTimeout(()=>down=null));R.domElement.addEventListener('pointerdown',e=>{down=[e.clientX,e.clientY,performance.now()];ctl.autoRotate=false;if(fly&&!fly.p)fly=null});
R.domElement.addEventListener('pointerup',e=>{if(!down||hypot(e.clientX-down[0],e.clientY-down[1])>9||performance.now()-down[2]>450){if(shop&&down&&abs(e.clientX-down[0])>45)look(e.clientX<down[0]?1:-1);return}let best=null,bd=1e9;for(const p of pets){if(!shown(p))continue;const c=V(p.x,p.y+.8,p.z),d=cam.position.distanceTo(c);c.project(cam);const x=(c.x+1)/2*innerWidth,y=(1-c.y)/2*innerHeight,q=hypot(x-e.clientX,y-e.clientY)/max(34,innerHeight*1.25/d);if(q<1&&q<bd){bd=q;best=p}}if(best&&shop){if(!shop.win){const i=shop.list.indexOf(best);if(i>=0){if(i!==shop.k)look(i-shop.k);else{charm(best);best.gt=3}}}}else if(best){go(best);hello(best);if(tray)drawTray()}});

/* ---------- light of the day ---------- */
const mixc=(a,b,c,n)=>n<.5?col.set(a).lerp(new T.Color(b),n*2):col.set(b).lerp(new T.Color(c),n*2-1);
function light(n){sun.color.copy(mixc('#fff0cf','#ffb08a','#8fa4ff',n));sun.intensity=lerp(3.1,1.35,n);sun.target.position.x=shop?SX:0;sun.position.set((shop?SX:0)-13,lerp(24,18,n),-6+lerp(16,4,n));
  hemi.color.copy(mixc('#d6eeff','#d9b0f0','#7f8cf0',n));hemi.groundColor.copy(mixc('#cfa886','#8f6a94','#3a3570',n));hemi.intensity=lerp(1.65,1.4,n);scene.environmentIntensity=lerp(.4,.12,n);
  U.rim.value.copy(mixc('#9fc4d8','#ff9d9d','#6a7cff',n)).multiplyScalar(.55);U.glow.value=lerp(.22,1.15,S(.15,.8,n));poolMat.opacity=S(.25,.8,n)*.55;fmat.opacity=S(.4,.9,n)}

/* ---------- run ---------- */
let dpr=min(devicePixelRatio||1,2);
function size(){R.setPixelRatio(dpr);R.setSize(innerWidth,innerHeight,false);cam.aspect=innerWidth/innerHeight;cam.fov=innerWidth<innerHeight?48:40;cam.updateProjectionMatrix();}
thumbs();bubbles();size();addEventListener('resize',()=>{size();if(shop)shopCam(1);else if(!follow)overview(1)});drawActs();drawDock();drawRoad();overview(1);light(0);
let last=performance.now(),slow=0,frames=0,acc=0;
const stat=window.__farm={pets,cam,go,look,openShop,closeShop,overview,fps:0,get shop(){return shop},get view(){return view},get landing(){return landing}};
function frame(now){const raw=(now-last)/1000;last=now;const dt=min(.05,raw),t=U.time.value+=dt;
  frames++;acc+=raw;if(acc>1){stat.fps=frames/acc;if(stat.fps<38&&!document.hidden){if(++slow>=2&&dpr>1){dpr=max(1,dpr-.35);size();slow=0}}else slow=0;frames=0;acc=0}
  for(let i=later.length;i--;)if((later[i].t-=dt)<=0)later.splice(i,1)[0].f();
  if(abs(U.night.value-nightTo)>.002||frames===1){U.night.value+=(nightTo-U.night.value)*min(1,dt*1.6)}light(U.night.value);
  for(const p of pets){if(!shown(p)){p.o.visible=false;p.halo.material.opacity=0;p.bub.visible=false;p.orbs.forEach(o=>o.visible=false);U.pets.value[p.i].set(0,-99,0);continue}p.o.visible=true;think(p,dt);if(p.mx!==undefined){p.x=lerp(p.x,p.mx,dt*3);delete p.mx}pose(p,dt,t);needs(p,dt,t)}
  if(berry){const b=berry;if(b.m.position.y>b.gy){b.v+=14*dt;b.m.position.y=max(b.gy,b.m.position.y-b.v*dt)}if(b.p.state==='eat')b.m.scale.setScalar(max(.1,b.p.t/2.2));else if(b.p.state!=='come'){scene.remove(b.m);berry=null}}
  if(beamT>0){beamT-=dt*.75;const p=beam.userData;beam.position.set(p.x,p.y-.2,p.z);beam.material.uniforms.k.value=sin(min(1,max(0,beamT))*PI)*.95;if(beamT<=0)beam.visible=false}
  const w=node.sail;w.rotateZ(dt*.6);
  for(const c of clouds){const q=c.userData;q.a+=q.s*dt;c.position.x=cos(q.a)*q.r;c.position.z=sin(q.a)*q.r}
  const fa=fgeo.attributes.position;fp.forEach(([x,y,z,o],i)=>fa.setXYZ(i,x+sin(t*.5+o)*1.2,max(H(x,z),0)+y+sin(t*1.1+o*2)*.4,z+cos(t*.4+o)*1.2));fa.needsUpdate=true;
  if(random()<dt*16)spit('drop',{pos:V(-16.6+rnd(-.4,.4),-9.5,4.5+rnd(-1.3,1.3)),v:V(rnd(-.4,.4),rnd(.2,.8),0),s:.3,c:'#eaf8ff',life:1.4,grow:1.5});
  stepParticles(dt);
  if(fly){fly.t=min(1,fly.t+dt/1.25);const e=S(0,1,fly.t);if(fly.p){const c=V(fly.p.x,(fly.p.gait==='swim'&&!fly.p.arena?.5:H(fly.p.x,fly.p.z)+.8),fly.p.z);ctl.target.lerpVectors(fly.ft,c,e);cam.position.lerpVectors(fly.from,c.clone().add(fly.off),e)}else{ctl.target.lerpVectors(fly.ft,fly.tt,e);cam.position.lerpVectors(fly.from,fly.to,e)}if(fly.t>=1)fly=null}
  else if(follow){const c=V(sel.x,(sel.gait==='swim'?.5:H(sel.x,sel.z)+.8),sel.z),d=c.sub(ctl.target).multiplyScalar(min(1,dt*3.5));ctl.target.add(d);cam.position.add(d);
    if((block=clear(atan2(cam.position.x-sel.x,cam.position.z-sel.z),hypot(cam.position.x-sel.x,cam.position.z-sel.z)/.86,sel)?0:block+dt)>.8&&!down){block=0;go(sel)}}
  if(shop)shopStep(dt,t);for(const p of pets)if(p.leaving){p.lift+=dt*2.4;p.thin=1;if(random()<dt*20)spit('star',{pos:V(p.x+rnd(-.6,.6),p.y+rnd(0,1.4),p.z),v:V(0,.8,0),s:.09,c:'#fff',life:1})}
  if(shop){const [g,l]=shopCam();g.x+=sin(t*.4)*.18;cam.position.lerp(g,min(1,dt*4));ctl.target.lerp(l,min(1,dt*4));cam.lookAt(ctl.target)}else{ctl.update();const gy=H(cam.position.x,cam.position.z)+.5;if(hypot(cam.position.x,cam.position.z)<15&&cam.position.y<gy)cam.position.y=gy}
  if(shake>0&&!calm){shake=max(0,shake-dt);cam.position.x+=rnd(-1,1)*shake*.16;cam.position.y+=rnd(-1,1)*shake*.16}
  sky.position.copy(cam.position);R.render(scene,cam);requestAnimationFrame(frame)}
/* ---------- open: what the server says, then what she missed ---------- */
apply((await ask('/open')).view);sel=mine()[0]||pets.find(p=>p.owned)||pets[0];drawActs();drawDock();
{const m=mine();if(m.length)pick(m).care=.2}
requestAnimationFrame(n=>{last=n;frame(n);after(1.2,async()=>{for(const p of pets)if(p.owned&&p.gone&&view.pets.find(q=>q.id===p.n)?.unseen){p.gone=false;p.leaving=0;go(p);await wait(1.8);leave(p);await wait(3.4)}
  if(view.waitingBooks)await landBooks();else if(!mine().length&&!pets.some(p=>p.gone))openShop()});$('#load').style.opacity=0;setTimeout(()=>$('#load').remove(),650);window.__ready=true;parent.postMessage({type:'pet_farm_ready'},location.origin)});
