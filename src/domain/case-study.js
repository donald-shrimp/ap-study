import {validExamScope} from './exam-sessions.js';
import {sessionProgress} from './learning-session.js';
import {formatAnswerSet} from './case-answer-set.js';
import {canSubmitCaseField,evaluateCaseField,validCaseField,validCaseFieldResponse} from './case-field.js';
import {caseFeedback} from './case-feedback.js';
import {numericInstruction} from './decimal-answer.js';
import {validateLegalContext,legalAIPrompt} from './legal-context.js';
// A case is one learning record with several responses. Completion requires
// every field to be submitted and assessed; unsure is an explicit self rating.
export const SELF_OUTCOMES=Object.freeze({meets:'要点を満たした',partial:'一部足りない',notYet:'解けなかった',unsure:'判断に迷う'});
const copy=v=>structuredClone(v),stamp=()=>new Date().toISOString();
export const fieldKey=(item,field)=>item.id+'--'+field.id;
export const caseFields=c=>c.items.flatMap(item=>item.fields.map(field=>({item,field,key:fieldKey(item,field)})));
export {canSubmitCaseField,evaluateCaseField} from './case-field.js';

export function createCaseRun(c,{mode='learning',at=stamp(),id='case--'+crypto.randomUUID()}={}){
 if(!['learning','exam'].includes(mode)||c.status!=='reviewed')throw Error('確認済みの大問を指定してください。');
 return {format:'hitomon-learning-record',version:2,kind:'case',id,qualificationId:c.qualificationId,examPartId:c.examPartId,caseId:c.id,caseVersion:c.version,material:copy(c),mode,responses:{},evaluations:{},assistance:{firstAnswerViewedAt:null,viewedFields:[]},progress:{status:'in_progress',currentItemId:c.items[0].id,bodyScroll:0,questionScroll:0,pane:'questions',submittedFieldKeys:[]},startedAt:at,updatedAt:at,completedAt:null};
}
export function caseProgress(run) {
 const items=run.material.items.map(item=>({
  id:item.id,
  fields:item.fields.map(field=>{
   const key=fieldKey(item,field);
   return {
    key, submitted:!!run.responses[key]?.submittedAt,
    evaluated:!!run.evaluations[key], viewed:run.assistance.viewedFields.includes(key)
   };
  })
 }));
 const exam=run.mode==='exam',partial=run.progress.status==='partially_completed';
 const progress=sessionProgress(items,{timing:exam?'after-all':'immediate',finished:partial});
 return {
  ...progress,
  reviewImmediately:!exam||partial,
  canEndEarly:exam&&!partial&&progress.submitted>0&&!progress.allSubmitted,
  waitingReview:exam&&progress.allSubmitted&&!run.assistance.firstAnswerViewedAt
 };
}

export function updateCaseStatus(run,at=stamp()){
 const {allSubmitted,evaluated}=caseProgress(run);
 run.progress.status=allSubmitted?(evaluated?'completed':'awaiting_evaluation'):run.progress.status==='partially_completed'?'partially_completed':'in_progress';
 run.completedAt=run.progress.status==='completed'?run.completedAt||at:null;run.updatedAt=at;return run;
}
export function setCaseResponse(run,key,value,at=stamp()){
 const slot=caseFields(run.material).find(x=>x.key===key);if(!slot||run.responses[key]?.submittedAt||run.progress.status==='completed')throw Error('確定した回答は変更できません。新しく解き直してください。');
 if(!validCaseFieldResponse(slot.field,value))throw Error('回答の形式・字数を確認してください。');
 run.responses[key]={value,submittedAt:null,answerViewedBefore:false};run.updatedAt=at;
}
export function submitCaseField(run,key,at=stamp(),{skip=false}={}){
 const slot=caseFields(run.material).find(x=>x.key===key);
 if(!slot)throw Error('回答欄が見つかりません。');
 if(run.responses[key]?.submittedAt)throw Error('確定した回答は変更できません。');
 const response=skip?{value:'',answerViewedBefore:false,skipped:true}:run.responses[key];
 if(!skip&&(!response||!canSubmitCaseField(slot.field,response.value)))throw Error('回答を入力してください。');
 const outcome=evaluateCaseField(slot.field,response);
 run.responses[key]=response;
 response.submittedAt=at;run.progress.submittedFieldKeys.push(key);response.answerViewedBefore=!!run.assistance.firstAnswerViewedAt;
 if(outcome)run.evaluations[key]={source:'automatic',outcome,at,assisted:response.answerViewedBefore};
 updateCaseStatus(run,at);return response;
}
export function mayViewAnswer(run,key){
 return caseProgress(run).states.get(key)?.canReveal??false;
}
export function mayViewCaseExplanation(run){
 return run?.progress.status==='completed'&&caseProgress(run).reviewed;
}
export function viewCaseAnswer(run,key,at=stamp()){
 if(!mayViewAnswer(run,key))throw Error('先に回答を確定してください。');
 if(!run.assistance.viewedFields.includes(key)){run.assistance.viewedFields.push(key);run.assistance.firstAnswerViewedAt??=at;run.updatedAt=at;}
}
export function checkCaseItem(run,itemId,at=stamp(),{reveal=true}={}){
 const item=run.material.items.find(i=>i.id===itemId);if(!item)throw Error('小問が見つかりません。');
 const slots=caseFields(run.material).filter(s=>s.item.id===itemId);
 // Lock every entered answer before revealing any answer in this group.
 // Empty fields remain editable; later answers retain the assistance flag.
 for(const {key,field} of slots)if(!run.responses[key]?.submittedAt&&canSubmitCaseField(field,run.responses[key]?.value))submitCaseField(run,key,at);
 if(reveal)for(const {key} of slots)if(mayViewAnswer(run,key))viewCaseAnswer(run,key,at);
}
export function rateCaseField(run,key,outcome,at=stamp()){
 if(!Object.hasOwn(SELF_OUTCOMES,outcome)||!caseProgress(run).states.get(key)?.needsEvaluation)throw Error('解答例を確認してから自己評価してください。');
 run.evaluations[key]={source:'self',outcome,at,assisted:run.responses[key].answerViewedBefore};updateCaseStatus(run,at);
}
export function caseResponse(run,key,progress=caseProgress(run)){
 const response=run.responses[key];
 if(!response)return null;
 const shown=progress.states.get(key)?.shown;
 return {...response,evaluation:shown?run.evaluations[key]||null:null};
}

// The feature handles focus and persistence. Commands only change the session.
export function answerCaseField(run,key,{skip=false,at=stamp()}={}){
 const {reviewImmediately}=caseProgress(run);
 submitCaseField(run,key,at,{skip});
 if(reviewImmediately)viewCaseAnswer(run,key,at);
}

export function moveToCaseItem(run,itemId,at=stamp()){
 if(!run.material.items.some(item=>item.id===itemId))throw Error('小問が見つかりません。');
 run.progress.currentItemId=itemId;
 run.progress.pane='questions';
 run.progress.questionScroll=0;
 run.updatedAt=at;
 if(run.mode==='exam'&&run.assistance.firstAnswerViewedAt)revealSubmittedItem(run,itemId,at);
}

function revealSubmittedItem(run,itemId,at){
 const {states}=caseProgress(run);
 for(const {item,key} of caseFields(run.material)){
  if(item.id===itemId&&states.get(key).canReveal)viewCaseAnswer(run,key,at);
 }
}

export function startCaseReview(run,{partial=false,at=stamp()}={}){
 const progress=caseProgress(run);
 if(!progress.waitingReview&&!(partial&&progress.canEndEarly))return false;
 if(!progress.allSubmitted){
  run.progress.status='partially_completed';
  updateCaseStatus(run,at);
 }
 moveToCaseItem(run,progress.firstUnseenId,at);
 revealSubmittedItem(run,progress.firstUnseenId,at);
 return true;
}

export function caseResult(run){
 const slots=caseFields(run.material),values=Object.values(run.evaluations),automatic=values.filter(e=>e.source==='automatic'),self=values.filter(e=>e.source==='self');
 return {total:slots.length,submitted:slots.filter(x=>run.responses[x.key]?.submittedAt).length,evaluated:automatic.length+self.length,automatic:{count:automatic.length,correct:automatic.filter(e=>e.outcome==='correct').length},self:Object.fromEntries(Object.keys(SELF_OUTCOMES).map(k=>[k,self.filter(e=>e.outcome===k).length]))};
}
export function validateCaseFigures(material){
 let cursor=0;
 for(const figure of material.bodyFigures){
  const anchor=figure.anchor;
  if(typeof anchor!=='string'||!anchor.trim()||anchor.length>500)throw Error('図の挿入位置を確認できません。');
  const position=material.body.indexOf(anchor,cursor);
  if(position<0||material.body.indexOf(anchor)!==material.body.lastIndexOf(anchor))throw Error('本文と図の挿入位置・順序が一致しません。');
  cursor=position+anchor.length;
 }
}
export function validateCaseMaterial(c,q){
 const fail=()=>{throw Error('大問教材の形式を確認できません。');},safeId=v=>typeof v==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,99}$/.test(v),text=(v,max=20000)=>typeof v==='string'&&v.length<=max,asset=v=>text(v,500)&&/^assets\/written\/[a-zA-Z0-9_/-]+\.png$/.test(v)&&!v.split('/').includes('..');
 if(!c||!safeId(c.id)||c.qualificationId!==q.id||!q.examParts.some(p=>p.id===c.examPartId&&p.unit==='cases')||!Number.isInteger(c.version)||c.version<1||c.status!=='reviewed'||!text(c.title,200)||!text(c.body,200000)||!Array.isArray(c.sourceImages)||c.sourceImages.length>30||!c.sourceImages.every(asset)||!Array.isArray(c.bodyFigures)||c.bodyFigures.length>30||c.bodyFigures.some(f=>!asset(f.image)||!text(f.anchor,500)||!text(f.alt,1000)||!text(f.caption,1000))||!Array.isArray(c.items)||!c.items.length||c.items.length>30||new Set(c.items.map(i=>i.id)).size!==c.items.length)fail();
 for(const item of c.items){
  if(!safeId(item.id)||!text(item.prompt)||!text(item.label,100)||!Array.isArray(item.fields)||!item.fields.length||item.fields.length>20||!item.fields.every(validCaseField))fail();
  const ids=item.fields.flatMap(field=>field.answerSet?.sourceFieldIds??[field.id]);
  if(new Set(ids).size!==ids.length)fail();
 }
 validateCaseFigures(c);validateLegalContext(c,{required:q.requiresLegalContext===true});return c;
}
export function validateCaseRun(run,qualification){
 const fail=()=>{throw Error('大問の学習記録を確認できません。');},allowed=['examScope','format','version','kind','id','qualificationId','examPartId','caseId','caseVersion','material','mode','responses','evaluations','assistance','progress','startedAt','updatedAt','completedAt'];
 if(!run||Object.keys(run).some(k=>!allowed.includes(k))||run.format!=='hitomon-learning-record'||run.version!==2||run.kind!=='case'||!/^case--[\w-]{1,90}$/.test(run.id)||run.qualificationId!==qualification.id||!qualification.examParts.some(p=>p.id===run.examPartId&&p.unit==='cases')||run.material?.id!==run.caseId||run.material?.version!==run.caseVersion||run.material.qualificationId!==run.qualificationId||run.material.examPartId!==run.examPartId||run.material.status!=='reviewed'||!['learning','exam'].includes(run.mode)||!run.responses||Array.isArray(run.responses)||!run.evaluations||Array.isArray(run.evaluations)||!run.assistance||!Array.isArray(run.assistance.viewedFields)||!run.progress||!['in_progress','partially_completed','awaiting_evaluation','completed'].includes(run.progress.status)||!run.material.items.some(i=>i.id===run.progress.currentItemId)||!Number.isFinite(run.progress.questionScroll)||run.progress.questionScroll<0||run.progress.questionScroll>10000000||!Number.isFinite(run.progress.bodyScroll)||run.progress.bodyScroll<0||run.progress.bodyScroll>10000000||!['questions','body'].includes(run.progress.pane))fail();
 if(run.examScope!==undefined&&!validExamScope(run.examScope,run.caseId))fail();
 validateCaseMaterial(run.material,qualification);
 const slots=caseFields(run.material);if(slots.length>20||new Set(slots.map(x=>x.key)).size!==slots.length)fail();const known=new Map(slots.map(x=>[x.key,x.field]));if(!Array.isArray(run.progress.submittedFieldKeys)||new Set(run.progress.submittedFieldKeys).size!==run.progress.submittedFieldKeys.length||run.progress.submittedFieldKeys.length!==Object.values(run.responses).filter(r=>r.submittedAt).length||run.progress.submittedFieldKeys.some(k=>!known.has(k)||!run.responses[k]?.submittedAt))fail();if(new Set(run.assistance.viewedFields).size!==run.assistance.viewedFields.length||run.assistance.viewedFields.some(k=>!known.has(k)))fail();
 const date=v=>typeof v==='string'&&/^\d{4}-\d\d-\d\dT.*Z$/.test(v)&&Number.isFinite(Date.parse(v));if(!date(run.startedAt)||!date(run.updatedAt)||Date.parse(run.updatedAt)<Date.parse(run.startedAt)||run.completedAt!==null&&!date(run.completedAt)||run.assistance.firstAnswerViewedAt!==null&&!date(run.assistance.firstAnswerViewedAt))fail();
 for(const [key,r] of Object.entries(run.responses)){const f=known.get(key);if(!f||Object.keys(r).some(k=>!['value','submittedAt','answerViewedBefore','skipped'].includes(k))||typeof r.answerViewedBefore!=='boolean'||typeof r.value!=='string'||r.skipped!==undefined&&r.skipped!==true||r.skipped&&(!r.submittedAt||r.value!=='')||(!r.skipped&&!validCaseFieldResponse(f,r.value))||r.submittedAt!==null&&(!date(r.submittedAt)||!r.skipped&&!canSubmitCaseField(f,r.value)))fail();}
 for(const [key,e] of Object.entries(run.evaluations)){const f=known.get(key),r=run.responses[key];if(!f||!r?.submittedAt)fail();if(Object.keys(e).some(k=>!['source','outcome','at','assisted'].includes(k))||!date(e.at)||typeof e.assisted!=='boolean'||e.assisted!==r.answerViewedBefore||!(e.source==='self'&&Object.hasOwn(SELF_OUTCOMES,e.outcome)&&run.assistance.viewedFields.includes(key)||e.source==='automatic'&&['correct','incorrect'].includes(e.outcome)))fail();if(e.source==='automatic'){if(evaluateCaseField(f,r)!==e.outcome)fail();}}
 const progress=caseProgress(run);
 if(run.assistance.viewedFields.some(k=>!progress.states.get(k)?.canReveal)||Boolean(run.assistance.firstAnswerViewedAt)!==Boolean(run.assistance.viewedFields.length))fail();
 const result=caseResult(run);if((run.progress.status==='completed')!==(result.evaluated===slots.length)||Boolean(run.completedAt)!==(run.progress.status==='completed')||run.progress.status==='awaiting_evaluation'&&(result.submitted!==slots.length||result.evaluated===slots.length))fail();return run;
}
export function buildWrittenAIPrompt({question:c,attempt,detail='',baseURL}){
 const slot=caseFields(c).find(x=>x.key===attempt.fieldKey);if(!slot||!attempt.response?.submittedAt)throw Error('回答を確定した小問だけAIに渡せます。');
 const result=attempt.feedback||caseFeedback(slot.field);
 const examples=result.answers.map(({text,code})=>text+(code?'（'+code+'）':''));
 const criteria=attempt.selfAssessment!==false&&result.rubric.length?'【自己評価の基準】\n'+result.rubric.join('\n'):'';
 return ['この設問を、日本語で噛み砕いて説明してください。本文の根拠、因果関係、解答の組み立て方を示してください。自己評価を公式点数や合格可能性へ読み替えないでください。',c.source+' · '+slot.item.label,legalAIPrompt(c),'【共通本文】\n'+c.body,'【設問】\n'+slot.item.prompt,'【解答欄】\n'+slot.field.label+'\n'+(slot.field.constraints||[]).join('\n')+(slot.field.type==='numeric'?'\n単位：'+slot.field.numeric.unit+' · '+numericInstruction(slot.field):''),slot.field.choices?'【選択肢】\n'+slot.field.choices.map(x=>x.label+'：'+x.text).join('\n'):'','【私の回答】\n'+(attempt.response.skipped?'回答なし':slot.field.type==='answerSet'?formatAnswerSet(slot.field,attempt.response.value):slot.field.choices?.find(x=>x.id===attempt.response.value)?.text||attempt.response.value),'【公式解答例】\n'+examples.join('\n'),'【解説】\n'+result.explanation,criteria,result.reviewPoint?'【確認ポイント】\n'+result.reviewPoint:'','【特に聞きたいこと】\n'+(detail.trim()||'基本からお願いします。'),'【原本・図】\n'+[...c.sourceImages,...c.bodyFigures.map(f=>f.image)].map(p=>new URL(p,baseURL).href).join('\n'),'画像URLを見られない場合は推測せず画像の添付を依頼してください。'].filter(Boolean).join('\n\n');
}
