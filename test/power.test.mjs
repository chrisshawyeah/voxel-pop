// The power-up's button as js/main.js runs it (onPower, usePowerNow, showPower), on a stand-in for
// the page: what it does out of room, and what an attempt keeps when a power-up gets play going
// again. And the sculpture's wobble (js/render.js hit()) under a bigger shove.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, cpSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LEVELS, buildLevel, levelShape, levelPrint } from '../js/levels.js';
import * as R from '../js/logic.js';
import * as V from '../js/view.js';

const mainSrc = readFileSync(new URL('../js/main.js', import.meta.url), 'utf8');
function mainPart(name) {
  const at = mainSrc.search(new RegExp(`^(function ${name}\\(|const ${name} = )`, 'm'));
  assert.ok(at >= 0, `js/main.js has ${name}`);
  return mainSrc.startsWith('const', at) ? mainSrc.slice(at, mainSrc.indexOf('\n', at)) : mainSrc.slice(at, mainSrc.indexOf('\n}\n', at) + 2);
}

const LAND = 5, FRAME = 1 / 60;
// A page element that keeps its classes and attributes, and does nothing else.
function el() {
  const e = {
    hidden: false, textContent: '', innerHTML: '', cls: new Set(), attrs: {}, style: { setProperty() {} },
    classList: { toggle: (c, on) => (on ? e.cls.add(c) : e.cls.delete(c)), add: c => e.cls.add(c), remove: c => e.cls.delete(c) },
    setAttribute: (k, v) => { e.attrs[k] = String(v); }, removeAttribute: k => { delete e.attrs[k]; },
    querySelector: () => el(), querySelectorAll: () => [], getBoundingClientRect: () => ({ left: 0, top: 0, width: 40, height: 40 }),
    animate() {}, getAnimations: () => [], children: [], appendChild() {},
  };
  return e;
}
// onPower(), usePowerNow() and showPower() from js/main.js with the page around them stood in for.
function page(att, look, state) {
  const env = { nope: 0, said: [] };
  const els = {};
  const $ = id => els[id] || (els[id] = el());
  const make = new Function('R', 'V', 'att', 'look', 'env', '$', 'mk', `
    let st = att.board, state = ${JSON.stringify(state)}, stageReady = true, jamClock = 1, quietPads = false, lesson = null;
    const POWER_LOOK = { pad: { name: 'Extra pad', ask: '', icon: '' }, swap: { name: 'Swap', ask: 'Tap a line', icon: '' }, lift: { name: 'Lift', ask: 'Tap a pad', icon: '' } };
    const sound = { unlock() {}, nope() { env.nope++; }, power() {}, reveal() {} }, buzz = { tick() {} };
    const padEls = st.slots.map(() => mk()), padState = [], fx = { comet() {}, ring() {}, spark() {} };
    const calm = () => true, closePreview = () => {}, inspect = () => {}, powerBurst = () => {}, say = t => env.said.push(t);
    const boardChanged = () => {}, saveAttempt = () => {}, renderPads = () => {}, renderQueues = () => {};
    const crewEl = () => mk(), markEl = () => mk(), gauge = () => {}, padLabel = () => {};
    const showReach = () => {}, teach = () => {}, announce = () => {}, crewName = () => '', flyFrom = () => {}, arc = () => {};
    let armed = null;
    const document = { activeElement: null }, countHint = () => {}, learn = () => {}, LESSON_MS = 2500, PARK = 2;
    const tries = { power() {}, send() {}, undo() {}, jam() {} }; // the tries kept (js/tries.js)
    ${mainPart('powerRescues')}
    ${mainPart('stuck')}
    ${mainPart('showPower')}
    ${mainPart('onPower')}
    ${mainPart('usePowerNow')}
    ${mainPart('renderPad')}
    ${mainPart('onSend').replace(/\n  if \(state !== 'play'[\s\S]*\n}\n$/, '\n}\n')}
    return { onPower, usePowerNow, onSend, showPower, renderPad, get armed() { return armed; }, get state() { return state; }, setState(s) { state = s; } };
  `);
  return Object.assign(make(R, V, att, look, env, $, el), { env, $ });
}
const levelWith = kind => LEVELS.findIndex(d => d.power === kind && (kind !== 'pad' || d.pads < R.MAX_PADS));

test('out of room, a power-up that gets play going again takes the view on the screen, and the attempt saved after plays back the same', () => {
  // Out of room nothing ticks: the player turns and tilts the sculpture on the screen and lets it
  // rest (V.handFrame, not playing), then uses the extra pad. The board takes that view, as an
  // undo would (V.keepView), so the ticks after it look from where the screen does, and a replay
  // of the attempt knows it.
  const n = levelWith('pad');
  const start = R.cloneBoard(buildLevel(n).board);
  const att = new R.Attempt(R.cloneBoard(start)), look = V.newLook();
  att.send(0, LAND);
  for (let k = 0; k < 40; k++) R.tickGame(att.board);
  V.settleOn(look, att.board);
  V.grab(look);
  V.drag(look, 160, -150);
  V.letGo(look, 0, 0);
  while (look.hand === 'rest' || look.hand === 'fling') V.handFrame(look, FRAME, att, false);
  const tilt = R.pitchUnits(look.pitch);
  assert.ok(R.yawUnits(look.yaw) !== att.board.yaw && tilt !== att.board.pitch, 'the screen shows another view than the board has');
  const p = page(att, look, 'jam');
  p.usePowerNow(-1);
  assert.equal(p.state, 'play');
  assert.equal(att.board.slots.length, LEVELS[n].pads + 1, 'the extra pad came');
  assert.deepEqual([att.board.yaw, att.board.pitch], [R.yawUnits(look.yaw), tilt], 'the board looks from where the screen does');
  for (let k = 0; k < 400; k++) R.tickGame(att.board);
  assert.ok(R.Attempt.restore(R.cloneBoard(start), att.save(), LAND), 'the attempt saved plays back to the same board');
});

test('out of room only a power-up that gets play going again can be used; a swap or a lift is armed only with a line or a pad to take', () => {
  const look = V.newLook();
  // A swap out of room would be spent for nothing: every pad is still full.
  const swap = new R.Attempt(R.cloneBoard(buildLevel(levelWith('swap')).board));
  let p = page(swap, look, 'jam');
  p.onPower();
  assert.equal(p.armed, null, 'out of room, a swap is not armed');
  assert.equal(p.env.nope, 1);
  // Playing, a swap with no line of two or more has nothing to take.
  swap.board.columns = swap.board.columns.map(c => c.slice(0, 1));
  p = page(swap, look, 'play');
  p.onPower();
  assert.equal(p.armed, null, 'no line of two: not armed');
  // A lift out of room with a crew member on a pad and crew still in the lines would help: it is
  // armed, and asks with its dark look, not the glow it had while it waited to be used.
  const lift = new R.Attempt(R.cloneBoard(buildLevel(levelWith('lift')).board));
  lift.send(0, LAND);
  p = page(lift, look, 'jam');
  p.onPower();
  assert.equal(p.armed, 'lift', 'out of room, a lift that helps is armed');
  const power = p.$('power');
  assert.ok(power.cls.has('armed') && !power.cls.has('glow'), 'armed, it does not glow under its ask');
  p.onPower();
  assert.equal(p.armed, null, 'a tap on it again puts it away');
  assert.ok(power.cls.has('glow'), 'and it glows again, out of room');
});

// js/render.js as the page loads it, with 'three' where the page's import map finds it.
async function renderModule() {
  const dir = mkdtempSync(join(tmpdir(), 'blockers-power-'));
  try {
    cpSync(fileURLToPath(new URL('../js', import.meta.url)), dir, { recursive: true });
    const three = new URL('../vendor/three.module.js', import.meta.url).href;
    const file = join(dir, 'render.js');
    writeFileSync(file, readFileSync(file, 'utf8').replace("from 'three'", `from '${three}'`));
    return await import(pathToFileURL(file).href);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('a hit gives the sculpture a little squash and never cuts a bigger shove short', async () => {
  globalThis.window ??= {};
  const { Stage } = await renderModule();
  const stand = wobV => ({
    idOf: [0], flashes: new Map(), uncover() {}, pops: [], colors: ['#f00'], model: { cells: [1] }, world: (i, v) => v,
    chipsLeft: 0, big: 1, burst() {}, puffsLeft: 0, puff() {}, wob: 0, wobV,
  });
  const shoved = stand(-2.4); // a level cleared kicks it by 2.4 (kick())
  Stage.prototype.hit.call(shoved, 0);
  assert.equal(shoved.wobV, -2.4, 'the bigger shove goes on as it was');
  const still = stand(0);
  Stage.prototype.hit.call(still, 0);
  assert.equal(still.wobV, -0.35, 'a hit on a still sculpture gives a little');
});

test('another power-up keeps a level\'s shape, so its stars stay, and changes its print, so a half-played save is turned down', () => {
  // js/main.js keeps stars and marks against levelShape and a saved attempt against levelPrint: the
  // power-up is no new puzzle, but a saved attempt may have used it.
  const n = levelWith('swap'), def = LEVELS[n], shape = levelShape(n), print = levelPrint(n);
  LEVELS[n] = { ...def, power: 'lift' };
  try {
    assert.equal(levelShape(n), shape, 'the same shape');
    assert.notEqual(levelPrint(n), print, 'another print');
  } finally { LEVELS[n] = def; }
});

test('a board already out of room in the rules, before its message shows, takes no swap, armed or not', () => {
  // Every pad holds a crew member with nothing to hit and nothing is in the air: the rules are out
  // of room at once, while the game waits a moment (jamClock) before it says so. A swap then frees
  // no pad: it is not armed, and one armed before is not spent.
  const n = 3, cells = new Uint8Array(n * n * n).fill(1);
  cells[13] = 2; // a blue cube sealed in a red block: the blue crew on the pads can hit nothing
  const st = R.makeBoard({ sx: n, sy: n, sz: n, cells, palette: ['#f00', '#00f'] });
  const crew = (id, color, count) => ({ id, color, count, hidden: false, home: 0, land: 0 });
  st.slots = [crew(1, 1, 1), crew(2, 1, 1)];
  st.columns = [[crew(3, 0, 13), crew(4, 0, 13)]];
  st.power = { kind: 'swap', left: 1 };
  assert.ok(R.isJammed(st), 'out of room in the rules');
  const att = new R.Attempt(st);
  let p = page(att, V.newLook(), 'play');
  p.onPower();
  assert.equal(p.armed, null, 'not armed');
  p = page(att, V.newLook(), 'play');
  st.slots[1] = null;
  p.onPower();
  assert.equal(p.armed, 'swap', 'armed while a pad was free');
  st.slots[1] = crew(2, 1, 1);
  p.onSend(0);
  assert.equal(st.power.left, 1, 'and not spent once the pads are stuck');
});

test('a lift armed while its last crew member leaves its pad is put away', () => {
  const att = new R.Attempt(R.cloneBoard(buildLevel(levelWith('lift')).board));
  att.send(0, LAND);
  const p = page(att, V.newLook(), 'play');
  p.onPower();
  assert.equal(p.armed, 'lift');
  const pad = att.board.slots.findIndex(Boolean);
  att.board.slots[pad] = null; // the crew member fired its last shot and left (leave())
  p.renderPad(pad);
  assert.equal(p.armed, null, 'nothing left to lift');
});

test('the power-up button is not shown over the win\'s card or the ending', () => {
  const att = new R.Attempt(R.cloneBoard(buildLevel(levelWith('pad')).board));
  for (const [state, hidden] of [['play', false], ['jam', false], ['won', true], ['done', true]]) {
    const p = page(att, V.newLook(), state);
    p.showPower();
    assert.equal(p.$('power').hidden, hidden, state);
  }
});

test('a swap armed while the lines go down to one crew member each is put away', () => {
  const att = new R.Attempt(R.cloneBoard(buildLevel(levelWith('swap')).board));
  const p = page(att, V.newLook(), 'play');
  p.onPower();
  assert.equal(p.armed, 'swap');
  att.board.columns = att.board.columns.map(c => c.slice(0, 1));
  p.showPower();
  assert.equal(p.armed, null, 'no line a swap could take');
});
