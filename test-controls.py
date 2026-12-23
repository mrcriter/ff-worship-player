"""Run python3 test-controls.py [--live --origin HTTPS_PAGE_URL]."""
import argparse
import pathlib
from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser()
parser.add_argument('--live', action='store_true')
parser.add_argument('--origin', default='http://127.0.0.1:8765/')
args = parser.parse_args()
if args.live and not args.origin.startswith('https://'):
    parser.error('--live requires the canonical HTTPS page URL via --origin')
html = pathlib.Path(__file__).with_name('index.html').read_bytes()
mock = '''
window.YT = {PlayerState:{PLAYING:1, ENDED:0}, Player: class {
 constructor(id, config) {
  this.time=30; this.state=1;
  const frame=document.createElement('iframe');
  frame.srcdoc=`<button id="vendor" style="position:absolute;left:60%;top:60%" onclick="this.textContent='clicked'">vendor prompt</button>`;
  document.getElementById(id).replaceWith(frame); this.frame=frame;
  setTimeout(()=>{config.events.onReady({target:this}); this.ready=true},0);
 }
 getIframe(){return this.frame} playVideo(){this.state=1} pauseVideo(){this.state=2}
 getPlayerState(){return this.state} getDuration(){return 300} getCurrentTime(){return this.time}
 seekTo(t){this.time=t} setVolume(){} getVolume(){return 100} unMute(){} destroy(){this.frame.remove()}
 unloadModule(){} setOption(){} getOption(){return {}}
}};
'''
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', headless=True, args=['--no-sandbox'])
    context = browser.new_context(viewport={'width': 1280, 'height': 720}, has_touch=True)
    page = context.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.route(args.origin, lambda route: route.fulfill(status=200, content_type='text/html', body=html))
    if not args.live:
        page.add_init_script(mock)
    page.goto(args.origin, wait_until='domcontentloaded')
    page.keyboard.press('Enter')
    page.wait_for_function('window.__player && window.__player.getIframe && window.__player.getPlayerState && window.__player.getIframe().isConnected', timeout=30000)
    if not args.live:
        page.wait_for_function('window.__player.ready === true')
    assert page.locator('iframe').evaluate('(e) => e.tabIndex') >= 0
    if args.live:
        frame = page.frame_locator('iframe')
        ad_seen = False
        skip = frame.locator('button.ytp-ad-skip-button, button.ytp-ad-skip-button-modern, button.ytp-skip-ad-button')
        for _ in range(30):
            ad_seen |= frame.locator('.html5-video-player.ad-showing, .html5-video-player.ad-interrupting').count() > 0
            if skip.count() and skip.first.is_visible():
                for _ in range(30):
                    page.keyboard.press('Tab')
                    if skip.first.evaluate('(e) => e === document.activeElement'):
                        page.keyboard.press('Enter')
                        page.wait_for_function('window.__player && window.__player.getVideoData().video_id === ITEMS[0].id', timeout=10000)
                        frame.locator('.html5-video-player:not(.ad-showing):not(.ad-interrupting)').wait_for(timeout=20000)
                        print('PASS keyboard Tab/Enter real YouTube skip button; ad exited')
                        break
                else:
                    raise AssertionError('Real Skip button not reachable by keyboard')
                break
            page.wait_for_timeout(500)
        else:
            print('LIVE overlay: no clickable skip observed; ad_seen=', ad_seen)
        # Require the expected song's non-ad content clock, not buffering or a later auto-skip.
        page.locator('#wake-controls').click()
        page.locator('#b-next').click()
        page.wait_for_function('index === 1 && window.__player && window.__player.getVideoData && window.__player.getVideoData().video_id === ITEMS[1].id && window.__player.getPlayerState() === 1 && window.__player.getCurrentTime() > 1', timeout=120000)
        before = page.evaluate('window.__player.getCurrentTime()')
        page.wait_for_function('(t) => index === 1 && window.__player.getPlayerState() === 1 && window.__player.getCurrentTime() > t + 1', arg=before, timeout=30000)
        page.evaluate('window.__player.seekTo(30, true)')
        page.wait_for_function('index === 1 && window.__player.getCurrentTime() >= 25 && window.__player.getPlayerState() === 1', timeout=30000)
        page.locator('#wake-controls').click()
        page.locator('#b-restart').click()
        page.wait_for_function('index === 1 && window.__player.getCurrentTime() < 10 && window.__player.getPlayerState() === 1', timeout=30000)
        print('PASS live expected video playback and seek/restart', before, page.evaluate('window.__player.getCurrentTime()'))
    else:
        # Start with the keyboard and traverse into the vendor document without
        # clicking or forcing iframe focus. This fails if onReady removes it.
        vendor = page.frame_locator('iframe').locator('#vendor')
        for _ in range(12):
            page.keyboard.press('Tab')
            if vendor.evaluate('(e) => e === document.activeElement'):
                page.keyboard.press('Enter')
                break
        else:
            raise AssertionError('Vendor prompt not reachable by Tab')
        assert vendor.inner_text() == 'clicked'
        print('PASS keyboard Tab/Enter vendor prompt')
        for button, target in [('b-next', 1), ('b-next', 2), ('b-prev', 1), ('b-restart', 1)]:
            page.locator('#wake-controls').click()
            page.locator('#'+button).click()
            print('button', button, 'index', page.evaluate('index'), 'expected', target, 'errors', errors, flush=True)
            page.wait_for_function('(i) => index === i', arg=target, timeout=5000)
            page.wait_for_function('!document.querySelector("#controls").classList.contains("show")', timeout=10000)
            page.wait_for_timeout(400)
        assert page.evaluate('window.__player.getCurrentTime()') == 0
        # Real browser click passes through to a cross-document vendor prompt.
        vendor = page.frame_locator('iframe').locator('#vendor')
        vendor.click()
        assert vendor.inner_text() == 'clicked'
        print('PASS mock fresh-idle buttons and iframe prompt')
        page.locator('#wake-controls').focus()
        page.keyboard.press('Space')
        assert page.locator('#controls').evaluate('(e)=>e.classList.contains("show")')
        page.keyboard.press('Tab')
        assert page.evaluate('document.activeElement.id') == 'b-restart'
        print('PASS keyboard wake and tab')
        page.set_viewport_size({'width': 390, 'height': 844})
        page.wait_for_timeout(5000)
        page.locator('#wake-controls').tap()
        page.locator('#b-next').tap()
        assert page.evaluate('index') == 2
        rect = page.locator('#controls').bounding_box()
        assert rect['x'] >= 0 and rect['x'] + rect['width'] <= 390
        print('PASS touch wake/next and narrow viewport')
    assert not errors, errors
    browser.close()
