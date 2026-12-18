import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createAttempt,makeState,openHint,selectAnswer,toggleChoice,gradeAttempt,finalizeAttempt} from '../src/domain/study.js';
import {createDiagnostic,submitDiagnostic} from '../src/domain/diagnostic.js';
import {createMock} from '../src/domain/mock.js';
import {createCaseRun,setCaseResponse} from '../src/domain/case-study.js';
import {encodeState,decodeState} from '../src/storage/backup.js';
import {convertBackup} from '../tools/convert-study-backup.mjs';
import {convertStudyV3} from '../tools/convert-study-v3.mjs';
import {encodeState as writeV2} from '../tools/study-backup-v2.mjs';

const read=path=>JSON.parse(readFileSync(new URL('../'+path,import.meta.url),'utf8'));
const q=read('data/qualifications/ap/manifest.json');
const questions=q.packs.flatMap(pack=>read('data/qualifications/ap/'+pack.url));
const copy=value=>JSON.parse(JSON.stringify(value));
function sample(){
 const a=createAttempt(questions[0]),b=createAttempt(questions[0]);
 openHint(a);selectAnswer(a,a.questionSnapshot.answer);finalizeAttempt(a,gradeAttempt(a));
 b.scrollY=123;b.readingNote='参照箇所';b.entryMode='desk';b.practiceScope={intent:'normal',paperMode:'desk'};
 const run=createDiagnostic(questions.slice(0,30),q);
 submitDiagnostic(run,null);
 submitDiagnostic(run,run.slots[1].attempt.questionSnapshot.correctChoiceId);
 run.currentChoiceId=run.slots[2].attempt.questionSnapshot.correctChoiceId;
 const written=createCaseRun(read('content/ap/written-cases.json')[0]);
 return {...makeState(),attempts:[a,b],view:'study',currentId:b.id,session:{attemptIds:[a.id,b.id],topic:null},
  workspaceBackup:{format:'hitomon-workspace-backup',version:2,qualificationId:q.id,plan:null,runs:[run],planRevisions:[]},
  learningBackup:{format:'hitomon-learning-state',version:2,qualificationId:q.id,documents:[]},
  writtenBackup:{format:'hitomon-case-backup',version:2,qualificationId:q.id,runs:[written],activeRunId:written.id}};
}
test('通常学習と診断で教材を共有し、解答・支援・表示位置と個人編集は分離する',()=>{
 const s=sample(),edited=createAttempt(questions[0]);
 edited.materialSnapshot.summary+='個人編集';
 s.attempts.push(edited);
 const file=copy(encodeState(s,q.id));
 assert.equal(file.materials.length,31);
 const [a,b,c]=file.records;
 assert.equal(a.materialIndex,b.materialIndex);
 assert.notEqual(c.materialIndex,a.materialIndex);
 assert.equal(file.workspaceBackup.runs[0].slots[0].record.materialIndex,a.materialIndex);
 assert.deepEqual(file.checkpoint.positions,[{attemptId:b.id,scrollY:123,readingNote:'参照箇所'}]);
 assert.ok(!('scrollY' in b.context)&&!('lesson' in a));
 const restored=decodeState(file,q.id);
 assert.deepEqual(restored,copy(s));
 restored.attempts[0].materialSnapshot.summary='変更';
 assert.equal(restored.attempts[1].materialSnapshot.summary,s.attempts[1].materialSnapshot.summary);
});
test('v3は別資格、重複、未知の参照先、異なる教材版と評価の改変を拒否する',()=>{
 const file=copy(encodeState(sample(),q.id));
 assert.throws(()=>decodeState(file,'fp2'));
 for(const change of [
  f=>f.records.push(f.records[0]),f=>f.records[0].materialIndex=99,
  f=>f.records[0].contentRevision='altered',f=>f.records[0].questionVersion++,
  f=>f.records[0].evaluation.outcome='incorrect',f=>f.records[0].response.values=['missing'],
  f=>f.checkpoint.positions.push(f.checkpoint.positions[0]),f=>f.checkpoint.positions[0].attemptId='missing',
  f=>f.workspaceBackup.runs[0].draft.push('missing'),f=>f.records[0].qualificationId='fp2'
 ]){
  const bad=copy(file);change(bad);assert.throws(()=>decodeState(bad,q.id),String(change));
 }
});
test('一回変換で未回答・回答途中・大問・日時も原本と一致。変換済みの再変換や変換漏れを拒否する',()=>{
 const s=sample(),original=copy(writeV2(s));
 assert.throws(()=>decodeState(original,q.id),/変換/);
 const file=convertStudyV3(original,q,questions);
 assert.deepEqual(decodeState(file,q.id),copy(s));
 assert.throws(()=>convertStudyV3(file,q,questions));
 assert.throws(()=>convertStudyV3({...original,unknown:true},q,questions),/一致/);
 assert.deepEqual(original,copy(writeV2(s)));
});
test('80問の模試を再受験しても教材は一組。未回答・選択途中・順序は回ごとに保持する',()=>{
 const bank=read('data/qualifications/ap/'+q.assessment.url);
 const set=read('data/qualifications/ap/'+q.mockSets.url).sets[0];
 const runs=[createMock(set,bank,q),createMock(set,bank,q)];
 submitDiagnostic(runs[0],null);
 runs[1].currentChoiceId=runs[1].slots[0].attempt.questionSnapshot.correctChoiceId;
 const state={...makeState(),workspaceBackup:{format:'hitomon-workspace-backup',version:2,qualificationId:q.id,plan:null,runs}};
 const file=convertStudyV3(copy(writeV2(state)),q,questions);
 assert.equal(file.materials.length,80);
 assert.equal(file.records.length,0);
 assert.deepEqual(decodeState(file,q.id),copy(state));
});
test('変換CLIは入力と既存の出力を上書きしない',t=>{
 const dir=mkdtempSync(join(tmpdir(),'hitomon-v3-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const input=join(dir,'input.json'),output=join(dir,'new.json'),source=JSON.stringify(writeV2(sample()));
 writeFileSync(input,source);
 const convert=out=>spawnSync(process.execPath,[fileURLToPath(new URL('../tools/convert-study-v3.mjs',import.meta.url)),input,out,q.id],{encoding:'utf8'});
 assert.notEqual(convert(input).status,0);
 const result=convert(output);
 assert.equal(result.status,0,result.stderr);
 const first=readFileSync(output,'utf8');
 assert.equal(JSON.parse(first).version,3);
 assert.notEqual(convert(output).status,0);
 assert.equal(readFileSync(output,'utf8'),first);
 assert.equal(readFileSync(input,'utf8'),source);
});
test('版1は中間ファイル不要。学習・中断・診断の入力を保持し原本を変更しない',()=>{
 const legacy=copy(sample());
 delete legacy.writtenBackup;
 legacy.version=legacy.learningBackup.version=legacy.workspaceBackup.version=legacy.workspaceBackup.runs[0].version=1;
 for(const a of legacy.attempts)delete a.questionSnapshot.examPartId;
 const source=copy(legacy);
 const file=convertStudyV3(legacy,q,questions);
 assert.deepEqual(file,convertStudyV3(copy(convertBackup(source,q,{questions})),q,questions));
 assert.deepEqual(legacy,source);
 const restored=decodeState(file,q.id);
 assert.equal(restored.attempts[0].questionSnapshot.examPartId,q.defaultExamPartId);
 assert.equal(restored.attempts[1].scrollY,123);
 assert.deepEqual(restored.workspaceBackup.runs[0],{...legacy.workspaceBackup.runs[0],version:2});
 assert.throws(()=>convertStudyV3({...legacy,records:[]},q,questions));
 assert.throws(()=>convertStudyV3({...legacy,attempts:[{...legacy.attempts[0],qualificationId:'fp2'}]},q,questions));
});
test('単語帳は専用の変換だけで扱い、不正な履歴や重複を出力しない',()=>{
 const event={id:'event',cardId:'card',cardVersion:1,outcome:'again',at:'2026-01-01T00:00:00.000Z'};
 const cards={version:1,format:'hitomon-card-record',qualificationId:q.id,events:[event]};
 assert.deepEqual(convertBackup(cards,q),{...cards,version:2});
 assert.throws(()=>convertStudyV3(cards,q,questions));
 for(const bad of [{events:[event,event]},{events:[{...event,outcome:'unknown'}]},{qualificationId:'fp2'},{extra:true}]){
  assert.throws(()=>convertBackup({...cards,...bad},q));
 }
});
test('版2のAB-730の複数選択途中とFP実技の小数入力を資格別に変換できる',()=>{
 for(const id of ['ab730','fp2']){
  const dir='data/qualifications/'+id+'/';
  const qualification=read(dir+'manifest.json');
  const bank=qualification.packs.flatMap(pack=>read(dir+pack.url));
  const state=makeState();
  if(id==='ab730'){
   const a=createAttempt(bank.find(question=>question.type==='multipleChoice'));
   const first=a.questionSnapshot.choices[0].id;
   toggleChoice(a,first,true);
   assert.deepEqual(a.selectedChoiceIds,[first]);
   state.attempts.push(a);
  }else{
   const run=createCaseRun(read('content/fp2/practical-cases.json').find(c=>c.id==='fp2-202605-jafp-q04'));
   setCaseResponse(run,'item1--yield','0.435');
   state.writtenBackup={format:'hitomon-case-backup',qualificationId:id,version:2,activeRunId:run.id,runs:[run]};
  }
  const input=copy(writeV2(state));
  const file=convertStudyV3(input,qualification,bank);
  assert.deepEqual(decodeState(file,id),copy(state));
  assert.throws(()=>convertStudyV3(input,q,questions));
 }
});
