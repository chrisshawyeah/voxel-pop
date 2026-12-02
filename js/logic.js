// The rules of the game, with no DOM and no three.js, so the tests run them in Node.
// A board is a voxel grid of colour indices (0 = empty, c+1 = colour c), y pointing up.
// The crew hit only cubes the player can see. The sculpture floats in the air, with nothing under
// it, and turns. A cube is on the outside while one of its faces touches the outside air, its
// underside too (air sealed in a hollow is not outside air until a cube between it and the outside
// goes). It can be hit while such a face is turned well towards the camera and a fair part of that
// face has a clear straight line to the camera, no other cube in between: what the player sees,
// from wherever the camera looks, the top, the sides, at a slant into a notch, or from below. So the
// crew eat the sculpture from the outside in, and a colour hidden inside waits until the cubes
// covering it go. A cube the camera cannot see is never hit, however long the crew wait.
//
// The view is part of the board: st.yaw (how far the sculpture has turned, YAW_STEPS to a turn),
// st.pitch (how high the camera looks from, PITCH_STEPS from low to high) and st.spin (how far the
// sculpture turns each tick: TURN on its own, 0 while the player holds it). The game sets them
// when the player turns or tilts the sculpture (Attempt.view), and a saved attempt keeps those
// changes, so playing it back hits the same cubes. The forecast and the test players let the
// sculpture turn on its own.
//
// Time runs in ticks. In one tick the sculpture turns by st.spin, then every pad that can fire
// sends one shot. A shot picks its cube when it leaves (that cube is then taken: no second shot
// aims at it) and the cube is removed, opening the cubes behind it, only when the shot lands,
// FLIGHT ticks later. The game runs TICK_RATE ticks a second, or FAST times as many while there is
// nothing to send (pace() below); the test players run the same ticks back to back, so a player
// who waits for the pads to stop sees exactly the board the checks saw, and the timed ones keep
// the game's clock (pace()) to play each winning line with the sends overlapping in time
// (tools/players.mjs).

export const START_SLOTS = 5; // launch pads, unless the level says otherwise (pads: in levels.js)
// Ticks a second at normal speed: 45 since 2dec ("make normal speed 1.5x"), 30 before. Everything
// the rules count in ticks (the sculpture's own turn, a shot's flight, a landing, the camera's swing
// and how long crew wait) runs half again as fast as it did; how fast the hand turns the sculpture
// is read in radians a second as before (WHIRL below).
export const TICK_RATE = 45;
export const FLIGHT = 9;      // ticks from a shot leaving its pad to landing (9 x 1/45 s = 0.2 s)
export const FAST = 4;        // how much faster the ticks run while there is nothing to send (pace)
// A crew member fires one shot a tick on a sculpture of up to VOLLEY_CUBES cubes, and one more for
// every VOLLEY_CUBES more (rounded), so a sculpture ten times the size still plays in about the same
// time: each shot still takes one cube the camera sees, the nearest first.
export const VOLLEY_CUBES = 1300;
export const volleyFor = total => Math.max(1, Math.round(total / VOLLEY_CUBES));
// Which version of these rules a saved attempt was played under (js/main.js keeps it with the
// save). Add one whenever a change here makes the same sends end on a different board, so a level
// left half-played under the old rules starts again instead of coming back wrong.
export const RULES = 15; // 2dec: the power-ups, bigger sculptures and sight (14 on main) with 45 ticks a second (14 here)
// The view (see the top of this file). A turn of the sculpture is YAW_STEPS steps; on its own it
// turns TURN steps a tick (about 0.62 radians a second, a turn in 10 seconds at normal speed). The
// camera looks from PITCH_MIN to PITCH_MAX radians above level in PITCH_STEPS steps: from well
// below the sculpture, looking up at its underside, to almost straight down, so with the turn the
// player can look at it from every direction.
export const YAW_STEPS = 4096;
export const TURN = 9;
export const PITCH_STEPS = 96;
export const PITCH_MIN = -1.35;
export const PITCH_MAX = 1.5;
export const START_YAW = 391;   // about 0.6 radians: a level starts turned a little, so it reads as 3D
export const MAX_SPIN = 64;     // the most a saved view may turn a tick
// While the player turns the sculpture faster than WHIRL steps a tick, or tilts it faster than a step
// of height (1.7 degrees) every two ticks, the crew hold their shots, and they fire again once it
// slows (step()). The hand moves in real time, so these are speeds of the hand, and when the ticks
// went from 30 to 45 a second (2dec) they kept their speed in radians a second: WHIRL is 540 steps a
// second, 0.83 radians (18 steps a tick at 30 ticks a second, 12 at 45). A shot flies FLIGHT ticks,
// and a cube that showed as it left could be turned out of sight by the time it lands (8nov: shots
// that left during a swipe landed with the screen turned more than 100 degrees). A flick lets go at
// up to FLING in js/view.js, 2.4 radians a second, which at 45 ticks a second is 35 steps a tick,
// nearly four times TURN; it slows to under WHIRL in 0.3 s, and a shot that leaves after that lands
// with the screen turned at most about 7 degrees, as far as the sculpture's own turn takes it in a
// flight. At 4x (pace()) the ticks come four times as often, so a flick turns it at most 9 steps a
// tick and the crew fire, each shot landing with the screen turned at most about 7 degrees.
// The screen shows the hand once a frame, and a frame runs the ticks that fall in it: three at 4x in
// frames of 1/60 s, up to nine in frames of 0.05 s (the longest js/main.js runs), and at 1x one, but
// none in one frame of 1/60 s in four, and two in frames slower than 1/45 s. So the board takes for
// each tick the view the hand had at that tick's moment, between where the frame before showed it and
// where this one does, and takes a turn only once it is YAW_FOLLOW steps on (js/view.js beforeTick):
// a tick sees the hand's speed over one tick however the ticks fall in frames (a tick after a frame
// with none would see two frames' turn, half again a tick's). A hand that moved so fast over the
// frame that every tick holds anyway is taken where the screen shows it, so the board never trails
// a fast swipe by a frame (HELD_TURN, HELD_TILT in js/view.js). A turn counts over the ticks since the
// view last moved, at most three (1/15 s, as two were at 30 ticks a second: a finger runs the ticks
// at 1x, and a swipe that starts after the player held it still can hold from its first tick), and a
// turn still fast over one more tick holds that tick too, unless the hand moves again by then. So the
// tick right after a fast turn stops holds. A tilt counts over all the ticks since the height last
// moved, so a slow tilt in the middle of a turn holds nothing. The height moves in whole steps, so a
// tilt of a step every two ticks to a step a tick moves it in some ticks and not in others: such a
// tilt holds from the second of two ticks in a row that move the height, and once the crew hold, it
// keeps them holding until two ticks in a row go by without a step. So a steady tilt slower than a
// step every two ticks (0.68 radians a second, about 95 pixels a second up or down) always fires, one
// faster than two steps in three ticks (0.9 radians a second, 130 pixels, as a step a tick was at 30
// ticks a second) holds within three ticks, and one between holds once the height happens to move in
// two ticks in a row. Its own turn, a swing for crew who wait, a still sculpture and a drag slower
// than about 75 pixels a second sideways or 95 up or down fire as before. A shot already in the air
// when the fast turn starts still lands.
export const WHIRL = 12;
export const yawRad = u => (u * 2 * Math.PI) / YAW_STEPS;
export const pitchRad = u => PITCH_MIN + (u * (PITCH_MAX - PITCH_MIN)) / (PITCH_STEPS - 1);
export const yawUnits = rad => ((Math.round((rad * YAW_STEPS) / (2 * Math.PI)) % YAW_STEPS) + YAW_STEPS) % YAW_STEPS;
export const pitchUnits = rad => Math.max(0, Math.min(PITCH_STEPS - 1, Math.round(((rad - PITCH_MIN) * (PITCH_STEPS - 1)) / (PITCH_MAX - PITCH_MIN))));
export const START_PITCH = pitchUnits(0.39); // about 22 degrees above level
// While the sculpture turns on its own and crew on the pads have waited SEEK ticks with nothing
// of their colour in view, the camera swings round to the nearest view that shows a fair part of
// one of their cubes, or failing that a sliver of one (swing()), and they fire at it; the screen
// glides there first and the tick waits for it (swingNext(), js/view.js), so the cube shows as the
// shot leaves. The camera stays at that height
// while shots keep flying from it (the underside of a floating sculpture is eaten from below, not
// one cube per swing), and goes back to the height the player left it at (st.home) once nothing
// has fired or landed for LINGER ticks, or nobody waits. A shot never takes a cube the camera
// cannot see: crew whose colour shows from no view wait until the cubes covering it go (the player
// sends other crew), or until the player turns or tilts the sculpture to show it. The checks below
// call a board settled after twice STALL ticks with nothing fired or landed.
export const SEEK = 120;
export const STALL = 520;
export const LINGER = 30;
// While it moves, the camera's height changes by SEEK_JUMP pitch steps every SEEK_STEP ticks (the
// screen glides between them).
const SEEK_STEP = 5, SEEK_JUMP = 2;
// The latest tick a saved attempt may name (about 60 hours of play at 45 ticks a second). Ticks
// stay whole numbers far below this, so tick + FLIGHT is always exact and every replay ends.
export const MAX_TICK = 1e7;
export const MAX_UNDOS = 1e6;

export const coords = (st, i) => [i % st.sx, Math.floor(i / st.sx) % st.sy, Math.floor(i / (st.sx * st.sy))];
export const index = (st, x, y, z) => x + st.sx * (y + st.sy * z);

// The one targeting rule, used by the game, the checks and the test players alike: of the cubes
// a crew member can hit now (seen by the camera, seen()), it takes the one nearest the front, the
// nearest the camera, so turning the sculpture aims the crew. With an aim set (st.aimAt, setAim(),
// aimDistance()) it takes the one nearest that point instead: the game no longer sets one (the lens
// above the thumb that did went on 1dec), but an attempt saved from 27nov to 1dec keeps the aims of
// its finger and plays back with them. It depends on the view only through the board's own st.yaw,
// st.pitch and st.aimAt, so the same taps, turns and aims give the same board every time.
// order[i] is cell i's place in the old rule (highest first, then farthest from the middle): it
// depends only on the grid's size, and js/levels.js still deals the crew by it.
export const AIM_UNIT = 8;    // aim points to a cell: where a finger aims is kept to an eighth of a cube
export const AIM_MAX = 4096;  // the farthest an aim may be from the middle, in aim points
const orderCache = new Map();
function targetOrder(sx, sy, sz) {
  const key = `${sx}x${sy}x${sz}`;
  if (orderCache.has(key)) return orderCache.get(key);
  const n = sx * sy * sz, cx = (sx - 1) / 2, cz = (sz - 1) / 2;
  const keyOf = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const x = i % sx, y = Math.floor(i / sx) % sy, z = Math.floor(i / (sx * sy));
    keyOf[i] = -y * 1e6 - ((x - cx) ** 2 + (z - cz) ** 2) * 100 + i / n; // top, then outside, then grid order
  }
  const byKey = Array.from({ length: n }, (_, i) => i).sort((a, b) => keyOf[a] - keyOf[b]);
  const order = new Int32Array(n);
  byKey.forEach((cell, k) => { order[cell] = k; });
  orderCache.set(key, order);
  return order;
}

// Two random 32-bit numbers per cell; a board's hash is the XOR of those of its removed cubes,
// so the planning test player can tell two boards apart cheaply (tools/players.mjs).
const zobristCache = new Map();
function zobrist(n) {
  if (zobristCache.has(n)) return zobristCache.get(n);
  let a = 0x9e3779b9;
  const next = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return (t ^ (t >>> 14)) | 0; };
  const z = [Int32Array.from({ length: n }, next), Int32Array.from({ length: n }, next)];
  zobristCache.set(n, z);
  return z;
}

// The quick check first: a cube is plainly in view when it is the first cube along a straight
// line of the grid coming in from a side (front, back, left, right or the top), that side is
// turned to the camera (SIDE_FACING), and the line from the middle of that side of it to the camera
// is clear. Most shots find their cube this way.
const SIDES = 6;
const SIDE_N = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0], [0, -1, 0]];
const SIDE_FACING = 0.3;
// st.out[i] is 1 when cell i is on the outside: an empty cell that is outside air (joined to the
// space around the grid), or a cube with a face on that air. It only ever turns from 0 to 1, so a
// cube that goes leaves a gap with the same mark. st.taken[i] is 1 while a shot is on its way to
// cube i. st.exposed[c] holds the cubes of colour c on the outside that no shot has taken yet: the
// ones a crew member of that colour can hit once the camera sees them (canReach). st.reachR is how
// far the sculpture reaches from the middle of the grid as it turns, and st.topY how high it
// stands, in cells (as js/render.js draws it).
export function makeBoard(model) {
  const { sx, sy, sz, palette } = model;
  const cells = Uint8Array.from(model.cells);
  const n = palette.length;
  let reachR = 1, topY = 1;
  for (let i = 0; i < cells.length; i++) {
    if (!cells[i]) continue;
    const x = i % sx, y = Math.floor(i / sx) % sy, z = Math.floor(i / (sx * sy));
    reachR = Math.max(reachR, Math.hypot(x - (sx - 1) / 2, z - (sz - 1) / 2) + 0.75);
    topY = Math.max(topY, y + 1);
  }
  const st = {
    sx, sy, sz, cells, palette,
    order: targetOrder(sx, sy, sz), zob: zobrist(cells.length), h1: 0, h2: 0,
    out: new Uint8Array(cells.length), taken: new Uint8Array(cells.length), side: new Uint8Array(cells.length),
    // What the sight checks found for each cube in this view (plainView(), faceView(), shows()):
    // made the first time they are asked (sightCaches()), left out of a lean copy (cloneBoard()).
    qKey: null, slotOf: null, cubes: 0,
    reachR, topY, vstep: stepFor(reachR), // the step of the turn the rules look from (viewStep())
    // How many shots a crew member fires a tick (volleyFor()): more on a bigger sculpture, so a
    // level takes about as long to play whatever its size.
    volley: volleyFor(0),
    remaining: new Int32Array(n),
    exposed: Array.from({ length: n }, () => new Set()),
    total: 0, cleared: 0,
    tick: 0, flying: [],
    yaw: START_YAW, pitch: START_PITCH, spin: TURN, home: START_PITCH,
    // The turn and height the last tick looked from, so the next can tell how far the player turned
    // and tilted it since, the last tick the view moved (by hand or on its own) and the last its
    // height did, and the last tick on which the crew hold their shots for the hand's last move, -1
    // when that move was slow (WHIRL).
    looked: START_YAW, tilted: START_PITCH, turnedAt: 0, tiltedAt: 0, calm: -1,
    rev: 0, quiet: 0, aimKey: new Float64Array(n).fill(-1), aimCell: new Int32Array(n),
    // Where a finger aims the crew ([u, v] in aim points, setAim()), null with no finger down; aimGen
    // counts its changes, so what target() kept for the last aim is not used for the next.
    aimAt: null, aimGen: 0,
    // The camera's swing for crew who wait (step()): the height it swung to, whether a sliver will
    // do, the search known to find nothing, how far back the camera stands at each height, and
    // how many more ticks the view holds still while the shot it swung for flies.
    seekH: -2, sliver: false, swingMiss: '', camD: new Float64Array(PITCH_STEPS).fill(-1), hold: 0,
    columns: [], slots: Array(START_SLOTS).fill(null),
  };
  // Each cube's place in the sight checks' memory (sightCaches()): cubes are never added to a board,
  // so this is fixed and every copy shares it.
  st.slotOf = new Int32Array(cells.length).fill(-1);
  for (let i = 0; i < cells.length; i++) {
    if (cells[i]) { st.remaining[cells[i] - 1]++; st.slotOf[i] = st.total++; }
  }
  st.cubes = st.total;
  st.volley = volleyFor(st.total);
  // The first cube along every line, from every side.
  for (let s = 0; s < SIDES; s++) {
    const [dx, dy, dz] = SIDE_N[s];
    for (let i = 0; i < cells.length; i++) {
      const x = i % sx, y = Math.floor(i / sx) % sy, z = Math.floor(i / (sx * sy));
      if ((dx > 0 && x !== sx - 1) || (dx < 0 && x !== 0) || (dy > 0 && y !== sy - 1) || (dy < 0 && y !== 0) || (dz > 0 && z !== sz - 1) || (dz < 0 && z !== 0)) continue;
      const j = along(st, x, y, z, -dx, -dy, -dz);
      if (j >= 0) st.side[j] |= 1 << s;
    }
  }
  // Every cell on a side, the top or the bottom of the grid touches the space around it (nothing
  // holds the sculpture up); the air spreads in from there.
  const air = [];
  for (let i = 0; i < cells.length; i++) {
    const x = i % sx, y = Math.floor(i / sx) % sy, z = Math.floor(i / (sx * sy));
    if (x && y && z && x < sx - 1 && y < sy - 1 && z < sz - 1) continue;
    if (reach(st, i)) air.push(i);
  }
  for (const i of air) letAirIn(st, i);
  return st;
}

// A copy of the board. `lean` leaves out what the camera saw (the sight checks' memory,
// sightCaches()): the copy an undo keeps of the board before each send carries none of it (7dec: a
// whole copy per send, half a megabyte on the teapot, kept for every level left half-played this
// visit, grew the page by tens of megabytes an hour). A whole copy takes that memory along, so the
// forecast's copies start knowing what this board knows. warm() gives a lean copy its caches back.
export function cloneBoard(st, lean = false) {
  const c = !lean && st.qKey;
  return {
    ...st,
    cells: Uint8Array.from(st.cells),
    out: Uint8Array.from(st.out),
    taken: Uint8Array.from(st.taken), side: Uint8Array.from(st.side),
    qKey: c ? st.qKey.slice() : null, qBlock: c ? st.qBlock.slice() : null,
    fKey: c ? st.fKey.slice() : null, fN: c ? st.fN.slice() : null, fBlock: c ? st.fBlock.slice() : null,
    sKey: c ? st.sKey.slice() : null, sN: c ? st.sN.slice() : null, sBlock: c ? st.sBlock.slice() : null,
    fMore: c ? new Map(st.fMore) : null, sMore: c ? new Map(st.sMore) : null,
    aimKey: Float64Array.from(st.aimKey), aimCell: Int32Array.from(st.aimCell),
    memo: null, memoRev: -1, aimLists: [],
    power: st.power ? { ...st.power } : null,
    remaining: Int32Array.from(st.remaining),
    exposed: st.exposed.map(s => new Set(s)),
    flying: st.flying.slice(),
    columns: st.columns.map(col => col.map(s => ({ ...s }))),
    slots: st.slots.map(s => (s ? { ...s } : null)),
  };
}

// A lean copy (cloneBoard) made whole again: what the camera saw is worked out afresh as asked.
export function warm(st) {
  if (!st.qKey) { sightCaches(st); st.memo = null; st.memoRev = -1; }
  return st;
}

// The outside air reaches cell i: a cube there is now on the outside; an empty cell becomes air.
// True when it was an empty cell not yet reached (the air goes on through it).
function reach(st, i) {
  if (st.out[i]) return false;
  st.out[i] = 1;
  const c = st.cells[i];
  if (c) { if (!st.taken[i]) list(st, c - 1, i); return false; }
  return true;
}

// Cube i of colour c joins the cubes a crew member of that colour may pick (and, once that colour's
// cubes have been put in order for an aim, it is put in its place there the next time one is
// picked: aimList()).
function list(st, c, i) {
  st.exposed[c].add(i);
  if (st.aimLists && st.aimLists[c]) st.aimLists[c].fresh.push(i);
}

// Cell i has just become outside air: it opens the cubes beside it, and the air runs on into any
// sealed hollow it joins, opening that hollow's walls too.
const todo = [];
function letAirIn(st, i) {
  const { sx, sy, sz } = st, layer = sx * sy;
  todo.push(i);
  while (todo.length) {
    const j = todo.pop();
    const x = j % sx, y = Math.floor(j / sx) % sy, z = Math.floor(j / layer);
    if (x > 0 && reach(st, j - 1)) todo.push(j - 1);
    if (x < sx - 1 && reach(st, j + 1)) todo.push(j + 1);
    if (y > 0 && reach(st, j - sx)) todo.push(j - sx);
    if (y < sy - 1 && reach(st, j + sx)) todo.push(j + sx);
    if (z > 0 && reach(st, j - layer)) todo.push(j - layer);
    if (z < sz - 1 && reach(st, j + layer)) todo.push(j + layer);
  }
}

// A shot takes cube i: no other shot will aim at it, and it stays where it is until the shot lands.
function take(st, i) {
  st.exposed[st.cells[i] - 1].delete(i);
  st.taken[i] = 1;
  st.rev++;
}

// True while cube i is on the outside (a cube a shot has already taken counts too).
export const isExposed = (st, i) => st.cells[i] > 0 && st.out[i] === 1;

// Removes one cube and lets the air into the gap, opening the cubes beside it. Returns its colour.
export function removeCube(st, i) {
  const c = st.cells[i] - 1;
  if (c < 0) return -1;
  st.exposed[c].delete(i);
  st.rev++;
  st.cells[i] = 0;
  st.taken[i] = 0;
  st.remaining[c]--;
  st.cleared++;
  st.h1 ^= st.zob[0][i]; st.h2 ^= st.zob[1][i];
  if (st.out[i]) letAirIn(st, i);
  // The cube behind it along every line it was first on is first now.
  const bits = st.side[i];
  st.side[i] = 0;
  if (bits) {
    const { sx, sy } = st;
    const x = i % sx, y = Math.floor(i / sx) % sy, z = Math.floor(i / (sx * sy));
    for (let s = 0; s < SIDES; s++) {
      if (!(bits & (1 << s))) continue;
      const [dx, dy, dz] = SIDE_N[s];
      const j = along(st, x - dx, y - dy, z - dz, -dx, -dy, -dz);
      if (j >= 0) st.side[j] |= 1 << s;
    }
  }
  return c;
}

// ---------- the view: what the camera sees ----------
// While the sculpture turns, the rules look from the middle of the step of the turn it is in
// (viewStep()), so what is in view changes once a step, not every tick, and is worked out once for
// each; the screen is at most half a step from the view the rules use. While the player holds it
// still they look from exactly where it stands. A step is VIEW_STEP (5.6 degrees, 64 a turn) on a
// sculpture that reaches up to VIEW_REACH cells from its middle as it turns, and half that for each
// doubling of its reach beyond. On a sculpture built bigger (`scale` in js/levels.js) the cubes are
// smaller on the screen and the same angle slides a part in front across more of them, so more of
// the cubes the rules saw through a gap show no pixel on the screen (2dec, a still sculpture seen
// 2 degrees from the rules' view: 0.2% of them on the atom at its own size, 1.05% at 2.45 times).
// Played as test/view.test.mjs plays at 64 a turn, the big sculptures reaching up to 24 cells took
// such a cube with under 1% of their shots (the windmill, reaching 21.5, 0.74%; the lantern 0.95%);
// the atom, reaching 26, with 1.1% (25 of 2,329), and at 128 a turn with 0.6%.
export const VIEW_STEP = 64, VIEW_REACH = 24;
const stepFor = reach => {
  let s = VIEW_STEP;
  for (let r = reach; r > VIEW_REACH && s > VIEW_STEP / 8; r /= 2) s /= 2;
  return s;
};
export const viewStep = st => st.vstep || (st.vstep = stepFor(st.reachR));
const yawKey = st => (st.spin ? Math.floor(st.yaw / viewStep(st)) : YAW_STEPS / viewStep(st) + st.yaw);
const viewYaw = st => (st.spin ? Math.floor(st.yaw / viewStep(st)) * viewStep(st) + viewStep(st) / 2 : st.yaw);
const viewKey = st => yawKey(st) * PITCH_STEPS + st.pitch;

// The camera's direction seen from the sculpture, in the grid's own frame: the sculpture turned by
// yaw (three.js turns the sculpture by rotation.y = yaw, js/render.js), the camera pitch above level
// (below it when pitch is negative).
export function viewDir(st) {
  if (st._dk === viewKey(st)) return st._dir;
  const a = yawRad(viewYaw(st)), p = pitchRad(st.pitch);
  const cp = Math.cos(p);
  st._dk = viewKey(st);
  st._dir = [-cp * Math.sin(a), Math.sin(p), cp * Math.cos(a)];
  return st._dir;
}

// Where the camera is, in grid units (cell (x, y, z) spans [x, x + 1) on each axis, the
// sculpture's underside is y = 0): placed the way js/render.js frames the sculpture on a phone held
// upright (a stage CAM_ASPECT wide for its height, a CAM_FOV degree lens), from the middle of this
// step of the view. Lines of sight go to this point, so a part that sticks out hides what the
// screen shows it hiding, near the edges of the picture too.
const CAM_FOV = 14, CAM_ASPECT = 0.66;
export function camPos(st) {
  const key = viewKey(st);
  if (st._ck === key) return st._cam;
  st._ck = key;
  st._cam = camAt(st, viewYaw(st), st.pitch);
  return st._cam;
}

// Where the camera is for the view with the sculpture turned `yaw` steps and the camera `pitch`
// steps high (camPos() is the board's own view). It looks at the middle of the sculpture's height
// (lookAt()), so the sculpture floats in the middle of the stage from above and from below alike.
// How far back it stands depends only on the height and the sculpture's size, which never change
// on a board, so it is worked out once per height.
export const lookAt = st => [st.sx / 2, st.topY / 2, st.sz / 2];
function camAt(st, yaw, pitch) {
  const p = pitchRad(pitch), sp = Math.sin(p), cp = Math.cos(p);
  const a = yawRad(yaw);
  const ty = st.topY / 2;
  if (!st.camD) st.camD = new Float64Array(PITCH_STEPS).fill(-1);
  let d = st.camD[pitch];
  if (d < 0) d = st.camD[pitch] = camBack(CAM_FOV, CAM_ASPECT, st.topY, st.reachR, p);
  return [st.sx / 2 - cp * d * Math.sin(a), ty + sp * d, st.sz / 2 + cp * d * Math.cos(a)];
}

// How far back a camera `pitch` radians above level stands so the whole sculpture (`top` cells
// high, reaching `reach` cells from its middle as it turns) fits a picture `aspect` wide for its
// height through a lens `fov` degrees high, with more room left at the bottom, where the hint sits
// over the stage. js/render.js frames the screen with this same function.
export function camBack(fov, aspect, top, reach, pitch) {
  const sp = Math.sin(pitch), cp = Math.cos(pitch), ty = top / 2;
  const tan = Math.tan((fov * Math.PI) / 360), tanUp = tan * 0.92, tanDown = tan * 0.74, tanH = tan * aspect * 0.9;
  let d = 0;
  const fit = (x, y, z) => {
    const dy = y - ty, depth = dy * sp + z * cp, up = dy * cp - z * sp;
    d = Math.max(d, depth + Math.abs(x) / tanH, depth + Math.abs(up) / (up > 0 ? tanUp : tanDown));
  };
  for (let k = 0; k < 24; k++) {
    const t = (k / 24) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t);
    fit(c * reach, 0, s * reach); fit(c * reach, top, s * reach);
  }
  return d;
}

// The first cube from (x, y, z) on, walking by (dx, dy, dz); -1 when the line runs out first.
function along(st, x, y, z, dx, dy, dz) {
  const { sx, sy, sz, cells } = st;
  while (x >= 0 && y >= 0 && z >= 0 && x < sx && y < sy && z < sz) {
    const i = x + sx * (y + sy * z);
    if (cells[i]) return i;
    x += dx; y += dy; z += dz;
  }
  return -1;
}

// The sides turned to the camera now, one bit each (side s is bit s).
function sideMask(st) {
  const key = viewKey(st);
  if (st._smk === key) return st._smask;
  const v = viewDir(st);
  let m = 0;
  for (let s = 0; s < SIDES; s++) {
    const n = SIDE_N[s];
    if (n[0] * v[0] + n[1] * v[1] + n[2] * v[2] > SIDE_FACING) m |= 1 << s;
  }
  st._smk = key; st._smask = m;
  return m;
}

// The sight checks' memory for each cube (st.slotOf), made the first time a check runs on a board:
// a key (0 for none) saying which view and faces the answer is for, and the cubes that blocked its
// lines. A copy of the board (cloneBoard()) takes it along, so the forecast's copies start knowing
// what this board knows; the undo stack's lean copies leave it behind, and warm() makes it again,
// empty, when an undo brings one back.
function sightCaches(st) {
  if (!st.slotOf) { // a board from an older copy: number its cubes now
    st.slotOf = new Int32Array(st.cells.length).fill(-1);
    let k = 0;
    for (let i = 0; i < st.cells.length; i++) if (st.cells[i]) st.slotOf[i] = k++;
    st.cubes = k;
  }
  const n = st.cubes;
  Object.assign(st, {
    qKey: new Int32Array(n), qBlock: new Int32Array(n),
    fKey: new Int32Array(n), fN: new Uint8Array(n), fBlock: new Int32Array(n * F_KEEP),
    sKey: new Int32Array(n), sN: new Uint8Array(n), sBlock: new Int32Array(n * F_KEEP),
    fMore: new Map(), sMore: new Map(), // every blocking cube of a cube with more than F_KEEP of them
  });
}

// The quick check (see SIDES above): kept per cube for this view and these sides; a clear line
// stays clear, and a blocked one stays blocked while the cube that blocks it is there.
function plainView(st, i, m) {
  const bits = st.side[i] & m;
  if (!bits) return false;
  if (!st.qKey) sightCaches(st);
  const key = viewKey(st) * 64 + bits + 1, u = st.slotOf[i];
  if (st.qKey[u] === key) {
    const b = st.qBlock[u];
    if (b < 0 || (b >= 0 && st.cells[b])) return b === -1;
  }
  const v = viewDir(st);
  let best = 0, dot = -Infinity;
  for (let s = 0; s < SIDES; s++) {
    if (!(bits & (1 << s))) continue;
    const n = SIDE_N[s], d = n[0] * v[0] + n[1] * v[1] + n[2] * v[2];
    if (d > dot) { dot = d; best = s; }
  }
  const n = SIDE_N[best], C = camPos(st), { sx, sy } = st;
  const px = (i % sx) + 0.5 + n[0] * 0.5, py = (Math.floor(i / sx) % sy) + 0.5 + n[1] * 0.5, pz = Math.floor(i / (sx * sy)) + 0.5 + n[2] * 0.5;
  const wx = C[0] - px, wy = C[1] - py, wz = C[2] - pz, L = Math.hypot(wx, wy, wz);
  setHints(st, i, st.qBlock, u, 1);
  const b = blocker(st, i, px, py, pz, wx / L, wy / L, wz / L);
  st.qKey[u] = key; st.qBlock[u] = b;
  return b === -1;
}

// The first cube on the line from point (qx, qy, qz) of cube i's surface in direction v: its
// index, or -1 when the line leaves clear.
function lineFrom(st, i, qx, qy, qz, vx, vy, vz) {
  const { sx, sy, sz, cells } = st;
  const px = qx + vx * 1e-4, py = qy + vy * 1e-4, pz = qz + vz * 1e-4;
  let x = Math.floor(px), y = Math.floor(py), z = Math.floor(pz);
  const stepX = vx > 0 ? 1 : -1, stepY = vy > 0 ? 1 : -1, stepZ = vz > 0 ? 1 : -1;
  const tdx = vx ? Math.abs(1 / vx) : Infinity, tdy = vy ? Math.abs(1 / vy) : Infinity, tdz = vz ? Math.abs(1 / vz) : Infinity;
  let tx = vx ? ((vx > 0 ? x + 1 - px : px - x) * tdx) : Infinity;
  let ty = vy ? ((vy > 0 ? y + 1 - py : py - y) * tdy) : Infinity;
  let tz = vz ? ((vz > 0 ? z + 1 - pz : pz - z) * tdz) : Infinity;
  for (let k = 0; k < sx + sy + sz + 3; k++) {
    if (x < 0 || y < 0 || z < 0 || x >= sx || y >= sy || z >= sz) break;
    const j = x + sx * (y + sy * z);
    if (j !== i && cells[j]) return j;
    if (tx <= ty && tx <= tz) { x += stepX; tx += tdx; } else if (ty <= tz) { y += stepY; ty += tdy; } else { z += stepZ; tz += tdz; }
  }
  return -1;
}

// Cube i can be seen from the camera now: the quick check, or the middle of one of its faces on the
// outside air, turned to the camera, has a clear line to it.
export function seen(st, i) {
  return st.cells[i] > 0 && (plainView(st, i, sideMask(st)) || faceView(st, i) || shows(st, i));
}

// The faces of cube i on the outside air (its neighbour that way is outside the grid or outside
// air), one bit each in FACE_N's order.
const FACE_N = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0], [0, -1, 0]];
const FACE_FACING = 0.3; // turned less than about 72 degrees from the camera: edge-on is a sliver
// The points of a face whose lines to the camera are tried: its middle and near its four corners,
// so a face half under a part that sticks out still counts.
const FACE_POINTS = [[0, 0], [0.4, 0.4], [-0.4, 0.4], [0.4, -0.4], [-0.4, -0.4]];
// How many of the cubes that blocked those lines a cube keeps in place (each once); one with more
// keeps them all in a list aside (st.fMore, st.sMore), so a hidden cube is looked at again only when
// a cube that hid it goes.
const F_KEEP = 8;
// The walk along the grid (lineFrom()) is the costly part of the sight checks. When a cube is looked
// at again, from a new step of the view or for a swing (swing()), the cubes that blocked its lines the
// last time mostly block them still: a line that runs through the inside of one of those cubes'
// cells (a hair in from its faces) would meet that cube, or one before it, so it is blocked, and no
// walk is needed. The answer is the walk's own either way; only which cube is kept as the one that
// blocked can differ, and any cube on the line does (blocked stays blocked while it is there).
const HINT = new Int32Array(F_KEEP), HX = new Float64Array(F_KEEP), HY = new Float64Array(F_KEEP), HZ = new Float64Array(F_KEEP);
let hints = 0;
// The cubes still on the board among blocks[at] to blocks[at + n - 1], each once, as the hints for
// cube i's lines. kept(): how many a check kept the last time (none when the cube showed, 255).
const kept = k => (k === 255 ? 0 : Math.min(k, F_KEEP));
function setHints(st, i, blocks, at, n) {
  hints = 0;
  if (!blocks || at < 0) return;
  const { sx, sy, cells } = st;
  for (let q = at; q < at + n; q++) {
    const b = blocks[q];
    if (b === i || !(cells[b] > 0)) continue;
    let h = 0;
    while (h < hints && HINT[h] !== b) h++;
    if (h < hints) continue;
    HINT[hints] = b; HX[hints] = b % sx; HY[hints] = Math.floor(b / sx) % sy; HZ[hints] = Math.floor(b / (sx * sy));
    hints++;
  }
}
// The first hint whose cell the line from (px, py, pz) in direction (vx, vy, vz) runs through, a
// hair in from its faces and past where lineFrom() starts, or -1 when it misses them all. A hint
// that blocks goes to the front, as the face's next line likely runs through it too.
const HAIR = 1e-6;
function hinted(px, py, pz, vx, vy, vz) {
  for (let h = 0; h < hints; h++) {
    const bx = HX[h], by = HY[h], bz = HZ[h];
    let lo = 1e-3, hi = Infinity, a, b;
    if (vx) { a = (bx + HAIR - px) / vx; b = (bx + 1 - HAIR - px) / vx; if (a > b) { const t = a; a = b; b = t; } if (a > lo) lo = a; if (b < hi) hi = b; } else if (px <= bx + HAIR || px >= bx + 1 - HAIR) continue;
    if (vy) { a = (by + HAIR - py) / vy; b = (by + 1 - HAIR - py) / vy; if (a > b) { const t = a; a = b; b = t; } if (a > lo) lo = a; if (b < hi) hi = b; } else if (py <= by + HAIR || py >= by + 1 - HAIR) continue;
    if (vz) { a = (bz + HAIR - pz) / vz; b = (bz + 1 - HAIR - pz) / vz; if (a > b) { const t = a; a = b; b = t; } if (a > lo) lo = a; if (b < hi) hi = b; } else if (pz <= bz + HAIR || pz >= bz + 1 - HAIR) continue;
    if (lo >= hi) continue;
    const c = HINT[h];
    if (h) { HINT[h] = HINT[0]; HX[h] = HX[0]; HY[h] = HY[0]; HZ[h] = HZ[0]; HINT[0] = c; HX[0] = bx; HY[0] = by; HZ[0] = bz; }
    return c;
  }
  return -1;
}
// The first cube on the line, as lineFrom() finds it, or a hint it runs through.
function blocker(st, i, px, py, pz, vx, vy, vz) {
  if (hints) { const b = hinted(px, py, pz, vx, vy, vz); if (b >= 0) return b; }
  return lineFrom(st, i, px, py, pz, vx, vy, vz);
}
function openFaces(st, i) {
  const { sx, sy, sz, cells, out } = st;
  const x = i % sx, y = Math.floor(i / sx) % sy, z = Math.floor(i / (sx * sy));
  const open = j => !cells[j] && out[j];
  let m = 0;
  if (x === sx - 1 || open(i + 1)) m |= 1;
  if (x === 0 || open(i - 1)) m |= 2;
  if (z === sz - 1 || open(i + sx * sy)) m |= 4;
  if (z === 0 || open(i - sx * sy)) m |= 8;
  if (y === sy - 1 || open(i + sx)) m |= 16;
  if (y === 0 || open(i - sx)) m |= 32;
  return m;
}

// Some face of cube i on the outside air is turned to the camera and the lines from at least
// FACE_NEED of its points to the camera are clear: a fair part of it shows, not a sliver at an
// edge. Only when no view shows a fair part of any cube the waiting crew can hit does the camera
// swing to one that shows a sliver, and then one clear line does (st.sliver, swing()), so a cube
// that only ever shows a sliver can still be hit; a cube with no clear line at all never is. Kept per cube for this view, these faces and that need:
// clear stays clear, and blocked stays blocked while every cube that blocked a line is still there.
const FACE_NEED = 2;
function faceView(st, i) {
  const open = openFaces(st, i);
  if (!open) return false;
  if (!st.qKey) sightCaches(st);
  const need = st.sliver ? 1 : FACE_NEED;
  const key = (viewKey(st) * 64 + open) * 2 + need, u = st.slotOf[i];
  const base = u * F_KEEP;
  if (st.fKey[u] === key) {
    const k = st.fN[u];
    if (k === 255) return true;
    let still = true;
    if (k > F_KEEP) { for (const b of st.fMore.get(u)) if (!st.cells[b]) { still = false; break; } }
    else for (let q = 0; q < k && still; q++) { const b = st.fBlock[base + q]; if (b >= 0 && !st.cells[b]) still = false; }
    if (still) return false;
  }
  setHints(st, i, st.fBlock, base, kept(st.fN[u]));
  st.fKey[u] = key;
  let more = null;
  const C = camPos(st), { sx, sy } = st;
  const cx = (i % sx) + 0.5, cy = (Math.floor(i / sx) % sy) + 0.5, cz = Math.floor(i / (sx * sy)) + 0.5;
  let k = 0;
  for (let f = 0; f < 6; f++) {
    if (!(open & (1 << f))) continue;
    const n = FACE_N[f];
    const fx = cx + n[0] * 0.5, fy = cy + n[1] * 0.5, fz = cz + n[2] * 0.5;
    const ox = C[0] - fx, oy = C[1] - fy, oz = C[2] - fz;
    if (n[0] * ox + n[1] * oy + n[2] * oz <= FACE_FACING * Math.hypot(ox, oy, oz)) continue;
    const ax = n[0] ? 0 : n[1] ? 1 : 2; // the face's edges run along the other two axes
    let clear = 0;
    for (let q = 0; q < FACE_POINTS.length; q++) {
      const a = FACE_POINTS[q][0], b2 = FACE_POINTS[q][1];
      const px = fx + (ax === 1 ? b2 : ax === 2 ? a : 0), py = fy + (ax === 2 ? b2 : ax === 0 ? a : 0), pz = fz + (ax === 0 ? b2 : ax === 1 ? a : 0);
      const wx = C[0] - px, wy = C[1] - py, wz = C[2] - pz, L = Math.hypot(wx, wy, wz);
      const b = blocker(st, i, px, py, pz, wx / L, wy / L, wz / L);
      if (b === -1) { if (++clear >= need) { st.fN[u] = 255; return true; } continue; }
      if (more) { if (!more.includes(b)) more.push(b); continue; }
      let w = 0; // each blocking cube kept once
      while (w < k && st.fBlock[base + w] !== b) w++;
      if (w < k) continue;
      if (k < F_KEEP) { st.fBlock[base + k] = b; k++; continue; }
      more = Array.from(st.fBlock.subarray(base, base + F_KEEP)); more.push(b); k = F_KEEP + 1;
    }
  }
  st.fN[u] = k;
  if (more) st.fMore.set(u, more);
  return false;
}

// The last look, for a cube that fails both checks above but still shows a good part of itself on
// the screen (Chris, November 26th: yellow cubes in plain view on the bath duck that no yellow crew
// would hit): how much of it shows, as a share of one whole face seen square on, the way a picture
// of the screen counts it (tools/sight.mjs). Every face turned to the camera is looked at on a
// grid of SHOW_GRID x SHOW_GRID points, and the share of them clear, times how squarely the face
// is turned to the camera, is what shows of it (a face turned far from the camera adds little, but
// two of them on a corner add up); the faces add up. A cube showing SHOW_MIN or more can be hit.
// The grid counts a little under the picture where a band of a face shows between its points, so
// SHOW_MIN sits under a quarter: then a cube showing 30% of a face on the picture is always taken
// (40 plays of the duck test), and one taken never shows under a tenth (all 20 levels, still views).
// Kept per cube for this view and these faces, as faceView() keeps its answer.
const SHOW_GRID = 6, SHOW_MIN = 0.22, SHOW_FACING = 0.1; // a face turned up to about 84 degrees away still adds what shows of it
function shows(st, i) {
  const open = openFaces(st, i);
  if (!open) return false;
  if (!st.qKey) sightCaches(st);
  const key = viewKey(st) * 64 + open + 1, u = st.slotOf[i];
  if (st.sKey[u] === key) {
    const k = st.sN[u], base = u * F_KEEP;
    if (k === 255) return true;
    let still = true;
    if (k > F_KEEP) { for (const b of st.sMore.get(u)) if (!st.cells[b]) { still = false; break; } }
    else for (let q = 0; q < k && still; q++) if (!st.cells[st.sBlock[base + q]]) still = false;
    if (still) return false;
  }
  st.sKey[u] = key;
  return showsAt(st, i, open, camPos(st), true);
}
// What shows() asks, from the camera at C and for the open faces `open`. It stops once even every
// line not yet tried being clear would leave less than SHOW_MIN (`most`), which is most of the
// time for a cube that does not show. With `keep`, the answer is kept for shows(): the cubes that
// blocked a line tried (each once), or 255 when it shows.
function showsAt(st, i, open, C, keep) {
  const { sx, sy } = st, u = keep ? st.slotOf[i] : 0, base = u * F_KEEP, G = SHOW_GRID * SHOW_GRID;
  const cx = (i % sx) + 0.5, cy = (Math.floor(i / sx) % sy) + 0.5, cz = Math.floor(i / (sx * sy)) + 0.5;
  const facing = [0, 0, 0, 0, 0, 0];
  let most = 0;
  for (let f = 0; f < 6; f++) {
    if (!(open & (1 << f))) continue;
    const n = FACE_N[f];
    const ox = C[0] - (cx + n[0] * 0.5), oy = C[1] - (cy + n[1] * 0.5), oz = C[2] - (cz + n[2] * 0.5);
    facing[f] = (n[0] * ox + n[1] * oy + n[2] * oz) / Math.hypot(ox, oy, oz);
    if (facing[f] > SHOW_FACING) most += facing[f];
  }
  let share = 0, k = 0, more = null;
  if (most >= SHOW_MIN - 1e-9) setHints(st, i, st.sBlock, st.sBlock ? st.slotOf[i] * F_KEEP : -1, st.sBlock ? kept(st.sN[st.slotOf[i]]) : 0);
  for (let f = 0; f < 6 && most >= SHOW_MIN - 1e-9; f++) {
    if (!(open & (1 << f)) || facing[f] <= SHOW_FACING) continue;
    const n = FACE_N[f];
    const fx = cx + n[0] * 0.5, fy = cy + n[1] * 0.5, fz = cz + n[2] * 0.5;
    const ax = n[0] ? 0 : n[1] ? 1 : 2; // the face's edges run along the other two axes
    let clear = 0;
    for (let p = 0; p < G && most >= SHOW_MIN - 1e-9; p++) {
      const a = (Math.floor(p / SHOW_GRID) + 0.5) / SHOW_GRID - 0.5, b2 = ((p % SHOW_GRID) + 0.5) / SHOW_GRID - 0.5;
      const px = fx + (ax === 1 ? b2 : ax === 2 ? a : 0), py = fy + (ax === 2 ? b2 : ax === 0 ? a : 0), pz = fz + (ax === 0 ? b2 : ax === 1 ? a : 0);
      const wx = C[0] - px, wy = C[1] - py, wz = C[2] - pz, L = Math.hypot(wx, wy, wz);
      const b = blocker(st, i, px, py, pz, wx / L, wy / L, wz / L);
      if (b === -1) { clear++; continue; }
      most -= facing[f] / G;
      if (!keep) continue;
      if (more) { if (!more.includes(b)) more.push(b); continue; }
      let q = 0;
      while (q < k && st.sBlock[base + q] !== b) q++;
      if (q < k) continue;
      if (k < F_KEEP) { st.sBlock[base + k] = b; k++; continue; }
      more = Array.from(st.sBlock.subarray(base, base + F_KEEP)); more.push(b); k = F_KEEP + 1;
    }
    share += (clear / G) * facing[f];
    if (share >= SHOW_MIN) { if (keep) st.sN[u] = 255; return true; }
  }
  if (keep) { st.sN[u] = k; if (more) st.sMore.set(u, more); }
  return false;
}

// Won when the last cube has been hit (a shot still in the air does not count).
export const isWon = st => st.cleared >= st.total;

export function freeSlot(st) {
  return st.slots.findIndex(s => s === null);
}

// Moves the front shooter of a column into the first free slot. `land` is how many ticks it
// takes to land there before its first shot (the game gives the flight to the pad time to
// finish; the tests and test players send with 0, which changes nothing for a player who waits
// for the pads to stop: a crew member sent alone fires the same shots a few ticks later).
// Returns { slot, shooter, revealed, lone } or null when the column is empty or no slot is free;
// revealed is the "?" that has just become the front of its line, lone the crew revealLone() showed.
export function deploy(st, col, land = 0) {
  const column = st.columns[col];
  if (!column || !column.length) return null;
  const slot = freeSlot(st);
  if (slot < 0) return null;
  const shooter = column.shift();
  shooter.hidden = false;
  shooter.land = land;
  st.slots[slot] = shooter;
  let revealed = null;
  if (column.length && column[0].hidden) { column[0].hidden = false; revealed = column[0]; }
  return { slot, shooter, revealed, lone: revealLone(st) };
}

// A "?" is a guess between the crew still hidden (the line preview lists them). Once every one
// still hidden is the same crew (one colour, one number), there is nothing left to guess, so they
// are shown as themselves. Returns the crew it showed. The planning test player keeps its own
// unknowns (`unknown`, tools/players.mjs) and works the same thing out itself, so it skips them.
export function revealLone(st) {
  let kind = null;
  const lone = [];
  for (const col of st.columns) {
    for (const s of col) {
      if (!s.hidden) continue;
      if (s.unknown) return [];
      const k = `${s.color}:${s.count}`;
      if (kind !== null && k !== kind) return [];
      kind = k;
      lone.push(s);
    }
  }
  for (const s of lone) s.hidden = false;
  return lone;
}

// ---------- power-ups ----------
// Every level gives the player one power-up (st.power = { kind, left }, from the level's `power` in
// js/levels.js), to use once at any moment, out of room too; it does not carry over to the next
// level. One kind per level, set by the level, so each level is one puzzle with one known tool, and
// the tests can measure it with the tool and without (tools/players.mjs). The kinds:
//   pad   one more launch pad, for the rest of the level (the sixth pad a store would sell)
//   swap  the front crew member of a line trades places with the one behind it (a "?" behind it
//         shows as it comes to the front, as deploy() shows one)
//   lift  a crew member on a pad goes back to the front of the line it came from, with the shots it
//         has left, and its pad is free (its shots already in the air still land)
// A use is part of the attempt like a send ([-1, tick, arg] in its sends, Attempt.power()), so undo
// takes it back (the power-up comes back with the board) and a saved attempt plays it again.
export const POWERS = ['pad', 'swap', 'lift'];
export const MAX_PADS = 6;

// True when the board's power-up can be used now with `arg` (a line for swap, a pad for lift, -1
// for pad).
export function canPower(st, arg = -1) {
  const p = st.power;
  if (!p || !(p.left > 0) || !Number.isSafeInteger(arg)) return false;
  if (p.kind === 'pad') return arg === -1 && st.slots.length < MAX_PADS && !isWon(st);
  if (p.kind === 'swap') return arg >= 0 && arg < st.columns.length && st.columns[arg].length >= 2;
  if (p.kind === 'lift') return arg >= 0 && arg < st.slots.length && !!st.slots[arg];
  return false;
}

// Uses the board's power-up with `arg`. Returns what it did for the screen ({ kind, slot } for pad
// and lift, { kind, line, revealed } for swap, with lift's `shooter`), or null when it cannot.
export function usePower(st, arg = -1) {
  if (!canPower(st, arg)) return null;
  const p = st.power;
  p.left--;
  st.rev++;
  if (p.kind === 'pad') {
    st.slots.push(null);
    return { kind: 'pad', slot: st.slots.length - 1 };
  }
  if (p.kind === 'swap') {
    const col = st.columns[arg];
    [col[0], col[1]] = [col[1], col[0]];
    let revealed = null;
    if (col[0].hidden) { col[0].hidden = false; revealed = col[0]; }
    return { kind: 'swap', line: arg, revealed, lone: revealLone(st) };
  }
  const s = st.slots[arg];
  st.slots[arg] = null;
  const line = Number.isSafeInteger(s.home) && st.columns[s.home] ? s.home : 0;
  st.columns[line].unshift({ ...s, land: 0 });
  return { kind: 'lift', slot: arg, line, shooter: st.columns[line][0] };
}

// canReach: the crew member on this pad has something to hit once the camera sees it, landed
// or not (what the screen shows as awake); canFire: it can shoot this tick (landed, and a cube of
// its colour faces the camera now).
export function canReach(st, slot) {
  const s = st.slots[slot];
  return !!s && s.count > 0 && st.exposed[s.color].size > 0;
}
export const canFire = (st, slot) => canReach(st, slot) && !(st.slots[slot].land > 0) && target(st, st.slots[slot].color) >= 0;

// The cube a crew member of colour c would hit now under the targeting rule; -1 when none: of the
// cubes on the outside with a face turned to the camera, the first in the targeting order with a clear line
// to the camera (seen()). A cube the camera cannot see is never taken: crew whose colour is all
// hidden wait, while the camera looks around (step()) or the player turns and tilts the sculpture
// to bring one into view. Worked out once for each step of the view and each change to the board
// (st.rev), since a pad asks every tick.
export function target(st, c) {
  const key = viewKey(st) * 2 ** 27 + (st.rev % 2 ** 25) * 2 + (st.sliver ? 1 : 0);
  if (st.aimKey[c] === key && st.aimSeen === st.aimGen) return st.aimCell[c];
  // While the board and the aim stay as they are, the turning sculpture brings the same views round
  // again: what each colour can hit from each is kept until something on the board changes (st.rev)
  // or a finger aims somewhere else (st.aimGen).
  if (st.memoRev !== st.rev || st.memoAim !== st.aimGen || !st.memo) { if (st.memo) st.memo.clear(); else st.memo = new Map(); st.memoRev = st.rev; st.memoAim = st.aimGen; }
  if (st.aimSeen !== st.aimGen) { st.aimKey.fill(-1); st.aimSeen = st.aimGen; }
  const mk = (viewKey(st) * 2 + (st.sliver ? 1 : 0)) * 64 + c;
  const known = st.memo.get(mk);
  if (known !== undefined) { st.aimKey[c] = key; st.aimCell[c] = known; return known; }
  const pick = aim(st, c);
  st.memo.set(mk, pick);
  st.aimKey[c] = key; st.aimCell[c] = pick;
  return pick;
}

// A cube the camera sees, by any of the three looks: the quick check, a fair part of a face, or
// a good part of the cube at a slant (seen() for any cube).
const inSight = (st, i, m) => plainView(st, i, m) || faceView(st, i) || shows(st, i);

// The cubes of colour c on the outside, nearest the aim first (aimDistance(), then the lower cell);
// the first the camera sees is the one. The order is kept for the view and the aim (aimList()), so a
// pick costs only the cubes it passes over, however big the sculpture.
function aim(st, c) {
  if (!st.exposed[c].size) return -1;
  const L = aimList(st, c), set = st.exposed[c], m = sideMask(st), cells = L.cells;
  let gone = 0;
  for (let q = L.head; q < cells.length; q++) {
    const i = cells[q];
    if (!set.has(i)) { if (q === L.head) L.head++; else gone++; continue; } // taken or gone: it never comes back on this board
    if (inSight(st, i, m)) { if (gone > 32) compact(st, L, c); return i; }
  }
  if (gone > 32) compact(st, L, c);
  return -1;
}

// Colour c's cubes on the outside in aim order for this view and aim: { view, gen, cells, dist,
// head, fresh }. Made again when the view or the aim changes; a cube that comes onto the outside since is
// put in its place (binary search); a cube taken or gone is dropped as aim() passes it (head) or,
// when many have gone further in, all at once (compact()).
function aimList(st, c) {
  const view = viewKey(st);
  if (!st.aimLists) st.aimLists = [];
  let L = st.aimLists[c];
  const frame = aimFrame(st);
  if (!L || L.view !== view || L.gen !== st.aimGen) {
    const set = st.exposed[c], n = set.size, idx = new Array(n), d = new Float64Array(n), cs = new Int32Array(n);
    let k = 0;
    // From the last view's order, which the next view's is close to (the sort is quick on it), and
    // the same order whatever it starts from.
    if (L && L.gen === st.aimGen) {
      for (let q = L.head; q < L.cells.length && k < n; q++) { const i = L.cells[q]; if (set.has(i)) { cs[k] = i; d[k] = aimDistance(st, i, frame); idx[k] = k; k++; } }
      for (const i of L.fresh) if (k < n && set.has(i)) { cs[k] = i; d[k] = aimDistance(st, i, frame); idx[k] = k; k++; }
    }
    if (k !== n) { k = 0; for (const i of set) { cs[k] = i; d[k] = aimDistance(st, i, frame); idx[k] = k; k++; } }
    idx.sort((a, b) => d[a] - d[b] || cs[a] - cs[b]);
    L = st.aimLists[c] = { view, gen: st.aimGen, cells: idx.map(q => cs[q]), dist: idx.map(q => d[q]), head: 0, fresh: [] };
    return L;
  }
  if (L.fresh.length) {
    const set = st.exposed[c];
    for (const i of L.fresh) {
      if (!set.has(i)) continue;
      const di = aimDistance(st, i, frame);
      let lo = L.head, hi = L.cells.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (L.dist[mid] < di || (L.dist[mid] === di && L.cells[mid] < i)) lo = mid + 1; else hi = mid;
      }
      if (L.cells[lo] === i) continue;
      L.cells.splice(lo, 0, i); L.dist.splice(lo, 0, di);
    }
    L.fresh.length = 0;
  }
  return L;
}
function compact(st, L, c) {
  const set = st.exposed[c], cells = [], dist = [];
  for (let q = L.head; q < L.cells.length; q++) if (set.has(L.cells[q])) { cells.push(L.cells[q]); dist.push(L.dist[q]); }
  L.cells = cells; L.dist = dist; L.head = 0;
}

// The camera's own frame for this step of the view, in the grid's frame: where it stands (camPos()),
// how far back from the middle of the sculpture (lookAt()), the way it looks (`ahead`) and the
// screen's right and up there. js/render.js draws from the same place, so right and up are the
// screen's.
function aimFrame(st) {
  const key = viewKey(st);
  if (st._ak === key) return st._af;
  const a = yawRad(viewYaw(st)), p = pitchRad(st.pitch);
  const v = viewDir(st), C = camPos(st), M = lookAt(st);
  st._ak = key;
  st._af = {
    C, back: Math.hypot(C[0] - M[0], C[1] - M[1], C[2] - M[2]),
    ahead: [-v[0], -v[1], -v[2]],
    right: [Math.cos(a), 0, Math.sin(a)],
    up: [Math.sin(p) * Math.sin(a), Math.cos(p), -Math.sin(p) * Math.cos(a)],
  };
  return st._af;
}

// How far cube i is from where the crew aim. With no finger down, its distance from the camera:
// the nearest the front goes first. With a finger down (st.aimAt), how far it shows on the screen
// from the point under the finger, measured in cells on the plane through the middle of the
// sculpture square to the camera's line of sight (where st.aimAt is kept); a cube the same distance
// away on the screen goes nearer the front first.
export function aimDistance(st, i, frame = aimFrame(st)) {
  const { sx, sy } = st, { C, ahead, right, up, back } = frame;
  const dx = (i % sx) + 0.5 - C[0], dy = (Math.floor(i / sx) % sy) + 0.5 - C[1], dz = Math.floor(i / (sx * sy)) + 0.5 - C[2];
  const along = dx * ahead[0] + dy * ahead[1] + dz * ahead[2];
  if (!st.aimAt) return Math.hypot(dx, dy, dz);
  const s = back / along;
  const u = (dx * right[0] + dy * right[1] + dz * right[2]) * s - st.aimAt[0] / AIM_UNIT;
  const w = (dx * up[0] + dy * up[1] + dz * up[2]) * s - st.aimAt[1] / AIM_UNIT;
  return Math.round((u * u + w * w) * 1e6) + along / 1e4; // a hair nearer counts the same, then the front
}

// A finger aims the crew at [u, v] (aim points, AIM_UNIT to a cell, to the right of and above the
// middle of the sculpture as the screen shows it), or, with null, no finger is down. False when it
// is no aim at all.
export function setAim(st, at) {
  if (at !== null && !(Array.isArray(at) && at.length === 2 && at.every(n => Number.isSafeInteger(n) && Math.abs(n) <= AIM_MAX))) return false;
  if (sameAim(st.aimAt, at)) return true;
  st.aimAt = at && [at[0], at[1]];
  st.aimGen++;
  return true;
}
const sameAim = (a, b) => (!a && !b) || (!!a && !!b && a[0] === b[0] && a[1] === b[1]);

// One shot leaves a pad: it takes its cube (no other shot aims at it) and is in the air until
// tick `at`. A crew member that has just sent its last shot leaves the pad at once, so the pad
// is free for the next one while that shot is still flying. A shot in the air remembers when it
// left, from which pad, in which colour and whose it is, so the screen can draw it from the
// rules alone (and draw it again after an undo).
// Returns { slot, shooter, cell, freed, flight } or null when the pad cannot fire; flight is that
// shot's record in st.flying, which the screen draws as it is.
export function launch(st, slot) {
  if (!canFire(st, slot)) return null;
  const s = st.slots[slot];
  const cell = target(st, s.color);
  take(st, cell);
  s.count--;
  const flight = { cell, at: st.tick + FLIGHT, from: st.tick, slot, color: s.color, id: s.id };
  st.flying.push(flight);
  const freed = s.count <= 0;
  if (freed) st.slots[slot] = null;
  return { slot, shooter: s, cell, freed, flight };
}

// A shot lands: its cube goes and the cubes behind it open up.
export const land = (st, cell) => removeCube(st, cell);

// Face f of cube i (FACE_N's order) shows from the camera at C: turned to it, and `need` of
// FACE_POINTS in clear sight, as faceView() asks of the board's own view.
function faceShows(st, i, f, C, need) {
  const { sx, sy } = st, n = FACE_N[f];
  const fx = (i % sx) + 0.5 + n[0] * 0.5, fy = (Math.floor(i / sx) % sy) + 0.5 + n[1] * 0.5, fz = Math.floor(i / (sx * sy)) + 0.5 + n[2] * 0.5;
  const ox = C[0] - fx, oy = C[1] - fy, oz = C[2] - fz;
  if (n[0] * ox + n[1] * oy + n[2] * oz <= FACE_FACING * Math.hypot(ox, oy, oz)) return false;
  const ax = n[0] ? 0 : n[1] ? 1 : 2;
  let clear = 0;
  setHints(st, i, st.fBlock, st.fBlock ? st.slotOf[i] * F_KEEP : -1, st.fBlock ? kept(st.fN[st.slotOf[i]]) : 0);
  for (let q = 0; q < FACE_POINTS.length; q++) {
    const a = FACE_POINTS[q][0], b2 = FACE_POINTS[q][1];
    const px = fx + (ax === 1 ? b2 : ax === 2 ? a : 0), py = fy + (ax === 2 ? b2 : ax === 0 ? a : 0), pz = fz + (ax === 0 ? b2 : ax === 1 ? a : 0);
    const wx = C[0] - px, wy = C[1] - py, wz = C[2] - pz, L = Math.hypot(wx, wy, wz);
    if (blocker(st, i, px, py, pz, wx / L, wy / L, wz / L) === -1 && ++clear >= need) return true;
  }
  return false;
}

const SWING_CUBES = 3, SWING_STEP = 2;
// The cubes the crew on the pads wait for, as [cube, face, ...] for each open face, up to `most`
// cubes of each colour.
function waitedFaces(st, most) {
  const faces = [];
  for (const s of st.slots) {
    if (!s || !(s.count > 0) || s.land > 0) continue;
    let k = 0;
    for (const i of st.exposed[s.color]) {
      const open = openFaces(st, i);
      for (let f = 0; f < 6; f++) if (open & (1 << f)) faces.push(i, f);
      if (++k >= most) break;
    }
  }
  return faces;
}
// The heights in pitch steps, nearest the camera's own first.
function* heights(st, by) {
  yield st.pitch;
  for (let d = by; d < PITCH_STEPS; d += by) {
    if (st.pitch + d < PITCH_STEPS) yield st.pitch + d;
    if (st.pitch - d >= 0) yield st.pitch - d;
  }
}
// The nearest view, [turn, height], from which an open face of a cube the crew wait for shows
// with `need` of its points in clear sight, or, for `need` 0, from which the cube shows SHOW_MIN of
// itself (shows()); null when none does. Every other height is tried, nearest first, and at each
// the middle of a step of the turn (viewStep()) every SWING_STEP x VIEW_STEP of the turn (every
// other step on a sculpture of 64 steps a turn, every fourth on one of 128, so a finer step costs
// the search no more), nearest first, either way round, for SWING_CUBES of each colour's cubes.
function viewShowing(st, need) {
  const faces = waitedFaces(st, SWING_CUBES);
  const vs = viewStep(st), here = Math.floor(st.yaw / vs), n = YAW_STEPS / vs, by = (SWING_STEP * VIEW_STEP) / vs;
  for (const u of faces.length ? heights(st, SWING_STEP) : []) {
    for (let k = 0; k < n / by; k++) {
      const y = (((here + (k % 2 ? (k + 1) / 2 : -k / 2) * by) % n + n) % n) * vs + vs / 2;
      const C = camAt(st, y, u);
      for (let q = 0; q < faces.length; q += 2) if (need ? faceShows(st, faces[q], faces[q + 1], C, need) : faces[q] !== faces[q - 2] && showsAt(st, faces[q], openFaces(st, faces[q]), C, false)) return [y, u];
    }
  }
  return null;
}
// Crew have waited SEEK ticks with nothing of theirs in view: the camera swings to the nearest view
// that shows a fair part of a cube they wait for (FACE_NEED of a face's points, else a quarter of a
// face, shows()), else to one that shows a sliver (and a sliver will do, faceView()); when none
// shows from anywhere, the view stays as it is. The view then holds still for FLIGHT ticks
// (st.hold), so the cube still shows when the shot lands. A search that found nothing finds
// nothing again while the board and the crew waiting stay the same, so that answer is kept.
function swing(st) {
  const v = swingView(st);
  if (!v) return;
  if (v === MISS) { st.swingMiss = swingKey(st); return; }
  st.yaw = v[0]; st.pitch = v[1]; st.seekH = v[1]; st.hold = FLIGHT;
  if (v[2]) st.sliver = true;
}
// Where swing() would take the camera now, [turn, height, sliver], changing nothing on the board:
// null when nobody waits (someone can fire) or the search is known to find nothing, MISS when the
// search finds nothing.
const MISS = [];
const swingKey = st => `${st.rev} ${st.slots.map(s => (s && s.count > 0 && !(s.land > 0) ? s.color : -1)).join()}`;
// Everything the search reads, for the answer kept (st.swingAt): the screen asks swingNext() before
// the tick and the tick's swing() asks again on the same board, so the search runs once, not twice
// (3dec: on a big sculpture one search takes up to 40 ms on a desktop, a dropped frame or two).
const swingAtKey = st => `${st.tick} ${st.rev} ${st.yaw} ${st.pitch} ${st.sliver ? 1 : 0} ${st.aimGen} ${st.slots.map(s => (s ? `${s.id}.${s.color}.${s.count}.${s.land}` : '')).join()}`;
function swingView(st) {
  const key = swingAtKey(st);
  if (st.swingAt && st.swingAt.key === key) return st.swingAt.v;
  const v = searchView(st);
  st.swingAt = { key, v };
  return v;
}
function searchView(st) {
  for (const s of st.slots) if (s && s.count > 0 && !(s.land > 0) && target(st, s.color) >= 0) return null;
  if (st.swingMiss === swingKey(st)) return null;
  for (const need of [FACE_NEED, 0, 1]) {
    const v = viewShowing(st, need);
    if (v) return [v[0], v[1], need === 1];
  }
  return MISS;
}
// The view the camera swings to in the next tick (step()), [turn, height], or null when it does not
// swing then. It changes nothing on the board but a search that found nothing, kept as swing()
// keeps it (the next tick's swing() would search the same views and keep the same), so the screen
// can glide there first and the tick runs once the cube the crew will shoot at shows (js/view.js,
// js/main.js; 8nov).
export function swingNext(st) {
  if (st.hold > 0 || !st.spin || st.quiet < SEEK) return null;
  const yaw = st.yaw;
  st.yaw = turned(yaw, st.spin); // step() turns the sculpture before it looks,
  st.tick++; // in the next tick
  try {
    const v = swingView(st);
    if (v === MISS) st.swingMiss = swingKey(st); // so the tick that follows does not search again
    return v && v !== MISS ? [v[0], v[1]] : null;
  } finally { st.yaw = yaw; st.tick--; }
}

// One tick: the sculpture turns by st.spin, the shots due now land (in the order they left), crew
// still landing on a pad come one tick closer, then every pad that can fire sends its shots (one,
// or st.volley on a big sculpture, each at the cube the targeting rule picks after the one before),
// pad by pad from the left, unless the player turns or tilts the sculpture fast (WHIRL). Returns
// what happened, for the screen.
export function step(st) {
  st.tick++;
  const by = turned(st.yaw, -st.looked), turn = Math.min(by, YAW_STEPS - by), tilt = Math.abs(st.pitch - st.tilted);
  if (!st.spin && (turn || tilt)) { // the hand moved: this tick reads its speed afresh
    const n = st.tick - st.turnedAt, w = Math.min(n, 3), m = st.tick - st.tiltedAt;
    // Once held, a tilt holds on while the height moves at least a step every two ticks: a tick that
    // moves it, by that measure; one that does not, when the tick before moved it.
    const on = st.calm >= st.turnedAt && (tilt ? 2 * tilt >= m : m === 1);
    const fast = turn > WHIRL * w || 3 * tilt > 2 * m || on;
    st.calm = fast ? st.tick + (turn > WHIRL * (w + 1) || tilt > 0 ? 1 : 0) : -1;
  }
  if (st.spin || turn || tilt) st.turnedAt = st.tick;
  if (st.spin || tilt) st.tiltedAt = st.tick;
  const whirl = !st.spin && st.tick <= st.calm;
  if (st.hold > 0) st.hold--; // the view holds still while a shot the camera swung for flies (swing())
  else {
    st.yaw = turned(st.yaw, st.spin);
    if (st.spin) { // turning on its own: the camera looks for what the crew wait for (SEEK)
      if (st.quiet >= SEEK) swing(st);
      const want = st.seekH >= 0 ? st.seekH : st.home;
      if (st.tick % SEEK_STEP === 0) st.pitch += Math.sign(want - st.pitch) * Math.min(SEEK_JUMP, Math.abs(want - st.pitch));
    }
  }
  const landed = [];
  while (st.flying.length && st.flying[0].at <= st.tick) {
    const { cell } = st.flying.shift();
    land(st, cell);
    landed.push(cell);
  }
  for (const s of st.slots) if (s && s.land > 0) s.land--;
  const shots = [];
  for (let i = 0; i < st.slots.length && !whirl; i++) {
    for (let v = 0; v < st.volley; v++) {
      const shot = launch(st, i);
      if (!shot) break;
      shots.push(shot);
    }
  }
  // How long crew on the pads have waited with nothing of theirs in view (target()).
  if (shots.length || landed.length) st.quiet = 0;
  else if (st.slots.some(s => s && s.count > 0 && !(s.land > 0) && st.exposed[s.color].size)) { if (!whirl) st.quiet++; } // held for the player's turn, they are not waiting
  else { st.quiet = 0; st.seekH = -2; }
  // A sliver does for the one shot the camera swung for; the height it swung to stays while shots
  // keep flying, until LINGER quiet ticks (or nobody waiting) send it home.
  if (!st.quiet) st.sliver = false;
  if (st.quiet === LINGER) st.seekH = -2;
  st.looked = st.yaw; st.tilted = st.pitch;
  return { landed, shots };
}

export const busy = st => st.flying.length > 0 || st.slots.some((_, i) => canReach(st, i));

// The sculpture's turn after turning by `by` steps.
export const turned = (yaw, by) => (((yaw + by) % YAW_STEPS) + YAW_STEPS) % YAW_STEPS;

// Runs ticks until every shot has landed and nothing on a pad has anything left in sight: what a
// player who waits sees. The sculpture turns on its own meanwhile (a board held still is let go).
export function settle(st) {
  if (!st.spin) st.spin = TURN;
  setAim(st, null);
  let quiet = 0;
  while (busy(st)) {
    const r = step(st);
    if (r.shots.length || r.landed.length) quiet = 0;
    else if (++quiet > 2 * STALL) break;
  }
  return st;
}

// One tick exactly as the game runs it: step(), then crew whose colour is gone leave (a dealt
// level never has any). The game, the forecast and replay() all tick through here, so they
// agree to the cube.
export function tickGame(st) {
  const r = step(st);
  r.gone = r.landed.length ? purgeCleared(st) : [];
  return r;
}

// How fast the next tick runs, 1 or FAST, with `down` true while a finger (or a mouse button) is
// down. The game (js/main.js tick()) and the timed test players (tools/players.mjs) both ask this
// before every tick. Normal speed while a finger is down, and while any crew member is still
// landing, so its hop up to the pad (100 ms) always ends before its first shot; otherwise FAST
// while there is nothing to send (every pad taken, or every line empty); otherwise normal speed,
// however long the player takes to choose.
export function pace(st, down = false) {
  if (down || st.slots.some(s => s && s.land > 0)) return 1;
  return freeSlot(st) < 0 || st.columns.every(c => !c.length) ? FAST : 1;
}

// Nothing would change in a tick but the clock: no shot in the air, nobody landing, nothing that
// can fire, no view the player just set for the next tick to measure (WHIRL), and no height a swing
// went to, which the next tick can still step the camera toward before it lets go of it (step()).
const idle = st => st.seekH < 0 && st.yaw === st.looked && st.pitch === st.tilted && !st.flying.length && st.slots.every(s => !s || (!(s.land > 0) && !(s.count > 0 && st.exposed[s.color].size)));

// Runs the game's ticks until st.tick is `tick` (a quiet board skips straight there, the
// sculpture turning as it would).
export function advance(st, tick) {
  while (st.tick < tick) {
    if (idle(st)) {
      const dt = tick - st.tick;
      st.yaw = turned(st.yaw, st.spin * dt);
      const steps = (Math.floor(tick / SEEK_STEP) - Math.floor(st.tick / SEEK_STEP)) * SEEK_JUMP; // as step() does
      if (st.spin) st.pitch += Math.sign(st.home - st.pitch) * Math.min(steps, Math.abs(st.home - st.pitch));
      st.quiet = 0; st.seekH = -2; st.sliver = false; st.looked = st.yaw; st.tilted = st.pitch;
      if (st.spin) st.turnedAt = st.tiltedAt = tick;
      st.tick = tick;
      break;
    }
    tickGame(st);
  }
  return st;
}

// Sets the view (see the top of this file) on a board; false when it is no view at all. The pitch
// set is the one the camera comes back to after looking around (st.home). Held still (spin 0),
// the player has the view: the height an earlier swing went to is forgotten (st.seekH).
export function setView(st, yaw, pitch, spin) {
  if (![yaw, pitch, spin].every(Number.isSafeInteger) || yaw < 0 || yaw >= YAW_STEPS || pitch < 0 || pitch >= PITCH_STEPS || spin < 0 || spin > MAX_SPIN) return false;
  st.yaw = yaw; st.pitch = pitch; st.spin = spin; st.home = pitch;
  if (!spin) st.seekH = -2;
  return true;
}

// What sending the front of line `col` now would do if no more crew were sent after it: the
// rules run on a copy of the board, with the crew already on the pads, the shots in the air,
// the landing pause, the one targeting rule and the view as it is (the sculpture turning and the
// camera looking as they would if the player leaves them be; seeing every side at once instead was
// wrong about 1 send in 1,000), until that crew member has sent its last shot
// (it finishes and frees its pad) or nothing can fire any more (it parks, with `left` shots), and
// until every crew member already on a pad that would finish without this send has finished or
// is stuck. Those stuck are `strands`: [{ id, color, left }], pad by pad, the crew this send
// leaves parked that would otherwise have finished. `base` is fates(st), when already known (it
// holds from one send to the next). null when it cannot be sent now (the line is empty or every
// pad is taken).
export function forecast(st, col, land = 0, base = null) {
  const sim = cloneBoard(st);
  setAim(sim, null); // the player leaves it be: no finger aims
  const d = deploy(sim, col, land);
  if (!d) return null;
  const me = d.shooter;
  const onPads = sim.slots.filter(s => s && s !== me);
  if (onPads.length && !base) base = fates(st);
  const watch = onPads.filter(s => base.get(s.id) === 0);
  let mine = null, quiet = 0;
  for (;;) {
    const moving = busy(sim) && quiet <= 2 * STALL;
    if (!mine && sim.slots[d.slot] !== me) mine = { finishes: true, left: 0 };
    if (!mine && !moving) mine = { finishes: false, left: me.count };
    if (mine && (!moving || watch.every(s => !sim.slots.includes(s)))) break;
    const r = tickGame(sim);
    if (r.shots.length || r.landed.length) quiet = 0; else quiet++;
  }
  mine.strands = watch.filter(s => sim.slots.includes(s)).map(s => ({ id: s.id, color: s.color, left: s.count }));
  return mine;
}

// A forecast in one word for comparing two of them: 'done' for a send that finishes and strands
// nobody, otherwise what is left parked.
export const forecastKey = f => (!f ? 'full' : !f.strands.length && f.finishes ? 'done' : `${f.left}|${f.strands.map(s => `${s.id}.${s.left}`).join(',')}`);

// What becomes of each crew member already on a pad if nothing else is sent: the rules run on a
// copy of the board, with the view as it is (as forecast() does), until nothing moves. A Map from crew id to the shots it is left with when it
// parks, 0 when it finishes and frees its pad. One run answers every pad, and the answer holds
// until the next send or undo, since nothing else changes where the board is going. This is how
// a crew member that a later send has robbed shows it at once, before it runs dry.
export function fates(st) {
  const sim = cloneBoard(st);
  setAim(sim, null);
  const onPads = sim.slots.filter(Boolean);
  let quiet = 0;
  while (busy(sim) && quiet <= 2 * STALL) {
    const r = tickGame(sim);
    if (r.shots.length || r.landed.length) quiet = 0; else quiet++;
  }
  return new Map(onPads.map(s => [s.id, sim.slots.includes(s) ? s.count : 0]));
}

// A board in four numbers: its clock, how many cubes are gone and which (two hashes). A saved
// attempt keeps one after each send and one for the moment it was left, so a replay that comes out
// different (other rules, another sculpture) is caught instead of played.
export const checkOf = b => [b.tick, b.cleared, b.h1, b.h2];
const sameCheck = (a, b) => Array.isArray(b) && b.length === 4 && a.every((v, k) => v === b[k]);

// A level being played: its board, the sends made so far (line and tick, or [-1, tick, arg] for the
// power-up used, Attempt.power()), a check of the board just after each, and a copy of the board from just before each one, so the last send can be
// taken back, again and again, to the start of the level. `undos` counts every send taken back in
// this attempt; undoing never lowers it, and a win with none is a clean clear (js/main.js).
// `views` holds every change the player made to the view, [tick, yaw, pitch, spin], with the aim
// after them while a finger aims ([tick, yaw, pitch, spin, u, v], setAim()), and `marks` how many
// of them came before each send, so a replay turns the sculpture the same way, aims where the
// player aimed and hits the same cubes. restore() rebuilds all of it from save(), which is what the game keeps in the
// browser's storage.
export const MAX_VIEWS = 100000;
export class Attempt {
  constructor(board) {
    this.board = board;
    this.sends = [];
    this.checks = [];
    this.before = [];
    this.views = [];
    this.marks = [];
    this.undos = 0;
  }

  get canUndo() { return this.before.length > 0; }

  // Sends the front of line `col` the way deploy() does; null when it cannot go.
  send(col, land = 0) {
    const copy = cloneBoard(this.board, true); // the undo's copy, lean: warm() when it comes back
    const d = deploy(this.board, col, land);
    if (!d) return null;
    this.before.push(copy);
    this.sends.push([col, copy.tick]);
    this.checks.push(checkOf(this.board));
    this.marks.push(this.views.length);
    return d;
  }

  // Uses the board's power-up the way usePower() does, kept like a send ([-1, tick, arg]); null when
  // it cannot be used.
  power(arg = -1) {
    if (!canPower(this.board, arg)) return null;
    const copy = cloneBoard(this.board, true); // lean, as send() keeps it
    const r = usePower(this.board, arg);
    this.before.push(copy);
    this.sends.push([-1, copy.tick, arg]);
    this.checks.push(checkOf(this.board));
    this.marks.push(this.views.length);
    return r;
  }

  // The player turns or tilts the sculpture, holds it or lets it go (spin), or aims with a finger
  // (`at`, setAim(); null when no finger is down): the board takes the new view now, and it is kept
  // for a replay. A change at the same tick as the last one, with no send between them, replaces
  // it, but a turn never replaces a hold: held, the board forgot the height a swing went to
  // (setView), and a replay must forget it too. False when nothing changed or it is no view.
  view(yaw, pitch, spin, at = null) {
    const b = this.board;
    if (b.yaw === yaw && b.pitch === pitch && b.spin === spin && sameAim(b.aimAt, at)) return false;
    const was = b.aimAt;
    if (!setAim(b, at)) return false;
    if (!setView(b, yaw, pitch, spin)) { setAim(b, was); return false; }
    const e = at ? [b.tick, yaw, pitch, spin, at[0], at[1]] : [b.tick, yaw, pitch, spin];
    const last = this.views[this.views.length - 1];
    if (last && last[0] === b.tick && this.views.length > (this.marks[this.marks.length - 1] || 0) && (last[3] > 0 || spin === 0)) this.views[this.views.length - 1] = e;
    else if (this.views.length < MAX_VIEWS) this.views.push(e);
    return true;
  }

  // The board as it was just before the last send: cubes, lines, pads, shots in the air, clock.
  // The view goes back with it; the game sets the view the player has now again (view()).
  undo() {
    if (!this.before.length) return false;
    this.board = warm(this.before.pop());
    this.sends.pop();
    this.checks.pop();
    this.views.length = this.marks.pop();
    this.undos++;
    return true;
  }

  // Plain data for storage: the sends with their checks, the view changes, the undos so far, and
  // the tick the board is at now with its check, so restore() can bring back the board as it is at
  // this moment.
  save() {
    return {
      sends: this.sends.map(s => s.slice()), checks: this.checks.map(c => c.slice()),
      views: this.views.map(v => v.slice()), marks: this.marks.slice(),
      undos: this.undos, at: this.board.tick, end: checkOf(this.board),
    };
  }

  // Plays `sends` on a fresh copy of `start` with the game's own ticks, turning the sculpture as
  // `views` says (`marks[k]` of them before send k), and returns the attempt as it stood just after
  // the last send, or null when they do not fit the board. With `checks`, every send must also leave
  // the board its check says, or it is null. The views after the last send are left for restore().
  static replay(start, sends, land = 0, checks = null, views = [], marks = null) {
    if (!Array.isArray(sends) || (checks && (!Array.isArray(checks) || checks.length !== sends.length))) return null;
    if (!okViews(views) || (marks !== null && !okMarks(marks, sends.length, views.length))) return null;
    const a = new Attempt(cloneBoard(start));
    let v = 0;
    for (let k = 0; k < sends.length; k++) {
      const s = sends[k];
      if (!Array.isArray(s) || !s.every(Number.isSafeInteger)) return null;
      const use = s[0] === -1; // a power-up used: [-1, tick, arg]; a send: [line, tick]
      if (s.length !== (use ? 3 : 2)) return null;
      if (s[1] < a.board.tick || s[1] > MAX_TICK) return null;
      const upTo = marks ? marks[k] : 0;
      if (!a.playViews(views, v, upTo, s[1])) return null;
      v = upTo;
      advance(a.board, s[1]);
      if (!(use ? a.power(s[2]) : a.send(s[0], land))) return null; // a line that is not there or is empty, no free pad, or no power-up to use
      if (checks && !sameCheck(a.checks[k], checks[k])) return null;
    }
    a.rest = v;
    return a;
  }

  // Applies views[from..to) in order, each at its tick, none later than `limit`; false when they
  // do not fit (a tick before the board's, or after `limit`).
  playViews(views, from, to, limit = MAX_TICK) {
    for (let k = from; k < to; k++) {
      const e = views[k];
      if (e[0] < this.board.tick || e[0] > limit) return false;
      advance(this.board, e[0]);
      const at = e.length === 6 ? [e[4], e[5]] : null;
      if (!this.view(e[1], e[2], e[3], at) && !(this.board.yaw === e[1] && this.board.pitch === e[2] && this.board.spin === e[3] && sameAim(this.board.aimAt, at))) return false;
    }
    return true;
  }

  // The attempt a save() describes, with the board at the tick it was left at, or null when the
  // save is broken or does not fit this board: every field is checked, every tick bounded, and
  // each send's check and the last one must come out the same.
  static restore(start, save, land = 0) {
    if (!save || typeof save !== 'object') return null;
    const { sends, checks, undos, at, end } = save;
    const views = save.views === undefined ? [] : save.views;
    const marks = save.marks === undefined ? (Array.isArray(sends) ? sends.map(() => 0) : null) : save.marks;
    if (!Number.isSafeInteger(undos) || undos < 0 || undos > MAX_UNDOS) return null;
    if (!Number.isSafeInteger(at) || at < 0 || at > MAX_TICK) return null;
    const a = Attempt.replay(start, sends, land, checks || [], views, marks);
    if (!a || at < a.board.tick) return null;
    if (!a.playViews(views, a.rest, views.length, at)) return null;
    delete a.rest;
    advance(a.board, at);
    if (!sameCheck(checkOf(a.board), end)) return null;
    a.undos = undos;
    return a;
  }
}

// A list of view changes as save() writes it: [tick, yaw, pitch, spin], or with an aim
// [tick, yaw, pitch, spin, u, v], ticks never going back.
function okViews(views) {
  if (!Array.isArray(views) || views.length > MAX_VIEWS) return false;
  let t = 0;
  for (const e of views) {
    if (!Array.isArray(e) || (e.length !== 4 && e.length !== 6) || !e.every(Number.isSafeInteger)) return false;
    if (e[0] < t || e[0] > MAX_TICK) return false;
    if (e[1] < 0 || e[1] >= YAW_STEPS || e[2] < 0 || e[2] >= PITCH_STEPS || e[3] < 0 || e[3] > MAX_SPIN) return false;
    if (e.length === 6 && (Math.abs(e[4]) > AIM_MAX || Math.abs(e[5]) > AIM_MAX)) return false;
    t = e[0];
  }
  return true;
}
// One mark per send, never going back, none past the end of the views.
function okMarks(marks, n, views) {
  if (!Array.isArray(marks) || marks.length !== n) return false;
  let m = 0;
  for (const k of marks) {
    if (!Number.isSafeInteger(k) || k < m || k > views) return false;
    m = k;
  }
  return true;
}

// One shot that lands at once (for tests and quick checks; the game and players use step()).
export function fire(st, slot) {
  const shot = launch(st, slot);
  if (!shot) return -1;
  st.flying.pop();
  land(st, shot.cell);
  return shot.cell;
}

// Shooters whose colour is gone from the sculpture have nothing left to do; they leave. A dealt
// level gives every colour exactly as many shots as it has cubes, so this only matters for
// boards made by hand.
export function purgeCleared(st) {
  const gone = [];
  st.slots.forEach((s, i) => {
    if (s && st.remaining[s.color] === 0) { st.slots[i] = null; gone.push({ where: 'slot', slot: i, shooter: s }); }
  });
  st.columns.forEach((col, ci) => {
    for (let k = col.length - 1; k >= 0; k--) {
      if (st.remaining[col[k].color] === 0) gone.push({ where: 'column', col: ci, shooter: col.splice(k, 1)[0] });
    }
    if (col.length && col[0].hidden) col[0].hidden = false;
  });
  if (gone.length) revealLone(st);
  return gone;
}

// Stuck: no shot is in the air, nothing on a pad can fire, and no shooter can be added
// (pads full or queues empty). Crew still waiting for cubes of their colour count as able to
// fire until they have waited twice STALL (st.quiet): by then the camera has looked all round and
// what they wait for shows from nowhere, so only cubes of other colours going can free them.
export function isJammed(st) {
  if (isWon(st) || st.flying.length) return false;
  if (st.quiet <= 2 * STALL) for (let i = 0; i < st.slots.length; i++) if (canReach(st, i)) return false;
  const anyQueued = st.columns.some(c => c.length);
  return freeSlot(st) < 0 || !anyQueued;
}
