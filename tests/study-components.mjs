import test from 'node:test';
import assert from 'node:assert/strict';
import {choiceGroupHTML,questionChoicesHTML} from '../src/ui/choice-group.js';
import {answerActionsHTML,topicButtonHTML} from '../src/ui/study-controls.js';
import {answerResultHTML} from '../src/ui/study-panels.js';

const choices = [
  {id:'a',label:'ア',text:'A < B'},
  {id:'b',label:'イ',text:'B > A'}
];
const question = {type:'singleChoice',choices,correctChoiceId:'b'};

test('locked choices disclose neither results nor answer labels before review',()=>{
  const html=choiceGroupHTML({legend:'問1',choices,locked:true,selectedIds:['a']});
  assert.match(html,/<fieldset [^>]*disabled/);
  assert.match(html,/class="choice selected"/);
  assert.doesNotMatch(html,/correct-choice|wrong-choice|（正解）|（あなたの回答）/);
});

test('ordinary and assessment questions share selection but retain their storage values',()=>{
  const practice=questionChoicesHTML(question,{name:'answer',valueFor:(_,i)=>i,selectedIds:['a'],correctIds:['b']});
  assert.match(practice,/name="answer" value="0" checked/);
  assert.match(practice,/choice selected wrong-choice/);
  assert.match(practice,/choice correct-choice/);
  assert.match(practice,/（あなたの回答）/);
  const exam=questionChoicesHTML(question,{name:'diagnostic-answer',selectedIds:['a']});
  assert.match(exam,/name="diagnostic-answer" value="a" checked/);
  assert.doesNotMatch(exam,/correct-choice|wrong-choice|disabled|（正解）/);
});

test('multiple selections, label-only options and escaping survive a shared render',()=>{
  const html=choiceGroupHTML({legend:'<Q>',multiple:true,choices:[...choices,{id:'c',label:'<C>'}],
    selectedIds:['a','c'],correctIds:['a','b'],presentation:'label',inputAttributes:{'data-written-key':'a"b'}});
  assert.equal(html.match(/type="checkbox"/g).length,3);
  assert.equal(html.match(/class="choice selected/g).length,2);
  assert.match(html,/choice selected correct-choice/);
  assert.match(html,/choice selected wrong-choice/);
  assert.match(html,/data-written-key="a&quot;b"/);
  assert.match(html,/&lt;C&gt;/);
  assert.doesNotMatch(html,/<Q>|<C>/);
  const codes=questionChoicesHTML({...question,choicePresentation:'codes'},{name:'answer'});
  assert.doesNotMatch(codes,/choice-text/);
});

test('actions preserve ordering and only disable submission for an empty field',()=>{
  const buttons=answerActionsHTML({submit:'save',enabled:false,alternative:'skip'});
  assert.match(buttons,/data-action="save" disabled>回答する/);
  assert.match(buttons,/data-action="skip" *>解答を見る/);
  assert.ok(buttons.indexOf('save')<buttons.indexOf('skip'));
  const topic=topicButtonHTML({title:'<T>',attributes:{'data-topic':'"x'}});
  assert.match(topic,/&lt;T&gt;/);
  assert.match(topic,/data-topic="&quot;x"/);
});

test('result regions keep the page focus target and per-field accessible headings',()=>{
  const page=answerResultHTML({tone:'incorrect',title:'不正解',contentHTML:''});
  assert.match(page,/id="result-heading" tabindex="-1"/);
  const field=answerResultHTML({fieldKey:'one',tone:'neutral',title:'公式解答例',contentHTML:''});
  assert.match(field,/aria-labelledby="written-answer-one"/);
  assert.match(field,/<h4 id="written-answer-one">公式解答例/);
  assert.doesNotMatch(field,/result-correct|result-incorrect/);
});
