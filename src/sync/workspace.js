import {bounded,createSyncSchedule} from './schedule.js';
// New synchronization is optional: an old production rule must not interrupt
// the existing attempt sync or local learning.
export function createWorkspaceSync({uid,qualificationId,store,remote,onChange=()=>{},onStatus=()=>{}}){
 let stopped=false,cursor=null,cursorLoaded=false;
 const cycle=createSyncSchedule(perform);
 async function perform(pull){
  if(stopped||!navigator.onLine)return;let mockRulesMissing=false,historyRulesMissing=false;onStatus('syncing');
  try{
   if(!cursorLoaded){cursor=await store.cursor?.()||null;cursorLoaded=true;if(stopped)return;}
   let more=pull;while(!stopped&&more){const page=await bounded(remote.pullDocuments(uid,qualificationId,cursor));if(stopped)return;for(const row of page.rows){await store.merge(row);if(stopped)return;}await store.setCursor?.(page.cursor);if(stopped)return;cursor=page.cursor;more=page.more;}
   for(const row of await (store.pending?.()??store.read())){
    if(stopped)return;if(!row.dirty||row.conflict)continue;
    if(row.owner!==`uid:${uid}`||row.qualificationId!==qualificationId)throw new Error('同期先のアカウントが一致しません。');
    let result;try{result=await bounded(remote.pushDocument(uid,qualificationId,row));}catch(error){if(['mock','planRevision'].includes(row.kind)&&String(error.code).includes('permission-denied')){if(row.kind==='mock')mockRulesMissing=true;else historyRulesMissing=true;continue;}throw error;}if(stopped)return;
    if(result.conflict)await store.merge(result.remote);else await store.acknowledge(row.id,row.operationId,result.remote);
   }
   if(stopped)return;const rows=await store.read();if(stopped)return;
   await onChange(rows);if(stopped)return;
   onStatus(rows.some(r=>r.conflict)?'conflict':historyRulesMissing?(mockRulesMissing?'extended-rules':'history-rules'):mockRulesMissing?'mock-rules':rows.some(r=>r.dirty)?'pending':'synced');if(rows.some(r=>r.dirty&&!r.conflict))cycle.retry(15000);
   return !mockRulesMissing&&!historyRulesMissing;
  }catch(error){
   if(stopped)return;
   console.warn('Planning sync failed',error.code||'',error.message);
   onStatus(String(error.code).includes('permission-denied')?'rules':'error',error);
   try{
    const rows=await store.read();
    if(!stopped)await onChange(rows);
   }catch(localError){
    if(!stopped)onStatus('error',localError);
   }
  }
 }
 return {run:cycle.run,schedule:cycle.schedule,refresh:cycle.refresh,stop:()=>{stopped=true;cycle.stop();}};
}
