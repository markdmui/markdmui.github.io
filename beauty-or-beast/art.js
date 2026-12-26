// All source art uses the same portrait registration, at 941 x 1672.
const W=941,H=1672,pi=Math.PI,step=pi/6;
export const layouts=['Storybook','Compact','Carnival','Vinyl'];
export const names=['Beauty','Lovely','Smarty','Goofball','Grump','Beast'];
const titles=[
 ['Beauty!','Lovely!','Smarty','Goofball','Grumpy!','Total Hag!'],
 ['Handsome!','Charming!','Smarty','Goofball','Grumpy!','Total Troll!']
];
const centers=[
 [[470,482],[669,545],[819,665],[835,837],[795,1018],[654,1162],[470,1243],[269,1153],[122,993],[106,830],[138,655],[286,525]],
 [[465,602],[670,650],[808,780],[842,968],[801,1162],[664,1312],[465,1328],[278,1308],[118,1160],[97,964],[116,790],[268,639]],
 [[470,191],[626,231],[782,355],[768,512],[772,621],[642,804],[470,800],[322,756],[193,632],[158,512],[159,333],[310,235]],
 [[466,423],[647,452],[786,587],[818,754],[778,909],[649,1041],[459,1068],[281,1033],[156,909],[117,751],[151,586],[278,458]]
];
const accents=['#ffc541','#ff95c6','#e5ff21','#6ceadc'];
const colors=[['#ffd78b','#ffd78b','#f8c165'],['#ffbddb','#ffbada','#f38fbc'],['#1c0034','#1c0034','#10001d'],['#00acab','#00a7a2','#007977']];
function layer(w=W,h=H){
 const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
 return canvas.getContext('2d');
}
function path(c,pts){c.beginPath();for(const [x,y] of pts)c.lineTo(x,y);c.closePath()}
function circle(c,x,y,r){c.beginPath();c.arc(x,y,r,0,2*pi)}
function fill(c,color){c.fillStyle=color;c.fill()}
function line(c,color,width){c.strokeStyle=color;c.lineWidth=width;c.stroke()}
function grad(c,y,h,...colors){
 const g=c.createLinearGradient(0,y,0,y+h);
 colors.forEach((v,i)=>g.addColorStop(i/(colors.length-1),v));return g
}
function spin(c,x,y,r){c.translate(x,y);c.rotate(r);c.translate(-x,-y)}
function cut(c,x,y,r,src,sx,sy,sr){
 c.save();circle(c,x,y,r);c.clip();
 c.drawImage(src,sx-sr,sy-sr,sr*2,sr*2,x-r,y-r,r*2,r*2);c.restore()
}
export const letters=new Image();
letters.src="assets/letters.webp";
export const lines=['Beauty!','Lovely!','Smarty','Goofball','Grumpy!','Total Hag!','Handsome!','Charming!','Total Troll!'];
function label(c,txt,x,y,width,size,col,weight='bold',family='Arial, sans-serif',outline,sw=8){
 if(letters.naturalWidth&&txt!=='?'&&family.startsWith('Brush')){
  const h=width*.39;
  c.drawImage(letters,0,lines.indexOf(txt)*200,510,200,x-width/2,y-h/2,width,h);return
 }
 if(letters.naturalWidth&&family.startsWith('Impact')){
  if(col==='#b52ae7')return;
  const n=['LOVELY!','CHARMING!','SMARTY','GOOFBALL','GRUMPY!','HAG!','TROLL!','SPINNING'].indexOf(txt);
  if(n>=0){c.drawImage(letters,0,1800+n*218,830,218,x-415,y-109,830,218);return}
 }
 c.save();c.font=weight+' '+size+'px '+family;c.textAlign='center';c.textBaseline='middle';
 c.lineJoin='round';if(outline){c.strokeStyle=outline;c.lineWidth=sw;c.strokeText(txt,x,y,width)}
 c.fillStyle=col;c.fillText(txt,x,y,width);c.restore()
}
function arrow(c,x,y,angle,color){
 c.save();c.translate(x,y);c.rotate(angle);
 path(c,[[-21,-5],[21,-5],[21,27],[43,27],[0,100],[-43,27],[-21,27]]);c.lineJoin='round';
 c.shadowColor='#000b';c.shadowBlur=13;c.shadowOffsetY=5;fill(c,color);c.shadowColor='transparent';line(c,'#31082f',6);
 c.restore()
}
// Wheel numbering always runs clockwise, including the upright duplicates.
export function personality(type,slot){return (slot+(type===1?5:0)+12)%6}
// Clip six stickers along their cream edges in the original men's artwork.
// Each sprite orbits twice on the record, without rolling with the grooves.
const stickers=[
 [377, 959, 169, 212, 'M519,962 508,959 493,959 484,961 468,969 440,968 423,974 407,986 397,1005 385,1021 379,1038 377,1069 381,1086 381,1096 386,1108 380,1136 384,1141 433,1165 451,1170 471,1168 478,1159 487,1158 493,1153 496,1147 495,1126 512,1093 513,1078 525,1060 528,1043 527,1036 538,1026 545,1011 545,994 539,979 529,968Z'],
 [559, 365, 167, 191, 'M698,372 686,369 676,370 663,365 650,365 637,370 613,370 600,376 590,386 585,396 577,400 568,412 565,428 565,443 567,448 565,462 568,472 567,482 569,493 559,504 560,512 593,539 618,554 632,555 637,552 646,537 663,537 672,531 675,526 677,513 697,481 699,464 713,453 716,440 724,429 724,414 722,409 713,401 713,388 707,378Z'],
 [683, 489, 175, 190, 'M798,490 757,491 734,504 723,504 716,507 706,518 704,526 696,536 695,544 686,556 686,564 683,569 683,582 689,594 689,603 693,613 703,622 713,626 717,647 726,663 737,673 749,678 764,678 774,674 814,636 824,634 831,629 840,616 841,600 845,593 852,587 856,578 857,568 850,552 851,544 848,536 835,522 824,517 820,505 811,496Z'],
 [724, 660, 197, 184, 'M845,660 832,661 822,667 815,665 797,667 789,671 782,678 778,687 761,693 753,702 746,701 736,707 731,716 731,725 729,728 729,740 731,744 725,751 724,764 732,775 732,783 737,790 754,800 761,815 778,834 793,842 818,842 848,827 861,817 876,817 884,811 891,810 900,805 908,797 913,787 913,772 920,759 920,750 917,744 917,728 912,720 907,717 907,709 904,701 897,694 884,691 880,680 870,670 859,669 853,663Z'],
 [672, 839, 194, 158, 'M674,885 672,890 672,910 681,927 689,934 691,947 705,960 708,970 718,981 737,992 753,996 776,996 801,988 834,989 851,983 863,969 865,962 864,946 847,917 854,902 852,895 854,883 851,876 840,868 836,860 831,856 823,854 812,856 801,848 780,840 756,839 736,845 720,854 703,870 698,865 690,866 684,872 682,880Z'],
 [181, 361, 187, 200, 'M264,362 224,375 219,380 218,385 209,394 207,404 198,413 195,422 187,423 181,428 181,435 193,457 189,466 189,479 196,494 204,498 208,506 219,509 226,519 241,526 274,555 285,560 307,559 318,555 327,546 330,540 328,526 335,516 333,504 338,496 351,496 362,488 366,479 366,464 361,450 342,431 345,424 343,414 335,408 323,407 322,394 319,390 312,387 312,382 308,374 300,366 292,362Z']
];
function vinylSprites(disc,src){
 const sheen=disc.createConicGradient(.31,472,472);
 for(let j=0;j<2;j++){
  for(const [offset,color] of [[0,'#100f11'],[.18,'#211f21'],[.29,'#544f4e'],[.39,'#242224'],[.58,'#111013'],[.71,'#1c1a1d'],[.76,'#302e30'],[.87,'#141316']]){
   sheen.addColorStop((j+offset)/2,color)
  }
 }
 sheen.addColorStop(1,'#100f11');
 circle(disc,472,472,463);fill(disc,sheen);
 for(let r=153;r<461;r+=2.2){
  circle(disc,472,472,r);line(disc,'#0005',1.15);
  circle(disc,472,472,r+.95);line(disc,'#fff1',.8)
 }
 cut(disc,472,472,151,src,466,746,151);
 return stickers.map(([x,y,w,h,outline])=>{
  const sprite=layer(w+6,h+6);
  sprite.translate(3-x,3-y);
  sprite.clip(new Path2D(outline));
  sprite.drawImage(src,0,0);
  return sprite.canvas
 })
}
export class Board{
 constructor(id,image){
  this.id=id;this.t=id>>2;this.m=id%2;this.slot=this.t===0?6:0;
  const c=layer();c.drawImage(image,0,0,W,H);this.src=c.canvas;
  this.base=layer();this.base.drawImage(this.src,0,0);
  const root=document.documentElement.style;
  root.setProperty('--bg','url("assets/'+id+'.webp")');root.setProperty('--accent',accents[this.t]);
  ['--top','--bottom','--back'].forEach((v,i)=>root.setProperty(v,colors[this.t][i]));
  this.setup();
 }
 setup(){
  const c=this.base,s=this.src;
  if(this.t===0){
   // Mirror the clean half of the hub underneath the separate spinning hand.
   c.save();path(c,[[421,813],[515,813],[518,1044],[471,1105],[420,1040]]);c.clip();
   c.translate(0,1652);c.scale(1,-1);c.drawImage(s,0,0);c.restore();
   c.save();path(c,[[410,990],[531,990],[527,1064],[481,1095],[458,1095],[409,1074]]);c.clip();
   c.drawImage(s,610,753,43,59,410,990,123,106);c.restore();
  }else if(this.t===1){
   // The chrome rim and heart stay still. Each pan rides on the same turntable.
   c.save();circle(c,469,972,491);c.arc(469,972,225,0,2*pi,true);c.clip('evenodd');
   c.fillStyle=grad(c,480,990,'#ffa4d5','#f98dc5','#ffcbe5','#fc99bf');c.fillRect(0,470,W,1030);
   c.restore();
   this.pans=centers[1].map(([x,y],i)=>{
    const a=layer(214,214);
    if(i===0){x=465;y=1328}
    circle(a,107,107,105);fill(a,grad(a,1,206,'white','#a05079','#fff','#c37196','white'));
    cut(a,107,107,99,s,x,y,i===3||i===9?94:96);
    circle(a,107,107,99);line(a,'#fff7',2);return a.canvas
   });
  }else if(this.t===2){
   // Restore the small arc of bulbs hidden under the original indicator.
   c.save();path(c,[[389,0],[550,0],[536,47],[477,98],[460,98],[403,47]]);c.clip();
   c.drawImage(s,340,1,45,38,388,0,165,54);
   c.save();circle(c,470,489,445);c.clip();spin(c,470,489,.288);c.drawImage(s,0,0);c.restore();c.restore();
  }else{
   const disc=layer(944,944);
   circle(disc,472,472,471);fill(disc,'#151316');
   if(this.m)this.faces=vinylSprites(disc,s);
   else{
   cut(disc,472,472,464,s,467,749,464);
   // Fill the space behind the fixed stylus with the opposite copy of the same face.
   disc.save();path(disc,[[427,0],[506,0],[491,46],[472,76],[450,49]]);disc.clip();
   disc.fillStyle="#171517";disc.fillRect(390,0,164,94);disc.drawImage(s,405,965,123,68,404,36,123,68);
   disc.save();disc.beginPath();disc.rect(400,0,145,22);disc.clip();
   spin(disc,472,472,.25);disc.drawImage(s,5,-277);disc.restore();disc.restore();
   }
   circle(disc,472,472,465);line(disc,'#161418',9);
   this.record=disc.canvas;
  }
 }
 draw(c,r,slot,moving=false,pulse=0,short=false){
  c.drawImage(this.base.canvas,0,0);
  const t=this.t,ref=this.src;
  c.save();
  if(t===0){
   c.save();spin(c,468,822,r);
   path(c,[[438,819],[496,819],[487,996],[509,996],[468,1085],[424,996],[445,996]]);
   c.shadowColor='#3705118c';c.shadowBlur=7;c.shadowOffsetY=5;fill(c,grad(c,819,274,"#940613","#ff4719","#e51108"));c.shadowColor='transparent';
   line(c,'#4c1406',9);line(c,'#ffbd33',5);
   c.restore();cut(c,468,822,36,ref,468,822,36);
  }
  if(t===1){
   c.save();spin(c,469,972,r);
   for(let i=0;i<12;i++){
    c.save();spin(c,469,972,i*step+step/2);
    path(c,[[467,742],[470,484],[472,742]]);fill(c,'#ffffff96');c.restore()
   }
   c.restore();
   for(let i=0;i<12;i++){
    let a=i*step+r,x=469+382*Math.sin(a),y=972-382*Math.cos(a);
    c.drawImage(this.pans[i],x-101,y-101,202,202);
   }
   path(c,[[408,453],[522,453],[523,466],[465,541],[410,468]]);c.clip();c.drawImage(ref,0,0);
  }
  if(t===3){
   c.save();spin(c,467,749,r);c.drawImage(this.record,-5,277);c.restore();
   if(this.faces){
    for(let i=0;i<12;i++){
     const a=r+i*step,face=this.faces[i%6];
     const w=face.width*.87,h=face.height*.87;
     c.drawImage(face,467+357*Math.sin(a)-w/2,749-357*Math.cos(a)-h/2,w,h)
    }
   }
   path(c,[[402,245],[513,245],[519,285],[467,360],[417,291]]);c.clip();c.drawImage(ref,0,0)
  }
  c.restore();
  if(moving||slot%6!==this.slot%6)this.reveal(c,slot,moving,pulse,short);
  if(t===2){c.save();spin(c,470,489,r);arrow(c,470,32,0,'#dfff00');c.restore()}
  if(!moving&&pulse>0)this.celebrate(c,slot,pulse);
 }
 reveal(c,slot,moving,pulse,short){
  const t=this.t,s=this.src,m=this.m,p=personality(t,slot);
  let [sx,sy]=centers[t][slot];
  if(t===1&&slot===0)[sx,sy]=centers[t][6];
  const caption=moving?'?':titles[m][p];
  c.save();
  if(t===0){
   if(!moving){
    c.translate(467,1488);c.rotate(-.012);
    c.beginPath();c.moveTo(-306,-35);c.quadraticCurveTo(0,-100,306,-35);c.lineTo(297,66);c.quadraticCurveTo(0,23,-297,66);c.closePath();fill(c,'#044543');
    label(c,caption,0,5,545,83,'#fff1c8')
   }
  }else if(t===1){
   c.beginPath();c.ellipse(469,247,338,171,0,0,pi*2);fill(c,grad(c,80,339,'#c3ebff','#ecfaff','#badef6'));c.clip();
   if(!moving){
    cut(c,344,243,144,s,sx,sy,91);circle(c,344,243,144);line(c,'white',6)
   }
   c.translate(moving?470:623,243);c.rotate(-.1);
   label(c,caption,0,0,moving?400:261,moving?152:75,'#de034e','italic 900','Brush Script MT, Georgia,serif','#fff',5)
  }else if(t===2){
   // Alternate winners get a spotlight in front of the wheel, with the same neon palette.
   const y=1130;
   c.beginPath();c.moveTo(0,942);c.lineTo(288,916);c.lineTo(451,885);c.lineTo(630,917);c.lineTo(941,940);c.lineTo(941,1556);c.lineTo(0,1556);c.closePath();
   fill(c,grad(c,916,640,'#200138','#4c0767','#1d002e'));
   for(let k=0;k<52;k++){
    c.save();c.translate((k*291+37)%950,970+(k*97)%560);c.rotate(k*1.3);
    c.fillStyle=['#ff8542','#ffcdf9','#eb48c0','#df3'][k%4];c.fillRect(-5,-10,10,21);c.restore()
   }
   c.save();c.translate(470,y+66);
   const size=1+pulse*.08;c.scale(size,size);
   for(let l=0;l<2;l++){
    let pts=[];for(let i=0;i<36;i++){const a=i*pi/18+(l?.12:0),f=(i%2?.59:1)*(l?.92:1);pts.push([452*f*Math.cos(a),300*f*Math.sin(a)])}
    path(c,pts);fill(c,l?'#e3ff10':'#cd29fd')
   }
   c.restore();
   circle(c,470,y,236);fill(c,'#2a083e');line(c,'#fbca30',9);
   if(moving)label(c,'?',470,y,200,275,'#fff');
   else{cut(c,470,y,220,s,sx,sy,[84,80,78,91,81,84][p]);circle(c,470,y,221);line(c,'#15041d',9)}
   c.translate(470,1404);c.rotate(-.078);c.transform(1,0,-.17,1,0,0);
   if(short){c.restore();return}
   const txt=moving?'SPINNING':(p===5?(m?'TROLL!':'HAG!'):caption.toUpperCase());
   label(c,txt,3,13,746,152,'#b52ae7','900','Impact,Arial,sans-serif','#0f031a',29);
   label(c,txt,0,0,746,152,'#e6ff04','900','Impact,Arial,sans-serif','#0f031a',18);
  }else{
   c.beginPath();c.roundRect(43,1205,853,212,43);fill(c,grad(c,1206,208,'#ffdfa4','#ffefcc','#ffdeab'));c.clip();
   if(!moving){cut(c,214,1313,146,s,sx,sy,91)}
   c.translate(moving?468:594,1310);c.rotate(-.055);
   label(c,caption,0,2,454,107,'#c51513','italic 900','Brush Script MT, Georgia,serif','#ffedcc',4)
  }
  c.restore()
 }
 celebrate(c,slot,q){
  const t=this.t,p=personality(t,slot);
  let [x,y]=centers[t][slot];
  if(t===1)[x,y]=[469,590];if(t===3)[x,y]=[467,427];
  c.save();c.globalAlpha=Math.min(1,q*2.7);
  circle(c,x,y,t===0?119:103);line(c,p<2?'#fff8a3':p>3?'#ff745c':'#fff',4+4*q);
  if(p<2)for(let i=0;i<(p===0?72:20);i++){
   const b=i*2.4,d=(1-q)*(310+(i*47)%680);
   c.save();c.translate(x+Math.cos(b)*d,y+Math.sin(b)*d+470*(1-q)**2);
   c.rotate(i+q*8);c.fillStyle=['#ffbe23','#fffde8','#f54589','#50ece2'][i%4];c.fillRect(-5,-10,10,20);c.restore();
  }
  c.restore()
 }
}
