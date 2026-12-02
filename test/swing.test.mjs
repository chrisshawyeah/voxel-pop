import test from 'node:test';
import assert from 'node:assert/strict';
import { makeBoard, cloneBoard, step, tickGame, settle, setView, isExposed, swingNext, yawRad, pitchRad, checkOf, Attempt, SEEK, START_PITCH, TURN } from '../js/logic.js';
import * as V from '../js/view.js';

// The few helpers these tests need, as test/logic.test.mjs has them.
const at = (m, x, y, z) => x + m.sx * (y + m.sy * z);
const crew = (id, color, count) => ({ id, color, count, hidden: false, home: 0 });
// A small grid from [x, y, z, colour] (colours from 1), every other cell empty.
const grid = (sx, sy, sz, cubes, palette = ['#f00', '#0f0', '#00f', '#ff0']) => {
  const cells = new Uint8Array(sx * sy * sz);
  for (const [x, y, z, c] of cubes) cells[x + sx * (y + sy * z)] = c;
  return { sx, sy, sz, cells, palette };
};
// test/logic.test.mjs's deep pit: a red block with an L-shaped pit eight deep around one column at
// corner (gx, gz) of the middle, and a green cube at the pit's bottom under that column. It shows
// only from high above.
const pit = (gx = 1, gz = 1) => {
  const cubes = [];
  for (let x = 0; x < 5; x++) for (let y = 0; y < 9; y++) for (let z = 0; z < 5; z++) {
    if (y > 0 && x > 0 && x < 4 && z > 0 && z < 4 && !(x === gx && z === gz)) continue;
    cubes.push([x, y, z, x === gx && y === 1 && z === gz ? 2 : 1]);
  }
  return grid(5, 9, 5, cubes);
};

test('the camera that swings for crew who wait looks all round, ahead of the turn as well as behind it', () => {
  // The column, and the side of the pit the green cube opens onto, at each corner in turn.
  for (const [gx, gz] of [[1, 1], [3, 1], [1, 3], [3, 3]]) {
    const m = pit(gx, gz);
    const st = makeBoard(m);
    st.slots = [crew(0, 1, 1)];
    let shot = null;
    while (!shot && st.tick < 4 * SEEK) shot = step(st).shots[0];
    assert.ok(shot && shot.cell === at(m, gx, 1, gz) && st.tick === SEEK + 1, `corner (${gx}, ${gz}): green fired once the camera swung over the pit (${shot ? `tick ${st.tick}` : 'never'})`);
  }
});

test('crew who wait while the player holds the sculpture still get their swing once it turns again', () => {
  // Held from before SEEK ticks of waiting to after them, then let go.
  const m = pit(), green = at(m, 1, 1, 1);
  const st = makeBoard(m);
  st.slots = [crew(0, 1, 1)];
  let shot = null;
  while (!shot && st.tick < 4 * SEEK) {
    if (st.tick === SEEK - 20) setView(st, st.yaw, st.pitch, 0);
    if (st.tick === SEEK + 10) setView(st, st.yaw, st.pitch, TURN);
    shot = step(st).shots[0];
  }
  assert.ok(shot && shot.cell === green && st.tick === SEEK + 11, `green fired the moment the sculpture turned again (${shot ? `tick ${st.tick}` : 'never'})`);
  // A board left held still past SEEK, played out as a player who waits sees it (settle()).
  const b = makeBoard(m);
  b.slots = [crew(0, 1, 1)];
  setView(b, b.yaw, b.pitch, 0);
  while (b.tick < SEEK + 10) step(b);
  settle(b);
  assert.equal(b.slots[0], null, 'settled, green has fired its shot and left the pad');
});

test('a swing that finds nothing is not searched for again while the board and the crew waiting stay the same', () => {
  // A red block with a green cube whose top opens onto a crooked tunnel, two cells sideways and
  // then straight up and out: the green cube touches the open air, but no line from it gets out.
  const air = new Set(['2,2,2', '3,2,2', '4,2,2', '4,3,2', '4,4,2', '4,5,2']);
  const cubes = [];
  for (let x = 0; x < 6; x++) for (let y = 0; y < 6; y++) for (let z = 0; z < 5; z++) {
    if (!air.has(`${x},${y},${z}`)) cubes.push([x, y, z, x === 2 && y === 1 && z === 2 ? 2 : 1]);
  }
  const m = grid(6, 6, 5, cubes);
  const st = makeBoard(m);
  assert.equal(isExposed(st, at(m, 2, 1, 2)), true, 'the green cube touches the open air');
  st.slots = [crew(0, 1, 1)];
  // Every view the camera is placed at is counted: each one reads how far back it stands (st.camD).
  let looks = 0;
  const camD = st.camD;
  st.camD = new Proxy(camD, { get: (t, k) => { if (typeof k === 'string' && /^\d+$/.test(k)) looks++; return t[k]; }, set: (t, k, v) => { t[k] = v; return true; } });
  let shots = 0;
  while (st.tick < SEEK + 1) shots += step(st).shots.length;
  const searched = looks;
  assert.ok(searched > 1000, `the camera looked from ${searched} views for the green cube`);
  while (st.tick < SEEK + 200) shots += step(st).shots.length;
  assert.equal(shots, 0, 'green never fires at a cube no view shows');
  assert.ok(looks - searched < 100, `nothing changed, yet the camera looked from ${looks - searched} more views over the next 199 ticks`);
  // The screen asks first where the next tick's swing goes (swingNext, js/view.js): that tick
  // does not search again.
  const b = makeBoard(m);
  b.slots = [crew(0, 1, 1)];
  while (b.tick < SEEK) step(b);
  let asked = 0;
  b.camD = new Proxy(b.camD, { get: (t, k) => { if (typeof k === 'string' && /^\d+$/.test(k)) asked++; return t[k]; }, set: (t, k, v) => { t[k] = v; return true; } });
  assert.equal(swingNext(b), null, 'no view shows the green cube');
  const ahead = asked;
  step(b);
  assert.ok(ahead > 1000 && asked - ahead < 100, `asked ahead, the camera looked from ${ahead} views; the tick after it looked from ${asked - ahead} more`);
});

test('a swing the screen asked for before its tick is not searched for again by the tick, and goes to the same view (3dec)', () => {
  // The pit: green shows only from high above, so the search looks from many views to find it.
  const ready = () => {
    const st = makeBoard(pit());
    st.slots = [crew(0, 1, 1)];
    while (st.tick < SEEK) step(st);
    return st;
  };
  const counted = st => {
    const box = { looks: 0 };
    st.camD = new Proxy(st.camD, { get: (t, k) => { if (typeof k === 'string' && /^\d+$/.test(k)) box.looks++; return t[k]; }, set: (t, k, v) => { t[k] = v; return true; } });
    return box;
  };
  const plain = ready(), pc = counted(plain);
  const r0 = step(plain);
  const asked = ready(), ac = counted(asked);
  const v = swingNext(asked);
  const ahead = ac.looks;
  const r1 = step(asked);
  assert.ok(v && ahead > 50, `asked ahead, the camera looked from ${ahead} views and found ${v}`);
  assert.ok(ac.looks - ahead < ahead / 4, `the tick after it looked from ${ac.looks - ahead} more views, against ${pc.looks} when not asked first`);
  assert.deepEqual([asked.yaw, asked.pitch], [plain.yaw, plain.pitch], 'the same swing as a board not asked first');
  assert.deepEqual([v[0], v[1]], [plain.yaw, plain.pitch], 'and the view the screen was told');
  assert.deepEqual(r1.shots.map(s => s.cell), r0.shots.map(s => s.cell), 'the same shots leave');
  assert.deepEqual(checkOf(asked), checkOf(plain), 'and the boards are the same');
});

test('a view the player sets keeps its height: the height an earlier swing went to does not pull the camera back', () => {
  const m = pit();
  const st = makeBoard(m);
  st.slots = [crew(0, 1, 1), null];
  while (!step(st).shots.length);
  assert.ok(st.pitch > START_PITCH + 10, `the camera swung up over the pit (pitch ${st.pitch})`);
  // The player tilts the camera down and holds it there for a moment, then lets go; a red crew
  // member keeps firing meanwhile, so the camera has shots flying all along.
  const low = START_PITCH - 18;
  setView(st, st.yaw, low, 0);
  st.slots[1] = crew(1, 0, 200);
  for (let k = 0; k < 27; k++) step(st);
  setView(st, st.yaw, low, TURN);
  for (let k = 0; k < 60; k++) step(st);
  assert.ok(st.slots[1] && st.slots[1].count < 200, 'red kept firing');
  assert.equal(st.pitch, low, 'the camera stays at the height the player left it at');
});

test('the turn coming back after the player lets go keeps the height the player left the camera at, through a swing', () => {
  // Held from before SEEK ticks of waiting to after them, then let go: the screen brings the turn
  // back a step at a time (js/view.js beforeTick), and green's swing comes as it does.
  const att = new Attempt(makeBoard(pit())), st = att.board, look = V.newLook();
  st.slots = [crew(0, 1, 1)];
  while (st.tick < SEEK + 10) {
    if (st.tick === SEEK - 20) att.view(st.yaw, st.pitch, 0);
    step(st);
  }
  look.hand = 'ramp';
  let high = 0, shots = 0;
  while (st.tick < SEEK + 400) {
    V.beforeTick(look, att);
    shots += step(st).shots.length;
    high = Math.max(high, st.pitch);
  }
  assert.ok(shots === 1 && high > START_PITCH + 10, `green fired once the camera swung up over the pit (${shots} shots, up to pitch ${high})`);
  assert.equal(st.spin, TURN, 'the turn came back');
  assert.equal(st.pitch, START_PITCH, 'the camera came back to the height the player left it at');
});

test('the screen glides to the swing of the board it shows, not to one kept from another level that looked the same', () => {
  // The pit at two corners: the same crew, the same view, the same clock, but a different swing.
  const [a, b] = [pit(1, 1), pit(3, 3)].map(m => {
    const st = makeBoard(m);
    st.slots = [crew(0, 1, 1)];
    while (st.tick < SEEK) step(st);
    return st;
  });
  const va = swingNext(a), vb = swingNext(b);
  assert.ok(va && vb && (va[0] !== vb[0] || va[1] !== vb[1]), `the two boards swing to different views (${va}; ${vb})`);
  const look = V.newLook();
  V.settleOn(look, a);
  V.swingFirst(look, a);
  V.settleOn(look, b); // the next level starts
  assert.equal(V.swingFirst(look, b), true, 'the tick waits for the screen');
  assert.deepEqual([look.to.yaw, look.to.pitch], [yawRad(vb[0]), pitchRad(vb[1])], `the screen glides to this board's swing (${vb}), not the other's (${va})`);
});

test('an undo while the camera has swung keeps the height the player left it at, and plays back the same', () => {
  // Red is sent, then green's swing takes the camera up over the pit, and the player undoes the send
  // while it is still up there.
  const start = makeBoard(pit());
  start.slots = [crew(0, 1, 1), null];
  start.columns = [[crew(1, 0, 1)]];
  const att = new Attempt(cloneBoard(start)), look = V.newLook();
  assert.ok(att.send(0), 'red is sent');
  while (att.board.tick < 4 * SEEK && !(att.board.pitch > START_PITCH + 10)) tickGame(att.board);
  assert.ok(att.board.pitch > START_PITCH + 10, `the camera swung up over the pit (pitch ${att.board.pitch})`);
  V.settleOn(look, att.board);
  look.rampAt = att.board.tick; look.aheadKey = 'kept for the board before';
  const home = att.board.home;
  att.undo();
  V.keepView(look, att, home);
  assert.equal(att.board.home, START_PITCH, 'the board given back comes back to the height the player left the camera at');
  assert.ok(look.rampAt === undefined && look.aheadKey === undefined, 'and the screen forgets what it kept for the board before');
  for (let k = 0; k < 400; k++) tickGame(att.board);
  assert.equal(att.board.pitch, START_PITCH, 'after green swings again, the camera comes back down to it');
  const back = Attempt.restore(start, JSON.parse(JSON.stringify(att.save())));
  assert.ok(back, 'the attempt saved after the undo restores');
  assert.deepEqual([checkOf(back.board), back.board.pitch, back.board.home], [checkOf(att.board), att.board.pitch, att.board.home], 'to the same board and view');
});

test('an undo of a send made while the camera had swung keeps the height the player left it at, not the swing\'s, and plays back the same', () => {
  // Green's swing takes the camera up over the pit (two green cubes, so green still waits after its
  // first shot) and a blue crew member is sent while it is up there. Later the player tilts the
  // camera low and lets go, and then undoes the send, the sculpture turning on its own.
  const m = pit();
  m.cells[at(m, 1, 2, 1)] = 2;
  const start = makeBoard(m);
  start.slots[0] = crew(0, 1, 2);
  start.columns = [[crew(1, 2, 3)]]; // blue: nothing of theirs on the board, they just sit
  const att = new Attempt(cloneBoard(start)), look = V.newLook();
  while (att.board.hold === 0 && att.board.tick < 4 * SEEK) tickGame(att.board);
  assert.ok(att.board.pitch > START_PITCH + 10, `the camera swung up over the pit (pitch ${att.board.pitch})`);
  assert.ok(att.send(0), 'blue is sent');
  for (let k = 0; k < 20; k++) tickGame(att.board);
  const low = START_PITCH - 3;
  att.view(att.board.yaw, low, 0);
  for (let k = 0; k < 10; k++) tickGame(att.board);
  att.view(att.board.yaw, low, TURN);
  for (let k = 0; k < 10; k++) tickGame(att.board);
  V.settleOn(look, att.board);
  const home = att.board.home;
  att.undo();
  V.keepView(look, att, home);
  const seen = new Set();
  for (let k = 0; k < 60; k++) { tickGame(att.board); seen.add(att.board.pitch); }
  assert.deepEqual([...seen], [low], 'the camera stays at the height the player left it at');
  const back = Attempt.restore(start, JSON.parse(JSON.stringify(att.save())));
  assert.ok(back, 'the attempt saved after the undo restores');
  assert.deepEqual([checkOf(back.board), back.board.pitch, back.board.home, back.board.seekH], [checkOf(att.board), att.board.pitch, att.board.home, att.board.seekH], 'to the same board and view');
});

test('a replay skips a quiet stretch only once the camera has let go of the height it swung to, as live play does', () => {
  // A sculpture whose red cubes show only from below: red is sent, the camera swings down to them, and
  // red's last shot lands with that height still set. The tick after it still steps the camera toward
  // that height before it lets go of it (step()), so a replay may skip the quiet stretch after it only
  // from then on. Green is sent once the board has been quiet a while; red is sent a tick later each
  // time, so the camera's steps fall every way.
  const sx = 7, sy = 3, sz = 7, cells = new Uint8Array(sx * sy * sz).fill(1);
  for (let x = 1; x < sx - 1; x++) for (let z = 1; z < sz - 1; z++) cells[x + sx * sy * z] = 2;
  for (let first = 0; first < 5; first++) {
    const start = makeBoard({ sx, sy, sz, cells, palette: ['#0f0', '#f00'] });
    start.slots = [null, null];
    start.columns = [[crew(0, 1, 10)], [crew(1, 0, 60)]];
    const att = new Attempt(cloneBoard(start)), st = () => att.board;
    while (st().tick < first) tickGame(st());
    assert.ok(att.send(0), 'red is sent');
    let swung = -2;
    while ((st().slots.some(s => s) || st().flying.length) && st().tick < 4 * SEEK) if (tickGame(st()).landed.length) swung = st().seekH;
    assert.ok(swung >= 0 && swung < START_PITCH, `red's last shot landed with the camera still down at the height it swung to (${swung})`);
    for (let k = 0; k < 20; k++) tickGame(st());
    const pitch = st().pitch;
    assert.ok(att.send(1), 'green is sent');
    for (let k = 0; k < 40; k++) tickGame(st());
    const save = JSON.parse(JSON.stringify(att.save()));
    const sent = Attempt.replay(start, save.sends, 0, save.checks, save.views, save.marks);
    assert.equal(sent && sent.board.pitch, pitch, `red sent at tick ${first}: green is sent with the camera at the same height in the replay`);
    const back = Attempt.restore(start, save);
    assert.ok(back, `red sent at tick ${first}: the save plays back`);
    assert.deepEqual([checkOf(back.board), back.board.pitch, back.board.yaw], [checkOf(st()), st().pitch, st().yaw], 'to the same board and view');
  }
});
