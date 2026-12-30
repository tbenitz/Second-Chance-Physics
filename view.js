import * as T from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {model,release,clearUnused} from './assets.js';
import * as world from './world.js';
import {read,bounds} from './physics.js';
const V=T.Vector3,Q=T.Quaternion, v=(a)=>new V(...a), clamp=T.MathUtils.clamp;
const $=id=>document.getElementById(id);
export const cameras=['Orbit','Overhead','Tracking','Follow object','Ground','Macro','Impact','Walk','Fly'];
const pose=(obj,a)=>{obj.position.fromArray(a.p);obj.quaternion.fromArray(a.q)};
const sharedGhost=new T.MeshBasicMaterial({transparent:true,opacity:.26,depthWrite:false,color:0x83ffde});
function ghost(mesh) {
  const g=mesh.clone(true); g.traverse(o=>{
    if(o.isMesh){o.material=sharedGhost;o.castShadow=false;o.receiveShadow=false;o.renderOrder=2}
  });
  return g
}
function line(color,count,segments=false){
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.BufferAttribute(new Float32Array(count*3),3));
  const m=new T.LineBasicMaterial({color,transparent:true,opacity:.9,depthTest:false});
  const ln=segments?new T.LineSegments(g,m):new T.Line(g,m);
  ln.frustumCulled=false;ln.renderOrder=7;return ln
}
function dispose(o){o?.removeFromParent();o?.geometry?.dispose();o?.material?.dispose()}
function boundsMesh(){
  const g=new T.BoxGeometry(1,1,1), edge=new T.EdgesGeometry(g);g.dispose();
  const o=new T.LineSegments(edge,new T.LineBasicMaterial({color:0xff8954,transparent:true,opacity:.94,depthTest:false}));
  o.renderOrder=8;return o
}
export async function makeRenderer(settings){
  const conf={canvas:$('scene'),antialias:settings.quality>=2,powerPreference:'high-performance',alpha:false};
  let renderer;
  if(settings.backend!=='gl'&&navigator.gpu){
    try{
      const adapter=await navigator.gpu.requestAdapter();
      if(adapter&&!adapter.info?.isFallbackAdapter){
        const {WebGPURenderer}=await import('three/webgpu');
        renderer=new WebGPURenderer(conf); await renderer.init();
      }
    }catch(e){
      console.warn('Using WebGL 2',e);renderer=null;
      const copy=conf.canvas.cloneNode();conf.canvas.replaceWith(copy);conf.canvas=copy;
    }
  }
  renderer??=new T.WebGLRenderer({...conf,preserveDrawingBuffer:false});
  renderer.toneMapping=T.ACESFilmicToneMapping;
  renderer.shadowMap.type=renderer.isWebGPURenderer?T.PCFShadowMap:T.PCFSoftShadowMap;
  renderer.setPixelRatio(1);
  return renderer
}
export class View {
  constructor(renderer,settings,change){
    this.r=renderer;this.settings=settings;this.change=change;
    this.cam=new T.PerspectiveCamera(43,1,.035,220);
    this.ctrl=new OrbitControls(this.cam,renderer.domElement);
    this.ctrl.enableDamping=true;this.ctrl.dampingFactor=.18;
    this.ctrl.minDistance=.32;this.ctrl.maxDistance=31;
    this.ctrl.maxPolarAngle=Math.PI*.499;
    this.ctrl.addEventListener('change',()=>this.dirty=true);
    this.ctrl.addEventListener('start',()=>{if(this.camera===2||this.camera===3){this.camera=0;change(0)}});
    this.ray=new T.Raycaster();
    this.box=boundsMesh();this.path=line(0x7dffe6,1024);this.vector=line(0xffb469,2);
    this.dot=new T.Mesh(new T.SphereGeometry(.045,10,6),new T.MeshBasicMaterial({color:0xff9e52,depthTest:false}));this.dot.renderOrder=9;
    this.traces=line(0xffcf8a,768,true);this.traces.material.depthTest=true;
    this.meshes=[];this.ao=[];this.history=[];this.keys=new Set();this.fit=1;
    this.accuracy=1;this.dirty=true;this.resize();
    window.addEventListener('resize',()=>this.resize());
  }
  resize(photo=false){
    const q=this.settings.quality, max=[850,1280,1920,2560,3840][q];
    this.w=photo?3840:Math.floor(Math.min(innerWidth*devicePixelRatio,max,2160*innerWidth/innerHeight)*this.accuracy);
    this.h=photo?2160:Math.round(this.w*innerHeight/innerWidth);
    this.r.setSize(this.w,this.h,false);this.dirty=true
  }
  async load(f,progress){
    this.f=f;
    const {bodies,theme,pose:targetPose,target,zone}=f.level;
    this.pick=-1;this.preview=null;this.previous=null;this.ghostFrame=null;
    this.compare=false;this.analyze=false;this.fit=1;
    const quality=this.settings.quality;
    this.accuracy=1;this.resize();
    this.r.shadowMap.enabled=quality>0;
    this.r.toneMappingExposure=f.level.exposure||this.settings.exposure||1.06;
    this.ground?.dispose();
    for(const a of this.meshes)release(a);
    this.ao.forEach(dispose);dispose(this.zone);
    this.ao=[];this.history=[];this.meshes=[];this.zone=null;
    this.scene=new T.Scene();this.scene.add(this.box,this.path,this.vector,this.traces,this.dot);
    this.overlay=new T.Group();this.scene.add(this.overlay);
    this.zoneGhost=null;this.appearance=[];
    const loads=new Map();let n=0;
    // Start unique downloads together. Each clone gets an independent transform.
    await Promise.all(bodies.map(async(d,i)=>{
      const obj=await model(d.asset,d.size,quality);
      this.meshes[i]=obj;obj.userData.slot=i;
      const colors=new Map();
      obj.traverse(m=>{if(m.isMesh)for(const mat of [].concat(m.material))if(mat.color)colors.set(mat,mat.color.clone())});
      this.appearance[i]=colors;
      this.scene.add(obj);
      const shadow=world.contactShadow(d.size[0],d.size[2]);
      this.scene.add(shadow);this.ao[i]=shadow;
      progress(++n/bodies.length)
    }));
    clearUnused(4);
    this.ground=await world.buildWorld(this.scene,theme,quality,f.level);
    this.ground.ready?.then(()=>{this.dirty=true});
    if(zone){
      const good=f.level.rule?.type!=='avoid';
      this.zone=new T.Mesh(new T.RingGeometry(Math.max(.02,zone.r-.075),zone.r,80),
        new T.MeshBasicMaterial({color:good?0x79ffce:0xff6946,transparent:true,opacity:.96,depthWrite:false,side:T.DoubleSide}));
      this.zone.rotation.x=-Math.PI/2;this.zone.position.set(zone.x,.025,zone.z);
      this.scene.add(this.zone)
    }
    if(targetPose){
      this.zoneGhost=ghost(this.meshes[target]);pose(this.zoneGhost,targetPose);this.scene.add(this.zoneGhost)
    }
    const xMax=Math.max(...bodies.map(d=>Math.abs(d.p[0])+d.size[0]*.37),4.1);
    this.fit=Math.max(1,xMax/5.25,1.29*innerHeight/innerWidth);
    this.setCam(0);this.dirty=true
  }
  get subject(){return this.pick>=0?this.pick:this.f.level.target||0}
  setCam(mode){
    this.camera=mode;
    const f=this.f,c=this.cam,o=this.ctrl,sub=this.subject,point=v(read(f.frame,sub).p),size=Math.max(...f.level.bodies[sub].size);
    const center=new V(-.12,.72,0);
    let p=new V(3.05,3.35,8.56).multiplyScalar(this.fit);
    if(mode===1)p.set(0,12.5*this.fit,.001);
    if(mode===2)p.set(-3.6,2.7,8.15).multiplyScalar(this.fit);
    if(mode===3||mode===5){center.copy(point);p.copy(point).add(new V(.98,.6,1.63).multiplyScalar(mode===5?Math.max(.5,size)*.99:2.45))}
    if(mode===4)p.set(-4,.39,8.4);
    if(mode===6){
      const hit=f.reference.frames.flatMap(a=>a.events).sort((a,b)=>b.impulse-a.impulse)[0];
      if(hit){center.copy(v(hit.p));p.copy(center).add(new V(2,1.49,4.3))}
    }
    if(mode>=7){p.set(-1,mode===7?1.68:3.9,4.9);center.y=1.12}
    o.enabled=mode<7;o.enablePan=mode!==3;
    o.target.copy(center);c.position.copy(p);c.lookAt(center);o.update();
    this.change(mode);this.dirty=true
  }
  look(dx,dy){
    if(this.camera<7)return;
    const e=new T.Euler().setFromQuaternion(this.cam.quaternion,'YXZ');
    e.y-=dx*.004;e.x=clamp(e.x-dy*.004,-1.51,1.51);e.z=0;
    this.cam.quaternion.setFromEuler(e);this.dirty=true;
  }
  move(dt,playing){
    const o=this.ctrl,c=this.cam,f=this.f;
    if(this.camera===2&&playing){
      const t=f.at/f.max, body=read(f.frame,0);
      c.position.set((-3.6+6*t)*this.fit,(2.8+Math.sin(t*3.14)*1.25)*this.fit,8.25*this.fit);
      o.target.set(clamp(body.p[0]*.25,-.8,1),.73,0);this.dirty=true
    }
    if(this.camera===3){
      const goal=v(read(f.frame,this.subject).p);
      c.position.add(goal.clone().sub(o.target));o.target.copy(goal)
    }
    if(this.keys.size){
      const k=x=>+this.keys.has(x),z=c.getWorldDirection(new V()),x=new V().crossVectors(z,c.up).normalize();
      if(this.camera!==8)z.y=0;
      const delta=z.normalize().multiplyScalar(k('forward')-k('back')).addScaledVector(x,k('right')-k('left'));
      delta.y+=k('rise')-k('lower');
      delta.multiplyScalar(dt*(k('fast')?8:3.5));
      c.position.add(delta);o.target.add(delta);this.dirty=true;
    }
    if(o.enabled)o.update();
    const [x,z]=bounds(f.level.theme),air=x===13;
    c.position.x=clamp(c.position.x,-x+.2,x-.2);
    c.position.z=clamp(c.position.z,-z+.2,Math.max(16,10*this.fit));
    c.position.y=this.camera===7?1.68:clamp(c.position.y,.17,air?35:18);
    if(this.camera>=7&&this.dirty){
      const hit=this.meshes.some(obj=>new T.Box3().setFromObject(obj).expandByScalar(.06).containsPoint(c.position));
      if(hit&&this.safe)c.position.copy(this.safe);else this.safe=c.position.clone()
    }
  }
  cast(x,y){
    this.ray.setFromCamera({x:x/innerWidth*2-1,y:1-y/innerHeight*2},this.cam);
    return this.ray
  }
  hit(x,y){
    if(this.compare)return -1;
    let obj=this.cast(x,y).intersectObjects(this.meshes,true)[0]?.object;
    while(obj&&obj.userData.slot==null)obj=obj.parent;
    return obj?.userData.slot??-1
  }
  floor(x,y,height){
    const p=this.cast(x,y).ray.intersectPlane(new T.Plane(new V(0,1,0),-height),new V());return p?.toArray()
  }
  setGhost(frame){
    this.ghostFrame=frame;this.overlay.clear();this.history=[];
    if(frame)this.meshes.forEach((m,i)=>{
      if(this.pick!==-1&&i!==this.pick)return;
      const g=ghost(m);pose(g,read(frame,i));this.history.push([g,i]);this.overlay.add(g)
    });this.dirty=true
  }
  setPreview(candidate,valid=true){
    this.preview=candidate;
    this.valid=valid;this.dirty=true
  }
  sync(frame,next,t=0,original=false){
    const f=this.f,{bodies}=f.level;
    for(let i=0;i<this.meshes.length;i++){
      const obj=this.meshes[i],a=read(frame,i),b=bodies[i],s=this.ao[i];
      const preview=i===this.pick&&this.preview&&!original?this.preview:null;
      pose(obj,preview||a);
      if(t>0&&next&&!preview){
        const z=read(next,i);obj.position.lerp(v(z.p),t);obj.quaternion.slerp(new Q(...z.q),t)
      }
      const damage=Math.round(a.damage*15)/15;
      if(damage!==obj.userData.damage||a.frozen!==obj.userData.frozen){
        for(const [mat,color]of this.appearance[i]){
          mat.color.copy(color).multiplyScalar(1-damage*.59);
          if(a.frozen)mat.color.lerp(new T.Color(0x8cdefd),.35)
        }
        Object.assign(obj.userData,{damage,frozen:a.frozen});
      }
      s.position.set(obj.position.x,.012,obj.position.z);
      s.rotation.set(-Math.PI/2,obj.rotation.y,0,'YXZ');
      s.material.opacity=.62*Math.max(0,1-Math.max(0,obj.position.y-b.size[1]/2)*1.5);
      s.visible=s.material.opacity>.04;
    }
    this.box.visible=this.pick!==-1&&!this.compare;
    if(this.box.visible){
      const obj=this.meshes[this.pick];
      this.box.position.copy(obj.position);this.box.scale.fromArray(bodies[this.pick].size).multiplyScalar(1.03);
      this.box.quaternion.copy(obj.quaternion);this.box.material.color.set(this.preview?(this.valid?0x74ffd4:0xff4438):0xff9452);
    }
    this.overlay.visible=!this.compare;
    for(const [g,i]of this.history)g.visible=g.position.distanceToSquared(this.meshes[i].position)>.0001||g.quaternion.angleTo(this.meshes[i].quaternion)>.012;
    this.path.visible=this.dot.visible=this.vector.visible=this.analyze;
    const frames=original?f.reference.frames:f.branch.frames;
    if(this.analyze){
      const idx=this.subject,a=read(frame,idx),p=this.path.geometry.attributes.position;
      let n=0;
      for(let j=0;j<frames.length;j+=Math.ceil(frames.length/1024))p.setXYZ(n++,...read(frames[j],idx).p);
      p.needsUpdate=true;this.path.geometry.setDrawRange(0,n);
      this.dot.position.fromArray(a.p);
      const e=this.vector.geometry.attributes.position;e.setXYZ(0,...a.p);
      e.setXYZ(1,...a.p.map((c,i)=>c+a.v[i]*.25));e.needsUpdate=true
    }
    // A deterministic particle trail for each recorded impulse. No free-running particle clock.
    const a=this.traces.geometry.attributes.position;
    let count=0,limit=Math.min(768,this.settings.debris*2);
    for(let j=f.at;j>=Math.max(0,f.at-Math.ceil(f.hz*.48))&&count<limit;j--){
      for(const e of frames[j]?.events||[]){
        if(e.impulse<2&&!this.analyze)continue;
        const age=Math.max(0,frame.time-e.time);
        for(let k=0;k<(this.analyze?3:Math.min(15,e.impulse*.32))&&count<limit;k++){
          const angle=(e.a*7+e.b*13+k)*2.399,s=1+(k%7)*.31;
          const point=t=>[e.p[0]+Math.cos(angle)*t*s,Math.max(.025,e.p[1]+t*(s*.87-5*t)),e.p[2]+Math.sin(angle)*t*s];
          a.setXYZ(count++,...point(Math.max(0,age-.018)));
          a.setXYZ(count++,...point(age+.006))
        }
      }
    }
    this.traces.visible=count>0;if(count){a.needsUpdate=true;this.traces.geometry.setDrawRange(0,count)}
  }
  render(t=0,photo=false){
    const {r,cam:c,w,h,f}=this;
    if(!f||!this.ground)return;
    const split=this.compare,viewW=split?Math.floor(w/2):w;
    c.aspect=viewW/h;c.fov=split?Math.min(86,43*1.53):43;
    c.updateProjectionMatrix();
    const ratio=r.isWebGPURenderer?1:r.getPixelRatio();
    r.setScissorTest(split);
    for(let pass=split?0:1;pass<2;pass++){
      const frames=pass?f.branch.frames:f.reference.frames;
      this.sync(frames[f.at]||frames.at(-1),frames[f.at+1],t,!pass);
      const left=split&&pass?viewW:0;
      r.setViewport(left/ratio,0,viewW/ratio,h/ratio);
      if(split)r.setScissor(left,0,viewW,h);
      r.render(this.scene,c)
    }
    r.setScissorTest(false);r.setViewport(0,0,w,h);
    const tag=$('tag'),mesh=this.meshes[f.level.target];
    tag.hidden=split||this.pick>=0||!mesh||f.mode==='sandbox'||this.clean;
    if(!tag.hidden){
      const pt=mesh.position.clone();pt.y+=f.level.bodies[f.level.target].size[1]*.55+.2;
      pt.project(c);
      tag.hidden=pt.z>1||pt.z< -1||Math.abs(pt.x)>.91||pt.y>.72||pt.y<-.51;
      tag.style.left=(pt.x+1)*50+'%';tag.style.top=(1-pt.y)*50+'%'
    }
    this.dirty=false
  }
  async photo(){
    this.resize(true);this.render(0,true);
    try{
      const a=document.createElement('a');
      const data=await new Promise(resolve=>this.r.domElement.toBlob(resolve,'image/png'));
      if(!data)throw Error('Unable to capture at this resolution.');
      a.href=URL.createObjectURL(data);a.download='Second-Chance-'+Date.now()+'.png';a.click();
      setTimeout(()=>URL.revokeObjectURL(a.href),5000)
    }finally{this.resize()}
  }
}
