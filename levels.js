// SI dimensions are gameplay collision envelopes. The visual meshes use these same extents.
// Level order is also the gallery order and the default route through the campaign.
import {read} from './physics.js';

export const themes = ['warehouse','living','office','yard','house','showroom','mountain','forest','canyon','parking','workshop','commercial','apartment','coast','suburban','factory','recreation','lab'];
export const levels = [];
const SIDE=[Math.SQRT1_2,0,0,Math.SQRT1_2];
const HORIZONTAL=[0,0,Math.SQRT1_2,Math.SQRT1_2];
const yaw=a=>[0,Math.sin(a/2),0,Math.cos(a/2)];
const box=(asset,name,x,z,size,mass,mat='wood',base=0,opt={})=>
  ({asset,name,p:[x,base+size[1]/2+.002,z],size,mass,mat,...opt});
const crate=(x,z,n=0,w=.8,opt={})=>box('wooden-crate','Pine crate',x,z,[w,w,w],13*(w/.8)**3,'wood',n*(w+.002),opt);
const stack=(x,z,n,w=.8,opt={})=>Array.from({length:n},(_,i)=>crate(x,z,i,w,opt));
const drum=(x,z,base=0,opt={})=>box('blue-steel-barrel','Steel drum',x,z,[.63,.94,.63],23,'metal',base,{shape:'cylinder',...opt});
const run=(x,z,speed,opt={})=>box('red-oil-drum','Rolling drum',x,z,[.82,1.08,.82],100,'metal',0,
  {p:[x,.412,z],shape:'cylinder',q:SIDE,v:[speed,0,0],w:[0,0,-speed/.41],...opt});
const tire=(x,z,speed,opt={})=>run(x,z,speed,{asset:'old-tire',name:'Loose tire',size:[.82,.32,.82],mat:'rubber',mass:23,...opt});
const rock=(x,z,speed,r=.58,base=0,opt={})=>box(speed && r>.6 ? 'boulder_01' : 'rock_09','Loose rock',x,z,[2*r,2*r,2*r],Math.round(950*r**3),'stone',base,
  {shape:'ball',v:[speed,0,0],w:[0,0,-speed/r],...opt});
const pallet=(x,z,base=0,opt={})=>box('wooden-pallet','Loading pallet',x,z,[1.23,.14,1.04],18,'wood',base,opt);
const chair=(x,z,speed=0,opt={})=>box('office-desk-chair','Swivel chair',x,z,[.66,1.04,.66],17,'furniture',0,
  {v:[speed,0,0],friction:.149,...opt});
const cart=(x,z,speed=0,opt={})=>box('rolling-tool-cart','Tool trolley',x,z,[.81,.93,.56],30,'metal',0,
  {v:[speed,0,0],friction:.025,...opt});
const van=(x,z,speed,opt={})=>box('compact-cargo-van','Delivery van',x,z,[4.1,1.95,1.82],1740,'vehicle',0,
  {p:[x,(opt.size?.[1]??1.95)/2+.002,z],v:[speed,0,0],vehicle:true,...opt});
const cabinet=(x,z,opt={})=>box('metal-filing-cabinet','File cabinet',x,z,[.58,1.38,.69],38,'metal',0,opt);
const shelf=(x,z,opt={})=>box('wooden-bookshelf','Oak bookcase',x,z,[.88,2.05,.35],42,'furniture',0,{q:yaw(Math.PI/2),...opt});
const sofa=(x,z,speed=0,opt={})=>box('modern-gray-sofa','Linen sofa',x,z,[2.04,.87,.88],77,'furniture',0,
  {v:[speed,0,0],friction:.2,...opt});
const generator=(x,z,base=0,opt={})=>box('yellow-portable-generator','Generator',x,z,[.81,.72,.59],41,'metal',base,opt);
const clock=(x,z)=>box('vintage-grandfather-clock','Grandfather clock',x,z,[.59,2.03,.41],36,'wood',0,{locked:true});
const printer=(x,z,base=0)=>box('desktop-3d-printer','Precision printer',x,z,[.56,.68,.54],10,'glass',base,{locked:true});
const stand=(x,z)=>box('wooden-side-table','Side table',x,z,[.65,.8,.61],13,'furniture');
const barrier=(x,z,opt={})=>box('concrete-jersey-barrier','Concrete barrier',x,z,[.61,.94,2.2],1250,'stone',0,opt);
const cone=(x,z)=>box('orange-traffic-cone','Traffic cone',x,z,[.32,.55,.32],2,'rubber');
const guard=(distance=.32,extra={})=>({type:'guard',distance,...extra});
const zone=(x,z,r=1)=>({zone:{x,z,r},rule:{type:'zone'}});
const add=(title,goal,hint,bodies,target,opts={})=>{
  const i=levels.length;
  levels.push({theme:themes[i],title,goal,hint,bodies,target,seed:101+i,duration:7,budget:3,rule:guard(),...opts});
};

add('Special delivery','Keep the printer upright and within 35 cm of its starting point.',
  'Rewind before the red drum reaches the stack. Try freezing it or sliding it into another lane.',[
    run(-4.99,0,6.3,{mass:399}), ...stack(-.72,0,3), ...stack(.15,-.66,3), ...stack(.15,.66,2),
    ...stack(1.03,0,2), ...stack(1.03,-.9,2), drum(1.94,.03),
    pallet(2.94,0), crate(2.94,0,0,.82,{p:[2.94,.555,0]}), printer(2.94,0,.974),
    drum(-1.72,-1.41), drum(-1.03,-1.64), drum(-2.27,-1.89), crate(2.07,-1.78),
    crate(3.8,-1.43), ...stack(3.83,-2.29,2), drum(2.88,-2.13),
    crate(-2.04,1.55,0,.57,{q:yaw(.34)})
  ],16,{rule:guard(.35),duration:6});

add('Borrowed time','Keep the grandfather clock upright on its mark.',
  'The nearest bookcase is tall enough to reach the clock. Open a gap or steady its base.',[
    sofa(-3.4,0,5.3),shelf(-1.35,0,{w:[0,0,-1.75]}),shelf(-.07,0),shelf(1.2,0),clock(2.83,.09),
    stand(.8,-1.45),box('desk-globe','Globe',.8,-1.45,[.38,.53,.37],2,'glass',.805),
    box('leather-armchair','Reading chair',-2.5,-1.9,[.97,1.04,.9],34,'furniture',0,{q:yaw(.6)})
  ],4,{rule:guard(.25),duration:6});

add('Out of office','Park the rolling chair inside the marked bay, upright and at rest.',
  'A clear lane beside the file cabinets gives the casters enough space to slow down.',[
    chair(-3.7,0,4.25),cabinet(-.12,.05),cabinet(.72,0),cabinet(1.62,-.02),
    box('metal-office-desk','Steel desk',2.89,-.21,[1.47,.75,.74],49,'metal'),
    box('desktop-computer-monitor','Monitor',2.88,-.28,[.62,.47,.22],4,'glass',.755),
    box('cardboard-file-storage-box','Archives',.72,0,[.47,.32,.44],6,'wood',1.385),
    chair(-1.85,-1.94,0,{q:yaw(.47)}) 
  ],0,{...zone(2.05,1.67,1.15),duration:6,budget:2});

add('Last collection','Keep the top crate on the stack at least 2.2 m above the yard.',
  'The van rolls straight through the stacks. Change its lane or slow it down before impact.',[
    van(-5.4,0,5),...stack(.7,-.97,3,.89),...stack(.7,.04,3,.93),...stack(.7,1.08,2,.89),
    drum(1.64,.44),drum(1.72,-.51),pallet(2.92,.83),generator(2.91,.83,.145),cone(-1.45,-1.84),cone(-1.45,1.87),
    barrier(4.31,.4)
  ],6,{noFreeze:true,rule:{type:'height',min:2.2,distance:.55},budget:2});

add('The good china','Protect the glass-front cabinet from the sliding furniture.',
  'A heavy table can block the sofa. Watch which side of the load reaches the cabinet first.',[
    sofa(-4.15,.21,6.3,{locked:true}),box('oak-dining-table','Dining table',-1.38,0,[1.65,.79,.91],46,'furniture',0,{friction:.18}),
    ...[.1,.94].map(x=>box('wooden-dining-chair','Dining chair',x,0,[.49,.99,.5],7,'furniture')),
    box('vintage-glass-front-cabinet','Glass cabinet',2.02,0,[1.16,1.91,.48],46,'glass',0,{q:yaw(-Math.PI/2),locked:true}),
    box('stovetop-tea-kettle','Kettle',-1.38,.1,[.27,.29,.22],1,'metal',.795),
    stand(.35,-1.48),stand(1.21,-1.48),box('wooden-bench','Hall bench',2.88,1.96,[1.59,.53,.55],24,'wood')
  ],4,{rule:guard(.24,{maxDamage:.08}),budget:2});

add('Floor sample','Keep the last bookcase upright as the display tips over.',
  'One empty space may still be too narrow. Try moving a central bookcase out of line.',[
    shelf(-3.3,-.4,{w:[0,0,-2.1],locked:true}),
    ...[-2.19,-1.08,.03,1.14,2.25].map((x,i)=>shelf(x,-.4+.07*i)),
    shelf(3.36,.02,{locked:true}), sofa(.23,-2.06), stand(2.24,-1.91),
    box('bedside-table-lamp','Lamp',2.24,-1.91,[.38,.58,.38],3,'glass',.805)
  ],6,{rule:guard(.28),duration:8,budget:2});

add('Rockfall','Keep the boulder out of the marked lane.',
  'A sideways impulse changes the rolling path. A heavy barrier can act as a deflector too.',[
    rock(-4.74,0,6.45,.78,.53,{asset:'boulder_01',releaseAt:.72}),barrier(-1.11,-2.68,{q:yaw(.33)}),
    rock(-3.12,-1.8,0,.32),rock(-3.4,1.5,0,.38),rock(-4.62,-1.46,0,.49),cone(.02,1.61),cone(.02,-1.61),
    van(4.62,.07,0,{brake:5500,locked:true}), cone(1.44,-1.61), cone(1.44,1.61)
  ],0,{noFreeze:true,zone:{x:1.04,z:0,r:1.45},rule:{type:'avoid'},budget:2});

add('Deadfall','Save the campsite generator from the falling trunk.',
  'A damaged tree will fall near the equipment. Shift its path or support the trunk.',[
    box('dead_quiver_trunk','Dead trunk',.22,0,[.78,3.65,.69],298,'wood',0,{q:HORIZONTAL,p:[.22,3.572,0],w:[.4,0,-.28],releaseAt:.96}),
    box('wooden-picnic-table','Picnic table',-1.69,0,[1.62,.85,1.48],74,'wood'),
    generator(1.52,0,0,{locked:true,threshold:1.3}),crate(-3.25,.24),box('folding-lawn-chair','Camp chair',.81,-1.36,[.67,.94,.66],7,'furniture'),
    box('red-metal-jerrycan','Fuel can',2.3,-.14,[.39,.49,.19],11,'metal'),
    box('wooden_axe_02','Axe',-1.66,0,[.054,.72,.21],2,'metal',0,{q:HORIZONTAL,p:[-1.66,.889,0]}),
    rock(-2.36,1.64,0,.49),rock(3.15,-1.92,0,.67)
  ],2,{rule:guard(.38,{maxDamage:.12}),budget:2,duration:6});

add('Short span','Keep both ends of the span 1.6 m high and near their supports.',
  'The rock can shear a support. Try holding a crate in place or moving the barrier into its path.',[
    rock(-5.02,.06,5.8,.63,0,{locked:true}), ...stack(-1.64,0,2,.86), ...stack(1.64,0,2,.86),
    box('steel-i-beam','Bridge beam',0,0,[4.3,.42,.69],126,'metal',1.73,{locked:true,link:{to:2,strength:40}}),
    drum(-.9,0,2.16),drum(-.18,0,2.16),drum(.64,0,2.16),drum(1.36,0,2.16),
    rock(-2.46,-1.36,0,.43),rock(3.22,1,0,.62),rock(3.63,-.58,0,.46),barrier(-3.26,-2.75)
  ],5,{rule:{type:'bridge',min:1.6},budget:2,duration:8});

add('Parking brake','Keep the black sedan within half a metre of its parking spot.',
  'The blue hatchback passes momentum to the next row. Slow the delivery van or break the chain.',[
    van(-6.75,-.33,4.75),van(-1.61,-.02,0,{asset:'blue-city-car',name:'Blue hatchback',size:[3.41,1.51,1.63],mass:980}),
    van(3.01,.32,0,{asset:'black-sedan-car',name:'Black sedan',size:[4.42,1.45,1.82],mass:1430,locked:true}),
    cone(-.12,1.68),cone(-3.98,1.68),cone(4.31,1.68),barrier(6.13,.31),cone(1.26,-1.42)
  ],2,{noFreeze:true,rule:guard(.5),budget:2});

add('Wheel alignment','Send the tool trolley into its marked bay and leave it upright.',
  'Line the tire up with the side of the trolley. It needs a push through the center to roll straight.',[
    tire(-4.54,0,6.2,{mass:36}),cart(-.7,1.32,0,{locked:true}),cabinet(1.32,0), cabinet(2.06,0),
    box('metal-tool-chest','Tool chest',3.44,-.05,[1.07,1.26,.58],64,'metal'),
    box('red-metal-toolbox','Socket set',3.47,-.04,[.45,.25,.24],8,'metal',1.265),
    pallet(-2.26,-1.33),generator(-2.29,-1.31,.15),barrier(4.41,1.51,{q:yaw(.05)})
  ],1,{...zone(3.2,1.32,1.32),budget:2});

add('Curb service','Move the market cart clear of the bus, upright and undamaged.',
  'Move the market cart to the curb, at least 1.8 m from the lane center.',[
    van(-5.01,0,4.6,{asset:'vintage-school-bus',name:'Empty bus',size:[7.15,2.95,2.42],mass:5340,locked:true}),
    box('street-food-cart','Market cart',1.03,.51,[1.66,2.12,.89],106,'metal',0,{threshold:2.3}),
    box('metal-street-trash-can','Trash can',2.81,-1.85,[.55,.91,.55],24,'metal',0,{shape:'cylinder'}),
    box('a-frame-chalkboard','Shop sign',4.97,1.86,[.71,1.11,.65],9,'wood'),
    box('wooden-park-bench','Park bench',3.4,2.32,[2.08,.95,.67],57,'wood'), cone(-.7,1.67),
    box('shopping-cart','Shopping cart',.74,-1.84,[.61,.98,1.09],19,'metal',0,{friction:.055})
  ],1,{rule:{type:'upright',maxDamage:.05,clearance:1.77},budget:2});

add('Moving day','Keep the television on its stand and facing the room.',
  'The filing cabinet slides into the wardrobe. Try bracing the wardrobe or moving the TV stand.',[
    cabinet(-3.61,0,{v:[6,0,0],friction:.05}),
    box('bedroom-wardrobe','Wardrobe',-.95,0,[1.26,2.37,.55],72,'furniture',0,{q:yaw(Math.PI/2)}),
    box('tv-stand-cabinet','TV stand',1.47,0,[1.95,.62,.71],29,'furniture'),
    box('flat-screen-tv','Television',1.44,.01,[1.47,.91,.24],17,'glass',.63,{locked:true}),
    ...stack(3.11,.43,2,.63),crate(3.34,-.45,0,.67),sofa(-1.37,-1.73),
    box('cardboard-file-storage-box','Packed books',-.94,0,[.43,.36,.48],10,'wood',2.38)
  ],3,{rule:guard(.23,{maxDamage:.1}),budget:2});

add('High water','Keep the light on the pier at least 1 m above the shore.',
  'The light sits on a loose deck. Both the deck and its supports are fair game.',[
    rock(-4.31,-.1,4.94,.61,.63,{releaseAt:.58}),drum(-.42,-.07),drum(.44,-.07),
    pallet(0,-.07,.947,{size:[1.79,.15,1.16],link:{to:1,strength:27}}),
    box('vintage_oil_lamp','Pier light',.17,-.07,[.25,.46,.25],2,'glass',1.107,{locked:true}),
    rock(-3.25,1.43,0,.57),rock(-2.51,1.89,0,.26),rock(2.24,-.92,0,.83), rock(3.24,.12,0,.41),
    box('lifebuoy','Life ring',1.94,1.1,[.73,.73,.15],3,'rubber',0,{q:SIDE,p:[1.94,.077,1.1]})
  ],4,{noFreeze:true,rule:{type:'height',min:1,distance:.55},budget:2});

add('The last mile','Keep the cargo secured on the truck through the stop.',
  'Check the barrier ahead. A sharp stop can break the crate tie-down. Try slowing the truck first.',[
    van(-5.34,0,6.2,{asset:'japanese-kei-truck',name:'Kei truck',size:[3.38,1.81,1.47],mass:846,bed:true}),
    crate(-6.18,0,0,.88,{p:[-6.18,1.428,0],link:{to:0,strength:37},locked:true}),
    barrier(1.64,0,{fixed:true}),cone(.88,-1.57),cone(.88,1.57),
    box('wheeled-trash-bin','Trash bin',3.01,-.75,[.62,1.12,.74],18,'furniture'),
    box('wheeled-trash-bin','Trash bin',3.01,.23,[.62,1.12,.74],18,'furniture'),
    box('wooden-park-bench','Bench',3.18,2.39,[2.02,.93,.67],71,'wood')
  ],1,{noFreeze:true,rule:{type:'link'},budget:2,duration:8});

add('Overhead load','Prevent the overhead coupling from snapping.',
  'The suspended beam is pinned at its center. The falling steel drum can break the connection.',[
    run(-.94,0,0,{p:[-.94,4.93,0],mass:139,releaseAt:1.2}),box('steel-i-beam','Suspended beam',0,0,[4.27,.39,.62],157,'metal',2.68,
      {link:{to:-1,strength:114},locked:true}),
    ...stack(-1.73,0,3,.75), ...stack(.31,0,2,.75), ...stack(1.46,0,3,.75),
    cart(-3.19,.57),drum(2.75,.82),drum(3.07,.09), drum(2.71,-.65),generator(-.84,0)
  ],1,{noFreeze:true,rule:{type:'link'},duration:6,budget:2});

add('Crosswind','Keep the lantern upright and within 27 cm of its position.',
  'The wind pushes the wide fabric seats hardest. Watch the heavy box sliding between them.',[
    box('folding-lawn-chair','Canvas chair',-3.04,-1.37,[.78,1.01,.83],6,'furniture'),
    box('wooden-deck-storage-box','Sliding deck box',-3.28,.01,[1.05,.83,.81],41,'furniture',0,{v:[6.62,0,0],friction:.083}),
    box('folding-lawn-chair','Canvas chair',-2.4,1.39,[.78,1.01,.83],6,'furniture',0,{q:yaw(.34)}),
    box('wooden-picnic-table','Picnic table',.11,0,[1.7,.84,1.57],77,'wood',0,{locked:true}),
    box('vintage_oil_lamp','Lantern',-.56,0,[.28,.49,.28],4,'glass',.85,{locked:true}),
    box('wicker-patio-sofa','Outdoor sofa',2.88,-.52,[1.85,.94,.81],42,'furniture'),
    drum(-.67,2.24),box('wooden-bench','Bench',1.32,-2.23,[1.96,.83,.74],51,'wood')
  ],4,{rule:guard(.27),wind:8.5,budget:2});

add('Convergence','Keep the instrument stable through both impacts.',
  'Two drums arrive from opposite sides. Follow the second one even after the first path is safe.',[
    run(-4.64,-.24,6.83), run(4.91,.24,-4.61,{asset:'blue-steel-barrel',name:'Return drum',releaseAt:1.08}),
    ...stack(-1.86,0,2,.74),...stack(1.86,0,2,.74),cabinet(0,0,{locked:true}),
    printer(0,0,1.388), ...stack(-.78,-1.32,2,.57), ...stack(.79,-1.32,2,.57),
    drum(-1.29,1.49),drum(1.29,1.49),pallet(2.78,-1.73), generator(2.77,-1.73,.145)
  ],7,{rule:guard(.25),budget:2,duration:8});

// A relay is won through impacts. Its recipient is locked so it cannot be placed directly.
function relay(level,i) {
  const dir = i%2 ? -1 : 1;
  const furniture = ['living','office','house','apartment','showroom'].includes(level.theme);
  const rocky = ['mountain','canyon','forest','coast','recreation'].includes(level.theme);
  const incoming = furniture ? chair(-4.8,0,6.3,{mass:34,friction:.08}) :
    rocky ? rock(-4.8,0,5.4,.43) : tire(-4.8,0,6.72,{mass:30});
  const recipient = furniture ? chair(-.68,1.48*dir,0,{locked:true,friction:.055}) :
    cart(-.68,1.48*dir,0,{locked:true,friction:.035});
  const stop = furniture ? sofa(4.35,1.48*dir,0,{size:[1.83,.87,.94],q:yaw(Math.PI/2),fixed:true}) :
    barrier(4.26,1.48*dir,{fixed:true});
  return {...level, title:'Relay / '+level.title, target:2, budget:2, duration:7, wind:0,
    goal:'Use the moving object to knock the '+recipient.name.toLowerCase()+' into the circle.',
    hint:'The second lane has a backstop. Line up the first object to send the crate into the '+recipient.name.toLowerCase()+'.',
    bodies:[incoming,crate(-2.03,1.48*dir,0,.72,{locked:true,friction:.08}),recipient,stop,
      ...stack(.25,0,3,.65),...stack(1.05,-.06,2,.65),...stack(1.81,.06,2,.65),
      crate(2.88,0),crate(-1.5,-1.4*dir),crate(-.23,-1.61*dir),crate(1.02,-1.57*dir)],
    ...zone(3.12,1.48*dir,1.36)};
}

// Separate mode layouts avoid forcing one-motion or precision objectives onto incompatible puzzles.
function reconstruction(level,i) {
  const right=i%2?1:-1, angle=(i%3+1)*Math.PI/4*right;
  const target = ['office','living','house','apartment','showroom'].includes(level.theme) ?
    chair(-1.49,.82*right,3.22) : cart(-1.49,.82*right,3.22);
  return {...level,noFreeze:false,title:'Match / '+level.title, target:0, budget:3, duration:6, wind:0,
    goal:'Match the ghost within 20 cm and 12°, then hold the pose.',
    hint:'Freeze the rolling object. Match its position and orientation to the ghost before you play.',
    bodies:[target,...stack(1.09,.81*right,2,.74),...stack(2.07,.83*right,3,.74),
      crate(3.02,.19*right), crate(3.05,1.27*right), crate(-2.14,-2.24*right)],
    pose:{p:[.42,target.p[1],-1.32*right],q:yaw(angle)},zone:{x:.42,z:-1.32*right,r:.2},
    rule:{type:'match'}};
}

export function forMode(index,mode='campaign') {
  const level=structuredClone(levels[index]);
  if(mode==='chain') return relay(level,index);
  if(mode==='perfect') return reconstruction(level,index);
  if(mode==='one') {
    level.budget=1;
    if(index===17) {
      level.bodies[1].v=[0,0,0]; level.bodies[1].w=[0,0,0];
      level.goal='Keep the instrument stable through the impact.';
      level.hint='Watch the incoming red drum. Use a single change before the first impact.';
    }
  }
  if(mode==='damage') {
    if(index===4) level.bodies[0].locked=false;
    level.goal+=' Preserve at least 92% condition.';
    level.minCondition=92;
  }
  if(mode==='sandbox') {
    delete level.noFreeze;
    level.bodies.forEach(d=>{delete d.locked});
    level.goal='Experiment freely. No score or intervention limit.';
  }
  return level;
}

const separation=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
const degrees=c=>Math.round(Math.acos(Math.max(-1,Math.min(1,c)))*180/Math.PI);
const orientationDiff=(a,b)=>2*degrees(Math.abs(a.reduce((s,x,i)=>s+x*b[i],0)));
const meters=x=>x.toFixed(2)+' m';
export function evaluate(level,frame,mode='campaign'){
  const {bodies,target,zone,pose}=level, rule=level.rule??guard();
  let count=0, damage=0;
  for(let i=0;i<bodies.length;++i) if(!bodies[i].fixed){
    damage+=read(frame,i).damage;
    ++count;
  }
  const condition=100-100*damage/Math.max(1,count);
  if(mode==='sandbox'||!bodies[target]) return {win:false,progress:count+' active props',damage,condition};
  const def=bodies[target], state=read(frame,target);
  const {p,q,v,w,linked}=state;
  const tilt=degrees(1-2*(q[0]**2+q[2]**2)), upright=tilt<=18;
  const steady=Math.hypot(...v)<.35 && Math.hypot(...w)<.85;
  const displaced=separation(p,def.p), travel=Math.max(displaced,state.maxTravel||0);
  const radial=zone?Math.hypot(zone.x-p[0],zone.z-p[2]):0;
  let win,progress;
  switch(rule.type){
    case 'zone':
      win=radial<=zone.r&&upright&&steady&&p[1]<=def.size[1]*.55+.06;
      progress=win?'Parked':radial>zone.r?meters(radial)+' from center':!upright?'Tipped':'Settling';
      break;
    case 'avoid': {
      win=!state.entered&&radial>zone.r;
      progress=win?meters(radial-zone.r)+' clear':'Lane breached';
      break;
    }
    case 'link':
      win=linked; progress=linked?'Coupled':'Link broken';
      break;
    case 'match':{
      const angle=orientationDiff(q,pose.q),dist=separation(p,pose.p);
      win=dist<=.2&&angle<=12&&steady;
      progress=meters(dist)+' · '+angle+'° off';
      break;
    }
    case 'bridge': {
      const low=p[1]-def.size[0]*Math.abs(q[0]*q[1]+q[2]*q[3]);
      win=low>=rule.min&&displaced<.65&&upright;
      progress=meters(low)+' at low end';
      break;
    }
    case 'height':
      win=p[1]>=rule.min&&upright&&(!rule.distance||Math.hypot(p[0]-def.p[0],p[2]-def.p[2])<=rule.distance);
      progress=!upright?'Tipped':meters(p[1])+' high';
      break;
    case 'upright':
      win=upright&&(!rule.clearance||Math.abs(p[2])>=rule.clearance);
      progress=!upright?'Tipped':win?'Upright':'Inside lane';
      break;
    default:
      win=travel<=(rule.distance??.32)&&upright;
      progress=!upright?'Tipped':meters(travel)+' shift';
  }
  if(rule.maxDamage!=null&&state.damage>rule.maxDamage){win=false;progress='Target damaged'}
  if(level.minCondition!=null){
    win=win&&condition>=level.minCondition;
    progress+=' · '+Math.floor(condition)+'% intact';
  }
  return {win:!!win,progress,condition,damage};
}
