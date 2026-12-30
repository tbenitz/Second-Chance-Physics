// Drafts are isolated from every existing film. Only a validated commit may
// rebuild the starting world. Unchanged experiments can be saved mid-flight.
import {Quaternion,Euler,Vector3} from 'three';
import {catalog,model,release} from './assets.js';
import {Sim,bounds} from './physics.js';
import {levels,themes} from './levels.js';
import {estimate,CAP} from './timeline.js';
import {icon} from './icons.js';

const resume=new WeakMap();
const list=Object.values(catalog);
const groups=[...new Set(list.map(d=>d.group))].sort();
const presets=new Map();
for (const l of levels) for(const b of l.bodies) if(!presets.has(b.asset))presets.set(b.asset,b);
const environments=['Warehouse','Living room','Office','Storage yard','Suburban house','Showroom','Mountain road','Forest','Canyon','Parking lot','Workshop','Shopping district','Apartment','Coast','Suburban street','Factory','Recreation area','Physics lab'];
const deg=180/Math.PI;
const clamp=(x,lo,hi)=>Math.max(lo,Math.min(x,hi));
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const item=(id,label)=>[id,label];
const renderOptions=(values,v)=>values.map(el=>{
  const [key,label]=Array.isArray(el)?el:[el,el];
  return '<option value="'+esc(key)+'"'+(String(key)===String(v)?' selected':'')+'>'+esc(label)+'</option>';
}).join('');
const btn=(id,label,classes='flat',tooltip='')=>'<button type="button" class="'+classes+'" data-act="'+id+'" title="'+esc(tooltip)+'">'+label+'</button>';
const row=(...html)=>'<div class="row">'+html.join('')+'</div>';
const note=msg=>'<p style="font-size:12px;margin:7px 0">'+msg+'</p>';
const panel=(title,content,open=false)=>'<details'+(open?' open':'')+'><summary>'+title+'</summary>'+content+'</details>';
const credit=data=>data?'<small>'+esc(data.author)+' · '+esc(data.license)+' · <a target="_blank" rel="noopener noreferrer" href="'+esc(/^https?:/.test(data.source)?data.source:data.files[0])+'">Source ↗</a></small>':'';
const label=(body,i)=>String(i+1).padStart(2,'0')+'  '+body.name;
const shape=d=>d.vehicle?'vehicle':d.shape||'box';
const qFor=d=>new Quaternion().fromArray(d.q||[0,0,0,1]).normalize();
function baseHeight(d){
  const [x,y,z]=d.size;
  if(d.shape==='ball')return x/2;
  const axis = new Vector3(0,1,0).applyQuaternion(qFor(d).invert());
  const a=Math.abs(axis.x),b=Math.abs(axis.y),c=Math.abs(axis.z);
  return (d.shape==='cylinder'?Math.hypot(a,c)*x+y*b:x*a+y*b+z*c)*.5;
}
function dimensions(d){
  if(d.shape==='ball') d.size[1]=d.size[0];
  if(d.shape==='ball'||d.shape==='cylinder')d.size[2]=d.size[0];
}
function bodyFor(data,natural) {
  const sample=presets.get(data.id);
  if(sample){
    const {asset,size,mass,mat,vehicle,shape,bed,q,friction}=sample;
    const upright=shape==='cylinder' && size[1]<size[0] ? q : undefined;
    return {asset,name:data.name,p:[0,2,0],size:[...size],mass,mat,vehicle,bed,shape,q:upright&&[...upright],friction};
  }
  const key=data.id.toLowerCase(),group=data.group;
  const wheel=/tire|wheel-/.test(key), roll=/barrel|drum|cylinder/.test(key);
  const vehicle=group==='Vehicles' && !wheel && !/engine|propeller|brake|motorcycle|bike|scooter|aircraft|plane|helicopter|boat|ship|jet-/.test(key);
  const stone=/rock|boulder/.test(key);
  const type=roll||wheel?'cylinder':stone?'ball':'box';
  const extent=vehicle?4.2:wheel?.8:group==='Tools'?.55:group==='Buildings'?5:roll?.96:1.25;
  const longest=Math.max(...natural);
  if(!Number.isFinite(longest)||longest<=0)throw Error('No usable mesh in this asset.');
  const size=natural.map(v=>Math.max(.06,Math.round(1000*v/longest*extent)/1000));
  if(vehicle&&size[2]>size[0])size.reverse();
  if(wheel)size.splice(0,3,.8,.31,.8);
  if(stone)size[0]=extent;
  const mat=vehicle?'vehicle':wheel?'rubber':stone?'stone':group==='Furniture'?'furniture':/wood|crate|chair|desk/.test(key)?'wood':'metal';
  const d={asset:data.id,name:data.name,p:[0,2,0],size,mass:vehicle?1300:stone?190:wheel?18:group==='Tools'?3:25,mat,vehicle,shape:type};
  dimensions(d);
  return d;
}

export function editor({root,film,selected,reload,select,notify,save,close}){
  root.hidden=false;
  const last=resume.get(root);
  resume.delete(root);
  let level=structuredClone(film.level),options=structuredClone(film.options);
  let bodies=level.bodies, index=last?.index??(bodies[selected]?selected:0);
  let tab=last?.tab||'Object',changed=false,search='',group='',page=0,busy=false;
  let fields=[], d;
  const $=s=>root.querySelector(s);
  const objs=()=>bodies.map((b,i)=>item(i,label(b,i)));
  const threshold=()=>Math.min(options.limit??64,128);
  const mark=()=>{changed=true;if($('#draftState'))$('#draftState').textContent='Draft · Apply resets all takes'};
  function field(text,control){
    return '<label class="field">'+text+control+'</label>';
  }
  function bind(callback){return ' data-field="'+(fields.push(callback)-1)+'"'}
  function choose(label,items,v,set,refresh=true){
    return field(label,'<select'+bind(value=>{set(value);if(refresh)draw()})+'>'+renderOptions(items,v)+'</select>');
  }
  function check(label,v,set,refresh=false){
    return field(label,'<input type="checkbox"'+(v?' checked':'')+bind(value=>{set(value);if(refresh)draw()})+'>');
  }
  function numberInput(text,value,lo,hi,step,set){
    const callback=bind((raw,el)=>{
      if(raw===''||!Number.isFinite(+raw)){el.value=value;return false}
      let n=clamp(+raw,lo,hi);
      if(step===1)n=Math.round(n);
      el.value=n;set(n);
      if($('#footprint'))$('#footprint').textContent=footprint();
    });
    return '<input aria-label="'+esc(text)+'" type="number" min="'+lo+'" max="'+hi+'" step="'+step+'" value="'+Number(value.toFixed(4))+'"'+callback+'>';
  }
  const num=(name,value,lo,hi,step,set)=>field(name,numberInput(name,value,lo,hi,step,set));
  const text=(key,value,max,set)=>field(key,'<input style="width:68%" type="text" maxlength="'+max+'" value="'+esc(value)+'"'+bind((s,el)=>{set(s.trim()||value);el.value=s.trim()||value})+'>');
  const triple=(name,a,lo,hi,step,set,axes=['X','Y','Z'])=>'<h4>'+name+'</h4><div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px">'+a.map((v,i)=>'<label><small>'+axes[i]+'</small> '+numberInput(name+' '+axes[i],v,lo,hi,step,n=>{a[i]=n;set(a.slice())})+'</label>').join('')+'</div>';
  const footprint=()=>((estimate(bodies.length,options.hz,level.duration)/1048576).toFixed(1)+' MB per full take before compression');
  function objectTab(){
    const angle=new Euler().setFromQuaternion(qFor(d),'YXZ').toArray().slice(0,3).map(v=>v*deg);
    const kind=shape(d),isCar=kind==='vehicle';
    const mats=['wood','metal','rubber','glass','stone','furniture','vehicle','plastic','cardboard'];
    const defaultFriction=[.48,.37,.85,.33,.65,.52,.38,.44,.61];
    const defaultRest=[.16,.12,.46,.15,.11,.12,.05,.20,.04];
    const materialIndex=Math.max(0,mats.indexOf(d.mat));
    const transaction='<select class="wide" id="pickObject" aria-label="Scene object">'+renderOptions(objs(),index)+'</select>';
    const bodySize=(kind==='box'||isCar)?triple('Dimensions · m',[...d.size],.035,15,.05,a=>{d.size=a}):
      num('Diameter · m',d.size[0],.04,8,.05,x=>{d.size[0]=x;dimensions(d)})+
      (kind==='cylinder'?num('Length · m',d.size[1],.04,8,.05,x=>d.size[1]=x):'');
    return transaction+note(credit(catalog[d.asset]))+
      row(btn('inspect',icon('scan',15)+' Inspect','flat','Apply and select in the scene'),btn('copy','Copy'),btn('remove','Remove','flat warn'))+
      panel('Placement',triple('Center · m',[...d.p],-14,15,.1,a=>d.p=a)+
        row(btn('floor','On floor'),btn('space','Find open space'))+
        triple('Rotation · degrees',angle,-360,360,5,a=>d.q=new Quaternion().setFromEuler(new Euler(...a.map(v=>v/deg),'YXZ')).toArray(),['Pitch','Yaw','Roll'])+
        bodySize+row(btn('smaller','Scale 80%'),btn('larger','Scale 125%')),true)+
      panel('Collision & material',choose('Collider',[item('box','Box'),item('ball','Sphere'),item('cylinder','Cylinder'),item('vehicle','Vehicle')],kind,v=>{
        d.vehicle=v==='vehicle';d.shape=d.vehicle?'box':v;dimensions(d);
        if(!d.vehicle){delete d.engine;delete d.brake;delete d.steer;delete d.bed}
      })+
      choose('Material',mats,d.mat,m=>{d.mat=m;delete d.friction;delete d.restitution})+
      num('Mass · kg',d.mass??20,.1,15000,.1,x=>d.mass=x)+
      num('Friction',d.friction??(isCar?.85:defaultFriction[materialIndex]),0,2,.05,x=>d.friction=x)+
      num('Restitution',d.restitution??defaultRest[materialIndex],0,1,.05,x=>d.restitution=x)+
      num('Linear drag · 1/s',d.drag??.03,0,20,.01,x=>d.drag=x)+
      check('Fixed scenery',d.fixed,v=>{d.fixed=v;if(v){delete d.link;delete d.frozen;delete d.releaseAt}},true)+
      check('Collide with arena only',d.ghost,v=>d.ghost=v)+
      check('Lock player edits',d.locked,v=>d.locked=v))+
      (d.fixed?'':panel('Initial motion',triple('Velocity · m/s',[...(d.v||[0,0,0])],-45,45,.5,a=>d.v=a)+
        triple('Spin · rad/s',[...(d.w||[0,0,0])],-60,60,.5,a=>d.w=a)+
        check('Start frozen',d.frozen,v=>{d.frozen=v;if(v)delete d.releaseAt},true)+
        (d.frozen?'':num('Release at · s',d.releaseAt??0,0,level.duration,.1,x=>d.releaseAt=x))+
        btn('stop','Clear movement','flat wide'))+
      (isCar?panel('Vehicle',num('Engine thrust · N',d.engine??0,-35000,35000,100,x=>d.engine=x)+
        num('Brake force · N',d.brake??0,0,60000,100,x=>d.brake=x)+
        num('Steering · degrees',(d.steer||0)*deg,-42,42,1,x=>d.steer=x/deg)+
        check('Pickup bed & front cab',d.bed,x=>d.bed=x)):'')+
      panel('Breakable connection',choose('Weld to',[item(-2,'None'),item(-1,'World'),...objs().filter(([j])=>j!==index)],d.link?.to??-2,x=>{
        if(+x===-2)delete d.link;else d.link={to:+x,strength:d.link?.strength??35};
      })+(d.link?num('Break impulse · N·s',d.link.strength??35,.1,50000,5,x=>d.link.strength=x)+note('The weld holds the starting offset until an impact breaks it.'):'') ))+
      panel('Label',text('Name',d.name,42,x=>d.name=x));
  }
  function worldTab(){
    const maxTime=options.duration??30;
    const sky=catalog[level.sky],ground=catalog[level.terrain];
    return text('Title',level.title,42,x=>level.title=x)+
      choose('Environment',themes.map((k,i)=>item(k,environments[i])),level.theme,v=>level.theme=v)+
      num('Exposure',level.exposure??1.06,.25,3,.05,x=>level.exposure=x)+
      row(btn('Skies','Choose sky'),btn('Terrain','Choose ground'))+
      [[sky,'sky'],[ground,'terrain']].map(([data,id])=>data?note(esc(data.name)+' '+btn('clear-'+id,'Reset')+'<br>'+credit(data)):'').join('')+
      '<hr>'+
      num('Gravity · m/s²',options.gravity??level.gravity??9.81,0,30,.1,x=>level.gravity=options.gravity=x)+
      num('Wind along X · m/s',options.wind??level.wind??0,-40,40,.5,x=>level.wind=options.wind=x)+
      num('Floor friction',level.floorFriction??.55,0,2,.05,x=>level.floorFriction=x)+
      '<hr>'+num('Run length · s',level.duration,1,maxTime,1,x=>level.duration=x)+
      choose('Time limit · s',[...new Set([10,30,60,90,120,180,maxTime])].sort((a,b)=>a-b),maxTime,x=>{
        options.duration=+x;level.duration=Math.min(+x,level.duration);
      })+
      choose('Recording · Hz',[...new Set([15,30,60,options.hz])],options.hz,x=>options.hz=+x)+
      choose('Body limit',[...new Set([32,64,96,128,threshold()])],threshold(),x=>options.limit=+x)+
      num('Solver iterations',options.solver??6,2,16,1,x=>options.solver=x)+
      check('Delta compression',options.compression!==false,v=>options.compression=v)+
      '<small id="footprint">'+footprint()+'</small>'+
      note('Use the speed menu on the timeline for slow motion or fast playback.')+
      btn('fresh','Start fresh with one crate','flat wide');
  }
  function goalTab(){
    const r=level.rule, kind=r.type;
    const target=level.bodies[level.target];
    const [x,z]=bounds(level.theme);
    const zones=['zone','avoid'];
    const types=[item('guard','Protect'),item('upright','Stay upright'),item('height','Keep elevated'),item('zone','Park in circle'),item('avoid','Avoid circle'),item('link','Keep weld')];
    if(!types.some(([k])=>k===kind))types.push(item(kind,'Original target'));
    return note('Sandbox stays unrestricted. Test your objective to play with these limits.')+
      choose('Target',objs(),level.target,v=>level.target=+v)+
      choose('Goal',types,kind,v=>{
        level.rule={type:v};delete level.pose;
        if(zones.includes(v))level.zone??={x:2,z:1.5,r:1};else delete level.zone;
        if(v==='height')level.rule.min=1;
        if(v==='guard')level.rule.distance=.35;
      })+
      (kind==='guard'?num('Max movement · m',r.distance??.32,.05,20,.05,x=>r.distance=x):'')+
      (kind==='height'?num('Min center height · m',r.min??1,.05,14,.05,x=>r.min=x)+
        num('Max drift · m (0 = free)',r.distance??0,0,20,.05,x=>r.distance=x):'')+
      (kind==='upright'?num('Clear lane by |Z| · m',r.clearance??0,0,z,.1,x=>r.clearance=x):'')+
      (kind==='link'&&!target.link?note('Choose a welded target or set a connection under Object.'):'')+
      (zones.includes(kind)?num('Center X · m',level.zone.x,-x,x,.1,v=>level.zone.x=v)+
        num('Center Z · m',level.zone.z,-z,z,.1,v=>level.zone.z=v)+
        num('Radius · m',level.zone.r,.1,6,.1,v=>level.zone.r=v):'')+
      num('Max damage · %',Math.round(100*(r.maxDamage??1)),0,100,1,v=>r.maxDamage=v/100)+
      num('Scene intact · %',level.minCondition??0,0,100,1,v=>{if(!v)delete level.minCondition;else level.minCondition=v})+
      '<hr>'+num('Interventions',level.budget??3,1,12,1,v=>level.budget=v)+
      check('Allow object freeze',!level.noFreeze,v=>level.noFreeze=!v)+
      check('Lock target edits',target.locked,v=>target.locked=v)+
      note('Custom puzzles use your settings. Check that a solution exists before sharing.')+
      btn('test','Test puzzle','primary wide');
  }
  function buildGoal(){
    const target=bodies[level.target], n=target.name, r=level.rule;
    const goals={
      guard:'Keep '+n+' upright and within '+(r.distance??.32)+' m of the start.',
      upright:'Keep '+n+' upright'+(r.clearance?' and at least '+r.clearance+' m from the center lane.':'.'),
      height:'Keep '+n+' upright and at least '+r.min+' m high.'+(r.distance?' Limit drift to '+r.distance+' m.':''),
      zone:'Park '+n+' upright and still inside the circle.',
      avoid:'Keep '+n+' outside the circle throughout the run.',
      link:'Keep the weld on '+n+' intact.'
    };
    level.goal=goals[r.type]||level.goal;
    if((r.maxDamage??1)<1)level.goal+=' Max damage '+Math.round(100*r.maxDamage)+'%.';
    if(level.minCondition)level.goal+=' Preserve '+level.minCondition+'% of the scene.';
    level.hint='Rewind before the first impact. Inspect moving objects and try a different path.';
  }
  function addTab(){
    return '<input class="wide" id="modelSearch" aria-label="Search assets" type="search" placeholder="Search models, terrain or skies" value="'+esc(search)+'">'+
      '<select class="wide" id="assetGroup" aria-label="Asset library" style="margin-top:7px">'+renderOptions([item('','All collections'),...groups],group)+'</select>'+
      '<div id="results"></div>';
  }
  function results(){
    const words=search.trim().toLowerCase().split(/\s+/);
    const filtered=list.filter(m=>(!group||m.group===group) && words.every(w=>(m.id+' '+m.name+' '+m.author).toLowerCase().includes(w)));
    const max=Math.max(0,Math.ceil(filtered.length/12)-1);
    page=clamp(page,0,max);
    $('#results').innerHTML=row('<small>'+filtered.length+' results · '+(page+1)+'/'+(max+1)+'</small><div class="grow"></div>',
      btn('prev',icon('chevron-left',15),'','Previous page'),btn('next',icon('chevron-right',15),'','Next page'))+
      filtered.slice(12*page,12*page+12).map(m=>{
        const use=['Skies','Terrain'].includes(m.group), inert=m.group==='Animations';
        return '<div class="entry" style="padding:9px">'+row(
          '<b style="font-size:13px;flex:1;overflow-wrap:anywhere">'+esc(m.name)+'</b>',
          inert?'':btn('add-'+m.id,use?'Use':'+ Add','flat'))+
          '<small>'+esc(m.group)+' · '+(m.bytes/1048576).toFixed(1)+' MB</small><br>'+credit(m)+'</div>';
      }).join('')+(!filtered.length?note('No match. Clear the search or switch collections.'):'');
    $('[data-act=prev]').disabled=page===0;
    $('[data-act=next]').disabled=page===max;
  }
  function draw(top=false){
    const scroll=top?0:root.scrollTop;
    const expanded=!top && tab==='Object' && root.querySelector('#pickObject') ?
      new Set([...root.querySelectorAll('details[open] summary')].map(s=>s.textContent)):null;
    fields=[];
    d=bodies[index];
    const name=tab==='Object'?objectTab():tab==='World'?worldTab():tab==='Goal'?goalTab():addTab();
    root.innerHTML='<style>#editor [data-act="save"]{min-width:75px}#editor [data-act="apply"]{flex:1;width:auto}#editor input[type=number]{max-width:100%}#editor summary::before{content:"+"}#editor details[open]>summary::before{content:"−"}#editor .entry a{white-space:nowrap}#editor .entry small{overflow-wrap:anywhere}#editor .row{min-width:0}@media(max-width:670px){#editor{width:min(315px,calc(100vw - 24px))}#editor button{padding:0 6px}}</style><div style="position:sticky;top:-16px;z-index:2;margin:-1px -4px 9px;padding:6px 3px 8px;background:#12171afe;border-bottom:1px solid var(--line)">'+
      row('<h3>Sandbox</h3>','<small>'+bodies.length+' / '+threshold()+'</small>',btn('close',icon('x'),'','Close editor'))+
      '<div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:2px">'+['Object','Add','World','Goal'].map(k=>btn(k,k,k===tab?'on':'')).join('')+'</div>'+
      '</div>'+name+'<div style="position:sticky;bottom:-16px;margin:10px -4px -4px;padding:8px 3px 9px;background:#12171afe;border-top:1px solid var(--line)">'+
      row(btn('apply','Apply scene','primary wide'),btn('save',icon('save',15)+' Save','flat'))+
      '<small id="draftState" style="display:block;margin-top:6px">'+(changed?'Draft · Apply resets all takes':'Editing initial conditions')+'</small></div>';
    if(tab==='Add'){
      $('#modelSearch').oninput=e=>{search=e.target.value;page=0;results()};
      $('#assetGroup').onchange=e=>{group=e.target.value;page=0;results()};
      results();
    }
    if(tab==='Object'){
      $('#pickObject').onchange=e=>{index=+e.target.value;draw(true)};
      $('[data-act=remove]').disabled=bodies.length===1;
    }
    if(expanded) for(const section of root.querySelectorAll('details')){
      section.open=expanded.has(section.querySelector('summary').textContent);
    }
    root.scrollTop=scroll;
  }
  // Test against a separate real Rapier world. No trial placement ever changes
  // a live body, a branch or the saved scenario.
  function openSpace(i){
    const body=bodies[i],sim=new Sim(level,options);
    try{
      const h=baseHeight(body)+.003;
      const [X,Z]=bounds(level.theme);
      for(let k=0;k<240;k++){
        const radius=Math.sqrt(k)*.68,angle=2.399963*k;
        const p=[Math.round(radius*Math.cos(angle)*10)/10,h,Math.round(radius*Math.sin(angle)*10)/10];
        if(Math.abs(p[0])>X-.05||Math.abs(p[2])>Z-.05)continue;
        if(sim.canPlace(i,p,body.q)){body.p=p;return}
      }
      throw Error('No open floor space. Move or resize another object first.');
    }finally{sim.dispose()}
  }
  function append(body){
    if(bodies.length>=threshold())throw Error('Increase the body limit in World or remove an object.');
    bodies.push(body);
    try{openSpace(bodies.length-1)}catch(err){bodies.pop();throw err}
    index=bodies.length-1;
    tab='Object';
    mark();draw(true);
    notify('Placed in draft. Apply to see it in 3D.');
  }
  function validate(test){
    if(bodies.length>threshold())throw Error('Raise the body limit or remove extra objects.');
    if(estimate(bodies.length,options.hz,level.duration)>CAP*.88)throw Error('Shorten the recording or lower its frequency.');
    if(test){
      const b=bodies[level.target];
      if(b.fixed)throw Error('Pick a dynamic target in Goal.');
      if(level.rule.type==='link'&&!b.link)throw Error('Set a connection on the target first.');
      if(!bodies.some(b=>!b.fixed&&!b.locked))throw Error('Leave an object available for intervention.');
    }
    const sim=new Sim(level,options);
    try{
      for(let i=0;i<bodies.length;i++){
        const b=bodies[i], visited=new Set([i]);
        let it=b;
        while(it?.link&&it.link.to!==-1){
          const parent=it.link.to;
          if(visited.has(parent)||!bodies[parent])throw Error('Check the weld on '+label(b,i)+'. Circular links are not allowed.');
          visited.add(parent);it=bodies[parent];
        }
        if(!sim.canPlace(i,b.p,b.q)){
          index=i;tab='Object';draw(true);
          throw Error(label(b,i)+' overlaps a solid. Try Find open space.');
        }
      }
    }finally{sim.dispose()}
  }
  async function commit(test=false){
    validate(test);
    if(test)buildGoal();
    else{
      level.goal='Experiment freely. No score or intervention limit.';
      resume.set(root,{tab,index});
    }
    await reload(structuredClone(level),structuredClone(options),test?'custom':'sandbox');
  }

  async function act(key){
    if(['Object','Add','World','Goal'].includes(key)){
      tab=key;draw(true);return;
    }
    if(key==='prev'||key==='next'){page+=key==='prev'?-1:1;results();root.scrollTop=0;return}
    if(key==='Skies'||key==='Terrain'){tab='Add';group=key;page=0;search='';draw(true);return}
    if(key.startsWith('add-')){
      const data=catalog[key.slice(4)];
      if(['Terrain','Skies'].includes(data.group)){
        level[data.group==='Terrain'?'terrain':'sky']=data.id;
        tab='World';mark();draw(true);return;
      }
      if(bodies.length>=threshold())throw Error('Increase the body limit in World or remove an object.');
      let natural=[1,1,1];
      if(!presets.has(data.id)){
        $('#draftState').textContent='Measuring model…';
        const obj=await model(data.id,null,0);
        natural=obj.userData.size;
        release(obj);
        if(root.hidden||root.onclick!==handle)return;
      }
      append(bodyFor(data,natural));return;
    }
    switch(key){
      case 'close':
        if(changed){
          $('#draftState').innerHTML=row(btn('discard','Discard draft','flat warn'),btn('keep','Keep editing','flat'));return;
        }
        return close();
      case 'keep': return draw();
      case 'discard': return close();
      case 'save': if(changed)await commit();return save();
      case 'apply': return commit();
      case 'test': return commit(true);
      case 'inspect': if(changed)await commit();return select(index);
      case 'copy': {
        const clone=structuredClone(d);
        delete clone.link;
        clone.name=(d.name+' copy').slice(0,46);
        append(clone);return;
      }
      case 'remove':
        if(bodies.length===1)throw Error('Keep one object in the scene.');
        bodies.splice(index,1);
        for(const body of bodies){
          if(body.link?.to===index)delete body.link;
          else if(body.link?.to>index)body.link.to--;
        }
        if(level.target===index)level.target=0;
        else if(level.target>index)level.target--;
        index=Math.min(index,bodies.length-1);break;
      case 'floor':d.p[1]=baseHeight(d)+.003;break;
      case 'space':openSpace(index);break;
      case 'larger':
      case 'smaller':{
        const old=baseHeight(d);
        d.size=d.size.map(x=>clamp(x*(key==='larger'?1.25:.8),.035,15));
        d.p[1]+=baseHeight(d)-old;
        break;
      }
      case 'stop':d.v=[0,0,0];d.w=[0,0,0];delete d.engine;break;
      case 'clear-sky':delete level.sky;break;
      case 'clear-terrain':delete level.terrain;break;
      case 'fresh':
        index=level.target=0;
        level.title='New experiment';
        bodies=level.bodies=[bodyFor(catalog['wooden-crate'],[1,1,1])];
        bodies[0].p=[0,baseHeight(bodies[0])+.002,0];
        level.rule={type:'guard',distance:.35};
        delete level.zone; delete level.pose;delete level.minCondition;
        tab='Object';break;
      default:return;
    }
    mark();draw(key==='fresh');
  }
  async function handle(event){
    const b=event.target.closest('button[data-act]');
    if(!b||busy||b.disabled)return;
    busy=true;
    try{await act(b.dataset.act)}
    catch(err){
      notify(err.message||'The editor could not apply this change.');
      if($('#draftState'))$('#draftState').textContent=changed?'Draft · Apply resets all takes':'Editing initial conditions';
    }finally{busy=false}
  }
  root.onclick=handle;
  root.onchange=e=>{
    const el=e.target, id=el.dataset.field;
    if(id===undefined)return;
    if(fields[id](el.type==='checkbox'?el.checked:el.value,el)!==false)mark();
  };
  level.rule??={type:'guard',distance:.35};
  if(!bodies[level.target])level.target=0;
  draw(true);
}
