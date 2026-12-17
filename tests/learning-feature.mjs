import test from 'node:test';
import assert from 'node:assert/strict';
import {createLearningFeature} from '../src/features/learning.js';
import {makeState} from '../src/domain/study.js';
test('late metadata receive cannot cross an account binding boundary',async()=>{
 const previousDocument=globalThis.document;globalThis.document={getElementById:()=>null};
 try{
  let state=makeState(),hold=false,release,updates=0;
  const first={read:async()=>[],identity:async()=>{if(hold)await new Promise(resolve=>release=resolve);return {owner:'uid:first'};}};
  const second={read:async()=>[],identity:async()=>({owner:'uid:second'})};let storage=first;
  const feature=createLearningFeature({qualification:{id:'ap',topics:[],examParts:[]},getStore:()=>({learningStore:()=>storage}),getState:()=>state,onUpdate:()=>updates++,onNotice:()=>{}});
  await feature.bind();hold=true;
  const pending=feature.onRows([{id:'desk--q',kind:'desk',owner:'uid:first',payload:{questionId:'q',value:true}}]);
  storage=second;state=makeState();await feature.bind();release();await pending;
  assert.deepEqual(state.settings.deskQuestionIds,[]);assert.equal(updates,0);assert.deepEqual(feature.backup().documents,[]);
 }finally{globalThis.document=previousDocument;}
});

test('一括復元と書き出しは取り組みを一度ずつ索引化し、再同期で削除された設定を残さない',async()=>{
 const previousDocument=globalThis.document;globalThis.document={getElementById:()=>null};
 try{
  const state=makeState(),qualification={id:'ap',topics:[],examParts:[{id:'a'}]};
  const identity={owner:'uid:test'};
  const storage={read:async()=>[],identity:async()=>identity};
  const feature=createLearningFeature({qualification,getStore:()=>({learningStore:()=>storage}),getState:()=>state,onUpdate:()=>{},onNotice:()=>{}});
  await feature.bind();
  const additions=[];
  for(let i=0;i<200;i++){
   const a={id:'a-'+i,questionId:'q-'+i,questionSnapshot:{examPartId:'a'},entryMode:'all',practiceScope:{examPartId:'a'}};
   state.attempts.push(a);
   additions.push({...feature.contextOperation(a),...identity,localRevision:7});
  }
  await feature.accept(additions);
  assert.equal(feature.contextOperation(state.attempts[0]).expectedLocalRevision,7);
  const attempts=state.attempts;
  // A per-document scan of the history makes import and export quadratic.
  attempts.find=()=>assert.fail('linear lookup per context');
  const file=feature.backup();
  assert.equal(file.documents.length,attempts.length);
  feature.validateBackup(file,attempts);
  assert.throws(()=>feature.validateBackup(file,attempts.slice(1)));
  const changed=structuredClone(file);
  changed.documents[0].payload.questionId='q-1';
  assert.throws(()=>feature.validateBackup(changed,attempts));
  await feature.onRows([]);
  assert.deepEqual(feature.backup().documents,[]);
  assert.equal(feature.contextOperation(attempts[0]).expectedLocalRevision,0);
 }finally{globalThis.document=previousDocument;}
});

test('同期した設定は変更した取り組みだけを保存対象にし、同じ再送では保存しない',async()=>{
 const previousDocument=globalThis.document;globalThis.document={getElementById:()=>null};
 try{
  const identity={owner:'uid:test'},state=makeState(),saves=[];
  state.attempts=[{id:'1',questionId:'q'},{id:'2',questionId:'other'}];
  const storage={read:async()=>[],identity:async()=>identity};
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
