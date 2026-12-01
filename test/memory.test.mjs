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
  // Each undo copy is a small part of a whole board (the teapot: 508 KB whole).
  const lean = a.before.map(bytes), full = bytes(whole[0]);
  for (const b of lean) assert.ok(b < full / 8, `an undo copy of ${b} bytes against ${full} for a whole board`);
  for (let t = 0; t < 60; t++) R.tickGame(a.board);
  while (a.canUndo) {
    a.undo();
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
