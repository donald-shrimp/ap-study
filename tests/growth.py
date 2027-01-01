"""Real IndexedDB atomic snapshots and read-only growth/history UI."""
import json,shutil,tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright
from browser_storage import nav,open_plan_editor,open_plan_ai
ROOT=Path(__file__).resolve().parents[1]
ART=Path(tempfile.mkdtemp(prefix='hitomon-growth-'))
READ='''async()=>{const {createLocalStore}=await import('/src/storage/local.js');const s=createLocalStore({qualificationId:'ap',rootPath:'/'});const identity=await s.identity();const {createWorkspaceStore}=await import('/src/storage/workspace.js');const w=createWorkspaceStore({...identity,rootPath:'/',validate:(k,p)=>p});const rows=await w.read();await w.close();await s.close();return rows;}'''
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=shutil.which('chromium'),args=['--no-sandbox']);c=b.new_context(viewport={'width':390,'height':844});page=c.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 page.goto('http://127.0.0.1:4173/ap/');page.get_by_role('button',name='おまかせで1問',exact=True).wait_for()
 # Exercise adapter in an isolated real database before UI fixtures.
 result=page.evaluate('''async()=>{
 const q=await (await fetch('/content/ap/qualification.json')).json();const {blankPlan}=await import('/src/domain/planning.js');const {createPlanRevision,canonical}=await import('/src/domain/plan-history.js');const {createWorkspaceStore}=await import('/src/storage/workspace.js');
 let n=0;const store=createWorkspaceStore({owner:'guest:test',qualificationId:'ap',deviceId:'test',rootPath:'growth-test-'+crypto.randomUUID(),validate:(k,p)=>p,planHistory:{canonical,create:(p,o)=>createPlanRevision(p,q,{...o,id:'plan--'+(++n)})}});
 const p=blankPlan(q);await store.write('planning','planning',p,0);await store.write('planning','planning',p,1);let rows=await store.read();if(rows.filter(r=>r.kind==='planRevision').length!==1)throw Error('duplicate unchanged snapshot');
 const next={...p,context:{rationale:'変更'}};const original=IDBObjectStore.prototype.add;IDBObjectStore.prototype.add=function(value){if(value.kind==='planRevision')throw Error('injected add failure');return original.call(this,value);};try{await store.write('planning','planning',next,2);throw Error('failure not injected');}catch(e){if(e.message!=='injected add failure')throw e;}finally{IDBObjectStore.prototype.add=original;}
 rows=await store.read();if(rows.find(r=>r.id==='planning').payload.context)throw Error('partially saved plan');if(rows.length!==2)throw Error('partially saved history');
 const put=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(value){if(value.kind==='planning')throw Error('injected put failure');return put.call(this,value);};try{await store.write('planning','planning',next,2);throw Error('put failure not injected');}catch(e){if(e.message!=='injected put failure')throw e;}finally{IDBObjectStore.prototype.put=put;}if((await store.read()).length!==2)throw Error('history survived failed current-plan put');await store.write('planning','planning',next,2);rows=await store.read();if(rows.length!==3)throw Error('missing changed snapshot');const snap=rows.find(r=>r.kind==='planRevision'&&r.payload.plan.context);
 try{await store.write('planRevision',snap.id,{...snap.payload,origin:'baseline'});throw Error('mutated immutable snapshot');}catch(e){if(e.message==='mutated immutable snapshot')throw e;}
 const remote={id:'planning',kind:'planning',payload:{...next,context:{rationale:'remote'}},version:2,revision:1,operationId:'remote',deviceId:'other'};await store.merge(remote);await store.resolve('planning',false);rows=await store.read();if(rows.find(r=>r.id==='planning').payload.context.rationale!=='remote')throw Error('resolution failed');if(!rows.some(r=>r.kind==='planRevision'&&r.payload.origin==='resolved'))throw Error('resolution not archived');
 const backup={plan:next,runs:[],planRevisions:rows.filter(r=>r.kind==='planRevision').map(r=>r.payload)};const count=rows.length;await store.restoreBackup(backup);if((await store.read()).length!==count)throw Error('backup duplicate');
 const collision=structuredClone(backup);collision.planRevisions[0].origin='restored';collision.planRevisions.unshift({...snap.payload,id:'plan--fresh'});try{await store.restoreBackup(collision);throw Error('backup collision accepted');}catch(e){if(e.message==='backup collision accepted')throw e;}if((await store.read()).length!==count)throw Error('backup partially committed');await store.close();return 'adapter passed';
 }''');assert result=='adapter passed'
 # Seed valid usual learning and period snapshots through the real adapters.
 page.evaluate('''async()=>{
 const {createLocalStore}=await import('/src/storage/local.js');const s=createLocalStore({qualificationId:'ap',rootPath:'/'}),state=JSON.parse(await s.snapshot())||(await import('/src/domain/study.js')).makeState(),identity=await s.identity();const manifest=await(await fetch('/data/qualifications/ap/manifest.json')).json(),pack=await(await fetch('/data/qualifications/ap/'+manifest.packs[0].url)).json();
 const {createAttempt,selectAnswer,finalizeAttempt}=await import('/src/domain/study.js');const {addDays,dateInZone,blankPlan}=await import('/src/domain/planning.js');const qualification=await(await fetch('/content/ap/qualification.json')).json();const today=dateInZone(new Date(),'Asia/Tokyo');
 for(let week=0;week<6;week++)for(let j=0;j<12;j++){const q=pack[j],date=addDays(today,(week-5)*7),at=new Date(date+'T00:00:00.000+09:00').toISOString(),a=createAttempt(q,{at});selectAnswer(a,j<week+2?q.answer:(q.answer+1)%4);finalizeAttempt(a,j<week+2?'correct':'incorrect',at);state.attempts.push(a);}
 await s.write(state,{replace:true});const {createPlanRevision}=await import('/src/domain/plan-history.js'),{createWorkspaceStore}=await import('/src/storage/workspace.js');const w=createWorkspaceStore({...identity,rootPath:'/',validate:(k,p)=>p});const p={...blankPlan(qualification),phases:[{id:'past',name:'基礎確認',start:addDays(today,-35),end:addDays(today,-14),examPartIds:['objective'],focusTopicIds:['database'],goals:[{examPartId:'objective',unit:'questionAttempts',target:120}]}],context:{rationale:'基礎を広く確認'}};const r1=createPlanRevision(p,qualification,{id:'plan--past',at:addDays(today,-35)+'T00:00:00Z',origin:'registered'});await w.write('planRevision',r1.id,r1);
 const next=structuredClone(p);next.phases[0].goals[0].target=80;next.context.rationale='負担を調整';const r2=createPlanRevision(next,qualification,{id:'plan--current',previousId:r1.id,at:new Date(),origin:'edited'});await w.write('planRevision',r2.id,r2);await w.write('planning','planning',next);await w.close();await s.close();
 }''')
 page.reload();nav(page,'history')
 page.locator('.activity-calendar > summary').click()
 assert page.locator('.activity-calendar td.studied').count()==6
 assert page.locator('.week-volume b').all_text_contents()==['12回']*6
 assert '5問' in page.locator('.recovered').inner_text()
 for width in [320,390,1280]:
  page.set_viewport_size({'width':width,'height':844})
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
  page.screenshot(path=str(ART/f'calendar-{width}.png'))
 page.locator('.record-trend > summary').click();assert page.locator('.growth-point').count()==6
 page.locator('.growth-point').first.click();assert page.locator('.growth-point').first.get_attribute('aria-pressed')=='true';assert '12問に取り組み' in page.locator('.growth-detail').inner_text()
 page.locator('#trend-topic').select_option('database');assert page.locator('#trend-topic').input_value()=='database';page.locator('#trend-topic').select_option('')
 for width in [320,390,1280]:
  page.set_viewport_size({'width':width,'height':844});assert page.evaluate('document.documentElement.scrollWidth<=innerWidth');page.screenshot(path=str(ART/f'records-{width}.png'),full_page=True)
 assert page.locator('#main [data-view=diagnostics]').count()==0
 page.locator('[data-view=planning]').first.click();page.locator('#plan-history > summary').click();assert '120問' in page.locator('.history-periods').inner_text();assert '80回' in page.locator('.history-changes').inner_text() or page.locator('.history-change').count()==2
 page.locator('[data-plan-revision="plan--current"] > summary').click();page.get_by_role('button',name='変更前の計画を見る',exact=True).click();dialog=page.locator('#plan-revision-dialog');assert dialog.is_visible();assert '120問' in dialog.inner_text();assert '基礎を広く確認' in dialog.inner_text();assert '閲覧のみ' in dialog.inner_text();dialog.get_by_role('button',name='閉じる',exact=True).click();assert [r for r in page.evaluate(READ) if r['id']=='planning'][0]['payload']['phases'][0]['goals'][0]['target']==80
 page.screenshot(path=str(ART/'planning.png'),full_page=True)
 # Existing plan gets one baseline on the first real edit, and repeated saves add none.
 open_plan_editor(page);form=page.locator('#exam-form');form.locator('[name=exam-objective]').fill('2026-11-04');form.get_by_role('button',name='受験日・条件を保存',exact=True).click();page.get_by_text('受験日・条件を保存しました。',exact=True).wait_for();before=len([r for r in page.evaluate(READ) if r['kind']=='planRevision']);form=page.locator('#exam-form');form.get_by_role('button',name='受験日・条件を保存',exact=True).click();page.get_by_text('受験日・条件を保存しました。',exact=True).wait_for();assert len([r for r in page.evaluate(READ) if r['kind']=='planRevision'])==before
 page.set_viewport_size({'width':320,'height':844});page.evaluate('document.documentElement.style.fontSize="32px"');page.screenshot(path=str(ART/'planning-320-200.png'),full_page=True);assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),page.evaluate('[...document.querySelectorAll("body *")].filter(e=>e.getBoundingClientRect().right>innerWidth+1).map(e=>({tag:e.tagName,cls:e.className,text:e.textContent.slice(0,40),right:e.getBoundingClientRect().right})).slice(0,20)');c.set_offline(True);page.reload();page.locator('.sidebar [data-view=history]').click();page.locator('.record-trend > summary').click();assert page.locator('.growth-point').count()==6;page.locator('[data-view=planning]').first.click();page.locator('#plan-history > summary').click();assert page.locator('.history-change').count()==before;assert not errors,errors;b.close()
print('PASS historical trend, filters, touch points, 320/390/1280 layouts, assessment separation, frozen period goals, read-only snapshot, atomic failure rollback, immutable restore, conflict resolution, unchanged-save deduplication; screenshots '+str(ART))
