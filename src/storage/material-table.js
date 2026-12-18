import {materialKey} from '../domain/question-record.js';

const request=r=>new Promise((resolve,reject)=>{
 r.onsuccess=()=>resolve(r.result);
 r.onerror=()=>reject(r.error);
});

export function createMaterialStore(db){
 const table=db.createObjectStore('materials',{keyPath:['owner','qualificationId','id']});
 table.createIndex('namespace',['owner','qualificationId']);
 table.createIndex('question',['owner','qualificationId','questionId']);
}

// One cache per transaction and owner/qualification. Index by source first,
// then compare the complete edition, including any private edits.
export function materialTable(tx,[owner,qualificationId]){
 const table=tx.objectStore('materials'),scope=[owner,qualificationId];
 const byId=new Map(),loaded=new Set();
 let byContent,all=false;

 async function load(sourceIds){
  if(all)return;
  const ids=sourceIds&&[...new Set(sourceIds)].filter(id=>!loaded.has(id));
  const rows=ids
   ?(await Promise.all(ids.map(id=>request(table.index('question').getAll([...scope,id]))))).flat()
   :await request(table.index('namespace').getAll(scope));
  for(const row of rows){
   byId.set(row.id,row.snapshot);
   if(byContent)byContent.set(materialKey(row.snapshot),row.id);
  }
  if(ids)for(const id of ids)loaded.add(id);
  else all=true;
 }
 function get(id){
  if(!byId.has(id))throw Error('保存した教材と学習記録の対応を確認できません。');
  return byId.get(id);
 }
 function edition(snapshot){
  if(!byContent){
   byContent=new Map();
   for(const [id,value] of byId)byContent.set(materialKey(value),id);
  }
  const key=materialKey(snapshot);
  if(byContent.has(key))return byContent.get(key);
  const id=crypto.randomUUID(),questionId=(snapshot.question||snapshot.case).id;
  table.add({owner,qualificationId,id,questionId,snapshot});
  byId.set(id,snapshot);byContent.set(key,id);
  return id;
 }
 return {load,get,edition};
}
