import {sameAnswerSet,practiceOutcome} from './answer-grading.js';
import {validateLegalContext} from './legal-context.js';
const clone=v=>JSON.parse(JSON.stringify(v));
const keys=(v,allowed)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).every(k=>allowed.includes(k));
const id=v=>typeof v==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,99}$/.test(v);

const lineage=['continuationOf','continuedAt','importedFrom'];
const context=['topicId','entryMode','practiceScope','deferred'];
const optional=(source,fields)=>Object.fromEntries(
 fields.filter(key=>source[key]!==undefined).map(key=>[key,clone(source[key])])
);

// Selection indexes belong to the current UI. Save only stable choice IDs.
export function questionData(a){
 const q=clone(a.questionSnapshot);
 if(q.type==='singleChoice')q.correctChoiceIds=[q.correctChoiceId];
 delete q.answer;
 delete q.correctChoiceId;
 const selected=a.selectedChoiceIds??(a.selectedChoiceId?[a.selectedChoiceId]:[]);
 return {
  id:a.id,qualificationId:a.qualificationId,examPartId:q.examPartId,kind:'question',
  questionId:a.questionId,questionVersion:a.questionVersion,contentRevision:a.contentRevision,
  material:q,lesson:clone(a.materialSnapshot),response:{choiceIds:clone(selected)},
  evaluation:a.completedAt?{
   source:'automatic',outcome:a.status,at:a.completedAt,hintsBeforeAnswer:a.hintsBeforeAnswer
  }:null,
  assistance:{hintCount:a.hintCount,hintEvents:clone(a.hintEvents),answerViewedBefore:a.answerViewedBefore},
  progress:{
   status:a.completedAt?'completed':a.status,confidence:a.confidence,scrollY:a.scrollY??0,
   readingNote:a.readingNote??'',topic:a.topic??null,...optional(a,context)
  },
  startedAt:a.startedAt,updatedAt:a.updatedAt,...optional(a,lineage)
 };
}

function freezeTree(value){
 if(value&&typeof value==='object'){
  for(const child of Object.values(value))freezeTree(child);
  Object.freeze(value);
 }
 return value;
}
function restoreEdition(r){
 const q=clone(r.material);
 if(q.type==='multipleChoice')q.answer=null;
 else{
  q.correctChoiceId=q.correctChoiceIds[0];
  q.answer=q.choices.findIndex(c=>c.id===q.correctChoiceId);
  delete q.correctChoiceIds;
 }
 return {questionSnapshot:q,materialSnapshot:clone(r.lesson)};
}

// Each local read has its own cache. Only the fixed edition is shared.
// Backup and transport callers still receive independently editable copies.
export function createQuestionRestorer(){
 const editions=new WeakMap();
 return r=>{
  validateQuestionData(r);
  let entry=editions.get(r.material);
  if(!entry||entry.lesson!==r.lesson){
   entry={lesson:r.lesson,edition:freezeTree(restoreEdition(r))};
   editions.set(r.material,entry);
  }
  return restoreResponse(r,entry.edition);
 };
}
export function restoreQuestion(r){
 validateQuestionData(r);
 return restoreResponse(r,restoreEdition(r));
}
function restoreResponse(r,{questionSnapshot:q,materialSnapshot}){
 const a={
  id:r.id,qualificationId:r.qualificationId,questionId:r.questionId,questionVersion:r.questionVersion,
  contentRevision:r.contentRevision,questionSnapshot:q,materialSnapshot,
  startedAt:r.startedAt,updatedAt:r.updatedAt,completedAt:r.evaluation?.at||null,
  hintsBeforeAnswer:r.evaluation?.hintsBeforeAnswer??null,selected:null,selectedChoiceId:null,
  ...clone(r.assistance),...clone(r.progress),...optional(r,lineage),
  status:r.evaluation?.outcome||r.progress.status
 };
 if(q.type==='multipleChoice'){
  a.selectedChoiceIds=clone(r.response.choiceIds);
 }else{
  if(r.response.choiceIds.length){
   a.selectedChoiceId=r.response.choiceIds[0];
   a.selected=q.choices.findIndex(c=>c.id===a.selectedChoiceId);
  }
 }
 return a;
}

export function validateQuestionData(r){
 const fail=()=>{throw Error('学習記録の内容を確認できません。現在の記録は変更していません。');};
 if(!keys(r,['id','qualificationId','examPartId','kind','questionId','questionVersion','contentRevision',
   'material','lesson','response','evaluation','assistance','progress','startedAt','updatedAt',...lineage])
   ||r.kind!=='question'||![r.id,r.qualificationId,r.examPartId,r.questionId].every(id))fail();
 const {material:q,progress:p,assistance:a,evaluation:e}=r;
 if(q?.id!==r.questionId||q.qualificationId!==r.qualificationId||q.examPartId!==r.examPartId
   ||q.version!==r.questionVersion||!['singleChoice','multipleChoice'].includes(q.type)
   ||'answer' in q||'correctChoiceId' in q||!Array.isArray(q.choices))fail();
 validateLegalContext(q);
 const ids=q.choices.map(c=>c.id),answer=q.correctChoiceIds,selected=r.response?.choiceIds;
 const subset=values=>Array.isArray(values)&&new Set(values).size===values.length&&values.every(v=>ids.includes(v));
 if(ids.length<2||ids.length>20||new Set(ids).size!==ids.length||!subset(answer)||!answer.length
   ||!keys(r.response,['choiceIds'])||!subset(selected)
   ||q.type==='singleChoice'&&(answer.length!==1||selected.length>1))fail();

 const date=value=>Number.isFinite(Date.parse(value));
 if(!date(r.startedAt)||!date(r.updatedAt)||!Array.isArray(r.lesson?.hints))fail();
 if(!keys(p,['status','confidence','scrollY','readingNote','topic',...context])
   ||!['in_progress','postponed','completed'].includes(p.status)||Boolean(e)!==(p.status==='completed')
   ||typeof p.confidence!=='boolean'||!Number.isFinite(p.scrollY)||p.scrollY<0
   ||typeof p.readingNote!=='string'||p.readingNote.length>200)fail();
 if(!keys(a,['hintCount','hintEvents','answerViewedBefore'])||typeof a.answerViewedBefore!=='boolean'
   ||!Number.isInteger(a.hintCount)||a.hintCount<0||a.hintCount>20||a.hintCount>r.lesson.hints.length
   ||!Array.isArray(a.hintEvents)||a.hintEvents.length!==a.hintCount)fail();
 for(const [i,event] of a.hintEvents.entries()){
  if(!keys(event,['step','at','phase'])||event.step!==i+1||!['before','after'].includes(event.phase)||!date(event.at))fail();
 }
 if(e!==null){
  if(!keys(e,['source','outcome','at','hintsBeforeAnswer'])||e.source!=='automatic'||!date(e.at)
    ||!Number.isInteger(e.hintsBeforeAnswer)||e.hintsBeforeAnswer<0||e.hintsBeforeAnswer>a.hintCount
    ||practiceOutcome(sameAnswerSet(selected,answer),e.hintsBeforeAnswer,a.answerViewedBefore)!==e.outcome
    ||e.outcome==='incorrect'&&!selected.length)fail();
 }
 return r;
}

// An edition is the entire frozen question and lesson. A personal edit may
// have the same question ID and public version as the published original.
export const materialKey=value=>JSON.stringify(value,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)
 ?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);

export function splitQuestion(attempt){
 const {material,lesson,progress,response,...facts}=questionData(attempt);
 const {scrollY,readingNote,status,confidence,...context}=progress;
 return {
  snapshot:{question:material,lesson,contentRevision:facts.contentRevision},
  record:{...facts,response:{values:response.choiceIds},status,confidence,context},
  position:{scrollY,readingNote}
 };
}

export function joinQuestion(record,snapshot,position){
 const {response,status,confidence,context,...facts}=record;
 if(!keys(snapshot,['question','lesson','contentRevision'])||snapshot.contentRevision!==facts.contentRevision
   ||!keys(response,['values'])||!keys(context,['topic','topicId','entryMode','practiceScope','deferred'])
   ||!keys(position,['scrollY','readingNote'])||['material','lesson','progress'].some(k=>Object.hasOwn(facts,k))){
  throw Error('教材と学習記録の対応を確認できません。現在の記録は変更していません。');
 }
 return {...facts,material:snapshot.question,lesson:snapshot.lesson,
  response:{choiceIds:response.values},progress:{...context,status,confidence,...position}};
}
