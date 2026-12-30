// Run with node levels.test.mjs. Only data from the local game directory is required.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initPhysics} from './physics.js';
import {levels,forMode} from './levels.js';
import {generate} from './validate.js';
import {Film} from './timeline.js';

const catalog=JSON.parse(readFileSync(new URL('./catalog.json',import.meta.url)));
const freeze={frozen:true};
const solves=[
 [[0,freeze]],[[3,freeze]],[[0,[0,0,1.65]]],[[0,{v:[0,0,0]}]],[[1,freeze]],[[2,freeze]],
 [[0,[0,0,3.2]]],[[0,freeze]],[[2,freeze]],[[0,{v:[0,0,0]}]],[[0,[0,0,1.2]]],[[1,[0,0,2.05]]],
 [[1,freeze]],[[0,[0,0,-2.4]]],[[0,{v:[0,0,0]}]],[[0,[0,0,2.6]]],[[1,freeze]],[[0,freeze],[1,freeze]]
];
const alt=[
 [[0,[0,0,3]]],[[1,freeze]],[[0,[0,0,1.35]]],[[0,[0,0,-3.25]]],[[2,freeze]],[[2,[0,0,2]],[3,[0,0,2]]],
 [[0,[0,0,-3.2]]],[[0,[0,0,2.85]]],[[13,[0,0,2.75]]],[[0,[0,0,-2.9]]],[[0,[0,0,1.5]]],[[1,[0,0,1.75]]],
 [[0,[0,0,2.6]]],[[0,[0,0,2.5]]],[[0,{v:[.2,0,0]}]],[[0,[0,0,-2.6]]],[[1,[0,0,-3.05]]],[[0,[0,0,-2.6]],[1,[0,0,2.4]]]
];

// Arrays are translations in metres, objects are explicit power interventions.
// All modifications go through the same Film.edit and Rapier validity checks as live play.
function apply(f,changes) {
  f.use(0,0);
  for(let [i,patch] of changes){
    const b=f.level.bodies[i];
    if(Array.isArray(patch)){
      assert.ok(Math.hypot(...patch)<=3.5);
      patch={p:b.p.map((x,j)=>Math.fround(x)+patch[j])};
    }
    if(patch.v) assert.ok(Math.hypot(...patch.v.map((x,j)=>x-(b.v?.[j]||0)))<=8);
    if(patch.frozen) assert.ok(!f.level.noFreeze);
    f.edit(i,patch,Object.keys(patch)[0]);
  }
  f.seek(f.max);
  assert.ok(f.result().win,f.level.title+' / '+f.mode+'  '+f.result().progress);
  assert.ok(f.score(15)>0);
  assert.equal(f.result(f.reference).win,false);
}

async function check(l,i,mode,plans) {
  const f=new Film(l,{hz:30,solver:6},mode,i);
  try {
    for(const [j,b] of l.bodies.entries()) {
      assert.ok(catalog[b.asset],b.asset);
      assert.ok(f.sim.canPlace(j,b.p,b.q),l.title+' start placement '+j);
    }
    f.seek(f.max);
    assert.equal(f.result().win,false,l.title+' should have an accident');
    assert.ok(f.branch.frames.some(f=>f.events.some(e=>e.a>=0&&e.b>=0)),l.title+' should have a recorded impact pair');
    for(const edits of plans) apply(f,edits);
    assert.equal(f.branches.length,plans.length+1);
    assert.equal(f.solutions.length,plans.length);
  } finally{f.sim.dispose()}
}
await initPhysics();
assert.equal(levels.length,18);
assert.equal(new Set(levels.map(l=>l.theme)).size,18);
for(const [i,l] of levels.entries()) {
  const detective=forMode(i,'detective');
  assert.deepEqual(l,detective);
  await check(l,i,'campaign',[solves[i],alt[i]]);
  console.log('Verified',l.title);
}

for(const i of [0,1,2,3,6,7]) {
  const l=forMode(i,'chain');
  await check(l,i,'chain',[[[0,[0,0,Math.round(l.zone.z*20)/20]]]]);
}
for(const i of [0,1,2,3,4,5]){
  const l=forMode(i,'perfect');
  await check(l,i,'perfect',[[[0,freeze],[0,{p:l.pose.p}],[0,{q:l.pose.q}]]]);
}
await check(forMode(17,'one'),17,'one',[[[0,freeze]]]);
await check(forMode(4,'damage'),4,'damage',[[[0,freeze]]]);
for(const seed of [1,3,70,23455,53784,747287,16278429]) {
  const {level,witness,trials}=await generate(seed);
  await check(level,level.template,'endless',[[[witness.i,witness.patch]]]);
  console.log('Verified',seed,level.title,trials,'simulations');
}
console.log('Campaign, impact log, alternate solutions, relays, pose matching and seeded outcomes passed.');
