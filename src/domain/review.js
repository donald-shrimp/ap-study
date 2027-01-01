import {complete} from './study.js';
import {canUseQuestion} from './content-policy.js';
import {now} from '../utils.js';
import {dateInZone,addDays} from './planning.js';
const intervals=[3,7,21,45,90,180],spread=[1,2,4,9,18,30];
// Same-day retries cannot advance spacing. Spread cohorts deterministically.
function intervalDays(id,day,streak){
 if(!streak)return 1;
 const stage=Math.min(streak-1,intervals.length-1);
 let hash=2166136261;for(const c of `${id}:${day}:${stage}`)hash=Math.imul(hash^c.charCodeAt(0),16777619);
 return intervals[stage]+(hash>>>0)%(2*spread[stage]+1)-spread[stage];
}
export function createProgress(attempts,{timeZone='Asia/Tokyo'}={}) {
 const groups=new Map(),questionById=new Map(),stats=new Map(),prior=new Map();
 // An older answer can arrive after a newer one. Replay just the affected
 // questions in the same order as on a fresh load, including same-day lapses.
 function update(changes){
  const dirty=new Set();
  for(const a of changes){
   const before=questionById.get(a.id);
   if(before!==undefined){
    groups.get(before).delete(a.id);prior.delete(a.id);questionById.delete(a.id);dirty.add(before);
   }
   if(!complete(a)||a.diagnosticRunId||!canUseQuestion(a.questionSnapshot,'practice'))continue;
   if(!groups.has(a.questionId))groups.set(a.questionId,new Map());
   groups.get(a.questionId).set(a.id,a);questionById.set(a.id,a.questionId);dirty.add(a.questionId);
  }
  for(const id of dirty){
   const group=groups.get(id);
   if(!group.size){groups.delete(id);stats.delete(id);continue;}
   const successes=new Set();let previous,lastDay,blockedDay,days=0,reviewed=false;
   for(const a of [...group.values()].sort((a,b)=>Date.parse(a.completedAt)-Date.parse(b.completedAt)||a.id.localeCompare(b.id))){
    prior.set(a.id,previous);previous=a;
    const day=dateInZone(a.completedAt,timeZone);
    // Check the schedule before the first answer of this day replaced it.
    if(lastDay&&day!==lastDay)reviewed=day>=addDays(lastDay,intervalDays(id,lastDay,days));
    if(a.status!=='correct'||a.confidence){days=0;blockedDay=day;}
    else{
     successes.add(day);
     if(lastDay!==day&&blockedDay!==day)days++;
    }
    lastDay=day;
   }
   stats.set(id,{latest:previous,days,lastDay,successes:successes.size,reviewed});
  }
 }
 update(attempts);
 const latest=id=>stats.get(id)?.latest||null;
 const previousAttempt=a=>prior.get(a.id);
 function reviewInfo(q, today=now()) {
  const a=latest(q.id);if(!a)return null;
  const needs=a.status!=='correct'||a.confidence;
  const {successes,days:streak,lastDay:completedDay,reviewed}=stats.get(q.id);
  const days=intervalDays(q.id,completedDay,streak),date=dateInZone(today,timeZone);
  const dueDate=addDays(completedDay,days),due=new Date(dueDate+'T00:00:00Z');
  return {a,successes,streak,intervalDays:days,needs,due,dueDate,timeZone,isDue:date>=dueDate,reviewedToday:reviewed&&date===completedDay};
 }
 function improvement(a) {
  const previous=previousAttempt(a);if(!previous)return null;
  if(a.status==='correct'&&!a.confidence&&previous.status!=='correct') {
    return previous.status==='incorrect'?'不正解 → 自力で正解':previous.status==='revealed'?'解答確認 → 自力で正解':`ヒント${previous.hintsBeforeAnswer}つ → ヒントなしで正解`;
  }
  if(['correct','assisted'].includes(a.status)&&['correct','assisted'].includes(previous.status)&&a.hintsBeforeAnswer<previous.hintsBeforeAnswer) return `ヒント${previous.hintsBeforeAnswer}つ → ${a.hintsBeforeAnswer}つで正解`;
  return null;
}
 return {update,timeZone,latest,previousAttempt,reviewInfo,improvement};
}
