// WebGL 2 high / ultra finish. One linear HDR capture, one full-screen draw.
// All spatial effects use this draw's actual camera, depth buffer and scene.
// Nothing in this pass owns time, emits sound or writes to a simulation frame.
import * as T from 'three';

const vertexShader = /* glsl */`
varying vec2 screenUV;
void main(){
  screenUV=position.xy*.5+.5;
  gl_Position=vec4(position.xy,0.,1.);
}
`;

const fragmentShader = /* glsl */`
varying vec2 screenUV;
uniform sampler2D hdr;
uniform highp sampler2D depthMap;
uniform vec2 pixel;
uniform vec2 clipPlanes;
uniform mat4 worldFromClip;
uniform mat4 clipFromWorld;
uniform mat4 previousClip;
uniform vec3 eye;
uniform float focusMetres;
uniform float floorStrength;
uniform float detail;
uniform float focalPixels;
uniform bool moving;

float viewDepth(float d){
  return clipPlanes.x*clipPlanes.y / (clipPlanes.y*(1.-d)+clipPlanes.x*d);
}
vec3 reconstruct(vec2 uv,float d){
  vec4 h=worldFromClip*vec4(uv*2.-1.,d*2.-1.,1.);
  return h.xyz / max(h.w,1e-6);
}
float lightLevel(vec3 rgb){return dot(rgb,vec3(.2126,.7152,.0722));}
vec3 readRGB(vec2 uv){return max(texture2D(hdr,uv).rgb,vec3(0.));}
float borderWeight(vec2 uv){
  vec2 edge=min(uv,1.-uv);
  return smoothstep(0.,.071,min(edge.x,edge.y));
}
vec2 spin(vec2 v){
  // Approximately 137.5 degrees per point, with no time-dependent noise.
  return vec2(-.73737*v.x-.67549*v.y, .67549*v.x-.73737*v.y);
}

// Short-range hemisphere obscurance. Positions come from adjacent pixels
// so occluders outside the radius or on disconnected surfaces fade away.
float proximity(vec3 world,vec3 normal,float z){
  float radius=clamp(.032*z,.11,.39);
  float span=min(radius*focalPixels/z,46.);
  vec2 dir=vec2(.707107,-.707107);
  float sum=0.;
  for(int i=0;i<8;i++){
    vec2 uv=screenUV+dir*pixel*(1.+span*(.12+.117*float(i)));
    vec3 separation=reconstruct(uv,texture2D(depthMap,uv).x)-world;
    float len2=max(dot(separation,separation),1e-7);
    float horizon=max(dot(normal,separation)*inversesqrt(len2)-.08,0.);
    sum+=horizon*max(0.,1.-len2/(radius*radius))*borderWeight(uv);
    dir=spin(dir);
  }
  return 1.-min(.38,sum*.145);
}

// March just the projected reflection of the y=0 floor. Require a depth
// crossing within a short thickness band and fade at viewport boundaries.
// Outside the screen or for a missed ray the material's HDRI is preserved.
vec4 floorRay(vec3 world,vec3 incident) {
  vec3 direction=reflect(incident,vec3(0.,1.,0.));
  vec4 origin=clipFromWorld*vec4(world,1.);
  vec4 delta=clipFromWorld*vec4(direction,0.);
  float dist=.045;
  float stepSize=.045;
  float last=0.;
  for(int i=0;i<20;i++){
    if(i>=14 && detail<.5)break;
    vec4 projected=origin+delta*dist;
    if(projected.w<clipPlanes.x)break;
    vec2 uv=.5+.5*projected.xy/projected.w;
    float edge=borderWeight(uv);
    if(edge<.001)break;
    float surface=viewDepth(texture2D(depthMap,uv).x);
    float gap=projected.w-surface;
    if(gap>.014){
      if(gap>min(.48,.115+stepSize*1.4))break;
      // Refine near the first crossing and reject self-intersections.
      float lo=last,hi=dist;
      for(int b=0;b<3;b++){
        float mid=(lo+hi)*.5;
        vec4 p=origin+delta*mid;
        vec2 probe=.5+.5*p.xy/p.w;
        if(p.w>viewDepth(texture2D(depthMap,probe).x))hi=mid;
        else lo=mid;
      }
      vec4 p=origin+delta*hi;
      vec2 hit=.5+.5*p.xy/p.w;
      vec3 point=reconstruct(hit,texture2D(depthMap,hit).x);
      if(point.y<.021||distance(point,world+direction*hi)>.52)break;
      vec2 r=pixel*min(5.,1.+hi*1.32);
      vec3 reflected=readRGB(hit)*.36;
      reflected+=.16*(readRGB(hit+r)+readRGB(hit-r)+
                      readRGB(hit+vec2(r.x,-r.y))+readRGB(hit+vec2(-r.x,r.y)));
      return vec4(min(reflected,vec3(4.)),edge*(1.-smoothstep(1.1,5.8,hi)));
    }
    last=dist;
    stepSize*=1.16;
    dist+=stepSize;
  }
  return vec4(0.);
}

void main(){
  float depth=texture2D(depthMap,screenUV).x;
  float z=viewDepth(depth);
  vec3 pos=reconstruct(screenUV,depth);
  vec3 N=cross(dFdx(pos),dFdy(pos));
  float n2=dot(N,N);
  N*=inversesqrt(max(1e-14,n2));
  vec3 base=readRGB(screenUV);
  vec2 xOff=vec2(pixel.x,0.);
  vec2 yOff=vec2(0.,pixel.y);
  vec3 left=readRGB(screenUV-xOff);
  vec3 right=readRGB(screenUV+xOff);
  vec3 up=readRGB(screenUV+yOff);
  vec3 down=readRGB(screenUV-yOff);
  // An edge-directed subpixel resolve avoids a multisampled HDR target.
  vec2 gradient=vec2(lightLevel(right-left),lightLevel(up-down));
  float contrast=length(gradient);
  vec2 tangent=vec2(-gradient.y,gradient.x)/max(contrast,.0001);
  vec2 offset=tangent*pixel*.71;
  vec3 smoothEdge=(readRGB(screenUV+offset)+readRGB(screenUV-offset))*.5;
  float weight=smoothstep(.075,.42,contrast/(.24+lightLevel(base)));
  vec3 color=mix(base,smoothEdge,.54*weight);

  if(depth<.999998 && n2>1e-14){
    if(z<31.) color*=mix(proximity(pos,N,z),1.,smoothstep(16.,31.,z));
    if(floorStrength>0. && abs(pos.y)<.013 && N.y>.965 && eye.y>.02){
      vec3 ray=normalize(pos-eye);
      vec4 mirror=floorRay(pos,ray);
      float fresnel=.056+.19*pow(1.-clamp(-ray.y,0.,1.),3.);
      color=mix(color,mirror.rgb,mirror.a*fresnel*floorStrength);
    }
  }
  // Depth-aware lens blur, in focus at the selected distance. Foreground
  // silhouettes reject far background taps to avoid a bright edge halo.
  float radius=focusMetres>0. ? clamp(abs(1.-focusMetres/z)*.0045/pixel.y-.42,0.,4.2) : 0.;
  if(radius>.29){
    vec2 dir=vec2(.6,.8);
    vec3 sum=color;
    float total=1.;
    for(int i=0;i<8;i++){
      vec2 at=screenUV+dir*pixel*radius*sqrt((float(i)+.55)*.125);
      float sampleZ=viewDepth(texture2D(depthMap,at).x);
      float w=1.-smoothstep(.04,.18,abs(z-sampleZ)/max(z,.05));
      sum+=readRGB(at)*w;
      total+=w;
      dir=spin(dir);
    }
    color=mix(color,sum/total,.83*smoothstep(.29,1.65,radius));
  }
  if(moving && depth<.999998){
    vec4 old=previousClip*vec4(pos,1.);
    vec2 path=.5+.5*old.xy/max(.001,old.w)-screenUV;
    float span=length(path/pixel);
    if(old.w>.001 && span>1. && span<.105/pixel.y){
      path*=min(.53,7./span);
      vec3 trail=vec3(0.);
      float count=0.;
      for(int i=1;i<=4;i++){
        vec2 at=screenUV+path*(float(i)*.25);
        float sampleZ=viewDepth(texture2D(depthMap,at).x);
        float w=1.-smoothstep(.012,.12,abs(sampleZ-z)/max(z,.05));
        trail+=readRGB(at)*w;
        count+=w;
      }
      color=mix(color,trail/max(count,.0001),.127*count);
    }
  }
  // Small HDR highlight halo in linear space, before native ACES and sRGB.
  vec3 glow=vec3(0.);
  vec2 dir=vec2(.141067,.99);
  for(int i=0;i<8;i++){
    vec2 at=screenUV+dir*pixel*(1.6+float(i)*(.001/pixel.y));
    vec3 tap=readRGB(at);
    glow+=min(vec3(3.5),tap)*smoothstep(.94,2.6,lightLevel(tap));
    dir=spin(dir);
  }
  gl_FragColor=vec4(max(vec3(0.),color+.0046*glow),1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export class Finish {
  constructor(){
    this.target=null;
    this.last=0;
    this.disabled=false;
    this.pass=new T.Scene();
    this.camera=new T.OrthographicCamera(-1,1,1,-1,0,1);
    const u=value=>({value});
    this.uniforms={
      hdr:u(null),depthMap:u(null),pixel:u(new T.Vector2()),clipPlanes:u(new T.Vector2()),
      worldFromClip:u(new T.Matrix4()),clipFromWorld:u(new T.Matrix4()),
      previousClip:u(new T.Matrix4()),eye:u(new T.Vector3()),
      focusMetres:u(0),floorStrength:u(0),detail:u(0),focalPixels:u(1),moving:u(false)
    };
    const geo=new T.BufferGeometry();
    geo.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0,3,-1,0,-1,3,0],3));
    const material=new T.ShaderMaterial({
      name:'SecondChanceFinish',uniforms:this.uniforms,vertexShader,fragmentShader,
      toneMapped:true,depthTest:false,depthWrite:false,blending:T.NoBlending
    });
    this.triangle=new T.Mesh(geo,material);
    this.triangle.frustumCulled=false;
    this.pass.add(this.triangle);
  }

  reset(){this.last=0;this.lastCamera=null;this.lastScene=null;}

  render(renderer,scene,camera,w,h,focusDistance=0,quality=2,motion=false,reflections=0) {
    const direct=()=>{
      this.reset();
      renderer.render(scene,camera);
    };
    if(this.disabled || quality<2 || !camera.isPerspectiveCamera ||
       !renderer.isWebGLRenderer || !renderer.capabilities.isWebGL2 ||
       renderer.capabilities.precision!=='highp' ||
       Math.max(w,h)>renderer.capabilities.maxTextureSize ||
       !renderer.extensions.has('EXT_color_buffer_float') ||
       renderer.getRenderTarget() || renderer.xr?.isPresenting) return direct();
    const gl=renderer.getContext();
    if(gl.isContextLost())return;
    const u=this.uniforms;
    const now=performance.now();
    try{
      const resize=!this.target || this.target.width!==w || this.target.height!==h;
      if(resize){
        this.reset();
        this.target?.dispose();
        const depth=new T.DepthTexture(w,h,T.UnsignedIntType);
        depth.minFilter=depth.magFilter=T.NearestFilter;
        this.target=new T.WebGLRenderTarget(w,h,{
          type:T.HalfFloatType,format:T.RGBAFormat,depthBuffer:true,
          stencilBuffer:false,depthTexture:depth,generateMipmaps:false,
          minFilter:T.LinearFilter,magFilter:T.LinearFilter,colorSpace:T.LinearSRGBColorSpace
        });
        u.hdr.value=this.target.texture;
        u.depthMap.value=depth;
        u.pixel.value.set(1/w,1/h);
      }
      renderer.setRenderTarget(this.target);
      if(resize && gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE){
        throw new Error('HDR depth target unavailable');
      }
      renderer.render(scene,camera);
      renderer.setRenderTarget(null);
      u.clipFromWorld.value.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
      u.worldFromClip.value.copy(u.clipFromWorld.value).invert();
      u.eye.value.setFromMatrixPosition(camera.matrixWorld);
      u.clipPlanes.value.set(camera.near,camera.far);
      u.focusMetres.value=Math.max(0,Number(focusDistance)||0);
      u.floorStrength.value=T.MathUtils.clamp(Number(reflections)||0,0,1);
      u.detail.value=quality>=3?1:0;
      u.focalPixels.value=h*camera.projectionMatrix.elements[5]*.5;
      u.moving.value=!!motion && this.last>0 && now-this.last<145 &&
        this.lastCamera===camera && this.lastScene===scene;
      renderer.render(this.pass,this.camera);
      u.previousClip.value.copy(u.clipFromWorld.value);
      this.last=now;this.lastCamera=camera;this.lastScene=scene;
    } catch (error) {
      renderer.setRenderTarget(null);
      this.disabled=true;
      console.warn('Using direct rendering for this graphics device.',error);
      this.dispose();
      direct();
    }
  }

  dispose(){
    this.reset();
    this.target?.dispose();
    this.target=null;
    this.uniforms.hdr.value=this.uniforms.depthMap.value=null;
    this.triangle.geometry.dispose();
    this.triangle.material.dispose();
  }
}
