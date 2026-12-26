import {Board,layouts,personality,names,letters} from './art.js?v=2';
const $=s=>document.getElementById(s),canvas=$('play'),ctx=canvas.getContext('2d',{alpha:false});
const game=$('game'),menu=$('options'),full=$('full'),mute=$('mute');
import {TAU,STEP,Spin,Landing,Trail,impulse} from './spin.js?v=7';
const trail=new Trail($('trail'));
const mod=(a,n)=>(a%n+n)%n;
const motion=matchMedia('(prefers-reduced-motion: reduce)');
const storage='beautyOrBeast.settings.1';
let prefs={id:10,mute:false,full:true};
try{Object.assign(prefs,JSON.parse(localStorage.getItem(storage)))}catch{}
if(!Number.isInteger(prefs.id)||prefs.id<0||prefs.id>15)prefs.id=10;
// Preserve layout and gender for players who had the retired set selected.
prefs.id |= 2;
function save(){try{localStorage.setItem(storage,JSON.stringify(prefs))}catch{}}
let board,request=0,angle=0,slot=0,drag=null,running=false,frame,tip,oneTap,lastTap,fxFrame;
let sound,master,playing=new Set(),bank=new Map();
function loadBank(t){
 if(bank.has(t))return bank.get(t);
 const clips=Array.from({length:7},(_,i)=>fetch('audio/'+t+'-'+(i===6?'tick':i)+'.mp3').then(res=>{
  if(!res.ok)throw Error('Audio unavailable');return res.arrayBuffer()
 }).then(async data=>({data})).catch(()=>null));
 bank.set(t,clips);return clips
}
function unlock(){
 if(!sound){
  const AudioContext=window.AudioContext||window.webkitAudioContext;if(!AudioContext)return;
  sound=new AudioContext();master=sound.createGain();master.connect(sound.destination);master.gain.value=prefs.mute?0:.88
 }
 if(sound.state!=='running')sound.resume().catch(()=>{});
 if(board)decodeBank(board.t)
}
function decodeBank(t){
 for(let promise of loadBank(t))promise.then(clip=>{
  if(clip&&!clip.decode)clip.decode=sound.decodeAudioData(clip.data.slice(0)).catch(()=>null)
 })
}
let generation=0;
async function cue(i){
 if(!sound||prefs.mute||!board)return;
 const g=generation,clip=await loadBank(board.t)[i];
 if(!clip)return;
 clip.decode??=sound.decodeAudioData(clip.data.slice(0)).catch(()=>null);
 const data=await clip.decode;if(!data||prefs.mute||generation!==g)return;
 const src=sound.createBufferSource(),v=sound.createGain();src.buffer=data;
 if(i===6)src.playbackRate.value=.94+Math.random()*.12;
 else if(i===5||i===4)src.playbackRate.value=board.m?.92:1.04;
 v.gain.value=i===6?.38:1;src.connect(v);v.connect(master);src.start();playing.add(src);
 src.onended=()=>{playing.delete(src);v.disconnect()}
}
function quiet(){generation++;for(const a of playing)a.stop();playing.clear()}
function toast(msg,time=1900){clearTimeout(tip);$('message').textContent=msg;tip=setTimeout(()=>$('message').textContent='',time)}
const isFull=()=>!!(document.fullscreenElement||document.webkitFullscreenElement||matchMedia('(display-mode: fullscreen)').matches||navigator.standalone);
const doc=document.documentElement;
let tried=false;
function requestFull(manual=false){
 if(!prefs.full||isFull())return;
 const call=doc.requestFullscreen||doc.webkitRequestFullscreen;
 const failed=()=>{if(manual)toast('For full screen, add this game to your Home Screen.',3900)};
 if(!call){failed();return}
 try{Promise.resolve(call.call(doc,{navigationUI:'hide'})).catch(failed)}catch{failed()}
}
function activate(touch=false){
 unlock();
 if(!touch&&!tried&&prefs.full){tried=true;requestFull()}
}
function settings(){
 mute.setAttribute('aria-pressed',prefs.mute);$('waves').setAttribute('d',prefs.mute?'M16 9l6 6M16 15l6-6':'M16 8Q20 12 16 16M19 5Q26 12 19 19');
 full.setAttribute('aria-pressed',!!isFull());
 for(const b of $('grid').querySelectorAll('button'))b.setAttribute('aria-pressed',Number(b.dataset.id)===prefs.id)
}
for(let event of ['fullscreenchange','webkitfullscreenchange'])document.addEventListener(event,settings);
if(prefs.full&&document.fullscreenEnabled&&navigator.userActivation?.isActive)requestFull();
if(prefs.full&&document.fullscreenEnabled&&navigator.permissions){
 navigator.permissions.query({name:"fullscreen",allowWithoutGesture:true}).then(s=>{
  if(s.state==="granted"&&!tried)requestFull()
 }).catch(()=>{})
}
game.addEventListener('pointerup',event=>{
 if(event.pointerType!=='mouse'&&!tried&&prefs.full&&!isFull()){tried=true;requestFull()}
},{capture:true});
mute.onclick=()=>{unlock();prefs.mute=!prefs.mute;quiet();if(master)master.gain.value=prefs.mute?0:.88;save();settings();if(!prefs.mute)cue(6)};
full.onclick=()=>{
 prefs.full=!isFull();save();tried=true;
 if(prefs.full){requestFull(true);if(!doc.requestFullscreen&&!doc.webkitRequestFullscreen)menu.close()}
 else (document.exitFullscreen||document.webkitExitFullscreen)?.call(document);
 settings()
};
$('reload').onclick=()=>location.reload();
// A synthetic click after the second touch can otherwise select a thumbnail.
let openingPointer=null;
document.addEventListener('pointerdown',()=>openingPointer=null,true);
document.addEventListener('click',e=>{
 if(openingPointer!==null&&e.detail){openingPointer=null;e.preventDefault();e.stopImmediatePropagation()}
},true);
function open(){
 clearTimeout(oneTap);lastTap=null;drag=null;trail.reset();
 if(!menu.open){settings();menu.showModal()}
}
$('more').onclick=open;$('close').onclick=()=>menu.close();
menu.addEventListener('click',e=>{if(e.target===menu){const b=menu.getBoundingClientRect();if(e.clientX<b.x||e.clientX>b.right||e.clientY<b.y||e.clientY>b.bottom)menu.close()}});
menu.onclose=()=>{if(document.activeElement===document.body)canvas.focus({preventScroll:true})};
document.oncontextmenu=e=>{e.preventDefault();open()};
for(const i of [2,6,10,14,3,7,11,15]){
 if(i===2||i===3){
  const title=document.createElement('h2');
  title.textContent=i===2?'Ladies':'Gentlemen';
  $('grid').append(title)
 }
 const btn=document.createElement('button'),im=new Image();
 const title=layouts[i>>2]+', '+(i%2?'men':'women');
 im.src='assets/'+i+'-thumb.webp';im.alt='';im.draggable=false;
 btn.append(im);btn.dataset.id=i;btn.setAttribute('aria-label',title);btn.title=title;
 btn.onclick=()=>{menu.close();if(i!==board?.id)select(i)};
 $('grid').append(btn)
}
async function select(id){
 const n=++request;const im=new Image();im.src='assets/'+id+'.webp';
 loadBank(id>>2);
 try{await Promise.all([im.decode(),letters.decode().catch(()=>{})])}catch{if(n===request)toast('Could not load theme. Tap the menu to retry.');return}
 if(n!==request)return;
 cancelAnimationFrame(frame);cancelAnimationFrame(fxFrame);quiet();running=false;drag=null;trail.reset();
 clearTimeout(oneTap);lastTap=null;
 board=new Board(id,im);prefs.id=id;save();settings();angle=0;slot=board.slot;
 if(sound)decodeBank(board.t);toast('');canvas.setAttribute('aria-label',idleLabel);draw(false);canvas.dataset.theme=id
}
const idleLabel=canvas.getAttribute('aria-label');
function draw(moving,pulse=0,pending=moving){
 board.draw(ctx,angle,slot,pending,pulse,pending&&!moving);
 canvas.dataset.phase=moving?'spinning':'ready';canvas.dataset.slot=slot;
 if(pending)delete canvas.dataset.rank;
 else canvas.dataset.rank=personality(board.t,slot);
 canvas.dataset.angle=angle
}
function rotatingWheel(){return board.t===1||board.t===3}
function position(a){return mod(board.slot+Math.round(a/STEP)*(rotatingWheel()?-1:1),12)}
let tickTime=0;
function turn(a){
 const i=position(a);
 if(i!==slot&&performance.now()-tickTime>39){cue(6);tickTime=performance.now()}
 angle=a;slot=i;draw(true)
}
function finish(target){
 landing=null;
 trail.reset();
 angle=mod(target,TAU);slot=position(angle);running=false;
 if(!rotor.fullTurn){
  draw(false,0,true);
  canvas.setAttribute('aria-label',idleLabel);
  toast('Spin again. One full turn needed.');
  return
 }
 const rank=personality(board.t,slot);
 cue(rank);canvas.setAttribute('aria-label',names[rank]+'. Swipe to spin again. Double tap for themes.');
 const start=performance.now(),duration=motion.matches?0:rank===0?1450:rank>=4?870:610;
 function animate(now){
  const elapsed=Math.max(0,now-start);
  const q=duration?Math.max(0,1-elapsed/duration):0;
  draw(false,q);
  if(q>0)fxFrame=requestAnimationFrame(animate)
 }
 animate(start)
}
let rotor,previous,landing;
function dial(){
 const b=canvas.getBoundingClientRect();
 const [x,y,r]=[[468,822,550],[469,972,509],[470,489,451],[467,749,467]][board.t];
 return {x:b.left+x*b.width/941,y:b.top+y*b.height/1672,r:r*b.width/941};
}
function direction(){
 return rotatingWheel()?0:rotor.angle+(board.t===0?Math.PI:0);
}
function begin(){
 // A new swipe can take over even during the final approach.
 landing=null;
 if(running)return;
 cancelAnimationFrame(fxFrame);quiet();toast('');
 rotor=new Spin(angle);previous=performance.now();running=true;
 frame=requestAnimationFrame(coast);
}
function coast(now){
 const dt=Math.max(0,Math.min(.05,(now-previous)/1000));previous=now;
 if(landing){
  const next=landing.advance(dt);
  if(landing.done||motion.matches){
   finish(landing.target);return
  }
  if(dt>0)rotor.omega=(next-rotor.angle)/dt;
  rotor.angle=next;
  turn(next);frame=requestAnimationFrame(coast);return
 }
 const held=drag?.moved;
 // For reduced motion, compute the same physical landing offscreen.
 const stopped=rotor.advance(motion.matches&&!held?30:dt);
 if(!held&&(stopped||rotor.canLand())){
  if(!rotor.fullTurn){finish(Math.round(rotor.angle/STEP)*STEP);return}
  landing=new Landing(rotor);
  if(motion.matches){finish(landing.target);return}
 }
 if(!motion.matches)turn(rotor.angle);
 frame=requestAnimationFrame(coast)
}
function start(dir=1){
 if(!board||running||menu.open||drag)return;
 begin();rotor.release(dir*(8+Math.random()*7))
}
function sample(e){
 const batch=e.getCoalescedEvents?.();
 const fresh=(batch?.length?batch:[e]).map(p=>({x:p.clientX,y:p.clientY,t:p.timeStamp}));
 drag.points.push(...fresh);
 if(drag.points.length>400)drag.points.splice(0,drag.points.length-400);
 const last=fresh.at(-1);
 if(!drag.moved&&Math.hypot(last.x-drag.x,last.y-drag.y)>10){
  drag.moved=true;lastTap=null;begin();trail.reset();
  trail.add(drag.points)
 }else if(drag.moved)trail.add(fresh);
}
game.addEventListener('pointerdown',e=>{
 document.body.classList.remove('keyboard');
 if(e.button!==0||!e.isPrimary||e.target.closest('button')||!board||drag)return;
 activate(e.pointerType!=='mouse');clearTimeout(oneTap);game.setPointerCapture(e.pointerId);
 drag={id:e.pointerId,x:e.clientX,y:e.clientY,mouse:e.pointerType==='mouse',dial:dial(),points:[],moved:false,locked:running};
 sample(e)
});
game.addEventListener('pointermove',e=>{
 if(!drag||drag.id!==e.pointerId)return;
 sample(e);
 if(!drag.moved)return;
 const {omega}=impulse(drag.points,drag.mouse,drag.dial,direction(),false);
 const dt=drag.lastPush===undefined?.016:Math.min(.05,Math.max(0,(e.timeStamp-drag.lastPush)/1000));
 rotor.push(omega,dt);drag.lastPush=e.timeStamp
});
game.addEventListener('pointerup',e=>{
 if(!drag||e.pointerId!==drag.id)return;
 sample(e);
 const d=drag;drag=null;
 if(d.moved){
  const kick=impulse(d.points,d.mouse,d.dial,direction(),true);
  rotor.release(kick.omega);
  trail.release(d.dial,d.points.at(-1),kick,board.t<2);
  return
 }
 const now=performance.now();
 if(lastTap&&now-lastTap.t<360&&Math.hypot(e.clientX-lastTap.x,e.clientY-lastTap.y)<45){openingPointer=e.pointerId;open();return}
 lastTap={t:now,x:e.clientX,y:e.clientY};
 if(!d.locked)oneTap=setTimeout(()=>{lastTap=null;start()},365)
});
function cancelDrag(e){
 if(drag&&(!e.pointerId||e.pointerId===drag.id)){drag=null;trail.reset()}
}
game.addEventListener('pointercancel',cancelDrag);
game.addEventListener('lostpointercapture',cancelDrag);
window.addEventListener('blur',cancelDrag);
document.addEventListener('keydown',e=>{
 if(menu.open||e.target.closest('button')||e.repeat)return;
 document.body.classList.add('keyboard');
 if(['Enter',' ','ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();activate();start(e.key==='ArrowLeft'?-1:1)}
 else if(e.key.toLowerCase()==='m'||e.key==='ContextMenu'){e.preventDefault();open()}
});
document.addEventListener('visibilitychange',()=>{if(document.hidden)quiet()});
select(prefs.id)
