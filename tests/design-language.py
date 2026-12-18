"""Compare case controls to the real subject-A UI, including exam disclosure."""
import json,os,shutil,tempfile,threading
from functools import partial
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
from browser_storage import nav,open_written_case,open_written_field_actions
ROOT=Path(__file__).resolve().parents[1];ART=Path(tempfile.mkdtemp(prefix='hitomon-design-'))
class Quiet(SimpleHTTPRequestHandler):
 def log_message(self,*a):pass
 def translate_path(self,path):
  if urlparse(path).path.startswith('/ap-study/'):path=path[len('/ap-study'):]
  return super().translate_path(path)
server=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=str(ROOT)));threading.Thread(target=server.serve_forever,daemon=True).start()
BASE=os.environ.get('HITOMON_TEST_URL',f'http://127.0.0.1:{server.server_port}/ap-study/')
def style(el):return el.evaluate('el=>{const s=getComputedStyle(el);return Object.fromEntries(["backgroundColor","color","borderTopColor","fontSize","paddingTop","paddingRight","minHeight"].map(k=>[k,s[k]]));}')
def screenshot(pg,name):
 for width in [320,390,1440]:
  pg.set_viewport_size({'width':width,'height':1000});assert pg.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),(name,width)
  if width in [390,1440]:pg.screenshot(path=str(ART/(name+'-'+str(width)+'.png')),full_page=False)
 pg.set_viewport_size({'width':390,'height':844})
def check_choice_parity(browser):
 # Use fixed single-choice items, independent of the recommendation order.
 targets=[
  ('ap','objective','r07h-q1'),
  ('ab730','objective','ab730-q1-2'),
  ('fp2','objective','fp2-202605-objective-q01'),
  ('ap','written','ap-r07h-pm7'),
  ('fp2','jafp-practical','fp2-202605-jafp-q02'),
 ]
 reference={}
 for qualification,part,question in targets:
  page=browser.new_page(viewport={'width':390,'height':844})
  try:
   page.goto(f'{BASE}{qualification}/?part={part}&entry=home')
   page.locator('.quick-start').wait_for()
   if part=='objective':
    nav(page,'materials')
    page.locator(f'[data-action=start][data-id="{question}"]').click()
   else:
    open_written_case(page,question)
   expect(page.get_by_role('radio')).to_have_count(4)
   submit=page.locator('.answer-actions .primary')
   expect(submit).to_be_disabled()
   for width in (320,390,1440):
    page.set_viewport_size({'width':width,'height':900})
    measured=page.evaluate("""() => {
     const css = selector => getComputedStyle(document.querySelector(selector))
     return {rowGap:css('.choices').rowGap, columnGap:css('.choice').columnGap,
             font:css('.choice-text').fontSize, padding:css('.choice').padding,
             actionsMargin:css('.answer-actions').marginTop,
             primaryColor:css('.answer-actions .primary').backgroundColor}
    }""")
    assert measured==reference.setdefault(width,measured),(question,width,measured,reference[width])
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),(question,width)
   for index in (0,1):
    page.locator('.choice').nth(index).click()
    expect(page.locator('.choice.selected')).to_have_count(1)
    expect(page.get_by_role('radio').nth(index)).to_be_checked()
    expect(submit).to_be_enabled()
    expect(page.locator('.correct-choice,.wrong-choice,.result')).to_have_count(0)
  finally:
   page.close()

try:
 with sync_playwright() as p:
  opts={'executable_path':shutil.which('chromium'),'args':['--no-sandbox']}
  if BASE.startswith('https:') and os.getenv('HTTPS_PROXY'):opts['proxy']={'server':os.environ['HTTPS_PROXY'],'bypass':'127.0.0.1,localhost'}
  b=p.chromium.launch(**opts);ctx=b.new_context(viewport={'width':390,'height':844});pg=ctx.new_page();errors=[];pg.on('pageerror',lambda e:errors.append(str(e)))
  pg.goto(BASE+'ap/?part=objective&entry=home');pg.locator('.quick-start').wait_for();a_start=style(pg.locator('.hero-start .primary'));a_secondary=style(pg.locator('.hero-start .secondary').first);pg.locator('.hero-start').screenshot(path=str(ART/'ap-home.png'))
  assert a_start['backgroundColor']=='rgb(255, 255, 255)' and a_start['color']=='rgb(20, 45, 78)';assert a_secondary['backgroundColor']=='rgb(32, 61, 97)' and a_secondary['color']=='rgb(255, 255, 255)'
  assert pg.locator('.entry-list>button').first.get_attribute('data-last-entry')=='true'
  pg.locator('#settings-button').click()
  reset=pg.locator('#text-reset');expect(reset).to_be_hidden()
  pg.locator('#text-larger').click();expect(reset).to_be_visible()
  for width in [320,390,1440]:
   pg.set_viewport_size({'width':width,'height':844})
   assert abs(reset.bounding_box()['y']-pg.locator('#text-smaller').bounding_box()['y'])<2
   assert pg.locator('#settings-dialog').evaluate('d=>d.scrollWidth<=d.clientWidth')
  reset.press('Enter');expect(reset).to_be_hidden();expect(pg.locator('#text-larger')).to_be_focused()
  pg.set_viewport_size({'width':320,'height':600})
  pg.locator('#data-management>summary').click()
  pg.locator('#settings-dialog').evaluate('d=>d.scrollTop=d.scrollHeight')
  expect(pg.get_by_role('button',name='設定を閉じる')).to_be_in_viewport()
  pg.locator('[data-action=offline-open]').click()
  bulk=pg.locator('[data-offline-select=all]')
  bulk.click()
  expect(bulk).to_have_text('選択を解除')
  expect(pg.locator('[data-offline-save]')).to_be_enabled()
  bulk.click()
  expect(pg.locator('[data-offline-save]')).to_be_disabled()
  pg.locator('.offline-selection > summary').click()
  pg.locator('[data-offline-group]').last.check()
  expect(pg.locator('[data-offline-save]')).to_be_in_viewport()
  pg.locator('[data-offline-close]').click()
  pg.set_viewport_size({'width':320,'height':844})
  nav(pg,'topics')
  assert pg.locator('.find-questions').bounding_box()['y']<pg.locator('.field-start').first.bounding_box()['y']
  expect(pg.locator('.field-measure')).to_have_count(0)
  pg.locator('.find-questions').press('Enter')
  expect(pg.locator('#main h1')).to_have_text('問題を探す')
  expect(pg.locator('[data-action=reset-filters]')).to_have_count(0)
  pg.locator('[name=query]').fill('CPU')
  expect(pg.locator('.catalog-row').first).to_be_visible()
  pg.locator('[data-action=reset-filters]').click()
  row=pg.locator('.catalog-row [data-action=start]').nth(15)
  row.press('Enter');pg.locator('.question-panel').wait_for()
  pg.get_by_role('button',name='検索結果に戻る').click();expect(row).to_be_focused();expect(row).to_be_in_viewport()
  pg.set_viewport_size({'width':390,'height':844})
  pg.locator('[data-action=start]').first.click();pg.locator('.question-panel').wait_for();a_back=style(pg.locator('.study-back-button'));a_body=pg.locator('.question-stem').evaluate('e=>getComputedStyle(e).fontSize');a_choice=pg.locator('.choice-text').first.evaluate('e=>getComputedStyle(e).fontSize');a_submit=style(pg.locator('[data-action=submit]'));pg.locator('.question-panel').screenshot(path=str(ART/'ap-question.png'))
  assert a_back['backgroundColor']=='rgb(232, 238, 247)' and a_submit['backgroundColor']=='rgb(8, 125, 121)'
  expect(pg.locator('.sidebar')).to_be_hidden();screenshot(pg,'ap-question-layout')
  pg.locator('.study-back-button').click();expect(pg.locator('.sidebar')).to_be_visible()
  pg.goto(BASE+'fp2/?part=jafp-practical&entry=home');pg.locator('.quick-start').wait_for();assert style(pg.locator('.hero-start .primary'))==a_start
  assert style(pg.locator('.hero-start .secondary').first)==a_secondary;assert pg.locator('.hero-start select').count()==0;screenshot(pg,'fp-home')
  for width in [320,390,1440]:
   pg.set_viewport_size({'width':width,'height':844})
   assert pg.locator('#qualification-switch').evaluate('''el=>[...el.querySelectorAll('.qualification-name,.qualification-part')].every(s=>{
     const r=s.getBoundingClientRect(),b=el.getBoundingClientRect();
     return r.width>0&&r.left>=b.left&&r.right<=b.right&&s.scrollWidth<=s.clientWidth;
   })''')
  pg.set_viewport_size({'width':390,'height':844})
  open_written_case(pg,'fp2-202605-jafp-q06')
  expect(pg.locator('.case-heading h1')).to_have_text('2026年5月公表 · 問6')
  expect(pg.locator('.case-meta')).not_to_contain_text('問6')
  expect(pg.locator('.written-items h2')).to_have_text('翌年へ繰り越す譲渡損失')
  expect(pg.locator('.numeric-answer')).to_contain_text('円')
  expect(pg.locator('.case-prompt')).to_have_count(0)
  open_written_case(pg,'fp2-202605-jafp-q02')
  expect(pg.locator('.case-prompt')).to_contain_text('最も不適切')
  open_written_case(pg,'fp2-202605-jafp-q01')
  pause=pg.locator('.study-back-button')
  assert style(pause)['backgroundColor']==a_back['backgroundColor']
  assert pause.evaluate("e=>getComputedStyle(e,'::after').height")=='44px'
  expect(pg.locator('.written-divider')).to_be_visible()
  expect(pg.locator('.written-body')).to_be_visible()
  expect(pg.locator('.written-items')).to_be_visible()
  assert pg.locator('.study-toolbar').evaluate('e=>e.firstElementChild.classList.contains("study-back-button")')
  expect(pg.locator('.case-prompt')).to_have_count(0)
  expect(pg.locator('.written-field h3')).to_have_count(4)
  assert pg.locator('.written-item-nav').count()==0;assert pg.locator('.written-body .question-stem').evaluate('e=>getComputedStyle(e).fontSize')==a_body;assert pg.locator('.choice-text').first.evaluate('e=>getComputedStyle(e).fontSize')==a_choice
  expect(pg.locator('.written-individual-actions button:visible')).to_have_count(0)
  expect(pg.locator('.written-items .button.primary:visible')).to_have_count(1)
  open_written_field_actions(pg)
  field=pg.locator('.written-field').first;submit=field.locator('[data-action=written-submit]');assert submit.is_disabled();assert style(pg.locator('[data-action=written-check-item]'))==a_submit
  inputs=field.locator('input[type=radio]');inputs.first.focus();inputs.first.press('ArrowDown');expect(submit).to_be_enabled();assert inputs.nth(1).is_checked();assert field.locator('.choice').nth(1).evaluate('e=>getComputedStyle(e).backgroundColor')!='rgb(255, 255, 255)'
  inputs.first.check();submit.click();field.locator('.written-answer').wait_for();assert field.locator('.wrong-choice').count()==1 and field.locator('.correct-choice').count()==1;assert field.locator('.written-explanation').evaluate('e=>e.open');assert pg.locator('.written-ai-entry [data-action=written-ai]').inner_text()=='AIに聞く';screenshot(pg,'fp-feedback')
  second=pg.locator('.written-field').nth(1)
  open_written_field_actions(pg)
  second.locator('input[type=radio]').first.check()
  second.locator('[data-action=written-submit]').click()
  expect(pg.locator('.written-ai-entry [data-action=written-ai]')).to_have_count(1)
  choices=pg.locator('[name=written-ai-field]')
  field_key=second.get_attribute('data-written-key')
  choices.select_option(field_key)
  pg.locator('[data-action=written-ai]').click()
  expect(pg.locator('#ai-handoff-dialog')).to_be_visible()
  assert second.locator('h3').inner_text() in pg.locator('#ai-handoff-preview').input_value()
  pg.locator('#ai-handoff-close').click()
  open_written_case(pg,'fp2-202605-jafp-q01',mode='exam');open_written_field_actions(pg);field=pg.locator('.written-field').first;field.locator('input').first.check();field.locator('[data-action=written-submit]').click();field.get_by_text('回答済み',exact=True).wait_for();assert field.locator('.badge.good,.badge.wrong,.badge.help,.correct-choice,.wrong-choice,.written-answer,[data-action=written-answer]').count()==0
  pg.goto(BASE+'ap/?part=written&entry=home');pg.locator('.quick-start').wait_for();assert style(pg.locator('.hero-start .primary'))==a_start
  pg.locator('[data-action=written-packs]').click()
  expect(pg.locator('.case-pack-card').first).to_contain_text('2025年秋期')
  pg.locator('.case-pack-card').first.click()
  pg.locator('.case-options summary').click();pg.locator('[name=written-study-mode]').select_option('exam')
  pg.locator('.case-options summary').click();expect(pg.locator('.case-current-mode')).to_contain_text('最後にまとめて')
  open_written_case(pg,'ap-r07h-pm1');assert pg.locator('.written-item-nav [aria-current=step]').count()==1
  expect(pg.locator('.case-prompt')).to_contain_text('片仮名12字以内で答えよ。')
  expect(pg.locator('.written-items')).not_to_contain_text('片仮名で答える。')
  expect(pg.locator('.written-count')).to_have_text('0 / 12字')
  expect(pg.locator('.case-prompt + .written-field textarea')).to_be_visible()
  field=pg.locator('.written-field').first;answer=field.locator('textarea');assert pg.locator('.written-items .button.primary:not([disabled])').count()==0;answer.fill('デザイン検証用の回答');expect(field.locator('[data-action=written-submit]')).to_be_enabled();assert pg.locator('.written-items .button.primary:not([disabled])').count()==1;pg.reload();pg.locator('.written-layout').wait_for();assert pg.locator('textarea').first.input_value()=='デザイン検証用の回答'
  expect(pg.locator('#main')).not_to_contain_text('2000字')
  expect(field.locator('h3')).to_have_count(0)
  expect(pg.locator('.written-body')).to_be_visible();expect(pg.locator('.written-items')).to_be_visible();screenshot(pg,'ap-split')
  pg.locator('[data-action=written-submit]').click();expect(pg.locator('.written-answer h4').first).to_be_focused()
  expect(pg.locator('.written-explanation').first).to_have_attribute('open','')
  expect(pg.get_by_role('button',name='次の小問')).to_have_count(0)
  pg.locator('[data-action=written-rate][data-outcome=unsure]').click()
  pg.get_by_role('button',name='次の小問').click()
  expect(pg.locator('.written-item-nav [aria-current=step]')).to_have_text('設問2')
  # Learning text follows A's scale while controls and editable mobile inputs remain usable.
  for width in [320,390,1440]:
   pg.set_viewport_size({'width':width,'height':1000})
   assert pg.locator('.sidebar').is_hidden()
   for scale in [50,140]:
    pg.evaluate('(v)=>document.documentElement.style.setProperty("--study-text-scale",v)',str(scale/100));assert pg.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
    pause=pg.locator('.study-back-button');assert pause.evaluate('e=>e.getBoundingClientRect().height')==24;assert pause.evaluate("e=>getComputedStyle(e,'::after').height")=='44px'
  pg.evaluate('document.documentElement.style.setProperty("--study-text-scale","1")')
  open_written_case(pg,'ap-r06h-pm6',mode='exam')
  expect(pg.locator('.written-items')).not_to_contain_text('従業員から部署への1対多')
  expect(pg.locator('.written-field > p.muted')).to_have_count(0)
  open_written_case(pg,'ap-r07a-pm1',mode='exam')
  expect(pg.locator('.sidebar')).to_be_hidden()
  body=pg.locator('.written-body');items=pg.locator('.written-items');figure=body.locator('.question-figure img').first
  figure.evaluate('(img)=>img.decode()')
  body_width=body.bounding_box()['width'];item_width=items.bounding_box()['width']
  assert abs(body_width/(body_width+item_width)-0.6)<0.01 and body_width>750
  assert body.bounding_box()['y']==items.bounding_box()['y']
  pg.screenshot(path=str(ART/'ap-written-layout-1440.png'))
  pg.locator('.study-back-button').click();expect(pg.locator('.sidebar')).to_be_visible()
  pg.locator('#settings-button').click()
  settings=pg.locator('#settings-dialog')
  background=settings.get_by_label('背景色')
  font=settings.get_by_label('フォント')
  expect(background).to_have_value('standard');expect(font).to_have_value('standard')
  background.select_option(label='生成り')
  expect(settings).to_have_css('background-color','rgb(251, 245, 233)')
  font.select_option(label='BIZ UDPゴシック')
  background.select_option(label='ダーク')
  expect(settings).to_have_css('background-color','rgb(27, 38, 52)')
  expect(pg.locator('body')).to_have_css('background-color','rgb(16, 24, 34)')
  expect(pg.locator('body')).to_have_css('color-scheme','dark')
  for width in [320,390,1440]:
   pg.set_viewport_size({'width':width,'height':900})
   assert settings.evaluate('el=>el.scrollWidth<=el.clientWidth+1'),width
   assert background.evaluate('el=>el.getBoundingClientRect().height')>=44
  settings.get_by_role('button',name='設定を閉じる').click()
  open_written_case(pg,'ap-r07a-pm1',mode='exam')
  expect(pg.locator('.written-body')).to_have_css('background-color','rgb(27, 38, 52)')
  expect(pg.locator('.written-body .question-stem')).to_have_css('color','rgb(225, 233, 243)')
  pg.screenshot(path=str(ART/'ap-written-dark-1440.png'))
  pg.goto(BASE+'ap/?part=objective&entry=home')
  pg.locator('.quick-start').wait_for()
  expect(pg.locator('.hero-start .primary')).to_have_css('color','rgb(20, 45, 78)')
  expect(pg.locator('.hero-start .primary')).to_have_css('background-color','rgb(255, 255, 255)')
  nav(pg,'materials');pg.locator('[data-action=start]').first.click()
  pg.locator('[data-action=reveal]').click()
  expect(pg.locator('.result-incorrect')).to_have_css('background-color','rgb(70, 42, 53)')
  pg.wait_for_function('!!navigator.serviceWorker.controller')
  ctx.set_offline(True)
  pg.reload();expect(pg.locator('.result-incorrect')).to_be_visible()
  expect(pg.locator('html')).to_have_attribute('data-reading-theme','dark')
  expect(pg.locator('html')).to_have_attribute('data-reading-font','biz-ud')
  assert pg.evaluate("""async()=> {
    const fonts=await Promise.all([400,700].map(weight=>document.fonts.load(weight+' 16px "Hitomon BIZ UDPGothic"','問題文')));
    return fonts.every(matches=>matches.some(face=>face.status==='loaded'));
  }""")
  ctx.set_offline(False)
  pg.locator('#settings-button').click()
  background.select_option(label='標準');font.select_option(label='標準')
  expect(pg.locator('body')).to_have_css('background-color','rgb(244, 246, 250)')
  expect(pg.locator('html')).to_have_attribute('data-reading-font','standard')
  settings.get_by_role('button',name='設定を閉じる').click()
  pg.goto(BASE+'ap/?part=written&entry=home')
  open_written_case(pg,'ap-r07a-pm1',mode='exam')
  pg.locator('.written-item-nav [data-id=q2]').click()
  short=pg.locator('.written-field[data-written-key="q2--c"]')
  entry=short.locator('textarea.written-text-grid')
  expect(entry).to_have_count(1)
  expect(entry).to_have_css('border-radius','0px')
  expect(short.locator('.written-count')).to_have_text('0 / 5字')
  expect(entry).to_have_attribute('maxlength','5')
  assert entry.evaluate("""el=>{
    const css=getComputedStyle(el);
    return css.backgroundImage.includes('linear-gradient') &&
      Math.abs(el.clientWidth / parseFloat(css.backgroundSize)-5)<.1 &&
      css.fontVariantEastAsian==='full-width';
  }""")
  entry.fill('IPA01')
  expect(entry).to_have_value('IPA01')
  expect(short.locator('.written-count')).to_have_text('5 / 5字')
  entry.clear()
  entry.focus()
  pg.keyboard.insert_text('こんにちは')
  expect(short.locator('.written-count')).to_have_text('5 / 5字')
  for width in [320,390,1440]:
   pg.set_viewport_size({'width':width,'height':900})
   assert pg.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
   assert entry.evaluate('el=>el.getBoundingClientRect().height')>=44
  pg.locator('#settings-button').click()
  background.select_option(label='生成り')
  settings.get_by_role('button',name='設定を閉じる').click()
  short.screenshot(path=str(ART/'ap-short-answer-ivory.png'))
  entry.press('End')
  entry.press('Backspace')
  expect(short.locator('.written-count')).to_have_text('4 / 5字')
  pg.locator('.study-back-button').click()
  pg.locator('.study-entry [data-action=written-resume]').click()
  expect(entry).to_have_value('こんにち')
  short.locator('[data-action=written-submit]').click()
  expect(short.locator('.written-answer')).to_have_count(0)
  pg.locator('.written-item-nav [data-id="q3-2"]').click()
  long=pg.locator('.written-field textarea.written-text-grid')
  expect(long).to_have_attribute('maxlength','30')
  expect(long).to_have_attribute('placeholder','30字以内')
  pg.locator('.written-item-nav [data-id="q3-3"]').click()
  expect(long).to_have_attribute('maxlength','35')
  expect(long).to_have_attribute('placeholder','35字以内')
  pg.locator('.written-field').screenshot(path=str(ART/'ap-35-character-grid-1440.png'))
  sentence='確認文字列'*7
  long.fill(sentence)
  expect(long).to_have_value(sentence)
  expect(pg.locator('.written-count')).to_have_text('35 / 35字')
  for width in [1440,390,320]:
   pg.set_viewport_size({'width':width,'height':900})
   columns, rows, fits=long.evaluate("""el=>{
    const [step,height]=getComputedStyle(el).backgroundSize.split(' ').map(parseFloat);
    return [Math.round(el.clientWidth/step), Math.round(el.clientHeight/height), el.scrollWidth<=el.clientWidth+1 && el.scrollHeight<=el.clientHeight+1];
   }""")
   assert 1<=columns<=20 and rows==(35+columns-1)//columns and fits,(width,columns,rows,fits)
   assert pg.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
   if width==1440:assert columns==20 and rows==2
  pg.locator('.written-field').screenshot(path=str(ART/'ap-35-character-grid-320.png'))
  open_written_case(pg,'ap-r06h-pm9',mode='exam')
  pg.locator('.written-item-nav [data-id="q2-3"]').click()
  group=pg.locator('textarea.written-text-grid[data-answer-set-entry]')
  expect(group).to_have_count(2)
  expect(group.first).to_have_attribute('maxlength','8')
  group.first.fill('コスト')
  group.last.fill('スケジュール')
  expect(group.first).to_have_value('コスト')
  open_written_case(pg,'ap-r07h-pm4',mode='exam')
  pg.locator('.written-item-nav [data-id="q2-3"]').click()
  expect(pg.locator('.case-prompt')).to_have_text('本文中の下線①の場合で，サーバの月間利用料金が20万円のときに減額される金額を円単位で，小数第1位を四捨五入して整数で答えよ。')
  expect(pg.locator('.written-field > p.small.muted')).to_have_count(0)
  expect(pg.locator('.written-field textarea')).to_have_value('')

  open_written_case(pg,'ap-r04a-pm6',mode='exam')
  expect(pg.locator('.case-prompt')).to_have_text('図1中の［a］〜［f］に入れる適切なエンティティ間の関連及び属性名を答え，E-R図を完成させよ。なお，エンティティ間の関連及び属性名の表記は，図1の凡例に倣うこと。')
  draft=pg.locator('.written-field[data-written-key="q1--a"] textarea')
  draft.fill('確認用の入力')
  pg.reload()
  expect(draft).to_have_value('確認用の入力')
  expect(pg.locator('.case-prompt')).not_to_contain_text('自己評価してください。')
  expect(pg.locator('.written-answer')).to_have_count(0)
  assert not errors,errors
  check_choice_parity(b)
  b.close()
finally:server.shutdown()
(ART/'results.json').write_text(json.dumps({'aHomeMainAndSecondaryStylesMatched':True,'aBackAndSubmitStylesMatched':True,'bodyAndChoiceTypographyMatched':True,'keyboardSelection':True,'wrongAndCorrectFeedback':True,'examNoDisclosure':True,'typedAnswerReload':True,'widths':[320,390,1440],'studyTextSettings':[50,140],'pageErrors':errors},ensure_ascii=False,indent=2)+'\n')
print('PASS five-target choice parity / AP-A design parity / controls / exam disclosure / keyboard / input resume / responsive / appearance and offline font / written answer grids');print('Artifacts:',ART)
