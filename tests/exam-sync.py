"""Two separate Chromium profiles with the local demo-hitomon emulator."""
from pathlib import Path
from browser_storage import select_target
ROOT=Path(__file__).resolve().parents[1]
helpers=(ROOT/'tests/learning-sync.py').read_text(encoding='utf8')
exec(compile(helpers.split('\nwith sync_playwright() as p:')[0],str(ROOT/'tests/learning-sync.py'),'exec'))

def detail(page,exam):
    nav(page,'topics')
    page.locator('.problem-tools [data-action=written-packs]').click()
    page.locator(f'.case-pack-card[data-pack="{exam}"]').click()
    page.locator('.exam-items').wait_for()

with sync_playwright() as p:
    b=p.chromium.launch(executable_path=shutil.which('chromium'),args=['--no-sandbox'])
    a,d=[b.new_page(viewport={'width':390,'height':844}) for _ in range(2)]
    email=f'exam-{time.time_ns()}@example.test'
    errors=[]
    for pg in [a,d]:
        pg.on('pageerror',lambda e:errors.append(str(e)))
        pg.set_default_timeout(12000)
        pg.goto(URL)
        pg.locator('.study-entrance').first.wait_for()
        login(pg,email)
        all_synced(pg)
    detail(a,'r07a')
    a.locator('.exam-items button').nth(2).click()
    a.get_by_role('radio').first.check()
    a.locator('[data-action=hint]').click()
    a.locator('[data-action=pause]').click()
    all_synced(a)
    all_synced(d)
    d.reload()
    d.locator('.hero-start').wait_for()
    all_synced(d)
    detail(d,'r07a')
    d.locator('[data-action=exam-resume]').click()
    d.locator('[data-action=submit]').wait_for()
    r=active(d)
    assert r['questionId']=='r07a-q3' and r['hintCount']==1 and r['selected']==0
    assert r['practiceScope']['examScope']['itemIds'][:2]==['r07a-q3','r07a-q4']
    d.locator('[data-action=submit]').click()
    d.locator('[data-action=next]').click()
    d.locator('[data-action=submit]').wait_for()
    assert active(d)['questionId']=='r07a-q4'
    print('PASS objective exam scope and next question',flush=True)
    nav(d,'home')
    for pg in [a,d]:
        select_target(pg,'written')
    detail(a,'2025-spring')
    a.locator('.exam-items button').first.click()
    a.locator('textarea[data-written-key]').first.fill('試験回の途中です')
    nav(a,'home')
    all_synced(a)
    all_synced(d)
    d.reload()
    d.locator('.hero-start').wait_for()
    all_synced(d)
    detail(d,'2025-spring')
    d.locator('[data-action=exam-resume]').click()
    assert d.locator('textarea[data-written-key]').first.input_value()=='試験回の途中です'
    assert '番号順' in d.locator('.case-study-scope').inner_text()
    assert not errors,errors
    print('PASS written exam scope and response',flush=True)
    b.close()
