import {Sim,frameBytes,read} from './physics.js';
import {evaluate} from './levels.js';
export const CAP=80*1024**2;
export function estimate(count,hz,duration){return (count*104+560)*hz*duration}
export class Film {
  constructor(level,options,mode,index,save) {
    Object.assign(this,{level,options,mode,index,hz:options.hz});
    this.sim=new Sim(level,options);
    this.max=Math.round(level.duration*this.hz);
    this.undo=[];this.redo=[];this.rewound=0;this.serial=0;this.solutions=[];
    if(save){
      Object.assign(this,save);
      this.sync();
    }else{
      this.at=0; this.active=0;
      this.branches=[{name:'Original',frames:[this.sim.capture()],start:0,marks:[],edits:[]}];
    }
    this.count();
  }
  get branch(){return this.branches[this.active]}
  get frame(){return this.branch.frames[this.at]}
  get reference(){return this.branches[0]}
  get original(){return this.reference.frames[this.at]||this.reference.frames.at(-1)}
  get changes(){return this.branch.edits.filter(e=>e.at<=this.at)}
  get budget(){return this.mode==='sandbox'?Infinity:this.level.budget}
  get memory(){return this.bytes/1048576}
  count(){
    const seen=new Set();this.bytes=0;
    for(const b of [...this.branches,...this.undo,...this.redo])for(const f of b.frames)if(!seen.has(f)){
      seen.add(f);this.bytes+=frameBytes(f);
    }
  }
  save(){
    let {level,options,mode,index,branches,active,at,serial,rewound,solutions}=this;
    return {version:1,level,options,mode,index,branches,active,at,serial,rewound,solutions}
  }
  sync(){if(this.sim.capture()!==this.frame)this.sim.restore(this.frame)}
  step(){
    if(this.at>=this.max)return false;
    if(this.at+1===this.branch.frames.length){
      if(this.bytes>CAP)throw Error('Recording limit reached. Save your work and delete an unused branch.');
      this.sync();
      const f=this.sim.step();
      this.branch.frames.push(f);
      this.bytes+=frameBytes(f);
    }
    this.at++;
    return true
  }
  // Precompute only the reference, on a fixed clock identical to live play.
  async originalRun(progress){
    const end=this.mode==='sandbox'?0:this.max;
    let last=performance.now();
    while(this.at<end){
      this.step();
      if(performance.now()-last>45){
        progress(this.at/end);
        await new Promise(r=>setTimeout(r,0));last=performance.now()
      }
    }
    this.at=0;
  }
  // A sandbox starts immediately with no prerecorded future. For comparison,
  // finish the untouched branch in a separate world without disturbing edits.
  async completeReference(progress){
    const frames=this.reference.frames;
    if(frames.length>this.max)return;
    const original=new Sim(this.level,this.options);
    try{
      original.restore(frames.at(-1));
      let stamp=performance.now();
      while(frames.length<=this.max){
        if(this.bytes>CAP)throw Error('Insufficient recording budget for comparison.');
        const frame=original.step();
        frames.push(frame);this.bytes+=frameBytes(frame);
        if(performance.now()-stamp>45){
          progress((frames.length-1)/this.max);
          await new Promise(resolve=>setTimeout(resolve,0));stamp=performance.now()
        }
      }
    }finally{original.dispose()}
  }
  seek(at){
    let next=Math.min(this.max,Math.max(0,Math.round(at)));
    if(next<this.at)this.rewound+=(this.at-next)/this.hz;
    this.at=Math.min(next,this.branch.frames.length-1);
    while(next>this.at)this.step()
  }
  use(i,at=this.branches[i].frames.length-1){
    this.active=i;this.at=at;this.undo=[];this.redo=[];
    this.count();this.sync()
  }
  remove(i){
    if(!i)return;
    this.branches.splice(i,1);
    if(this.active===i)this.use(0);
    else{if(i<this.active)this.active--;this.count()}
  }
  copy(duplicate=false,i=this.active){
    if(this.branches.length>=24)throw Error('24 timelines in use. Delete an older branch first.');
    const b=this.branches[i],start=duplicate?b.frames.length-1:this.at;
    const part=e=>e.at<=start;
    this.branches.push({name:'Take '+String(++this.serial).padStart(2,'0'),start:duplicate?b.start:start,
      score:duplicate?b.score:undefined,frames:b.frames.slice(0,start+1),marks:b.marks.filter(part),edits:b.edits.filter(part)});
    this.use(this.branches.length-1,start)
  }
  edit(i,patch,action){
    const d=this.level.bodies[i];
    if(d.fixed||d.locked)throw Error('Choose an unlocked object.');
    if(this.at===this.max)throw Error('Rewind before making a change.');
    if(this.changes.length>=this.budget)throw Error('No interventions left. Rewind before an edit or undo.');
    if(patch.frozen===true&&this.level.noFreeze)throw Error('Object freeze is unavailable in this challenge.');
    if((!this.active||this.branch.frames.length>this.at+1)&&this.branches.length>=24)throw Error('Delete an older take before changing this future.');
    this.sync();
    if(!this.sim.edit(i,patch))throw Error('Blocked by another object or boundary.');
    const updated=this.sim.capture();
    // Preserve every recorded future. A new take shares its entire immutable prefix.
    if(!this.active||this.branch.frames.length>this.at+1)this.copy();
    const b=this.branch;
    this.undo.push({...b,at:this.at});
    if(this.undo.length>32)this.undo.shift();
    this.redo=[];
    this.branches[this.active]={...b,frames:[...b.frames.slice(0,this.at),updated],
      edits:[...b.edits,{i,at:this.at,action,after:read(updated,i)}],score:undefined};
    this.sim.restore(updated);
    this.count()
  }
  history(back=true){
    let [src,dst]=back?[this.undo,this.redo]:[this.redo,this.undo];
    if(!src.length)return;
    const b=src.pop();
    dst.push({...this.branch,at:this.at});
    this.at=b.at;this.branches[this.active]=b;this.sync();this.count()
  }
  result(b=this.branch){return evaluate(this.level,b.frames.at(-1),this.mode)}
  score(seconds){
    const r=this.result(), b=this.branch;
    if(!r.win||!this.active||!b.edits.length||this.at!==this.max)return 0;
    const signature=b.edits.map(e=>[e.i,e.action,Math.round(e.at*4/this.hz),...[...e.after.p,...e.after.q,...e.after.v].map(v=>Math.round(v*5))]).join('|');
    if(!this.solutions.includes(signature))this.solutions.push(signature);
    const preserved=Math.max(0,this.result(this.reference).damage-r.damage);
    const efficiency=Math.max(0,300-70*(b.edits.length-1)-Math.round(this.rewound*2)-Math.floor(seconds/3));
    return b.score??=Math.round(400+r.condition*3+preserved*40+efficiency+this.index*12+Math.min(5,this.solutions.length-1)*60)
  }
}
