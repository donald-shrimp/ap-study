"""Exercise every public subject and an unknown, temporary qualification."""
import json, os, shutil, tempfile, threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright
from browser_storage import nav
from fp2_fixtures import prepare, builder, write

ROOT=Path(__file__).resolve().parents[1]
def read(path):
    return json.loads(path.read_text(encoding='utf8'))

def synthetic(root):
    cfg,question,cases=prepare(root)
    base=root/'content/fp2'
    cfg.update(id='sample',name='合成試験',shortName='合成')
    cfg['examParts'][1]['countLabel']='組'
    sample=root/'content/sample'
    sample.mkdir()
    write(sample/'qualification.json',cfg)
    write(root/'content/qualifications.json',{'qualifications':['sample']})
    reviews=read(base/'question-reviews.json')
    reviews[0]['normalizedSha256']=builder.diagnostic_digest(builder.normalize(question,cfg))
    write(base/'question-reviews.json',reviews)
    reviews=read(base/'practical-reviews.json')
    for case,review in zip(cases,reviews):
        case['qualificationId']='sample'
        review['canonicalCaseSHA256']=builder.diagnostic_digest(case)
    write(base/'practical-cases.json',cases)
    write(base/'practical-reviews.json',reviews)
    catalog=read(base/'case-catalog.json')
    catalog['qualificationId']='sample'
    # A case can have field metadata without any delivery pack or exam.
    catalog['entries'][1].pop('packId')
    catalog['entries'][1].pop('packLabel')
    write(sample/'exam-sessions.json',[
        {'examPartId':'objective','id':'only','label':'第1回','kind':'held','order':1,
         'items':[{'id':question['id'],'number':9}]},
        {'examPartId':'jafp-practical','id':'only','label':'第1回','kind':'held','order':1,
         'items':[{'id':cases[0]['id'],'number':2}]}
    ])
    write(base/'case-catalog.json',catalog)
    builder.build(root)

def check(browser,url,qualification,part):
    page=browser.new_page(viewport={'width':390,'height':844},color_scheme='dark')
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.set_default_timeout(8000)
    page.goto(f"{url}{qualification}/?part={part['examPartId']}&entry=home")
    page.locator('.hero-start').wait_for()
    page.locator('#settings-button').click()
    page.locator('#appearance-background').select_option('dark')
    page.get_by_role('button',name='設定を閉じる').click()
    assert page.locator('html').get_attribute('data-reading-theme')=='dark'
    assert page.locator('.nav-item').all_text_contents()==['学習','問題','記録']
    expected={('ap','objective'):['diagnostics','mocks'],('ab730','objective'):['diagnostics']}.get((qualification,part['examPartId']),[])
    cards=page.locator('.home-assessments .assessment-card')
    assert cards.evaluate_all('els=>els.map(el=>el.dataset.view)')==expected,(qualification,part)
    assert page.locator('.home-assessments').count()==int(bool(expected))
    if len(expected)==1:
        assert cards.bounding_box()['width']==page.locator('.home-assessments').bounding_box()['width']
    for view in ['home','topics','history']:
        nav(page,view)
        page.locator(f'.nav-item[data-view={view}][aria-current=page]').wait_for()
        for width in [320,390,1440]:
            page.set_viewport_size({'width':width,'height':864})
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),(qualification,part,view,width)
        if view=='topics':
            assert page.locator('.problem-tools [data-view=diagnostics],.problem-tools [data-view=mocks]').evaluate_all('els=>els.map(el=>el.dataset.view)')==expected
            packs=page.locator('[data-action=written-packs]')
            assert packs.count()==int(qualification in ('ap','fp2') or qualification=='sample' and part['examPartId']!='kinzai-personal')
            if packs.count():
                packs.click()
                assert page.locator('.case-pack-card').count()==({'objective':10,'written':8}[part['examPartId']] if qualification=='ap' else 4 if qualification=='fp2' else 1)
                page.locator('.case-pack-card').first.click()
                page.locator('.exam-items').wait_for()
                nav(page,'topics')
            if part['unit']=='cases':
                assert not page.locator('[data-view=diagnostics],[data-view=mocks]').count()
                page.locator('.find-questions').click()
                page.locator('[name=case-query]').fill('no such case 12345')
                assert page.locator('.case-empty').is_visible()
                page.locator('[name=case-query]').fill('')
                page.locator('[name=case-unseen]').check()
                assert page.locator('.written-case-option:visible').count()>0
            else:
                assert not page.locator('[name=problem-pack]').count()
                page.locator('[data-action=unseen]').click()
                assert page.locator('input[name=unseen]').is_checked()
                assert page.locator('.catalog-row').count()
        if view=='history':
            assert not page.locator('#main [data-view=diagnostics], #main [data-view=mocks], .assessment-history').count()
            assert page.get_by_text('まだ学習記録はありません。').is_visible()
    if qualification=='sample':
        nav(page,'home')
        page.locator('.study-entrance').first.click()
        if part['unit']=='cases':
            page.locator('.written-layout').wait_for()
            nav(page,'history')
            page.locator('.written-record').wait_for()
            assert not page.locator('.coverage').count()
        else:
            page.get_by_role('radio').first.check()
            page.locator('[data-action=submit]').click()
            page.locator('#result-heading').wait_for()
            nav(page,'history')
            assert '1 / 1問' in page.locator('.coverage').inner_text()
    assert not errors,errors
    page.close()
    print('PASS',qualification,part['examPartId'])

class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*args):pass

with tempfile.TemporaryDirectory(prefix='hitomon-tabs-') as directory, sync_playwright() as p:
    root=Path(directory)
    synthetic(root)
    browser=p.chromium.launch(executable_path=shutil.which('chromium'),args=['--no-sandbox'])
    server=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=directory))
    threading.Thread(target=server.serve_forever,daemon=True).start()
    try:
        for base,url in [(root,f'http://127.0.0.1:{server.server_port}/'),(ROOT,os.getenv('HITOMON_ROOT_URL','http://127.0.0.1:4173/'))]:
            for item in read(base/'data/qualifications/catalog.json')['qualifications']:
                for part in item['studyTargets']:
                    check(browser,url,item['id'],part)
    finally:
        browser.close()
        server.shutdown()
        server.server_close()
