"""Public exam sessions, using only temporary Chromium profiles."""
from pathlib import Path
import os, shutil
from playwright.sync_api import sync_playwright
from browser_storage import nav, state

root=os.getenv('HITOMON_ROOT_URL','http://127.0.0.1:4173/')
art=Path(os.environ['AP_STUDY_ARTIFACTS']) if 'AP_STUDY_ARTIFACTS' in os.environ else None

def capture(page,name):
    for width in [320,390,1440]:
        page.set_viewport_size({'width':width,'height':844})
        for scale in ['200%','']:
            page.evaluate('scale=>document.documentElement.style.fontSize=scale',scale)
            assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1"),(name,width,scale)
        if art and width==390:
            art.mkdir(exist_ok=True,parents=True)
            page.screenshot(path=str(art/('exam-'+name+'.png')))
    page.set_viewport_size({'width':390,'height':844})

def current(page):
    s=state(page)
    return next(r for r in s['attempts'] if r['id']==s['currentId'])

def finish(page):
    page.get_by_role('radio').first.check()
    page.locator('[data-action=submit]').click()
    page.locator('#result-heading').wait_for()

def check(browser,q,part,count):
    page=browser.new_page(viewport={'width':390,'height':844})
    page.set_default_timeout(7000)
    errors=[]
    page.on('pageerror',lambda error:errors.append(str(error)))
    page.goto(f'{root}{q}/?part={part}&entry=home')
    page.locator('.hero-start').wait_for()
    page.locator('#settings-button').click()
    page.locator('#appearance-background').select_option('dark')
    page.get_by_role('button',name='設定を閉じる').click()
    nav(page,'topics')
    capture(page,q+'-'+part+'-topics')
    if not count:
        assert '試験回' not in page.locator('#main').inner_text()
        page.locator('.find-questions').click()
        assert page.locator('[name=pack] option').count()==8
        page.locator('[name=pack]').select_option('supplied-2')
        assert '試験回' not in page.locator('#main').inner_text()
        capture(page,q+'-search')
    else:
        page.locator('.problem-tools [data-action=written-packs]').click()
        cards=page.locator('.case-pack-card')
        assert cards.count()==count
        labels=cards.all_inner_texts()
        assert ('2025年秋期' if q=='ap' else '2026年5月公表') in labels[0],labels
        if q=='fp2':
            assert '2025年5月公表' in labels[1]
            assert ('58問' if part=='objective' else '37問') in labels[-1]
        if q=='fp2':
            page.locator('#settings-button').click()
            for exclude in [False,True]:
                page.locator('#exclude-outdated').set_checked(exclude)
                page.get_by_role('button',name='設定を閉じる').click()
                expected=(58 if exclude else 60) if part=='objective' else (37 if exclude else 40)
                assert f'{expected}問' in cards.last.inner_text(),cards.last.inner_text()
                if not exclude:page.locator('#settings-button').click()
        capture(page,q+'-'+part+'-list')
        cards.first.click()
        rows=page.locator('.exam-items .field-start')
        rows.first.wait_for()
        capture(page,q+'-'+part+'-detail')
        ids=rows.evaluate_all('rows=>rows.map(r=>r.dataset.id)')
        if q=='ap' and part=='objective':
            page.evaluate('async()=>await navigator.serviceWorker.ready')
            page.wait_for_function('!!navigator.serviceWorker.controller')
            page.locator('[data-action=offline-open][data-exam]').click()
            page.locator('[data-offline-row]').first.wait_for()
            assert page.locator('[data-offline-row]').count()==1
            assert page.locator('[data-offline-row]').get_attribute('data-offline-row')=='pack-r07a-objective'
            page.locator('[data-offline-save]').click()
            page.locator('#offline-message').filter(has_text='保存できました').wait_for(timeout=60000)
            # The saved message precedes the inventory rescan and its redraw.
            page.locator('[data-offline-cancel]').wait_for(state='hidden')
            page.locator('[data-offline-close]').click()
            online_search=page.locator('[name=exam-query]').element_handle()
            page.context.set_offline(True)
            # navigator.onLine changes before the offline event and availability check.
            page.locator('#offline-status').wait_for()
            page.wait_for_function('input => !input.isConnected',arg=online_search)
            assert not page.evaluate('navigator.onLine')
        query=page.locator('[name=exam-query]')
        query.fill('存在しない条件')
        assert rows.count()==0 and page.locator('[data-action=written-sequence]').is_disabled()
        query.fill('')
        page.locator('[name=exam-unseen]').check()
        assert rows.count()==len(ids)
        if part=='objective':
            rows.nth(2).click()
            page.locator('.question-panel').wait_for()
            assert current(page)['questionId']==ids[2]
            finish(page)
            page.locator('[data-action=next]').click()
            page.locator('[data-action=submit]').wait_for()
            assert current(page)['questionId']==ids[3]
            page.get_by_role('radio').first.check()
            if q=='ap':page.locator('[data-action=hint]').click()
            page.locator('[data-action=pause]').click()
            page.locator('.hero-start').wait_for()
            page.reload()
            nav(page,'topics')
            page.locator('.problem-tools [data-action=written-packs]').click()
            assert '完了 1 /' in cards.first.inner_text(),cards.first.inner_text()
            cards.first.click()
            capture(page,q+'-paused')
            page.locator('[data-action=exam-resume]').click()
            page.locator('.question-panel').wait_for()
            restored=current(page)
            page.context.set_offline(False)
            assert restored['selected']==0 and restored['questionId']==ids[3]
            assert restored['practiceScope']['examScope']['itemIds']==ids[3:]
            if q=='ap':assert restored['hintCount']==1
            finish(page)
            page.locator('[data-action=written-pack]').click()
            rows.last.click()
            finish(page)
            assert not page.locator('[data-action=next]').count()
            page.locator('[data-action=written-pack]').click()
            assert rows.last.evaluate('el=>el===document.activeElement')
            page.locator('[data-action=written-packs]').click()
            assert cards.first.evaluate('el=>el===document.activeElement')
            cards.first.click()
            query.fill('問1')
            narrowed=rows.evaluate_all('rows=>rows.map(r=>r.dataset.id)')
            page.locator('[data-action=written-recommend]').click()
            page.locator('.question-panel').wait_for()
            assert current(page)['questionId'] in narrowed
            nav(page,'materials')
            assert page.locator('#catalog-form [name=query]').input_value()==''
        else:
            rows.nth(2).click()
            page.locator('.written-layout').wait_for()
            nav(page,'topics')
            page.locator('.problem-tools [data-action=written-packs]').click()
            cards.first.click()
            page.locator('[data-action=exam-resume]').click()
            page.locator('.written-layout').wait_for()
            assert '番号順' in page.locator('.case-study-scope').inner_text()
            nav(page,'topics')
            page.locator('[data-action=written-unseen]').click()
            assert page.locator('[name=case-unseen]').is_checked()
            assert not page.locator(f'.case-results button[data-id="{ids[2]}"]').count()
            page.locator('.case-results button').first.click()
            page.locator('.written-layout').wait_for()
    assert not errors,errors
    print('PASS',q,part,flush=True)
    page.close()

with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=shutil.which('chromium'),args=['--no-sandbox'])
    for args in [('ap','objective',10),('ap','written',8),('fp2','objective',4),('fp2','jafp-practical',4),('ab730','objective',0)]:
        check(browser,*args)
    browser.close()
