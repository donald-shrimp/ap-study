import test from 'node:test';
import assert from 'node:assert/strict';
import {createLearningFeature} from '../src/features/learning.js';
import {makeState} from '../src/domain/study.js';
test('late metadata receive cannot cross an account binding boundary',async()=>{
 const previousDocument=globalThis.document;globalThis.document={getElementById:()=>null};
 try{
  let state=makeState(),hold=false,release,updates=0;
  const first={readSession:async()=>[],read:async()=>[],identity:async()=>{if(hold)await new Promise(resolve=>release=resolve);return {owner:'uid:first'};}};
  const second={readSession:async()=>[],read:async()=>[],identity:async()=>({owner:'uid:second'})};let storage=first;
  const feature=createLearningFeature({qualification:{id:'ap',topics:[],examParts:[]},getStore:()=>({learningStore:()=>storage}),getState:()=>state,onUpdate:()=>updates++,onNotice:()=>{}});
  await feature.bind();hold=true;
  const pending=feature.onRows([{id:'desk--q',kind:'desk',owner:'uid:first',payload:{questionId:'q',value:true}}]);
  storage=second;state=makeState();await feature.bind();release();await pending;
  assert.deepEqual(state.settings.deskQuestionIds,[]);assert.equal(updates,0);assert.deepEqual((await feature.backup()).documents,[]);
 }finally{globalThis.document=previousDocument;}
});

test('一括復元と書き出しは取り組みを一度ずつ索引化し、再同期で削除された設定を残さない',async()=>{
 const previousDocument=globalThis.document;globalThis.document={getElementById:()=>null};
 try{
  const state=makeState(),qualification={id:'ap',topics:[],examParts:[{id:'a'}]};
  const identity={owner:'uid:test'};
  const storage={readSession:async()=>[],read:async()=>[],identity:async()=>identity};
  const feature=createLearningFeature({qualification,getStore:()=>({learningStore:()=>storage}),getState:()=>state,onUpdate:()=>{},onNotice:()=>{}});
  await feature.bind();
  const additions=[];
  for(let i=0;i<200;i++){
   const a={id:'a-'+i,questionId:'q-'+i,questionSnapshot:{examPartId:'a'},entryMode:'all',practiceScope:{examPartId:'a'}};
   state.attempts.push(a);
   additions.push({...feature.contextOperation(a),...identity,localRevision:7});
  }
  storage.read=async()=>additions;
  await feature.accept(additions);
  assert.equal(feature.contextOperation(state.attempts[0]).expectedLocalRevision,7);
  const attempts=state.attempts;
  // A per-document scan of the history makes import and export quadratic.
  attempts.find=()=>assert.fail('linear lookup per context');
  const file=await feature.backup();
  assert.equal(file.documents.length,attempts.length);
  feature.validateBackup(file,attempts);
  assert.throws(()=>feature.validateBackup(file,attempts.slice(1)));
  const changed=structuredClone(file);
  changed.documents[0].payload.questionId='q-1';
  assert.throws(()=>feature.validateBackup(changed,attempts));
  storage.read=async()=>[];
  await feature.onRows([]);
  assert.deepEqual((await feature.backup()).documents,[]);
  assert.equal(feature.contextOperation(attempts[0]).expectedLocalRevision,0);
 }finally{globalThis.document=previousDocument;}
});

test('同期した設定は変更した取り組みだけを保存対象にし、同じ再送では保存しない',async()=>{
 const previousDocument=globalThis.document;globalThis.document={getElementById:()=>null};
 try{
  const identity={owner:'uid:test'},state=makeState(),saves=[];
  state.attempts=[{id:'1',questionId:'q'},{id:'2',questionId:'other'}];
  const storage={readSession:async()=>[],read:async()=>[],identity:async()=>identity};
  const feature=createLearningFeature({qualification:{id:'ap',topics:[]},getStore:()=>({learningStore:()=>storage}),getState:()=>state,onUpdate:attempts=>saves.push(attempts),onNotice:()=>{}});
  await feature.bind();
  const desk={...identity,id:'desk--q',kind:'desk',payload:{questionId:'q',value:true}};
  const deferred={...identity,id:'deferred--q',kind:'deferred',payload:{questionId:'q',value:true}};
  await feature.onRows([desk]);
  await feature.onRows([desk,deferred]);
  await feature.onRows([desk,deferred]);
  assert.deepEqual(saves,[[],[state.attempts[0]]]);
  assert.deepEqual(feature.deferredIds(),['q']);
 }finally{globalThis.document=previousDocument;}
});

test('起動時は中断と現在の設定だけを読み、遅着した履歴の設定で別の所有者や新しい版を上書きしない',async()=>{
 const previousDocument=globalThis.document;globalThis.document={getElementById:()=>null};
 try{
  const state=makeState(),qualification={id:'ap',topics:[],examParts:[{id:'a'}]};
  state.attempts=['old','current','open'].map(id=>({id,questionId:'q-'+id,questionSnapshot:{examPartId:'a'},
   entryMode:'all',practiceScope:{examPartId:'a'},status:id==='open'?'unanswered':'correct'}));
  state.currentId='current';
  const owner='uid:first';
  let release,ids,storage={
   identity:async()=>({owner}),readSession:async input=>{ids=input;return [];},
   readContexts:async input=>{assert.deepEqual(input,['old']);return new Promise(resolve=>release=resolve);}
  };
  const feature=createLearningFeature({qualification,getStore:()=>({learningStore:()=>storage}),getState:()=>state});
  await feature.bind();assert.deepEqual(ids,['current','open']);
  const old=state.attempts[0],row={...feature.contextOperation(old),owner,localRevision:3};
  storage.read=async()=>[row];
  assert.equal((await feature.backup()).documents.length,1);
  assert.equal(feature.hasContext(old.id),false);
  const late=feature.loadContexts([old.id]);
  await feature.accept([{...row,localRevision:4}]);release([row]);await late;
  assert.equal(feature.contextOperation(old).expectedLocalRevision,4);
  await feature.bind();
  const pending=feature.loadContexts([old.id]);
  storage={identity:async()=>({owner:'uid:other'}),readSession:async()=>[]};
  await feature.bind();release([row]);await pending;
  assert.equal(feature.hasContext(old.id),false);
  storage={readSession:async()=>{throw Error('database unavailable');}};
  await feature.bind();
  assert.deepEqual((await feature.backup()).documents,[]);
 }finally{globalThis.document=previousDocument;}
});
