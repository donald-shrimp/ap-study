import {reviewOpen} from './learning-session.js';
import {practiceOutcome} from './answer-grading.js';
import {choiceAnswerState,isMultiple,chosenIds,matchesChoiceAnswer,changeSelection} from './question-format.js';
import {now} from '../utils.js';
import {canUseQuestion} from './content-policy.js';
export const makeState = () => ({version:2, attempts:[], currentId:null, currentRunId:null, view:'home', settings:{largeText:false,textSize:100,paperMode:'all',lastEntry:'all',deskQuestionIds:[],excludeOutdated:true}, session:{attemptIds:[], topic:null}, readingNotes:{}, overrides:{}});
export const complete = a => ['correct','assisted','incorrect','revealed'].includes(a.status);
export const labels = {correct:'自力で正解',assisted:'ヒントで正解',incorrect:'不正解',revealed:'解答を確認',in_progress:'途中',postponed:'あとで解く'};
export function hintTotal(a) { return a.materialSnapshot.hints.length; }
export function enriched(q) { return ['reviewed','personal'].includes(q.enrichment); }
export function hintKind(q) { return q.hintStatus || (enriched(q)?'individual':'topic-guide'); }
export function createAttempt(q, {topic=null, readingNote='', contentRevision='original', at=now(), id=crypto.randomUUID(),diagnostic=false}={}) {
 if(!['singleChoice','multipleChoice'].includes(q.type||'singleChoice'))throw new Error('この問題形式はまだ学習画面で採点できません。');
 if(!canUseQuestion(q,'practice')&&!diagnostic)throw new Error('この問題は受験専用です。通常学習には追加できません。');
 const {hints,summary,explanation,takeaway,choiceReasons,searchText,hintSource,lessonSource,revision,...questionSnapshot}=q;
 return {...(isMultiple(q)?{selectedChoiceIds:[]}:{}),id,qualificationId:q.qualificationId,questionId:q.id,questionVersion:q.version,contentRevision,topic,topicId:topic?q.topicId:null,readingNote,status:'in_progress',startedAt:at,updatedAt:at,completedAt:null,selected:null,selectedChoiceId:null,hintCount:0,hintsBeforeAnswer:null,hintEvents:[],answerViewedBefore:false,confidence:false,scrollY:0,questionSnapshot:structuredClone(questionSnapshot),materialSnapshot:structuredClone({enrichment:q.enrichment,hintStatus:hintKind(q),hints,summary,explanation,takeaway,choiceReasons})};
}
export function selectAnswer(a, index, question) {
 const choices=a.questionSnapshot?.choices||question?.choices;
 if(isMultiple(a.questionSnapshot)||complete(a) || !Number.isInteger(index) || !choices?.[index])return false;
 a.selected=index;a.selectedChoiceId=choices[index].id;return true;
}
export function openHint(a, at=now()) {
 if(a.hintCount>=a.materialSnapshot.hints.length)return false;
 const phase=complete(a)?'after':'before';a.hintCount++;a.hintEvents.push({step:a.hintCount,at,phase});a.updatedAt=at;
 if(phase==='before'&&a.materialSnapshot.hints[a.hintCount-1].revealsAnswer)a.answerViewedBefore=true;
 return true;
}
export function practiceAnswerState(attempt,q=attempt.questionSnapshot) {
 return choiceAnswerState(q,chosenIds(attempt,q),{
  submitted:complete(attempt),open:reviewOpen({timing:'immediate'}),editable:true
 });
}
export function gradeAttempt(a) {
 if(complete(a))return a.status;
 return practiceOutcome(matchesChoiceAnswer(a.questionSnapshot,chosenIds(a)),a.hintCount,a.answerViewedBefore);
}
export function finalizeAttempt(a,status,at=now()) {
 if(complete(a))return false;
 a.status=status;a.completedAt=at;a.updatedAt=at;a.hintsBeforeAnswer=a.hintCount;return true;
}

export function toggleChoice(a,id,checked){
 const q=a.questionSnapshot;if(complete(a)||!isMultiple(q)||!q.choices.some(c=>c.id===id))return false;
 a.selectedChoiceIds=changeSelection(q,a.selectedChoiceIds,id,checked);return true;
}
