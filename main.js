import * as T from 'three';
import {icon as I,paint} from './icons.js';
import {Film,estimate,CAP} from './timeline.js';
import {initPhysics,read,bounds} from './physics.js';
import {levels,forMode,evaluate} from './levels.js';
import {makeRenderer,View,cameras} from './view.js';
import {sound,cue,ambience,hit} from './audio.js';
import {put,get,saveFilm,loadFilm,removeFilm} from './storage.js';
import {catalog} from './assets.js';

const $=s=>document.getElementById(s), $$=(s,root=document)=>[...root.querySelectorAll(s)];
const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const int=(n)=>String(n).padStart(2,'0'),time=s=>int(Math.floor(s/60))+':'+int(Math.floor(s%60))+'.'+int(Math.round(s*100)%100);
const $text=(id,v)=>$(id).textContent=v;
const clamp=T.MathUtils.clamp;
const act=(id,fn)=>$(id).onclick=fn;
const btn=(id,g,label='',cl='flat',extra='')=>`<button id="${id}" class="${cl}" ${extra}>${g?I(g,16):''}${label}</button>`;
const sel=(id,arr,val)=>`<select id="${id}">${arr.map(([key,name])=>`<option value="${esc(key)}" ${key==val?'selected':''}>${esc(name)}</option>`).join('')}</select>`;
let noteTime;
function notify(s){clearTimeout(noteTime);$text('notice',s);$('notice').hidden=false;noteTime=setTimeout(()=>$('notice').hidden=true,3550)}
const modes={campaign:['Campaign','Solve 18 accidents. Rewind before the first impact and change the outcome.'],
 one:['One intervention','Solve a whole event with a single edit.'],
 chain:['Chain reaction','Line up a moving object with the relay to push the locked recipient into its bay.'],
 damage:['Minimum damage','Meet the objective and preserve at least 92% of overall condition.'],
 perfect:['Perfect reconstruction','Match the translucent target in position and orientation.'],
 trial:['Time trial','Solve in 60 seconds after watching or skipping the accident.'],
 alternate:['Alternate reality','Find distinct winning takes in the same event.'],
 detective:['Physics detective','Watch the event and identify the first pair of colliding objects.'],
 endless:['Endless challenges','Each seed is tested by the physics engine before you play it.'],
 sandbox:['Creative sandbox','Edit the initial scene, add props or build a custom puzzle. Unlimited interventions.'],
 custom:['Custom puzzle','Replay your own scenario.']};
const locations=['Warehouse','Luxury living room','Modern office','Storage yard','Suburban house','Furniture showroom','Mountain road','Forest clearing','Rocky canyon','Parking lot','Vehicle workshop','Commercial district','Apartment','Rocky coast','Suburban street','Factory','Recreation area','Physics lab'];
const keys={forward:'KeyW',back:'KeyS',left:'KeyA',right:'KeyD',rise:'KeyX',lower:'KeyZ',fast:'ShiftLeft',play:'Space',rewind:'KeyQ',advance:'KeyE',restart:'KeyR',select:'KeyF',move:'KeyG',rotate:'KeyT',branch:'KeyB',camera:'KeyC',tool:'Tab',menu:'Escape'};
const defaults={quality:1,backend:'auto',sound:true,hz:30,solver:6,compression:true,limit:64,duration:30,debris:72,interpolate:true,dramatic:true,snap:false,precision:.05,bindings:{...keys}};
let profile=await get('preferences').catch(()=>null)||{};
const settings={...defaults,...profile.settings};
const records=profile.records||{},saves=profile.saves||[];
const countWins=()=>levels.filter((l,i)=>records['campaign-'+i]).length;
const rewards={1:'Momentum brake',3:'Orbit shot',6:'Extended takes',9:'Reverse spin',12:'Precision relay',15:'Overtime',18:'Midnight shift'};
const free=(n)=>sandbox()||countWins()>=n;
const persist=()=>put('preferences',{version:1,settings,records,saves}).catch(()=>notify('Browser storage unavailable. This session will stay in memory.'));
paint();
const renderer=await makeRenderer(settings);
const view=new View(renderer,settings,i=>$text('camText',cameras[i]));
let f,dir=0,rate=1,carry=0,last=0,busy=true,watched=false,intro=false,firstHit=0,detect=false,solved=false,clean=false,elapsed=0,timing=false,expired=false,recorded=0;
let tool='',drag=null,selection=-1,ready=false,markDirty=true,preview=null;
const sandbox=()=>f.mode==='sandbox';
const active=()=>f.mode==='trial'&&timing;
const trialTime=()=>countWins()>=15?75:60;
const gated=()=>f.mode==='detective'&&!detect;
const pause=()=>play(0);
const labelBody=i=>f.level.bodies[i]?.name||'Floor';
function hidePop(){ $('popup').hidden=true }
function pop(anchor,html){
  const panel=$('popup');panel.innerHTML=html;panel.hidden=false;
  const box=anchor.getBoundingClientRect();
  panel.style.left=clamp(box.left,9,innerWidth-panel.offsetWidth-9)+'px';
  panel.style.top=clamp(box.top<innerHeight*.42?box.bottom+6:box.top-6-panel.offsetHeight,9,innerHeight-panel.offsetHeight-9)+'px'
}
function dialog(title,body,wide=false){
  hidePop();$('inside').onchange=null;if(dir)pause();
  $('menu').className=wide?'large':'';
  $('inside').innerHTML=`<div class="row top"><h2>${esc(title)}</h2><div class="grow"></div>${btn('closeMenu','x','','','aria-label="Close"')}</div>${body}`;
  if(!$('menu').open)$('menu').showModal();
  act('closeMenu',()=>$('menu').close())
}
$('menu').onclick=e=>{if(e.target===$('menu'))$('menu').close()};
document.addEventListener('pointerdown',e=>{if(!e.target.closest('#popup'))hidePop();if(!ready){ready=true;sound(settings.sound)}});
function spinner(s){$('loader').hidden=false;$text('loading',s)}
function showError(err){
  console.error(err);busy=false;$('loader').hidden=true;dir=0;
  dialog('Could not load scene',`<p>${esc(err.message)}. Check the connection to the asset repositories and try again.</p><div class="row">${btn('retry','rotate-ccw','Retry','primary')}${btn('browse','layout-grid','Scenarios')}</div>`);
  act('retry',()=>start(f?.index||0,f?.mode||'campaign',f?.level,f?.options));act('browse',()=>gallery())
}
function firstCollision(){
  // Let stacked props settle before choosing the event to investigate.
  const contacts=f.reference.frames.flatMap(a=>a.events).filter(e=>e.a>=0&&e.b>=0);
  return contacts.find(e=>e.speed>1.1&&e.impulse>2)||contacts[0]
}
function generation(seed,options){
  return new Promise((resolve,reject)=>{
    const w=new Worker(new URL('./validate.js',import.meta.url),{type:'module'});
    const done=(level,err)=>{w.terminate();if(err)reject(Error(err));else resolve(level)};
    w.onmessage=({data})=>done(data.level,data.error);
    w.onerror=e=>done(null,e.message||'Challenge generator unavailable');
    w.postMessage({seed,options})
  })
}
async function start(index,mode='campaign',level=null,options=null,save=null,seed=null){
  busy=true;dir=0;carry=0;ambience(0,1,0,0,false);$('menu').close();hidePop();view.keys.clear();
  $('editor').hidden=$('inspect').hidden=$('hover').hidden=$('guide').hidden=$('notice').hidden=true;
  $('brief').hidden=false;clean=false;view.clean=false;setCollapse(false);
  spinner(mode==='endless'?'Testing possible outcomes…':'Preparing the scene…');
  try{
    await initPhysics();
    options=options||{hz:settings.hz,solver:settings.solver,compression:settings.compression,limit:settings.limit,duration:settings.duration};
    if(mode==='endless'&&!level){
      level=await generation(seed??(Date.now()>>>0),options);
      index=levels.findIndex(l=>l.theme===level.theme)
    }
    level??=forMode(index,mode);
    if(countWins()>=18&&mode==='campaign'&&!save&&settings.midnight){
      level.sky='modern_buildings_night';level.exposure=.8
    }
    if(estimate(level.bodies.length,options.hz,level.duration)>CAP*.88)throw Error('Reduce frequency or duration for this many bodies');
    f?.sim.dispose();
    f=new Film(level,options,mode,index,save);
    selection=-1;tool='';drag=null;preview=null;
    if(!save)await f.originalRun(t=>spinner('Simulating accident  ·  '+Math.round(t*100)+'%'));
    await view.load(f,t=>spinner('Loading '+locations[index]+'  ·  '+Math.round(t*100)+'%'));
    view.setGhost(null);view.setPreview(null);
    firstHit=firstCollision()?.time??1;
    watched=!!save||sandbox();intro=false;detect=!!save?.detect;expired=false;timing=!!save?.timing;elapsed=save?.elapsed||0;

    solved=!!f.branch.score;recorded=0;
    $text('title',level.title);$text('goal',level.goal);
    $text('meta',mode==='endless'?'Seed '+level.seed+'  /  '+locations[index]:modes[mode][0]+'  '+int(index+1)+'  /  '+locations[index]);
    $('tag').querySelector('span').textContent=level.bodies[level.target]?.name||'';
    $('scrub').max=f.max;$text('total','/  '+time(f.max/f.hz));
    $('analysis').classList.remove('on');$('ghost').classList.remove('on');
    $('compare').classList.remove('on');$('halves').hidden=true;
    rate=1;$('speed').value='1';
    view.render();
    await Promise.race([view.ground.ready,new Promise(r=>setTimeout(r,2500))]);
    view.dirty=true;busy=false;last=performance.now();$('loader').hidden=true;
    refresh();if(save&&f.at===f.max)finish(false)
  }catch(err){showError(err)}
}
function rowGuide(html){$('guide').hidden=!html||clean||view.compare||!$('editor').hidden;$('guide').innerHTML=html}
function guide(){
  if(clean||view.compare||!$('editor').hidden)return rowGuide('');
  if(expired){rowGuide(`<div class="msg"><b>Time’s up</b></div>${btn('retryTrial','rotate-ccw','Try again','primary')}`);act('retryTrial',()=>start(f.index,f.mode));return}
  if(dir){
    rowGuide(intro&&!gated()?btn('skip','step-forward','Skip intro','glass'):'');
    if(intro&&!gated())act('skip',skip);return
  }
  if(gated()&&!watched&&f.at>0){
    rowGuide(btn('watchRest','play','Continue investigation','primary'));act('watchRest',()=>play(1));return
  }
  if(gated()&&watched){
    rowGuide(btn('investigate','search','Identify first collision','primary'));act('investigate',investigate);return
  }
  if(selection!==-1)return rowGuide('');
  if(sandbox()){
    rowGuide(btn('lab','sliders-horizontal','Edit scene','glass')+btn('labSave','save','Save'));
    act('lab',openEditor);act('labSave',saveCurrent);return
  }
  if(!watched&&f.at===0&&!f.active){
    rowGuide(btn('watch','play','Watch accident <span class="key">SPACE</span>','primary')+(gated()?'':btn('skip','','Skip intro','glass')));
    act('watch',()=>play(1));if(!gated())act('skip',skip);
  }else if(f.at===f.max){
    const score=f.branch.score;
    const won=score>0;
    const next=f.mode==='endless'||f.index<levels.length-1;
    const sub=won?score+' pts  ·  '+Math.floor(f.result().condition)+'% intact'+(f.mode==='alternate'?'  ·  '+f.solutions.length+' solutions':''):f.result().progress;
    rowGuide(`<div class="msg"><b class="${won?'success':''}">${won?'Accident averted':f.active?'Try another take':'Accident recorded'}</b><small>${esc(sub)}</small></div>${btn('goBack','rewind',won?'Try again':'Rewind to start',won?'glass':'primary')}${won?btn('continue','arrow-right',next&&f.mode!=='custom'?'Next':'Scenarios','primary'):''}`);
    act('goBack',()=>{
      if(f.active){view.compare=false;f.use(0,f.max);solved=false;elapsed=0}
      play(-2)
    });
    if(won)act('continue',()=>next&&f.mode!=='custom'?start(f.index+1,f.mode):gallery())
  }else if(!f.changes.length){
    rowGuide(`<div class="msg"><b>${atStartText()}</b><small>Click a prop to change its motion or position</small></div>${btn('choose','mouse-pointer-2','Select object','primary')}`);
    act('choose',()=>select(firstEditable()))
  }else{
    rowGuide(btn('resume','play','Resume time','primary'));act('resume',()=>play(1))
  }
}
function atStartText(){return f.at===0?'Time frozen':'Paused at '+time(f.frame.time)}
function firstEditable(){return f.level.bodies.findIndex(d=>!d.fixed&&!d.locked)}
function refresh(){
  view.dirty=markDirty=true;
  $('play').innerHTML=I(dir?'pause':'play',19);
  $('reverse').classList.toggle('on',dir<0);$('forward').classList.toggle('on',dir>1);
  $('undo').disabled=!f.undo.length;$('redo').disabled=!f.redo.length;
  $('branches').querySelector('span').textContent=f.branch.name;
  $('angle').hidden=!view.compare;
  $('compare').disabled=!f.active;$('fork').disabled=gated();
  $('compare').classList.toggle('on',view.compare);
  $('halves').hidden=!view.compare;$('brief').hidden=view.compare||clean||!$('editor').hidden;
  $('scrub').disabled=gated();$('reverse').disabled=gated();$('back').disabled=gated();
  $('hint').innerHTML=I(sandbox()?'sliders-horizontal':'lightbulb',16)+(sandbox()?'Editor':'Hint');
  updateClock();guide()
}
function updateClock(){
  $text('current',time(f.at/f.hz));
  $('scrub').value=f.at;$('head').style.left=f.at*100/f.max+'%';
  const result=evaluate(f.level,f.frame,f.mode);
  $text('objective',(active()?Math.max(0,trialTime()-Math.floor(elapsed))+'s  ·  ':'')+(watched?result.progress:''));
  if(view.compare){
    const before=evaluate(f.level,f.original,f.mode);
    $('halves').firstElementChild.textContent='Original · '+Math.floor(before.condition)+'% intact';
    $text('after',f.branch.name+' · '+Math.floor(result.condition)+'% intact')
  }
  const n=f.changes.length,b=f.budget;
  const cost=sandbox()?I('infinity',16)+' Unlimited':`<i>${Array.from({length:Math.min(b,10)},(_,i)=>'<b class="'+(i>=b-n?'used':'')+'"></b>').join('')}</i>${Math.max(0,b-n)} / ${b} edits`;
  if($('cost').dataset.state!==cost){$('cost').dataset.state=cost;$('cost').innerHTML=cost}
}
function drawTrack(){
  const a=$('ruler'),w=a.clientWidth,h=a.clientHeight;if(!w)return;
  a.width=w*2;a.height=h*2;
  const c=a.getContext('2d');c.scale(2,2);
  const x=i=>i*w/f.max,base=h*.55;
  c.font='10px Plex,monospace';
  const spacing=Math.max(1,Math.ceil(f.level.duration*68/w));
  for(let i=0;i<=f.level.duration*10;i++){
    const px=i/10*w/f.level.duration,big=i%(10*spacing)===0;
    if(!big&&w/f.level.duration<35&&i%5)continue;
    c.fillStyle=big?'#bac1c6':'#80878e99';
    if(big){c.textAlign=i===0?'left':i===f.level.duration*10?'right':'center';c.fillText(int(Math.floor(i/600))+':'+int(i/10%60),px,11)}
    c.fillRect(px,base-(big?9:i%5?3:6),1,big?8:i%5?2:5)
  }
  c.fillStyle='#ffffff12';c.fillRect(0,base,w,h*.36);
  c.fillStyle='#65738156';c.fillRect(0,base,x(f.branch.frames.length-1),h*.36);
  c.fillStyle='#ff713e2a';c.fillRect(0,base,x(f.at),h*.36);
  for(let i=0;i<f.branch.frames.length;i++){
    const e=f.branch.frames[i].events;
    if(!e.length)continue;
    const impact=e.reduce((s,k)=>s+k.impulse,0);
    const y=Math.min(h*.31,Math.log(1+impact)*h*.052);
    c.fillStyle=e.some(k=>k.broken)?'#ff6332':impact>50?'#ffae79':'#d2d9dcbb';
    c.fillRect(x(i)-1,base+h*.18-y*.5,Math.max(1.5,Math.min(4,w/f.max*.66)),y)
  }
  for(const [entries,color]of [[f.branch.marks,'#ffe394'],[f.branch.edits,'#7affd2'],[f.active?[{at:f.branch.start}]:[],'#cfaeff']]){
    for(const b of entries){c.save();c.translate(x(b.at),base);c.rotate(.7854);c.fillStyle=color;c.fillRect(-3,-3,6,6);c.restore()}
  }
  markDirty=false
}
function beginTrial(){if(!timing){timing=true;elapsed=0}}
function dismiss(){
  selection=view.pick=-1;tool='';preview=null;view.setPreview(null);view.setGhost(null);$('ghost').classList.remove('on');
  $('inspect').hidden=$('editor').hidden=true;$('hover').hidden=true;
  view.ctrl.enabled=view.camera<7
}
function play(direction){
  if(busy||expired&&direction)return;
  if(direction&&$('editor').querySelector('#draftState')?.textContent.startsWith('Draft')&&!$('editor').hidden)return notify('Apply your draft or close the editor to play.');
  if(direction<0&&gated())return notify('Identify the first collision before rewinding.');
  if(direction){
    if(direction>0&&f.at===f.max){if(gated())return investigate();f.seek(0)}
    if(direction<0&&f.at===0)return pause();
    if(!watched&&!f.active&&f.at===0&&direction>0){intro=true;view.setCam(2)}
    if(watched)beginTrial();
    dismiss();cue('start')
  }else{
    if(dir)cue('pause');
    intro=false
  }
  dir=direction;carry=0;refresh()
}
function skip(){
  if(gated())return notify('Watch the accident to inspect the first collision.');
  pause();dismiss();f.seek(0);watched=true;view.setCam(0);beginTrial();refresh()
}
function finish(award=true){
  const wasIntro=intro;
  dir=0;carry=0;intro=false;
  if(wasIntro)view.setCam(0);
  if(!watched){watched=true;beginTrial()}
  cue('pause');
  if(f.active&&f.mode!=='sandbox'&&!expired&&award){
    const score=f.score(elapsed);
    if(score>0){
      cue('win');timing=false;solved=true;
      const id=f.mode+'-'+(f.mode==='endless'?f.level.seed:f.index);
      const count=countWins();
      records[id]=Math.max(score,records[id]||0);persist();
      if(countWins()>count&&rewards[countWins()])notify('Unlocked · '+rewards[countWins()])
    }
  }
  refresh()
}
function seek(at){
  if(gated())return notify('Solve the investigation first.');
  pause();dismiss();watched=true;beginTrial();
  try{f.seek(at);if(f.at===f.max)finish();else refresh()}catch(e){notify(e.message)}
}
function restart(){
  if(busy)return;
  if(expired)return start(f.index,f.mode);
  dismiss();view.compare=false;f.use(0,0);
  watched=sandbox();view.setCam(0);refresh();play(1)
}
function frame(now){
  requestAnimationFrame(frame);
  if(busy||!f||!view.ground)return;
  const raw=(now-last)/1000,dt=clamp(raw,0,.18);last=now;
  if(!document.hidden&&timing&&!expired&&!solved){
    elapsed+=raw;
    if(active()&&elapsed>=trialTime()){expired=true;pause();dismiss();$('menu').close();refresh()}
  }
  view.moving=dir!==0;view.move(dt,dir!==0);
  if(dir&&dt>0){
    const slow=intro&&settings.dramatic&&Math.abs(f.frame.time-firstHit)<.23?.35:1;
    carry+=Math.abs(dir)*dt*f.hz*rate*slow;
    let moved=false;
    try{
      const start=performance.now();
      while(carry>=1&&performance.now()-start<20){
        moved=true;carry--;
        if(dir<0){f.seek(f.at-1);if(!f.at){pause();break}}
        else{
          f.step();
          hit(f.frame.events,f.level.bodies,rate*slow);
          if(f.at===f.max){finish();break}
        }
      }
    }catch(e){pause();notify(e.message)}
    if(moved||settings.interpolate)view.dirty=true;
    if(moved){updateClock();markDirty=true}
  }else if(active())updateClock();
  if(now-recorded>150){
    recorded=now;
    const body=f.level.bodies.findIndex(d=>d.vehicle);
    ambience(dir,rate,Math.hypot(...read(f.frame,0).v),body<0?0:Math.hypot(...read(f.frame,body).v),bounds(f.level.theme)[0]>10)
  }
  if(markDirty)drawTrack();
  if(view.dirty){
    if(dir&&settings.quality<4&&raw>.055&&now-(view.adjusted||0)>1300&&view.accuracy>.58){
      view.accuracy=Math.max(.58,view.accuracy-.11);view.adjusted=now;view.resize()
    }else if(!dir&&view.accuracy!==1){view.accuracy=1;view.resize()}
    const nextFrame=f.at+1;
    const editHere=f.branch.edits.some(e=>e.at===nextFrame);
    view.render(settings.interpolate&&!editHere&&dir>0?Math.min(.999,carry):0)
  }
}
function setCollapse(value){
  $('dock').hidden=value;$('expand').hidden=!value;
  document.body.style.setProperty('--dock',value?'36px':(innerHeight<=720?'135px':'153px'));markDirty=true
}
$('speed').innerHTML=[.05,.1,.25,.5,1,2,4].map(x=>'<option value="'+x+'">'+x+'×</option>').join('');
$('speed').onchange=()=>{rate=+$('speed').value;$('speed').blur()};
act('play',()=>dir?pause():play(1));act('reverse',()=>dir<0?pause():play(-1));
act('forward',()=>dir===4?pause():play(4));act('next',()=>seek(f.at+1));act('back',()=>seek(f.at-1));
act('restart',restart);act('collapse',()=>{clean=view.clean=true;setCollapse(true);refresh()});act('expand',()=>{clean=view.clean=false;setCollapse(false);refresh()});
$('scrub').oninput=e=>seek(+e.target.value);
addEventListener('resize',()=>setCollapse($('dock').hidden));
requestAnimationFrame(frame);

function stat(name,value){return `<div class="row"><span>${name}</span><strong>${esc(value)}</strong></div>`}
function select(i,power=''){
  if(!Number.isInteger(i)||i<0||i>=f.level.bodies.length){dismiss();refresh();return}
  if(view.compare)return notify('Close Compare to edit an object.');
  if(gated())return notify('Watch the event and identify the first collision.');
  if(expired)return;
  pause();dismiss();watched=true;beginTrial();
  selection=view.pick=i;tool=power;
  f.sync();
  const d=f.level.bodies[i],a=read(f.frame,i),panel=$('inspect'),speed=Math.hypot(...a.v),locked=d.locked||d.fixed;
  const available=f.changes.length<f.budget&&f.at<f.max&&!locked;
  panel.hidden=false;
  const actions=[['move','move-3d','Move'],['rotate','rotate-3d','Rotate'],['push','wind','Momentum'],['recover','rewind','Rewind']];
  if(!f.level.noFreeze||(a.frozen&&!a.timed))actions.push(['freeze','snowflake',a.frozen&&!a.timed?'Release':'Freeze']);
  if(a.timed)actions.push(['early','play','Release']);
  if(free(1)&&!a.frozen&&speed>.05&&speed<=8)actions.push(['brake','gauge','Brake']);
  if(free(9)&&!a.frozen&&Math.hypot(...a.w)>.01)actions.push(['spin','rotate-ccw','Reverse spin']);
  if(d.link)actions.push(['link','link',a.linked?'Detach':'Reconnect']);
  const list=f.level.bodies.map((b,k)=>[k,int(k+1)+' · '+b.name+(b.fixed||b.locked?'  /  locked':'')]);
  panel.innerHTML=`<div class="row"><h3>${esc(d.name)}</h3>${btn('focus','focus','','','title="Inspect close up"')}${btn('deselect','x','','','aria-label="Close inspector"')}</div>
   <div class="field">${sel('switchObject',list,i)}<small>${esc(d.mat)}</small></div>
   <div class="stats">${stat('Mass · speed',d.mass.toFixed(1)+' kg · '+speed.toFixed(2)+' m/s')}${stat('Condition',Math.round(100*(1-a.damage))+'%'+(a.frozen?' · held':a.linked?' · linked':''))}
   ${view.analyze?stat('Velocity',a.v.map(n=>n.toFixed(1)).join(' / '))+stat('Momentum',(d.mass*speed).toFixed(1)+' kg·m/s')+stat('Spin',Math.hypot(...a.w).toFixed(2)+' rad/s')+stat('Peak impulse',a.peakImpulse.toFixed(1)+' N·s')+stat('Supported by',f.sim.supports(i).map(labelBody).join(', ')||'None')+stat('Last impact',Math.round(f.branch.frames.slice(0,f.at+1).reverse().flatMap(b=>b.events).find(e=>e.a===i||e.b===i)?.force||0)+' N'):''}</div>
   ${available?`<div class="smallcaps">Time abilities</div>
   <div class="grid">${actions.map(([key,g,l])=>btn('do'+key,g,l,key===power?'on':'flat',key==='recover'&&!f.at?'disabled':'')).join('')}</div><div id="adjust"></div>`:
   `<p>${locked?'Locked objective or support. Change an object around it.':f.at===f.max?'Rewind before changing an object.':'No edits remaining on this take.'}</p>`}
   ${f.at===f.max?btn('goEarlier','rewind','Rewind to start','primary wide'):''}
   ${sandbox()?btn('editProp','settings-2','Edit initial properties','flat wide'):''}`;
  act('focus',()=>view.setCam(5));act('deselect',()=>select(-1));$('switchObject').onchange=e=>select(+e.target.value);
  if($('editProp'))act('editProp',openEditor);
  if($('goEarlier'))act('goEarlier',()=>play(-2));
  if(available){
    for(const [k] of actions)act('do'+k,()=>{
      if(k==='freeze')return apply({frozen:a.timed?true:!a.frozen},a.frozen&&!a.timed?'Release':'Freeze');
      if(k==='brake')return apply({v:[0,0,0]},'Brake');
      if(k==='spin')return apply({w:a.w.map(n=>-n)},'Reverse spin');
      if(k==='early')return apply({frozen:false},'Release');
      if(k==='link')return apply({linked:!a.linked},a.linked?'Detach':'Reconnect');
      select(i,k)
    });
    if(power&&!(power==='recover'&&!f.at))adjust(a,d,power);
    else $('adjust').innerHTML='<small>Choose a power to edit this moment.</small>'
  }
  refresh()
}
function apply(patch,action){
  try{
    f.edit(selection,patch,action);
    cue('edit');dismiss();
    notify(action+' applied  ·  '+f.branch.name);refresh()
  }catch(err){notify(err.message)}
}
function adjust(a,d,k){
  const rotate=k==='rotate',move=k==='move',recover=k==='recover';
  const max=rotate?180:move?sandbox()?18:3.5:sandbox()?35:8;
  const unit=rotate?'°':move?'m':'m/s',step=rotate?1:settings.precision;
  const text=recover?'Restore only this object.':move?'Drag the object or adjust the axes.':rotate?'Rotate around each world axis.':'Add to the current velocity.';
  const r=$('adjust');
  r.innerHTML=`<p>${text}</p>${recover?`<div class="field"><input id="earlier" type="range" min="0" max="${f.at-1}" value="${Math.max(0,f.at-f.hz)}"><output id="ago"></output></div>`:
   ['X','Y','Z'].map((name,i)=>`<label class="field">${name}<input id="axis${i}" type="range" min="-${max}" max="${max}" step="${step}" value="0"><output id="amount${i}"></output></label>`).join('')}
   ${move?`<label class="field">Snap to 25 cm<input id="snap" type="checkbox" ${settings.snap?'checked':''}></label>`:''}
   <div id="valid" class="mono"></div><div class="row" style="margin-top:10px">${btn('cancelEdit','','Cancel')}${btn('apply','check','Apply · 1 edit','primary wide')}</div>`;
  view.setGhost(f.frame);
  const update=()=>{
    let patch,delta,amount=0;
    if(!recover){
      delta=[0,1,2].map(n=>{
        let value=+$('axis'+n).value;
        if(move&&settings.snap)value=Math.round(value*4)/4;
        $text('amount'+n,value.toFixed(rotate?0:2)+unit);
        return value
      });
      amount=Math.hypot(...delta)
    }
    let p=a.p,q=a.q;
    if(move){
      p=a.p.map((n,j)=>n+delta[j]);patch={p}
    }else if(rotate){
      const rot=new T.Quaternion().setFromEuler(new T.Euler(...delta.map(T.MathUtils.degToRad)));
      q=rot.multiply(new T.Quaternion(...a.q)).normalize().toArray();patch={q}
    }else if(recover){
      const from=f.branch.frames[+$('earlier').value];patch={from};({p,q}=read(from,selection));$text('ago',time(from.time));
    }else{
      patch={v:a.v.map((n,j)=>n+delta[j]),frozen:false}
    }
    const limited=!sandbox()&&!rotate&&!recover&&amount>max+.001;
    const valid=!limited&&(!move&&!rotate&&!recover||f.sim.canPlace(selection,p,q));
    preview={patch,k};view.setPreview({p,q,v:patch.v},valid);
    $('apply').disabled=!valid||(!recover&&!amount);
    $('valid').className=valid?'success mono':'warn mono';
    $text('valid',limited?'Limit '+max+' '+unit:!valid?'Blocked · adjust placement':recover?'Restoring '+(f.frame.time-patch.from.time).toFixed(2)+'s':!amount?'Adjust to preview':rotate?'Clear to rotate':amount.toFixed(2)+' '+unit+' change');
  };
  r.oninput=e=>{if(e.target.id==='snap'){settings.snap=e.target.checked;persist()}update()};update();
  act('cancelEdit',()=>select(selection));
  act('apply',()=>apply(preview.patch,{move:'Move',rotate:'Rotate',push:'Momentum',recover:'Rewind object'}[k]))
}
function onHistory(back){
  pause();dismiss();f.history(back);solved=false;view.compare=false;refresh()
}
act('undo',()=>onHistory(true));act('redo',()=>onHistory(false));
function fork(){
  if(gated())return;
  pause();dismiss();try{f.copy();watched=true;notify(f.branch.name+' created at '+time(f.frame.time))}catch(e){notify(e.message)}refresh()
}
act('fork',fork);
act('bookmark',()=>{
  const marks=f.branch.marks,i=marks.findIndex(m=>m.at===f.at);
  if(i<0)marks.push({at:f.at});else marks.splice(i,1);
  notify(i<0?'Bookmark saved in Timelines':'Bookmark removed');markDirty=true
});
act('angle',()=>{
  view.angle=((view.angle||0)+1)%3;
  $text('angle','Original · '+['matched','overhead','low'][view.angle]);view.dirty=true
});
act('compare',async()=>{
  if(!f.active)return;
  pause();dismiss();
  if(!view.compare&&f.reference.frames.length<=f.max){
    busy=true;
    try{await f.completeReference(t=>spinner('Simulating original · '+Math.round(t*100)+'%'))}
    catch(e){notify(e.message);return}
    finally{busy=false;$('loader').hidden=true;last=performance.now()}
  }
  view.compare=!view.compare;
  if(view.compare&&f.at===f.max)f.seek(0);
  if(view.camera===0)view.setCam(0);
  refresh()
});
act('analysis',()=>{
  view.analyze=!view.analyze;$('analysis').classList.toggle('on',view.analyze);
  if(view.analyze)notify('Green path · orange center and velocity · select for contact details');
  if(selection!==-1)select(selection);view.dirty=true
});
act('ghost',()=>{
  const items=[['Current take · start',f.branch.frames[0]],['Original · now',f.original],['Original · end',f.reference.frames.at(-1)],
    ...f.branches.slice(1).filter(b=>b!==f.branch).map(b=>[b.name+' · end',b.frames.at(-1)]),['Hide ghosts',null]];
  pop($('ghost'),'<p>Recorded positions. A different take can change the future.</p>'+items.map(([label],n)=>btn('ghost'+n,'layers',esc(label),'')).join(''));
  items.forEach(([,frame],i)=>act('ghost'+i,()=>{hidePop();view.setGhost(frame);$('ghost').classList.toggle('on',!!frame)}))
});
act('camera',()=>{
  pop($('camera'),cameras.slice(0,free(3)?10:9).map((label,n)=>btn('cam'+n,['orbit','grid-2x2','video','focus','footprints','search','scan','footprints','plane','orbit'][n],label,view.camera===n?'on':'')).join(''));
  cameras.slice(0,free(3)?10:9).forEach((x,i)=>act('cam'+i,()=>{hidePop();view.setCam(i)}))
});
act('photo',async()=>{pause();try{await view.photo();notify('4K capture saved')}catch(e){notify(e.message)}});
act('screen',()=>document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen().catch(()=>notify('Fullscreen unavailable')));
function audioIcon(){$('sound').innerHTML=I(settings.sound?'volume-2':'volume-x')}
audioIcon();act('sound',()=>{settings.sound=!settings.sound;sound(settings.sound);audioIcon();persist()});
act('hint',()=>{if(sandbox())return openEditor();pop($('hint'),'<p>'+esc(f.level.hint||'Watch the first collision, then rewind and move an object.')+'</p>')});
$('track').addEventListener('pointermove',e=>{
  const rect=$('track').getBoundingClientRect(), tick=clamp(Math.round((e.clientX-rect.x)*f.max/rect.width),0,f.max);
  const event=f.branch.frames[tick]?.events?.[0];
  const contact=event?' · '+labelBody(event.a)+' / '+labelBody(event.b)+' · '+Math.round(event.impulse)+' N·s':'';
  $('scrub').title=time(tick/f.hz)+contact;
});
const canvas=$('scene');
canvas.addEventListener('webglcontextlost',e=>{
  e.preventDefault();if(f&&!busy)pause();notify('Graphics interrupted. Waiting for the browser to restore the scene.')
});
canvas.addEventListener('webglcontextrestored',()=>{view.dirty=true;notify('Graphics restored.')});
canvas.addEventListener('pointerdown',e=>{
  if(busy||e.button!==0||!$('editor').hidden)return;
  const {clientX:x,clientY:y}=e;
  const id=view.hit(x,y),activeTool=id===selection&&tool==='move'&&$('axis0');
  drag={x,y,id,activeTool,moved:false};
  if(activeTool){
    view.ctrl.enabled=false;drag.p=read(f.frame,id).p;drag.from=view.floor(x,y,drag.p[1]);canvas.setPointerCapture(e.pointerId)
  }
},true);
canvas.onpointermove=e=>{
  if(busy)return;
  const {clientX:x,clientY:y}=e;
  $('hover').hidden=true;
  if(drag){
    const dx=x-drag.x,dy=y-drag.y;if(Math.hypot(dx,dy)>4)drag.moved=true;
    if(drag.activeTool&&drag.from&&$('axis0')){
      const p=view.floor(x,y,drag.p[1]);if(!p)return;
      for(const i of [0,2])$('axis'+i).value=p[i]-drag.from[i];
      $('axis0').dispatchEvent(new Event('input',{bubbles:true}))
    }else if([7,8].includes(view.camera))view.look(e.movementX,e.movementY);
    return
  }
  if(dir||view.compare||!$('editor').hidden||e.buttons||e.pointerType==='touch')return;
  const i=view.hit(x,y);canvas.style.cursor=i>=0?'pointer':'grab';
  if(i<0||i===selection)return;
  const h=$('hover');h.textContent=labelBody(i);h.hidden=false;h.style.left=Math.min(x+14,innerWidth-h.offsetWidth-6)+'px';h.style.top=y+16+'px'
};
canvas.onpointerup=e=>{
  if(!drag)return;
  const d=drag;drag=null;view.ctrl.enabled=view.camera<7;
  if(!d.moved&&!d.activeTool&&(d.id>=0||selection>=0))select(d.id)
};
canvas.onpointercancel=()=>{drag=null;view.ctrl.enabled=view.camera<7};
canvas.onpointerleave=()=>$('hover').hidden=true;
canvas.addEventListener('wheel',e=>{
  if([7,8].includes(view.camera)){view.flyFov=clamp(view.flyFov+e.deltaY*.02,24,90);view.dirty=true}
},{passive:true});
function binding(e){return Object.keys(settings.bindings).find(k=>settings.bindings[k]===e.code)}
window.addEventListener('keydown',e=>{
  if(busy||$('menu').open||e.target.matches('input:not([type=range]),textarea,select:not(#speed)')||e.metaKey||e.ctrlKey||e.altKey)return;
  if(!ready){ready=true;sound(settings.sound)}
  let k=binding(e);
  if(!k)return;
  e.preventDefault();
  if(e.repeat)return;
  const pick=()=>selection>=0?selection:firstEditable();
  if(!$('editor').hidden&&k!=='menu'&&!view.keys.has(k)&&!['left','right','back','forward','rise','lower','fast'].includes(k))return;
  const controls={play:()=>dir?pause():play(1),rewind:()=>play(-2),advance:()=>play(3),restart,select:()=>select(pick()),move:()=>select(pick(),'move'),rotate:()=>select(pick(),'rotate'),branch:fork,
    camera:()=>view.setCam((view.camera+1)%(free(3)?10:9)),
    tool:()=>select(pick(),['move','rotate','push','recover'][(['move','rotate','push','recover'].indexOf(tool)+1)%4]),
    menu:()=>{if(!$('editor').hidden){$('editor').querySelector('[data-act=close]').click()}else if(selection!==-1){dismiss();refresh()}else if(view.compare)$('compare').click();else prefs()}};
  if(controls[k])controls[k]();else view.keys.add(k)
});
window.addEventListener('keyup',e=>{
  const k=binding(e);view.keys.delete(k);if((k==='rewind'&&dir<0)||(k==='advance'&&dir===3))pause()
});
window.addEventListener('blur',()=>{view.keys.clear();if(!busy&&dir)pause()});
document.addEventListener('visibilitychange',()=>last=performance.now());
function gallery(mode=f?.mode==='custom'?'sandbox':f?.mode||'campaign'){
  if(mode==='custom')mode='sandbox';
  const best=i=>records[mode+'-'+i]||0;
  const done=countWins();
  const stage=levels.findIndex((l,i)=>!records['campaign-'+i]);
  const modeList=Object.entries(modes).filter(([k])=>k!=='custom').map(([k,v])=>[k,v[0]]);
  dialog('Scenarios',`<div class="row" style="flex-wrap:wrap">${sel('mode',modeList,mode)}<div class="grow"></div><small>${int(done)} / 18 campaign</small>${btn('saves','folder-open','Saved · '+saves.length)}</div>
    <p>${esc(modes[mode][1]).replace('60 seconds',trialTime()+' seconds')}</p>
    ${mode==='campaign'?`<details class="awards"><summary>Campaign rewards · ${Object.keys(rewards).filter(n=>done>=n).length} / 7</summary>
       ${Object.entries(rewards).map(([n,name],i)=>`<p class="${done>=n?'success':''}">${done>=n?'✓':int(+n)} · <b>${name}</b> · ${['Stop one moving body up to 8 m/s.','Circle the action during playback.','Add 5 seconds to a live branch.','Invert the selected object’s spin.','Play a relay with a smaller target.','Get 15 extra seconds in Time Trial.','Enable night skies in Settings.'][i]}</p>`).join('')}</details>`:''}
    ${mode==='chain'&&done>=12?'<label class="field">Precision relay · smaller bay<input type="checkbox" id="precisionRelay"></label>':''}
    ${mode==='endless'?`<div class="entry"><h3>Generate a challenge</h3><p>Try another arrangement or replay a known seed. Unsuccessful candidates are discarded.</p><div class="row"><input aria-label="Challenge seed" type="number" id="seed" style="width:148px" min="0" max="4294967295" value="${Date.now()>>>0}">${btn('generate','sparkles','Generate','primary')}</div></div>`:
    `<div class="levelgrid">${levels.map((l,i)=>`<button data-level="${i}" class="${(mode==='campaign'?i===stage:i===f?.index)?'on':''}"><span class="mono">${int(i+1)} &nbsp; ${esc(locations[i])}</span><b>${esc(l.title)}</b><small class="${best(i)?'success':''}">${best(i)?'✓ '+best(i)+' pts':mode==='campaign'&&i===stage?'Continue campaign':mode==='sandbox'?'Open editor':l.duration+'s  ·  '+(mode==='one'?1:mode==='perfect'?3:mode==='chain'?forMode(i,mode).budget:l.budget)+' edits'}</small></button>`).join('')}</div>`}`,true);
  $('mode').onchange=e=>gallery(e.target.value);act('saves',savedDialog);
  if(mode==='endless')act('generate',()=>start(0,'endless',null,null,null,Number($('seed').value)>>>0));
  for(const b of $$('[data-level]'))b.onclick=async()=>{
    const level=forMode(+b.dataset.level,mode);
    if($('precisionRelay')?.checked){level.zone.r*=.95;level.title='Precision / '+levels[+b.dataset.level].title}
    await start(+b.dataset.level,mode,level);if(mode==='sandbox'&&!$('menu').open)openEditor()
  }
}
act('gallery',()=>gallery());
function investigate(){
  const event=firstCollision();
  if(!event){detect=true;skip();return}
  const pair=[labelBody(event.a),labelBody(event.b)].sort();
  const names=[...new Set(f.level.bodies.map(d=>d.name))].sort().map(n=>[n,n]);
  dialog('Physics detective',`<p>Which two objects made the first major impact? Ignore the ground and slight settling movements. Order doesn’t matter.</p>
   <div class="row">${sel('obj1',names,'')}${sel('obj2',names,'')}</div>
   <p id="verdict">The impact happened at ${event.time.toFixed(2)} s.</p>
   <div class="row">${btn('find','check','Check pair','primary')}${btn('replay','rotate-ccw','Watch again')}</div>`);
  act('replay',()=>{$('menu').close();restart()});
  act('find',()=>{
    if([$('obj1').value,$('obj2').value].sort().join('/')===pair.join('/')){
      detect=true;$('menu').close();skip();notify('Correct. Rewind and editing unlocked.')
    }else $text('verdict','Try again. One of the two was the '+labelBody(event.a)+'.')
  })
}
function timelines(){
  if(busy)return;
  dialog('Timelines',`<div class="row">${btn('save','save','Save session','primary')}${btn('open','folder-open','Saved')}<div class="grow"></div><small>${f.memory.toFixed(1)} / 80 MiB</small></div>
    ${free(6)&&f.active&&f.level.duration+5<=f.options.duration?btn('extend','timer','Extend session by 5 s'):''}
    <p>Edits in a recorded future create a new take. The original stays available.</p>
    ${f.branches.map((b,i)=>{
      const r=f.result(b),complete=b.frames.length>f.max;
      return `<div class="entry ${i===f.active?'on':''}"><div class="row">
        ${i?`<input type="text" aria-label="Take name" maxlength="36" data-name="${i}" value="${esc(b.name)}">`:'<b>Original</b><div class="grow"></div>'}
        ${btn('see'+i,'eye','Restore')}${btn('copy'+i,'copy','','flat','title="Duplicate"')}${i?btn('remove'+i,'trash','','flat','title="Delete"'):''}
        </div>
        <p>${time(b.start/f.hz)} · ${b.edits.length} edits · ${Math.round(r.condition)}% intact · ${!complete?'In progress':sandbox()?'Recorded':b.score?b.score+' pts':r.win?'Goal reached':'Failed'}</p>
        <div class="row">${b.marks.map((m,j)=>btn('jump'+i+'m'+j,'bookmark',time(m.at/f.hz))).join('')}
        ${b.edits.map((e,j)=>btn('jump'+i+'e'+j,'git-fork',esc(e.action)+' '+time(e.at/f.hz))).join('')}</div></div>`
    }).join('')}<small>Orange bars show impacts. Yellow diamonds are bookmarks, green marks are edits, purple marks indicate branches.</small>`);
  act('save',saveCurrent);act('open',savedDialog);
  if($('extend'))act('extend',async()=>{
    $('menu').close();
    if(f.memory+estimate(f.level.bodies.length,f.hz,5)*f.branches.length/1048576>77)return notify('Save and remove an older branch first.');
    f.level.duration+=5;f.max+=5*f.hz;
    for(const b of f.branches)delete b.score;
    busy=true;
    try{await f.completeReference(t=>spinner('Extending original · '+Math.round(t*100)+'%'))}
    catch(e){notify(e.message)}
    finally{busy=false;$('loader').hidden=true;last=performance.now()}
    $('scrub').max=f.max;$text('total','/  '+time(f.max/f.hz));refresh()
  });
  for(const el of $$('[data-name]'))el.onchange=()=>{const b=f.branches[el.dataset.name];b.name=el.value.trim()||b.name;refresh()};
  const use=(i,at)=>{$('menu').close();dismiss();view.compare=false;f.use(i,at);watched=true;refresh()};
  f.branches.forEach((b,i)=>{
    act('see'+i,()=>use(i));act('copy'+i,()=>{try{f.copy(true,i);use(f.active)}catch(e){$('menu').close();notify(e.message)}});
    if(i)act('remove'+i,()=>{
      if($('remove'+i).dataset.confirm!=='yes'){$('remove'+i).dataset.confirm='yes';$text('remove'+i,'Delete?');return}
      f.remove(i);dismiss();view.compare=false;refresh();timelines()
    });
    b.marks.forEach((m,j)=>act('jump'+i+'m'+j,()=>use(i,m.at)));
    b.edits.forEach((e,j)=>act('jump'+i+'e'+j,()=>use(i,e.at)))
  })
}
act('branches',timelines);
async function saveCurrent(){
  pause();$('menu').close();
  const id=Date.now().toString(36),title=f.level.title+' · '+f.branch.name;
  try{
    await saveFilm(id,{...f.save(),elapsed,timing,detect});
    saves.unshift({id,title,mode:f.mode,at:Date.now(),mb:f.memory});await persist();
    notify('Session saved. Open Scenarios → Saved to resume.')
  }catch(e){notify('Unable to save. '+e.message)}
}
function savedDialog(){
  dialog('Saved sessions',`<p>Stored in this browser. Resume all takes or restart from the original scene definition.</p>
    ${saves.length?saves.map((s,i)=>`<div class="entry"><h3>${esc(s.title)}</h3><p>${esc(modes[s.mode]?.[0])} · ${new Date(s.at).toLocaleString()} · ${s.mb.toFixed(1)} MiB</p>
    <div class="row">${btn('read'+i,'play','Resume','primary')}${btn('scene'+i,'rotate-ccw','Scene only')}${btn('del'+i,'trash','','flat','title="Delete session"')}</div></div>`).join(''):'<p>No saved sessions yet. Use Timelines → Save session while playing.</p>'}
    ${btn('games','layout-grid','Scenarios')}`);
  act('games',()=>gallery());
  saves.forEach(({id},i)=>{
    async function open(def){
      try{
        const data=await loadFilm(id,def);if(!data||data.version!==1)throw Error('Session unavailable or incompatible');
        await start(data.index,data.mode,data.level,data.options,def?null:data)
      }catch(e){$('menu').close();notify(e.message)}
    }
    act('read'+i,()=>open(false));act('scene'+i,()=>open(true));act('del'+i,async()=>{
      if(!$('del'+i).dataset.confirm){$('del'+i).dataset.confirm=1;$text('del'+i,'Delete?');return}
      await removeFilm(id);saves.splice(i,1);persist();savedDialog()
    })
  })
}
async function openEditor(){
  const current=selection;
  pause();dismiss();view.compare=false;
  const {editor}=await import('./sandbox.js');
  const root=$('editor');root.hidden=false;refresh();
  editor({root,film:f,selected:current,select,notify,save:saveCurrent,close(){root.hidden=true;refresh()},
    reload:async(level,options,mode='sandbox')=>{
      const i=levels.findIndex(l=>l.theme===level.theme);
      await start(Math.max(i,0),mode,level,options);if(mode==='sandbox'&&!$('menu').open)await openEditor()
    }})
}
function prefs(){
  const list=(label,id,names,values)=>`<label class="field">${label}${sel('pre'+id,names.map((v,i)=>[values?values[i]:v,v]),settings[id])}</label>`;
  const tick=(label,id)=>`<label class="field">${label}<input type="checkbox" id="pre${id}" ${settings[id]?'checked':''}></label>`;
  const map={...settings.bindings};
  dialog('Settings',`<div class="row"><span class="smallcaps">${renderer.backend?.isWebGPUBackend?'WebGPU':'WebGL 2'} · ${view.w} × ${view.h}</span><div class="grow"></div>${btn('help','circle-question-mark','How to play')}</div>
    <hr>
    ${list('Graphics','quality',['Low','Medium','High','Ultra','4K cinematic'],[0,1,2,3,4])}
    ${list('Renderer','backend',['WebGPU with fallback','WebGL 2'],['auto','gl'])}
    ${list('Impact particles','debris',[0,24,72,144,256,384])}
    ${list('Move precision · m','precision',[.01,.05,.1,.25])}
    ${tick('Slow motion on the first impact','dramatic')}
    ${tick('Interpolate playback','interpolate')}
    ${countWins()>=18?tick('Midnight shift · new campaign scenes','midnight'):''}
    <details><summary>Simulation & recording</summary>
    ${list('Sandbox body limit','limit',[32,48,64,96,128])}
    ${list('Solver iterations','solver',[4,6,8,12,16])}
    ${list('Recording rate · Hz','hz',[10,15,20,30,60])}
    ${list('Sandbox duration limit · s','duration',[15,30,60,90,120])}
    ${tick('Compress unchanged bodies','compression')}
    <small id="estimate"></small><p>New simulations use these settings. Existing takes keep their recorded physics. Non-default solver settings can change puzzle outcomes.</p></details>
    <details><summary>Keyboard controls</summary>
    <p>Click a binding, then press a key. Drag the scene to look around. Use the wheel to zoom.</p>
    <div class="grid">${Object.keys(map).map(k=>btn('bind'+k,'',k+' · '+map[k].replace('Key',''))).join('')}</div>
    ${btn('resetKeys','rotate-ccw','Restore keys')}</details>
    <details><summary>Credits & sources</summary><p>Models from Game-Assets and Photoreal-Nature-3D. Surfaces from Photoreal-Terrain-PBR. Lighting from Photoreal-Skies-HDRI. Each collection retains the original artist credits.</p>
    ${[...new Set(f.level.bodies.map(d=>d.asset))].map(id=>`<p><a href="${esc(catalog[id].source)}" target="_blank" rel="noopener">${esc(catalog[id].name)}</a> · ${esc(catalog[id].author)}</p>`).join('')}
    <a href="catalog.json" target="_blank">Full catalog</a> · <a href="NOTICE.txt" target="_blank">Licenses</a></details>
    <hr><p id="effects">Renderer changes take effect on reload. Save your session first if needed.</p>
    <div class="row">${btn('applyPrefs','check','Apply','primary')}${btn('shelf','folder-open','Saved sessions')}${btn('savePrefs','save','Save game')}</div>`);
  const val=k=>+$('pre'+k).value;
  const estimateText=()=>{
    const mb=estimate(val('limit'),val('hz'),val('duration'))/1048576;
    $text('estimate','Estimated full recording · '+mb.toFixed(1)+' MiB. '+(mb>70?'Reduce the limit, rate or duration before recording.':'Shared 80 MiB cap across timelines.'))
  };
  estimateText();$('inside').onchange=estimateText;
  for(const k in map)act('bind'+k,e=>{
    e.target.textContent='Press a key…';e.target.onkeydown=key=>{
      key.stopPropagation();key.preventDefault();
      const old=Object.keys(map).find(n=>map[n]===key.code);
      if(old){map[old]=map[k];$text('bind'+old,old+' · '+map[old].replace('Key',''))}
      map[k]=key.code;$text('bind'+k,k+' · '+map[k].replace('Key',''));e.target.onkeydown=null
    }
  });
  act('resetKeys',()=>{Object.assign(map,keys);for(const k in map)$text('bind'+k,k+' · '+map[k].replace('Key',''))});
  act('shelf',savedDialog);act('savePrefs',saveCurrent);act('help',help);
  act('applyPrefs',async()=>{
    const old=settings.quality,backend=settings.backend;
    for(const k of ['limit','hz','duration','solver','debris','quality','precision'])settings[k]=val(k);
    for(const k of ['compression','dramatic','interpolate'])settings[k]=$('pre'+k).checked;
    if($('premidnight'))settings.midnight=$('premidnight').checked;
    settings.backend=$('prebackend').value;settings.bindings=map;
    await persist();$('menu').close();
    if(old!==settings.quality){
      const saved={...f.save(),detect,elapsed,timing};
      await start(f.index,f.mode,f.level,f.options,saved)
    }
    if(backend!==settings.backend||(old>=2)!==(settings.quality>=2))notify('Reload for the new renderer and antialiasing settings.')
  })
}
function help(){
  dialog('Reverse the accident',`<p>Watch the incident, then use Q or drag the playhead back before the impact. Time stays frozen while you orbit the scene.</p>
    <p>Click an object or press F. Hold it in place with Freeze, slide it clear with Move, turn it with Rotate or add velocity with Momentum. Rewind restores just that object if the space is free. Blue tint indicates a held body. A darkened surface indicates damage.</p>
    <p>Press Space to continue. The simulation calculates the new future. Your goal is judged at the end. Choose Compare for synchronized playback, or open Timelines to rename, save, restore or duplicate a take.</p>
    <p>In Walk or Fly, drag to turn and use WASD to move. X and Z change altitude in Fly. C cycles cameras. The camera icon captures a 4K still.</p>
    <p>Scenarios contains all modes, including Creative sandbox. This is a physics puzzle with approximate collision shapes and game materials.</p>
    ${btn('returnPrefs','arrow-left','Settings')}`);
  act('returnPrefs',prefs)
}
act('prefs',prefs);

await start(0);
