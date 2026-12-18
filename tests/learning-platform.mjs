import test from 'node:test';
import assert from 'node:assert/strict';
import {canSubmitValues,gradeValues,practiceOutcome} from '../src/domain/answer-grading.js';
import {canSubmitIds,changeSelection,matchesChoiceAnswer} from '../src/domain/question-format.js';
import {canSubmitCaseField,evaluateCaseField} from '../src/domain/case-field.js';
import {createCaseRun,submitCaseField,setCaseResponse,caseProgress,caseResponse,
  answerCaseField,moveToCaseItem,startCaseReview,rateCaseField,mayViewCaseExplanation} from '../src/domain/case-study.js';
import {reviewOpen,sessionProgress} from '../src/domain/learning-session.js';
import {practiceAnswerState} from '../src/domain/study.js';
import {assessmentReviewOpen,assessmentSlot,submitCurrentAssessment,chooseAssessment} from '../src/domain/assessment.js';

const choices = ['a','b','c'].map(id => ({id,label:id.toUpperCase(),text:id}));
const multi = {choices,type:'multipleChoice',correctChoiceIds:['a','b'],selection:{mode:'exact',count:2}};
const fixed = {choices,type:'answerSet',grading:{method:'exactChoiceSet'},correctChoiceIds:['a','b'],answerSet:{slots:['1','2']}};

test('the prompt controls when to submit, independently of the answer key',()=>{
  assert.equal(canSubmitIds({type:'singleChoice'},['a','b']),false);
  assert.equal(canSubmitIds(multi,['a']),false);
  assert.equal(canSubmitCaseField(fixed,'["a"]'),false);
  assert.equal(canSubmitCaseField(fixed,'["a",""]'),false);
  assert.equal(canSubmitIds({...multi,selection:{mode:'all'}},['a']),true);
  assert.equal(canSubmitCaseField({...fixed,answerSet:{}},'["a"]'),true);
  assert.equal(canSubmitValues(['','  ']),false);
  assert.equal(canSubmitValues(['','  0  ']),true);
});

test('the same selection rule works for ordinary, assessment and grouped inputs',()=>{
  const original=['b'];
  assert.deepEqual(changeSelection(multi,original,'a',true),['a','b']);
  assert.deepEqual(original,['b']);
  assert.throws(()=>changeSelection(multi,original,'unknown',true));
  for (const [ids,correct] of [[['b','a'],true],[['a','a'],false],[['a','c'],false]]){
    assert.equal(matchesChoiceAnswer(multi,ids),correct);
    assert.equal(evaluateCaseField(fixed,{value:JSON.stringify(ids)}),correct?'correct':'incorrect');
  }
});

test('a response requiring judgment is distinct from a wrong answer',()=>{
  const decimal={method:'exactDecimal',answers:['1000']};
  assert.equal(gradeValues(decimal,['１，０００．００']),'correct');
  assert.equal(gradeValues(decimal,['1000.001']),'incorrect');
  assert.equal(gradeValues(decimal,['1e3']),'needsReview');
  const terms={method:'unordered',answers:['A','B']};
  assert.equal(gradeValues(terms,['Ｂ',' A ']),'correct');
  assert.equal(gradeValues(terms,['Ａ','A']),'incorrect');
  assert.equal(gradeValues(terms,['A','別表現']),'needsReview');
  assert.equal(gradeValues({method:'exactText',answers:['例']},['別解']),'needsReview');
  assert.equal(gradeValues({method:'self'},[],{skipped:true}),'needsReview');
  assert.equal(gradeValues(fixed.grading,[],{skipped:true}),'incorrect');
  assert.throws(()=>gradeValues({method:'unknown'},[]));
});

test('assistance changes the learning record independently of a matching response',()=>{
  assert.equal(practiceOutcome(true,0,false),'correct');
  assert.equal(practiceOutcome(true,1,false),'assisted');
  assert.equal(practiceOutcome(false,1,false),'incorrect');
  for (const match of [true,false])assert.equal(practiceOutcome(match,2,true),'revealed');
});

test('rejecting an unknown field cannot leave a phantom skipped answer',()=>{
  const run=createCaseRun({status:'reviewed',items:[{id:'item',fields:[{...fixed,id:'field'}]}]});
  const before=structuredClone(run);
  assert.throws(()=>submitCaseField(run,'unknown',undefined,{skip:true}));
  assert.deepEqual(run,before);
});

const material={status:'reviewed',items:[
  {id:'a',fields:[{id:'field',type:'singleChoice',choices,correctChoiceIds:['b'],grading:{method:'exactChoiceSet'}}]},
  {id:'b',fields:[{id:'field',type:'freeText',maxLength:20,grading:{method:'self'}}]}
]};

test('delayed review does not expose a grade until the learner opens it',()=>{
  const run=createCaseRun(material,{mode:'exam'});
  setCaseResponse(run,'a--field','b');
  answerCaseField(run,'a--field');
  assert.equal(run.evaluations['a--field'].outcome,'correct');
  assert.equal(caseResponse(run,'a--field').evaluation,null);
  assert.equal(caseProgress(run).states.get('a--field').canReveal,false);
  assert.deepEqual(caseProgress(run).nextItem('a'),{id:'b',wrapped:false});
  assert.equal(startCaseReview(run),false);
  moveToCaseItem(run,'b');
  setCaseResponse(run,'b--field','試しに書いた回答');
  answerCaseField(run,'b--field');
  const resumed=JSON.parse(JSON.stringify(run));
  assert.equal(caseProgress(resumed).waitingReview,true);
  assert.equal(caseResponse(resumed,'a--field').evaluation,null);
  assert.equal(startCaseReview(resumed),true);
  assert.equal(resumed.progress.currentItemId,'a');
  assert.equal(caseResponse(resumed,'a--field').evaluation.outcome,'correct');
  assert.equal(caseProgress(resumed).states.get('b--field').shown,false);
  moveToCaseItem(resumed,'b');
  assert.equal(caseProgress(resumed).states.get('b--field').needsEvaluation,true);
  assert.equal(mayViewCaseExplanation(resumed),false);
  rateCaseField(resumed,'b--field','meets');
  assert.equal(mayViewCaseExplanation(resumed),true);
  assert.equal(caseProgress(resumed).reviewed,true);
});

test('ending early releases only submitted responses and preserves unsent drafts',()=>{
  const run=createCaseRun(material,{mode:'exam'});
  setCaseResponse(run,'a--field','a');
  assert.equal(startCaseReview(run,{partial:true}),false);
  answerCaseField(run,'b--field',{skip:true});
  assert.equal(caseProgress(run).canEndEarly,true);
  assert.equal(startCaseReview(run,{partial:true}),true);
  assert.equal(run.progress.currentItemId,'b');
  assert.equal(caseProgress(run).states.get('a--field').canReveal,false);
  assert.equal(run.responses['a--field'].value,'a');
  rateCaseField(run,'b--field','notYet');
  assert.deepEqual(caseProgress(run).nextItem('b'),{id:'a',wrapped:true});
  answerCaseField(run,'a--field');
  assert.equal(run.evaluations['a--field'].assisted,true);
  assert.equal(caseProgress(run).reviewed,true);
});

test('finished and submitted have separate meanings for assessment and practice',()=>{
  assert.equal(reviewOpen({timing:'immediate'}),true);
  assert.equal(reviewOpen({timing:'after-all',allSubmitted:true}),true);
  assert.equal(reviewOpen({timing:'after-finish',allSubmitted:true}),false);
  assert.equal(assessmentReviewOpen({status:'in_progress',feedback:'immediate'}),false);
  assert.equal(assessmentReviewOpen({status:'ended_early'}),true);
  assert.throws(()=>reviewOpen({timing:'unknown'}));
  const field={key:'answer',submitted:true,evaluated:true,viewed:true};
  const item={id:'one',fields:[field]};
  assert.throws(()=>sessionProgress([item,item],{timing:'immediate'}));
  const locked=sessionProgress([item],{timing:'after-finish'});
  assert.equal(locked.states.get('answer').shown,false);
  assert.equal(locked.reviewed,false);
});

function choiceRun() {
  return {
    status:'in_progress',currentIndex:0,currentChoiceId:null,size:2,responses:{},
    slots:['first','second'].map(id=>({id,attempt:{questionSnapshot:multi}}))
  };
}

test('practice and paused assessment use the same controls for every selection',()=>{
  const run=choiceRun();
  for(const ids of [[],['a'],['a','b'],['a','b','c']]){
    run.currentChoiceId=ids;
    const restored=JSON.parse(JSON.stringify(run));
    const state=assessmentSlot(restored).answer;
    const attempt={status:'postponed',questionSnapshot:multi,selectedChoiceIds:ids};
    assert.deepEqual(state,practiceAnswerState(attempt));
    assert.equal(state.canSubmit,ids.length===2);
    assert.equal(state.shown,false);
    state.selectedIds.push('extra');
    assert.deepEqual(restored.currentChoiceId,ids);
  }
  const done=practiceAnswerState({status:'correct',questionSnapshot:multi,selectedChoiceIds:['a','b']});
  assert.equal(done.shown,true);
  assert.equal(done.canSubmit,false);
});

test('empty submit never advances, while explicit skip advances without adding an answer',()=>{
  const run=choiceRun();
  assert.throws(()=>submitCurrentAssessment(run));
  chooseAssessment(run,'a');
  assert.throws(()=>submitCurrentAssessment(run));
  assert.equal(run.currentIndex,0);
  assert.deepEqual(run.responses,{});
  submitCurrentAssessment(run,{skip:true});
  const first=assessmentSlot(run,0);
  assert.equal(first.skipped,true);
  assert.equal(first.answered,false);
  assert.equal(first.answer.submitted,true);
  assert.equal(first.answer.shown,false);
  assert.equal(first.answer.canSubmit,false);
  assert.deepEqual(assessmentSlot(run).answer.selectedIds,[]);
  chooseAssessment(run,'a');
  chooseAssessment(run,'b');
  submitCurrentAssessment(run);
  assert.equal(run.status,'completed');
  assert.equal(assessmentSlot(run).answered,true);
  assert.equal(assessmentSlot(run).answer.shown,true);
  assert.equal(assessmentSlot(run).answer.canSubmit,false);
  assert.throws(()=>submitCurrentAssessment(run,{skip:true}));
});
