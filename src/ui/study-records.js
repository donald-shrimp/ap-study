import {recentWeeks} from '../domain/study-records.js';
import {historyHeadingHTML,emptyHistoryHTML} from './study-panels.js';
import {SELF_OUTCOMES} from '../domain/case-study.js';
import {esc} from '../utils.js';
import {diagnosticResult} from '../domain/diagnostic.js';
import {mockLabel} from '../domain/mock.js';

export function assessmentHistoryHTML(groups,qualification,timeZone){
 const date=new Intl.DateTimeFormat('ja-JP',{timeZone,dateStyle:'medium'});
 return Object.entries(groups).map(([kind,{results}])=>{
  if(!results.length)return '';
  const mock=kind==='mock',title=mock?'模試の結果':'実力診断の結果';
  const rows=results.map(run=>{
   const {correct,answered}=diagnosticResult(run,qualification);
   const total=mock?run.size:answered;
   const score=total?`${correct} / ${total}問正解 · ${Math.round(100*correct/total)}%`:'回答なし';
   return `<button class="record-result" data-action="view-result" data-id="${esc(run.id)}">
    <span class="score-history">${mock?esc(mockLabel(run.mockSet.label))+' · ':''}${date.format(new Date(run.completedAt))}${run.status==='ended_early'?' · 部分結果':''}
    <strong>${score}</strong>${results.length>1&&total?`<progress max="${total}" value="${correct}" aria-label="正答率"></progress>`:''}</span><span class="field-arrow" aria-hidden="true">→</span></button>`;
  });
  return `<section class="panel assessment-history" data-kind="${kind}"><h2>${title}</h2>${rows[0]}${rows.length>1?`<details><summary>過去の結果 · ${rows.length-1}件</summary>${rows.slice(1).join('')}</details>`:''}</section>`;
 }).join('');
}

export function activityHTML(activity){
 const {done,total,unit,events,daily,today,week}=activity;
 const rounded=total?Math.round(100*done/total):0;
 const percent=done&&rounded===0?'1%未満':done<total&&rounded===100?'99%超':rounded+'%';
 return `<section class="panel study-counts">
  <h2>学習の進み具合</h2>
  <div class="coverage"><strong>${done} <small>/ ${total}${esc(unit)}</small></strong><span>${percent}</span></div>
  <progress aria-label="完了した教材" max="${total||1}" value="${done}"></progress>
  <dl class="study-stats">${[['今日',daily.get(today)||0],['今週',week],['累計',events.length],['学習日数',daily.size]].map(([label,n],i)=>`<div><dt>${label}</dt><dd>${n}<small>${i===3?'日':'回'}</small></dd></div>`).join('')}</dl>
 </section>`;
}

export function fieldCoverageHTML(activity,id){
 const row=activity.fields.get(id);
 return row?`<span class="small muted field-coverage">完了 ${row.done} / ${row.total}${esc(activity.unit)}</span>`:'';
}

export function evaluationHTML({automatic,self}){
 const ratings=Object.entries(self).filter(([,count])=>count);
 const auto=automatic.count?`<p>自動判定　<strong>${automatic.correct} / ${automatic.count}欄正解</strong></p>`:'';
 return auto+(ratings.length?`<p>自己評価</p><dl class="ratings">${ratings.map(([key,count])=>`<div><dt>${esc(SELF_OUTCOMES[key])}</dt><dd>${count}欄</dd></div>`).join('')}</dl>`:'');
}

export function studyRecordsHTML({activity,performanceHTML='',fieldsHTML='',resultsHTML='',historyHTML=''}){
 const progress=activity.events.length?activityHTML(activity)+calendarHTML(activity):'';
 return historyHeadingHTML()+(progress+performanceHTML+resultsHTML+fieldsHTML+historyHTML||emptyHistoryHTML());
}

const shortDate=date=>Number(date.slice(5,7))+'/'+Number(date.slice(8));
function calendarHTML(activity){
 const weeks=recentWeeks(activity),max=Math.max(1,...weeks.map(w=>w.total));
 const cell=({date,count})=>count===null?'<td></td>':`<td class="${count?'studied':''}" ${date===activity.today?'aria-current="date"':''}><time datetime="${date}"><span class="sr-only">${date.slice(0,7)}-</span>${Number(date.slice(-2))}</time><strong>${count||'–'}<span class="sr-only">回</span></strong></td>`;
 return `<details class="activity-calendar"><summary>学習カレンダーと学習量の推移</summary>
  <div class="panel"><p class="small muted">${shortDate(weeks[0].start)}〜${shortDate(activity.today)} · 日ごとの完了回数</p>
   <table aria-label="直近6週の学習カレンダー"><thead><tr>${[...'月火水木金土日'].map(d=>`<th scope="col">${d}</th>`).join('')}</tr></thead>
   <tbody>${weeks.map(w=>`<tr>${w.days.map(cell).join('')}</tr>`).join('')}</tbody></table>
   <h3>週ごとの学習量</h3>
   ${weeks.map(({start,total})=>`<div class="week-volume"><span>${shortDate(start)}〜</span><progress aria-label="${shortDate(start)}からの週" value="${total}" max="${max}"></progress><b>${total}回</b></div>`).join('')}
   <p class="small muted">同じ問題の解き直しも1回ずつ数えます。今週は今日までの集計です。</p>
  </div></details>`;
}

export function caseTrendHTML(points,topicId){
 const rows=points.map(p=>({date:p.date,value:topicId?p.fields.get(topicId):p.overall}));
 if(rows.filter(r=>r.value?.total).length<2)return '';
 return `<details class="case-trend"><summary>評価の推移</summary><p class="small muted">各時点の直近28日 · 自動判定と自己評価は欄ごとに集計</p>
  ${rows.map(({date,value})=>`<div class="case-point"><strong>${shortDate(date)}</strong><div>${value?.total?evaluationHTML(value):'記録なし'}</div></div>`).join('')}</details>`;
}
