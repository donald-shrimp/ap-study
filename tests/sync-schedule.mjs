import test from 'node:test';
import assert from 'node:assert/strict';
import {createSyncSchedule} from '../src/sync/schedule.js';
import {setImmediate as settle} from 'node:timers/promises';

function fixture(t,perform){
 t.mock.timers.enable({apis:['Date','setTimeout'],now:1_000_000});
 const calls=[];
 const cycle=createSyncSchedule(async pull=>{
  calls.push(pull?'pull+write':'write');
  return perform?perform(calls.length):true;
 });
 const tick=async ms=>{t.mock.timers.tick(ms);await settle();};
 return {calls,cycle,tick};
}

test('15秒ごとの自動送信を続けても60秒後の取得が延びない',async t=>{
 const {calls,cycle,tick}=fixture(t);
 await cycle.run();
 for(let i=0;i<3;i++){
  cycle.schedule();await tick(14999);assert.equal(calls.length,i+1);
  await tick(1);await cycle.refresh();
 }
 await tick(15000);await cycle.refresh();
 assert.deepEqual(calls,['pull+write','write','write','write','pull+write']);
 cycle.stop();
});

test('初回・失敗後・手動同期・再試行は直近の取得を流用しない',async t=>{
 const {calls,cycle,tick}=fixture(t,count=>count!==2);
 cycle.schedule();await tick(1200);
 cycle.schedule();await tick(15000);
 cycle.schedule();await tick(15000);
 await cycle.run();
 cycle.retry(1000);await tick(1000);
 assert.deepEqual(calls,['pull+write','write','pull+write','pull+write','pull+write']);
 cycle.schedule();cycle.stop();await tick(65000);await cycle.run();
 assert.equal(calls.length,5);
});

test('自動送信中に明示された再取得を一度だけ実行する',async t=>{
 let release;
 const {calls,cycle,tick}=fixture(t,n=>n===2?new Promise(resolve=>{release=resolve;}):true);
 await cycle.run();cycle.schedule();await tick(15000);
 const first=cycle.run(),second=cycle.run();
 release(true);await Promise.all([first,second]);await tick(1);
 assert.deepEqual(calls,['pull+write','write','pull+write']);
 cycle.stop();
});

test('自動送信中の手動同期は再取得の完了まで待ち、停止時は再取得しない',async t=>{
 t.mock.timers.enable({apis:['Date','setTimeout'],now:1_000_000});
 for(const stop of [false,true]){
  let sent,downloaded,finished=false;
  const cycle=createSyncSchedule(async pull=>{
   if(!pull)return new Promise(resolve=>{sent=resolve;});
   if(sent)return new Promise(resolve=>{downloaded=resolve;});
   return true;
  });
  await cycle.run();cycle.schedule();t.mock.timers.tick(15000);
  const manual=cycle.run().then(()=>{finished=true;});
  if(stop)cycle.stop();
  sent(true);await settle();
  if(stop)assert.equal(downloaded,undefined);
  else{assert.equal(finished,false);downloaded(true);}
  await manual;assert.equal(finished,true);cycle.stop();
 }
});
