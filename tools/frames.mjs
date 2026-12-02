// How long a frame takes on the biggest sculpture at a phone's size, with every effect busy: plays
// a level in headless Chromium at 390 x 844 (two device pixels a CSS pixel, as the game draws on a
// phone), its frames driven one by one (60 a second of game time, however slow the machine draws, as
// tools/soak.mjs does), keeps every pad full of crew that can shoot so the shots, pops, chips and
// combos run flat out, and times each frame twice: its JavaScript alone (the rules, the page, the 3D
// scene and the effects layer set up), and that plus waiting for both canvases to be drawn (WebGL's
// finish() and a read of one pixel of the effects canvas). It ends with the effects alive at the
// busiest frame, so a cap that stopped holding shows.
// Run: node tools/frames.mjs [level=20] [frames=900]
import { chromium } from './playwright.mjs';
import { serve } from './serve.mjs';

const LEVEL = Number(process.argv[2] || 20), FRAMES = Number(process.argv[3] || 900);
const { url, close } = await serve();
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let bad = 0;
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  page.on('pageerror', e => { console.log('page error:', e.message); bad++; });
  await page.addInitScript(() => {
    try { localStorage.setItem('crumble-crew.taught', '15'); } catch { /* none */ }
    const queue = [], wall = performance.now.bind(performance);
    let t = 0, base = 0;
    window.requestAnimationFrame = cb => { queue.push(cb); return queue.length; };
    window.cancelAnimationFrame = () => {};
    performance.now = () => (base || (base = wall())) + t;
    window.__js = []; window.__drawn = []; window.__peak = null;
    window.__frame = ms => {
      if (!base) base = wall();
      t += ms;
      const t0 = wall();
      for (const cb of queue.splice(0)) cb(base + t);
      const t1 = wall();
      const gl = document.getElementById('gl').getContext('webgl2') || document.getElementById('gl').getContext('webgl');
      gl?.finish();
      document.getElementById('fx').getContext('2d').getImageData(0, 0, 1, 1);
      window.__js.push(t1 - t0);
      window.__drawn.push(wall() - t0);
    };
  });
  await page.goto(`${url}?level=${LEVEL}`);
  await page.waitForFunction(() => window.crumble && document.getElementById('loading').hidden, null, { timeout: 120000, polling: 250 });
  // Keeps every pad taken with crew that can shoot now (any crew when none can), never the last one.
  const fill = () => page.evaluate(() => {
    const g = window.crumble, st = g.board;
    for (let k = 0; k < 6 && g.state === 'play' && st.slots.includes(null); k++) {
      const lines = st.columns.map((c, i) => (c.length ? i : -1)).filter(i => i >= 0);
      if (st.columns.reduce((n, c) => n + c.length, 0) < 2) break;
      const pick = lines.find(i => st.exposed[st.columns[i][0].color].size > 0) ?? lines[0];
      if (pick === undefined) break;
      g.send(pick);
    }
  });
  const alive = () => page.evaluate(() => window.crumble.held?.fx || window.crumble.effects || null);
  // The level's start: the sculpture lands (and whatever the start shows).
  await page.evaluate(() => { for (let k = 0; k < 90; k++) window.__frame(1000 / 60); });
  const start = await page.evaluate(() => ({ js: window.__js.splice(0), drawn: window.__drawn.splice(0) }));
  let peak = null, most = -1;
  for (let done = 0; done < FRAMES; done += 30) {
    await fill();
    if (await page.evaluate(() => window.crumble.state === 'jam')) await page.evaluate(() => window.crumble.undo());
    await page.evaluate(() => { for (let k = 0; k < 30; k++) window.__frame(1000 / 60); });
    const a = await alive();
    const n = a ? Object.values(a).reduce((s, v) => s + (typeof v === 'number' ? v : 0), 0) : 0;
    if (a && n > most) { most = n; peak = a; }
  }
  const play = await page.evaluate(() => ({ js: window.__js.splice(0), drawn: window.__drawn.splice(0), shots: window.crumble.board.cleared, state: window.crumble.state }));
  const stats = ms => {
    const s = ms.slice().sort((a, b) => a - b), at = q => s[Math.min(s.length - 1, Math.floor(q * s.length))] || 0;
    return `mean ${(s.reduce((a, b) => a + b, 0) / Math.max(1, s.length)).toFixed(2)} p50 ${at(0.5).toFixed(2)} p95 ${at(0.95).toFixed(2)} max ${at(1).toFixed(1)} ms`;
  };
  console.log(`level ${LEVEL}, 390x844 at 2x, ${play.js.length} busy frames (${play.shots} cubes popped, ${play.state})`);
  console.log(`  start JS    ${stats(start.js)}`);
  console.log(`  start drawn ${stats(start.drawn)}`);
  console.log(`  busy  JS    ${stats(play.js)}`);
  console.log(`  busy  drawn ${stats(play.drawn)}`);
  console.log(`  effects alive at the busiest check: ${peak ? JSON.stringify(peak) : 'not reported by this version'}`);
} finally {
  await browser.close();
  await close();
}
if (bad) process.exitCode = 1;
