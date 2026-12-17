import {esc} from '../utils.js';
import {numericInstruction} from '../domain/decimal-answer.js';
import {caseResponse,canSubmitCaseField,mayViewAnswer,SELF_OUTCOMES} from '../domain/case-study.js';
import {caseCorrectChoiceIds} from '../domain/case-field.js';
import {feedbackForSlot} from '../domain/case-feedback.js';
import {questionInlineHTML,questionTextHTML} from './question-text.js';
import {writtenAnswerSetHTML} from './written-answer-set.js';
import {writtenTextGrid} from './written-text-grid.js';
import {choiceGroupHTML} from './choice-group.js';
import {answerActionsHTML} from './study-controls.js';
import {answerResultHTML,explanationHTML} from './study-panels.js';

const data=key=>`data-written-key="${esc(key)}"`;
const resultLabel=r=>r?.evaluation?(r.evaluation.source==='automatic'?(r.evaluation.outcome==='correct'?'自動判定：正解':'自動判定：不正解'):'自己評価：'+SELF_OUTCOMES[r.evaluation.outcome]):r?.submittedAt?'評価待ち':'回答途中';

function fieldInput(f,r,key,shown) {
  const locked=!!r?.submittedAt;
  if(f.type==='answerSet')return writtenAnswerSetHTML(f,r,key,shown);
  if(f.type==='singleChoice')return choiceGroupHTML({
    choices:f.choices,legend:f.label,name:'written-'+key,inputAttributes:{'data-written-key':key},
    selectedIds:r?.value?[r.value]:[],locked,presentation:'plain',
    correctIds:shown?caseCorrectChoiceIds(f):null
  });
  if(f.type==='numeric')return `<label class="editor-field numeric-field"><span class="sr-only">${esc(f.label)}</span><span class="numeric-answer"><input type="text" inputmode="decimal" autocomplete="off" ${data(key)} maxlength="${f.maxLength}" value="${esc(r?.value||'')}" ${locked?'readonly':''}><span>${esc(f.numeric.unit)}</span></span>${locked?'':`<span class="small">${esc(numericInstruction(f))}</span>`}</label>`;
  const limit=['shortText','freeText'].includes(f.type)&&f.maxLength<2000?f.maxLength:null;
  const length=[...(r?.value||'')].length;
  const count=limit&&!locked?`<span class="small written-count" id="written-count-${esc(key)}">${length} / ${limit}字</span>`:'';
  const textEditor=limit?writtenTextGrid({value:r?.value||'',limit,locked,attributes:`${data(key)} ${count?`aria-describedby="written-count-${esc(key)}"`:''}`}):
   `<textarea rows="3" ${data(key)} maxlength="${f.maxLength||2000}" ${locked?'readonly':''}>${esc(r?.value||'')}</textarea>`;
  return `<label class="editor-field"><span class="sr-only">${esc(f.label)}</span>${textEditor}${count}</label>`;
}

function fieldResult(slot,r,feedback) {
  const {field:f,key}=slot;
  const isAutomatic=r?.evaluation?.source==='automatic';
  const tone=r?.skipped?'incorrect':isAutomatic?r.evaluation.outcome:'neutral';
  const result=feedbackForSlot(slot,feedback);
  const explanationOpen=(!isAutomatic||r.evaluation.outcome==='incorrect'||result.explanation.length<=180&&!result.explanation.includes('\n'));
  const unit=f.type==='numeric'?' '+f.numeric.unit:'';
  const answer=({text,code})=>`<strong>${code?questionInlineHTML(text):esc(text)}${esc(unit)}</strong>${code?`<span class="written-answer-code">（${esc(code)}）</span>`:''}`;
  const answers=result.answers.length===1?`<p class="reference-answer">${answer(result.answers[0])}</p>`:
   `<ul class="written-answer-list">${result.answers.map(entry=>`<li class="reference-answer">${answer(entry)}</li>`).join('')}</ul>`;
  const rubric=result?.rubric.length?`<ul>${result.rubric.map(p=>`<li>${esc(p)}</li>`).join('')}</ul>`:'';
  const source=result?.source?`<button class="button quiet written-answer-source" data-action="written-reference" data-ref="answer-${esc(key)}">${esc(result.source.label)}を見る</button>`:'';
  const status=resultLabel(r);
  const selfEvaluation=r?.evaluation?`<div class="written-rubric"><p class="written-field-status" id="written-rating-${esc(key)}">${esc(status)}</p>${rubric?`<details><summary>自己評価の基準</summary>${rubric}</details>`:''}</div>`:`<div class="written-rubric"><h4>${rubric?'自己評価の基準':'自己評価'}</h4>${rubric}<div class="written-self" role="group" aria-label="自己評価">${Object.entries(SELF_OUTCOMES).map(([k,label])=>`<button class="button secondary" data-action="written-rate" ${data(key)} data-outcome="${k}">${label}</button>`).join('')}</div></div>`;
  return answerResultHTML({
    fieldKey:key,tone,title:isAutomatic?(r.skipped?'未回答':status):'公式解答例',
    contentHTML:`${isAutomatic?'<p class="written-answer-label">正答</p>':''}${answers}${source}${explanationHTML({
      className:'written-explanation',open:explanationOpen,
      bodyHTML:`<div class="explanation rich-question">${questionTextHTML(result.explanation)}</div>`
    })}${isAutomatic?(result.reviewPoint?`<details class="written-rubric"><summary>確認ポイント</summary><p>${esc(result.reviewPoint)}</p></details>`:''):selfEvaluation}`
  });
}

function fieldActions(slot,run,response,waitingReview) {
  const {field,key,item}=slot;
  const attributes={'data-written-key':key};
  if(response?.submittedAt){
    const reveal=!waitingReview&&mayViewAnswer(run,key);
    return `<p class="written-field-status">${response.skipped?'未回答':'回答済み'}</p>`+
      (reveal?answerActionsHTML({submit:'written-answer',label:'解答・解説を見る',enabled:true,secondary:true,attributes}):'');
  }
  const individual=item.fields.length>1;
  return answerActionsHTML({
    submit:'written-submit',enabled:canSubmitCaseField(field,response?.value),attributes,
    alternative:'written-skip',alternativeLabel:run.mode==='learning'?'解答を見る':'分からない',
    secondary:individual,className:individual?'written-individual-actions':''
  });
}

export function writtenFieldHTML(slot,run,{showLabel,waitingReview,feedback}) {
  const {field,key}=slot;
  const response=caseResponse(run,key);
  const shown=run.assistance.viewedFields.includes(key)&&mayViewAnswer(run,key);
  return `<section class="written-field" ${data(key)}>
    ${showLabel?`<h3>${esc(field.label)}</h3>`:''}
    ${fieldInput(field,response,key,shown)}
    ${shown?fieldResult(slot,response,feedback):fieldActions(slot,run,response,waitingReview)}
  </section>`;
}
