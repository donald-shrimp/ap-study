"""AP and FP written split layout, pointer input, draft retention and visual viewport handling."""
import functools
import os
import shutil
import tempfile
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from browser_storage import open_written_case

ROOT = Path(__file__).resolve().parents[1]
ART = Path(os.environ.get('HITOMON_SPLIT_ARTIFACTS') or tempfile.mkdtemp(prefix='hitomon-written-split-'))
ART.mkdir(parents=True, exist_ok=True)


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def layout_ratio(layout):
    return layout.evaluate("""el => {
        const horizontal = el.dataset.axis === 'horizontal';
        const size = horizontal ? 'offsetWidth' : 'offsetHeight';
        return el.children[0][size] / (el[size] - el.children[1][size]);
    }""")


def no_page_scroll(page):
    assert page.evaluate("""() => window.scrollY === 0 &&
        document.documentElement.scrollWidth <= innerWidth + 1""")
    assert page.evaluate("() => document.documentElement.scrollHeight <= innerHeight + 1")


def touch_resize(session, separator, delta):
    rect = separator.bounding_box()
    # Start inside the expanded hit area but outside the narrow gutter.
    x = round(rect['x'] + rect['width'] / 2)
    y = round(rect['y'] + rect['height'] / 2 + 16)
    session.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x, 'y': y}]})
    for step in [delta // 2, delta]:
        session.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': x, 'y': y + step}]})
    session.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})


def mouse_resize(page, divider, delta):
    rect = divider.bounding_box()
    x, y = rect['x'] + rect['width'] / 2, rect['y'] + rect['height'] / 2
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x + delta, y, steps=6)
    page.mouse.up()


def prepare(context, url):
    page = context.new_page()
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto(url + 'ap/?part=written&entry=home')
    page.locator('.quick-start').wait_for()
    open_written_case(page, 'ap-r07h-pm8')
    return page, errors


def programmatic_scroll(pane, offset):
    return pane.evaluate('(el, offset) => {el.scrollTop = offset; return el.scrollTop;}', offset)


def open_visual(control):
    # The figure can be taller than the pane. Put its top edge in view before opening it.
    control.evaluate("""async el => {
        const pane = el.closest('.written-body');
        pane.scrollTop += el.getBoundingClientRect().top - pane.getBoundingClientRect().top - 12;
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        el.addEventListener('click', () => {
            el.dataset.scrollAtOpen = String(pane.scrollTop);
        }, {once: true});
    }""")
    control.click(position={'x': 16, 'y': 16})
    expect(control.page.locator('#image-dialog')).to_be_visible()
    return float(control.get_attribute('data-scroll-at-open'))


def close_visual(dialog):
    # The dialog hides and returns focus before its queued close event restores the pane.
    dialog.evaluate('''el => {
        el.dataset.closePending = '';
        el.addEventListener('close', () => { delete el.dataset.closePending; }, {once: true});
    }''')
    dialog.get_by_role('button', name='閉じる').click()
    expect(dialog).not_to_have_attribute('data-close-pending', '')


def check_mobile(browser, url, input_protocol):
    options = {'viewport': {'width': 390, 'height': 844}, 'has_touch': True, 'is_mobile': True}
    with browser.new_context(**options) as context:
        page, errors = prepare(context, url)
        split = page.locator('.written-split')
        body = page.locator('.written-body')
        answers = page.locator('.written-items')
        divider = page.get_by_role('separator', name='本文と解答の表示割合')
        editor = answers.locator('textarea').first
        answer_button = answers.get_by_role('button', name='まとめて答え合わせ')
        toolbar = page.locator('.written-toolbar')
        pause = toolbar.get_by_role('button', name='中断')
        expect(pause).to_be_visible()
        assert toolbar.bounding_box()['height'] == 24
        assert pause.bounding_box()['height'] == 24
        assert pause.evaluate("el => getComputedStyle(el, '::after').height") == '44px'
        expect(split).to_have_attribute('data-pane', 'split')
        expect(page.locator('[data-action=written-pane]')).to_have_count(0)
        expect(divider).to_have_attribute('aria-orientation', 'horizontal')
        assert body.bounding_box()['y'] < answers.bounding_box()['y']
        assert abs(layout_ratio(split) - .6) < .025
        expect(answers.locator('.case-prompt')).to_contain_text('答えよ')
        no_page_scroll(page)

        for width in [320, 390]:
            page.set_viewport_size({'width': width, 'height': 844})
            expect(body).to_be_visible()
            expect(editor).to_be_visible()
            no_page_scroll(page)

        if input_protocol:
            session = context.new_cdp_session(page)
            touch_resize(session, divider, -65)
            assert layout_ratio(split) < .55
        else:
            divider.press('ArrowUp')
            assert layout_ratio(split) < .59

        ratio = layout_ratio(split)
        # Scroll the two regions without moving the document or the other region.
        body_offset = programmatic_scroll(body, 350)
        assert body_offset == 350 and answers.evaluate('el => el.scrollTop') == 0
        assert programmatic_scroll(answers, 300) > 0
        assert body.evaluate('el => el.scrollTop') == body_offset
        no_page_scroll(page)

        editor.fill('監査の手順')

        # Navigating small questions replaces answer controls while the reading pane survives.
        reading_pane = body.element_handle()
        nav = answers.locator('.written-item-nav button')
        nav.nth(1).click()
        expect(nav.nth(1)).to_have_attribute('aria-current', 'step')
        assert body.evaluate('(el, previous) => el === previous', reading_pane)
        assert body.evaluate('el => el.scrollTop') == body_offset
        nav.first.click()
        expect(editor).to_have_value('監査の手順')
        assert body.evaluate('el => el.scrollTop') == body_offset

        figure = body.get_by_role('button', name='図を拡大する').first
        figure.locator('img').evaluate("img => {img.loading = 'eager'; return img.decode();}")
        figure_offset = open_visual(figure)
        dialog = page.locator('#image-dialog')
        expect(dialog).to_be_visible()
        expect(dialog.locator('img')).to_have_attribute('alt', figure.locator('img').get_attribute('alt'))
        dialog.get_by_role('button', name='画像を拡大').click()
        close_visual(dialog)
        expect(dialog).to_be_hidden()
        expect(figure).to_be_focused()
        expect(body).to_have_js_property('scrollTop', figure_offset)

        # Check the reload cursor in the text above the lazily loaded figures.
        assert programmatic_scroll(body, body_offset) == body_offset
        page.reload()
        expect(divider).to_have_attribute('aria-orientation', 'horizontal')
        expect(editor).to_have_value('監査の手順')
        assert abs(layout_ratio(split) - ratio) < .025
        expect(body).to_have_js_property('scrollTop', body_offset)

        page.set_viewport_size({'width': 844, 'height': 390})
        expect(divider).to_have_attribute('aria-orientation', 'vertical')
        assert body.bounding_box()['x'] < answers.bounding_box()['x']
        assert abs(layout_ratio(split) - .6) < .025
        expect(toolbar).to_be_visible()
        if input_protocol:
            page.screenshot(path=str(ART / 'mobile-landscape.png'))
        page.set_viewport_size({'width': 390, 'height': 844})
        expect(divider).to_have_attribute('aria-orientation', 'horizontal')
        assert abs(layout_ratio(split) - ratio) < .025

        editor.fill('')
        editor.focus()
        expect(toolbar).to_be_visible()
        if input_protocol:
            session.send('Input.imeSetComposition', {'text': 'かんさ', 'selectionStart': 3, 'selectionEnd': 3})
            expect(editor).to_have_value('かんさ')
            saved_editor = editor.element_handle()
        page.evaluate("""() => {
            Object.defineProperties(visualViewport, {
                height: {value: 330, configurable: true},
                offsetTop: {value: 65, configurable: true}
            });
            visualViewport.dispatchEvent(new Event('resize'));
            visualViewport.dispatchEvent(new Event('scroll'));
        }""")
        expect(split).to_have_attribute('data-compact', '')
        expect(toolbar).to_be_hidden()
        expect(editor).to_be_focused()
        page.wait_for_function("""() => {
            const editor = document.activeElement.getBoundingClientRect();
            const pane = document.querySelector('.written-items').getBoundingClientRect();
            const split = document.querySelector('.written-split').getBoundingClientRect();
            return editor.top >= pane.top && editor.bottom <= pane.bottom &&
                split.top <= visualViewport.offsetTop + 16 &&
                pane.bottom <= visualViewport.height + visualViewport.offsetTop;
        }""")
        if input_protocol:
            assert editor.evaluate('(el, previous) => el === previous', saved_editor)
            session.send('Input.insertText', {'text': '監査'})
        else:
            editor.fill('監査')
        expect(editor).to_have_value('監査')
        expect(answer_button).to_be_enabled()
        if input_protocol:
            page.screenshot(path=str(ART / 'keyboard-split.png'), clip={'x': 0, 'y': 65, 'width': 390, 'height': 330})
        divider.press('Home')
        expect(body).to_be_hidden()
        expect(toolbar).to_be_hidden()
        answer_button.scroll_into_view_if_needed()
        assert answer_button.bounding_box()['y'] + answer_button.bounding_box()['height'] <= 395
        expect(editor).to_have_value('監査')
        if input_protocol:
            page.screenshot(path=str(ART / 'keyboard-viewport.png'), clip={'x': 0, 'y': 65, 'width': 390, 'height': 330})
        page.evaluate("""() => {
            delete visualViewport.height;
            delete visualViewport.offsetTop;
            visualViewport.dispatchEvent(new Event('resize'));
        }""")
        expect(split).not_to_have_attribute('data-compact', '')
        expect(toolbar.get_by_role('button', name='中断')).to_be_visible()
        expect(toolbar.locator('.page-note')).to_contain_text('回答')
        answers.locator('[data-action=written-reference]').click()
        expect(body).to_be_visible()
        expect(editor).to_have_value('監査')

        open_written_case(page, 'ap-r07h-pm1')
        table_zoom = body.get_by_role('button', name='表を拡大').first
        body.locator('figure img').first.evaluate("img => {img.loading = 'eager'; return img.decode();}")
        offset = open_visual(table_zoom)
        expect(dialog.locator('table')).to_be_visible()
        close_visual(dialog)
        expect(body).to_have_js_property('scrollTop', offset)

        editor.fill('検証用の解答')
        if input_protocol:
            touch_resize(session, divider, -360)
        else:
            divider.press('Home')
        expect(divider).to_have_attribute('aria-valuenow', '0')
        expect(body).to_be_hidden()
        expect(editor).to_have_value('検証用の解答')
        if input_protocol:
            touch_resize(session, divider, 160)
        else:
            divider.press('ArrowDown')
        expect(body).to_be_visible()
        expect(body).to_have_js_property('scrollTop', offset)
        divider.press('End')
        expect(divider).to_have_attribute('aria-valuenow', '100')
        expect(answers).to_be_hidden()
        divider.press('ArrowUp')
        expect(editor).to_have_value('検証用の解答')
        no_page_scroll(page)

        # Tap below the compact row, where the invisible hit area overlaps the screen.
        bounds = pause.bounding_box()
        page.touchscreen.tap(bounds['x'] + bounds['width'] / 2, bounds['y'] + bounds['height'] + 10)
        resume = page.locator('.study-entry [data-action=written-resume]').first
        expect(resume).to_be_visible()
        resume.click()
        expect(editor).to_have_value('検証用の解答')
        assert not errors, errors


def check_desktop(browser, url):
    with browser.new_context(viewport={'width': 1440, 'height': 900}) as context:
        page, errors = prepare(context, url)
        layout = page.locator('.written-split')
        divider = page.get_by_role('separator', name='本文と解答の表示割合')
        body = page.locator('.written-body')
        answers = page.locator('.written-items')
        expect(divider).to_have_attribute('aria-orientation', 'vertical')
        assert abs(layout_ratio(layout) - .6) < .015
        assert body.bounding_box()['x'] < answers.bounding_box()['x']
        assert body.bounding_box()['y'] == answers.bounding_box()['y']
        no_page_scroll(page)
        page.screenshot(path=str(ART / 'desktop.png'))
        body.hover()
        page.mouse.wheel(0, 400)
        expect(body).to_have_js_property('scrollTop', 400)
        expect(answers).to_have_js_property('scrollTop', 0)
        no_page_scroll(page)

        mouse_resize(page, divider, -120)
        assert layout_ratio(layout) < .55
        divider.press('ArrowRight')
        changed = layout_ratio(layout)
        assert .50 < changed < .60
        page.reload()
        expect(divider).to_have_attribute('aria-orientation', 'vertical')
        assert abs(layout_ratio(layout) - changed) < .015

        rect = divider.bounding_box()
        mouse_resize(page, divider, 1439 - rect['x'] - rect['width'] / 2)
        expect(answers).to_be_hidden()
        expect(divider).to_have_attribute('aria-valuenow', '100')
        expect(divider).to_be_visible()
        page.reload()
        expect(answers).to_be_hidden()
        expect(divider).to_have_attribute('aria-valuenow', '100')
        mouse_resize(page, divider, -360)
        expect(answers).to_be_visible()
        divider.press('Home')
        expect(body).to_be_hidden()
        answers.locator('[data-action=written-reference]').click()
        expect(body).to_be_visible()
        expect(layout).to_have_attribute('data-pane', 'split')

        page.set_viewport_size({'width': 390, 'height': 844})
        expect(divider).to_have_attribute('aria-orientation', 'horizontal')
        assert abs(layout_ratio(layout) - .6) < .02
        open_written_case(page, 'ap-r07h-pm1')
        page.locator('.written-items textarea').first.scroll_into_view_if_needed()
        page.screenshot(path=str(ART / 'mobile-portrait.png'))
        assert not errors, errors


def check_fp_split(browser, url):
    with browser.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, is_mobile=True) as context:
        page = context.new_page()
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.goto(url + 'fp2/?part=jafp-practical&entry=home')
        page.locator('.quick-start').wait_for()
        # A preference from AP's original layout must never affect FP.
        legacy_key = page.evaluate("() => 'hitomon-v2:' + new URL('.', document.baseURI).pathname + ':written-split-ratios'")
        page.evaluate("key => localStorage.setItem(key, JSON.stringify({vertical:.51}))", legacy_key)
        open_written_case(page, 'fp2-202605-jafp-q06')
        split = page.locator('.written-split')
        body = page.locator('.written-body')
        answers = page.locator('.written-items')
        divider = page.get_by_role('separator', name='本文と解答の表示割合')
        editor = answers.locator('.numeric-answer input').first
        expect(divider).to_have_attribute('aria-orientation', 'horizontal')
        expect(page.locator('[data-action=written-pane]')).to_have_count(0)
        assert body.bounding_box()['y'] < answers.bounding_box()['y']
        assert abs(layout_ratio(split) - .6) < .025
        no_page_scroll(page)
        touch_resize(context.new_cdp_session(page), divider, -95)
        ratio = layout_ratio(split)
        assert .4 < ratio < .5
        figure = body.get_by_role('button', name='図を拡大する').first
        figure.locator('img').evaluate("img => {img.loading = 'eager'; return img.decode();}")
        offset = open_visual(figure)
        close_visual(page.locator('#image-dialog'))
        expect(body).to_have_js_property('scrollTop', offset)
        page.screenshot(path=str(ART / 'fp-resized.png'))
        editor.fill('12345')
        page.reload()
        expect(editor).to_have_value('12345')
        assert abs(layout_ratio(split) - ratio) < .025

        page.set_viewport_size({'width': 320, 'height': 700})
        editor.focus()
        page.evaluate("""() => {
            Object.defineProperty(visualViewport, 'height', {value: 330, configurable: true});
            visualViewport.dispatchEvent(new Event('resize'));
        }""")
        expect(split).to_have_attribute('data-keyboard', '')
        assert editor.evaluate('el => el.getBoundingClientRect().bottom <= visualViewport.height')
        page.evaluate("""() => {
            delete visualViewport.height;
            visualViewport.dispatchEvent(new Event('resize'));
        }""")
        expect(split).not_to_have_attribute('data-keyboard', '')
        no_page_scroll(page)
        page.set_viewport_size({'width': 844, 'height': 390})
        expect(divider).to_have_attribute('aria-orientation', 'vertical')
        assert abs(layout_ratio(split) - .6) < .025
        divider.press('Home')
        expect(body).to_be_hidden()

        # Landscape and desktop share the same split, including a collapsed pane.
        page.set_viewport_size({'width': 1440, 'height': 960})
        expect(divider).to_have_attribute('aria-orientation', 'vertical')
        expect(body).to_be_hidden()
        mouse_resize(page, divider, 560)
        expect(body).to_be_visible()
        expect(editor).to_have_value('12345')
        desktop_ratio = layout_ratio(split)
        assert .35 < desktop_ratio < .45
        no_page_scroll(page)
        page.reload()
        expect(divider).to_be_visible()
        assert abs(layout_ratio(split) - desktop_ratio) < .015
        expect(editor).to_have_value('12345')
        divider.press('End')
        expect(answers).to_be_hidden()
        divider.press('ArrowLeft')
        expect(answers).to_be_visible()
        mouse_resize(page, divider, -510)
        expect(editor).to_have_value('12345')
        page.screenshot(path=str(ART / 'fp-desktop.png'))
        page.set_viewport_size({'width': 390, 'height': 844})
        expect(divider).to_have_attribute('aria-orientation', 'horizontal')
        assert abs(layout_ratio(split) - ratio) < .025
        expect(editor).to_have_value('12345')
        no_page_scroll(page)

        page.goto(url + 'ap/?part=written&entry=home')
        page.locator('.quick-start').wait_for()
        open_written_case(page, 'ap-r07h-pm1')
        expect(divider).to_be_visible()
        assert abs(layout_ratio(split) - .51) < .025
        divider.press('ArrowUp')
        prefs = page.evaluate("""key => ['', ':ap', ':fp2'].map(suffix =>
            JSON.parse(localStorage.getItem(key + suffix)).vertical)""", legacy_key)
        assert prefs[0] == .51 and prefs[1] < .51 and abs(prefs[2] - ratio) < .025, prefs
        assert not errors, errors


server = ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(QuietHandler, directory=str(ROOT)))
threading.Thread(target=server.serve_forever, daemon=True).start()
url = os.environ.get('HITOMON_TEST_URL', f'http://127.0.0.1:{server.server_port}/')
try:
    with sync_playwright() as playwright:
        with playwright.chromium.launch(executable_path=shutil.which('chromium')) as browser:
            check_desktop(browser, url)
            check_mobile(browser, url, input_protocol=True)
            check_fp_split(browser, url)
        if os.environ.get('HITOMON_SPLIT_WEBKIT') == '1':
            with playwright.webkit.launch() as browser:
                check_mobile(browser, url, input_protocol=False)
finally:
    server.shutdown()
print(f'PASS AP and FP written split. Screenshots: {ART}')
