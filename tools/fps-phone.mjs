// The frame pacing at a phone's size in real time (19dec): opens a level in headless Chromium at
// 390 x 844 (3 device pixels a CSS pixel by default, touch), lets it run on the wall clock (the page's
// own requestAnimationFrame, nothing faked; tools/frames.mjs drives the frames one by one instead),
// keeps every pad full of crew that can shoot (as tools/frames.mjs does, from a timer in the page, with
// an undo when out of room and the level again when it is cleared), and records the time between
// frames, from a frame callback of its own, for some seconds at zoom 1 and as long at the most zoom
// (crumble.setLens(lens.max)). It prints the median and 95th-percentile frame time, the frames a
// second, and how busy the crew were.
// Headless SwiftShader draws in software on a shared box: these numbers are the drawing's worst case,
// far slower than a phone's GPU; the JavaScript alone (tools/frames.mjs, "busy JS") is the part that
// stands for a phone's CPU.
// Run: node tools/fps-phone.mjs [level=20] [seconds=10] [device pixels=3]   (level as in ?level=, 20 the atom)
import { loadavg } from 'node:os';
import { chromium } from './playwright.mjs';
import { serve } from './serve.mjs';

const LEVEL = Number(process.argv[2] || 20), SECONDS = Number(process.argv[3] || 10), DPR = Number(process.argv[4] || 3);
const { url, close } = await serve();
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let bad = 0;
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: DPR, hasTouch: true, isMobile: true });
  page.on('pageerror', e => { console.log('page error:', e.message); bad++; });
  page.on('console', m => { if (m.type() === 'error') { console.log('console error:', m.text()); bad++; } });
  await page.addInitScript(() => {
    try { localStorage.setItem('crumble-crew.taught', '15'); } catch { /* none */ }
    window.__rec = null; // the frames' times while recording
    const loop = t => { if (window.__rec) window.__rec.push(t); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  });
  await page.goto(`${url}?level=${LEVEL}`);
  await page.waitForFunction(() => window.crumble && document.getElementById('loading').hidden && window.crumble.lens.cubePx > 0, null, { timeout: 120000, polling: 250 });
  await page.waitForTimeout(1500); // the sculpture lands
  // Keeps every pad taken with crew that can shoot now, never the last one (tools/frames.mjs), every
  // 100 ms: an undo when out of room, the level again from the start when it is cleared.
  await page.evaluate(() => {
    window.__busy = { sends: 0, undos: 0, again: 0, flying: 0, checks: 0 };
    let next = -1;
    setInterval(() => {
      const g = window.crumble, st = g.board, b = window.__busy;
      if (g.state === 'jam') { g.undo(); b.undos++; return; }
      if (g.state === 'won' || g.state === 'done') { g.start(g.level); b.again++; return; }
      b.flying += st.flying.length; b.checks++;
      for (let k = 0; k < 6 && g.state === 'play' && st.slots.includes(null); k++) {
        const lines = st.columns.map((c, i) => (c.length ? i : -1)).filter(i => i >= 0);
        if (st.columns.reduce((n, c) => n + c.length, 0) < 2) break;
        const r = (next = next + 1) % lines.length, order = [...lines.slice(r), ...lines.slice(0, r)];
        const pick = order.find(i => !st.columns[i][0].hidden && st.exposed[st.columns[i][0].color].size > 0);
        const line = pick ?? (st.flying.length ? undefined : order.find(i => !st.columns[i][0].hidden));
        if (line === undefined) break;
        g.send(line); b.sends++;
      }
    }, 100);
  });
  const stats = times => {
    const d = times.slice(1).map((t, k) => t - times[k]).sort((a, b) => a - b), at = q => d[Math.min(d.length - 1, Math.floor(q * d.length))] || 0;
    const span = (times[times.length - 1] - times[0]) / 1000;
    return `${d.length} frames: median ${at(0.5).toFixed(1)} ms, p95 ${at(0.95).toFixed(1)} ms, max ${at(1).toFixed(0)} ms, ${(d.length / Math.max(span, 1e-9)).toFixed(1)} frames a second`;
  };
  // `seconds` of frames at zoom `z` (after two to settle), and how busy the crew were meanwhile.
  async function run(label, z) {
    await page.evaluate(z => window.crumble.setLens(z === 'max' ? window.crumble.lens.max : z), z);
    await page.waitForTimeout(2000);
    const before = await page.evaluate(() => { window.__rec = []; const b = window.__busy; return { cleared: window.crumble.board.cleared, ...b }; });
    await page.waitForTimeout(SECONDS * 1000);
    const got = await page.evaluate(() => { const t = window.__rec; window.__rec = null; return { t, cleared: window.crumble.board.cleared, busy: window.__busy, lens: window.crumble.lens, state: window.crumble.state }; });
    const b = got.busy, checks = b.checks - before.checks;
    console.log(`${label} (zoom ${got.lens.zoom.toFixed(2)}, a cube ${got.lens.cubePx.toFixed(1)} px): ${stats(got.t)}`);
    console.log(`  crew: ${b.sends - before.sends} sends, ${Math.max(0, got.cleared - before.cleared)} cubes popped, ${(checks ? (b.flying - before.flying) / checks : 0).toFixed(1)} shots in the air on average, ${b.undos - before.undos} undos, ${b.again - before.again} restarts, ${got.state} at the end`);
  }
  console.log(`level ${LEVEL}, 390x844 at ${DPR}x, real time, headless SwiftShader; load average ${loadavg().map(x => x.toFixed(1)).join(' ')}`);
  await run('zoom 1  ', 1);
  await run('zoom max', 'max');
  console.log(`load average at the end ${loadavg().map(x => x.toFixed(1)).join(' ')}`);
} finally {
  await browser.close();
  await close();
}
if (bad) process.exitCode = 1;
