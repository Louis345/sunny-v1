const $=s=>document.querySelector(s);
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const rnd=(a,b)=>a+Math.random()*(b-a);
const lerp=(a,b,k)=>a+(b-a)*k;
function shuffle(a){a=a.slice();for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));const t=a[i];a[i]=a[j];a[j]=t;}return a;}
function ev(name,p){try{const S=window.SunnyEvidence;if(S&&typeof S[name]==='function')S[name](p||{});}catch(e){console.warn('evidence',e);}}
let started=false,topPick=null;

/* ---------- data ---------- */
const BUILT_ORDER=['pardon','carnivore','charge','dormant'];
const BUILT={
  pardon:{face:'👻',cue:'cue-pardon',cueIcon:'✋🐝',pattern:'par_on',ctx:[{v:'ctx-pardon-1',pic:'💥🙇'},{v:'ctx-pardon-2',pic:'😳🥤'},{v:'ctx-pardon-3',pic:'🌝🙇'}]},
  carnivore:{face:'👾',cue:'cue-carnivore',cueIcon:'👏👏👏',pattern:'car__vore',ctx:[{v:'ctx-carnivore-1',pic:'🍖😋'},{v:'ctx-carnivore-2',pic:'🦷🍖'},{v:'ctx-carnivore-3',pic:'👃🥓'}]},
  charge:{face:'🤖',cue:'cue-charge',cueIcon:'🤧✋',pattern:'__arg_',ctx:[{v:'ctx-charge-1',pic:'🔋⚡'},{v:'ctx-charge-2',pic:'🌩️🤖'},{v:'ctx-charge-3',pic:'🔦🔋'}]},
  dormant:{face:'🌋',cue:'cue-dormant',cueIcon:'🥱',pattern:'d__m_nt',ctx:[{v:'ctx-dormant-1',pic:'🌋💤'},{v:'ctx-dormant-2',pic:'💯💤'},{v:'ctx-dormant-3',pic:'🌋⏰'}]}
};
// The board's words (window.SUNNY_GAME_CONFIG via the library bridge) replace the built-in four when present.
// A word with recorded lines keeps them; any other word's lines are said by the companion from TEXT (no recording is faked).
const SL=window.SunnyLibrary||{hasItems:false,items:[],spellingWords:()=>[],pictures:()=>['⭐❓','✨❓']};
const TEXT={};
const FACES=['👻','👾','🤖','🌋'];
const SPIRIT_OF={};
let ORDER=BUILT_ORDER.slice();const WORDS=Object.assign({},BUILT);
if(SL.hasItems){
  ORDER=[];for(const k of Object.keys(WORDS))delete WORDS[k];
  SL.spellingWords().forEach(({word,sentence,pics},i)=>{
    if(WORDS[word])return;ORDER.push(word);SPIRIT_OF[word]=BUILT[word]?word:BUILT_ORDER[i%BUILT_ORDER.length];
    if(BUILT[word]){WORDS[word]=BUILT[word];return;}
    const pattern=word[0]+word.slice(1).replace(/[aeiou]/g,'_');
    WORDS[word]={face:FACES[i%FACES.length],cue:'cue-'+word,cueIcon:'👂',pattern,ctx:[1,2,3].map(k=>({v:'ctx-'+word+'-'+k,pic:pics[(k-1)%pics.length]}))};
    const ctx=sentence?sentence+' Your word is '+word+'.':'Your word is '+word+'.';
    Object.assign(TEXT,{['word-'+word]:word+'.',['ctx-'+word+'-1']:ctx,['ctx-'+word+'-2']:ctx,['ctx-'+word+'-3']:ctx,['cue-'+word]:'Say it slowly. '+word+'. Listen to every sound, in order.'});
  });
}else for(const w of ORDER)SPIRIT_OF[w]=w;
console.log(' 🎮 [spirit-toast] [content] ['+(SL.hasItems?'items='+ORDER.length:'built-in')+']');
const JP={sugoi:'すごい!',yatta:'やったー!',oishii:'おいしい!',arigato:'ありがとう!'};
const JP_ORDER=['sugoi','yatta','oishii','arigato'];
const TOPS=['🍓','🍯','⭐','🍌','🫐','🍫','🍦','🌸'];
const VOICE=['intro','go','hint-1','hint-2','hint-3','hint-3b','kind','look','praise-own','praise-care','praise-fix','shower','comeback','comeback-win','topping','finish'];
for(const w of ORDER.filter(w=>BUILT[w])){VOICE.push('word-'+w,'cue-'+w,'ctx-'+w+'-1','ctx-'+w+'-2','ctx-'+w+'-3');}
for(const j of JP_ORDER)VOICE.push('jp-'+j);
const CUSTOM={music:'cart-music',buzz:'buzz-d',puff:'puff-t',sizzle:'sizzle-flip',syrup:'syrup-pour',drop:'drop-pop',arrive:'spirit-arrive',oops:'soft-oops',chomp:'chomp',moonwake:'moon-wake'};
const LIB={pop:'hit_pop.wav',tick:'tick.mp3',correct:'correct.mp3',combo:'combo.wav',coin:'coin.mp3',fanfare:'fanfare.mp3',legendary:'legendary.mp3',riser:'riser.mp3',complete:'complete_fanfare.wav',onfire:'on_fire.wav',thunk:'miss_thunk.wav'};
const FALLBACK={sizzle:'pop',syrup:'coin',drop:'pop',oops:'thunk',chomp:'pop',moonwake:'legendary'};

/* ---------- save ---------- */
const SAVE_KEY=SL.saveKey?.('sunny.midnightSpiritToast.ila.v1')??'sunny.midnightSpiritToast.ila.v1';
let save={runs:0,best:0,glow:{},jp:['sugoi'],top:null,tops:[]};
try{const s=JSON.parse(localStorage.getItem(SAVE_KEY)||'null');if(s&&typeof s==='object')save=Object.assign(save,s);}catch(e){}
save.glow=Object.assign({pardon:0,carnivore:0,charge:0,dormant:0},save.glow||{});
if(!Array.isArray(save.jp)||!save.jp.length)save.jp=['sugoi'];
if(!Array.isArray(save.tops))save.tops=[];
function persist(){try{localStorage.setItem(SAVE_KEY,JSON.stringify(save));}catch(e){}}
function stageOf(w){const g=save.glow[w]||0;return g>=9?3:g>=5?2:g>=2?1:0;}

/* ---------- dom ---------- */
const elTitle=$('#title'),elStart=$('#start'),elPanel=$('#panel'),elTiles=$('#tiles'),elGuide=$('#guide'),elKeys=$('#keys'),elSend=$('#send'),elGo=$('#go'),
 elBubble=$('#bubble'),elE=$('#ebub'),elChips=$('#chips'),elJar=$('#jar'),elJarN=$('#jarN'),elToastN=$('#toastN'),elShower=$('#shower'),elTop=$('#toppick'),elFinish=$('#finish'),elBanner=$('#banner'),elWarm=$('#warm');
const keyEls={};
['qwertyuiop','asdfghjkl','zxcvbnm'].forEach((r,i)=>{
  const row=document.createElement('div');row.className='krow';
  for(const ch of r){const b=document.createElement('button');b.className='key'+(ch==='d'?' bee':ch==='t'?' air':'');b.dataset.k=ch;b.textContent=ch;b.tabIndex=-1;row.appendChild(b);keyEls[ch]=b;}
  if(i===2){const b=document.createElement('button');b.className='key back';b.dataset.k='back';b.textContent='⌫';b.tabIndex=-1;row.appendChild(b);keyEls.back=b;}
  elKeys.appendChild(row);
});
const chipEls={};
for(const w of ORDER){const c=document.createElement('div');c.className='chip';c.innerHTML='<span class="cf">'+WORDS[w].face+'</span><span class="pips"><i class="pip own">★</i><i class="pip help">✦</i></span>';elChips.appendChild(c);chipEls[w]=c;}
function addPip(w,kind){const s=document.createElement('i');s.className='pip '+kind;s.textContent=kind==='own'?'★':kind==='help'?'✦':'•';chipEls[w].querySelector('.pips').appendChild(s);}
function hudActive(w){for(const k of ORDER)chipEls[k].classList.toggle('act',k===w);}
if(save.runs>0){let h='';for(const id of JP_ORDER)h+=save.jp.includes(id)?'<span class="st">'+JP[id]+'</span>':'<span class="st lk">?</span>';
  h+='<span class="st gold">🍞'+(save.top||'')+'</span><span class="st gold">★ '+(save.best||0)+'</span>';$('#shelf').innerHTML=h;}

/* pre-draw every emoji size, font and UI layer once behind the loading screen */
(function warmUp(){
  let pics='',faces='',cues='';
  for(const w of ORDER){faces+=WORDS[w].face;cues+=WORDS[w].cueIcon;for(const c of WORDS[w].ctx)pics+=c.pic;}
  const jp=JP_ORDER.map(k=>JP[k]).join('');
  const sets=[[13,'✋GO!','Baloo 2',800],[8.4,TOPS.slice(0,4).join(''),'Baloo 2',600],[6,'🍯🍓⭐','Baloo 2',600],[5.8,'⭐🍓','Baloo 2',600],[5.4,'🌝','Baloo 2',800],
    [5.2,'🔊👀⭐','Baloo 2',600],[5,'🥊🏆↻REMATCH!COMEBACK!','Baloo 2',800],[4.6,pics+'🪙0123456789','Baloo 2',800],[3.6,faces+'abcdefghijklmnopqrstuvwxyz','Lexend',700],
    [3.4,'👂🤔🎉🔍✨🍞'+cues+TOPS.join('')+jp,'Baloo 2',800],[3,'abcdefghijklmnopqrstuvwxyz⌫','Lexend',700],[2.6,faces+'🍯🍞0123456789','Lexend',700],[2.3,jp+'?','Baloo 2',600],[2,'🐝💨⭐·★✦•','Baloo 2',600]];
  let h='';for(const s of sets)h+='<span style="font:'+s[3]+' '+s[0]+'rem \''+s[2]+'\',sans-serif">'+s[1]+'</span> ';
  elWarm.innerHTML=h;
  elTiles.innerHTML='<div class="tile f">a</div><div class="tile f scan">b</div><div class="tile f gold">c</div><div class="tile e cur"></div>';
  elGuide.innerHTML='<div class="gt">a</div><div class="gt b"></div><div class="gt h">c</div><div class="gt au">d</div>';
  try{if(document.fonts&&document.fonts.load){document.fonts.load('700 20px Lexend');document.fonts.load('500 20px Lexend');document.fonts.load('800 20px "Baloo 2"');document.fonts.load('600 20px "Baloo 2"');}}catch(e){}
})();
function endWarm(){
  elWarm.remove();elTiles.innerHTML='';elGuide.innerHTML='';elPanel.classList.remove('up');elChips.classList.add('off');elJar.classList.add('off');
  elBubble.classList.add('off');elE.classList.add('off');elBanner.classList.remove('show');elGo.className='';elGo.textContent='';
  for(const w of ORDER)chipEls[w].querySelector('.pips').innerHTML='';
  for(const d of drops){d.el.className='drop';d.el.innerHTML='';}
}

/* ---------- audio ---------- */
let AC=null,gMusic=null,gSfx=null,gVoice=null;const buf={};
try{AC=new (window.AudioContext||window.webkitAudioContext)();
  gMusic=AC.createGain();gMusic.gain.value=.28;gMusic.connect(AC.destination);
  gSfx=AC.createGain();gSfx.gain.value=.8;gSfx.connect(AC.destination);
  gVoice=AC.createGain();gVoice.gain.value=1.15;gVoice.connect(AC.destination);
}catch(e){AC=null;}
async function loadBuf(key,url){
  if(!AC)return;
  try{const r=await fetch(url);if(!r.ok)throw new Error('http');const ab=await r.arrayBuffer();
    buf[key]=await new Promise((res,rej)=>{try{const p=AC.decodeAudioData(ab,res,rej);if(p&&p.catch)p.catch(rej);}catch(e){rej(e);}});
  }catch(e){buf[key]=null;}
}
async function loadAllAudio(){
  const jobs=[];
  for(const id of VOICE)jobs.push(loadBuf('v:'+id,'assets/voice/'+id+'.mp3'));
  for(const k in CUSTOM)jobs.push(loadBuf(k,'assets/sfx/'+CUSTOM[k]+'.mp3'));
  for(const k in LIB)jobs.push(loadBuf(k,'/a3d/sfx/'+LIB[k]));
  await Promise.all(jobs);
  if(!buf.music)await loadBuf('music','/a3d/sfx/music-loop.mp3');
}
function sfx(key,vol=1,rate=1){
  if(!AC||!started)return;let b=buf[key];if(!b&&FALLBACK[key])b=buf[FALLBACK[key]];if(!b)return;
  try{const s=AC.createBufferSource();s.buffer=b;s.playbackRate.value=rate;const g=AC.createGain();g.gain.value=vol;s.connect(g);g.connect(gSfx);s.start();}catch(e){}
}
const has=id=>!!buf['v:'+id]||!!TEXT[id];
let voiceSrc=null;
function stopVoice(){const s=voiceSrc;voiceSrc=null;if(s){try{s.stop();}catch(e){}}}
function say(id){
  return new Promise(res=>{
    stopVoice();const b=buf['v:'+id];
    if(!b&&TEXT[id]&&SL.speak){SL.speak(TEXT[id],{reason:'library_game_word',word:typing&&typing.word}).then(res);return;}
    if(!AC||!b){setTimeout(res,450);return;}
    try{const s=AC.createBufferSource();s.buffer=b;s.connect(gVoice);let done=false;
      const fin=()=>{if(done)return;done=true;if(voiceSrc===s)voiceSrc=null;res();};
      s.onended=fin;setTimeout(fin,b.duration*1000+500);voiceSrc=s;s.start();
    }catch(e){res();}
  });
}
let musicOn=false;
function startMusic(){if(musicOn||!AC||!buf.music)return;musicOn=true;try{const s=AC.createBufferSource();s.buffer=buf.music;s.loop=true;s.connect(gMusic);s.start();}catch(e){}}
function duck(on){if(!AC)return;try{gMusic.gain.setTargetAtTime(on?.09:.28,AC.currentTime,.25);}catch(e){}}

/* ---------- 3D world ---------- */
const hook={sfx,talking:()=>voiceSrc!==null,cancelled:false};
function stubG(){const n=()=>{};const p=()=>Promise.resolve();
  return{frame:n,setCam:n,spiritEnter:n,spiritLeave:p,spiritAct:n,elli:n,face:n,flash:n,addToast:p,moonWake:p,feedMoon:p,project:()=>null,resize:n};}
let G=stubG();

async function init3D(hook){
  const THREE=await import('three');
  const mods=await Promise.all([import('three/addons/loaders/GLTFLoader.js'),import('three/addons/loaders/FBXLoader.js'),
    import('three/addons/postprocessing/EffectComposer.js'),import('three/addons/postprocessing/RenderPass.js'),
    import('three/addons/postprocessing/UnrealBloomPass.js'),import('three/addons/postprocessing/OutputPass.js'),import('@pixiv/three-vrm')]);
  const {GLTFLoader}=mods[0],{FBXLoader}=mods[1],{EffectComposer}=mods[2],{RenderPass}=mods[3],{UnrealBloomPass}=mods[4],{OutputPass}=mods[5],{VRMLoaderPlugin,VRMUtils}=mods[6];
  const renderer=new THREE.WebGLRenderer({antialias:true,powerPreference:'high-performance'});
  const PR=1.25;renderer.setPixelRatio(PR);renderer.setSize(innerWidth,innerHeight);
  renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFShadowMap;
  renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=.85;
  const scene=new THREE.Scene();scene.background=new THREE.Color(0x0b1026);scene.fog=new THREE.Fog(0x0b1026,10,30);
  const camera=new THREE.PerspectiveCamera(34,innerWidth/innerHeight,.1,80);
  const composer=new EffectComposer(renderer,new THREE.WebGLRenderTarget(1,1,{type:THREE.HalfFloatType,samples:2}));
  composer.setPixelRatio(PR);composer.setSize(innerWidth,innerHeight);
  composer.addPass(new RenderPass(scene,camera));composer.addPass(new UnrealBloomPass(new THREE.Vector2(innerWidth,innerHeight),.45,.45,.92));composer.addPass(new OutputPass());

  /* lights (all created now, never added later) */
  scene.add(new THREE.HemisphereLight(0x9fb4ff,0x1a2030,1.0));
  const sun=new THREE.DirectionalLight(0xcfd8ff,2.3);sun.position.set(3,6,5);sun.castShadow=true;
  sun.shadow.mapSize.set(1024,1024);const sc=sun.shadow.camera;sc.left=-4;sc.right=4;sc.top=4;sc.bottom=-4;sc.near=.5;sc.far=20;sun.shadow.bias=-.0005;scene.add(sun);
  const warm=new THREE.PointLight(0xffa040,1.6,3.5,2);warm.position.set(-.2,1.5,.3);scene.add(warm);
  const spell=new THREE.PointLight(0xffe08a,0,6,2);spell.position.set(1.45,1.3,1.1);scene.add(spell);

  const M=(c,o)=>new THREE.MeshStandardMaterial(Object.assign({color:c,roughness:.8,metalness:0},o||{}));
  function add(geo,mat,p,parent,shadow){const m=new THREE.Mesh(geo,mat);m.position.set(p[0],p[1],p[2]);const s=shadow!==false;m.castShadow=s;m.receiveShadow=s;(parent||scene).add(m);return m;}
  const sph=(r,w,h)=>new THREE.SphereGeometry(r,w||16,h||12);
  const matWhite=M(0xffffff,{roughness:.5}),matBlack=M(0x15131c,{roughness:.4}),matPink=M(0xff9bb5),
        matGold=M(0xffd24a,{emissive:0xffb000,emissiveIntensity:2.2}),matDark=M(0x2b2b33,{roughness:.4,metalness:.5});

  /* ground, trees, mushrooms, stars */
  const ground=add(new THREE.CircleGeometry(18,48),M(0x1d2b3f),[0,0,0],scene,false);ground.rotation.x=-Math.PI/2;ground.receiveShadow=true;
  const clear=add(new THREE.CircleGeometry(3.4,40),M(0x2a3c55),[0,.006,0],scene,false);clear.rotation.x=-Math.PI/2;clear.receiveShadow=true;
  const treeMat=[M(0x15323a),M(0x1a3d40)],trunkMat=M(0x2a1f1a),eyeMat=new THREE.MeshBasicMaterial({color:0xfff2a0});
  const treeEyes=[];
  for(let i=0;i<18;i++){const a=lerp(-1.3,1.3,i/17)+rnd(-.04,.04),r=rnd(5,9.5),x=Math.sin(a)*r,z=-Math.cos(a)*r-.5,h=rnd(2.4,3.6),w=rnd(.75,1.15);
    if(Math.abs(x-.1224*(4.6-z))<2.3)continue; /* keep the Moon in clear sky */
    add(new THREE.ConeGeometry(w,h,7),treeMat[i%2],[x,h/2+.5,z]);add(new THREE.CylinderGeometry(.12,.15,.6,6),trunkMat,[x,.3,z]);
    if(i%3===1){const g=new THREE.Group();g.position.set(x,h*.45+.5,z+w*.62);add(sph(.05,8,6),eyeMat,[-.1,0,0],g,false);add(sph(.05,8,6),eyeMat,[.1,0,0],g,false);scene.add(g);treeEyes.push({g,ph:rnd(0,9)});}}
  const mush=[];
  [[-2.4,.9,0xff6fb5],[2.5,1.1,0x6fe8ff],[2.1,-1.3,0xff6fb5],[-2.1,-1.6,0x6fe8ff],[.9,-1.7,0xc38bff],[-.6,1.9,0xc38bff],[1.9,1.9,0xff6fb5]].forEach(q=>{
    add(new THREE.CylinderGeometry(.04,.05,.14,8),matWhite,[q[0],.07,q[1]]);
    const mt=M(q[2],{emissive:q[2],emissiveIntensity:1.5});add(new THREE.SphereGeometry(.12,12,8,0,Math.PI*2,0,Math.PI/2),mt,[q[0],.13,q[1]]);mush.push(mt);});
  const cv=document.createElement('canvas');cv.width=cv.height=64;const cx=cv.getContext('2d');const gr=cx.createRadialGradient(32,32,0,32,32,32);
  gr.addColorStop(0,'rgba(255,255,255,1)');gr.addColorStop(.4,'rgba(255,255,255,.6)');gr.addColorStop(1,'rgba(255,255,255,0)');cx.fillStyle=gr;cx.fillRect(0,0,64,64);
  const dotTex=new THREE.CanvasTexture(cv);
  {const n=220,p=new Float32Array(n*3);for(let i=0;i<n;i++){p[i*3]=rnd(-34,34);p[i*3+1]=rnd(2,18);p[i*3+2]=rnd(-30,-19);}
   const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.BufferAttribute(p,3));
   const st=new THREE.Points(g,new THREE.PointsMaterial({color:0xffffff,size:.14,fog:false}));st.frustumCulled=false;scene.add(st);}
  /* fireflies */
  const FN=36,fpos=new Float32Array(FN*3),fseed=[];for(let i=0;i<FN;i++)fseed.push([rnd(-3.5,3.5),rnd(.4,2.4),rnd(-3,1.5),rnd(.4,1.1),rnd(0,6.28)]);
  const fgeo=new THREE.BufferGeometry();fgeo.setAttribute('position',new THREE.BufferAttribute(fpos,3));
  const flies=new THREE.Points(fgeo,new THREE.PointsMaterial({map:dotTex,color:0xd8ff8a,size:.14,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending}));flies.frustumCulled=false;scene.add(flies);
  /* burst particles */
  const PN=140,ppos=new Float32Array(PN*3),pvel=new Float32Array(PN*3),pcol=new Float32Array(PN*3),pbase=new Float32Array(PN*3),plife=new Float32Array(PN);let pi=0;
  for(let i=0;i<PN;i++)ppos[i*3+1]=-50;
  const pgeo=new THREE.BufferGeometry();pgeo.setAttribute('position',new THREE.BufferAttribute(ppos,3));pgeo.setAttribute('color',new THREE.BufferAttribute(pcol,3));
  const parts=new THREE.Points(pgeo,new THREE.PointsMaterial({map:dotTex,size:.18,vertexColors:true,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending}));parts.frustumCulled=false;scene.add(parts);
  const tmpC=new THREE.Color();
  function burst(x,y,z,hex,n,sp){tmpC.setHex(hex);n=n||24;sp=sp||2.2;
    for(let k=0;k<n;k++){const i=pi;pi=(pi+1)%PN;const a=rnd(0,6.283),s=rnd(.3,1)*sp;
      ppos[i*3]=x;ppos[i*3+1]=y;ppos[i*3+2]=z;pvel[i*3]=Math.cos(a)*s;pvel[i*3+1]=rnd(.6,1.7)*sp*.7;pvel[i*3+2]=Math.sin(a)*s*.5;
      pbase[i*3]=tmpC.r*1.6;pbase[i*3+1]=tmpC.g*1.6;pbase[i*3+2]=tmpC.b*1.6;plife[i]=rnd(.6,1.1);}}

  /* moon spirit */
  const MOON={x:2.4,y:3.0,z:-15};
  const moon=new THREE.Group();moon.position.set(MOON.x,MOON.y,MOON.z);scene.add(moon);
  const B=(c)=>new THREE.MeshBasicMaterial({color:c,fog:false});
  add(sph(1.7,32,24),new THREE.MeshBasicMaterial({color:new THREE.Color(0xffedb0).multiplyScalar(1.15),fog:false}),[0,0,0],moon,false);
  const mFace=B(0x7a5a2a),moonShut=[],moonOpen=[];
  for(const s of [-1,1]){const c=add(new THREE.TorusGeometry(.22,.05,8,20,Math.PI),mFace,[s*.55,.18,1.6],moon,false);c.rotation.z=Math.PI;moonShut.push(c);
    const o=add(sph(.2),mFace,[s*.55,.15,1.6],moon,false);o.scale.setScalar(.001);moonOpen.push(o);
    add(new THREE.CircleGeometry(.2,16),B(0xffa8a0),[s*.95,-.25,1.42],moon,false);}
  const mMouth=add(new THREE.TorusGeometry(.2,.05,8,20,Math.PI),mFace,[0,-.4,1.62],moon,false);mMouth.rotation.z=Math.PI;
  moon.lookAt(0,1.5,4.6);

  /* cart */
  const cart=new THREE.Group();cart.position.set(-.3,0,-.2);scene.add(cart);
  add(new THREE.BoxGeometry(1.5,.62,.7),M(0x8a4f2a),[0,.47,0],cart);
  add(new THREE.BoxGeometry(1.62,.07,.82),M(0xd9a066),[0,.815,0],cart);
  const stA=M(0xff6b6b),stB=M(0xfff1d6);for(let i=0;i<5;i++)add(new THREE.BoxGeometry(.3,.5,.02),i%2?stB:stA,[-.6+.3*i,.47,.36],cart,false);
  for(const s of [-1,1]){const wh=add(new THREE.CylinderGeometry(.2,.2,.08,16),M(0x3a2a22),[s*.5,.2,.4],cart);wh.rotation.x=Math.PI/2;
    add(new THREE.CylinderGeometry(.025,.025,1,8),M(0x5b3a26),[s*.76,1.35,-.3],cart);}
  const bulbs=[];for(let i=0;i<7;i++){const t=i/6,c=[0xff7ab0,0xffe06a,0x7ae8ff][i%3],mt=M(c,{emissive:c,emissiveIntensity:2});
    add(sph(.045,10,8),mt,[lerp(-.76,.76,t),1.82-.2*(1-(2*t-1)*(2*t-1)),-.3],cart,false);bulbs.push(mt);}
  add(new THREE.CylinderGeometry(.3,.3,.05,24),matDark,[-.4,.875,0],cart);
  add(new THREE.CylinderGeometry(.06,.085,.24,12),M(0xd9821e,{emissive:0x8a4a00,emissiveIntensity:.5}),[.5,.97,.05],cart);
  add(new THREE.CylinderGeometry(.03,.03,.06,8),M(0xb03030),[.5,1.12,.05],cart,false);
  const crustM=M(0x9a5a1e,{roughness:.9}),breadM=M(0xf0b850,{roughness:.9});
  function slice(){const g=new THREE.Group();add(new THREE.BoxGeometry(.36,.04,.36),crustM,[0,0,0],g);add(new THREE.BoxGeometry(.3,.046,.3),breadM,[0,0,0],g,false);scene.add(g);return g;}
  const GR={x:-.7,y:.93,z:-.2},TW={x:.62,y:.565,z:.15};
  const active=slice();active.position.set(GR.x,GR.y,GR.z);
  add(new THREE.CylinderGeometry(.3,.34,.5,14),M(0x6b4a33),[TW.x,.25,TW.z]);add(new THREE.CylinderGeometry(.3,.26,.03,20),matWhite,[TW.x,.515,TW.z]);
  const slices=[];for(let i=0;i<26;i++){const s=slice();s.position.set(TW.x,TW.y+i*.05,TW.z);slices.push(s);}
  let towerN=0;

  /* tweens */
  const tweens=[];
  function tween(d,fn){return new Promise(res=>{tweens.push({t:0,d,fn,res});});}

  /* spirits */
  const HOME={x:1.45,y:.78,z:.3};
  function eyes(g,dx,y,z,r){const out=[];for(const s of [-1,1]){out.push(add(sph(r,14,10),matBlack,[s*dx,y,z],g,false));out.push(add(sph(r*.3,8,6),matWhite,[s*dx+r*.3,y+r*.35,z+r*.8],g,false));}return out;}
  function Spirit(build){const g=new THREE.Group();scene.add(g);
    const o={g,x:7,yoff:0,hop:0,stage:0,stars:[],reset(){},act(){},tick(){}};
    for(let i=0;i<3;i++)o.stars.push(add(new THREE.OctahedronGeometry(.06),matGold,[0,.6,0],g,false));
    build(o,g);return o;}
  const hop=(o,h,d)=>tween(d||.45,k=>{o.hop=Math.sin(k*Math.PI)*(h||.25);});
  const spirits={};
  spirits.pardon=Spirit((o,g)=>{
    const bm=M(0xf3f0ff,{emissive:0x7766cc,emissiveIntensity:.22,roughness:.55});
    const body=add(sph(.36,28,20),bm,[0,0,0],g);body.scale.set(1,.95,.92);
    const tail=add(new THREE.ConeGeometry(.21,.36,18),bm,[0,-.4,0],g);tail.rotation.x=Math.PI;
    add(sph(.085,14,10),matPink,[.13,.35,.06],g);
    const b1=add(new THREE.BoxGeometry(.13,.028,.02),matWhite,[.13,.385,.135],g,false);b1.rotation.z=.78;
    const b2=add(new THREE.BoxGeometry(.13,.028,.02),matWhite,[.13,.385,.135],g,false);b2.rotation.z=-.78;
    eyes(g,.13,.06,.3,.07);
    for(const s of [-1,1]){const c=add(sph(.05),matPink,[s*.23,-.04,.27],g,false);c.scale.z=.3;add(sph(.07),bm,[s*.37,-.05,.1],g);}
    const mo=add(new THREE.TorusGeometry(.05,.012,6,12,Math.PI),matBlack,[0,-.06,.335],g,false);mo.rotation.z=Math.PI;
    const bow=()=>tween(1.3,k=>{g.rotation.x=Math.abs(Math.sin(k*Math.PI*2))*.75;});
    o.reset=()=>{g.rotation.set(0,-.25,0);};
    o.act=kind=>{if(kind==='happy'){hop(o,.3);tween(.7,k=>{g.rotation.y=-.25+k*Math.PI*2;}).then(bow);}else bow();};
  });
  spirits.carnivore=Spirit((o,g)=>{
    const pm=M(0x8e5bd6,{roughness:.6}),pm2=M(0x6a3fb0);
    add(new THREE.SphereGeometry(.38,28,18,0,Math.PI*2,0,Math.PI*.55),pm,[0,0,0],g);
    const jp=new THREE.Group();jp.position.set(0,-.06,-.22);g.add(jp);
    add(new THREE.SphereGeometry(.38,28,18,0,Math.PI*2,Math.PI*.55,Math.PI*.45),pm,[0,.06,.22],jp);
    const disc=add(new THREE.CircleGeometry(.36,20),new THREE.MeshStandardMaterial({color:0x5a1030,side:THREE.DoubleSide}),[0,-.058,0],g,false);disc.rotation.x=-Math.PI/2;
    const tg=new THREE.ConeGeometry(.035,.09,8);
    for(let i=0;i<5;i++){const a=lerp(-.9,.9,i/4);const t=add(tg,matWhite,[Math.sin(a)*.34,-.1,Math.cos(a)*.34],g,false);t.rotation.x=Math.PI;}
    for(let i=0;i<4;i++){const a=lerp(-.7,.7,i/3);add(tg,matWhite,[Math.sin(a)*.33,.04,.22+Math.cos(a)*.33],jp,false);}
    eyes(g,.14,.2,.29,.08);
    for(const s of [-1,1]){add(new THREE.ConeGeometry(.06,.16,8),matGold,[s*.2,.4,0],g);add(sph(.09),pm2,[s*.15,-.4,.05],g);}
    const dr=new THREE.Group();dr.position.set(.5,-.02,.15);dr.rotation.z=.6;g.add(dr);
    add(new THREE.CylinderGeometry(.025,.025,.24,8),matWhite,[0,-.1,0],dr);add(sph(.11),M(0xa0522d),[0,.08,0],dr);add(sph(.04),matWhite,[0,-.23,0],dr,false);
    let ci=-1;
    const chomp=(n,gap,delay)=>{ci=-1;const tot=delay+n*gap;return tween(tot,k0=>{const tt=k0*tot-delay;if(tt<0||k0>=1){jp.rotation.x=.12;return;}
      jp.rotation.x=.12+Math.sin(((tt/gap)%1)*Math.PI)*.55;const idx=Math.floor(tt/gap);if(idx!==ci&&idx<n){ci=idx;hook.sfx('chomp',.5);}});};
    o.reset=()=>{g.rotation.set(0,-.3,0);jp.rotation.x=.12;};
    o.act=kind=>{if(kind==='cue')chomp(3,.75,1.6);else if(kind==='happy'){hop(o,.3);chomp(3,.25,0);}else chomp(2,.42,.2);};
  });
  spirits.charge=Spirit((o,g)=>{
    add(new THREE.BoxGeometry(.56,.5,.42),M(0x55c7d9,{roughness:.4,metalness:.3}),[0,0,0],g);
    for(const s of [-1,1]){add(new THREE.BoxGeometry(.4,.02,.07),matBlack,[0,.255,s*.08],g,false);add(new THREE.BoxGeometry(.14,.08,.2),matDark,[s*.15,-.29,.03],g);}
    add(new THREE.BoxGeometry(.3,.12,.05),breadM,[0,.3,.08],g);
    add(new THREE.BoxGeometry(.4,.2,.02),M(0x10202a),[0,.1,.215],g,false);
    const eyeM=new THREE.MeshStandardMaterial({color:0x111111,emissive:0x66ffee,emissiveIntensity:.4});
    for(const s of [-1,1])add(new THREE.BoxGeometry(.07,.07,.02),eyeM,[s*.09,.11,.23],g,false);
    add(new THREE.BoxGeometry(.34,.1,.02),matBlack,[0,-.12,.215],g,false);
    const segs=[];for(let i=0;i<3;i++){const mt=new THREE.MeshStandardMaterial({color:0x222222,emissive:0xff3030,emissiveIntensity:.2});add(new THREE.BoxGeometry(.085,.06,.025),mt,[-.1+i*.1,-.12,.225],g,false);segs.push(mt);}
    add(new THREE.CylinderGeometry(.012,.012,.16,6),matDark,[.2,.33,0],g,false);add(sph(.035),matGold,[.2,.42,0],g,false);
    let charge=0;
    o.reset=()=>{g.rotation.set(0,-.3,0);charge=0;};
    o.tick=t=>{for(let i=0;i<3;i++){const on=i<charge;segs[i].emissive.setHex(on?0x40ff70:0xff3030);segs[i].emissiveIntensity=on?2.2:(i===0?.5+.5*Math.sin(t*8):.12);}
      eyeM.emissiveIntensity=charge>=3?2.4:.4;g.rotation.z=charge?0:Math.sin(t*1.3)*.05;};
    o.act=kind=>{if(kind==='happy'){let last=0;tween(.9,k=>{const c=Math.min(3,Math.floor(k*3.999));if(c!==last){last=c;hook.sfx('tick',.4,1+c*.15);}charge=c;}).then(()=>hop(o,.3));}
      else tween(.6,k=>{g.rotation.z=Math.sin(k*Math.PI*6)*.08;});};
  });
  spirits.dormant=Spirit((o,g)=>{
    const body=new THREE.Group();g.add(body);
    add(new THREE.CylinderGeometry(.17,.42,.6,20),M(0x8a6a55),[0,0,0],body);
    add(new THREE.CylinderGeometry(.178,.222,.1,20),M(0xfff4e0),[0,.252,0],body,false);
    const lava=M(0x3a2a2a,{emissive:0xff6a00,emissiveIntensity:.15});add(new THREE.CylinderGeometry(.14,.14,.02,16),lava,[0,.306,0],body,false);
    const shut=[],open=eyes(body,.12,.03,.29,.055);open.forEach(m=>m.scale.setScalar(.001));
    for(const s of [-1,1]){const c=add(new THREE.TorusGeometry(.06,.014,6,12,Math.PI),matBlack,[s*.12,.03,.3],body,false);c.rotation.z=Math.PI;shut.push(c);
      const ch=add(sph(.045),matPink,[s*.2,-.07,.31],body,false);ch.scale.z=.3;add(new THREE.ConeGeometry(.06,.14,6),M(0x4fae5a),[s*.38,-.25,.12],g,false);}
    add(new THREE.TorusGeometry(.03,.011,6,12),matBlack,[0,-.1,.345],body,false);
    const bub=add(sph(.07),new THREE.MeshStandardMaterial({color:0x9fd8ff,transparent:true,opacity:.5,roughness:.2}),[.1,-.06,.44],body,false);
    let awake=false;
    o.reset=()=>{g.rotation.set(0,-.2,0);awake=false;shut.forEach(m=>m.scale.setScalar(1));open.forEach(m=>m.scale.setScalar(.001));lava.emissiveIntensity=.15;};
    o.tick=t=>{body.scale.y=1+Math.sin(t*1.6)*(awake?.01:.035);bub.scale.setScalar(awake?.001:.7+.45*Math.sin(t*1.6));};
    o.act=kind=>{if(kind==='happy'){awake=true;shut.forEach(m=>m.scale.setScalar(.001));open.forEach(m=>m.scale.setScalar(1));lava.emissiveIntensity=2.6;
      burst(HOME.x,HOME.y+.4,HOME.z,0xff9a3c,26,1.6);hop(o,.3);}else tween(.8,k=>{g.rotation.z=Math.sin(k*Math.PI*2)*.06;});};
  });
  let cur=null;
  function park(o){o.x=7;o.g.position.set(7,HOME.y,HOME.z);}
  function spiritEnter(word,stage){if(cur)park(cur);const o=spirits[SPIRIT_OF[word]||word]||spirits.pardon;cur=o;o.stage=stage;o.reset();o.hop=0;o.yoff=0;o.x=4.2;
    o.stars.forEach((s,i)=>{s.visible=i<stage;});o.g.scale.setScalar(1+stage*.06);
    tween(.75,k=>{if(cur===o)o.x=lerp(4.2,HOME.x,1-Math.pow(1-k,3));});}
  function spiritLeave(){const o=cur;if(!o)return Promise.resolve();
    return tween(.55,k=>{o.x=lerp(HOME.x,4.4,k*k);o.yoff=k*.5;}).then(()=>{if(cur===o)cur=null;park(o);});}
  function spiritAct(kind){if(cur){try{cur.act(kind);}catch(e){}}}
  function flash(big){spell.intensity=big?14:9;burst(HOME.x,HOME.y+.2,HOME.z+.2,0xffd060,big?50:30,big?3:2.2);if(big)burst(-.3,1.4,.3,0xff8fd0,40,3);}

  /* toast */
  async function addToast(n){
    for(let i=0;i<n;i++){
      if(towerN>=slices.length)break;
      hook.sfx('sizzle',.6);
      await tween(.45,k=>{active.position.y=GR.y+Math.sin(k*Math.PI)*.55;active.rotation.x=k*Math.PI*2;});
      const ty=TW.y+towerN*.05;
      await tween(.36,k=>{active.position.set(lerp(GR.x,TW.x,k),lerp(GR.y,ty,k)+Math.sin(k*Math.PI)*.5,lerp(GR.z,TW.z,k));active.rotation.z=k*Math.PI*2;});
      active.position.set(GR.x,GR.y,GR.z);active.rotation.set(0,0,0);
      const sl=slices[towerN];sl.position.set(TW.x+rnd(-.02,.02),ty,TW.z+rnd(-.02,.02));sl.rotation.set(0,rnd(-.3,.3),0);sl.scale.setScalar(1);sl.visible=true;
      towerN++;hook.sfx('combo',.6,1+towerN*.03);burst(TW.x,ty+.1,TW.z,0xffc24a,10,1.2);
      tween(.2,k=>{sl.scale.setScalar(1+Math.sin(k*Math.PI)*.25);});
    }
  }
  function setMoon(k){moonShut.forEach(m=>m.scale.setScalar(Math.max(.001,1-k)));moonOpen.forEach(m=>m.scale.setScalar(Math.max(.001,k)));mMouth.scale.setScalar(1+k*.6);}
  function moonWake(){return tween(1.3,k=>{setMoon(k);moon.scale.setScalar(1+Math.sin(k*Math.PI)*.12);});}
  async function feedMoon(){
    const n=towerN,ps=[];
    for(let i=n-1;i>=0;i--){const s=slices[i],fx=s.position.x,fy=s.position.y,fz=s.position.z,delay=(n-1-i)*.08,tot=delay+.7;
      ps.push(tween(tot,k0=>{const k=(k0*tot-delay)/.7;if(k<=0)return;const e=k*k;
        s.position.set(lerp(fx,MOON.x,e),lerp(fy,MOON.y,e)+Math.sin(k*Math.PI)*1.2,lerp(fz,MOON.z,e));s.rotation.x=k*9;s.scale.setScalar(1+k*5);if(k0>=1)s.visible=false;}));
      setTimeout(()=>hook.sfx('coin',.3,1+(n-1-i)*.03),delay*1000+550);}
    await Promise.all(ps);towerN=0;
    await tween(.5,k=>{moon.scale.setScalar(1+Math.sin(k*Math.PI)*.2);});
  }

  /* Elli */
  const EX=-1.35,EZ=.9;let vrm=null,mixer=null,curAct=null,late=false,blinkT=3,blinkV=0,happyT=0,exprOK=true;const actions={};
  const MIXAMO={Hips:'hips',Spine:'spine',Spine1:'chest',Spine2:'upperChest',Neck:'neck',Head:'head',LeftShoulder:'leftShoulder',LeftArm:'leftUpperArm',LeftForeArm:'leftLowerArm',LeftHand:'leftHand',
    RightShoulder:'rightShoulder',RightArm:'rightUpperArm',RightForeArm:'rightLowerArm',RightHand:'rightHand',LeftUpLeg:'leftUpperLeg',LeftLeg:'leftLowerLeg',LeftFoot:'leftFoot',LeftToeBase:'leftToes',
    RightUpLeg:'rightUpperLeg',RightLeg:'rightLowerLeg',RightFoot:'rightFoot',RightToeBase:'rightToes'};
  function retarget(vrm,clip,root){
    const legacy=String(vrm.meta?.metaVersion??'').startsWith('0');const tracks=[];const qi=new THREE.Quaternion(),qp=new THREE.Quaternion(),q=new THREE.Quaternion();
    const srcHips=root.getObjectByName('mixamorigHips')||root.getObjectByName('mixamorig:Hips');
    const hipsNode=vrm.humanoid.getNormalizedBoneNode('hips');const restY=vrm.humanoid.normalizedRestPose?.hips?.position?.[1]??hipsNode.position.y;
    const hipScale=srcHips?.position.y?restY/srcHips.position.y:.01;
    for(const tr of clip.tracks){
      const rig=tr.name.slice(0,tr.name.lastIndexOf('.')),prop=tr.name.slice(tr.name.lastIndexOf('.')+1);
      const bone=MIXAMO[rig.replace(/^.*\|/,'').replace(/^mixamorig[:_]?/,'')];if(!bone)continue;
      const node=vrm.humanoid.getNormalizedBoneNode(bone);if(!node)continue;
      if(prop==='quaternion'){const src=root.getObjectByName(rig.replace(/^.*\|/,''));
        if(src){src.getWorldQuaternion(qi).invert();src.parent?src.parent.getWorldQuaternion(qp):qp.identity();}else{qi.identity();qp.identity();}
        const v=new Float32Array(tr.values);for(let i=0;i<v.length;i+=4){q.fromArray(v,i).premultiply(qp).multiply(qi);if(legacy){q.x*=-1;q.z*=-1;q.normalize();}q.toArray(v,i);}
        tracks.push(new THREE.QuaternionKeyframeTrack(`${node.name}.quaternion`,tr.times,v));
      }else if(prop==='position'&&bone==='hips'){const v=new Float32Array(tr.values);const bx=v[0],by=v[1],bz=v[2];
        for(let i=0;i<v.length;i+=3){const dx=(v[i]-bx)*hipScale,dy=(v[i+1]-by)*hipScale,dz=(v[i+2]-bz)*hipScale;
          v[i]=hipsNode.position.x+(legacy?-dx:dx);v[i+1]=hipsNode.position.y+dy;v[i+2]=hipsNode.position.z+(legacy?-dz:dz);}
        tracks.push(new THREE.VectorKeyframeTrack(`${node.name}.position`,tr.times,v));}
    }
    return new THREE.AnimationClip(clip.name,clip.duration,tracks);
  }
  function elli(name,loop){
    if(!mixer||!actions[name])return;const a=actions[name];if(curAct===a&&loop)return;
    a.reset();a.setLoop(loop?THREE.LoopRepeat:THREE.LoopOnce,Infinity);a.clampWhenFinished=true;a.fadeIn(.25).play();
    if(curAct&&curAct!==a)curAct.fadeOut(.25);curAct=a;
  }
  function armsDown(v){try{const lg=String(v.meta?.metaVersion??'').startsWith('0')?1:-1;
    v.humanoid.getNormalizedBoneNode('leftUpperArm').rotation.z=1.25*lg;v.humanoid.getNormalizedBoneNode('rightUpperArm').rotation.z=-1.25*lg;}catch(e){}}
  async function loadElli(){
    const loader=new GLTFLoader();loader.register(p=>new VRMLoaderPlugin(p));
    const gltf=await SL.loadCompanion(loader);const v=gltf.userData.vrm;if(late||!v)return;
    VRMUtils.removeUnnecessaryVertices(gltf.scene);VRMUtils.combineSkeletons?.(gltf.scene);VRMUtils.rotateVRM0(v);
    v.scene.traverse(o=>{if(o.isMesh){o.castShadow=true;o.frustumCulled=false;
      [].concat(o.material).forEach(m=>{if(m.isMToonMaterial){m.color?.multiplyScalar(.3);m.shadeColorFactor?.multiplyScalar(.3);}});}});
    const pivot=new THREE.Group();v.scene.rotation.y=String(v.meta?.metaVersion??"").startsWith("0")?Math.PI:0;pivot.add(v.scene);pivot.position.set(EX,0,EZ);pivot.rotation.y=.28;scene.add(pivot);
    vrm=v;armsDown(v);
    const names={idle:'idle_stand',wave:'wave',think:'think',fireball:'fireball',jump:'surprise_jump',dance:'dance_victory',talk:'talking'};
    const fbx=new FBXLoader(),loaded={};
    await Promise.all(Object.entries(names).map(async en=>{try{const root=await fbx.loadAsync('/animations/'+en[1]+'.fbx');const raw=root.animations.find(c=>c.tracks.length>0);if(raw)loaded[en[0]]=retarget(v,raw,root);}catch(e){}}));
    if(late)return;
    const mx=new THREE.AnimationMixer(v.scene);
    for(const k in loaded){try{actions[k]=mx.clipAction(loaded[k]);}catch(e){}}
    mx.addEventListener('finished',e=>{if(e.action===curAct)elli('idle',true);});
    if(actions.idle){mixer=mx;elli('idle',true);}
  }
  await Promise.race([loadElli().catch(e=>console.warn('elli',e)),wait(18000)]);late=true;

  /* camera */
  const CAMS={type:{p:[0,1.5,4.6],t:[0,1.05,0],s:.2},show:{p:[0,1.42,4.5],t:[0,.98,0],s:.05},spirit:{p:[.12,1.4,4.45],t:[.15,.98,0],s:.06},
    elli:{p:[-.8,1.32,3.05],t:[-1.28,1.2,.9],s:.02},moon:{p:[.3,1.5,4.9],t:[1.9,2.5,-8],s:0},title:{p:[-.15,1.4,4.3],t:[-.2,1,0],s:.03}};
  const cp=new THREE.Vector3(-.15,1.4,4.3),ct=new THREE.Vector3(-.2,1,0),gp=cp.clone(),gt=ct.clone();let shift=.03,gshift=.03,lastShift=-1,calm=false;
  function setCam(m){const c=CAMS[m];if(!c)return;gp.fromArray(c.p);gt.fromArray(c.t);gshift=c.s;calm=m==='type';}
  function resize(){const w=innerWidth,h=innerHeight;renderer.setSize(w,h);composer.setSize(w,h);const asp=w/h;camera.aspect=asp;
    camera.fov=asp>=1.7?34:THREE.MathUtils.radToDeg(2*Math.atan(Math.tan(THREE.MathUtils.degToRad(17))*(1.7/asp)));lastShift=-1;}
  const pv=new THREE.Vector3();
  function project(which){if(which==='spirit'){if(!cur)return null;pv.set(cur.x,HOME.y+cur.yoff+.6,HOME.z);}else pv.set(EX+.1,1.6,EZ);
    pv.project(camera);return{x:(pv.x*.5+.5)*innerWidth,y:(-pv.y*.5+.5)*innerHeight};}

  function frame(dt,t){
    for(let i=tweens.length-1;i>=0;i--){const w=tweens[i];w.t+=dt;const k=Math.min(1,w.t/w.d);try{w.fn(k);}catch(e){}if(k>=1){tweens.splice(i,1);w.res();}}
    const kk=1-Math.exp(-dt*3.2);cp.lerp(gp,kk);ct.lerp(gt,kk);shift+=(gshift-shift)*kk;
    camera.position.copy(cp);camera.lookAt(ct);
    if(Math.abs(shift-lastShift)>.0004){lastShift=shift;camera.setViewOffset(innerWidth,innerHeight,0,Math.round(innerHeight*shift),innerWidth,innerHeight);}
    if(vrm){
      if(exprOK){try{const em=vrm.expressionManager;if(em){blinkT-=dt;if(blinkT<0){blinkT=rnd(2.5,5);blinkV=1;}blinkV=Math.max(0,blinkV-dt*8);happyT-=dt;
        em.setValue('blink',happyT>0?0:(blinkV>0?1:0));em.setValue('happy',happyT>0?1:0);em.setValue('aa',hook.talking()?.25+.35*Math.abs(Math.sin(t*13)):0);}}catch(e){exprOK=false;}}
      if(mixer)mixer.update(dt);vrm.update(dt);
    }
    if(cur){const o=cur;o.g.position.set(o.x,HOME.y+o.yoff+o.hop+Math.sin(t*2.2)*.04,HOME.z);o.tick(t);
      for(let i=0;i<3;i++){const a=t*1.5+i*2.09;o.stars[i].position.set(Math.cos(a)*.55,.52+Math.sin(t*2+i)*.04,Math.sin(a)*.3);o.stars[i].rotation.y=t*2;}}
    const fs=calm?.35:1;
    for(let i=0;i<FN;i++){const s=fseed[i];fpos[i*3]=s[0]+Math.sin(t*s[3]*fs+s[4])*.5;fpos[i*3+1]=s[1]+Math.sin(t*s[3]*.7*fs+s[4]*2)*.25;fpos[i*3+2]=s[2]+Math.cos(t*s[3]*fs+s[4])*.5;}
    fgeo.attributes.position.needsUpdate=true;
    for(let i=0;i<PN;i++){if(plife[i]<=0)continue;plife[i]-=dt;const j=i*3;
      if(plife[i]<=0){ppos[j+1]=-50;continue;}
      pvel[j+1]-=3.2*dt;ppos[j]+=pvel[j]*dt;ppos[j+1]+=pvel[j+1]*dt;ppos[j+2]+=pvel[j+2]*dt;
      const f=Math.min(1,plife[i]*2);pcol[j]=pbase[j]*f;pcol[j+1]=pbase[j+1]*f;pcol[j+2]=pbase[j+2]*f;}
    pgeo.attributes.position.needsUpdate=true;pgeo.attributes.color.needsUpdate=true;
    for(let i=0;i<mush.length;i++)mush[i].emissiveIntensity=1.3+.6*Math.sin(t*1.4+i);
    for(let i=0;i<bulbs.length;i++)bulbs[i].emissiveIntensity=calm?1.8:1.6+.8*Math.sin(t*3+i*1.3);
    for(const e of treeEyes)e.g.scale.y=Math.sin(t*.7+e.ph)>.96?.1:1;
    if(spell.intensity>0)spell.intensity=Math.max(0,spell.intensity-dt*14);
    composer.render();
  }

  /* warm-up 1: compile and draw one of everything */
  camera.position.copy(cp);camera.lookAt(ct);
  BUILT_ORDER.forEach((w,i)=>{const o=spirits[w];o.reset();o.g.position.set(-1+i*.8,1.2,.5);});
  burst(0,1,0,0xffffff,6,1);
  try{await renderer.compileAsync(scene,camera);}catch(e){}
  try{composer.render();composer.render();}catch(e){console.warn(e);}
  /* warm-up 2: dress rehearsal of every spirit action, Elli clip, camera and effect, off-screen */
  try{
    let rt=0;const step=n=>{for(let i=0;i<n;i++){rt+=1/30;frame(1/30,rt);}};
    const camNames=['show','spirit','type','elli','moon','title'];let ci2=0;
    for(const w of BUILT_ORDER){const o=spirits[w];cur=o;o.reset();o.x=HOME.x;o.yoff=0;o.hop=0;o.stars.forEach(s=>{s.visible=true;});
      setCam(camNames[ci2++]);cp.copy(gp);ct.copy(gt);shift=gshift;
      o.act('idle');step(2);o.act('cue');step(1);o.act('happy');flash(true);step(3);park(o);}
    cur=null;
    for(const k in actions){elli(k,false);step(2);}
    happyT=1;setMoon(1);setCam('moon');cp.copy(gp);ct.copy(gt);shift=gshift;step(2);setMoon(0);happyT=0;
    setCam('elli');cp.copy(gp);ct.copy(gt);shift=gshift;step(2);
  }catch(e){console.warn('rehearsal',e);}
  tweens.length=0;cur=null;spell.intensity=0;towerN=0;moon.scale.setScalar(1);
  for(const w of BUILT_ORDER){const o=spirits[w];try{o.reset();}catch(e){}o.hop=0;o.yoff=0;park(o);}
  for(const s of slices)s.visible=false;
  active.position.set(GR.x,GR.y,GR.z);active.rotation.set(0,0,0);
  for(let i=0;i<PN;i++){plife[i]=0;ppos[i*3+1]=-50;}
  setCam('title');cp.copy(gp);ct.copy(gt);shift=gshift;lastShift=-1;
  elli('idle',true);
  if(hook.cancelled){renderer.dispose();return null;}
  renderer.domElement.style.touchAction='none';
  document.getElementById('gl').appendChild(renderer.domElement);
  resize();
  try{frame(1/60,0);frame(1/60,.02);}catch(e){}
  return{frame,setCam,spiritEnter,spiritLeave,spiritAct,elli,face:(n,s)=>{happyT=s||2;},flash,addToast,moonWake,feedMoon,project,resize};
}

/* ---------- bubbles, banner ---------- */
let bubOn=false,ebOn=false,ebTimer=0;
function setBubble(txt){bubOn=!!txt;if(txt)elBubble.textContent=txt;elBubble.classList.toggle('off',!txt);}
function elliBub(txt,ms){clearTimeout(ebTimer);ebOn=true;elE.textContent=txt;elE.classList.remove('off');ebTimer=setTimeout(()=>{ebOn=false;elE.classList.add('off');},ms||1800);}
function showBanner(t){elBanner.textContent=t;elBanner.classList.add('show');}
function hideBanner(){elBanner.classList.remove('show');}

/* ---------- typing ---------- */
let typing=null,saidLook=false,hearN=0,curCtx=null,curIdx=0;
function setSend(st){elSend.className='big '+(st==='off'?'dim':st);elSend.textContent=st==='star'?'⭐':'👀';}
function renderTiles(newIdx){
  const T=typing;if(!T){elTiles.innerHTML='';return;}
  let h='';const n=T.slots?T.slots:T.letters.length;
  for(let i=0;i<n;i++){const ch=T.letters[i];h+=ch?'<div class="tile f'+(i===newIdx?' new':'')+'">'+ch+'</div>':'<div class="tile e"></div>';}
  if(!T.slots&&!T.letters.length)h='<div class="tile e cur"></div>';
  elTiles.innerHTML=h;
}
function edited(T){if(T.looked||T.scanning)T.selfFix=true;T.looked=false;T.scanning=false;T.scanId++;setSend(T.letters.length>=3?'look':'off');}
function keyFx(ch){
  const el=keyEls[ch];if(!el)return;el.classList.add('hit');setTimeout(()=>el.classList.remove('hit'),110);
  if(ch==='d'){sfx('buzz',.8);sfx('pop',.25);el.classList.remove('buzz');void el.offsetWidth;el.classList.add('buzz');try{navigator.vibrate&&navigator.vibrate([25,20,25,20,25]);}catch(e){}}
  else if(ch==='t'){sfx('puff',.7);sfx('pop',.25);el.classList.remove('whiff');void el.offsetWidth;el.classList.add('whiff');}
  else sfx('pop',.5,.95+Math.random()*.2);
}
function pressLetter(ch){const T=typing;if(!T||!T.open)return;if(T.letters.length>=T.max)return;T.letters.push(ch);edited(T);renderTiles(T.letters.length-1);keyFx(ch);}
function pressBack(){const T=typing;if(!T||!T.open||!T.letters.length)return;T.letters.pop();edited(T);renderTiles(-1);keyFx('back');}
async function pressSend(){
  const T=typing;if(!T||!T.open||T.letters.length<3||T.scanning)return;
  if(T.looked){T.open=false;sfx('pop',.6,1.4);T.res(T.letters.join(''));return;}
  const id=++T.scanId;T.scanning=true;setSend('scan');
  if(!saidLook){saidLook=true;say('look');}
  const els=elTiles.querySelectorAll('.tile.f');
  for(let i=0;i<els.length;i++){
    if(typing!==T||T.scanId!==id||!T.open)return;
    els[i].classList.add('scan');sfx('tick',.22,1.3);await wait(125);els[i].classList.remove('scan');
  }
  if(typing!==T||T.scanId!==id||!T.open)return;
  T.scanning=false;T.looked=true;setSend('star');
}
function pressHear(){
  const T=typing;if(!T||!T.open)return;hearN++;
  const id=(hearN%2===1||!curCtx||!has(curCtx.v))?'word-'+T.word:curCtx.v;
  ev('audioRequested',{target:T.word,itemIndex:curIdx,audio:{id,kind:id.indexOf('word-')===0?'word':'context sentence'}});
  say(id);
}
elPanel.addEventListener('pointerdown',e=>{
  const b=e.target.closest('button');if(!b)return;e.preventDefault();const k=b.dataset.k;if(!k)return;
  if(k==='back')pressBack();else if(k==='hear')pressHear();else if(k==='send')pressSend();else pressLetter(k);
});
addEventListener('keydown',e=>{
  if(e.repeat||!started)return;const c=e.code||'';
  if(sh&&(c==='Space'||/^Key[A-Z]$/.test(c))){popLowest();e.preventDefault();return;}
  if(topPick&&/^Digit[1-3]$/.test(c)){topPick(+c[5]-1);e.preventDefault();return;}
  if(/^Key[A-Z]$/.test(c)){pressLetter(c[3].toLowerCase());e.preventDefault();}
  else if(c==='Backspace'){pressBack();e.preventDefault();}
  else if(c==='Enter'){pressSend();e.preventDefault();}
  else if(c==='Space'){pressHear();e.preventDefault();}
});
async function typingTurn(it,hint){
  const T={word:it.word,letters:[],open:false,looked:false,scanning:false,scanId:0,selfFix:false,slots:hint>=2?it.word.length:0,max:hint>=2?it.word.length:12,res:null,t0:0};
  typing=T;hearN=0;renderTiles(-1);setSend('off');elPanel.classList.add('up','lock');G.setCam('type');duck(true);G.elli('idle',true);
  elGo.textContent='✋';elGo.className='ready';
  await say('go');
  elGo.textContent='GO!';elGo.className='pop';
  elPanel.classList.remove('lock');T.open=true;T.t0=performance.now();
  const typed=await new Promise(r=>{T.res=r;});
  elPanel.classList.add('lock');
  return{typed,ms:Math.round(performance.now()-T.t0),selfFix:T.selfFix};
}
function showGuide(str,cls){let h='';for(const ch of str)h+=ch==='_'?'<div class="gt b"></div>':'<div class="gt'+(cls?' '+cls:'')+'">'+ch+'</div>';elGuide.innerHTML=h;}
function clearGuide(){elGuide.innerHTML='';}

/* ---------- syrup shower ---------- */
const drops=[];for(let i=0;i<16;i++){const d=document.createElement('div');d.className='drop';d.dataset.i=i;elShower.appendChild(d);drops.push({el:d,on:false,x:0,y:0,vy:0,val:1,pop:0});}
for(let i=0;i<3;i++){const d=drops[i].el;d.innerHTML=i===0?'<i></i>':i===1?'<span>⭐</span>':'<span>🍓</span>';d.className='drop on';d.style.transform='translate3d('+(20+i*12)+'vw,40vh,0)';}
let sh=null,dropsCaught=0,saidShower=false;
function shower(ms){return new Promise(res=>{const now=performance.now();sh={until:now+ms,hard:now+ms+900,next:0,res};});}
function popDrop(d){if(!d||!d.on||d.pop)return;d.pop=performance.now();d.el.classList.add('pop');dropsCaught+=d.val;elJarN.textContent=dropsCaught;
  sfx('drop',.6,rnd(.9,1.3));if(d.val>1)sfx('coin',.35);}
function popLowest(){let best=null;for(const d of drops)if(d.on&&!d.pop&&(!best||d.y>best.y))best=d;popDrop(best);}
elShower.addEventListener('pointerdown',e=>{const el=e.target.closest('.drop');if(!el)return;e.preventDefault();popDrop(drops[+el.dataset.i]);});
function showerFrame(dt,now){
  if(!sh)return;
  if(now<sh.until&&now>=sh.next){sh.next=now+rnd(170,250);const d=drops.find(o=>!o.on);
    if(d){const r=Math.random();d.val=r<.07?5:r<.25?3:1;d.el.innerHTML=d.val===5?'<span>🍓</span>':d.val===3?'<span>⭐</span>':'<i></i>';
      d.el.className='drop on';d.on=true;d.pop=0;d.x=rnd(.08,.92)*innerWidth;d.y=-.06*innerHeight;d.vy=rnd(.55,.8)*innerHeight;}}
  let any=false;
  for(const d of drops){if(!d.on)continue;
    if(d.pop){if(now-d.pop>240){d.on=false;d.el.className='drop';}else any=true;continue;}
    d.y+=d.vy*dt;if(d.y>innerHeight*1.08){d.on=false;d.el.className='drop';continue;}
    any=true;d.el.style.transform='translate3d('+(d.x|0)+'px,'+(d.y|0)+'px,0)';}
  if(now>=sh.until&&(!any||now>sh.hard)){for(const d of drops){d.on=false;d.el.className='drop';}const r=sh.res;sh=null;r();}
}

/* ---------- game flow ---------- */
let itemIndex=0,toastCount=0,cleanCount=0,assistCount=0,careful=0,streak=0,comebackWin=false,t0game=0;
const stats={};for(const w of ORDER)stats[w]={tries:[]};
const elapsed=()=>(performance.now()-t0game)/1000;
function ctxFor(word,round){
  const rot=save.runs%3;
  if(word==='pardon'){const o=save.runs%2?[1,0,2,0]:[0,1,2,1];return o[Math.min(round,4)-1];}
  return (rot+round-1)%3;
}
function vis(it,ctx,hint){return{round:it.round,context:ctx.v,picture:ctx.pic,hintLevel:hint,patternShown:hint===2?WORDS[it.word].pattern:null,answerVisible:false,
  answerShownThenHidden:hint===3,feltCue:WORDS[it.word].cue,keyboard:'on-screen qwerty',comeback:!!it.comeback};}

async function giveHint(level,it,W,lastTyped){
  clearGuide();
  if(level===1){
    await say('hint-1');G.spiritAct('cue');elliBub(W.cueIcon,3500);
    if(it.word==='pardon'&&lastTyped==='parton'){for(const k of ['d','t']){keyEls[k].classList.remove('feel');void keyEls[k].offsetWidth;keyEls[k].classList.add('feel');}}
    if(has(W.cue))await say(W.cue);else await say('word-'+it.word);
  }else if(level===2){showGuide(W.pattern);await say('hint-2');}
  else{showGuide(it.word);await say('hint-3');await say('word-'+it.word);await wait(1500);showGuide(it.word,'h');await say('hint-3b');}
}
async function celebrate(it,first,selfFix){
  elTiles.querySelectorAll('.tile.f').forEach((el,i)=>{el.style.animationDelay=(i*55)+'ms';el.classList.add('gold');});
  sfx('correct',.8);G.flash(it.comeback&&first);G.spiritAct('happy');G.elli(first?'fireball':'jump');G.face('happy',2.5);
  await wait(750);
  elPanel.classList.remove('up');clearGuide();duck(false);G.setCam(first?'elli':'show');
  addPip(it.word,first?'own':'help');
  const n=first?2:1;toastCount+=n;elToastN.textContent=toastCount;const pT=G.addToast(n);
  if(first){cleanCount++;streak++;if(streak===3){sfx('onfire',.7);}}else{assistCount++;streak=0;}
  if(selfFix&&careful<3){careful++;elliBub('🔍✨',1600);}
  if(it.comeback&&first){comebackWin=true;sfx('legendary',.6);showBanner('🏆 COMEBACK!');await say('comeback-win');hideBanner();}
  else if(first){
    if(selfFix)await say('praise-care');
    else if(cleanCount%2===0){const id=save.jp[Math.floor(Math.random()*save.jp.length)];elliBub(JP[id],1800);await say('jp-'+id);}
    else{elliBub('🎉',1500);await say('praise-own');}
  }else await say('praise-fix');
  await pT;G.setCam('show');
  if(it.round<=2){if(!saidShower){saidShower=true;say('shower');}sfx('syrup',.5);await shower(it.round===1?3400:2800);}
}
async function kindClose(it){
  showGuide(it.word,'au');G.elli('wave');addPip(it.word,'soft');streak=0;
  await say('kind');await say('word-'+it.word);await wait(900);
  clearGuide();elPanel.classList.remove('up');duck(false);G.setCam('show');
  toastCount+=1;elToastN.textContent=toastCount;await G.addToast(1);
}
async function present(it){
  const W=WORDS[it.word],ctx=W.ctx[ctxFor(it.word,it.round)];
  const idx=itemIndex++;curIdx=idx;curCtx=ctx;hudActive(it.word);
  G.setCam('spirit');G.spiritEnter(it.word,stageOf(it.word));sfx('arrive',.7);setBubble(ctx.pic);
  await wait(600);
  if(it.comeback){showBanner('🥊 REMATCH!');sfx('riser',.45);G.elli('wave');await say('comeback');hideBanner();}
  const promptId=has(ctx.v)?ctx.v:'word-'+it.word;
  ev('targetPresented',{target:it.word,itemIndex:idx,visibleState:vis(it,ctx,0),audio:{id:promptId,kind:promptId===ctx.v?'context sentence + word':'word'}});
  G.spiritAct('idle');G.elli('talk',true);elliBub('👂',1500);
  await say(promptId);
  if(it.round===1&&has(W.cue)){G.spiritAct('cue');elliBub(W.cueIcon,3500);await say(W.cue);}
  let hint=0,attempt=0,solved=false,selfFix=false,totalMs=0;
  while(true){
    attempt++;
    const r=await typingTurn(it,hint);
    totalMs+=r.ms;selfFix=selfFix||r.selfFix;const ok=r.typed===it.word;
    ev('attemptRecorded',{target:it.word,itemIndex:idx,attemptNumber:attempt,visibleState:vis(it,ctx,hint),
      childAction:{type:'typed',value:r.typed,selfCorrectedAfterLookOver:r.selfFix},result:{correct:ok,hintLevel:hint,ms:r.ms}});
    if(ok){solved=true;break;}
    sfx('oops',.7);elTiles.classList.add('drift');G.elli('think');elliBub('🤔',1500);await wait(650);elTiles.classList.remove('drift');
    typing=null;renderTiles(-1);
    if(hint>=3)break;
    hint++;await giveHint(hint,it,W,r.typed);
  }
  typing=null;
  const first=solved&&attempt===1;stats[it.word].tries.push(first);
  ev('targetCompleted',{target:it.word,itemIndex:idx,attemptNumber:attempt,visibleState:vis(it,ctx,hint),
    result:{correct:solved,hintLevel:hint,ms:totalMs,firstTry:first,assisted:solved&&!first}});
  if(solved)await celebrate(it,first,selfFix);else await kindClose(it);
  setBubble(null);await G.spiritLeave();renderTiles(-1);
  return first;
}
function pickTopping(){
  return new Promise(res=>{
    const avail=TOPS.slice(0,Math.min(TOPS.length,3+save.runs));const offer=shuffle(avail).slice(0,3);const newest=avail[avail.length-1];
    if(save.runs>0&&!offer.includes(newest))offer[0]=newest;
    elTop.innerHTML='';let done=false;
    const fin=t=>{if(done)return;done=true;topPick=null;elTop.classList.add('off');sfx('coin',.6);res(t);};
    offer.forEach(t=>{const b=document.createElement('button');b.className='tp';b.textContent=t;b.tabIndex=-1;b.addEventListener('pointerdown',e=>{e.preventDefault();fin(t);});elTop.appendChild(b);});
    topPick=i=>{if(offer[i])fin(offer[i]);};
    elTop.classList.remove('off');setTimeout(()=>fin(offer[0]),15000);
  });
}
async function finish(top){
  const coins=10+3*cleanCount+assistCount+Math.floor(dropsCaught/5)+(comebackWin?5:0)+careful;
  const grew={};
  for(const w of ORDER){const before=stageOf(w);save.glow[w]=(save.glow[w]||0)+stats[w].tries.filter(Boolean).length;grew[w]=stageOf(w)>before;}
  let newJp=null;for(const id of JP_ORDER){if(!save.jp.includes(id)){newJp=id;break;}}
  if(newJp)save.jp.push(newJp);
  save.runs++;save.best=Math.max(save.best||0,cleanCount);
  if(top){save.top=top;if(!save.tops.includes(top))save.tops.push(top);}
  persist();
  $('#ftoast').innerHTML='<div class="tp2">'+(top||'🍯')+'</div><div class="ts"></div><div class="ts"></div><div class="ts"></div>';
  let h='';for(const w of ORDER){const st=stageOf(w);
    h+='<div class="fc'+(grew[w]?' grew':'')+'"><span>'+WORDS[w].face+'</span><em>'+('⭐'.repeat(st)||'·')+'</em><small>'+stats[w].tries.map(t=>t?'★':'✦').join('')+'</small></div>';}
  $('#fchips').innerHTML=h;
  h='';for(const id of JP_ORDER)h+=save.jp.includes(id)?'<span class="st'+(id===newJp?' new':'')+'">'+JP[id]+'</span>':'<span class="st lk">?</span>';
  $('#fstick').innerHTML=h;
  elChips.classList.add('off');elJar.classList.add('off');elPanel.classList.remove('up');setBubble(null);
  G.setCam('elli');G.elli('dance');G.face('happy',6);
  elFinish.classList.remove('off');sfx('complete',.8);
  ev('activityCompleted',{result:{coinsEarned:coins,itemsPresented:itemIndex,correctFirstTry:cleanCount,correctWithHelp:assistCount,durationMs:Math.round(performance.now()-t0game)}});
  const cn=$('#coinN');for(let i=1;i<=coins;i++){setTimeout(()=>{cn.textContent=i;if(i%3===0||i===coins)sfx('coin',.3,1+i*.01);},i*45);}
  await say('finish');
  if(newJp){await wait(300);elliBub(JP[newJp],2500);await say('jp-'+newJp);}
}
async function game(){
  t0game=performance.now();
  ev('activityStarted',{});
  elChips.classList.remove('off');elJar.classList.remove('off');
  G.setCam('show');G.elli('wave');elliBub('🍞✨',2200);
  await say('intro');
  const safe=async it=>{try{return await present(it);}catch(e){console.warn(e);typing=null;return false;}};
  let r1,r2,anchor='pardon';
  if(SL.hasItems){
    // Every board word in round 1; round 2 returns them in a fresh order (time-bounded); the most-missed word gets the comeback.
    r1=shuffle(ORDER);r2=shuffle(ORDER);if(r2.length>1&&r2[0]===r1[r1.length-1])r2.push(r2.shift());
  }else{
    const others=shuffle(['charge','dormant','carnivore']);
    r1=others.slice();const p1=1+Math.floor(Math.random()*2);r1.splice(p1,0,'pardon');
    r2=['carnivore','pardon','dormant','charge'];
    for(let i=0;i<40;i++){const c=shuffle(ORDER),p2=c.indexOf('pardon');if(c[0]!==r1[3]&&p2<=1&&(3-p1)+p2>=2){r2=c;break;}}
  }
  for(const w of r1)await safe({word:w,round:1});
  for(const w of r2){if(elapsed()>320)break;await safe({word:w,round:2});}
  if(SL.hasItems){
    const misses=w=>stats[w].tries.filter(t=>!t).length;
    anchor=ORDER.slice().sort((a,b)=>misses(b)-misses(a))[0];
    if(!misses(anchor))anchor=null;
    if(anchor){TEXT['comeback']='The moon is waking up! And '+anchor+' is back for a rematch.';TEXT['comeback-win']='Comeback! You beat '+anchor+' all on your own!';delete buf['v:comeback'];delete buf['v:comeback-win'];}
  }
  let extras=ORDER.filter(w=>w!==anchor&&stats[w].tries.some(t=>!t));
  const lastW=r2[r2.length-1];extras.sort((a,b)=>(a===lastW?1:0)-(b===lastW?1:0));
  const again=[];
  for(const w of extras){if(elapsed()>250)break;const ok=await safe({word:w,round:3});if(!ok)again.push(w);}
  const pOk=anchor?await safe({word:anchor,round:3,comeback:true}):true;
  hudActive(null);
  G.setCam('moon');sfx('moonwake',.8);await G.moonWake();
  G.elli('dance');sfx('syrup',.6);await G.feedMoon();sfx('fanfare',.55);
  G.setCam('show');say('topping');
  const top=await pickTopping();elliBub(top,1500);
  if(!pOk&&anchor)again.unshift(anchor);
  let enc=0;
  for(const w of again){if(enc>=2||elapsed()>335)break;enc++;await safe({word:w,round:4,encore:true});}
  await finish(top);
}

/* ---------- main loop & boot ---------- */
let lastT=performance.now();
function loop(now){
  requestAnimationFrame(loop);
  const dt=Math.min(.05,Math.max(0,(now-lastT)/1000));lastT=now;
  try{G.frame(dt,now/1000);}catch(e){console.warn(e);}
  try{
    showerFrame(dt,now);
    const W=innerWidth,H=innerHeight;
    if(bubOn){const p=G.project('spirit');if(p)elBubble.style.transform='translate3d('+(Math.min(W*.9,Math.max(W*.1,p.x))|0)+'px,'+(Math.max(H*.14,p.y)|0)+'px,0) translate(-50%,-100%)';}
    if(ebOn){const p=G.project('elli');if(p)elE.style.transform='translate3d('+(Math.min(W*.9,Math.max(W*.12,p.x+W*.08))|0)+'px,'+(Math.max(H*.15,p.y)|0)+'px,0) translate(-50%,-100%)';}
  }catch(e){console.warn(e);}
}
addEventListener('resize',()=>{try{G.resize();}catch(e){}});
elStart.addEventListener('click',()=>{
  if(started)return;started=true;
  try{if(AC)AC.resume();}catch(e){}
  elTitle.classList.add('off');startMusic();sfx('pop',.7);
  game().catch(e=>console.warn(e));
});
$('#again').addEventListener('click',()=>{location.reload();});
(async()=>{
  try{
    const pA=Promise.race([loadAllAudio().catch(()=>{}),wait(15000)]);
    const g=await Promise.race([init3D(hook).catch(e=>{console.warn('3D unavailable',e);return null;}),wait(40000).then(()=>null)]);
    if(g)G=g;else hook.cancelled=true;
    await pA;
    try{if(document.fonts&&document.fonts.ready)await Promise.race([document.fonts.ready,wait(2500)]);}catch(e){}
  }catch(e){console.warn(e);}
  requestAnimationFrame(loop);
  await wait(500);               /* let the pre-drawn UI paint with the real fonts */
  endWarm();
  await wait(350);
  elTitle.classList.remove('loading');$('#load').style.display='none';elStart.hidden=false;
  G.setCam('title');G.elli('wave');
})();
