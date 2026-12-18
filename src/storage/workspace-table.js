import {materialTable,createMaterialStore} from './material-table.js';
import {packRun,unpackRun} from '../domain/assessment-record.js';
import {splitQuestion,joinQuestion,createQuestionRestorer} from '../domain/question-record.js';

const request=r=>new Promise((resolve,reject)=>{
 r.onsuccess=()=>resolve(r.result);
 r.onerror=()=>reject(r.error);
});
const assessment=kind=>kind==='diagnostic'||kind==='mock';
const check=ok=>{if(!ok)throw Error('保存した受験記録と教材の対応を確認できません。');};

export function createWorkspaceTables(db,withMaterials){
 const documents=db.createObjectStore('documents',{keyPath:['owner','qualificationId','id']});
 documents.createIndex('namespace',['owner','qualificationId']);
 if(withMaterials){
  createMaterialStore(db);
  documents.createIndex('pending',['owner','qualificationId','outgoing']);
 }
}

// Keep the local and competing remote editions in the same transaction as
// their document. The sync layer sees the original domain payloads only.
export function workspaceTable(tx,scope){
 const [owner,qualificationId]=scope,documents=tx.objectStore('documents');
 const materials=tx.objectStoreNames.contains('materials')?materialTable(tx,scope):null;
 const restore=createQuestionRestorer();
 function sources(row){
  const ids=[];
  for(const value of [row,row.conflict]){
   if(!value)continue;
   if(assessment(row.kind))for(const slot of value.payload.slots)ids.push((slot.record||slot.attempt).questionId);
   if(row.kind==='case')ids.push(value.payload.caseId);
  }
  return ids;
 }
 function transform(row,encode){
  const {kind}=row;
  if(!assessment(kind)&&kind!=='case')return row;
  function convert(payload){
   check(payload.id===row.id&&payload.qualificationId===qualificationId&&payload.version===(encode?2:3));
   if(kind==='case'){
    if(encode){
     const {material,...fields}=payload;
     check(material.id===fields.caseId&&material.version===fields.caseVersion&&material.qualificationId===qualificationId);
     return {...fields,version:3,materialId:materials.edition({case:material})};
    }
    const {materialId,...fields}=payload,material=materials.get(materialId).case;
    check(!Object.hasOwn(fields,'material')&&material?.id===fields.caseId&&material.version===fields.caseVersion&&material.qualificationId===qualificationId);
    return {...fields,version:2,material:structuredClone(material)};
   }
   if(encode)return packRun(payload,a=>{
    const {record,snapshot,position}=splitQuestion(a);
    check(record.qualificationId===qualificationId);
    return {...record,materialId:materials.edition(snapshot),position};
   });
   return unpackRun(payload,({materialId,position,...record})=>{
    check(record.qualificationId===qualificationId);
    return restore(joinQuestion(record,materials.get(materialId),position));
   });
  }
  return {...row,payload:convert(row.payload),...(row.conflict?{conflict:{...row.conflict,payload:convert(row.conflict.payload)}}:{})};
 }
 function decode({outgoing,...row}){
  check(row.owner===owner&&row.qualificationId===qualificationId);
  return transform(row,false);
 }
 async function get(id){
  const row=await request(documents.get([...scope,id]));
  if(!row)return;
  if(materials)await materials.load(sources(row));
  return decode(row);
 }
 async function all(pending=false){
  const rows=await request(pending?documents.index('pending').getAll([...scope,1]):documents.index('namespace').getAll(scope));
  if(materials&&rows.length)await materials.load(pending?rows.flatMap(sources):undefined);
  return rows.map(decode);
 }
 async function planRevisions(){
  const rows=await request(documents.index('namespace').getAll(scope));
  return rows.filter(row=>row.kind==='planRevision').map(decode);
 }
 async function write(row,method){
  if(materials)await materials.load(sources(row));
  const stored=transform(row,true);
  documents[method](materials?{...stored,outgoing:row.dirty&&!row.conflict?1:0}:stored);
 }
 async function clearDiagnostics(){
  const rows=await request(documents.index('namespace').getAll(scope)),keep=new Set();
  for(const row of rows){
   if(assessment(row.kind))documents.delete([...scope,row.id]);
   if(row.kind==='case'){
    keep.add(row.payload.materialId);
    if(row.conflict)keep.add(row.conflict.payload.materialId);
   }
  }
  if(materials){
   const table=tx.objectStore('materials');
   for(const key of await request(table.index('namespace').getAllKeys(scope)))if(!keep.has(key[2]))table.delete(key);
  }
 }
 return {get,all,planRevisions,clearDiagnostics,put:row=>write(row,'put'),add:row=>write(row,'add'),
  delete:id=>documents.delete([...scope,id])};
}
