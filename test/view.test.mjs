// The screen and the rules look from the same place: every cube a crew member shoots at shows on
// the screen as drawn in the frame its shot leaves, while the sculpture turns on its own (at 1x and
// at 3x) and after a flick lets it go (Chris, 8nov: "sometimes when i let it go it starts spinning
// and breaking blocks i can't see"). The level is played as js/main.js plays it: frames of 1/60 s,
// the player's own motion first (js/view.js handFrame), then the ticks the frame holds at the pace
// R.pace() says, the board taking the player's view before each (beforeTick), then the view the
// screen draws (boardFrame). tools/screen-check.mjs checks the same in a real browser. While the
// player turns the sculpture fast, by a swipe or the flick after it, the crew hold their shots
// (R.WHIRL), so the cube does not spin away under a shot in the air.
import test from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS, buildLevel } from '../js/levels.js';
import * as R from '../js/logic.js';
import * as V from '../js/view.js';
import { pixels, facePixels } from '../tools/sight.mjs';
import { ballPx } from '../js/fx.js';

const GAP = 1 / R.TICK_RATE, LAND = 5, FRAME = 1 / 60;
const ASPECT = 0.66, W = 390, H = 590; // a phone held upright (js/logic.js camPos), drawn at its own size

// Where the screen's camera stands, in the rules' grid, for the view drawn (js/render.js frame():
// the sculpture turned by yaw, the camera pitch above level, as far back as camBack says).
function screenCam(st, yaw, pitch) {
  const d = R.camBack(14, ASPECT, st.topY, st.reachR, pitch), sp = Math.sin(pitch), cp = Math.cos(pitch);
  return [st.sx / 2 - cp * d * Math.sin(yaw), st.topY / 2 + sp * d, st.sz / 2 + cp * d * Math.cos(yaw)];
}

function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// Plays level n for `seconds` of game time: crew sent whenever a pad is free (a front that can
// shoot, else any once nothing moves), and every `every` seconds a drag of a tenth of a second let
// go with a flick. Returns every shot with how much of its cube showed on the screen as it left.
function play(n, seed, seconds, every) {
  const L = buildLevel(n), att = new R.Attempt(R.cloneBoard(L.board)), look = V.newLook(), rand = rng(seed);
  const st = att.board;
  V.settleOn(look, st);
  const out = [];
  let clock = 0, down = 0, dir = 1;
  for (let f = 0; f < seconds * 60 && !R.isWon(st); f++) {
    if (R.freeSlot(st) >= 0) {
      const cols = st.columns.map((_, i) => i).filter(i => st.columns[i].length);
      const ready = cols.filter(i => st.exposed[st.columns[i][0].color].size > 0);
      if (ready.length) att.send(ready[0], LAND);
      else if (cols.length && !R.busy(st)) att.send(cols[Math.floor(rand() * cols.length)], LAND);
    }
    // The finger: down, six moves of 24 px a frame, then up while still moving.
    if (f % Math.round(every * 60) === 30) { V.grab(look); down = 6; dir = -dir; }
    if (down) {
      V.drag(look, dir * 24, (rand() - 0.5) * 12);
      if (--down === 0) V.letGo(look, dir * 99, (rand() - 0.5) * 2);
    }
    V.handFrame(look, FRAME, att, true);
    const fresh = [];
    for (let left = FRAME; ;) {
      const speed = R.pace(st, down > 0);
      const need = (GAP - clock) / speed;
      if (left < need) { clock += left * speed; break; }
      V.beforeTick(look, att, null, (FRAME - left + need) / FRAME, FRAME * speed); // the hand as it was at the tick's moment in the frame
      if (V.swingFirst(look, st)) { clock = GAP; break; } // the screen glides to the swing first
      left -= need; clock = 0;
      const was = V.viewOf(st);
      const r = R.tickGame(st);
      V.afterTick(look, was, st);
      for (const s of r.shots) fresh.push({ cell: s.cell, hand: look.hand, speed, swung: st.hold === R.FLIGHT }); // swung: the camera swung round in this tick
    }
    V.boardFrame(look, FRAME, st, true, clock / GAP, GAP);
    if (!fresh.length) continue;
    const cam = screenCam(st, look.yaw, look.pitch), at = R.lookAt(st);
    const px = pixels(st, cam, at, 14, ASPECT, W, H), face = facePixels(cam, at, 14, H);
    // How far the screen is from where the rules looked: the middle of the turning step while it
    // turns (R.viewStep(): finer on a bigger sculpture).
    const vs = R.viewStep(st);
    const rules = R.yawRad(st.spin ? Math.floor(st.yaw / vs) * vs + vs / 2 : st.yaw);
    const off = Math.hypot(V.wrapPi(look.yaw - rules), look.pitch - R.pitchRad(st.pitch));
    for (const s of fresh) out.push({ ...s, tick: st.tick, off, step: vs, share: (px.get(s.cell) || 0) / face });
  }
  return out;
}

test('every shot takes a cube that shows on the screen as drawn the moment it leaves, turning on its own, at 3x and after a flick', () => {
  const shots = [];
  // The treehouse fires dozens of shots during flicks at 1x at any of the sizes tried (main's, and the
  // sculptures at five sixths of their cubes, 19dec), where the other three fire a few or none: the
  // crew here keep every pad busy, so most shots leave at 3x, and a flick holds every shot (R.WHIRL)
  // for its first 0.3 s. Without it, smaller sculptures left no shot checked while 'fling'.
  for (const model of ['teapot', 'birdcage', 'atom', 'treehouse']) {
    const n = LEVELS.findIndex(d => d.model === model);
    for (const s of play(n, 7 + n, 24, 2.5)) shots.push({ level: LEVELS[n].name, ...s });
  }
  const kinds = new Set(shots.map(s => `${s.hand}${s.speed > 1 ? ' 3x' : ''}`));
  for (const k of ['auto', 'auto 3x', 'fling', 'fling 3x']) assert.ok(kinds.has(k), `no shot was checked while ${k} (${[...kinds].join(', ')})`);
  assert.ok(shots.length >= 600, `only ${shots.length} shots were checked`);
  assert.ok(shots.some(s => s.swung), 'no shot was checked as the camera swung round for crew who wait');
  // The rules look from the middle of each step of the turn while it turns (R.viewStep(), js/logic.js:
  // VIEW_STEP, or finer on a bigger sculpture), so a turning screen is up to half a step (2.8 degrees
  // at VIEW_STEP) and one tick's turn from where they looked, and a cube they saw only as a sliver
  // through a gap may not show from there. Nothing else may part them: not the screen trailing the
  // turn, not a swing the screen had not reached.
  const STEP = s => R.yawRad(s.step / 2 + R.TURN) + 1e-6;
  const name = s => `${s.level} tick ${s.tick}: cube ${s.cell} (${s.hand}${s.speed > 1 ? ', 3x' : ''}, the screen ${(s.off * 180 / Math.PI).toFixed(1)} degrees from the rules' view)`;
  const hidden = shots.filter(s => !(s.share > 0));
  assert.ok(shots.every(s => s.step <= R.VIEW_STEP), 'a step of the turn wider than VIEW_STEP');
  assert.deepEqual(hidden.filter(s => s.off > STEP(s)).map(name), [], `shots on a cube the screen did not show, the screen apart from the rules' view`);
  assert.ok(hidden.length <= shots.length / 100, `${hidden.length} of ${shots.length} shots took a cube the screen did not show: ${hidden.slice(0, 5).map(name).join('; ')}`);
});

test('when the board takes the view after a flick, the screen glides from where the player left it, even with a tick in that frame', () => {
  const att = new R.Attempt(R.cloneBoard(buildLevel(0).board)), look = V.newLook(), st = att.board;
  V.settleOn(look, st);
  V.grab(look);
  V.drag(look, 0, 1.5); // a third of a step of the camera's height
  V.letGo(look, 0, 0);
  while (look.hand === 'rest') V.handFrame(look, FRAME, att, true);
  assert.equal(look.hand, 'ramp');
  const p0 = look.pitch, gap = p0 - R.pitchRad(st.pitch);
  assert.ok(Math.abs(gap) > 0.005, `the board took the nearest step of the height, ${gap} radians from the screen`);
  // The frame's tick, as js/main.js runs it, then the screen.
  V.beforeTick(look, att, null);
  assert.equal(V.swingFirst(look, st), false);
  const was = V.viewOf(st);
  R.tickGame(st);
  V.afterTick(look, was, st);
  V.boardFrame(look, FRAME, st, true, 0, GAP);
  assert.ok(Math.abs(look.pitch - p0) < Math.abs(gap) / 2, `the screen jumped ${look.pitch - p0} radians of the ${gap} to the board's height in one frame`);
});

test('when an undo gives the board back the height the player left the camera at, the screen glides there, even with a tick in that frame', () => {
  // The screen shows the camera higher than the height the player left it at (as when it has swung
  // round for crew who wait), turning on its own, and the player undoes a send.
  const att = new R.Attempt(R.cloneBoard(buildLevel(0).board)), look = V.newLook();
  att.send(0, LAND);
  for (let t = 0; t < 10; t++) R.tickGame(att.board);
  V.settleOn(look, att.board);
  const home = att.board.home;
  look.pitch = R.pitchRad(home + 20);
  const p0 = look.pitch;
  att.undo();
  V.keepView(look, att, home);
  const st = att.board, gap = p0 - R.pitchRad(st.pitch);
  assert.ok(Math.abs(gap) > 0.1, `the board took the height the player left the camera at, ${gap} radians from the screen`);
  // The frame's tick, as js/main.js runs it, then the screen.
  V.beforeTick(look, att, null);
  assert.equal(V.swingFirst(look, st), false);
  const was = V.viewOf(st);
  R.tickGame(st);
  V.afterTick(look, was, st);
  V.boardFrame(look, FRAME, st, true, 0, GAP);
  assert.ok(Math.abs(look.pitch - p0) < Math.abs(gap) / 2, `the screen jumped ${look.pitch - p0} radians of the ${gap} to the board's height in one frame`);
});

test('a tilt made while out of room is the height an undo keeps, however long the player waits before tapping', () => {
  // Out of room nothing ticks, and js/main.js tells handFrame the level is not being played. The
  // player tilts the camera low, lets go, and taps to undo after the rest, the sculpture turning on
  // its own again; undo() passes the board's height to keepView, as js/main.js does.
  const att = new R.Attempt(R.cloneBoard(buildLevel(0).board)), look = V.newLook();
  att.send(0, LAND);
  V.settleOn(look, att.board);
  V.grab(look);
  V.drag(look, 0, -150);
  V.letGo(look, 0, 0);
  while (look.hand === 'rest') V.handFrame(look, FRAME, att, false);
  assert.equal(look.hand, 'auto');
  const tilt = R.pitchUnits(look.pitch);
  assert.ok(tilt < R.START_PITCH - 10, `the player tilted the camera low (to ${tilt})`);
  const home = att.board.home;
  att.undo();
  V.keepView(look, att, home);
  assert.deepEqual([att.board.pitch, att.board.home, att.board.spin], [tilt, tilt, R.TURN], 'the board given back keeps the tilt, turning on its own');
});

// A solid red block, n cubes a side: from any view a red crew member has a cube to hit, so a tick
// in which it does not fire is a tick it holds its shot.
const block = n => R.makeBoard({ sx: n, sy: n, sz: n, cells: new Uint8Array(n * n * n).fill(1), palette: ['#f00'] });
const crew = (id, color, count) => ({ id, color, count, hidden: false, home: 0 });
// Frames of `dt` seconds (1/60 unless said) as js/main.js plays them, with no finger down or a finger
// dragging `move` pixels a frame ([sideways, up or down], after V.grab): the player's own motion,
// then the ticks the frame holds at the pace R.pace() says, the board taking the view before each,
// then the screen. For each tick, how far the player turned the board's view since the tick before
// (in steps, either way round) and how many height steps it moved, how many shots left, the pace, and
// how fast the hand turned and tilted the view in that frame, in turning steps and height steps a tick
// at that pace.
function frames(att, look, n, clock = { t: 0 }, dt = FRAME, move = null) {
  const ticks = [];
  for (let f = 0; f < n; f++) {
    const y0 = look.yaw, p0 = look.pitch;
    if (move) V.drag(look, move[0], move[1]); // the finger's moves come before the frame (pointermove)
    V.handFrame(look, dt, att, true);
    const yawRate = Math.abs(look.yaw - y0) / dt, pitchRate = Math.abs(look.pitch - p0) / dt; // radians a second
    for (let left = dt; ;) {
      const st = att.board, speed = R.pace(st, !!move);
      const need = (GAP - clock.t) / speed;
      if (left < need) { clock.t += left * speed; break; }
      const was = st.yaw, wasP = st.pitch;
      V.beforeTick(look, att, null, (dt - left + need) / dt, dt * speed);
      if (V.swingFirst(look, st)) { clock.t = GAP; break; }
      left -= need; clock.t = 0;
      const by = R.turned(st.yaw, -was), view = V.viewOf(st);
      const r = R.tickGame(st);
      V.afterTick(look, view, st);
      ticks.push({
        turn: Math.min(by, R.YAW_STEPS - by), lift: Math.abs(st.pitch - wasP), shots: r.shots.length, speed, hand: look.hand, tick: st.tick, f,
        rate: (yawRate * R.YAW_STEPS * GAP) / (2 * Math.PI * speed), tilt: (pitchRate * (R.PITCH_STEPS - 1) * GAP) / ((R.PITCH_MAX - R.PITCH_MIN) * speed),
      });
    }
    V.boardFrame(look, dt, att.board, true, clock.t / GAP, GAP);
  }
  return ticks;
}

test('a flick holds every shot while the sculpture spins fast, and the crew fire again once it slows (8nov)', () => {
  // A red crew member with plenty to fire, and a pad free with a line behind, so the ticks run at 1x.
  // The player swipes and lets go at the flick's top speed.
  const att = new R.Attempt(block(7)), st = att.board, look = V.newLook();
  st.slots = [crew(0, 0, 300), null];
  st.columns = [[crew(1, 0, 1)]];
  V.settleOn(look, st);
  for (const t of frames(att, look, 20)) assert.ok(t.shots, `turning on its own, the crew fire every tick (tick ${t.tick})`);
  V.grab(look);
  V.letGo(look, V.FLING, 0);
  const ticks = frames(att, look, 200);
  assert.ok(ticks.every(t => t.speed === 1), 'at 1x');
  const fast = ticks.filter(t => t.turn > R.WHIRL), slow = ticks.filter(t => t.turn <= R.WHIRL);
  assert.ok(ticks[0].turn > 2 * R.WHIRL && fast.length >= 6, `the flick turned the board ${ticks.map(t => t.turn).join(', ')} steps a tick`);
  assert.deepEqual(fast.filter(t => t.shots).map(t => `tick ${t.tick}, turned ${t.turn}`), [], 'no shot leaves while it spins fast');
  assert.deepEqual(slow.filter(t => !t.shots).map(t => `tick ${t.tick} (${t.hand}), turned ${t.turn}`), [], 'once it slows, a shot every tick');
  assert.ok(slow.some(t => t.hand === 'fling' && t.turn > 0), 'the crew fire again while the flick still turns it, slower');
  assert.ok(['ramp', 'auto'].every(h => slow.some(t => t.hand === h)), 'and through the rest and the turn coming back after it');
});

test('the sculpture\'s own slow turn fires every tick as before, at 1x and at 3x; a drag fires up to WHIRL steps a tick, and one step faster holds', () => {
  const att = new R.Attempt(block(9)), st = att.board, look = V.newLook();
  st.slots = [crew(0, 0, 300), null];
  st.columns = [[crew(1, 0, 1)]];
  V.settleOn(look, st);
  const clock = { t: 0 };
  const ticks = frames(att, look, 60, clock); // a pad free: 1x
  st.slots[1] = crew(2, 0, 300);
  ticks.push(...frames(att, look, 30, clock)); // every pad taken: 3x
  assert.equal(st.spin, R.TURN, 'turning on its own');
  assert.ok(ticks.some(t => t.speed === 1) && ticks.some(t => t.speed === R.FAST), 'at 1x and at 3x');
  assert.deepEqual(ticks.filter(t => !t.shots).map(t => `tick ${t.tick}`), [], 'a shot every tick');
  // Held and turned by hand the same way every tick (the board takes the view before each tick).
  for (const [by, fires] of [[R.TURN, true], [R.WHIRL, true], [R.WHIRL + 1, false], [R.WHIRL, true], [0, true]]) {
    for (let k = 0; k < 10; k++) {
      att.view(R.turned(st.yaw, by), st.pitch, 0);
      assert.equal(R.tickGame(st).shots.length > 0, fires, `turned ${by} steps a tick, the crew ${fires ? 'fire' : 'hold'} (tick ${st.tick})`);
    }
  }
});

test('a saved attempt plays back to the same cubes across a moment the crew held their shots', () => {
  // The player spins the sculpture by hand before anything is sent (a quiet board, but with a view
  // set every tick, so a replay runs those ticks too), then holds it still as red is sent: the tick
  // right after the spin holds too (a slow frame shows one view for two ticks), and red fires on the
  // next. Later a flick, with a change the same tick replaces each time and green sent while it still
  // spins fast, then slowing; then the sculpture is let go to turn on its own.
  const start = block(7);
  start.slots = [null, null];
  start.columns = [[crew(0, 0, 100)], [crew(1, 0, 100)]];
  const att = new R.Attempt(R.cloneBoard(start));
  const p = att.board.pitch;
  for (let k = 0; k < 5; k++) { att.view(R.turned(att.board.yaw, 300), p, 0); R.tickGame(att.board); }
  assert.ok(att.send(0), 'red is sent');
  assert.equal(R.tickGame(att.board).shots.length, 0, 'the tick right after the spin holds too');
  assert.equal(R.tickGame(att.board).shots.length, 1, 'held still, red fires on the next');
  for (let k = 0; k < 10; k++) R.tickGame(att.board);
  const held = [];
  // The flick's turns a tick at 45 ticks a second: the same speeds as 60, 52, 45 ... 8 steps a tick
  // were at 30 (2dec).
  for (const by of [40, 35, 30, 25, 21, 17, 14, 11, 9, 7, 6, 5, 0, 0]) {
    const y = att.board.yaw;
    att.view(R.turned(y, 1000), p, 0);
    att.view(R.turned(y, by), p, 0);
    if (by === 25) assert.ok(att.send(1), 'green is sent');
    held.push([by, R.tickGame(att.board).shots.length]);
  }
  assert.deepEqual(held.filter(([by]) => by > R.WHIRL).map(([, n]) => n), [0, 0, 0, 0, 0, 0, 0], 'no shot leaves while it spins fast');
  assert.ok(held.filter(([by]) => by <= R.WHIRL).every(([, n]) => n === 2), `red and green fire once it slows (${held.join(' ')})`);
  att.view(att.board.yaw, p, R.TURN);
  for (let k = 0; k < 30; k++) R.tickGame(att.board);
  const back = R.Attempt.restore(start, JSON.parse(JSON.stringify(att.save())));
  assert.ok(back, 'the save plays back');
  const of = a => [R.checkOf(a.board), a.board.slots.map(s => s && s.count), a.board.flying.map(f => f.cell), a.board.yaw];
  assert.deepEqual(of(back), of(att), 'to the same cubes, crew and shots in the air');
});

test('a saved attempt plays back to the same cubes when the player takes the sculpture after a quiet stretch a replay skips over', () => {
  // Red's cubes show only from below: red is sent, the camera swings down to them, and once red is
  // done the board is quiet a while, the sculpture turning on its own and the camera gliding back up
  // (a replay skips straight over it, R.advance). Then the player holds the sculpture where it is and
  // sends green, and a tick later tilts it three steps of height. The hold measures the hand from the
  // tick before and from the last tick the view moved (WHIRL), so a skip must leave both where the
  // ticks it skipped would: held still, green fires at once, and the tilt holds.
  const sx = 7, sy = 3, sz = 7, cells = new Uint8Array(sx * sy * sz).fill(1);
  for (let x = 1; x < sx - 1; x++) for (let z = 1; z < sz - 1; z++) cells[x + sx * sy * z] = 2;
  const start = R.makeBoard({ sx, sy, sz, cells, palette: ['#0f0', '#f00'] });
  start.slots = [null, null];
  start.columns = [[crew(0, 1, 10)], [crew(1, 0, 60)]];
  const att = new R.Attempt(R.cloneBoard(start)), st = () => att.board;
  assert.ok(att.send(0), 'red is sent');
  while ((st().slots.some(s => s) || st().flying.length) && st().tick < 4 * R.SEEK) R.tickGame(st());
  const low = st().pitch;
  for (let k = 0; k < 20; k++) R.tickGame(st());
  assert.ok(st().spin && st().pitch > low && st().pitch < st().home, `the camera glides back up from ${low} as the sculpture turns (at ${st().pitch})`);
  att.view(st().yaw, st().pitch, 0);
  assert.ok(att.send(1), 'green is sent');
  const fired = [R.tickGame(st()).shots.length];
  att.view(st().yaw, st().pitch + 3, 0);
  fired.push(R.tickGame(st()).shots.length);
  assert.deepEqual(fired, [1, 0], 'held still, green fires at once; tilted three steps a tick later, it holds');
  for (let k = 0; k < 20; k++) R.tickGame(st());
  const back = R.Attempt.restore(start, JSON.parse(JSON.stringify(att.save())));
  assert.ok(back, 'the save plays back');
  const of = a => [R.checkOf(a.board), a.board.slots.map(s => s && s.count), a.board.flying.map(f => f.cell), a.board.yaw, a.board.pitch];
  assert.deepEqual(of(back), of(att), 'to the same cubes, crew, shots in the air and view');
});

test('the crew hold their shots by how fast the hand turns the sculpture, however the ticks fall in frames: at 4x, in slow frames, and in a slow drag (8nov)', () => {
  // A flick at its top speed with every pad taken runs at 4x, three ticks a frame, each taking the hand
  // as it was at its moment in the frame: the flick turns it about 9 steps a tick, under WHIRL, so
  // after the frame that takes it from turning on its own, every tick of every frame fires alike. (A
  // block of eleven: at 45 ticks a second the two crew fire half again as many shots in these frames,
  // more than a block of seven shows cubes for.)
  {
    const att = new R.Attempt(block(11)), st = att.board, look = V.newLook();
    st.slots = [crew(0, 0, 300), crew(2, 0, 300)];
    st.columns = [[crew(1, 0, 1)]];
    V.settleOn(look, st);
    frames(att, look, 20);
    V.grab(look);
    V.letGo(look, V.FLING, 0);
    const ticks = frames(att, look, 40);
    assert.ok(ticks.every(t => t.speed === R.FAST && t.rate < R.WHIRL), 'at 4x the flick turns it under WHIRL steps a tick');
    assert.deepEqual(ticks.filter(t => t.f > 0 && !t.shots).map(t => `tick ${t.tick} (frame ${t.f}), turned ${t.turn}`), [], 'every tick of every frame fires');
  }
  // At 1x in frames of 45 ms, two or three ticks a frame: no shot leaves while the flick turns it more
  // than half again WHIRL steps a tick, and none waits once it turns less than WHIRL / 1.5 (the board
  // takes the view only once the hand is YAW_FOLLOW steps on, so near WHIRL a frame's ticks can go
  // either way).
  {
    const att = new R.Attempt(block(7)), st = att.board, look = V.newLook(), clock = { t: 0 };
    st.slots = [crew(0, 0, 300), null];
    st.columns = [[crew(1, 0, 1)]];
    V.settleOn(look, st);
    frames(att, look, 20, clock, 0.045);
    V.grab(look);
    V.letGo(look, V.FLING, 0);
    const ticks = frames(att, look, 40, clock, 0.045);
    const name = t => `tick ${t.tick} (frame ${t.f}, ${t.rate.toFixed(1)} steps a tick)`;
    assert.ok(ticks.every(t => t.speed === 1) && ticks.some((t, i) => i && t.f === ticks[i - 1].f), 'at 1x, with frames of two ticks');
    assert.deepEqual(ticks.filter(t => t.shots && t.rate > 1.5 * R.WHIRL).map(name), [], 'no shot leaves while it spins fast');
    assert.deepEqual(ticks.filter(t => !t.shots && t.rate < R.WHIRL / 1.5).map(name), [], 'once it slows, a shot every tick');
  }
  // A finger held still, then dragging 60 pixels a second (about 10 steps a tick), started on a tick's
  // frame or the frame before: the board takes the view only once the hand is YAW_FOLLOW steps away
  // (js/view.js beforeTick), and the drag fires every tick all the same.
  for (const still of [20, 21]) {
    const att = new R.Attempt(block(7)), st = att.board, look = V.newLook(), clock = { t: 0 };
    st.slots = [crew(0, 0, 3000), null];
    st.columns = [[crew(1, 0, 1)]];
    V.settleOn(look, st);
    V.grab(look);
    frames(att, look, still, clock, FRAME, [0, 0]);
    const ticks = frames(att, look, 40, clock, FRAME, [1, 0]);
    assert.ok(ticks.every(t => t.rate < R.WHIRL), 'a drag slower than WHIRL');
    assert.deepEqual(ticks.filter(t => !t.shots).map(t => `tick ${t.tick}, turned ${t.turn}`), [], `it fires every tick (still for ${still} frames first)`);
  }
});

test('a fast tilt by hand holds the shots as a fast turn does, and a slow tilt fires every tick', () => {
  // From the lowest view the player holds the sculpture still a moment, then drags up: 12 pixels a
  // frame tilts it about four steps of height a tick, 1 pixel a frame one step in every three (at 45
  // ticks a second; the hold's tilt is two steps in three ticks, as a step a tick was at 30). The
  // first tick after the still moment may see too little of the move to tell it from a slow tilt
  // (WHIRL in js/logic.js); every tick after it holds.
  for (const [px, fast] of [[12, true], [1, false]]) {
    const att = new R.Attempt(block(7)), st = att.board, look = V.newLook(), clock = { t: 0 };
    st.slots = [crew(0, 0, 3000), null];
    st.columns = [[crew(1, 0, 1)]];
    V.settleOn(look, st);
    V.grab(look);
    V.drag(look, 0, -1000);
    frames(att, look, 20, clock, FRAME, [0, 0]);
    const ticks = frames(att, look, 16, clock, FRAME, [0, px]);
    assert.ok(ticks.every(t => (fast ? t.tilt > 4 / 3 : t.tilt < 2 / 3)), `tilting ${ticks.map(t => t.tilt.toFixed(1)).join(', ')} steps a tick`);
    const fired = ticks.slice(1).map(t => t.shots > 0);
    assert.deepEqual(fired, fired.map(() => !fast), fast ? 'a fast tilt holds every tick' : 'a slow tilt fires every tick');
  }
});

test('a steady tilt between one and two times the hold\'s speed holds every tick after the first that moves the height, though the height moves in some ticks and not in others', () => {
  // As above, dragging up 3 and 4 pixels a frame, about 0.9 and 1.2 steps of height a tick (1.4 and
  // 1.9 at 30 ticks a second, 2dec), one and a half and two times the hold's two steps in three ticks.
  // The height moves in whole steps, so the board sees it move in some ticks and not in others (8nov).
  // Once the finger stops, the crew fire again. Each tick takes the hand as it was at its moment, so a
  // tick at the very start of a frame sees the frame before: the first tick that sees the height move
  // may not tell yet, and the first that sees it still may hold on.
  for (const px of [3, 4]) {
    const att = new R.Attempt(block(7)), st = att.board, look = V.newLook(), clock = { t: 0 };
    st.slots = [crew(0, 0, 3000), null];
    st.columns = [[crew(1, 0, 1)]];
    V.settleOn(look, st);
    V.grab(look);
    V.drag(look, 0, -1000);
    frames(att, look, 20, clock, FRAME, [0, 0]);
    const ticks = frames(att, look, 16, clock, FRAME, [0, px]);
    assert.ok(ticks.every(t => t.tilt > 2 / 3 && t.tilt < 4 / 3), `tilting ${ticks.map(t => t.tilt.toFixed(1)).join(', ')} steps a tick`);
    const moved = ticks.findIndex(t => t.lift);
    assert.ok(moved >= 0 && moved <= 1, `the height moves from the first tick that sees the drag (tick ${moved + 1})`);
    assert.deepEqual(ticks.slice(moved + 1).filter(t => t.shots).map(t => `tick ${t.tick}`), [], `${px} pixels a frame holds every tick after the first that moves the height`);
    const still = frames(att, look, 10, clock, FRAME, [0, 0]);
    const stopped = still.findIndex(t => !t.lift);
    assert.ok(stopped >= 0 && stopped <= 1, `the height stands still from the first tick that sees the finger stop (tick ${stopped + 1})`);
    assert.deepEqual(still.slice(stopped + 1).filter(t => !t.shots).map(t => `tick ${t.tick}`), [], 'held still again, the crew fire every tick after the first that sees the height still');
  }
});

test('a tick that sees the hand move again reads its speed afresh: right after a fast turn, a slow one fires', () => {
  // Held still, then turned by hand 10, 40, 10, 10, 40, 0 and 0 steps a tick, the board taking each
  // view before its tick. A turn of 40, more than twice WHIRL, also holds the next tick when that tick
  // sees the same view (a slow frame shows one view for two ticks, as at the end), but not when it
  // sees the hand move again, slowly.
  const att = new R.Attempt(block(9)), st = att.board;
  st.slots = [crew(0, 0, 3000), null];
  st.columns = [[crew(1, 0, 1)]];
  att.view(st.yaw, st.pitch, 0);
  for (let k = 0; k < 3; k++) R.tickGame(st);
  const turns = [10, 40, 10, 10, 40, 0, 0];
  const fired = turns.map(by => { att.view(R.turned(st.yaw, by), st.pitch, 0); return R.tickGame(st).shots.length > 0; });
  assert.deepEqual(fired, [true, false, true, true, false, false, true], `turned ${turns.join(', ')} steps a tick`);
});

test('ticks that hold the shots while the player turns the sculpture fast are not ticks the crew waited, so they never end in out of room', () => {
  // Every pad taken and a crew member in line, the crew able to hit from any view; the player turns
  // the sculpture twice WHIRL steps a tick for longer than the crew may wait (twice STALL).
  const att = new R.Attempt(block(7)), st = att.board;
  st.slots = [crew(0, 0, 5000), crew(2, 0, 5000)];
  st.columns = [[crew(1, 0, 1)]];
  let shots = 0;
  for (let k = 0; k < 2 * R.STALL + 30; k++) {
    att.view(R.turned(st.yaw, 2 * R.WHIRL), st.pitch, 0);
    shots += R.tickGame(st).shots.length;
  }
  assert.equal(shots, 0, 'the crew held their shots');
  assert.deepEqual([st.quiet, R.isJammed(st)], [0, false], 'and did not wait, so the board is not out of room');
});

test('a frame whose pace goes from 1x to 4x between its ticks never turns the board back against a fast turn', () => {
  // A flick turns the sculpture fast over a frame: its first tick, at 1x, takes the view where the
  // screen shows it now. A crew member lands, R.pace() goes to 4x, and the next tick in the same
  // frame sees the same move over four times the time: it must not read it as slow and take a view
  // from earlier in the frame.
  const att = new R.Attempt(R.cloneBoard(buildLevel(0).board)), look = V.newLook();
  V.settleOn(look, att.board);
  look.hand = 'fling';
  look.fromY = look.yaw; look.fromP = look.pitch;
  look.yaw += 0.033; // 2 radians a second over the frame: faster than HELD_TURN at 1x, slower at 4x
  V.beforeTick(look, att, null, 0.3, FRAME);
  const first = att.board.yaw;
  assert.equal(first, R.yawUnits(look.yaw), 'the 1x tick takes the view on the screen now');
  V.beforeTick(look, att, null, 0.5, FRAME * R.FAST);
  assert.equal(att.board.yaw, first, 'the 4x tick after it does not turn the board back');
});

// ---- The pinch's lens (19dec, js/view.js): the picture zooms and pans; the rules never see it ----

const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

test('one cube\'s width at 1x is the yardstick the sight checks measure by, on every level, and the pinch zooms to 45 px a cube within 1.5 to 6.5 times', () => {
  for (let n = 0; n < LEVELS.length; n++) {
    const st = buildLevel(n).board;
    for (const pitch of [R.pitchRad(R.START_PITCH), R.pitchRad(R.PITCH_MIN), R.pitchRad(R.PITCH_MAX)]) {
      const cube = V.cubeAt1(14, ASPECT, H, st.topY, st.reachR, pitch);
      const side = Math.sqrt(facePixels(screenCam(st, 0, pitch), R.lookAt(st), 14, H));
      assert.ok(near(cube, side, 1e-6), `${LEVELS[n].name}: ${cube} px against ${side}`);
      const most = V.zoomMax(cube);
      assert.ok(most >= V.ZOOM_LEAST && most <= V.ZOOM_MOST, `${LEVELS[n].name}: up to ${most} times`);
      // 45 px a cube at the most, unless the 1.5 or 6.5 times bound stops it first.
      if (most > V.ZOOM_LEAST && most < V.ZOOM_MOST) assert.ok(near(cube * most, V.ZOOM_CUBE, 1e-6));
    }
  }
  // The doughnut (level 1) and the atom (level 20) at the test's phone stage, 390 x 590 px.
  const at = n => { const st = buildLevel(n).board; return V.cubeAt1(14, ASPECT, H, st.topY, st.reachR, R.pitchRad(R.START_PITCH)); };
  const doughnut = at(0), atom = at(19);
  assert.ok(doughnut > atom * 2, `doughnut ${doughnut} px, atom ${atom} px a cube`);
  assert.ok(V.zoomMax(doughnut) < V.zoomMax(atom));
  assert.equal(V.zoomMax(2), V.ZOOM_MOST);
  assert.equal(V.zoomMax(200), V.ZOOM_LEAST);
  assert.ok(near(V.zoomMax(15), 3));
});

test('the pinch\'s zoom stops dead at 1 time and at its most, however far the fingers go', () => {
  const most = 3;
  assert.equal(V.lensAt(0.4, 0, 0, 0.5, 0.5, most).zoom, 1);
  assert.equal(V.lensAt(9, 0, 0, 0.5, 0.5, most).zoom, most);
  let lens = { zoom: 1, panX: 0, panY: 0 };
  for (let k = 0; k < 20; k++) lens = V.zoomAbout(lens, 1.25, 0.3, 0.7, most); // the + key, over and over
  assert.equal(lens.zoom, most);
  for (let k = 0; k < 20; k++) lens = V.zoomAbout(lens, 1 / 1.25, 0.9, 0.1, most);
  assert.deepEqual(lens, { zoom: 1, panX: 0, panY: 0 }); // all the way out, the whole sculpture, in the middle
  // A largest zoom under 1 (never, but) still leaves the whole sculpture.
  assert.equal(V.lensAt(2, 0, 0, 0.5, 0.5, 0.5).zoom, 1);
});

test('the point between the fingers stays under them as they spread and move, and a pan never leaves the whole sculpture\'s frame', () => {
  const rand = rng(19), most = 6.5;
  for (let k = 0; k < 2000; k++) {
    const lens = V.lensAt(1 + rand() * 5.5, (rand() - 0.5) * 0.6, (rand() - 0.5) * 0.6, 0.5, 0.5, most);
    const u = rand(), v = rand(), [fx, fy] = V.frameAt(lens, u, v);
    // Zoomed about (u, v), the same frame point shows at (u, v) again, as far as the edges allow.
    const k2 = 0.6 + rand() * 1.2, next = V.zoomAbout(lens, k2, u, v, most);
    const room = 0.5 - 0.5 / next.zoom;
    assert.ok(Math.abs(next.panX) <= room + 1e-12 && Math.abs(next.panY) <= room + 1e-12, `pan ${next.panX}, ${next.panY} at ${next.zoom}`);
    const [gx, gy] = V.frameAt(next, u, v);
    const freeX = Math.abs(fx - (u - 0.5) / next.zoom) < room, freeY = Math.abs(fy - (v - 0.5) / next.zoom) < room;
    if (freeX) assert.ok(near(gx, fx, 1e-9), `x drifted ${gx - fx}`);
    if (freeY) assert.ok(near(gy, fy, 1e-9), `y drifted ${gy - fy}`);
    // Every corner of the window shows a point of the 1-time frame.
    for (const [cu, cv] of [[0, 0], [1, 1]]) {
      const [x, y] = V.frameAt(next, cu, cv);
      assert.ok(x >= -0.5 - 1e-12 && x <= 0.5 + 1e-12 && y >= -0.5 - 1e-12 && y <= 0.5 + 1e-12, `corner at ${x}, ${y}`);
    }
  }
  // Two fingers moving together, without spreading, pan the picture with them.
  const z = V.lensAt(3, 0, 0, 0.5, 0.5, most), [fx, fy] = V.frameAt(z, 0.5, 0.5);
  const moved = V.lensAt(3, fx, fy, 0.6, 0.45, most);
  assert.ok(near(V.frameAt(moved, 0.6, 0.45)[0], fx) && near(V.frameAt(moved, 0.6, 0.45)[1], fy));
  assert.ok(moved.panX < 0 && moved.panY > 0); // the picture went right and up with the fingers
});

test('the fit button shows only above 1.05 times and not while easing back, and the ease ends at the whole sculpture', () => {
  assert.equal(V.fitShown(1), false);
  assert.equal(V.fitShown(1.05), false);
  assert.equal(V.fitShown(1.06), true);
  assert.equal(V.fitShown(4, true), false);
  const from = { zoom: 4, panX: 0.2, panY: -0.3 };
  assert.deepEqual(V.easeHome(from, 0, V.FIT_MS), from);
  assert.deepEqual(V.easeHome(from, V.FIT_MS, V.FIT_MS), { zoom: 1, panX: 0, panY: 0 });
  assert.deepEqual(V.easeHome(from, 900, V.FIT_MS), { zoom: 1, panX: 0, panY: 0 });
  let last = from.zoom;
  for (let ms = 10; ms < V.FIT_MS; ms += 10) {
    const l = V.easeHome(from, ms, V.FIT_MS);
    assert.ok(l.zoom < last && l.zoom > 1, `${ms} ms: ${l.zoom}`); // straight down to 1, never past it
    assert.ok(Math.abs(l.panX) <= 0.5 - 0.5 / l.zoom + 1e-12 && Math.abs(l.panY) <= 0.5 - 0.5 / l.zoom + 1e-12); // inside the frame all the way
    last = l.zoom;
  }
});

test('zoomed in, a drag turns and tilts the sculpture by as much less, and at 1x as before', () => {
  const a = V.newLook(), b = V.newLook();
  V.grab(a); V.grab(b);
  V.drag(a, 40, 10); V.drag(b, 40, 10, 1);
  assert.deepEqual([a.yaw, a.pitch], [b.yaw, b.pitch]);
  const c = V.newLook(), y0 = c.yaw, p0 = c.pitch;
  V.grab(c); V.drag(c, 40, 10, 4);
  assert.ok(near(c.yaw - y0, (40 / 4) * V.TURN_PX) && near(c.pitch - p0, (10 / 4) * V.TILT_PX));
  const d = V.newLook(); V.grab(d); V.drag(d, 40, 10, 0.5); // under 1 (never) turns as at 1x
  assert.deepEqual([d.yaw, d.pitch], [a.yaw, a.pitch]);
});

test('a ball is 0.8 of a cube across, never under 4 px nor over 12', () => {
  assert.equal(ballPx(2), 4);
  assert.ok(near(ballPx(10), 8));
  assert.equal(ballPx(40), 12);
});

test('a pinch holds the view still for as long as any finger is down, and the rest before its own turn starts only once they are all up', () => {
  // js/main.js: the first finger grabs the view, the second starts the pinch and keeps the view held
  // as a drag that does not move (19dec: it let go there, the rest ran out under the fingers and
  // the sculpture slid round in the middle of a pinch). The crew fire all the while.
  const att = new R.Attempt(R.cloneBoard(buildLevel(0).board)), look = V.newLook(), st = att.board;
  V.settleOn(look, st);
  V.grab(look); // the first finger
  V.grab(look); // the second: the pinch
  const yaw = look.yaw, pitch = look.pitch;
  let clock = 0, shots = 0;
  for (let f = 0; f < 6 * 60; f++) { // six seconds of pinching, then a lone finger left on the glass
    if (R.freeSlot(st) >= 0) { const i = st.columns.findIndex(c => c.length); if (i >= 0) att.send(i, LAND); }
    V.handFrame(look, FRAME, att, true);
    for (clock += FRAME; clock >= GAP; clock -= GAP) {
      V.beforeTick(look, att, null);
      if (V.swingFirst(look, st)) break;
      const was = V.viewOf(st);
      shots += R.tickGame(st).shots.length;
      V.afterTick(look, was, st);
    }
    V.boardFrame(look, FRAME, st, true, Math.min(1, clock / GAP), GAP);
    assert.equal(look.hand, 'drag', `frame ${f}: the hand went ${look.hand} with fingers still down`);
    assert.deepEqual([look.yaw, look.pitch], [yaw, pitch], `frame ${f}: the view moved under the fingers`);
  }
  assert.ok(shots > 0, 'the crew fired while the fingers were down');
  // Every finger up: the usual rest, REST seconds, and then the sculpture's own turn comes back.
  V.letGo(look, 0, 0);
  let rest = 0;
  while (look.hand === 'rest') { V.handFrame(look, FRAME, att, true); rest += FRAME; }
  assert.equal(look.hand, 'ramp');
  assert.ok(Math.abs(rest - V.REST) <= FRAME + 1e-9, `the rest took ${rest} s`);
});

test('the lens stays a number when the stage has no size yet', () => {
  // js/main.js sets the lens at every level's start, the first one before the 3D stage (and its
  // cube size) has arrived: zoomMax(undefined) was NaN, and so was every lens after it until a fit.
  assert.equal(V.zoomMax(undefined), V.ZOOM_MOST);
  assert.equal(V.zoomMax(NaN), V.ZOOM_MOST);
  assert.deepEqual(V.lensAt(1, 0, 0, 0.5, 0.5, V.zoomMax(undefined)), { zoom: 1, panX: 0, panY: 0 });
  assert.deepEqual(V.lensAt(NaN, NaN, NaN, 0.5, 0.5, NaN), { zoom: 1, panX: 0, panY: 0 });
  const l = V.zoomAbout(V.lensAt(1, 0, 0, 0.5, 0.5, NaN), 1.25, 0.6, 0.4, V.zoomMax(6));
  assert.ok(Object.values(l).every(Number.isFinite) && near(l.zoom, 1.25), JSON.stringify(l));
});
