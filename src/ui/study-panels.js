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

export function homeAssessmentsHTML(entries){
 const icons={
  diagnostics:'M4 20V11M10 20V5M16 20v-8M22 20H2',
  mocks:'M9 4H5v17h14V4h-4M9 2h6v5H9zM8 12h8M8 16h5'
 };
 if(!entries.length)return '';
 return `<div class="home-assessments" role="group" aria-label="診断と模試">${entries.map(({view,title,detail})=>`
  <button class="button assessment-card" data-view="${esc(view)}">
   <span class="assessment-title"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[view]}"/></svg><span>${esc(title)}</span></span>
   <span class="assessment-detail"><span>${esc(detail)}</span><span class="assessment-arrow" aria-hidden="true">→</span></span>
  </button>`).join('')}</div>`;
}

export function problemToolsHTML(links){
 return `<div class="problem-tools">${links.filter(Boolean).join('')}</div>`;
}

export function dailyStudyHTML(today,unit='問',due=0,reviewed=false){
 if(!due&&!today)return '';
 const praise=reviewed?'復習までやり切りましたね！':today===1?'いいスタートですね！':'コツコツ積み重ねましたね！';
 const count=`<span class="daily-count">${due?'あと':'今日は'}<strong>${due||today}</strong>${due?'問':esc(unit)+'！'}</span>`;
 return `<section class="daily-study ${due?'daily-review':'daily-done'}" aria-label="${due?'今日の復習':'今日の学習'}">
  <span class="daily-icon" aria-hidden="true"></span>
  <div class="daily-message">${due?`<span>今日の復習</span>${count}`:`${count}<span>${praise}</span>`}</div>
  ${due?'<button class="button primary" data-action="daily-review">復習する<span aria-hidden="true">→</span></button>':''}
 </section>`;
}

export function historyHeadingHTML() {
  return '<div class="page-heading heading-row"><h1>学習記録</h1><button class="button quiet" data-view="planning">学習計画</button></div>';
}

export function emptyHistoryHTML() {
  return '<section class="panel"><p>まだ学習記録はありません。</p><p class="small muted">学習を終えると、ここに進み具合や回答履歴が表示されます。</p></section>';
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
