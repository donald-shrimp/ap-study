import {examOrder} from './exam-sessions.js';
import {canUseQuestion} from './content-policy.js';
import {complete} from './study.js';
import {examPartsFor} from './planning.js';
import {studyQueue,queueEntry} from './study-queue.js';
export function practicePool({qualification,questions,scope={},available=()=>true,practiceAllowed=()=>true}){
 const parts=new Set(examPartsFor(qualification).filter(p=>p.practiceAvailable).map(p=>p.id));
 const defaultExamPartId=qualification.defaultExamPartId||'objective';
 if(scope.examScope)scope={...scope,examScope:{...scope.examScope,itemIds:examOrder(qualification,scope.examPartId,scope.examScope)}};
 return studyQueue(questions,{
  scope,defaultExamPartId,available,
  allowed:q=>canUseQuestion(q,'practice')&&(!q.qualificationId||q.qualificationId===qualification.id)
    &&parts.has(q.examPartId||defaultExamPartId)&&practiceAllowed(q)
 });
}
const hash=text=>{let n=2166136261;for(const c of text)n=Math.imul(n^c.charCodeAt(0),16777619);return n>>>0;};
// Recommendations are separate from explicit restrictions. Identical inputs
// select the same candidate, both at entry and at the next question.
export function selectPractice({qualification,questions,attempts=[],reviewInfo,scope={},available=()=>true,practiceAllowed=()=>true,excludedQuestionIds=[],visitedQuestionIds=[],intent='normal'}){
 if(scope.examScope)scope={...scope,order:scope.examScope.order};
 const pool=practicePool({qualification,questions,scope,available,practiceAllowed});
 const rows=attempts.filter(a=>(!a.qualificationId||a.qualificationId===qualification.id)&&!a.diagnosticRunId&&canUseQuestion(a.questionSnapshot,'practice'));
 const continued=new Set(rows.map(a=>a.continuationOf).filter(Boolean));
 const latestCompleted=new Map();for(const a of rows.filter(complete))if(!latestCompleted.has(a.questionId)||a.completedAt>latestCompleted.get(a.questionId))latestCompleted.set(a.questionId,a.completedAt);
 const deferred=new Set(rows.filter(a=>!complete(a)&&!continued.has(a.id)&&a.deferred&&(!latestCompleted.has(a.questionId)||latestCompleted.get(a.questionId)<a.updatedAt)).map(a=>a.questionId));
 const excluded=new Set([...excludedQuestionIds,...deferred]);
 const cached=new Map(pool.map(q=>[q.id,reviewInfo(q)])),info=q=>cached.get(q.id);
 const candidates=pool.filter(q=>!excluded.has(q.id)&&!visitedQuestionIds.includes(q.id)&&(intent!=='review'||info(q)?.needs||info(q)?.isDue));
 const pending=rows.filter(a=>!complete(a)&&!continued.has(a.id));
 if(!candidates.length)return {kind:'unavailable',reasonCode:'no_candidates',reason:intent==='review'?'この範囲の復習はここまでです。':'この範囲には次に解ける問題がありません。先送りした問題は「解き直し」から再開できます。',pool};
 const byId=new Map(questions.map(q=>[q.id,q]));
 const recent=rows.slice().sort((a,b)=>String(b.startedAt).localeCompare(String(a.startedAt))||b.id.localeCompare(a.id)).slice(0,20);
 const topicCount=new Map(),packCount=new Map(),lastSeen=new Map();
 for(const a of recent){const q=byId.get(a.questionId)||a.questionSnapshot;if(!q)continue;topicCount.set(q.topicId,(topicCount.get(q.topicId)||0)+1);packCount.set(q.packId,(packCount.get(q.packId)||0)+1);if(!lastSeen.has(q.id))lastSeen.set(q.id,a.startedAt);}
 // Reserve two new questions per review while both kinds are available.
 // Reconstruct first encounters from existing records, so opening a new session
 // or another device cannot reset the mix. Explicit review/direct work doesn't
 // consume the ordinary recommendation slots; neither do other parts/scopes.
 const poolIds=new Set(pool.map(q=>q.id)),seen=new Set(),mix=[];
 for(const a of rows.filter(complete).slice().sort((a,b)=>String(a.completedAt).localeCompare(String(b.completedAt))||a.id.localeCompare(b.id))){
  const fresh=!seen.has(a.questionId);seen.add(a.questionId);
  if(poolIds.has(a.questionId)&&!['review','direct'].includes(a.practiceScope?.intent))mix.push(fresh);
 }
 const preferNew=intent!=='review'&&!(mix.length>=2&&mix.slice(-2).every(Boolean));
 const category=q=>{const i=info(q);return i?.isDue?'due':!i?'new':i.needs?'needs':'recheck';};
 const order=preferNew?['new','due','needs','recheck']:['due','new','needs','recheck'];
 const rank=q=>order.indexOf(category(q));
 const seed=recent[0]?.id||qualification.id;
 if(scope.order!=='number')candidates.sort((a,b)=>{
  const ra=rank(a),rb=rank(b),ia=info(a),ib=info(b);
  return ra-rb||(category(a)==='due'&&category(b)==='due'?ia.due-ib.due:category(a)==='recheck'&&category(b)==='recheck'?Date.parse(ia.a.completedAt)-Date.parse(ib.a.completedAt):0)||(topicCount.get(a.topicId)||0)-(topicCount.get(b.topicId)||0)||(packCount.get(a.packId)||0)-(packCount.get(b.packId)||0)||String(lastSeen.get(a.id)||'').localeCompare(String(lastSeen.get(b.id)||''))||hash(seed+':'+a.id)-hash(seed+':'+b.id)||a.id.localeCompare(b.id);
 });
 const {item:q}=queueEntry(candidates,pending,{
  materialId:a=>a.questionId,policy:scope.order==='number'?'in-order':'prefer-unpaused'
 });
 const reasonCode=category(q);
 const reasons={due:'復習日が来た問題です。',new:'まだ回答していない問題です。',needs:'前に解いた問題をもう一度確認します。',recheck:'前に解いた問題を再確認します。'};
 return {kind:'question',questionId:q.id,topicId:q.topicId,scope:{topicId:scope.topicId||null,topicIds:scope.topicIds||[],examPartId:scope.examPartId||null,examPartIds:scope.examPartIds||[],...(scope.packId?{packId:scope.packId}:{}),...(scope.order?{order:scope.order}:{})},reasonCode,reason:reasons[reasonCode],pool};
}
