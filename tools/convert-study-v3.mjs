// Offline, one-shot conversion. No browser profile, credentials or project DB.
import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {convertBackup} from './convert-study-backup.mjs';
import {decodeState as readV2,encodeState as writeV2} from './study-backup-v2.mjs';
import {encodeState,decodeState,serializeBackup} from '../src/storage/backup.js';
import {createStateValidator} from '../src/storage/validate.js';
import {validateDiagnostic} from '../src/domain/diagnostic.js';
import {validateMock} from '../src/domain/mock.js';
import {validateCaseRun} from '../src/domain/case-study.js';
import {validatePlan} from '../src/domain/planning.js';
import {validatePlanRevision} from '../src/domain/plan-history.js';
import {learningId,contextMatchesQuestion,scopeBelongsToQualification} from '../src/domain/learning-state.js';
import {makeState} from '../src/domain/study.js';

const json=value=>JSON.parse(JSON.stringify(value));
function check(ok){
 if(!ok)throw Error('資格・記録・参照先が一致しません。変換を中止しました。');
}

function validate(state,q,questions){
 const {workspaceBackup:w,learningBackup:l,writtenBackup:b}=state;
 const options={getQuestions:()=>questions,getTopics:()=>q.topics.map(t=>t.name),getQualification:()=>q};
 createStateValidator(options)(structuredClone(state));
 const diagnostic=createStateValidator({...options,allowDiagnosticOnly:true});
 const validateAttempt=a=>diagnostic({...makeState(),attempts:[a]});
 const unique=(items,key)=>Array.isArray(items)&&new Set(items.map(key)).size===items.length;
 if(w!==undefined){
  check(w?.format==='hitomon-workspace-backup'&&w.version===2&&w.qualificationId===q.id&&w.runs.length<=1000);
  if(w.plan)validatePlan(w.plan,q);
  check(unique([...(w.planRevisions||[]),...w.runs],r=>r.id));
  for(const r of w.planRevisions||[])validatePlanRevision(r,q);
  for(const run of w.runs)(run.mode==='mock'?validateMock:validateDiagnostic)(run,q,validateAttempt);
 }
 if(b!==undefined){
  check(b?.format==='hitomon-case-backup'&&b.version===2&&b.qualificationId===q.id&&b.runs.length<=10000&&unique(b.runs,r=>r.id));
  check(b.activeRunId==null||b.runs.some(r=>r.id===b.activeRunId));
  for(const run of b.runs)validateCaseRun(run,q);
 }
 if(l!==undefined){
  check(l?.format==='hitomon-learning-state'&&l.version===2&&l.qualificationId===q.id&&l.documents.length<=50000&&unique(l.documents,d=>learningId(d.kind,d.payload)));
  const attempts=new Map(state.attempts.map(a=>[a.id,a]));
  for(const {kind,payload} of l.documents)if(kind==='context'){
   const a=attempts.get(payload.attemptId);
   check(a?.questionId===payload.questionId&&scopeBelongsToQualification(payload,q)&&contextMatchesQuestion(payload,a.questionSnapshot,q));
  }
 }
}

export function convertStudyV3(input,qualification,questions=[]){
 // Keep the intermediate file in memory. Only this offline tool knows v1.
 if(input?.version===1){
  check(!('format' in input)&&!('records' in input)&&Array.isArray(input.attempts));
  input=json(convertBackup(input,qualification,{questions}));
 }
 const state=readV2(input);
 validate(state,qualification,questions);
 const output=json(encodeState(state,qualification.id));
 const restored=decodeState(output,qualification.id);
 // Compare the complete v2 file, including frozen lessons, timestamps,
 // optional sections and unanswered slots. Refuse any unaccounted-for loss.
 if(!isDeepStrictEqual(json(writeV2(restored)),input))throw Error('変換前後の記録が一致しません。原本を確認してください。');
 return output;
}

async function main(){
 const [source,destination,id]=process.argv.slice(2);
 if(!source||!destination||!/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(id||''))throw Error('使い方　node tools/convert-study-v3.mjs 入力.json 出力.json 資格ID');
 if(resolve(source)===resolve(destination))throw Error('原本と出力先を分けてください。');
 const dir=new URL('../data/qualifications/'+id+'/',import.meta.url);
 const read=async path=>JSON.parse(await readFile(path,'utf8'));
 const qualification=await read(new URL('manifest.json',dir));
 check(qualification.id===id);
 const questions=(await Promise.all(qualification.packs.map(pack=>read(new URL(pack.url,dir))))).flat();
 const file=convertStudyV3(await read(source),qualification,questions);
 const text=serializeBackup(file);
 await writeFile(destination,text,{flag:'wx',mode:0o600});
 console.log(`照合済み　通常学習${file.records.length}件、診断・模試${file.workspaceBackup?.runs.length||0}回、大問${file.writtenBackup?.runs.length||0}件。原本を保持しました。`);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(error=>{console.error(error.message);process.exitCode=1;});
