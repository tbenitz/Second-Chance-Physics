// All quantities are SI. Impact and material thresholds are puzzle tuning.
import R from './vendor/rapier.js';

const ZERO = [0, 0, 0], UNIT = [0, 0, 0, 1];
const vec = (a, i = 0) => ({ x: a[i], y: a[i+1], z: a[i+2] });
const rot = (a, i = 0) => ({ x: a[i], y: a[i+1], z: a[i+2], w: a[i+3] });
const xyz = p => [p.x, p.y, p.z];
const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

// Static friction, restitution, and approximate damage threshold in m/s.
const surfaces = {
  wood:      [.48, .16, 2.8],
  metal:     [.37, .12, 4.0],
  rubber:    [.85, .46, 8.0],
  glass:     [.33, .15, 0.9],
  stone:     [.65, .11, 7.5],
  furniture: [.52, .12, 2.4],
  vehicle:   [.38, .05, 3.0],
  plastic:   [.44, .20, 2.7],
  cardboard: [.61, .04, 1.7]
};

let startup;
export function initPhysics() { return startup ??= R.init(); }
const openAir = new Set('yard mountain forest canyon parking commercial coast suburban recreation'.split(' '));
export function bounds(theme) { return openAir.has(theme) ? [13, 9] : [10, 6]; }

const add = (a, b) => [a[0]+b[0], a[1]+b[1], a[2]+b[2]];
const sub = (a, b) => [a[0]-b[0], a[1]-b[1], a[2]-b[2]];
const times = (a, k) => [a[0]*k, a[1]*k, a[2]*k];
const dot = (a, b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
const orient = (q, v) => add(v, times(cross(q, add(times(v,q[3]),cross(q,v))), 2));
const multiply = (a,b) => [...add(cross(a,b), add(times(a,b[3]), times(b,a[3]))), a[3]*b[3]-dot(a,b)];
const unit = a => a.map(n => n / Math.hypot(...a));
const valid = (a, n) => a?.length === n && a.every(Number.isFinite);

// Flat, immutable recording. Slots are signed offsets into either the current
// delta or one shared key buffer. Seeking is O(1) even after cloning to a worker.
// Entries 0..12: position, rotation, velocity, spin. Entries 13..16: wear,
// flags, peak impulse, maximum displacement. Entries 17..24: wheel state & inputs.
const N = 25, HELD = 1, ASLEEP = 2, JOINT = 4, ENTERED = 8, TIMED = 16;
function offset(frame, i) {
  return frame.slots ? frame.slots[i] : i * N;
}
function unpack(frame, out) {
  if (!frame.slots) return out.set(frame.data);
  out.set(frame.base);
  for (let i=0; i<frame.slots.length; i++) {
    const k = frame.slots[i];
    if (k >= 0) out.set(frame.data.subarray(k,k+N),i*N);
  }
}
export function read(frame, i) {
  let k = offset(frame, i);
  const a = k < 0 ? frame.base : frame.data;
  if (k < 0) k = i*N;
  if (i < 0 || k == null || k + N > a.length) throw RangeError('Invalid body index');
  const flags = a[k+14], frozen = !!(flags & HELD);
  const triple = j => [a[k+j],a[k+j+1],a[k+j+2]];
  return {
    p:triple(0), q:[a[k+3],a[k+4],a[k+5],a[k+6]],
    v:frozen ? [0,0,0] : triple(7), w:frozen ? [0,0,0] : triple(10),
    damage:a[k+13], frozen, timed:!!(flags&TIMED), sleeping:!!(flags & ASLEEP), linked:!!(flags & JOINT), entered:!!(flags & ENTERED),
    peakImpulse:a[k+15], maxTravel:a[k+16], wheelAngle:a[k+17],
    suspension:[a[k+18],a[k+19],a[k+20],a[k+21]],
    engine:a[k+22], brake:a[k+23], steer:a[k+24]
  };
}
export function frameBytes(frame) {
  return frame.data.byteLength + (frame.slots?.byteLength || 0) + frame.events.length*240 + 256;
}
function difference(a,b,i) {
  for (let k=i; k<i+N; k++) if (a[k] !== b[k]) return true;
  return false;
}
function geometry(body) {
  const [x,y,z] = body.size;
  if (body.shape === 'ball') return [[R.ColliderDesc.ball(x/2),ZERO,1]];
  if (body.shape === 'cylinder') return [[R.ColliderDesc.cylinder(y/2,x/2),ZERO,1]];
  // The lower portion of the car is supported by its sprung wheels.
  if (body.vehicle && body.bed) return [
    [R.ColliderDesc.cuboid(x/2,y*.18,z/2), [0,-y*.14,0], .72],
    [R.ColliderDesc.cuboid(x*.21,y*.23,z/2), [x*.29,y*.27,0], .28]
  ];
  if (body.vehicle) return [[R.ColliderDesc.cuboid(x/2,y*.41,z/2),[0,y*.09,0],1]];
  return [[R.ColliderDesc.cuboid(x/2,y/2,z/2),ZERO,1]];
}
function relative(body, parent) {
  const [x,y,z,w] = parent?.q || UNIT;
  const inv = [-x,-y,-z,w];
  return {p: orient(inv, sub(body.p, parent?.p || ZERO)), q:multiply(inv,body.q || UNIT)};
}

export class Sim {
  constructor(level, options={}) {
    this.level = level;
    this.defs = level.bodies;
    this.hz = clamp(Math.round(options.hz || 30), 1, 120);
    this.substeps = Math.ceil(60 / this.hz);
    this.dt = 1/(this.hz * this.substeps);
    this.solver = clamp(Math.round(options.solver || 6), 2, 24);
    this.gravity = options.gravity ?? level.gravity ?? 9.81;
    this.wind = options.wind ?? level.wind ?? 0;
    this.compress = options.compression !== false;
    this.extents = bounds(level.theme);
    this.tick = 0;
    this.events = [];
    this.s = new Float32Array(this.defs.length * N);
    this.rel = [];
    this.clocks = [];
    this.defs.forEach((d,i) => {
      const k = i*N;
      if (!valid(d.size,3) || d.size.some(n => n<=0) || !valid(d.p,3) ||
          !(d.fixed || d.mass > 0)) throw Error('Invalid body ' + i);
      this.s.set(d.p,k);
      this.s.set(unit(d.q || UNIT),k+3);
      if (!d.fixed) {
        this.s.set(d.v || ZERO,k+7);
        this.s.set(d.w || ZERO,k+10);
        if (d.frozen) this.s[k+14] = HELD;
        else if (d.releaseAt>0) {
          this.s[k+14] = HELD|TIMED;
          this.clocks.push(i);
        }
        if (d.link && (d.link.to===-1 || this.defs[d.link.to]) && d.link.to!==i) {
          this.s[k+14] |= JOINT;
          this.rel[i] = relative(d,this.defs[d.link.to]);
        }
      }
      if (d.vehicle) {
        this.s.fill(d.size[1]*.16,k+18,k+22);
        this.s.set([d.engine||0,d.brake||0,d.steer||0],k+22);
      }
    });
    this._zone();
    this._build();
  }

  _zone() {
    const z=this.level.zone, k=N*this.level.target, s=this.s;
    if (z && Math.hypot(s[k]-z.x,s[k+2]-z.z) <= z.r) s[k+14] |= ENTERED;
  }

  // Rebuild collision caches from transforms. No contact impulse or solver
  // warm-start from a discarded future can leak into the restored world.
  _build() {
    this.dispose();
    const world = this.world = new R.World({x:0,y:-this.gravity,z:0});
    world.timestep = this.dt;
    world.numSolverIterations = this.solver;
    world.maxCcdSubsteps = 4;
    this.queue = new R.EventQueue(true);
    this.shell = world.createRigidBody(R.RigidBodyDesc.fixed());
    this.boundaries = [];
    const box = (p,half) => this.boundaries.push(world.createCollider(
      R.ColliderDesc.cuboid(...half).setTranslation(...p)
        .setCollisionGroups(0x0001ffff).setFriction(this.level.floorFriction ?? .55),this.shell));
    const [X,Z] = this.extents;
    box([0,-.5,0],[X+1,.5,Z+1]);
    for (const sign of [-1,1]) {
      box([sign*(X+.5),10,0],[.5,12,Z+1]);
      box([0,10,sign*(Z+.5)],[X+1,12,.5]);
    }
    this.rb = [];
    this.cols = [];
    this.parts = [];
    this.index = new Map();
    this.joints = [];
    this.wheelSurfaces = [this.boundaries[0]];
    const s = this.s;
    this.defs.forEach((d,i) => {
      const k = i*N, flags = s[k+14];
      const desc = d.fixed || flags & HELD ? R.RigidBodyDesc.fixed() :
        R.RigidBodyDesc.dynamic().setCcdEnabled(true)
          .setLinearDamping(d.drag ?? .03).setAngularDamping(d.spinDrag ?? .1)
          .setLinvel(s[k+7],s[k+8],s[k+9]).setAngvel(vec(s,k+10))
          .setSleeping(!!(flags & ASLEEP));
      desc.setTranslation(s[k],s[k+1],s[k+2]).setRotation(rot(s,k+3));
      const rb = this.rb[i] = world.createRigidBody(desc);
      const mat = surfaces[d.mat] || surfaces.wood;
      this.parts[i] = geometry(d).map(([cd,offset,weight]) => {
        cd.setTranslation(...offset).setMass((d.mass || 1)*weight)
          .setFriction(d.friction ?? mat[0]).setRestitution(d.restitution ?? mat[1])
          .setCollisionGroups(d.ghost ? 0x00040001 : 0x00020003)
          .setSensor(!!d.sensor).setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS);
        if (d.friction < .25) cd.setFrictionCombineRule(R.CoefficientCombineRule.Min);
        const c = world.createCollider(cd,rb);
        this.index.set(c.handle,i);
        this.cols.push(c);
        if (d.fixed && !d.sensor && !d.ghost) this.wheelSurfaces.push(c);
        return {c,offset};
      });
    });
    this.defs.forEach((d,i) => {
      if (!(s[i*N+14]&JOINT)) return;
      const parent = this.rb[d.link.to] || this.shell, child = this.rb[i];
      if (child.isFixed() && parent.isFixed()) return;
      const {p,q} = this.rel[i];
      const spec = R.JointData.fixed(vec(p),rot(q),vec(ZERO),rot(UNIT));
      this.joints[i] = world.createImpulseJoint(spec,parent,child,false);
      this.joints[i].setContactsEnabled(false);
    });
  }

  dispose() {
    this.queue?.free();
    this.world?.free();
    this.world = this.queue = null;
  }

  capture() {
    if (this.cached) return this.cached;
    const s=this.s, base=this.base, tick=this.tick;
    const frame={tick,time:tick/this.hz,events:this.events};
    if (this.compress && base && tick%this.hz!==0) {
      const slots = new Int32Array(this.defs.length).fill(-1);
      let count = 0;
      for (let i=0; i<slots.length; i++) {
        if (difference(s,base,i*N)) slots[i] = count++ * N;
      }
      if (count*N+slots.length < s.length) {
        const data = new Float32Array(count*N);
        for (let i=0; i<slots.length; i++) {
          if (slots[i]>=0) data.set(s.subarray(i*N,i*N+N),slots[i]);
        }
        frame.data = data;
        frame.slots = slots;
        frame.base = base;
      }
    }
    if (!frame.data) this.base = frame.data = s.slice();
    return this.cached = frame;
  }

  restore(frame) {
    if ((frame.base || frame.data).length !== this.s.length) throw Error('Incompatible frame');
    unpack(frame,this.s);
    this.tick = Math.round(frame.time*this.hz);
    this.events = frame.events;
    this.cached = frame;
    this.base = frame.base || frame.data;
    this._build();
  }

  canPlace(i,p,q) {
    if (!this.parts[i] || !valid(p,3)) return false;
    q ??= read(this.capture(),i).q;
    if (!valid(q,4) || Math.hypot(...q)<.001) return false;
    q = unit(q);
    const d = this.defs[i];
    if (Math.abs(p[0])>this.extents[0] || Math.abs(p[2])>this.extents[1] || p[1]<0) return false;
    const orientation = rot(q);
    return this.parts[i].every(({c,offset}) => {
      const center = vec(add(p,orient(q,offset)));
      const overlaps = other => {
        const contact = c.shape.contactShape(center,orientation,other.shape,
          other.translation(),other.rotation(),0);
        return contact && contact.distance < -.008;
      };
      return !this.boundaries.some(overlaps) && (d.sensor || d.ghost ||
        !this.cols.some(o => {
          const j=this.index.get(o.handle);
          return j!==i && !this.defs[j].ghost && !o.isSensor() && overlaps(o);
        }));
    });
  }

  supports(i) {
    if (this.defs[i].sensor) return [];
    const results=new Set();
    for (const {c} of this.parts[i]) {
      // A small vertical bias disambiguates zero-distance normals on parallel faces.
      const origin=c.translation();
      origin.y+=.0005;
      for (const o of [...this.boundaries,...this.cols]) {
        const j=this.index.get(o.handle) ?? -1;
        if (i===j || o.isSensor() || this.defs[j]?.ghost || (this.defs[i].ghost && j>=0)) continue;
        const hit = c.shape.contactShape(origin,c.rotation(),o.shape,o.translation(),o.rotation(),.025);
        if (hit && hit.normal1.y < -.45) results.add(j);
      }
    }
    if (this.defs[i].vehicle && this.s[i*N+1] < this.defs[i].size[1]*.54) results.add(-1);
    return [...results];
  }

  edit(i,patch) {
    const d = this.defs[i], k=i*N;
    if (!d || d.fixed || !patch) return false;
    const old = this.s;
    const row = old.slice(k,k+N);
    if (patch.from) {
      const j = offset(patch.from,i);
      if (j<0) row.set(patch.from.base.subarray(k,k+N));
      else if (patch.from.data.length >= j+N) row.set(patch.from.data.subarray(j,j+N));
      else return false;
    }
    for (const [name,start,n] of [['p',0,3],['q',3,4],['v',7,3],['w',10,3]]) {
      if (patch[name]===undefined) continue;
      const a = patch[name];
      if (!valid(a,n) || (name==='q' && Math.hypot(...a)<.001)) return false;
      row.set(name==='q' ? unit(a) : a,start);
    }
    for (const [name,j] of [['engine',22],['brake',23],['steer',24]]) {
      if (patch[name]===undefined) continue;
      if (!d.vehicle || !Number.isFinite(patch[name])) return false;
      row[j] = patch[name];
    }
    if (!row.every(Number.isFinite)) return false;
    if (patch.frozen!==undefined) {
      row[14] &= ~(TIMED|HELD);
      if (patch.frozen) row[14] |= HELD;
    }
    if (patch.linked===false || patch.p || patch.q) row[14] &= ~JOINT;
    if (patch.linked===true) {
      if (!this.rel[i]) return false;
      const parent = d.link.to>=0 ? read(this.capture(),d.link.to) : {q:UNIT,p:ZERO,v:ZERO,w:ZERO};
      const r = orient(parent.q, this.rel[i].p);
      row.set(add(parent.p,r),0);
      row.set(multiply(parent.q,this.rel[i].q),3);
      row.set(add(parent.v,cross(parent.w,r)),7);
      row.set(parent.w,10);
      row[14] |= JOINT;
    } else if (patch.from && row[14]&JOINT && d.link.to>=0) {
      // A selective rewind cannot pull another object back across the room.
      const parent = read(this.capture(),d.link.to);
      const prev = read(patch.from,d.link.to);
      if (Math.hypot(...sub(parent.p,prev.p))>.005 ||
          Math.abs(dot(parent.q,prev.q)+parent.q[3]*prev.q[3])<.99999) row[14] &= ~JOINT;
    }
    const moved = row.subarray(0,7).some((x,j)=>x!==old[k+j]);
    if (moved && !this.canPlace(i,row.subarray(0,3),row.subarray(3,7))) return false;
    if (!row.some((x,j)=>x!==old[k+j])) return false;

    // Wake sleepers after an intervention, including stacked bodies whose
    // previous support may have just been taken away.
    old.set(row,k);
    this.defs.forEach((body,j) => {
      old[j*N+14] &= ~ASLEEP;
      if (moved && body.link?.to===i) old[j*N+14] &= ~JOINT;
    });
    this._zone();
    this.cached = this.base = null;
    this._build();
    return true;
  }

  // Four suspension struts with independent normal load and a friction circle
  // per tire. The wheels raycast into fixed supports, including a raised deck.
  // No hidden wheel-controller accumulator needs to survive a rewind.
  _drive(i,d,b) {
    const s=this.s,k=N*i,[x,h,z]=d.size;
    const q=s.subarray(k+3,k+7), p=s.subarray(k,k+3);
    const alongX=x>=z, up=orient(q,[0,1,0]), radius=.20*h;
    if (up[1] < .28) return;
    const down=times(up,-1), rayDir=vec(down);
    const mu=d.friction ?? .85;
    const speed=dot(xyz(b.linvel()),orient(q,alongX ? [1,0,0] : [0,0,1]));
    s[k+17]+=speed*this.dt/radius;
    const impulses=[];
    for (let j=0;j<4;j++) {
      const a=j<2 ? 1:-1, l=j%2 ? 1:-1;
      const local=alongX ? [.33*x*a,-.14*h,.39*z*l] : [.39*x*l,-.14*h,.33*z*a];
      const start=add(p,orient(q,local));
      let hit=null;
      const ray = new R.Ray(vec(start),rayDir);
      for (const c of this.wheelSurfaces) {
        if (d.ghost && this.index.has(c.handle)) continue;
        const res=c.shape.castRayAndGetNormal(ray,c.translation(),c.rotation(),.46*h,false);
        if (res && (!hit || res.timeOfImpact<hit.timeOfImpact)) hit=res;
      }
      if (!hit) { s[k+18+j]=.26*h; continue; }
      const length=s[k+18+j]=hit.timeOfImpact-radius;
      const at=vec(add(start,times(down,hit.timeOfImpact)));
      const normal=xyz(hit.normal);
      const vel=xyz(b.velocityAtPoint(at));
      const load=clamp(d.mass*(this.gravity*.25 + (.16*h-length)*90 - dot(vel,normal)*8),0,d.mass*10);
      const steer=a===1 ? s[k+24] : 0;
      const f=Math.cos(steer),g=Math.sin(steer);
      const direction=orient(q,alongX ? [f,0,-g] : [g,0,f]);
      const side=cross(direction,normal);
      const drive=cross(normal,side);
      const braking=clamp(-dot(vel,drive)*d.mass/(4*this.dt),-s[k+23]*.25,s[k+23]*.25);
      const longitudinal=s[k+22]*.25 + braking;
      const lateral=-dot(vel,side)*d.mass*3.5;
      const grip=clamp(load*mu/Math.max(.001,Math.hypot(longitudinal,lateral)),0,1);
      const friction=add(times(side,lateral),times(drive,longitudinal));
      const force=add(times(normal,load),times(friction,grip));
      impulses.push([vec(times(force,this.dt)),at]);
    }
    // All four tires must sample the same chassis velocity.
    for (const [impulse,at] of impulses) b.applyImpulseAtPoint(impulse,at,true);
  }

  _contactSpeed(i,p) {
    if (i<0) return ZERO;
    const k=i*N,s=this.s;
    if (s[k+14]&HELD) return ZERO;
    return add(s.subarray(k+7,k+10),cross(s.subarray(k+10,k+13),sub(p,s.subarray(k,k+3))));
  }

  _impact(e) {
    const h=e.collider1(), j=e.collider2();
    let a=this.index.get(h) ?? -1, b=this.index.get(j) ?? -1;
    if (a<0) [a,b]=[b,a];
    if (a<0) return;
    const force=e.totalForceMagnitude(), impulse=force*this.dt;
    if (impulse < .2) return;
    const norm=xyz(e.maxForceDirection());
    let p;
    this.world.narrowPhase.contactPair(h,j,m => {
      if (!p && m.numSolverContacts()) p=xyz(m.solverContactPoint(0));
    });
    if (!p) p=xyz(this.rb[a].translation());
    const speed=Math.abs(dot(norm,sub(this._contactSpeed(a,p),this._contactSpeed(b,p))));
    if (speed < .29) return;
    const s=this.s;
    let broken=false;
    for (const i of [a,b]) {
      if (i<0 || this.defs[i].fixed || s[i*N+14]&HELD) continue;
      const d=this.defs[i], k=i*N;
      s[k+15]=Math.max(s[k+15],impulse);
      const threshold=d.threshold ?? (surfaces[d.mat] || surfaces.wood)[2];
      const excess=impulse / (d.mass * Math.max(.01,threshold)) - 1;
      if (excess>0) s[k+13]=Math.min(1,s[k+13]+excess);
      if (this.joints[i] && impulse > (d.link.strength ?? 35)) {
        this.world.removeImpulseJoint(this.joints[i],true);
        this.joints[i]=null;
        s[k+14] &= ~JOINT;
        broken=true;
      }
    }
    // A stop can shear a tie-down even if only the parent vehicle hit a
    // wall. Estimate the impulse the joint transmitted to its payload from
    // its velocity change. Return momentum above the joint's breaking load.
    for (let i=0;i<this.joints.length;i++) {
      if (!this.joints[i]) continue;
      const d = this.defs[i], to=d.link.to, k=i*N;
      if (to<0 || (to!==a && to!==b) || i===a || i===b) continue;
      const body=this.rb[i], carrier=this.rb[to];
      const dv=sub(xyz(body.linvel()),s.subarray(k+7,k+10));
      const load=Math.hypot(...dv)*d.mass, limit=d.link.strength ?? 35;
      if (load <= limit) continue;
      this.world.removeImpulseJoint(this.joints[i],true);
      this.joints[i]=null;
      s[k+14] &= ~JOINT;
      const recoil=times(dv,d.mass*(1-limit/load));
      body.applyImpulse(vec(times(recoil,-1)),true);
      carrier.applyImpulse(vec(recoil),true);
      broken=true;
    }
    if ((speed>.48 && impulse>.5) || broken) {
      this.events.push({a,b,p,force,impulse,speed,broken,time:this.tick/this.hz+this.phase*this.dt});
    }
  }

  step() {
    this.cached=null;
    this.events=[];
    const s=this.s;
    for (let n=1; n<=this.substeps; n++) {
      this.phase=n;
      if (this.clocks.length) {
        const now=this.tick/this.hz+(n-1)*this.dt;
        let release=false;
        for (const i of this.clocks) {
          if (!(s[i*N+14]&TIMED) || now+1e-8 < this.defs[i].releaseAt) continue;
          s[i*N+14] &= ~(HELD|TIMED);
          release=true;
        }
        if (release) {
          for (let k=14;k<s.length;k+=N) s[k]&=~ASLEEP;
          this._build();
        }
      }
      for (let i=0;i<this.rb.length;i++) {
        const b=this.rb[i], d=this.defs[i];
        if (d.fixed || s[i*N+14]&HELD) continue;
        if (d.vehicle && !d.sensor) this._drive(i,d,b);
        if (this.wind) {
          const dv=this.wind-s[i*N+7];
          const f=clamp(.55*d.size[1]*d.size[2]*dv*Math.abs(dv),-d.mass*35,d.mass*35);
          b.applyImpulse({x:f*this.dt,y:0,z:0},true);
        }
      }
      this.world.step(this.queue);
      this.queue.drainContactForceEvents(e=>this._impact(e));
      for (let i=0;i<this.rb.length;i++) {
        const b=this.rb[i], d=this.defs[i], k=i*N;
        if (d.fixed || s[k+14]&HELD) continue;
        if (b.isSleeping() && s[k+14]&ASLEEP) continue;
        const p=b.translation(), q=b.rotation(), v=b.linvel(), w=b.angvel();
        s[k]=p.x; s[k+1]=p.y; s[k+2]=p.z;
        s[k+3]=q.x; s[k+4]=q.y; s[k+5]=q.z; s[k+6]=q.w;
        s[k+7]=v.x; s[k+8]=v.y; s[k+9]=v.z;
        s[k+10]=w.x; s[k+11]=w.y; s[k+12]=w.z;
        s[k+14] = b.isSleeping() ? s[k+14]|ASLEEP : s[k+14]&~ASLEEP;
        s[k+16] = Math.max(s[k+16], Math.hypot(p.x-d.p[0],p.y-d.p[1],p.z-d.p[2]));
      }
      this._zone();
    }
    this.tick++;
    return this.capture();
  }
}
