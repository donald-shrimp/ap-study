"""Exercise the real v3 storage adapter, navigation and failed storage in fresh contexts."""
import time,shutil,tempfile,os
from pathlib import Path
from playwright.sync_api import sync_playwright
from browser_storage import state as stored_state,nav
URL=os.environ.get('AP_STUDY_URL','http://127.0.0.1:4173/ap/')
ARTIFACTS=Path(tempfile.mkdtemp(prefix='ap-study-scale-'))
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=shutil.which('chromium'),headless=True,args=['--no-sandbox'])
 page=b.new_page(viewport={'width':1440,'height':1000})
 errs=[]
 page.on('pageerror',lambda e:errs.append(str(e)))
 page.goto(URL)
 page.locator('.quick-start').wait_for()
 stored_state(page)
 stats=page.evaluate("""async()=>{
  const {createLocalStore}=await import('/src/storage/local.js');
  const {makeState,createAttempt,selectAnswer,gradeAttempt,finalizeAttempt}=await import('/src/domain/study.js');
  const store=createLocalStore({qualificationId:'ap',rootPath:'/'});
  const dir='/data/qualifications/ap/',manifest=await (await fetch(dir+'manifest.json')).json();
  const bank=(await Promise.all(manifest.packs.map(async p=>(await fetch(dir+p.url)).json()))).flat();
  const state=makeState();
  for(let i=0;i<1200;i++){
    const q=bank[i%bank.length],at=new Date(Date.now()-(5*1440+1200-i)*60000).toISOString();
    const a=createAttempt(q,{at,id:'scale-'+i});
    selectAnswer(a,i%4?q.answer:(q.answer+1)%q.choices.length);
    finalizeAttempt(a,gradeAttempt(a),at);
    state.attempts.push(a);
  }
  await store.write(state,{replace:true});
  const db=await new Promise(ok=>{const r=indexedDB.open(store.databaseName);r.onsuccess=()=>ok(r.result)});
  const names=['materials','attempts','outbox'],tx=db.transaction(names);
  const counts=await Promise.all(names.map(name=>new Promise(ok=>{
    const r=tx.objectStore(name).count();r.onsuccess=()=>ok(r.result);
  })));
  const pending=await store.pending();
  if(pending.length!==1200||pending.some(i=>i.id!==i.payload.id||i.payload.version!==2))throw Error('bad upload batch');
  db.close();await store.close();
  return counts;
 }""")
 assert stats==[800,1200,1200],stats
 start=time.perf_counter()
 page.reload()
 page.locator('.quick-start').wait_for(timeout=5000)
 assert len(stored_state(page)['attempts'])==1200
 print('1200 attempts / 800 materials / 1200 outgoing operations, home:',round(time.perf_counter()-start,3),'seconds')
 for view in ['materials','topics','review','history','home']:
  start=time.perf_counter();nav(page,view);page.locator('#main').wait_for();print(view,round(time.perf_counter()-start,3),'seconds',flush=True)
 assert not errs,errs
 page.screenshot(path=str(ARTIFACTS/'home-desktop.png'),full_page=True)
 # Corrupt existing data and unavailable IndexedDB do not block learning.
 for kind,script in [('unavailable','IDBFactory.prototype.open=function(){throw new DOMException("blocked","SecurityError")};'),('corrupt','')]:
  ctx=b.new_context()
  if script:ctx.add_init_script(script)
  t=ctx.new_page();t.goto(URL);t.locator('.quick-start').wait_for()
  if kind=='corrupt':
   t.locator('.quick-start [data-action=entry-start][data-paper-mode=all]').click()
   stored_state(t)
   await_clear="""async()=>{
    const {createLocalStore}=await import('/src/storage/local.js');
    const store=createLocalStore({qualificationId:'ap',rootPath:'/'});
    const db=await new Promise(ok=>{const r=indexedDB.open(store.databaseName);r.onsuccess=()=>ok(r.result)});
    const tx=db.transaction('materials','readwrite');
    tx.objectStore('materials').clear();
    await new Promise(ok=>tx.oncomplete=ok);
    db.close();
   }"""
   t.evaluate(await_clear)
   t.reload();t.locator('.quick-start').wait_for()
  t.locator('.quick-start [data-action=entry-start][data-paper-mode=all]').click()
  t.get_by_role('radio').nth(3).check()
  t.get_by_role('button',name='回答する',exact=True).click()
  t.locator('#notice').wait_for()
  assert t.locator('#result-heading').count()==1
  ctx.close()
  print('PASS',kind,'storage: learning continues',flush=True)
 b.close()
