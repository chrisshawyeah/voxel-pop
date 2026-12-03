// Work item 3dec step 3: what makes a frame slow right after a send on a big level? The same page as
// phone-speed.mjs (iPhone size, the computer's GPU, the processor slowed RATE times), sends SENDS crew
// one every 1.5 s under Chrome's sampling profiler, and prints the functions with the most time of
// their own, and the slow frames (over 50 ms) and how long after a send they came.
//   node tools/phone-profile.mjs [level=20] [sends=8] [rate=4]
import { chromium } from './playwright.mjs';

const [LEVEL = 20, SENDS = 8, RATE = 4] = process.argv.slice(2).map(Number);
const url = process.env.URL || 'https://chrisshawyeah.github.io/voxel-pop/';
let browser;
try { browser = await chromium.launch({ headless: false }); } catch { browser = await chromium.launch(); }
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
await page.goto(`${url}?level=${LEVEL}`, { timeout: 120000 });
await page.waitForFunction(() => window.crumble && document.getElementById('loading').hidden, null, { timeout: 90000, polling: 250 });
const cdp = await ctx.newCDPSession(page);
await cdp.send('Emulation.setCPUThrottlingRate', { rate: RATE });
await page.evaluate(() => {
  window.__slow = []; window.__sent = []; let last = 0;
  const loop = t => { if (last && t - last > 50) window.__slow.push([Math.round(last), Math.round(t - last)]); last = t; requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
});
await page.waitForTimeout(2000);
await cdp.send('Profiler.enable');
await cdp.send('Profiler.setSamplingInterval', { interval: 500 });
await cdp.send('Profiler.start');
for (let k = 0; k < SENDS; k++) {
  await page.evaluate(() => {
    const g = window.crumble, st = g.board;
    if (g.state === 'jam') g.undo();
    if (g.state !== 'play' || !st.slots.includes(null)) return;
    const lines = st.columns.map((c, i) => (c.length ? i : -1)).filter(i => i >= 0);
    const pick = lines.find(i => st.exposed[st.columns[i][0].color].size > 0) ?? lines[0];
    if (pick === undefined) return;
    window.__sent.push(Math.round(performance.now()));
    g.send(pick);
  });
  await page.waitForTimeout(1500);
}
const { profile } = await cdp.send('Profiler.stop');
const self = new Map();
const byId = new Map(profile.nodes.map(n => [n.id, n]));
const dt = profile.timeDeltas;
profile.samples.forEach((id, i) => {
  const n = byId.get(id), f = n.callFrame;
  const key = `${f.functionName || '(anon)'} ${f.url.split('/').pop()}:${f.lineNumber + 1}`;
  self.set(key, (self.get(key) || 0) + (dt[i] || 0) / 1000);
});
// time with the function anywhere on the stack (each function counted once a sample)
const parent = new Map();
profile.nodes.forEach(n => (n.children || []).forEach(c => parent.set(c, n.id)));
const incl = new Map();
profile.samples.forEach((id, i) => {
  const seen = new Set();
  for (let x = id; x !== undefined; x = parent.get(x)) {
    const f = byId.get(x).callFrame;
    if (!/\.js$/.test(f.url)) continue;
    const key = `${f.functionName || '(anon)'} ${f.url.split('/').pop()}:${f.lineNumber + 1}`;
    if (seen.has(key)) continue; seen.add(key);
    incl.set(key, (incl.get(key) || 0) + (dt[i] || 0) / 1000);
  }
});
const total = [...self.values()].reduce((a, b) => a + b, 0);
const top = [...self.entries()].filter(([k]) => !/^\((idle|program|garbage collector)\)/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, 18);
const { slow, sent } = await page.evaluate(() => ({ slow: window.__slow, sent: window.__sent }));
const after = slow.map(([t, ms]) => { const s = sent.filter(x => x <= t).pop(); return `${ms}ms@+${s === undefined ? '?' : t - s}`; });
console.log(JSON.stringify({ rate: RATE, sends: sent.length, slow: after, gc: Math.round(self.get([...self.keys()].find(k => k.startsWith('(garbage collector)'))) || 0), totalMs: Math.round(total) }));
for (const [k, ms] of top) console.log(`${ms.toFixed(0).padStart(7)} ms  ${k}`);
console.log('-- with callees:');
for (const [k, ms] of [...incl.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30)) console.log(`${ms.toFixed(0).padStart(7)} ms  ${k}`);
await browser.close();
