// Original procedural audio. Excite different resonances with measured contact impulse.
let ctx,master,noise,bed,rolling,motor,reverse,lowpass,last=0;
let enabled=true;
function loop(type,freq,cutoff){
  const s=type==='noise'?ctx.createBufferSource():ctx.createOscillator(),g=ctx.createGain(),f=ctx.createBiquadFilter();
  if(type==='noise'){s.buffer=noise;s.loop=true}else{s.type=type;s.frequency.value=freq}
  f.type='bandpass';f.frequency.value=cutoff;g.gain.value=0;
  s.connect(f).connect(g).connect(lowpass); s.start();
  return {s,g:g.gain,f:f.frequency}
}
export function sound(on=true){
  enabled=on;
  if(!ctx&&on){
    ctx=new AudioContext();
    master=ctx.createGain();master.connect(ctx.destination);
    lowpass=ctx.createBiquadFilter();lowpass.frequency.value=15000;lowpass.connect(master);
    noise=ctx.createBuffer(1,ctx.sampleRate*2,ctx.sampleRate);
    const a=noise.getChannelData(0);
    for(let i=0;i<a.length;i++)a[i]=Math.random()*2-1;
    bed=loop('noise',0,330);rolling=loop('noise',0,750);motor=loop('sawtooth',53,121);reverse=loop('noise',0,1700)
  }
  if(ctx){
    if(ctx.state==='suspended')ctx.resume().catch(()=>{});
    master.gain.setTargetAtTime(on?.46:0,ctx.currentTime,.04)
  }
}
function note(freq,end,dur,amp,type='sine',pan=0){
  const a=ctx.currentTime,n=type==='noise',o=n?ctx.createBufferSource():ctx.createOscillator(),g=ctx.createGain(),p=ctx.createStereoPanner();
  p.pan.value=Math.max(-1,Math.min(1,pan));
  let param;
  if(n){
    o.buffer=noise;
    const f=ctx.createBiquadFilter();f.type='bandpass';f.Q.value=1.2;param=f.frequency;o.connect(f).connect(g)
  }else{o.type=type;param=o.frequency;o.connect(g)}
  param.setValueAtTime(freq,a);param.exponentialRampToValueAtTime(Math.max(1,end),a+dur);
  g.gain.setValueAtTime(.0001,a);g.gain.linearRampToValueAtTime(amp,a+.005);g.gain.exponentialRampToValueAtTime(.0001,a+dur);
  g.connect(p).connect(lowpass);o.start(a);o.stop(a+dur+.02)
}
export function cue(kind){
  if(!enabled||!ctx)return;
  if(kind==='win'){[330,494,660,830].forEach((f,i)=>note(f*.98,f,1+i*.2,.12))}
  else if(kind==='edit')note(330,520,.16,.09);
  else if(kind==='pause'){note(620,90,.32,.1);note(2500,90,.33,.22,'noise')}
  else note(120,460,.19,.09)
}
export function hit(events,bodies,speed){
  if(!ctx||!enabled||!events.length||ctx.currentTime-last<.032)return;
  const e=events.reduce((a,b)=>a.impulse>b.impulse?a:b);
  last=ctx.currentTime;
  const m=[bodies[e.a]?.mat,bodies[e.b]?.mat],p=e.p[0]/7,intensity=Math.min(.65,.075*Math.sqrt(e.impulse)),k=Math.min(1.25,Math.max(.28,Math.sqrt(speed)));
  const metal=m.includes('metal')||m.includes('vehicle'),glass=m.includes('glass');
  note((metal?128:103)*k,38*k,.24/k,intensity,'sine',p);
  note((metal?4400:1900)*k,230*k,.18/k,intensity*.85,'noise',p);
  if(glass||metal)[1,1.56,2.36,3.05].forEach((x,i)=>note((glass?1330:439)*x*k,(glass?1280:433)*x*k,(glass?.48:.74)/k,intensity*.19/(1+i*.6),'sine',p));
  else note(266*k,143*k,.16/k,intensity*.42,'triangle',p);
  if(e.broken){note(235,91,.49,.12,'sawtooth');note(3900,700,.42,.46,'noise')}
}
export function ambience(dir,speed,motion,engine,outdoor){
  if(!ctx||!enabled)return;
  const t=ctx.currentTime;
  const set=(p,v)=>p.setTargetAtTime(v,t,.1);
  set(lowpass.frequency,dir?Math.min(18000,21000*speed):670);
  set(bed.g,outdoor?.047:.017);set(bed.f,outdoor?600:219);
  set(rolling.g,dir>0?Math.min(.18,motion*.014):0);set(rolling.f,240+motion*140);
  set(motor.g,dir>0&&engine>.05?.087:0);set(motor.s.frequency,37+engine*7);
  set(reverse.g,dir<0?.103:0);set(reverse.f,740+1300*(.5+.5*Math.sin(t*3.7)))
}
