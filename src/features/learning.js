import {validateLearning,learningId,contextPayload,applyLearning,qualificationScopeCheck,contextMatchesQuestion} from '../domain/learning-state.js';
import {complete} from '../domain/study.js';
import {setSyncStatus} from '../ui/sync-status.js';
export function createLearningFeature({qualification,getStore,getState,onUpdate,onNotice}){
 let store,readable=false,generation=0,status='guest';
 const rows=new Map(),notified=new Set(),inScope=qualificationScopeCheck(qualification);
 function index(next,replace){
  if(replace)rows.clear();
  for(const row of next)rows.set(row.id,row);
 }
 function apply(changedAttempts){
  return applyLearning(getState(),rows.values(),qualification,changedAttempts);
 }
 function matches(p,a){
  return a?.questionId===p.questionId&&inScope(p)&&contextMatchesQuestion(p,a.questionSnapshot,qualification);
 }
 function show(kind,error){status=kind;setSyncStatus('learning',kind,error);}
 async function bind(changedAttempts){
  const token=++generation,boundStore=getStore().learningStore();store=boundStore;readable=false;rows.clear();notified.clear();
  let next,identity;
  try{
   const {attempts,currentId}=getState();
   const ids=attempts.filter(a=>!complete(a)||a.id===currentId).map(a=>a.id);
   next=await boundStore.readSession(ids);
   identity=await boundStore.identity();
  }catch{if(token===generation)show('error');return;}
  if(token!==generation||boundStore!==store)return;readable=true;index(next,true);apply(changedAttempts);show(identity.owner.startsWith('uid:')?'pending':'guest');
 }
 function operation(kind,payload){payload=validateLearning(kind,payload);const id=learningId(kind,payload),old=rows.get(id);return {id,kind,payload,expectedLocalRevision:old?.localRevision||0};}
 function contextOperation(a){const p=contextPayload(a);return p?operation('context',p):null;}
 function clearDeferredOperations(questionId){return rows.get('deferred--'+questionId)?.payload.value||getState().attempts.some(a=>a.questionId===questionId&&a.deferred)?[operation('deferred',{questionId,value:false})]:[];}
 async function accept(next,{remote=false}={}){
  const token=generation,boundStore=store,identity=await boundStore.identity();if(token!==generation||boundStore!==store)return;if(next.some(r=>r.owner!==identity.owner))return;
  index(next,remote);
  if(remote){
   const attempts=new Set(),changed=apply(attempts);
   if(next.some(r=>r.discarded&&!notified.has(r.operationId))){
    for(const row of next)if(row.discarded)notified.add(row.operationId);
    onNotice('別端末で確定した学習設定を使用しました。変更したい場合はもう一度指定できます。');
   }
   if(changed)await onUpdate([...attempts]);
  }
 }
 const refresh=async()=>{const token=generation,boundStore=store,next=await boundStore.read();if(token===generation&&boundStore===store)await accept(next,{remote:true});};
 async function loadContexts(ids){
  const missing=ids.filter(id=>!rows.has('context--'+id));
  if(!missing.length)return;
  const token=generation,boundStore=store,next=await boundStore.readContexts(missing);
  if(token!==generation||boundStore!==store)return;
  // A newer local edit or remote delivery may have won while we were waiting.
  for(const row of next)if(!rows.has(row.id))rows.set(row.id,row);
 }
 async function backup(){
  const token=generation,boundStore=store,all=readable?await boundStore.read():[...rows.values()];
  if(token!==generation||boundStore!==store)throw Error('保存先が変わりました。もう一度書き出してください。');
  const byId=new Map(getState().attempts.map(a=>[a.id,a]));
  const documents=[];
  for(const {kind,payload} of all){
   if(kind==='context'&&!matches(payload,byId.get(payload.attemptId)))continue;
   documents.push({kind,payload});
  }
  return {format:'hitomon-learning-state',version:2,qualificationId:qualification.id,documents};
 }
 function validateBackup(value,attempts=null){
  if(!value)return;
  if(value.format!=='hitomon-learning-state'||value.version!==2||value.qualificationId!==qualification.id||!Array.isArray(value.documents)||value.documents.length>50000)throw new Error('学習設定のバックアップを確認できません。');
  const ids=new Set(),byId=attempts&&new Map(attempts.map(a=>[a.id,a]));
  for(const {kind,payload} of value.documents){
   const id=learningId(kind,payload);
   if(kind==='context'){
    if(!inScope(payload))throw new Error('再開範囲の分野・科目がこの資格に対応していません。');
    if(byId&&!matches(payload,byId.get(payload.attemptId)))throw new Error('再開範囲と問題が一致しません。');
   }
   if(ids.has(id))throw new Error('学習設定が重複しています。');
   ids.add(id);
  }
 }
 function restoreOperations(value,{mapping=new Map()}={}){validateBackup(value);return (value?.documents||[]).map(d=>{const p=structuredClone(d.payload);if(d.kind==='context'){if(mapping.size&&!mapping.has(p.attemptId))return null;p.attemptId=mapping.get(p.attemptId)||p.attemptId;}return operation(d.kind,p);}).filter(Boolean);}
 function hasContext(id){
  const row=rows.get('context--'+id);
  return !!row&&matches(row.payload,getState().attempts.find(a=>a.id===id));
 }
 function deferredIds(){
  const ids=[];
  for(const row of rows.values())if(row.kind==='deferred'&&row.payload.value)ids.push(row.payload.questionId);
  return ids;
 }
 return {bind,loadContexts,operation,contextOperation,clearDeferredOperations,accept,refresh,apply,store:()=>store,
  hasContext,deferredIds,hasQuestionSetting:(kind,id)=>rows.has(kind+'--'+id),
  onRows:next=>accept(next,{remote:true}),onStatus:show,status:()=>status,backup,validateBackup,restoreOperations};
}
