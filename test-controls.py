"""Run: python3 test-controls.py [--live]. Browser test; --live uses YouTube."""
import pathlib
import sys
from playwright.sync_api import sync_playwright

html = pathlib.Path(__file__).with_name('index.html').read_text()
live = '--live' in sys.argv
url = 'https://mrcriter.github.io/ff-worship-player/'
mock = '''
window.YT = {PlayerState:{PLAYING:1, ENDED:0}, Player: class {
 constructor(id, config) {
  this.config=config; this.time=30; this.state=1;
  const frame=document.createElement('iframe'); frame.src='https://example.com/';
  document.getElementById(id).replaceWith(frame); this.frame=frame;
  setTimeout(()=>config.events.onReady({target:this}),0);
 }
 getIframe(){return this.frame} playVideo(){this.state=1} pauseVideo(){this.state=2}
 getPlayerState(){return this.state} getDuration(){return 300} getCurrentTime(){return this.time}
 seekTo(t){this.time=t} setVolume(){} getVolume(){return 100} unMute(){} destroy(){this.frame.remove()}
 unloadModule(){} setOption(){} getOption(){return {}}
}};
'''
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', headless=True, args=['--no-sandbox'])
    page = browser.new_page(viewport={'width': 1280, 'height': 720})
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.route(url, lambda route: route.fulfill(status=200, content_type='text/html', body=html))
    if not live:
        page.add_init_script(mock)
        page.route('https://example.com/**', lambda route: route.fulfill(status=200, content_type='text/html', body='<html><body>frame</body></html>'))
    page.goto(url, wait_until='domcontentloaded')
    page.locator('#start').click()
    page.wait_for_function('window.__player && window.__player.getIframe && window.__player.getIframe()')
    page.wait_for_timeout(6000)
    assert not page.locator('#controls').evaluate('(e)=>e.classList.contains("show")')
    frame = page.locator('iframe')
    assert frame.evaluate('(e)=>e.tabIndex') == -1
    # Move inside the video after the idle timeout, then use the real buttons.
    page.mouse.move(300, 250)
    assert page.locator('#controls').evaluate('(e)=>e.classList.contains("show")')
    page.locator('#b-next').click()
    page.wait_for_function('index === 1')
    page.locator('#b-next').click()
    page.wait_for_function('index === 2')
    page.locator('#b-prev').click()
    page.wait_for_function('index === 1')
    page.wait_for_function('window.__player && typeof window.__player.seekTo === "function"')
    if not live:
        page.locator('#b-restart').click()
        assert page.evaluate('window.__player.getCurrentTime()') == 0
    else:
        page.locator('#b-restart').click()
    page.mouse.click(350, 250)
    assert page.evaluate('document.activeElement.id') == 'stage'
    page.keyboard.press('ArrowRight')
    page.wait_for_function('index === 2')
    assert not errors, errors
    page.wait_for_function('window.__player && typeof window.__player.getPlayerState === "function"')
    if live:
        print('YouTube state:', page.evaluate('window.__player.getPlayerState()'))
    print('PASS:', 'live YouTube iframe' if live else 'mock YouTube', 'idle wake, next, previous, restart click, keyboard after stage click')
    browser.close()
