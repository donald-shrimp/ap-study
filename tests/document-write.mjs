import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {writeRecord} from '../src/sync/document-write.js';

function write(old,next){
 const ref={},tx={
  update:(r,value)=>({update:value}),
  set:(r,value)=>({set:value})
 };
 return writeRecord(tx,ref,old,next);
}

test('診断・模試・大問と通常学習で不変の教材を再送しない',()=>{
 for(const kind of ['diagnostic','mock','case','question']){
  const header=kind==='question'?{}:{kind};
  const fixed=kind==='question'?{kind,material:{text:'問題'},lesson:{text:'説明'}}:
   kind==='case'?{material:{items:[{id:'a',text:'本文'}]}}:{slots:[{record:{material:{id:'a'}}}]};
  const old={...header,revision:1,payload:{...fixed,...(kind==='question'?{response:{choiceIds:[]}}:{responses:{draft:'a'}})}};
  const next=structuredClone(old);next.revision++;
  if(kind==='question')next.payload.response.choiceIds.push('a');
  else next.payload.responses={'field.with.dot':null};
  const {update}=write(old,next);
  const field=kind==='question'?'response':'responses';
  assert.deepEqual(update,{...header,revision:2,['payload.'+field]:next.payload[field]});
  const restored=structuredClone(old);
  for(const [k,v] of Object.entries(update)){
   if(k.startsWith('payload.'))restored.payload[k.slice(8)]=v;else restored[k]=v;
  }
  assert.deepEqual(restored,next);
  assert.deepEqual(write(null,next),{set:next});
 }
});

test('教材改訂・項目欠落・未知の変更は全体をルール検証に渡し、変更を黙って捨てない',()=>{
 const old={kind:'mock',payload:{slots:[{a:1,b:2}],status:'in_progress'}};
 for(const payload of [{slots:[{a:2,b:2}],status:'in_progress'},{slots:old.payload.slots},{...old.payload,newField:true}]){
  const next={kind:'mock',payload};
  assert.deepEqual(write(old,next),{set:next});
 }
 const reordered={kind:'mock',payload:{slots:[{b:2,a:1}],status:'completed'}};
 assert.deepEqual(write(old,reordered),{update:{kind:'mock','payload.status':'completed'}});
});

test('各同期先のpayloadだけを自動インデックスから外し、差分取得用のupdatedAtを残す',()=>{
 const load=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
 const {fieldOverrides}=JSON.parse(load('firestore.indexes.json'));
 const collections=Array.from(load('firestore.rules').matchAll(/match \/users\/\{uid\}\/qualifications\/\{qualificationId\}\/(\w+V2)\//g),m=>m[1]);
 assert.equal(collections.length,6);
 const expected=collections.sort().map(collectionGroup=>({collectionGroup,fieldPath:'payload',indexes:[]}));
 assert.deepEqual(fieldOverrides.sort((a,b)=>a.collectionGroup.localeCompare(b.collectionGroup)),expected);
});
