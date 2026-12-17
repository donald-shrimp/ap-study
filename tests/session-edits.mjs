import assert from 'node:assert/strict';
import test from 'node:test';
import {createSessionEdits} from '../src/storage/session-edits.js';

function harness({onWrite=async()=>{},flushWrites=async()=>{}}={}) {
  const rows=new Map(['a','b'].map(id=>[id,{localRevision:1,payload:{id,text:''}}]));
  const writes=[];
  const edits=createSessionEdits({
    read:id=>rows.get(id),
    validate:run=>assert.equal(typeof run.text,'string'),
    same:(a,b)=>a.text===b.text,
    async persist(next,revision) {
      writes.push([next.id,next.text,revision]);
      await onWrite(next,writes.length);
      if(rows.get(next.id).localRevision!==revision)throw Error('conflict');
      rows.set(next.id,{payload:structuredClone(next),localRevision:revision+1});
    },
    flushWrites
  });
  return {edits,rows,writes};
}

test('rapid edits use the last committed revision and flush waits for later input',async()=>{
  const started=Promise.withResolvers(),release=Promise.withResolvers();
  const {edits,rows,writes}=harness({onWrite:async(_,n)=>{
    if(n===1){started.resolve();await release.promise;}
  }});
  const first=edits.edit('a',run=>run.text+='あ');
  assert.equal(edits.hasUnsaved(),true);
  await started.promise;
  const flush=edits.flush();
  const second=edits.edit('a',run=>run.text+='い');
  assert.equal(rows.get('a').payload.text,'');
  assert.equal(edits.draft('a').text,'あ');
  release.resolve();
  await flush;
  assert.equal(edits.hasUnsaved(),false);
  assert.equal(rows.get('a').payload.text,'あい');
  assert.deepEqual(writes,[['a','あ',1],['a','あい',2]]);
  await Promise.all([first,second]);
});

test('failed writes survive export and retry without mutating the saved payload',async()=>{
  const {edits,rows,writes}=harness({onWrite:async(_,n)=>{if(n<3)throw Error('quota');}});
  await assert.rejects(edits.edit('a',r=>r.text='first'),/quota/);
  await assert.rejects(edits.edit('a',r=>r.text+=' second'),/quota/);
  await assert.rejects(edits.edit('a',r=>r.text=42));
  await assert.rejects(edits.flush(),/quota/);
  await edits.flush({allowUncommitted:true});
  assert.equal(edits.draft('a').text,'first second');
  assert.equal(rows.get('a').payload.text,'');
  assert.equal(await edits.edit('a',()=>{}),true);
  await edits.flush();
  assert.equal(edits.hasUnsaved(),false);
  assert.equal(rows.get('a').payload.text,'first second');
  assert.equal(await edits.edit('a',()=>{}),false);
  assert.equal(writes.length,3);
});

test('a successful edit to another record cannot mask a failed draft',async()=>{
  const {edits}=harness({onWrite:async run=>{if(run.id==='a')throw Error('quota');}});
  await assert.rejects(edits.edit('a',r=>r.text='local'),/quota/);
  await edits.edit('b',r=>r.text='ok');
  await assert.rejects(edits.flush(),/quota/);
  assert.equal(edits.draft('a').text,'local');
});

test('remote updates cannot silently change the base revision of an unsaved draft',async()=>{
  const {edits,rows}=harness({onWrite:async(_,n)=>{if(n===1)throw Error('quota');}});
  await assert.rejects(edits.edit('a',r=>r.text='local'),/quota/);
  rows.set('a',{localRevision:2,payload:{id:'a',text:'remote'}});
  await assert.rejects(edits.edit('a',()=>{}),/conflict/);
  assert.equal(edits.draft('a').text,'local');
  assert.equal(rows.get('a').payload.text,'remote');
  await edits.flush({allowUncommitted:true});
  edits.discard('a');
  await edits.flush();
  assert.equal(edits.hasUnsaved(),false);
});

test('invalid edits never replace valid drafts or committed state',async()=>{
  const {edits,writes}=harness();
  await assert.rejects(edits.edit('missing',()=>{}));
  await assert.rejects(edits.edit('a',r=>r.text=42));
  assert.equal(edits.draft('a'),undefined);
  assert.deepEqual(writes,[]);
  await edits.flush();
  await edits.edit('a',r=>r.text='recovered');
  await edits.flush();
});

test('flush waits for input received while the store finishes earlier transactions',async()=>{
  const started=Promise.withResolvers(),release=Promise.withResolvers();
  let calls=0;
  const {edits,rows}=harness({flushWrites:async()=>{
    if(++calls===1){started.resolve();await release.promise;}
  }});
  const flush=edits.flush();
  await started.promise;
  const edit=edits.edit('a',r=>r.text='later');
  release.resolve();
  await flush;
  assert.equal(rows.get('a').payload.text,'later');
  assert.equal(calls,2);
  await edit;
});
