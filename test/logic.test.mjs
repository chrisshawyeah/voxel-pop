import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, cpSync, rmSync } from 'node:fs';
import { tmpdir, availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';
import { measureLevel } from './level-measures.mjs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { makeBoard, cloneBoard, removeCube, deploy, fire, step, settle, launch, target, isJammed, isWon, canFire, canReach, purgeCleared, isExposed, freeSlot, FLIGHT, tickGame, advance, forecast, forecastKey, fates, busy, revealLone, checkOf, pace, Attempt, FAST, TICK_RATE,
  setView, seen, camPos, lookAt, pitchUnits, pitchRad, YAW_STEPS, START_YAW, START_PITCH, PITCH_STEPS, TURN, SEEK, STALL,
  setAim, aimDistance, AIM_UNIT, usePower, canPower, volleyFor, VOLLEY_CUBES, RULES } from '../js/logic.js';
import { pixels, facePixels } from '../tools/sight.mjs';
import { checkTraps, findTraps } from '../tools/traps.mjs';
import { LEVELS, buildLevel, dealLevel, levelPrint, levelShape, rng } from '../js/levels.js';
import { MODELS } from '../js/models.js';
import { plan, greedy, greedyCheck, hastyCheck, hastyGreedy, lineHolds, playLine, onClock, earlyParks, forecastFirst, backtrack, forecastCheck, hastyForecastCheck, backtrackCheck, powerCheck, curveChecks, firingTime, curveMisses, GAPS, LAND, GREEDY_PLAYS, PARK_MIN,
  humanMisses } from '../tools/players.mjs';

const at = (m, x, y, z) => x + m.sx * (y + m.sy * z);
const solid = (n, color = 1) => ({ sx: n, sy: n, sz: n, cells: new Uint8Array(n * n * n).fill(color), palette: ['#f00', '#0f0', '#00f'] });
// One stack of cubes, listed from the bottom up (0 = a gap).
const stack = (...colors) => ({ sx: 1, sy: colors.length, sz: 1, cells: Uint8Array.from(colors), palette: ['#f00', '#0f0', '#00f'] });
const crew = (id, color, count) => ({ id, color, count, hidden: false, home: 0 });

// A small grid from [x, y, z, colour] (colours from 1), every other cell empty.
const grid = (sx, sy, sz, cubes, palette = ['#f00', '#0f0', '#00f', '#ff0']) => {
  const cells = new Uint8Array(sx * sy * sz);
  for (const [x, y, z, c] of cubes) cells[x + sx * (y + sy * z)] = c;
  return { sx, sy, sz, cells, palette };
};
// A cube of colour `core` in the middle of a 3 x 3 x 3 grid, with a cube of colour `lid` on top of
// it and one of colour `side` on each of its four sides and under it (the sculpture floats, so its
// underside is open air too): it can be hit only once one of those six has gone.
const covered = (core, lid, side = lid) => grid(3, 3, 3, [[1, 1, 1, core], [1, 2, 1, lid], [0, 1, 1, side], [2, 1, 1, side], [1, 1, 0, side], [1, 1, 2, side], [1, 0, 1, side]]);
const CORE = 1 + 3 * (1 + 3 * 1), LID = 1 + 3 * (2 + 3 * 1); // the core's and the lid's cells
// The lines whose front crew member has a cube of its colour to hit right now. Most levels keep
// colours hidden inside, and some open with no ready front at all, so a test that wants cubes to go
// sends one of these (the k-th, round and round), or else parks a front with a ready crew member
// behind it, or else the first front there is.
const canHit = (st, s) => !!s && st.exposed[s.color].size > 0;
const readyLines = st => st.columns.map((c, i) => i).filter(i => canHit(st, st.columns[i][0]));
const readyLine = (st, k = 0) => {
  const open = readyLines(st);
  if (open.length) return open[k % open.length];
  const behind = st.columns.findIndex(c => canHit(st, c[1]));
  return behind >= 0 ? behind : st.columns.findIndex(c => c.length);
};

test('a cube is on the outside while one of its faces touches the outside air', () => {
  const m = solid(3);
  const st = makeBoard(m);
  assert.equal(st.exposed[0].size, 26, 'every cube of a 3x3x3 block but the middle one');
  assert.equal(isExposed(st, at(m, 1, 1, 1)), false, 'the middle is sealed in');
  assert.equal(isExposed(st, at(m, 1, 0, 1)), true, 'the bottom middle: nothing holds the sculpture up, so its underside is on the open air');
  assert.equal(isExposed(st, at(m, 0, 0, 0)), true, 'a bottom corner');
  assert.equal(isExposed(st, at(m, 1, 1, 0)), true, 'the middle of a side, with cubes above and below it');
  removeCube(st, at(m, 1, 1, 0));
  assert.equal(st.exposed[0].has(at(m, 1, 1, 1)), true, 'taking a cube from the side opens the one behind it');
  assert.equal(st.exposed[0].size, 26);
});

test('a cube sealed inside cannot be hit, and can be the moment a cube beside it goes', () => {
  for (const [x, z] of [[0, 1], [2, 1], [1, 0], [1, 2]]) {
    const st = makeBoard(covered(2, 1));
    assert.equal(st.exposed[1].size, 0, 'green, sealed in by red, cannot be hit');
    assert.equal(st.exposed[0].size, 6, 'every red can');
    removeCube(st, x + 3 * (1 + 3 * z));
    assert.deepEqual([...st.exposed[1]], [CORE], `the side cube at ${x},${z} goes and green opens`);
  }
  const st = makeBoard(covered(2, 1));
  removeCube(st, LID);
  assert.deepEqual([...st.exposed[1]], [CORE], 'so it does when the lid goes');
  const under = makeBoard(covered(2, 1));
  removeCube(under, 1 + 3 * (0 + 3 * 1));
  assert.deepEqual([...under.exposed[1]], [CORE], 'and when the cube under it goes: the sculpture floats, so the air comes in from below');
});

test('air sealed inside a hollow does not open its walls until the hollow is opened', () => {
  // A 5x5x5 red block with an empty cell in the middle, walled in green on its six sides.
  const m = solid(5);
  const walls = [[1, 2, 2], [3, 2, 2], [2, 1, 2], [2, 3, 2], [2, 2, 1], [2, 2, 3]];
  for (const [x, y, z] of walls) m.cells[at(m, x, y, z)] = 2;
  m.cells[at(m, 2, 2, 2)] = 0;
  const st = makeBoard(m);
  assert.equal(st.exposed[1].size, 0, 'the walls touch only the sealed air');
  removeCube(st, at(m, 2, 4, 2));
  assert.deepEqual([...st.exposed[1]], [at(m, 2, 3, 2)], 'the top wall opens from above; the rest still face sealed air');
  removeCube(st, at(m, 2, 3, 2));
  assert.deepEqual([...st.exposed[1]].sort((a, b) => a - b), walls.filter(([, y]) => y !== 3).map(([x, y, z]) => at(m, x, y, z)).sort((a, b) => a - b), 'breaking in lets the air in: every wall left opens at once');
  assert.equal(isExposed(st, at(m, 1, 2, 1)), false, 'and not the red cubes behind the walls');
});

test('a shot takes its cube when it leaves, and opens what is behind it only when it lands', () => {
  const st = makeBoard(covered(2, 1)); // green sealed in by six red
  st.slots = [crew(0, 0, 6), crew(1, 1, 1)];
  const near = target(st, 0); // the red cube nearest the camera, beside the green one like all six
  const first = step(st);
  assert.deepEqual(first.shots.map(s => s.cell), [near], 'red fires at its cube nearest the front; green has nothing yet');
  assert.equal(st.cells[near], 1, 'that cube is still there while the shot flies');
  for (let t = 1; t < FLIGHT; t++) {
    const s = step(st);
    assert.ok(s.shots.every(x => x.slot === 0), `tick ${t + 1}: green waits, the lid is not hit yet`);
    assert.equal(st.exposed[1].size, 0);
    assert.equal(isJammed(st), false, 'a shot in the air is not a jam');
    assert.equal(isWon(st), false);
  }
  const land = step(st);
  assert.deepEqual(land.landed, [near]);
  assert.ok(land.shots.some(s => s.cell === CORE && s.slot === 1), 'green opens when that cube lands, and fires the same tick');
  assert.equal(isWon(st), false, 'not won while the last shot is in the air');
  settle(st);
  assert.equal(isWon(st), true);
});

test('a crew member frees its pad the moment its last shot leaves', () => {
  const st = makeBoard({ sx: 2, sy: 1, sz: 1, cells: Uint8Array.from([1, 1]), palette: ['#f00'] });
  st.slots = [crew(0, 0, 2), null];
  st.columns = [[crew(1, 0, 0)]];
  assert.equal(step(st).shots.length, 1);
  assert.equal(st.slots[0].count, 1);
  const last = step(st).shots[0];
  assert.equal(last.freed, true);
  assert.equal(st.slots[0], null, 'pad free while both shots are still flying');
  assert.equal(st.flying.length, 2);
  assert.equal(deploy(st, 0).slot, 0, 'the next crew member lands on that pad at once');
  settle(st);
  assert.equal(isWon(st), true);
});

test('a crew member landing on its pad waits its ticks, and landing is not out of room', () => {
  const st = makeBoard(stack(1));
  st.slots = [null];
  st.columns = [[crew(0, 0, 1)]];
  deploy(st, 0, 3); // the game sends with a landing pause; the test players send with none
  assert.equal(canFire(st, 0), false, 'still landing');
  assert.equal(canReach(st, 0), true, 'but it has something to hit');
  assert.equal(isJammed(st), false, 'the only pad is full, yet landing is not a jam');
  assert.equal(step(st).shots.length, 0);
  assert.equal(step(st).shots.length, 0);
  assert.equal(step(st).shots.length, 1, 'the first shot leaves on the third tick');
  settle(st);
  assert.equal(isWon(st), true);
});

// The cube of colour c the camera sees that is nearest the camera (no finger down), by brute force.
const frontmost = (st, c) => {
  const C = camPos(st);
  let best = -1, bd = Infinity;
  for (const i of st.exposed[c]) {
    if (!seen(st, i)) continue;
    const [x, y, z] = [i % st.sx, Math.floor(i / st.sx) % st.sy, Math.floor(i / (st.sx * st.sy))];
    const d = Math.hypot(x + 0.5 - C[0], y + 0.5 - C[1], z + 0.5 - C[2]);
    if (d < bd || (d === bd && i < best)) { bd = d; best = i; }
  }
  return best;
};

test('one targeting rule: the cube nearest the front, so turning the sculpture aims the crew', () => {
  const m = solid(5);
  const st = makeBoard(m);
  setView(st, 0, START_PITCH, 0);
  const front = target(st, 0);
  assert.equal(front, frontmost(st, 0), 'the cube nearest the camera');
  const C = camPos(st), z = Math.floor(front / 25);
  assert.equal(z, 4, 'on the side turned to the camera (it stands at +z)');
  assert.ok(C[2] > 5);
  setView(st, YAW_STEPS / 2, START_PITCH, 0);
  const back = target(st, 0);
  assert.equal(back, frontmost(st, 0));
  assert.equal(Math.floor(back / 25), 0, 'turned half round, the other side is the front');
  // Fired on, held still, the crew eat into the side facing them, and every shot takes the
  // nearest cube still standing.
  const t = makeBoard(m);
  setView(t, 0, START_PITCH, 0);
  t.slots = [crew(0, 0, 10)];
  for (let k = 0; k < 10; k++) {
    const want = frontmost(t, 0);
    assert.equal(fire(t, 0), want, `shot ${k + 1} takes the nearest cube`);
  }
  // The same taps at the same ticks give the same board (the sculpture turns the same way).
  const L = buildLevel(8);
  const a = cloneBoard(L.board), b = cloneBoard(L.board);
  for (let k = 0; k < 6; k++) {
    settle(a); advance(b, a.tick);
    const ci = readyLine(a, k);
    deploy(a, ci); deploy(b, ci);
  }
  settle(a); settle(b);
  assert.ok(a.cleared > 0);
  assert.deepEqual([a.h1, a.h2, a.cleared], [b.h1, b.h2, b.cleared]);
  assert.deepEqual(a.cells, b.cells);
});

test('an aim on the board (a finger, in attempts saved with the lens): the crew hit the cube of their colour nearest it', () => {
  const m = solid(5);
  const st = makeBoard(m);
  setView(st, 0, START_PITCH, 0);
  const front = target(st, 0);
  // Every cube the camera sees, by where it shows on the screen (in cells from the middle).
  const shown = [...st.exposed[0]].filter(i => seen(st, i));
  // Aimed far to the right, then far to the left, then straight at a cube: each time the nearest.
  for (const at of [[40 * AIM_UNIT, 0], [-40 * AIM_UNIT, 0], [0, 40 * AIM_UNIT], [0, -40 * AIM_UNIT]]) {
    assert.ok(setAim(st, at));
    const hit = target(st, 0);
    assert.ok(seen(st, hit), 'a cube the camera sees');
    const best = Math.min(...shown.map(i => aimDistance(st, i)));
    assert.equal(aimDistance(st, hit), best, `aimed at ${at}: the nearest the camera sees`);
  }
  assert.notEqual(target(st, 0), front, 'aiming low picks another cube than the front one');
  // Aimed exactly where a cube shows, that cube.
  for (const i of shown.slice(0, 12)) {
    const probe = cloneBoard(st); setAim(probe, null);
    // Find the aim point of cube i by search: the aim that puts it at distance ~0.
    let bestAt = null, bd = Infinity;
    for (let u = -24; u <= 24; u += 1) for (let v = -24; v <= 24; v += 1) {
      setAim(probe, [u * 2, v * 2]);
      const d = aimDistance(probe, i);
      if (d < bd) { bd = d; bestAt = [u * 2, v * 2]; }
    }
    setAim(st, bestAt);
    const hit = target(st, 0);
    assert.ok(aimDistance(st, hit) <= aimDistance(st, i), 'nothing the camera sees is nearer the aim than the cube under it');
  }
  // Lifted, the front again.
  assert.ok(setAim(st, null));
  assert.equal(target(st, 0), front);
  assert.equal(setAim(st, [1.5, 0]), false, 'an aim is whole aim points');
  assert.equal(setAim(st, [1e9, 0]), false, 'and not off in the distance');
});

test('an attempt saved with the aims of a finger (27nov to 1dec) still plays back: the same cubes go', () => {
  const L = buildLevel(8);
  const a = new Attempt(cloneBoard(L.board));
  const aims = [[0, 0], [30, -10], [-25, 20], null];
  for (let k = 0; k < 8; k++) {
    const b = a.board;
    a.view((b.yaw + 300) % YAW_STEPS, b.pitch, k % 2 ? 0 : TURN, aims[k % aims.length]);
    if (freeSlot(b) >= 0) a.send(readyLine(b, k));
    for (let t = 0; t < 90; t++) tickGame(a.board);
  }
  const back = Attempt.restore(L.board, JSON.parse(JSON.stringify(a.save())));
  assert.ok(back, 'the save plays back');
  assert.deepEqual([back.board.h1, back.board.h2, back.board.cleared], [a.board.h1, a.board.h2, a.board.cleared]);
  assert.ok(a.save().views.some(v => v.length === 6), 'the aims are in the save');
  // A save with a broken aim is turned down.
  const bad = JSON.parse(JSON.stringify(a.save()));
  const k = bad.views.findIndex(v => v.length === 6);
  bad.views[k][4] = 1e9;
  assert.equal(Attempt.restore(L.board, bad), null);
});

// A 3 x 3 x 3 red block with one green cube in the middle of its back: in sight only from the back.
const backOnly = () => {
  const cubes = [];
  for (let x = 0; x < 3; x++) for (let y = 0; y < 3; y++) for (let z = 0; z < 3; z++) cubes.push([x, y, z, x === 1 && y === 1 && z === 0 ? 2 : 1]);
  return grid(3, 3, 3, cubes);
};
// A 5 x 3 x 5 pit: a red floor with one green cube in its middle, on a red slab (so green is not
// seen from below), walled in red all round.
const pit = () => {
  const cubes = [];
  for (let x = 0; x < 5; x++) for (let z = 0; z < 5; z++) {
    cubes.push([x, 0, z, 1]);
    cubes.push([x, 1, z, x === 2 && z === 2 ? 2 : 1]);
    if (x === 0 || x === 4 || z === 0 || z === 4) cubes.push([x, 2, z, 1]);
  }
  return grid(5, 3, 5, cubes);
};
const PIT = 2 + 5 * (1 + 3 * 2);

test('crew hit only cubes on a side facing the camera; the turning sculpture brings the rest round', () => {
  const m = backOnly();
  const st = makeBoard(m);
  const green = at(m, 1, 1, 0);
  assert.equal(isExposed(st, green), true, 'the green cube is on the outside, at the back');
  st.slots = [crew(0, 1, 1)];
  assert.equal(target(st, 1), -1, 'the back faces away from the camera at the start: green waits');
  assert.equal(canReach(st, 0), true, 'yet it is not stuck: its cube is on the outside');
  assert.equal(isJammed(st), false);
  assert.ok(setView(st, (START_YAW + YAW_STEPS / 2) % YAW_STEPS, START_PITCH, 0), 'turned half round, the back faces the camera');
  assert.equal(target(st, 1), green);
  // Left to turn on its own, the back comes round within half a turn.
  const t = makeBoard(m);
  t.slots = [crew(0, 1, 1)];
  let at0 = -1;
  for (let k = 0; k < YAW_STEPS / TURN && at0 < 0; k++) if (step(t).shots.length) at0 = t.tick;
  assert.ok(at0 > 0 && at0 < (YAW_STEPS / TURN) * 0.75, `the turn brings it round (tick ${at0})`);
});

test('a cube hidden from the camera by a part of the sculpture is not hit; tilting up shows it', () => {
  const st = makeBoard(pit());
  assert.equal(isExposed(st, PIT), true, 'the green floor is on the outside');
  assert.equal(seen(st, PIT), false, 'but from the camera low down the pit walls hide it');
  assert.equal(target(st, 1), -1, 'so green waits');
  setView(st, START_YAW, PITCH_STEPS - 1, 0);
  assert.equal(seen(st, PIT), true, 'looking down from high up it is in view');
  assert.equal(target(st, 1), PIT);
});

test('a cube seen at a slant into a notch can be hit, though no straight line of the grid reaches it', () => {
  // A red slab with a green cube in a notch: a red lid on top of it, red on its left, right and
  // back, and in front a gap with another red cube beyond it.
  const cubes = [];
  for (let x = 0; x < 3; x++) for (let z = 0; z < 4; z++) if (!(x === 1 && z === 2)) cubes.push([x, 0, z, x === 1 && z === 1 ? 2 : 1]);
  cubes.push([1, 1, 1, 1]);
  const m = grid(3, 2, 4, cubes);
  const st = makeBoard(m);
  const green = at(m, 1, 0, 1);
  assert.equal(isExposed(st, green), true, 'its front face touches the air in the gap');
  setView(st, 0, pitchUnits(0.9), 0); // looking at the front, from well above
  assert.equal(seen(st, green), true, 'the camera sees into the gap');
  st.slots = [crew(0, 1, 1)];
  assert.equal(target(st, 1), green, 'so green fires at it');
  setView(st, YAW_STEPS / 2, pitchUnits(0.9), 0); // from the back
  assert.equal(seen(st, green), false, 'from the back the slab hides it');
});

test('a band across a face, between a ledge over it and a low rim far in front, can be hit', () => {
  // A green cube in a red wall, only its front face open; a red ledge sticks out over the gap in
  // front of it and a low red rim stands four cells out. From a little above level the ledge hides
  // the top of the face and the rim its middle and bottom edge, so the middle and the four corners
  // of the face are all hidden, but a band across it shows: a third of a face on the screen.
  const cubes = [[1, 1, 1, 2], [0, 1, 1, 1], [2, 1, 1, 1], [1, 2, 1, 1], [1, 0, 1, 1], [1, 1, 0, 1]];
  for (let x = 0; x < 3; x++) cubes.push([x, 2, 2, 1], [x, 1, 6, 1]);
  const m = grid(3, 3, 7, cubes);
  const st = makeBoard(m);
  const green = at(m, 1, 1, 1);
  setView(st, 0, pitchUnits(0.12), 0);
  const share = (pixels(st, camPos(st), lookAt(st), 14, 0.66, 390, 590).get(green) || 0) / facePixels(camPos(st), lookAt(st), 14, 590);
  assert.ok(share >= 0.3, `${Math.round(share * 100)}% of a face of the green cube shows on the screen`);
  st.slots = [crew(0, 1, 1)];
  assert.equal(target(st, 1), green, 'so green fires at it');
});

test('the camera can look from below and from almost straight above; from below it sees the underside', () => {
  assert.ok(pitchRad(0) < -1 && pitchRad(PITCH_STEPS - 1) > 1.4, 'from well below level to almost straight down');
  const st = makeBoard(stack(1));
  setView(st, 0, pitchUnits(0.2), 0);
  assert.equal(seen(st, 0), true, 'a floating cube, from the side');
  setView(st, 0, pitchUnits(-1), 0);
  assert.equal(seen(st, 0), true, 'from below, its underside: nothing holds the sculpture up');
  setView(st, 0, pitchUnits(1.45), 0);
  assert.equal(seen(st, 0), true, 'from almost straight above, its top');
});

test('crew who wait with nothing in view make the camera swing to it; held still they never hit a hidden cube', () => {
  // Turning on its own: after SEEK ticks of waiting the camera swings up to see the pit's floor.
  const a = makeBoard(pit());
  a.slots = [crew(0, 1, 1)];
  let shotAt = -1;
  while (shotAt < 0 && a.tick < 2 * STALL) if (step(a).shots.length) shotAt = a.tick;
  assert.ok(shotAt > SEEK && shotAt <= SEEK + 1, `the camera swung higher and green fired at tick ${shotAt}`);
  assert.ok(a.pitch > START_PITCH);
  settle(a);
  for (let k = 0; k < 200; k++) step(a); // the camera glides back a few steps at a time
  assert.equal(a.pitch, a.home, 'once something flies the camera goes back to where it was');
  // Held still by the player, nothing moves the camera, and green waits however long it takes.
  const b = makeBoard(pit());
  setView(b, START_YAW, START_PITCH, 0);
  b.slots = [crew(0, 1, 1)];
  shotAt = -1;
  while (shotAt < 0 && b.tick < 4 * STALL) if (step(b).shots.length) shotAt = b.tick;
  assert.equal(b.pitch, START_PITCH);
  assert.equal(shotAt, -1, 'held still, green never fires at the hidden cube');
  // The player tilts the camera up: the pit's floor comes into view and green fires.
  setView(b, START_YAW, PITCH_STEPS - 1, 0);
  assert.equal(step(b).shots.length, 1, 'tilted up, green fires at once');
});

test('the camera that swings for crew who wait looks from below too, under a part that sticks out', () => {
  // A red post with a red arm sticking out at the top; one green cube hangs under the arm's end,
  // with red on its four sides, so only its underside is open to the air: only from below is it seen.
  const cubes = [[1, 0, 1, 1], [1, 1, 1, 1], [1, 2, 1, 1], [1, 3, 1, 1], [2, 3, 1, 1], [3, 3, 1, 1], [3, 2, 1, 2],
    [2, 2, 1, 1], [4, 2, 1, 1], [3, 2, 0, 1], [3, 2, 2, 1]];
  const m = grid(5, 4, 3, cubes);
  const st = makeBoard(m);
  const green = at(m, 3, 2, 1);
  assert.equal(isExposed(st, green), true, 'its underside touches the air');
  st.slots = [crew(0, 1, 1)];
  let shotAt = -1;
  while (shotAt < 0 && st.tick < 2 * STALL) if (step(st).shots.length) shotAt = st.tick;
  assert.ok(shotAt > SEEK && shotAt <= SEEK + 1, `green fired once the camera swung below (tick ${shotAt})`);
  assert.ok(st.pitch < START_PITCH, 'the camera was looking from low down');
});

test('the camera that swings for crew who wait finds a cube that shows only at a steep slant, down a deep pit', () => {
  // A red block with an L-shaped pit eight deep around one column; a green cube at the pit's bottom,
  // under that column, opens only two sides into the pit. They show only from high above, each
  // turned far from the camera, a part of each adding up to a quarter of a face (shows()).
  const cubes = [];
  for (let x = 0; x < 5; x++) for (let y = 0; y < 9; y++) for (let z = 0; z < 5; z++) {
    if (y > 0 && x > 0 && x < 4 && z > 0 && z < 4 && (x > 1 || z > 1)) continue; // the pit
    cubes.push([x, y, z, x === 1 && y === 1 && z === 1 ? 2 : 1]);
  }
  const m = grid(5, 9, 5, cubes);
  const st = makeBoard(m);
  const green = at(m, 1, 1, 1);
  st.slots = [crew(0, 1, 1)];
  let shot = null;
  while (!shot && st.tick < 2 * STALL) shot = step(st).shots[0];
  assert.ok(shot && shot.cell === green && st.tick > SEEK && st.tick <= SEEK + 1, `green fired once the camera swung up over the pit (tick ${st.tick})`);
  assert.ok(st.pitch > START_PITCH, 'the camera was looking from high up');
});

test('every shot takes a cube that shows on the phone screen at the moment it leaves', () => {
  // Plays the teapot, the birdcage and the atom, sending a line whose front crew member can shoot
  // now, else any line once nothing moves, and draws the screen the rules look from (a phone held
  // upright, at twice its size) at every shot: the cube shot at shows in it, never one hidden behind
  // another part (the cage's bars, the atom's rings).
  let shots = 0;
  const picked = ['teapot', 'birdcage', 'atom'].map(m => LEVELS.findIndex(d => d.model === m));
  for (const n of picked) {
    const st = buildLevel(n).board, rand = rng(41 + n);
    for (let guard = 0; guard < 30000 && shots < 120 * (1 + picked.indexOf(n)) && !isWon(st) && !isJammed(st); guard++) {
      if (freeSlot(st) >= 0) {
        const cols = st.columns.map((_, i) => i).filter(i => st.columns[i].length);
        const ready = cols.filter(i => target(st, st.columns[i][0].color) >= 0);
        if (ready.length) deploy(st, ready[0]);
        else if (cols.length && !busy(st)) deploy(st, cols[Math.floor(rand() * cols.length)]);
      }
      const r = tickGame(st);
      // The shots of one tick leave from the same view, onto the same cubes (a shot's cube goes only
      // when it lands): one picture serves them all.
      const screen = r.shots.length ? pixels(st, camPos(st), lookAt(st), 14, 0.66, 780, 1180) : null;
      for (const s of r.shots) {
        shots++;
        const shown = screen.get(s.cell) || 0;
        assert.ok(shown > 0, `${LEVELS[n].name}: a shot at tick ${st.tick} took cube ${s.cell}, which does not show on the screen`);
      }
    }
  }
  assert.ok(shots >= 200, `only ${shots} shots were checked`);
});

test('the view the player turns to is kept with the attempt: undo, save and restore give the same board', () => {
  const L = buildLevel(4);
  const a = new Attempt(cloneBoard(L.board));
  a.send(readyLine(a.board), LAND);
  for (let t = 0; t < 20; t++) tickGame(a.board);
  assert.equal(a.view(a.board.yaw, a.board.pitch, a.board.spin), false, 'no change, nothing kept');
  assert.ok(a.view(1000, 50, 0));
  for (let t = 0; t < 30; t++) tickGame(a.board);
  assert.equal(a.board.yaw, 1000, 'held still');
  assert.ok(a.view(1700, 12, 0));
  assert.ok(a.view(1720, 12, 0));
  assert.equal(a.views.length, 2, 'a second change in the same tick replaces the first');
  for (let t = 0; t < 10; t++) tickGame(a.board);
  assert.ok(a.view(1720, 12, TURN), 'let go');
  a.send(readyLine(a.board, 1), LAND);
  for (let t = 0; t < 60; t++) tickGame(a.board);
  assert.ok(a.view(300, 40, 0));
  for (let t = 0; t < 15; t++) tickGame(a.board);
  const save = JSON.parse(JSON.stringify(a.save()));
  assert.equal(save.views.length, 4);
  assert.deepEqual(save.marks, [0, 3]);
  const b = Attempt.restore(L.board, save, LAND);
  assert.ok(b, 'the attempt comes back');
  assert.deepEqual(checkOf(b.board), checkOf(a.board));
  assert.deepEqual([b.board.yaw, b.board.pitch, b.board.spin], [a.board.yaw, a.board.pitch, a.board.spin]);
  assert.deepEqual(b.views, a.views);
  // A save from before views were kept, or with broken ones, is turned down or plays without them.
  assert.equal(Attempt.restore(L.board, { ...save, views: [[5, 99999, 0, 0]] }, LAND), null);
  assert.equal(Attempt.restore(L.board, { ...save, marks: [3, 0] }, LAND), null);
  // Undo takes back the views since the last send with it.
  a.undo();
  assert.equal(a.views.length, 3);
  assert.deepEqual(a.board.yaw, b.before[1].yaw);
});

test('fire() is one shot that lands at once, through the same launch and land', () => {
  const st = makeBoard(covered(2, 1));
  st.slots = [crew(0, 0, 1)];
  const near = target(st, 0);
  assert.notEqual(near, CORE);
  assert.equal(fire(st, 0), near);
  assert.equal(st.flying.length, 0);
  assert.equal(st.exposed[1].size, 1, 'a red cube beside it is gone, so green opens at once');
  assert.equal(launch(st, 0), null, 'a spent crew member has left');
});

test('full pads with nothing to hit is a jam', () => {
  const st = makeBoard(covered(2, 1)); // green sealed in by red
  st.columns = [Array.from({ length: 6 }, (_, k) => crew(k, 1, 1)), [crew(9, 0, 5)]];
  for (let k = 0; k < 4; k++) deploy(st, 0);
  settle(st);
  assert.equal(isJammed(st), false, 'one pad is still free');
  deploy(st, 0);
  settle(st);
  assert.equal(isJammed(st), true);
});

test('crew of a vanished colour leave', () => {
  const st = makeBoard(stack(2, 1));
  st.columns = [[crew(0, 1, 1)]];
  st.slots[0] = crew(1, 1, 3);
  removeCube(st, 1);
  removeCube(st, 0); // the only cube of the second colour
  assert.equal(st.remaining[1], 0);
  assert.equal(purgeCleared(st).length, 2);
  assert.equal(st.slots[0], null);
  assert.equal(canFire(st, 0), false);
});

test('a level is dealt once and handed out fresh', () => {
  const n = LEVELS.findIndex(d => !d.lines); // a level dealt from its settings
  assert.ok(n >= 0, 'some level is dealt from its settings');
  const a = buildLevel(n), b = buildLevel(n);
  assert.notEqual(a.board, b.board);
  assert.deepEqual(a.board.columns, b.board.columns);
  deploy(a.board, 0); settle(a.board);
  assert.deepEqual(buildLevel(n).board.columns, b.board.columns, 'playing a copy leaves the kept level alone');
  assert.equal(buildLevel(n).board.cleared, 0);
  assert.deepEqual(dealLevel(LEVELS[n]).board.columns, b.board.columns, 'the stored deal is built directly from its settings');
});

test('the planning player treats a "?" as unknown until it reaches the front', () => {
  // Two cubes sealed in, each in the middle of a plus of cubes with one more cube on top and one
  // under it (the colour of the one on top), and one pad. The only winning order depends on what the two "?" are, so a player who
  // sees just the screen would have to guess: the planning player must refuse this deal, and wins
  // it once it may look.
  const plus = (x, [mid, top, left, right, front, back]) =>
    [[x + 1, 1, 1, mid], [x + 1, 2, 1, top], [x + 1, 0, 1, top], [x, 1, 1, left], [x + 2, 1, 1, right], [x + 1, 1, 0, front], [x + 1, 1, 2, back]];
  const m = grid(7, 3, 3, [...plus(0, [4, 3, 1, 3, 4, 1]), ...plus(4, [4, 2, 3, 2, 2, 1])]);
  const deal = hidden => {
    const st = makeBoard(m);
    st.slots = [null];
    const line = (col, ...cs) => cs.map(([color, count, h], k) => ({ ...crew(10 * col + k, color, count), hidden: hidden && !!h }));
    st.columns = [line(0, [2, 1], [1, 4, 1]), line(1, [3, 3], [0, 2], [0, 1, 1], [2, 3])];
    return st;
  };
  const seen = plan(deal(false));
  assert.equal(seen.win, true);
  assert.deepEqual(seen.line, [0, 0, 1, 1, 1, 1]);
  assert.equal(plan(deal(true)).win, false);
});

// The front of line ci sent now with the game's landing pause, and nothing sent after it, played
// through the game's own send (Attempt) and tick until nothing moves: what really happens to that
// crew member, and which crew already on a pad end up parked that would have finished without it.
function sendAndWatch(st, ci) {
  const without = cloneBoard(st);
  const onPads = without.slots.filter(Boolean);
  settle(without);
  const finished = new Set(onPads.filter(x => !without.slots.includes(x)).map(x => x.id));
  const a = new Attempt(cloneBoard(st));
  const d = a.send(ci, LAND);
  if (!d) return null;
  const id = d.shooter.id;
  const others = a.board.slots.filter(x => x && x.id !== id);
  // Watched until nothing moves, or nothing has fired or landed for twice STALL ticks (a crew
  // member whose cubes are on the outside but in sight from no view waits for good, as the rules
  // and the forecast count it).
  let mine = null, quiet = 0;
  for (;;) {
    const s = a.board.slots.find(x => x && x.id === id);
    if (!mine && !s) mine = { finishes: true, left: 0 };
    if (!busy(a.board) || quiet > 2 * STALL) { mine = mine || { finishes: false, left: s.count }; break; }
    const r = tickGame(a.board);
    quiet = r.shots.length || r.landed.length ? 0 : quiet + 1;
  }
  mine.strands = others.filter(x => finished.has(x.id) && a.board.slots.includes(x)).map(x => ({ id: x.id, color: x.color, left: x.count }));
  return mine;
}

// The robot, no longer a level since levels 1 to 8 were made again on November 25th: a big board with
// five pads, dealt here for the tests that send many crew at once.
const robotLevel = () => dealLevel({ name: 'Robot', model: 'robot', cols: 5, pads: 5, crew: [50, 70], hidden: 0, mix: 0, flip: 0.6, deal: 1 });

test('undo takes back the last send: cubes, lines, pads, shots in the air and the clock', () => {
  const L = robotLevel();
  const a = new Attempt(L.board);
  assert.equal(a.canUndo, false, 'nothing to undo at the start');
  const before = [];
  for (let k = 0; k < 5; k++) {
    for (let t = 0; t < 12; t++) tickGame(a.board); // sends overlap: shots are in the air
    before.push(cloneBoard(a.board));
    assert.ok(a.send(readyLine(a.board, k), LAND));
  }
  for (let t = 0; t < 40; t++) tickGame(a.board);
  assert.ok(a.board.flying.length || a.board.cleared, 'the board moved on after the last send');
  for (let k = before.length - 1; k >= 0; k--) {
    assert.equal(a.undo(), true);
    const b = before[k];
    assert.deepEqual([a.board.tick, a.board.cleared, a.board.h1, a.board.h2], [b.tick, b.cleared, b.h1, b.h2]);
    assert.deepEqual(a.board.cells, b.cells);
    assert.deepEqual(a.board.columns, b.columns, 'the crew back at the front of its line');
    assert.deepEqual(a.board.slots, b.slots, 'the pads as they were');
    assert.deepEqual(a.board.flying, b.flying, 'the shots that were in the air');
    assert.deepEqual(a.board.exposed.map(s => [...s].sort()), b.exposed.map(s => [...s].sort()));
    assert.deepEqual(a.board.out, b.out, 'the outside air as it was');
  }
  assert.equal(a.canUndo, false);
  assert.equal(a.undo(), false);
  assert.deepEqual(a.board.columns, robotLevel().board.columns, 'back to the start of the level');
});

// The cubes that can be hit, worked out from scratch from the cubes left: every cube with a face on
// the outside air, less those a shot in the air has taken. The board keeps this up to date cube by
// cube as they go (js/logic.js letAirIn); it must always come out the same.
function hittable(b) {
  const fresh = makeBoard({ sx: b.sx, sy: b.sy, sz: b.sz, cells: b.cells, palette: b.palette });
  const taken = new Set(b.flying.map(f => f.cell));
  return fresh.exposed.map(set => [...set].filter(i => !taken.has(i)).sort((x, y) => x - y));
}
const hitList = b => b.exposed.map(set => [...set].sort((x, y) => x - y));

test('Robot: the legs and feet under its body can be hit from the start, and all of them in the end', () => {
  const L = robotLevel();
  const m = L.model, st = L.board;
  const grey = m.names.indexOf('grey'), charcoal = m.names.indexOf('charcoal');
  const y = i => Math.floor(i / m.sx) % m.sy;
  const of = (c, y0, y1) => [...m.cells.keys()].filter(i => m.cells[i] === c + 1 && y(i) >= y0 && y(i) <= y1);
  const legs = of(grey, 2, 5), feet = of(charcoal, 0, 1);
  const legsOpen = legs.filter(i => st.exposed[grey].has(i)), feetOpen = feet.filter(i => st.exposed[charcoal].has(i));
  console.log(`  Robot at the start: ${legsOpen.length} of ${legs.length} leg cubes and ${feetOpen.length} of ${feet.length} foot cubes can be hit`);
  // The middle of each leg and foot is circuits now (js/models.js). Every leg and foot cube on the
  // outside is in sight from a side; the inner sides of the two legs face each other, and come
  // into sight as the cubes in front of them go.
  assert.equal(legs.length, 96);
  assert.ok(legsOpen.length >= 60, 'most grey leg cubes');
  assert.equal(feet.length, 92);
  assert.ok(feetOpen.length >= 48, 'most charcoal foot cubes');
  const underBody = legsOpen.filter(i => y(i) === 5 && m.cells[i + m.sx] && m.cells[i + m.sx] !== grey + 1);
  assert.ok(underBody.length >= 10, `${underBody.length} leg cubes with the body right on top of them can be hit`);
  // A grey crew member sent first, with as many shots as there are grey cubes, pops all of them, the
  // legs too, and leaves everything else standing: nothing above the legs had to go.
  const b = cloneBoard(st);
  b.columns = [[{ id: 99, color: grey, count: b.remaining[grey], hidden: false, home: 0 }]];
  const f = forecast(b, 0, LAND);
  assert.deepEqual(f, { finishes: true, left: 0, strands: [] }, 'the forecast says it finishes');
  assert.deepEqual(f, sendAndWatch(b, 0), 'and it does');
  const a = new Attempt(b);
  a.send(0, LAND);
  let firstLeg = -1;
  while (busy(a.board)) {
    const r = tickGame(a.board);
    if (firstLeg < 0 && r.landed.some(i => legs.includes(i))) { firstLeg = a.board.cleared; console.log(`  first leg cube hit at tick ${a.board.tick}`); }
  }
  assert.ok(firstLeg > 0, 'a leg cube was hit');
  assert.equal(a.board.remaining[grey], 0, 'every grey cube, legs included');
  assert.equal(a.board.cleared, st.remaining[grey], 'and not one cube of another colour went');
});

// Chris, November 26th: on the bath duck, yellow cubes in plain view that his yellow crew never hit.
// The other half of "the crew hit only what you can see": what shows on the screen can be hit. The
// player holds the duck still at a view picked at random, again and again, while crew are sent at
// random; whenever a crew member on a pad has nothing it may hit, a picture of a phone's screen from
// that view (tools/sight.mjs) must show no more than a sliver of any cube of its colour. While a crew
// member waits nobody else is sent and the view holds still, so the same board and view come round
// tick after tick until the next view: each is looked at once, and those are what is counted.
test('a crew member never waits while a good part of a cube of its colour shows on the screen', () => {
  const FOV = 14, ASP = 0.66, W = 390, H = 590;
  const looked = new Set();
  for (let play = 0; play < 40; play++) {
    const st = dealLevel({ name: 'Bath Duck', model: 'duck', cols: 4, pads: 3, crew: [50, 80], hidden: 0, mix: 0.1, flip: 0.5, deal: 12 }).board;
    const rand = rng(500 + play);
    for (let t = 0; t < 6000 && !isWon(st) && !isJammed(st); t++) {
      if (t % 300 === 0) { st.spin = 0; st.yaw = Math.floor(rand() * YAW_STEPS); st.pitch = Math.floor(rand() * PITCH_STEPS); st.home = st.pitch; }
      if (freeSlot(st) >= 0 && !busy(st)) {
        const cols = st.columns.map((c, i) => i).filter(i => st.columns[i].length);
        deploy(st, cols[Math.floor(rand() * cols.length)]);
      }
      const waiting = st.slots.filter(s => s && s.count > 0 && !(s.land > 0) && st.exposed[s.color].size && target(st, s.color) < 0);
      const situation = `${play} ${st.rev} ${st.yaw} ${st.pitch} ${waiting.map(s => s.color).sort()}`;
      if (waiting.length && !looked.has(situation)) {
        looked.add(situation);
        const cam = camPos(st), at = lookAt(st);
        const px = pixels(st, cam, at, FOV, ASP, W, H), full = facePixels(cam, at, FOV, H);
        for (const s of waiting) for (const i of st.exposed[s.color]) {
          const share = (px.get(i) || 0) / full;
          assert.ok(share < 0.3, `a crew member waits at tick ${st.tick} while ${Math.round(share * 100)}% of a face of cube ${i} of its colour shows`);
        }
      }
      tickGame(st);
    }
  }
  assert.ok(looked.size > 2000, `the crew waited at ${looked.size} different boards and views: enough to tell`);
});

test('undo, a saved attempt and every send give back exactly the cubes that can be hit', () => {
  for (const n of [-1, LEVELS.findIndex(d => d.model === 'treehouse')]) { // -1: the robot
    const L = n < 0 ? robotLevel() : buildLevel(n);
    const a = new Attempt(cloneBoard(L.board));
    assert.deepEqual(hitList(a.board), hittable(a.board), `level ${n + 1} at the start`);
    const rand = rng(n + 40);
    const before = [];
    for (let k = 0; k < 8; k++) {
      for (let t = Math.floor(rand() * 40); t > 0; t--) tickGame(a.board);
      assert.deepEqual(hitList(a.board), hittable(a.board), `level ${n + 1}, tick ${a.board.tick}`);
      const was = hitList(a.board);
      if (a.send(readyLine(a.board, Math.floor(rand() * 5)), LAND)) before.push(was);
    }
    for (let t = 0; t < 300; t++) tickGame(a.board);
    assert.ok(a.board.cleared > 100, `level ${n + 1}: ${a.board.cleared} cubes gone`);
    assert.deepEqual(hitList(a.board), hittable(a.board));
    const now = hitList(a.board);
    const back = Attempt.restore(L.board, JSON.parse(JSON.stringify(a.save())), LAND);
    assert.deepEqual(hitList(back.board), now, 'a saved attempt comes back with the same cubes open');
    assert.deepEqual(back.board.out, a.board.out);
    while (a.canUndo) {
      a.undo();
      assert.deepEqual(hitList(a.board), before.pop(), `level ${n + 1}: undo gives back the cubes open before the send`);
      assert.deepEqual(hitList(a.board), hittable(a.board));
    }
  }
});

test('an attempt comes back from its sends alone, undo stack and all', () => {
  const L = buildLevel(18);
  const a = new Attempt(cloneBoard(L.board));
  const rand = rng(4);
  let after = null; // the board just after the last send
  for (let k = 0; k < 6; k++) {
    const gap = Math.floor(rand() * 30);
    for (let t = 0; t < gap; t++) tickGame(a.board);
    const lines = a.board.columns.map((c, i) => i).filter(i => a.board.columns[i].length);
    if (a.send(lines[Math.floor(rand() * lines.length)], LAND)) after = cloneBoard(a.board);
  }
  assert.ok(a.sends.length >= 3);
  const back = Attempt.replay(L.board, JSON.parse(JSON.stringify(a.sends)), LAND);
  assert.ok(back);
  assert.deepEqual(back.sends, a.sends);
  assert.deepEqual([back.board.tick, back.board.h1, back.board.h2], [after.tick, after.h1, after.h2]);
  assert.deepEqual(back.board.columns, after.columns);
  assert.deepEqual(back.board.slots, after.slots);
  assert.deepEqual(back.board.flying, after.flying);
  assert.equal(back.before.length, a.before.length);
  back.undo(); a.undo();
  assert.deepEqual([back.board.tick, back.board.h1, back.board.columns], [a.board.tick, a.board.h1, a.board.columns]);
  assert.equal(Attempt.replay(L.board, [[0, 5], [1, 2]], LAND), null, 'sends out of order do not fit');
  assert.equal(Attempt.replay(L.board, [['x', 1]], LAND), null, 'nor does a broken save');
  // A quiet board skips the clock ahead in one go and comes out the same as ticking.
  const q = cloneBoard(L.board), r = cloneBoard(L.board);
  advance(q, 500);
  for (let t = 0; t < 500; t++) tickGame(r);
  assert.deepEqual([q.tick, q.h1, q.cleared], [r.tick, r.h1, r.cleared]);
});

test('undos are counted, never lowered by undoing, and a save brings back the board as it was left', () => {
  const L = buildLevel(7);
  const a = new Attempt(cloneBoard(L.board));
  const t = n => { for (let k = 0; k < n; k++) tickGame(a.board); };
  const send = () => a.send(readyLine(a.board), LAND);
  send(); t(12);
  send(); t(7);
  assert.equal(a.undos, 0);
  a.undo();
  assert.equal(a.undos, 1, 'one undo');
  const afterUndo = cloneBoard(a.board);
  const back0 = Attempt.restore(L.board, JSON.parse(JSON.stringify(a.save())), LAND);
  assert.ok(back0, 'a save made just after an undo restores');
  assert.deepEqual(checkOf(back0.board), checkOf(afterUndo), 'to the board the undo gave back, not to just after the last send');
  assert.deepEqual(back0.board.slots, afterUndo.slots);
  assert.deepEqual(back0.board.flying, afterUndo.flying);
  send(); t(5); send(); t(40);
  assert.ok(a.board.cleared > 0 && a.board.tick > a.sends[a.sends.length - 1][1] + 30, 'the board moved well past the last send');
  const left = cloneBoard(a.board);
  const back = Attempt.restore(L.board, JSON.parse(JSON.stringify(a.save())), LAND);
  assert.ok(back);
  assert.equal(back.undos, 1, 'the undo count comes back');
  assert.deepEqual(back.sends, a.sends);
  assert.deepEqual(checkOf(back.board), checkOf(left), 'the board as it was when it was left');
  assert.deepEqual(back.board.cells, left.cells);
  assert.deepEqual(back.board.columns, left.columns);
  assert.deepEqual(back.board.slots, left.slots);
  assert.deepEqual(back.board.flying, left.flying, 'shots in the air too');
  back.undo(); a.undo();
  assert.equal(back.undos, 2, 'undoing after a restore counts on from the saved count');
  assert.deepEqual(checkOf(back.board), checkOf(a.board), 'and takes back the same send');
  // Every undo, back to the start: the count stays and is saved even with no sends left.
  while (back.canUndo) back.undo();
  assert.equal(back.sends.length, 0);
  assert.equal(Attempt.restore(L.board, back.save(), LAND).undos, back.undos);
});

test('a broken or changed save is turned down quickly, never played and never hung on', () => {
  const L = buildLevel(0);
  const a = new Attempt(cloneBoard(L.board));
  a.send(0, LAND);
  for (let k = 0; k < 30; k++) tickGame(a.board);
  a.send(1, LAND);
  for (let k = 0; k < 30; k++) tickGame(a.board);
  const good = JSON.parse(JSON.stringify(a.save()));
  assert.ok(Attempt.restore(L.board, good, LAND));
  const big = 2 ** 53;
  const bad = {
    'nothing': null, 'a number': 7, 'no sends': { ...good, sends: undefined }, 'sends not a list': { ...good, sends: 'x' },
    'checks short': { ...good, checks: good.checks.slice(1) }, 'a changed check': { ...good, checks: [good.checks[0], [1, 2, 3, 4]] },
    'a changed last board': { ...good, end: [good.end[0], good.end[1] + 1, good.end[2], good.end[3]] },
    'ticks near 2^53': { ...good, sends: [[0, big], [1, big + 2]], at: big + 2 },
    'a tick past the bound': { ...good, sends: [[0, 1e7 + 1]] }, 'at past the bound': { ...good, at: 1e9 },
    'at before the last send': { ...good, at: 1 }, 'a fraction': { ...good, sends: [[0, 0.5], good.sends[1]] },
    'a line that is not there': { ...good, sends: [[9, 0], good.sends[1]] }, 'a negative line': { ...good, sends: [[-1, 0], good.sends[1]] },
    'undos below 0': { ...good, undos: -1 }, 'undos a fraction': { ...good, undos: 0.5 }, 'undos a string': { ...good, undos: '0' },
    'a send of three numbers': { ...good, sends: [[0, 0, 1], good.sends[1]] },
  };
  const t0 = Date.now();
  for (const [what, save] of Object.entries(bad)) assert.equal(Attempt.restore(L.board, save, LAND), null, what);
  assert.ok(Date.now() - t0 < 2000, 'turned down at once');
  assert.equal(Attempt.replay(L.board, null), null, 'replay of no list is null, not a throw');
  assert.equal(Attempt.replay(L.board, { length: 2 }), null);
});

test('a level\'s fingerprint is its own and stays the same', () => {
  const prints = LEVELS.map((_, n) => levelPrint(n));
  assert.equal(new Set(prints).size, LEVELS.length, 'every level has its own');
  assert.equal(levelPrint(4), prints[4], 'and the same one each time');
  // Only what decides play counts, so a renamed level is not restarted on reopening.
  const n = LEVELS.findIndex(d => d.lines && !d.hidden), def = LEVELS[n];
  const printAs = changed => { LEVELS[n] = { ...def, ...changed }; try { return levelPrint(n); } finally { LEVELS[n] = def; } };
  assert.equal(printAs({ name: `${def.name}, renamed`, greedy: [0, 100], follow: [0, 100], undos: 6, traps: [] }), prints[n], 'a new name, test band or trap keeps it');
  assert.notEqual(printAs({ pads: def.pads + 1 }), prints[n], 'a pad more changes it');
  const [first, ...others] = def.lines;
  assert.notEqual(printAs({ lines: [first.split(',').reverse().join(','), ...others] }), prints[n], 'and so does a line of crew in another order');
});

test('a level\'s shape is its puzzle alone: a new sculpture, crew or pads change it, a new name does not', () => {
  const shapes = LEVELS.map((_, n) => levelShape(n));
  assert.equal(new Set(shapes).size, LEVELS.length, 'every level has its own');
  const n = LEVELS.findIndex(d => d.lines && !d.hidden), def = LEVELS[n];
  const shapeAs = changed => { LEVELS[n] = { ...def, ...changed }; try { return levelShape(n); } finally { LEVELS[n] = def; } };
  assert.equal(shapeAs({ name: `${def.name}, renamed`, greedy: [0, 100], follow: [0, 100], undos: 6, traps: [] }), shapes[n], 'a new name, test band or trap keeps it');
  assert.notEqual(shapeAs({ pads: def.pads + 1 }), shapes[n], 'a pad more changes it');
  const [first, second, ...others] = def.lines, parts = first.split(',');
  assert.notEqual(shapeAs({ lines: [parts.slice(0, -1).join(','), `${second},${parts.at(-1)}`, ...others] }), shapes[n], 'and so does a crew member moved to another line');
  // The same sculpture under another name keeps it; two cubes of different colours swapped do not.
  const same = `${def.model} again`, swapped = `${def.model} swapped`;
  MODELS[same] = MODELS[def.model];
  MODELS[swapped] = () => {
    const m = MODELS[def.model](), cells = m.cells.slice();
    const i = cells.findIndex(Boolean), j = cells.findIndex(c => c && c !== cells[i]);
    [cells[i], cells[j]] = [cells[j], cells[i]];
    return { ...m, cells };
  };
  try {
    assert.equal(shapeAs({ model: same }), shapes[n], 'the sculpture cell for cell, not its name');
    assert.notEqual(shapeAs({ model: swapped }), shapes[n], 'a changed cube changes it');
  } finally { delete MODELS[same]; delete MODELS[swapped]; }
});

// The levels as another copy of js/ deals them, with `edit` made to one of its files.
async function levelsWith(file, edit) {
  const dir = mkdtempSync(join(tmpdir(), 'crumble-crew-'));
  try {
    cpSync(fileURLToPath(new URL('../js', import.meta.url)), dir, { recursive: true });
    const text = readFileSync(join(dir, file), 'utf8'), changed = edit(text);
    assert.notEqual(changed, text, `the edit to ${file} took`);
    writeFileSync(join(dir, file), changed);
    return await import(pathToFileURL(join(dir, 'levels.js')).href);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('a new shade of a colour keeps both fingerprints; new rules change the print, not the shape', async () => {
  const each = f => LEVELS.map((_, n) => f(n));
  const shapes = each(levelShape), prints = each(levelPrint);
  const shaded = await levelsWith('models.js', text => text.replace(/export const COLORS = \{[^}]*\}/, block =>
    block.replace(/#([0-9a-f]{6})/g, (_, hex) => `#${(parseInt(hex, 16) ^ 0x010101).toString(16).padStart(6, '0')}`)));
  LEVELS.forEach((_, n) => assert.notDeepEqual(shaded.buildLevel(n).model.palette, buildLevel(n).model.palette, `level ${n + 1} is drawn in other shades`));
  assert.deepEqual(each(shaded.levelShape), shapes, 'every level keeps its shape');
  assert.deepEqual(each(shaded.levelPrint), prints, 'and its print, so a half-played level comes back');
  const ruled = await levelsWith('logic.js', text => text.replace(/export const RULES = (\d+);/, (_, v) => `export const RULES = ${Number(v) + 1};`));
  assert.deepEqual(each(ruled.levelShape), shapes, 'new rules keep every shape, so stars and marks stay');
  each(ruled.levelPrint).forEach((p, n) => assert.notEqual(p, prints[n], `but change level ${n + 1}'s print, so its saved attempt starts again`));
});

test('the shot the screen draws is the rules\' own record of it', () => {
  const st = makeBoard(stack(2, 1));
  st.slots = [crew(0, 0, 1)];
  const [shot] = step(st).shots;
  assert.equal(shot.flight, st.flying[0], 'the same object as in st.flying');
  assert.deepEqual({ ...shot.flight }, { cell: 1, at: st.tick + FLIGHT, from: st.tick, slot: 0, color: 0, id: 0 });
});

test('a "?" stays a "?" only while there is more than one crew it could be', () => {
  const st = makeBoard(stack(2, 1, 1));
  st.slots = [null, null];
  const h = (id, color, count) => ({ ...crew(id, color, count), hidden: true });
  st.columns = [[crew(0, 0, 1), h(1, 0, 1), crew(2, 1, 1)], [crew(3, 1, 1), h(4, 1, 1)]];
  assert.deepEqual(revealLone(st), [], 'two different crew hidden: both stay "?"');
  const d = deploy(st, 0);
  assert.equal(d.revealed.id, 1, 'the "?" now at the front shows itself');
  assert.deepEqual(d.lone.map(s => s.id), [4], 'and the one left hidden is no guess any more');
  assert.equal(st.columns[1][1].hidden, false);
  // Two hidden crew that are the same are shown at once; a dealt level with one "?" has none.
  const same = makeBoard(stack(1, 1));
  same.columns = [[crew(0, 0, 1), h(1, 0, 1)], [crew(2, 0, 1), h(3, 0, 1)]];
  assert.equal(revealLone(same).length, 2);
  const dealt = LEVELS.filter(d => !d.lines);
  assert.ok(dealt.length > 0, 'some level is dealt from its settings');
  for (const def of dealt) {
    const L = dealLevel({ ...def, hidden: 1 });
    assert.equal(L.hidden, 1);
    assert.equal(L.board.columns.flat().filter(s => s.hidden).length, 0, `${def.name} dealt with one hidden crew member shows it`);
  }
});

test('the forecast says which crew on the pads a send strands, before it is sent', () => {
  // Two red cubes open at two corners and a third sealed in by six green. Red 2 sent with nobody
  // after it finishes; red 1 sent just after it also finishes, but the two then share the open cubes
  // and red 2 is left with one: the forecast for red 1 says so before the send ("finishes; strands
  // red 1"), and red 2's pad shows it once red 1 has gone.
  const st = makeBoard(grid(3, 3, 3, [[1, 1, 1, 1], [1, 2, 1, 2], [0, 1, 1, 2], [2, 1, 1, 2], [1, 1, 0, 2], [1, 1, 2, 2], [1, 0, 1, 2], [0, 1, 0, 1], [2, 1, 2, 1]]));
  st.slots = [null, null, null];
  st.columns = [[crew(0, 0, 2)], [crew(1, 0, 1)], [crew(2, 1, 6)]];
  assert.deepEqual(forecast(st, 0, LAND), { finishes: true, left: 0, strands: [] });
  deploy(st, 0, LAND);
  assert.deepEqual([...fates(st)], [[0, 0]], 'red 2 finishes if no more crew are sent');
  const f = forecast(st, 1, LAND);
  assert.deepEqual(f, { finishes: true, left: 0, strands: [{ id: 0, color: 0, left: 1 }] }, 'red 1 finishes, but strands red 2 with 1');
  assert.deepEqual(f, sendAndWatch(st, 1), 'and that is what happens');
  assert.deepEqual(forecast(st, 1, LAND, fates(st)), f, 'the same with the pads\' fates handed in');
  assert.notEqual(forecastKey(f), 'done', 'a send that strands someone is not shown as a clean tick');
  assert.deepEqual(forecast(st, 2, LAND), { finishes: true, left: 0, strands: [] }, 'green finishes and strands nobody: it opens the third red');
  deploy(st, 1, LAND);
  assert.deepEqual([...fates(st)], [[0, 1], [1, 0]], 'now red 2 parks with 1');
  settle(st);
  assert.equal(st.slots[0].count, 1, 'and so it does');
});

test('the forecast follows the clock while a shot is only flying', () => {
  // Two red cubes sealed in: the first under a green lid, the second under blue, with blue all round
  // both. Green 1 on pad 3 fires at once; its shot opens the first red when it lands, at tick 10. Red 1
  // sleeps on pad 2 waiting for it. Another red 1 sent to pad 1 by tick 5 has landed by then and fires
  // first (pad 1 goes first): it finishes, and the sleeper, which would have taken that cube, is
  // stranded (the other red waits on blue, whose crew waits in a line). Sent from tick 6, it lands too
  // late and parks. Between, no shot leaves or lands and nobody lands: only the clock tells the two
  // forecasts apart.
  const blue = [[0, 1, 1], [2, 1, 1], [1, 1, 0], [1, 1, 2], [0, 1, 3], [2, 1, 3], [1, 1, 4], [1, 2, 3], [1, 0, 1], [1, 0, 3]].map(([x, y, z]) => [x, y, z, 3]);
  const st = makeBoard(grid(3, 3, 5, [[1, 1, 1, 1], [1, 2, 1, 2], [1, 1, 3, 1], ...blue]));
  st.slots = [null, crew(10, 0, 1), crew(11, 1, 1)];
  st.columns = [[crew(0, 0, 1)], [crew(1, 2, 10)]];
  const seen = [];
  for (let t = 0; t <= 9; t++) {
    const f = forecast(st, 0, LAND);
    assert.deepEqual(f, sendAndWatch(st, 0), `tick ${st.tick}`);
    seen.push(f.finishes ? `finishes, strands ${f.strands.map(s => s.id)}` : `parks ${f.left}`);
    const r = tickGame(st);
    if (t >= 1 && t <= 8) assert.equal(r.shots.length + r.landed.length, 0, `tick ${st.tick}: nothing leaves or lands`);
  }
  assert.deepEqual(seen, [...Array(6).fill('finishes, strands 10'), ...Array(4).fill('parks 1')]);
});

test('the hasty greedy player loses what the waiting one wins, but only when it rushes', () => {
  // One red cube open at a corner, and two red cubes side by side sealed in by ten green. Red 2,
  // red 1 and green 10, two pads. The crew sent first lands and fires at the one open red on tick 5.
  // A tap on the other red before that (a tick later, or four and a half, between ticks four and
  // five) sends it while that red still looks open: if red 2 went first, it then sleeps with 1 left
  // and red 1 with 1, and green cannot go up when both pads hold a sleeper (if red 1 went first it
  // finishes and frees its pad; if green went first or second, it opens the reds). Six ticks apart,
  // the first shot has already taken the open red, so only green looks ready. The gaps are written
  // in milliseconds at 30 ticks a second (33, 150 and 200 ms); `same` gives the gap that falls on the
  // same ticks at the game's rate (2dec: 45 a second, so 22, 100 and 133 ms).
  const same = ms => (ms * 30) / TICK_RATE;
  const green = [[1, 2, 1], [2, 2, 1], [0, 1, 1], [3, 1, 1], [1, 1, 0], [2, 1, 0], [1, 1, 2], [2, 1, 2], [1, 0, 1], [2, 0, 1]].map(([x, y, z]) => [x, y, z, 2]);
  const st = makeBoard(grid(4, 3, 3, [[0, 1, 0, 1], [1, 1, 1, 1], [2, 1, 1, 1], ...green]));
  st.slots = [null, null];
  st.columns = [[crew(0, 0, 2)], [crew(1, 0, 1)], [crew(2, 1, 10)]];
  // Red 2, then red 1 four and a half ticks later: sent on ticks 0 and 4, before red 2's first shot; out of room at tick 14.
  const line = [0, 1, 2], at = [];
  const lost = onClock(st, same(150), b => (at.length < line.length ? line[at.push(b.tick) - 1] : -1));
  assert.deepEqual(at, [0, 4], 'the second tap lands between ticks four and five');
  assert.deepEqual([lost.win, lost.ticks], [false, 14]);
  assert.equal(playLine(st, [0, 1, 2], same(150)), false);
  const rate = (gap, plays = 300) => { const r = rng(5); let w = 0; for (let k = 0; k < plays; k++) w += hastyGreedy(st, r, gap); return (100 * w) / plays; };
  for (const gap of [same(33), same(150)]) {
    const r = rate(gap);
    assert.ok(r > 70 && r < 95, `${gap.toFixed(0)} ms apart it loses about one play in six (red 2, then red 1), not ${100 - r}%`);
  }
  assert.equal(rate(same(200)), 100, `${same(200).toFixed(0)} ms apart it always wins`);
  const g = rng(6);
  for (let k = 0; k < 50; k++) assert.equal(greedy(st, g), true, 'waiting always wins');
});

test('the speed-up: 4x only while nothing can be sent, 1x while a crew member lands or a finger is down', () => {
  assert.equal(FAST, 4, 'every pad full or every line empty: four times as fast (1dec)');
  const st = makeBoard(stack(1, 1, 1));
  st.slots = [null, null];
  st.columns = [[crew(0, 0, 1), crew(1, 0, 1)], [crew(2, 0, 1)]];
  assert.equal(pace(st), 1, 'a pad free: normal speed however long the player thinks');
  assert.equal(pace(st, true), 1);
  deploy(st, 0, LAND);
  assert.equal(pace(st), 1, 'never faster while a crew member is landing');
  for (let t = 0; t < LAND; t++) tickGame(st);
  assert.equal(pace(st), 1, 'landed, and a pad still free');
  st.slots = [crew(5, 0, 1), crew(6, 0, 1)];
  assert.equal(pace(st), FAST, 'every pad taken: nothing to send');
  assert.equal(pace(st, true), 1, 'but 1x while a finger is down');
  st.slots = [null, null];
  st.columns = [[], []];
  assert.equal(pace(st), FAST, 'every line empty: nothing to send');
  assert.equal(pace(st, true), 1, 'but 1x while a finger is down');
  assert.match(readFileSync(new URL('../js/main.js', import.meta.url), 'utf8'), /speed = R\.pace\(st, pressed\.size > 0\);/, 'the game asks the same function, with its fingers down');
});

test('the timed test players keep the game\'s clock', () => {
  // Sixty red cubes in one stack, three red crew of 20 in one line, three pads, a tap every 400 ms.
  // The first goes at tick 0. With a pad free and crew in the line the board runs at 1x however
  // long the player waits, so the next tap's 400 ms are 18 ticks (TICK_RATE, 45 a second since
  // 2dec); once the line is empty, FAST (4x). The game's tick is the players' (js/main.js FIRE_GAP).
  assert.match(readFileSync(new URL('../js/main.js', import.meta.url), 'utf8'), /^const FIRE_GAP = 1 \/ R\.TICK_RATE;/m, 'the game ticks TICK_RATE times a second, as the players do');
  const st = makeBoard({ sx: 1, sy: 60, sz: 1, cells: new Uint8Array(60).fill(1), palette: ['#f00'] });
  st.slots = [null, null, null];
  st.columns = [[crew(0, 0, 20), crew(1, 0, 20), crew(2, 0, 20)]];
  const at = [];
  const r = onClock(st, 400, b => { if (!b.columns[0].length) return -1; at.push(b.tick); return 0; });
  assert.equal(r.win, true);
  assert.deepEqual(at, [0, 18, 36]);
  assert.ok(r.seconds < r.ticks / TICK_RATE && r.seconds > r.ticks / (TICK_RATE * FAST), `${r.ticks} ticks in ${r.seconds} s: some at ${FAST}x, not all`);
  // Exactly: the last send at tick 36 (0.8 s), then the ticks after it at 1x until its crew member
  // has landed and every pad is taken or the line is empty, and FAST times as fast from then on.
  // The same sends timed by hand: each tick takes 1/TICK_RATE s, or 1/(TICK_RATE x FAST) s when pace() says so.
  const fast = cloneBoard(st);
  let t = 0;
  for (let k = 0; !isWon(fast);) {
    if (k < 3 && fast.tick === 18 * k) { deploy(fast, 0, LAND); k++; continue; }
    t += 1 / (TICK_RATE * pace(fast));
    tickGame(fast);
  }
  assert.equal(fast.tick, r.ticks);
  assert.ok(Math.abs(t - r.seconds) < 1e-9, `the clock by hand says ${t} s, the players' ${r.seconds} s`);
  assert.equal(firingTime(st, [0, 0, 0]), onClock(st, 0, b => (b.columns[0].length ? 0 : -1)).seconds, 'firingTime is the same clock');
  // 100 ms apart is 4.5 ticks. A tap lands at its real time, between ticks when that is when it
  // falls: the second send goes between ticks four and five, while the first crew member is still
  // landing. The tick under way keeps the half already run, so the third send comes just after tick
  // nine (200 ms), not after tick ten.
  const sends = [];
  const four = cloneBoard(st);
  four.slots = [null, null, null, null];
  onClock(four, 100, b => { if (!b.columns[0].length) return -1; sends.push(b.tick); return 0; });
  assert.deepEqual(sends, [0, 4, 9]);
});

// One top-level function or one-line const of js/main.js, as written there (the file as a whole
// needs a page and three.js to run).
const mainSrc = readFileSync(new URL('../js/main.js', import.meta.url), 'utf8');
function mainPart(name) {
  const at = mainSrc.search(new RegExp(`^(function ${name}\\(|const ${name} = )`, 'm'));
  assert.ok(at >= 0, `js/main.js has ${name}`);
  return mainSrc.startsWith('const', at) ? mainSrc.slice(at, mainSrc.indexOf('\n', at)) : mainSrc.slice(at, mainSrc.indexOf('\n}\n', at) + 2);
}

test('the hold lesson is learned only from a forecast really shown', () => {
  // inspect() and realPreview() from js/main.js, run on a stand-in for the page. A touch held on a
  // front (hold) or a mouse or keyboard on it for 300 ms (the timer) teaches the hold only with the
  // page in view, a level being played and a free pad: a preview that said "no free pad" does not.
  const page = ({ state = 'play', free = true }) => new Function('env', `
    const state = ${JSON.stringify(state)}, HOLD = 8, HOLD_MS = 300, st = {};
    let taught = 0, inspecting = -1, seenTimer = 0, holdTimer = 0, held = false, levelsAt = 0;
    const document = { get visibilityState() { return env.hidden ? 'hidden' : 'visible'; } };
    const forecastFor = () => (${free} ? { finishes: true, left: 0, strands: [] } : null);
    const learnHold = () => { env.learned++; taught |= HOLD; };
    const showReach = () => { env.inspecting = inspecting; };
    const levelsBox = { open: false, showModal() { this.open = true; }, querySelector: () => null };
    const closePreview = () => {}, renderLevels = () => {}, teach = () => {}, sound = { unlock() {} }, look = {};
    const timers = [];
    const setTimeout = fn => timers.push(fn);
    const clearTimeout = k => { if (k) timers[k - 1] = null; };
    ${mainPart('realPreview')}
    ${mainPart('inspect')}
    ${mainPart('frontEvents')}
    ${mainPart('openLevels')}
    const front = {};
    frontEvents({ addEventListener: (type, fn) => { front[type] = fn; } }, 0);
    env.later = () => timers.splice(0).forEach(fn => fn && fn());
    env.touch = () => front.pointerdown({ pointerType: 'touch' });
    env.openLevels = openLevels;
    return inspect;
  `);
  const learned = (setup, act) => { const env = { learned: 0, hidden: false }; act(page(setup)(env), env); return env.learned; };
  assert.equal(learned({}, inspect => inspect(0, true)), 1, 'a hold with a free pad teaches it');
  assert.equal(learned({ free: false }, inspect => inspect(0, true)), 0, 'a hold that showed "no free pad" does not');
  assert.equal(learned({ state: 'jam', free: false }, inspect => inspect(0, true)), 0, 'nor one while out of room');
  assert.equal(learned({}, (inspect, env) => { env.hidden = true; inspect(0, true); }), 0, 'nor one on a hidden page');
  assert.equal(learned({}, (inspect, env) => { inspect(0); env.later(); }), 1, 'a hover kept 300 ms with a free pad teaches it');
  assert.equal(learned({ free: false }, (inspect, env) => { inspect(0); env.later(); }), 0, 'a hover that showed "no free pad" does not');
  assert.equal(learned({}, (inspect, env) => { inspect(0); env.hidden = true; env.later(); }), 0, 'nor one whose 300 ms ran out on a hidden page');
  assert.equal(learned({}, (inspect, env) => { inspect(0); inspect(-1); env.later(); }), 0, 'nor one left before 300 ms');
  assert.equal(learned({}, (inspect, env) => { env.openLevels(); inspect(0, true); }), 0, 'nor one with every level shown over the game');
  // A touch resting on a front as every level opens over it (a second finger on the level's name)
  // never lifts there, since the page makes the game inert: its 300 ms run out behind the page.
  const env = { learned: 0, hidden: false, inspecting: -1 };
  page({})(env);
  env.touch(); env.openLevels(); env.later();
  assert.deepEqual([env.learned, env.inspecting], [0, -1], 'that hold neither teaches it nor opens a preview behind the page');
});

test('the stand-in stage answers everything the game asks of the stage before it arrives', () => {
  // On a slow connection the frames run on the stand-in until js/render.js arrives: a call it lacks
  // throws in the first frame and stops every frame after it, so the game never moves.
  const src = mainSrc.slice(mainSrc.indexOf('let stage = {') + 'let stage = '.length);
  const standIn = new Function(`return ${src.slice(0, src.indexOf('\n};') + 3)}`)();
  const asked = [...new Set([...mainSrc.matchAll(/\bstage\.([A-Za-z_]\w*)/g)].map(m => m[1]))];
  assert.ok(asked.length >= 10, 'the game asks the stage for its pieces');
  for (const name of asked) assert.ok(name in standIn, `the stand-in has stage.${name}`);
});

test('no lens: a finger on the sculpture turns it and aims nobody, so the crew hit the cube nearest the front (4dec)', async () => {
  const render = readFileSync(new URL('../js/render.js', import.meta.url), 'utf8');
  assert.doesNotMatch(render, /lensAt|drawLens|aimOf|LENS_/, 'the stage draws no lens');
  // The pinch's zoom lens (js/view.js, V.lensAt, 19dec) frames the view; it aims nobody.
  assert.doesNotMatch(mainSrc, /(?<!V\.)lensAt|hideLens|aimOf|setAims|aimFinger|AIM_UNIT/, 'the game keeps no finger to aim with and asks for no lens');
  // viewBeforeTick() from js/main.js and V.keepView(), on a board an attempt saved with the lens left
  // aimed low: held, the board takes the view on the screen with no aim, and the crew hit the front
  // cube again.
  const R = await import('../js/logic.js');
  const V = await import('../js/view.js');
  const page = new Function('R', 'att', 'look', 'V', `
    const YAW_FOLLOW = 8, st = att.board;
    ${mainPart('viewBeforeTick')}
    return { viewBeforeTick };
  `);
  const st = makeBoard(solid(5));
  setView(st, 0, START_PITCH, 0);
  const front = target(st, 0);
  const a = new Attempt(st);
  assert.ok(a.view(0, START_PITCH, 0, [0, -40 * AIM_UNIT]));
  assert.notEqual(target(st, 0), front, 'aimed low by an older save');
  const look = Object.assign(V.newLook(), { yaw: 0, pitch: pitchRad(START_PITCH), hand: 'drag' });
  const { viewBeforeTick } = page(R, a, look, V);
  advance(st, 1); viewBeforeTick();
  assert.equal(st.aimAt, null, 'held, the board takes the view with no aim');
  assert.equal(target(st, 0), front, 'and the crew hit the front cube again');
  advance(st, 2); look.yaw = 0.5; viewBeforeTick();
  advance(st, 3); look.hand = 'auto'; V.keepView(look, a, st.home);
  assert.equal(a.views.length, 4);
  assert.ok(a.views.slice(1).every(v => v.length === 4), 'no view the game keeps has an aim');
});

test('a level coming back from a save with a finger\'s aim (27nov to 1dec) takes no shot at that aim, and plays back the same', async () => {
  // lookAtBoard() and viewBeforeTick() from js/main.js, as start() runs them on an attempt saved
  // with the finger still aiming, left on an odd tick: the sculpture takes up its turn ('ramp'),
  // which has nothing to do on an odd tick, and the first tick must already have no aim.
  const R = await import('../js/logic.js');
  const L = buildLevel(8);
  const old = new Attempt(cloneBoard(L.board));
  old.send(readyLine(old.board));
  for (let t = 0; t < 30; t++) tickGame(old.board);
  assert.ok(old.view(old.board.yaw, old.board.pitch, 0, [0, -40 * AIM_UNIT]));
  for (let t = 0; t < 31; t++) tickGame(old.board);
  const a = Attempt.restore(L.board, JSON.parse(JSON.stringify(old.save())));
  assert.ok(a && a.board.aimAt && a.board.tick % 2 === 1, 'the save comes back aimed, on an odd tick');
  const V = await import('../js/view.js');
  const look = Object.assign(V.newLook(), { yaw: 0, pitch: 0, hand: 'auto' });
  const { lookAtBoard, viewBeforeTick } = new Function('R', 'att', 'look', 'V', `
    const YAW_FOLLOW = 8, st = att.board;
    ${mainPart('lookAtBoard')}
    ${mainPart('viewBeforeTick')}
    return { lookAtBoard, viewBeforeTick };
  `)(R, a, look, V);
  lookAtBoard(); viewBeforeTick();
  assert.equal(look.hand, 'ramp');
  assert.equal(a.board.aimAt, null, 'no aim on the first tick');
  for (let t = 0; t < 60; t++) { viewBeforeTick(); tickGame(a.board); }
  const back = Attempt.restore(L.board, JSON.parse(JSON.stringify(a.save())));
  assert.ok(back, 'its save plays back');
  assert.deepEqual(checkOf(back.board), checkOf(a.board), 'to the same board');
  assert.equal(back.board.aimAt, null);
});

test('every level on one page: the level name opens it, a tile per level with its number, name and best stars (6dec)', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /<dialog class="levels" id="levels" aria-labelledby="levels-title">/, 'a modal page over the game');
  for (const id of ['levels-list', 'levels-total', 'levels-close', 'restart', 'restart-words']) assert.match(html, new RegExp(`id="${id}"`));
  assert.match(mainSrc, /^\$\('again'\)\.addEventListener\('click', openLevels\);$/m, 'the level name opens the page instead of restarting the level');
  // renderLevels() from js/main.js on a stand-in page, with 25 levels (more may come): level 3 is
  // being played, level 8 was left half-played this visit and level 10 in an earlier one (undone
  // back to its start, which comes back as it was too). Levels 12, 14, 16 and 18 keep saves that no
  // longer fit (the old one-level save, older rules, no print, not a save at all): they start again
  // ("Level changed. Restarted."), so they are not half-played.
  const LEVELS = Array.from({ length: 25 }, (_, n) => ({ name: `Sculpture ${n + 1}` }));
  const best = LEVELS.map((_, n) => n % 4);
  const page = state => {
    const els = {};
    new Function('$', 'LEVELS', 'bestStars', 'kept', 'store', 'current', 'state', `
      const ATTEMPT_KEY = n => \`crumble-crew.attempt.\${n + 1}\`, printOf = n => \`print \${n}\`, renderMoreGames = () => {};
      const tries = { summary: () => null, short: () => '' }; // nobody has tried a level yet (js/tries.js)
      ${mainPart('STAR_SVG')}
      ${mainPart('starRow')}
      ${mainPart('halfPlayed')}
      ${mainPart('renderLevels')}
      renderLevels();
    `)(id => (els[id] ??= { textContent: '', innerHTML: '' }), LEVELS, best, new Map([[7, {}]]),
      { get: k => ({ 10: '{"fp":"print 9","sends":[],"undos":1}', 12: '{"fp":"old"}', 14: '{"fp":"print 0","sends":[[0,5]]}', 16: '{"sends":[]}', 18: 'not a save' })[k.split('.').pop()] ?? null }, 2, state);
    const tiles = [...els['levels-list'].innerHTML.matchAll(/<li><button type="button" class="lv" data-n="(\d+)"([^>]*)>(.*?)<\/button><\/li>/g)];
    return { els, tiles };
  };
  const { els, tiles } = page('play');
  assert.equal(tiles.length, 25, 'a tile for every level');
  assert.equal(els['levels-total'].textContent, `${best.reduce((a, b) => a + b, 0)} of 75 stars`);
  assert.equal(els['restart-words'].textContent, 'Restart level 3');
  tiles.forEach(([, n, attrs, inner], k) => {
    assert.equal(Number(n), k);
    assert.ok(inner.includes(`<b>${k + 1}</b><span class="nm">Sculpture ${k + 1}</span>`), `tile ${k + 1} shows its number and name`);
    assert.equal((inner.match(/class="on"/g) || []).length, best[k], `tile ${k + 1} shows its best stars`);
    assert.equal((inner.match(/<svg /g) || []).length, 3, 'three stars, earned or not');
    assert.match(attrs, new RegExp(`aria-label="${k + 1} Sculpture ${k + 1}, `), 'its spoken name starts with the words it shows');
    assert.equal(attrs.includes('aria-current'), k === 2, 'the level being played is marked');
    const tag = inner.match(/<span class="tag (\w+)" aria-hidden="true">([^<]*)<\/span>/);
    assert.deepEqual(tag && [tag[1], tag[2]], k === 2 ? ['now', 'Playing'] : k === 7 || k === 9 ? ['kept', 'Half-played'] : null, `tile ${k + 1}'s tag`);
  });
  const won = page('won').tiles[2];
  assert.ok(won[2].includes('aria-current') && !won[3].includes('Playing'), 'a level just won is current but not being played');
});

test('a tile starts its level as the arrows do, the one being played goes on, and Restart starts it afresh (6dec)', () => {
  const pick = (current, state) => {
    const env = { starts: [], closed: 0 };
    const fn = new Function('env', `
      const levelsBox = { open: true, close() { this.open = false; env.closed++; } }, sound = { unlock() {} };
      const current = ${current}, state = '${state}';
      const start = (...a) => env.starts.push(a);
      ${mainPart('closeLevels')}
      ${mainPart('pickLevel')}
      return pickLevel;
    `)(env);
    return n => { fn(n); return env; };
  };
  assert.deepEqual(pick(2, 'play')(5), { starts: [[5]], closed: 1 }, 'another level starts, and one left half-played comes back as it was (not fresh)');
  assert.deepEqual(pick(2, 'play')(2), { starts: [], closed: 1 }, 'the level being played goes on as it was');
  assert.deepEqual(pick(2, 'jam')(2), { starts: [], closed: 1 }, 'out of room too: the tap to undo is still there');
  assert.deepEqual(pick(2, 'won')(2), { starts: [[2]], closed: 1 }, 'a level just won starts again');
  assert.deepEqual(pick(19, 'done')(0), { starts: [[0]], closed: 1 }, 'from the ending, any level');
  assert.match(mainSrc, /^\$\('restart'\)\.addEventListener\('click', \(\) => \{ closeLevels\(\); start\(current, true\); \}\);$/m, 'Restart: the level again from scratch');
  assert.match(mainSrc, /e\.target\.closest\('\.top, #levels(, #[\w-]+)*'\)\) return;/, 'out of room or at the ending, a tap on the page is not the tap that undoes or starts level 1');
  assert.match(mainSrc, /if \(state === 'play' && stageReady && !levelsBox\.open\) tick\(dt\);/, 'the rules wait while the page is open');
  // Every tile and button on the page is at least 44 px each way (the tiles are as wide as a
  // quarter of a phone 390 px wide, less the gaps: 85 px).
  // Every rule that names the selector counts, alone or in a list, inside @media too (on its own
  // line or not), and so does one that names it with more on the same element ([aria-current],
  // :hover); a size that is not in px (0, auto, rem) counts as too small (NaN).
  const px = (css, sel, prop) => [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+?)\s*\{([^{}]*)\}/g)]
    .filter(m => m[1].split(',').some(s => s.trim().startsWith(sel) && /^([.:[#][^\s>+~]*)?$/.test(s.trim().slice(sel.length))))
    .flatMap(m => [...m[2].matchAll(new RegExp(`(?:^|[\\s;])${prop}\\s*:\\s*([^;]+)`, 'g'))].map(d => d[1].trim()))
    .map(v => (/^\d+(\.\d+)?px$/.test(v) ? parseFloat(v) : NaN));
  for (const shrink of ['.levels .lv { min-height: 0; }', '.levels .game, .levels .lv { min-height: 32px; }', '.levels .lv { min-height: 2rem; }', '.levels .lv[aria-current] { min-height: 32px; }']) {
    for (const css of [`.levels .lv { min-height: 98px; }\n@media (max-height: 700px) {\n  ${shrink}\n}\n`, `.levels .lv { min-height: 98px; }\n@media (max-height: 700px) { ${shrink} }\n`]) {
      assert.ok(!px(css, '.levels .lv', 'min-height').every(v => v >= 44), `the check sees ${shrink} in ${JSON.stringify(css)}`);
    }
  }
  assert.deepEqual(px('.levels .lv .tag { min-height: 11px; }\n.levels .lvx { min-height: 11px; }\n.levels .lv { min-height: 98px; }\n', '.levels .lv', 'min-height'), [98], 'not what is inside a tile, nor another class');
  const css = readFileSync(new URL('../css/game.css', import.meta.url), 'utf8');
  for (const [sel, prop] of [['.levels .close', 'width'], ['.levels .close', 'height'], ['.levels .lv', 'min-height'], ['.levels .game', 'min-height'], ['.levels .restart', 'min-height']]) {
    const sizes = px(css, sel, prop);
    assert.ok(sizes.length && sizes.every(v => v >= 44), `${sel} ${prop}: ${sizes.join(', ')} px`);
  }
  // The page scrolls the level being played into view as it opens: with room above the tile for its
  // "Playing" tag, which sits above the tile's top edge.
  const above = -Number(/\.levels \.tag \{[^}]*\btop: (-?\d+)px/.exec(css)[1]);
  const room = px(css, '.levels .lv', 'scroll-margin-top');
  assert.ok(above > 0 && room.length && room.every(v => v >= above), `room for the tag ${above} px above a tile: ${room.join(', ')} px`);
});

test('a win with every level showing: the next level waits for the page to close, and a tile or Restart there starts its own (6dec)', () => {
  // win() from js/main.js on a stand-in page: level 3 is won and its NEXT_AFTER runs out with the
  // page shut or open; then the page is closed, a tile picked or Restart tapped. The page's close
  // event comes after the click that closed it (fire()), as a browser sends it. With a new version
  // found (newBuild), a level start reloads the page to that level instead (reloadAt()).
  const play = (act, newBuild = '') => {
    const env = { starts: [], timers: [], heard: [], fired: [] };
    const page = new Function('env', 'newBuild', `
      let state = 'play', gen = 1, current = 2, clearedMask = 0, cleanMask = 0, att = { undos: 1 }, L, jamClock = 0, winClock = 0, clock = 0, partyTimer = 0;
      const noop = () => {}, wonOn = [], bestStars = [0, 0, 0, 0, 0, 0], LEVELS = bestStars.map(() => ({ name: 'L' }));
      const LAST = 5, ALL = 63, NEXT_AFTER = 2400, PRINTS_KEY = 'p', CLEARED_KEY = 'c', CLEAN_KEY = 'k', STARS_KEY = 's', SAVE_KEY = 'v';
      const $ = () => ({}), store = { set: noop }, stage = { finale: noop }, fx = { party: noop, floats: [] }, buzz = { tick: noop }, sound = { win: noop, unlock: noop, start: noop };
      // The cartoon moments (js/juice.js) and the reduced-motion test the win and a level's start call.
      const juice = { shake: noop, hush: noop, resetCombo: noop, stopCounters: noop, intro: noop, hideIntro: noop }, calm = () => true, stageReady = true;
      let fullOf = null;
      const closePreview = noop, inspect = noop, teach = noop, forgetAttempt = noop, shapeOf = noop, showStar = noop, sayWon = noop, ending = noop;
      const starsFor = () => 2, bit = n => 2 ** n, setTimeout = fn => env.timers.push(fn);
      const levelsBox = {
        open: false, showModal() { this.open = true; },
        close() { this.open = false; env.fired.push(...env.heard.splice(0)); },
        addEventListener(type, fn, o) { if (type === 'close' && o.once) env.heard.push(fn); },
      };
      const R = { Attempt: class {} }, buildLevel = () => ({ board: { columns: [] } }), savedAttempt = () => null, saveAttempt = noop, syncAddress = noop;
      const lessonBreak = noop, showBoard = noop, lookAtBoard = noop, say = noop, showPower = noop;
      const tries = { begin: noop, restart: noop, won: noop, jam: noop }, printOf = n => 'print ' + n; // the tries kept (js/tries.js)
      const lens = { zoom: 1, panX: 0, panY: 0 }, fitLens = noop, setLens = noop; // the pinch's lens (19dec)
      const bursts = new Set(); // the cubes that burst into chips (19dec), cleared as a level starts
      let armed = null; // the power-up's button (win() puts an armed one away)
      const reloadAt = n => { state = 'gone'; env.starts.push([n, 'reload']); return true; };
      // start() from js/main.js; a level it really starts (gen moves on) is noted.
      ${mainPart('start')}
      const startLevel = start;
      start = (n, fresh = false) => { const g = gen; startLevel(n, fresh); if (gen !== g) env.starts.push(fresh ? [n, 'fresh'] : [n]); };
      ${mainPart('win')}
      ${mainPart('closeLevels')}
      ${mainPart('pickLevel')}
      return {
        win, open: () => levelsBox.showModal(), close: closeLevels, pick: pickLevel, restart: () => { closeLevels(); start(current, true); },
        later: () => env.timers.splice(0).forEach(fn => fn()), fire: () => env.fired.splice(0).forEach(fn => fn()),
      };
    `)(env, newBuild);
    page.win();
    act(page);
    return env.starts;
  };
  assert.deepEqual(play(p => p.later()), [[3]], 'the page shut: the next level by itself');
  assert.deepEqual(play(p => { p.open(); p.later(); }), [], 'the page open: the next level waits');
  assert.deepEqual(play(p => { p.open(); p.later(); p.close(); p.fire(); }), [[3]], 'and starts when the page closes');
  assert.deepEqual(play(p => { p.open(); p.later(); p.restart(); p.fire(); }), [[2, 'fresh']], 'Restart: the level just won, from scratch');
  assert.deepEqual(play(p => { p.open(); p.later(); p.pick(5); p.fire(); }), [[5]], 'a tile: its level');
  assert.deepEqual(play(p => { p.open(); p.pick(5); p.later(); }), [[5]], 'a tile before the time ran out: its level');
  // Once the page is reloading to the level chosen, the next level due after the win does not
  // change which level it comes back on.
  assert.deepEqual(play(p => { p.open(); p.later(); p.restart(); p.fire(); }, 'v2'), [[2, 'reload']], 'a new version: Restart reloads to the level just won');
  assert.deepEqual(play(p => { p.open(); p.later(); p.pick(5); p.fire(); }, 'v2'), [[5, 'reload']], 'a new version: a tile reloads to its level');
  assert.deepEqual(play(p => { p.open(); p.pick(5); p.later(); }, 'v2'), [[5, 'reload']], 'and a tile before the time ran out too');
  assert.doesNotMatch(mainPart('start'), /renderLevels/, 'a level start never redraws the tiles under the player, so the focus stays on its tile');
});

test('a lesson covered by every level does not count as seen: it stops counting while the page is open (6dec)', () => {
  // teach(), openLevels() and levelsClosed() from js/main.js on a stand-in page: on level 1 the tick
  // lesson shows for 1 s, every level shows over it for 5 s, then the page closes. The ticks (and
  // their teach()) come back 1.6 s later, when the sculpture has loaded.
  const lessons = (taught, pads) => {
    const env = { now: 1000, learned: 0 };
    const page = new Function('env', 'taughtBefore', 'padState', `
      const performance = { now: () => env.now }, document = { visibilityState: 'visible' };
      const state = 'play', current = 0, TEACH_UNTIL = 2, SENT = 1, PARK = 2, TICK_SEEN = 4, HOLD = 8, LESSON_MS = 2500;
      const HINT_SEND = 'send', HINT_TICK = 'tick', HINT_PARK = 'park', HINT_HOLD = 'hold';
      const att = { sends: [[0, 0]] }, els = { hint: {}, banner: { hidden: true } }, $ = id => els[id];
      let taught = taughtBefore, tickShown = -1, lesson = null, hintOn = 0, holdTimer = 0, levelsAt = 0;
      const learn = what => { taught |= what; env.learned |= what; };
      const levelsBox = { open: false, showModal() { this.open = true; }, querySelector: () => null };
      const closePreview = () => {}, inspect = () => {}, renderLevels = () => {}, loadNewBuildWhenFree = () => {}, sound = { unlock() {} }, look = {};
      const placeFit = () => {}; // the fit button kept clear of the hint (19dec)
      ${mainPart('countHint')}
      ${mainPart('teach')}
      ${mainPart('openLevels')}
      ${mainPart('levelsClosed')}
      return { teach, openLevels, close: () => { levelsBox.open = false; levelsClosed(); }, get shown() { return tickShown; }, get hint() { return els.hint._text; } };
    `)(env, taught, pads);
    page.teach(); env.now = 2000; page.teach();
    page.openLevels(); env.now = 7000;
    page.close();
    return { page, env };
  };
  const { page, env } = lessons(1, []);
  assert.equal(page.shown, 1000, 'on screen 1 s, not the 5 s under the page');
  assert.equal(env.learned, 0, 'so not learned');
  env.now = 8600; page.teach();
  assert.equal(env.learned, 4, 'learned once it has been on screen 2.5 s, counting from the page closing');
  // The parking lesson waits for a crew member asleep half a second of play: one asleep from 1.8 s
  // has slept 0.2 s when the page opens over it, and still 0.2 s when it closes.
  const park = lessons(1 | 4, [{ who: 7, awake: false, parks: 0, since: 1800 }]);
  assert.equal(park.page.hint, '', 'asleep 0.2 s of play, not 5.2 s: no lesson yet');
  park.env.now = 7300; park.page.teach();
  assert.equal(park.page.hint, 'park', 'the lesson once it has slept 0.5 s of play');
});

test('the parking lesson counts no sleep from the page: not while it shows, nor before its close event comes (6dec)', () => {
  // teach(), openLevels() and levelsClosed() from js/main.js on a stand-in page: a crew member falls
  // asleep 150 ms before every level opens over it (or in the same millisecond), the page shows for
  // 5 s and shuts. teach() runs while it shows too (the page hidden, the phone locked), and in a frame
  // between the page shutting and its close event, which a browser sends a moment later.
  const sleeper = (since, act) => {
    const env = { now: 2000 };
    const page = new Function('env', 'padState', `
      const performance = { now: () => env.now }, document = { visibilityState: 'visible' };
      const state = 'play', current = 4, TEACH_UNTIL = 2, SENT = 1, PARK = 2, TICK_SEEN = 4, HOLD = 8, LESSON_MS = 2500;
      const HINT_SEND = 'send', HINT_TICK = 'tick', HINT_PARK = 'park', HINT_HOLD = 'hold';
      const att = { sends: [[0, 0]] }, els = { hint: {}, banner: { hidden: true } }, $ = id => els[id];
      let taught = SENT | TICK_SEEN | HOLD, tickShown = -1, lesson = null, hintOn = 0, holdTimer = 0, levelsAt = 0;
      const learn = what => { taught |= what; };
      const levelsBox = { open: false, showModal() { this.open = true; }, querySelector: () => null };
      const closePreview = () => {}, inspect = () => {}, renderLevels = () => {}, loadNewBuildWhenFree = () => {}, sound = { unlock() {} }, look = {};
      const placeFit = () => {}; // the fit button kept clear of the hint (19dec)
      ${mainPart('countHint')}
      ${mainPart('teach')}
      ${mainPart('openLevels')}
      ${mainPart('levelsClosed')}
      return { teach, openLevels, shut: () => { levelsBox.open = false; }, closeEvent: levelsClosed, get hint() { return els.hint._text; } };
    `)(env, [{ who: 7, awake: false, parks: 0, since }]);
    page.openLevels();
    act(page, env);
    const hint = page.hint;
    env.now = 7000 + 500 - (2000 - since); page.teach();
    return [hint, page.hint];
  };
  assert.deepEqual(sleeper(1850, (p, env) => { env.now = 2400; p.teach(); env.now = 7000; p.shut(); p.closeEvent(); }), ['', 'park'],
    'hidden while the page shows: asleep 0.15 s of play, not 0.55 s; the lesson once it has slept 0.5 s of play');
  assert.deepEqual(sleeper(1850, (p, env) => { env.now = 7000; p.shut(); p.teach(); p.closeEvent(); }), ['', 'park'],
    'a frame before the close event: not 5.15 s either');
  assert.deepEqual(sleeper(2000, (p, env) => { env.now = 7000; p.shut(); p.closeEvent(); }), ['', 'park'],
    'asleep from the very millisecond the page opened: not 5 s');
});

test('a finger on the sculpture as every level opens over it turns nothing behind the page, and leaves no flick for after (6dec)', async () => {
  // openLevels() and the sculpture's pointer handlers from js/main.js, with js/view.js: a finger turns
  // the sculpture, a second one opens every level, and the first goes on moving behind the page (the
  // sculpture keeps its capture, so its moves still come) and lifts while still moving.
  const V = await import('../js/view.js');
  const at = mainSrc.indexOf("  const cv = $('gl');");
  assert.ok(at >= 0, 'js/main.js has the sculpture\'s pointer handlers');
  const on = {};
  const { look, openLevels } = new Function('on', 'V', `
    const gl = { addEventListener: (type, fn) => { on[type] = fn; }, setPointerCapture() {} };
    const $ = () => gl, sound = { unlock() {} }, look = V.newLook(), performance = { now: () => 1 };
    let dragged = 0, state = 'play', holdTimer = 0, levelsAt = 0;
    const levelsBox = { open: false, showModal() { this.open = true; }, querySelector: () => null };
    const closePreview = () => {}, inspect = () => {}, renderLevels = () => {}, teach = () => {};
    // The pinch's lens (19dec): two fingers zoom it; one finger, as here, only turns the sculpture.
    const window = { addEventListener() {} }, document = { addEventListener() {}, visibilityState: 'visible' }, lens = { zoom: 1, panX: 0, panY: 0 }, stageAt = (x, y) => [x / 390, y / 844];
    const zoomMost = () => 6.5, putLens = l => Object.assign(lens, l), showFit = () => {}, fitLens = () => {};
    let lensEase = null;
    ${mainPart('openLevels')}
    ${mainSrc.slice(at, mainSrc.indexOf('\n}\n', at))}
    return { look, openLevels };
  `)(on, V);
  const finger = (type, id, x, t) => on[type]({ pointerId: id, clientX: x, clientY: 300, timeStamp: t });
  finger('pointerdown', 1, 100, 0); finger('pointermove', 1, 140, 16); finger('pointermove', 1, 180, 32);
  assert.equal(look.hand, 'drag', 'the finger turns it');
  const yaw = look.yaw;
  openLevels();
  finger('pointermove', 1, 260, 48); finger('pointermove', 1, 340, 64);
  assert.equal(look.yaw, yaw, 'behind the page it turns nothing');
  finger('pointerup', 1, 340, 70);
  assert.equal(look.hand, 'rest', 'and its lift leaves no flick to spin the sculpture as the page shuts');
  finger('pointerdown', 2, 100, 900);
  assert.equal(look.hand, 'drag', 'a new touch takes the sculpture again');
});

test('a tap on the level page, the level\'s name or the arrows starts the sound: a level left half-played comes back firing (6dec)', () => {
  // openLevels(), closeLevels() and pickLevel() from js/main.js on a stand-in page. Browsers start
  // the sound only from a tap, and the first pops come by themselves, before any send.
  const env = { unlocks: 0 };
  const page = new Function('env', `
    let state = 'play', holdTimer = 0, levelsAt = 0;
    const current = 2, sound = { unlock: () => env.unlocks++ }, look = {}, performance = { now: () => 1 };
    const levelsBox = { open: false, showModal() { this.open = true; }, close() { this.open = false; }, querySelector: () => null };
    const closePreview = () => {}, inspect = () => {}, renderLevels = () => {}, teach = () => {}, start = () => {};
    ${mainPart('openLevels')}
    ${mainPart('closeLevels')}
    ${mainPart('pickLevel')}
    return { openLevels, closeLevels, pickLevel };
  `)(env);
  page.openLevels(); assert.equal(env.unlocks, 1, 'the level\'s name, opening the page');
  page.pickLevel(5); assert.equal(env.unlocks, 2, 'a tile');
  page.openLevels(); page.closeLevels(); assert.equal(env.unlocks, 4, 'Close (and Restart, which closes the page first)');
  for (const [id, step] of [['prev', '-'], ['next', '\\+']]) {
    assert.match(mainSrc, new RegExp(`^\\$\\('${id}'\\)\\.addEventListener\\('click', \\(\\) => \\{ sound\\.unlock\\(\\); start\\(current ${step} 1\\); \\}\\);`, 'm'), `the ${id} arrow`);
  }
});

test('a new version does not load while every level shows: the page is in use (6dec)', () => {
  const free = (open, state) => new Function('newBuild', 'state', 'att', 'levelsBox', 'reopenedAt', 'touchedAt', `
    ${mainPart('untouched')}
    ${mainPart('free')}
    return free();
  `)('v2', state, { sends: [], undos: 0 }, { open }, 0, 0);
  for (const state of ['play', 'done']) {
    assert.ok(free(false, state), `${state}, with nothing to lose: it loads`);
    assert.ok(!free(true, state), `${state}, with every level showing: it waits`);
  }
  // Found while the page is open, it loads as the page shuts with no level started (Close, Escape,
  // the tile of the level being played): levelsClosed() from js/main.js, run on every close.
  assert.match(mainSrc, /^levelsBox\.addEventListener\('close', levelsClosed\);$/m, 'however the page shuts');
  const env = { loads: 0 };
  const page = new Function('env', `
    const newBuild = 'v2', state = 'play', att = { sends: [], undos: 0 }, levelsBox = { open: true }, reopenedAt = 0, touchedAt = 0;
    const padState = [], teach = () => {};
    let levelsAt = 0;
    ${mainPart('untouched')}
    ${mainPart('free')}
    const loadNewBuildWhenFree = () => { if (free()) env.loads++; };
    ${mainPart('levelsClosed')}
    return { found: loadNewBuildWhenFree, close: () => { levelsBox.open = false; levelsClosed(); } };
  `)(env);
  page.found();
  assert.equal(env.loads, 0, 'found with the page open: it waits');
  page.close();
  assert.equal(env.loads, 1, 'and loads as the page shuts');
});

test('under every level nothing moves or is drawn, and no confetti piles up behind it (6dec)', () => {
  // frame() and ending() from js/main.js on a stand-in page.
  const env = { done: [], open: true, parties: 0, played: [] };
  const frame = new Function('env', `
    let last = 0, prevFrame = 0, lastWall = Date.now(), state = 'play';
    const document = { visibilityState: 'visible' }, tries = { tick: ms => env.played.push(ms) }; // play time (js/tries.js)
    const lensFrame = () => {}; // the pinch's lens eases back to the whole sculpture (19dec)
    const AWAY_MS = 1e9, stageReady = true, reopened = () => {}, requestAnimationFrame = () => {};
    const levelsBox = { get open() { return env.open; } };
    const tick = () => env.done.push('tick'), showView = () => env.done.push('view');
    const stage = { update: () => env.done.push('stage'), measure() {} }, fx = { update: () => env.done.push('fx') };
    let padRects = null; const look = {}, att = {}, V = { handFrame: () => env.done.push('hand') };
    ${mainPart('frame')}
    return frame;
  `)(env);
  frame(16);
  assert.deepEqual(env.done, [], 'the page open: no flick, no tick, no view, no drawing');
  env.open = false; frame(32);
  assert.deepEqual(env.done, ['hand', 'tick', 'view', 'stage', 'fx'], 'the page shut: the game goes on, a flick first');
  assert.deepEqual(env.played, [16], 'play time counts only the frame with the page shut');
  const ending = new Function('env', `
    let state = 'play', clearedMask = 0, allCleared = 0, cleanMask = 0, partyTimer = 0;
    const gen = 1, ALL = 3, DONE_KEY = 'd', CLEARED_KEY = 'c', SAVE_KEY = 's', LEVELS = [{}, {}];
    const noop = () => {}, store = { set: noop }, sound = { allClear: noop }, say = noop, $ = () => ({}), bit = n => 2 ** n, showPower = noop;
    const fx = { party: () => env.parties++ }, stage = { finale: noop };
    const setTimeout = fn => { env.later = fn; return 1; };
    const levelsBox = { get open() { return env.open; } }, document = { get visibilityState() { return env.hidden ? 'hidden' : 'visible'; } };
    ${mainPart('ending')}
    return ending;
  `)(env);
  ending();
  env.later(); env.open = true; env.later(); env.later(); env.open = false; env.later();
  assert.equal(env.parties, 2, 'the ending\'s confetti now and then, none while the page is open');
  // A hidden page draws nothing, but its timers still run (slowed): no confetti piles up for when it shows.
  env.hidden = true; env.later(); env.later(); env.hidden = false; env.later();
  assert.equal(env.parties, 3, 'none while the page is hidden either');
});

test('more games: under the levels, one link per listed game, opened in place and named by the words it shows (6dec)', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /<section class="more" aria-labelledby="more-title"><h3 id="more-title">More games<\/h3><ul id="more-games"><\/ul><\/section>/);
  assert.match(mainSrc, /^  renderMoreGames\(\);$/m, 'drawn with the tiles');
  // The list as js/main.js keeps it, one line a game.
  const at = mainSrc.indexOf('const MORE_GAMES = [');
  assert.ok(at >= 0, 'js/main.js lists the games in MORE_GAMES');
  const listed = new Function(`return ${mainSrc.slice(at + 'const MORE_GAMES = '.length, mainSrc.indexOf('\n];', at) + 2)}`)();
  assert.deepEqual(listed.map(g => g.name), ['Tiddier', 'Swallower'], 'the other two games (11dec)');
  assert.deepEqual(listed[0], { name: 'Tiddier', line: 'tidy the room', href: 'https://chrisshawyeah.github.io/cubby-crew/' });
  assert.deepEqual(listed[1], { name: 'Swallower', line: 'swallow the whole scene', href: 'https://chrisshawyeah.github.io/swallower/' });
  for (const g of listed) assert.equal(new URL(g.href).origin, 'https://chrisshawyeah.github.io', `${g.name} is on the same site, so the iPhone app opens it in place`);
  // renderMoreGames() from js/main.js, with the games listed now and with one more added.
  const render = games => {
    const els = {};
    new Function('$', 'MORE_GAMES', `${mainPart('renderMoreGames')}\nrenderMoreGames();`)(id => (els[id] ??= { innerHTML: '' }), games);
    return els['more-games'].innerHTML;
  };
  for (const games of [listed, [...listed, { name: 'Another Game', line: 'one line to add it', href: 'https://chrisshawyeah.github.io/another/' }]]) {
    const links = [...render(games).matchAll(/<li><a ([^>]*)>(.*?)<\/a><\/li>/g)];
    assert.equal(links.length, games.length, 'one link per listed game');
    links.forEach(([, attrs, inner], k) => {
      assert.equal(attrs, `class="game" href="${games[k].href}"`, 'a plain link: no new window, no spoken name but its words');
      assert.equal(inner.replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, ''), `${games[k].name} — ${games[k].line}`, 'it says what it shows');
    });
  }
});

test('a shot whose cube is not on the screen yet waits for it, and the frames go on', async () => {
  // A game kept with shots in the air comes back before the 3D stage has arrived (js/main.js), and
  // the stand-in stage has no point on the screen for any cube. Reading one threw before the next
  // frame was asked for, and the game never moved again.
  const { Fx } = await import('../js/fx.js');
  globalThis.window = { devicePixelRatio: 1, innerWidth: 400, innerHeight: 800 };
  try {
    const g = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => {}) });
    const fx = new Fx({ getContext: () => g });
    let point = null, glowed = 0;
    fx.shoot(10, 700, '#ff4b5c', () => point, () => 0.8, () => glowed++);
    assert.doesNotThrow(() => fx.update(1 / 60), 'no point to fly to yet');
    assert.equal(glowed, 0, 'its cube glows when the stage can show it');
    point = { x: 200, y: 300 };
    fx.update(1 / 60);
    assert.equal(glowed, 1, 'and does once the stage has come');
    assert.equal(fx.shots.length, 1, 'the shot still flies');
  } finally { delete globalThis.window; }
});

test('the fronts\' spoken names lose the marks\' words when the hold lesson takes the marks away', () => {
  // labelFronts() and learnHold() from js/main.js, on a stand-in for the page. From level 4 the marks
  // under the fronts ("parks 12") show until the player has held a front once, and the names a
  // screen reader speaks start with what the fronts show. Holding a front while the board is still
  // takes the marks away, and their words must go from the names too.
  const page = new Function('env', `
    const HOLD = 8, TEACH_UNTIL = 2, current = 5;
    let taught = 0, rev = 0, labelAt = '', labelMs = 0, labelNext = -1;
    const st = { columns: [[{ color: 0, count: 5 }]], exposed: [new Set([1])], flying: [], tick: 0 };
    const fronts = [{ parentNode: { setAttribute: (k, v) => { env[k] = v; } } }];
    const names = () => ['red'];
    const forecastFor = () => ({ finishes: false, left: 12, strands: [] });
    const learn = what => { taught |= what; };
    const showReach = () => labelFronts();
    const teach = () => {};
    ${['marksShown', 'fcStamp', 'IF_NONE', 'cleanSend', 'fcHead', 'fcWords', 'markText', 'crewName', 'labelFronts', 'labelFront', 'learnHold'].map(mainPart).join('\n')}
    return { labelFronts, learnHold };
  `);
  const env = {}, { labelFronts, learnHold } = page(env);
  labelFronts(true);
  assert.match(env['aria-label'], /^5 parks 12: send red 5,/, 'the name says the mark under the front');
  learnHold();
  assert.match(env['aria-label'], /^5: send red 5,/, 'and not once the mark has gone');
});

// js/render.js as the page loads it, with 'three' where the page's import map finds it (index.html),
// and that three.js.
async function renderModule() {
  const dir = mkdtempSync(join(tmpdir(), 'crumble-crew-'));
  try {
    cpSync(fileURLToPath(new URL('../js', import.meta.url)), dir, { recursive: true });
    const three = new URL('../vendor/three.module.js', import.meta.url).href;
    const file = join(dir, 'render.js'), text = readFileSync(file, 'utf8'), changed = text.replace("from 'three'", `from '${three}'`);
    assert.notEqual(changed, text, 'js/render.js imports three');
    writeFileSync(file, changed);
    return { ...(await import(pathToFileURL(file).href)), THREE: await import(three) };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('chips an undo clears leave the screen even when a shot lands before the next frame is drawn', async () => {
  // js/render.js sends the graphics card only the chips that changed. An undo or a new level clears
  // every chip at once (clearChips()); a shot can land in the next frame's tick, before that frame
  // is drawn, and throw chips of its own, and the cleared ones must still go, or they hang in the air.
  const { Stage, THREE } = await renderModule();
  const chips = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 1400);
  const m = chips.instanceMatrix;
  // What three.js sends of the matrices as it draws (WebGLAttributes in vendor/three.module.js): all
  // of them the first time and when no range was added, else only the ranges added.
  const card = new Float32Array(m.array.length);
  let sent = -1;
  const draw = () => {
    if (m.version === sent) return;
    if (sent < 0 || !m.updateRanges.length) card.set(m.array);
    else for (const r of m.updateRanges) card.set(m.array.subarray(r.start, r.start + r.count), r.start);
    m.clearUpdateRanges(); sent = m.version;
  };
  const s = Object.assign(Object.create(Stage.prototype), {
    chips, chipNext: 0, chipSpan: 0, puffs: [], rings: [], yaw: 0, pitch: 0.39, wob: 0, wobV: 0, drop: null, big: 1,
    mesh: null, flashes: new Map(), pops: [], size: null, lens: null, spin: new THREE.Group(), sculpt: new THREE.Group(),
    renderer: { render: draw },
    chipState: Array.from({ length: 1400 }, () => ({ life: 0, max: 1, size: 1, p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Euler(), w: new THREE.Vector3() })),
  });
  const stale = () => {
    let n = 0;
    for (let k = 0; k < 1400; k++) if (card.subarray(k * 16, k * 16 + 16).some((v, q) => v !== m.array[k * 16 + q])) n++;
    return n;
  };
  const red = new THREE.Color('#ff4b5c'), at = new THREE.Vector3(1, 2, 0);
  s.burst(at, red, 5);
  s.update(1 / 60);
  assert.equal(stale(), 0, 'the chips in the air are on the card');
  s.clearChips(); // an undo
  s.burst(at, red, 5); // a shot landing in the next frame's tick
  s.update(1 / 60);
  assert.equal(stale(), 0, 'the cleared chips went from the card as the new ones came');
});

test('the forecast in words wraps to fit a phone, under a short condition', () => {
  // A send can strand several crew ("parks 19; strands white 1; strands white 12; ..."): the tip
  // wraps and is never wider than the window less 6 px a side, so the script that keeps it inside
  // the window (showReach in js/main.js) always can.
  const css = readFileSync(new URL('../css/game.css', import.meta.url), 'utf8');
  const rule = sel => css.match(new RegExp(`^${sel.replace(/\./g, '\\.')} \\{([^}]*)\\}`, 'm'))[1];
  assert.match(rule('.tip'), /width: max-content;/);
  assert.match(rule('.tip'), /max-width: calc\(100vw - 12px\);/);
  assert.match(rule('.tip'), /white-space: normal;/);
  for (const sel of ['.tip', '.tip b', '.tip small']) assert.doesNotMatch(rule(sel), /nowrap/, `${sel} may wrap`);
  assert.match(mainSrc, /tip\.style\.marginLeft = `\$\{Math\.max\(0, 6 - r\.left\) - Math\.max\(0, r\.right - \(innerWidth - 6\)\)\}px`/, 'and is moved inside the window');
  assert.equal(mainPart('IF_NONE'), "const IF_NONE = 'with no more sends';");
});

test('the deal picker\'s list mode ends with what it listed, not with "no deal"', () => {
  const r = spawnSync(process.execPath, ['tools/pick-deals.mjs', '1', '--list', '--tries=1'], { cwd: fileURLToPath(new URL('..', import.meta.url)), encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /^L1 Doughnut: deal \d+ /m, 'it lists deals');
  assert.match(r.stdout.trim(), /^L1 Doughnut: \d+ deals? listed above/);
  assert.doesNotMatch(r.stdout, /no deal/);
});

test('the forecast follower wins less without undo than with it, and its undos are counted', () => {
  // A late level whose band has the follower lose often (its own test measures it), not built around a
  // power-up: picked by its band, since measuring the big sculptures here takes many minutes each.
  const n = LEVELS.findIndex((d, k) => k >= 8 && d.follow[1] <= 60 && !d.needs);
  assert.ok(n >= 0, 'some late level beats the mark follower more often than not');
  const L = buildLevel(n);
  const r = rng(9);
  let lost = 0, rescued = 0;
  for (let k = 0; k < 30 && rescued < 2; k++) {
    const seed = Math.floor(r() * 1e9);
    if (forecastFirst(L.board, rng(seed)).win) continue;
    lost++;
    const b = backtrack(L.board, rng(seed));
    if (b.win) { rescued++; assert.ok(b.undos > 0 && b.undos <= 50, `${b.undos} undos`); }
  }
  assert.ok(lost > 0 && rescued > 0, `level ${n + 1}: ${lost} lost without undo, ${rescued} of them won with it`);
  assert.equal(backtrack(L.board, rng(1), 0).undos, 0, 'with no undos allowed it never takes one');
});

test('the finishes-or-parks forecast says what really happens when that crew member is sent', () => {
  let checked = 0, parks = 0, strands = 0;
  // The smaller levels played long, the bigger ones (several shots a tick) for a while.
  for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 9, 11]) {
    const L = buildLevel(n);
    const st = cloneBoard(L.board);
    const rand = rng(n);
    for (let t = 0; t < (n < 8 ? 4000 : 1500) && !isWon(st) && !isJammed(st); t++) {
      if (t % 7 === 0) {
        st.columns.forEach((c, ci) => {
          if (!c.length) return;
          const f = forecast(st, ci, LAND);
          assert.deepEqual(f, sendAndWatch(st, ci), `level ${n + 1}, tick ${st.tick}, line ${ci + 1}`);
          if (f) { checked++; parks += !f.finishes; strands += f.strands.length > 0; }
        });
      }
      if (t % 5 === 0) {
        const open = st.columns.map((c, i) => i).filter(i => st.columns[i].length && st.exposed[st.columns[i][0].color].size);
        if (open.length) deploy(st, open[Math.floor(rand() * open.length)], LAND);
      }
      tickGame(st);
    }
  }
  assert.ok(checked > 200 && parks > 20, `${checked} forecasts checked, ${parks} of them parks, ${strands} strand someone`);
});

test('the atom: crew the forecast says will park fill its three pads, and undo gets out of the jam', () => {
  const L = buildLevel(LEVELS.findIndex(d => d.model === 'atom'));
  assert.equal(L.board.slots.length, 3);
  const a = new Attempt(L.board);
  // Send, 150 ms apart, a front the forecast says parks (when none does, one that finishes), until
  // the pads are full and nothing can fire.
  let before = null, parked = 0;
  for (let k = 0; k < 40 && !isJammed(a.board) && !isWon(a.board); k++) {
    if (freeSlot(a.board) >= 0) {
      const lines = a.board.columns.map((c, i) => i).filter(i => a.board.columns[i].length);
      const f = lines.map(i => [i, forecast(a.board, i, LAND)]);
      const park = f.find(([, x]) => !x.finishes);
      if (park) parked++;
      before = cloneBoard(a.board);
      a.send((park || f[0])[0], LAND);
    }
    for (let t = 0; t < 5; t++) tickGame(a.board);
  }
  for (let t = 0; t < 2000 && !isJammed(a.board) && !isWon(a.board); t++) tickGame(a.board);
  assert.ok(parked >= 3, `${parked} sends the forecast said would park`);
  assert.equal(isJammed(a.board), true, 'three parked crew on three pads: out of room');
  const sends = a.sends.length;
  a.undo();
  assert.equal(a.sends.length, sends - 1);
  assert.equal(isJammed(a.board), false, 'undo frees a pad');
  assert.deepEqual([a.board.tick, a.board.h1, a.board.h2, a.board.columns, a.board.slots], [before.tick, before.h1, before.h2, before.columns, before.slots]);
});

// ---------- power-ups (js/logic.js usePower) ----------
// A green cube sealed in by six red, one pad, and a line with green in front of red: sending green
// parks it on the only pad, and that is out of room. Each power-up gets a player out of it.
const sealed = (kind, cols = [[crew(0, 1, 1), crew(1, 0, 6)]]) => {
  const st = makeBoard(covered(2, 1));
  st.slots = [null];
  st.columns = cols.map((c, ci) => c.map(s => ({ ...s, home: ci })));
  st.power = { kind, left: 1 };
  return st;
};

test('the extra pad: one more pad for the rest of the level, once, and undo gives it back', () => {
  const a = new Attempt(sealed('pad'));
  a.send(0);
  settle(a.board);
  assert.equal(isJammed(a.board), true, 'green parks on the only pad');
  assert.equal(canPower(a.board, 0), false, 'the pad takes no line or pad');
  assert.ok(a.power(-1));
  assert.deepEqual([a.board.slots.length, a.board.power.left, isJammed(a.board)], [2, 0, false]);
  assert.equal(a.power(-1), null, 'used once');
  a.send(0);
  settle(a.board);
  assert.equal(isWon(a.board), true, 'red opens the core and green on its pad finishes it');
  a.undo(); a.undo();
  assert.deepEqual([a.board.slots.length, a.board.power.left, a.undos], [1, 1, 2], 'undo takes the use back like a send');
});

test('a swap brings the crew member behind a line\'s front forward, and shows a "?" that comes to the front', () => {
  const st = sealed('swap');
  assert.equal(canPower(st, 1), false, 'no such line');
  assert.ok(usePower(st, 0));
  assert.deepEqual(st.columns[0].map(s => s.color), [0, 1], 'red is now in front of green');
  deploy(st, 0); settle(st); deploy(st, 0); settle(st);
  assert.equal(isWon(st), true);
  const hid = sealed('swap', [[crew(0, 1, 1), { ...crew(1, 0, 6), hidden: true }]]);
  const r = usePower(hid, 0);
  assert.equal(r.revealed, hid.columns[0][0]);
  assert.equal(hid.columns[0][0].hidden, false);
  assert.equal(canPower(sealed('swap', [[crew(0, 1, 1)], [crew(1, 0, 6)]]), 0), false, 'a line of one has nobody to swap with');
});

test('a lift takes a crew member off its pad back to the front of its line, with the shots it has left', () => {
  const st = sealed('lift', [[crew(0, 1, 1)], [crew(1, 0, 6)]]);
  deploy(st, 0); settle(st);
  assert.equal(isJammed(st), true);
  const r = usePower(st, 0);
  assert.deepEqual([r.kind, r.line, st.slots[0], st.columns[0][0].id, st.columns[0][0].count], ['lift', 0, null, 0, 1]);
  deploy(st, 1); settle(st); deploy(st, 0); settle(st);
  assert.equal(isWon(st), true);
});

test('a power-up used is kept with the attempt: a save plays it again, and a broken one is turned down', () => {
  const start = sealed('pad');
  const a = new Attempt(cloneBoard(start));
  a.send(0); advance(a.board, 40); a.power(-1); advance(a.board, 45); a.send(0); advance(a.board, 300);
  const save = a.save();
  assert.deepEqual(save.sends[1], [-1, 40, -1]);
  const b = Attempt.restore(start, save);
  assert.ok(b);
  assert.deepEqual(checkOf(b.board), checkOf(a.board));
  assert.equal(isWon(b.board), true);
  for (const bad of [[-1, 40], [-1, 40, 3], [-1, 40, -1, 0], [-2, 40]]) {
    const broken = { ...save, sends: [save.sends[0], bad, save.sends[2]] };
    assert.equal(Attempt.restore(start, broken), null, JSON.stringify(bad));
  }
});

test('the follower who uses its power-up gets out of a jam the one who never uses it loses', () => {
  for (const kind of ['pad', 'swap']) {
    assert.equal(forecastFirst(sealed(kind), rng(1)).win, false, `${kind}: never using it`);
    const r = forecastFirst(sealed(kind), rng(1), LAND, true);
    assert.deepEqual([r.win, r.used], [true, true], `${kind}: using it`);
  }
  // A lift puts green back in front of red; with nothing else to send, it parks again.
  assert.equal(forecastFirst(sealed('lift'), rng(1), LAND, true).win, false);
  assert.equal(backtrack(sealed('pad'), rng(1)).win, false, 'no undo gets out of a one-line jam');
  assert.equal(backtrack(sealed('pad'), rng(1), 50, LAND, true).win, true);
  // The planning player: no win without the power-up, one with it, written into its line.
  assert.equal(plan(sealed('pad')).win, false);
  const p = plan(sealed('pad'), { power: true });
  assert.equal(p.win, true);
  assert.ok(p.line.some(x => typeof x === 'object' && x.power === -1), JSON.stringify(p.line));
  for (const gap of GAPS) assert.equal(playLine(sealed('pad'), p.line, gap), true, `the line with its power-up holds at ${gap} ms`);
});

test('a bigger sculpture fires more shots a tick, one cube each, so it plays in about the same time', () => {
  assert.deepEqual([volleyFor(364), volleyFor(VOLLEY_CUBES * 1.4), volleyFor(VOLLEY_CUBES * 10)], [1, 1, 10]);
  const st = makeBoard(solid(14));
  assert.equal(st.volley, volleyFor(14 ** 3));
  st.slots = [null]; st.columns = [[crew(0, 0, 50)]];
  deploy(st, 0);
  const r = step(st);
  assert.equal(r.shots.length, st.volley, 'one shot per volley');
  assert.equal(new Set(r.shots.map(s => s.cell)).size, st.volley, 'each at its own cube');
  assert.ok(RULES >= 11);
});

test('a sculpture at scale 1 is cube for cube what it was, and a bigger one keeps its colours and grows its cubes', () => {
  // Each one's size, cubes and colours at scale 1, printed as they were before a sculpture could be
  // built bigger (js/models.js at 0233f52).
  const was = { atom: '1v2yq9q.12236', pagoda: 'xd0zbe.11098', donut: '1vefr2l.1626' };
  const print = m => {
    const t = JSON.stringify([m.sx, m.sy, m.sz, Array.from(m.cells).join(''), m.names]);
    let h = 0x811c9dc5;
    for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619);
    return `${(h >>> 0).toString(36)}.${t.length}`;
  };
  for (const name of ['atom', 'pagoda', 'donut']) {
    const a = MODELS[name](1), b = MODELS[name](2);
    assert.equal(print(a), was[name], `${name} at scale 1 is what it was`);
    assert.deepEqual(b.names, a.names, name);
    const n = m => m.cells.reduce((k, v) => k + (v ? 1 : 0), 0);
    assert.ok(n(b) > 6 * n(a) && n(b) < 10 * n(a), `${name}: ${n(a)} cubes, then ${n(b)}`);
  }
});

test('playLine sends a line with the sends overlapping in time, and says when it loses', () => {
  // A green cube sealed in by six red. Red first wins whatever the gap between sends; green first
  // on a board with one pad parks green on it, and that is out of room.
  const st = makeBoard(covered(2, 1));
  st.slots = [null, null];
  st.columns = [[crew(0, 0, 3), crew(1, 0, 3)], [crew(2, 1, 1)]];
  for (const gap of GAPS) assert.equal(playLine(st, [0, 0, 1], gap), true, `gap ${gap}`);
  st.slots = [null];
  assert.equal(playLine(st, [1, 0, 0], 0), false);
});

const measured = []; // per level: the forecast follower's rate and the backtracking player's median undos
// The levels are measured side by side, a worker thread each (test/level-measures.mjs), as many at
// once as the machine has cores less one (LEVEL_WORKERS sets it): only the levels whose tests this run
// will run (--test-name-pattern and --test-skip-pattern, as node --test passes them on).
const levelName = (n, def) => `level ${n + 1} (${def.name}) is dealt as stored and the planning player wins it`;
// Each pattern given as --name=pattern or as --name pattern (node takes both).
const flags = name => process.execArgv.flatMap((a, k, all) => (a.startsWith(`--${name}=`) ? [a.slice(name.length + 3)] : a === `--${name}` && k + 1 < all.length ? [all[k + 1]] : [])).map(v => { const m = /^\/(.*)\/([a-z]*)$/.exec(v); return m ? new RegExp(m[1], m[2]) : new RegExp(v); });
const wanted = n => { const name = levelName(n, LEVELS[n]), only = flags('test-name-pattern'), skip = flags('test-skip-pattern'); return (!only.length || only.some(r => r.test(name))) && !skip.some(r => r.test(name)); };
let pool = null;
function measures(n) {
  if (!pool) {
    pool = new Map();
    const queue = LEVELS.map((_, k) => k).filter(wanted).sort((a, b) => b - a); // the biggest first
    const width = Math.max(1, Number(process.env.LEVEL_WORKERS) || availableParallelism() - 1);
    const go = () => {
      const k = queue.shift();
      if (k === undefined) return;
      const w = new Worker(new URL('./level-worker.mjs', import.meta.url), { workerData: k });
      let over = false; // the first of its answer, its error or its end counts, and the next level starts
      const end = f => { if (!over) { over = true; f(); go(); } };
      w.once('message', m => end(() => { pool.get(k).resolve(m); w.terminate(); }));
      w.once('error', e => end(() => pool.get(k).reject(e)));
      w.once('exit', code => end(() => pool.get(k).reject(new Error(`level ${k + 1}'s worker ended (exit ${code}) without measuring it`))));
    };
    for (const k of queue) { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); promise.catch(() => {}); pool.set(k, { promise, resolve, reject }); } // a level's test still sees its failure; one failing before its test runs does not end the run
    for (let i = 0; i < width; i++) go();
  }
  if (!pool.has(n)) pool.set(n, { promise: Promise.resolve(measureLevel(n)) });
  return pool.get(n).promise;
}
for (let n = 0; n < LEVELS.length; n++) {
  const def = LEVELS[n];
  test(levelName(n, def), async () => {
    const m = await measures(n);
    assert.deepEqual(m.counts, m.remaining, 'crew shots match cubes per colour');
    assert.equal(m.pads, def.pads, 'pads as the level asks');
    assert.ok(m.shooters <= 30, `${m.shooters} sends; at most 30`);
    let hidden = 0;
    for (const col of m.lines) {
      assert.equal(col[0]?.startsWith('?'), false, 'the front of a line is never hidden');
      col.forEach((s, k) => { if (s.startsWith('?')) { hidden++; assert.equal(col[k - 1].startsWith('?'), false, 'never two "?" in a row'); } });
    }
    assert.equal(m.hidden, def.hidden || 0, 'hidden crew as the level asks');
    assert.ok(hidden === m.hidden || hidden === 0, 'all "?" on screen, or none when they are all the same crew');
    if (hidden) assert.ok(new Set(m.lines.flat().filter(s => s.startsWith('?'))).size > 1, 'a "?" is a guess between at least two crew');
    const park = def.opening === 'park';
    if (park) assert.ok(m.shooters >= 8 && m.shooters <= 12, `a parking opening is short: ${m.shooters} crew, 8 to 12`);
    if (park) assert.ok(m.park >= PARK_MIN, `a parking opening: only ${m.park}% of greedy plays park someone in their first three sends`);
    assert.equal(m.win, true, `the planning player ${m.win === null ? 'gave up' : 'lost'} after ${m.boards} boards`);
    // Its line, played with the game's own ticks, wins: waiting for the pads to stop before each
    // send, and with the sends 0, 150, 300 and 600 ms apart while shots are still in the air.
    assert.ok(m.sendsFit, 'the line sends into a free pad');
    assert.equal(m.waitWins, true);
    GAPS.forEach((gap, k) => assert.equal(m.gaps[k], true, `the winning line loses with sends ${gap} ms apart`));
    assert.equal(m.holds, true);
    assert.ok(m.fire <= 30, `the winning line takes ${m.fire.toFixed(1)} s to fire, more than 30`);
    const { greedy: rate, hasty, fc, back, bare, used, fch } = m;
    measured[n] = { fc: fc.rate, undos: back.undos };
    const [lo, hi] = def.greedy;
    console.log(`  L${n + 1} ${def.name}: ${m.total} cubes (${m.volley} a tick), ${m.shooters} crew, ${def.pads} pads, ${hidden} "?", ${def.power}${def.needs ? ' needed' : ''}, plan wins in ${m.boards} boards, fires in ${m.fire.toFixed(1)} s; of ${GREEDY_PLAYS}: greedy ${rate}% (band ${lo}-${hi}%) hasty ${hasty}%; forecast follower ${fc.rate}% (band ${def.follow.join('-')}%, ${fc.sends} sends), never using the power-up ${bare.rate}%, using it ${used.rate}%, hasty ${fch.rate}%; with undo ${back.rate}%, median ${back.undos ?? '-'} undos (at most ${def.undos}), ${back.sends} sends`);
    if (def.needs) assert.ok(bare.rate >= def.bare[0] && bare.rate <= def.bare[1], `without its power-up the forecast follower wins ${bare.rate}%, outside ${def.bare.join('-')}%`);
    assert.ok(rate >= lo && rate <= hi, `greedy wins ${rate}%, outside ${lo}-${hi}%`);
    if (n >= 3) assert.ok(rate < 100, 'after level 3 a greedy player must lose sometimes');
    // Rushing never wins much more often than waiting, and from level 2 on it loses sometimes.
    assert.ok(hasty <= rate + 10, `the hasty greedy player wins ${hasty}%, far above waiting's ${rate}%`);
    if (n >= 1) assert.ok(hasty < 100, 'from level 2 on, rushing must lose sometimes');
    // The curve: the forecast follower inside the level's band, and the undos a backtracking player
    // needs at most the level's own (the steps between levels are the next test).
    const own = curveMisses(LEVELS, measured).filter(x => x.n === n && x.k === n).map(x => x.text);
    assert.deepEqual(own, [], own.join('; '));
    assert.ok(back.rate >= fc.rate, 'undo never makes the forecast follower worse');
    // A person (tools/players.mjs human): the median tries with the power-up inside the level's
    // `tries`, and on a level built around it, rarely a win without it (`unaided`).
    const { human, unaided, strands } = m;
    console.log(`  L${n + 1} ${def.name}: a person using the ${def.power} wins ${human.rate}% within 10 tries, ${human.first}% on the first, median ${human.tries ?? 'over 10'} tries (band ${def.tries.join('-')}), ${human.undos ?? '-'} undos; never using it ${unaided.rate}%${def.unaided ? ` (band ${def.unaided.join('-')}%)` : ''}, median ${unaided.tries ?? 'over 10'} tries; strands: line ${strands.line.length}, solution ${strands.solution.length}, greedy ${strands.greedy}, person ${strands.human}+${strands.unaided}`);
    const people = humanMisses(def, human, unaided).text;
    assert.deepEqual(people, [], people.join('; '));
    // The no-stranding rule (tools/players.mjs strandOf): no send in any of these plays leaves a crew
    // member waiting after more than three quarters of its count showed.
    assert.deepEqual(strands.line, [], 'the planning player\'s line strands a crew member');
    assert.deepEqual(strands.solution, [], 'the solution strands a crew member');
    assert.equal(strands.greedy + strands.human + strands.unaided, 0, `sends strand a crew member: ${strands.greedy} in the greedy plays, ${strands.human + strands.unaided} in a person's`);
  });
}

test('the curve: no level much easier than the one before it, and undos that move by small steps', () => {
  assert.equal(measured.filter(Boolean).length, LEVELS.length, 'every level was measured (see the level tests above)');
  const steps = curveMisses(LEVELS, measured).filter(x => x.k !== x.n).map(x => x.text);
  assert.deepEqual(steps, [], steps.join('; '));
  assert.ok(LEVELS.every(d => d.undos <= 6) && LEVELS.slice(0, 12).every(d => d.undos <= 3), 'at most 3 undos up to level 12, at most 6 after');
  const breathers = LEVELS.map((_, n) => n).filter(n => n > 0 && LEVELS[n].follow[0] > LEVELS[n - 1].follow[1]);
  assert.deepEqual(breathers.map(n => LEVELS[n].name), ['Lantern'], 'one breather, the lantern');
});

// The planned hard moments (Work item 9nov): every level whose crew are written out by hand keeps
// one to three moments where a send that looks ready loses, and its written solution still wins.
for (let n = 0; n < LEVELS.length; n++) {
  const def = LEVELS[n];
  if (!def.lines) continue;
  test(`level ${n + 1} (${def.name}): its solution wins and each planned trap still loses`, () => {
    assert.ok(def.solution && def.traps, 'a level written out by hand names its solution and its traps');
    const moments = new Set(def.traps.map(t => t[0])).size;
    assert.ok(moments >= 1 && moments <= 3, `${moments} moments with a trap; one to three`);
    const misses = checkTraps(n);
    assert.deepEqual(misses, [], misses.join('; '));
  });
}

test('finding the traps along a line with a send that cannot happen names that send', () => {
  const st = makeBoard(stack(1, 1));
  st.columns = [[crew(0, 0, 2)]];
  assert.throws(() => findTraps(st, [0, 0, 0]), /send 2 of the line cannot happen/);
});

test('traps.mjs design is not done when its winning line does not hold with the sends overlapping', () => {
  // The globe's deal 5 has a trap moment as dealt, but its planned line loses when the sends overlap.
  const r = spawnSync(process.execPath, ['tools/traps.mjs', 'design', 'globe', '--cols=3', '--pads=3', '--crew=70,110', '--deal=5', '--steps=0'], { cwd: fileURLToPath(new URL('..', import.meta.url)), encoding: 'utf8' });
  assert.equal(r.status, 1, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout.trim().split('\n').at(-1)), { done: false, moments: 1, holds: false, fire: null });
});

test('a written solution with a send that cannot happen is refused', () => {
  const n = LEVELS.findIndex(d => d.lines), def = LEVELS[n];
  LEVELS[n] = { ...def, solution: [...def.solution, def.solution.at(-1)] };
  try { assert.match(checkTraps(n).join('; '), /send \d+ of the solution cannot happen/); } finally { LEVELS[n] = def; }
});

test('crew written out by hand are read as written, and a line that cannot be played is refused', () => {
  const n = LEVELS.findIndex(d => d.lines);
  const def = LEVELS[n];
  const L = dealLevel(def);
  assert.equal(L.board.columns.length, def.lines.length);
  assert.deepEqual(L.board.columns.map(c => c.length), def.lines.map(l => l.split(',').length));
  const [first, ...others] = def.lines;
  const [, name, count] = /^\s*\??\s*([a-z]+)\s+(\d+)/.exec(first);
  const tryLines = lines => () => dealLevel({ ...def, lines });
  assert.throws(tryLines([first.replace(`${name} ${count}`, `${name} ${Number(count) + 10}`), ...others]), /pop \d+ cubes/, 'a colour that does not add up');
  assert.throws(tryLines([first.replace(`${name} ${count}`, `nocolour ${count}`), ...others]), /not a colour/, 'a colour the sculpture lacks');
  assert.throws(tryLines([`?${first.trim()}`, ...others]), /front of line 1 is hidden/, 'a hidden front');
});

test('traps.mjs design reads a flag that comes before the model, and refuses a level that does not exist', () => {
  const design = args => spawnSync(process.execPath, ['tools/traps.mjs', 'design', ...args], { cwd: fileURLToPath(new URL('..', import.meta.url)), encoding: 'utf8' });
  // --steps=0 first still stops at once: the globe's deal 5 as dealt, as in the test above.
  const r = design(['--steps=0', 'globe', '--cols=3', '--pads=3', '--crew=70,110', '--deal=5']);
  assert.equal(r.status, 1, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout.trim().split('\n').at(-1)), { done: false, moments: 1, holds: false, fire: null });
  for (const n of ['0', `${LEVELS.length + 1}`, 'six']) {
    const bad = design(['--steps=0', `--level=${n}`]);
    assert.notEqual(bad.status, 0);
    assert.match(bad.stderr, new RegExp(`there is no level ${n}: the levels are 1 to ${LEVELS.length}`));
  }
});

test('traps.mjs design --tune keeps no margin at a band edge of 0 or 100, as tools/pick-deals.mjs does', () => {
  // The atom's deal 15 has three trap moments and a quick greedy look of 0, inside the band [0, 100] a
  // dealt sculpture has, and level 4, the beehive, two trap moments and a forecast follower who wins
  // 100%, inside its follow band of 92-100: a margin of 3 points at the greedy band's edge, or 2 at the
  // follow band's, would count them as misses, and with --steps=0 stop them undone. Tuning is done at
  // once, and the full checks follow (holds and fire, not quick) and pass. The atom's deal strands crew
  // members (tools/players.mjs strandOf), which tuning counts first: --strands lets them by, as this
  // looks only at the band edges.
  const design = args => spawnSync(process.execPath, ['tools/traps.mjs', 'design', ...args, '--tune', '--steps=0', '--strands=1000000'], { cwd: fileURLToPath(new URL('..', import.meta.url)), encoding: 'utf8' });
  for (const [args, moments] of [[['atom', '--crew=30,50', '--deal=15'], 3], [['--level=4'], 2]]) {
    const r = design(args);
    const out = JSON.parse(r.stdout.trim().split('\n').at(-1));
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.equal(out.done, true, r.stdout);
    assert.equal(out.moments, moments, r.stdout);
    assert.ok('holds' in out && !('quick' in out), r.stdout);
  }
  // And --tune is what judged them: the globe's deal 5, whose winning line does not hold, it refuses at
  // once, before the full checks (without --tune those run, as in the test above, and print holds: false).
  const r = design(['globe', '--cols=3', '--pads=3', '--crew=70,110', '--deal=5']);
  assert.equal(r.status, 1, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout.trim().split('\n').at(-1)), { done: false, moments: 1 });
});
