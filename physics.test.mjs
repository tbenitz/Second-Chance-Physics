// Run from the repository with node --test physics.test.mjs (Node 22+).
import {levels,evaluate} from './levels.js';
import {Film} from './timeline.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {Sim,read,frameBytes,initPhysics} from './physics.js';
await initPhysics();
const box=(p,opts={}) => ({p,size:[1,1,1],mass:10,mat:'wood',...opts});
const simulate=(bodies,options={},extra={})=>new Sim({theme:'warehouse',bodies,...extra},options);
const run=(sim,t) => Array.from({length:Math.round(t*sim.hz)},()=>sim.step());
const state=(sim,i=0) => read(sim.capture(),i);
const near=(a,b,eps=1e-4)=>assert.ok(Math.abs(a-b)<=eps,a+' ≠ '+b);
const nearArray=(a,b,eps)=>a.forEach((v,i)=>near(v,b[i],eps));

test('free fall, spin, impact, damage, selective rewind and independent continuations',()=>{
  const sim=simulate([box([0,4,0],{mat:'glass',v:[.2,0,0],w:[0,1,0]}),box([3,.5,0])]);
  const start=sim.capture();
  run(sim,.3);
  const past=sim.capture(), original=state(sim);
  assert.ok(original.v[1]<-2.8 && original.w[1]>.9 && original.damage===0);
  const next=sim.step();
  const timeline=run(sim,2);
  const impact=timeline.flatMap(f=>f.events).find(e=>e.impulse>50);
  assert.ok(impact && impact.b===-1 && Math.abs(impact.p[1])<.025);
  const damaged=sim.capture(), baseline=structuredClone(damaged);
  assert.equal(state(sim).damage,1);
  assert.ok(sim.edit(0,{from:past}));
  nearArray(state(sim).v,original.v);
  assert.equal(state(sim).damage,0);
  assert.equal(sim.capture().time,damaged.time);
  sim.restore(structuredClone(past));
  assert.deepEqual(state(sim),original);
  nearArray(read(sim.step(),0).q,read(next,0).q);
  assert.ok(sim.edit(0,{frozen:true}));
  const held=state(sim);
  run(sim,2);
  assert.deepEqual(state(sim).v,[0,0,0]);
  assert.deepEqual(state(sim).p,held.p);
  assert.equal(state(sim).damage,0);
  assert.ok(sim.edit(0,{frozen:false}));
  assert.ok(state(sim).v[1]<-2);
  assert.deepEqual(damaged,baseline);
  sim.restore(start);
  assert.equal(sim.capture().time,0);
  assert.equal(state(sim).p[1],4);
  sim.dispose();
});

test('reject penetration and invalid transforms, use the actual rotated shape',()=>{
  const sim=simulate([box([0,.5,0]),box([2,.5,0],{fixed:true}),box([4,1,0],{shape:'cylinder',size:[.5,2,.5]})]);
  const original=sim.capture();
  assert.equal(sim.edit(0,{p:[2,.5,0]}),false);
  assert.equal(sim.edit(0,{p:[0,.4,0]}),false);
  assert.equal(sim.edit(0,{p:[9.7,1,0]}),false);
  assert.equal(sim.edit(0,{p:[NaN,1,0]}),false);
  assert.equal(sim.edit(0,{q:[0,0,0,0]}),false);
  assert.equal(sim.edit(1,{v:[3,0,0]}),false);
  assert.equal(sim.capture(),original);
  assert.equal(sim.canPlace(2,[4,.26,0]),false);
  assert.ok(sim.edit(2,{p:[4,.26,0],q:[1,0,0,1]}));
  assert.deepEqual(sim.supports(0),[-1]);
  assert.ok(sim.edit(0,{p:[2,1.5,0]}));
  assert.deepEqual(sim.supports(0),[1]);
  sim.dispose();
});

test('fixed weld breaks under load, rewinds, releases and repairs',()=>{
  const sim=simulate([box([0,2,0],{link:{to:-1,strength:8}}),box([0,5,0],{mass:25})]);
  const start=sim.capture();
  const frames=run(sim,1.5);
  assert.ok(frames.some(f=>f.events.some(e=>e.broken)));
  assert.equal(state(sim).linked,false);
  assert.ok(state(sim).p[1]<1);
  sim.restore(start);
  assert.equal(state(sim).linked,true);
  assert.ok(sim.edit(1,{p:[3,5,0]}));
  run(sim,1);
  near(state(sim).p[1],2,.01);
  assert.ok(sim.edit(0,{linked:false}));
  run(sim,1);
  assert.ok(state(sim).p[1]<1);
  assert.ok(sim.edit(0,{linked:true}));
  run(sim,1);
  near(state(sim).p[1],2,.01);
  sim.dispose();
});

test('a stop can break a cargo tie-down, rewinding restores suspension and attachment',()=>{
  const sim=simulate([
    box([-4,.8,0],{vehicle:true,mat:'vehicle',size:[3,1.6,1.5],mass:1000,v:[6,0,0]}),
    box([-4,2.2,0],{link:{to:0,strength:24},v:[6,0,0]}),
    box([3.2,.75,0],{fixed:true,size:[1,1.5,4]})
  ]);
  run(sim,.3);
  const before=sim.capture();
  assert.ok(state(sim).wheelAngle>3 && state(sim,1).linked);
  const results=run(sim,1.3);
  assert.ok(results.flatMap(f=>f.events).some(e=>e.broken));
  assert.equal(state(sim,1).linked,false);
  sim.restore(structuredClone(before));
  assert.deepEqual(state(sim).suspension,read(before,0).suspension);
  assert.ok(state(sim,1).linked);
  assert.ok(sim.edit(0,{brake:10000}));
  run(sim,1.3);
  assert.ok(state(sim,1).linked && state(sim).p[0]<1.1 && Math.abs(state(sim).v[0])<.1);
  assert.ok(sim.edit(0,{engine:-5200,brake:0,steer:.23}));
  run(sim,.6);
  assert.ok(state(sim).v[0]<-1 && Math.abs(state(sim).v[2])>.03);
  sim.dispose();
});

test('zone entry and contact-free branch after altering momentum',()=>{
  const sim=simulate([box([-2,1,0],{shape:'ball',v:[6,0,0]})],{gravity:0,hz:15},{target:0,zone:{x:0,z:0,r:.5}});
  const start=sim.capture();
  run(sim,1);
  assert.ok(state(sim).entered && state(sim).p[0]>2);
  sim.restore(start);
  assert.ok(!state(sim).entered);
  sim.edit(0,{v:[2,0,2]});
  run(sim,1);
  assert.ok(!state(sim).entered);
  sim.dispose();
});

test('rebuilding cached contacts does not launch a sleeping stack',()=>{
  const sim=simulate(Array.from({length:5},(_,i)=>box([0,.501+i,0])));
  run(sim,5);
  const past=sim.capture();
  assert.ok(state(sim,3).sleeping);
  sim.restore(past);
  const resumed=run(sim,.5);
  for (const f of resumed) {
    assert.ok(Math.hypot(...read(f,4).v)<.05);
    assert.equal(f.events.length,0);
  }
  assert.ok(sim.edit(0,{p:[4,.501,0]}));
  run(sim,1);
  assert.ok(state(sim,4).p[1]<4);
  sim.dispose();
});

test('long 128-body recording uses compact bounded deltas and survives a structured clone',()=>{
  const bodies=Array.from({length:128},(_,i)=>box([(i%16-7.5)*1.13,.5,(Math.floor(i/16)-3.5)*1.3]));
  const sim=simulate(bodies,{hz:30});
  const recording=[sim.capture(),...run(sim,60)];
  const bytes=recording.reduce((n,f)=>n+frameBytes(f),0);
  assert.ok(bytes < 6*1024*1024,bytes+' bytes');
  const clone=structuredClone(recording.slice(-10));
  assert.ok(clone[0].slots && clone[0].base===clone[1].base);
  sim.restore(clone[0]);
  assert.deepEqual(state(sim,127),read(recording.at(-10),127));
  assert.equal(sim.capture().time,59.7);
  sim.dispose();
});


test('the warehouse fails naturally and one intervention wins on an independent saved branch',async()=>{
  const level=levels[0], film=new Film(level,{hz:30},'campaign',0);
  await film.originalRun(()=>{});
  film.seek(film.max);
  assert.ok(film.reference.frames.some(f=>f.events.some(e=>e.a>=0 && e.b>=0)));
  assert.equal(film.result().win,false);
  assert.equal(film.score(1),0);
  film.seek(5);
  const before=film.frame, prefix=film.reference.frames[2];
  film.edit(0,{frozen:true},'hold');
  assert.equal(film.active,1);
  assert.equal(film.branch.frames[2],prefix);
  assert.notEqual(film.frame,before);
  film.history(true);
  assert.equal(film.frame,before);
  film.history(false);
  assert.equal(read(film.frame,0).frozen,true);
  film.seek(film.max);
  assert.equal(film.result().win,true);
  assert.equal(evaluate(level,film.reference.frames.at(-1)).win,false);
  const score=film.score(10);
  assert.ok(score>0);
  const save=structuredClone(film.save());
  const loaded=new Film(save.level,save.options,save.mode,save.index,save);
  assert.deepEqual(loaded.result(),film.result());
  assert.equal(loaded.score(10),score);
  loaded.use(0);
  assert.equal(loaded.result().win,false);
  loaded.seek(5);
  loaded.edit(0,{p:[-4, .425, 3]},'move');
  loaded.seek(loaded.max);
  assert.equal(loaded.branches.length,3);
  assert.equal(loaded.result().win,true);
  loaded.use(1);
  assert.equal(loaded.score(10),score);
  assert.deepEqual(loaded.frame,film.frame);
  film.sim.dispose();
  loaded.sim.dispose();
});

test('truck bed and cab have separate contact surfaces',()=>{
  const truck=box([0,1,0],{vehicle:true,bed:true,size:[4,2,1.8],mass:850});
  const sim=simulate([truck,box([-4,1.6,0])]);
  assert.ok(sim.canPlace(1,[-1,1.6,0]));
  assert.equal(sim.canPlace(1,[1,1.6,0]),false);
  assert.equal(sim.canPlace(1,[-1,1.5,0]),false);
  sim.dispose();
});

test('arena-only ghost contacts leave other bodies undisturbed',()=>{
  const sim=simulate([box([0,5,0],{ghost:true}),box([0,.5,0])]);
  run(sim,2);
  assert.ok(state(sim).p[1]>.48 && state(sim).p[1]<.52);
  assert.ok(state(sim,1).maxTravel<.01);
  assert.equal(sim.edit(0,{p:[0,.1,0]}),false);
  sim.dispose();
});

test('timed launch can be rewound, released early, or held past its trigger',()=>{
  const sim=simulate([box([0,1,0],{releaseAt:.5,v:[2,0,0]})],{gravity:0});
  run(sim,.3);
  const start=sim.capture();
  assert.ok(state(sim).timed && state(sim).frozen && state(sim).p[0]===0);
  run(sim,.4);
  assert.ok(!state(sim).timed && state(sim).p[0]>.35);
  sim.restore(start);
  assert.ok(sim.edit(0,{frozen:true}));
  run(sim,.4);
  assert.ok(!state(sim).timed && state(sim).frozen && state(sim).p[0]===0);
  sim.restore(start);
  assert.ok(sim.edit(0,{frozen:false}));
  run(sim,.1);
  assert.ok(!state(sim).timed && state(sim).p[0]>.19);
  sim.dispose();
});

test('a sandbox can compute its untouched reference after branching, without consuming edits',async()=>{
  const l={theme:'lab',duration:2,target:0,bodies:[box([0,4,0])]};
  const film=new Film(l,{hz:30},'sandbox',0);
  await film.originalRun(()=>{});
  film.seek(3);
  const atFork=film.frame;
  film.edit(0,{frozen:true},'Freeze');
  film.seek(32);
  const saved=film.frame;
  await film.completeReference(()=>{});
  assert.equal(film.frame,saved);
  assert.equal(film.reference.frames[3],atFork);
  assert.equal(film.reference.frames.length,61);
  assert.ok(read(film.original,0).p[1]<1);
  assert.ok(read(film.frame,0).p[1]>3);
  film.sim.dispose()
});
