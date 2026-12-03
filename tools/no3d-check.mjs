// 16dec: a browser that cannot start 3D drawing (WebGL off) gets a plain message in the sculpture's
// place, not a blank game, and the failure still reaches GlitchTip. Chromium is started with WebGL
// switched off; GlitchTip's address is caught here, so nothing leaves this computer.
// Run: node tools/no3d-check.mjs
import { chromium } from './playwright.mjs';
import { serve } from './serve.mjs';

const { url, close } = await serve();
const browser = await chromium.launch({ args: ['--disable-webgl', '--disable-webgl2', '--disable-3d-apis'] });
let bad = 0;
const ok = (c, what) => { console.log(c ? 'ok ' : 'BAD', what); if (!c) bad++; };

try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const sent = [];
  // A build mark like the live game's: js/report.js sends nothing from a "dev" build.
  await page.route(u => u.pathname === '/voxel-pop/' || u.pathname === '/voxel-pop/index.html', async route => {
    const r = await route.fetch();
    await route.fulfill({ response: r, body: (await r.text()).replace('name="build" content="dev"', 'name="build" content="test123"') });
  });
  await page.route(u => u.hostname.endsWith('.ts.net'), route => { sent.push(route.request().postData() || ''); return route.fulfill({ status: 200, body: '{}' }); });
  await page.goto(`${url}?level=1`);
  const words = await page.waitForFunction(() => {
    const w = document.getElementById('loading-words')?.textContent || '';
    return /3D/.test(w) ? w : null;
  }, null, { timeout: 60000, polling: 250 }).then(h => h.jsonValue(), () => null);
  ok(!!words, `the player is told 3D cannot start: "${words}"`);
  ok(await page.evaluate(() => !document.getElementById('loading').hidden), 'the message stays on the screen');
  const box = await page.evaluate(() => { const b = document.querySelector('#loading .shape').getBoundingClientRect(), t = document.getElementById('loading-words').getBoundingClientRect(); return { b: [b.top, b.bottom], t: [t.top, t.bottom] }; });
  ok(box.t[0] >= box.b[0] && box.t[1] <= box.b[1], `the message fits in its box on a phone (text ${box.t.map(Math.round)}, box ${box.b.map(Math.round)})`);
  ok(await page.evaluate(() => document.querySelectorAll('.pad').length > 0 || !!document.querySelector('#pads, .pads')), 'the rest of the game (the pads) is still drawn');
  await page.waitForTimeout(3000); // js/report.js loads after the page and sends what it heard
  ok(sent.some(b => /WebGL|webgl|context/i.test(b)), `the failure is sent to GlitchTip (${sent.length} sent)`);
} finally {
  await browser.close();
  await close();
}
console.log(bad ? `${bad} BAD` : 'all ok');
process.exit(bad ? 1 : 0);
