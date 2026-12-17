import {splitQuestion,joinQuestion,materialKey,createQuestionRestorer,validateQuestionData} from '../domain/question-record.js';
import {outgoingRecord} from '../v2/records.js';

const request=operation=>new Promise((resolve,reject)=>{
 operation.onsuccess=()=>resolve(operation.result);
 operation.onerror=()=>reject(operation.error);
});

export const recordStores=['meta','materials','attempts','outbox'];
export function createRecordStores(db){
 db.createObjectStore('meta',{keyPath:'key'});
 for(const name of ['materials','attempts','outbox']){
  const store=db.createObjectStore(name,{keyPath:['owner','qualificationId','id']});
  store.createIndex('namespace',['owner','qualificationId']);
  if(name==='materials')store.createIndex('question',['owner','qualificationId','questionId']);
 }
}

// The cache lives for one IndexedDB transaction. Concurrent tabs therefore
// resolve a new edition against the last committed set, even during import.
export function attemptTable(tx,[owner,qualificationId]){
 const restoreQuestion=createQuestionRestorer();
 const materials=tx.objectStore('materials'),attempts=tx.objectStore('attempts');
 const scope=[owner,qualificationId],byId=new Map(),byContent=new Map();
 const namespace=store=>store.index('namespace');
 const fail=()=>{throw Error('保存した教材と学習記録の対応を確認できません。');};

 async function load(questionIds){
  const rows=questionIds
   ?(await Promise.all([...new Set(questionIds)].map(id=>request(materials.index('question').getAll([...scope,id]))))).flat()
   :await request(namespace(materials).getAll(scope));
  for(const row of rows)byId.set(row.id,row.snapshot);
 }
 function resolve(row){
  if(row?.version!==3||row.owner!==owner||row.qualificationId!==qualificationId
    ||row.data?.id!==row.id||row.data.qualificationId!==qualificationId||!byId.has(row.materialId))fail();
  return joinQuestion(row.data,byId.get(row.materialId),row.position);
 }
 async function read(changes){
  const [rows]=await Promise.all([
   changes?Promise.all(changes.map(a=>request(attempts.get([...scope,a.id])))):request(namespace(attempts).getAll(scope)),
   load(changes?.map(a=>a.questionId))
  ]);
  return rows.filter(Boolean).map(row=>({...row,data:restoreQuestion(resolve(row))}));
 }
 async function clear(){
  // Include unreferenced entries, and allow recovery from a broken reference.
  await Promise.all(['attempts','materials','outbox'].map(async name=>{
   const store=tx.objectStore(name);
   for(const key of await request(namespace(store).getAllKeys(scope)))store.delete(key);
  }));
 }
 function edition(snapshot){
  const key=materialKey(snapshot);
  if(!byContent.size)for(const [id,value] of byId)byContent.set(materialKey(value),id);
  if(byContent.has(key))return byContent.get(key);
  const id=crypto.randomUUID();
  materials.add({owner,qualificationId,id,questionId:snapshot.question.id,snapshot});
  byId.set(id,snapshot);
  byContent.set(key,id);
  return id;
 }
 function put({id,revision,deviceId,data},enqueue,previousMaterialId){
  const {snapshot,record,position}=splitQuestion(data);
  if(id!==record.id||record.qualificationId!==qualificationId)fail();
  const joined=validateQuestionData(joinQuestion(record,snapshot,position));
  const materialId=edition(snapshot);
  if(previousMaterialId&&materialId!==previousMaterialId)throw Error('保存済みの取り組みの教材は変更できません。新しい取り組みを開始してください。');
  const header={owner,qualificationId,id,deviceId,revision,materialId};
  attempts.put({...header,version:3,data:record,position});
  if(enqueue){
   const blocked=new TextEncoder().encode(JSON.stringify(outgoingRecord(joined))).length>900000;
   tx.objectStore('outbox').put({...header,operationId:`${id}:${revision}`,blocked});
  }
 }
 async function pending(items){
  // Read the exact revision in the same snapshot as the queue. Never attach
  // another revision's response to an in-flight operation ID.
  const rows=items.length>100?await request(namespace(attempts).getAll(scope))
   :await Promise.all(items.map(item=>request(attempts.get([...scope,item.id]))));
  const answers=new Map(rows.filter(Boolean).map(row=>[row.id,row]));
  if(rows.some(row=>!row))fail();
  await load(items.length>100?undefined:rows.map(row=>row.data.questionId));
  return items.map(item=>{
   const row=answers.get(item.id);
   if(!row||row.revision!==item.revision||row.deviceId!==item.deviceId||row.materialId!==item.materialId)fail();
   const {materialId,...operation}=item;
   return {...operation,payload:outgoingRecord(validateQuestionData(resolve(row)))};
  });
 }
 return {read,load,clear,put,pending,count:()=>request(namespace(attempts).count(scope)),restore:row=>restoreQuestion(resolve(row))};
}
