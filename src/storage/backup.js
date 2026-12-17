import {questionData,restoreQuestion} from '../domain/question-record.js';
import {makeState} from '../domain/study.js';

// Material references are local to one file. Include the actual content in
// equality: personal edits and corrections can share the same public version.
const canonical=value=>JSON.stringify(value,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)
 ?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
export const MAX_BACKUP_BYTES=64*1024*1024;
const sizeOf=text=>new TextEncoder().encode(text).length;
export function serializeBackup(file){
 const text=JSON.stringify(file);
 if(sizeOf(text)>MAX_BACKUP_BYTES)throw Error('バックアップが読み込み上限の64MBを超えています。');
 return text;
}

// Charge each reference, including repeats, before expanding any large snapshot.
function materialBudget(){
 let remaining=128*1024*1024;
 const sizes=new Map();
 return (index,snapshot)=>{
  if(!sizes.has(index))sizes.set(index,sizeOf(JSON.stringify(snapshot)));
  remaining-=sizes.get(index);
  if(remaining<0)throw Error('復元する教材の合計が128MBを超えています。現在の記録は変更していません。');
 };
}
const list=value=>value==null?[]:Array.isArray(value)?[...value]:[value];
const only=(obj,keys)=>obj&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).every(k=>keys.includes(k));
function check(condition){
 if(!condition)throw Error('バックアップを確認できません。現在の記録は変更していません。');
}

function packRun(run,pack){
 const {slots,currentChoiceId,responses,version,...session}=run;
 return {...session,version:3,draft:list(currentChoiceId),
  responses:Object.fromEntries(Object.entries(responses).map(([id,v])=>[id,v===null?null:list(v)])),
  slots:slots.map(({attempt,...slot})=>({...slot,record:pack(attempt)}))};
}

function unpackRun(run,unpack){
 const {slots,draft,responses,version,...session}=run;
 check(version===3&&Array.isArray(slots)&&Array.isArray(draft)&&responses&&typeof responses==='object'&&!Array.isArray(responses));
 const restored=slots.map(({record,...slot})=>({...slot,attempt:unpack(record)}));
 const byId=new Map(restored.map(slot=>[slot.id,slot]));
 function selection(slot,values){
  check(slot&&Array.isArray(values)&&values.length>0&&values.length<=20);
  if(slot.attempt.questionSnapshot.type==='multipleChoice')return [...values];
  check(values.length===1);
  return values[0];
 }
 return {...session,version:2,slots:restored,
  currentChoiceId:draft.length?selection(restored[session.currentIndex],draft):null,
  responses:Object.fromEntries(Object.entries(responses).map(([id,v])=>[id,v===null?null:selection(byId.get(id),v)]))};
}

export function encodeState(state,qualificationId){
 const materials=[],indices=new Map(),positions=[],charge=materialBudget();
 function pack(a){
  const {material,lesson,progress,response,...facts}=questionData(a);
  check(facts.qualificationId===qualificationId);
  const snapshot={question:material,lesson,contentRevision:facts.contentRevision};
  const key=canonical(snapshot);
  if(!indices.has(key))indices.set(key,materials.push(snapshot)-1);
  const materialIndex=indices.get(key);
  charge(materialIndex,snapshot);
  const {scrollY,readingNote,status,confidence,...context}=progress;
  if(scrollY||readingNote)positions.push({attemptId:a.id,scrollY,readingNote});
  return {...facts,materialIndex,response:{values:response.choiceIds},status,confidence,context};
 }
 const {attempts,currentId,currentRunId,currentMockSetId,view,session,settings,readingNotes,overrides,workspaceBackup,learningBackup,writtenBackup}=state;
 const records=attempts.map(pack);
 const workspace=workspaceBackup&&{...workspaceBackup,version:3,runs:workspaceBackup.runs.map(run=>packRun(run,pack))};
 return {format:'hitomon-study-state',version:3,qualificationId,materials,records,session,
  checkpoint:{currentId,currentRunId,currentMockSetId,view,positions},settings,readingNotes,overrides,
  workspaceBackup:workspace,learningBackup,writtenBackup};
}

export function decodeState(file,qualificationId){
 if(file?.format!=='hitomon-study-state'||file.version!==3)throw Error('記録v3のバックアップを選んでください。旧ファイルは一度変換してください。現在の記録は変更していません。');
 const {materials,records,checkpoint,session,settings,readingNotes,overrides,workspaceBackup,learningBackup,writtenBackup}=file;
 check(qualificationId&&file.qualificationId===qualificationId&&Array.isArray(materials)&&Array.isArray(records)&&records.length<=20000);
 check(Array.isArray(checkpoint?.positions)&&only(checkpoint,['positions','currentId','currentRunId','currentMockSetId','view']));
 const positions=new Map(),ids=new Set(),used=new Set(),charge=materialBudget();
 for(const p of checkpoint.positions){
  check(only(p,['attemptId','scrollY','readingNote'])&&!positions.has(p.attemptId));
  positions.set(p.attemptId,p);
 }
 function unpack(record){
  const {materialIndex,response,status,confidence,context,...facts}=record;
  check(!['material','lesson','progress'].some(key=>Object.hasOwn(facts,key)));
  check(Number.isInteger(materialIndex)&&materialIndex>=0&&materialIndex<materials.length);
  check(!ids.has(facts.id)&&facts.qualificationId===qualificationId);
  ids.add(facts.id);
  const snapshot=materials[materialIndex];
  check(only(snapshot,['question','lesson','contentRevision'])&&snapshot.contentRevision===facts.contentRevision);
  charge(materialIndex,snapshot);
  used.add(materialIndex);
  check(only(response,['values'])&&only(context,['topic','topicId','entryMode','practiceScope','deferred']));
  const {scrollY,readingNote}=positions.get(facts.id)||{scrollY:0,readingNote:''};
  positions.delete(facts.id);
  return restoreQuestion({...facts,material:snapshot.question,lesson:snapshot.lesson,
   response:{choiceIds:response.values},progress:{...context,status,confidence,scrollY,readingNote}});
 }
 const attempts=records.map(unpack);
 let workspace;
 if(workspaceBackup!==undefined){
  check(workspaceBackup?.version===3&&workspaceBackup.qualificationId===qualificationId&&Array.isArray(workspaceBackup.runs)&&workspaceBackup.runs.length<=1000);
  workspace={...workspaceBackup,version:2,runs:workspaceBackup.runs.map(run=>unpackRun(run,unpack))};
 }
 check(!positions.size&&used.size===materials.length);
 const {positions:ignored,...cursor}=checkpoint;
 return {...cursor,version:makeState().version,session,settings,readingNotes,overrides,attempts,
  ...(workspace&&{workspaceBackup:workspace}),...(learningBackup!==undefined&&{learningBackup}),...(writtenBackup!==undefined&&{writtenBackup})};
}
