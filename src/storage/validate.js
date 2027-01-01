import {validExamScope} from '../domain/exam-sessions.js';
import {practiceOutcome} from '../domain/answer-grading.js';
import {validateLegalContext} from '../domain/legal-context.js';
import {validChoiceFormat,isMultiple,chosenIds,matchesChoiceAnswer,validResponse,canSubmit} from '../domain/question-format.js';
import {labels, complete} from '../domain/study.js';
import {validQuestionPolicy,canUseQuestion} from '../domain/content-policy.js';

const text = (v,max=20000) => typeof v==='string' && v.length<=max;
const date = v => typeof v==='string' && !Number.isNaN(new Date(v).valueOf());
const id = v => text(v,100) && /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(v);
const materialFields = ['hints','summary','explanation','takeaway','revision','enrichment','hintStatus','choiceReasons'];
const questionFields = ['id','version','number','title','topic','topicId','concept','topicDescription','field','related','source','page','year','season','questionUrl','answerUrl','stem','sourceImages','imageSizes','choices','answer','image','imageAlt','adaptation','enrichment','hintStatus','qualificationId','examPartId','packId','packLabel','type','correctChoiceIds','selection','grading','correctChoiceId','hintCount','diagnosticOnly','parentQuestionId','choicePresentation','uses','sourceKind','familyId','syllabusId','language','objectiveIds','objectivesSnapshot','syllabus','sourceRefs','sourceRecord','legalReview'];
const safeURL = value => {
  if (value===undefined || value===null || value==='') return true;
  if (!text(value,4000) || /[<>"'\r\n]/.test(value)) return false;
  try { return ['http:','https:'].includes(new URL(value, 'https://example.invalid/').protocol); } catch { return false; }
};

function material(m, choices) {
  return m && Object.keys(m).every(k=>materialFields.includes(k))
    && (m.enrichment===undefined||['reviewed','topic-guide','personal'].includes(m.enrichment))
    && (m.hintStatus===undefined||['individual','topic-guide'].includes(m.hintStatus))
    && (m.choiceReasons===undefined||Array.isArray(m.choiceReasons)&&[0,choices].includes(m.choiceReasons.length)&&m.choiceReasons.every(r=>text(r)))
    && Array.isArray(m.hints) && m.hints.length>=0 && m.hints.length<=20
    && m.hints.every(h=>h && Object.keys(h).every(k=>['title','text','revealsAnswer'].includes(k)) && text(h.title,100) && text(h.text,10000) && typeof h.revealsAnswer==='boolean')
    && ['summary','explanation','takeaway'].every(k=>text(m[k]));
}

function questionSnapshot(q, qualificationId) {
  try{validateLegalContext(q);}catch{return false;}
  return q && Object.keys(q).every(k=>questionFields.includes(k)) && id(q.id)
    && validQuestionPolicy(q)
    && q.qualificationId===qualificationId
    && (q.choicePresentation===undefined||q.choicePresentation==='inline'||q.choicePresentation==='codes'&&Boolean(q.image))
    && Number.isInteger(q.version) && text(q.title) && text(q.topic)
    && Array.isArray(q.choices) && q.choices.length>=2 && q.choices.length<=20
    && new Set(q.choices.map(c=>c.id)).size===q.choices.length
    && q.choices.every(c=>c && Object.keys(c).every(k=>['id','label','text','image'].includes(k)) && id(c.id) && text(c.label,100) && (c.text===undefined||text(c.text)) && safeURL(c.image))
    && validChoiceFormat(q)
    && Array.isArray(q.sourceImages) && q.sourceImages.every(safeURL)
    && Array.isArray(q.imageSizes) && q.imageSizes.length===q.sourceImages.length
    && q.imageSizes.every(s=>s && Number.isFinite(s.width) && s.width>0 && Number.isFinite(s.height) && s.height>0)
    && Array.isArray(q.related) && q.related.every(id)
    && ['image','questionUrl','answerUrl'].every(k=>safeURL(q[k]))
    && ['stem','source','adaptation'].every(k=>text(q[k]));
}

export function createStateValidator({getQuestions,getTopics,getQualification,allowDiagnosticOnly=false}) {
  return function validateState(s) {
    const base=getQuestions(), topics=getTopics(), qualification=getQualification();
    const fail=()=>{throw new Error('この資格の有効な学習記録ファイルではありません。現在の記録は変更していません。');};
    if(!s||s.version!==2||!Array.isArray(s.attempts)||s.attempts.length>20000||!['home','study','review','history','materials','topics','pack','packs','planning','diagnostics','diagnostic','flashcards','mocks','mock-records'].includes(s.view)||!s.settings||typeof s.settings.largeText!=='boolean'||!s.session||!Array.isArray(s.session.attemptIds)||!s.overrides||Array.isArray(s.overrides)||typeof s.overrides!=='object')fail();
    s.settings.textSize??=100;if(![50,60,70,80,90,100,110,120,130,140].includes(s.settings.textSize))fail();
    s.settings.excludeOutdated??=true;if(typeof s.settings.excludeOutdated!=='boolean')fail();
    s.settings.paperMode??='all';s.settings.deskQuestionIds??=[];if(!['all','paperless','desk'].includes(s.settings.paperMode)||!Array.isArray(s.settings.deskQuestionIds)||s.settings.deskQuestionIds.length>10000||new Set(s.settings.deskQuestionIds).size!==s.settings.deskQuestionIds.length||!s.settings.deskQuestionIds.every(id))fail();if(s.session.paperMode!==undefined&&!['all','paperless','desk'].includes(s.session.paperMode))fail();
    s.settings.lastEntry??=s.session.paperMode||s.settings.paperMode;if(!['all','paperless','desk'].includes(s.settings.lastEntry))fail();
    s.currentMockSetId??=null;if(s.currentMockSetId!==null&&!id(s.currentMockSetId))fail();s.currentRunId??=null;if(s.currentRunId!==null&&!id(s.currentRunId))fail();s.readingNotes??={};s.session.topic??=null;delete s.settings.sessionSize;delete s.session.goal;
    if(s.session.examPartId!==undefined&&s.session.examPartId!==null&&!(qualification?.examParts||[{id:qualification?.defaultExamPartId||'objective'}]).some(p=>p.id===s.session.examPartId))fail();
    if(!s.readingNotes||Array.isArray(s.readingNotes)||typeof s.readingNotes!=='object'||!(s.session.topic===null||text(s.session.topic,200))||(s.session.topicId!==undefined&&s.session.topicId!==null&&!id(s.session.topicId)))fail();
    const validateScope=(scope,mid)=>{
      if(scope?.examScope!==undefined&&!validExamScope(scope.examScope,mid))fail();
      if(!scope||typeof scope!=='object'||Array.isArray(scope)||!['normal','topic','review','direct'].includes(scope.intent||'normal')||scope.paperMode!==undefined&&!['all','paperless','desk'].includes(scope.paperMode))fail();
      for(const key of ['topicIds','examPartIds','excludedQuestionIds'])if(scope[key]!==undefined&&(!Array.isArray(scope[key])||scope[key].length>10000||new Set(scope[key]).size!==scope[key].length||!scope[key].every(id)))fail();
      if(scope.topicId!==undefined&&scope.topicId!==null&&!id(scope.topicId))fail();
      const parts=qualification.examParts||[{id:qualification.defaultExamPartId||'objective'}];
      if(scope.examPartId&& !parts.some(p=>p.id===scope.examPartId)||(scope.examPartIds||[]).some(part=>!parts.some(p=>p.id===part)))fail();
      if((scope.topicIds||[]).some(topic=>!qualification.topics.some(t=>t.id===topic)))fail();
      if(scope.returnView!==undefined&&!['home','study','topics','review','history','materials','flashcards','diagnostic','diagnostics','planning'].includes(scope.returnView))fail();
      if(scope.returnRunId!==undefined&&scope.returnRunId!==null&&!id(scope.returnRunId))fail();
    };
    validateScope(s.session);if(s.session.returnSession){validateScope(s.session.returnSession);if(s.session.returnSession.returnSession||!Array.isArray(s.session.returnSession.attemptIds))fail();}
    for(const [topic,note] of Object.entries(s.readingNotes))if(!text(topic,100)||topic==='__proto__'||!text(note,200))fail();
    const attempts=new Map(),byId=new Map(base.map(q=>[q.id,q])),checkedLessons=new WeakMap();
    for(const a of s.attempts) {
      if(!a||!id(a.id)||attempts.has(a.id)||!id(a.questionId)||!Object.hasOwn(labels,a.status))fail();
      if(a.continuationOf!==undefined&&(!id(a.continuationOf)||a.continuationOf===a.id||!date(a.continuedAt)))fail();
      if(a.deferred!==undefined&&typeof a.deferred!=='boolean')fail();if(a.practiceScope!==undefined)validateScope(a.practiceScope,a.questionId);
      if(a.entryMode!==undefined&&!['all','paperless','desk'].includes(a.entryMode))fail();
      if(a.importedFrom!==undefined&&!text(a.importedFrom,201))fail();
      if(a.qualificationId!==undefined&&a.qualificationId!==qualification.id)fail();
      const q=a.questionSnapshot||byId.get(a.questionId);
      if(!q||q.id!==a.questionId||!a.materialSnapshot)fail();
      // Reuse a validation only for this precise question/lesson pair in this
      // pass. A personal edit or a different revision must be checked again.
      if(checkedLessons.get(q)!==a.materialSnapshot){
        if(a.questionSnapshot&&!questionSnapshot(q,qualification.id))fail();
        if(!canUseQuestion(q,'practice')&&!allowDiagnosticOnly||!material(a.materialSnapshot,q.choices.length))fail();
        if(a.questionSnapshot)checkedLessons.set(q,a.materialSnapshot);
      }
      if(!(a.topic===undefined||a.topic===null||a.topic===q.topic)||!(a.readingNote===undefined||text(a.readingNote,200)))fail();
      if(!date(a.startedAt)||!date(a.updatedAt)||!(a.selected===null||Number.isInteger(a.selected)&&a.selected>=0&&a.selected<q.choices.length)||!Number.isInteger(a.hintCount)||a.hintCount<0||a.hintCount>a.materialSnapshot.hints.length||typeof a.confidence!=='boolean'||typeof a.answerViewedBefore!=='boolean'||!Number.isFinite(a.scrollY)||a.scrollY<0||!text(a.contentRevision,100)||!Number.isInteger(a.questionVersion))fail();
      if(isMultiple(q)){if(a.selected!==null||a.selectedChoiceId!==null||!validResponse(q,a.selectedChoiceIds,{empty:true}))fail();}else if(a.selectedChoiceIds!==undefined)fail();
      if(a.selectedChoiceId!==undefined && a.selectedChoiceId!==(a.selected===null?null:q.choices[a.selected].id))fail();
      if(complete(a)?!date(a.completedAt)||!Number.isInteger(a.hintsBeforeAnswer)||a.hintsBeforeAnswer<0||a.hintsBeforeAnswer>a.hintCount:a.completedAt!==null||a.hintsBeforeAnswer!==null)fail();
      if(!Array.isArray(a.hintEvents)||a.hintEvents.length!==a.hintCount||a.hintEvents.some((e,i)=>!e||e.step!==i+1||!date(e.at)||!['before','after'].includes(e.phase)))fail();
      const correct=matchesChoiceAnswer(q,chosenIds(a,q));
      if(complete(a)&&(practiceOutcome(correct,a.hintsBeforeAnswer,a.answerViewedBefore)!==a.status||
        a.status==='incorrect'&&!canSubmit(a,q)))fail();
      attempts.set(a.id,a);
    }
    if(s.currentId!==null&&!attempts.has(s.currentId)||s.session.attemptIds.some(id=>!attempts.has(id))||new Set(s.session.attemptIds).size!==s.session.attemptIds.length)fail();
    if(s.session.topic&&s.session.attemptIds.some(id=>{const a=attempts.get(id);const q=a.questionSnapshot||byId.get(a.questionId);return s.session.topicId?q.topicId!==s.session.topicId:q.topic!==s.session.topic;}))fail();
    if(s.session.examPartId&&s.session.attemptIds.some(id=>{const a=attempts.get(id),q=a.questionSnapshot||byId.get(a.questionId);return (q.examPartId||qualification.defaultExamPartId)!==s.session.examPartId;}))fail();
    for(const [id,m] of Object.entries(s.overrides)){const q=byId.get(id)||s.attempts.find(a=>a.questionId===id&&a.questionSnapshot)?.questionSnapshot;if(!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,99}$/.test(id)||!material(m,q?.choices.length||m.choiceReasons?.length||0)||!text(m.revision,100))fail();}
    return s;
  };
}
