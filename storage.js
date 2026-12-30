// IndexedDB preserves typed arrays and shared references without turning recordings into JSON.
const db = new Promise((resolve,reject)=>{
  const req=indexedDB.open('second-chance',1);
  req.onupgradeneeded=()=>req.result.createObjectStore('data');
  req.onsuccess=()=>resolve(req.result);
  req.onerror=()=>reject(req.error)
});
async function request(method,...args){
  const conn=await db;
  return new Promise((resolve,reject)=>{
    const tx=conn.transaction('data',method==='get'?'readonly':'readwrite');
    const op=tx.objectStore('data')[method](...args);
    tx.oncomplete=()=>resolve(op.result);
    tx.onabort=tx.onerror=()=>reject(tx.error||op.error)
  })
}
export const get=k=>request('get',k);
export const put=(k,v)=>request('put',v,k);
const folder=async()=> (await navigator.storage.getDirectory()).getDirectoryHandle('second-chance-v1',{create:true});
export async function saveFilm(id,data){
  const quota=await navigator.storage?.estimate?.();
  if(quota&&quota.quota-quota.usage<1048576)throw Error('Low storage. Free some space before saving.');
  await put('film/'+id,data);
  // A compact, independent scenario copy survives a failed or incompatible replay.
  try{
    const handle=await (await folder()).getFileHandle(id+'.json',{create:true});
    const file=await handle.createWritable();
    await file.write(JSON.stringify({version:1,level:data.level,options:data.options,index:data.index,mode:data.mode}));
    await file.close()
  }catch{}
}
export async function loadFilm(id,definition=false){
  if(definition)try{
    const file=await (await (await folder()).getFileHandle(id+'.json')).getFile();
    return JSON.parse(await file.text())
  }catch{}
  return get('film/'+id)
}
export async function removeFilm(id){
  await request('delete','film/'+id);
  try{await (await folder()).removeEntry(id+'.json')}catch{}
}
