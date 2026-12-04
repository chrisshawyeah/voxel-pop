// The player's tries (js/tries.js, Work item 14nov): what each attempt keeps, the tries a win took,
// the summary for the level page, and what is sent.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Tries, TRIES_KEY, MAX_DONE, MAX_GAP, playEvent } from '../js/tries.js';

const memory = () => { const m = new Map(); return { get: k => (m.has(k) ? m.get(k) : null), set: (k, v) => { m.set(k, String(v)); return true; }, m }; };
const make = (store = memory(), sent = []) => new Tries({ store, build: 'abc1234', send: rec => { sent.push(rec); return Promise.resolve(); } });

test('an attempt keeps its moves in order with the time played, and a win says how many tries it took', async () => {
  const sent = [];
  const t = make(memory(), sent);
  t.begin(6, 'Treehouse', 'fp7');
  assert.equal(t.summary(6, 'fp7'), '', 'nothing played yet');
  t.tick(1500); // no attempt before the first move: not counted
  t.send(0); t.tick(1000); t.send(2); t.tick(500); t.jam(); t.undo(); t.power('pad', -1); t.tick(MAX_GAP + 1); t.send(1); t.won();
  await t.flush();
  const [a] = t.all();
  assert.deepEqual(a.moves, [['s', 0, 0], ['s', 2, 1000], ['j', 1500], ['u', 1500], ['p', 'pad', -1, 1500], ['s', 1, 1500]]);
  assert.deepEqual({ level: a.level, name: a.name, fp: a.fp, build: a.build, end: a.end, tries: a.tries, jams: a.jams, undos: a.undos, power: a.power, ms: a.ms },
    { level: 7, name: 'Treehouse', fp: 'fp7', build: 'abc1234', end: 'won', tries: 2, jams: 1, undos: 1, power: 'pad', ms: 1500 });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].id, a.id);
  assert.equal(t.summary(6, 'fp7'), 'Won on try 2 in 0:02');
  // Out of room and then the extra pad: a rescue, not a failed try.
  t.begin(7, 'Teapot', 'fp8');
  t.send(0); t.jam(); t.power('pad', -1); t.send(1); t.won();
  assert.deepEqual([t.all().at(-1).tries, t.all().at(-1).jams, t.all().at(-1).rescues], [1, 0, 1]);
});

test('tries carry over restarts until a win, an attempt given up with no time out of room counts as one', () => {
  const t = make();
  t.begin(0, 'Doughnut', 'a');
  t.send(1); t.jam(); t.restart(); // out of room once, then started again: 1
  t.begin(0, 'Doughnut', 'a');
  t.send(0); t.restart(); // given up with no time out of room: 2
  t.begin(0, 'Doughnut', 'a');
  assert.equal(t.summary(0, 'a'), '2 tries so far');
  t.send(0); t.jam();
  assert.equal(t.summary(0, 'a'), '3 tries so far');
  assert.equal(t.short(0, 'a'), '3 tries');
  t.undo(); t.send(2); t.won();
  assert.equal(t.all().at(-1).tries, 4);
  t.begin(0, 'Doughnut', 'a');
  t.send(0); t.won();
  assert.match(t.summary(0, 'a'), /^Won on try 1 in 0:00; before: 4$/);
  assert.equal(t.short(0, 'a'), 'Try 1 · 0:00');
  assert.equal(t.short(5, 'a'), '');
  assert.deepEqual(t.all().map(a => a.end), ['restart', 'restart', 'won', 'won']);
});

test('a level changed by a new version ends its attempt and starts its count again; another level keeps its own', () => {
  const store = memory();
  let t = make(store);
  t.begin(3, 'Beehive', 'old');
  t.send(0); t.jam();
  t.begin(4, 'Ferris Wheel', 'f');
  t.send(1);
  t = make(store); // the page reloaded: everything comes back from storage
  t.begin(3, 'Beehive', 'new');
  assert.equal(t.all().at(-1).end, 'changed');
  assert.equal(t.summary(3, 'new'), '');
  assert.equal(t.summary(3, 'old'), '');
  t.begin(4, 'Ferris Wheel', 'f');
  assert.equal(t.summary(4, 'f'), 'First try');
  t.won();
  assert.equal(t.all().at(-1).tries, 1);
});

test('plays wait while they cannot be sent, and go once they can; a dev copy sends nothing', async () => {
  const store = memory();
  let up = false;
  const sent = [];
  const t = new Tries({ store, build: 'abc1234', send: rec => (up ? (sent.push(rec.id), Promise.resolve()) : Promise.reject(new Error('offline'))) });
  t.begin(1, 'Snail', 's'); t.send(0); t.won();
  t.begin(1, 'Snail', 's'); t.send(1); t.restart();
  await t.flush();
  assert.deepEqual(sent, []);
  assert.equal(JSON.parse(store.get(TRIES_KEY)).queue.length, 2);
  up = true;
  await t.flush();
  assert.deepEqual(sent, [1, 2]);
  assert.equal(JSON.parse(store.get(TRIES_KEY)).queue.length, 0);
  const dev = new Tries({ store: memory(), build: 'dev', send: () => { throw new Error('a dev copy sent a play'); } });
  dev.begin(0, 'Doughnut', 'a'); dev.send(0); dev.won();
  await dev.flush();
  assert.equal(dev.all().length, 1);
});

test('the device keeps at most MAX_DONE finished attempts, and a broken copy in storage starts again', () => {
  const store = memory();
  const t = make(store);
  for (let k = 0; k < MAX_DONE + 5; k++) { t.begin(0, 'Doughnut', 'a'); t.send(0); t.restart(); }
  assert.equal(t.all().length, MAX_DONE);
  store.set(TRIES_KEY, '{"v":1,"open":[]}');
  assert.deepEqual(make(store).all(), []);
  store.set(TRIES_KEY, 'not json');
  assert.deepEqual(make(store).all(), []);
});

test('a play is sent as an event of the plays project with the play and nothing about the player', () => {
  const t = make();
  t.begin(11, 'Submarine', 'q'); t.send(2); t.won();
  const e = playEvent(t.all()[0]);
  assert.deepEqual(e.fingerprint, ['play', '12']);
  assert.equal(e.message.formatted, 'Level 12 plays');
  assert.deepEqual(e.tags, { level: '12', end: 'won', build: 'abc1234', app: 'no' });
  assert.deepEqual(Object.keys(e).sort(), ['environment', 'event_id', 'extra', 'fingerprint', 'level', 'message', 'platform', 'release', 'tags', 'timestamp']);
  assert.deepEqual(Object.keys(e.extra.play).sort(), ['app', 'build', 'count', 'end', 'fp', 'id', 'jams', 'last', 'level', 'moves', 'ms', 'name', 'power', 'total', 'tries', 'undos']);
});

test('tools/tries.mjs reads plays from GlitchTip or a page, and sets each level\'s against the forecast', async () => {
  const { readPlays, compare, printOf } = await import('../tools/tries.mjs');
  const t = make();
  t.begin(0, 'Doughnut', printOf(0)); t.send(1); t.jam(); t.undo(); t.send(0); t.won();
  t.begin(1, 'Snail', 'an older snail'); t.send(0); t.restart();
  const plays = t.all().map(p => ({ ...p, app: true }));
  assert.equal(readPlays(JSON.stringify(plays.map(p => ({ extra: { play: p } })))).length, 2);
  assert.equal(readPlays(JSON.stringify({ done: plays })).length, 2);
  const fake = () => ({ plays: 4, within: [0, 50, 75, 100, 100, 100, 100, 100, 100, 100, 100], rate: 100, tries: 1, tryList: [1, 1, 2, 3], first: new Map([[0, 75], [2, 25]]) });
  const lines = compare(plays, { forecast: fake }).join('\n');
  assert.match(lines, /^1 Doughnut: 1 attempts, 0:00 played, 2 sends, 1 undos, out of room 1 times/m);
  assert.match(lines, /won on try 2 \(0:00\): the forecast's median is 1 try, and 50% of its plays took 2 or more/);
  assert.match(lines, /first send: yours line 2; the forecast's line 1 75%, line 3 25%/);
  assert.match(lines, /^2 Snail: 1 plays, all on an older version of the level$/m);
  assert.deepEqual(compare(plays.map(p => ({ ...p, app: false })), { forecast: fake }), []);
});
