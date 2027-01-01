import {dateInZone,daysBetween,addDays,partOfAttempt} from './planning.js';
import {complete} from './study.js';
import {caseResult,SELF_OUTCOMES} from './case-study.js';
import {canUseQuestion} from './content-policy.js';

export function ordinaryRecords(attempts,qualification,partId){
 return attempts.filter(a=>!a.diagnosticRunId&&canUseQuestion(a.questionSnapshot,'practice')
  &&(!a.qualificationId||a.qualificationId===qualification.id)&&partOfAttempt(a,qualification)===partId);
}

// Limit time-zone conversion to recent completions on the start screen.
export function completedToday(records,timeZone,at=new Date()){
 const today=dateInZone(at,timeZone),cutoff=+new Date(at);
 return records.reduce((count,r)=>{
  if(!r.completedAt||r.diagnosticRunId)return count;
  const age=cutoff-Date.parse(r.completedAt);
  return count+Number(age>=0&&age<48*3600000&&dateInZone(r.completedAt,timeZone)===today);
 },0);
}

// Lifetime coverage counts distinct current materials. Volume counts completions,
// including repeated submissions and attempts on subsequently retired materials.
export function studyActivity({records,materials,timeZone,at=new Date(),unit='問',topicOf=m=>m.topicId}){
 const today=dateInZone(at,timeZone),cutoff=+new Date(at);
 const daily=new Map(),seen=new Set(),fields=new Map(),events=[];
 for(const record of records){
  if(record.diagnosticRunId||!(record.kind==='case'?record.progress.status==='completed':complete(record))
    ||!record.completedAt||!(Date.parse(record.completedAt)<=cutoff))continue;
  const id=record.caseId||record.questionId,day=dateInZone(record.completedAt,timeZone);
  seen.add(id);
  daily.set(day,(daily.get(day)||0)+1);
  events.push({id,day,record});
 }
 let done=0;
 for(const material of materials){
  const topicId=topicOf(material),row=fields.get(topicId)||{done:0,total:0};
  row.total++;
  if(seen.has(material.id)){row.done++;done++;}
  fields.set(topicId,row);
 }
 const monday=addDays(today,-((new Date(today).getUTCDay()+6)%7));
 const week=[...daily].reduce((sum,[day,n])=>sum+(day>=monday?n:0),0);
 return {today,monday,daily,week,events,fields,done,total:materials.length,unit};
}

function latestInWindow(activity,asOf){
 const latest=new Map();
 for(const {day,id,record} of activity.events){
  if(day>asOf||daysBetween(day,asOf)>=28)continue;
  const old=latest.get(id);
  if(!old||record.completedAt>old.completedAt||(record.completedAt===old.completedAt&&record.id>old.id))latest.set(id,record);
 }
 return latest;
}

function casePerformance(activity,topicOf,asOf){
 const latest=latestInWindow(activity,asOf);
 const empty=()=>({total:0,automatic:{count:0,correct:0},self:Object.fromEntries(Object.keys(SELF_OUTCOMES).map(key=>[key,0]))});
 const overall=empty(),fields=new Map();
 for(const run of latest.values()){
  const topic=topicOf(run.material),result=caseResult(run);
  if(!fields.has(topic))fields.set(topic,empty());
  for(const summary of [overall,fields.get(topic)]){
   summary.total++;
   summary.automatic.count+=result.automatic.count;
   summary.automatic.correct+=result.automatic.correct;
   for(const key of Object.keys(summary.self))summary.self[key]+=result.self[key];
  }
 }
 return {overall,fields};
}

export function recentWeeks({today,monday,daily}){
 return Array.from({length:6},(_,i)=>{
  const start=addDays(monday,(i-5)*7);
  const days=Array.from({length:7},(_,d)=>{
   const date=addDays(start,d);
   return {date,count:date>today?null:daily.get(date)||0};
  });
  return {start,days,total:days.reduce((n,day)=>n+(day.count||0),0)};
 });
}

// One gain per question. A later mistake or assisted answer supersedes a gain.
export function recoveredQuestions(activity){
 const incorrect=new Set(activity.events.filter(e=>e.record.status==='incorrect').map(e=>e.id));
 const latest=latestInWindow(activity,activity.today);
 return [...latest].filter(([id,record])=>incorrect.has(id)&&record.status==='correct').length;
}

export function caseTrend(activity,topicOf){
 return Array.from({length:6},(_,i)=>{
  const date=addDays(activity.today,(i-5)*7);
  return {date,...casePerformance(activity,topicOf,date)};
 });
}
