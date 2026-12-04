// The pinch zoom, the fit button and the desktop zoom keys (19dec), in headless Chromium:
//  1. a phone (390 x 844 at 3 device pixels a CSS pixel, touch): two fingers 60 px apart about the
//     stage's middle spread to 180 px in 16 ms steps (about 360 ms), through the DevTools touch input
//     (Input.dispatchTouchEvent, two touch points). The zoom rises with them, follows the spread
//     (spread / start spread, or the most, lens.max, if that is lower) within 10 %, ends at or under
//     the most, and the sculpture's yaw on the screen does not jump. One finger lifts and the other
//     moves 80 px sideways: the view does not turn. The fingers pinch back in past 1 time: the zoom
//     stops at exactly 1 and stays there (no snap back). Zoomed in again (crumble.setLens(3)), the fit
//     button shows, at least 44 x 44 CSS px; a tap on it brings the whole sculpture back (zoom 1)
//     within 400 ms and hides it. At 1 time, a one-finger swipe (150 px in 120 ms) still turns the
//     sculpture, and it keeps turning for a moment after the finger lifts (the flick). The page
//     itself never zooms (window.visualViewport.scale stays 1 all along).
//  2. a desktop (1280 x 800, a mouse): ctrl + wheel over the stage zooms in and not the page; "-"
//     zooms out, "+" zooms in by 1.25 times, "0" fits back to 1 within 400 ms.
//  3. no page error and no console error in either.
// One line a check, PASS or FAIL with its numbers, and the pictures' paths; exit code 1 on any FAIL.
// It uses only window.crumble (lens, setLens, view), #fit, #gl and the stage, so it runs on any
// build with the 19dec pinch.
//
// Two things about the input. DevTools cannot lift one of two touch points (touchEnd lifts them all,
// and a touchMove without a point leaves it down), so the one finger that lifts after the pinch is a
// pointerup sent to #gl with that finger's pointerId; the other finger's moves are real. And headless
// SwiftShader on a shared box draws the atom at 3 device pixels in about half a second a frame, while
// the game moves at most 50 ms a frame (js/main.js), so a 250 ms glide takes seconds here: the times
// are measured on the game's own clock (the frames' times, each at most 50 ms, counted by a frame
// callback of this check's own) as well as the wall clock, and the 400 ms limits are on the game's
// clock, which is the wall clock on a phone that keeps up. The swipe and the tap carry their own
// event times (16 ms apart) and are sent without waiting on the frames, as a finger does not wait.
// Run: node tools/pinch-check.mjs [out=/tmp/pinch-check] [level=20]   (level as in ?level=, 20 the atom)
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from './playwright.mjs';
import { serve } from './serve.mjs';

const OUT = process.argv[2] || '/tmp/pinch-check', LEVEL = Number(process.argv[3] || 20);
mkdirSync(OUT, { recursive: true });
const wait = ms => new Promise(r => setTimeout(r, ms));
const wrapPi = a => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
const TURN_PX = 0.011, OWN_TURN = 0.7; // radians a px a drag turns (js/view.js); the sculpture's own turn, 0.62 radians a second, and a little over
let fails = 0;
const errors = [];
const report = (ok, name, text) => { if (!ok) fails++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}: ${text}`); };
const f = (x, d = 3) => (typeof x === 'number' ? x.toFixed(d) : String(x));

const { url, close } = await serve();
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

// A page at the level, the lessons skipped, the sculpture landed. The game's clock (window.__clock.game,
// ms, each frame at most 50) and the touch pointers that went down (window.__downs) are kept from the start.
async function open(options, label) {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  page.on('pageerror', e => errors.push(`${label} page error: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error') errors.push(`${label} console error: ${m.text()}`); });
  await page.addInitScript(() => {
    try { localStorage.setItem('crumble-crew.taught', '15'); } catch { /* none */ }
    const c = (window.__clock = { game: 0, last: 0, frames: 0 });
    const tick = t => { if (c.last) c.game += Math.min(50, t - c.last); c.last = t; c.frames++; requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
    window.__downs = [];
    addEventListener('pointerdown', e => { if (e.pointerType === 'touch') window.__downs.push({ id: e.pointerId, x: e.clientX, y: e.clientY }); }, true);
  });
  await page.goto(`${url}?level=${LEVEL}`);
  await page.waitForFunction(() => window.crumble && document.getElementById('loading').hidden && window.crumble.lens.cubePx > 0, null, { timeout: 120000, polling: 250 });
  await page.waitForTimeout(1500); // the sculpture lands
  const cdp = await context.newCDPSession(page);
  return { context, page, cdp };
}
// The zoom, the yaw on the screen, the page's own zoom and the clocks, after the next frame (pointer
// moves reach the page with the frame); after `n` frames if asked.
const sample = (page, n = 1) => page.evaluate(n => new Promise(res => {
  const step = () => {
    if (--n > 0) return requestAnimationFrame(step);
    const g = window.crumble, l = g.lens, v = g.view;
    res({ zoom: l.zoom, max: l.max, panX: l.panX, panY: l.panY, cubePx: l.cubePx, yaw: v.shown[0], hand: v.hand, scale: window.visualViewport.scale, t: performance.now(), game: window.__clock.game, frames: window.__clock.frames });
  };
  requestAnimationFrame(step);
}), n);
const stageMiddle = page => page.evaluate(() => {
  const r = document.getElementById('gl').getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
});
// Waits in the page, frame by frame, until the zoom is exactly 1 and the fit button is hidden (by
// the hidden attribute, display, visibility, an opacity of 0 or no size; at most 8 s), and says how
// long each took on both clocks, from when it started waiting.
const untilWhole = page => page.evaluate(() => new Promise(res => {
  const t0 = performance.now(), g0 = window.__clock.game, f0 = window.__clock.frames, at = {};
  const gone = b => { const cs = getComputedStyle(b), r = b.getBoundingClientRect(); return b.hidden || cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0 || !r.width || !r.height; };
  const step = () => {
    const now = { real: performance.now() - t0, game: window.__clock.game - g0, frames: window.__clock.frames - f0 };
    if (!at.whole && window.crumble.lens.zoom === 1) at.whole = now;
    if (!at.hidden && gone(document.getElementById('fit'))) at.hidden = now;
    if ((at.whole && at.hidden) || now.real > 8000) res({ zoom: window.crumble.lens.zoom, ...(at.whole || now), hidden: at.hidden ? Math.round(at.hidden.game) : null });
    else requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}));
const took = w => `${Math.round(w.game)} ms of the game's clock (${w.frames} frames, ${Math.round(w.real)} ms on the wall)`;

try {
  // ---------- 1. the phone ----------
  {
    const { context, page, cdp } = await open({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true }, 'phone');
    const { x: cx, y: cy } = await stageMiddle(page);
    const touch = (type, points, at) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(p => ({ x: p.x, y: p.y, id: p.id, radiusX: 5, radiusY: 5, force: 1 })), ...(at ? { timestamp: at } : {}) });
    const two = s => [{ x: cx - s / 2, y: cy, id: 1 }, { x: cx + s / 2, y: cy, id: 2 }];
    let worstScale = 1;
    const seen = s => { if (Math.abs(s.scale - 1) > Math.abs(worstScale - 1)) worstScale = s.scale; return s; };
    // Two fingers from `from` px apart to `to`, in 16 ms steps over about `ms`; the samples after each.
    async function pinch(from, to, ms = 360) {
      const steps = Math.round(ms / 16), out = [];
      await page.evaluate(() => { window.__downs = []; });
      await touch('touchStart', two(from));
      out.push({ spread: from, ...seen(await sample(page)) });
      const t0 = Date.now();
      for (let k = 1; k <= steps; k++) {
        const at = Date.now(), spread = from + ((to - from) * k) / steps;
        await touch('touchMove', two(spread));
        out.push({ spread, ...seen(await sample(page)) });
        const left = 16 - (Date.now() - at);
        if (left > 0) await wait(left);
      }
      return { out, ms: Date.now() - t0, steps };
    }

    // Pinch out, 60 px to 180 px.
    const out = await pinch(60, 180);
    const z0 = out.out[0].zoom;
    let rises = true, worstOff = 0, worstJump = 0, jumpAt = '';
    for (let k = 1; k < out.out.length; k++) {
      const s = out.out[k], p = out.out[k - 1];
      if (s.zoom < p.zoom - 1e-9) rises = false;
      const want = Math.min(s.max, z0 * (s.spread / 60));
      worstOff = Math.max(worstOff, Math.abs(s.zoom - want) / want);
      // A jump: the yaw moving more than the sculpture's own turn in the game time between the samples.
      const over = Math.abs(wrapPi(s.yaw - p.yaw)) - OWN_TURN * ((s.game - p.game) / 1000);
      if (over > worstJump) { worstJump = over; jumpAt = ` at step ${k} (${p.hand} -> ${s.hand})`; }
    }
    const end = out.out[out.out.length - 1];
    const pinchGame = end.game - out.out[0].game;
    report(rises && end.zoom > z0 + 0.5, 'phone pinch out rises', `zoom ${f(z0, 2)} -> ${f(end.zoom, 2)} over ${out.steps} steps of 16 ms (fingers 60 -> 180 px), ${out.ms} ms on the wall, ${Math.round(pinchGame)} ms of the game's clock`);
    report(worstOff <= 0.1, 'phone pinch follows the fingers', `worst ${f(worstOff * 100, 2)} % off spread / start spread (or the most), limit 10 %`);
    report(end.zoom <= end.max + 1e-9, 'phone pinch stays at or under the most', `zoom ${f(end.zoom, 2)}, lens.max ${f(end.max, 2)}, lens.cubePx ${f(end.cubePx, 1)} at this zoom`);
    report(worstJump <= 0.02, 'phone yaw on the screen does not jump in the pinch', `worst step ${f(worstJump, 4)} rad over the sculpture's own turn (limit 0.02)${jumpAt}; yaw ${f(out.out[0].yaw)} -> ${f(end.yaw)} rad, hand ${out.out[0].hand} -> ${end.hand}`);

    // One finger lifts (a pointerup to #gl with its pointerId: DevTools cannot lift one touch point of
    // two); the other moves 80 px sideways, then holds as long, still.
    const lifted = await page.evaluate(() => {
      if (window.__downs.length !== 2) return null; // the pinch's two fingers, and no other
      const d = window.__downs.slice().sort((a, b) => a.x - b.x)[0]; // the left one
      document.getElementById('gl').dispatchEvent(new PointerEvent('pointerup', { pointerId: d.id, pointerType: 'touch', isPrimary: false, clientX: d.x, clientY: d.y, bubbles: true }));
      return d.id;
    });
    const a = seen(await sample(page));
    const slide = [];
    for (let k = 1; k <= 5; k++) { await touch('touchMove', [{ x: cx - 90, y: cy, id: 1 }, { x: cx + 90 + 16 * k, y: cy, id: 2 }]); await wait(16); slide.push(seen(await sample(page))); }
    const b = slide[slide.length - 1];
    for (let k = 1; k <= 5; k++) { await wait(16); seen(await sample(page)); }
    const c = seen(await sample(page));
    const moved = wrapPi(b.yaw - a.yaw), idle = wrapPi(c.yaw - b.yaw);
    const ownInSlide = idle * ((b.game - a.game) / Math.max(1, c.game - b.game)); // the sculpture's own turn in the slide, at the rate it turned held still
    const fingerTurn = (80 * TURN_PX) / a.zoom; // what a drag of 80 px turns at this zoom
    const dragged = slide.some(s => s.hand === 'drag' || s.hand === 'fling');
    report(lifted !== null && !dragged && Math.abs(moved - ownInSlide) <= Math.max(0.01, 0.1 * fingerTurn) && Math.abs(b.zoom - a.zoom) < 1e-9, 'phone one finger left after a pinch does not turn',
      `yaw moved ${f(moved, 4)} rad in the 80 px slide (${Math.round(b.game - a.game)} ms of the game's clock), ${f(ownInSlide, 4)} rad of it the sculpture's own turn (it turned ${f(idle, 4)} rad in ${Math.round(c.game - b.game)} ms held still); a drag of 80 px turns ${f(fingerTurn)} rad here; hand ${a.hand} -> ${b.hand}; zoom ${f(a.zoom, 3)} -> ${f(b.zoom, 3)}${lifted === null ? '; the lifted finger was not found' : ''}`);
    await touch('touchEnd', []);
    const after = seen(await sample(page));
    const zoomedShot = join(OUT, 'phone-zoomed.png');
    await page.screenshot({ path: zoomedShot });
    console.log(`  picture zoomed in (${f(after.zoom, 2)} times): ${zoomedShot}`);

    // Pinch in, 180 px to 40 px: past 1 time, so it has to stop there.
    const zIn = (await sample(page)).zoom;
    const inn = await pinch(180, 40);
    let falls = true, below = Infinity, worstInOff = 0;
    for (let k = 1; k < inn.out.length; k++) {
      const s = inn.out[k];
      if (s.zoom > inn.out[k - 1].zoom + 1e-9) falls = false;
      below = Math.min(below, s.zoom);
      const want = Math.max(1, Math.min(s.max, zIn * (s.spread / 180)));
      worstInOff = Math.max(worstInOff, Math.abs(s.zoom - want) / want);
    }
    const inEnd = inn.out[inn.out.length - 1];
    await touch('touchEnd', []);
    const settled = seen(await sample(page, 10));
    report(falls && inEnd.zoom === 1 && below >= 1 && settled.zoom === 1 && worstInOff <= 0.1, 'phone pinch in stops at exactly 1',
      `zoom ${f(zIn, 2)} -> ${inEnd.zoom} (lowest ${below}), ${settled.zoom} ten frames after the fingers lift (${Math.round(settled.game - inEnd.game)} ms of the game's clock), worst ${f(worstInOff * 100, 2)} % off the fingers, pan ${f(settled.panX, 4)}, ${f(settled.panY, 4)}`);

    // The fit button.
    await page.evaluate(() => window.crumble.setLens(3));
    const fit = await page.evaluate(() => {
      const b = document.getElementById('fit'), r = b.getBoundingClientRect(), cs = getComputedStyle(b);
      return { hidden: b.hidden, display: cs.display, visibility: cs.visibility, opacity: Number(cs.opacity), w: r.width, h: r.height, x: r.left + r.width / 2, y: r.top + r.height / 2, onScreen: r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight };
    });
    const shows = !fit.hidden && fit.display !== 'none' && fit.visibility !== 'hidden' && fit.opacity > 0 && fit.onScreen;
    report(shows && fit.w >= 44 && fit.h >= 44, 'phone fit button shows when zoomed in', `${f(fit.w, 1)} x ${f(fit.h, 1)} CSS px, its middle at ${f(fit.x, 0)}, ${f(fit.y, 0)}; hidden ${fit.hidden}, display ${fit.display}, opacity ${fit.opacity}`);
    const fitShot = join(OUT, 'phone-fit-button.png');
    await page.screenshot({ path: fitShot });
    console.log(`  picture at 3 times with the fit button: ${fitShot}`);
    if (shows) {
      // A tap: down and up 60 ms apart by their own times, sent together.
      const whole = untilWhole(page), now = Date.now() / 1000;
      await Promise.all([touch('touchStart', [{ x: fit.x, y: fit.y, id: 5 }], now), touch('touchEnd', [], now + 0.06)]);
      const w = await whole;
      report(w.zoom === 1 && w.game <= 400 && w.hidden !== null && w.hidden <= 400, 'phone fit button brings the whole sculpture back', `zoom ${f(w.zoom, 4)} in ${took(w)}, limit 400 ms of the game's clock; the button hidden ${w.hidden === null ? 'never' : `after ${w.hidden} ms of the game's clock`}`);
    } else report(false, 'phone fit button brings the whole sculpture back', 'not tapped: the button does not show');

    // A one-finger swipe at 1 time turns the sculpture, and the flick turns on after the lift.
    await page.evaluate(() => window.crumble.setLens(1));
    await sample(page, 20); // anything from the tap settles
    const s0 = await sample(page), s1 = await sample(page, 6);
    const ownRate = Math.abs(wrapPi(s1.yaw - s0.yaw)) / Math.max(1, s1.game - s0.game); // the sculpture's own turn, radians a ms
    const g0 = await sample(page), t = Date.now() / 1000, sends = [touch('touchStart', [{ x: cx - 75, y: cy + 40, id: 7 }], t)];
    for (let k = 1; k <= 8; k++) sends.push(touch('touchMove', [{ x: cx - 75 + (150 * k) / 8, y: cy + 40, id: 7 }], t + 0.015 * k));
    sends.push(touch('touchEnd', [], t + 0.125));
    await Promise.all(sends);
    const g1 = await sample(page), g2 = seen(await sample(page, 6));
    const turned = wrapPi(g1.yaw - g0.yaw), coast = wrapPi(g2.yaw - g1.yaw), ownCoast = ownRate * (g2.game - g1.game);
    report(Math.abs(turned) >= 0.5 * 150 * TURN_PX, 'phone one-finger swipe turns at 1 time', `yaw turned ${f(turned)} rad for 150 px in 120 ms (a drag turns ${f(150 * TURN_PX)} rad), zoom ${f(g1.zoom, 2)}`);
    report(g1.hand === 'fling' && Math.sign(coast) === Math.sign(turned) && Math.abs(coast) >= Math.max(0.05, 2 * ownCoast), 'phone flick turns on after the lift',
      `hand ${g1.hand} at the lift, ${g2.hand} six frames on; it turned on ${f(coast)} rad in ${Math.round(g2.game - g1.game)} ms of the game's clock (its own turn alone ${f(ownCoast)} rad)`);
    report(Math.abs(worstScale - 1) < 1e-6, 'phone page itself never zooms', `window.visualViewport.scale ${worstScale === 1 ? 'stayed 1 at every sample' : `reached ${worstScale}`}`);
    await context.close();
  }

  // ---------- 2. the desktop ----------
  {
    const { context, page, cdp } = await open({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 }, 'desktop');
    const { x: cx, y: cy } = await stageMiddle(page);
    const pageZoom = () => page.evaluate(() => ({ scale: window.visualViewport.scale, dpr: devicePixelRatio, w: innerWidth }));
    const page0 = await pageZoom();
    await page.mouse.move(cx, cy);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: cx, y: cy, deltaX: 0, deltaY: -100, modifiers: 2 });
    const w = await sample(page, 2);
    const page1 = await pageZoom();
    report(w.zoom > 1, 'desktop ctrl + wheel zooms the sculpture', `zoom 1 -> ${f(w.zoom, 3)} for deltaY -100 (lens.max ${f(w.max, 2)})`);
    report(page1.scale === 1 && page1.dpr === page0.dpr && page1.w === page0.w, 'desktop ctrl + wheel does not zoom the page',
      `visualViewport.scale ${page1.scale}, devicePixelRatio ${page0.dpr} -> ${page1.dpr}, innerWidth ${page0.w} -> ${page1.w}`);
    const deskShot = join(OUT, 'desktop-zoomed.png');
    await page.screenshot({ path: deskShot });
    console.log(`  picture at 1280 x 800, zoomed ${f(w.zoom, 2)} times: ${deskShot}`);
    const zoomNow = () => page.evaluate(() => window.crumble.lens.zoom);
    const before = await zoomNow();
    await page.keyboard.press('-');
    const minus = await zoomNow(), wantMinus = Math.max(1, before / 1.25);
    report(minus < before && Math.abs(minus - wantMinus) / wantMinus <= 0.02, 'desktop "-" zooms out', `zoom ${f(before, 3)} -> ${f(minus, 3)} (x ${f(minus / before, 3)}, want ${f(wantMinus, 3)})`);
    await page.keyboard.press('+');
    const plus = await zoomNow(), wantPlus = Math.min(w.max, minus * 1.25);
    report(Math.abs(plus - wantPlus) / wantPlus <= 0.02, 'desktop "+" zooms in by 1.25 times', `zoom ${f(minus, 3)} -> ${f(plus, 3)} (x ${f(plus / minus, 3)}, want ${f(wantPlus, 3)})`);
    const whole = untilWhole(page);
    await page.keyboard.press('0');
    const fitted = await whole;
    report(fitted.zoom === 1 && fitted.game <= 400, 'desktop "0" fits back to 1 within 400 ms', `zoom ${f(plus, 3)} -> ${f(fitted.zoom, 4)} in ${took(fitted)}, limit 400 ms of the game's clock`);
    const page2 = await pageZoom();
    report(page2.scale === 1 && page2.dpr === page0.dpr && page2.w === page0.w, 'desktop page never zoomed', `visualViewport.scale ${page2.scale}, devicePixelRatio ${page2.dpr}, innerWidth ${page2.w}`);
    await context.close();
  }
} catch (e) {
  report(false, 'the check ran to its end', e.stack || String(e));
} finally {
  await browser.close();
  await close();
}
report(!errors.length, 'no page error and no console error', errors.length ? `${errors.length}:\n  ${errors.slice(0, 10).join('\n  ')}` : 'none on the phone or the desktop');
console.log(fails ? `${fails} FAILED` : 'all passed');
if (fails) process.exitCode = 1;
