// What a long session holds on to (Chris, 7dec: "at one point it started slowing down. fixed by
// restarting"). tools/soak.mjs measures a whole session in a browser; these check the parts here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS, buildLevel } from '../js/levels.js';
import * as R from '../js/logic.js';

const bytes = b => Object.values(b).reduce((a, v) => a + (v && v.byteLength && v.buffer ? v.byteLength : 0), 0);

test('an undo keeps a lean copy of the board, and the board it gives back plays on exactly as a whole copy would', () => {
  const L = buildLevel(LEVELS.findIndex(d => d.model === 'teapot'));
  const a = new R.Attempt(R.cloneBoard(L.board));
  const whole = [];
  for (let k = 0; k < 6; k++) {
    for (let t = 0; t < 25 || (R.freeSlot(a.board) < 0 && t < 2000); t++) R.tickGame(a.board);
    const line = a.board.columns.findIndex(c => c.length && a.board.exposed[c[0].color].size > 0);
    whole.push(R.cloneBoard(a.board));
    assert.ok(a.send(line >= 0 ? line : a.board.columns.findIndex(c => c.length), 5), `send ${k}`);
  }
  // Each undo copy keeps none of the sight caches. They are kept per cube and made the first time a
  // check asks (the power-ups merge, 2dec), so whole[0], copied before any shot, has none yet, and a
  // whole board is measured with them made (the scaled teapot: 476 KB with them, 223 KB without,
  // most of that the arrays every copy shares).
  const lean = a.before.map(bytes), full = bytes(R.warm(R.cloneBoard(whole[0]))), bare = bytes(R.cloneBoard(whole[0], true));
  assert.ok(bare < full, `a board with no sight caches, ${bare} bytes, against ${full} with them`);
  for (const b of lean) assert.equal(b, bare, `an undo copy of ${b} bytes against ${bare} for a board with no sight caches`);
  for (let t = 0; t < 60; t++) R.tickGame(a.board);
  while (a.canUndo) {
    a.undo();
    // A board with no sight caches plays the same, only slower (every read misses), so the size is
    // what shows they came back.
    assert.equal(bytes(a.board), full, 'the board an undo gives back has its sight caches again');
    const ref = whole.pop();
    assert.deepEqual(R.checkOf(a.board), R.checkOf(ref), 'undo gives back the board from before the send');
    for (let t = 0; t < 400; t++) { R.tickGame(a.board); R.tickGame(ref); }
    assert.deepEqual([...R.checkOf(a.board), a.board.slots.map(s => s && `${s.id}:${s.count}`).join()],
      [...R.checkOf(ref), ref.slots.map(s => s && `${s.id}:${s.count}`).join()], 'and it plays on as the whole copy does');
  }
});

test('a finished note lets go of the sound graph', async () => {
  // Every sound is made on the spot (js/audio.js); a session makes thousands of notes. Each one's
  // nodes are disconnected when it ends, so none stays tied to the master volume.
  const live = new Set();
  const node = () => {
    const n = { connect(to) { live.add(n); return to; }, disconnect() { live.delete(n); }, gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {}, value: 0 },
      frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, start() {}, stop() { setTimeout(() => n.onended?.(), 0); } };
    return n;
  };
  globalThis.window = { AudioContext: class { constructor() { this.currentTime = 0; this.state = 'running'; this.destination = {}; } createGain() { return node(); } createOscillator() { return node(); } resume() {} } };
  const { Sound } = await import('../js/audio.js');
  const s = new Sound();
  s.unlock();
  live.clear();
  for (let k = 0; k < 50; k++) { s.send(); s.win(); }
  assert.ok(live.size >= 300, `${live.size} nodes playing`);
  await new Promise(r => setTimeout(r, 20));
  assert.equal(live.size, 0, 'every note let go once it ended');
  delete globalThis.window;
});

test('a tap starts the sound again after iOS stopped it, and a start that fails is no error', async () => {
  // iOS Safari leaves a context 'interrupted' after a call or the lock screen: its clock stands
  // still, so no note ends and lets go until it runs again.
  let resumed = 0;
  const failed = [];
  const onFail = e => failed.push(e);
  process.on('unhandledRejection', onFail);
  globalThis.window = { AudioContext: class { constructor() { this.currentTime = 0; this.state = 'interrupted'; this.destination = {}; } createGain() { return { connect() {}, gain: { value: 0 } }; } resume() { resumed++; return Promise.reject(new Error('not allowed yet')); } } };
  const { Sound } = await import('../js/audio.js');
  const s = new Sound();
  s.unlock();
  await new Promise(r => setTimeout(r, 20));
  process.off('unhandledRejection', onFail);
  delete globalThis.window;
  assert.equal(resumed, 1, 'the tap asked the stopped context to run again');
  assert.equal(failed.length, 0, 'and its refusal went nowhere');
});
