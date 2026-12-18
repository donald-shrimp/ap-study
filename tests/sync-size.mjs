// Check published snapshots in both the local write shape and the cloud shape.
// Payload JSON is a regression metric, not a Firestore billing measurement.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createAttempt} from '../src/domain/study.js';
import {canUseQuestion,questionFamily} from '../src/domain/content-policy.js';
import {createDiagnostic,diagnosticPool,submitDiagnostic} from '../src/domain/diagnostic.js';
import {createMock} from '../src/domain/mock.js';
import {createCaseRun} from '../src/domain/case-study.js';
import {withAnswerSets} from '../src/domain/case-answer-set.js';
import {outgoingRecord,toRecord} from '../src/v2/records.js';
import {encodeResource} from '../src/v2/resources.js';
import {MAX_ATTEMPT_BYTES} from '../src/storage/attempt-table.js';
import {MAX_WORKSPACE_BYTES} from '../src/storage/workspace.js';

const root=new URL('../data/qualifications/',import.meta.url);
const read=url=>JSON.parse(readFileSync(url,'utf8'));
const bytes=value=>Buffer.byteLength(JSON.stringify(value));

for(const entry of read(new URL('catalog.json',root)).qualifications){
 test(entry.id+' 公開教材の学習記録が端末と同期のサイズ制限に収まる',t=>{
  const url=new URL(entry.url,root),q=read(url),load=pack=>read(new URL(pack.url,url));
  const questions=q.packs.flatMap(load),extras=q.assessment?load(q.assessment):[];
  const results={};
  function check(kind,id,local,payload,limit=MAX_WORKSPACE_BYTES){
   const length=bytes(payload);
   assert.ok(length<=limit&&bytes(local)<=limit,entry.id+'/'+kind+'/'+id+' exceeds '+limit+' bytes');
   const result=results[kind]??={count:0,max:0};
   result.count++;result.max=Math.max(result.max,length);
  }
  for(const question of questions.filter(q=>canUseQuestion(q,'practice'))){
   const payload=outgoingRecord(toRecord(createAttempt(question)));
   check('practice',question.id,payload,payload,MAX_ATTEMPT_BYTES);
  }
  function assess(kind,run){
   for(const {attempt:{questionSnapshot:item}} of run.slots){
    submitDiagnostic(run,item.type==='multipleChoice'?item.correctChoiceIds:item.correctChoiceId);
   }
   check(kind,run.mockSet?.id||run.size,run,encodeResource(kind,run));
  }
  if(q.diagnosticBlueprint){
   // Stress the size with large distinct families, independent of random draws.
   const candidates=diagnosticPool(questions,q,extras).map(item=>({
    item,length:bytes(toRecord(createAttempt(item,{diagnostic:true})))
   })).sort((a,b)=>b.length-a.length);
   const selected=new Map();
   for(const {item} of candidates){
    const family=questionFamily(item);
    if(!selected.has(family))selected.set(family,item);
    if(selected.size===q.diagnosticBlueprint.size)break;
   }
   assess('diagnostic',createDiagnostic([...selected.values()],q));
  }
  if(q.mockSets)for(const set of load(q.mockSets).sets.filter(s=>s.status==='ready')){
   assess('mock',createMock(set,extras,q));
  }
  if(q.cases){
   const revisions=q.cases.answerSets?load(q.cases.answerSets).revisions:{};
   for(const c of load(q.cases).cases.filter(c=>c.status==='reviewed')){
    const run=createCaseRun(withAnswerSets(c,revisions[c.id]));
    check('case',c.id,run,encodeResource('case',run));
   }
  }
  assert.ok(Object.keys(results).length);
  t.diagnostic(entry.id+' JSON bytes '+JSON.stringify(results));
 });
}
