// A local edit can use the most recent successful download for one poll
// interval. Uploads still compare revisions on the server. They must never
// postpone a poll, and explicit sync, reconnect and retries always pull.
const pollMs=60000,writeMs=15000;
export function createSyncSchedule(perform){
 let stopped=false,running=null,timer,rerun=false,lastStart=-Infinity,lastPull=-Infinity;
 function due(){
  const elapsed=Date.now()-lastPull;
  return elapsed<0||elapsed>=pollMs;
 }
 function start(localOnly){
  if(stopped)return Promise.resolve();
  clearTimeout(timer);
  if(running){
   // A manual request must not be swallowed by a concurrent upload.
   rerun=true;
   return running;
  }
  const pull=!localOnly||due(),started=Date.now();
  lastStart=started;
  running=perform(pull).then(ok=>{
   if(!ok)lastPull=-Infinity;
   else if(pull)lastPull=started;
  }).finally(()=>{
   running=null;
   if(rerun&&!stopped){rerun=false;return run();}
  });
  return running;
 }
 function run(){return start(false);}
 function retry(ms){
  if(stopped)return;
  clearTimeout(timer);
  timer=setTimeout(run,ms);
 }
 function schedule(){
  if(stopped)return;
  clearTimeout(timer);
  const elapsed=Math.max(0,Date.now()-lastStart);
  timer=setTimeout(()=>start(true),Math.max(1200,writeMs-elapsed));
 }
 return {run,retry,schedule,refresh:()=>due()?run():Promise.resolve(),
  stop:()=>{stopped=true;clearTimeout(timer);}};
}

export function bounded(operation){
 return new Promise((resolve,reject)=>{
  const timeout=setTimeout(()=>reject(new Error('同期通信がタイムアウトしました。')),20000);
  operation.then(resolve,reject).finally(()=>clearTimeout(timeout));
 });
}
