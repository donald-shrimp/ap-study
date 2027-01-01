import os, shutil
from playwright.sync_api import sync_playwright
from browser_storage import nav, assessment_action, workspace_rows

url=os.getenv('HITOMON_TEST_URL','http://127.0.0.1:4173/ap/?part=objective&entry=home')
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=shutil.which('chromium'),args=['--no-sandbox'])
    page=browser.new_page(viewport={'width':390,'height':844})
    page.set_default_timeout(12000)
    page.on('dialog',lambda d:d.accept())
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(url)
    for kind,view in [('diagnostic','diagnostics'),('mock','mocks')]:
        nav(page,'topics')
        page.locator(f'#main [data-view={view}]').click()
        page.locator(f'[data-action=start-{kind}]').first.click()
        page.locator('[name=diagnostic-answer]').first.check()
        page.locator('[data-action=submit-diagnostic]').click()
        page.get_by_text('2 / ',exact=False).first.wait_for()
        assessment_action(page,'pause-diagnostic')
        page.locator('[data-action=resume-diagnostic]').first.wait_for()
        nav(page,'history')
        row=page.locator(f'.assessment-history[data-kind={kind}] [data-action=view-result]')
        assert not row.count()
        nav(page,'topics')
        page.locator(f'#main [data-view={view}]').click()
        page.locator('[data-action=resume-diagnostic]').first.click()
        assessment_action(page,'end-diagnostic')
        page.locator('.mock-score').first.wait_for()
        nav(page,'history')
        assert '部分結果' in row.inner_text()
        assert not page.locator('#main [data-view=mocks],#main [data-view=diagnostics]').count()
        before=workspace_rows(page)
        row.click()
        page.get_by_role('button',name='記録に戻る',exact=True).click()
        assert row.evaluate('el=>el===document.activeElement')
        assert before==workspace_rows(page)
    assert not errors,errors
    browser.close()
print('PASS diagnostic and mock history, partial results, disclosure and return')
