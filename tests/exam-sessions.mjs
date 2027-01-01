import test from 'node:test';
import assert from 'node:assert/strict';
import {problemFeatures,examOverview,filterExam,examOrder,remainingExam,validExamScope,examMetadata} from '../src/domain/exam-sessions.js';
import {contextPayload,validateLearning} from '../src/domain/learning-state.js';
import {resumePractice,resultDestination} from '../src/domain/session-navigation.js';
import {studyQueue} from '../src/domain/study-queue.js';

const materials=['a','b','c','original'].map((id,i)=>({id,examPartId:'subject',topicId:i%2?'code':'data',chapter:'one',packId:'book',number:4-i}));
const exam={id:'fall',examPartId:'subject',label:'公開分',items:['a','b','c'].map((id,i)=>({id,number:i+7}))};
const qualification={id:'test',topics:[],examSessions:[exam,{...exam,examPartId:'other',items:[{id:'x',number:1}]}]};
const examScope={examId:'fall',itemIds:['a','b','c'],order:'number'};

test('分野、章、配信用のまとまりがあっても試験回は任意',()=>{
 const a=problemFeatures({},'subject',materials);
 assert.equal(a.sessions.length,0);
 assert.ok(a.fields&&a.search&&a.unseen);
 assert.equal(problemFeatures(qualification,'subject',[materials[3]]).sessions.length,0);
 assert.equal(problemFeatures(qualification,'subject',materials).sessions.length,1);
 assert.equal(problemFeatures(qualification,'other',materials).sessions.length,0);
 assert.deepEqual(examMetadata(qualification,'subject',examScope,'b'),{packLabel:'公開分',number:8});
});

test('進捗と絞り込みは回内に限定し、法令除外・中断・未保存を区別',()=>{
 const records=[{questionId:'a',status:'correct'},{questionId:'a',status:'incorrect'},
  {questionId:'b',status:'revealed',diagnosticRunId:'mock'},
  {questionId:'c',status:'postponed',practiceScope:{examScope}}];
 const data={sessions:[exam],materials,records,allowed:m=>m.id!=='b',usable:()=>false,topic:m=>m.topicId};
 const [row]=examOverview(data);
 assert.equal(row.done,1);assert.equal(row.excluded,1);assert.equal(row.paused.length,1);
 assert.equal(row.items[1].number,9);assert.equal(row.items[1].usable,false);
 assert.equal(filterExam(row,{unseen:true}).length,0);
 assert.equal(filterExam(row,{query:'問9',topic:'data'})[0].id,'c');
 assert.equal(examOverview({...data,allowed:()=>false})[0].items.length,0);
 assert.equal(examOverview({...data,allowed:()=>true})[0].items[1].attempted,false);
});

test('途中の番号から最後まで。絞った範囲と出題順を保存して復元する',()=>{
 const remaining=remainingExam(examScope,'b');
 const a={id:'run',questionId:'b',questionSnapshot:materials[1],qualificationId:'test',
  practiceScope:{examScope:remaining,examPartId:'subject'}};
 const p=contextPayload(a);
 const session=resumePractice({qualification,partId:'subject'},{...a,practiceScope:validateLearning('context',p).scope});
 assert.deepEqual(session.examScope.itemIds,['b','c']);
 assert.deepEqual(studyQueue(materials,{scope:session,visited:['b']}).map(m=>m.id),['c']);
 assert.deepEqual(studyQueue(materials,{scope:session,visited:['b','c']}),[]);
 assert.deepEqual(resultDestination(session),{view:'pack',packId:'fall'});
 assert.deepEqual(examOrder(qualification,'subject',{...remaining,itemIds:['c','original','b']}),['b','c']);
 assert.deepEqual(examOrder(qualification,'other',remaining),[]);
 assert.deepEqual(examOrder({},'subject',remaining),[]);
 assert.equal(validExamScope(remaining,'a'),false);
 assert.throws(()=>validateLearning('context',{...p,questionId:'a'}));
 assert.throws(()=>remainingExam(remaining,'original'));
 assert.deepEqual(remainingExam({...examScope,order:'recommended'},'b').itemIds,['b','a','c']);
});
