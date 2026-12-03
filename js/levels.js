// The levels, and the dealer that hands each sculpture's cubes out to the crew.
// This is the file to edit. Change a number, save, reload the page; then run
// `node tools/pick-deals.mjs <level>` to pick a deal for the new settings (see README.md).
import { MODELS } from './models.js';
import { makeBoard, cloneBoard, removeCube, revealLone, START_SLOTS, RULES, FLIGHT, POWERS } from './logic.js';

// One line per level, played top to bottom. Reorder, delete or copy lines freely.
//   name    what the level is called on screen
//   model   which sculpture from js/models.js
//   cols    how many lines of crew wait at the bottom (2 to 5 fit a phone)
//   pads    how many launch pads (2 to 5 fit a phone). Fewer pads is much harder.
//   scale   how big the sculpture is built: 1 as drawn in js/models.js, 2 twice as many cubes
//           across (eight times the cubes). The levels grow from about 1,100 cubes to 7,500 (the atom at 2.04).
//   power   the power-up the level gives, to use once (js/logic.js usePower): 'pad' one more pad
//           for the rest of the level, 'swap' the front crew of a line trades places with the one
//           behind it, 'lift' a crew member on a pad goes back to the front of its line. One per
//           level, set here; an unused one does not carry over.
//   needs   (optional) true on a level built around its power-up (the hard levels 14 to 18 and 20, each
//           with the extra pad): a player who never uses it
//           should win at most `bare` % of plays (the forecast follower, tools/players.mjs), while
//           the `follow` band and `undos` are measured on the player who uses it well; the planning
//           player still wins without it, so the level is never impossible without it.
//   crew    [smallest, largest] number one crew member carries. Each colour is split into crew
//           of round sizes (steps of ten) in that range; the last of a colour takes what is left,
//           so the numbers add up to the cubes exactly. Bigger crew means fewer sends, and more
//           crew left waiting on a pad while their colour is still hidden inside.
//   hidden  how many crew wait as a "?" until they reach the front (never two in a row in a line)
//   mix     how shuffled the lines are, 0 to 1. 0 deals crew in the order their cubes open up
//           (outside first), 1 deals them at random.
//   flip    how far crew whose cubes sit deep are pulled to the front of the lines, 0 to 1.
//           0 keeps them at the back, 0.5 ignores depth, 1 puts the deepest first. Higher is harder.
//   greedy  [lowest, highest] share of plays, in %, that a player who sends any crew that can
//           shoot right now should win. The tests check it (tools/players.mjs).
//   follow  [lowest, highest] share of plays, in %, that a player who sends whatever the forecast
//           says finishes, and never undoes, should win: the curve. Levels 1 to 3 teach (95-100);
//           4 to 8 bring the first planned traps, which the follower sees coming (92-100), though
//           the greedy player falls from 81-99 on level 4 to about 40-60 on 7 and 8; 9 to 13 are
//           the middle (within 41-83), 14 to 20 are
//           hard (within 19-61), each band a little lower than the one before, and the lantern is
//           the one breather (95-100). From one level to the next the follower may win at most 20 points
//           more, unless the band itself sits above the one before it (the breather).
//   undos   the most undos the same player with undo may need in its median won play: at most 3 up
//           to level 12, at most 6 after. From one level to the next the median rises by at most 4
//           and falls by at most 1 (the breather is left out). tools/players.mjs curveMisses checks
//           all of it.
//   tries   [lowest, highest] median number of tries a person needs, using the level's power-up: the
//           human-like test player (tools/players.mjs human), who sees only what the screen shows,
//           counts about 15% off and remembers imperfectly; a try ends out of room, and a play given
//           up after 10 failed tries counts as more than any. 1 to 1 up to level 8 and on the lantern,
//           1 to 2 for 9 to 13, 1 to 3 for the hard levels (Chris, November 27th: failing once or twice
//           before a win is "more rewarding"; ten times and he gives up).
//   unaided (the hard levels 14 to 18 and 20) [lowest, highest] share of plays, in %, the same person
//           wins within those 10 tries if they never use the power-up: almost, but not, impossible
//           without it (Chris, December 1st). The planning player still wins without it.
//   opening 'park' (optional): most players park a crew member on a pad in their first three sends
//           and have to free it (tools/players.mjs earlyParks). Level 2, the snail, teaches parking this way.
//   deal    which deal of these settings is played. Picked by `node tools/pick-deals.mjs`, which
//           tries deals until a careful player wins and the greedy, follow and undos measures
//           land where the line says.
//   lines   (instead of crew, hidden, mix, flip and deal) the crew written out by hand, one string
//           per line from the front: 'blue 40, ?green 20, red 30', a colour of the sculpture and
//           how many cubes that crew member pops, a "?" in front of one that waits hidden until it
//           reaches the front. Each colour's crew must add up to its cubes exactly.
//   solution  (with lines) a winning order of sends, the lines by number from 0 at the left.
//   traps   (with lines) the planned hard moments: [k, j] says that after the first k sends of
//           the solution, sending line j instead loses, though its front crew member could shoot
//           right away. The tests prove every one (tools/traps.mjs finds and checks them).
export const LEVELS = [
  { name: 'Doughnut', model: 'donut', scale: 1, power: 'pad', cols: 3, pads: 5, crew: [40, 60], hidden: 0, mix: 0, flip: 0, greedy: [95, 100], follow: [95, 100], undos: 0, tries: [1, 1], deal: 0 },
  { name: 'Snail', model: 'snail', scale: 1, power: 'swap', pads: 2, hidden: 0, lines: ['green 93, green 74, orange 66', 'green 69', 'green 68', 'charcoal 99, orange 70, brown 83'], solution: [1, 0, 0, 3, 3, 3, 2, 0], traps: [[3, 2]], greedy: [85, 95], follow: [95, 100], undos: 0, tries: [1, 1], opening: 'park' },
  { name: 'Cocoa Mug', model: 'mug', scale: 1, power: 'lift', cols: 3, pads: 2, crew: [60, 100], hidden: 0, mix: 0.1, flip: 0.8, greedy: [80, 95], follow: [95, 100], undos: 0, tries: [1, 1], deal: 8 },
  { name: 'Beehive', model: 'beehive', scale: 1, power: 'pad', pads: 3, hidden: 0, lines: ['brown 80, yellow 70, brown 90, yellow 80, grey 9', 'brown 56, charcoal 77, charcoal 70, yellow 80, charcoal 100, charcoal 100, yellow 70, white 6', 'yellow 64, yellow 100, brown 87'], solution: [0, 0, 2, 2, 0, 0, 0, 1, 1, 1, 1, 1, 1, 2, 1, 1], traps: [[7, 2], [8, 2]], greedy: [81, 99], follow: [92, 100], undos: 1, tries: [1, 1] },
  { name: 'Ferris Wheel', model: 'ferris', scale: 1, power: 'swap', pads: 3, hidden: 0, lines: ['red 61, white 134, teal 50, teal 10, red 25, orange 70, grey 28, teal 7, orange 40', 'teal 26, red 34, blue 89, teal 26, blue 31, grey 146, yellow 89, teal 31, yellow 41', 'teal 1'], solution: [0, 1, 1, 1, 1, 2, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1], traps: [[10, 1]], greedy: [64, 84], follow: [92, 100], undos: 1, tries: [1, 1] },
  { name: 'Carousel', model: 'carousel', scale: 1, power: 'lift', pads: 3, hidden: 0, lines: ['white 42, teal 43, teal 166, white 154, teal 107, blue 57, white 50, red 55', 'teal 125', 'orange 15, yellow 57, white 66, white 157, teal 5, blue 77, blue 99, blue 13, teal 34, red 151, blue 135'], solution: [0, 0, 0, 2, 1, 2, 0, 2, 2, 2, 2, 0, 2, 0, 0, 0, 2, 2, 2, 2], traps: [[7, 0]], greedy: [59, 79], follow: [92, 100], undos: 1, tries: [1, 1] },
  { name: 'Treasure Chest', model: 'chest', scale: 1, power: 'pad', pads: 3, hidden: 0, lines: ['green 149, green 17, brown 81, red 65', 'green 93, yellow 54, brown 152, red 83', 'teal 72, teal 104, charcoal 33, brown 37, charcoal 66, brown 98, charcoal 124', 'teal 62, brown 101'], solution: [1, 3, 1, 3, 0, 1, 1, 2, 2, 2, 2, 2, 2, 2, 0, 0, 0], traps: [[5, 0]], greedy: [40, 60], follow: [92, 100], undos: 1, tries: [1, 1] },
  { name: 'Globe', model: 'globe', scale: 1.04, power: 'swap', pads: 3, hidden: 0, lines: ['yellow 72, yellow 117, green 78, green 128, grey 3, green 75, brown 117', 'brown 138, brown 106, blue 140, blue 51', 'yellow 51, blue 103, green 111'], solution: [1, 0, 0, 0, 0, 1, 1, 1, 0, 0, 0, 2, 2, 2], traps: [[2, 1], [3, 1]], greedy: [41, 61], follow: [92, 100], undos: 1, tries: [1, 1] },
  { name: 'Treehouse', model: 'treehouse', scale: 1, power: 'lift', pads: 3, hidden: 2, lines: ['orange 96, teal 75, red 138, grey 166, red 85', 'lilac 70, orange 107, ?orange 103', 'charcoal 83, ?yellow 4, green 111', 'teal 131, grey 86, brown 165, green 195'], solution: [0, 0, 0, 0, 0, 2, 2, 2, 3, 3, 3, 3, 1, 1, 1], traps: [[6, 3], [7, 3]], greedy: [45, 65], follow: [67, 83], undos: 3, tries: [1, 2] },
  { name: 'Teapot', model: 'teapot', scale: 1.25, power: 'pad', pads: 3, hidden: 2, lines: ['brown 82, blue 71, teal 97, blue 37, blue 89, blue 64, yellow 13', 'teal 103, blue 111, teal 51, orange 179, ?blue 104, teal 39, teal 38, white 106', 'brown 116, blue 90, teal 61, ?blue 107, blue 73'], solution: [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 1, 2, 2, 2, 2, 1, 1, 1, 0], traps: [[3, 1], [4, 1]], greedy: [55, 80], follow: [60, 76], undos: 3, tries: [1, 2] },
  { name: 'Birdcage', model: 'birdcage', scale: 1.04, power: 'swap', pads: 3, hidden: 0, lines: ['blue 94, teal 95', 'teal 91, teal 150, white 40, orange 6', 'yellow 81, teal 76, brown 94, charcoal 13, blue 94, blue 208, yellow 100, yellow 84, brown 214, teal 31, yellow 130, brown 29, brown 262', 'red 18, yellow 67, yellow 88, red 28'], solution: [0, 2, 3, 3, 3, 0, 3, 2, 2, 2, 2, 2, 2, 1, 1, 2, 2, 1, 2, 2, 2, 2, 1], traps: [[6, 1], [7, 1], [8, 1]], greedy: [10, 35], follow: [44, 60], undos: 3, tries: [1, 2] },
  { name: 'Submarine', model: 'submarine', scale: 1, power: 'pad', pads: 3, hidden: 2, lines: ['white 61, yellow 94, orange 91, grey 78, teal 94, ?orange 53, teal 39, grey 47', 'orange 60, white 88, teal 90, yellow 50, teal 91, ?yellow 66, grey 63', 'charcoal 3, orange 60, yellow 61, yellow 16, yellow 72, teal 51, teal 21'], solution: [2, 0, 0, 0, 0, 0, 1, 1, 1, 2, 2, 0, 1, 1, 1, 1, 0, 0, 2, 2, 2, 2], traps: [[2, 1], [3, 1]], greedy: [50, 75], follow: [44, 60], undos: 3, tries: [1, 2] },
  { name: 'Jellyfish', model: 'jellyfish', scale: 1.21, power: 'pad', pads: 2, hidden: 2, lines: ['teal 219, teal 142, lilac 267, ?orange 237, pink 199, lilac 217, pink 150', 'lilac 248, pink 222, teal 234, lilac 136', 'pink 254, ?pink 72'], solution: [2, 1, 0, 1, 2, 0, 0, 0, 1, 0, 0, 0, 1], traps: [[4, 1], [5, 1], [6, 1]], greedy: [10, 35], follow: [41, 57], undos: 2, tries: [1, 2] },
  // greedy [0, 20], as the atom's: a pad level is almost impossible without its pad (Chris, 1 Dec), and the greedy player never uses it, so a 30-60% greedy band would contradict that rule.
  { name: 'Hourglass', model: 'hourglass', scale: 1.29, power: 'pad', needs: true, bare: [0, 15], unaided: [0, 15], pads: 2, hidden: 0, lines: ['brown 69, brown 352, yellow 100, brown 38, brown 469, brown 133, teal 348, brown 60, teal 258, orange 222', 'red 9, orange 46, teal 122, yellow 219, brown 70', 'teal 27, teal 291'], solution: [2, 0, 2, 0, 0, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0], traps: [[5, 0]], greedy: [0, 20], follow: [42, 58], undos: 5, tries: [1, 3] },
  { name: 'Space Station', model: 'station', scale: 1.38, power: 'pad', needs: true, bare: [0, 15], unaided: [0, 15], pads: 2, hidden: 2, lines: ['white 172, orange 101, yellow 287', 'orange 188, white 98, charcoal 115, white 134, grey 470, ?white 154, yellow 299, white 96, blue 279, ?blue 188, grey 211', 'white 115, orange 145'], solution: [0, 2, 1, 1, 1, 1, 1, 1, 1, 2, 1, 1, 1, 1, 0, 0], traps: [[1, 0], [2, 0], [2, 2]], greedy: [0, 25], follow: [45, 61], undos: 6, tries: [1, 3] },
  // greedy [0, 20], as the atom's: a pad level is almost impossible without its pad (Chris, 1 Dec), and the greedy player never uses it, so a 30-60% greedy band would contradict that rule.
  { name: 'Windmill', model: 'windmill', scale: 1.46, power: 'pad', needs: true, bare: [0, 15], unaided: [0, 15], pads: 3, hidden: 2, lines: ['white 286', 'white 201, brown 237, orange 205', 'red 298, orange 297, ?white 260, charcoal 24, orange 229, ?orange 301, grey 547, green 29, white 233, brown 478'], solution: [2, 2, 0, 2, 1, 1, 2, 2, 2, 2, 2, 2, 2, 1], traps: [[6, 1], [7, 1], [8, 1]], greedy: [0, 20], follow: [32, 48], undos: 6, tries: [1, 3] },
  { name: 'Pagoda', model: 'pagoda', scale: 1, power: 'pad', needs: true, bare: [0, 15], unaided: [0, 15], pads: 3, hidden: 2, lines: ['yellow 73, brown 241, white 145, orange 131', 'teal 75, ?yellow 261, red 187, ?charcoal 99, red 294, charcoal 87, white 60, charcoal 196', 'yellow 49, orange 129, teal 83, charcoal 142, white 203, red 83, teal 207'], solution: [1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 1, 1, 2, 2, 2, 2, 2, 2, 2], traps: [[0, 0], [0, 2], [1, 0], [1, 2]], greedy: [10, 35], follow: [29, 45], undos: 6, tries: [1, 3] },
  { name: 'Airship', model: 'airship', scale: 1.46, power: 'pad', needs: true, bare: [0, 15], unaided: [0, 15], pads: 3, hidden: 2, lines: ['yellow 820, ?charcoal 62, teal 499, orange 407, teal 319, brown 78, red 232', 'orange 302, orange 220, white 490, ?red 250, brown 414, teal 182, white 93', 'yellow 951, teal 115, red 357, red 53, white 91'], solution: [2, 2, 2, 1, 0, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 2, 2], traps: [[0, 0]], greedy: [5, 30], follow: [27, 43], undos: 6, tries: [1, 3] },
  { name: 'Lantern', model: 'lantern', scale: 1.63, power: 'pad', pads: 3, hidden: 2, lines: ['yellow 400, green 440, white 94, ?white 527, charcoal 796, brown 299', 'yellow 485, ?yellow 304, charcoal 248, brown 552', 'red 198, red 354, yellow 700, red 461, orange 52, brown 117, red 148, charcoal 207, charcoal 314'], solution: [1, 0, 2, 2, 2, 1, 1, 1, 2, 2, 2, 2, 2, 2, 0, 0, 0, 0, 0], traps: [[8, 0]], greedy: [85, 100], follow: [95, 100], undos: 2, tries: [1, 1] },
  { name: 'Atom', model: 'atom', scale: 2.04, power: 'pad', needs: true, bare: [0, 15], unaided: [0, 15], pads: 3, hidden: 2, lines: ['yellow 295, orange 605', 'blue 384, yellow 408, blue 582, yellow 422, blue 466, white 270, green 251', 'teal 340, blue 466, teal 442, yellow 279, yellow 509, red 197, ?red 172', 'yellow 571, ?orange 357, green 176, green 118, red 171'], solution: [3, 1, 2, 2, 2, 3, 3, 1, 1, 1, 0, 0, 1, 2, 2, 1, 1, 2, 2, 3, 3], traps: [[4, 0], [4, 1], [5, 0], [5, 1], [5, 2], [6, 0], [6, 1], [6, 2]], greedy: [0, 20], follow: [19, 35], undos: 6, tries: [1, 3] },
];

export const padsFor = def => def.pads || START_SLOTS;
// The level's power-up, unused (js/logic.js usePower); a level that names none gives an extra pad.
export function powerFor(def) {
  const kind = def.power || 'pad';
  if (!POWERS.includes(kind)) throw new Error(`${def.name}: ${kind} is not a power-up (${POWERS.join(', ')})`);
  return { kind, left: 1 };
}

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const seedOf = text => [...text].reduce((h, ch) => Math.imul(h ^ ch.charCodeAt(0), 16777619), 2166136261) >>> 0;

// A sculpture, its bare board and how deep each cube sits, built once per sculpture and size.
const sculptures = new Map();
export function modelFor(def) {
  return sculpture(def.model, def.scale).model;
}
function sculpture(name, scale = 1) {
  const key = `${name}@${scale}`;
  if (!sculptures.has(key)) {
    const model = MODELS[name](scale);
    const base = makeBoard(model);
    // depth[i]: how many rounds of "pop every cube that can be hit" it takes to reach cube i.
    const depth = new Int16Array(base.cells.length);
    const sim = cloneBoard(base);
    for (let round = 0; sim.cleared < sim.total; round++) {
      const open = sim.exposed.flatMap(set => [...set]);
      for (const i of open) depth[i] = round;
      for (const i of open) removeCube(sim, i);
    }
    sculptures.set(key, { model, base, depth });
  }
  return sculptures.get(key);
}

// Splits one colour's cubes into crew of round sizes within [lo, hi]; the last takes the rest.
function split(total, [lo, hi], rand) {
  const sizes = [];
  let left = total;
  while (left > hi) {
    const fits = [];
    for (let v = Math.ceil(lo / 10) * 10; v <= hi; v += 10) if (left - v >= lo) fits.push(v);
    if (!fits.length) break;
    const v = fits[Math.floor(rand() * fits.length)];
    sizes.push(v);
    left -= v;
  }
  sizes.push(left);
  return sizes;
}

// Reads crew written out by hand (a level's `lines`, see LEVELS above) into the lines of a board.
// Throws, naming the level, when a colour is not the sculpture's or its crew do not add up to its
// cubes.
export function readLines(def, model, remaining) {
  const where = `${def.name}: `;
  const sums = new Array(model.names.length).fill(0);
  let id = 0;
  const columns = def.lines.map((text, ci) => text.split(',').map(part => {
    const m = /^\s*(\?)?\s*([a-z]+)\s+(\d+)\s*$/.exec(part);
    if (!m) throw new Error(`${where}cannot read "${part.trim()}" in line ${ci + 1}`);
    const color = model.names.indexOf(m[2]);
    if (color < 0) throw new Error(`${where}${m[2]} is not a colour of the ${def.model}`);
    const count = Number(m[3]);
    if (!(count > 0)) throw new Error(`${where}a crew member of ${m[2]} pops no cubes`);
    sums[color] += count;
    return { id: id++, color, count, hidden: !!m[1], home: ci };
  }));
  model.names.forEach((name, c) => {
    if (sums[c] !== remaining[c]) throw new Error(`${where}the ${name} crew pop ${sums[c]} cubes, but the ${def.model} has ${remaining[c]}`);
  });
  columns.forEach((col, ci) => col.forEach((s, k) => {
    if (s.hidden && k === 0) throw new Error(`${where}the front of line ${ci + 1} is hidden`);
    if (s.hidden && col[k - 1].hidden) throw new Error(`${where}two hidden crew in a row in line ${ci + 1}`);
  }));
  return columns;
}

// Deals one level exactly as its settings and `deal` number say, with no search; a level whose
// crew are written out by hand (`lines`) is read as written.
export function dealLevel(def) {
  if (def.lines) {
    const { model, base } = sculpture(def.model, def.scale);
    const columns = readLines(def, model, base.remaining);
    const board = cloneBoard(base);
    board.slots = Array(padsFor(def)).fill(null);
    board.columns = columns;
    board.power = powerFor(def);
    revealLone(board);
    const crew = columns.reduce((n, col) => n + col.length, 0);
    return { def, model, board, shooters: crew, hidden: columns.flat().filter(s => s.hidden).length };
  }
  const { model, base, depth } = sculpture(def.model, def.scale);
  const rand = rng(seedOf(`${def.model}:${def.deal}`));
  // The crew: each colour's cubes in the order they open up (shallow first, then the targeting
  // rule), cut into crew; a crew member's `open` is how deep its cubes sit on average, 0 to 1.
  const deepest = depth.reduce((a, b) => Math.max(a, b), 1);
  const crew = [];
  base.remaining.forEach((total, c) => {
    if (!total) return;
    const cubes = [];
    for (let i = 0; i < base.cells.length; i++) if (base.cells[i] === c + 1) cubes.push(i);
    cubes.sort((a, b) => depth[a] - depth[b] || base.order[a] - base.order[b]);
    let at = 0;
    for (const count of split(total, def.crew, rand)) {
      let sum = 0;
      for (let k = at; k < at + count; k++) sum += depth[cubes[k]];
      crew.push({ color: c, count, open: sum / count / deepest });
      at += count;
    }
  });
  // The lines: crew sorted by when their cubes open up, shuffled by `mix`, then dealt a row at a
  // time, each row across the lines in a random order.
  const mix = def.mix || 0, flip = def.flip || 0;
  crew.forEach(s => { s.key = (1 - mix) * (s.open + flip * (1 - 2 * s.open)) + mix * rand(); });
  crew.sort((a, b) => a.key - b.key);
  const columns = Array.from({ length: def.cols }, () => []);
  for (let r = 0; r < crew.length; r += def.cols) {
    const order = columns.map((_, i) => i);
    for (let k = order.length - 1; k > 0; k--) {
      const j = Math.floor(rand() * (k + 1));
      [order[k], order[j]] = [order[j], order[k]];
    }
    crew.slice(r, r + def.cols).forEach((s, k) => columns[order[k]].push(s));
  }
  let id = 0;
  columns.forEach((col, ci) => col.forEach((s, k) => {
    col[k] = { id: id++, color: s.color, count: s.count, hidden: false, home: ci };
  }));
  // Hidden crew: never the front of a line, never two in a row. When they are all the same crew,
  // there is nothing to guess and they are shown from the start (revealLone in js/logic.js), so
  // a level with one hidden crew member has no "?" on screen.
  const spots = [];
  columns.forEach((col, ci) => col.forEach((_, k) => { if (k > 0) spots.push([ci, k]); }));
  let hidden = 0;
  while (hidden < (def.hidden || 0) && spots.length) {
    const [ci, k] = spots.splice(Math.floor(rand() * spots.length), 1)[0];
    const col = columns[ci];
    if (col[k - 1].hidden || (col[k + 1] && col[k + 1].hidden)) continue;
    col[k].hidden = true;
    hidden++;
  }
  const board = cloneBoard(base);
  board.slots = Array(padsFor(def)).fill(null);
  board.columns = columns;
  board.power = powerFor(def);
  revealLone(board);
  return { def, model, board, shooters: crew.length, hidden };
}

// Two short fingerprints of a level as dealt. levelShape is its puzzle: its sculpture (size and
// cubes, cell by cell), its crew in their lines and its pads. A player's stars and marks are kept
// against it (js/main.js), so new rules or a new shade of a colour keep them, and a new sculpture
// or new crew under the level's number do not. levelPrint adds the rules' version: a saved attempt
// carries it (js/main.js), so a save made before any of those changed is turned down instead of
// replayed onto a different puzzle. A new name, test band or shade of a colour (which only decides
// drawing) leaves both as they were.
const prints = new Map();
const hash = text => {
  let a = 0x811c9dc5, b = 0x9e3779b9;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 16777619);
    b = Math.imul(b ^ c, 2246822519) ^ (b >>> 13);
  }
  return `${(a >>> 0).toString(36)}.${(b >>> 0).toString(36)}.${text.length}`;
};
function fingerprints(n) {
  const L = buildLevel(n);
  if (!prints.has(L.def)) {
    const shape = [[L.model.sx, L.model.sy, L.model.sz], Array.from(L.model.cells).join(''),
      L.board.columns.map(col => col.map(s => [s.color, s.count, s.hidden ? 1 : 0])), L.board.slots.length];
    // The power-up is not the puzzle's shape (stars won on a level stay when only its power-up
    // changes), but it is in the print: a saved attempt may have used it.
    prints.set(L.def, { shape: hash(JSON.stringify(shape)), play: hash(JSON.stringify([RULES, FLIGHT, ...shape, L.board.power.kind])) });
  }
  return prints.get(L.def);
}
export const levelShape = n => fingerprints(n).shape;
export const levelPrint = n => fingerprints(n).play;

// The level as played. Built once per level line and kept, so a restart, the arrows and the
// tap after running out of room hand out a fresh copy instead of dealing it again.
const built = new Map();
export function buildLevel(n) {
  const def = LEVELS[n];
  if (!built.has(def)) built.set(def, dealLevel(def));
  const L = built.get(def);
  return { ...L, board: cloneBoard(L.board) };
}
