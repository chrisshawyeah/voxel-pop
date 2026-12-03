// One forecast a frame (Work item 3dec): on the atom a forecast runs the rules for hundreds of ticks,
// and once the board changed every front asked for its own in the same frame, a 50 to 70 ms frame
// every few hundred milliseconds while shots flew. js/main.js's forecastFor() now works out at most
// one a frame and lets the other fronts keep the forecast they had until a later frame.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const mainSrc = readFileSync(new URL('../js/main.js', import.meta.url), 'utf8');
function mainPart(name) {
  const at = mainSrc.search(new RegExp(`^function ${name}\\(`, 'm'));
  assert.ok(at >= 0, `js/main.js has ${name}`);
  return mainSrc.slice(at, mainSrc.indexOf('\n}\n', at) + 2);
}

// forecastFor() from js/main.js, on a stand-in board of three lines, with R.forecast counted.
function page() {
  const calls = [];
  const env = {
    st: { columns: [[{ color: 0, count: 10 }], [{ color: 1, count: 20 }], [{ color: 2, count: 30 }]], flying: [] },
    stamp: '1',
    R: { freeSlot: () => 0, forecast: (st, ci) => { calls.push(ci); return { ci, at: env.stamp }; } },
  };
  const make = new Function('env', `
    let st = env.st, fcAt = '', fates = new Map(), fcSpent = 0, fcStale = false;
    const R = env.R, LAND = 5, fcKinds = new Map(), fcOld = new Map();
    const fcStamp = () => env.stamp;
    ${mainPart('forecastFor')}
    return { forecastFor, frame: () => { fcSpent = 0; }, stale: () => fcStale };
  `);
  return { env, calls, ...make(env) };
}

test('a frame works out one forecast once the board changed, and the other fronts keep theirs until a later frame (3dec)', () => {
  const p = page();
  // The first time every front has no forecast yet, so each is worked out at once.
  p.frame();
  [0, 1, 2].forEach(ci => p.forecastFor(ci));
  assert.deepEqual(p.calls, [0, 1, 2]);
  // The board changes: the next frame works out one, and the others show what they had.
  p.env.stamp = '2';
  p.calls.length = 0;
  p.frame();
  const seen = [0, 1, 2].map(ci => p.forecastFor(ci));
  assert.deepEqual(p.calls, [0], 'one forecast in this frame');
  assert.deepEqual(seen.map(f => f.at), ['2', '1', '1']);
  assert.equal(p.stale(), true);
  // The frames after work out the rest, one each, and then nothing more until the board changes.
  p.frame(); [0, 1, 2].forEach(ci => p.forecastFor(ci));
  p.frame(); [0, 1, 2].forEach(ci => p.forecastFor(ci));
  p.frame(); const after = [0, 1, 2].map(ci => p.forecastFor(ci));
  assert.deepEqual(p.calls, [0, 1, 2]);
  assert.deepEqual(after.map(f => f.at), ['2', '2', '2']);
});

test('a front with no forecast from before gets its own at once, even after the frame worked one out (3dec)', () => {
  const p = page();
  p.frame();
  [0, 1, 2].forEach(ci => p.forecastFor(ci));
  p.env.stamp = '2';
  p.env.st.columns[1] = [{ color: 1, count: 25 }]; // a new front in line 2: nothing to show from before
  p.calls.length = 0;
  p.frame();
  const seen = [0, 1, 2].map(ci => p.forecastFor(ci));
  assert.deepEqual(p.calls, [0, 1]);
  assert.deepEqual(seen.map(f => f.at), ['2', '2', '1']);
});
