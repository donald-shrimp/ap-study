import {assessmentReviewOpen} from './assessment.js';
import {diagnosticSize,validDiagnosticBlueprint} from './assessment-policy.js';
import {canUseQuestion,questionFamily} from './content-policy.js';
import {selectDiagnostic} from './diagnostic.js';
import {examPartsFor} from './planning.js';

// A blueprint opts a qualification into the configured question count
// diagnostic. A small initial question pack must still be usable for practice.
export function canStartDiagnostic(qualification,questions,studyAllowed=()=>true) {
 if(!validDiagnosticBlueprint(qualification))return false;
 const parts=new Set(examPartsFor(qualification).filter(p=>p.practiceAvailable).map(p=>p.id));
 const normal=questions.filter(q=>canUseQuestion(q,'practice')),extra=qualification.assessment?.index||[],pool=[...normal,...extra];
 if(new Set(pool.filter(q=>studyAllowed(q)&&canUseQuestion(q,'diagnostic')&&(!q.qualificationId||q.qualificationId===qualification.id)&&parts.has(q.examPartId||qualification.defaultExamPartId||'objective')).map(questionFamily)).size<diagnosticSize(qualification))return false;
 try{selectDiagnostic(normal,qualification,[],()=>.5,extra,studyAllowed);return true;}catch{return false;}
}

// A saved assessment keeps its original subject even when its set is retired.
export function assessmentFeatures(qualification,documents,partId,diagnosticEnabled){
 const groups={diagnostic:{available:diagnosticEnabled},mock:{available:Boolean(qualification.mockSets?.count)}};
 for(const [kind,feature] of Object.entries(groups)){
  const runs=documents.filter(row=>row.kind===kind).map(row=>row.payload).filter(run=>
   run.qualificationId===qualification.id&&(!partId||run.slots.some(({attempt})=>
    (attempt.questionSnapshot.examPartId||qualification.defaultExamPartId||'objective')===partId)));
  feature.resume=runs.some(run=>run.status==='in_progress');
  feature.results=runs.filter(assessmentReviewOpen).sort((a,b)=>b.completedAt.localeCompare(a.completedAt)||b.id.localeCompare(a.id));
 }
 return groups;
}
