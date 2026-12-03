// Work item 3dec step 3: does a big level play smoothly at a phone's speed? Opens the live game at an
// iPhone's size (390 x 844, three device pixels a CSS pixel) in Chromium with the computer's own GPU,
// slows its processor RATE times (Chrome's CPU throttling, 4 by default: about a phone's speed against
// an Apple-silicon Mac), goes to a level, sends a crew member every 1.2 s, and times the real frames
// (requestAnimationFrame to requestAnimationFrame, so drawing on the GPU is in it) for SECONDS.
//   node tools/phone-speed.mjs [level=20] [seconds=40] [rate=4]
import { chromium } from './playwright.mjs';

const [LEVEL = 20, SECONDS = 40, RATE = 4] = process.argv.slice(2).map(Number);
const url = process.env.URL || 'https://chrisshawyeah.github.io/voxel-pop/';
let browser, how = 'headed';
try { browser = await chromium.launch({ headless: false }); } catch { browser = await chromium.launch(); how = 'headless'; }
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message));
await page.goto(`${url}?level=${LEVEL}`, { timeout: 120000 });
await page.waitForFunction(() => window.crumble && document.getElementById('loading').hidden, null, { timeout: 90000, polling: 250 });
const gpu = await page.evaluate(() => {
  const c = document.createElement('canvas').getContext('webgl');
  const d = c && c.getExtension('WEBGL_debug_renderer_info');
  return d ? c.getParameter(d.UNMASKED_RENDERER_WEBGL) : 'unknown';
});
const cdp = await ctx.newCDPSession(page);
await cdp.send('Emulation.setCPUThrottlingRate', { rate: RATE });
await page.evaluate(() => {
  window.__iv = []; let last = 0;
  const loop = t => { if (last) window.__iv.push(t - last); last = t; requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
});
const t0 = Date.now();
let sends = 0;
while (Date.now() - t0 < SECONDS * 1000) {
  const ok = await page.evaluate(() => {
    const g = window.crumble, st = g.board;
    if (g.state !== 'play' || !st.slots.includes(null)) return false;
    const lines = st.columns.map((c, i) => (c.length ? i : -1)).filter(i => i >= 0);
    if (lines.length < 1 || st.columns.reduce((n, c) => n + c.length, 0) < 2) return false;
    const pick = lines.find(i => st.exposed[st.columns[i][0].color].size > 0) ?? lines[0];
    g.send(pick); return true;
  });
  if (ok) sends++;
  if (await page.evaluate(() => window.crumble.state === 'jam')) await page.evaluate(() => window.crumble.undo());
  await page.waitForTimeout(1200);
}
const r = await page.evaluate(() => {
  const v = window.__iv.slice(5).sort((a, b) => a - b), at = f => v[Math.min(v.length - 1, Math.floor(v.length * f))];
  const total = v.reduce((a, b) => a + b, 0);
  return { frames: v.length, fps: v.length / (total / 1000), p50: at(0.5), p95: at(0.95), p99: at(0.99), max: at(1),
    over33: v.filter(x => x > 34).length, over50: v.filter(x => x > 50).length, level: window.crumble.level + 1,
    cubes: window.crumble.board.total, state: window.crumble.state };
});
console.log(JSON.stringify({ how, gpu, rate: RATE, sends, ...r, errors: errors.slice(0, 3) }));
await browser.close();
