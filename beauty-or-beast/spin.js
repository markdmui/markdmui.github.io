// Adapted from Mark's Spinner. Angular speeds are radians per second.
// The 12 portraits stop at multiples of 30 degrees instead of 24 half-offset pegs.
export const TAU = Math.PI * 2;
export const STEP = TAU / 12;
const H = 1 / 480;
const K = 1.6, MAX_SPEED = 45, COUPLING = 14, MIN_LEVER = .3;

// Use a short least-squares fit so the result doesn't depend on pointer event frequency.
function fit(points, end, windowMs) {
 const last = points[end];
 let n=0, st=0, sx=0, sy=0, stt=0, stx=0, sty=0;
 for(let i=end; i>=0 && last.t-points[i].t<=windowMs; --i) {
  const p=points[i], t=(p.t-last.t)/1000;
  n++; st+=t; sx+=p.x; sy+=p.y; stt+=t*t; stx+=t*p.x; sty+=t*p.y;
 }
 // A slow frame can leave only one sample, or a stationary lift and its
 // duplicate. Widen just those sparse windows by at most one recent move.
 if(n<=2 && end>=n && last.t-points[end-n].t<=125 &&
    (n===1 || (last.x===points[end-1].x && last.y===points[end-1].y))) {
  return fit(points,end,last.t-points[end-n].t);
 }
 const den=n*stt-st*st;
 if(den<1e-12)return {vx:0,vy:0};
 return {vx:(n*stx-st*sx)/den,vy:(n*sty-st*sy)/den};
}

export function impulse(points,mouse,dial,heading,release) {
 const last=points.at(-1);
 let at=last, {vx,vy}=fit(points,points.length-1,release?70:40);
 // A mouse typically slows down just before the button comes up.
 if(mouse && release) {
  vx=vy=0;
  for(let i=points.length-1;i>0 && last.t-points[i].t<=250;i--) {
   const v=fit(points,i,50);
   if(Math.hypot(v.vx,v.vy)>Math.hypot(vx,vy)) {
    vx=v.vx;vy=v.vy;at=points[i];
   }
  }
 }
 const speed=Math.hypot(vx,vy);
 if(speed<1)return {omega:0};
 const ux=vx/speed,uy=vy/speed;
 const offset=((at.x-dial.x)*uy-(at.y-dial.y)*ux)/dial.r;
 const lever=Math.min(1,Math.max(MIN_LEVER,Math.abs(offset)));
 let sign=Math.sign(offset);
 if(Math.abs(offset)<.12) {
  const push=Math.sin(heading)*uy+Math.cos(heading)*ux;
  sign=Math.abs(push)>.15?Math.sign(push):sign||1;
 }
 const omega=sign*Math.min(MAX_SPEED,K*lever*speed*(mouse?2:1)/dial.r);
 return {omega,ux,uy};
}

export class Spin {
 constructor(angle) {
  this.angle=angle;
  this.origin=angle;
  this.fullTurn=false;
  this.omega=0;
  this.friction=.6;
  this.remaining=0;
 }
 push(w,seconds) {
  if(Math.abs(w)>.6 && (Math.abs(w)>Math.abs(this.omega)||Math.sign(w)!==Math.sign(this.omega))) {
   this.omega+=(w-this.omega)*Math.min(1,COUPLING*seconds);
  }
 }
 release(w) {
  if(w && (Math.abs(w)>Math.abs(this.omega)||Math.sign(w)!==Math.sign(this.omega)))this.omega=w;
  this.friction=.6*(.88+Math.random()*.24);
 }
 canLand() {
  if(!this.fullTurn || Math.abs(this.omega)>1.2)return false;
  const slot=Math.round(this.angle/STEP);
  if(Math.abs(this.angle-slot*STEP)>STEP/12)return false;
  // Near the portrait centre, check where all remaining bounces would end.
  // Run the same physics on a copy so a slow pass into the next slot stays live.
  const preview=Object.assign(new Spin(this.origin),this);
  return preview.advance(30) && Math.round(preview.angle/STEP)===slot;
 }
 advance(seconds) {
  this.remaining+=seconds;
  while(this.remaining>=H) {
   this.remaining-=H;
   const w=this.omega;
   const catchForce=-2.5*Math.sin(12*this.angle);
   if(Math.abs(w)<.03 && Math.abs(catchForce)<=this.friction) {
    this.omega=0;this.remaining=0;return true;
   }
   const drag=this.friction+.18*Math.abs(w)+.02*w*w;
   const next=w+(catchForce-Math.sign(w||catchForce)*drag)*H;
   this.omega=w*next<0?0:next;
   this.angle+=this.omega*H;
   // Track the true angle before snapping or wrapping. Rocking back and forth
   // over the same few portraits cannot add up to a turn.
   if(Math.abs(this.angle-this.origin)>=TAU)this.fullTurn=true;
  }
  return false;
 }
}

// All endings approach the same divider. Half roll over, half return,
// with the returns split evenly between the familiar bounce and a quick snap.
const OUT=.52;
export class Landing {
 constructor(spin,roll=Math.random()) {
  const slot=Math.round(spin.angle/STEP);
  const dir=Math.sign(spin.omega)||Math.sign(spin.angle-spin.origin)||1;
  this.forward=roll>=.5;
  this.duration=this.forward ? .40 : (roll<.25 ? .205 : .13);
  this.target=(slot+(this.forward?dir:0))*STEP;
  this.start=spin.angle;
  this.edge=(slot+dir*.455)*STEP;
  this.velocity=spin.omega;
  this.elapsed=0;
  this.done=false;
 }
 advance(dt) {
  this.elapsed+=dt;
  if(this.elapsed>=OUT+this.duration){
   this.done=true;
   return this.target;
  }
  if(this.elapsed<OUT){
   // Hermite interpolation preserves the incoming speed and stops at the edge.
   const t=this.elapsed/OUT;
   return this.start+(this.edge-this.start)*t*t*(3-2*t)+this.velocity*OUT*t*(1-t)**2;
  }
  const t=(this.elapsed-OUT)/this.duration;
  // Creep over the divider, then roll down into the next portrait.
  const progress=this.forward?t*t*(3-2*t):t*t*(2-t);
  return this.edge+(this.target-this.edge)*progress;
 }
}

// Stroke and projected lever from the original dial, in viewport coordinates.
export class Trail {
 constructor(canvas) {
  this.ctx=canvas.getContext('2d');
  this.points=[];
  this.resize=()=>{
   const dpr=Math.min(3,devicePixelRatio||1);
   canvas.width=Math.round(innerWidth*dpr);canvas.height=Math.round(innerHeight*dpr);
   this.ctx.setTransform(dpr,0,0,dpr,0,0);
  };
  this.resize();
  window.addEventListener('resize',this.resize);
 }
 reset() {
  this.points=[];this.guide=null;
  cancelAnimationFrame(this.frame);this.frame=0;
  this.ctx.clearRect(0,0,innerWidth,innerHeight);
 }
 add(list) {
  for(const p of list) {
   const prev=this.points.at(-1);
   if(!prev||Math.hypot(p.x-prev.x,p.y-prev.y)>1.5)this.points.push(p);
  }
  this.schedule();
 }
 release(dial,at,{ux,uy},light) {
  if(ux===undefined)return;
  const d=(at.x-dial.x)*ux+(at.y-dial.y)*uy;
  this.guide={dial,ux,uy,x:at.x-d*ux,y:at.y-d*uy,t:performance.now(),light};
  this.schedule();
 }
 schedule(){
  if(!this.frame)this.frame=requestAnimationFrame(now=>this.paint(now));
 }
 paint(now) {
  this.frame=0;
  const c=this.ctx;
  c.clearRect(0,0,innerWidth,innerHeight);
  this.points=this.points.filter(p=>now-p.t<260);
  if(this.points.length>1)this.ribbon(now);
  if(this.guide){
   const {dial,ux,uy,x,y,t,light}=this.guide, a=Math.min(1,1-(now-t)*.00035);
   if(a<=0)this.guide=null;
   else{
    const len=Math.hypot(innerWidth,innerHeight);
    c.save();c.setLineDash([4,6]);c.lineWidth=1;
    c.strokeStyle=light?'rgba(52,21,62,.42)':'rgba(255,255,255,.4)';
    c.globalAlpha=a;
    c.beginPath();c.moveTo(x-ux*len,y-uy*len);c.lineTo(x+ux*len,y+uy*len);c.stroke();
    c.strokeStyle=light?'rgba(128,35,38,.65)':'rgba(255,214,120,.7)';
    c.beginPath();c.moveTo(dial.x,dial.y);c.lineTo(x,y);c.stroke();c.restore();
   }
  }
  if(this.points.length||this.guide)this.schedule();
 }
 ribbon(now){
  const c=this.ctx,pts=this.points,head=pts.at(-1),left=[],right=[];
  let nx=0,ny=0,r=0;
  for(let i=0;i<pts.length;i++){
   const a=pts[Math.max(0,i-1)],b=pts[Math.min(i+1,pts.length-1)],p=pts[i];
   const dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy);
   if(len){nx=-dy/len;ny=dx/len}
   const f=Math.min(1,1-(now-p.t)/260);
   r=(1+5*f)*Math.min(1,f*3);
   left.push([p.x+nx*r,p.y+ny*r]);right.push([p.x-nx*r,p.y-ny*r]);
  }
  const g=c.createLinearGradient(pts[0].x,pts[0].y,head.x,head.y);
  g.addColorStop(0,'rgba(255,255,255,0)');g.addColorStop(1,'rgba(255,255,255,.55)');
  const side=s=>{
   for(let i=1;i<s.length-1;i++)c.quadraticCurveTo(...s[i],(s[i][0]+s[i+1][0])/2,(s[i][1]+s[i+1][1])/2);
   c.lineTo(...s.at(-1));
  };
  c.fillStyle=g;c.beginPath();c.moveTo(...left[0]);side(left);
  const angle=Math.atan2(ny,nx);
  c.arc(head.x,head.y,r,angle,angle-Math.PI,true);
  side(right.reverse());c.closePath();c.fill();
 }
}
