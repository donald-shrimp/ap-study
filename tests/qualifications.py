from browser_storage import nav as action_nav, open_plan_editor
"""Real shared UI with two synthetic qualifications; fixtures are never published."""
import hashlib
import importlib.util
import json
from pathlib import Path
import shutil
import tempfile
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from playwright.sync_api import sync_playwright
from browser_storage import wait_for_async, open_answer_history, state as saved_state, edit_material

ROOT = Path(__file__).resolve().parents[1]

def check_catalog(page,completed,total):
    # Count results only on questions still present in this qualification.
    action_nav(page,'materials')
    rows=page.locator('#catalog-results .catalog-row')
    assert rows.count()==total and rows.locator('.badge:is(.good,.wrong,.help)').count()==completed
    action_nav(page,'history')

def refresh_fixture_manifest(page,root):
    # Mutable manifests return cached data while the SW refreshes in the background.
    expected=json.loads((root/'data/qualifications/fixture-a/manifest.json').read_text())['index']['sha256']
    page.evaluate('async()=>await fetch(new URL("data/qualifications/fixture-a/manifest.json",document.baseURI))')
    wait_for_async(page,'async()=>{const root=new URL(".",document.baseURI),c=await caches.open(`hitomon-${root.pathname}content`),r=await c.match(new URL("data/qualifications/fixture-a/manifest.json",root));return r&&(await r.json()).index.sha256==='+json.dumps(expected)+';}')
ARTIFACTS = Path(tempfile.mkdtemp(prefix='hitomon-qualification-navigation-'))
spec = importlib.util.spec_from_file_location('builder', ROOT/'tools/build-content.py')
builder = importlib.util.module_from_spec(spec); spec.loader.exec_module(builder)
spec = importlib.util.spec_from_file_location('fixtures', ROOT/'tests/content.py')
fixtures = importlib.util.module_from_spec(spec); spec.loader.exec_module(fixtures)

class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args): pass
    def do_GET(self):
        if "If-Modified-Since" in self.headers: del self.headers["If-Modified-Since"]
        super().do_GET()

with tempfile.TemporaryDirectory(prefix='hitomon-qualifications-') as directory:
    root = Path(directory)/'ap-study'; root.mkdir()
    for name in ['src','assets/icons','assets/vendor','templates','schemas']:
        shutil.copytree(ROOT/name,root/name)
    for name in ['app.js','styles.css','pwa.js','sw.js','manifest.webmanifest']:
        shutil.copy(ROOT/name,root/name)
    code_before = {str(p.relative_to(root)):hashlib.sha256(p.read_bytes()).hexdigest() for p in root.rglob('*.js')}
    (root/'content').mkdir()
    (root/'content/qualifications.json').write_text(json.dumps({'qualifications':['fixture-a','fixture-b']}))
    for id,count in [('fixture-a',2),('fixture-b',5)]:
        path=root/'content'/id;path.mkdir()
        config={'id':id,'name':id,'shortName':id,'questionSource':f'content/{id}/questions.json','questionReviewSource':f'content/{id}/question-reviews.json','topics':[{'id':'basic','name':'基礎'}],'sourceLabel':'検証用','sourceDoc':'docs/SOURCES.md','sourceDescription':'公開しない検証用の独自問題'}
        question=fixtures.fixture(count)
        if count==5:
            question['hints']=[{'title':f'操作{i+1}','text':'2から1ずつ増やして数える。','revealsAnswer':False} for i in range(3)]+[{'title':'答え','text':'2＋3＝5です。','revealsAnswer':True}]
        (path/'qualification.json').write_text(json.dumps(config));(path/'questions.json').write_text(json.dumps([question]));fixtures.write_question_reviews(root,id)
    builder.build(root)
    server=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=directory));threading.Thread(target=server.serve_forever,daemon=True).start()
    url=f'http://127.0.0.1:{server.server_port}/ap-study/'
    try:
        with sync_playwright() as p:
            browser=p.chromium.launch(executable_path=shutil.which('chromium'),headless=True,args=['--no-sandbox'])
            context=browser.new_context(viewport={'width':390,'height':844});page=context.new_page();errors=[];requests=[]
            page.on('pageerror',lambda e:errors.append(str(e)));page.on('request',lambda r:requests.append(r.url))
            page.goto(url);page.get_by_role('heading',name='資格・科目を選ぶ').wait_for()
            assert page.locator('#main a').count()==2
            # With the sidebar hidden, desktop auto-placement must not use its narrow grid column.
            for width in [320,390,800,801,1024,1440,1920,2560]:
                page.set_viewport_size({'width':width,'height':1080})
                rect=page.locator('.qualification-chooser').bounding_box()
                assert rect['width']>=min(width-70,600),(width,rect)
                assert abs(rect['x']+rect['width']/2-width/2)<2,(width,rect)
                assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),width
                assert page.locator('.qualification-option').count()==2
            page.screenshot(path=str(ARTIFACTS/'chooser-desktop.png'))
            page.set_viewport_size({'width':390,'height':844})

            page.locator('.brand').click();assert page.get_by_role('heading',name='資格・科目を選ぶ').is_visible()
            page.locator('.qualification-option').filter(has_text='fixture-a').click();page.locator('.quick-start').wait_for()
            assert page.locator('.study-entrance').count()==1
            assert page.locator('.home-assessments,[data-action=cards-open]').count()==0
            page.locator('#qualification-switch').wait_for();assert page.locator('.brand-mark').count()==0;assert page.get_by_role('button',name='設定',exact=True).count()==1
            assert not any('/packs/' in r for r in requests)
            page.locator('.sidebar [data-view=topics]').click()
            page.locator('[data-action=field-practice]').click();page.get_by_role('radio').last.wait_for()
            assert page.get_by_role('radio').count()==2
            assert any('/fixture-a/packs/' in r for r in requests) and not any('/fixture-b/packs/' in r for r in requests)
            page.get_by_role('button',name='ヒントを1つ見る',exact=True).click();page.get_by_role('radio').last.check();page.get_by_role('button',name='回答する',exact=True).click()
            assert page.locator('#result-heading').inner_text()=='ヒントで正解'
            # Field notes become available after a first completed question.
            action_nav(page,'history')
            page.locator('.field-note-editor summary').click()
            page.locator('[data-reading-topic]').fill('第1章')
            saved_state(page)
            open_answer_history(page)
            page.locator('[data-action=resume]').click()
            page.locator('#result-heading').wait_for()
            page.locator('#qualification-switch').click();page.get_by_role('heading',name='資格・科目を選ぶ').wait_for()
            assert page.locator('.qualification-option[aria-current=true]').inner_text().startswith('fixture-a')
            page.locator('.qualification-option').filter(has_text='fixture-b').click();page.locator('.quick-start').wait_for();check_catalog(page,0,1)
            assert page.locator('[data-mode=diagnostic],[data-view=diagnostics]').count()==0
            page.locator('.sidebar [data-view=home]').click();page.locator('.quick-start [data-action=entry-start][data-paper-mode=all]').click();page.get_by_role('radio').last.wait_for();assert page.get_by_role('radio').count()==5
            for i in range(4):page.locator('[data-action=hint]').click();assert page.locator('.hint-box').count()==i+1
            page.get_by_role('radio').last.check();page.get_by_role('button',name='回答する',exact=True).click()
            assert page.locator('#result-heading').inner_text()=='解答を確認' and page.locator('.reason-list li').count()==5
            action_nav(page,'home')
            saved_state(page)
            # Installed/root entry reopens the previous qualification without a chooser.
            page.goto(url);page.locator('.quick-start').wait_for()
            assert page.locator('html').get_attribute('data-qualification')=='fixture-b'
            assert page.get_by_role('heading',name='資格・科目を選ぶ').count()==0
            page.goto(url+'fixture-a/');page.locator('#result-heading').wait_for();assert page.locator('#result-heading').inner_text()=='ヒントで正解'
            # Add a second one-question pack without touching application code.
            path=root/'content/fixture-a/questions.json';old=fixtures.fixture(2);new=fixtures.fixture(2,'constructor','extra')
            new['enrichment']='topic-guide'
            new['choiceReasons']=[]
            path.write_text(json.dumps([old,new]));fixtures.write_question_reviews(root,'fixture-a');builder.build(root);refresh_fixture_manifest(page,root)
            page.reload();page.locator('#result-heading').wait_for();check_catalog(page,1,2)
            action_nav(page,'materials');page.locator('[name=enriched]').check();assert page.locator('#catalog-results .row').count()==1;page.locator('[name=enriched]').uncheck();action_nav(page,'history');saved_state(page)
            # Change and then retire the question. The original answer stays graded
            # against its snapshot and remains readable after removal from the catalog.
            old['stem']='2＋2は幾つですか。';old['version']=2;old['correctChoiceId']='c0';old['summary']='2＋2＝4'
            cfg_path=root/'content/fixture-a/qualification.json';cfg=json.loads(cfg_path.read_text());cfg['topics'][0]['name']='改名した基礎';cfg_path.write_text(json.dumps(cfg))
            path.write_text(json.dumps([old,new]));fixtures.write_question_reviews(root,'fixture-a');builder.build(root);refresh_fixture_manifest(page,root);page.reload();action_nav(page,'history');open_answer_history(page);page.locator('[data-action=resume]').click()
            assert '2＋3' in page.locator('.question-stem').inner_text() and '正解：2' in ''.join(page.locator('.answer-selection').inner_text().split())
            action_nav(page,'history');assert page.locator('[data-reading-topic]').input_value()=='第1章'
            action_nav(page,'materials');edit_material(page,'same-question');page.locator('#editor-dialog').wait_for();page.locator('[name=summary]').fill('個人の解説');page.get_by_role('button',name='編集を保存する',exact=True).click()
            page.locator('.sidebar [data-view=home]').click();path.write_text(json.dumps([new]));fixtures.write_question_reviews(root,'fixture-a');builder.build(root);refresh_fixture_manifest(page,root)
            page.reload();page.locator('.quick-start').wait_for();check_catalog(page,0,1)
            page.locator('.sidebar [data-view=history]').click();assert page.locator('[data-action=start]').count()==0
            open_answer_history(page);page.locator('[data-action=resume]').click();assert page.locator('#result-heading').inner_text()=='ヒントで正解'
            page.locator('[data-action=next]').click();page.get_by_role('button',name='回答する',exact=True).wait_for();page.get_by_role('radio').last.wait_for();page.get_by_role('radio').last.check();page.get_by_role('button',name='回答する',exact=True).click();assert page.locator('#result-heading').inner_text()=='自力で正解'
            assert code_before=={str(f.relative_to(root)):hashlib.sha256(f.read_bytes()).hexdigest() for f in root.rglob('*.js')}
            page.evaluate('document.documentElement.style.zoom="200%"');assert page.locator('.finish-actions button').first.bounding_box()['height']>=44
            assert page.evaluate('document.documentElement.scrollWidth<=window.innerWidth')
            page.evaluate('document.documentElement.style.zoom=""')
            page.evaluate('navigator.serviceWorker.ready.then(()=>true)');page.wait_for_function('!!navigator.serviceWorker.controller')
            context.set_offline(True);page.reload();page.locator('#result-heading').wait_for();assert page.locator('html').get_attribute('data-qualification')=='fixture-a'
            page.locator('#qualification-switch').click();page.get_by_role('heading',name='資格・科目を選ぶ').wait_for()
            page.locator('.qualification-option').filter(has_text='fixture-b').click();page.locator('.quick-start').wait_for()
            assert page.locator('html').get_attribute('data-qualification')=='fixture-b'
            page.goto(url);page.locator('.quick-start').wait_for()
            assert page.locator('html').get_attribute('data-qualification')=='fixture-b'
            context.set_offline(False)
            # Removed/unknown preferences fall back to the explicit chooser.
            page.evaluate('localStorage.setItem("hitomon-/ap-study/last-qualification","retired")')
            page.goto(url);page.get_by_role('heading',name='資格・科目を選ぶ').wait_for()
            page.goto(url+'fixture-a/');page.locator('#result-heading').wait_for()
            # A draft plan cannot disappear when switching qualifications.
            action_nav(page,'history');page.locator('[data-view=planning]').click();open_plan_editor(page)
            page.locator('#exam-form input[type=date]').first.fill('2027-01-01')
            page.locator('#qualification-switch').click()
            assert '入力中の計画' in page.locator('#notice').inner_text()
            assert page.locator('#exam-form input[type=date]').first.input_value()=='2027-01-01'
            page.locator('#exam-form button[type=submit]').click();page.locator('#qualification-switch').click()
            page.get_by_role('heading',name='資格・科目を選ぶ').wait_for()
            assert not errors,errors
            # First direct qualification visit, with no earlier reload/cache.
            fresh=browser.new_context();direct=fresh.new_page();direct.goto(url+'fixture-b/');direct.locator('.quick-start').wait_for()
            direct.locator('.quick-start [data-action=entry-start][data-paper-mode=all]').click();direct.get_by_role('radio').last.wait_for()
            direct.get_by_role('radio').last.check();attempt_id=saved_state(direct)['currentId']
            # Refuse to leave on a failed final save; retain the selected answer.
            direct.evaluate('''() => {window.originalPut=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(...args){if(this.name==='meta')throw new DOMException('test storage full','QuotaExceededError');return window.originalPut.apply(this,args);};}''')
            direct.locator('#qualification-switch').click()
            direct.wait_for_function('document.querySelector("#save-state").textContent.includes("保存でき")')
            assert direct.url.split('?')[0]==url+'fixture-b/' and 'part=objective' in direct.url and direct.get_by_role('radio').last.is_checked()
            direct.evaluate('() => {IDBObjectStore.prototype.put=window.originalPut;}')
            direct.locator('#qualification-switch').click();direct.get_by_role('heading',name='資格・科目を選ぶ').wait_for()
            direct.set_viewport_size({'width':320,'height':844});direct.screenshot(path=str(ARTIFACTS/'chooser-320.png'))
            assert direct.evaluate('document.documentElement.scrollWidth<=window.innerWidth')
            direct.locator('.qualification-option').filter(has_text='fixture-b').click();direct.locator('.quick-start').wait_for();direct.locator('.study-entrance[data-paper-mode=all]').click();direct.get_by_role('radio').last.wait_for()
            assert direct.get_by_role('radio').last.is_checked() and saved_state(direct)['currentId']==attempt_id
            direct.screenshot(path=str(ARTIFACTS/'study-320.png'))
            assert direct.evaluate('document.documentElement.scrollWidth<=window.innerWidth')
            direct.evaluate('navigator.serviceWorker.ready.then(()=>true)');direct.wait_for_function('!!navigator.serviceWorker.controller')
            wait_for_async(direct,'async()=>!!(await caches.match(new URL("index.html",location.href)))')
            fresh.set_offline(True);direct.reload();direct.get_by_role('radio').last.wait_for();assert direct.get_by_role('radio').count()==5
            fresh.close()
            browser.close()
        print('PASS qualification switching / last qualification / unavailable features hidden / unsaved plan and failed-save protection / lazy packs / duplicate IDs / 2 and 5 choices / variable hints / immutable retired history and notes / 320px and 200% mobile / qualified offline switching')
        print('Artifacts:',ARTIFACTS)
    finally:server.shutdown()
