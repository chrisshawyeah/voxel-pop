// Films the game's animations at a phone's size (390 x 844, two device pixels a CSS pixel), frame by
// frame, for a before and after look: every frame is 1/60 s of game time, and the game's clock, its
// timers and the page's own animations (the crew's hops, the stars, the banner) all keep that one
// clock, so a slow machine films the same frames as a fast one.
// Each scene is a folder of numbered PNGs, a short MP4 at its real speed and a strip of eight of its
// frames side by side.
// Run: node tools/film.mjs <out dir> [scene ...]
//   scenes: start send shots leave win jam power swap atom (default: all)
// Needs ffmpeg on the PATH (or FFMPEG=...) for the MP4s and strips.
import { chromium } from './playwright.mjs';
import { serve } from './serve.mjs';
import { mkdirSync, rmSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const OUT = process.argv[2];
if (!OUT) { console.log('usage: node tools/film.mjs <out dir> [scene ...]'); process.exit(2); }
const ALL = ['start', 'send', 'shots', 'leave', 'win', 'jam', 'power', 'swap', 'atom'];
const SCENES = process.argv.slice(3).length ? process.argv.slice(3) : ALL;
const unknown = SCENES.filter(s => !ALL.includes(s));
if (unknown.length) { console.log(`no scene ${unknown.join(', ')}: the scenes are ${ALL.join(', ')}`); process.exit(2); }
const FFMPEG = process.env.FFMPEG || 'ffmpeg';

// The page's clock, timers and animations, all on frames the film asks for.
function fakeClock() {
  const queue = [], wall = performance.now.bind(performance);
  let t = 0, base = 0;
  const now = () => (base || (base = wall())) + t;
  window.requestAnimationFrame = cb => { queue.push(cb); return queue.length; };
  window.cancelAnimationFrame = () => {};
  performance.now = now;
  const dateNow = Date.now.bind(Date), d0 = dateNow();
  Date.now = () => d0 + t;
  const timers = new Map();
  let nextId = 1;
  window.setTimeout = (fn, ms = 0, ...a) => { const id = nextId++; timers.set(id, { at: t + Math.max(0, ms), fn, a }); return id; };
  window.clearTimeout = id => { timers.delete(id); };
  window.setInterval = (fn, ms = 0, ...a) => { const id = nextId++; timers.set(id, { at: t + ms, fn, a, every: Math.max(1, ms) }); return id; };
  window.clearInterval = id => { timers.delete(id); };
  const held = new WeakSet(), done = new WeakSet(); // done: run out, and still listed when they keep their end (fill)
  const hold = () => {
    for (const a of document.getAnimations()) {
      if (held.has(a) || done.has(a)) continue;
      held.add(a);
      a.pause();
      a.currentTime = 0;
    }
  };
  // Animations a move from the film started between frames (a send, a level's start) stand still
  // from their first moment too, before the next picture: a picture takes long enough on a slow
  // machine for a short one to run out on the wall clock.
  window.__hold = hold;
  window.__frame = (ms = 1000 / 60) => {
    if (!base) base = wall();
    hold();
    t += ms;
    for (const [id, tm] of [...timers].sort((x, y) => x[1].at - y[1].at)) {
      if (tm.at > t || !timers.has(id)) continue; // cleared by a timer that ran before it this frame
      if (tm.every) tm.at += tm.every; else timers.delete(id);
      if (typeof tm.fn === 'function') tm.fn(...tm.a);
    }
    for (const a of document.getAnimations()) {
      if (!held.has(a)) continue;
      const end = a.effect?.getComputedTiming().endTime;
      const next = (a.currentTime || 0) + ms;
      if (Number.isFinite(end) && next >= end) { held.delete(a); done.add(a); a.finish(); } else a.currentTime = next;
    }
    for (const cb of queue.splice(0)) cb(now());
    hold(); // animations the frame started stand at their first moment
  };
}

const { url, close } = await serve();
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const made = [];
try {
  for (const scene of SCENES) {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    page.on('pageerror', e => { console.log(`${scene}: page error: ${e.message}`); process.exitCode = 1; });
    await page.addInitScript(() => { try { localStorage.clear(); localStorage.setItem('crumble-crew.taught', '15'); } catch { /* none */ } });
    await page.addInitScript(fakeClock);
    const level = { start: 7, send: 4, shots: 4, leave: 1, win: 1, jam: 2, power: 1, swap: 2, atom: 20 }[scene] || 1;
    await page.goto(`${url}?level=${level}`);
    // Asked from here, not with waitForFunction: its polling runs on the page's timers, which the
    // film's clock holds until a frame.
    for (let k = 0; ; k++) {
      if (await page.evaluate(() => !!window.crumble && document.getElementById('loading').hidden)) break;
      if (k > 600) throw new Error(`${scene}: the game did not load`);
      await new Promise(r => setTimeout(r, 200));
    }
    const dir = join(OUT, scene);
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    let shot = 0;
    const step = n => page.evaluate(n => { for (let k = 0; k < n; k++) window.__frame(); }, n);
    const rect = sel => page.evaluate(s => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height }; }, sel);
    const full = { x: 0, y: 0, width: 390, height: 844 };
    // `frames` frames, a picture every `every`, of `clip`, each taken once its frame is drawn (the
    // stage and the effects draw only in a frame: a picture first would show the last one before).
    const film = async (frames, every, clip, stop = null) => {
      for (let k = 0; k < frames; k++) {
        await step(1);
        if (stop && await page.evaluate(stop)) break; // after the frame that got there: no picture of it
        await page.evaluate(() => window.__hold());
        if (k % every === 0) await page.screenshot({ path: join(dir, `${String(shot++).padStart(4, '0')}.png`), clip, timeout: 180000 });
      }
    };
    const until = async (test, most, arg) => {
      for (let k = 0; k < most; k++) { if (await page.evaluate(test, arg)) return true; await step(1); }
      console.log(`${scene}: the moment it waited for did not come in ${most} frames`); process.exitCode = 1;
      return false;
    };
    // Sends the front of a line that can shoot now (or any line when none can).
    const sendReady = (covered = false) => page.evaluate(cov => {
      const g = window.crumble, st = g.board;
      const lines = st.columns.map((c, i) => (c.length ? i : -1)).filter(i => i >= 0);
      const want = i => !st.columns[i][0].hidden && (st.exposed[st.columns[i][0].color].size > 0) !== cov;
      const pick = lines.find(want) ?? lines[0];
      if (pick === undefined || !st.slots.includes(null)) return -1;
      g.send(pick);
      return pick;
    }, covered);
    const fill = async () => { for (let k = 0; k < 6; k++) if ((await sendReady()) < 0) break; };
    await step(30);
    if (scene === 'start') {
      await page.evaluate(n => window.crumble.start(n), level - 1);
      await film(84, 2, full);
    } else if (scene === 'send') {
      await step(60);
      const clip = await rect('#stage').then(s => ({ x: 0, y: s.y + s.height - 140, width: 390, height: 844 - (s.y + s.height - 140) }));
      await sendReady();
      await film(20, 1, clip);
    } else if (scene === 'shots') {
      await step(60);
      await fill();
      await step(12);
      await film(48, 2, await rect('#stage'));
    } else if (scene === 'leave') {
      await fill();
      // The first crew member on a pad about to run out.
      await until(() => window.crumble.board.slots.some(s => s && s.count <= 4 && s.land <= 0), 3000);
      const s = await rect('#stage');
      await film(42, 1, { x: 0, y: s.y + s.height - 200, width: 390, height: 300 });
    } else if (scene === 'win') {
      for (let k = 0; k < 4000; k++) {
        if (await page.evaluate(() => window.crumble.board.cleared / window.crumble.board.total > 0.95)) break;
        await fill();
        await step(10);
      }
      await fill();
      await film(600, 3, full, () => window.crumble.state !== 'play'); // the last cubes popping, filmed up to the win
      await until(() => window.crumble.state !== 'play', 600);
      await film(150, 3, full, () => window.crumble.state === 'play'); // the win's card, not the next level (NEXT_AFTER)
    } else if (scene === 'jam') {
      // A level with a covered front (none of its colour shows) for every pad: sent, nobody on a pad
      // can shoot, nothing changes, and the pads run out of room for sure.
      for (let n = 0; n < 20; n++) {
        await page.evaluate(n => window.crumble.start(n), n);
        await step(5);
        const fits = await page.evaluate(() => {
          const st = window.crumble.board;
          return st.columns.filter(c => c.length && !c[0].hidden && !st.exposed[c[0].color].size).length >= st.slots.length;
        });
        if (fits) break;
      }
      await step(40);
      await page.evaluate(() => {
        const g = window.crumble, st = g.board;
        st.columns.map((c, i) => (c.length && !c[0].hidden && !st.exposed[c[0].color].size ? i : -1)).filter(i => i >= 0).slice(0, st.slots.length).forEach(i => g.send(i));
      });
      await film(30, 3, full);
      await until(() => window.crumble.state === 'jam', 300);
      await film(60, 3, full);
    } else if (scene === 'power') {
      await step(30);
      await fill();
      await step(20);
      const s = await rect('#stage');
      await page.evaluate(() => window.crumble.usePower());
      await film(36, 1, { x: 0, y: 0, width: 390, height: Math.min(844, s.y + s.height + 120) });
    } else if (scene === 'swap') {
      await step(30);
      const p = await rect('#pads');
      await page.evaluate(() => window.crumble.usePower());
      await step(10);
      await page.evaluate(() => window.crumble.usePower(0));
      await film(30, 1, { x: 0, y: p.y - 60, width: 390, height: 844 - p.y + 60 });
    } else if (scene === 'atom') {
      await fill();
      await step(40);
      await fill();
      await film(48, 3, full);
    }
    await page.close();
    made.push(scene);
    // The MP4 at the scene's own speed, and a strip of eight frames.
    const files = readdirSync(dir).filter(f => f.endsWith('.png')).sort();
    const every = { start: 2, send: 1, shots: 2, leave: 1, win: 3, jam: 3, power: 1, swap: 1, atom: 3 }[scene] || 1;
    try {
      execFileSync(FFMPEG, ['-y', '-loglevel', 'error', '-framerate', String(60 / every), '-i', join(dir, '%04d.png'), '-vf', 'scale=trunc(iw/4)*2:-2', '-pix_fmt', 'yuv420p', join(OUT, `${scene}.mp4`)]);
      const pick = Array.from({ length: Math.min(8, files.length) }, (_, k) => files[Math.round((k * (files.length - 1)) / Math.max(1, Math.min(8, files.length) - 1))]);
      const args = ['-y', '-loglevel', 'error'];
      for (const f of pick) args.push('-i', join(dir, f));
      args.push('-filter_complex', `${pick.map((_, k) => `[${k}:v]scale=240:-2[v${k}]`).join(';')};${pick.map((_, k) => `[v${k}]`).join('')}hstack=inputs=${pick.length}`, '-q:v', '4', join(OUT, `${scene}-strip.jpg`));
      execFileSync(FFMPEG, args);
    } catch (e) { console.log(`${scene}: ffmpeg: ${e.message.split('\n')[0]}`); process.exitCode = 1; }
    console.log(`${scene}: ${files.length} frames`);
  }
} finally {
  await browser.close();
  await close();
}
console.log(`filmed ${made.join(', ')} in ${OUT}`);
