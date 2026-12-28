import * as db from './backend.js';

const $=i=>document.getElementById(i),esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
// kind: w = weight and reps, h = timed hold, c = cardio. eq: bar | db | other
const LIB={
 Legs:'Squat|bar,Front squat|bar,Romanian deadlift|bar,Hip thrust|bar,Leg press,Leg extension,Leg curl,Lunge|db,Calf raise',
 Back:'Deadlift|bar,Barbell row|bar,Pull-up,Lat pulldown,Seated cable row,Dumbbell row|db,Face pull',
 Chest:'Bench press|bar,Incline bench press|bar,Dumbbell press|db,Chest fly,Push-up,Dip',
 Shoulders:'Overhead press|bar,Dumbbell shoulder press|db,Lateral raise|db,Rear delt fly|db',
 Arms:'Barbell curl|bar,Dumbbell curl|db,Hammer curl|db,Triceps pushdown,Skull crusher',
 Core:'Plank||h,Side plank||h,Crunch,Hanging leg raise,Cable crunch',
 Cardio:'Running||c,Walking||c,Cycling||c,Rowing machine||c,Elliptical||c,Swimming||c,Stair climber||c,Jump rope||c'};
const X={};for(const g in LIB)LIB[g].split(',').forEach(s=>{const[n,e,k]=s.split('|');X[n]={g,e:e||'other',k:k||'w'}});
const K={w:{a:'kg',b:'reps',sa:2.5,sb:1,da:20,db:8},h:{a:'seconds',sa:5,da:30,db:0},c:{a:'minutes',b:'km',sa:1,sb:.5,da:20,db:0}};
const ls={get(k,d){try{return JSON.parse(localStorage.getItem('wl-'+uid+'-'+k))??d}catch{return d}},set(k,v){try{localStorage.setItem('wl-'+uid+'-'+k,JSON.stringify(v));return true}catch{return false}}};
const iso=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
const today=()=>iso(new Date()),pd=s=>new Date(s+'T12:00');
const fd=(s,o={weekday:'short',day:'numeric',month:'short'})=>pd(s).toLocaleDateString('en-GB',o);
const n1=v=>String(Math.round(v*100)/100),num=v=>{const x=parseFloat(String(v).replace(',','.'));return isFinite(x)&&x>=0?Math.min(99999,Math.round(x*100)/100):0};
const pl=(n,w)=>n+' '+w+(n===1?'':'s');

let uid=null,S={tab:'home',ex:'Squat',k:'w',a:0,b:0,day:null,edit:null},plan=null;
let remote={},D={},month=new Date(),pex=null,ready=false,pending=false,cached=false,undo=null,tt;
const cur=()=>S.day||today(),kind=x=>X[x]?.k||custom[x]||'w';
let custom={};

/* data: one document per day, sets keyed by id; backend.js keeps a copy on the device and sends changes */
function build(){
  D={};custom={};
  for(const d in remote){const l=Object.entries(remote[d]).map(([id,s])=>({...s,id,d})).filter(s=>!s.del&&typeof s.x==='string'&&K[s.k]).sort((p,q)=>p.t-q.t);
    if(l.length){D[d]=l;l.forEach(s=>{if(!X[s.x])custom[s.x]=K[s.k]?s.k:'w'})}}
}
const dates=()=>Object.keys(D).sort().reverse();
const of=x=>dates().reverse().flatMap(d=>D[d].filter(s=>s.x===x));
function put(d,id,v){
  (remote[d]??={})[id]={...remote[d][id],...v};pending=true;build();draw();
  db.save(d,id,v).catch(e=>{console.error(e);toast('This browser isn’t storing data, so stay online until it says saved')});
}
function putAll(d,all){
  for(const id in all)(remote[d]??={})[id]={...remote[d][id],...all[id]};pending=true;build();draw();
  db.saveMany(d,all).catch(e=>{console.error(e);toast('This browser isn’t storing data, so stay online until it says saved')});
}
function status(t){$('stat').textContent=t}
const online=()=>status(!ready?'':pending?(navigator.onLine?'Saving…':'No connection. Your sets are kept on this device and will be saved when you’re back online.'):cached?'Showing the copy on this device. Checking for newer workouts…':'All sets saved');
addEventListener('online',online);addEventListener('offline',online);

/* scoring */
const orm=s=>s.b<=1?s.a*s.b:s.a*(1+s.b/30);
function metric(k,all){
  if(k==='h')return{f:s=>s.a,u:'s',n:'longest hold'};
  if(k==='c')return all.some(s=>s.b>0)?{f:s=>s.b,u:'km',n:'longest distance'}:{f:s=>s.a,u:'min',n:'longest session'};
  return all.some(s=>s.a>0)?{f:orm,u:'kg',n:'estimated one-rep max'}:{f:s=>s.b,u:'reps',n:'most reps in a set'};
}
function best(s){const all=of(s.x),m=metric(s.k,all),p=all.filter(o=>o.d<s.d||(o.d===s.d&&o.t<s.t));return p.length>0&&m.f(s)>Math.max(...p.map(m.f))+1e-9}
const lab=s=>s.k==='h'?n1(s.a)+' s':s.k==='c'?n1(s.a)+' min'+(s.b?' · '+n1(s.b)+' km':''):s.a?n1(s.a)+' kg × '+n1(s.b):n1(s.b)+' reps';
const groups=l=>{const m=new Map;l.forEach(s=>m.has(s.x)?m.get(s.x).push(s):m.set(s.x,[s]));return[...m]};

/* logger */
const prevDay=x=>dates().find(d=>d<cur()&&D[d].some(s=>s.x===x));
function choose(x,k){
  S.ex=x;S.k=k||kind(x);S.edit=null;ls.set('ex',x);ls.set('k',S.k);
  const now=(D[cur()]||[]).filter(s=>s.x===x),pv=prevDay(x),old=pv?D[pv].filter(s=>s.x===x):[];
  const s=now.at(-1)||old[0]||of(x).at(-1),d=K[S.k];
  S.a=s?s.a:(S.k==='w'&&(X[x]?.g==='Core'||/^(Pull-up|Push-up|Dip)$/.test(x))?0:d.da);S.b=s?s.b:d.db;
  fill();draw();
}
function fill(){$('a').value=n1(S.a);$('b').value=n1(S.b)}
const PL=[[25,'#d8232a',62,13],[20,'#1f5fc4',62,12],[15,'#ffd21f',56,11],[10,'#1f9d4d',48,10],[5,'#f4f1ee',36,8],[2.5,'#2b2626',29,7],[1.25,'#b9b3b0',23,6]];
function pic(){
  const e=X[S.ex]?.e,w=S.a;
  if(S.k!=='w'||e==='other'||!e||!w)return'';
  if(e==='db'){const h=26+Math.min(34,w*.8);
    const hd=(x)=>`<rect x="${x}" y="${75-h}" width="34" height="${h*2}" rx="7" fill="#2b2626" stroke="#fff" stroke-width="2"/><rect x="${x+5}" y="${80-h}" width="7" height="${h*2-10}" rx="3" fill="#fff3"/>`;
    return`<svg viewBox="0 0 400 150" aria-hidden="true"><rect x="140" y="65" width="120" height="20" rx="8" fill="#d9d4d1"/><path d="M160 65v20m10-20v20m10-20v20m10-20v20m10-20v20m10-20v20m10-20v20m10-20v20" stroke="#8d8582" stroke-width="2"/>${hd(108)}${hd(74)}${hd(258)}${hd(292)}</svg><p>${n1(w)} kg in each hand</p>`}
  if(w<20)return'<p>Lighter than a 20 kg bar</p>';
  let r=(w-20)/2,x=0,L=[],g='';
  for(const p of PL)while(r>=p[0]-1e-9&&L.length<14){L.push(p);r-=p[0]}
  const sc=Math.min(1,110/L.reduce((q,p)=>q+p[3]+2,1));
  L.forEach(p=>{const t=p[3]*sc;for(const s of[1,-1]){const c=s>0?276+x:124-x-t;g+=`<rect x="${c}" y="${75-p[2]}" width="${t}" height="${p[2]*2}" rx="3" fill="${p[1]}" stroke="#fff" stroke-width="1.5"/>`}x+=t+2*sc});
  const cnt={};L.forEach(p=>cnt[p[0]]=(cnt[p[0]]||0)+1);
  const txt=L.length?'Each side: '+Object.keys(cnt).sort((p,q)=>q-p).map(k=>(cnt[k]>1?cnt[k]+' × ':'')+k).join(' + ')+' kg':'Empty 20 kg bar';
  return`<svg viewBox="0 0 400 150" aria-hidden="true"><rect x="4" y="69" width="392" height="12" rx="4" fill="#d9d4d1"/><rect x="124" y="71" width="152" height="8" fill="#a39b98"/><rect x="4" y="70" width="392" height="3" fill="#fff"/><rect x="118" y="62" width="7" height="26" rx="2" fill="#efebe8"/><rect x="275" y="62" width="7" height="26" rx="2" fill="#efebe8"/>${g}</svg><p>${txt}${r>.01?' ('+n1(r*2)+' kg left over)':''}</p>`;
}
/* finishing: a "_fin" marker beside the day's sets; logging another set afterwards reopens the workout */
function finished(d){const f={...remote[d]?._fin},l=D[d];return!!(l&&f.t&&!f.del&&f.t>=Math.max(...l.map(s=>s.t)))}
function mins(l){const f=l[0];if(f.t<1e12)return 0; // imported sets have no clock time
  return Math.round((l.at(-1).t-f.t)/60000+(f.k==='c'?f.a:0))}
function showSum(){
  const d=today(),l=D[d];if(!l)return;
  const m=mins(l),v=l.reduce((q,s)=>q+(s.k==='w'?s.a*s.b:0),0),km=l.reduce((q,s)=>q+(s.k==='c'?s.b:0),0),bs=groups(l).map(([,s])=>s.filter(best).at(-1)).filter(Boolean);
  const kv=[['Exercises',groups(l).length],['Sets',l.length]];
  if(m>0)kv.unshift(['Time',m<60?m+' min':Math.floor(m/60)+' h '+m%60+' min']);
  if(v)kv.push(['Total lifted',Math.round(v).toLocaleString('en-GB')+' kg']);if(km)kv.push(['Distance',n1(km)+' km']);
  $('sd').textContent=fd(d,{weekday:'long',day:'numeric',month:'long'});
  $('sk').innerHTML=kv.map(([a,b])=>`<div class="kv"><span>${a}</span><b>${b}</b></div>`).join('');
  $('sp').innerHTML=bs.map(s=>`<span class="best">New best: ${esc(s.x)}, ${esc(lab(s))}</span>`).join('');
  $('sum').showModal();$('sok').focus();
}
function setHtml(s,tap){const b=best(s),t=esc(lab(s))+(b?'&nbsp;· best':'');return tap?`<button data-edit="${esc(s.id)}" class="${b?'best':''} ${S.edit===s.id?'on':''}" aria-label="Edit ${esc(lab(s))}">${t}</button>`:`<span class="${b?'best':''}">${t}</span>`}
function drawLog(){
  const k=K[S.k],l=D[cur()]||[],isT=cur()===today();
  $('xn').textContent=S.ex;$('day').value=cur();$('day').max=today();
  $('la').textContent=k.a;$('lb').textContent=k.b||'';$('rb').hidden=!k.b;
  $('go').textContent=S.edit?'Save change':S.k==='c'?'Log session':'Log set';$('ed').hidden=!S.edit;
  const p=prevDay(S.ex);$('last').textContent=p?'Last time, '+fd(p)+': '+D[p].filter(s=>s.x===S.ex).map(lab).join(', '):ready?'First time logging this one':'';
  $('pic').innerHTML=pic();
  const act=plan&&plan.d===cur()?plan.x:null,rec=[...new Set(dates().flatMap(d=>[...D[d]].reverse().map(s=>s.x)))].slice(0,8);
  const c=act||(rec.length?rec:['Squat','Bench press','Deadlift','Pull-up','Running']);
  $('chips').innerHTML=c.map(x=>`<button data-x="${esc(x)}" aria-pressed="${x===S.ex}" class="${act&&x!==S.ex&&l.some(s=>s.x===x)?'done':''}">${esc(x)}</button>`).join('');
  $('th').textContent=isT?'Today':fd(cur());
  $('today').innerHTML=l.length?groups(l).map(([x,s])=>`<div class="ex"><h3><button data-x="${esc(x)}">${esc(x)}</button></h3><div class="sets">${s.map(o=>setHtml(o,1)).join('')}</div></div>`).join('')+'<p class="mute">Tap a set to change or delete it.</p>'
    :`<p class="mute">${ready?'Nothing logged '+(isT?'yet. Set your numbers and tap the red button.':'on this day.'):'Loading your workouts…'}</p>`;
  const fn=isT&&finished(cur());$('fin').hidden=!isT||!l.length||!!S.edit;$('fin').textContent=fn?'View summary':'Finish workout';if(fn)$('th').textContent='Today, finished';
  tick();
}
function tick(){const l=D[today()],t=l&&cur()===today()?Math.max(...l.map(s=>s.t)):0,s=Math.floor((Date.now()-t)/1000);
  $('rest').textContent=t&&!finished(today())&&s>=0&&s<1200?'Rest '+Math.floor(s/60)+':'+String(s%60).padStart(2,'0'):''}
setInterval(tick,1000);

/* workouts: the start screen */
let shown=30,openDay=null;
const title=d=>{const y=new Date();y.setDate(y.getDate()-1);return d===today()?'Today':d===iso(y)?'Yesterday':fd(d,{weekday:'short',day:'numeric',month:'short',...(d.slice(0,4)===today().slice(0,4)?{}:{year:'numeric'})})};
function week(){const m=new Date();m.setDate(m.getDate()-(m.getDay()+6)%7);const w=dates().filter(d=>d>=iso(m)&&d<=today());
  return'This week: '+pl(w.length,'workout')+', '+pl(w.reduce((q,d)=>q+D[d].length,0),'set')}
const dayHtml=d=>groups(D[d]).map(([x,s])=>`<p>${esc(x)}</p><div class="sets">${s.map(o=>setHtml(o)).join('')}</div>`).join('');
const dayActs=(d,edit)=>`<div class="acts">${edit?`<button class="pill" data-day="${d}">Edit</button>`:''}${d===today()?'':`<button class="pill" data-again="${d}">Do this workout again</button>`}<button class="pill" data-strava="${d}">Export for Strava</button><button class="pill rmd" data-rmday="${d}">Delete workout</button></div>`;
function drawHome(){
  const ds=dates(),T=today();
  $('hw').textContent=ds.length?week():'';
  $('new').textContent=!D[T]?'New workout':finished(T)?'Add to today’s workout':'Continue workout';
  $('wl').innerHTML=ds.slice(0,shown).map(d=>{const l=D[d],m=l.every(s=>iso(new Date(s.t))===d)?mins(l):0;
    return`<details class="wo" data-wo="${d}" ${d===openDay?'open':''}><summary><h3>${title(d)}</h3><p>${groups(l).map(([x])=>esc(x)).join(', ')}</p><p class="mute">${pl(l.length,'set')}${m>0?' · '+(m<60?m+' min':Math.floor(m/60)+' h '+m%60+' min'):''}</p></summary><div class="wd">${d===openDay?dayHtml(d)+dayActs(d,1):''}</div></details>`}).join('')
    ||`<p class="mute" style="padding-top:20px">${ready?'No workouts yet. Tap New workout to log your first one.':'Loading your workouts…'}</p>`;
  $('more').hidden=ds.length<=shown;
}
/* a day's sets are filled in when it is opened, so a long list stays quick */
$('wl').addEventListener('toggle',e=>{const b=e.target,d=b.dataset?.wo;if(!d)return;
  if(b.open&&openDay!==d){openDay=d;b.querySelector('.wd').innerHTML=dayHtml(d)+dayActs(d,1);document.querySelectorAll('.wo[open]').forEach(o=>{if(o!==b)o.open=false})}
  else if(!b.open&&openDay===d)openDay=null},true);
$('more').onclick=()=>{shown+=30;drawHome()};
$('new').onclick=()=>{S.day=null;if(!D[today()]&&plan){plan=null;ls.set('plan',null)}tab('log');choose(S.ex,S.k)};

/* history */
function drawHist(){
  const y=month.getFullYear(),m=month.getMonth(),n=new Date(y,m+1,0).getDate(),off=(new Date(y,m,1).getDay()+6)%7,T=today();
  $('mn').textContent=month.toLocaleDateString('en-GB',{month:'long',year:'numeric'});
  $('mx').disabled=iso(new Date(y,m+1,1))>T;$('mx').style.opacity=$('mx').disabled?.4:1;
  $('wk').textContent=week();
  let h=['M','T','W','T','F','S','S'].map(c=>`<span>${c}</span>`).join('')+'<span></span>'.repeat(off);
  for(let i=1;i<=n;i++){const d=iso(new Date(y,m,i));h+=`<button data-day="${d}" class="${D[d]?'t':''} ${d===T?'now':''}" ${d>T?'disabled':''} aria-label="${fd(d)}${D[d]?', trained':''}">${i}</button>`}
  $('cal').innerHTML=h;
  const pre=iso(new Date(y,m,1)).slice(0,7),ds=dates().filter(d=>d.startsWith(pre));
  $('hist').innerHTML=ds.map(d=>`<div class="dayx" id="d-${d}"><div class="row"><h2>${fd(d)}</h2><button class="pill" data-day="${d}">Edit</button></div>${groups(D[d]).map(([x,s])=>`<p><b style="font-weight:600">${esc(x)}</b></p><div class="sets">${s.map(o=>setHtml(o)).join('')}</div>`).join('')}${dayActs(d)}</div>`).join('')
   ||`<p class="mute" style="padding-top:16px">${ready?'No workouts this month. Tap a day to add one you did earlier.':'Loading your workouts…'}</p>`;
}

/* progress */
function drawProg(){
  const xs=[...new Set(dates().flatMap(d=>D[d].map(s=>s.x)))];
  if(!xs.includes(pex))pex=xs.includes(S.ex)?S.ex:xs[0];
  $('ch').style.display=xs.length?'block':'none';$('px').hidden=!xs.length;
  if(!xs.length){$('ph').textContent='';$('ps').textContent=ready?'Log your first set and your progress shows up here.':'Loading your workouts…';$('pk').innerHTML='';return}
  $('px').innerHTML=[...xs].sort().map(x=>`<option ${x===pex?'selected':''}>${esc(x)}</option>`).join('');
  const all=of(pex),k=all[0].k,m=metric(k,all),top=all.reduce((p,s)=>m.f(s)>m.f(p)?s:p);
  const by={};all.forEach(s=>by[s.d]=Math.max(by[s.d]||0,m.f(s)));const pts=Object.entries(by);
  const r=v=>m.f===orm?Math.round(v*2)/2:n1(v);
  $('ph').textContent=r(m.f(top))+' '+m.u;$('ps').textContent=m.n[0].toUpperCase()+m.n.slice(1)+', from '+lab(top)+' on '+fd(top.d,{day:'numeric',month:'short',year:'numeric'});
  const kv=[['Workouts with this exercise',pts.length],[k==='c'?'Sessions':'Sets',all.length]];
  if(k==='w'&&all.some(s=>s.a>0)){const hv=all.reduce((p,s)=>s.a>p.a?s:p);kv.push(['Heaviest set',lab(hv)],['Total lifted',Math.round(all.reduce((q,s)=>q+s.a*s.b,0)).toLocaleString('en-GB')+' kg'])}
  if(k==='c'){kv.push(['Total time',n1(all.reduce((q,s)=>q+s.a,0))+' min'],['Total distance',n1(all.reduce((q,s)=>q+s.b,0))+' km']);
    const f=all.filter(s=>s.b>0&&s.a>0);if(f.length){let p=Math.round(Math.min(...f.map(s=>s.a/s.b))*60);kv.push(['Fastest average pace',Math.floor(p/60)+':'+String(p%60).padStart(2,'0')+' min/km'])}}
  $('pk').innerHTML=kv.map(([a,b])=>`<div class="kv"><span>${a}</span><b>${b}</b></div>`).join('');
  const W=$('ch').clientWidth||340,H=240,lo=Math.min(...pts.map(p=>p[1])),hi=Math.max(...pts.map(p=>p[1])),t0=+pd(pts[0][0]),t1=+pd(pts.at(-1)[0]);
  const px=d=>t1===t0?W/2:14+(pd(d)-t0)/(t1-t0)*(W-28),py=v=>hi===lo?110:190-(v-lo)/(hi-lo)*150;
  const e=pts.at(-1),P=pts.map(p=>px(p[0]).toFixed(1)+' '+py(p[1]).toFixed(1));
  $('ch').innerHTML=`<path d="M0 205H${W}" stroke="var(--line)"/><path d="M${P.join('L')}" fill="none" stroke="var(--hot)" stroke-width="3" stroke-linejoin="round"/>`
   +pts.map(p=>`<circle cx="${px(p[0])}" cy="${py(p[1])}" r="${pts.length>40?3:6}" fill="var(--hot)"><title>${fd(p[0])}: ${r(p[1])} ${m.u}</title></circle>`).join('')
   +(pts.length>1?`<text x="0" y="228">${fd(pts[0][0],{day:'numeric',month:'short'})}</text><text x="${px(pts[0][0])-10}" y="${py(pts[0][1])-14}">${r(pts[0][1])}</text>`:'')
   +`<text x="${pts.length>1?W:W/2}" y="228" text-anchor="${pts.length>1?'end':'middle'}">${fd(e[0],{day:'numeric',month:'short'})}</text><text x="${pts.length>1?W:W/2}" y="${py(e[1])-14}" text-anchor="${pts.length>1?'end':'middle'}" style="fill:var(--ink);font-weight:600">${r(e[1])} ${m.u}</text>`;
}
const ro=new ResizeObserver(()=>{if(S.tab==='prog')drawProg()});ro.observe($('v-prog'));

function draw(){document.body.classList.toggle('home',S.tab==='home');for(const t of['home','log','hist','prog'])$('v-'+t).hidden=t!==S.tab;
  document.querySelectorAll('nav button').forEach(b=>b.dataset.tab===S.tab?b.setAttribute('aria-current','page'):b.removeAttribute('aria-current'));
  ({home:drawHome,log:drawLog,hist:drawHist,prog:drawProg})[S.tab]()}
function toast(t,u,ms){clearTimeout(tt);undo=u||null;$('tm').textContent=t;$('tu').hidden=!u;$('toast').hidden=false;tt=setTimeout(()=>$('toast').hidden=true,ms||(u?6000:3000))}
function tab(t){S.tab=t;S.edit=null;draw();scrollTo(0,0)}

/* Strava export: one FIT file per activity (all lifting in one, each cardio entry its own), saved
   as it is. Codes come from Garmin's FIT profile. */
const FX={Squat:[28,6],'Front squat':[28,8],'Romanian deadlift':[8,23],'Hip thrust':[10,1],'Leg press':[28,0],'Leg extension':[6,33],'Leg curl':[15,0],Lunge:[17,21],'Calf raise':[1,18],
 Deadlift:[8,0],'Barbell row':[23,45],'Pull-up':[21,38],'Lat pulldown':[21,13],'Seated cable row':[23,18],'Dumbbell row':[23,2],'Face pull':[23,5],
 'Bench press':[0,1],'Incline bench press':[0,8],'Dumbbell press':[0,6],'Chest fly':[9,2],'Push-up':[22,77],Dip:[30,2],
 'Overhead press':[24,14],'Dumbbell shoulder press':[24,24],'Lateral raise':[14,34],'Rear delt fly':[9,11],
 'Barbell curl':[7,3],'Dumbbell curl':[7,46],'Hammer curl':[7,16],'Triceps pushdown':[30,39],'Skull crusher':[30,13],
 Plank:[19,43],'Side plank':[19,66],Crunch:[6,83],'Hanging leg raise':[16,1],'Cable crunch':[6,1]};
const FS={Running:[1,0],Walking:[11,0],Cycling:[2,0],'Rowing machine':[4,14],Elliptical:[4,15],Swimming:[5,0],'Stair climber':[4,16]};
const TY={e:[0,1],b:[2,1],s:[0x84,2],i:[0x86,4]}; // enum, uint8, uint16, uint32
function fit(msgs){
  const o=[],le=(v,n)=>{for(let i=0;i<n;i++)o.push(Math.floor(v/2**(8*i))&255)};let shape='';
  for(const[g,f]of msgs){const k=g+':'+f.map(x=>x[0]+x[1]);
    if(k!==shape){shape=k;o.push(0x40,0,0);le(g,2);o.push(f.length);f.forEach(([n,t])=>o.push(n,TY[t][1],TY[t][0]))}
    o.push(0);f.forEach(([,t,v])=>le(Math.round(v),TY[t][1]))}
  const crc=a=>{const T=[0,0xCC01,0xD801,0x1400,0xF001,0x3C00,0x2800,0xE401,0xA001,0x6C00,0x7800,0xB401,0x5000,0x9C01,0x8801,0x4400];let c=0;
    for(const b of a){c=(c>>4)^T[c&15]^T[b&15];c=(c>>4)^T[c&15]^T[b>>4]}return c};
  const body=o.splice(0);o.push(14,0x20);le(2100,2);le(body.length,4);o.push(46,70,73,84);le(crc(o),2);
  const all=o.concat(body),c=crc(all);return new Uint8Array([...all,c&255,c>>8]);
}
const est=s=>s.k==='h'?Math.max(1,s.a):Math.max(3,s.b*3); // seconds a set takes: about 3 per rep
/* the activities in one day, with their best-known start and length */
function acts(d){
  const l=D[d]||[],r=[],live=s=>iso(new Date(s.t))===d,gym=l.filter(s=>s.k!=='c');
  if(gym.length){
    const a=gym[0].t-est(gym[0])*1000,z=gym.at(-1).t,real=gym.every(live)&&(gym.length<3||z-a>=gym.length*45000);
    const m=real?Math.max(1,Math.round((z-a)/60000)):gym.length*3;
    r.push({key:'_st-gym',n:'Weight training',i:pl(groups(gym).length,'exercise')+', '+pl(gym.length,'set'),sets:gym,real,start:real?a:gym.every(live)?Math.max(+new Date(d+'T00:00'),z-m*60000):+new Date(d+'T18:00'),m});
  }
  l.filter(s=>s.k==='c').forEach(s=>r.push({key:'_st-'+s.id,n:s.x,i:lab(s),c:s,start:live(s)?Math.max(+new Date(d+'T00:00'),s.t-s.a*60000):+new Date(d+'T18:00'),m:s.a}));
  return r;
}
function fitOf(v){
  const F=t=>Math.floor(t/1000)-631065600,a=v.start,len=v.m*60,z=a+len*1000,M=[[0,[[0,'e',4],[1,'s',255],[2,'s',0],[4,'i',F(z)]]]];
  let sp=[10,20],dist=0;
  if(v.sets){let end=a;const slot=len/v.sets.length;
    v.sets.forEach((s,i)=>{let b,q=est(s);
      if(v.real){b=Math.max(end,s.t-q*1000);q=Math.max(1,(s.t-b)/1000)}else{b=a+i*slot*1000;q=Math.max(1,Math.min(q,slot))}
      end=b+q*1000;const c=FX[s.x]||[65534,65535];
      M.push([225,[[254,'i',F(end)],[0,'i',q*1000],[3,'s',s.k==='w'?Math.min(s.b,65534):65535],[4,'s',s.k==='w'&&s.a?Math.min(s.a*16,65534):65535],[5,'b',1],[6,'i',F(b)],[7,'s',c[0]],[8,'s',c[1]],[9,'s',1],[10,'s',i]]])});
  }else{sp=FS[v.c.x]||[10,26];dist=v.c.b*1000;
    for(let t=0;;t=Math.min(len,t+10)){M.push([20,[[253,'i',F(a)+Math.round(t)],...(dist?[[5,'i',dist*100*t/len]]:[])]]);if(t>=len)break}
  }
  const tot=[[2,'i',F(a)],[7,'i',len*1000],[8,'i',len*1000],...(dist?[[9,'i',dist*100]]:[])];
  M.push([19,[[254,'s',0],[253,'i',F(z)],[0,'e',9],[1,'e',1],...tot,[24,'e',7],[25,'e',sp[0]],[39,'e',sp[1]]]]);
  M.push([18,[[254,'s',0],[253,'i',F(z)],[0,'e',8],[1,'e',1],...tot,[5,'e',sp[0]],[6,'e',sp[1]],[25,'s',0],[26,'s',1],[28,'e',0]]]);
  M.push([34,[[253,'i',F(z)],[0,'i',len*1000],[1,'s',1],[2,'e',0],[3,'e',26],[4,'e',1],[5,'i',F(z)-new Date(z).getTimezoneOffset()*60]]]);
  return fit(M);
}
function download(name,data,type){
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([data],{type}));a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),60000);
}
let XA=[],xd=null;
const hm=t=>{const x=new Date(t);return String(x.getHours()).padStart(2,'0')+':'+String(x.getMinutes()).padStart(2,'0')};
function openX(d){
  if($('sum').open)$('sum').close();xd=d;XA=acts(d);$('xm').textContent='';$('xgo').disabled=false;
  $('xl').innerHTML=XA.map((v,i)=>{const f={...remote[d]?.[v.key]};return`<div class="xi"><label><input type="checkbox" id="xk${i}" ${f.t?'':'checked'}><span>${esc(v.n)}<br><span class="mute" style="font-weight:400">${esc(v.i)}${f.t?', already exported '+fd(iso(new Date(f.t)),{day:'numeric',month:'short'}):''}</span></span></label><div class="xt"><label>Start time<input type="time" id="xs${i}" value="${hm(v.start)}"></label><label>Minutes<input id="xe${i}" inputmode="decimal" value="${n1(v.m)}"></label></div></div>`}).join('');
  $('xs').showModal();$('xs').scrollTop=0;
}
$('sx').onclick=()=>openX(today());$('xc').onclick=()=>$('xs').close();
$('xs').addEventListener('click',e=>{if(e.target===$('xs'))$('xs').close()});
$('xgo').onclick=async()=>{
  const d=xd,sel=[],say=t=>$('xm').textContent=t;
  for(let i=0;i<XA.length;i++){if(!$('xk'+i).checked)continue;const v={...XA[i]},m=num($('xe'+i).value),st=$('xs'+i).value;
    if(!st||m<=0||m>1440)return say('Enter a start time and minutes for '+v.n+'.');
    if(st!==hm(v.start)||m!==num(n1(v.m))){v.real=false;if(st!==hm(v.start))v.start=+new Date(d+'T'+st)}
    v.m=v.real?Math.max(1/60,(v.sets.at(-1).t-v.start)/60000):m;sel.push(v)}
  if(!sel.length)return say('Tick at least one activity.');
  const used={},files=sel.map(v=>{const b=d+'-'+(v.n.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'cardio');used[b]=(used[b]||0)+1;return[b+(used[b]>1?'-'+used[b]:'')+'.fit',fitOf(v)]});
  $('xgo').disabled=true;
  for(const[n,b]of files){download(n,b,'application/octet-stream');await new Promise(r=>setTimeout(r,400))}
  $('xgo').disabled=false;say('Saved '+pl(files.length,'file')+'. Your browser may ask to allow several downloads.');
  sel.forEach(v=>put(d,v.key,{t:Date.now()}));
};

/* deleting a whole day: its sets, and its "finished" and "exported" notes */
function removeDay(d){
  const l=D[d];if(!l)return;const gone={},back={},notes={...remote[d]};
  l.forEach(s=>{gone[s.id]={del:true};back[s.id]={del:false}});
  for(const id in notes)if(id[0]==='_'&&notes[id].t){gone[id]={t:0};back[id]={t:notes[id].t}}
  if(openDay===d)openDay=null;S.edit=null;putAll(d,gone);
  toast('Deleted '+title(d)+', '+pl(l.length,'set'),()=>putAll(d,back),10000);
}

/* picker */
function drawList(){
  const q=$('q').value.trim(),ql=q.toLowerCase(),hit=x=>x.toLowerCase().includes(ql),B=x=>`<button data-x="${esc(x)}">${esc(x)}</button>`;
  const names=[...Object.keys(X),...Object.keys(custom)];let h='';
  if(q&&!names.some(x=>x.toLowerCase()===ql))h+=`<h3>Add “${esc(q)}”</h3><p class="mute" style="margin:0 0 8px">What do you want to track for it?</p><div class="add"><button class="pill" data-new="w">Weight and reps</button><button class="pill" data-new="h">Seconds held</button><button class="pill" data-new="c">Minutes and km</button></div>`;
  const cs=Object.keys(custom).filter(hit);if(cs.length)h+='<h3>Your exercises</h3>'+cs.map(B).join('');
  for(const g in LIB){const l=Object.keys(X).filter(x=>X[x].g===g&&(hit(x)||g.toLowerCase().includes(ql)));if(l.length)h+=`<h3>${g}</h3>`+l.map(B).join('')}
  $('list').innerHTML=h;
}
$('pick').onclick=()=>{$('q').value='';drawList();$('dlg').showModal();$('dlg').scrollTop=0};
$('q').oninput=drawList;$('dx').onclick=()=>$('dlg').close();
$('dlg').onclick=e=>{if(e.target===$('dlg'))$('dlg').close()};

for(const i of['a','b']){$(i).oninput=()=>{S[i]=num($(i).value);if(i==='a')$('pic').innerHTML=pic()};$(i).onfocus=()=>$(i).select();$(i).onblur=()=>$(i).value=n1(S[i])}
$('f').onsubmit=e=>{e.preventDefault();S.a=num($('a').value);S.b=K[S.k].b?num($('b').value):0;
  if(S.k==='w'?!S.b:S.k==='h'?!S.a:!S.a&&!S.b)return toast(S.k==='w'?'Enter at least one rep':'Enter a time first');
  document.activeElement?.blur();const d=cur();
  if(S.edit){const id=S.edit;S.edit=null;put(d,id,{a:S.a,b:S.b});return toast('Set updated')}
  const id='s'+Date.now().toString(36)+Math.random().toString(36).slice(2,6),s={x:S.ex,k:S.k,a:S.a,b:S.b,t:Date.now()};
  put(d,id,s);toast((best({...s,id,d})?'New best: ':'Logged ')+lab(s),()=>put(d,id,{del:true}));
};
$('fin').onclick=()=>{const d=today();if(!finished(d)){if(plan){plan=null;ls.set('plan',null)}put(d,'_fin',{t:Date.now(),del:false})}showSum()};
$('sok').onclick=()=>$('sum').close();
$('sre').onclick=()=>{$('sum').close();put(today(),'_fin',{del:true})};
$('sum').onclick=e=>{if(e.target===$('sum'))$('sum').close()};
$('del').onclick=()=>{const id=S.edit,d=cur();S.edit=null;put(d,id,{del:true});toast('Set deleted',()=>put(d,id,{del:false}))};
$('can').onclick=()=>choose(S.ex,S.k);
$('tu').onclick=()=>{$('toast').hidden=true;undo?.()};
$('day').onchange=()=>{const v=$('day').value;S.day=!v||v>=today()?null:v;S.edit=null;draw()};
$('mp').onclick=()=>{month=new Date(month.getFullYear(),month.getMonth()-1,1);drawHist()};
$('mx').onclick=()=>{month=new Date(month.getFullYear(),month.getMonth()+1,1);drawHist()};
$('px').onchange=()=>{pex=$('px').value;drawProg()};
$('csv').onclick=()=>{
  const c=v=>{v=String(v);if(/^[=+\-@]/.test(v))v="'"+v;return'"'+v.replace(/"/g,'""')+'"'};
  const rows=['date,exercise,kg,reps,seconds,minutes,km'].concat(dates().reverse().flatMap(d=>D[d].map(s=>[d,c(s.x),...(s.k==='w'?[s.a,s.b,'','','']:s.k==='h'?['','',s.a,'','']:['','','',s.a,s.b])].join(','))));
  if(rows.length===1)return $('am').textContent='There’s nothing to download yet.';
  download('workouts.csv','\ufeff'+rows.join('\n'),'text/csv');$('am').textContent='Saved '+pl(rows.length-1,'set')+'.';
};
/* reads the CSV that this app writes; importing the same file twice changes nothing */
function parse(text){
  const rows=[];let row=[],c='',q=false;text=text.replace(/^\ufeff/,'').replace(/\r\n?/g,'\n')+'\n';
  for(let i=0;i<text.length;i++){const x=text[i];
    if(q){if(x==='"'){if(text[i+1]==='"'){c+='"';i++}else q=false}else c+=x}
    else if(x==='"')q=true;else if(x===','){row.push(c);c=''}else if(x==='\n'){row.push(c);c='';if(row.some(Boolean))rows.push(row);row=[]}else c+=x}
  if((rows.shift()||[]).join()!=='date,exercise,kg,reps,seconds,minutes,km')return null;
  const all={},n={};let bad=0,count=0;
  for(const[d,x,kg,re,se,mi,km]of rows){const name=(x||'').replace(/^'(?=[=+\-@])/,'').trim().slice(0,60);
    if(!/^\d{4}-\d\d-\d\d$/.test(d)||isNaN(pd(d))||iso(pd(d))!==d||!name){bad++;continue}
    const s=se?{k:'h',a:num(se),b:0}:mi||km?{k:'c',a:num(mi),b:num(km)}:{k:'w',a:num(kg),b:num(re)},i=n[d]=(n[d]||0)+1;
    if(i>400){bad++;continue}
    (all[d]??={})['imp'+i]={x:name,...s,t:i};count++}
  return{all,count,bad};
}
$('imp').onchange=async()=>{const f=$('imp').files[0];if(f)bring(await f.text());$('imp').value=''};
$('pst').onclick=async()=>{try{bring(await navigator.clipboard.readText())}catch{$('am').textContent='Your browser blocked pasting. Save the workouts as a .csv file and use Import instead.'}};
async function bring(text){const say=t=>$('am').textContent=t;
  const p=parse(text);if(!p)return say('That isn’t a workout log CSV. The first line should be: date,exercise,kg,reps,seconds,minutes,km');
  if(!p.count)return say('No sets found in that file.');
  say('Importing…');try{await db.importDays(p.all);say('Imported '+pl(p.count,'set')+(p.bad?'. Skipped '+pl(p.bad,'row')+' that couldn’t be read.':'.'))}catch(e){console.error(e);say('The import didn’t finish. Try again; nothing will be doubled.')}
}
for(const b of document.querySelectorAll('.me'))b.onclick=()=>{$('am').textContent='';$('sure').hidden=true;$('ac').showModal()};$('acx').onclick=()=>$('ac').close();
$('out').onclick=async()=>{if(pending)return $('am').textContent='Some sets haven’t been saved to your account yet. Connect to the internet, then sign out.';try{await db.leave();location.reload()}catch(e){console.error(e);$('am').textContent='Couldn’t sign out. Check your connection and try again.'}};
$('rm').onclick=()=>{$('sure').hidden=false;$('rmy').focus()};
$('rmy').onclick=async()=>{const say=t=>$('am').textContent=t;$('rmy').disabled=true;say('Deleting…');
  try{await db.removeAccount();location.reload()}catch(e){console.error(e);$('rmy').disabled=false;say('That didn’t work, and nothing was deleted. Check your connection and try again.')}};
document.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;const v=b.dataset;
  if(v.tab)tab(v.tab);
  else if(v.step){const[i,s]=v.step.split(',');S[i]=Math.max(0,Math.round((num($(i).value)+s*K[S.k]['s'+i])*100)/100);$(i).value=n1(S[i]);if(i==='a')$('pic').innerHTML=pic()}
  else if(v.new){const x=$('q').value.trim().slice(0,60);$('dlg').close();choose(x,v.new)}
  else if(v.x){if($('dlg').open)$('dlg').close();choose(v.x);if(b.closest('#today'))scrollTo(0,0)}
  else if(v.edit){const s=(D[cur()]||[]).find(o=>o.id===v.edit);if(s){Object.assign(S,{ex:s.x,k:s.k,a:s.a,b:s.b,edit:s.id});fill();draw();scrollTo(0,0)}}
  else if(v.day){S.day=v.day===today()?null:v.day;tab('log')}
  else if(v.rmday)removeDay(v.rmday);
  else if(v.strava)openX(v.strava);
  else if(v.again){S.day=null;plan={d:today(),x:groups(D[v.again]).map(g=>g[0])};ls.set('plan',plan);tab('log');choose(plan.x[0])}
});
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&uid)draw()});

/* sign-in */
function begin(u,problem){
  if(!u){$('in').hidden=false;$('gin').disabled=false;$('gin').textContent='Continue with Google';if(uid)location.reload();if(problem)$('ie').textContent='Sign-in didn’t finish: '+problem;return}
  uid=u.id;$('in').hidden=true;$('an').textContent=u.name||'Account';$('ae').textContent=u.email||'';
  S.ex=ls.get('ex','Squat');S.k=ls.get('k','w');plan=ls.get('plan',null);build();choose(S.ex,S.k);
  let first=true;const slow=setTimeout(()=>status('Can’t reach your saved workouts yet. You can keep logging.'),10000);
  db.watch(uid,q=>{
    remote=q.days;pending=q.pending;cached=q.cached;ready=true;if(!q.cached)clearTimeout(slow);build();
    const typing=['a','b'].includes(document.activeElement?.id);
    if(first&&!S.edit&&!typing)choose(S.ex,S.k);else draw();first=false;online();
    if(q.error)status('The server refused a change: '+q.error.message+'. It’s still kept on this device.');
  });
}
$('gin').onclick=async()=>{$('ie').textContent='';$('gin').disabled=true;
  try{await db.signIn()}catch(e){console.error(e);$('gin').disabled=false;
    $('ie').textContent='Sign-in didn’t work. Check your connection and try again.'}};
db.init(begin).catch(e=>{console.error(e);$('gin').textContent='Not available';$('ie').textContent=e?.setup?'Almost there: add your Supabase address and key to config.js.':'The app couldn’t start. Check your connection and reload the page.'});
if('serviceWorker'in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>{});
