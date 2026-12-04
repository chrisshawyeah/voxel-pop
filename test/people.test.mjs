// The no-stranding rule and the human-like test player (tools/players.mjs, Work item 14nov), on
// small boards made by hand. The levels themselves are checked against both in test/logic.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeBoard, cloneBoard, deploy, settle } from '../js/logic.js';
import { rng } from '../js/levels.js';
import { sendShows, strandOf, lineStrands, greedyMeasure, guess, sizeUp, human, humanMeasure, humanMisses, STRAND_SHOWN, HUMAN_TRIES } from '../tools/players.mjs';

const grid = (sx, sy, sz, cubes, palette = ['#f00', '#0f0', '#00f', '#ff0']) => {
  const cells = new Uint8Array(sx * sy * sz);
  for (const [x, y, z, c] of cubes) cells[x + sx * (y + sy * z)] = c;
  return { sx, sy, sz, cells, palette };
};
// A green cube in the middle of a 3 x 3 x 3 grid with a red cube on each of its six sides: six red
// on the outside, and one green that shows only once a red has gone.
const covered = () => grid(3, 3, 3, [[1, 1, 1, 2], [1, 2, 1, 1], [0, 1, 1, 1], [2, 1, 1, 1], [1, 1, 0, 1], [1, 1, 2, 1], [1, 0, 1, 1]]);
const crew = (id, color, count) => ({ id, color, count, hidden: false, home: 0 });
const board = (lines, pads, power = null) => {
  const st = makeBoard(covered());
  st.columns = lines.map((col, ci) => col.map(s => ({ ...s, home: ci })));
  st.slots = Array(pads).fill(null);
  st.power = power;
  return st;
};

test('a send strands a crew member only when more than three quarters of its count showed and it is left waiting', () => {
  assert.equal(STRAND_SHOWN, 0.75);
  // Six red show. Red 7: six of seven showed (86%), and it waits for the seventh: a strand.
  let st = board([[crew(0, 0, 7)]], 1);
  let before = sendShows(st, 0);
  assert.deepEqual(before, { id: 0, color: 0, held: 7, shown: 6 });
  deploy(st, 0); settle(st);
  assert.deepEqual(strandOf(st, before), { id: 0, color: 0, held: 7, shown: 6, left: 1 });
  // Red 8: six of eight is three quarters exactly, a shortfall a person sees: it waits, but no strand.
  st = board([[crew(0, 0, 8)]], 1);
  before = sendShows(st, 0);
  deploy(st, 0); settle(st);
  assert.equal(st.slots[0].count, 2);
  assert.equal(strandOf(st, before), null);
  // Red 6 finishes on what showed: no strand.
  st = board([[crew(0, 0, 6)]], 1);
  before = sendShows(st, 0);
  deploy(st, 0); settle(st);
  assert.equal(st.slots[0], null);
  assert.equal(strandOf(st, before), null);
});

test('what shows for a send is less what crew of its colour on the pads hold', () => {
  const st = board([[crew(0, 0, 4)], [crew(1, 0, 2)]], 2);
  deploy(st, 0); // red 4 on a pad, nothing fired yet: of the six red showing, two are left for the next
  assert.deepEqual(sendShows(st, 1), { id: 1, color: 0, held: 2, shown: 2 });
});

test('the strands along a line, and in the greedy plays, are counted', () => {
  // Red 7 then green 1 on two pads: the red send strands red (one red cube is never there to hit).
  const st = board([[crew(0, 0, 7), crew(1, 1, 1)]], 2);
  assert.deepEqual(lineStrands(st, [0, 0]), [{ at: 0, id: 0, color: 0, held: 7, shown: 6, left: 1 }]);
  const g = greedyMeasure(st);
  assert.ok(g.strands > 0);
  // A board as dealt, with each colour's crew adding up to its cubes, strands nobody here.
  const ok = board([[crew(0, 0, 6), crew(1, 1, 1)]], 2);
  assert.deepEqual(lineStrands(ok, [0, 0]), []);
  assert.equal(greedyMeasure(ok).strands, 0);
});

test('a person guesses a count about 15% off: 70 against 100 right nearly always, 70 against 80 wrong now and then', () => {
  const rand = rng(5);
  const draws = Array.from({ length: 20000 }, () => guess(70, rand));
  const share = f => draws.filter(f).length / draws.length;
  assert.ok(share(g => g >= 100) < 0.02, `70 taken for 100 or more: ${share(g => g >= 100)}`);
  assert.ok(share(g => g >= 80) > 0.1 && share(g => g >= 80) < 0.3, `70 taken for 80 or more: ${share(g => g >= 80)}`);
  const sorted = draws.slice().sort((a, b) => a - b);
  assert.ok(Math.abs(sorted[10000] - 70) < 1.5, `the middle guess is ${sorted[10000]}`);
  const spread = sorted[Math.round(20000 * 0.8413)] / sorted[10000];
  assert.ok(spread > 1.13 && spread < 1.18, `one spread up is ${spread}`);
  assert.equal(guess(0, rand), 0);
});

test('a person rates each front by what it guesses shows of its colour, and a colour that shows nowhere at -1', () => {
  const st = board([[crew(0, 0, 6)], [crew(1, 1, 1)]], 2);
  const [[a, ra], [b, rb]] = sizeUp(st, rng(1));
  assert.equal(a, 0); assert.ok(ra > 0.6 && ra < 1.6, `${ra}`);
  assert.equal(b, 1); assert.equal(rb, -1);
});

test('a person uses the extra pad when out of room, and without it learns the send that lost and gives up', () => {
  // One pad, one line, green first: green waits under the red, out of room. With the extra pad the red
  // goes up beside it and both finish, on the first try; without it, every send from the start has
  // lost (there is only one), so it gives up.
  const lines = [[crew(0, 1, 1), crew(1, 0, 6)]];
  const withPad = human(board(lines, 1, { kind: 'pad', left: 1 }), rng(2), { power: true });
  assert.deepEqual({ win: withPad.win, tries: withPad.tries, used: withPad.used, undos: withPad.undos }, { win: true, tries: 1, used: true, undos: 0 });
  const without = human(board(lines, 1, { kind: 'pad', left: 1 }), rng(2), { power: false });
  assert.equal(without.win, false);
  assert.equal(without.used, false);
  assert.ok(without.tries >= 2);
});

test('a person who runs out of room undoes back to the send it blames and tries another', () => {
  // Two lines on one pad: green (line 0) looks bad (nothing of it shows), red (line 1) good; with a
  // line of only green showing it must send green first and lose, then undo and win the other way.
  const st = board([[crew(0, 1, 1)], [crew(1, 0, 6)]], 1);
  const r = human(st, rng(3));
  assert.equal(r.win, true);
  assert.equal(r.tries, 1, 'red looks ready and goes first');
  const forced = board([[crew(0, 1, 1), crew(2, 0, 3)], [crew(1, 0, 3)]], 1);
  const m = humanMeasure(forced, { plays: 30 });
  assert.equal(m.rate, 100);
  assert.ok(m.within.length === HUMAN_TRIES + 1 && m.within[HUMAN_TRIES] === 100);
});

test('a person\'s bands miss by points of the share of plays, so a tuner can tell near from far', () => {
  const within = [0, 30, 45, 60, 70, 80, 85, 90, 92, 94, 95];
  const used = { tries: 3, within }, unaided = { rate: 20 };
  assert.deepEqual(humanMisses({ tries: [1, 3] }, used, unaided), { miss: 0, text: [] });
  assert.equal(humanMisses({ tries: [1, 2] }, used, unaided).miss, 5); // 45% within 2, 5 short of half
  assert.equal(humanMisses({ tries: [1, 3], unaided: [0, 15] }, used, unaided).miss, 5);
  assert.equal(humanMisses({ tries: [1, 3] }, used, unaided, 3).miss, 0);
  assert.equal(humanMisses({ tries: [3, 3] }, used, unaided).miss, 0); // 45% within 2: fewer than half
  assert.equal(humanMisses({ tries: [2, 3] }, { tries: 1, within: [0, 60, 70, 80] }, null).miss, 10);
  assert.match(humanMisses({ tries: [1, 2] }, used, unaided).text[0], /median of 3 tries, outside 1-2/);
});

test('a line with the power-up used in it is followed through, and the send after it judged', () => {
  // One pad: green first would wait under the red; the extra pad first, then red 7 (six of seven
  // showing: a strand) beside green 1.
  const st = board([[crew(0, 1, 1), crew(1, 0, 7)]], 1, { kind: 'pad', left: 1 });
  assert.deepEqual(lineStrands(st, [{ power: -1 }, 0, 0]), [{ at: 2, id: 1, color: 0, held: 7, shown: 6, left: 1 }]);
  assert.equal(sendShows(board([[]], 1), 0), null);
});
