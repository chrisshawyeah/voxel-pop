// The view on the screen, frame by frame: where js/render.js shows the sculpture turned (yaw) and the
// camera tilted (pitch), in radians. The crew hit only what the camera sees, so the view is part of
// the board (st.yaw, st.pitch and st.spin in js/logic.js), and every cube a crew member shoots at
// must show on the screen as drawn at that moment (test/view.test.mjs, tools/screen-check.mjs).
//
// `look.hand` says who has the view:
//   'drag'  a finger or the mouse turns and tilts it (js/main.js moves look.yaw and look.pitch);
//   'hold'  fingers are down but none turns it (a pinch, and a finger left after one): it stays
//           still, with no rest counting down, until every finger is up (19dec);
//   'fling' let go while still moving: it turns on, slowing, at look.vy and look.vp;
//   'rest'  it stays still for REST seconds;
//   'ramp'  the board takes the view and the sculpture's own turn comes back, one step every other tick;
//   'auto'  it turns on its own, as the rules turn it.
// While the player has it (drag, hold, fling, rest) the board takes the view on the screen before every
// tick (beforeTick), so the rules look from where the screen shows it. Otherwise the screen shows the
// board's own view, turning between two ticks as the rules will turn it (boardFrame); a jump of the
// board's view (the camera swinging round for crew who wait, a step of its height) glides on the
// screen instead (afterTick), and nothing else lags behind the board.
import * as R from './logic.js';

export const FLING = 2.4;    // the fastest turn a flick leaves, radians a second
export const REST = 0.9;     // seconds the sculpture stays still after a drag before turning on its own
export const YAW_FOLLOW = 5; // turning steps (0.44 degrees) the hand moves before the board takes the new view (8 until 2dec)
// A jump of the board's view closes on the screen at this rate, about 0.13 s: 12 until 2dec, half
// again as fast since, as the ticks are.
export const GLIDE = 18;

export const wrapPi = a => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
export const tilted = p => Math.max(R.PITCH_MIN, Math.min(R.PITCH_MAX, p));
export const newLook = () => ({ yaw: R.yawRad(R.START_YAW), pitch: R.pitchRad(R.START_PITCH), hand: 'auto', vy: 0, vp: 0, rest: 0, gy: 0, gp: 0 });

// The finger (js/main.js passes its moves on): down takes the view, a move turns and tilts it, and
// letting go leaves it turning at the finger's speed (at most FLING), or still.
export const TURN_PX = 0.011; // radians of turn per pixel dragged sideways
export const TILT_PX = 0.007; // radians of tilt per pixel dragged up or down
export function grab(look) { look.hand = 'drag'; look.vy = look.vp = 0; look.gy = look.gp = undefined; look.to = null; }
// A pinch's fingers keep the view still and turn nothing, however long they stay down; the last one
// up lets go (letGo(look, 0, 0)), and only then does the rest count down.
export function hold(look) { grab(look); look.hand = 'hold'; }
// Zoomed in by the pinch (`zoom` times, the lens below), a pixel turns and tilts it that many times
// less, so the cubes under the finger keep up with it as they do at 1 time (19dec).
export function drag(look, dx, dy, zoom = 1) {
  const z = Math.max(1, zoom);
  look.yaw += (dx / z) * TURN_PX;
  look.pitch = tilted(look.pitch + (dy / z) * TILT_PX);
}
export function letGo(look, vy, vp) {
  look.vy = Math.max(-FLING, Math.min(FLING, vy));
  look.vp = Math.max(-FLING / 2, Math.min(FLING / 2, vp));
  look.hand = Math.abs(look.vy) > 0.04 || Math.abs(look.vp) > 0.04 ? 'fling' : 'rest';
  look.rest = REST;
}

// The player's own motion this frame, before the rules tick: a flick turning on and slowing, then
// the rest; after the rest, while a level is being played, the board takes the view and the
// sculpture's own turn comes back (ramp).
export function handFrame(look, dt, att, playing) {
  if (look.hand === 'fling') {
    look.yaw += look.vy * dt;
    look.pitch = tilted(look.pitch + look.vp * dt);
    const k = Math.pow(0.03, dt);
    look.vy *= k; look.vp *= k;
    if (Math.abs(look.vy) < 0.04 && Math.abs(look.vp) < 0.04) { look.hand = 'rest'; look.rest = REST; }
  } else if (look.hand === 'rest') {
    look.rest -= dt;
    if (look.rest <= 0) {
      if (playing) { // the board takes the view to its nearest step, and the screen glides the rest of the way: the gap is taken here, as a tick in this frame (afterTick) comes before boardFrame
        att.view(R.yawUnits(look.yaw), R.pitchUnits(look.pitch), 0); look.hand = 'ramp';
        const st = att.board;
        look.gy = wrapPi(look.yaw - R.yawRad(st.yaw)); look.gp = look.pitch - R.pitchRad(st.pitch);
      }
      else { // between levels and out of room nothing ticks to take the view; out of room, an undo still keeps the height the player tilted the camera to (js/main.js undo, keepView)
        att.board.home = R.pitchUnits(look.pitch); look.hand = 'auto';
      }
    }
  }
}

// Before each tick: while the player has the sculpture (dragging, a flick, the rest after it), the
// board takes their view, as far as the rules can tell (the sculpture's turning step, the camera's
// height, standing still), and `at`, where a finger aims (null with none); after the rest the
// sculpture's own turn comes back one step every other tick. A view set is also the height the
// camera comes back to (R.setView), so while the camera has swung away for crew who wait the turn
// waits too, and the camera still comes back to the height the player left it at.
// `part` is how far into this frame the tick falls (0 to 1) and `dt` the frame's length at normal
// speed, its seconds times the pace (js/main.js tick()): the hand moves in real time and the screen shows it once a frame, so the board takes the
// view the hand had at that moment, that far from where the frame before showed it (look.fromY,
// look.fromP, boardFrame) to where this one does. Every tick then sees the hand's speed over one
// tick, however the ticks fall in frames (2dec: at 45 ticks a second, one frame of 1/60 s in four
// runs no tick, and the tick after it saw the turn of two frames, half again a tick's), which is how
// the rules tell a fast turn (R.WHIRL), and the screen is that frame's move ahead of the board at
// most. A hand that moved faster than HELD_TURN or HELD_TILT over the frame (four times as fast at
// 4x, where a flick never holds) is taken where the screen shows it now, as before: each tick then sees at least a frame of a move every tick holds for
// anyway, so a tick at the very start of the frame does not fire from a view the screen has left
// (2dec: in tools/screen-check.mjs a swipe's first tick fired so, and its shot landed turned 125
// degrees away).
// They are the speeds at which a tick that sees three quarters of a tick's move (one frame of 1/60 s)
// still sees more than WHIRL steps of turn, or a whole step of height.
export const HELD_TURN = (4 / 3) * R.yawRad(R.WHIRL) * R.TICK_RATE; // radians a second, 1.1
export const HELD_TILT = (4 / 3) * ((R.PITCH_MAX - R.PITCH_MIN) / (R.PITCH_STEPS - 1)) * R.TICK_RATE; // 1.8
export function beforeTick(look, att, at = null, part = 1, dt = 0) {
  const st = att.board;
  if (look.hand === 'auto') return;
  if (look.hand === 'ramp') {
    if (st.spin >= R.TURN) { look.hand = 'auto'; return; }
    if (st.tick % 2 === 0 && look.rampAt !== st.tick && st.pitch === st.home) { look.rampAt = st.tick; att.view(st.yaw, st.pitch, st.spin + 1); } // once a tick, however often it is asked (swingFirst)
    return;
  }
  // Held, the rules look from exactly where the sculpture stands, so the board follows the hand to
  // within YAW_FOLLOW steps (under a degree), not every step, to keep the saved views few.
  const was = look.fromY !== undefined && part < 1 && dt > 0 &&
    Math.abs(look.yaw - look.fromY) <= HELD_TURN * dt && Math.abs(look.pitch - look.fromP) <= HELD_TILT * dt;
  const y = R.yawUnits(was ? look.fromY + (look.yaw - look.fromY) * part : look.yaw);
  const p = R.pitchUnits(was ? look.fromP + (look.pitch - look.fromP) * part : look.pitch);
  // Taken where the screen shows it now, the board starts from there for the rest of the frame: a
  // later tick in it at a faster pace (R.pace() going to 4x as a crew member lands) would otherwise
  // read the move as slow and take a view from earlier in the frame, turning the board back.
  if (!was) { look.fromY = look.yaw; look.fromP = look.pitch; }
  const dy = Math.abs(((y - st.yaw + R.YAW_STEPS / 2) % R.YAW_STEPS + R.YAW_STEPS) % R.YAW_STEPS - R.YAW_STEPS / 2);
  if (st.spin || p !== st.pitch || dy >= YAW_FOLLOW || !sameAim(st.aimAt, at)) att.view(y, p, 0, at);
}
const sameAim = (a, b) => (!a && !b) || (!!a && !!b && a[0] === b[0] && a[1] === b[1]);

// The board's view before a tick, for afterTick.
export const viewOf = st => ({ yaw: st.yaw, pitch: st.pitch, spin: st.hold > 0 ? 0 : st.spin });

// Before a tick in which the camera will swing round for crew who wait (R.swingNext): the screen
// glides there first, over SWING_GLIDE seconds, and the tick waits until it has arrived (true while
// it waits), so the cube the swing is for shows when its shot leaves. Before, the shot left as the
// screen began to glide, and at 3x the cube popped before the screen got there (8nov: "when i let it
// go it starts spinning and breaking blocks i can't see": crew who waited while the player held the
// sculpture swing the camera the moment it turns again). The rules are the same either way; only
// the moment the tick runs waits. What the swing will be is asked once for each state of the board.
export const SWING_GLIDE = 1 / 6; // a quarter of a second until 2dec, half again as fast since, as the ticks are
export function swingFirst(look, st) {
  if (look.hand !== 'auto' && look.hand !== 'ramp') { look.to = null; return false; }
  let v = null;
  if (st.quiet >= R.SEEK && st.spin && !(st.hold > 0)) { // only then can the next tick swing (R.swingNext)
    const key = `${st.tick} ${st.rev} ${st.yaw} ${st.pitch} ${st.spin} ${st.quiet} ${st.slots.map(s => (s ? `${s.id}.${s.count}.${s.land}` : '')).join()}`;
    if (look.aheadKey !== key) { look.aheadKey = key; look.ahead = R.swingNext(st); }
    v = look.ahead;
  }
  if (!v) {
    if (look.to) { look.gy = wrapPi(look.yaw - R.yawRad(st.yaw + st.spin)); look.gp = look.pitch - R.pitchRad(st.pitch); look.to = null; } // glide back
    return false;
  }
  const yaw = R.yawRad(v[0]), pitch = R.pitchRad(v[1]);
  if (!look.to || look.to.yaw !== yaw || look.to.pitch !== pitch) look.to = { yaw, pitch, y0: look.yaw, p0: look.pitch, t: 0 };
  return look.to.t < SWING_GLIDE;
}

// After a tick: where the board's view went other than by its own turn (a step of the camera's
// height, a swing the screen did not glide to first), the screen glides there instead of jumping:
// the jump goes into the gap (look.gy, look.gp) that boardFrame closes. The turn itself never lags
// (8nov: an eased follow trailed the turn by its speed over GLIDE, 2 degrees at 1x and 6 at 3x, so
// crew shot cubes the screen did not show yet).
export function afterTick(look, was, st) {
  if (look.hand !== 'auto' && look.hand !== 'ramp') return;
  if (look.to) { // the swing the screen glided to first: it is there
    look.gy = wrapPi(look.yaw - R.yawRad(st.yaw)); look.gp = look.pitch - R.pitchRad(st.pitch);
    look.to = null;
    return;
  }
  const jump = ((st.yaw - R.turned(was.yaw, was.spin) + R.YAW_STEPS / 2) % R.YAW_STEPS + R.YAW_STEPS) % R.YAW_STEPS - R.YAW_STEPS / 2;
  look.gy = (look.gy || 0) - R.yawRad(jump);
  look.gp = (look.gp || 0) - (R.pitchRad(st.pitch) - R.pitchRad(was.pitch));
}

// After the ticks of this frame: where the screen shows the sculpture. Playing, the board's own
// view, as far as it has turned between two ticks (`phase`, 0 to 1), plus what is left of a jump's
// glide, or the glide to a swing the next tick waits for. Between levels and when out of room
// nothing ticks, and it just turns. The view shown is where the next frame's ticks take the hand from
// (beforeTick).
export function boardFrame(look, dt, st, playing, phase, tickSeconds) {
  screenFrame(look, dt, st, playing, phase, tickSeconds);
  look.fromY = look.yaw; look.fromP = look.pitch;
}
function screenFrame(look, dt, st, playing, phase, tickSeconds) {
  if (look.hand === 'drag' || look.hand === 'hold' || look.hand === 'fling' || look.hand === 'rest') return;
  if (playing && st && look.to) {
    const g = look.to;
    g.t += dt;
    const e = Math.min(1, g.t / SWING_GLIDE), ease = e * e * (3 - 2 * e);
    look.yaw = g.y0 + wrapPi(g.yaw - g.y0) * ease;
    look.pitch = g.p0 + (g.pitch - g.p0) * ease;
  } else if (playing && st) {
    const wantY = R.yawRad(st.yaw + (st.hold > 0 ? 0 : st.spin) * phase), wantP = R.pitchRad(st.pitch);
    if (look.gy === undefined) { look.gy = wrapPi(look.yaw - wantY); look.gp = look.pitch - wantP; } // the board has just taken the view
    const k = Math.exp(-dt * GLIDE);
    look.gy *= k; look.gp *= k;
    if (Math.abs(look.gy) < 1e-4) look.gy = 0;
    if (Math.abs(look.gp) < 1e-4) look.gp = 0;
    look.yaw = wantY + look.gy;
    look.pitch = wantP + look.gp;
  } else {
    if (look.hand === 'ramp') look.hand = 'auto';
    look.gy = look.gp = undefined; look.to = null;
    look.yaw += (R.yawRad(R.TURN) / tickSeconds) * dt;
  }
}

// The screen shows the board's view exactly, as it is now (a level's start, a level coming back;
// an undo keeps the screen's view instead, keepView). What swingFirst and the ramp kept was for the
// board before: another level can start the same, to the tick (5 and 10, 8 and 14).
export function settleOn(look, st) {
  look.yaw = R.yawRad(st.yaw); look.pitch = R.pitchRad(st.pitch);
  look.gy = look.gp = 0; look.to = null;
  look.aheadKey = look.rampAt = look.fromY = look.fromP = undefined;
}

// An undo: the board from before the send takes the view on the screen now, so the view does not
// jump back, and the screen glides the rest of the way to the board's view, as after a flick
// (handFrame). Turning on its own, it takes the height the player left the camera at (`home`, the
// board's before the undo), not one the camera swung to for crew who wait: the board is held there
// first, so a swing from before the send is forgotten (R.setView) and the camera comes back to that
// height for good, then it turns. What swingFirst and the ramp kept was for the board before, as in
// settleOn.
export function keepView(look, att, home) {
  if (look.hand === 'ramp') look.hand = 'auto';
  const auto = look.hand === 'auto';
  const y = R.yawUnits(look.yaw), p = auto ? home : R.pitchUnits(look.pitch);
  att.view(y, p, 0);
  if (auto) att.view(y, p, R.TURN);
  const st = att.board;
  look.gy = wrapPi(look.yaw - R.yawRad(st.yaw)); look.gp = look.pitch - R.pitchRad(st.pitch); look.to = null;
  look.aheadKey = look.rampAt = look.fromY = look.fromP = undefined;
}

// ---- The lens: the pinch's zoom on the screen (19dec) ----
// Two fingers zoom the picture in and out about the point between them and pan it; the rules and the
// crew still see the whole sculpture (the zoom is the screen's alone). A lens is { zoom, panX, panY }:
// `zoom` times, from 1 (the whole sculpture, as drawn without it) to zoomMax(), and the window's
// centre in parts of the 1-time frame from its middle (panX across, panY down; 0 is the middle). A
// point on the stage is given as (u, v), its place in parts of the stage's width and height from its
// top left corner. js/render.js draws the lens (three.js zoom and view offset), and js/main.js moves it.
export const ZOOM_CUBE = 45;   // px a cube may grow to at the largest zoom (the colouring game's closest, 44.9 pt on its longer edge)
export const ZOOM_MOST = 6.5;  // the largest zoom on any sculpture (the colouring game reaches 6.25) ...
export const ZOOM_LEAST = 1.5; // ... and the largest on the biggest-cubed one, so every level can zoom
export const FIT_SHOWN = 1.05; // the fit button shows above this zoom
export const FIT_MS = 250;     // the fit button eases back to 1 time in this long (300 ms on a win)
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// One cube's width on the screen in CSS px at the sculpture's middle, at 1 time: a stage `h` px tall
// and `aspect` wide for each px of height, the camera's lens `fov` degrees, standing as far back as
// R.camBack says for a sculpture `top` cubes tall reaching `reach` from its axis, `pitch` above level.
export const cubeAt1 = (fov, aspect, h, top, reach, pitch) =>
  h / (2 * R.camBack(fov, aspect, top, reach, pitch) * Math.tan((fov * Math.PI) / 360));
// The largest zoom for cubes `cube1` px across at 1 time: where a cube shows ZOOM_CUBE px. With no
// size yet (the stand-in before the 3D stage arrives, js/main.js) it is ZOOM_MOST, as for a stage
// with no height: a missing size made every lens NaN from the first level's start until a fit.
export const zoomMax = cube1 => clamp(ZOOM_CUBE / Math.max(1e-6, cube1 || 0), ZOOM_LEAST, ZOOM_MOST);
// The window's centre kept inside the 1-time frame at zoom z (the middle for no number at all).
export const panIn = (pan, z) => clamp(pan || 0, -(0.5 - 0.5 / z), 0.5 - 0.5 / z) + 0; // + 0: never -0
// The point of the 1-time frame (from its middle) shown at stage point (u, v) through the lens.
export const frameAt = (lens, u, v) => [lens.panX + (u - 0.5) / lens.zoom, lens.panY + (v - 0.5) / lens.zoom];
// The lens at zoom z (clamped to 1 and `max`, with a hard stop) that shows frame point (fx, fy) at
// stage point (u, v), as far as the window can stay inside the 1-time frame: a finger's point stays
// under it, and pulled past an edge the picture stops at the edge.
export function lensAt(z, fx, fy, u, v, max) {
  const zoom = clamp(z || 1, 1, Math.max(1, max || 1)); // no number at all is 1 time, never NaN
  return { zoom, panX: panIn(fx - (u - 0.5) / zoom, zoom), panY: panIn(fy - (v - 0.5) / zoom, zoom) };
}
// Zoomed by k about stage point (u, v): the frame point under it stays under it.
export function zoomAbout(lens, k, u, v, max) {
  const [fx, fy] = frameAt(lens, u, v);
  return lensAt(lens.zoom * k, fx, fy, u, v, max);
}
// The fit button shows while the lens is zoomed in more than FIT_SHOWN and is not already easing back.
export const fitShown = (zoom, easing = false) => zoom > FIT_SHOWN && !easing;
// The lens `ms` into an ease of `total` ms from `from` back to 1 time (ease out: quick, then settling).
export function easeHome(from, ms, total) {
  const k = clamp(ms / total, 0, 1), q = 1 - (1 - k) ** 3;
  if (k >= 1) return { zoom: 1, panX: 0, panY: 0 };
  return { zoom: from.zoom + (1 - from.zoom) * q, panX: from.panX * (1 - q), panY: from.panY * (1 - q) };
}
