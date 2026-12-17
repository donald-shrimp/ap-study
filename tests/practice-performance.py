"""Measure real practice transitions with a disposable local Chromium profile."""
import shutil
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
      const state=makeState();
      for(let i=0;i<7300;i++){
        const q=bank[i%bank.length],at=new Date(Date.now()-(7300-i)*3600000).toISOString();
        const a=createAttempt(q,{id:'history-'+i,at});
        selectAnswer(a,i%4?q.answer:(q.answer+1)%q.choices.length);
        finalizeAttempt(a,gradeAttempt(a),at);
        state.attempts.push(a);
      }
      await store.write(state,{replace:true});await store.close();
    }""")
    startups=[]
    for _ in range(6):
        page.reload()
        page.locator('.quick-start').wait_for()
        startups.append(round(page.evaluate('window.homeReady')))
    print('startup',median(startups[1:]),'ms',flush=True)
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
    assert not errors,errors
    browser.close()
