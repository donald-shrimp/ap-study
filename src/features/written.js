import {problemFeatures,examOrder,remainingExam,examMetadata,sameExamSelection} from '../domain/exam-sessions.js';
import {createExamBrowser,problemActions,problemHeading} from '../ui/exam-sessions.js';
import {studyActivity,caseTrend,completedToday} from '../domain/study-records.js';
import {studyRecordsHTML,fieldCoverageHTML,evaluationHTML,caseTrendHTML} from '../ui/study-records.js';
import {sessionRoute,resultDestination,planScope} from '../domain/session-navigation.js';
import {createSessionEdits} from '../storage/session-edits.js';
import {feedbackForSlot} from '../domain/case-feedback.js';
import {answerActionsHTML,topicButtonHTML,studyEntryButton,studyExitButton,studyBackButton,aiQuestionButton} from '../ui/study-controls.js';
import {caseBodyHTML} from '../ui/case-body.js';
import {legalContextHTML} from '../ui/legal-context.js';
import {requiredCaseAssets} from '../domain/offline-assets.js';
import {canonical} from '../domain/plan-history.js';
import {createWorkspaceStore} from '../storage/workspace.js';
import {createCaseRun,validateCaseRun,caseFields,canSubmitCaseField,setCaseResponse,answerCaseField,viewCaseAnswer,checkCaseItem,rateCaseField,caseProgress,moveToCaseItem,startCaseReview,mayViewCaseExplanation,updateCaseStatus,caseResult,SELF_OUTCOMES} from '../domain/case-study.js';
import {questionTextHTML} from '../ui/question-text.js';
import {MAX_ANSWER_SET_INPUTS,withAnswerSets} from '../domain/case-answer-set.js';
import {writtenFieldHTML} from '../ui/written-field.js';
import {studyHomeHTML,dailyStudyHTML,studyToolbarHTML,questionMetaHTML} from '../ui/study-panels.js';
import {writtenReflectionHTML} from '../ui/written-reflection.js';
import {mountWrittenSplit,writtenSplitPosition} from '../ui/written-split.js';
import {esc,timeText} from '../utils.js';
import {studyQueue,queueEntry,caseRecommendation,validCaseScope} from '../domain/study-queue.js';
import {writtenHeading,writtenPrompt} from '../ui/written-prompt.js';

export function createWrittenFeature({qualification,rootPath,content,getStore,onUpdate,onChanged,onNotice,getPlanViews,studyAllowed=()=>true,getTargetPart=()=>qualification.examParts.find(p=>p.unit==='cases')?.id,getOnline=()=>navigator.onLine,getSavedAssets=async()=>new Set()}){
 let workspace,rows=[],cases=[],currentId=null,view='home',busy=false,aiKey=null,generation=0;
 let activeIdentity=null,originalCases=new Map(),feedbackCases={};
 let available=null,contexts={},browsePackId=null,studyMode='learning';
 const explanationIndex=new Map((qualification.caseExplanations||[]).flatMap(pack=>pack.cases.map(entry=>[entry.caseId,{pack,entry}])));
 const emptyReflection=()=>({scroll:0,open:[]});
 let historyRunId=null,searchRunId=null,caseFilters={},searchPosition=null;
 let reflectionReturnRunId=null,reflection=emptyReflection(),explanation=null,reflectionLoading=false,reflectionFailed=false;
 let individualActionsKey=null;
 let splitController,splitPositions={};
 function detachLayout(){
  splitController?.capture();
  splitController?.destroy();
  splitController=null;
 }
 function splitPosition(run){
  const saved=splitPositions[run.id];
  if(!saved||saved.itemId!==run.progress.currentItemId)splitPositions[run.id]=writtenSplitPosition(run,saved);
  return splitPositions[run.id];
 }
 const catalog=()=>qualification.cases?.index||[];
 const caseMetadata=new Map(catalog().map(e=>[e.caseId,e]));
 const metadata=id=>caseMetadata.get(id)||{};
 const caseTopics=qualification.cases?.topics||qualification.topics;
 const caseTopicId=c=>metadata(c.id).caseTopicId||c.topicId;
 const caseTopicName=c=>caseTopics.find(t=>t.id===caseTopicId(c))?.name||qualification.topics.find(t=>t.id===c.topicId)?.name||'';
 const scopedCases=()=>cases.map(c=>({...c,...metadata(c.id)}));
 const examBrowser=createExamBrowser();
 const features=()=>problemFeatures(qualification,partId(),scopedCases(),{
  pending:runs().some(r=>r.progress.status!=='completed'),completed:runs().some(r=>r.progress.status==='completed')
 });
 function examData(){
  return {sessions:features().sessions,materials:scopedCases(),records:runs(),allowed:studyAllowed,
   usable,topic:caseTopicName,unit:countLabel,modeHTML:modeHTML(),offline:!!qualification.offline};
 }
 const scopeFor=run=>run?.examScope?{examPartId:run.examPartId,order:run.examScope.order,examScope:run.examScope}:contexts[run?.id]||null;
 const scopeLabel=scope=>[scope?.topicId?'この分野':scope?.topicIds?.length?'計画の重点':scope?.examScope||scope?.packId?'この試験回':null,scope?.order==='number'?'番号順':'おすすめ'].filter(Boolean).join(' · ');
 function candidates(scope,excludeCurrent=false){
  if(scope?.examScope){
   const itemIds=examOrder(qualification,partId(),scope.examScope);
   return studyQueue(scopedCases(),{scope:{...scope,examScope:{...scope.examScope,itemIds}},
    visited:excludeCurrent&&current()?[current().caseId]:[],allowed:studyAllowed,available:usable,
    compareRecommended:caseRecommendation(runs(),{seed:scope.examScope.examId})});
  }
  const visited=scope?runs().filter(r=>contexts[r.id]?.sessionId===scope.sessionId).map(r=>r.caseId):[];if(excludeCurrent&&current())visited.push(current().caseId);const source=scopedCases().filter(c=>!excludeCurrent||scope?.order!=='number'||!current()||c.number>(metadata(current().caseId).number||0));return studyQueue(source,{scope:scope||{examPartId:partId()},visited:excludeCurrent?visited:[],allowed:studyAllowed,available:usable,compareRecommended:caseRecommendation(runs(),{seed:scope?.sessionId||qualification.id})});}
 function newScope(options={}){return {examPartId:partId(),topicId:null,topicIds:[],packId:null,order:'recommended',sessionId:crypto.randomUUID(),...options};}
 async function refreshAvailability(){available=getOnline()?null:await getSavedAssets();}
 const usable=c=>available===null||requiredCaseAssets(c).every(src=>available.has(new URL(src,content.rootURL||document.baseURI).href));
 const eligibleCases=()=>cases.filter(studyAllowed);
 const partId=()=>getTargetPart(),part=()=>qualification.examParts.find(p=>p.id===partId());
 const partLabel=part()?.label||'記述',caseLabel=part()?.caseLabel||'大問',countLabel=part()?.countLabel||'題';
 const row=id=>rows.find(r=>r.id===id),allRuns=()=>rows.filter(r=>r.kind==='case').map(r=>r.payload),runs=()=>allRuns().filter(r=>r.examPartId===partId());
 const validate=(kind,value)=>{if(kind!=='case')throw Error('大問の保存形式を確認できません。');return validateCaseRun(value,qualification);};
 const edits=createSessionEdits({
  read:row, validate:run=>validate('case',run), persist,
  same:(a,b)=>canonical(a)===canonical(b),
  flushWrites:async()=>workspace?.flush()
 });
 const flush=edits.flush;
 const current=()=>{
  const run=edits.draft(currentId)||row(currentId)?.payload;
  return run?.examPartId===partId()?run:null;
 };
 const checkpointKey=(identity,examPartId=partId())=>`hitomon-v3:${rootPath}:${identity.owner}:${qualification.id}:written-view${qualification.examParts.filter(p=>p.unit==='cases').length>1?':'+examPartId:''}`;
 let cpKey;
 function checkpoint(){try{localStorage.setItem(cpKey,JSON.stringify({currentId,view,contexts,browsePackId,studyMode,reflectionReturnRunId,reflection:reflection.revision?reflection:undefined,splitPositions,cursor:current()?Object.fromEntries(['currentItemId','bodyScroll','questionScroll','pane'].map(k=>[k,current().progress[k]])):null}));}catch{}}
 async function bind({loadMaterial=true}={}){detachLayout();await flush();const token=++generation;await workspace?.close();const identity=await getStore().identity();if(token!==generation)return;workspace=createWorkspaceStore({...identity,rootPath,namespaceName:'written',validate});rows=await workspace.read();if(workspace.error())throw workspace.error();const [materials,revisions,feedback]=loadMaterial?await Promise.all([content.loadCases(),content.loadCaseAnswerSets(),content.loadCaseFeedback()]):[[],{},{}];
  feedbackCases=feedback;
  originalCases=new Map(materials.filter(c=>c.examPartId===partId()).map(c=>[c.id,c]));
  cases=[...originalCases.values()].map(c=>withAnswerSets(c,revisions[c.id]));await refreshAvailability();activeIdentity=identity;cpKey=checkpointKey(identity);let cp;try{cp=JSON.parse(localStorage.getItem(cpKey));}catch{}
  currentId=runs().some(r=>r.id===cp?.currentId)?cp.currentId:null;contexts=Object.fromEntries(Object.entries(cp?.contexts||{}).filter(([id,scope])=>runs().some(r=>r.id===id)&&validCaseScope(scope,qualification,catalog())));browsePackId=features().sessions.some(e=>e.id===cp?.browsePackId)?cp.browsePackId:null;studyMode=cp?.studyMode==='exam'?'exam':'learning';view=['home','history','topics','study','planning','review','packs','pack','materials','reflection'].includes(cp?.view)?cp.view:'home';if(['study','reflection'].includes(view)&&!current())view='home';if(current()&&cp?.cursor){const candidate=structuredClone(current());candidate.progress={...candidate.progress,...cp.cursor};try{validate('case',candidate);Object.assign(current().progress,cp.cursor);}catch{}}
  splitPositions={};
  for(const run of runs()){
   const saved=cp?.splitPositions?.[run.id];
   if(saved)splitPositions[run.id]=writtenSplitPosition(run,saved);
  }
  resetReflection();
  if(current()&&cp?.reflectionReturnRunId===currentId)reflectionReturnRunId=currentId;
  if(current()&&cp?.reflection?.runId===currentId)reflection=restoreReflection(cp.reflection);
  if(view==='reflection'){
   const selected=availableExplanation(current());
   if(selected)await loadReflection(selected);
   else view='study';
  }
 }
 async function persist(run,expected){
  const target=workspace;
  const saved=await target.write('case',run.id,structuredClone(run),expected);
  if(target!==workspace)throw Error('保存先が変わりました。');
  rows=rows.filter(r=>r.id!==saved.id).concat(saved);
  onChanged();
  return saved;
 }
 function edit(change,{render=true}={}){
  const id=currentId,token=generation;
  const operation=edits.edit(id,change).then(changed=>{
   if(token!==generation)return false;
   if(changed)checkpoint();
   if(id===currentId){
    const retry=document.querySelector('.written-save-actions');
    if(retry)retry.hidden=!edits.draft(id);
    if(render)onUpdate();
   }
   return true;
  });
  operation.catch(error=>{
   if(token!==generation)return;
   const retry=document.querySelector('.written-save-actions');
   if(retry&&id===currentId)retry.hidden=!edits.draft(id);
   const conflict=document.querySelector('.written-conflict-controls');
   if(conflict&&id===currentId&&row(id)?.conflict)conflict.innerHTML=conflictControls(row(id));
   const recovery=edits.draft(id)?' 入力を残しています。「保存を再試行」か、設定から書き出して保管してください。':'';
   onNotice(error.message+recovery);
  });
  return operation;
 }
 const conflictControls=r=>r?.conflict?`<section class="notice"><p>別端末の変更と重なっています。使う内容を選んでください。</p><div class="button-row"><button class="button secondary" data-action="written-remote" data-id="${esc(r.id)}">クラウドの内容を使う</button><button class="button secondary" data-action="written-fork" data-id="${esc(r.id)}">この端末の内容を別の取り組みとして保存</button></div></section>`:'';
 function enterCase(run,scope){
  if(currentId!==run.id){resetReflection();aiKey=null;}
  currentId=run.id;
  if(!run.examScope)contexts[run.id]=scope||scopeFor(run)||newScope();
  view=sessionRoute('case').view;
  checkpoint();
  onUpdate();
 }
 async function begin(id,mode,scope){
  await flush();
  const c=cases.find(c=>c.id===id);
  if(!c||!studyQueue([{...c,...metadata(id)}],{scope}).length)throw Error('この範囲に大問教材が見つかりません。');
  if(!studyAllowed(c))throw Error('法令改正のある問題は除外中です。');
  await refreshAvailability();
  if(!usable(c))throw Error('この大問の図がまだ保存されていません。接続中に教材を保存してください。');
  const run=createCaseRun(c,{mode:mode||'learning'});
  if(scope.examScope)run.examScope=remainingExam(scope.examScope,id);
  await persist(run,0);
  enterCase(run,scope);
 }
 function answerFormUpdate(run,itemId){
  const original=originalCases.get(run.caseId),latest=cases.find(c=>c.id===run.caseId);
  if(run.progress.status==='completed'||!latest||!original||latest.version<=run.caseVersion||
     !studyAllowed(latest)||!usable(latest))return null;
  const fields=latest.items.find(item=>item.id===itemId)?.fields;
  if(!fields?.some(field=>field.type==='answerSet')||canonical(run.material)!==canonical(original))return null;
  const before=new Map(caseFields(run.material).map(({key,field})=>[key,field]));
  const unchanged=new Set(caseFields(latest).filter(({key,field})=>canonical(field)===canonical(before.get(key))).map(({key})=>key));
  const keep=Object.entries(run.responses).every(([key,response])=>unchanged.has(key)||!response.submittedAt&&!response.value.trim());
  return {latest,keep,unchanged};
 }
 async function switchAnswerForm(){
  await flush();
  const previous=current();
  await refreshAvailability();
  const change=previous&&answerFormUpdate(previous,previous.progress.currentItemId);
  if(!change)return;
  const at=change.keep?previous.startedAt:undefined;
  const run=createCaseRun(change.latest,{mode:previous.mode,at});
  if(previous.examScope)run.examScope=structuredClone(previous.examScope);
  if(change.keep){
   const snapshot=structuredClone(previous);
   run.responses=Object.fromEntries(Object.entries(snapshot.responses).filter(([key])=>change.unchanged.has(key)));
   run.evaluations=snapshot.evaluations;
   run.assistance=snapshot.assistance;
   run.progress.submittedFieldKeys=snapshot.progress.submittedFieldKeys;
   run.progress.status=snapshot.progress.status;
  }
  run.progress.bodyScroll=previous.progress.bodyScroll;
  moveToCaseItem(run,previous.progress.currentItemId,run.updatedAt);
  updateCaseStatus(run,run.updatedAt);
  validate('case',run);
  if(!await persist(run,0))return;
  if(!run.examScope)contexts[run.id]=scopeFor(previous)||newScope();
  currentId=run.id;resetReflection();aiKey=null;checkpoint();onUpdate();
  const first=document.querySelector('.written-items [data-answer-set-entry]:not(:disabled), .written-items [data-answer-set-choice]:not(:disabled)');
  if(first)first.focus();
 }
 async function resumeRun(id,scope){
  await flush();
  const run=runs().find(r=>r.id===id);
  if(!run)throw Error('この科目の記録が見つかりません。');
  if(run.examScope&&run.progress.status!=='completed'){
   await refreshAvailability();
   if(!candidates(scopeFor(run)).some(c=>c.id===run.caseId))throw Error('現在この試験回の問題は再開できません。記録は保持しています。');
  }
  historyRunId=view==='history'&&run.progress.status==='completed'?id:null;
  enterCase(run,scope);
 }
 async function openQueueEntry(scope,mode,advance){
  await refreshAvailability();
  const entry=queueEntry(candidates(scope,advance),runs().filter(r=>r.progress.status!=='completed'),{
   materialId:run=>run.caseId,
   policy:advance||scope.order==='number'?'in-order':'prefer-unpaused'
  });
  if(!entry)throw Error(advance?'この範囲はここまでです。':'この範囲には今解ける問題がありません。');
  const remaining=scope.examScope&&remainingExam(scope.examScope,entry.item.id);
  if(entry.pending&&(!remaining&&!entry.pending.examScope||sameExamSelection(entry.pending.examScope,remaining)))
   await resumeRun(entry.pending.id,scope);
  else await begin(entry.item.id,mode,scope);
 }
 async function beginQueue(options={}){
  await flush();
  await openQueueEntry(newScope(options),studyMode,false);
 }
 async function nextCase(){
  await flush();
  const run=current();
  if(!run||run.progress.status!=='completed')throw Error('回答と評価を終えてから次へ進んでください。');
  const scope=scopeFor(run)||newScope();
  if(!run.examScope)contexts[run.id]=scope;
  await openQueueEntry(scope,run.mode,true);
 }
 async function setView(next){
  await flush();
  const returning=next==='materials'&&searchRunId===currentId&&view==='study';
  historyRunId=null;searchRunId=null;view=next;checkpoint();onUpdate();
  if(returning&&searchPosition){
   document.querySelector(`.case-results [data-id="${CSS.escape(searchPosition.id)}"]`)?.focus({preventScroll:true});
   window.scrollTo(0,searchPosition.y);
  }else if(next==='materials'||next==='topics')window.scrollTo(0,0);
 }
 function focusFeedback(key){
  const target=key?document.getElementById('written-answer-'+key):document.querySelector('.written-answer h4');
  focusStudyTarget(target);
 }
 function focusStudyTarget(target){
  if(!target)return;
  target.tabIndex=-1;
  target.focus({preventScroll:true});
  target.scrollIntoView({block:'nearest'});
 }
 async function submitAndCheck(key,skip){
  if(await edit(run=>answerCaseField(run,key,{skip})))focusFeedback(key);
 }
 async function startExamReview({partial}){
  if(await edit(run=>startCaseReview(run,{partial})))focusFeedback();
 }
 async function advanceItem(itemId){
  if(await edit(run=>moveToCaseItem(run,itemId))){
   focusStudyTarget(document.querySelector('.case-prompt'));
  }
 }
 function availableExplanation(run){
  if(!mayViewCaseExplanation(run))return null;
  const selected=explanationIndex.get(run.caseId);
  const original=originalCases.get(run.caseId);
  if(!selected||selected.entry.caseVersion!==original?.version)return null;
  const published=run.caseVersion===original.version?original:cases.find(c=>c.id===run.caseId);
  return published?.version===run.caseVersion&&canonical(published)===canonical(run.material)?selected:null;
 }
 function resetReflection(){
  reflectionReturnRunId=null;reflection=emptyReflection();explanation=null;reflectionLoading=false;reflectionFailed=false;
 }
 function restoreReflection(saved){
  return {runId:saved.runId,revision:saved.revision,
   scroll:Number.isFinite(saved.scroll)?Math.max(0,saved.scroll):0,
   open:Array.isArray(saved.open)?saved.open.filter(id=>typeof id==='string'):[]};
 }
 async function loadReflection(selected){
  const {pack,entry}=selected,id=currentId,token=generation;
  if(reflection.revision!==entry.revision)reflection={...emptyReflection(),runId:id,revision:entry.revision};
  if(explanation?.revision===entry.revision)return;
  reflectionLoading=true;reflectionFailed=false;
  try{
   const loaded=await content.loadCaseExplanation(pack,entry);
   if(token===generation&&id===currentId)explanation=loaded;
  }catch{
   if(token===generation&&id===currentId)reflectionFailed=true;
  }finally{
   if(token===generation&&id===currentId)reflectionLoading=false;
  }
 }
 async function openReflection(key,runId=currentId){
  await flush();
  const run=runs().find(r=>r.id===runId),selected=availableExplanation(run);
  if(!selected)return;
  if(view==='history')historyRunId=runId;
  if(currentId!==runId){resetReflection();currentId=runId;contexts[runId]??=newScope();}
  rememberReflection();
  view='reflection';
  const id=currentId,token=generation,loading=loadReflection(selected);
  checkpoint();onUpdate();
  await loading;
  if(token!==generation||id!==currentId||view!=='reflection')return;
  checkpoint();onUpdate();
  const target=key&&explanation?.sections.find(section=>section.links.some(link=>link.fieldIds.some(f=>link.itemId+'--'+f===key)));
  if(target)jumpToExplanation(target.id);
  else {
   const opened=[...document.querySelectorAll('details[data-reflection-section][open] summary')];
   const near=reflection.scroll&&opened.reverse().find(heading=>heading.getBoundingClientRect().top<=24);
   (near||document.getElementById('written-reflection-title'))?.focus({preventScroll:true});
  }
 }
 function rememberReflection(){
  if(view!=='reflection'||!explanation||!document.querySelector('.written-reflection'))return;
  reflection.scroll=window.scrollY;
  const sections=[...document.querySelectorAll('details[data-reflection-section]')];
  reflection.open=sections.filter(el=>el.open).map(el=>el.dataset.reflectionSection);
  const toggle=document.querySelector('[data-action="written-reflection-expand"]');
  const toc=document.querySelector('.written-reflection-toc'),back=document.querySelector('[data-action="written-reflection-toc"]');
  if(toc&&back)back.hidden=toc.getBoundingClientRect().bottom>0;
  if(toggle)toggle.textContent=sections.every(section=>section.open)?'すべて閉じる':'すべて開く';
  checkpoint();
 }
 function restoreReflectionDOM(){
  if(explanation){window.scrollTo(0,reflection.scroll);rememberReflection();}
  for(const section of document.querySelectorAll('details[data-reflection-section]')){
   section.addEventListener('toggle',()=>{if(section.isConnected)rememberReflection();});
  }
 }
 function jumpToExplanation(id){
  if(view!=='reflection'||!availableExplanation(current()))return;
  const section=document.querySelector(`details[data-reflection-section="${CSS.escape(id)}"]`);
  if(!section)return;
  section.open=true;
  const heading=section.querySelector('summary');
  heading.focus({preventScroll:true});heading.scrollIntoView({block:'start'});
  rememberReflection();
 }
 function expandReflection(){
  if(view!=='reflection'||!availableExplanation(current()))return;
  const sections=[...document.querySelectorAll('details[data-reflection-section]')];
  const open=!sections.every(s=>s.open);
  for(const section of sections)section.open=open;
  rememberReflection();
 }
 async function returnToStudy(key,pane='questions',ref){
  if(view!=='reflection'||!current())return;
  const slot=key&&caseFields(current().material).find(field=>field.key===key);
  if(key&&!slot)return;
  rememberReflection();
  await edit(run=>{
   run.progress.pane=pane==='body'?'body':'questions';
   if(slot){
    run.progress.currentItemId=slot.item.id;
    viewCaseAnswer(run,key);
   }
  },{render:false});
  reflectionReturnRunId=currentId;
  await setView('study');
  splitController?.reveal(pane);
  const source=pane==='body'&&ref&&document.getElementById('written-ref-'+ref);
  const target=slot?document.getElementById('written-answer-'+key):source||document.querySelector(pane==='body'?'.written-body':'.case-prompt');
  if(target){target.tabIndex=-1;target.focus({preventScroll:true});if(slot||pane==='body')target.scrollIntoView({block:'start'});}
 }
 function completedActions({withReflection=false}={}){
  if(historyRunId===currentId)return `<div class="finish-actions">${studyBackButton({view:'history',back:true,label:'記録に戻る'})}</div>`;
  if(scopeFor(current())?.returnView==='materials')return `<div class="finish-actions">${studyBackButton({view:'materials',back:true,label:'検索結果に戻る'})}</div>`;
  const next=candidates(scopeFor(current()),true).length?`<button class="button ${withReflection?'secondary':'primary'}" data-action="written-next">次の${esc(caseLabel)} →</button>`:'';
  const exit=studyExitButton(resultDestination(scopeFor(current())),{homeLabel:'今日はここまで'});
  return `<div class="finish-actions">${exit}${next}</div>`;
 }
 function reflectionHTML(){
  return writtenReflectionHTML({run:current(),explanation,state:reflection,loading:reflectionLoading,failed:reflectionFailed,finish:completedActions()});
 }
 function feedbackForRun(run){
  const revision=feedbackCases[run.caseId];
  if(!revision?.versions.includes(run.caseVersion))return null;
  const original=originalCases.get(run.caseId),latest=cases.find(c=>c.id===run.caseId);
  const published=run.caseVersion===original?.version?original:latest;
  if(!published||canonical(published)!==canonical(run.material))return null;
  return {fields:revision.fields,latestFields:new Map(caseFields(latest).map(({key,field})=>[key,field]))};
 }
 function commonBody(c,feedback){
  const anchors=Object.entries(feedback?.fields||{}).filter(([,value])=>value.source)
   .map(([key,value])=>['answer-'+key,{text:value.source.anchor}]);
  const material=anchors.length?{...c,bodyRefs:{...c.bodyRefs,...Object.fromEntries(anchors)}}:c;
  return caseBodyHTML(material,content.rootURL||document.baseURI,metadata(c.id).referenceTargets,{inlineZoom:true});
 }
 function originals(c){const url=c.sourceRecord?.questionUrl;if(!c.sourceImages.length&&!url&&!c.source)return '';return `<details class="written-originals"><summary>原本・出典</summary><p class="small muted">${esc(c.source)}</p>${!getOnline()?'原本はオンラインで参照できます。':c.sourceImages.map((p,i)=>`<a href="${esc(new URL(p,document.baseURI))}" target="_blank" rel="noopener">原本 ${i+1}ページ ↗</a>`).join(' · ')+(url?`<p><a href="${esc(url)}" target="_blank" rel="noopener">公式問題PDF ↗</a></p>`:'')}</details>`;}
 function modeHTML(){
  return `<details class="case-options"><summary>学習の設定<span class="case-current-mode">答え合わせ · ${studyMode==='exam'?'最後にまとめて':'小問ごと'}</span></summary>
    <label class="case-mode">答え合わせ<select name="written-study-mode"><option value="learning" ${studyMode==='learning'?'selected':''}>小問ごと</option><option value="exam" ${studyMode==='exam'?'selected':''}>最後にまとめて</option></select></label></details>`;
 }
 function caseRows(list,scope={}){
  return list.map(c=>{
   const m=metadata(c.id),available=usable(c);
   const details=[scope.packId?m.caseTopicId&&caseTopicName(c):m.packLabel,c.items.length>1&&`${c.items.length}小問`,!available&&'図が未保存'].filter(Boolean);
   return `<article class="written-case-option">
     <button class="field-start" data-action="written-start" ${available?'':'disabled'} data-id="${esc(c.id)}" data-topic="${esc(scope.topicId||'')}" data-pack="${esc(scope.packId||'')}" data-order="${esc(scope.order||'recommended')}">
       <span class="field-copy"><strong>${m.number?'問'+m.number+' · ':''}${esc(c.title)}</strong>${details.length?`<span class="small muted">${esc(details.join(' · '))}</span>`:''}</span>
       <span class="field-arrow"><span class="sr-only">を解く</span><span aria-hidden="true">→</span></span>
     </button>
   </article>`;
  }).join('');
 }
 function homeHTML(){
  const pending=(current()?.progress.status!=='completed'&&current()&&studyAllowed(cases.find(c=>c.id===current().caseId)||current().material)?current():null)||runs().filter(r=>r.progress.status!=='completed'&&studyAllowed(cases.find(c=>c.id===r.caseId)||r.material)).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt))[0],available=candidates(newScope()).length;
  const entrances=[pending?studyEntryButton({label:'続きから',primary:true,attributes:{'data-action':'written-resume','data-id':pending.id}}):'',studyEntryButton({label:'おすすめで1'+countLabel,primary:!pending,disabled:!available,attributes:{'data-action':'written-start'}}),features().fields?studyEntryButton({label:'分野から選ぶ',field:true,attributes:{'data-view':'topics'}}):'',features().sessions.length?studyEntryButton({label:'試験回から選ぶ',field:true,attributes:{'data-action':'written-packs'}}):''].join('');
  const plans=getPlanViews(),count=completedToday(runs(),plans?.timeZone||'Asia/Tokyo');
  return studyHomeHTML({entriesHTML:entrances,contentHTML:dailyStudyHTML(count,countLabel)+modeHTML()+(plans?.homeSupportHTML()||'')});
 }
 function packsHTML(){return examBrowser.html(examData(),null);}
 function packHTML(){return examBrowser.html(examData(),browsePackId);}
 function historyHTML(){const ordered=runs().sort((a,b)=>Number(a.progress.status==='completed')-Number(b.progress.status==='completed')||b.updatedAt.localeCompare(a.updatedAt));
  const completed=ordered.filter(run=>run.progress.status==='completed'),unfinished=ordered.filter(run=>run.progress.status!=='completed');
  const activity=studyActivity({records:ordered,materials:cases,unit:countLabel,topicOf:caseTopicId,timeZone:getPlanViews()?.timeZone||'Asia/Tokyo'});
  const points=caseTrend(activity,caseTopicId),{overall,fields}=points.at(-1);
  const performanceHTML=activity.events.length?`<section class="panel overall-accuracy case-accuracy">
    <h2>評価の内訳 <span>· 直近28日</span></h2>${overall.total?evaluationHTML(overall):'<p>この期間の記録なし</p>'}
   </section>${caseTrendHTML(points)}`:'';
  const fieldsHTML=activity.events.length?`<h2 class="field-record-heading">分野別の記録</h2>
   <p class="small muted field-scope">直近28日 · ${esc(caseLabel)}ごとの最後の完了記録</p>
   <section class="panel field-records">${caseTopics.filter(t=>activity.fields.has(t.id)||fields.has(t.id)).map(t=>
    `<section class="field-record"><h3>${esc(t.name)}</h3>${fieldCoverageHTML(activity,t.id)}
    ${fields.has(t.id)?evaluationHTML(fields.get(t.id)):'<p class="small muted">この期間の記録なし</p>'}${caseTrendHTML(points,t.id)}</section>`).join('')}</section>`:'';
  const renderRun=r=>{
   const result=caseResult(r),done=r.progress.status==='completed',reflectionAvailable=Boolean(availableExplanation(r));
   return `<section class="panel written-record"><h3>${esc(r.material.title)}</h3>${done?'':`<span class="badge">${({awaiting_evaluation:'評価待ち',partially_completed:'部分終了'})[r.progress.status]||'中断中'}</span>`}<p class="small muted">${timeText(r.startedAt)} · 回答 ${result.submitted} / ${result.total}欄${result.evaluated<result.total?' · 評価 '+result.evaluated+'欄':''}</p><button class="button secondary" data-action="${reflectionAvailable?'written-reflection-open':'written-resume'}" data-id="${esc(r.id)}">${done?reflectionAvailable?'振り返る':'回答・解説を見る':'続きから'}</button>${done?`<details><summary>評価の内訳</summary>${result.automatic.count?`<p>自動判定 ${result.automatic.correct} / ${result.automatic.count}欄正解</p>`:''}${Object.entries(result.self).filter(([,count])=>count).map(([outcome,count])=>`<p>自己評価 · ${SELF_OUTCOMES[outcome]} ${count}欄</p>`).join('')}</details>`:''}${conflictControls(row(r.id))}</section>`;
  };
  const historyHTML=`${unfinished.length?`<h2>途中の学習</h2>${unfinished.map(renderRun).join('')}`:''}${completed.length?`<h2>完了した学習 · ${completed.length}${esc(countLabel)}</h2>${completed.map(renderRun).join('')}`:''}`;
  return studyRecordsHTML({activity,performanceHTML,fieldsHTML,historyHTML});
 }
 function studyActions(progress,itemId,hasReflection){
  if(progress.waitingReview)return '<div class="finish-actions"><button class="button primary" data-action="written-review-start">答え合わせを始める →</button></div>';
  if(progress.reviewed)return completedActions({withReflection:hasReflection});
  const next=progress.nextItem(itemId);
  return next?`<div class="finish-actions"><button class="button primary" data-action="written-item" data-id="${esc(next.id)}">${next.wrapped?'残りの小問へ':'次の小問'} →</button></div>`:'';
 }
 function studyHTML(){
  const run=current();
  if(!run)return homeHTML();
  const c=run.material,it=c.items.find(i=>i.id===run.progress.currentItemId)||c.items[0],progress=caseProgress(run);
  // Omit the appended guidance even when resuming a saved material snapshot.
  const feedback=feedbackForRun(run);
  const done=progress.reviewed;
  const m=metadata(c.id),topic=caseTopicName(c);
  const answerUnit=c.items.some(item=>item.fields.some(field=>field.type==='answerSet'))?'':'欄';
  const hasReflection=!!availableExplanation(run);
  const returning=hasReflection&&reflectionReturnRunId===run.id;
  const earlyEnd=progress.canEndEarly?'<details class="assessment-menu"><summary>試験の操作</summary><p class="small muted">回答を確定した欄の答え合わせをします。</p><button class="button secondary" data-action="written-review-partial">試験を終了して答え合わせ</button></details>':'';
  const reflectionAction=hasReflection&&!returning?'<div class="written-reflection-entry"><button class="button primary" data-action="written-reflection-open">大問全体の解説を見る <span aria-hidden="true">→</span></button></div>':'';
  const slots=caseFields(c).filter(x=>x.item.id===it.id);
  const update=answerFormUpdate(run,it.id);
  const updateAction=update?`<div class="written-format-update"><button class="button secondary" data-action="written-use-new-fields">${update.keep?'新しい回答欄で続ける':'新しい回答欄で解き直す'} <span aria-hidden="true">→</span></button></div>`:'';
  const shown=slots.filter(({key})=>progress.states.get(key).shown);
  const ai=shown.length?`<div class="ai-explain-entry written-ai-entry">${shown.length>1?`<label>解答欄 <select name="written-ai-field">${shown.map(({key,field})=>`<option value="${esc(key)}">${esc(field.label)}</option>`).join('')}</select></label>`:''}${aiQuestionButton({action:'written-ai',attributes:{'data-written-key':shown.length===1?shown[0].key:undefined}})}</div>`:'';
  const drafts=slots.filter(({key})=>!run.responses[key]?.submittedAt);
  const checkable=drafts.some(({key,field})=>canSubmitCaseField(field,run.responses[key]?.value));
  const batchLabel=progress.reviewImmediately?'まとめて答え合わせ':'まとめて回答する';
  const individualKey=run.id+'--'+it.id;
  const individualActions=slots.length>1&&drafts.length?`<details class="written-individual-toggle" data-item="${esc(individualKey)}" ${individualActionsKey===individualKey?'open':''}><summary>欄ごとの操作</summary></details>`:'';
  const batchAction=slots.length>1&&drafts.length?answerActionsHTML({
    submit:'written-check-item',label:batchLabel,enabled:checkable,
    attributes:{'data-id':it.id},className:'written-batch-actions'
  }):'';
  const itemNavigation=c.items.length>1?`<nav class="written-item-nav" aria-label="小問">${c.items.map(i=>`<button class="button secondary" data-action="written-item" data-id="${esc(i.id)}" aria-current="${it.id===i.id?'step':'false'}">${esc(i.label)}</button>`).join('')}</nav>`:'';
  const nextAction=studyActions(progress,it.id,hasReflection);
  const {title,session}=writtenHeading(c,examMetadata(qualification,partId(),run.examScope,c.id)||m);
  const {heading,prompt}=writtenPrompt(c,it);
  const fields=slots.map(slot=>{
   const label=slot.field.label;
   const showLabel=slots.length>1||!it.prompt.trim()&&!['回答','解答','記述'].includes(label);
   return writtenFieldHTML(slot,run,{showLabel,progress,feedback});
  }).join('');
  const toolbar=studyToolbarHTML(`${studyBackButton({view:sessionRoute('case').pause,label:done?'ホーム':'中断',home:done})}${earlyEnd}${returning?`<button class="button secondary written-reflection-return" data-action="written-reflection-open">振り返りに戻る</button>`:''}${progress.total>1?`<p class="page-note">回答 ${progress.submitted} / ${progress.total}${answerUnit}</p>`:''}`,{className:'written-toolbar'});
  const meta=questionMetaHTML(topic,session,{className:'case-meta',extraHTML:`<span class="case-study-scope">${esc(scopeLabel(scopeFor(run)))}</span>`});
  return `${toolbar}
   <header class="written-case-header"><div class="page-heading case-heading"><h1>${esc(title)}</h1></div>${meta}</header>${legalContextHTML(c)}
   <div class="written-conflict-controls">${conflictControls(row(run.id))}</div><div class="written-save-actions" ${edits.draft(run.id)?'':'hidden'}><button class="button secondary" data-action="written-retry">保存を再試行</button></div>
   <div class="written-layout written-split" data-pane="split" data-run="${esc(run.id)}" data-online="${getOnline()}">
   <section class="panel written-body" tabindex="0" aria-label="共通本文" id="written-body"><h2 class="written-panel-title">問題文</h2><div class="question-stem rich-question">${commonBody(c,feedback)}</div>${originals(c)}</section>
   <div class="written-divider" role="separator" aria-label="本文と解答の表示割合" aria-controls="written-body" tabindex="0"></div>
   <section class="panel written-items" aria-label="設問と回答" tabindex="0">${itemNavigation}<h2 class="written-panel-title${c.items.length>1||heading==='回答'?' sr-only':''}">${esc(heading)}</h2>${it.bodyRefs?.length?`<button class="button quiet" data-action="written-reference" data-ref="${esc(it.bodyRefs[0])}">本文の該当箇所を見る</button>`:''}${prompt?`<div class="question-stem rich-question case-prompt">${questionTextHTML(prompt)}</div>`:''}${updateAction}${individualActions}${fields}${batchAction}${ai}${reflectionAction}${nextAction}</section></div>`;
 }
 function topicsHTML(){
  const available=eligibleCases();
  const pending=runs().filter(r=>r.progress.status!=='completed');
  const tools=problemActions(features(),{written:true,pendingHTML:
   pending.length&&`<details class="case-resume"><summary>途中の学習 · ${pending.length}${esc(countLabel)}</summary>${pending.map(run=>`<button class="button secondary" data-action="written-resume" data-id="${esc(run.id)}">${esc(run.material.title)} · ${timeText(run.startedAt)}から再開</button>`).join('')}</details>`
  });
  const topics=caseTopics.map(t=>{
   const list=available.filter(c=>caseTopicId(c)===t.id);
   if(!list.length)return '';
   const button=topicButtonHTML({
    title:t.name,attributes:{'data-action':'written-recommend','data-topic':t.id,disabled:list.some(usable)?undefined:''},
    detailsHTML:`<span class="small muted case-topic-count">${list.length}${esc(countLabel)}</span>`
   });
   return `<section class="panel case-topic" data-label="${esc(t.name)}">${button}<details><summary>問題を選ぶ</summary>${caseRows(list,{topicId:t.id})}</details></section>`;
  });
  const {search,fields}=features();
  return `${problemHeading(search)}${tools}
   ${fields?'<h2 class="field-record-heading">分野別に解く</h2>':''}${modeHTML()}<div class="case-topics">${topics.join('')}</div>`;
 }
 function caseResultsHTML(){
  const words=(caseFilters.query||'').trim().toLowerCase().split(/\s+/);
  const attempted=new Set(runs().map(r=>r.caseId)),completed=new Set(runs().filter(r=>r.progress.status==='completed').map(r=>r.caseId));
  const list=eligibleCases().filter(c=>{
   const m=metadata(c.id),text=[c.title,c.body,m.packLabel,m.number&&'問'+m.number,caseTopicName(c)].join(' ').toLowerCase();
   return (!caseFilters.unseen||!attempted.has(c.id))&&(!caseFilters.retry||completed.has(c.id))
    &&(!caseFilters.topic||caseTopicId(c)===caseFilters.topic)&&words.every(w=>text.includes(w));
  });
  return list.length?`<p class="small muted">${list.length}${esc(countLabel)}</p>${caseRows(list)}`:'<p class="case-empty">条件に合う問題はありません。</p>';
 }
 function materialsHTML(){
  return `<div class="page-heading"><h1>問題を探す</h1><button class="button quiet" data-view="topics">問題に戻る</button></div>
   <section class="panel">${modeHTML()}<div class="case-search">
   <input type="search" name="case-query" value="${esc(caseFilters.query||'')}" placeholder="問題文・用語で探す" aria-label="問題を探す">
   <select name="case-topic" aria-label="分野"><option value="">すべての分野</option>${caseTopics.filter(t=>cases.some(c=>caseTopicId(c)===t.id)).map(t=>`<option value="${esc(t.id)}" ${caseFilters.topic===t.id?'selected':''}>${esc(t.name)}</option>`).join('')}</select>
   <label class="confidence"><input type="checkbox" name="case-unseen" ${caseFilters.unseen?'checked':''}>未着手のみ</label>
   ${features().completed?`<label class="confidence"><input type="checkbox" name="case-retry" ${caseFilters.retry?'checked':''}>解き直し</label>`:''}
   </div><div class="case-results">${caseResultsHTML()}</div></section>`;
 }
 function html(){return view==='materials'?materialsHTML():view==='reflection'&&availableExplanation(current())?reflectionHTML():view==='reflection'?studyHTML():view==='planning'?getPlanViews().planningHTML():view==='study'?studyHTML():view==='topics'?topicsHTML():view==='packs'?packsHTML():view==='pack'?packHTML():['history','review'].includes(view)?historyHTML():homeHTML();}
 async function action(el){const action=el.dataset.action;if(action!=='exam-resume'&&!action?.startsWith('written-'))return false;if(busy)return true;try{busy=true;const key=el.dataset.writtenKey;if(action==='written-unseen'||action==='written-review'){
  caseFilters={unseen:action==='written-unseen',retry:action==='written-review'};
  await setView('materials');
 }
 else if(action==='exam-resume'){examBrowser.remember(el);await resumeRun(el.dataset.id);}
 else if(view==='pack'&&['written-start','written-sequence','written-recommend'].includes(action)){
  const {scope:examScope,pending}=examBrowser.start(el,examData());
  const scope={examPartId:partId(),examScope,order:examScope.order};
  if(pending?.examScope?.examId===examScope.examId)await resumeRun(pending.id);
  else if(el.dataset.id)await begin(el.dataset.id,studyMode,scope);
  else await openQueueEntry(scope,studyMode,false);
 }
 else if(action==='written-recommend')await beginQueue({topicId:el.dataset.topic||null});
 else if(action==='written-next')await nextCase();
 else if(action==='written-use-new-fields')await switchAnswerForm();
 else if(action==='written-set-add'||action==='written-set-remove')await resizeAnswerSet(el,key,action==='written-set-add');
 else if(action==='written-reflection-open')await openReflection(el.dataset.writtenKey,el.dataset.id);
 else if(action==='written-reflection-jump')jumpToExplanation(el.dataset.id);
 else if(action==='written-reflection-toc'){
  const heading=document.getElementById('written-reflection-toc');
  if(heading){heading.focus({preventScroll:true});heading.scrollIntoView({block:'start'});rememberReflection();}
 }
 else if(action==='written-reflection-expand')expandReflection();
 else if(action==='written-reflection-answer'||action==='written-reflection-study')await returnToStudy(key,el.dataset.pane,el.dataset.ref);
 else if(action==='written-packs'||action==='written-pack'){
  browsePackId=el.dataset.pack||null;
  const fromList=!!el.closest('.case-pack-grid'),next=examBrowser.open(el);
  await setView(next);
  if(next==='pack'&&fromList)window.scrollTo(0,0);
 }else if(action==='written-retry')await edit(()=>{});
 else if(action==='written-plan'){
  await beginQueue(planScope(getPlanViews().activePhase,partId(),view));
 }
 else if(action==='written-start'&&view==='materials'){
  searchPosition={id:el.dataset.id,y:window.scrollY};
  await begin(el.dataset.id,studyMode,newScope({returnView:'materials'}));
  searchRunId=currentId;
 }
 else if(action==='written-start'){
  if(el.dataset.id)await begin(el.dataset.id,el.dataset.mode||studyMode,newScope({
   topicId:el.dataset.topic||null,packId:el.dataset.pack||null,order:el.dataset.order||'recommended'
  }));
  else await beginQueue();
 }
 else if(action==='written-resume')await resumeRun(el.dataset.id);
 else if(action==='written-submit'||action==='written-skip')await submitAndCheck(key,action==='written-skip');
 else if(action==='written-answer'){if(await edit(run=>viewCaseAnswer(run,key)))focusFeedback(key);}
 else if(action==='written-check-item'){
  const id=el.dataset.id;
  if(await edit(run=>checkCaseItem(run,id,undefined,{reveal:caseProgress(run).reviewImmediately})))focusFeedback();
 }
 else if(action==='written-rate'){
  if(await edit(run=>rateCaseField(run,key,el.dataset.outcome))){
   const next=document.querySelector('.written-reflection-entry .primary, .finish-actions .primary');
   focusStudyTarget(next||document.getElementById('written-rating-'+key));
  }
 }
 else if(action==='written-item')await advanceItem(el.dataset.id);
 else if(action==='written-review-start'||action==='written-review-partial')await startExamReview({partial:action==='written-review-partial'});
 else if(action==='written-reference'){
  splitController?.reveal('body');
  const target=document.getElementById('written-ref-'+el.dataset.ref);
  if(target){target.focus({preventScroll:true});target.scrollIntoView({block:'start'});}
 }
 else if(action==='written-remote'){await flush({allowUncommitted:true});await workspace.resolve(el.dataset.id,false);edits.discard(el.dataset.id);rows=await workspace.read();onChanged();onUpdate();}else if(action==='written-fork'){await flush({allowUncommitted:true});const r=row(el.dataset.id),copy=structuredClone(edits.draft(r.id)||r.payload);copy.id='case--'+crypto.randomUUID();await persist(copy,0);if(contexts[r.id])contexts[copy.id]=structuredClone(contexts[r.id]);await workspace.resolve(r.id,false);edits.discard(r.id);if(currentId===r.id)currentId=copy.id;checkpoint();rows=await workspace.read();onChanged();onUpdate();}else if(action==='written-ai'){
  const fieldKey=key||document.querySelector('[name="written-ai-field"]')?.value,run=current();
  if(fieldKey&&run&&caseProgress(run).states.get(fieldKey)?.shown){aiKey=fieldKey;return {ai:true};}
 }}catch(error){onNotice(error.message);}finally{busy=false;}return true;}
 async function resizeAnswerSet(el,key,add){
  const run=current(),slot=run&&caseFields(run.material).find(slot=>slot.key===key);
  if(slot?.field.type!=='answerSet'||slot.field.choices||slot.field.answerSet.slots||run.responses[key]?.submittedAt)return;
  const controls=el.closest('[data-answer-set]').querySelectorAll('[data-answer-set-entry]');
  const values=[...controls].map(input=>input.value);
  const index=add?values.length:Number(el.dataset.index);
  if(add?values.length>=MAX_ANSWER_SET_INPUTS:values.length<=1||!Number.isInteger(index)||index<0||index>=values.length)return;
  if(add)values.push('');else values.splice(index,1);
  el.focus({preventScroll:true});
  if(await edit(r=>setCaseResponse(r,key,JSON.stringify(values)))){
   const entries=document.querySelectorAll(`[data-answer-set-entry][data-written-key="${CSS.escape(key)}"]`);
   entries[Math.min(index,entries.length-1)]?.focus();
  }
 }
 function input(el){
  if(examBrowser.input(el,examData))return true;
  if(el.closest('.case-search')){
   const form=el.closest('.case-search'),fresh=form.querySelector('[name=case-unseen]'),retry=form.querySelector('[name=case-retry]');
   if(el.checked&&retry)(el===retry?fresh:retry).checked=false;
   caseFilters={query:form.querySelector('[name=case-query]').value,topic:form.querySelector('[name=case-topic]').value,
    unseen:fresh.checked,retry:!!retry?.checked};
   document.querySelector('.case-results').innerHTML=caseResultsHTML();
   return true;
  }
  if(el.matches('[name=written-study-mode]')){studyMode=el.value==='exam'?'exam':'learning';
   el.closest('.case-options').querySelector('.case-current-mode').textContent='答え合わせ · '+el.selectedOptions[0].textContent;
   checkpoint();return true;}
  if(!el.matches('textarea[data-written-key],input[data-written-key],select[data-answer-set-entry]'))return false;
  const key=el.dataset.writtenKey;
  const group=el.closest('[data-answer-set]');
  let value=el.value;
  if(group){
   const entries=[...group.querySelectorAll('[data-answer-set-entry],[data-answer-set-choice]:checked')].map(input=>input.value);
   value=JSON.stringify(entries);
  }
  const slot=caseFields(current().material).find(slot=>slot.key===key);
  const ready=canSubmitCaseField(slot.field,value);
  const submit=el.closest('.written-field')?.querySelector('[data-action=written-submit]');
  if(submit)submit.disabled=!ready;
  const batch=document.querySelector('[data-action=written-check-item]');
  if(batch)batch.disabled=!document.querySelector('.written-items [data-action=written-submit]:not(:disabled)');
  const count=el.closest('label')?.querySelector('.written-count');if(count)count.textContent=`${[...value].length} / ${el.maxLength}字`;
  edit(r=>{if(r.responses[key]?.value!==value)setCaseResponse(r,key,value);},{render:false});return true;
 }
 function renderInto(main){
  detachLayout();
  const next=html(),previous=main.querySelector('.written-split');
  if(previous&&previous.dataset.run===currentId&&previous.dataset.online===String(getOnline())&&view==='study'){
   // Keep decoded figures, expanded sources and the reading pane's scroll geometry.
   const template=document.createElement('template');
   template.innerHTML=next;
   template.content.querySelector('.written-body')?.replaceWith(previous.querySelector('.written-body'));
   main.replaceChildren(template.content);
  }else main.innerHTML=next;
 }
 function trackPageScroll(){
  if(splitController)splitController.capture();
  else if(view==='reflection')rememberReflection();
 }
 function restoreDOM(){
  if(view==='pack'||view==='packs')examBrowser.restorePosition(document);
  if(view==='reflection'&&availableExplanation(current())){restoreReflectionDOM();return;}
  const run=current();
  if(!run||!['study','reflection'].includes(view))return;
  const toggle=document.querySelector('.written-individual-toggle');
  toggle?.addEventListener('toggle',()=>{
   if(toggle.isConnected)individualActionsKey=toggle.open?toggle.dataset.item:null;
  });
  const layout=document.querySelector('.written-split');
  if(layout){
   window.scrollTo(0,0);
   splitController=mountWrittenSplit(layout,splitPosition(run),{rootPath,qualificationId:qualification.id},checkpoint);
  }
 }
 function backupContexts(){const all={};if(activeIdentity)for(const p of qualification.examParts.filter(p=>p.unit==='cases')){try{Object.assign(all,JSON.parse(localStorage.getItem(checkpointKey(activeIdentity,p.id)))?.contexts||{});}catch{}}Object.assign(all,contexts);return Object.fromEntries(Object.entries(all).filter(([id,s])=>allRuns().some(r=>r.id===id&&r.examPartId===s?.examPartId)&&validCaseScope(s,qualification,catalog())));}
 function backup(){return {format:'hitomon-case-backup',version:2,qualificationId:qualification.id,runs:allRuns().map(r=>edits.draft(r.id)||r),studyContexts:structuredClone(backupContexts()),activeRunId:currentId};}
 function validateBackup(value){if(value===undefined)return;if(value.format!=='hitomon-case-backup'||value.version!==2||value.qualificationId!==qualification.id||!Array.isArray(value.runs)||value.runs.length>10000||new Set(value.runs.map(r=>r.id)).size!==value.runs.length)throw Error('大問のバックアップを確認できません。');if(value.activeRunId!=null&&!value.runs.some(r=>r.id===value.activeRunId))throw Error('再開する記録のバックアップを確認できません。');if(value.studyContexts!==undefined&&(!value.studyContexts||typeof value.studyContexts!=='object'||Array.isArray(value.studyContexts)||Object.keys(value.studyContexts).length>10000||Object.entries(value.studyContexts).some(([id,s])=>!value.runs.some(r=>r.id===id&&r.examPartId===s.examPartId)||!validCaseScope(s,qualification,catalog()))))throw Error('出題範囲のバックアップを確認できません。');for(const r of value.runs){validate('case',r);if(row(r.id)&&canonical(row(r.id).payload)!==canonical(r))throw Error('同じIDの異なる大問記録があります。');}}
 async function guestRuns(){const identity=await getStore().identity(),guest=createWorkspaceStore({...identity,owner:'guest:'+identity.deviceId,rootPath,namespaceName:'written',validate});try{const found=await guest.read();if(guest.error())throw guest.error();return found.map(r=>r.payload);}finally{await guest.close();}}
 async function restoreBackup(value){validateBackup(value);if(!value)return;for(const r of value.runs)if(!row(r.id))await persist(r,0);for(const [id,s] of Object.entries(value.studyContexts||{})){if(s.examPartId===partId())contexts[id]=s;else if(activeIdentity){const key=checkpointKey(activeIdentity,s.examPartId);let cp={};try{cp=JSON.parse(localStorage.getItem(key))||{};}catch{}cp.contexts={...cp.contexts,[id]:s};localStorage.setItem(key,JSON.stringify(cp));}}if(value.activeRunId&&runs().some(r=>r.id===value.activeRunId))currentId=value.activeRunId;checkpoint();}
 return {refreshAvailability,guestRuns,trackPageScroll,bind,flush,renderInto,action,input,restoreDOM,current,runs,allRuns,setView,view:()=>view,isBusy:()=>busy,hasUnsaved:edits.hasUnsaved,store:()=>workspace,backup,validateBackup,restoreBackup,onRows:async()=>{try{await flush();const before=current()?.progress,latest=await workspace.read();rows=latest;const conflict=document.querySelector('.written-conflict-controls');if(conflict)conflict.innerHTML=conflictControls(row(currentId));if(before&&current())current().progress={...current().progress,currentItemId:before.currentItemId,pane:before.pane,bodyScroll:before.bodyScroll,questionScroll:before.questionScroll};/* remote cursor doesn't change foreground item/view; don't rerender active input */if(!document.activeElement?.matches('[data-written-key]'))onUpdate();}catch(error){onNotice(error.message);}},aiSnapshot:()=>{const run=current(),r=run?.responses[aiKey];if(!run||!r||!caseProgress(run).states.get(aiKey)?.shown)return null;const slot=caseFields(run.material).find(entry=>entry.key===aiKey);return {question:run.material,attempt:{status:'revealed',fieldKey:aiKey,response:structuredClone(r),feedback:feedbackForSlot(slot,feedbackForRun(run)),selfAssessment:run.evaluations[aiKey]?.source!=='automatic'}};}};
}
