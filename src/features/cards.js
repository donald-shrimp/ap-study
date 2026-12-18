import {studyBackButton} from '../ui/study-controls.js';
import {setSyncStatus} from '../ui/sync-status.js';
import {esc,now} from '../utils.js';
import {validateDeck,cardProgress,nextCard,validateCardBackup} from '../domain/flashcards.js';
import {checkpointAvailable} from '../domain/personal.js';
import {createCardStore} from '../storage/cards.js';
const sentenceSegmenter=typeof Intl.Segmenter==='function'?new Intl.Segmenter('ja',{granularity:'sentence'}):null;
const cardTitle=text=>text.split(/(?<=[？?])\s+(?=\S)/u).map(part=>`<span class="card-question">${esc(part)}</span>`).join('');
const cardMeaning=text=>(sentenceSegmenter?[...sentenceSegmenter.segment(text)].map(item=>item.segment):text.split(/(?<=[。！？])\s*/u)).map(part=>part.trim()).filter(Boolean).map(part=>`<p>${esc(part)}</p>`).join('');
export function createCardFeature({qualification,content,getStore,getNavigation,onNavigate,onUpdate,onNotice,download,rootPath,onChanged=()=>{},saveCheckpoint=async()=>{},getCheckpoints=()=>[]}){
 let deck=null,store=null,events=[],checkpoint=null,owner=null,generation=0,busy=false,syncStatus='guest';
 async function bind(){const token=++generation,previous=store,mainStore=getStore();store=null;events=[];checkpoint=null;await previous?.close();const identity=await mainStore.identity();if(token!==generation)return;owner=identity.owner;syncStatus=owner.startsWith('guest:')?'guest':navigator.onLine?'pending':'offline';store=createCardStore({rootPath,owner,qualificationId:qualification.id,deviceId:identity.deviceId});}
 async function load(){if(!store)await bind();const token=generation,target=store;const loaded=validateDeck(await content.loadFlashcards(),qualification,content.questions);const saved=await target.read();if(token!==generation)return false;deck=loaded;events=saved.events;const c=deck.cards.find(c=>c.id===saved.checkpoint?.cardId);checkpoint=c&&c.version===saved.checkpoint.cardVersion&&typeof saved.checkpoint.flipped==='boolean'&&Array.isArray(saved.checkpoint.seen)&&saved.checkpoint.seen.length<=10000&&saved.checkpoint.seen.every(id=>deck.cards.some(c=>c.id===id))&&(!saved.checkpoint.recent||Array.isArray(saved.checkpoint.recent)&&saved.checkpoint.recent.length<=10&&saved.checkpoint.recent.every(id=>deck.cards.some(c=>c.id===id)))&&(!saved.checkpoint.topicId||c.topicId===saved.checkpoint.topicId)&&(!saved.checkpoint.topicId||qualification.topics.some(t=>t.id===saved.checkpoint.topicId))?saved.checkpoint:nextCard(deck.cards,events);return true;}
 const canonical=cp=>cp?{...cp,recent:cp.recent||[],topicId:cp.topicId||null}:null;
 async function share(cp,token){try{await saveCheckpoint(canonical(cp));}catch(error){if(token===generation)onNotice('単語帳はこの端末に保存済みです。別端末への再開情報は保存できませんでした。 '+error.message);}}
 function resumeHTML(){
  const choices=deck?getCheckpoints().filter(r=>checkpointAvailable(r.payload.checkpoint,deck)).sort((a,b)=>b.payload.at.localeCompare(a.payload.at)):[];
  const positions=new Set();
  const unique=choices.filter(({payload:{checkpoint:cp}})=>{
   const position=JSON.stringify([cp.cardId,Boolean(cp.flipped),cp.topicId||null]);
   if(positions.has(position))return false;
   positions.add(position);return true;
  });
  function button(r){
   const cp=r.payload.checkpoint,card=deck.cards.find(c=>c.id===cp.cardId),topic=qualification.topics.find(t=>t.id===card.topicId);
   const at=new Intl.DateTimeFormat('ja-JP',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',timeZone:qualification.timeZone||'Asia/Tokyo'}).format(new Date(r.payload.at));
   const device='端末 '+r.payload.deviceId.slice(-4);
   return `<button class="button secondary" data-action="card-remote-resume" data-id="${esc(r.id)}">${esc(device)}の続き（${esc([topic?.name,at].filter(Boolean).join(' · '))}）</button>`;
  }
  return unique.length?`<div class="card-remote-controls">${button(unique[0])}${unique.length>1?`<details><summary>ほかの端末の記録</summary><div class="button-row">${unique.slice(1).map(button).join('')}</div></details>`:''}</div>`:'';
 }
 function progressLabel(){
  const cards=(deck?.cards||[]).filter(card=>!checkpoint?.topicId||card.topicId===checkpoint.topicId);
  const progress=cardProgress(cards,events);
  return `確認済み ${progress.seen} / ${cards.length}枚 · もう一度 ${progress.again}枚`;
 }
 function refreshResumeControl(){const el=document.getElementById('card-remote-resume');if(el){const html=resumeHTML();if(el.innerHTML===html||el.contains(document.activeElement))return;const open=el.querySelector('details')?.open;el.innerHTML=html;if(open&&el.querySelector('details'))el.querySelector('details').open=true;}}
 function html(){const card=deck?.cards.find(c=>c.id===checkpoint?.cardId);return `<div class="page-heading"><h1>単語帳</h1>${studyBackButton({view:'home',label:'ホーム',home:true})}</div><p id="card-progress" class="small muted">${progressLabel()}</p><label class="card-field">分野 <select name="card-topic"><option value="">すべて</option>${qualification.topics.filter(t=>deck?.cards.some(c=>c.topicId===t.id)).map(t=>`<option value="${esc(t.id)}" ${checkpoint?.topicId===t.id?'selected':''}>${esc(t.name)}</option>`).join('')}</select></label><div id="card-remote-resume">${resumeHTML()}</div>${card?`<article class="panel flashcard"><p class="small muted">${esc(qualification.topics.find(t=>t.id===card.topicId)?.name||card.topicId)}</p><h2 tabindex="-1">${cardTitle(card.front)}</h2>${checkpoint.flipped?`<div class="card-back" tabindex="-1">${cardMeaning(card.back)}</div><div class="button-row card-ratings"><button class="button primary" data-action="card-rate" data-outcome="recalled">思い出せた</button><button class="button secondary" data-action="card-rate" data-outcome="again">あとでもう一度</button></div>${card.relatedQuestionIds.length||card.sourceNote?`<details><summary>関連する問題・出典</summary>${card.sourceNote?`<p class="small muted">${esc(card.sourceNote)}</p>`:''}${card.relatedQuestionIds.map(id=>`<button class="button secondary" data-action="start" data-id="${esc(id)}">問題で確認する</button>`).join('')}</details>`:''}`:`<button class="button primary card-flip" data-action="card-flip">意味を見る</button>`}</article>`:'<p class="panel">この分野のカードはまだありません。</p>'}`;}
 async function action(el){const action=el.dataset.action;if(!['cards-open','card-flip','card-rate','card-export','card-clear','card-remote-resume'].includes(action))return false;if(busy)return true;busy=true;const nav=getNavigation(),token=generation,target=store;
  try{if(action==='card-clear'&&!deck){if(!await load()||token!==generation)return true;}if(action==='cards-open'){if(await load()&&token===generation&&nav===getNavigation()){await target.write(canonical(checkpoint));onNotice('');await share(checkpoint,token);if(token===generation&&nav===getNavigation())onNavigate('flashcards');}}
   else if(action==='card-clear'){if(!confirm(owner.startsWith('guest:')?'この端末・資格の単語帳記録を削除しますか？ 四択の学習記録は保持します。':'このアカウント・資格の確認できている単語帳記録を削除しますか？ 他端末の未同期評価は残ります。四択の学習記録は保持します。'))return true;await target.clear();changed(token);if(token!==generation)return true;events=[];checkpoint=nextCard(deck.cards,events);if(getNavigation()===nav)onUpdate();onNotice('単語帳の記録を削除しました。');await share(null,token);}
   else if(action==='card-export'){const saved=await target.read();if(token!==generation)return true;download({format:'hitomon-card-record',version:2,qualificationId:qualification.id,events:saved.events},`${qualification.id}-card-record.json`);}
   else if(action==='card-remote-resume'){const found=getCheckpoints().find(r=>r.id===el.dataset.id);if(!found||!checkpointAvailable(found.payload.checkpoint,deck)){onNotice('この再開位置は現在の単語帳で使えません。');return true;}const selected=structuredClone(found.payload.checkpoint);await target.write(selected);if(token!==generation||nav!==getNavigation())return true;checkpoint=selected;onNotice('');onUpdate();await share(selected,token);}
   else if(checkpoint){let next=structuredClone(checkpoint),event=null;if(action==='card-flip'){if(next.flipped)return true;next.flipped=true;}else if(action==='card-rate'){if(!next.flipped||!['recalled','again'].includes(el.dataset.outcome))return true;const card=deck.cards.find(c=>c.id===next.cardId);event={id:crypto.randomUUID(),cardId:card.id,cardVersion:card.version,outcome:el.dataset.outcome,at:now()};next=nextCard(deck.cards,[...events,event],{...next,seen:[...new Set([...next.seen,card.id])],recent:[...(next.recent||[]),card.id].slice(-10)});}
    await target.write(next,event);if(event)changed(token);if(token!==generation||nav!==getNavigation())return true;const saved=await target.read();if(token!==generation||nav!==getNavigation())return true;events=saved.events;checkpoint=next;onNotice('');onUpdate();if(action==='card-flip')document.querySelector('.card-back')?.focus({preventScroll:true});else document.querySelector('.flashcard h2')?.focus();await share(next,token);}
  }catch(error){onNotice(error.message+' 単語帳の保存を確認して、もう一度操作してください。');}finally{busy=false;}return true;
 }
 async function change(el){if(el.name!=='card-topic')return false;if(busy)return true;busy=true;const token=generation,target=store;try{if(el.value&&!qualification.topics.some(t=>t.id===el.value))return true;const next=nextCard(deck.cards,events,{seen:[],topicId:el.value||null});await target.write(next);if(token===generation){checkpoint=next;onNotice('');onUpdate();await share(next,token);}}catch(error){onNotice(error.message);}finally{busy=false;}return true;}
 async function importFile(file){if(!file)return;const token=generation,target=store;if(file.size>8*1024*1024)throw new Error('単語帳の記録は8MB以下にしてください。');const data=validateCardBackup(JSON.parse(await file.text()),qualification.id);if(token!==generation)return;await target.importEvents(data.events);changed(token);const saved=await target.read();if(token!==generation)return;events=saved.events;onUpdate();onNotice('単語帳の記録を取り込みました。');}
 function changed(token){if(token!==generation)return;onStatus(owner.startsWith('guest:')?'guest':navigator.onLine?'pending':'offline');onChanged();}
 function onStatus(status,error){syncStatus=status;setSyncStatus('cards',status,error);}
 async function onRows(){const token=generation,target=store;if(!target)return;let saved;try{saved=await target.read();}catch(error){if(token===generation&&target===store){onStatus('error');console.warn('Card records unavailable',error.message);}return;}if(token!==generation||target!==store)return;events=saved.events;const el=document.getElementById('card-progress');if(el&&deck)el.textContent=progressLabel();}
 async function guestEvents(){const identity=await getStore().identity(),guest=createCardStore({rootPath,owner:`guest:${identity.deviceId}`,qualificationId:qualification.id,deviceId:identity.deviceId});try{return (await guest.read()).events;}finally{await guest.close();}}
 async function importGuest(uid,records){const token=generation,target=store;if(owner!==`uid:${uid}`)throw new Error('アカウントが変わりました。');await target.importEvents(records,{restoreDeleted:false});changed(token);if(token===generation)await onRows();}
 return {isBusy:()=>busy,refreshResumeControl,bind,load,html,action,change,importFile,onRows,onStatus,guestEvents,importGuest,syncStore:()=>store?.syncStore()};
}
