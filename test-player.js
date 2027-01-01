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
  if (!elements.has(id)) elements.set(id, {style:{}, classList:{add(){},remove(){}}, addEventListener(){}, appendChild(){}, innerHTML:'', textContent:''});
  return elements.get(id);
}
let intervals = new Map(), timeouts = [], nextId = 0;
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
const context = vm.createContext({console, document:{getElementById:element,createElement:()=>element('new'),addEventListener(){},head:{appendChild(){}}}, location:{protocol:'http:'}, YT:{Player:MockPlayer,PlayerState:{PLAYING:1,ENDED:0}}, setInterval(fn){let id=++nextId;intervals.set(id,fn);return id;},clearInterval(id){intervals.delete(id)},setTimeout(fn){timeouts.push(fn);return ++nextId},clearTimeout(){}});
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
p.time=273.468; tick(); assert.equal(run('index'),3); assert(p.destroyed);
let q=context.__player; q.ready(); assert.equal(q.volume,100); timeouts.forEach(fn=>fn()); assert(p.muted); assert(!q.muted);
q.volume=60; tick(); run('next()'); p=context.__player; p.ready(); assert.equal(p.volume,60);
p.duration=186; p.time=174; tick(); assert.equal(p.volume,60); p.time=179; tick(); assert.equal(p.volume,30);
p.time=183.5; tick(); assert.equal(p.volume,3); p.time=176; tick(); assert.equal(p.volume,48);
run('restart()'); tick(); assert.equal(p.volume,60); p.time=184; tick();
assert.equal(p.volume,0); assert(p.destroyed); assert.equal(run('index'),5);
q=context.__player; q.ready(); assert.equal(q.volume,60); q.duration=240; q.time=224; tick(); assert.equal(q.volume,60);
q.time=229.5; tick(); assert.equal(q.volume,30); q.time=234.5; tick(); assert.equal(q.volume,3);
q.time=235; tick(); assert.equal(q.volume,0); assert(q.destroyed); assert.equal(run('index'),6);
p=context.__player; p.ready(); assert.equal(p.volume,60);
p=mount(4); p.duration=186; p.time=179; tick(); assert.equal(p.volume,30); run('prev()'); q=context.__player; q.ready(); assert.equal(q.volume,60); run('next()'); p=context.__player; p.ready(); assert.equal(p.volume,60); p.time=184; tick(); assert.equal(p.volume,0); assert.equal(run('index'),5);
mount(ids.length-1); run('next()'); assert.equal(run('index'),1); assert.equal(run('ITEMS[index].id'), 'ifFovH-dhHw');
// Normal tracks must remember a return to the initial volume, even while paused.
p=mount(3); p.volume=100; tick(); p=mount(3); assert.equal(p.volume,100);
p.volume=60; tick(); p.pauseVideo(); tick();
p.volume=100; tick(); run('next()'); q=context.__player; q.ready(); assert.equal(q.volume,100);
// Fades are not operator changes; a paused fade and stale callbacks must not corrupt volume.
q.time=179; tick(); assert.equal(q.volume,50); q.pauseVideo(); tick(); assert.equal(q.volume,50);
run('next()'); p=context.__player; p.ready(); assert.equal(p.volume,100);
q.config.events.onReady({target:q}); q.config.events.onStateChange({target:q,data:0});
q.config.events.onError({target:q,data:150}); timeouts.forEach(fn=>fn());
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
  p.delayZero=true; p.trace=[]; p.time=end; tick();
  const expected=changed ? 90 : 60;
  q=context.__player; q.ready();
  try {
    assert(Math.abs(q.volume-expected) < 1e-8, `next volume ${q.volume}, expected ${expected}`);
    assert.deepEqual(p.trace, [['read', changed ? 4.5 : 3], ['set', 0]]);
    assert(p.destroyed); assert.equal(run('index'),i+1);
    console.log(`PASS: delayed zero fade ${i}, ${changed ? 'last-tick change' : 'unchanged'} baseline ${expected}`);
  } catch (error) { failures.push(`fade ${i}, ${changed ? 'changed' : 'unchanged'}: ${error.message}`); }
}
if (failures.length) { console.error(failures.join('\n')); process.exitCode=1; }
else console.log('PASS: playlist, fades, bounds, pause, seeks, restart, skip/prev, volume round-trip, callbacks, normal end, loop');
