// A single decode per catalog entry. Geometry and maps are shared while each
// live physics object has its own materials for damage, ghosting and selection.
import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {HDRLoader} from 'three/addons/loaders/HDRLoader.js';
import {clone as cloneBones} from 'three/addons/utils/SkeletonUtils.js';

export const catalog = await (await fetch(new URL('catalog.json',import.meta.url))).json();
const gltf = new GLTFLoader(), hdr = new HDRLoader(), texture = new T.TextureLoader();
const entries = new Map(), leases = new WeakMap();
const box = new T.Box3(), tmp = new T.Vector3();
const halfPi = Math.PI/2;

async function source(url, load) {
  // Both URLs refer to the exact same file on the user's GitHub branch.
  try { return await load(url); }
  catch(first) {
    const spare = url.replace(/^https:\/\/raw\.githubusercontent\.com\/tbenitz\/([^/]+)\/([^/]+)\//,'https://cdn.jsdelivr.net/gh/tbenitz/$1@$2/');
    if (spare===url) throw first;
    try { return await load(spare); }
    catch { throw first; }
  }
}
async function acquire(key, factory, destroy) {
  let e = entries.get(key);
  if (!e) {
    e={n:0,key,destroy,promise:factory()};
    entries.set(key,e);
  }
  e.n++;
  try { return await e.promise; }
  catch(err) { if(entries.get(key)===e) entries.delete(key); throw err; }
}
function drop(key) {
  const e=entries.get(key);
  if (e && --e.n===0) {
    e.at=performance.now();
    clearUnused(5);
  }
}
export function clearUnused(keep=0) {
  const stale=[...entries.values()].filter(e=>!e.n).sort((a,b)=>a.at-b.at);
  while(stale.length>keep){
    const e=stale.shift();
    entries.delete(e.key);
    e.promise.then(e.destroy,()=>{});
  }
}
function disposeTextures(maps) {
  for(const t of maps){ t.dispose(); t.image?.close?.(); }
}
// Spatial clustering for distant models. Vertices with coincident positions
// still keep their own UVs and normals. Close views use the source mesh.
const reduced = new WeakMap();
function distanceMesh(g) {
  if(reduced.has(g))return reduced.get(g);
  if(!g.index || g.index.count<19000 || g.groups.length ||
     g.morphAttributes.position || g.attributes.skinIndex)return g;
  const pos=g.attributes.position, bounds=new T.Box3().setFromBufferAttribute(pos);
  const size=bounds.getSize(new T.Vector3());
  const cell=51/Math.max(size.x,size.y,size.z),map=new Map();
  const labels=new Uint32Array(pos.count);
  const sums=new Float32Array(pos.count*4);
  for(let i=0;i<pos.count;i++){
    const x=pos.getX(i), y=pos.getY(i), z=pos.getZ(i);
    const key=Math.floor((x-bounds.min.x)*cell)+64*Math.floor((y-bounds.min.y)*cell)+4096*Math.floor((z-bounds.min.z)*cell);
    let n=map.get(key);
    if(n===undefined){n=map.size*4;map.set(key,n);}
    labels[i]=n;sums[n]+=x;sums[n+1]+=y;sums[n+2]+=z;sums[n+3]++;
  }
  const index=[],src=g.index.array;
  for(let i=0;i<src.length;i+=3){
    const a=src[i],b=src[i+1],c=src[i+2];
    if(labels[a]!==labels[b]&&labels[b]!==labels[c]&&labels[c]!==labels[a]) index.push(a,b,c);
  }
  if(index.length<500 || index.length>.78*src.length){ reduced.set(g,g);return g; }
  const m=g.clone(), attr=m.attributes.position;
  m.setIndex(index);
  for(let i=0;i<pos.count;i++){
    const k=labels[i],q=sums[k+3];
    attr.setXYZ(i,sums[k]/q,sums[k+1]/q,sums[k+2]/q);
  }
  reduced.set(g,m);return m;
}

function disposeGLB(root) {
  const materials=new Set(), maps=new Set(), geometries=new Set();
  root.traverse(o=>{
    if(o.geometry) geometries.add(o.geometry);
    if(o.material) for(const m of [].concat(o.material)) materials.add(m);
    o.skeleton?.dispose();
  });
  for(const m of materials){
    for (const t of Object.values(m)) if(t?.isTexture) maps.add(t);
    m.dispose();
  }
  for(const g of geometries) {
    const other=reduced.get(g);
    if(other&&other!==g)other.dispose();
    reduced.delete(g);
    g.dispose();
  }
  disposeTextures(maps);
}
// Reduce texture residency for integrated GPUs. This only affects the loaded
// copy. High and cinematic quality sample the full source maps.
async function fitMaps(scene,limit) {
  if(!limit || !globalThis.createImageBitmap)return;
  const sources=new Map();
  scene.traverse(o=>{
    if(!o.isMesh)return;
    for(const m of [].concat(o.material))for(const t of Object.values(m)){
      if(!t?.isTexture || !t.image || t.isCompressedTexture)continue;
      const img=t.image;
      if(Math.max(img.width,img.height)<=limit)continue;
      if(!sources.has(img))sources.set(img,new Set());
      sources.get(img).add(t);
    }
  });
  for(const [img,uses] of sources){
    const scale=limit/Math.max(img.width,img.height);
    try{
      const fitted=await createImageBitmap(img,{
        resizeWidth:Math.max(1,Math.round(img.width*scale)),
        resizeHeight:Math.max(1,Math.round(img.height*scale)),
        resizeQuality:'high',premultiplyAlpha:'none',colorSpaceConversion:'none'
      });
      for(const t of uses){t.image=fitted;t.needsUpdate=true;}
      img.close?.();
    }catch{ /* Keep the decoded source when bitmap resizing isn't available. */ }
  }
}
async function fetchGLB(id,limit) {
  const item=catalog[id];
  if(!item || !item.files[0].endsWith('.glb')) throw Error('Unknown model '+id);
  const {scene}=await source(item.files[0],url=>gltf.loadAsync(url));
  scene.traverse(o=>{
    if(!o.isMesh)return;
    for(const m of [].concat(o.material)){
      if(m.map) m.map.anisotropy=4;
      if(m.transparent && m.name.endsWith('_glass')){
        m.opacity=Math.min(.14,m.opacity);
        m.depthWrite=false;m.forceSinglePass=true;
      }
      if(m.roughness!=null) m.roughness=Math.max(.23,m.roughness);
      if(m.transparent && m.alphaTest===0 && m.opacity===1 && item.group==='Nature'){
        m.alphaTest=.43; m.transparent=false;
      }
    }
  });
  await fitMaps(scene,limit);
  return scene;
}
export async function model(id,size=null,quality=1,decor=false) {
  const cap=quality===0?512:quality===1?(decor?512:1024):0;
  const key='model:'+cap+':'+id;
  const ref=await acquire(key,()=>fetchGLB(id,cap),disposeGLB);
  let rigged=false;
  ref.traverse(o=>{if(o.isSkinnedMesh) rigged=true;});
  const obj=rigged?cloneBones(ref):ref.clone(true);
  const root=new T.Group(), axis=new T.Group(), own=new Map();
  function duplicate(mat) {
    if(!own.has(mat)) own.set(mat,mat.clone());
    return own.get(mat);
  }
  obj.traverse(o=>{
    if(o.isMesh){
      o.castShadow=quality>0;
      o.receiveShadow=true;
      o.material=Array.isArray(o.material)?o.material.map(duplicate):duplicate(o.material);
    }
    if(o.isLight || o.isCamera)o.visible=false;
  });
  axis.add(obj);
  if(['white-box-truck','white-painted-wooden-chair'].includes(id)) axis.rotateY(Math.PI);
  if (size) {
    box.setFromObject(axis,true).getSize(tmp);
    if(id==='wooden_axe_02' && size[0]>size[1])axis.rotateZ(halfPi);
    else if(/^(old-tire|car-wheel-and-tire|off-road-mud-tire|lifebuoy)$/.test(id)) {
      const thin = tmp.x<tmp.y&&tmp.x<tmp.z?0:tmp.y<tmp.z?1:2;
      const wanted=size.indexOf(Math.min(...size));
      if(thin!==wanted){
        if(thin+wanted===3)axis.rotateX(halfPi);
        else if(thin+wanted===1)axis.rotateZ(halfPi);
        else axis.rotateY(halfPi);
      }
    } else if ((tmp.x-tmp.z)*(size[0]-size[2])<0 &&
               Math.max(tmp.x,tmp.z)>Math.min(tmp.x,tmp.z)*1.18 &&
               Math.max(size[0],size[2])>Math.min(size[0],size[2])*1.15) axis.rotateY(halfPi);
  }
  box.setFromObject(axis,true);
  const natural=box.getSize(new T.Vector3());
  const center=box.getCenter(new T.Vector3());
  const dims=size?new T.Vector3(...size):natural.clone();
  axis.scale.copy(dims).divide(natural.clone().max(tmp.setScalar(.00001)));
  axis.position.copy(center).multiply(axis.scale).negate();
  if(quality<2 && !rigged){
    const far=axis.clone(true);
    let changed=false;
    far.traverse(o=>{
      if(!o.isMesh)return;
      const g=distanceMesh(o.geometry);
      if(g!==o.geometry)changed=true;
      o.geometry=g;
    });
    if(changed){
      const lod=new T.LOD();
      const radius=Math.max(...dims.toArray());
      const limit=quality===0?Math.min(6,2.5*radius):Math.min(11,6.4*radius);
      lod.addLevel(axis,0);lod.addLevel(far,limit,.09);
      far.visible=false;
      root.add(lod);
    }else root.add(axis);
  }else root.add(axis);
  root.userData.asset=id;
  root.userData.size=dims.toArray();
  root.name=catalog[id].name;
  leases.set(root,{key,own,rigged});
  return root;
}
export function release(root) {
  const entry=leases.get(root);
  if (!entry) return;
  leases.delete(root);
  root.removeFromParent();
  for (const mat of entry.own.values()) mat.dispose();
  if(entry.rigged)root.traverse(o=>o.skeleton?.dispose());
  drop(entry.key);
}

// A backdrop is shared with the image-based lighting probe. Terrain maps stay
// in metrically scaled UV space, so normal and ARM maps use the identical tile.
export async function panorama(id) {
  const key='sky:'+id;
  const value=await acquire(key,async()=>{
    const t=await source(catalog[id].files[0],url=>hdr.loadAsync(url));
    t.mapping=T.EquirectangularReflectionMapping;
    return t;
  }, t=>t.dispose());
  return {value,release:()=>drop(key)};
}
export async function pavement(id,quality=1) {
  const key='maps:'+id+':'+Number(quality>0);
  const value=await acquire(key,async()=>{
    const files=catalog[id].files.slice(0,quality>0?3:1);
    const all=await Promise.allSettled(files.map(url=>source(url,u=>texture.loadAsync(u))));
    const textures=all.map(r=>r.value);
    if(!textures[0]) {
      disposeTextures(textures.filter(Boolean));
      throw all[0].reason;
    }
    textures.forEach((t,i)=>{
      if(!t)return;
      t.wrapS=t.wrapT=T.RepeatWrapping;
      t.anisotropy=4;
      if(i===0)t.colorSpace=T.SRGBColorSpace;
    });
    return textures;
  }, maps=>disposeTextures(maps.filter(Boolean)));
  return {value,release:()=>drop(key)};
}
