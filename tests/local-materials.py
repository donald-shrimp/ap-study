"""Exercise the v3 IndexedDB tables in a disposable browser profile."""
import os
import shutil
from playwright.sync_api import sync_playwright

URL = os.environ.get('AP_STUDY_URL', 'http://127.0.0.1:4173/ap/')
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=shutil.which('chromium'), args=['--no-sandbox'])
    page = browser.new_page()
    page.goto(URL)
    page.locator('.quick-start').wait_for()
    result = page.evaluate("""async()=>{
      const {createLocalStore}=await import('/src/storage/local.js');
      const {makeState,createAttempt,openHint,selectAnswer}=await import('/src/domain/study.js');
      const {encodeState,decodeState}=await import('/src/storage/backup.js');
      const {toRecord}=await import('/src/v2/records.js');
      const {createSyncEngine}=await import('/src/sync/engine.js');
      const {loadCatalog}=await import('/src/content/catalog.js');
      const q=await (await loadCatalog('ap')).ensure('r07h-q1');
      const assert=(ok,message)=>{if(!ok)throw Error(message)};
      const rejects=async op=>{try{await op()}catch{return}throw Error('expected rejection')};
      const request=r=>new Promise((ok,no)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});
      const rootPath='/v3-materials/',owner='uid:alice',qualificationId='ap';
      const options={rootPath,owner,qualificationId};
      const oldName='hitomon:'+rootPath+':records-v2';
      const old=indexedDB.open(oldName,1);
      old.onupgradeneeded=()=>old.result.createObjectStore('sentinel').put('unchanged','sample');
      const legacy=await request(old);
      const originalOpen=indexedDB.open;
      let oldOpens=0;
      indexedDB.open=function(name,...args){
        if(name===oldName)oldOpens++;
        return originalOpen.call(this,name,...args);
      };
      const first=createLocalStore(options),second=createLocalStore(options);
      const other=createLocalStore({...options,owner:'uid:bob'});
      const exam=createLocalStore({...options,qualificationId:'other'});
      const guest=createLocalStore({rootPath,qualificationId});
      await first.write(makeState());
      const db=await request(indexedDB.open(first.databaseName));
      const raw=async(store,account=owner,examId=qualificationId)=>{
        const tx=db.transaction(store);
        return request(tx.objectStore(store).index('namespace').getAll([account,examId]));
      };
      const one=createAttempt(q),two=createAttempt(q);
      two.materialSnapshot=Object.fromEntries(Object.entries(two.materialSnapshot).reverse());
      const state=(...attempts)=>({...makeState(),attempts,currentId:attempts[0]?.id||null});
      // Two writers see the same new edition; field order does not create a second one.
      await Promise.all([first.write(state(one),{changedAttempts:[one]}),second.write(state(two),{changedAttempts:[two]})]);
      assert((await raw('materials')).length===1,'concurrent edition duplicated');
      const checkpoint={changedAttempts:[],checkForNewAttempts:true};
      const added=await first.write(state(one),checkpoint);
      assert(added.readAll&&added.attempts.some(a=>a.id===two.id),'missed new attempt from another tab');
      const unchanged=await first.write(state(one,two),checkpoint);
      assert(!unchanged.readAll&&!unchanged.attempts.length,'unchanged checkpoint reread history');
      const personal=createAttempt(q),revised=createAttempt({...q,version:q.version+1});
      personal.materialSnapshot.summary+=' 私用';
      const edited=createAttempt(q,{contentRevision:'personal-2'});
      const all=state(one,two,personal,revised,edited);
      await first.write(all);
      const answers=await raw('attempts'),materials=await raw('materials'),outbox=await raw('outbox');
      assert(answers.length===5&&materials.length===4&&outbox.length===5,'wrong row counts');
      assert(answers.every(r=>r.version===3&&!('material' in r.data)&&!('lesson' in r.data)&&materials.some(m=>m.id===r.materialId)),'inline or missing material');
      assert(outbox.every(i=>!('payload' in i)&&answers.some(a=>a.id===i.id&&a.revision===i.revision)),'duplicated or unmatched payload');
      await other.write(state(createAttempt(q)));
      await exam.write(state(createAttempt({...q,qualificationId:'other'})));
      await guest.write(state(createAttempt(q)));
      const ids=new Set(materials.map(r=>r.id)),guestOwner=(await guest.identity()).owner;
      for(const [account,examId] of [['uid:bob','ap'],[owner,'other'],[guestOwner,'ap']]){
        const rows=await raw('materials',account,examId);
        assert(rows.length===1&&!ids.has(rows[0].id),'cross-namespace material reuse');
      }
      const modified=structuredClone(personal);
      modified.materialSnapshot.summary+=' 別版';
      await rejects(()=>first.write(state(modified),{changedAttempts:[modified]}));
      assert((await raw('materials')).length===4,'in-place revision created an orphan');
      // The read cache can share immutable editions, never a mutable response.
      const loaded=await first.readState();
      const lookup=id=>loaded.attempts.find(a=>a.id===id);
      const a=lookup(one.id),b=lookup(two.id);
      assert(a.questionSnapshot===b.questionSnapshot&&a.materialSnapshot===b.materialSnapshot,'repeated edition cloned');
      assert(Object.isFrozen(a.questionSnapshot.choices[0])&&Object.isFrozen(a.materialSnapshot.hints[0]),'nested mutable edition');
      assert(a.questionSnapshot!==lookup(revised.id).questionSnapshot&&a.materialSnapshot!==lookup(personal.id).materialSnapshot,'mixed edition');
      openHint(a);selectAnswer(a,1);
      assert(!b.hintEvents.length&&b.selected===null,'response state leaked');
      assert((await second.readState()).attempts.every(r=>r.questionSnapshot!==a.questionSnapshot&&!r.hintEvents.length),'cache or edit escaped transaction');
      const firstItem=(await first.pending()).find(item=>item.id===one.id);
      one.scrollY=42;one.readingNote='local';openHint(one);selectAnswer(one,1);
      await first.write(all,{changedAttempts:[one]});
      await first.acknowledge(one.id,firstItem.revision);
      const queued=(await first.pending()).find(item=>item.id===one.id);
      assert(queued.payload.progress.scrollY===0&&queued.payload.progress.readingNote===''&&queued.payload.assistance.hintCount===1,'wrong revision or private metadata');
      assert((await first.pending({headersOnly:true})).every(item=>!item.payload),'header query hydrated records');
      const fork=await first.forkPending(one.id,queued.revision);
      assert(fork.data.continuationOf===one.id&&(await raw('materials')).length===4,'fork lost edition');
      const incoming=createAttempt(q,{id:one.id});
      const remote={id:one.id,deviceId:'remote',revision:7,payload:toRecord(incoming)};
      await first.mergeRemote([remote],{id:'received'});
      const restored=JSON.parse(await first.read()),byId=id=>restored.attempts.find(a=>a.id===id);
      assert(byId(one.id).hintCount===0&&byId(fork.after).hintCount===1&&byId(fork.after).selected===1,'fork and received answer mixed');
      assert(byId(personal.id).materialSnapshot.summary===personal.materialSnapshot.summary&&byId(revised.id).questionVersion===q.version+1,'edition changed');
      assert((await raw('materials')).length===4&&(await first.pending()).some(i=>i.id===fork.after&&i.payload.id===fork.after),'remote duplicate or fork queue missing');
      // A new material, its attempt, the old scope deletion and the queue must roll back together.
      const put=IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put=function(...args){if(this.name==='outbox')throw Error('quota');return put.apply(this,args)};
      try{await rejects(()=>first.write(state(createAttempt(q,{contentRevision:'rollback'})),{replace:true}))}
      finally{IDBObjectStore.prototype.put=put}
      assert((await raw('materials')).every(m=>ids.has(m.id))&&(await raw('attempts')).length===6&&(await raw('outbox')).length===5,'partial replacement escaped');
      const file=encodeState(restored,'ap');
      // Missing references cannot resolve via a different owner or advance the cursor.
      const orphan=answers.find(a=>a.id===personal.id);
      await request(db.transaction('materials','readwrite').objectStore('materials').delete([owner,'ap',orphan.materialId]));
      await rejects(()=>first.read());await rejects(()=>first.pending());
      await rejects(()=>first.mergeRemote([{...remote,payload:{...remote.payload,qualificationId:'other'}}],{id:'wrong'}));
      assert((await first.cursor()).id==='received','bad page advanced cursor');
      await first.write(decodeState(file,'ap'),{replace:true});
      const recovered=JSON.parse(await first.read());
      assert(JSON.stringify(encodeState(recovered,'ap'))===JSON.stringify(file),'restore changed backup');
      assert((await raw('materials')).length===4&&(await first.pending()).length===6,'replacement did not rebuild references');
      await first.write(makeState(),{replace:true});
      assert(!(await raw('materials')).length&&!(await raw('outbox')).length,'reset retained personal materials');
      for(const store of [other,exam,guest])assert(JSON.parse(await store.read()).attempts.length===1,'reset leaked across scopes');
      // Exercise the actual sync engine against a memory-only second device.
      // Lose the first response. The retry must use the same operation and material.
      const posted=new Map(),operations=[];
      const remoteStore={
        pull:async()=>({rows:[...posted.values()],more:false,cursor:null}),
        push:async(uid,id,item)=>{
          assert(uid==='bob'&&id==='ap'&&item.payload.version===2&&item.payload.lesson,'wrong wire contract');
          operations.push(item.operationId);
          posted.set(item.id,{...item,version:2});
          if(operations.length===1)throw Error('synthetic lost reply');
          return 'ack';
        }
      };
      const sync=store=>createSyncEngine({uid:'bob',qualificationId,store,remote:remoteStore,
        isOnline:()=>true,validateAttempt:a=>assert(a.questionId===q.id,'wire projection')});
      const sender=sync(other);
      await sender.run();
      assert((await other.pending()).length===1,'lost reply discarded work');
      await sender.run();
      assert(!(await other.pending()).length&&operations.length===2&&operations[0]===operations[1],'retry changed operation');
      await sender.stop();
      const receiver=createLocalStore({rootPath:'/v3-peer/',owner:'uid:bob',qualificationId});
      await receiver.write(makeState());
      const reader=sync(receiver);
      await reader.run();await reader.run();
      const downloaded=JSON.parse(await receiver.snapshot());
      assert(downloaded.attempts.length===1&&downloaded.attempts[0].id===posted.keys().next().value,'duplicate delivery');
      assert(!(await receiver.pending()).length,'received record echoed back');
      await reader.stop();await receiver.close();
      indexedDB.open=originalOpen;
      assert(!oldOpens&&await request(legacy.transaction('sentinel').objectStore('sentinel').get('sample'))==='unchanged','old store accessed');
      for(const store of [first,second,other,exam,guest])await store.close();
      db.close();legacy.close();
      return 'v3 edition sharing / concurrent writes / isolation / fork and remote / rollback / missing reference / restore / reset / offline retry / two devices / untouched v2';
    }""")
    print('PASS', result)
    browser.close()
