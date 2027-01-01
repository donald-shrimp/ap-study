import {esc} from '../utils.js';
import {studyBackButton} from './study-controls.js';
import {problemToolsHTML} from './study-panels.js';
import {examOverview,filterExam,remainingExam} from '../domain/exam-sessions.js';

export function problemHeading(enabled){
 return `<div class="page-heading"><h1>問題</h1>${enabled?`<button class="button secondary find-questions" data-view="materials"><svg viewBox="0 0 20 20" width="17" height="17" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="8" cy="8" r="5.8"/><path d="m12.4 12.4 5.4 5.4"/></svg>問題を探す</button>`:''}</div>`;
}

export function problemActions(features,{pendingHTML='',written=false}={}){
 const {sessions,unseen,completed,pending,cards,assessments}=features;
 return problemToolsHTML([
  sessions.length&&'<button class="button secondary" data-action="written-packs">試験回から選ぶ</button>',
  unseen&&`<button class="button secondary" data-action="${written?'written-unseen':'unseen'}">未着手の問題</button>`,
  (completed||!written&&pending)&&`<button class="button secondary" ${written?'data-action="written-review"':'data-view="review"'}>解き直し${pending&&!written?'・中断中':''}</button>`,
  pendingHTML,
  cards&&'<button class="button secondary" data-action="cards-open">単語帳</button>',
  ...assessments.map(({view,title,action})=>`<button class="button secondary" data-view="${esc(view)}">${esc(title)}<small>${esc(action)}</small></button>`)
 ]);
}

function progress(exam,unit){
 return [`完了 ${exam.done} / ${exam.items.length}${unit}`,exam.paused.length&&`中断 ${exam.paused.length}${unit}`,
  exam.excluded&&`法令改正で${exam.excluded}${unit}除外`,exam.partial&&'一部収録'].filter(Boolean).join(' · ');
}
function listHTML(exams,unit){
 return `<div class="page-heading"><h1>試験回から選ぶ</h1>${studyBackButton({view:'topics',label:'問題に戻る',back:true})}</div>
 <div class="case-pack-grid">${exams.map(e=>`<button class="button secondary case-pack-card" data-action="written-pack" data-pack="${esc(e.id)}">
  <span class="field-copy"><strong>${esc(e.label)}</strong><small>${esc(progress(e,unit))}</small></span>
  <span class="field-arrow" aria-hidden="true">→</span></button>`).join('')}</div>
 ${exams.length?'':'<p class="empty">現在利用できる試験回はありません。</p>'}`;
}
function itemHTML(i,exam){
 const {material:m}=i;
 const generic=m.title?.endsWith('問'+i.number);
 const excerpt=m.stem&&!m.stem.includes('$')?m.stem.slice(0,36)+(m.stem.length>36?'…':''):'';
 const title=(generic?m.concept||excerpt||i.topic:m.title)||i.topic;
 const meta=[i.topic!==title&&i.topic,i.resume?'中断中':i.done?'完了':!i.attempted?'未着手':'',!i.usable&&'未保存'].filter(Boolean);
 return `<article class="written-case-option"><button class="field-start" data-action="written-start" data-id="${esc(i.id)}" data-pack="${esc(exam.id)}" data-order="number" ${i.usable?'':'disabled'}>
  <span class="field-copy"><strong>問${esc(String(i.number))} · ${esc(title)}</strong>
  <span class="small muted">${esc(meta.join(' · '))}</span></span><span class="field-arrow" aria-hidden="true">→</span></button></article>`;
}
function detailHTML(exam,items,{unit,modeHTML,offline},filters){
 const paused=exam.paused[0],usable=items.filter(i=>i.usable).length;
 const topics=[...new Set(exam.items.map(i=>i.topic).filter(Boolean))];
 const problem=!exam.items.length?'法令改正のある問題を除外中です。':!items.length?'条件に合う問題はありません。':
  usable<items.length?'未保存の問題は接続後に解けます。':'';
 const start=(action,label,primary)=>`<button class="button ${primary?'primary':'secondary'}" data-action="${action}" data-pack="${esc(exam.id)}" ${usable?'':'disabled'}>${label}</button>`;
 return `<div class="page-heading"><h1>${esc(exam.label)}</h1>${studyBackButton({action:'written-packs',label:'試験回の一覧',back:true})}</div>
 <section class="panel exam-summary"><p class="muted">${esc(progress(exam,unit))}</p>
 ${paused?`<button class="button primary exam-resume" data-action="exam-resume" data-id="${esc(paused.resume.id)}" ${paused.usable?'':'disabled'}>続きから · 問${esc(String(paused.number))}</button>`:''}
 ${modeHTML}
 <div class="case-search exam-filter">
 <input type="search" name="exam-query" placeholder="この試験回を検索" aria-label="この試験回を検索" value="${esc(filters.query||'')}">
 ${topics.length>1?`<select name="exam-topic" aria-label="分野"><option value="">すべての分野</option>${topics.map(t=>`<option ${filters.topic===t?'selected':''}>${esc(t)}</option>`).join('')}</select>`:''}
 <label class="confidence"><input type="checkbox" name="exam-unseen" ${filters.unseen?'checked':''}>未着手のみ</label></div>
 <p class="small muted" role="status">演習対象 ${usable}${esc(unit)}${problem?' · '+problem:''}</p>
 <div class="button-row">${start('written-sequence','番号順で解く',!paused)}${start('written-recommend','おすすめで解く',false)}</div>
 ${offline?`<button class="button quiet" data-action="offline-open" data-exam="${esc(exam.id)}" data-pack="${esc(exam.id)}">この試験回を端末に保存</button>`:''}
 </section><section class="panel exam-items"><h2>問題一覧 · ${items.length}${esc(unit)}</h2>${items.map(i=>itemHTML(i,exam)).join('')}</section>`;
}

// Filters and scroll positions belong to the browser, never to ordinary search.
export function createExamBrowser(){
 let filters={},selected=null,listPosition,detailPosition,restore;
 function select(id){
  if(selected!==id){filters={};detailPosition=null;}
  selected=id;
 }
 function remember(el){
  const pos={y:window.scrollY,id:el.dataset.id,action:el.dataset.action};
  if(el.closest('.case-pack-grid'))listPosition={...pos,id:el.dataset.pack};
  else if(el.closest('.exam-summary,.exam-items'))detailPosition=pos;
 }
 function open(el){
  remember(el);
  if(el.dataset.action==='written-packs'){restore=listPosition;return 'packs';}
  select(el.dataset.pack);
  if(!el.closest('.case-pack-grid'))restore=detailPosition;
  return 'pack';
 }
 function restorePosition(root){
  const pos=restore;restore=null;
  if(!pos)return;
  const target=[...root.querySelectorAll('[data-action]')].find(el=>el.dataset.action===pos.action&&
   (!pos.id||pos.id===(el.dataset.id||el.dataset.pack)));
  target?.focus({preventScroll:true});window.scrollTo(0,pos.y);
 }
 function input(el,getData){
  if(!el.closest('.exam-filter'))return false;
  filters[el.name.slice(5)]=el.type==='checkbox'?el.checked:el.value;
  // Keep controls mounted while the user types, including IME composition.
  const data=getData(),{exam,items}=model(data);
  if(!exam)return true;
  const template=document.createElement('template');
  template.innerHTML=detailHTML(exam,items,data,filters);
  for(const selector of ['.exam-summary [role=status]','.exam-summary .button-row','.exam-items']){
   document.querySelector(selector)?.replaceWith(template.content.querySelector(selector));
  }
  return true;
 }
 function model(data){
  const exams=examOverview(data),exam=exams.find(e=>e.id===selected);
  return {exams,exam,items:exam?filterExam(exam,filters,data.matches):[]};
 }
 function html(data,id){
  select(id);
  const {exams,exam,items}=model(data);
  return exam?detailHTML(exam,items,data,filters):listHTML(exams,data.unit);
 }
 function start(el,data){
  const {exam,items}=model(data);
  if(!exam||exam.id!==el.dataset.pack)throw Error('試験回を選び直してください。');
  remember(el);
  const id=el.dataset.id,order=el.dataset.action==='written-recommend'?'recommended':'number';
  const scope={examId:exam.id,order,itemIds:items.filter(i=>i.usable).map(i=>i.id)};
  if(!scope.itemIds.length)throw Error('この範囲には今解ける問題がありません。');
  return {scope:id?remainingExam(scope,id):scope,pending:id&&items.find(i=>i.id===id)?.resume};
 }
 return {html,input,start,open,remember,restorePosition};
}
