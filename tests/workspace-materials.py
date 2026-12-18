"""Exercise local v3 assessment and written storage using real IndexedDB."""
import shutil
from playwright.sync_api import sync_playwright

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=shutil.which('chromium'), args=['--no-sandbox'])
    page = browser.new_page()
    page.goto('http://127.0.0.1:4173/ap/')
    page.locator('.quick-start').wait_for()
    result = page.evaluate("""async()=>{
      const {createWorkspaceStore}=await import('/src/storage/workspace.js');
      const {createMock}=await import('/src/domain/mock.js');
      const {createDiagnostic,submitDiagnostic}=await import('/src/domain/diagnostic.js');
      const {createCaseRun}=await import('/src/domain/case-study.js');
      const {encodeResource}=await import('/src/v2/resources.js');
      const dir='/data/qualifications/ap/',read=async path=>(await fetch(path)).json();
      const q=await read(dir+'manifest.json'),bank=await read(dir+q.assessment.url);
      const set=(await read(dir+q.mockSets.url)).sets[0],questions=await read(dir+q.packs[0].url);
      const c=(await read('/content/ap/written-cases.json'))[0];
      const options={owner:'guest:test',qualificationId:'ap',deviceId:'d',rootPath:'/workspace-materials/',validate:(_,p)=>p};
      const {createSyncCursorStore}=await import('/src/storage/sync-cursor.js');
      const legacy=createSyncCursorStore({...options,namespaceName:'workspace'});
      await legacy.setCursor({seconds:10,nanoseconds:0,id:'previous'});
      await legacy.close();
      const store=createWorkspaceStore(options),tab=createWorkspaceStore(options);
      const other=createWorkspaceStore({...options,owner:'guest:other'});
      const written=createWorkspaceStore({...options,namespaceName:'written'});
      const check=(ok,label)=>{if(!ok)throw Error(label);};
      check(await store.cursor()===null,'new DB must not skip first download');
      const request=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
      const bytes=value=>new TextEncoder().encode(JSON.stringify(value)).length;
      async function raw(target){
        const db=await request(indexedDB.open(target.databaseName));
        try{
          const scope=[target.identity().owner,'ap'],tx=db.transaction(['documents','materials']);
          const [docs,materials]=await Promise.all(['documents','materials'].map(name=>request(tx.objectStore(name).index('namespace').getAll(scope))));
          return {docs,materials};
        }finally{db.close();}
      }
      const runs=[createMock(set,bank,q),createMock(set,bank,q)];
      const [first,second]=await Promise.all(runs.map((r,i)=>[store,tab][i].write('mock',r.id,r,0)));
      const stored=await raw(store),before=bytes([first,second].map(row=>({...row,payload:encodeResource('mock',row.payload)})));
      check(stored.materials.length===set.size&&stored.docs.length===2&&bytes(stored)<before,'concurrent editions');
      check(stored.docs.every(d=>d.payload.version===3&&d.payload.slots.every(s=>s.record.materialId&&!s.record.questionSnapshot&&!s.attempt)),'compact slots');
      const [run]=runs;
      submitDiagnostic(run,null);
      run.currentChoiceId=run.slots[1].attempt.questionSnapshot.correctChoiceId;
      const saved=await store.write('mock',run.id,run,1);
      const resumed=(await tab.read()).find(r=>r.id===run.id).payload;
      check(resumed.responses[run.slots[0].id]===null&&resumed.currentChoiceId&&resumed.currentChoiceId===run.currentChoiceId,'skip and draft');
      await store.acknowledge(run.id,saved.operationId,{revision:1});
      const repeated=await tab.write('mock',run.id,run,2);
      check(!repeated.dirty&&repeated.operationId===saved.operationId,'no redundant upload');
      check(await store.write('mock',run.id,run,1).then(()=>false,()=>true),'stale revision');
      const pending=await store.pending();
      check(pending.length===1&&pending[0].id===second.id,'indexed outbox');
      const diagnostic=createDiagnostic(questions.slice(0,30),q);
      const put=IDBObjectStore.prototype.put;
      try{
        IDBObjectStore.prototype.put=function(...args){if(this.name==='documents')throw Error('quota');return put.apply(this,args);};
        check(await store.write('diagnostic',diagnostic.id,diagnostic,0).then(()=>false,e=>e.message==='quota'),'injected failure');
      }finally{IDBObjectStore.prototype.put=put;}
      check((await raw(store)).materials.length===set.size&&(await store.pending()).length===1,'atomic rollback');
      await store.restoreBackup({runs:[diagnostic]});
      check((await store.read()).some(row=>row.id===diagnostic.id&&row.payload.slots.length===30),'restore diagnostic');
      await store.write('planning','planning',{version:2},0);
      await other.write('diagnostic',diagnostic.id,diagnostic,0);
      await store.clearDiagnostics();
      const cleared=await raw(store);
      check(!cleared.materials.length&&cleared.docs.length===1&&cleared.docs[0].kind==='planning'&&(await other.read()).length===1,'owner scoped clear');

      const cases=[createCaseRun(c),createCaseRun(c)];
      const originals=await Promise.all(cases.map(r=>written.write('case',r.id,r,0)));
      const compact=await raw(written);
      check(compact.materials.length===1&&compact.docs.every(row=>row.payload.version===3&&!row.payload.material)&&bytes(compact)<bytes(originals),'shared case');
      const [local]=cases,revised={...local,material:{...c,title:c.title+'改訂'}};
      await written.merge({kind:'case',id:local.id,version:2,revision:1,deviceId:'other',operationId:'other-1',payload:revised});
      const conflict=(await written.read()).find(row=>row.id===local.id);
      check(conflict.payload.material.title===c.title&&conflict.conflict.payload.material.title===revised.material.title,'independent conflict editions');
      check((await written.pending()).length===1&&(await raw(written)).materials.length===2,'conflict excluded from outbox');
      await written.resolve(local.id,false);
      check((await written.read()).find(r=>r.id===local.id).payload.material.title===revised.material.title,'resolve remote');
      const db=await request(indexedDB.open(written.databaseName));
      await request(db.transaction('materials','readwrite').objectStore('materials').delete([options.owner,'ap',compact.materials[0].id]));
      db.close();
      check(await written.read().then(()=>false,()=>true),'missing edition must not silently substitute');
      await Promise.all([store,tab,other,written].map(s=>s.close()));
      check(!(await indexedDB.databases()).some(d=>d.name.startsWith('hitomon-v2:/workspace-materials/:workspace')),'v2 isolation');
      return {twoMocks:[before,bytes(stored)],twoCases:[bytes(originals),bytes(compact)]};
    }""")
    print('PASS v3 materials, rollback, isolation, conflicts and outbox. JSON bytes', result)
    browser.close()
