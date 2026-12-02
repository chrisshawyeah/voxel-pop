// Every cube a crew member hits shows on the screen as drawn at that moment: the moment its shot
// leaves (the frame the shot first shows) and the moment it lands (the frame its cube pops), while
// the sculpture turns on its own, at 3x, and after a flick lets it go (Chris, 8nov: "sometimes when
// i let it go it starts spinning and breaking blocks i can't see").
// Plays a level in headless Chromium at a phone's size with the game's own code, its frames driven
// one by one (60 a second of game time, however slow the machine draws), turns and flicks the
// sculpture with the mouse, and after every frame draws the screen the game drew from that frame's
// view (tools/sight.mjs, a picture with a depth buffer) and measures how much of each cube shot at
// shows in it, as a share of one face seen square on.
// Run: node tools/screen-check.mjs [level ...]   (default 10 11 20: the teapot, the birdcage, the atom)
// Playwright comes from the repo's own node_modules (npm i --no-save playwright), else from ~/code
// (designjourneys has one). Exits 1 when a cube shot at did not show, or no shot was checked flung,
// at 3x or as the camera swung round for crew who wait.
import { chromium } from './playwright.mjs';
import { serve } from './serve.mjs';

const args = process.argv.slice(2).filter(a => !a.startsWith('--'));
const levels = args.length ? args.map(Number) : [10, 11, 20];
const FLICKS = Number(process.env.FLICKS || 8);
const MIN_SHARE = 0.02; // a cube shot at shows at least this much of a face on the screen

const { url, close } = await serve();
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let bad = 0;
const all = [];
try {
  for (const n of levels) {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    page.on('pageerror', e => { console.log('page error:', e.message); bad++; });
    // Frames come only when the check asks, each 1/60 s of game time later.
    await page.addInitScript(() => {
      const queue = [];
      let t = 0, base = 0;
      window.requestAnimationFrame = cb => { queue.push(cb); return queue.length; };
      window.cancelAnimationFrame = () => {};
      window.__frame = ms => {
        if (!base) base = performance.now();
        t += ms;
        for (const cb of queue.splice(0)) cb(base + t);
      };
    });
    await page.goto(`${url}?level=${n}`);
    await page.waitForFunction(() => window.crumble && document.getElementById('loading').hidden, null, { timeout: 60000, polling: 250 });
    await page.evaluate(async base => {
      const S = await import(`${base}tools/sight.mjs`);
      const R = await import(`${base}js/logic.js`);
      const c = { seen: new WeakSet(), prev: [], board: null, res: [], from: new WeakMap() };
      // Where the screen's camera stands, in the rules' grid, for the view the game drew (js/render.js
      // frame(): the sculpture turned by yaw, the camera pitch above level, camBack for this canvas).
      const screenCam = (st, yaw, pitch, aspect) => {
        const d = R.camBack(14, aspect, st.topY, st.reachR, pitch), sp = Math.sin(pitch), cp = Math.cos(pitch);
        return [st.sx / 2 - cp * d * Math.sin(yaw), st.topY / 2 + sp * d, st.sz / 2 + cp * d * Math.cos(yaw)];
      };
      window.__run = frames => {
        for (let k = 0; k < frames; k++) {
          window.__frame(1000 / 60);
          const st = window.crumble.board, v = window.crumble.view;
          if (c.board !== st) { c.board = st; c.prev = st.flying.slice(); for (const f of st.flying) c.seen.add(f); continue; }
          const fresh = st.flying.filter(f => !c.seen.has(f));
          const gone = c.prev.filter(f => !st.flying.includes(f));
          c.prev = st.flying.slice();
          if (!fresh.length && !gone.length) continue;
          const cv = document.getElementById('gl'), W = cv.clientWidth, H = cv.clientHeight;
          const cam = screenCam(st, v.shown[0], v.shown[1], W / H), at = R.lookAt(st), face = S.facePixels(cam, at, 14, H * 2);
          // A shot leaves after the shots due that tick have landed: the board as the rules have it. A
          // cube pops in the frame its shot lands: drawn with that cube still there.
          const picture = back => {
            const cells = Uint8Array.from(st.cells);
            if (back) cells[back.cell] = back.color + 1;
            return S.pixels({ sx: st.sx, sy: st.sy, sz: st.sz, cells }, cam, at, 14, W / H, W * 2, H * 2);
          };
          // What the rules looked from: the middle of the turning step while it turns (js/logic.js viewYaw).
          const ruleYaw = R.yawRad(st.spin ? Math.floor(st.yaw / R.VIEW_STEP) * R.VIEW_STEP + R.VIEW_STEP / 2 : st.yaw);
          const dYaw = Math.abs(Math.atan2(Math.sin(v.shown[0] - ruleYaw), Math.cos(v.shown[0] - ruleYaw))) * 180 / Math.PI;
          const dPitch = Math.abs(v.shown[1] - R.pitchRad(st.pitch)) * 180 / Math.PI;
          // How far the screen turned while the shot flew (for a landing).
          const turned = f => (c.from.has(f) ? Math.abs(Math.atan2(Math.sin(v.shown[0] - c.from.get(f)), Math.cos(v.shown[0] - c.from.get(f)))) * 180 / Math.PI : -1);
          // swung: the shot left in the tick the camera swung round for crew who wait (js/logic.js swing()).
          // That tick set hold to FLIGHT and each tick after takes one off, and at 4x the frame runs
          // more ticks after it, so the swing was at tick + hold - FLIGHT.
          const rec = (f, when, px) => c.res.push({ when, share: (px.get(f.cell) || 0) / face, hand: v.hand, speed: window.crumble.speed, tick: st.tick, cell: f.cell, dYaw, dPitch, turned: turned(f), swung: when === 'leave' && st.hold > 0 && f.from === st.tick + st.hold - R.FLIGHT });
          if (fresh.length) { const px = picture(null); for (const f of fresh) { c.seen.add(f); c.from.set(f, v.shown[0]); rec(f, 'leave', px); } }
          for (const f of gone) rec(f, 'land', picture(f)); // each with only itself put back: another popping this frame does not count as covering it
        }
      };
      window.__chk = c;
    }, url);
    const run = frames => page.evaluate(f => window.__run(f), frames);
    // Fills the pads with crew that can shoot, so the 3x speed-up comes once they are all taken.
    const fill = () => page.evaluate(() => {
      const g = window.crumble, st = g.board;
      for (let k = 0; k < 6 && g.state === 'play' && st.slots.includes(null); k++) {
        const lines = st.columns.map((col, i) => (col.length ? i : -1)).filter(i => i >= 0);
        const ready = lines.filter(i => st.exposed[st.columns[i][0].color].size > 0);
        const pick = ready[0] ?? lines[0];
        if (pick === undefined) break;
        g.send(pick);
      }
    });
    await run(60);
    const box = await page.locator('#gl').boundingBox();
    const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
    for (let k = 0; k < FLICKS; k++) {
      if (!(await page.evaluate(() => window.crumble.state === 'play'))) break;
      await fill();
      await run(20);
      // A drag then a flick, left or right and a little up or down, let go while still moving.
      const dir = k % 2 ? -1 : 1, tilt = (k % 3) - 1;
      await page.mouse.move(cx - dir * 60, cy);
      await page.mouse.down();
      for (let s = 1; s <= 5; s++) { await page.mouse.move(cx - dir * 60 + dir * s * 24, cy + tilt * s * 6); await run(1); }
      for (let s = 6; s <= 9; s++) await page.mouse.move(cx - dir * 60 + dir * s * 24, cy + tilt * s * 6, { steps: 2 }); // the flick: fast, then let go at once
      await page.mouse.up();
      await run(150); // the flick, the rest after it, the turn coming back
      await fill();
      await run(240); // turning on its own, at 3x once the pads are full
    }
    const res = await page.evaluate(() => window.__chk.res);
    await page.screenshot({ path: `/tmp/screen-check-${n}.png`, timeout: 10000 }).catch(() => {}); // a picture to look at, when the page gives one
    for (const r of res) all.push({ level: n, ...r });
    await page.close();
  }
} finally {
  await browser.close();
  await close();
}
// The worst shares by moment and by who had the view.
const groups = new Map();
for (const r of all) {
  const k = `${r.when} ${r.hand}${r.speed > 1 ? ' 3x' : ''}`;
  if (!groups.has(k)) groups.set(k, []);
  groups.get(k).push(r);
}
for (const [k, rs] of [...groups].sort()) {
  const hidden = rs.filter(r => r.share <= 0).length, thin = rs.filter(r => r.share < MIN_SHARE).length;
  const most = (key) => Math.max(...rs.map(r => r[key])).toFixed(1);
  console.log(`${k.padEnd(16)} ${String(rs.length).padStart(5)} shots, ${hidden} not on screen at all, ${thin} under ${MIN_SHARE * 100}% of a face; screen up to ${most('dYaw')} deg of turn and ${most('dPitch')} of tilt from the rules' view`);
}
const misses = all.filter(r => r.share < MIN_SHARE);
for (const r of misses.slice(0, 12)) console.log(`  level ${r.level} tick ${r.tick}: cube ${r.cell} ${r.when} (${r.hand}${r.speed > 1 ? ', 3x' : ''}) showed ${(r.share * 100).toFixed(1)}% of a face, the screen ${r.dYaw.toFixed(1)} deg of turn from the rules' view${r.turned >= 0 ? `, turned ${r.turned.toFixed(0)} deg in its flight` : ''}`);
const lands = all.filter(r => r.when === 'land' && r.turned >= 0);
for (const [lo, hi] of [[0, 5], [5, 15], [15, 30], [30, 360]]) {
  const b = lands.filter(r => r.turned >= lo && r.turned < hi);
  if (b.length) console.log(`landings turned ${lo}-${hi} deg in flight: ${b.length}, ${b.filter(r => !(r.share > 0)).length} not on screen`);
}
// A flick is a fling only when it is let go within 90 ms of wall time of its last move (js/main.js
// pointerup), so a slow machine can check no flung shot at all; nor any at 3x if the pads never fill.
// The screen glides to a swing before its shot leaves (js/view.js swingFirst): a run with no swing
// checked would pass without it.
const flung = all.filter(r => r.hand === 'fling').length, fast = all.filter(r => r.speed > 1).length, swung = all.filter(r => r.swung).length;
console.log(`${all.length} shots checked (${flung} flung, ${fast} at 3x, ${swung} leaving as the camera swung); ${misses.length} on a cube the screen did not show`);
if (misses.length || bad || all.length < 100 || !flung || !fast || !swung) process.exitCode = 1;
