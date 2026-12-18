import {questionTextHTML} from './question-text.js';
import {questionChoicesHTML} from './choice-group.js';
import {esc} from '../utils.js';

// *HTML slots are rendered by the caller. Plain values are escaped here.
export function studyHomeHTML({entriesHTML, note='', contentHTML=''}) {
  return `<div class="home-core">
    <section class="panel quick-start-panel hero-start study-entry">
      <h1 class="entry-heading">とりあえずはじめる</h1>
      <div class="quick-start entry-list">${entriesHTML}</div>
      ${note?`<p class="small start-note">${esc(note)}</p>`:''}
    </section>${contentHTML}
  </div>`;
}

export function historyHeadingHTML(title='学習記録', {topics=false}={}) {
  const link = topics ? '<button class="button quiet" data-view="topics">分野を選ぶ →</button>'
    : '<button class="button quiet" data-view="planning">学習計画</button>';
  return `<div class="page-heading heading-row"><h1>${esc(title)}</h1>${link}</div>`;
}

export function emptyHistoryHTML(action, unit='問') {
  return `<section class="panel"><p>まだ学習記録はありません。</p><button class="button primary" data-action="${esc(action)}">1${esc(unit)}解く</button></section>`;
}

export function studyToolbarHTML(controlsHTML, {className=''}={}) {
  return `<div class="study-toolbar${className?' '+esc(className):''}">${controlsHTML}</div>`;
}

export function questionMetaHTML(topic, session, {extraHTML='',className=''}={}) {
  return `<div class="question-meta${className?' '+esc(className):''}"><span class="badge">${esc(topic)}</span>${session?`<span>${esc(session)}</span>`:''}${extraHTML}</div>`;
}

// Practice, diagnostics and mocks share the reading order. The feature
// supplies its own image controls, disclosure state and navigation.
export function questionPanelHTML(q, {
  session, choices, contextHTML='', sourceImagesHTML, figureHTML='', footerHTML, className=''
}) {
  const stem=q.stem?`<div class="question-stem rich-question">${questionTextHTML(q.stem)}</div>`:sourceImagesHTML(q);
  return `<article class="panel question-panel${className?' '+esc(className):''}">
    ${questionMetaHTML(q.topic,`${session} · 問${q.number}`)}
    ${contextHTML}${stem}${figureHTML}
    ${questionChoicesHTML(q,choices)}
    ${footerHTML}
  </article>`;
}

export function explanationHTML({open,summary='解説',bodyHTML,className=''}) {
  return `<details${className?` class="${esc(className)}"`:''}${open?' open':''}>
    <summary>${esc(summary)}</summary>${bodyHTML}
  </details>`;
}

export function answerResultHTML({tone,title,fieldKey,contentHTML}) {
  const field = fieldKey !== undefined;
  const heading = field ? 'h4' : 'h2';
  const id = field ? 'written-answer-'+esc(fieldKey) : 'result-heading';
  const region = field ? `aria-labelledby="${id}"` : 'id="result" aria-label="解答と解説"';
  return `<section class="result result-${esc(tone)}${field?' written-answer':''}" ${region}>
    <${heading} id="${id}"${field?'':' tabindex="-1"'}>${esc(title)}</${heading}>
    ${contentHTML}
  </section>`;
}
