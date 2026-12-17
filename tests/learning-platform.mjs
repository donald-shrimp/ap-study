import test from 'node:test';
import assert from 'node:assert/strict';
import {canSubmitValues,gradeValues,practiceOutcome} from '../src/domain/answer-grading.js';
import {canSubmitIds,changeSelection,matchesChoiceAnswer} from '../src/domain/question-format.js';
import {canSubmitCaseField,evaluateCaseField} from '../src/domain/case-field.js';
import {createCaseRun,submitCaseField} from '../src/domain/case-study.js';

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
