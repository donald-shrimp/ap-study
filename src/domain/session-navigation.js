import {attemptEntryMode} from './study-context.js';

// Navigation is a function of the activity. No DOM, storage or account access.
export function sessionRoute(kind) {
  switch (kind) {
    case 'practice':
    case 'case': return {view:'study', pause:'home'};
    case 'diagnostic': return {view:'diagnostic', pause:'diagnostics'};
    case 'mock': return {view:'diagnostic', pause:'mocks'};
    default: throw Error('学習の種類を確認できません。');
  }
}

// A plan can span several subjects. A single start stays on the selected one.
export function planScope(phase, examPartId, from) {
  if (!phase?.examPartIds.includes(examPartId)) {
    throw Error('この科目の現在の学習計画がありません。ホームから始められます。');
  }
  return {examPartId, topicIds:[...phase.focusTopicIds], ...(from==='planning'?{returnView:from}:{})};
}

export function isDailyReview(scope){
  return scope?.intent==='review'&&scope.returnView==='home'&&!scope.topicId;
}

// Finishing a scoped activity returns to its list. Pausing uses sessionRoute.
export function resultDestination(scope) {
  if (scope?.intent==='direct') return {view:'direct',source:scope.returnView};
  if (isDailyReview(scope)) return {view:'home'};
  if (scope?.intent==='review') return {view:'review',topicId:scope.topicId,examPartId:scope.examPartId};
  if (scope?.returnView==='planning') return {view:'planning'};
  if (scope?.examScope) return {view:'pack',packId:scope.examScope.examId};
  if (scope?.packId) return {view:'pack',packId:scope.packId};
  if (scope?.topicId) return {view:'topics'};
  return {view:'home'};
}

export function practiceScope(session, {qualification,partId}) {
  const topicId=session.topicId || qualification.topics.find(t=>t.name===session.topic)?.id || null;
  if ((session.examPartId && session.examPartId!==partId) ||
      (session.examPartIds?.length && !session.examPartIds.includes(partId))) {
    throw Error('この科目の学習範囲ではありません。');
  }
  return {...(session.examScope?{examScope:structuredClone(session.examScope)}:{}),topicId, topicIds:[...(session.topicIds||[])], examPartId:partId, examPartIds:[]};
}

export function practiceContext(session, target) {
  return {
    ...practiceScope(session,target), intent:session.intent||'normal',
    paperMode:session.paperMode||target.paperMode||'all',
    returnView:session.returnView||'home', returnRunId:session.returnRunId||null
  };
}

export function startPractice(target, options={}) {
  const scope=practiceContext(options,target);
  const topic=target.qualification.topics.find(t=>t.id===scope.topicId);
  if ((scope.topicId || options.topic) && !topic) throw Error('指定した分野が見つかりません。');
  return {
    ...scope, topic:topic?.name||null, intent:options.intent||(topic?'topic':'normal'),
    attemptIds:[], excludedQuestionIds:[],
    ...(options.intent==='direct' && options.returnSession ? {returnSession:structuredClone(options.returnSession)} : {})
  };
}

// returnView identifies which record returnRunId points to. Keep a tab-local
// snapshot for exact queue progress and a stable reference for later resumes.
export function directEntry({view,session,currentId,currentRunId}) {
  const link={intent:'direct',paperMode:'all',returnView:view};
  if (view==='diagnostic') return {...link,returnRunId:currentRunId};
  if (view!=='study') return link;
  if (session.intent==='direct') {
    return {...link,returnView:session.returnView,returnRunId:session.returnRunId,
      returnSession:session.returnSession};
  }
  return {...link,returnRunId:currentId,returnSession:session};
}

function belongsToTarget(attempt,{qualification,partId}) {
  return !attempt.diagnosticRunId && attempt.qualificationId===qualification.id &&
    (attempt.questionSnapshot.examPartId||qualification.defaultExamPartId)===partId;
}

function sameQueue(previous, current, id) {
  if (previous?.examScope?.examId!==current.examScope?.examId||!previous?.attemptIds.includes(id)) return false;
  return ['intent','topicId','examPartId','paperMode','returnView','returnRunId']
    .every(key=>(previous[key]??null)===(current[key]??null)) &&
    ['topicIds','examPartIds'].every(key=>{
      const ids=previous[key]||[];
      return ids.length===current[key].length && ids.every(value=>current[key].includes(value));
    });
}

export function resumePractice(target, attempt, previous) {
  if (!belongsToTarget(attempt,target)) {
    throw Error('この科目の学習記録ではありません。');
  }
  const scope=attempt.practiceScope || {topicId:attempt.topicId,topic:attempt.topic};
  const session=startPractice(target,{...scope,paperMode:target.paperMode});
  const topic=attempt.questionSnapshot.topicId;
  if ((session.topicId && session.topicId!==topic) || (session.topicIds.length && !session.topicIds.includes(topic))) {
    throw Error('記録された学習範囲にこの問題がありません。');
  }
  if (sameQueue(previous,session,attempt.id)) {
    session.attemptIds=[...previous.attemptIds];
    session.excludedQuestionIds=(previous.excludedQuestionIds||[]).filter(id=>id!==attempt.questionId);
    if (session.intent==='direct' && previous.returnSession) {
      session.returnSession=structuredClone(previous.returnSession);
    }
  } else {
    session.attemptIds=[attempt.id];
  }
  return session;
}

export function directDestination(session,attempts,target) {
  const view=session.returnView||'home';
  if (view==='diagnostic') return {view,runId:session.returnRunId};
  if (view!=='study') return {view};
  const origin=attempts.find(a=>a.id===session.returnRunId);
  if (!origin || origin.practiceScope?.intent==='direct' || !belongsToTarget(origin,target)) {
    return {view:'home'};
  }
  const prior=session.returnSession;
  const paperMode=attemptEntryMode(origin,prior);
  return {view,origin,session:resumePractice({...target,paperMode},origin,prior)};
}

export function activeTab(view,{record=false}={}){
 if(record||view==='history')return 'history';
 if(['home','study','planning','reflection'].includes(view))return 'home';
 return 'topics';
}
