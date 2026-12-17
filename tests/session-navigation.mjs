import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sessionRoute, resultDestination, planScope, practiceContext, startPractice,
  resumePractice, directEntry, directDestination
} from '../src/domain/session-navigation.js';
import {attemptEntryMode} from '../src/domain/study-context.js';
import {contextPayload} from '../src/domain/learning-state.js';

const qualification={id:'sample',defaultExamPartId:'a',topics:[{id:'db',name:'DB'},{id:'network',name:'NW'}]};
const target={qualification,partId:'a',paperMode:'paperless'};
function attempt(id,session){
  return {id,qualificationId:'sample',questionId:'q-'+id,entryMode:session.paperMode,
    practiceScope:practiceContext(session,target),questionSnapshot:{examPartId:'a',topicId:'db'}};
}

test('practice and cases pause at home, while each assessment returns to its own list',()=>{
  assert.deepEqual(sessionRoute('practice'),sessionRoute('case'));
  assert.equal(sessionRoute('practice').pause,'home');
  assert.equal(sessionRoute('diagnostic').pause,'diagnostics');
  assert.equal(sessionRoute('mock').pause,'mocks');
  assert.equal(sessionRoute('mock').view,sessionRoute('diagnostic').view);
  assert.throws(()=>sessionRoute('planning'));
});

test('a plan freezes focus topics for one selected part and rejects stale starts',()=>{
  const phase={examPartIds:['a','b'],focusTopicIds:['db','network']};
  const scope=planScope(phase,'a');
  const session=startPractice(target,{...scope,intent:'topic'});
  phase.focusTopicIds.pop();
  scope.topicIds.pop();
  const saved=attempt('one',session);
  session.topicIds.pop();
  assert.deepEqual(saved.practiceScope.topicIds,['db','network']);
  assert.equal(saved.practiceScope.examPartId,'a');
  assert.deepEqual(saved.practiceScope.examPartIds,[]);
  assert.throws(()=>planScope(null,'a'));
  assert.throws(()=>planScope(phase,'unknown'));
  assert.throws(()=>startPractice(target,planScope(phase,'b')));
});

test('resume retains the original review scope without mutating the active queue',()=>{
  const session=startPractice(target,{intent:'review',topicId:'db',returnView:'review'});
  session.attemptIds.push('one','two');
  session.excludedQuestionIds.push('q-one','q-two');
  const saved=attempt('two',session);
  const resumed=resumePractice(target,saved,session);
  assert.equal(resumed.topic,'DB');
  assert.equal(resumed.returnView,'review');
  assert.deepEqual(resumed.excludedQuestionIds,['q-one']);
  assert.deepEqual(resumed.attemptIds,['one','two']);
  resumed.attemptIds.push('three');
  assert.deepEqual(session.attemptIds,['one','two']);
  assert.deepEqual(session.excludedQuestionIds,['q-one','q-two']);
  const other=resumePractice(target,saved,{...session,returnView:'history'});
  assert.deepEqual(other.attemptIds,['two']);
  assert.deepEqual(other.excludedQuestionIds,[]);
  assert.equal(attemptEntryMode({...saved,entryMode:undefined},{attemptIds:[],paperMode:'desk'}),'paperless');
});

test('a linked question has one origin, including after reload and an intervening session',()=>{
  const original=startPractice(target,{topicId:'db',returnView:'topics'});
  original.attemptIds.push('first','origin');
  const origin=attempt('origin',original);
  const direct=startPractice(target,directEntry({view:'study',session:original,currentId:'origin',currentRunId:'stale'}));
  const nested=startPractice(target,directEntry({view:'study',session:direct,currentId:'intermediate'}));
  nested.attemptIds.push('linked');
  const linked=attempt('linked',nested);
  const {scope}=contextPayload(linked);
  assert.equal(scope.returnRunId,'origin');
  assert.equal(scope.returnSession,undefined);
  const active=resumePractice({...target,paperMode:'all'},linked,nested);
  const exact=directDestination(active,[origin,linked],target);
  assert.deepEqual(exact.session.attemptIds,['first','origin']);
  const restored=resumePractice({...target,paperMode:'all'},{...linked,practiceScope:scope},startPractice(target));
  const recovered=directDestination(restored,[origin,linked],target);
  assert.equal(recovered.session.topicId,'db');
  assert.equal(recovered.session.paperMode,'paperless');
  assert.deepEqual(recovered.session.attemptIds,['origin']);
  assert.deepEqual(directDestination(restored,[linked],target),{view:'home'});
  assert.deepEqual(directDestination(restored,[origin],{...target,partId:'b'}),{view:'home'});
});

test('only assessment results carry an assessment id into a direct question',()=>{
  for(const view of ['materials','flashcards','history','diagnostic']){
    const session=startPractice(target,directEntry({view,currentRunId:'run'}));
    const result=directDestination(session,[],target);
    assert.deepEqual(result,view==='diagnostic'?{view,runId:'run'}:{view});
    assert.equal(session.returnRunId,view==='diagnostic'?'run':null);
  }
});

test('other subjects, qualifications and assessment results never start ordinary practice',()=>{
  const a=attempt('record',startPractice(target));
  for(const changes of [{qualificationId:'elsewhere'},{questionSnapshot:{examPartId:'b'}},{diagnosticRunId:'run'}]){
    assert.throws(()=>resumePractice(target,{...a,...changes}));
  }
});

test('result exits preserve review filters, plan origin, fields and the selected exam',()=>{
  const phase={examPartIds:['a','b'],focusTopicIds:['db']};
  for (const partId of phase.examPartIds) {
    assert.deepEqual(resultDestination(planScope(phase,partId,'planning')),{view:'planning'});
    assert.deepEqual(resultDestination(planScope(phase,partId,'home')),{view:'home'});
  }
  assert.deepEqual(resultDestination({topicId:'db'}),{view:'topics'});
  assert.deepEqual(resultDestination({packId:'2026'}),{view:'pack',packId:'2026'});
  assert.deepEqual(resultDestination({intent:'review',topicId:'db',examPartId:'a'}),
    {view:'review',topicId:'db',examPartId:'a'});
});
