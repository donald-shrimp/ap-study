"""Measure SDK operations on two fresh profiles against the local emulators only."""
from pathlib import Path
from urllib.parse import urlsplit
exec(compile((Path(__file__).parent/'sync.py').read_text().split('with sync_playwright() as p:')[0],str(Path(__file__).parent/'sync.py'),'exec'))
if urlsplit(URL).hostname!='127.0.0.1' or urlsplit(URL).query!='firebase-emulator=1':
    raise RuntimeError('Use the local AP app and Firebase emulators only')

# Re-export the bundled SDK. Count actual result rows, transaction attempts
# (including misses) and JSON payload bytes, not network packets or billing.
METER="""
export * from './firebase.js?original';
import * as sdk from './firebase.js?original';
const bytes=x=>new TextEncoder().encode(JSON.stringify(x)).length;
const reset=()=>({queries:0,rows:0,gets:0,sets:0,updates:0,down:0,up:0,byKind:{}});
let counts=reset();
window.writes=()=>counts.sets;
window.takeTraffic=()=>{const result=counts;counts=reset();return result;};
export async function getDocsFromServer(q){
 const page=await sdk.getDocsFromServer(q);
 counts.queries++;counts.rows+=page.size;
 for(const doc of page.docs)counts.down+=bytes(doc.data().payload);
 return page;
}
export function runTransaction(db,fn){
 return sdk.runTransaction(db,tx=>fn({
  async get(ref){
   const doc=await tx.get(ref);counts.gets++;
   if(doc.exists())counts.down+=bytes(doc.data().payload);
   return doc;
  },
  update(ref,value){
   counts.sets++;counts.updates++;
   const patch=Object.fromEntries(Object.entries(value).filter(([k])=>k.startsWith('payload.')));
   const size=bytes(patch);counts.up+=size;counts.byKind[value.kind||ref.parent.id]=size;
   return tx.update(ref,value);
  },
  set(ref,value){
   counts.sets++;const size=bytes(value.payload);
   counts.byKind[value.kind||ref.parent.id]=size;counts.up+=size;
   return tx.set(ref,value);
  }
 }));
}
"""
def synced(page):
    page.wait_for_function("""()=>['study','planning','learning','cards','personal','written']
        .every(k=>document.querySelector('#sync-state').dataset[k]==='synced')""")
    close_settings(page)

def take(page,step,writes=0):
    if writes:
        page.wait_for_function('n=>window.writes()>=n',arg=writes,timeout=35000)
    synced(page)
    data=page.evaluate('window.takeTraffic()')
    print(step,json.dumps(data),flush=True)
    return data

def tab():
    ctx=browser.new_context(service_workers='block')
    page=ctx.new_page()
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.route('**/assets/vendor/firebase.js',lambda route:route.fulfill(content_type='text/javascript',body=METER))
    page.goto(URL)
    page.locator('.quick-start').wait_for()
    login(page,email)
    return page

with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=shutil.which('chromium'),args=['--no-sandbox'])
    errors=[]
    email=f'traffic-{time.time_ns()}@example.test'
    first=tab()
    initial=take(first,'first')
    first.reload()
    idle=take(first,'idle-reload')
    assert initial['queries']==idle['queries']==6 and idle['rows']==idle['sets']==0
    first.locator('.study-entrance[data-paper-mode=all][data-action=entry-start]').click()
    first.get_by_role('radio').first.check()
    first.locator('[data-action=submit]').click()
    first.locator('#result-heading').wait_for()
    practice=take(first,'practice',2)
    first.locator('.finish-actions .secondary').click()
    first.locator('.sidebar [data-view=topics]').click();first.locator('.problem-tools [data-view=mocks]').click()
    first.locator('[data-mock-set=ap-mock-a] [data-action=start-mock]').click()
    first.get_by_text('模試 A 1 / 80問',exact=True).wait_for()
    mock=take(first,'mock-start',1)
    first.locator('[name=diagnostic-answer]').first.check()
    first.get_by_role('button',name='回答して次へ',exact=True).click()
    first.get_by_text('模試 A 2 / 80問',exact=True).wait_for()
    answer=take(first,'mock-answer',1)

    # Two more genuine AP fixtures, committed through the regular store.
    first.evaluate("""async()=>{
      const {createDiagnostic}=await import('/src/domain/diagnostic.js');
      const {createCaseRun}=await import('/src/domain/case-study.js');
      const {createWorkspaceStore}=await import('/src/storage/workspace.js');
      const {createLocalStore}=await import('/src/storage/local.js');
      const sdk=await import('/assets/vendor/firebase.js');
      const rootPath='/',qualificationId='ap',owner='uid:'+sdk.getAuth().currentUser.uid;
      const main=createLocalStore({owner,qualificationId,rootPath});
      const options={...await main.identity(),rootPath,validate:(_,p)=>p};
      await main.close();
      const dir='/data/qualifications/ap/',read=async path=>(await fetch(path)).json();
      const q=await read(dir+'manifest.json'),questions=await read(dir+q.packs[0].url);
      const diagnostic=createDiagnostic(questions.slice(0,30),q);
      const run=createCaseRun((await read('/content/ap/written-cases.json'))[0]);
      for(const [namespaceName,kind,payload] of [['workspace','diagnostic',diagnostic],['written','case',run]]){
        const store=createWorkspaceStore({...options,namespaceName});
        await store.write(kind,payload.id,payload,0);await store.close();
      }
      document.getElementById('sync-now').click();
    }""")
    extra=take(first,'manual-with-diagnostic-and-case',2)
    second=tab()
    restored=take(second,'other-device')
    assert restored['sets']==0 and restored['rows']==5
    assert practice['gets']==practice['sets']==2 and mock['gets']==mock['sets']==1
    assert extra['sets']==extra['gets']==2 and extra['byKind'].keys()=={'diagnostic','case'}
    assert all(step['queries']==0 for step in [practice,mock,answer])
    assert answer['gets']==answer['updates']==1 and answer['down']==mock['up']
    assert answer['up']<mock['up']/100 and extra['queries']==6
    assert mock['up']+practice['up']+extra['up']<=restored['down']<mock['up']+practice['up']+extra['up']+1024
    assert len(state(second)['state']['attempts'])==1
    second.locator('.sidebar [data-view=topics]').click();second.locator('.problem-tools [data-view=mocks]').click()
    second.locator('[data-mock-set=ap-mock-a]').get_by_role('button',name='続きから',exact=True).click()
    second.get_by_text('模試 A 2 / 80問',exact=True).wait_for()
    assert not errors,errors
    browser.close()
