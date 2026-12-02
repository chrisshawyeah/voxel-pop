// The screen and the rules look from the same place: every cube a crew member shoots at shows on
// the screen as drawn in the frame its shot leaves, while the sculpture turns on its own (at 1x and
// at 3x) and after a flick lets it go (Chris, 8nov: "sometimes when i let it go it starts spinning
// and breaking blocks i can't see"). The level is played as js/main.js plays it: frames of 1/60 s,
// the player's own motion first (js/view.js handFrame), then the ticks the frame holds at the pace
// R.pace() says, the board taking the player's view before each (beforeTick), then the view the
// screen draws (boardFrame). tools/screen-check.mjs checks the same in a real browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS, buildLevel } from '../js/levels.js';
import * as R from '../js/logic.js';
import * as V from '../js/view.js';
import { pixels, facePixels } from '../tools/sight.mjs';

const GAP = 1 / 30, LAND = 5, FRAME = 1 / 60;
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
      V.beforeTick(look, att, null);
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
    // How far the screen is from where the rules looked: the middle of the turning step while it turns.
    const rules = R.yawRad(st.spin ? Math.floor(st.yaw / R.VIEW_STEP) * R.VIEW_STEP + R.VIEW_STEP / 2 : st.yaw);
    const off = Math.hypot(V.wrapPi(look.yaw - rules), look.pitch - R.pitchRad(st.pitch));
    for (const s of fresh) out.push({ ...s, tick: st.tick, off, share: (px.get(s.cell) || 0) / face });
  }
  return out;
}

test('every shot takes a cube that shows on the screen as drawn the moment it leaves, turning on its own, at 3x and after a flick', () => {
  const shots = [];
  for (const model of ['teapot', 'birdcage', 'atom']) {
    const n = LEVELS.findIndex(d => d.model === model);
    for (const s of play(n, 7 + n, 24, 2.5)) shots.push({ level: LEVELS[n].name, ...s });
  }
  const kinds = new Set(shots.map(s => `${s.hand}${s.speed > 1 ? ' 3x' : ''}`));
  for (const k of ['auto', 'auto 3x', 'fling', 'fling 3x']) assert.ok(kinds.has(k), `no shot was checked while ${k} (${[...kinds].join(', ')})`);
  assert.ok(shots.length >= 600, `only ${shots.length} shots were checked`);
  assert.ok(shots.some(s => s.swung), 'no shot was checked as the camera swung round for crew who wait');
  // The rules look from the middle of each VIEW_STEP of the turn while it turns (js/logic.js), so a
  // turning screen is up to half a step (2.8 degrees) and one tick's turn from where they looked, and
  // a cube they saw only as a sliver through a gap may not show from there. Nothing else may part
  // them: not the screen trailing the turn, not a swing the screen had not reached.
  const STEP = R.yawRad(R.VIEW_STEP / 2 + R.TURN) + 1e-6;
  const name = s => `${s.level} tick ${s.tick}: cube ${s.cell} (${s.hand}${s.speed > 1 ? ', 3x' : ''}, the screen ${(s.off * 180 / Math.PI).toFixed(1)} degrees from the rules' view)`;
  const hidden = shots.filter(s => !(s.share > 0));
  assert.deepEqual(hidden.filter(s => s.off > STEP).map(name), [], `shots on a cube the screen did not show, the screen apart from the rules' view`);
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
