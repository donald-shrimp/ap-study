import {queueEntry} from './study-queue.js';
import {chosenIds} from './question-format.js';
import {canUseQuestion} from './content-policy.js';
import {complete} from './study.js';
import {practicePool,selectPractice} from './practice.js';
export function chooseNextAction({qualification,questions,attempts,reviewInfo,available=()=>true,practiceAllowed=()=>true,paperless=false,ignorePaused=false,online=true,resumeAllowed=()=>true,scope={},intent='normal',excludedQuestionIds=[]}){
 const pool=practicePool({qualification,questions,scope,available,practiceAllowed}),byId=new Map(pool.map(q=>[q.id,q]));
 const continued=new Set(attempts.map(a=>a.continuationOf).filter(Boolean));
 const pending=attempts.filter(a=>!complete(a)&&!a.deferred&&!excludedQuestionIds.includes(a.questionId)&&a.practiceScope?.intent!=='direct'&&!a.diagnosticRunId&&canUseQuestion(a.questionSnapshot,'practice')&&!continued.has(a.id)&&(!a.qualificationId||a.qualificationId===qualification.id)&&byId.has(a.questionId)&&resumeAllowed(a));
 const paused=!ignorePaused && queueEntry(pool,pending,{materialId:a=>a.questionId,policy:scope.order==='number'?'in-order':'resume-latest'})?.pending;
 if(paused)return {kind:'resume',attemptId:paused.id,questionId:paused.questionId,topicId:byId.get(paused.questionId).topicId,reasonCode:'paused',reason:`ヒント ${paused.hintCount}まで · ${!chosenIds(paused,paused.questionSnapshot||byId.get(paused.questionId)).length?'回答未確定':'回答候補を保存済み'}`,scope:paused.practiceScope||{topicId:paused.topicId||null,examPartId:byId.get(paused.questionId).examPartId||qualification.defaultExamPartId}};
 const result=selectPractice({qualification,questions,attempts,reviewInfo,scope,available,practiceAllowed,intent,excludedQuestionIds});
 if(!pool.length)return {...result,reasonCode:'no_content',reason:paperless?(online?'紙・ペンなしで選べる問題がありません。すべてに切り替えるか、単語帳を使えます。':'紙・ペンなしで選べる保存済みの問題がありません。すべてに切り替えるか、保存済みの単語帳を使えます。'):online?'この資格には利用できる問題がありません。':'保存済みの問題がありません。'};
 return result;
}

// A field entrance resumes only an explicitly scoped ordinary field session.
// A question in this field, started elsewhere, must not carry a broader scope in.
export function chooseFieldAction(options){
 const {topicId,examPartId=null,paperMode='all',entryModeFor=a=>a.entryMode||a.practiceScope?.paperMode||'all'}=options;
 return chooseNextAction({...options,scope:{topicId,examPartId},intent:'topic',
  resumeAllowed:a=>{
   const saved=a.practiceScope;
   return saved?.intent==='topic'&&saved.topicId===topicId
    &&!(saved.topicIds?.length)&&!(saved.examPartIds?.length)
    &&(saved.examPartId||null)===examPartId
    &&entryModeFor(a)===paperMode;
  }});
}
