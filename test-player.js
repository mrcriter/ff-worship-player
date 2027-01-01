// Run with: node test-player.js. Executes the actual inline player script with a mock YouTube API.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
// PRIOR_HEAD runs this same suite against the exact committed pre-repair script.
const html = process.env.PRIOR_HEAD
  ? require('node:child_process').execFileSync('git', ['show', process.env.PRIOR_HEAD + ':index.html'], {cwd:__dirname, encoding:'utf8'})
  : fs.readFileSync(__dirname + '/index.html', 'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const elements = new Map();
function element(id) {
  if (!elements.has(id)) { const classes=new Set(), listeners={}; elements.set(id, {style:{}, listeners, classList:{add(...c){c.forEach(x=>classes.add(x))},remove(...c){c.forEach(x=>classes.delete(x))},contains(c){return classes.has(c)}}, addEventListener(e,fn){listeners[e]=fn}, appendChild(){}, innerHTML:'', textContent:''}); }
  return elements.get(id);
}
let intervals = new Map(), timeouts = [], nextId = 0, now = 0;
function advance(ms) { const end=now+ms; while (true) { const pending=timeouts.filter(t=>!t.cancelled && t.at<=end).sort((a,b)=>a.at-b.at)[0]; if (!pending) break; pending.cancelled=true; now=pending.at; pending.fn(); } now=end; }
class MockPlayer {
  constructor(id, config) { this.config=config; this.time=0; this.duration=300; this.volume=100; this.state=1; this.muted=true; }
  getIframe() { return this.iframe ||= {}; }
  ready() { this.config.events.onReady({target:this}); assert.notEqual(this.getIframe().tabIndex, -1); }
  playVideo() { this.state=1; } pauseVideo() { this.state=2; } unMute() { this.muted=false; }
  getPlayerState() { return this.state; } getDuration() { return this.duration; } getCurrentTime() { return this.time; }
  getVolume() { if (this.trace) this.trace.push(['read', this.volume]); return this.volume; }
  setVolume(v) { assert(v >= 0 && v <= 100); if (this.trace) this.trace.push(['set', v]); if (!(this.delayZero && v === 0)) this.volume=v; }
  seekTo(t) { this.time=t; } destroy() { this.destroyed=true; } unloadModule() {} setOption() {} getOption() { return {}; }
}
const context = vm.createContext({console, document:{body:element('body'),getElementById:element,createElement:()=>element('new'),addEventListener(){},head:{appendChild(){}}}, location:{protocol:'http:'}, YT:{Player:MockPlayer,PlayerState:{PLAYING:1,ENDED:0}}, setInterval(fn){let id=++nextId;intervals.set(id,fn);return id;},clearInterval(id){intervals.delete(id)},setTimeout(fn,ms=0){const t={id:++nextId,fn,at:now+ms,cancelled:false};timeouts.push(t);return t.id},clearTimeout(id){const t=timeouts.find(x=>x.id===id);if(t)t.cancelled=true}});
context.window=context;
vm.runInContext(script, context);
const run = s => vm.runInContext(s,context);
function mount(i) { run(`mount(${i})`); const p=context.__player; p.ready(); return p; }
function tick() { for (const fn of [...intervals.values()]) fn(); }
const ids = Array.from(run('ITEMS.map(i => i.id)'));
assert.equal(ids[0], '1VMI7nffU-Q'); assert.equal(run('ITEMS[0].once'), true); assert.equal(ids[1], 'ifFovH-dhHw'); assert.equal(ids.filter(x=>x==='ifFovH-dhHw').length,1); assert.equal(run('ITEMS[2].fade'), undefined);
assert.deepEqual(ids.slice(2), ['UgWahIiG_bY','U_flY5MIoLM','AhLjRpLwlHg','0_q3xdddl0E','zhmwQwXCK0o','ZvotrMIdTQw','q6-FalGV_l4','HSedYlGfBV8','-f4MUUMWMV4','xhYboRutSGY','Rv55qS7v2-c','rrVPo6dO2e8','3zARVp3420I']);
let p=mount(2); p.duration=275.468; p.time=268; tick(); assert.equal(p.volume,100); p.time=271.5; tick(); assert.equal(p.volume,100);
p.pauseVideo(); tick(); assert.equal(p.volume,100); p.time=273; tick(); assert.equal(run('index'),2);
p.time=273.468; tick(); advance(10000); assert.equal(run('index'),3); assert(p.destroyed);
let q=context.__player; q.ready(); assert.equal(q.volume,100); advance(900); assert(p.muted); assert(!q.muted);
q.volume=60; tick(); run('next()'); p=context.__player; p.ready(); assert.equal(p.volume,60);
p.duration=186; p.time=174; tick(); assert.equal(p.volume,60); p.time=179; tick(); assert.equal(p.volume,30);
p.time=183.5; tick(); assert.equal(p.volume,3); p.time=176; tick(); assert.equal(p.volume,48);
run('restart()'); tick(); assert.equal(p.volume,60); p.time=184; tick(); advance(10000);
assert.equal(p.volume,0); assert(p.destroyed); assert.equal(run('index'),5);
q=context.__player; q.ready(); assert.equal(q.volume,60); q.duration=240; q.time=224; tick(); assert.equal(q.volume,60);
q.time=229.5; tick(); assert.equal(q.volume,30); q.time=234.5; tick(); assert.equal(q.volume,3);
q.time=235; tick(); advance(10000); assert.equal(q.volume,0); assert(q.destroyed); assert.equal(run('index'),6);
p=context.__player; p.ready(); assert.equal(p.volume,60);
p=mount(4); p.duration=186; p.time=179; tick(); assert.equal(p.volume,30); run('prev()'); q=context.__player; q.ready(); assert.equal(q.volume,60); run('next()'); p=context.__player; p.ready(); assert.equal(p.volume,60); p.time=184; tick(); advance(10000); assert.equal(p.volume,0); assert.equal(run('index'),5);
mount(ids.length-1); run('next()'); assert.equal(run('index'),1); assert.equal(run('ITEMS[index].id'), 'ifFovH-dhHw');
// Normal tracks must remember a return to the initial volume, even while paused.
p=mount(3); p.volume=100; tick(); p=mount(3); assert.equal(p.volume,100);
p.volume=60; tick(); p.pauseVideo(); tick();
p.volume=100; tick(); run('next()'); q=context.__player; q.ready(); assert.equal(q.volume,100);
// Fades are not operator changes; a paused fade and stale callbacks must not corrupt volume.
q.time=179; tick(); assert.equal(q.volume,50); q.pauseVideo(); tick(); assert.equal(q.volume,50);
run('next()'); p=context.__player; p.ready(); assert.equal(p.volume,100);
q.config.events.onReady({target:q}); q.config.events.onStateChange({target:q,data:0});
q.config.events.onError({target:q,data:150}); advance(900);
assert.equal(context.__player,p); assert.equal(p.volume,100); assert.equal(run('index'),5);
// A user change during a fade is converted back to the unfaded volume.
p=mount(4); p.time=179; tick(); p.volume=30; tick(); assert.equal(p.volume,30);
run('next()'); q=context.__player; q.ready(); assert.equal(q.volume,60);
// Model iframe cached readback: the last fade command is visible, but zero is
// only queued when teardown reads. Exercise both endings and a last-tick change.
const failures = [];
for (const i of [4, 5]) for (const changed of [false, true]) {
  p=mount(3); p.volume=60; tick(); p=mount(i);
  const [start, end] = Array.from(run(`ITEMS[${i}].fade`));
  p.time=end-(end-start)*0.05; tick(); assert.equal(p.volume,3);
  if (changed) p.volume=4.5; // 90 at the current 0.05 fade factor
  p.delayZero=true; p.trace=[]; p.time=end; tick(); advance(10000);
  const expected=changed ? 90 : 60;
  q=context.__player; q.ready();
  try {
    assert(Math.abs(q.volume-expected) < 1e-8, `next volume ${q.volume}, expected ${expected}`);
    assert.deepEqual(p.trace, [['read', changed ? 4.5 : 3], ['set', 0]]);
    assert(p.destroyed); assert.equal(run('index'),i+1);
    console.log(`PASS: delayed zero fade ${i}, ${changed ? 'last-tick change' : 'unchanged'} baseline ${expected}`);
  } catch (error) { failures.push(`fade ${i}, ${changed ? 'changed' : 'unchanged'}: ${error.message}`); }
}
// Automatic paths are black until the exact boundary; stale events cannot advance.
for (const kind of ['ended','near','fade','loop']) {
  const i=kind==='fade'?4:kind==='loop'?ids.length-1:2;
  p=mount(i); const oldTick=[...intervals.values()][0];
  if (kind==='ended' || kind==='loop') p.config.events.onStateChange({target:p,data:0});
  else { p.time=kind==='fade'?184:299; tick(); }
  assert(p.destroyed); assert.equal(context.__player,null); assert.equal(run('index'),i);
  assert(element('body').classList.contains('gap'));
  assert(!element('hud').classList.contains('show'));
  assert(!element('controls').classList.contains('show'));
  p.config.events.onStateChange({target:p,data:0}); p.config.events.onError({target:p,data:150}); oldTick();
  advance(9999); assert.equal(context.__player,null);
  advance(1); assert.equal(run('index'),kind==='loop'?1:i+1);
  assert(!element('body').classList.contains('gap')); assert(context.__player);
}
// Passive wake is ignored; a stage click deliberately reveals controls.
p=mount(2); p.config.events.onStateChange({target:p,data:0}); run('wake()');
assert(!element('controls').classList.contains('show'));
element('stage').listeners.click(); assert(element('body').classList.contains('gap-revealed'));
assert(element('controls').classList.contains('show'));
// Timed completions must reveal Play, and that control must advance immediately.
for (const kind of ['near', 'fade']) {
  const i=kind==='fade'?4:2;
  p=mount(i); p.config.events.onStateChange({target:p,data:1});
  assert.equal(element('t-pause').textContent, 'Pause');
  p.time=kind==='fade'?184:299; tick();
  element('stage').listeners.click();
  try {
    assert(element('controls').classList.contains('show'));
    assert.equal(element('t-pause').textContent, 'Play');
    assert.equal(element('i-pause').style.display, 'none');
    assert.equal(element('i-play').style.display, '');
    console.log(`PASS: ${kind} completion reveals Play label and icon`);
  } catch (error) { failures.push(`${kind} completion Play UI: ${error.message}`); }
  element('b-pause').listeners.click({stopPropagation(){}});
  assert.equal(run('index'),i+1); assert(context.__player);
}
// Manual next, previous, restart and play cancel the pending automatic timer.
for (const [action,want] of [['next()',3],['prev()',1],['restart()',2],['togglePlay()',3]]) {
  p=mount(2); p.config.events.onStateChange({target:p,data:0});
  const stale=timeouts.find(t=>!t.cancelled && t.at===now+10000).fn;
  run(action); q=context.__player; assert(q); assert.equal(run('index'),want);
  stale(); advance(10000); assert.equal(context.__player,q); assert.equal(run('index'),want);
}
p=mount(2); p.config.events.onError({target:p,data:150}); assert(p.destroyed); assert.equal(run('index'),3); assert(context.__player);
console.log('PASS: 10000ms completion paths, loop, stale callbacks and timers, manual bypass, reveal, error');
if (failures.length) { console.error(failures.join('\n')); process.exitCode=1; }
else console.log('PASS: playlist, fades, bounds, pause, seeks, restart, skip/prev, volume round-trip, callbacks, normal end, loop');
