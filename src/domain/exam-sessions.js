import {complete} from './study.js';
// Delivery packs and exam sessions are independent. Scope every lookup to one subject.
export function examSessions(qualification,partId){
 return (qualification.examSessions||[]).filter(e=>e.examPartId===partId&&e.items.length)
  .sort((a,b)=>b.order-a.order);
}

export function problemFeatures(qualification,partId,materials,{pending=false,completed=false,cards=false,assessments=[]}={}){
 const ids=new Set(materials.map(m=>m.id));
 const sessions=examSessions(qualification,partId).filter(e=>e.items.some(i=>ids.has(i.id)));
 return {sessions,search:ids.size>0,unseen:ids.size>0,fields:materials.some(m=>m.caseTopicId||m.topicId),
  pending,completed,cards:cards&&!!qualification.flashcards?.count,assessments};
}

export function examOverview({sessions,materials,records,allowed,usable,topic}){
 const byId=new Map(materials.map(m=>[m.id,m]));
 const completed=new Set(),attempted=new Set(),pending=new Map();
 const continued=new Set(records.map(r=>r.continuationOf).filter(Boolean));
 for(const r of records){
  if(r.diagnosticRunId||continued.has(r.id))continue;
  const id=r.questionId||r.caseId;
  attempted.add(id);
  if(r.progress?r.progress.status==='completed':complete(r))completed.add(id);
  else if((r.examScope||r.practiceScope?.examScope)&&(!pending.has(id)||pending.get(id).updatedAt<r.updatedAt))pending.set(id,r);
 }
 return sessions.map(exam=>{
  const items=[];
  let excluded=0,missing=0;
  for(const item of exam.items){
   const material=byId.get(item.id);
   if(!material){missing++;continue;}
   if(!allowed(material)){excluded++;continue;}
   const record=pending.get(item.id);
   const resume=(record?.examScope||record?.practiceScope?.examScope)?.examId===exam.id?record:null;
   items.push({...item,material,topic:topic(material),usable:usable(material),
    attempted:attempted.has(item.id),done:completed.has(item.id),resume});
  }
  const paused=items.filter(i=>i.resume).sort((a,b)=>b.resume.updatedAt.localeCompare(a.resume.updatedAt));
  return {...exam,items,excluded,partial:exam.partial||missing>0,paused,done:items.filter(i=>i.done).length};
 });
}

export function filterExam(exam,{query='',topic='',unseen=false}={},matches=()=>true){
 const words=query.trim().toLocaleLowerCase().split(/\s+/);
 return exam.items.filter(i=>{
  if(!matches(i.material)||topic&&topic!==i.topic||unseen&&i.attempted)return false;
  const m=i.material;
  const text=['問'+i.number,m.title,i.topic,m.concept,m.searchText,m.stem,m.body].join(' ').toLocaleLowerCase();
  return words.every(word=>text.includes(word));
 });
}

export function validExamScope(scope,materialId){
 const safe=value=>typeof value==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,99}$/.test(value);
 if(!scope||typeof scope!=='object'||Array.isArray(scope))return false;
 const {examId,order,itemIds}=scope;
 return Object.keys(scope).every(k=>['examId','order','itemIds'].includes(k))&&safe(examId)
  &&['number','recommended'].includes(order)&&Array.isArray(itemIds)&&itemIds.length>0&&itemIds.length<=10000
  &&itemIds.every(safe)&&new Set(itemIds).size===itemIds.length&&(!materialId||itemIds.includes(materialId));
}

// Store the remaining selection so that a resume does not depend on transient
// search text, a changed "unseen" filter, or another device's local history.
export function remainingExam(scope,id){
 const index=scope.itemIds.indexOf(id);
 if(index<0)throw Error('この試験回の範囲に問題がありません。');
 const itemIds=scope.order==='number'?scope.itemIds.slice(index):[id,...scope.itemIds.filter(v=>v!==id)];
 return {...scope,itemIds};
}

export function examMetadata(qualification,partId,scope,id){
 if(!scope)return null;
 const exam=examSessions(qualification,partId).find(e=>e.id===scope.examId);
 const item=exam?.items.find(i=>i.id===id);
 return item?{packLabel:exam.label,number:item.number}:null;
}

export function sameExamSelection(a,b){
 return !!a&&!!b&&a.examId===b.examId&&a.order===b.order&&a.itemIds.length===b.itemIds.length
  &&a.itemIds.every((id,i)=>id===b.itemIds[i]);
}

export function examOrder(qualification,partId,scope){
 const exam=examSessions(qualification,partId).find(e=>e.id===scope.examId);
 const selected=new Set(scope.itemIds);
 return (exam?.items||[]).filter(i=>selected.has(i.id)).map(i=>i.id);
}
