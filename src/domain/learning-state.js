import {validExamScope} from './exam-sessions.js';
import {canUseQuestion} from './content-policy.js';
// Mutable preferences and resumption metadata stay outside immutable answers.
const identifier=v=>typeof v==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,99}$/.test(v);
const only=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).every(k=>keys.includes(k));
export const learningModes=['all','paperless','desk'];
function checkLearning(kind,p){
 const fail=()=>{throw new Error('学習設定の同期データを確認できません。');};
 if(['desk','deferred'].includes(kind)){
  if(!only(p,['questionId','value'])||!identifier(p.questionId)||typeof p.value!=='boolean')fail();
 }else if(kind==='context'){
  if(!only(p,['attemptId','questionId','entryMode','scope'])||!identifier(p.attemptId)||!identifier(p.questionId)||!learningModes.includes(p.entryMode))fail();
  const s=p.scope;
  if(!only(s,['intent','topicId','topicIds','examPartId','examPartIds','paperMode','returnView','returnRunId','examScope'])||!['normal','topic','review','direct'].includes(s.intent)||s.paperMode!==p.entryMode)fail();
  if(s.examScope!==undefined&&(!validExamScope(s.examScope,p.questionId)||s.intent!=='normal'||!s.examPartId))fail();
  for(const k of ['topicId','examPartId','returnRunId'])if(s[k]!==null&&!identifier(s[k]))fail();
  for(const k of ['topicIds','examPartIds'])if(!Array.isArray(s[k])||s[k].length>100||new Set(s[k]).size!==s[k].length||!s[k].every(identifier))fail();
  if(!['home','topics','review','history','materials','flashcards','study','diagnostic','diagnostics','planning'].includes(s.returnView))fail();
 }else fail();
}
export function validateLearning(kind,p){
 checkLearning(kind,p);
 return structuredClone(p);
}
export function learningId(kind,p){checkLearning(kind,p);return `${kind}--${kind==='context'?p.attemptId:p.questionId}`;}
export function contextPayload(a){
 const s=a.practiceScope;if(!s||a.diagnosticRunId||!canUseQuestion(a.questionSnapshot,'practice'))return null;
 const entryMode=a.entryMode||s.paperMode||'all';
 return validateLearning('context',{attemptId:a.id,questionId:a.questionId,entryMode,scope:{...(s.examScope?{examScope:s.examScope}:{}),intent:s.intent||'normal',topicId:s.topicId||null,topicIds:s.topicIds||[],examPartId:s.examPartId||null,examPartIds:s.examPartIds||[],paperMode:entryMode,returnView:s.returnView||'home',returnRunId:s.returnRunId||null}});
}
export function qualificationScopeCheck(qualification){
 if(!qualification)return ()=>true;
 const topics=new Set(qualification.topics.map(t=>t.id));
 const parts=new Set((qualification.examParts||[{id:qualification.defaultExamPartId||'objective'}]).map(p=>p.id));
 return ({scope:s})=>(!s.topicId||topics.has(s.topicId))&&s.topicIds.every(id=>topics.has(id))
  &&(!s.examPartId||parts.has(s.examPartId))&&s.examPartIds.every(id=>parts.has(id));
}
export function scopeBelongsToQualification(p,qualification){
 return qualificationScopeCheck(qualification)(p);
}
export function contextMatchesQuestion(p,q,qualification){
 if(!q)return !qualification;
 const s=p.scope,part=q.examPartId||qualification?.defaultExamPartId||'objective';
 return (!s.topicId||s.topicId===q.topicId)&&(!s.topicIds.length||s.topicIds.includes(q.topicId))&&(!s.examPartId||s.examPartId===part)&&(!s.examPartIds.length||s.examPartIds.includes(part));
}
// Scope objects from a session and from sync can have a different key order.
// Compare fields by name so a reload cannot turn every answer into a write.
const sameList=(a,b)=>Array.isArray(a)&&a.length===b.length&&b.every((v,i)=>a[i]===v);
function sameScope(a,b){
 return a&&Object.keys(a).length===Object.keys(b).length&&Object.keys(b).every(k=>
  k==='examScope'?sameScope(a[k],b[k]):Array.isArray(b[k])?sameList(a[k],b[k]):a[k]===b[k]);
}
export function applyLearning(state,documents,qualification=null,changedAttempts=null){
 const inScope=qualificationScopeCheck(qualification);
 let changed=false,byId,byQuestion;const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 for(const doc of documents){
  const p=doc.payload;try{checkLearning(doc.kind,p);}catch{continue;}if(doc.kind==='context'&&!inScope(p))continue;
  if(doc.kind==='desk'){
   const before=state.settings.deskQuestionIds,after=p.value?[...new Set([...before,p.questionId])]:before.filter(id=>id!==p.questionId);
   if(!same(before,after)){state.settings.deskQuestionIds=after;changed=true;}
  }else if(doc.kind==='deferred'){
   if(!byQuestion){
    byQuestion=new Map();
    for(const a of state.attempts){
     if(!byQuestion.has(a.questionId))byQuestion.set(a.questionId,[]);
     byQuestion.get(a.questionId).push(a);
    }
   }
   for(const a of byQuestion.get(p.questionId)||[])if(a.deferred!==p.value){a.deferred=p.value;changedAttempts?.add(a);changed=true;}
   const before=state.session.excludedQuestionIds||[],after=p.value?[...new Set([...before,p.questionId])]:before.filter(id=>id!==p.questionId);
   if(!same(before,after)){state.session.excludedQuestionIds=after;changed=true;}
  }else if(doc.kind==='context'){
   byId??=new Map(state.attempts.map(a=>[a.id,a]));
   const a=byId.get(p.attemptId);
   if(a&&a.questionId===p.questionId&&contextMatchesQuestion(p,a.questionSnapshot,qualification)&&!(state.view==='study'&&state.currentId===a.id)){
    if(a.entryMode!==p.entryMode||!sameScope(a.practiceScope,p.scope)){a.entryMode=p.entryMode;a.practiceScope=structuredClone(p.scope);changedAttempts?.add(a);changed=true;}
   }
  }
 }
 return changed;
}
