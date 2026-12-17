import {esc} from '../utils.js';

export const controlAttributes=values=>Object.entries(values).filter(([,v])=>v!==undefined&&v!==null).map(([k,v])=>`${k}="${esc(String(v))}"`).join(' ');
export function studyEntryButton({label,primary=false,field=false,attributes={},disabled=false,title,cue=''}){
 return `<button class="button ${field?'study-field-entry':'study-entrance'} ${primary?'primary':'secondary'}" ${controlAttributes(attributes)} ${disabled?'disabled':''} ${title?`title="${esc(title)}"`:''}><span>${esc(label)}</span><span class="entry-cue">${esc(cue)}<span aria-hidden="true">→</span></span></button>`;
}
export function studyBackButton({action,view,label='中断',home=false,back=false}){
 const icon=back?'<svg class="study-back-icon" viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M8 4l-6 6 6 6M2 10h16"/></svg>':home?'<svg class="study-back-icon" viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M2.5 9 10 3l7.5 6M5 7v10h4v-5h2v5h4V7"/></svg>':'<svg class="study-back-icon" viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><rect x="4" y="3" width="4" height="14" rx="1" fill="currentColor"/><rect x="12" y="3" width="4" height="14" rx="1" fill="currentColor"/></svg>';
 return `<button class="button study-back-button" ${controlAttributes({'data-action':action,'data-view':view})}>${icon}${esc(label)}</button>`;
}
export function studyExitButton(destination,{homeAction,homeLabel='ホーム'}={}){
 const button=(label,attributes)=>`<button class="button secondary" ${controlAttributes(attributes)}>${esc(label)}</button>`;
 const {view}=destination;
 switch(view){
  case 'direct':{
   const names={flashcards:'単語帳',study:'元の学習',materials:'検索結果',history:'学習記録',review:'解き直し'};
   return button((names[destination.source]||'元の画面')+'に戻る',{'data-action':'direct-return'});
  }
  case 'review':return button('解き直しに戻る',{'data-view':view,'data-review-topic-id':destination.topicId||'','data-review-part-id':destination.examPartId||''});
  case 'planning':return button('学習計画に戻る',{'data-view':view});
  case 'pack':return button('この試験回に戻る',{'data-action':'written-pack','data-pack':destination.packId});
  case 'topics':return button('分野の一覧に戻る',{'data-view':view});
  case 'home':return button(homeLabel,homeAction?{'data-action':homeAction}:{'data-view':view});
  default:throw Error('学習後の戻り先を確認できません。');
 }
}
export function aiQuestionButton({action,attributes={}}){
 return `<button class="button" type="button" ${controlAttributes({'data-action':action,...attributes})}><svg width="19" height="19" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M4 3h12v10H8l-4 4V3Z"/><path d="M7 7h6M7 10h4"/></svg>AIに聞く</button>`;
}

// Caller owns the action and timing. Keep the controls in a fixed reading order.
export function answerActionsHTML({
  submit, enabled, label='回答する', alternative, alternativeLabel='解答を見る',
  attributes={}, secondary=false, className=''
}) {
  const button = (action,text,style,disabled=false) =>
    `<button type="button" class="button ${style}" ${controlAttributes({'data-action':action,...attributes})} ${disabled?'disabled':''}>${esc(text)}</button>`;
  return `<div class="answer-actions${className?' '+esc(className):''}">
    ${button(submit,label,secondary?'secondary':'primary',!enabled)}
    ${alternative?button(alternative,alternativeLabel,'quiet'):''}
  </div>`;
}

export function topicButtonHTML({title,attributes,detailsHTML='',resume=false,ariaLabel}) {
  return `<button class="field-start" ${controlAttributes({...attributes,'aria-label':ariaLabel})}>
    <span class="field-copy"><span class="field-title"><strong>${esc(title)}</strong></span>${detailsHTML}</span>
    <span class="field-direction">${resume?'<span class="field-resume-label">続きから</span>':''}<span class="field-arrow" aria-hidden="true">→</span></span>
  </button>`;
}
