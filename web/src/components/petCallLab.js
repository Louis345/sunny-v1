// A demo for the owner (2027-01-02), not seen by a child: her companion whistles and her pet comes to her on top of any page.
// The pets, their fur and their voices are the farm's own (web/src/games/petFarm.ts), copied here only for the demo.
import * as T from "three"; import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"; import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { getSharedAudioContext, sfxOutput } from "../utils/gameSfx"; import { loadBody } from "./arena/bodies"; import { bakeDance } from "./arena/dances";
const {sin,cos,PI,min,max,abs,random}=Math,V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z),S=(a,b,x)=>{const t=min(1,max(0,(x-a)/(b-a)));return t*t*(3-2*t)},rnd=(a,b)=>a+random()*(b-a),lerp=(a,b,t)=>a+(b-a)*t;
const SHELLS=14,U={time:{value:0},rim:{value:new T.Color("#8a7fb0")},glow:{value:.35}};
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
function newFur(){const furMat=new T.MeshStandardMaterial({vertexColors:true,roughness:1});
furMat.onBeforeCompile=s=>{Object.assign(s.uniforms,{uRim:U.rim,uT:U.time});
  s.vertexShader='attribute float aS,aL;varying float vS;varying vec3 vP;uniform float uT;\n'+s.vertexShader.replace('#include <begin_vertex>',
  `vS=aS;vP=position;vec3 transformed=position+normal*aS*aL+vec3(sin(uT*1.7+position.y*5.)*.012,-.35*aL,0.)*aS*aS;`);
  s.fragmentShader='varying float vS;varying vec3 vP;uniform vec3 uRim;\nvec3 h3(vec3 p){return fract(sin(vec3(dot(p,vec3(127.1,311.7,74.7)),dot(p,vec3(269.5,183.3,246.1)),dot(p,vec3(113.5,271.9,124.6))))*43758.5453);}\n'+
  s.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
   vec3 q=vP*46.;vec3 c0=floor(q);vec3 r3=h3(c0);float d=length(fract(q)-.5-(r3-.5)*.5);
   if(d>.66*(1.-vS*vS)*(.55+.6*r3.x))discard;diffuseColor.rgb*=mix(.62,1.14,vS)*(.9+.2*r3.y);`)
  .replace('#include <opaque_fragment>','outgoingLight+=(uRim+vColor.rgb*.5)*.5*vS*pow(1.-saturate(dot(normalize(vViewPosition),normal)),2.);\n#include <opaque_fragment>')};furMat.customProgramCacheKey=()=>'fur';return furMat}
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
const $=s=>document.querySelector(s),W=innerWidth,HH=innerHeight,k=W/1280,PX=220*k,X=px=>(px*k-W/2)/PX,Y=py=>(HH/2-(py*k))/PX;
for(let i=0;i<12;i++)$("#dots").append(document.createElement("i"));
const R=new T.WebGLRenderer({antialias:true,alpha:true});R.setSize(W,HH);R.setPixelRatio(min(2,devicePixelRatio));R.toneMapping=T.NeutralToneMapping;document.body.append(R.domElement);
const scene=new T.Scene(),cam=new T.PerspectiveCamera(20,W/HH,.1,60);cam.position.z=(HH/PX/2)/Math.tan(PI/18);
scene.environment=new T.PMREMGenerator(R).fromScene(new RoomEnvironment(),.04).texture;scene.environmentIntensity=.45;
scene.add(new T.HemisphereLight("#cfeaff","#c79b7a",1.5));const sun=new T.DirectionalLight("#fff0cf",2.4);sun.position.set(-2,4,5);scene.add(sun);
const soft=(()=>{const c=document.createElement("canvas");c.width=c.height=64;const g=c.getContext("2d"),q=g.createRadialGradient(32,32,0,32,32,32);q.addColorStop(0,"#fff");q.addColorStop(.35,"#ffffffaa");q.addColorStop(1,"#fff0");g.fillStyle=q;g.fillRect(0,0,64,64);return new T.CanvasTexture(c)})();
const star=(()=>{const c=document.createElement("canvas");c.width=c.height=64;const g=c.getContext("2d");g.fillStyle="#fff";g.beginPath();for(let i=0;i<10;i++){const r=i%2?12:30,a=i*PI/5-PI/2;g.lineTo(32+r*cos(a),32+r*sin(a))}g.fill();return new T.CanvasTexture(c)})();
const heart=(()=>{const c=document.createElement("canvas");c.width=c.height=64;const g=c.getContext("2d");g.font="52px serif";g.textAlign="center";g.fillStyle="#fff";g.fillText("♥",32,50);return new T.CanvasTexture(c)})();
const bits=[];function bit(map,x,y,o={}){const s=new T.Sprite(new T.SpriteMaterial({map,color:o.c||"#ffe08a",transparent:true,depthWrite:false,toneMapped:false,...(map===soft?{blending:T.AdditiveBlending}:{})}));s.position.set(x,y,o.z??.5);s.userData={vx:0,vy:0,g:0,life:1,t:0,s:.12,...o};scene.add(s);bits.push(s)}
const burst=(map,x,y,n,cs,sp=1,o={})=>{for(let i=0;i<n;i++){const a=rnd(0,2*PI);bit(map,x,y,{vx:cos(a)*sp*random(),vy:sin(a)*sp*random()+.4,g:-1.2,s:rnd(.06,.15),c:cs[i%cs.length],life:rnd(.6,1.3),...o})}};
const shadows={};const blob=()=>{const m=new T.Sprite(new T.SpriteMaterial({map:soft,color:"#06210c",transparent:true,opacity:.5,depthWrite:false}));m.position.z=-.05;m.renderOrder=-1;scene.add(m);return m};
/* pets */
const glb=(await new GLTFLoader().loadAsync("/games/pet-farm/farm.glb")).scene,pets={};
for(const [n,fur,tall] of [["lumipuff",.1,.68],["starwhal",0,.8]]){
  let o;glb.traverse(m=>{if(m.name==="pet_"+n)o=m});o.removeFromParent();o.position.set(0,0,0);o.rotation.set(0,0,0);o.updateMatrixWorld(true);
  const mats=MK(),furMat=newFur(),part={},eyes=[];o.traverse(m=>{if(!m.name.startsWith(n+"_"))return;const key=m.name.slice(n.length+1);part[key]=m;if(m.isMesh){m.userData.m=m.material.name;m.material=mats[m.material.name]||mats.matte}if(/^eye/.test(key)||key==="mouth")eyes.push([m,key]);if(/^s[23]_/.test(key))m.visible=false});
  const E=eyes.map(([m,q])=>[m.getWorldPosition(V()),q==="mouth"?.16:.2]);
  if(fur)for(const q in part){const m=part[q];if(m.userData.m!=="fur")continue;const g=m.geometry.clone(),ps=g.attributes.position,L=new Float32Array(ps.count),w=V(),len=fur*(q==="tail"?1.5:/ear/.test(q)?.55:/leg/.test(q)?.6:1);
    for(let j=0;j<ps.count;j++){w.fromBufferAttribute(ps,j).applyMatrix4(m.matrixWorld);let f=1;for(const [e,r] of E)f=min(f,S(r*.75,r*1.7,w.distanceTo(e)));L[j]=len*(q==="head"||(q==="body"&&!part.head)?.06+.94*f:1)}
    g.setAttribute("aL",new T.BufferAttribute(L,1));const im=new T.InstancedMesh(g,furMat,SHELLS),a=new Float32Array(SHELLS);for(let j=0;j<SHELLS;j++){a[j]=(j+1)/SHELLS;im.setMatrixAt(j,new T.Matrix4())}g.setAttribute("aS",new T.InstancedBufferAttribute(a,1));im.frustumCulled=false;m.add(im)}
  const box=new T.Box3();o.traverse(m=>{if(m.isMesh&&m.visible&&!/^.*_s[23]_/.test(m.name))box.expandByObject(m)});const size=box.max.y-box.min.y,hold=new T.Group(),inner=new T.Group();inner.add(o);o.position.y=-box.min.y;inner.scale.setScalar(tall/size);hold.add(inner);hold.visible=false;scene.add(hold);
  pets[n]={n,part,o,hold,inner,x:0,y:0,ry:0,sq:0,size:1,blink:2,shut:0,shadow:blob()};console.log("PET",n,size,Object.keys(part).join(","))}
const rot=(p,q,x=0,y=0,z=0)=>{const m=p.part[q];if(m)m.rotation.set(x,y,z)};
/* the companion */
const elli=await loadBody({id:"elli",body:"/companions/sample.vrm"},[]);elli.vrm.scene.rotation.y=elli.v0?PI:0;const stand=new T.Group();stand.add(elli.vrm.scene);scene.add(stand);const mix=new T.AnimationMixer(elli.vrm.scene);const eShadow=blob();
const rest={leftHand:[.14,-.95,.1],rightHand:[-.14,-.95,.1],chest:[0,0,0],head:[0,0,0],hips:[0,0,0],pelvis:[0,0,0],fists:.15};
const lips={rightHand:[.3,.3,.42],fists:.75,head:[2,-8,0],chest:[-3,0,0]},crouch={hips:[0,-.3,0],chest:[18,-14,0],head:[2,-22,0],leftHand:[.1,-.7,.45],rightHand:[-.35,-.65,.4]},wave={leftHand:[.45,.55,.2],head:[0,-8,8],fists:0};
const T0={kid1:.8,a:3.1,w1:5.9,come:6.9,land:11.3,b:11.5,lesson:14.6,right:18.2,back:20.2,kid2:21,c:23.4,go:25.6,kid3:27.3,d:29.3,w2:32.3,nova:33.3,settle:38.2,e:38.3,end:42};
const moves=[{at:0,...rest},{at:3,...rest},{at:3.5,...rest,leftHand:[.35,-.1,.35],head:[0,-10,8]},{at:5,...rest,leftHand:[.35,-.1,.35],head:[0,10,-6]},{at:5.6,...rest,...lips},{at:7,...rest,...lips,chest:[-6,0,0]},{at:7.6,...rest,head:[0,-35,0],chest:[0,-12,0]},{at:10.6,...rest,head:[6,-30,0],chest:[0,-12,0]},{at:11.5,...rest,...crouch},{at:13.4,...rest,...crouch,rightHand:[-.5,-.45,.45]},{at:14.2,...rest},{at:20.8,...rest},{at:22.8,...rest},{at:23.6,...rest,...wave},{at:24.1,...rest,...wave,leftHand:[.25,.62,.2]},{at:24.6,...rest,...wave},{at:25.1,...rest,...wave,leftHand:[.25,.62,.2]},{at:25.6,...rest,...wave},{at:26.6,...rest,...wave,head:[-16,-20,0]},{at:27.3,...rest},{at:29.2,...rest},{at:29.8,...rest,leftHand:[.2,-.15,.4],head:[0,8,10]},{at:31.4,...rest,leftHand:[.2,-.15,.4],head:[0,-8,-6]},{at:32.1,...rest,...lips,chest:[6,0,0]},{at:33.4,...rest,...lips,chest:[-12,0,0],head:[-8,-8,0]},{at:34,...rest,head:[-14,-38,0],chest:[-6,-10,0]},{at:36,...rest,head:[-18,10,0],chest:[-8,0,0]},{at:38.2,...rest,head:[-6,-26,0]},{at:38.8,...rest,leftHand:[.55,.5,.25],rightHand:[-.55,.5,.25],head:[-4,-18,0],fists:0},{at:40.3,...rest,leftHand:[.5,.3,.3],rightHand:[-.5,.3,.3],head:[0,-18,6],fists:0},{at:41,...rest,head:[0,-20,4]},{at:43,...rest}];
mix.clipAction(bakeDance({id:"pet-call",for:"elli",style:"",why:"",bpm:60,beat:{},moves},elli.vrm)).play();
const face=elli.vrm.expressionManager;
/* sounds */
const AC=getSharedAudioContext();let OUT=null;const clips={};if(AC){await AC.resume();OUT=AC.createGain();OUT.gain.value=.6;OUT.connect(sfxOutput(AC));await Promise.all(["a","b","c","d","e"].map(async id=>{clips[id]=await AC.decodeAudioData(await (await fetch(`/lab-tmp/${id}.mp3`)).arrayBuffer())}))}
let mouth=0;const lip=AC&&AC.createAnalyser();const speak=id=>{if(!AC)return;const s=AC.createBufferSource(),g=AC.createGain();s.buffer=clips[id];g.gain.value=1.1;s.connect(g);g.connect(lip);g.connect(sfxOutput(AC));s.start();mouth=clips[id].duration};
function whistle(big){if(!AC)return;const t=AC.currentTime+.02,o=AC.createOscillator(),g=AC.createGain(),l=AC.createOscillator(),h=AC.createGain(),n=AC.createBufferSource(),b=AC.createBiquadFilter(),ng=AC.createGain(),d=AC.createDelay(1),fb=AC.createGain(),K=big?1.25:1;
  const f=big?[[0,1500],[.16,2300],[.3,2250],[.34,1500],[.5,2750],[1,2650],[1.25,1900]]:[[0,1350],[.2,2050],[.38,2000],[.42,1500],[.62,2400],[.85,2350]];f.forEach(([a,x],i)=>i?o.frequency.exponentialRampToValueAtTime(x,t+a):o.frequency.setValueAtTime(x,t));
  const len=f.at(-1)[0];g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(.3*K,t+.05);g.gain.setValueAtTime(.3*K,t+f[2][0]);g.gain.exponentialRampToValueAtTime(.05,t+f[3][0]);g.gain.exponentialRampToValueAtTime(.34*K,t+f[3][0]+.08);g.gain.exponentialRampToValueAtTime(.0001,t+len+.1);
  l.frequency.value=6;h.gain.value=14;l.connect(h);h.connect(o.detune);const buf=AC.createBuffer(1,AC.sampleRate*1.5,AC.sampleRate),q=buf.getChannelData(0);for(let i=0;i<q.length;i++)q[i]=random()*2-1;n.buffer=buf;b.type="bandpass";b.frequency.value=2200;b.Q.value=2;ng.gain.value=.08;n.connect(b);b.connect(ng);ng.connect(g);
  o.connect(g);d.delayTime.value=.19;fb.gain.value=.32;g.connect(OUT);g.connect(d);d.connect(fb);fb.connect(d);d.connect(OUT);o.start(t);l.start(t);n.start(t);o.stop(t+len+.15);l.stop(t+len+.15);n.stop(t+len+.15);setTimeout(()=>fb.disconnect(),3000)}
const chirp=(n,m=1.1)=>AC&&VOICE[n](AC,OUT,AC.currentTime+.01,m),ding=(a,d=.3,v=.2)=>AC&&a.forEach((f,i)=>tone(AC,OUT,AC.currentTime+.01+i*.08,{type:"triangle",f:[f],d,v,a:.005})),boing=i=>AC&&tone(AC,OUT,AC.currentTime+.01,{f:[300+i*45,620+i*70],d:.16,v:.28,a:.005}),pop=()=>AC&&tone(AC,OUT,AC.currentTime+.01,{f:[260,900],d:.1,v:.3,a:.003});
/* where Lumi goes: over the books, then to her friend */
const HOPS=[[-70,520],[158,560],[285,345],[420,500],[600,360],[735,560],[860,625],[965,655]],HOME=HOPS.at(-1);const ELLI=[1120,690],spot=(list,u)=>{const i=min(list.length-2,Math.floor(u)),f=min(1,u-i),[a,b]=[list[i],list[i+1]];return{i,f,x:lerp(a[0],b[0],f),y:lerp(a[1],b[1],f)}};
const kid=(text)=>{$("#kid").textContent=text;$("#kid").classList.add("on");setTimeout(()=>$("#kid").classList.remove("on"),2200);pop()};
const L=pets.lumipuff,N=pets.starwhal,pink=["#ff9cc6","#ffe08a","#fff"],cue=[
 [T0.kid1,()=>kid("Elli, call Lumi!")],[T0.a,()=>speak("a")],[T0.w1,()=>whistle(false)],[T0.come-.1,()=>chirp("lumipuff",1.2)],[T0.land,()=>{chirp("lumipuff",1.25);burst(heart,X(HOME[0]),Y(HOME[1]-130),12,["#ff5f93","#ff9cc6"],.9,{g:.3})}],[T0.b,()=>speak("b")],
 [T0.lesson,()=>{$("#lesson").classList.add("on")}],[T0.right,()=>{$("#right").classList.add("yes");ding([784,988,1175])}],[T0.right+.25,()=>{chirp("lumipuff");burst(star,L.x,L.y+.8,16,pink,1.1)}],[T0.back,()=>$("#lesson").classList.remove("on")],
 [T0.kid2,()=>kid("Bye, Lumi!")],[T0.c,()=>speak("c")],[T0.go,()=>{chirp("lumipuff",1.1);ding([1319,1047,880,659],.5,.14)}],[T0.go+1.15,()=>burst(star,L.x,L.y+.3,26,pink,1.4)],
 [T0.kid3,()=>kid("Now call Nova!")],[T0.d,()=>speak("d")],[T0.w2,()=>{whistle(true);$("#dusk").style.opacity=.5}],[T0.nova-.1,()=>chirp("starwhal",.72)],[T0.nova+2.6,()=>chirp("starwhal",1.25)],[T0.settle-.5,()=>{$("#dusk").style.opacity=0}],[T0.e,()=>speak("e")],[T0.settle+1.3,()=>{chirp("starwhal",1.1);burst(heart,N.x,N.y+.8,12,["#9fe6ff","#ff9df0"],.9,{g:.3})}]];
let lastHop=-1;
function lumi(t,dt){const p=L,P=p.part;p.hold.visible=t>T0.come&&t<T0.go+1.2;if(!p.hold.visible){p.shadow.visible=false;return}let h=0,mv=0,sq=.015*sin(t*3),z=0,sleep=0,ground,u;p.size=1;
  if(t<T0.land){u=(t-T0.come)/(T0.land-T0.come)*(HOPS.length-1);const s=spot(HOPS,u);h=sin(s.f*PI)*.62;mv=1;p.x=X(s.x);ground=Y(s.y);p.y=ground+h;const dir=HOPS[s.i+1][0]-HOPS[s.i][0];p.ry=lerp(p.ry,dir>0?1.15:-1.15,min(1,dt*9));sq=s.f<.14?-.24*(1-s.f/.14):s.f>.9?-.2*(s.f-.9)/.1:.14*sin(s.f*PI);if(s.i!==lastHop){lastHop=s.i;if(s.i>0){boing(s.i);burst(star,p.x,ground+.05,7,pink,.7,{s:.07})}}if(random()<dt*26)bit(star,p.x-.15,p.y+.3+rnd(-.1,.1),{s:.08,c:pink[random()*3|0],life:.7,g:-.3})}
  else{ground=Y(HOME[1]);p.x=X(HOME[0]);p.ry=lerp(p.ry,.5,min(1,dt*4));const e=t-T0.land;
    if(e<1.5){p.ry=.5+2*PI*S(0,1,e/1.2);h=abs(sin(e*PI/.75))*.35}
    if(t>T0.lesson+.2&&t<T0.back+.3){const m=S(T0.lesson+.3,T0.lesson+1.1,t),wake=t>T0.right&&t<T0.right+1.4;p.x=lerp(X(HOME[0]),X(925),m);ground=lerp(Y(HOME[1]),Y(640),m);h=sin(m*PI)*.5*(t<T0.lesson+1.2);sleep=m>=1&&!wake?S(T0.lesson+1.2,T0.lesson+1.9,t):0;if(wake)h=abs(sin((t-T0.right)*PI/.7))*.3;if(sleep>.9&&random()<dt*.9)bit(soft,p.x+.2,ground+.5,{vx:.1,vy:.3,s:.1,c:"#b9a8ff",life:1.6})}
    if(t>T0.c&&t<T0.go)h=abs(sin((t-T0.c)*PI/.55))*.18;
    if(t>T0.go){const q=(t-T0.go)/1.2;p.ry=.5+q*9;h=.2+q*q*1.9;p.size=1-.92*S(.45,1,q);if(random()<dt*40)bit(star,p.x+rnd(-.3,.3),ground+h+rnd(0,.5),{s:.09,c:pink[random()*3|0],life:.7,vy:-.2})}
    p.y=ground+h}
  const f=t*8;rot(p,"earL",mv*(.6-h)+.06*sin(t*3)+sleep*.3,0,-.08-.1*sin(t*2.3)-sleep*.5);rot(p,"earR",mv*(.6-h)+.06*sin(t*3)+sleep*.3,0,.08+.1*sin(t*2.3)+sleep*.5);rot(p,"legBL",h*1.3);rot(p,"legBR",h*1.3);rot(p,"legFL",-h*1.2);rot(p,"legFR",-h*1.2);rot(p,"tail",0,.3*sin(f),0);sq-=sleep*.14+sleep*.03*sin(t*1.9);
  p.hold.position.set(p.x,p.y,0);p.hold.rotation.set(mv?-.12*cos(h*3):0,p.ry,0);p.hold.scale.set(p.size*(1-sq*.7),p.size*(1+sq),p.size*(1-sq*.7));shut(p,dt,sleep>.5);p.shadow.visible=true;p.shadow.position.set(p.x,ground+.02,-.05);p.shadow.scale.set(.62*p.size*(1-h*.35),.16*(1-h*.35),1)}
function shut(p,dt,zz){p.blink-=dt;if(p.blink<-.13)p.blink=rnd(1.6,4);for(const q of ["eyeL","eyeR"])if(p.part[q])p.part[q].scale.y=lerp(p.part[q].scale.y,zz||p.blink<0?.07:1,min(1,dt*26))}
const SWIM=new T.CatmullRomCurve3([[-420,560],[150,420],[520,300],[900,310],[1130,215],[960,110],[640,250],[700,430],[930,470]].map(([x,y],i)=>V(X(x),Y(y),[2.2,2.4,2,1,.4,-.6,-.4,.2,.1][i])));
function nova(t,dt){const p=N;p.hold.visible=t>T0.nova;p.shadow.visible=false;if(!p.hold.visible)return;const u=S(0,1,(t-T0.nova)/(T0.settle-T0.nova)),q=min(1,.35*((t-T0.nova)/(T0.settle-T0.nova))+.65*u),at=SWIM.getPointAt(q),to=SWIM.getTangentAt(q),done=S(.9,1,q);
  const e=max(0,t-T0.settle);p.x=at.x;p.y=at.y+.05*sin(t*2)*(1+done);const ry=lerp(to.x>0?PI/2-.25:-PI/2+.25,.45,done);p.ry=lerp(p.ry||PI/2-.25,ry,min(1,dt*5));const size=lerp(1.9,.85,S(.25,.9,q)),spin=e>1.2&&e<2.2?2*PI*S(1.2,2.2,e):0;
  p.hold.position.set(p.x,p.y,at.z);p.hold.rotation.set(-to.y*.75*(1-done),p.ry+spin,.06*sin(t*1.7),"YXZ");p.hold.scale.setScalar(size);rot(p,"finL",0,.25*sin(t*3),.5*sin(t*3.4)-.1);rot(p,"finR",0,-.25*sin(t*3),-.5*sin(t*3.4)+.1);rot(p,"tail",.45*sin(t*4.6));shut(p,dt,false);
  if(q<1&&random()<dt*75)bit(random()<.5?star:soft,p.x+rnd(-.35,.35)*size,p.y+.3*size+rnd(-.3,.3)*size,{z:at.z-.2,s:rnd(.06,.16)*size,c:["#ffe98a","#ff9df0","#9fe6ff"][random()*3|0],life:rnd(.9,1.9),vy:-.15})}
let t=0,next=0;const buf=new Uint8Array(256);
function step(dt){t+=dt;U.time.value=t;while(next<cue.length&&t>=cue[next][0])cue[next++][1]();lumi(t,dt);nova(t,dt);mix.setTime(min(t,42.9));
  stand.position.set(X(ELLI[0]),Y(ELLI[1]),0);eShadow.position.set(X(ELLI[0]),Y(ELLI[1])+.02,-.05);eShadow.scale.set(.8,.18,1);
  let loud=0;if(mouth>0&&lip){mouth-=dt;lip.getByteTimeDomainData(buf);for(const v of buf)loud=max(loud,abs(v-128)/128)}const pout=(t>5.5&&t<7)||(t>32&&t<33.5);face?.setValue("aa",mouth>0?min(.85,loud*2.2):0);face?.setValue("ou",pout?.9:0);face?.setValue("happy",(t>11.3&&t<14)||t>38.2?.7:0);const bl=t%3.7<.13?1:0;face?.setValue("blink",bl&&!(t>11.3&&t<14)?1:0);elli.vrm.update(dt);
  for(let i=bits.length;i--;){const s=bits[i],q=s.userData;q.t+=dt;if(q.t>q.life){scene.remove(s);s.material.dispose();bits.splice(i,1);continue}q.vy+=q.g*dt;s.position.x+=q.vx*dt;s.position.y+=q.vy*dt;const e=q.t/q.life;s.scale.setScalar(q.s*min(1,e*8)*(1-e*.6));s.material.opacity=1-S(.5,1,e);s.material.rotation+=dt*2}}
const at=Number(new URLSearchParams(location.search).get("at")||0);if(at){while(t<at)step(1/30)}
let was=0;window.__go=()=>{t=0;next=0;was=performance.now();R.setAnimationLoop(now=>{const dt=min(.05,(now-was)/1000);was=now;if(dt>0)step(dt);R.render(scene,cam);window.__t=t})};
step(1/60);R.render(scene,cam);window.__ready=true;if(!at&&!new URLSearchParams(location.search).has("wait"))window.__go();
