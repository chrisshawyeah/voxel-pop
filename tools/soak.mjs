// A long session in headless Chromium at a phone's size (Chris, 7dec: "at one point it started
// slowing down. fixed by restarting"): plays levels one after another with sends, undos, restarts,
// the arrows to the next level and back, and the page hidden and shown, and after each round says
// what the page holds after a garbage collection: the JS heap, DOM nodes and listeners (Chromium's
// own counters), timers still set, three.js's geometries, textures and programs, the levels kept in
// memory and their undo copies, the effects alive; and the JS time of a frame.
// Frames are driven one by one (60 a second of game time), so a slow machine plays the same game.
// Run: node tools/soak.mjs [rounds=8] [first level=4]   (PROFILE=1 also prints the heaviest functions;
// TAUGHT=1 plays as someone who has held a front, so the marks under the fronts are off). Exits 1
// when the page threw, or the level being played stopped ticking.
import { chromium } from './playwright.mjs';
import { serve } from './serve.mjs';

const ROUNDS = Number(process.argv[2] || 8), FIRST = Number(process.argv[3] || 4);

const { url, close } = await serve();
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-precise-memory-info'] });
const rows = [];
let bad = 0, stalled = 0;
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.on('pageerror', e => { console.log('page error:', e.message); bad++; });
  // TAUGHT=1: a player who has held a front once, so from level 4 the marks are off and the fronts'
  // spoken names are worked out twice a second instead of every tick (js/main.js labelFronts).
  if (process.env.TAUGHT) await page.addInitScript(() => { try { localStorage.setItem('crumble-crew.taught', '15'); } catch { /* none */ } });
  await page.addInitScript(() => {
    // Frames on demand, each timed (the JS of one frame: rules, page, 3D, effects). The page's
    // performance.now() keeps the frames' time too, so what the game does at most twice a second
    // (js/main.js labelFronts) runs twice a second of game time on any machine; the timing is wall time.
    const queue = [], wall = performance.now.bind(performance);
    let t = 0, base = 0;
    window.requestAnimationFrame = cb => { queue.push(cb); return queue.length; };
    window.cancelAnimationFrame = () => {};
    performance.now = () => (base || (base = wall())) + t;
    window.__ms = [];
    window.__frame = ms => {
      if (!base) base = wall();
      t += ms;
      const t0 = wall();
      for (const cb of queue.splice(0)) cb(base + t);
      window.__ms.push(wall() - t0);
    };
    // Timers still set.
    const live = new Set(), st = window.setTimeout.bind(window), ct = window.clearTimeout.bind(window);
    const si = window.setInterval.bind(window), ci = window.clearInterval.bind(window);
    window.setTimeout = (fn, ms, ...a) => { const id = st((...b) => { live.delete(id); if (typeof fn === 'function') fn(...b); }, ms, ...a); live.add(id); return id; };
    window.clearTimeout = id => { live.delete(id); ct(id); };
    window.setInterval = (fn, ms, ...a) => { const id = si(fn, ms, ...a); live.add(id); return id; };
    window.clearInterval = id => { live.delete(id); ci(id); };
    window.__timers = () => live.size;
  });
  const cdp = await page.context().newCDPSession(page);
  await page.goto(`${url}?level=${FIRST}`);
  await page.waitForFunction(() => window.crumble && document.getElementById('loading').hidden, null, { timeout: 60000, polling: 250 });
  // Frames, counted as stalled when a level being played did not tick in them: a page over the game
  // (the level page) stops it, and the soak would go on measuring an idle page.
  const run = async frames => {
    const ticked = await page.evaluate(f => {
      const g = window.crumble, from = g.state === 'play' ? g.board.tick : -1;
      for (let k = 0; k < f; k++) window.__frame(1000 / 60);
      return from < 0 || g.board.tick !== from;
    }, frames);
    if (!ticked) { console.log(`the level stopped ticking (level ${await page.evaluate(() => window.crumble.level + 1)})`); stalled++; }
  };
  // One send: a front that can shoot now, else any. Never the last crew member: a won level moves on
  // by itself after 2.4 s of wall time (js/main.js win()), and the rounds must stay on their two levels.
  const send = () => page.evaluate(() => {
    const g = window.crumble, st = g.board;
    if (g.state !== 'play' || !st.slots.includes(null) || st.columns.reduce((n, c) => n + c.length, 0) < 2) return false;
    const lines = st.columns.map((c, i) => (c.length ? i : -1)).filter(i => i >= 0);
    const pick = lines.find(i => st.exposed[st.columns[i][0].color].size > 0) ?? lines[0];
    if (pick === undefined) return false;
    g.send(pick);
    return true;
  });
  const press = id => page.evaluate(i => document.getElementById(i).click(), id); // the top bar's buttons
  const hideShow = () => page.evaluate(() => {
    for (const v of ['hidden', 'visible']) {
      Object.defineProperty(document, 'visibilityState', { value: v, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    }
  });
  const sample = async (round, what) => {
    await cdp.send('HeapProfiler.collectGarbage');
    const dom = await cdp.send('Memory.getDOMCounters');
    const info = await page.evaluate(() => {
      const ms = window.__ms.splice(0).sort((a, b) => a - b);
      const at = q => (ms.length ? ms[Math.min(ms.length - 1, Math.floor(q * ms.length))] : 0);
      return { heap: performance.memory.usedJSHeapSize, held: window.crumble.held, timers: window.__timers(), frames: ms.length, mean: ms.reduce((a, b) => a + b, 0) / Math.max(1, ms.length), p95: at(0.95), max: at(1), level: window.crumble.level + 1, state: window.crumble.state };
    });
    rows.push({ round, what, ...info, nodes: dom.nodes, listeners: dom.jsEventListeners });
    const h = info.held || { fx: {} }; // an older game has no window.crumble.held
    console.log(`round ${round} ${what.padEnd(8)} level ${String(info.level).padStart(2)} ${info.state.padEnd(4)} heap ${(info.heap / 1e6).toFixed(1)} MB, nodes ${dom.nodes}, listeners ${dom.jsEventListeners}, timers ${info.timers}, gl ${h.gl ? `${h.gl.geometries}g ${h.gl.textures}t ${h.gl.programs}p ${h.gl.calls} calls` : '-'}, kept ${h.kept}, undo copies ${h.before}, views ${h.views}, fx ${h.fx.shots}/${h.fx.rings}/${h.fx.confetti}/${h.fx.flashes}, frame JS mean ${info.mean.toFixed(2)} ms p95 ${info.p95.toFixed(2)} max ${info.max.toFixed(1)} (${info.frames} frames)`);
  };
  await run(30);
  await sample(0, 'start');
  // PROFILE=1: a CPU profile of the first two rounds, its heaviest functions by their own time.
  if (process.env.PROFILE) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 500 }); await cdp.send('Profiler.start'); }
  for (let round = 1; round <= ROUNDS; round++) {
    // A level played a while: sends as pads free, an undo every fourth send, the page hidden and
    // shown once, a restart once, and out to the next level and back.
    for (let k = 0; k < 24; k++) {
      await send();
      await run(40);
      if (k % 4 === 3) await page.evaluate(() => window.crumble.undo());
      if (k === 10) await hideShow();
      if (k === 14) { await press('next'); await run(30); await send(); await run(30); await press('prev'); await run(30); }
      if (k === 18 && round % 2) { await press('again'); await press('restart'); } // The level's name opens the level page, which stops the game; its Restart closes it.
      if (await page.evaluate(() => window.crumble.state === 'jam')) await page.evaluate(() => window.crumble.undo());
    }
    await sample(round, 'played');
    if (process.env.PROFILE && round === Math.min(2, ROUNDS)) { // With fewer than two rounds, it is printed after the last one.
      const { profile } = await cdp.send('Profiler.stop');
      const self = new Map(), dt = new Map();
      for (let k = 0; k < profile.samples.length; k++) dt.set(profile.samples[k], (dt.get(profile.samples[k]) || 0) + (profile.timeDeltas[k] || 0));
      for (const n of profile.nodes) {
        const f = n.callFrame, key = `${f.functionName || '(anonymous)'} ${f.url.split('/').slice(-2).join('/')}:${f.lineNumber + 1}`;
        self.set(key, (self.get(key) || 0) + (dt.get(n.id) || 0));
      }
      const total = [...self.values()].reduce((a, b) => a + b, 0);
      console.log('heaviest by own time:');
      for (const [k, us] of [...self].sort((a, b) => b[1] - a[1]).slice(0, 18)) console.log(`  ${(us / 1000).toFixed(0).padStart(6)} ms ${(100 * us / total).toFixed(1).padStart(5)}%  ${k}`);
    }
    // On to the other of two levels, left half-played (kept in memory and storage): the rounds go
    // back and forth between them, so round 3 plays what round 1 played, and anything that grows
    // between them is held, not new.
    await press(round % 2 ? 'next' : 'prev');
    await run(60);
  }
} finally {
  await browser.close();
  await close();
}
const first = rows.find(r => r.round === 1), last = rows[rows.length - 1];
if (first && last) console.log(`heap ${(first.heap / 1e6).toFixed(1)} -> ${(last.heap / 1e6).toFixed(1)} MB, nodes ${first.nodes} -> ${last.nodes}, listeners ${first.listeners} -> ${last.listeners}, timers ${first.timers} -> ${last.timers}, frame JS mean ${first.mean.toFixed(2)} -> ${last.mean.toFixed(2)} ms`);
if (bad || stalled) process.exitCode = 1;
