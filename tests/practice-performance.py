"""Measure real practice transitions with a disposable local Chromium profile."""
import json
from pathlib import Path
import shutil
from browser_storage import open_data_management
from statistics import median
from playwright.sync_api import sync_playwright

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=shutil.which('chromium'), args=['--no-sandbox'])
    page = browser.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.add_init_script("""(()=>{
      const observer=new MutationObserver(()=>{
        if(!document.querySelector('.quick-start'))return;
        window.homeReady=performance.now();
        observer.disconnect();
      });
      observer.observe(document,{childList:true,subtree:true});
      window.scans=0;
      window.contextsRead=0;
      for(const method of ['get','getAll']){
        const read=IDBObjectStore.prototype[method];
        IDBObjectStore.prototype[method]=function(...args){
          const request=read.apply(this,args);
          if(this.name==='meta')request.addEventListener('success',()=>{
            const result=method==='get'?[request.result]:request.result;
            window.contextsRead+=result.filter(r=>r?.row?.kind==='context').length;
          });
          return request;
        };
      }
      const getAll=IDBIndex.prototype.getAll;
      IDBIndex.prototype.getAll=function(...args){
        if(this.objectStore.name==='attempts')window.scans++;
        return getAll.apply(this,args);
      };
    })()""")
    page.goto('http://127.0.0.1:4173/ap/')
    page.locator('.quick-start').wait_for()
    page.evaluate("""async()=>{
      const {createLocalStore}=await import('/src/storage/local.js');
      const {makeState,createAttempt,selectAnswer,gradeAttempt,finalizeAttempt}=await import('/src/domain/study.js');
      const dir='/data/qualifications/ap/',manifest=await (await fetch(dir+'manifest.json')).json();
      const bank=(await Promise.all(manifest.packs.map(async p=>(await fetch(dir+p.url)).json()))).flat();
      const store=createLocalStore({qualificationId:'ap',rootPath:'/'});
      const {contextPayload,learningId}=await import('/src/domain/learning-state.js');
      const state=makeState(),learningOperations=[];
      function add(kind,payload){
        learningOperations.push({id:learningId(kind,payload),kind,payload,expectedLocalRevision:0});
      }
      const deferred=new Set(bank.slice(0,20).map(q=>q.id));
      for(const q of bank.slice(0,80))add('deferred',{questionId:q.id,value:deferred.has(q.id)});
      for(let i=0;i<7300;i++){
        const q=bank[i%bank.length],at=new Date(Date.now()-(7300-i)*3600000).toISOString();
        const a=createAttempt(q,{id:'history-'+i,at});
        a.entryMode='all';
        a.practiceScope={topicId:null,topicIds:[],examPartId:q.examPartId,examPartIds:[],
          intent:'normal',paperMode:'all',returnView:'home',returnRunId:null};
        a.deferred=deferred.has(q.id);
        add('context',contextPayload(a));
        selectAnswer(a,i%4?q.answer:(q.answer+1)%q.choices.length);
        finalizeAttempt(a,gradeAttempt(a),at);
        state.attempts.push(a);
      }
      await store.write(state,{replace:true,learningOperations});await store.close();
    }""")
    for entry in ['reload','chooser']:
        samples=[]
        for _ in range(6):
            if entry=='reload':
                page.reload()
            else:
                page.goto('http://127.0.0.1:4173/ap/?part=objective&entry=home')
            page.locator('.quick-start').wait_for()
            samples.append(page.evaluate('[Math.round(window.homeReady),window.scans]'))
            assert page.evaluate('window.contextsRead')==0, entry
        print(entry,median(t for t,_ in samples[1:]),'ms',sum(n for _,n in samples[1:]),'full reads',flush=True)
        assert all(n==1 for _,n in samples), (entry,samples)
    results = page.evaluate("""async()=>{
      const samples=[];
      async function act(selector,ready){
        const start=performance.now();
        window.scans=0;
        const button=document.querySelector(selector);
        if(!button||button.disabled)throw Error('missing '+selector);
        button.click();
        do{
          if(performance.now()-start>10000)throw Error('timeout after '+selector);
          await new Promise(resolve=>setTimeout(resolve,1));
        }
        while(!document.querySelector(ready)||document.querySelector('#main').getAttribute('aria-busy')==='true'
          ||document.querySelector('#save-state').textContent==='保存中…');
        if(document.querySelector('#save-state').textContent!=='この端末に保存済み')throw Error('storage failure');
        return [Math.round(performance.now()-start),window.scans];
      }
      for(let i=0;i<6;i++){
        const entry='.study-entrance[data-paper-mode=all]';
        const start=await act(entry,'[data-action=pause]');
        const pause=await act('[data-action=pause]',entry);
        const resume=await act(entry+'[data-action=entry-resume]','[data-action=submit]');
        const select=await act('input[name=answer]','[data-action=submit]:enabled');
        const submit=await act('[data-action=submit]','#result-heading');
        const exit=await act('.finish-actions .secondary',entry);
        samples.push({start,pause,resume,select,submit,exit});
      }
      return samples;
    }""")
    for name in results[0]:
        rows=[r[name] for r in results[1:]]
        print(name,median(t for t,_ in rows),'ms',sum(n for _,n in rows),'full reads',flush=True)
        assert all(r[name][1]==0 for r in results), (name,results)
    page.reload()
    page.locator('.quick-start').wait_for()
    page.locator('#settings-button').click()
    open_data_management(page)
    with page.expect_download() as event:
        page.locator('#export-state').click()
    backup=json.loads(Path(event.value.path()).read_bytes())
    contexts={d['payload']['attemptId'] for d in backup['learningBackup']['documents'] if d['kind']=='context'}
    assert all('history-'+str(i) in contexts for i in range(7300))
    assert not errors,errors
    browser.close()
