// The playable floor stays clear. Architecture and set dressing are behind
// Rapier's perimeter, leaving an open front and a clear overhead camera.
import * as T from 'three';
import {model,release,pavement,panorama,clearUnused,catalog} from './assets.js';

const palettes={
  // surface scan, HDR panorama, surface repeat in metres, sun, bounce, haze
  warehouse:['ground_grey','factory_yard',6,0xffe0ac,0xadcbeb,0x95a8b6],
  living:['concrete_pavement_02','greenwich_park_02',5,0xffddac,0xffead8,0xe6d5c0],
  office:['clean_asphalt','modern_buildings_2',5,0xfff4e2,0xd2e4fb,0xabc4d8],
  yard:['asphalt_01','industrial_sunset_02',8,0xffcf99,0xe8dbd7,0xe2bc9d],
  house:['stone_floor','suburban_garden',5,0xffe1a6,0xf7e7be,0xc9c4ab],
  showroom:['ground_grey','modern_buildings',6,0xffefd4,0xe3cfc1,0xdbddd9],
  mountain:['asphalt_03','drakensberg_solitary_mountain',7,0xffe7b2,0xbddafa,0xb3c9d4],
  forest:['forest_ground_05','monks_forest',6,0xffe7ac,0xb0d0ba,0x95a69a],
  canyon:['red_mud_stones','valley_of_desolation',5,0xffd1a1,0xfde8db,0xe3bca2],
  parking:['clean_asphalt','suburban_parking_area',6,0xffedcd,0xc4dfff,0xd9e0dd],
  workshop:['ground_grey','abandoned_parking',6,0xffdfb5,0xc4d9ef,0xb4cbd5],
  commercial:['asphalt_01','urban_street_02',7,0xffd59f,0xc6dae7,0xb1c5dd],
  apartment:['concrete_pavement_02','modern_evening_street',4,0xffba7a,0xcad9f4,0xd6bfae],
  coast:['coast_sand_02','cape_recife_beach',5,0xffefdb,0xc2e1fa,0xb0d6e7],
  suburban:['asphalt_01','autumn_park',7,0xffedc8,0xe1ebfe,0xe6e6ce],
  factory:['ground_grey','brick_factory_01',6,0xffcb84,0xb4cee5,0xb39d89],
  recreation:['grass_path_2','pine_picnic',6,0xffe0b3,0xcbe3ca,0xa1b697],
  lab:['clean_asphalt','modern_buildings_night',4,0xa1e7ff,0xa3c4ff,0x60718d]
};
const outside=new Set('yard mountain forest canyon parking commercial coast suburban recreation'.split(' '));
const PI=Math.PI, half=PI/2;
const steel=0x34414b, gun=0x222932, white=0xdbcdb7, gold=0xec9a29, safety=0xe3aa39;


export function contactShadow(width,depth,opacity=.58) {
  const g=new T.PlaneGeometry(width*1.65,depth*1.65,10,10);
  const uv=g.attributes.uv,a=[];
  for(let i=0;i<uv.count;i++){
    const u=Math.abs(2*uv.getX(i)-1),v=Math.abs(2*uv.getY(i)-1);
    const r=Math.pow(u**3+v**3,1/3);
    a.push(1,1,1,1-T.MathUtils.smoothstep(r,.22,1));
  }
  g.setAttribute('color',new T.Float32BufferAttribute(a,4));
  const m=new T.MeshBasicMaterial({color:0x0f1016,transparent:true,opacity,depthWrite:false,vertexColors:true});
  const s=new T.Mesh(g,m);
  s.rotation.x=-half; s.position.y=.012; s.renderOrder=-2;
  return s;
}

export async function buildWorld(scene,theme='warehouse',quality=1,overrides={}){
  if(!Object.hasOwn(palettes,theme))theme='warehouse';
  const [baseTerrain,baseSky,tile,warm,fill,haze]=palettes[theme];
  const sky=catalog[overrides.sky]?.group==='Skies'?overrides.sky:baseSky;
  const surface=catalog[overrides.terrain]?.group==='Terrain'?overrides.terrain:baseTerrain;
  const outdoor=outside.has(theme), industrial=['warehouse','factory','workshop'].includes(theme);
  const lab=theme==='lab', office=theme==='office', modern=office||lab||theme==='showroom';
  const residential=!outdoor&&!industrial&&!modern;
  const root=new T.Group(); root.name=theme+' · scenery';
  scene.add(root);
  const assets=[], cleaners=[], work=[], batches=new Map(), owned=new Set(), weather=[];
  let stopped=false, counter=0;
  let seed=theme.length*91+45;
  const rand=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
  const own=o=>{owned.add(o);return o;};
  function mesh(g,m){
    const object=new T.Mesh(own(g),own(m));
    root.add(object);return object;
  }
  function block(x,y,z,w,h,d,color,ry=0,rz=0,layer='wall'){
    if(!batches.has(layer))batches.set(layer,[]);
    batches.get(layer).push([x,y,z,w,h,d,color,ry,rz]);
  }
  function light(x,y,z,w,h,d,c=0xfff5d9){
    block(x,y,z,w,h,d,c,0,0,'light');
  }
  function finish(){
    const unit=own(new T.BoxGeometry());
    for(const [layer,data] of batches){
      const m=own(layer==='light'?new T.MeshBasicMaterial({toneMapped:false}):
        new T.MeshStandardMaterial({roughness:layer==='trim'?.49:.79,metalness:layer==='trim'?.34:.03}));
      const boxes=own(new T.InstancedMesh(unit,m,data.length));
      boxes.castShadow=quality>0&&(layer==='trim'||layer==='wall');
      boxes.receiveShadow=layer!=='light';
      const t=new T.Object3D();
      data.forEach(([x,y,z,w,h,d,c,ry,rz],i)=>{
        t.position.set(x,y,z); t.rotation.set(0,ry,rz,'YXZ');t.scale.set(w,h,d);t.updateMatrix();
        boxes.setMatrixAt(i,t.matrix); boxes.setColorAt(i,new T.Color(c));
      });
      root.add(boxes);
    }
  }
  function contact(x,z,w,d,ry=0,opacity=.56){
    const s=contactShadow(w,d,opacity);
    own(s.geometry);own(s.material);
    s.position.set(x,.01,z);s.rotation.set(-half,ry,0,'YXZ');
    root.add(s);
  }
  // Defer the larger set dressing downloads. Critical gameplay GLBs have
  // priority over noninteractive scenery, including on the first level.
  function place(id,x,z,w,h,d,ry=0,y=0,min=0){
    if(quality<min)return;
    work.push(async()=>{
      const obj=await model(id,[w,h,d],quality,true);
      if(stopped){release(obj);return;}
      obj.position.set(x,y+h*.5,z);obj.rotation.y=ry;
      if(quality<2 || Math.abs(x)>15 || z < -13) obj.traverse(o=>o.castShadow=false);
      assets.push(obj);root.add(obj);
      if(y<.03 && y>-.1 && z>-13 && Math.abs(x)<16 && quality>0)contact(x,z,w,d,ry);
    });
  }
  async function run(){
    while(!stopped && counter<work.length){
      const task=work[counter++];
      try{await task();}catch(e){console.warn('Scenery unavailable',e);}
    }
  }
  scene.background=new T.Color(haze);
  scene.backgroundBlurriness=outdoor?.012:.031;
  scene.backgroundIntensity=outdoor?1.05:1.55;
  scene.environmentIntensity=industrial?.32:outdoor?.61:lab?.44:.48;
  scene.fog=new T.FogExp2(haze,outdoor?.018:industrial?.023:.014);
  const sun=new T.DirectionalLight(warm,lab?1.65:industrial?3.65:outdoor?2.65:2.75);
  sun.position.set(industrial?-7:9,industrial?11:12,industrial?-12:-8);
  sun.castShadow=quality>0;
  const span=outdoor?14:11;
  Object.assign(sun.shadow.camera,{near:.5,far:50,left:-span,right:span,top:span,bottom:-span});
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.mapSize.setScalar([512,1024,1536,2048,3072][quality]||1024);
  sun.shadow.normalBias=.022; sun.shadow.bias=-.00023; sun.shadow.radius=2;
  const hemi=new T.HemisphereLight(fill,industrial?0x826958:0x8e7b70,lab?1.6:industrial?1.26:1.36);
  const bounce=new T.DirectionalLight(fill,industrial?.76:lab?1.35:.53);
  bounce.position.set(4,5,9);root.add(sun,sun.target,hemi,bounce);
  // Real dimensions drive texture scale. A broad, non-repeating AO falloff
  // frames the action without moving shadows in screen space.
  const w=outdoor?122:46, d=outdoor?122:40;
  const geo=new T.PlaneGeometry(w,d,80,80), uv=geo.attributes.uv, colors=[];
  const c=industrial?.52:lab?.38:office?.66:modern?.79:outdoor?.83:.85;
  for(let i=0;i<uv.count;i++){
    const x=(uv.getX(i)-.5)*w,z=(uv.getY(i)-.5)*d;
    uv.setXY(i,x/tile,z/tile);
    const f=1-(outdoor?.21:.43)*T.MathUtils.smoothstep(Math.hypot(x*.72,z),3,10);
    colors.push(f,f,f);
  }
  geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  const floorMat=new T.MeshStandardMaterial({color:industrial?0x847e71:lab?0x416070:0x999389,
    vertexColors:true,roughness:outdoor?.93:industrial?.53:.46,metalness:lab?.52:.045});
  const floor=mesh(geo,floorMat);
  floor.rotation.x=-half;floor.receiveShadow=true;
  async function skyLoad(){
    const a=await panorama(sky);
    if(stopped){a.release();return;}
    // Normalize luminance with a sparse geometric mean, leaving sun disc
    // highlights intact and avoiding overexposure when a sky is swapped.
    const data=a.value.image.data;
    let light=0,samples=0;
    for(let i=1;i<data.length;i+=236) {
      light+=Math.log(.1+Math.max(0,T.DataUtils.fromHalfFloat(data[i])));
      samples++;
    }
    const average=Math.exp(light/samples)-.1;
    const factor=T.MathUtils.clamp(.5/Math.max(average,.01),.045,2.2);
    scene.environmentIntensity*=factor;
    scene.backgroundIntensity*=factor;
    scene.background=scene.environment=a.value;
    cleaners.push(a.release);
  }
  async function floorLoad(){
    const a=await pavement(surface,quality);
    if(stopped){a.release();return;}
    const [albedo,norm,arm]=a.value;
    floorMat.color.setRGB(c,c,c);
    if(industrial)floorMat.color.multiply(new T.Color(0xc6daf0));
    if(lab)floorMat.color.multiply(new T.Color(0x7bccff));
    if(office)floorMat.color.multiplyScalar(2.1);
    if(surface!==baseTerrain)floorMat.color.setRGB(.83,.83,.83);
    floorMat.map=albedo;
    if(norm){
      floorMat.normalMap=norm;floorMat.normalScale.setScalar(outdoor?.75:industrial?.27:.22);
    }
    if(arm){floorMat.aoMap=arm;floorMat.roughnessMap=arm;floorMat.metalnessMap=arm;}
    for(const m of weather){
      m.map=albedo;
      if(norm){m.normalMap=norm;m.normalScale.setScalar(.43);}
      m.needsUpdate=true;
    }
    floorMat.needsUpdate=true;
    cleaners.push(a.release);
  }
  const textures=Promise.allSettled([skyLoad(),floorLoad()]);
  // Inlaid paint, expansion grooves and stencilled bay markings are geometry.
  function line(x,z,length,width=.075,color=white,ang=0){
    block(x,.003,z,length,.005,width,color,ang,0,'paint');
  }
  function bays(a,b,spacing,z,color=white){
    for(let x=a;x<=b;x+=spacing) line(x,z,4.9,.075,color,half);
    line((a+b)/2,z+2.43,b-a,.08,color);
  }
  function number(text,x,y,z,s,color=white){
    const digits=['abcdef','bc','abdeg','abcdg','bcfg','acdfg','acdefg','abc','abcdefg','abcdfg'];
    const parts=[[0,.5],[.28,.25],[.28,-.25],[0,-.5],[-.28,-.25],[-.28,.25],[0,0]];
    [...text].forEach((v,j)=>{
      const offset=(j-.5*(text.length-1))*.8;
      [...digits[Number(v)]].forEach(n=>{
        const i=n.charCodeAt(0)-97,vertical=i%3!==0,[px,py]=parts[i];
        block(x+(px+offset)*s,y+py*s,z,(vertical?.12:.58)*s,(vertical?.47:.115)*s,.016,color,0,0,'paint');
      });
    });
  }
  function shaft(x,y,z,w,dx,dz,alpha) {
    // Faded, additive geometry suggests dust scattering at the clerestories.
    const g=new T.PlaneGeometry(1,1,12,4), pos=g.attributes.position,uv=g.attributes.uv,rgba=[];
    for(let i=0;i<pos.count;i++){
      const u=uv.getX(i)-.5,v=uv.getY(i);
      pos.setXYZ(i,x+dx*v+w*u,y*(1-v),z+dz*v);
      rgba.push(1,.89,.67,(1-Math.abs(u*2)**2)*(.98-v));
    }
    g.setAttribute('color',new T.Float32BufferAttribute(rgba,4));
    const beam=mesh(g,new T.MeshBasicMaterial({transparent:true,opacity:alpha,vertexColors:true,
      depthWrite:false,blending:T.AdditiveBlending,side:T.DoubleSide}));
    beam.material.forceSinglePass=true;
    beam.renderOrder=1;
  }
  function cladding(x,y,z,width,height,angle,color){
    const material=new T.MeshStandardMaterial({color,roughness:.82,metalness:.11,vertexColors:true});
    const face=new T.PlaneGeometry(width,height,18,14),uv=face.attributes.uv,shade=[];
    for(let i=0;i<uv.count;i++){
      const u=uv.getX(i),v=uv.getY(i);
      uv.setXY(i,u*width/5,v*height/5);
      const ao=(.17+.83*T.MathUtils.smoothstep(v,0,.38))*(.83+.14*rand());
      shade.push(ao,ao,ao);
    }
    face.setAttribute('color',new T.Float32BufferAttribute(shade,3));
    const panel=mesh(face,material);
    panel.position.set(x,y,z);panel.rotation.y=angle;panel.receiveShadow=true;
    weather.push(material);
  }
  function mill() {
    const factory=theme==='factory', garage=theme==='workshop';
    const color=factory?0x9a482b:garage?0x3b6a7e:0xd58427;
    const panel=factory?0x665d56:0x6b7e88;
    // Steel frame. The roof ends at the cutaway. Beams cast directional
    // shadows through real gaps onto the set and the active bodies.
    block(0,2.1,-11.6,34,4.2,.28,panel);
    block(0,.61,-11.41,34,1.22,.11,0x36464f);
    block(0,1.31,-11.38,34,.11,.13,color);
    block(0,12.2,-11.6,34,.48,.3,steel);
    cladding(0,2.92,-11.423,30,2.54,0,0x91a5b6);
    cladding(0,.59,-11.348,30,1.19,0,0x566673);
    // Frosted upper glazing. Keep the actual openings in the shadow pass.
    const glass=new T.PlaneGeometry(32,8.13,50,4),tint=[];
    for(let i=0;i<glass.attributes.uv.count;i++) {
      const v=glass.attributes.uv.getY(i);
      const exposure=(.67+v*.68)*(.84+rand()*.32);
      tint.push(.95*exposure,1.1*exposure,1.17*exposure);
    }
    glass.setAttribute('color',new T.Float32BufferAttribute(tint,3));
    const pane=mesh(glass,new T.MeshBasicMaterial({vertexColors:true,toneMapped:false,fog:false}));
    pane.position.set(0,8.19,-11.81);
    if(sky!==baseSky)pane.visible=false;
    block(0,4.18,-11.39,30,.13,.32,steel);
    for(let y of [4.03,5.78]){
      block(0,y,-10.98,29,.055,.05,0x884736,0,0,'trim');
      for(let j=-12;j<13;j+=2)block(j,y,-10.98,.08,.095,.11,gun,0,0,'trim');
    }
    for(let x=-15;x<=15;x+=5){
      block(x,6,-11.24,.22,12,.47,steel,0,0,'trim');
      block(x,6,-11,.39,12,.08,0x415765,0,0,'trim');
      block(x,.62,-10.94,.5,1.24,.18,color);
      for(let y=5.85;y<12.12;y+=2){
        block(x, y,-11.45,5,.082,.13,steel);
      }
      for(let i=1;i<6;i++)block(x+i*.83,8,-11.45,.06,8,.1,steel);
    }
    for(const sign of [-1,1]){
      const side=sign*12.6;
      block(side,5,-2,.35,10,21,0x75848a);
      block(side-sign*.2,.9,-2,.1,1.8,21,0x36454d);
      cladding(side-sign*.183,5.96,-2,21,8.1,-sign*half,0xa0b2bd);
      cladding(side-sign*.265,.89,-2,21,1.79,-sign*half,0x50575c);
      for(let z=-11.5;z<7.8;z+=.76)block(side-sign*.194,5.96,z,.052,8.1,.026,0x52616c);
      for(let y of [1.85,3.96,4.07,6.65])block(side-sign*.3,y,-2,.07,.059,21,y===1.85?color:steel);
      for(let z=-10;z<=5;z+=5){
        block(side-sign*.3,5.5,z,.36,11,.32,steel);
        block(side-sign*.5,1,z,.2,2,.4,color);
        block(side-sign*.51,.12,z,.23,.24,.53,gun);
        for(let j=0;j<4;j++)block(side-sign*.604,.48+j*.39,z,.026,.14,.397,gun);
        light(side-sign*.69,3.02,z,.07,.59,.18,0xffd39a);
        block(side-sign*.55,3.02,z,.26,.73,.26,gun);
      }
    }
    for(let z=-10;z<=-6;z+=4){
      block(0,8.15,z,25,.21,.22,steel);
      block(0,9.6,z,25,.3,.28,steel);
      for(let k=-12;k<12;k+=1.5) block(k,8.88,z,2.09,.12,.15,steel,0,k%3?-.76:.76);
      for(let x=-10;x<=10;x+=5){
        block(x,7.65,z,.025,1,.025,gun);
        block(x,7.13,z,2.54,.15,.35,steel);
        light(x,7.04,z,2.43,.06,.33,0xfff7df);
      }
    }
    for(let i=-1;i<=1;i++){
      const x=i*5,base=garage?.32:0;
      block(x,2,-11.16,4.24,4,.34,gun);
      block(x,1.82+base,-10.94,3.93,3.64,.18,garage?0x47637b:0x838785);
      for(let j=0;j<19;j++)block(x,.14+j*.192+base,-10.83,3.94,.022,.035,0x405261);
      for(const side of [-1,1]){
        block(x+side*2,1.95,-10.81,.13,3.92,.21,gun);
        block(x+side*2,.56,-10.61,.19,1.12,.2,safety);
        for(let n=0;n<3;n++)block(x+side*2,.15+.37*n,-10.498,.19,.115,.031,gun);
      }
      block(x,4.48,-10.91,2.05,1.02,.09,steel);
      number('0'+(i+3),x,4.49,-10.83,.67,0xffd070);
      light(x,3.84,-10.77,1.46,.07,.12);
    }
    for(const x of [-9,-4,1,6]){
      if(quality>0)shaft(x,10.4,-10.94,3.84,6.62,11.3,.103);
      if(quality>1)shaft(x+.43,9.76,-10.84,.72,6.22,10.6,.11);
    }
    for(let i=-6;i<=6;i++)line(2.5*i,0,24,.012,0x303438,half);
    for(let j=-3;j<=3;j++)line(0,3*j,25,.013,0x363f47);
    for(const z of [-3.24,3.24]){
      line(0,z,20,.093,safety);
      line(0,z+.11,20,.025,gun);
      for(let x=-7.3;x<8;x+=2.5)line(x,z-Math.sign(z)*.29,.58,.047,safety,half);
    }
    for(const x of [-6.22,6.22]){
      line(x,0,6.45,.07,safety,half);
      if(!garage){
        line(x+Math.sign(x)*.88,0,6.45,.07,safety,half);
        for(let i=-6;i<=6;i++)line(x+Math.sign(x)*.44,i*.445,1.08,.145,safety,-.68*Math.sign(x));
      }
    }
    if(!garage&&!factory){
      place('forklift',-5.2,-6.94,1.51,2.58,3.6,.99);
      place('warehouse-pallet-rack',2.38,-8.53,4.5,4.08,1.7);
      place('warehouse-pallet-rack',7.28,-8.73,4.4,4.55,1.72,0,0,1);
      place('pallet-jack',-2.82,-6.18,.83,1.15,1.76,-.78,0,1);
      place('red-fire-extinguisher',-10.32,-9.83,.29,.65,.28,0,0,2);
      place('industrial-steel-shelving',-10.91,-5.23,2.72,3.64,1.05,half,0,1);
      place('industrial-steel-shelving',-10.91,-1.42,2.72,3.64,1.05,half,0,1);
      place('wooden-crate',-10.28,-8,.92,.87,.94,.25,0,1);
      place('wooden-pallet',-1.04,-6.39,1.3,.17,1);
      for(let j=0;j<2;j++)for(let k=0;k<=j;k++)place('plain-cardboard-box',-1.38+j*.68,-6.38,.64,.57,.66,.07*j,.17+k*.57);
      for(let i=0;i<4;i++)place('wooden-pallet',4.95,-6.48,1.25,.16,1,.065*i,i*.16,1);
      for(let i=0;i<3;i++)place('blue-steel-barrel',-8.21+i*.74,-7.33,.65,.97,.65,0,0,1);
      place('shipping-container',10.79,-1.98,2.5,2.6,7.17,0,0,2);
    } else if (factory){
      place('overhead-crane-hoist',1,-6.9,8.3,2.37,1.7,0,5.19);
      place('industrial-gas-cylinder',-1.53,-6.84,.4,1.83,.4);
      place('metal-lathe-machine',-4.56,-7.23,4,2.02,1.81);
      place('conveyor-belt',3.73,-6.82,6.4,1.43,1.72);
      place('cnc-milling-machine',8,-8.12,2.2,2.7,1.9,.1,0,1);
      for(let i=0;i<3;i++)place('red-oil-drum',-.83+i*.71,-7.1,.66,1,.66,0,0,1);
    } else {
      place('black-sedan-car',-4.31,-7.33,4.51,1.5,1.86,-.17);
      place('rolling-tool-cart',-.98,-6.81,1.21,1.18,.62,-.24);
      place('engine-hoist-crane',1.35,-7,.93,2.15,1.51,.63);
      place('wooden-workbench',4.51,-7.5,2.77,1,.92);
      place('metal-bench-vise',4.99,-7.4,.38,.27,.36,0,1,1);
      place('industrial-steel-shelving',6.74,-7.91,1.28,2.56,.7,0,0,1);
      for(let i=0;i<4;i++)place('old-tire',-7.9,-6.63,.74,.25,.74,0,.25*i);
    }
  }
  function rooms() {
    const home=theme==='house', apartment=theme==='apartment', showroom=theme==='showroom';
    const trim=modern?(lab?0x32434c:0x3d4651):home?0xefe0ce:0x77523e;
    const plaster=modern?(lab?0x34485c:0xd6dadb):home?0xd4b89b:apartment?0xaf8472:0x365558;
    const height=modern?5.5:4.4;
    const backs=home?[-9,-3,3,9]:apartment?[-9,-6,6,9]:[-9,-5,5,9];
    // Floor-to-ceiling windows, skirting, reveals and overhead coves.
    block(0,.34,-8.81,24,.7,.3,plaster);
    block(0,height+.42,-8.81,24,.88,.3,plaster);
    block(0,.125,-8.6,24,.25,.16,trim);
    block(0,height-.07,-8.56,24,.16,.22,trim);
    for(let x=-11;x<=11;x++){
      const solid=backs.some(p=>Math.abs(p-x)<1.3);
      if(solid)block(x,(height+.6)/2,-8.79,1.006,height-.6,.34,plaster);
      else{
        block(x-.5,height/2,-8.61,.053,height,.095,trim);
        block(x,height-.81,-8.61,1,.052,.095,trim);
        block(x,.79,-8.61,1,.08,.095,trim);
      }
      if(solid&&!home&&!lab)for(let j=0;j<7;j++)block(x-.42+j*.145,height/2+.2,-8.54,.043,height-.44,.084,trim);
    }
    for (const side of [-1,1]){
      block(10.86*side,height*.6,-1,.3,height*1.2,15.7,plaster);
      block(10.64*side,.107,-1,.17,.22,15.7,trim);
      for(let k=-8;k<7;k+=3)block(10.57*side,height*.5,k,.15,height,.12,trim);
    }
    for(let x=-10;x<=10;x+=2){
      if(!modern)break;
      block(x,4.96,-7.4,1.68,.18,1.04,trim);
      light(x,4.85,-7.4,1.59,.064,.95,lab?0x72f9ff:0xfff5e6);
    }
    if(quality&&residential)shaft(2.65,4.4,-8.68,3.12,-3.3,3,.085);
    if(office||lab){
      for(let i=-1;i<=1;i++){
        const x=4.2*i;
        place(lab?'school-science-lab-table':'metal-office-desk',x,-7.49,2.49,.84,.96);
        place('desktop-computer-monitor',x-.45,-7.53,.67,.52,.2,0,.85);
        place(lab?'desktop-3d-printer':'cardboard-file-storage-box',x+.68,-7.43,.41,.45,.38,0,.85,1);
        place('office-desk-chair',x-.36,-6.48,.71,1.2,.73,PI-.33,0,1);
        if(lab){
          block(x,2.72,-8.53,3.87,4.51,.27,steel);
          for(let j=0;j<2;j++)light(x+(j-.5)*3.19,2.79,-8.3,.043,3.91,.062,0x7cecff);
          number('0'+(i+2),x,3.3,-8.37,.89,0x90efff);
        }
      }
      place(lab?'industrial-steel-shelving':'office-cubicle',-7.99,-6.93,2.13,1.97,1.55);
      place('metal-filing-cabinet',6.53,-7.79,.72,1.52,.64);
      if(lab){
        for(let i=-8;i<=8;i++)line(i,0,14,.011,0x72bfc6,half);
        for(let i=-7;i<=7;i++)line(0,i,18,.011,0x72bfc6);
        for(let s of [-1,1])line(0,s*3.4,18,.09,0x8ddce4);
      }
    } else if(home){
      place('double-door-refrigerator',-6,-7.83,1.04,2.15,.89);
      place('kitchen-cabinet',-3.78,-7.92,3.15,2.32,.82);
      place('wooden-kitchen-island',-3.12,-6.48,3.29,1,.98);
      place('stovetop-tea-kettle',-2.23,-6.43,.27,.3,.26,0,1.01,1);
      place('dining-table-set',2.49,-6.96,3,1.1,1.79);
      place('pendant-ceiling-light',2.49,-6.96,.69,1.86,.69,0,2.32);
      place('wooden-bar-cabinet',6.84,-7.84,1.38,2.19,.76,.06);
      place('grandfather-clock',7.91,-7.9,.51,2.22,.51,0,0,1);
    } else{
      const sofa=apartment?'modern-gray-sofa':showroom?'mid-century-modern-sofa':'blue-velvet-sofa';
      place(sofa,.3,-7.47,2.97,.96,1.02);
      place('round-marble-coffee-table',.3,-6.23,1.26,.46,.88,0,0,1);
      place('modern-floor-lamp',-1.61,-7.37,.54,1.96,.52);
      place(apartment?'wooden-bookshelf':'wooden-side-table',2.27,-7.56,.83,apartment?2.1:.73,.67);
      if(showroom){
        place('tufted-leather-sofa',-5.71,-7.43,2.63,.94,.97,.32);
        place('l-shaped-sectional-sofa',5.98,-7.22,3.4,.92,1.97,-.19);
        place('rolling-bar-cart',4,-6.46,1.04,.84,.57,-.31,0,1);
        for(const x of [-5.7,.1,5.6])place('industrial-pendant-lamp',x,-6.99,.6,1.57,.6,0,3.2);
      }else if(apartment){
        place('writing-desk-with-drawers',-4.38,-7.62,1.87,.84,.89);
        place('office-desk-chair',-4.21,-6.54,.71,1.15,.71,2.78);
        place('desk-lamp',-3.89,-7.63,.34,.51,.36,.71,.85,1);
        place('wooden-bar-cabinet',5.72,-7.65,2.39,1.9,.75);
      }else{
        place('stone-fireplace',-4.88,-7.78,3.31,3.52,1.11);
        place('wooden-wine-rack',5.31,-7.84,1.84,2.51,.64);
        place('leather-armchair',-2.97,-6.55,.94,1,.96,.69);
        place('crystal-chandelier',.35,-6.54,1.32,1.73,1.32,0,2.63,1);
      }
    }
    if(!lab)for(const side of [-1,1])place('potted_plant_04',8.69*side,-6.22,1.05,1.56,1.06,side*.56);
    for(const side of [-1,1]){
      cladding(10.69*side,height/2,-1,15.7,height,-side*half,plaster);
      if(residential){
        place('wooden-bookshelf',9.97*side,-4.59,1.87,2.58,.73,-side*half,0,1);
        for(let j=0;j<5;j++)block(10.54*side,.55+j*.16,-2,.14,.023,13,trim);
      }
    }
  }
  function roads(){
    const parking=theme==='parking',yard=theme==='yard',urban=theme==='commercial',suburban=theme==='suburban';
    if(yard){
      for(let i=-2;i<=2;i++){
        place('40-foot-shipping-container',i*9.86,-15.54,9.58,2.71,2.42);
        if(i<0||i===2)place('40-foot-shipping-container',i*9.86,-15.54,9.58,2.71,2.42,PI,2.72,1);
      }
      place('industrial-metal-warehouse',1.7,-28,32,9.64,18.36);
      place('mobile-crane',-6.96,-11.77,8.07,3.06,4.11,-.09);
      place('forklift',3.79,-10.58,1.81,2.96,3.51,-.43);
      place('white-box-truck',9,-11.53,5.36,2.72,2.38,-.19,0,1);
      for(let z of [-3.86,3.86])line(0,z,42,.105,safety);
      for(let x=-12;x<=12;x+=2.4)line(x,-5.2,2,.1,safety,-.88);
      return;
    }
    if(parking){
      for(const z of [-6.55,6.55])bays(-21,21,3,z);
      bays(-15,15,3,0,0xd7cbb6);
      for(let i=-4;i<=4;i++) {
        if(!i||i===-2||i===3)continue;
        place(i>0?'black-sedan-car':'blue-city-car',i*3,-12.73,1.91,1.55,4.37,rand()>.5?0:PI);
      }
      place('ev-charging-station',0,-12.55,.92,2.31,.66);
      place('parking-boom-barrier-gate',12.7,-10.32,5,1.27,.62);
      place('modern-shopping-mall',0,-30,49,11,23);
      for(let i=-1;i<=1;i++) place('double-arm-street-lamp',i*11,-15.83,4.93,8.9,.61,0,0,1);
      return;
    }
    for(const z of [-4.42,4.42])line(0,z,96,.105,white);
    for(let x=-48;x<48;x+=4.35)line(x,-1.46,2.35,.097,suburban?white:safety);
    if(urban||suburban){
      for(const side of [-1,1]){
        block(0,.06,side*10.41,90,.135,2.72,0xbcb9af);
        for(let x=-44;x<=44;x+=1.62){
          block(x,.09,side*9.05,1.59,.19,.19,0xd0d1cf);
          block(x,.124,side*10.42,.023,.016,2.62,0x757677);
        }
      }
      if(urban){
        const row=['glass-office-building','brick-apartment-building','convenience-store-building','pizza-restaurant-building','stucco-apartment-building','glass-office-building'];
        row.forEach((id,i)=>place(id,i*9.31-23,-17.41,9.29,[31,22,6.34,7.52,19,36][i],11));
        place('bus-stop-shelter',2.54,-10.34,3.82,2.66,1.5,0,.13);
        place('street-newsstand-kiosk',-5.65,-10.37,2.72,2.93,1.85,0,.13,1);
        place('wooden-park-bench',-1.58,-10.38,2.15,.86,.61,0,.13);
        for(let i=-1;i<=1;i++)place('modern-led-street-light',i*10.86-.3,-9.61,.36,6.81,2.05,0,.15,1);
        for(let z=-4;z<=4;z+=.83)line(-7.6,z,2.15,.42);
      }else{
        block(0,.055,-18.6,70,.1,14,0x67864d);
        const row=['red-suburban-house','suburban-family-house','blue-suburban-house','house-with-garage'];
        row.forEach((id,i)=>place(id,i*12-18,-20,10.09,6.8,9.93,0,.07));
        for(let x=-18;x<=18;x+=6)place('white-picket-fence-section',x,-12.27,4.86,1.16,.13);
        place('red-fire-hydrant',.46,-9.54,.56,1.04,.48,0,.12);
        for(let x of [-11.36,7.23])place('jacaranda_tree',x,-13.01,8.3,8.21,7.5,rand()*PI,0,1);
        place('curbside-collection-mailbox',5.38,-10.17,.6,1.44,.4,0,.13,1);
      }
    }else{
      for(let x=-20;x<=20;x+=4.04)place('steel-highway-guardrail',x,-9.07,4.06,.94,.26);
      place('mountainside',-13.6,-18.81,20,13.55,16,.36,-1.1);
      place('rock_face_01',-3.49,-14.21,9.51,4.2,6.91,.4,-.91);
      place('pine_tree_01',-5.81,-15.58,9.31,10.03,4.41,.29,0,1);
      for(let i=0;i<7;i++)place('rock_09',-7.6+2*i,-10-rand(),2.3,1.41,1.23,rand()*PI,-.12,1);
    }
  }
  function wild(){
    if(theme==='canyon'){
      for(let i=0;i<5;i++){
        place('namaqualand_cliff_02',i*17-35,-21+rand()*6,18+rand()*5,7+rand()*7,7,rand()*.7,-1.6);
        place('rock_face_02',i*9.9-20,-13.56,8.16,5*rand()+1.3,4.26,rand()*PI,-.35,1);
      }
      for (let side of [-1,1])place('rock_face_02',side*17,-3,6.57,4.23,9.11,-side*.3,-.43);
    }else if(theme==='coast'){
      // A static sea surface for the paused shoreline. Geometry carries
      // the reflected light, shallow-water colour gradient and breaking lip.
      const water=new T.PlaneGeometry(135,78,quality>0?145:72,quality>0?119:51);
      const p=water.attributes.position,uv=water.attributes.uv,colors=[];
      for(let i=0;i<p.count;i++){
        const x=p.getX(i),y=p.getY(i),z=uv.getY(i)*78;
        const crest=.64*Math.sin(x*.41+y*3.1)+.36*Math.sin(y*1.95-x*.87)+rand()*.25;
        const deep=T.MathUtils.smoothstep(z,.15,22);
        const wash=T.MathUtils.smoothstep(1-z/2.1+crest*.41,.45,1);
        const shade=new T.Color(0x468e8b).lerp(new T.Color(0x315e78),deep).lerp(new T.Color(0xd1e2db),wash);
        colors.push(shade.r,shade.g,shade.b);
        p.setZ(i,crest*(.068+deep*.19));
        p.setY(i,y+Math.sin(x*.49)*.13);
      }
      water.setAttribute('color',new T.Float32BufferAttribute(colors,3));water.computeVertexNormals();
      const sea=mesh(water,new T.MeshStandardMaterial({vertexColors:true,roughness:.31,metalness:.28}));
      sea.position.set(0,.19,-48.42);sea.rotation.x=-half;
      place('coast_land_rocks_03',-7.39,-12.36,12.34,2.44,7.76,-.18,-.21);
      place('coast_rocks_05',7.49,-11,7.84,2.83,5.52,.34,-.66);
      place('coast_rocks_05',-16.23,-17.63,16.49,6.83,9.23,.12,-.73,1);
      place('coast_rocks_05',-10.63,-18.26,9.49,4.83,9.23,.94,-.6,1);
      place('ship_pinnace',3.37,-27,6.13,3.21,1.81,.19,-.19,1);
    }else{
      const picnic=theme==='recreation';
      if(picnic){
        place('wooden-picnic-table',4.94,-10.83,2.18,.92,1.77,-.56);
        place('wooden-picnic-table',-6.13,-12.17,2.18,.92,1.77,.25);
        place('portable-charcoal-grill',1.51,-10.35,.79,.97,.65);
        place('wooden-post-and-rail-fence',-2.12,-12.35,4.51,1.15,.19);
      }else{
        place('tree_stump_01',-4.47,-9.72,1.66,.84,1.68,.32);
        place('dead_tree_trunk',2.57,-9.46,4.64,.49,.58,-.23);
        place('stone_fire_pit',-1.18,-10.37,1.42,.49,1.46,.3);
      }
      for(let i=0;i<4;i++){
        const h=8+rand()*4;
        place(picnic?'jacaranda_tree':'pine_tree_01',i*12.1-18.7,-16-rand()*8,h*1.14,h,picnic?h:h*.62,rand(),-.13,i===3?2:0);
      }
      for(let i=0;i<6;i++)place('shrub_02',i*5.2-12.9,-11.5-rand()*2,4.3,1.32,1.8,rand()*.4,0,1);
      for(let side of [-1,1])place('tree_small_02',side*14.7,-7.1,5.12,8.3,6.92,PI*rand(),-.3,2);
    }
    for(let i=0;i<10;i++){
      const s=.38+rand()*1.25;
      place('rock_09',i*2.6-11.9,-9.1-rand()*2,s,s*.5,s*.65,rand()*PI,-.085,i%2);
    }
  }
  if(industrial)mill();
  else if(!outdoor)rooms();
  else if(['forest','recreation','canyon','coast'].includes(theme))wild();
  else roads();
  finish();

  const decor=new Promise(resolve=>setTimeout(resolve,160)).then(()=>
    Promise.all(Array.from({length:quality===0?2:4},run)));
  return {
    sun,ready:Promise.all([textures,decor]),
    dispose(){
      if(stopped)return;
      stopped=true;
      root.removeFromParent();
      if(scene.background?.isTexture===true || scene.background?.isColor===true) {
        scene.background=null; scene.environment=null; scene.fog=null;
      }
      for(const obj of assets)release(obj);
      for(const free of cleaners)free();
      for(const o of owned)o.dispose();
      sun.shadow.dispose(); clearUnused(0);
    }
  };
}

export function contact(size){return contactShadow(size[0],size[2]);}
