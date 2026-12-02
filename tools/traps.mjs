// The planned hard moments of a level (Work item 9nov): sends that look right, because the front
// crew member could shoot at once, but lose, though the level is still won by another send.
//
//   node tools/traps.mjs check            every level with `traps`: the solution still wins and
//                                         each trap still loses (the tests run the same check)
//   node tools/traps.mjs find 14          the traps along level 14's solution, as they are now
//   node tools/traps.mjs search birdcage --cols=4 --pads=4 --crew=40,70 --hidden=1 --mix=0.2
//        --flip=0.6 [--from=0 --tries=30]
//                                         deals the sculpture with those settings, deal after deal,
//                                         and prints each one whose solution has one to three
//                                         moments with a trap, written out as `lines` to copy
//                                         into js/levels.js; with --measure, only deals whose
//                                         planned line holds and fires within 30 s, and those
//                                         with traps measured as tools/difficulty.mjs does
//   node tools/traps.mjs design globe --cols=3 --pads=3 --crew=70,110 --hidden=1 --deal=4
//        [--seed=1 --steps=200]
//                                         starts from that deal and moves crew between and along
//                                         the lines, one change at a time, keeping a change that
//                                         leaves the level won with at least as many trap moments,
//                                         until one to three moments have a trap; then prints it
//                                         as `lines`, measured, like search --measure
//   node tools/traps.mjs design --level=6 [--seed=1 --steps=200 --tune --undos=0 --quick=60]
//                                         the same, starting from level 6's own lines; with
//                                         --tune it keeps going until rushing (the hasty greedy
//                                         player) wins no more than 6 points above waiting and the
//                                         greedy player is inside the level's band, by quick
//                                         looks of 120 plays each, then until the forecast
//                                         follower is inside the level's follow band and the
//                                         backtracking player's median undos are at most the
//                                         level's (or --undos), keeping one to three moments;
//                                         done only when the full measures pass as the level tests
//                                         want them, or it prints done: false and the misses.
//                                         Tuning counts strands first (tools/players.mjs strandOf:
//                                         none in the greedy plays, a person's, or along the line),
//                                         then the greedy band, then a person's `tries` and
//                                         `unaided`, then the curve; besides moving crew it moves
//                                         shots between two crew of one colour and mends the
//                                         strands it met. With --quick, a board the full measures
//                                         refuse is printed ({ step, full }) and the search goes on.
//                                         --power=pad and --pads=4 tune the level with another
//                                         power-up or number of pads (tools/apply-tune.mjs writes them)
//
// A trap [k, j]: after the first k sends of the solution (each followed by waiting until the pads
// stop, as the planning player plays), sending line j instead loses whatever comes after, and
// line j's front crew member has cubes of its colour on the outside, so it looks ready. The checks
// look with every hidden crew member known, so a trap loses even for a player who could see them.
import { pathToFileURL } from 'node:url';
import { LEVELS, buildLevel, dealLevel, modelFor, rng } from '../js/levels.js';
import { MODELS } from '../js/models.js';
import { cloneBoard, deploy, settle, revealLone } from '../js/logic.js';
import { plan, lineHolds, firingTime, greedyCheck, hastyCheck, forecastCheck, backtrackCheck, powerCheck, backtrackPowerCheck, greedyRate, hastyRate, measure, forecastFirst, backtrack, LAND,
  greedyMeasure, humanMeasure, humanMisses, lineStrands } from './players.mjs';

const BUDGET = 30000;

// The board with every hidden crew member shown.
function known(board) {
  const st = cloneBoard(board);
  st.columns.forEach(col => col.forEach(s => { s.hidden = false; }));
  return st;
}

// The board after the first k sends of `line`, waiting for the pads to stop after each; null when
// one of them cannot be sent (its line is empty, or no pad is free).
export function after(board, line, k) {
  const st = known(board);
  settle(st);
  for (let i = 0; i < k; i++) { if (!deploy(st, line[i])) return null; settle(st); }
  return st;
}

// Sending line j on settled board st loses: true when proved, false when it wins, null when the
// search ran out of budget.
export function loses(st, j, budget = BUDGET) {
  if (!st.columns[j].length) return null;
  const nx = cloneBoard(st);
  deploy(nx, j);
  settle(nx);
  const r = plan(nx, { budget });
  return r.win === false ? true : r.win ? false : null;
}

// Line j's front crew member looks ready on settled board st: cubes of its colour are on the outside.
export const tempting = (st, j) => st.columns[j].length > 0 && st.exposed[st.columns[j][0].color].size > 0;

// Every trap along `line` (a winning order of sends): [[k, j], ...].
export function findTraps(board, line, budget = BUDGET) {
  const out = [];
  for (let k = 0; k < line.length; k++) {
    const st = after(board, line, k);
    if (!st) throw new Error(`send ${k} of the line cannot happen`);
    for (let j = 0; j < st.columns.length; j++) {
      if (j === line[k] || !tempting(st, j)) continue;
      if (loses(st, j, budget) === true) out.push([k, j]);
    }
  }
  return out;
}

// The level's own check: its solution wins, and each of its traps is tempting and loses.
export function checkTraps(n) {
  const L = buildLevel(n), def = L.def, misses = [];
  const st = after(L.board, def.solution, def.solution.length);
  if (!st) return [`send ${def.solution.findIndex((_, i) => !after(L.board, def.solution, i + 1)) + 1} of the solution cannot happen`];
  if (st.cleared !== st.total) misses.push(`the solution leaves ${st.total - st.cleared} cubes`);
  for (const [k, j] of def.traps) {
    const at = after(L.board, def.solution, k);
    if (!at || !tempting(at, j)) misses.push(`trap [${k}, ${j}]: line ${j + 1}'s front crew member has nothing to shoot`);
    else if (loses(at, j) !== true) misses.push(`trap [${k}, ${j}]: sending line ${j + 1} does not lose`);
  }
  return misses;
}

// A board's lines as `lines` strings for js/levels.js.
export function linesOf(board, names) {
  return board.columns.map(col => col.map(s => `${s.hidden ? '?' : ''}${names[s.color]} ${s.count}`).join(', '));
}

// The commands run only when this file is run, not when the tests import checkTraps.
const main = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
// The command and its level or model are the words that are not flags; the flags may come anywhere.
const args = main ? process.argv.slice(2) : [];
const [cmd, arg] = args.filter(x => !x.startsWith('--'));
const opt = (name, dflt) => { const a = args.find(x => x.startsWith(`--${name}=`)); return a ? a.slice(name.length + 3) : dflt; };
// A level by its number (its index from 0), or a sculpture by its name; one that does not exist is refused by name.
const levelAt = s => { const n = Number(s) - 1; if (!LEVELS[n]) throw new Error(`there is no level ${s}: the levels are 1 to ${LEVELS.length}`); return n; };
const sculptureNamed = s => { if (!Object.hasOwn(MODELS, s)) throw new Error(`there is no sculpture ${s}: the sculptures are ${Object.keys(MODELS).join(', ')}`); return s; };
if (cmd === 'check') {
  let bad = 0;
  LEVELS.forEach((def, n) => {
    if (!def.traps) return;
    const misses = checkTraps(n);
    console.log(`${n + 1} ${def.name}: ${misses.length ? misses.join('; ') : `${def.traps.length} ${def.traps.length === 1 ? "trap holds" : "traps hold"}`}`);
    bad += misses.length;
  });
  process.exitCode = bad ? 1 : 0;
} else if (cmd === 'find') {
  const n = levelAt(arg), L = buildLevel(n);
  const line = L.def.solution || plan(L.board).line;
  console.log(JSON.stringify({ level: n + 1, solution: line, traps: line ? findTraps(L.board, line) : null }));
} else if (cmd === 'search') {
  const def = {
    name: arg, model: sculptureNamed(arg), cols: Number(opt('cols', 4)), pads: Number(opt('pads', 4)),
    crew: opt('crew', '40,70').split(',').map(Number), hidden: Number(opt('hidden', 0)),
    mix: Number(opt('mix', 0.2)), flip: Number(opt('flip', 0.6)),
  };
  const from = Number(opt('from', 0)), tries = Number(opt('tries', 30));
  const measure = args.includes('--measure');
  const names = modelFor(def).names;
  for (let deal = from; deal < from + tries; deal++) {
    const L = dealLevel({ ...def, deal });
    // With --measure, only a deal the level tests would take: the planning player's line holds with
    // the sends overlapping, and fires within 30 seconds; then, with one to three trap moments,
    // the measures tools/difficulty.mjs prints.
    const p = plan(L.board, measure ? { holds: line => lineHolds(L.board, line) } : { budget: 60000 });
    if (!p.win || (measure && !p.holds)) { console.log(JSON.stringify({ deal, win: p.win, holds: p.holds })); continue; }
    const fire = measure ? firingTime(L.board, p.line) : null;
    if (measure && !(fire <= 30)) { console.log(JSON.stringify({ deal, win: true, fire })); continue; }
    const traps = findTraps(L.board, p.line);
    const moments = new Set(traps.map(t => t[0])).size;
    const out = { deal, win: true, moments, traps, solution: p.line, lines: linesOf(L.board, names), pads: def.pads, crew: L.shooters, fire };
    if (measure && moments >= 1 && moments <= 3) {
      const fc = forecastCheck(L.board), back = backtrackCheck(L.board);
      Object.assign(out, { greedy: greedyCheck(L.board), hasty: hastyCheck(L.board), follow: fc.rate, undos: back.undos, backRate: back.rate });
    }
    console.log(JSON.stringify(out));
  }
} else if (cmd === 'design') {
  const level = opt('level', null) === null ? -1 : levelAt(opt('level'));
  const tune = args.includes('--tune');
  // --power=pad and --pads=4 try a level with another power-up or another number of pads (printed
  // with the result, for tools/apply-tune.mjs to write in).
  const over = level >= 0 ? { ...(opt('power', null) && { power: opt('power') }), ...(opt('pads', null) && { pads: Number(opt('pads')) }) } : {};
  // --without=unaided tunes a level as if it had no `unaided` band (printed as `without`), for a level
  // whose other bands should be met while that one is still out of reach: the level tests still check it.
  const without = opt('without', '').split(',').filter(Boolean);
  for (const k of without) over[k] = undefined;
  const def = level >= 0 ? { ...LEVELS[level], ...over } : {
    name: arg, model: sculptureNamed(arg), cols: Number(opt('cols', 3)), pads: Number(opt('pads', 3)),
    crew: opt('crew', '60,100').split(',').map(Number), hidden: Number(opt('hidden', 0)),
    mix: Number(opt('mix', 0.1)), flip: Number(opt('flip', 0.8)), deal: Number(opt('deal', 0)),
  };
  const rand = rng(Number(opt('seed', 1))), steps = Number(opt('steps', 200));
  // --quick=60 judges each change with 60 plays of each player (a third of that for the undo player)
  // instead of the level tests' own 120 (300 for greedy, done as 120 here), from the same seeds: much
  // faster on the big sculptures; the board it settles on is then measured in full, as the tests do.
  const quick = Number(opt('quick', 0));
  // --strands=N lets N strands by (tools/players.mjs strandOf); the level tests want none, so only a
  // check of the tuner's other stages on a board known to strand uses it.
  const strandsOk = Number(opt('strands', 0));
  const peopleFirst = opt('order', '') === 'people';
  const looks = quick ? {
    follow: b => measure(forecastFirst, b, 779, quick), power: b => measure((x, r) => forecastFirst(x, r, LAND, true), b, 779, quick),
    back: b => measure(backtrack, b, 781, Math.ceil(quick / 3)), backPower: b => measure((x, r) => backtrack(x, r, 50, LAND, true), b, 781, Math.ceil(quick / 3)),
  } : { follow: forecastCheck, power: powerCheck, back: backtrackCheck, backPower: backtrackPowerCheck };
  const names = modelFor(def).names;
  const L0 = level >= 0 ? (Object.keys(over).length ? dealLevel(def) : buildLevel(level)) : dealLevel(def);
  // The lines as plain crew, and the board they make.
  let cols = L0.board.columns.map(col => col.map(s => ({ color: s.color, count: s.count, hidden: s.hidden })));
  const boardOf = cs => {
    const st = cloneBoard(L0.board);
    let id = 0;
    st.columns = cs.map((col, ci) => col.map(s => ({ id: id++, color: s.color, count: s.count, hidden: s.hidden, home: ci })));
    revealLone(st);
    return st;
  };
  const playable = cs => cs.every(col => col.length && !col[0].hidden && col.every((s, k) => !(s.hidden && col[k - 1]?.hidden)));
  // A change is judged by its trap moments first, then by how close a tempting send comes to one:
  // how many pads it leaves taken once the pads stop, and how many shots are left parked on them.
  const STRANDS = 5000; // the stage of the tuning score that counts strands (judge() below)
  // The strands the greedy and a person's quick looks meet on the best board so far: a change that
  // meets more cannot do better, so tuning turns it down before the slow planning and trap search.
  let bar = Infinity;
  const judge = cs => {
    const st = boardOf(cs);
    let pre = null;
    if (tune) {
      const glog = { strands: 0, list: [] };
      const g = greedyRate(st, rng(1777), quick || 120, glog);
      const hu = humanMeasure(st, { power: true, plays: quick || 120 }), hn = humanMeasure(st, { power: false, plays: quick || 120 });
      pre = { g, glog, hu, hn, strands: glog.strands + hu.strands + hn.strands };
      if (pre.strands > bar) return { score: -1, pre };
    }
    // Tuning plans as the level tests do, for a line that also wins with the sends overlapping.
    const p = plan(st, tune ? { holds: line => lineHolds(st, line) } : { budget: 60000 });
    if (!p.win) return { score: -1, pre };
    const traps = [];
    let near = 0;
    for (let k = 0; k < p.line.length; k++) {
      const at = after(st, p.line, k);
      for (let j = 0; j < at.columns.length; j++) {
        if (j === p.line[k] || !tempting(at, j)) continue;
        const nx = cloneBoard(at);
        deploy(nx, j);
        settle(nx);
        const taken = nx.slots.filter(Boolean);
        near = Math.max(near, taken.length + taken.reduce((a, s) => a + s.count, 0) / 1000);
        if (taken.length && loses(at, j, 20000) === true) traps.push([k, j]);
      }
    }
    const moments = new Set(traps.map(t => t[0])).size;
    const r = { score: (moments > 3 ? 3 - moments / 10 : moments) * 10 + near, moments, traps, line: p.line, st };
    // Tuning: with its moments in place, a change is judged by how far rushing wins above waiting
    // and the greedy player sits outside the level's band (quick looks; the full measures follow),
    // 3 points inside it except at 0 or 100, as tools/pick-deals.mjs keeps it; and a win every time
    // misses where the level tests want a loss sometimes (greedy from level 4, rushing from level 2,
    // as tools/pick-deals.mjs refuses rushing at 100). With those in place, a level's forecast
    // follower is judged against its follow band (2 points inside it except at 0 or 100), and
    // then the backtracking player's median undos against the level's `undos`, or
    // --undos= when the curve needs fewer; both by the level tests' own measures. Each stage counts
    // only once the one before it is met, and a miss counts a ten-thousandth of a point, so a board
    // with its moments in place still ranks above every board without them.
    // A line that does not hold, or takes over 30 s to fire, misses most of all. The firing time and
    // the follower's and undo player's measures are kept on the result, for the end not to run them again.
    if (tune && moments >= 1 && moments <= 3 && (!p.holds || !((r.fire = firingTime(st, p.line)) <= 30))) r.score = 40 - 0.9; // below every stage: a line the level tests refuse
    else if (tune && moments >= 1 && moments <= 3) {
      // The greedy plays and a person's, with the power-up and without (tools/players.mjs human), as
      // looked at first: for the strands they meet and for the level's `tries` and `unaided` bands.
      const { g, glog, hu, hn } = pre, h = hastyRate(st, rng(1778), quick || 120);
      r.hu = hu; r.hn = hn;
      const line = lineStrands(st, p.line);
      // The no-stranding rule first (tools/players.mjs strandOf): no send strands a crew member,
      // along the planning player's line, in the greedy plays or in a person's. The strands met are
      // kept for the next change to mend (mend() below).
      const strands = line.length + glog.strands + hu.strands + hn.strands;
      r.strandList = [...line, ...glog.list, ...hu.list, ...hn.list];
      r.pre = pre;
      const [lo, hi] = def.greedy || [0, 100];
      r.quick = { strands, greedy: g, hasty: h, tries: hu.tries, first: hu.first, unaided: hn.rate };
      // Each stage counts only once the one before it is met, and ranks below it: strands (STRANDS
      // and up), then the greedy band and rushing (3000 and up), then a person's bands (2000 and up),
      // then the follower (1000 and up), the follower without the power-up (500 and up), the undos.
      const gmiss = Math.max(0, h - g - 6) + (lo > 0 ? Math.max(0, lo + 3 - g) : 0) + (hi < 100 ? Math.max(0, g - hi + 3) : 0)
        + (level >= 3 ? Math.max(0, g - 99) : 0) + (level >= 1 ? Math.max(0, h - 99) : 0);
      // A person's bands (tools/players.mjs humanMisses, 3 points inside their edges).
      const hm = (!gmiss || peopleFirst) && humanMisses(def, hu, hn, 3).miss;
      // --order=people ranks a person's bands above the greedy band: for a level whose hardest
      // band is a person's (the unaided band of a level built around its power-up).
      if (strands > strandsOk) r.miss = STRANDS + strands;
      else if (peopleFirst && hm) r.miss = 3000 + Math.min(hm, 999);
      else if (gmiss) r.miss = (peopleFirst ? 2000 : 3000) + Math.min(gmiss, 999);
      else if (hm) r.miss = 2000 + Math.min(hm, 999);
      // On a level built around its power-up (`needs`), the follower and the undo player use it, and
      // then the follower who never uses it must win at most the level's `bare` band (2 points inside).
      else if (def.follow) {
        const f = r.quick.follow = (r.fc = def.needs ? looks.power(st) : looks.follow(st)).rate, [flo, fhi] = def.follow;
        r.miss = (flo > 0 ? Math.max(0, flo + 2 - f) : 0) + (fhi < 100 ? Math.max(0, f - fhi + 2) : 0);
        if (r.miss) r.miss += 1000;
        else if (def.needs && (r.quick.bare = (r.bare = looks.follow(st)).rate) > def.bare[1] - 2) r.miss = 500 + r.quick.bare - def.bare[1] + 2;
        else {
          const u = r.quick.undos = (r.back = def.needs ? looks.backPower(st) : looks.back(st)).undos;
          r.miss = u === null ? 100 : Math.max(0, u - Number(opt('undos', def.undos)));
        }
      } else r.miss = 0;
      r.score = 40 - r.miss / 10000;
    }
    return r;
  };
  const settled = b => b.moments >= 1 && b.moments <= 3 && (!tune || b.miss === 0);
  let best = judge(cols);
  // Past the strands (none met), any strand turns a change down; while strands are what the search
  // works on, more than the best's.
  const setBar = () => { bar = !tune || !best.pre || strandsOk || best.miss === undefined ? Infinity : best.miss >= STRANDS ? best.pre.strands : 0; };
  setBar();
  // The crew of one colour, as [line, place] pairs.
  const ofColour = (cs, c) => cs.flatMap((col, ci) => col.map((s, k) => (s.color === c ? [ci, k] : null)).filter(Boolean));
  // Moves n shots from one crew member to another of the same colour (each keeps at least one), so
  // the colour still adds up to its cubes.
  const shift = (cs, [a, i], [b, j], n) => { n = Math.min(n, cs[a][i].count - 1); if (n > 0) { cs[a][i].count -= n; cs[b][j].count += n; } return n > 0; };
  // Mends a strand the last best board met ({ color, held, shown, left }, tools/players.mjs strandOf):
  // the crew member of that colour and number either gives away what it could not reach, so it
  // finishes on what showed, or takes on enough that what showed is at most three quarters of it.
  const mend = (cs, x) => {
    const same = ofColour(cs, x.color), me = same.find(([ci, k]) => cs[ci][k].count === x.held);
    if (!me) return false;
    const others = same.filter(q => q !== me);
    if (!others.length) { // the colour's only crew member: it splits in two, the new one at a random place
      if (cs.flat().length >= 30 || x.shown < 1) return false;
      const [ci, k] = me, part = { ...cs[ci][k], count: x.held - x.shown, hidden: false };
      cs[ci][k].count = x.shown;
      const to = Math.floor(rand() * cs.length);
      cs[to].splice(1 + Math.floor(rand() * cs[to].length), 0, part);
      return true;
    }
    const o = others[Math.floor(rand() * others.length)];
    if (rand() < 0.5) return shift(cs, me, o, x.held - x.shown + Math.floor(rand() * 3));
    return shift(cs, o, me, Math.ceil(x.shown / 0.75) - x.held + 1 + Math.floor(rand() * 3));
  };
  // The board the search settles on, measured in full as the level tests measure it: { out, misses }.
  const full = (best0 = best) => {
    const best = best0, st = best.st;
    // Tuning settles only on a line that holds and fires within 30 s, and on a level with its follower
    // and undos measured, all on this board with fixed seeds as it was judged: those are not run again.
    const holds = tune || lineHolds(st, best.line), fire = tune ? best.fire : firingTime(st, best.line);
    // Done only for a line the level tests take: it holds with the sends overlapping, and fires within 30 s.
    if (!holds || !(fire <= 30)) return { out: { done: false, moments: best.moments, holds, fire }, misses: ['the line does not hold'] };
    const kept = !quick; // measures made with fewer plays (--quick) are made again in full
    // A person's measures and the strands first, in full as the level tests take them: a board that
    // strands is refused before the slower measures.
    const gm = greedyMeasure(st), greedy = gm.rate;
    const hu = (kept && best.hu) || humanMeasure(st, { power: true }), hn = (kept && best.hn) || humanMeasure(st, { power: false });
    const lineS = lineStrands(st, best.line), strands = lineS.length + gm.strands + hu.strands + hn.strands;
    const strandList = [...lineS, ...gm.list, ...hu.list, ...hn.list];
    if (tune && strands > strandsOk) return { misses: [`${strands} sends strand a crew member`], strandList, out: { done: false, misses: [`${strands} sends strand a crew member`], moments: best.moments, strands, greedy } };
    const fc = (kept && best.fc) || (def.needs ? powerCheck(st) : forecastCheck(st)), back = (kept && best.back) || (def.needs ? backtrackPowerCheck(st) : backtrackCheck(st)), hasty = hastyCheck(st);
    const people = humanMisses(def, hu, hn);
    const bare = def.needs ? ((kept && best.bare) || forecastCheck(st)).rate : null;
    // Tuned, done only when the full measures pass the level tests too, which the quick looks only estimate.
    const [lo, hi] = def.greedy || [0, 100], undos = Number(opt('undos', def.undos));
    const misses = !tune ? [] : [
      (greedy < lo || greedy > hi) && `greedy wins ${greedy}%, outside ${lo}-${hi}%`,
      level >= 3 && greedy === 100 && 'greedy wins every time',
      hasty > greedy + 10 && `rushing wins ${hasty}%, more than 10 points over waiting`,
      level >= 1 && hasty === 100 && 'rushing wins every time',
      def.follow && (fc.rate < def.follow[0] || fc.rate > def.follow[1]) && `the forecast follower wins ${fc.rate}%, outside ${def.follow.join('-')}%`,
      def.follow && (back.undos === null || back.undos > undos) && `the backtracking player's median is ${back.undos ?? 'no win'} undos, more than ${undos}`,
      back.rate < fc.rate && 'undo makes the forecast follower worse',
      def.needs && bare > def.bare[1] && `without the power-up the forecast follower wins ${bare}%, over ${def.bare[1]}%`,
      strands > strandsOk && `${strands} sends strand a crew member`,
      ...people.text,
    ].filter(Boolean);
    return { misses, strandList, out: { done: !misses.length, ...misses.length && { misses }, moments: best.moments, traps: best.traps, solution: best.line, lines: linesOf(st, names), pads: def.pads, power: def.power, crew: st.columns.flat().length, holds, fire,
      greedy, hasty, follow: fc.rate, undos: back.undos, backRate: back.rate, ...(def.needs && { bare }), strands, tries: hu.tries, first: hu.first, within3: hu.within[3], unaided: hn.rate, ...(without.length && { without }) } };
  };
  let result = null;
  // How far a board the full measures refused is from done: its strands first, then its other misses.
  const fullMiss = fr => (fr.out.strands ?? 0) * 100 + fr.misses.length;
  // A board the full measures refused stays the best, with what they found, and its strands are the
  // next changes' to mend.
  const refused = (b, fr, step) => {
    console.log(JSON.stringify({ step, full: fr.out }));
    b.miss = 1; b.score = 40 - 1 / 10000; b.full = fullMiss(fr);
    if (fr.strandList.length) { b.strandList = fr.strandList; b.fullStrands = true; }
  };
  for (let step = 0; step < steps || (step === steps && settled(best) && best.full === undefined); step++) {
    // Settled by the quick looks: measured in full. Tuning with --quick does not stop on a board the
    // full measures refuse: it searches on from it, and a change the quick looks pass is measured in
    // full too and kept only when the full measures find it no further from done.
    if (settled(best) && best.full === undefined) {
      result = full();
      if (!result.misses.length || !tune || !quick) break;
      refused(best, result, step);
    }
    if (step >= steps) break;
    const next = cols.map(col => col.map(s => ({ ...s })));
    const at = () => { const ci = Math.floor(rand() * next.length); return [ci, Math.floor(rand() * next[ci].length)]; };
    const [a, i] = at(), [b, j] = at();
    const kind = rand();
    // Tuning also changes the crew's numbers: a strand met last time mended, or some shots moved
    // between two crew of one colour (a few, mostly; up to half now and then). While strands are what
    // the search works on, mostly the first.
    const mending = best.miss >= STRANDS || best.fullStrands, [m1, m2] = mending ? [0.6, 0.8] : [0.1, 0.35];
    if (tune && kind < m1 && best.strandList && best.strandList.length) { if (!mend(next, best.strandList[Math.floor(rand() * best.strandList.length)])) continue; }
    else if (tune && kind < m2) {
      const same = ofColour(next, next[a][i].color).filter(([ci, k]) => ci !== a || k !== i);
      if (!same.length || !shift(next, [a, i], same[Math.floor(rand() * same.length)], Math.max(1, Math.ceil(next[a][i].count * 0.5 * rand() ** 2)))) continue;
    } else if (tune && kind < m2 + 0.08) {
      // Two crew of one colour become one, carrying both counts (bigger crew wait longer on a pad).
      const same = ofColour(next, next[a][i].color).filter(([ci, k]) => ci !== a || k !== i);
      if (!same.length || next[a][i].hidden) continue; // a "?" stays: the level keeps its number of them
      const [c2, k2] = same[Math.floor(rand() * same.length)];
      next[c2][k2].count += next[a][i].count;
      next[a].splice(i, 1);
    } else if (tune && kind < m2 + 0.12) {
      // One crew member splits in two, the second part at a random place (at most 30 crew in all).
      const s0 = next[a][i];
      if (s0.count < 2 || next.flat().length >= 30) continue;
      const cut = 1 + Math.floor(rand() * (s0.count - 1));
      s0.count -= cut;
      next[b].splice(Math.floor(rand() * (next[b].length + 1)), 0, { color: s0.color, count: cut, hidden: false });
    } else if (rand() < 0.5) [next[a][i], next[b][j]] = [next[b][j], next[a][i]]; // two crew swap places
    else { const [s] = next[a].splice(i, 1); next[b].splice(Math.floor(rand() * (next[b].length + 1)), 0, s); } // one moves to another place
    if (!playable(next) || JSON.stringify(next) === JSON.stringify(cols)) continue;
    const r = judge(next);
    if (r.score < best.score) continue;
    if (best.full !== undefined && settled(r)) {
      const fr = full(r);
      if (fr.misses.length) {
        if (fullMiss(fr) > best.full) continue;
        refused(r, fr, step);
      } else result = fr;
    }
    cols = next; best = r; setBar();
    console.log(JSON.stringify({ step, moments: r.moments, score: r.score, quick: r.quick, lines: r.st && linesOf(r.st, names) }));
    if (result && !result.misses.length) break;
  }
  if (!result) { console.log(JSON.stringify({ done: false, moments: best.moments, quick: best.quick })); process.exit(1); }
  console.log(JSON.stringify(result.out));
  if (result.misses.length) process.exit(1);
}
