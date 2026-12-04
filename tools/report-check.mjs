// The error reporter (js/report.js) in a real browser: it loads only after the page has (the first
// screen never waits for it), sends an error from before it arrived and after, a promise nobody
// caught, and "slow" once frames stay slow, each with the build and the level and nothing about the
// player, never more than its limit, and nothing it does throws into the game, not even with
// GlitchTip unreachable. GlitchTip's address is caught here: nothing leaves this computer.
// Run: node tools/report-check.mjs
import { chromium } from './playwright.mjs';
import { serve } from './serve.mjs';

const { url, close } = await serve();
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let bad = 0;
const ok = (c, what) => { console.log(c ? 'ok ' : 'BAD', what); if (!c) bad++; };

async function open(opts = {}) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const s = { sent: [], order: [], errors: [] };
  // This browser is driven by a script (navigator.webdriver), which the reporter ignores unless a check
  // asks for it, as here; opts.asPlayer leaves the ask out.
  if (!opts.asPlayer) await page.addInitScript(() => { globalThis.__reportDev = true; });
  if (opts.plays) await page.addInitScript(() => { globalThis.__playsDev = true; });
  page.on('pageerror', e => s.errors.push(e.message));
  page.on('request', r => s.order.push(new URL(r.url()).pathname));
  // The live game's build mark, and an error thrown before js/report.js can arrive.
  await page.route(u => u.pathname === '/voxel-pop/' || u.pathname === '/voxel-pop/index.html', async route => {
    const r = await route.fetch();
    let html = (await r.text()).replace('name="build" content="dev"', 'name="build" content="test123"');
    if (opts.early) html = html.replace('<script type="module" src="js/main.js"></script>', '<script>setTimeout(function () { throw new Error("thrown before the reporter"); }, 0);</script>\n<script type="module" src="js/main.js"></script>');
    await route.fulfill({ response: r, body: html });
  });
  // A script file of the page's own that throws, so the error has a real stack, from one place.
  await page.route(u => u.pathname === '/voxel-pop/js/boom.js', route => route.fulfill({ contentType: 'text/javascript', body: 'export function boom(m) {\n  setTimeout(() => { throw new TypeError(m); }, 0);\n}\n' }));
  await page.route(u => u.hostname.endsWith('.ts.net'), async route => {
    const r = route.request();
    s.sent.push({ url: r.url(), body: r.postData() || '', type: r.headers()['content-type'] });
    if (opts.unreachable) return route.abort('connectionrefused');
    return route.fulfill({ status: 200, body: '{}' });
  });
  await page.goto(`${url}?level=7`);
  await page.waitForFunction(() => window.crumble && document.getElementById('loading').hidden, null, { timeout: 60000, polling: 250 });
  await page.waitForTimeout(500);
  return { page, s };
}
const events = s => s.sent.map(x => { const lines = x.body.trim().split('\n'); return { head: JSON.parse(lines[0]), item: JSON.parse(lines[1]), ev: JSON.parse(lines[2]), url: x.url, type: x.type }; });

try {
  {
    const { page, s } = await open({ early: true });
    const iReport = s.order.indexOf('/voxel-pop/js/report.js'), iMain = s.order.indexOf('/voxel-pop/js/main.js'), iThree = s.order.indexOf('/voxel-pop/vendor/three.module.js');
    // js/main.js asks for the 3D library as it runs, before the page's load, and the reporter comes
    // only after the load: fetched before the 3D library, it would hold up the first screen.
    ok(iMain >= 0 && iThree > iMain && iReport > iThree, `the reporter is fetched after the game's own scripts and the 3D library (main ${iMain}, reporter ${iReport}, 3D ${iThree})`);
    await page.evaluate(async () => { (await import('/voxel-pop/js/boom.js')).boom('a thrown error after'); Promise.reject(new Error('a promise nobody caught')); });
    await page.waitForTimeout(400);
    await page.evaluate(async () => { const { boom } = await import('/voxel-pop/js/boom.js'); for (let k = 0; k < 3; k++) boom('a thrown error after'); }); // the same again: sent once
    await page.waitForTimeout(400);
    const got = events(s);
    const kinds = got.map(e => e.ev.exception?.values?.[0]?.value);
    ok(kinds.includes('thrown before the reporter'), 'an error from before the reporter arrived is sent');
    ok(kinds.includes('a thrown error after') && kinds.filter(k => k === 'a thrown error after').length === 1, 'an error after it is sent, once however often it comes');
    ok(kinds.includes('a promise nobody caught'), 'a promise nobody caught is sent');
    const e = got.find(x => x.ev.exception?.values?.[0]?.value === 'a thrown error after');
    ok(e && e.ev.release === 'test123' && e.ev.tags.level === '7' && e.ev.tags.build === 'test123', 'it carries the build and the level');
    const top = e && e.ev.exception.values[0].stacktrace.frames.at(-1);
    ok(e && e.ev.exception.values[0].type === 'TypeError' && top && top.filename === '/voxel-pop/js/boom.js' && top.lineno === 2, `it carries the error and its stack, the file as the game names it (${JSON.stringify(top)})`);
    ok(e && /\/api\/86\/envelope\/\?sentry_key=[0-9a-f]{32}&sentry_version=7/.test(e.url) && e.item.type === 'event' && e.head.event_id === e.ev.event_id, 'as a GlitchTip envelope for project 86');
    ok(e && /^text\/plain/.test(e.type), 'as plain text, so the browser sends it without asking first (no preflight)');
    const all = JSON.stringify(got.map(x => x.ev));
    ok(!/localStorage|crumble-crew\.|"user"|"ip_address"|cookie/i.test(all) && got.every(x => !('user' in x.ev) && !x.ev.request.url.includes('?')), 'nothing about the player: no storage, no user, no address query');
    // Slow: frames 80 ms apart for 8 seconds (the page's own frames, kept busy).
    await page.evaluate(() => new Promise(done => {
      const end = performance.now() + 10000;
      const busy = () => { const t = performance.now() + 75; while (performance.now() < t) { /* a slow phone */ } if (performance.now() < end) requestAnimationFrame(busy); else done(); };
      requestAnimationFrame(busy);
    }));
    await page.waitForTimeout(300);
    const slow = events(s).filter(x => /^Slow/.test(x.ev.message?.formatted || ''));
    if (!slow.length) console.log('reporter state:', JSON.stringify(await page.evaluate(() => window.__report?.())), 'sent:', events(s).map(x => x.ev.message?.formatted || x.ev.exception?.values?.[0]?.value).join(' | '));
    ok(slow.length === 1 && slow[0].ev.level === 'warning' && slow[0].ev.extra.fps < 20 && slow[0].ev.extra.held && 'kept' in slow[0].ev.extra.held, `slow frames are sent once, with what the game held (${slow[0] ? JSON.stringify(slow[0].ev.extra).slice(0, 160) : 'none'})`);
    // 20 new errors, more than the limit leaves room for: sending goes on up to the limit and stops
    // there (js/report.js MAX_EVENTS); at most 8 would pass with none of them sent.
    const before = s.errors.length;
    for (let k = 0; k < 20; k++) await page.evaluate(n => setTimeout(() => { throw new Error(`error number ${n}`); }, 0), k);
    await page.waitForTimeout(500);
    ok(s.sent.length === 8, `8 a visit, no more (${s.sent.length})`);
    ok(s.errors.length === before + 20 && s.errors.every(m => /thrown|promise|error number/.test(m)), `the game saw only the errors made here (${s.errors.length}, ${before} before the 20)`);
    await page.close();
  }
  {
    const { page, s } = await open({ unreachable: true });
    await page.evaluate(() => { setTimeout(() => { throw new Error('with GlitchTip unreachable'); }, 0); });
    await page.waitForTimeout(600);
    // The game has run since open(), so only ticks after the error and the send that failed show it
    // plays on.
    const tick = await page.evaluate(() => window.crumble.board.tick);
    await page.waitForTimeout(400);
    const moved = await page.evaluate(t => window.crumble.state === 'play' && window.crumble.board.tick > t, tick);
    ok(s.sent.length === 1 && s.errors.length === 1 && moved, 'with GlitchTip unreachable it tries once and the game plays on');
    await page.close();
  }
  {
    // A browser a script drives (our checks, screenshots, live checks) sends nothing, slow or broken:
    // every slow report and the WebGL error GlitchTip had by December 4th came from one (5dec).
    const { page, s } = await open({ asPlayer: true });
    await page.evaluate(() => { setTimeout(() => { throw new Error('from a scripted browser'); }, 0); });
    await page.waitForTimeout(800);
    ok(s.sent.length === 0, `a browser a script drives sends nothing (${s.sent.length})`);
    await page.close();
  }
  // The tries kept (js/tries.js, 14nov) are his alone: a scripted browser that plays the live game
  // records none. One send, then the level from scratch, ends an attempt; asked to (__playsDev), the
  // same moves send it to the plays project (87), so the check would see one.
  const plays = async opts => {
    const { page, s } = await open(opts);
    await page.evaluate(() => { window.crumble.send(0); });
    await page.waitForTimeout(400);
    await page.evaluate(() => window.crumble.start(window.crumble.level));
    await page.waitForTimeout(1200);
    const n = s.sent.filter(x => /\/api\/87\//.test(x.url)).length;
    await page.close();
    return n;
  };
  {
    const asked = await plays({ asPlayer: true, plays: true }), driven = await plays({ asPlayer: true });
    ok(asked >= 1 && driven === 0, `a scripted browser's plays are not recorded as his (asked for: ${asked} sent, not asked: ${driven})`);
  }
} finally {
  await browser.close();
  await close();
}
console.log(bad ? `${bad} BAD` : 'all ok');
process.exitCode = bad ? 1 : 0;
