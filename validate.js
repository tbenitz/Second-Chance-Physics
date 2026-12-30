// Generation runs off the render thread. Only plain level data crosses the worker boundary.
// Seeds select a family, then vary geometry and dynamics within each family's tolerances.
import {initPhysics,Sim,read} from './physics.js';
import {forMode,evaluate,levels} from './levels.js';

function rng(seed) {
  let state=seed>>>0;
  return ()=>{
    state = (state + 0x6d2b79f5) >>> 0;
    let x = Math.imul(state ^ state>>>15,1|state);
    x ^= x + Math.imul(x ^ x>>>7,61|x);
    return ((x ^ x>>>14)>>>0) / 4294967296;
  };
}
const replacement = {
  'wooden-crate':['dovetail-wooden-crate','Pine case'],
  'blue-steel-barrel':['red-oil-drum','Oil drum'],
  'office-desk-chair':['executive-leather-office-chair','Office chair'],
  'red-oil-drum':['blue-steel-barrel','Rolling drum'],
  'rock_09':['rock_07','Loose rock'],
  'modern-gray-sofa':['blue-velvet-sofa','Blue sofa'],
  'wooden-bookshelf':['painted-wooden-bookshelf','Painted bookcase'],
  'old-tire':['car-wheel-and-tire','Spare wheel']
};
function variation(seed,r,attempt) {
  const fallback=attempt===6;
  const index=fallback?2:Math.floor(r()*levels.length);
  // Mix in occasional relays. Other families keep their distinct objectives.
  const relay=!fallback&&(index===17||r()<.12);
  const l=forMode(index,relay?'chain':'campaign');
  const x=r()*.94-.47,z=r()*1.32-.66;
  const flip=r()<.5?-1:1;
  // Reverse the lateral arrangement across the lane together with the destination.
  // Angles around the vertical axis are reflected. Axle rotation stays unchanged.
  for(const [i,b] of l.bodies.entries()){
    b.p[0]+=x;b.p[2]=b.p[2]*flip+z;
    if(b.q && !b.q[0] && !b.q[2]) b.q[1]*=flip;
    if(b.w) b.w[0]*=flip;
    if(b.v) b.v[2]*=flip;
    if(fallback) continue;
    if(b.releaseAt) b.releaseAt=.72+r()*1.25;
    if(replacement[b.asset] && i!==l.target && r()<.39)
      [b.asset,b.name]=replacement[b.asset];
    if(!b.fixed){
      b.mass*=.89+r()*.24;
      if(b.friction!=null) b.friction*=.94+r()*.12;
      b.restitution=.08+r()*.11;
    }
    if(b.v?.[0]) {
      const factor=.92+r()*.16;
      b.v[0]*=factor;
      if(b.w) b.w[2]*=factor;
      if(!b.link && !l.bodies.some(p=>p.link?.to===i)) b.p[0]+=r()*.52-.26;
    }
    if(!b.q && !b.link && !b.fixed && !b.vehicle && !b.shape && r()<.34) {
      const theta=(r()-.5)*.048;
      b.q=[0,Math.sin(theta),0,Math.cos(theta)];
    }
    if((b.asset==='orange-traffic-cone'||b.asset==='wooden-crate'&&relay&&b.p[2]*flip-z>1.8)&&r()<.6){
      b.p[0]+=r()*.55-.275;
      b.p[2]+=r()*.55-.275;
    }
  }
  if(l.zone){
    l.zone.x+=x+(fallback?0:r()*.34-.17);l.zone.z=l.zone.z*flip+z;
    if(!fallback) l.zone.r*=.97+r()*.15;
  }
  if(l.rule.clearance){
    l.rule.clearance+=Math.abs(z);
    l.hint='Move the market cart to the curb, beyond the path of the bus.';
  }
  l.duration+=Math.floor(r()*2);
  l.budget=1+Math.floor(r()*3);
  l.seed=seed; l.template=index;
  l.title=l.title+' / '+seed.toString(36).toUpperCase();
  if(!relay&&(index===0||index===17)) l.hint='Follow the rolling drum. Try moving it across the lane before impact.';
  return l;
}

function stable(l,opts) {
  // Let the layout settle without its initial launch impulse. This catches unstable
  // stacks, interpenetrating start poses and constrained objects pulling apart.
  const rest=structuredClone(l);
  for(const b of rest.bodies){delete b.v; delete b.w; delete b.engine;}
  const sim=new Sim(rest,{...opts,wind:0});
  try {
    if(rest.bodies.some((b,i)=>!sim.canPlace(i,b.p,b.q)))return false;
    for(let n=0;n<Math.ceil(.45*sim.hz);n++)sim.step();
    const snap=sim.capture();
    return rest.bodies.every((b,i)=>{
      const s=read(snap,i);
      return s.maxTravel<((b.vehicle || b.link?.to >= 0) ? .13 : .085) && s.damage<.02 &&
             Math.hypot(...s.v)<.32 && (!b.link||s.linked);
    });
  }finally{sim.dispose()}
}

function* proposals(l) {
  const source=l.bodies.findIndex(b=>!b.locked&&!b.fixed&&(Math.hypot(...(b.v||[]))>.6||Math.hypot(...(b.w||[]))>.5));
  const options=[];
  const moveZ=(i,delta)=>{
    // Match the UI's default 5 cm slider increments and Float32 frame positions.
    delta=Math.round(delta*20)/20;
    const p=l.bodies[i].p.map(Math.fround);
    p[2]+=delta;
    if(Math.abs(delta)>.05 && Math.abs(delta)<=3.5) options.push({i,patch:{p}});
  };
  if(l.zone&&source>=0) {
    const dz=l.zone.z-l.bodies[source].p[2];
    for(const adjust of [0,.07,-.07]) moveZ(source,dz+adjust);
  }
  if(l.rule.clearance) for(const d of [2.28,-2.65,2.96,-3.2])moveZ(l.target,d);
  if(source<0&&l.rule.type==='link') moveZ(0,2.58);
  if(source>=0) {
    const b=l.bodies[source];
    if(!l.noFreeze)options.push({i:source,patch:{frozen:true}});
    if(b.v&&!b.releaseAt){
      const v0=b.v.map(Math.fround);
      const delta=v0.map(x=>-Math.round(x*20)/20);
      if(Math.hypot(...delta)<=8) options.push({i:source,patch:{
        v:v0.map((x,j)=>x+delta[j]),frozen:false
      }});
    }
    for(const d of [3.19,-3.19,2.45,-2.45])moveZ(source,d);
  }
  if(!l.noFreeze) {
    for(const [i,b] of l.bodies.entries())
      if(!b.fixed&&!b.locked&&i!==source)options.push({i,patch:{frozen:true}});
  }
  yield* options.slice(0,8);
}
function verdict(l,opts,edit) {
  const sim=new Sim(l,opts);
  try {
    if(edit) {
      const b=l.bodies[edit.i];
      if(!b||b.locked||b.fixed||(l.noFreeze&&edit.patch.frozen)||!sim.edit(edit.i,edit.patch))return null;
    }
    let contacts=0;
    for(let i=0;i<Math.round(l.duration*sim.hz);i++) {
      const f=sim.step();
      if(f.events.some(e=>e.a>=0&&e.b>=0)) ++contacts;
    }
    const frame=sim.capture();
    if(!frame.data.every(Number.isFinite))return null;
    return {...evaluate(l,frame),contacts};
  }finally{sim.dispose()}
}

// At most six randomized candidates and one separately validated fallback.
// Keep the witness local. The game receives a challenge, never a scripted trajectory.
export async function generate(seed,options={}) {
  await initPhysics();
  seed=Number(seed)>>>0;
  const r=rng(seed);
  let trials=0;
  for(let attempt=0;attempt<=6;attempt++){
    if(trials>=16&&attempt<6)continue;
    const l=variation(seed,r,attempt);
    if(!stable(l,options))continue;
    const original=verdict(l,options); ++trials;
    if(!original||original.win||!original.contacts)continue;
    for(const action of proposals(l)) {
      if(attempt<6&&trials>=16)break;
      const outcome=verdict(l,options,action); ++trials;
      if(outcome?.win) return {level:l,witness:action,trials};
    }
  }
  throw Error('No verified puzzle for these settings. Reset physics or try another seed.');
}

if(typeof self!=='undefined'&&typeof document==='undefined') self.onmessage=async({data})=>{
  try {
    const {level}=await generate(data.seed,data.options);
    self.postMessage({level});
  } catch(e) {
    self.postMessage({error:e.message});
  }
};
