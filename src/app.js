import {problemFeatures,remainingExam,examOrder,sameExamSelection} from './domain/exam-sessions.js';
import {createExamBrowser} from './ui/exam-sessions.js';
import {updateChoiceSelection} from './ui/choice-group.js';
import {qualificationSyncLabels} from './domain/sync-status.js';
import {legalStudyAllowed} from './domain/legal-context.js';
import {requiredQuestionAssets} from './domain/offline-assets.js';
import {createWrittenFeature} from './features/written.js';
import {buildWrittenAIPrompt} from './domain/case-study.js';
import {buildAIPrompt} from './features/ai-handoff.js';
import {encodeState,decodeState,serializeBackup,MAX_BACKUP_BYTES} from './storage/backup.js';
import {mergeBackupState} from './storage/merge-backup.js';
import {isMultiple,chosenIds} from './domain/question-format.js';
import {canUseQuestion} from './domain/content-policy.js';
import {trendDetailHTML} from './ui/learning-trend.js';
import {createPersonalFeature} from './features/personal.js';
import {createLearningFeature} from './features/learning.js';
import {initPWA, savedAssetURLs} from '../pwa.js';
import {$,esc,now,day,dateText,timeText} from './utils.js';
import {makeState,complete,practiceAnswerState,labels,hintTotal,enriched,hintKind,createAttempt,openHint,gradeAttempt,finalizeAttempt,selectAnswer,toggleChoice} from './domain/study.js';
import {ordinaryRecords} from './domain/study-records.js';
import {createProgress} from './domain/review.js';
import {learningFields,learningTrend} from './domain/analytics.js';
import {allowsQuestion,contextLabel,attemptEntryMode} from './domain/study-context.js';
import {createCardFeature} from './features/cards.js';
import {chooseNextAction,chooseFieldAction} from './domain/next-action.js';
import {activeTab,sessionRoute,resultDestination,isDailyReview,planScope,practiceScope,practiceContext,startPractice,resumePractice,directEntry,directDestination} from './domain/session-navigation.js';
import {practicePool,selectPractice} from './domain/practice.js';
import {activePhase} from './domain/analytics.js';
import {createViews} from './ui/views.js';
import {createStateValidator} from './storage/validate.js';
import {createLocalStore} from './storage/local.js';
import {loadCatalog,appRoot} from './content/catalog.js';
import {initAccountControls,guestAttemptId} from './sync/account.js';
import {createPlanningFeature} from './features/planning.js';
import {createAIHandoff} from './features/ai-handoff.js';
import {preferredQualification,rememberQualification,qualificationChooserHTML,installQualificationSwitch} from './ui/qualification-navigation.js';
import {rememberedPart,rememberPart,resolveStudyTarget,targetLabel} from './domain/study-target.js';
import {hasGuestImport} from './domain/guest-import.js';
import {createWorkspaceStore} from './storage/workspace.js';
import {setSyncStatus} from './ui/sync-status.js';

let store, content, qualification, account, planner, cards, learning, personal, written;
let initializing=true;
let targetPartId=null;
const entryHome=new URL(location.href).searchParams.get('entry')==='home';
const isWritten=()=>qualification?.examParts.some(p=>p.id===targetPartId&&p.unit==='cases');
const activeView=()=>isWritten()?written?.view()||'home':state.view;
let recordPosition=null;
function rememberRecord(el){
 recordPosition={action:el.dataset.action,id:el.dataset.id,y:window.scrollY,
  expanded:[...main.querySelectorAll('details[open]>summary')].map(el=>el.textContent)};
}
const activeState=()=>({...state,view:activeView(),fromHistory:!!recordPosition&&recordPosition.id===state.currentRunId});
let studyContext=null;
let trendTopicId=null,trendPointDate=null;
let fieldPartId=null,topicPartId=null,reviewTopicId=null,reviewPartId=null,displayedNextAction=null,displayedEntryActions=null;
let questionIndex = new Map(), progress = createProgress([]);
let catalog = {year:'', season:'', topic:'', query:'', enriched:false, page:1};
const PAGE_SIZE=20;
const examLabel=q=>q.packLabel || `${q.year}年 ${qualification.seasonLabels?.[q.season] || q.season}`;
let base = [], state = makeState(), storageOK = true, corruptRaw = null, editId = null;
const main = $('#main');
const appearanceKey=`hitomon-${appRoot.pathname}appearance`;
const appearanceControls=[...document.querySelectorAll('#appearance-background,#appearance-font')];
function applyAppearance(values){
  for(const control of appearanceControls){
    const candidate=values?.[control.name];
    control.value=[...control.options].some(option=>option.value===candidate)?candidate:control.options[0].value;
    document.documentElement.dataset[control.name]=control.value;
  }
}
try{applyAppearance(JSON.parse(localStorage.getItem(appearanceKey)));}catch{applyAppearance(null);}

const validateState=createStateValidator({getQuestions:()=>base,getTopics:topics,getQualification:()=>qualification});
const validateDiagnosticState=createStateValidator({getQuestions:()=>base,getTopics:topics,getQualification:()=>qualification,allowDiagnosticOnly:true});
const validateDiagnosticAttempt=a=>validateDiagnosticState({...makeState(),attempts:[structuredClone(a)]});
const progressTimeZone=()=>planner?.plan()?.timeZone||qualification?.timeZone||'Asia/Tokyo';
function rebuildProgress(){progress=createProgress(state.attempts,{timeZone:progressTimeZone()});}
const latest=id=>progress.latest(id);
const previousAttempt=a=>progress.previousAttempt(a);
const improvement=a=>progress.improvement(a);
const reviewInfo=q=>progress.reviewInfo(q);
function nextAction(ignorePaused=false,mode=state.settings.paperMode,entry=false){return chooseNextAction({scope:{examPartId:targetPartId},qualification,questions:base,attempts:planner?.allAttempts()||state.attempts,plan:planner?.plan(),reviewInfo,available:usableOffline,practiceAllowed:q=>studyAllowed(q)&&allowsQuestion(q,mode,studyContext,state.settings.deskQuestionIds),paperless:mode==='paperless',ignorePaused,online,excludedQuestionIds:learning?.deferredIds()||[],resumeAllowed:a=>!entry||resumeMode(a)===mode});}
function resumeMode(a){const mode=attemptEntryMode(a,state.session),q=question(a.questionId)||a.questionSnapshot;return q&&!allowsQuestion(q,mode,studyContext,state.settings.deskQuestionIds)?'all':mode;}
function entryActions(){return Object.fromEntries((qualification.studyContext?['paperless','desk','all']:['all']).map(mode=>[mode,nextAction(false,mode,true)]));}
const examBrowser=createExamBrowser();
function examData(){
 const materials=base.filter(q=>canUseQuestion(q,'practice')&&(q.examPartId||qualification.defaultExamPartId||'objective')===targetPartId);
 return {sessions:problemFeatures(qualification,targetPartId,materials).sessions,materials,
  records:ordinaryRecords(state.attempts,qualification,targetPartId),allowed:studyAllowed,usable:usableOffline,
  topic:q=>q.topic,unit:'問',modeHTML:views().paperModeHTML(),offline:!!qualification.offline,
  matches:q=>allowsQuestion(q,state.settings.paperMode||'all',studyContext,state.settings.deskQuestionIds)};
}
function views(view=state.view){
 const home=view==='home',history=view==='history';
 const plan=planner?.plan();
 const fields=examPartId=>learningFields({qualification,questions:base,attempts:state.attempts,plan,examPartId});
 return createViews({
  partId:targetPartId,
  state:['home','history','topics','materials','review'].includes(view)?{...state,attempts:ordinaryRecords(state.attempts,qualification,targetPartId)}:state,
  workspaceViews:(home||history||view==='topics')&&planner?.store()?planner.views():null,
  qualification:{...qualification,examParts:qualification.examParts.filter(p=>p.id===targetPartId)},
  entryActions:home?(displayedEntryActions||entryActions()):null,
  nextAction:home?(displayedNextAction||nextAction()):null,
  topicFields:view==='topics'?fields(targetPartId):null,
  fieldData:history?fields(fieldPartId||targetPartId):null,
  trendData:history?learningTrend({qualification,attempts:state.attempts,questions:base,plan,examPartId:fieldPartId,topicId:trendTopicId}):null,
  trendPointDate,noteConflictHTML:topicId=>personal?.conflictsHtml(topicId)||'',cardsEnabled:!!cards,
  studyContext,contextLabel:q=>contextLabel(q,studyContext,state.settings.deskQuestionIds),
  fieldPartId,topicPartId,fieldAction,reviewTopicId,reviewPartId,studyAllowed,base:base.filter(q=>canUseQuestion(q,'practice')&&(q.examPartId||qualification.defaultExamPartId||'objective')===targetPartId),catalog,PAGE_SIZE,
  examLabel,question,current,reviewInfo,reviewQuestions,topics,
  topicPool:view==='study'?topicPool:(topic,id,part)=>topicPool(topic,id,part,state.settings.paperMode),
  latest,previousAttempt,improvement,sessionCount,hasFreshTopicQuestion,materialUpdateAvailable,readNote
 });
}
let offlineQuestionIds = new Set();
let online = navigator.onLine;
// Preserve a failed connectivity probe that arrives during cached startup.
let observedNetwork=null;
initPWA({beforeUpdate:async()=>{await personal?.flush();await written?.flush();return store?save():true;}});
const studyAllowed=q=>legalStudyAllowed(q,{excludeOutdated:state.settings.excludeOutdated!==false});
function usableOffline(q) { return online || offlineQuestionIds.has(q.id); }
async function refreshOfflineQuestions() {
  if (!online) {
    const saved = await savedAssetURLs();
    offlineQuestionIds = new Set(base.filter(q => {
      // Grouped choices are already in q.image; hidden per-choice exports are
      // not needed to read or answer the question offline.
      const assets = requiredQuestionAssets(q);
      return saved.has(content.packs.get(q.packId)?.url) && assets.every(src => saved.has(new URL(src, document.baseURI).href));
    }).map(q => q.id));
  }
  $('#offline-status').hidden = online;
  $('#offline-status').textContent = 'オフライン · 保存済みの問題を解けます。';
}
async function setConnection(available) {
  observedNetwork=available;
  available = available && navigator.onLine;
  if (online === available) return;
  online = available; await refreshOfflineQuestions();await written?.refreshAvailability();
  if (base.length && activeView()!=='planning') render(false);
}
window.addEventListener('offline', () => setConnection(false));
window.addEventListener('online', () => setConnection(true));
navigator.serviceWorker?.addEventListener('message', event => {
  if (event.data?.type === 'NETWORK_STATUS' && typeof event.data.online === 'boolean') setConnection(event.data.online);
});
// Image failures must explain what happened rather than leave a broken-image symbol.
document.addEventListener('error', event => {
  const img=event.target;
  if (!(img instanceof HTMLImageElement) || !img.closest('.source-question,.question-figure,.choice,#image-scroll')) return;
  const container=img.closest('figure') || img.parentElement;
  if (container.querySelector('.image-error')) return;
  img.hidden=true;
  const message=document.createElement('p'); message.className='page-note image-error'; message.setAttribute('role','status');
  message.textContent=online ? '問題画像を読み込めませんでした。接続を確認して開き直してください。'
    : 'この問題画像はまだ保存されていません。オンラインで一度開いてください。';
  container.append(message);
}, true);
function question(id) { const q=questionIndex.get(id)||(planner?.allAttempts()||state.attempts).find(a=>a.questionId===id&&a.questionSnapshot)?.questionSnapshot,override=Object.hasOwn(state.overrides,id)?state.overrides[id]:null;return q?{...q,...(override||{}),...(override?{enrichment:'personal',hintStatus:'individual'}:{})}:null; }
function current() { return state.attempts.find(a => a.id === state.currentId); }
const aiHandoff=createAIHandoff({getAttempt:()=>isWritten()?written?.aiSnapshot()?.attempt:current(),buildPrompt:options=>options.question.items?buildWrittenAIPrompt(options):buildAIPrompt(options),getQuestion:a=>isWritten()?written?.aiSnapshot()?.question:({...((a.questionSnapshot||question(a.questionId))||{}),...(a.materialSnapshot||{})}),getQualification:()=>qualification,getBaseURL:()=>document.baseURI,beforeNavigate:async()=>{await written?.flush();return save();}});

function materialUpdateAvailable(a) {
  if(!questionIndex.has(a.questionId))return false;
  const q=question(a.questionId);
  if(!q?.hints)return false;
  const previous=a.materialSnapshot;
  return a.questionVersion!==q.version || hintKind(previous)!==hintKind(q) || ['enrichment','summary','explanation','takeaway'].some(k=>previous[k]!==q[k]) || JSON.stringify(previous.hints)!==JSON.stringify(q.hints) || JSON.stringify(previous.choiceReasons || [])!==JSON.stringify(q.choiceReasons);
}
async function useLatestHints() {
  const old=current(); if(!old || !materialUpdateAvailable(old)) return;
  const carrySelection=!complete(old), selectedIds=chosenIds(old), selected=old.selected, selectedId=old.selectedChoiceId??old.questionSnapshot?.choices[selected]?.id, confidence=old.confidence;
  const created=await start(old.questionId);if(!created)return;
  // A new attempt keeps the previous hint history intact; unseen new hints start closed.
  if(carrySelection) { const a=current();const index=selectedId?a.questionSnapshot.choices.findIndex(c=>c.id===selectedId):selected;if(isMultiple(a.questionSnapshot)){for(const id of selectedIds)toggleChoice(a,id,true);}else selectAnswer(a,index);a.confidence=confidence;save();render(); }
}
function notice(message) { if($('#settings-dialog').open){$('#settings-status').textContent=message;return;}$('#notice').textContent = message; $('#notice').hidden = !message; }
let saves=Promise.resolve(),saveVersion=0,recordMaintenance=null,saveFailureNotice=null;
function save({progressChanged=true,...options}={}) {
  if(recordMaintenance)return Promise.resolve(false);
  if(progressChanged)rebuildProgress();
  const version=++saveVersion;
  if (corruptRaw !== null) { setSyncStatus('local','error',new Error('保存済みの記録を読み取れません。'));notice('保存データを読み取れませんでした。設定から書き出すか、読み込み・初期化で復旧できます。元の記録は上書きしていません。'); return Promise.resolve(false); }
  $('#save-state').textContent='保存中…';
  const operation=store.write(state,options).then(async result=>{
    for(const [before,after] of Object.entries(result.remap)){
      const local=state.attempts.find(a=>a.id===before);if(local){local.id=after;local.continuationOf=before;local.continuedAt=result.attempts.find(a=>a.id===after)?.continuedAt||now();}
      if(state.currentId===before)state.currentId=after;state.session.attemptIds=state.session.attemptIds.map(id=>id===before?after:id);
    }
    if(result.readAll||Object.keys(result.remap).length){
      const ids=new Set(state.attempts.map(a=>a.id));let added=false;
      for(const a of result.attempts)if(!ids.has(a.id)){state.attempts.push(a);ids.add(a.id);added=true;}
      if(added||Object.keys(result.remap).length){
        state.attempts.sort((a,b)=>a.startedAt.localeCompare(b.startedAt)||a.id.localeCompare(b.id));rebuildProgress();
      }
    }
    if(version===saveVersion){storageOK=true;$('#save-state').textContent='この端末に保存済み';setSyncStatus('local','synced');if(saveFailureNotice){for(const id of ['notice','settings-status'])if($('#'+id).textContent===saveFailureNotice){$('#'+id).textContent='';if(id==='notice')$('#'+id).hidden=true;}saveFailureNotice=null;}}
    if(result.learningChanges?.length){await learning?.accept(result.learningChanges);account?.learningChanged();}
    account?.changed();
    return true;
  }).catch(error=>{
    if(version===saveVersion){storageOK=false;$('#save-state').textContent='保存できていません';setSyncStatus('local','error',error);saveFailureNotice=`${error.message || 'ブラウザに保存できません。'} いまの学習は続けられます。「設定」から記録を書き出してください。`;notice(saveFailureNotice);}
    return false;
  });saves=operation;return operation;
}

function reviewQuestions({includeReviewedToday=false}={}) {
 return practicePool({qualification,questions:base,scope:{examPartId:targetPartId},practiceAllowed:studyAllowed})
  .map(q=>({q,info:reviewInfo(q)}))
  .filter(({info})=>info&&(info.needs||info.isDue||(includeReviewedToday&&info.reviewedToday)))
  .sort((a,b)=>Number(b.info.isDue)-Number(a.info.isDue)||a.info.due-b.info.due);
}
function scheduledQuestions(){
 return reviewQuestions().filter(({info})=>info.isDue).map(({q})=>q);
}
async function startDailyReview(){
 const scope={examPartId:targetPartId,intent:'review',returnView:'home',paperMode:'all'};
 const action=chooseNextAction({qualification,questions:scheduledQuestions(),attempts:state.attempts,reviewInfo,
  scope,intent:scope.intent,available:usableOffline,online,excludedQuestionIds:learning?.deferredIds()||[],
  resumeAllowed:a=>isDailyReview(a.practiceScope)});
 if(action.kind==='resume')return resume(action.attemptId);
 if(action.kind==='question')return start(action.questionId,scope);
 go('review');
}
function topics() { return [...new Set(base.map(q => q.topic))]; }
function readNote(topic){const id=qualification.topics.find(t=>t.name===topic)?.id;return Object.hasOwn(state.readingNotes,id)?state.readingNotes[id]:Object.hasOwn(state.readingNotes,topic)?state.readingNotes[topic]:'';}
function practiceTarget(paperMode=state.settings.paperMode){return {qualification,partId:targetPartId,paperMode};}
function scopeOf(session){return practiceScope(session,practiceTarget());}
function eligible(session){return practicePool({qualification,questions:base,scope:scopeOf(session),available:usableOffline,practiceAllowed:q=>studyAllowed(q)&&allowsQuestion(q,session.paperMode||'all',studyContext,state.settings.deskQuestionIds)});}
function topicPool(topic,topicId=null,examPartId=null,paperMode=state.settings.paperMode){return practicePool({qualification,questions:base,scope:{topicId:topicId||qualification.topics.find(t=>t.name===topic)?.id||null,examPartId:examPartId||targetPartId},available:usableOffline,practiceAllowed:q=>studyAllowed(q)&&allowsQuestion(q,paperMode,studyContext,state.settings.deskQuestionIds)});}
function fieldAction(topicId,examPartId=null,paperMode=state.settings.paperMode){return chooseFieldAction({qualification,questions:base,attempts:state.attempts,reviewInfo,topicId,examPartId:examPartId||targetPartId,paperMode,available:usableOffline,practiceAllowed:q=>studyAllowed(q)&&allowsQuestion(q,paperMode,studyContext,state.settings.deskQuestionIds),paperless:paperMode==='paperless',online,excludedQuestionIds:learning?.deferredIds()||[],entryModeFor:resumeMode});}
function sessionCount(){return state.session.attemptIds.filter(id=>complete(state.attempts.find(a=>a.id===id)||{})).length;}
function visitedQuestions(session){
 const pool=eligible(session),ids=new Set(pool.map(q=>q.id)),seen=new Set();
 for(const id of session.attemptIds){const a=state.attempts.find(a=>a.id===id);if(a&&ids.has(a.questionId))seen.add(a.questionId);if(!session.examScope&&session.intent!=='review'&&seen.size===pool.length)seen.clear();}
 return [...seen];
}
function pickQuestion(session=state.session){return selectPractice({qualification,questions:isDailyReview(session)?scheduledQuestions():base,attempts:planner?.allAttempts()||state.attempts,reviewInfo,scope:scopeOf(session),available:usableOffline,practiceAllowed:q=>studyAllowed(q)&&allowsQuestion(q,session.paperMode||'all',studyContext,state.settings.deskQuestionIds),intent:session.intent||'normal',excludedQuestionIds:[...(session.excludedQuestionIds||[]),...(learning?.deferredIds()||[])],visitedQuestionIds:visitedQuestions(session)});}
function hasFreshTopicQuestion(){return pickQuestion().kind==='question';}

function updateTextSize(){
  const size=state.settings.textSize??100;
  document.documentElement.classList.remove('large-text');
  document.documentElement.style.setProperty('--study-text-scale',String(size/100));
  const reset=$('#text-reset');
  if(size===100&&document.activeElement===reset)$('#text-larger').focus({preventScroll:true});
  reset.hidden=size===100;
  $('#text-size').textContent=`${size}%`;
  $('#text-smaller').disabled=size===50;$('#text-larger').disabled=size===140;
}
function changeTextSize(size){state.settings.textSize=size;updateTextSize();save();}
function render(focus = true, preserveY = null) {
  // Local features and Auth restore asynchronously. Keep the loading screen
  // until the active owner's checkpoint is ready, including callback renders.
  if(initializing)return;
  if(!focus&&isWritten()&&document.activeElement?.matches('textarea[data-written-key],input[type="text"][data-written-key]'))return;
  if(!focus&&document.activeElement?.matches('input[data-reading-topic]'))return;
  updateTextSize();
  const displayView=activeView();
  const tab=activeTab(displayView,{record:displayView==='diagnostic'&&!!recordPosition});
  document.querySelectorAll('.nav-item').forEach(b=>{const active=b.dataset.view===tab;b.classList.toggle('active',active);active?b.setAttribute('aria-current','page'):b.removeAttribute('aria-current');});
  if(!isWritten()&&state.view==='home'){displayedEntryActions=entryActions();displayedNextAction=displayedEntryActions[state.settings.lastEntry]||nextAction();}
  if(isWritten()&&written)written.renderInto(main);
  else main.innerHTML = (isWritten()?'<p>大問を読み込んでいます。</p>':['packs','pack'].includes(state.view)?examBrowser.html(examData(),state.view==='pack'?state.session.browseExamId:null):state.view==='mocks'&&planner?planner.views().mocksHTML():state.view==='mock-records'&&planner?planner.views().mockDetailHTML():state.view==='flashcards'&&cards?cards.html():state.view==='planning'&&planner ? planner.views().planningHTML() : state.view==='diagnostics'&&planner ? planner.views().diagnosticsHTML() : state.view==='diagnostic'&&planner ? planner.views().diagnosticHTML() : state.view==='study' && current() ? views().studyHTML() : state.view==='topics' ? views().topicsHTML() : state.view==='review' ? views().reviewHTML() : state.view==='history' ? views().historyHTML() : state.view==='materials' ? views().materialsHTML() : views('home').homeHTML());

  if(activeView()==='planning')planner?.restoreDrafts();
  if (focus) { main.focus({preventScroll:true}); window.scrollTo(0, preserveY ?? 0); }
  if(isWritten())written?.restoreDOM();
  else if(['pack','packs'].includes(state.view))examBrowser.restorePosition(main);
}
let navigation=0;
function go(view,options={}) { if(!store)return;if(isWritten()){navigation++;written?.setView(view).catch(e=>notice(e.message));return;}
 if(view==='topics'&&state.view!=='topics')state.settings.paperMode=state.settings.lastEntry;
 const back=view==='history'&&['diagnostic','study'].includes(state.view)?recordPosition:null;
 if(view!=='diagnostic')recordPosition=null;
 if(view==='history')fieldPartId=targetPartId;
 if(view==='review'){reviewTopicId=options.reviewTopicId||null;reviewPartId=options.reviewPartId||null;}
 // Between list screens only the checkpoint and applied settings can change.
 // A caller leaving a question may also have postponed the previous attempt.
 const checkpointOnly=state.view!=='study'&&!state.currentId;
 const changed=checkpointOnly||options.changedAttempts?new Set(options.changedAttempts):null;
 if(view!=='home'){displayedNextAction=null;displayedEntryActions=null;}navigation++;main.setAttribute('aria-busy','false');state.view=view;
 learning?.apply(changed);
 save(changed?{changedAttempts:[...changed],checkForNewAttempts:true,progressChanged:false}:{});
 render();
 if(back){
  const button=main.querySelector(`[data-action="${back.action}"][data-id="${CSS.escape(back.id)}"]`);
  for(const details of main.querySelectorAll('details'))if(back.expanded.includes(details.querySelector('summary')?.textContent))details.open=true;
  button?.focus({preventScroll:true});
  window.scrollTo(0,back.y);
 }
}
async function pauseStudy(attempt) {
  if(!attempt||complete(attempt))return;
  const token=++navigation,previous={status:attempt.status,updatedAt:attempt.updatedAt};
  attempt.status='postponed';attempt.updatedAt=now();
  state.currentId=null;state.view=sessionRoute('practice').pause;
  const controls=main.querySelectorAll('.study-toolbar,.question-panel');
  controls.forEach(el=>el.inert=true);
  main.setAttribute('aria-busy','true');
  try {
    const saved=await save({changedAttempts:[attempt],checkForNewAttempts:true,progressChanged:false});
    if(token!==navigation)return;
    if(!saved){
      Object.assign(attempt,previous);
      state.currentId=attempt.id;state.view='study';
    } else learning?.apply();
  } finally {
    controls.forEach(el=>el.inert=false);
    if(token===navigation){main.setAttribute('aria-busy','false');render();}
  }
}
let opening=false;
// Starting, resuming and grading all release a deferred question. Commit
// every affected attempt together with the corresponding learning settings.
function savePractice(a,changed=new Set(),{checkForNewAttempts=false}={}){
 changed.add(a);
 const operations=learning?.clearDeferredOperations(a.questionId)||[];
 if(operations.length){
  for(const old of state.attempts)if(old.questionId===a.questionId&&old.deferred!==false){
   old.deferred=false;changed.add(old);
  }
  state.session.excludedQuestionIds=(state.session.excludedQuestionIds||[]).filter(id=>id!==a.questionId);
 }
 const context=!complete(a)&&learning?.contextOperation(a);
 if(context)operations.unshift(context);
 return save({changedAttempts:[...changed],progressChanged:false,checkForNewAttempts,learningOperations:operations});
}
async function start(id, options=null, previous=state.session) {
  if(opening)return;opening=true;const token=++navigation;main.setAttribute('aria-busy','true');notice('教材を読み込んでいます。');
  try {
  const session=options?startPractice(practiceTarget(),options):previous;
  const selection=id?{kind:'question',questionId:id}:pickQuestion(session),q=selection.kind==='question'?question(selection.questionId):null;
  if(!q){notice(selection.reason||'この範囲には現在利用できる問題がありません。');return;}
  if(!studyAllowed(q)){notice('法令改正のある問題は除外中です。');return;}
  if(!practicePool({qualification,questions:[q],scope:scopeOf(session)}).length){notice('この問題は選んだ学習範囲の対象外です。');return;}
  if(!allowsQuestion(q,session.paperMode||state.settings.paperMode,studyContext,state.settings.deskQuestionIds)){notice(`この問題は「${session.paperMode==='paperless'?'身軽に1問':'書いて考える1問'}」の候補ではありません。ホームで「おまかせで1問」を選ぶと、すべての問題を解けます。記録は変更していません。`);return;}
  if(!usableOffline(q)) {notice('この問題はまだオフライン用に保存されていません。接続後に開いてください。');return;}
  await content.ensure(q.id);if(token!==navigation)return;
  const full=question(q.id);if(!studyAllowed(full)){notice('法令改正のある問題は除外中です。');return;}
  if(session.examScope){
   const remaining=remainingExam(session.examScope,q.id);
   const pending=state.attempts.filter(a=>a.questionId===q.id&&!complete(a)&&sameExamSelection(a.practiceScope?.examScope,remaining)&&
    !state.attempts.some(child=>child.continuationOf===a.id)).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt))[0];
   if(pending)return await resume(pending.id);
   session.examScope=remaining;
  }
  state.session=session;if(session.intent!=='direct'){state.settings.lastEntry=session.paperMode||state.settings.paperMode;state.settings.paperMode=state.settings.lastEntry;}
  const old = current(); if(old && !complete(old)) { old.status='postponed'; old.updatedAt=now(); }
  const a=createAttempt(full,{topic:state.session.topic,readingNote:state.session.topic?readNote(state.session.topic):'',contentRevision:state.overrides[q.id]?.revision||'original'});
  a.practiceScope=practiceContext(session,practiceTarget());
  a.entryMode=a.practiceScope.paperMode;
  a.deferred=false;
  state.attempts.push(a);
  state.currentId=a.id;
  state.session.attemptIds.push(a.id);
  state.view=sessionRoute('practice').view;
  await savePractice(a,old&&!complete(old)?new Set([old]):new Set());render();return a;
  }catch(error){notice(error.message);}finally{opening=false;if(token===navigation)main.setAttribute('aria-busy','false');if(token===navigation&&$('#notice').textContent==='教材を読み込んでいます。')notice('');}
}
async function resume(id) {
 const token=++navigation,boundStore=store,identity=await boundStore.identity(),source=await boundStore.remoteDevice(id);if(token!==navigation||boundStore!==store)return;
 await learning?.loadContexts([id]);if(token!==navigation||boundStore!==store)return;
 if(!complete(state.attempts.find(a=>a.id===id)||{})&&identity.owner.startsWith('uid:')&&source&&source!==identity.deviceId&&!learning?.hasContext(id)&&learning?.status()!=='synced')await account?.prepareLearning?.();
 if(token!==navigation||boundStore!==store)return;
 const changed=new Set();learning?.apply(changed);
 const runId=planner?.derivedRun(id);if(runId){await planner.action({dataset:{action:'resume-diagnostic',id:runId}});const detail=document.querySelector(`[data-diagnostic-slot="${id}"]`);if(detail){detail.open=true;detail.scrollIntoView({block:'start'});}return;}
 const target=state.attempts.find(a=>a.id===id);if(!target)return;if(!complete(target)&&!practicePool({qualification,questions:[question(target.questionId)||target.questionSnapshot]}).length){notice('この記録のパートは通常演習に対応していません。回答とヒントは保持しています。');return;}const savedMode=target.entryMode||target.practiceScope?.paperMode,mode=resumeMode(target);if(!complete(target)&&!allowsQuestion(question(target.questionId)||target.questionSnapshot,mode,studyContext,state.settings.deskQuestionIds)){notice('この問題は今の入口の候補ではありません。分野画面で「おまかせ」を選んで、記録から再開できます。記録はそのまま残っています。');return;}main.setAttribute('aria-busy','true');
 try {
  if(questionIndex.has(target.questionId))await content.ensure(target.questionId);if(token!==navigation)return;
  let a=state.attempts.find(a=>a.id===id);if(!a)return;
  // A synchronized checkpoint belongs to its creating device. Continue under
  // a fresh UUID so two devices can both answer without overwriting each other.
  const targetStore=store,identity=await targetStore.identity(),remote=(await targetStore.remoteDevice?.(id));if(token!==navigation||targetStore!==store)return;
  if(!complete(a)&&identity.owner.startsWith('uid:')&&remote&&remote!==identity.deviceId&&learning&&learning.status()!=='synced'&&!learning.hasContext(id)){notice('別端末の再開範囲をまだ取得できません。設定の同期状態を確認してください。回答・ヒントは保持しています。');return;}
  if(!complete(a)&&a.practiceScope?.examScope){
   const q=question(a.questionId);
   if(!q||!examOrder(qualification,targetPartId,a.practiceScope.examScope).includes(a.questionId)||!studyAllowed(q)||!usableOffline(q)){
    notice('現在この試験回の問題は再開できません。記録は保持しています。');return;
   }
  }
  const fork=!complete(a)&&remote&&remote!==identity.deviceId;
  if(fork)a={...structuredClone(a),id:crypto.randomUUID(),continuationOf:id,continuedAt:now(),scrollY:0};
  const session=resumePractice(practiceTarget(mode),a,state.session);
  if(state.view==='history'&&complete(a))Object.assign(session,directEntry(state),{returnRunId:null});
  const old=current();
  if(old&&old.id!==a.id&&!complete(old)){old.status='postponed';changed.add(old);}
  if(fork)state.attempts.push(a);
  state.session=session;
  state.currentId=a.id;
  if(session.intent!=='direct'){state.settings.paperMode=mode;state.settings.lastEntry=mode;}
  a.entryMode=mode;
  if(!complete(a)){
    a.practiceScope=practiceContext(session,practiceTarget(mode));
    a.status='in_progress';
    a.deferred=false;
  }
  state.view=sessionRoute('practice').view;
  await savePractice(a,changed,{checkForNewAttempts:true});
  if(token===navigation){render(true,a.scrollY||0);if(savedMode&&mode!==savedMode)notice('紙ペン指定が変わったため、この中断は「おまかせ」で再開しました。回答・ヒント・分野指定は保持しています。');else if(!savedMode)notice('保存された回答・ヒントで再開しました。入口の情報がない記録は「おまかせ」で、この問題のパートから続けます。保存された分野指定があれば保持します。');return a;}
 }catch(error){notice(error.message);}finally{if(token===navigation)main.setAttribute('aria-busy','false');}
}

async function returnFromDirect() {
  const destination=directDestination(state.session,state.attempts,practiceTarget());
  const old=current();
  if(old&&!complete(old)){old.status='postponed';old.updatedAt=now();}
  if(destination.view==='study'){
    if(!complete(destination.origin))return resume(destination.origin.id);
    const next=pickQuestion(destination.session);
    if(next.kind==='question')return start(next.questionId,null,destination.session);
    state.session=destination.session;
    state.currentId=null;
    const exit=resultDestination(state.session);
    go(exit.view,{reviewTopicId:exit.topicId,reviewPartId:exit.examPartId});
    notice(next.reason);
    return;
  }
  state.currentId=null;
  if(destination.view==='diagnostic')state.currentRunId=destination.runId;
  if(destination.view==='flashcards')return cards.action({dataset:{action:'cards-open'}});
  go(destination.view);
  if(destination.view==='materials'&&old){
    const row=main.querySelector(`#catalog-results [data-action="start"][data-id="${CSS.escape(old.questionId)}"]`);
    row?.focus({preventScroll:true});
    row?.scrollIntoView({block:'nearest'});
  }
}

function finish(status) {
  const a=current(); if(!a || complete(a)) return;
  finalizeAttempt(a,status);progress.update([a]);
  savePractice(a);render(false);
  $('#result-heading')?.focus({preventScroll:true}); $('#result')?.scrollIntoView({block:'start'});
}

function openImage(id,index) {
  const q=question(id),src=q.sourceImages[index];if(!src)return;
  const image=new Image();
  image.src=src;
  image.alt=`${q.source}の拡大画像`;
  image.style.width=`${Math.max(900,q.imageSizes[index].width)}px`;
  openImageDialog(`${examLabel(q)} 問${q.number}`,image);
}
function openImageDialog(title,visual){
  const scroll=$('#image-scroll');
  $('#image-title').textContent=title;
  scroll.replaceChildren(visual);
  $('#image-dialog').showModal();
  scroll.scrollTo(0,0);
}
function openWrittenVisual(button){
  const pane=button.closest('.written-body'),offset=pane.scrollTop;
  $('#image-dialog').addEventListener('close',()=>{
    if(!button.isConnected)return;
    button.focus({preventScroll:true});
    pane.scrollTop=offset;
  },{once:true});
  const figure=button.closest('figure'),image=button.querySelector('img');
  if(figure&&image){
    const enlarged=new Image();
    enlarged.src=image.currentSrc||image.src;
    enlarged.alt=image.alt;
    enlarged.style.width=`${Math.max(600,image.naturalWidth)}px`;
    openImageDialog(figure.querySelector('figcaption')?.textContent||'図の拡大',enlarged);
  }else{
    const table=button.nextElementSibling.querySelector('table').cloneNode(true);
    table.querySelectorAll('[id],[tabindex]').forEach(el=>{el.removeAttribute('id');el.removeAttribute('tabindex');});
    table.classList.add('written-enlarged-table');
    openImageDialog('表の拡大',table);
  }
}
function zoomImageDialog(factor){
  const visual=$('#image-scroll').firstElementChild;
  if(visual instanceof HTMLImageElement){
    visual.style.width=`${Math.max(600,Math.min(4000,visual.clientWidth*factor))}px`;
  }else if(visual){
    const size=parseFloat(getComputedStyle(visual).fontSize);
    visual.style.setProperty('--figure-size',`${Math.max(12,Math.min(48,size*factor))}px`);
  }
}
function download(data,name,raw=false) { const url=URL.createObjectURL(new Blob([raw?data:JSON.stringify(data,null,2)],{type:'application/json'})); const a=document.createElement('a'); a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000); }
async function openEditor(id) {
  try{await content.ensure(id);}catch(error){notice(error.message);return;}
  editId=id; const q=question(id); $('#editor-title').textContent=`${q.title}：教材を編集`;
  $('#editor-fields').innerHTML=q.hints.map((h,i)=>`<label class="editor-field"><span>ヒント${i+1}：${esc(h.title)}</span><textarea name="hint${i}" required maxlength="10000" rows="3">${esc(h.text)}</textarea></label><label class="confidence"><input type="checkbox" name="reveal${i}" ${h.revealsAnswer?'checked':''}>このヒントは答えを含む</label>`).join('')+[['summary','要約'],['explanation','解説'],['takeaway','要点']].map(([key,label])=>`<label class="editor-field"><span>${label}</span><textarea name="${key}" ${key==='explanation'?'required':''} maxlength="20000" rows="${key==='explanation'?6:3}">${esc(q[key])}</textarea></label>`).join('');
  $('#editor-dialog').showModal();
}

main.addEventListener('toggle',e=>{
  const details=e.target;
  if(!details.matches?.('.original-question')||!details.open)return;
  const box=details.querySelector('.original-content');
  if(!box||box.querySelector('img'))return;
  if(!online){box.textContent='原本画像はオンラインで参照できます。';return;}
  const originals=details.querySelector('template');
  if(originals)box.replaceChildren(originals.content.cloneNode(true));
  else box.innerHTML=views().sourceImagesHTML(current()?.questionSnapshot||question(details.dataset.questionId));
},true);

main.addEventListener('click',async e=>{
  const el=e.target.closest('[data-action],[data-view]'); if(!el) return;
  if(el.dataset.view) { if(['all','paperless','desk'].includes(el.dataset.paperMode))state.settings.paperMode=el.dataset.paperMode;go(el.dataset.view,{reviewTopicId:el.dataset.reviewTopicId,reviewPartId:el.dataset.reviewPartId});if(el.dataset.openAi)await planner?.action({dataset:{action:'open-ai'}});return; }
  const action=el.dataset.action;if(action==='written-visual'){openWrittenVisual(el);return;}if(action==='offline-open'){await manageOffline(el);return;}if(isWritten()){if(action==='plan-start'){await written.action({dataset:{action:'written-plan'}});return;}const result=await written?.action(el);if(result?.ai)aiHandoff.open();if(result)return;if(await planner?.action(el))return;return;} const a=current();
  try {
  if(action==='view-result'&&state.view==='history'){
   rememberRecord(el);
   await planner.action({dataset:{action:'resume-diagnostic',id:el.dataset.id}});return;
  }
  if(action==='written-packs'||action==='written-pack'){
   const view=examBrowser.open(el);
   state.session.browseExamId=el.dataset.pack||null;
   if(view==='pack'&&current()&&complete(current()))state.currentId=null;
   go(view);return;
  }
  if(action==='exam-resume'){examBrowser.remember(el);await resume(el.dataset.id);return;}
  if(state.view==='pack'&&['written-start','written-recommend','written-sequence'].includes(action)){
   const {scope,pending}=examBrowser.start(el,examData());
   if(pending?.practiceScope?.examScope?.examId===scope.examId)await resume(pending.id);
   else await start(el.dataset.id||null,{examScope:scope,examPartId:targetPartId,paperMode:state.settings.paperMode});
   return;
  }
  if(await personal?.action(el))return;
  if(await cards?.action(el))return;
  if(await planner?.action(el))return;
  if(action==='entry-start'||action==='entry-resume'){const mode=el.dataset.paperMode;if(!['all','paperless','desk'].includes(mode))return;if(mode!=='all'&&!studyContext)studyContext=await content.loadStudyContext();if(action==='entry-resume')await resume(el.dataset.id);else await start(el.dataset.id,{topicId:el.dataset.topicId||null,examPartId:el.dataset.partId||null,paperMode:mode});}
  else if(action==='paper-mode'){const mode=['paperless','desk'].includes(el.dataset.mode)?el.dataset.mode:'all',token=++navigation;if(mode!=='all'){studyContext=await content.loadStudyContext();if(token!==navigation)return;}state.settings.paperMode=mode;if(await save())notice('');render(false);
    main.querySelector('[data-action="paper-mode"][aria-pressed="true"]')?.focus({preventScroll:true});
  }

  else if(action==='desk-later'&&a&&!complete(a)){const before={attempt:structuredClone(a),deskQuestionIds:state.settings.deskQuestionIds};state.settings.deskQuestionIds=[...new Set([...state.settings.deskQuestionIds,a.questionId])];a.status='postponed';a.entryMode='desk';if(a.practiceScope)a.practiceScope.paperMode='desk';a.updatedAt=now();state.currentId=null;if(!await save({learningOperations:[learning?.operation('desk',{questionId:a.questionId,value:true}),learning?.contextOperation(a)].filter(Boolean)})){Object.assign(a,before.attempt);state.settings.deskQuestionIds=before.deskQuestionIds;state.currentId=a.id;render(false);return;}go('home');notice('中断しました。「書いて考える1問」から再開できます。');}
  else if(action==='start-session') {const candidate=nextAction(false,state.settings.paperMode,true);if(candidate.kind==='resume'){await resume(candidate.attemptId);return;}if(candidate.kind==='question')await start(candidate.questionId,{...candidate.scope,paperMode:el.dataset.paperMode||state.settings.paperMode});else notice(candidate.reason);}


  else if(action==='field-review'){if(qualification.topics.some(t=>t.id===el.dataset.topicId))go('review',{reviewTopicId:el.dataset.topicId,reviewPartId:el.dataset.partId});}
  else if(action==='field-practice'){if(!qualification.topics.some(t=>t.id===el.dataset.topicId))return;const mode=el.dataset.paperMode||state.settings.lastEntry;if(mode!=='all'&&!studyContext)studyContext=await content.loadStudyContext();if(el.dataset.resumeId)await resume(el.dataset.resumeId);else await start(el.dataset.id||null,{topicId:el.dataset.topicId,examPartId:el.dataset.partId||null,paperMode:mode,returnView:state.view});}
  else if(action==='topic-session') { if(!topics().includes(el.dataset.topic))return;start(null,{topic:el.dataset.topic,examPartId:el.dataset.partId||null,paperMode:el.dataset.paperMode||state.settings.paperMode}); }
  else if(action==='zoom') openImage(el.dataset.id,Number(el.dataset.image));
  else if(action==='ask-ai') aiHandoff.open();
  else if(action==='unseen'){catalog={year:'',season:'',topic:'',query:'',enriched:false,unseen:true,page:1};go('materials');}
  else if(action==='catalog-page'){catalog.page=Number(el.dataset.page);render();}
  else if(action==='reset-filters'){catalog={year:'',season:'',topic:'',query:'',enriched:false,page:1};render();}
  else if(action==='trend-point'){trendPointDate=el.dataset.date;const data=learningTrend({qualification,attempts:state.attempts,questions:base,plan:planner?.plan(),examPartId:fieldPartId,topicId:trendTopicId});document.querySelector('.growth-detail').innerHTML=trendDetailHTML(data,trendPointDate);document.querySelectorAll('.growth-point').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.date===trendPointDate)));}

  else if(action==='plan-start'){
    const scope=planScope(activePhase(planner?.plan()),targetPartId,state.view);
    await start(null,{...scope,intent:'topic',paperMode:state.settings.paperMode});
  }
  else if(action==='daily-review')await startDailyReview();
  else if(action==='review-start')await start(el.dataset.id,{intent:'review',topicId:reviewTopicId,examPartId:reviewPartId,paperMode:'all',returnView:'review'});
  else if(action==='start')await start(el.dataset.id,directEntry(state));
  else if(action==='direct-return')await returnFromDirect();
  else if(action==='resume'){
   const attempt=state.attempts.find(a=>a.id===el.dataset.id);
   if(state.view==='history'&&attempt&&complete(attempt))rememberRecord(el);
   await resume(el.dataset.id);
  }
  else if(action==='latest-hints') await useLatestHints();
  else if(action==='next') start();
  else if(action==='postpone'&&a&&!complete(a)){const before={status:a.status,deferred:a.deferred,updatedAt:a.updatedAt,excludedQuestionIds:state.session.excludedQuestionIds};a.status='postponed';a.deferred=true;a.updatedAt=now();state.session.excludedQuestionIds=[...new Set([...(state.session.excludedQuestionIds||[]),a.questionId])];state.currentId=null;if(!await save({learningOperations:[learning?.operation('deferred',{questionId:a.questionId,value:true})].filter(Boolean)})){Object.assign(a,{status:before.status,deferred:before.deferred,updatedAt:before.updatedAt});state.currentId=a.id;state.session.excludedQuestionIds=before.excludedQuestionIds||[];render(false);return;}if(state.session.intent==='direct'){go(state.session.returnView==='study'?'home':state.session.returnView||'home');notice('先送りした問題は記録から再開できます。');}else if(pickQuestion().kind==='question')await start();else {const reason=pickQuestion().reason;go('home');notice(reason);}}
  else if(action==='pause')await pauseStudy(a);
  else if(action==='end'){state.currentId=null;go('home',{changedAttempts:[]});}
  else if(action==='hint'&&a) {
    if(!openHint(a))return;
    const y=window.scrollY;save({changedAttempts:[a],progressChanged:false});render(false);const hints=document.querySelector('.result-hints');if(hints)hints.open=true;window.scrollTo(0,y); const shown=document.querySelectorAll('.hint-box');shown[shown.length-1]?.focus({preventScroll:true});
  }
  else if(action==='submit'&&a&&practiceAnswerState(a).canSubmit) { finish(gradeAttempt(a)); }
  else if(action==='reveal'&&a&&!complete(a)) { a.answerViewedBefore=true;finish('revealed'); }
  else if(action==='edit') openEditor(el.dataset.id);
  else if(action==='export-materials') {await content.loadAll();download(base.map(q=>question(q.id)),`${qualification.id}-study-questions.json`);}
  }catch(error){notice(error.message);}
});
document.querySelectorAll('header [data-view], .sidebar [data-view]').forEach(b=>b.addEventListener('click',e=>{if(b.matches('a')&&(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey))return;e.preventDefault();go(b.dataset.view);}));
main.addEventListener('toggle',e=>planner?.toggle(e.target),true);
main.addEventListener('focusin',e=>{const topic=qualification?.topics.find(t=>t.name===e.target.dataset.readingTopic);if(topic)personal?.focus(topic.id);});
main.addEventListener('focusout',e=>{const topic=qualification?.topics.find(t=>t.name===e.target.dataset.readingTopic);if(topic)personal?.blur(topic.id);});
main.addEventListener('compositionend',e=>{
 if(isWritten())written?.input(e.target);
 else examBrowser.input(e.target,examData);
});
main.addEventListener('input',e=>{
 if(e.isComposing&&e.target.closest('.exam-filter'))return;
 if(!isWritten()&&examBrowser.input(e.target,examData))return;
 updateChoiceSelection(e.target);
 if(isWritten()&&(e.isComposing||written?.input(e.target)))return;if(planner?.input(e.target))return;if(e.target.closest('#catalog-form')){const f=new FormData($('#catalog-form'));catalog={pack:String(f.get('pack')||''),year:String(f.get('year')||''),season:String(f.get('season')||''),topic:String(f.get('topic')),query:String(f.get('query')),enriched:f.has('enriched'),unseen:f.has('unseen'),page:1};$('#catalog-results').innerHTML=views().catalogRowsHTML();return;}if(e.target.dataset.readingTopic){const topic=qualification.topics.find(t=>t.name===e.target.dataset.readingTopic);state.readingNotes[topic?.id||e.target.dataset.readingTopic]=e.target.value.slice(0,200);save();if(topic)personal?.edit(topic.id,e.target.value.slice(0,200));const summary=e.target.closest('.field-note-editor')?.querySelector('summary');if(summary)summary.textContent=e.target.value.trim()||'教科書メモ';}});
main.addEventListener('change',async e=>{
  if(e.target.id==='import-cards'){try{await cards.importFile(e.target.files[0]);}catch(error){notice(error.message+' 現在の記録は変更していません。');}finally{e.target.value='';}return;}
  if(await cards?.change(e.target))return;
  if(e.target.name==='topic-part'){topicPartId=e.target.value||null;render(false);return;}
  if(e.target.name==='trend-topic'){trendTopicId=e.target.value||null;trendPointDate=null;render(false);const details=document.querySelector('.record-trend');if(details)details.open=true;document.getElementById('trend-topic')?.focus({preventScroll:true});return;}
  if(e.target.name==='field-part'){fieldPartId=e.target.value||null;render(false);return;}
  if(await planner?.change(e.target))return;
  if(e.target.closest('#catalog-form'))return;
  const a=current();if(!a||complete(a))return;
  if(e.target.name==='answer') {if(isMultiple(a.questionSnapshot))toggleChoice(a,a.questionSnapshot.choices[Number(e.target.value)].id,e.target.checked);else selectAnswer(a,Number(e.target.value),question(a.questionId));$('[data-action="submit"]').disabled=!practiceAnswerState(a).canSubmit;}
  else if(e.target.id==='confidence') a.confidence=e.target.checked;
  a.updatedAt=now();save({changedAttempts:[a],progressChanged:false});
});
$('#catalog-form')?.addEventListener('submit',e=>e.preventDefault());
main.addEventListener('submit',async e=>{if(['catalog-form','exam-form','phase-form'].includes(e.target.id)||e.target.dataset.planningForm)e.preventDefault();await planner?.submit(e.target);});
$('#close-image').addEventListener('click',()=>$('#image-dialog').close());
$('#image-zoom-in').addEventListener('click',()=>zoomImageDialog(1.25));
$('#image-zoom-out').addEventListener('click',()=>zoomImageDialog(1/1.25));
async function manageOffline(el){
 try{
  const {openOffline}=await import('./features/offline.js');
  if($('#settings-dialog').open)$('#settings-dialog').close();
  await openOffline({content,qualification,partId:targetPartId,examId:el.dataset.exam,packId:el.dataset.pack,rootURL:appRoot,getOnline:()=>online,onChanged:async()=>{await refreshOfflineQuestions();await written?.refreshAvailability();if(['home','pack'].includes(activeView()))render(false);}});
 }catch(error){notice(error.message);}
}
function refreshDeskSettings(){
 const desk=$('#desk-settings'),ids=state.settings.deskQuestionIds;
 desk.hidden=!qualification?.studyContext||!ids.length;
 desk.innerHTML=desk.hidden?'':`<h3>紙ペン指定</h3><ul>${ids.map(id=>`<li>${esc(question(id)?.title||id)} <button class="button quiet" data-action="clear-desk" data-id="${esc(id)}">解除</button></li>`).join('')}</ul>${ids.length>1?'<button class="button secondary" data-action="clear-desk">すべて解除</button>':''}`;
}
async function clearDesk(id){
 const before=state.settings.deskQuestionIds,remove=before.filter(questionId=>!id||id===questionId);
 state.settings.deskQuestionIds=before.filter(questionId=>!remove.includes(questionId));
 if(!await save({learningOperations:remove.map(questionId=>learning?.operation('desk',{questionId,value:false})).filter(Boolean)}))state.settings.deskQuestionIds=before;
 refreshDeskSettings();render(false);
}
function refreshDataControls(){if(!qualification)return;for(const id of ['special-data','card-data-management','card-backup-note','clear-cards'])$('#'+id).hidden=!qualification.flashcards;$('#delete-records').hidden=$('#clear-state').hidden&&$('#clear-cards').hidden;refreshDeskSettings();}
$('#settings-button').addEventListener('click',()=>{refreshDataControls();$('#legal-study-settings').hidden=!(qualification?.requiresLegalContext||base.some(q=>q.legalReview));$('#exclude-outdated').checked=state.settings.excludeOutdated!==false;$('#settings-dialog').showModal();$('#settings-dialog').scrollTop=0;account?.refreshGuestAvailability();});
$('#settings-dialog').addEventListener('click',async e=>{
 const el=e.target.closest('[data-action]');if(!el)return;
 if(main.inert||recordMaintenance){notice('保存中です。少し待ってから操作してください。');return;}
 const token=navigation;
 try{if(el.dataset.action==='offline-open'){await manageOffline(el);return;}if(el.dataset.action==='clear-desk'){await clearDesk(el.dataset.id);return;}if(el.dataset.action==='export-materials'){await content.loadAll();if(token===navigation)download(base.map(q=>question(q.id)),`${qualification.id}-study-questions.json`);return;}if(await cards?.action(el))return;await planner?.action(el);}catch(error){notice(error.message);}
});
$('#settings-dialog').addEventListener('change',async e=>{
 if(appearanceControls.includes(e.target)){
  const values=Object.fromEntries(appearanceControls.map(control=>[control.name,control.value]));
  applyAppearance(values);
  try{localStorage.setItem(appearanceKey,JSON.stringify(values));}catch{notice('この端末に表示設定を保存できませんでした。');}
  return;
 }
 if(main.inert||recordMaintenance){e.target.value='';notice('保存中です。少し待ってから操作してください。');return;}
 if(e.target.id==='exclude-outdated'){try{await written?.flush();const previous=state.settings.excludeOutdated;state.settings.excludeOutdated=e.target.checked;if(!await save()){state.settings.excludeOutdated=previous;e.target.checked=previous!==false;}render(false);}catch(error){e.target.checked=state.settings.excludeOutdated!==false;notice(error.message);}return;}
 if(e.target.id==='import-cards'){try{if(e.target.files[0])await cards.importFile(e.target.files[0]);}catch(error){notice(error.message+' 現在の記録は変更していません。');}finally{e.target.value='';}return;}
 await planner?.change(e.target);
});
$('#text-smaller').addEventListener('click',()=>changeTextSize(Math.max(50,(state.settings.textSize??100)-10)));
$('#text-larger').addEventListener('click',()=>changeTextSize(Math.min(140,(state.settings.textSize??100)+10)));
$('#text-reset').addEventListener('click',()=>changeTextSize(100));
$('#export-state').addEventListener('click',async()=>{
 const target=store,token=navigation;
 try{
  await personal?.flush();await written?.flush({allowUncommitted:true});await saves;
  const learningBackup=corruptRaw===null?await learning?.backup():undefined;
  if(target!==store||token!==navigation){notice('保存先が変わりました。もう一度書き出してください。');return;}
  const text=corruptRaw??serializeBackup(encodeState({...state,workspaceBackup:planner?.backup(),
   learningBackup,writtenBackup:written?.backup()},qualification.id));
  download(text,`${qualification.id}-study-record-${day(now())}.json`,true);
 }catch(error){notice('学習記録を書き出せませんでした。'+error.message);}
});
// Full record replacement is guest-only. Keep navigation, background saves and
// owner changes behind this short maintenance barrier, then display committed data.
async function maintainRecords(operation){
 if(recordMaintenance)throw new Error('記録の取り込み中です。完了してから操作してください。');
 let release;recordMaintenance=new Promise(resolve=>release=resolve);
 navigation++;
 const previousInert=[main.inert,document.querySelector('.sidebar').inert],ids=['import-state','export-state','clear-state','text-smaller','text-larger','text-reset','google-login','google-logout','sync-now','import-guest'],disabled=ids.map(id=>[id,$('#'+id)?.disabled]);
 main.inert=true;document.querySelector('.sidebar').inert=true;main.setAttribute('aria-busy','true');for(const [id] of disabled)if($('#'+id))$('#'+id).disabled=true;
 clearTimeout(scrollTimer);
 try{return await operation();}finally{
  main.inert=previousInert[0];document.querySelector('.sidebar').inert=previousInert[1];main.setAttribute('aria-busy','false');for(const [id,value] of disabled)if($('#'+id))$('#'+id).disabled=value;
  recordMaintenance=null;updateTextSize();release();
 }
}
$('#import-state').addEventListener('change',async e=>{
 const file=e.target.files[0];if(!file)return;
 try{await maintainRecords(async()=>{
  const target=store,identity=await target.identity(),signedIn=identity.owner.startsWith('uid:');
  if(file.size>MAX_BACKUP_BYTES)throw new Error('ファイルが大きすぎます。64MB以下の学習記録を選んでください。');
  const value=JSON.parse(await file.text());
  if(value?.format==='hitomon-diagnostics'){
   await saves;
   await planner.importDiagnosticBackup(value);
   return;
  }
  let candidate=validateState(decodeState(value,qualification.id)),workspaceBackup=candidate.workspaceBackup,writtenBackup=candidate.writtenBackup;delete candidate.writtenBackup;planner?.validateBackup(workspaceBackup);written?.validateBackup(writtenBackup);learning?.validateBackup(candidate.learningBackup,candidate.attempts);
  if(signedIn){candidate={...mergeBackupState(state,candidate),workspaceBackup,writtenBackup,learningBackup:candidate.learningBackup};if(!confirm('新形式のバックアップをこのアカウントへ追加します。既存の学習記録・計画は保持します。取り込みますか？'))return;}else if((state.attempts.length||corruptRaw!==null)&&!confirm('通常演習の記録と教材編集を、ファイルの内容で置き換えます。計画・診断・模試は追加し、既存のものは残します。先に書き出して保管してください。読み込みますか？'))return;
  await personal?.flush();await saves;if(store!==target)throw new Error('保存先が変わりました。記録は変更していません。');
  if(signedIn&&candidate.learningBackup)await learning?.loadContexts(candidate.learningBackup.documents.filter(d=>d.kind==='context').map(d=>d.payload.attemptId));
  const learningOperations=learning?.restoreOperations(candidate.learningBackup)||[];delete candidate.workspaceBackup;delete candidate.learningBackup;delete candidate.writtenBackup;if(candidate.view==='flashcards')candidate.view='home';
  $('#save-state').textContent='保存中…';
  try{await target.write(candidate,{replace:!signedIn,learningOperations});}catch(error){$('#save-state').textContent=storageOK?'この端末に保存済み':'保存できていません';throw new Error('学習記録を取り込めませんでした。現在の記録と計画は変更していません。 '+error.message);}
  state=candidate;await learning?.bind();corruptRaw=null;storageOK=true;setSyncStatus('local','synced');saveVersion++;rebuildProgress();$('#save-state').textContent='この端末に保存済み';notice('');
  let result;
  try{await written?.restoreBackup(writtenBackup);await personal?.importNotes(candidate.readingNotes,{keepExisting:signedIn});result=await planner?.restoreBackup(workspaceBackup);}catch(error){render();$('#settings-status').textContent='通常演習の記録は読み込み済みです。分野メモ・受験日・計画・診断の取り込みを完了できませんでした。同じファイルを選んで再試行できます。 '+error.message;return;}
  if(qualification.studyContext)await content.loadStudyContext().then(value=>studyContext=value).catch(error=>notice(error.message));render();
  const details=[];if(result?.plan==='restored')details.push('受験日・計画を追加しました。');if(result?.plan==='retained')details.push('既存の受験日・計画は保持しました。');if(result?.historyAdded||result?.historyRetained)details.push(`計画履歴${result.historyAdded}件を追加、${result.historyRetained}件は登録済みです。`);if(workspaceBackup?.runs.length)details.push(`診断・模試${result.diagnosticsAdded}件を追加、${result.diagnosticsRetained}件は登録済みです。`);
  $('#settings-status').textContent='学習記録を読み込みました。'+(details.length?' '+details.join(' '):'');
 });}catch(error){$('#settings-status').textContent=error instanceof SyntaxError?'JSONを読み取れませんでした。現在の記録は変更していません。':error.message;}
 finally{e.target.value='';}
});
$('#clear-state').addEventListener('click',async()=>{if(!confirm('このブラウザの通常演習・診断・模試の記録を削除します。分野メモ・単語帳・受験日・計画・教材の編集は残します。よろしいですか？'))return;await saves;const {settings,overrides,readingNotes}=state;corruptRaw=null;state={...makeState(),settings,overrides,readingNotes};notice('');await save({replace:true});await learning?.bind();await planner?.clearDiagnostics();render();$('#settings-status').textContent=storageOK?'通常演習・診断の学習記録を削除しました。受験日と計画は残しています。':'記録を初期化しましたが、保存に失敗しました。ブラウザの保存設定を確認してください。';});
$('#close-editor').addEventListener('click',()=>$('#editor-dialog').close());
$('#editor-form').addEventListener('submit',e=>{e.preventDefault();const f=new FormData(e.target);const q=question(editId);const changes={enrichment:'personal',hintStatus:'individual',hints:q.hints.map((h,i)=>({...h,text:String(f.get(`hint${i}`)).trim(),revealsAnswer:f.has(`reveal${i}`)})),revision:now()};for(const k of ['summary','explanation','takeaway'])changes[k]=String(f.get(k)).trim();if(changes.hints.some(h=>!h.text)||!changes.explanation){alert('空欄を埋めてから保存してください。');return;}state.overrides[editId]=changes;save();$('#editor-dialog').close();render(false);});
$('#reset-material').addEventListener('click',()=>{if(!confirm('この問題のヒントと解説を、初期教材に戻しますか？'))return;delete state.overrides[editId];save();$('#editor-dialog').close();render(false);});
let scrollTimer;
window.addEventListener('scroll',()=>{if(isWritten()){clearTimeout(scrollTimer);scrollTimer=setTimeout(()=>written?.trackPageScroll(),200);return;}if(state.view!=='study')return;clearTimeout(scrollTimer);const attemptId=state.currentId;scrollTimer=setTimeout(()=>{if(state.view!=='study'||state.currentId!==attemptId)return;const a=current();if(a){a.scrollY=window.scrollY;save({changedAttempts:[a],progressChanged:false});}},200);},{passive:true});
function saveScroll(){if(isWritten()){written?.trackPageScroll();written?.flush().catch(e=>notice(e.message));return;}if(state.view==='study'&&current()){current().scrollY=window.scrollY;save({changedAttempts:[current()],progressChanged:false});}}
window.addEventListener('pagehide',saveScroll);
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')saveScroll();});
async function switchOwner(owner,{restore=false}={},startupChanges){
 if(recordMaintenance)await recordMaintenance;
 const identity=await store.identity();if(identity.owner===(owner||`guest:${identity.deviceId}`))return;
 main.inert=true;document.querySelector('.sidebar').inert=true;
 const controls=['import-state','export-state','clear-state','text-smaller','text-larger','text-reset'];controls.forEach(id=>$("#"+id).disabled=true);
 clearTimeout(scrollTimer);navigation++;$('#editor-dialog').close();
 try{
  await personal?.flush();await written?.flush();
  const options=restore&&startupChanges?{changedAttempts:[...startupChanges],checkForNewAttempts:true,progressChanged:false}:{};
  if(!await save(options))throw new Error('現在の記録を保存できません。');await saves;
  const next=createLocalStore({qualificationId:qualification.id,rootPath:appRoot.pathname,key:qualification.storageKey,validate:validateState,owner});
  let candidate=await next.readState();
  if(!candidate){candidate=makeState();candidate.settings={largeText:state.settings.largeText,textSize:state.settings.textSize??100,paperMode:state.settings.paperMode,lastEntry:state.settings.lastEntry,excludeOutdated:state.settings.excludeOutdated!==false,deskQuestionIds:[]};await next.write(candidate);candidate=await next.readState();}
  validateState(candidate);
  await store.close();store=next;state=candidate;displayedNextAction=null;fieldPartId=targetPartId;topicPartId=targetPartId;reviewTopicId=null;reviewPartId=targetPartId;await personal?.bind().catch(()=>{personal=null;notice('分野メモ・再開位置の同期を準備できません。');});await cards?.bind();
  const changed=new Set();await learning?.bind(changed);await planner?.bind();await written?.bind({loadMaterial:isWritten()});corruptRaw=null;storageOK=true;editId=null;
  if(restore&&entryHome){if(isWritten())await written?.setView('home');else state.view='home';}
  // Explicit account changes open home; restoring the same browser's saved
  // login preserves its own current question and scroll position.
  if(!restore){state.currentId=null;state.view='home';state.session={attemptIds:[],topic:null};}
  if(restore&&state.view==='study'&&current()&&questionIndex.has(current().questionId))await content.ensure(current().questionId).catch(()=>{});
  if(qualification.studyContext)await content.loadStudyContext().then(value=>studyContext=value).catch(error=>notice(error.message));
  if(state.view==='flashcards')await cards.load().catch(error=>{state.view='home';notice(error.message);});
  await save({changedAttempts:[...changed],checkForNewAttempts:true});render(true,state.view==='study'?current()?.scrollY:0);notice('');
  $('#clear-state').hidden=!!owner;refreshDataControls();$('#import-state').closest('label').hidden=false;
 }finally{if(!initializing){main.inert=false;document.querySelector('.sidebar').inert=false;}controls.forEach(id=>$("#"+id).disabled=false);updateTextSize();}
}
function validateSyncAttempt(a){const probe={...makeState(),attempts:[a]};validateState(probe);if(a.qualificationId!==qualification.id||!a.questionSnapshot)throw new Error('同期対象の問題情報がありません。');}
async function remoteRecords(records){
 if(!records.length)return;
 const target=store;
 await learning?.loadContexts(records.filter(a=>!complete(a)).map(a=>a.id));
 if(target!==store)return;
 const incoming=records.filter(a=>a.id!==state.currentId);if(!incoming.length)return;
 const byId=new Map(state.attempts.map(a=>[a.id,a]));for(const a of incoming)byId.set(a.id,a);
 state.attempts=[...byId.values()].sort((a,b)=>a.startedAt.localeCompare(b.startedAt)||a.id.localeCompare(b.id));
 // Settings can arrive before their answers. Persist that projection even
 // when the next settings pull contains no changes.
 const projected=new Set(),changed=learning?.apply(projected);
 progress.update(incoming);
 if(changed)await save({changedAttempts:[...projected],progressChanged:false});
 if(target!==store)return;
 if(!['study','planning','flashcards'].includes(state.view))render(false);
}
function remoteFork({before,after,data}){
 const a=state.attempts.find(x=>x.id===before);if(a)Object.assign(a,data);else state.attempts.push(data);
 if(state.currentId===before)state.currentId=after;state.session.attemptIds=state.session.attemptIds.map(id=>id===before?after:id);learning?.refresh();account?.learningChanged();rebuildProgress();
}
async function getGuestImportAvailable(uid){
 const target=store,identity=await target.identity();if(identity.owner!==`uid:${uid}`)return false;
 const guest=createLocalStore({qualificationId:qualification.id,rootPath:appRoot.pathname,key:qualification.storageKey,validate:validateState});let workspace;
 try{
  const loaded=await guest.readState(),source=loaded?validateState(loaded):makeState();
  source.readingNotes=Object.fromEntries(qualification.topics.map(t=>[t.id,source.readingNotes[t.id]??source.readingNotes[t.name]??'']));
  workspace=createWorkspaceStore({owner:`guest:${identity.deviceId}`,deviceId:identity.deviceId,qualificationId:qualification.id,rootPath:appRoot.pathname,validate:(_,payload)=>payload});
  const [guestCards,cardRows,guestLearning,learningRows,guestWorkspace,workspaceRows,personalRows]=await Promise.all([cards?.guestEvents()||[],cards?.syncStore()?.read()||[],guest.learningStore().read(),learning?.store()?.read()||[],workspace.read(),planner?.store()?.read()||[],personal?.syncStore()?.read()||[]]);
  if(target!==store)return false;
  const guestWritten=await written?.guestRuns()||[];return hasGuestImport({guestWritten,currentWritten:written?.allRuns()||[],guest:source,current:state,prefix:identity.deviceId+':',guestCards,cardRows,guestLearning,learningRows,guestWorkspace,workspaceRows,personalRows});
 }finally{await workspace?.close();await guest.close();}
}
async function importGuest(uid){
 if((await store.identity()).owner!==`uid:${uid}`)throw new Error('アカウントが変わりました。');
 const guest=createLocalStore({qualificationId:qualification.id,rootPath:appRoot.pathname,key:qualification.storageKey,validate:validateState});
 try{
  const loaded=await guest.readState(),cardEvents=await cards?.guestEvents()||[],guestWritten=await written?.guestRuns()||[];
  const source=loaded?validateState(loaded):makeState();
  if(!confirm(`ログイン前の${source.attempts.length}件の学習記録・大問${guestWritten.length}題・単語帳${cardEvents.length}件と分野メモ・紙ペン・先送り設定を、このGoogleアカウントへ追加します。元の記録は残します。取り込みますか？`))return;
  const identity=await guest.identity(),prefix=`${identity.deviceId}:`,already=new Set(state.attempts.map(a=>a.importedFrom).filter(Boolean));
  const mapping=new Map(await Promise.all(source.attempts.filter(a=>!already.has(prefix+a.id)).map(async a=>[a.id,await guestAttemptId(uid,prefix+a.id)])));
  for(const original of source.attempts){if(!mapping.has(original.id))continue;const a=structuredClone(original);
   a.id=mapping.get(original.id);a.qualificationId=qualification.id;a.selectedChoiceId=a.selected===null?null:a.questionSnapshot.choices[a.selected].id;a.importedFrom=prefix+original.id;
   if(a.continuationOf)a.continuationOf=mapping.get(a.continuationOf)||a.continuationOf;
   validateSyncAttempt(a);state.attempts.push(a);
  }
  const guestRows=await guest.learningStore().read(),operations=[];
  for(const row of guestRows){if(row.kind==='context'){const p=structuredClone(row.payload);if(!mapping.has(p.attemptId))continue;p.attemptId=mapping.get(p.attemptId);operations.push(learning?.operation('context',p));}else if(!learning?.hasQuestionSetting(row.kind,row.payload.questionId))operations.push(learning?.operation(row.kind,row.payload));}
  for(const questionId of source.settings.deskQuestionIds)if(!learning?.hasQuestionSetting('desk',questionId))operations.push(learning?.operation('desk',{questionId,value:true}));
  for(const a of source.attempts)if(a.deferred&&!learning?.hasQuestionSetting('deferred',a.questionId))operations.push(learning?.operation('deferred',{questionId:a.questionId,value:true}));
  if(!await save({learningOperations:[...new Map(operations.filter(Boolean).map(op=>[op.id,op])).values()]}))throw new Error('取り込んだ記録を保存できませんでした。');if(learning?.apply()&&!await save())throw new Error('取り込んだ学習設定を保存できませんでした。');await personal?.importNotes(source.readingNotes,{keepExisting:true});await cards?.importGuest(uid,cardEvents);await planner?.importGuest(uid,identity.deviceId);if(guestWritten.length)await written.restoreBackup({format:'hitomon-case-backup',version:2,qualificationId:qualification.id,runs:guestWritten});render(false);
 }finally{await guest.close();}
}
async function initialize(){
main.inert=true;document.querySelector('.sidebar').inert=true;document.querySelector('.topbar').inert=true;main.setAttribute('aria-busy','true');$('#settings-button').disabled=true;
try {
  const pageURL=new URL(location.href),previous=preferredQualification(appRoot),choose=pageURL.searchParams.has('qualifications'),pathQualification=document.documentElement.dataset.qualification;
  // Start SDK download alongside public content; owner restoration still gates rendering.
  if(!choose&&(pathQualification||pageURL.searchParams.get('qualification')||previous))import('./sync/firebase.js').catch(()=>{});
  content=await loadCatalog(pathQualification||pageURL.searchParams.get('qualification'),{preferredId:previous,choose,requestedPartId:pageURL.searchParams.get('part')});
  if(content.choose){
    document.querySelector('.workspace').classList.add('qualification-selection');
    main.innerHTML=qualificationChooserHTML(content.qualifications,appRoot,previous,{from:pageURL,selectedQualificationId:pathQualification||pageURL.searchParams.get('qualification')||previous,selectedPartId:pageURL.searchParams.get('part')});
    document.querySelector('.sidebar').hidden=true;$('#settings-button').hidden=true;document.querySelector('.app-footer').hidden=true;document.title='ひと問｜資格・科目を選ぶ';if(content.invalidTarget)notice('この学習対象は利用できません。資格・科目を選び直してください。');return;
  }
  qualification=content.manifest;targetPartId=resolveStudyTarget(qualification,{requestedPartId:pageURL.searchParams.get('part'),rememberedPartId:rememberedPart(appRoot,qualification.id)});fieldPartId=targetPartId;topicPartId=targetPartId;reviewPartId=targetPartId;document.documentElement.dataset.qualification=qualification.id;document.documentElement.dataset.examPart=targetPartId;
  store=createLocalStore({qualificationId:qualification.id,rootPath:appRoot.pathname,key:qualification.storageKey,validate:validateState});
  document.title=`ひと問｜${targetLabel(qualification,targetPartId,{short:true})}の学習`;
  document.querySelector('.app-footer span').textContent=`問題出典：${qualification.sourceLabel}`;
  document.querySelector('.app-footer a').href=new URL(qualification.sourceDoc,appRoot).href;
  online=content.online&&observedNetwork!==false;base=content.questions;questionIndex=new Map(base.map(q=>[q.id,q]));
  try {
   const loaded=await store.readState();
   if(loaded){
    try{
     // Validation fills setting defaults. Keep the original for recovery.
     state=validateState({...loaded,settings:loaded.settings&&{...loaded.settings}});
     if(state.session.topicId)state.session.topic=qualification.topics.find(t=>t.id===state.session.topicId)?.name||state.session.topic;
    }catch{corruptRaw=JSON.stringify(loaded);}
   }
  } catch {storageOK=false;notice('このブラウザでは記録を保存できません。学習後に記録を書き出してください。');}
  if(entryHome&&!isWritten())state.view='home';
  if(!isWritten()&&state.view==='study'&&current()&&questionIndex.has(current().questionId))await content.ensure(current().questionId);
  if(qualification.studyContext)await content.loadStudyContext().then(value=>studyContext=value).catch(error=>notice(error.message));
  personal=createPersonalFeature({qualification,rootPath:appRoot.pathname,getStore:()=>store,getState:()=>state,onChanged:()=>account?.personalChanged(),onNotice:notice,onApplied:()=>{save();if(recordMaintenance||['study','planning','flashcards','diagnostic'].includes(state.view))return;if(state.view==='history'){for(const el of main.querySelectorAll('input[data-reading-topic]'))if(el!==document.activeElement){el.value=readNote(el.dataset.readingTopic);const summary=el.closest('.field-note-editor')?.querySelector('summary');if(summary)summary.textContent=el.value.trim()||'教科書メモ';}return;}render(false);},onCheckpoints:()=>cards?.refreshResumeControl()});await personal.bind().catch(()=>{personal=null;notice('分野メモ・再開位置の同期を準備できません。通常学習は続けられます。');});
  cards=createCardFeature({qualification,content,getStore:()=>store,getNavigation:()=>navigation,onNavigate:go,onUpdate:()=>{if(state.view==='flashcards')render(false);},onNotice:notice,download,rootPath:appRoot.pathname,onChanged:()=>account?.cardsChanged(),saveCheckpoint:cp=>personal?.saveCheckpoint(cp),getCheckpoints:()=>personal?.checkpoints()||[]});await cards.bind().catch(()=>{cards=null;if(state.view==='flashcards')state.view='home';notice('単語帳の記録を保存できません。通常演習は続けられます。');});if(state.view==='flashcards')await cards.load().catch(error=>{state.view='home';notice(error.message);});
  planner=createPlanningFeature({qualification,rootPath:appRoot.pathname,getStore:()=>store,getState:activeState,getNavigation:()=>navigation,content,base,studyAllowed,validateAttempt:validateDiagnosticAttempt,onUpdate:(options={})=>{if(progress.timeZone!==progressTimeZone())rebuildProgress();if(!['study','flashcards'].includes(activeView())&&!options.preserveForm)render(false);},onNavigate:(view,runId)=>{
   if(view==='mock-records')state.currentMockSetId=runId;
   const changedAttempts=[];
   if(view==='diagnostic'){
    const a=current();
    if(a&&!complete(a)){a.status='postponed';changedAttempts.push(a);}
    state.currentId=null;state.currentRunId=runId;
   }
   go(view,{changedAttempts});
  },onNotice:notice,onChanged:()=>account?.workspaceChanged(),getReviewCount:()=>reviewQuestions().length,download,getTargetPart:()=>targetPartId,getCaseRuns:()=>written?.allRuns()||[]});
  learning=createLearningFeature({qualification,getStore:()=>store,getState:()=>state,onNotice:notice,onUpdate:changedAttempts=>{
   const saved=save({changedAttempts,checkForNewAttempts:true,progressChanged:false});
   if(!['study','planning','flashcards'].includes(state.view))render(false);
   return saved;
  }});
  const changed=new Set();await learning.bind(changed);
  if(qualification.cases){written=createWrittenFeature({qualification,rootPath:appRoot.pathname,content,getStore:()=>store,onUpdate:()=>{if(isWritten())render(false);},onChanged:()=>account?.writtenChanged(),onNotice:notice,getPlanViews:()=>planner?.views(),getTargetPart:()=>targetPartId,studyAllowed,getOnline:()=>online,getSavedAssets:savedAssetURLs});
   try{await written.bind({loadMaterial:isWritten()});}
   catch(error){
    // An unavailable database must not prevent ordinary practice in memory.
    if(storageOK||isWritten())throw error;
    written=null;
   }
  }
  await refreshOfflineQuestions();
  if(state.view==='study'&&!current())state.view='home';
  if(corruptRaw!==null)save();else if(!storageOK){$('#save-state').textContent='保存できていません';setSyncStatus('local','error',new Error('記録を保存できません。'));}
  await planner.bind().catch(()=>notice('計画・診断・模試の記録を保存できません。通常演習は続けられます。'));
  if(entryHome){if(isWritten())await written.setView('home');else await save({changedAttempts:[...changed],checkForNewAttempts:true,progressChanged:false});}
  rememberQualification(appRoot,qualification.id);rememberPart(appRoot,qualification.id,targetPartId);
  pageURL.searchParams.set('part',targetPartId);pageURL.searchParams.delete('entry');if(pathQualification)pageURL.searchParams.delete('qualification');else pageURL.searchParams.set('qualification',qualification.id);history.replaceState(history.state,'',pageURL);
  // Without a readable owner store, stay in an unsynced guest session.
  if(storageOK){
   account=await initAccountControls({syncScopeLabels:qualificationSyncLabels(qualification),getWrittenStore:()=>written?.store(),onWrittenRows:()=>written?.onRows(),getPersonalStore:()=>personal?.syncStore(),onPersonalRows:()=>personal?.onRows(),onPersonalStatus:status=>personal?.onStatus(status),getCardStore:()=>cards?.syncStore(),onCardRows:()=>cards?.onRows(),onCardStatus:status=>cards?.onStatus(status),getLearningStore:()=>learning.store(),onLearningRows:learning.onRows,onLearningStatus:learning.onStatus,getWorkspaceStore:()=>planner.store(),onDocuments:planner.onDocuments,onWorkspaceStatus:planner.onStatus,qualificationId:qualification.id,getStore:()=>store,switchOwner:(owner,options)=>switchOwner(owner,options,initializing?changed:null),importGuest,getGuestImportAvailable,validateAttempt:validateSyncAttempt,onRecords:remoteRecords,onFork:remoteFork});
   await account.ready;
  }
  installQualificationSwitch({qualification,partId:targetPartId,root:appRoot,onError:notice,beforeLeave:async()=>{
   if(opening||recordMaintenance||planner?.isBusy()||cards?.isBusy()||written?.isBusy()){notice('保存中です。少し待ってから切り替えてください。');return false;}
   if(planner?.hasDraft()){notice('入力中の計画があります。保存するか入力を取り消してから、資格を切り替えてください。');return false;}
   const target=store,token=navigation;main.inert=true;document.querySelector('.sidebar').inert=true;$('#settings-button').disabled=true;
   try{
    clearTimeout(scrollTimer);if(isWritten())written?.trackPageScroll();else if(state.view==='study'&&current())current().scrollY=window.scrollY;
    await personal?.flush();await planner?.store()?.flush();await written?.flush();
    if(target!==store||token!==navigation)return false;
    return await save()&&target===store&&token===navigation;
   }finally{main.inert=false;document.querySelector('.sidebar').inert=false;$('#settings-button').disabled=false;}
  }});
  changed.clear();initializing=false;rebuildProgress();render(true,state.view==='study'?current()?.scrollY:0);
  if(navigator.modelContext?.registerTool) {
    navigator.modelContext.registerTool({name:'get_study_summary',description:'Read counts of local study attempts and review candidates. Does not modify study records.',inputSchema:{type:'object',properties:{},additionalProperties:false},annotations:{readOnlyHint:true},execute:async()=>({content:[{type:'text',text:JSON.stringify(planner.summary())}]})});
  }
} catch(error) { main.innerHTML='<div class="empty"><h1>ひと問を読み込めませんでした。</h1><p>接続を確認し、このページを再読み込みしてください。</p><button class="button primary" id="reload">再読み込み</button></div>';$('#reload').addEventListener('click',()=>location.reload());console.error(error); }finally{main.inert=false;document.querySelector('.sidebar').inert=false;document.querySelector('.topbar').inert=false;main.setAttribute('aria-busy','false');$('#settings-button').disabled=false;}
}
await initialize();
