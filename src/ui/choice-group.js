import {controlAttributes} from './study-controls.js';
import {esc} from '../utils.js';
import {isMultiple,selectionInstruction} from '../domain/question-format.js';
import {questionTextHTML} from './question-text.js';

function choiceContent(choice, presentation) {
  const {label, text, image} = choice;
  if (presentation === 'label' && !text && !image) {
    return `<span class="choice-text">${esc(label)}</span>`;
  }
  const code = `<span class="choice-code">${esc(label)}</span>`;
  if (presentation === 'codes' || (!text && !image)) return code;
  const figure = image ? `<img src="${esc(image)}" alt="選択肢${esc(label)}の図">` : '';
  const body = presentation === 'plain' ? esc(text) : questionTextHTML(text || '');
  return `${code}<div class="choice-text rich-question">${figure}${body}</div>`;
}

// Locked answers can still be private. Only supply correctIds after disclosure.
export function choiceGroupHTML({
  choices, legend, showLegend=false, multiple=false, name, selectedIds=[],
  locked=false, correctIds=null, presentation, valueFor=choice=>choice.id,
  inputAttributes={}, groupAttributes={}
}) {
  const shown = correctIds !== null;
  const attributes = controlAttributes({name,...inputAttributes});
  const rows = choices.map((choice, index) => {
    const selected = selectedIds.includes(choice.id);
    const correct = shown && correctIds.includes(choice.id);
    const classes = ['choice', selected && 'selected', correct && 'correct-choice',
      shown && selected && !correct && 'wrong-choice'].filter(Boolean).join(' ');
    return `<label class="${classes}">
      <input type="${multiple?'checkbox':'radio'}" ${attributes} value="${esc(valueFor(choice,index))}" ${selected?'checked':''} ${locked?'disabled':''}>
      ${choiceContent(choice,presentation)}
      ${correct?'<span class="sr-only">（正解）</span>':''}${shown&&selected?'<span class="sr-only">（あなたの回答）</span>':''}
    </label>`;
  });
  return `<fieldset class="choices" ${controlAttributes(groupAttributes)} ${locked?'disabled':''}>
    <legend class="${showLegend?'':'sr-only'}">${esc(legend)}</legend>${rows.join('')}
  </fieldset>`;
}

export function questionChoicesHTML(question, {name, selectedIds, valueFor, correctIds=null}) {
  const multiple = isMultiple(question);
  return choiceGroupHTML({
    name, selectedIds, valueFor, multiple, correctIds, choices:question.choices,
    locked:correctIds!==null, presentation:question.choicePresentation,
    legend:correctIds!==null?'選択と正解':selectionInstruction(question),
    showLegend:multiple || correctIds!==null
  });
}

// Radio selection also clears the previously checked sibling. Scope updates to
// one group so other fields in the same question keep their own selections.
export function updateChoiceSelection(input) {
  const group=input.closest('.choices');
  if(!group)return;
  for(const row of group.querySelectorAll('.choice')){
    row.classList.toggle('selected',row.querySelector('input').checked);
  }
}
