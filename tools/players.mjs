// Test players for measuring a level, using the same rules and ticks as the game (js/logic.js).
// The sculpture turns on its own in every one of them (the board's st.spin), so a crew member
// whose colour is round the back waits for it, as in the game.
// greedy and plan wait for the pads to stop before each send; playLine, hastyGreedy and
// hastyForecast (below) send while shots are still in the air, with the game's landing pause and
// the game's own clock (pace() in js/logic.js: a tick runs FAST, four, times as fast while there
// is nothing to send), as a quick player does.
//
// greedy: sends the front of any line whose colour can be hit right now, picked at random
//   among those; when none can be hit, any front at random. This is "send whatever can shoot".
//   Its win rate over many plays is how hard a level is for a player who does not plan.
// plan: a real search over which line to send next (depth-first, best-looking send first,
//   remembering boards it has already judged). It knows only what the player can find on the
//   screen: every crew member in every line (a tap behind the front of a line shows the whole
//   line, js/main.js preview()), and of a "?" only which crew the "?"s are among (the preview
//   lists them), never which is where: when a send turns a "?" into the front of its line, the
//   plan has to win whichever of the still-hidden crew it turns out to be. So a level it wins
//   never needs a guess about a "?". It does see inside the sculpture, which the screen shows
//   only through the forecast on each front (js/logic.js forecast()).
// forecastFirst, hastyForecast and backtrack (further down) play by that forecast, the way a
// player who reads it does: they measure how much of a level the forecast plays for you. Each
// level gives one power-up (js/logic.js usePower): these players never use it, unless asked to
// (forecastFirst and backtrack with `power`: the player who uses it well, rescue() and swapFor()).
// The planning player uses it only when asked (plan's `power` option): a level's own test asks it
// to win without, so no level is ever impossible without its power-up.
import { cloneBoard, deploy, settle, isWon, freeSlot, tickGame, isJammed, busy, forecast, fates, pace, removeCube, canPower, usePower, STALL, FAST, TICK_RATE } from '../js/logic.js';
import { rng } from '../js/levels.js';

// The game's landing pause (LAND in js/main.js) in ticks, and the gaps a quick player leaves
// between two taps, in milliseconds.
export const LAND = 5;
export const GAPS = [0, 150, 300, 600];
export const HASTY_GAP = 150; // the hasty players tap every 150 ms

// The game's clock for the timed players, as js/main.js tick() keeps it. Time is kept in steps of
// 1/(TICK_RATE x FAST) of a second (a hundred-and-eightieth while the ticks run 45 a second and FAST
// is 4): a tick at normal speed takes FAST of them, sped up one (pace() in js/logic.js, asked as the
// game asks it; the players' taps are instant, so no finger is ever down). A tap lands at its real
// time, between two ticks when that is when it falls, and the tick under way keeps the part of it
// already run, as in the game: 100 ms after a tap on a tick is 4.5 ticks at normal speed, so the next
// tap comes after the fourth tick, the one after that after the ninth. A tap and a tick due at the
// same moment: the tick goes first. The players tap at a person's pace, in milliseconds (GAPS), so
// when the ticks sped up (2dec) the same taps came more ticks apart.
const PER_S = TICK_RATE * FAST; // clock steps a second
const units = ms => (ms * PER_S) / 1000;

// Plays a board on the game's clock, with the game's ticks and landing pause, without waiting for
// the pads to stop: once `gap` ms have passed since the last tap and a pad is free, it asks
// `choose(st)` for a line to send (-1: none now) and sends it at once; when nothing is chosen it
// asks again just after the next tick, or, `patient`, `gap` ms later (a player reading the
// forecast looks again at the same pace it taps). It ends when the board is won or out of room, or
// when nothing is chosen and nothing moves. { win, sends, seconds, ticks } (seconds of the game's
// clock, and rule ticks, until it ended).
export function onClock(board, gap, choose, land = LAND, patient = false) {
  const st = cloneBoard(board);
  const g = units(gap);
  let sends = 0, t = 0;
  let ask = 0;  // when the player may tap (or look) next
  let part = 0; // how much of the tick under way has run, of its FAST steps at normal speed
  let quiet = 0; // ticks since a shot last left or landed (a whole turn of that: nothing will change)
  const end = win => ({ win, sends, seconds: t / PER_S, ticks: st.tick });
  for (;;) {
    if (isWon(st)) return end(true);
    if (isJammed(st)) return end(false);
    const speed = pace(st);
    const due = t + (FAST - part) / speed; // when the next tick runs
    if (t >= ask && freeSlot(st) >= 0) {
      const ci = choose(st);
      if (ci !== null && typeof ci === 'object') { // a power-up used (a planned line's { power: arg })
        if (!usePower(st, ci.power)) return end(false);
        ask = t + g;
        continue;
      }
      if (ci >= 0) {
        if (!deploy(st, ci, land)) return end(false);
        sends++;
        ask = t + g;
        continue;
      }
      if (!busy(st)) return end(false); // nothing to send and nothing moving: nothing will change
      ask = patient && g > 0 ? t + g : due;
    }
    if (ask < due && freeSlot(st) >= 0) { part += (ask - t) * speed; t = ask; continue; } // the tap falls before the next tick
    const r = tickGame(st);
    t = due; part = 0;
    if (r.shots.length || r.landed.length) quiet = 0;
    else if (++quiet > 2 * STALL) return end(false);
  }
}

// Plays `line` (which line to send, in order) on the game's clock: each send goes `gap` ms after
// the one before, or as soon as a pad is free after that. True when it wins. A deal whose winning
// line loses at one of GAPS needs the player to wait at the right moments, which the screen does
// not ask for.
export function playLine(board, line, gap, land = LAND) {
  let k = 0;
  return onClock(board, gap, () => (k < line.length ? line[k++] : -1), land).win;
}

// greedy in a hurry: every `gap` ms it sends a front whose colour can be hit right now (at
// random among those) into a free pad, with shots still in the air and crew still landing; only
// when nothing moves and nothing can be hit does it send any front. This is a player who taps
// whatever is ready as fast as it lights up.
export function hastyGreedy(board, rand, gap = HASTY_GAP, land = LAND) {
  return onClock(board, gap, st => {
    const fronts = [];
    st.columns.forEach((c, i) => { if (c.length) fronts.push(i); });
    const open = fronts.filter(i => st.exposed[st.columns[i][0].color].size > 0);
    const pick = open.length ? open : busy(st) ? [] : fronts;
    return pick.length ? pick[Math.floor(rand() * pick.length)] : -1;
  }, land).win;
}

export function hastyRate(board, rand, plays = 200) {
  let wins = 0;
  for (let k = 0; k < plays; k++) wins += hastyGreedy(board, rand);
  return Math.round((100 * wins) / plays);
}

// With `log`, it counts the sends that strand a crew member (strandOf(), the no-stranding rule) in log.strands.
export function greedy(board, rand, log = null) {
  const st = settle(cloneBoard(board));
  for (;;) {
    if (isWon(st)) return true;
    if (freeSlot(st) < 0) return false; // every pad full and none can fire: out of room
    const fronts = [];
    st.columns.forEach((c, i) => { if (c.length) fronts.push(i); });
    if (!fronts.length) return false;
    const open = fronts.filter(i => st.exposed[st.columns[i][0].color].size > 0);
    const pick = open.length ? open : fronts;
    const s = sendAndSettle(st, pick[Math.floor(rand() * pick.length)]);
    if (log && s) { log.strands++; if (log.list && log.list.length < 20) log.list.push(s); }
  }
}

export function greedyRate(board, rand, plays = 200, log = null) {
  let wins = 0;
  for (let k = 0; k < plays; k++) wins += greedy(board, rand, log);
  return Math.round((100 * wins) / plays);
}

// The measure the tests and tools/pick-deals.mjs both use: 300 greedy plays from a fixed seed,
// so a level's rate is the same number wherever it is measured.
export const GREEDY_PLAYS = 300;
export const greedyCheck = board => greedyRate(board, rng(777), GREEDY_PLAYS);
// The same plays, with the crew they strand: { rate, strands }.
export function greedyMeasure(board) {
  const log = { strands: 0, list: [] };
  return { rate: greedyRate(board, rng(777), GREEDY_PLAYS, log), strands: log.strands, list: log.list };
}
export const hastyCheck = board => hastyRate(board, rng(778), GREEDY_PLAYS);

// True when the planning player's winning line also wins at every gap in GAPS.
export const lineHolds = (board, line) => GAPS.every(gap => playLine(board, line, gap));

// ---------- players who follow the forecast (js/logic.js forecast()) ----------
// The order such a player tries the fronts in: those forecast to finish and strand nobody (a tick),
// in random order; then those that leave crew parked but finish or are ready, fewest crew left
// parked first (the sent one if it parks, and those it strands), then fewest shots left with them;
// then the rest, in random order. A front already tried from this board (`skip`) is left out. The
// forecast is what the screen shows: on levels 1 to 3 always, from level 4 a press and hold away
// once the player has learned the hold (js/main.js marksShown()).
export function byForecast(st, rand, land = LAND, skip = null) {
  // The forecasts hold while the board does: kept on it until a shot leaves or lands, a crew member
  // is sent or lands, or (with shots in the air) the next tick. A player asked again while it waits
  // for a side to come round does not work them out again.
  let key = `${st.rev}|${st.columns.map(c => c.length).join()}|${st.slots.map(s => (s ? `${s.id}.${s.count}.${s.land | 0}` : '_')).join()}`;
  if (st.flying.length || st.slots.some(s => s && s.land > 0)) key += `@${st.tick}`;
  if (!st._fc || st._fc.key !== key) st._fc = { key, base: st.slots.some(Boolean) ? fates(st) : new Map(), seen: new Map() };
  const base = st._fc.base; // where the crew on the pads are going
  const seen = st._fc.seen; // crew of the same colour and number fare the same
  const ticks = [], others = [], rest = [];
  st.columns.forEach((c, ci) => {
    if (!c.length || (skip && skip.has(ci))) return;
    const k = `${c[0].color}:${c[0].count}`;
    if (!seen.has(k)) seen.set(k, forecast(st, ci, land, base));
    const f = seen.get(k);
    if (f && f.finishes && !f.strands.length) ticks.push(ci);
    else if (f && (f.finishes || st.exposed[c[0].color].size)) {
      const parked = (f.finishes ? 0 : 1) + f.strands.length;
      const left = (f.finishes ? 0 : f.left) + f.strands.reduce((n, s) => n + s.left, 0);
      others.push([parked, left, rand(), ci]);
    } else rest.push(ci);
  });
  const shuffle = a => { for (let k = a.length - 1; k > 0; k--) { const j = Math.floor(rand() * (k + 1)); [a[k], a[j]] = [a[j], a[k]]; } return a; };
  return { ticks: shuffle(ticks), others: others.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]).map(p => p[3]), rest: shuffle(rest) };
}
const order = o => [...o.ticks, ...o.others, ...o.rest];

// Waits for the pads to stop, then sends by the forecast: a clean tick if there is one, else the
// front that leaves the least parked, else any front. Never undoes. { win, sends, used }. With
// `power`, it uses the level's power-up well: a pad or a lift when it runs out of room (rescue()),
// a swap when no front shows a tick but one would after the swap (swapFor()).
export function forecastFirst(board, rand, land = LAND, power = false) {
  const st = cloneBoard(board);
  let sends = 0, used = false;
  for (;;) {
    settle(st);
    if (isWon(st)) return { win: true, sends, used };
    if (isJammed(st)) {
      if (power && rescue(st)) { used = true; continue; }
      return { win: false, sends, used };
    }
    const o = byForecast(st, rand, land);
    const sw = power && !o.ticks.length ? swapFor(st, land) : -1;
    if (sw >= 0) { usePower(st, sw); used = true; deploy(st, sw, land); }
    else deploy(st, order(o)[0], land);
    sends++;
  }
}

// Out of room, a pad or a lift gets a player going again: one more pad, or the crew member on a pad
// with the most shots left back to its line. Used only while there is crew in a line to send (with
// every line empty, more room changes nothing). True when it used it.
export function rescue(st) {
  const p = st.power;
  if (!p || !(p.left > 0) || !st.columns.some(c => c.length)) return false;
  if (p.kind === 'pad') return !!usePower(st, -1);
  if (p.kind === 'lift') {
    let best = -1;
    st.slots.forEach((s, i) => { if (s && (best < 0 || s.count > st.slots[best].count)) best = i; });
    return best >= 0 && !!usePower(st, best);
  }
  return false;
}

// A swap that makes a tick: the first line whose crew member second in line, swapped to the front,
// is forecast to finish and strand nobody (a "?" second in line is not looked at: the player cannot
// see who it is). -1 when there is none or no swap to use.
export function swapFor(st, land = LAND) {
  if (!st.power || st.power.kind !== 'swap' || !(st.power.left > 0) || freeSlot(st) < 0) return -1;
  let base = null;
  for (let ci = 0; ci < st.columns.length; ci++) {
    const col = st.columns[ci];
    if (col.length < 2 || col[1].hidden || !canPower(st, ci)) continue;
    const sim = cloneBoard(st);
    usePower(sim, ci);
    if (!base) base = st.slots.some(Boolean) ? fates(st) : new Map();
    const f = forecast(sim, ci, land, base);
    if (f && f.finishes && !f.strands.length) return ci;
  }
  return -1;
}

// The same player in a hurry, on the game's clock: every `gap` ms, with shots in the air, it looks
// at the forecasts and sends a front forecast to finish and strand nobody into a free pad; only
// when none is and nothing moves does it send the best of the rest. Never undoes. { win, sends }.
export function hastyForecast(board, rand, gap = HASTY_GAP, land = LAND) {
  return onClock(board, gap, st => {
    const o = byForecast(st, rand, land);
    return (o.ticks.length ? o.ticks[0] : busy(st) ? -1 : order(o)[0]) ?? -1;
  }, land, true);
}

// The forecast-first player with undo: when it runs out of room it takes back its last send and
// tries the next front in its order from that board; when every front from a board has been tried
// it takes back the send before, and it never tries a board it already lost from again. It gives up
// after `cap` undos. { win, sends (every send, those taken back too), undos }.
export function backtrack(board, rand, cap = 50, land = LAND, power = false) {
  const keyOf = st => {
    let k = `${st.h1},${st.h2}|`;
    for (const c of st.columns) k += `${c.length}.${c.length ? c[0].id : ''},`;
    for (const s of st.slots) k += s ? `${s.id}.${s.count},` : '_,';
    return k + (st.power ? st.power.left : '');
  };
  const lost = new Set();
  const path = [];
  let cur = { st: settle(cloneBoard(board)), tried: new Set() };
  let sends = 0, undos = 0;
  for (;;) {
    const st = cur.st;
    if (isWon(st)) return { win: true, sends, undos };
    let ci;
    if (!isJammed(st) && !lost.has(keyOf(st))) ci = order(byForecast(st, rand, land, cur.tried))[0];
    // With `power`, the power-up is one more move from a board where nothing else is left to try:
    // a pad or a lift (rescue()), or a swap that makes a tick (swapFor()), sending the swapped front.
    if (ci === undefined && power && !cur.tried.has('power') && st.power && st.power.left > 0 && !isWon(st)) {
      cur.tried.add('power');
      const nx = cloneBoard(st);
      const sw = swapFor(nx, land);
      const ok = sw >= 0 ? (usePower(nx, sw), !!deploy(nx, sw, land)) : rescue(nx);
      if (ok) {
        settle(nx);
        sends++;
        path.push(cur);
        cur = { st: nx, tried: new Set() };
        continue;
      }
    }
    if (ci === undefined) {
      lost.add(keyOf(st));
      if (!path.length || undos >= cap) return { win: false, sends, undos };
      cur = path.pop();
      undos++;
      continue;
    }
    cur.tried.add(ci);
    const nx = cloneBoard(st);
    deploy(nx, ci, land);
    settle(nx);
    sends++;
    path.push(cur);
    cur = { st: nx, tried: new Set() };
  }
}

// ---------- the no-stranding rule (Work item 14nov) ----------
// A crew member is never left waiting for a few cubes hidden behind others while most of what it
// carries shows (Chris, November 27th: he can see "more than 70 or 80" of a colour but not whether
// there are 100, and "just leaving one hidden is really ... kind of cruel"). Put exactly: when a
// crew member is sent, what shows of its colour is the cubes of that colour on the outside of the
// sculpture that no shot has taken (the turning sculpture brings each round to the screen), less
// what the crew of that colour already on the pads hold, as they will take those first. If that is
// more than three quarters of what the crew member carries, it must finish: once the pads stop, it
// is not still waiting on its pad. So a crew member that is left waiting showed at most three
// quarters of its count when it was sent, a shortfall of a quarter or more, which a person who
// counts about 15% off sees (HUMAN_SIGMA below). A crew member that showed less may fire more than it
// showed (its own shots open its colour further in) and wait with only a little left: the screen
// told the player it would not finish, so nothing was hidden from them. strandOf() judges one send;
// the players below count the sends that break the rule, and a level's check wants none in any play.
export const STRAND_SHOWN = 0.75;
// What shows of the colour of line ci's front, for it: on the outside and untaken, less what crew of
// that colour on the pads hold. { id, color, held, shown }, or null for an empty line.
export function sendShows(st, ci) {
  const s = st.columns[ci] && st.columns[ci][0];
  if (!s) return null;
  let onPads = 0;
  for (const p of st.slots) if (p && p.color === s.color) onPads += p.count;
  return { id: s.id, color: s.color, held: s.count, shown: Math.max(0, st.exposed[s.color].size - onPads) };
}
// The send `before` (sendShows() just before it) broke the rule, judged once the pads have stopped
// on st: { id, color, held, shown, left }, or null when it did not.
export function strandOf(st, before) {
  if (!before || !(before.shown > STRAND_SHOWN * before.held)) return null;
  const s = st.slots.find(x => x && x.id === before.id);
  return s && s.count > 0 ? { ...before, left: s.count } : null;
}
// Sends line ci on a settled board and lets the pads stop. The send's strand, or null (and false
// when it could not be sent).
function sendAndSettle(st, ci, land = 0) {
  const before = sendShows(st, ci);
  if (!deploy(st, ci, land)) return false;
  settle(st);
  return strandOf(st, before);
}

// Every strand along a line of sends (the planning player's line, or a level's solution), waiting
// for the pads to stop after each, with the hidden crew as dealt: [{ at, id, color, held, shown, left }].
export function lineStrands(board, line) {
  const st = settle(cloneBoard(board));
  const out = [];
  for (let k = 0; k < line.length; k++) {
    const m = line[k];
    if (m !== null && typeof m === 'object') { if (!usePower(st, m.power)) break; settle(st); continue; }
    const s = sendAndSettle(st, m);
    if (s === false) break;
    if (s) out.push({ at: k, ...s });
  }
  return out;
}

// ---------- a person: plays by what shows, counts about 15% off, remembers imperfectly ----------
// The test player most like Chris playing on his phone (Work item 14nov, November 27th). It sees
// only what the screen shows: each line's front crew member and its number, the crew on the pads and
// theirs, and the cubes of each colour on the outside of the turning sculpture, never what is inside
// and never the forecast. It cannot count those cubes exactly: it judges how many of a colour show
// about 15% off (a log-normal guess, HUMAN_SIGMA), so 70 showing against a crew member of 100 it gets
// right nearly always (about 1 in 100 wrong) and 70 against 80 wrong about 1 time in 5.
//
// Each choice, with the pads stopped: of the fronts whose colour shows, it sends the one whose guessed
// count of its colour (less what crew of that colour on the pads will take) is the most for what it
// carries, so a front that looks as if it will finish comes first; with none showing, any front.
// A send it has learned loses from the board in front of it, it leaves out (below).
//
// Out of room, it uses the level's power-up first, when it has one and plays with it: an extra pad
// or a lift (the crew member with the most left goes back to its line, rescue()); a swap it uses
// instead when no front looks as if it will finish and the crew member second in a line would. Out
// of room again (or with no power-up), that try has failed: it tries again by undoing back to the send
// it blames, the earliest-sent of the crew stuck on the pads, and learns that send loses from there.
// Its memory is a person's: it puts the stuck crew in the order it sent them right with chance
// HUMAN_RECALL for each send made since (so the order of a long run is often wrong, and three pads
// keep it short), and blames a later one when it gets it wrong; and each time it is back at a board,
// it remembers each lesson from there with chance HUMAN_KEEP. It gives up after HUMAN_TRIES failed
// tries (Chris: "if I fail on something ten times I'm probably going to give up").
// { win, tries (failed tries, plus one for the try that won), undos, sends, used, strands (and the
// first few as list), first (the line of the first send) }.
export const HUMAN_SIGMA = 0.15;
export const HUMAN_RECALL = 0.9;
export const HUMAN_KEEP = 0.8;
export const HUMAN_TRIES = 10;
// A guess, by sight, at how many of n cubes there are: n times e to the power of a normal draw with
// spread `sigma` (Box-Muller, from the player's own random numbers, so a seed plays the same).
export function guess(n, rand, sigma = HUMAN_SIGMA) {
  if (!(n > 0)) return 0;
  const z = Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
  return n * Math.exp(sigma * z);
}
// How a person rates sending each front now: [line, rating] for every line with a front, the rating
// what it guesses shows of the front's colour (less what crew of that colour already on the pads
// will take) over what the front carries; -1 when none of its colour shows.
export function sizeUp(st, rand, sigma = HUMAN_SIGMA) {
  const out = [];
  st.columns.forEach((c, ci) => {
    if (!c.length) return;
    const s = c[0], shown = st.exposed[s.color].size;
    if (!shown) { out.push([ci, -1]); return; }
    let onPads = 0;
    for (const p of st.slots) if (p && p.color === s.color) onPads += p.count;
    out.push([ci, Math.max(0, guess(shown, rand, sigma) - onPads) / s.count]);
  });
  return out;
}
export function human(board, rand, { power = false, cap = HUMAN_TRIES, sigma = HUMAN_SIGMA, recall = HUMAN_RECALL, keep = HUMAN_KEEP, land = 0 } = {}) {
  const keyOf = st => {
    let k = `${st.h1},${st.h2}|`;
    for (const c of st.columns) k += `${c.length}.${c.length ? c[0].id : ''},`;
    for (const s of st.slots) k += s ? `${s.id}.${s.count},` : '_,';
    return k + (st.power ? st.power.left : '');
  };
  const lessons = new Map(); // board key -> the lines it has learned lose from there
  const learned = (key, ci) => { if (!lessons.has(key)) lessons.set(key, new Set()); lessons.get(key).add(ci); };
  const path = []; // { st, move, id } for every move made and not taken back: the board before it
  let st = settle(cloneBoard(board));
  let tries = 1, undos = 0, sends = 0, used = false, strands = 0;
  const list = []; // the first few strands, for tools/traps.mjs design to mend
  let first; // the line of the play's very first send (tools/tries.mjs sets it beside a person's)
  const end = win => ({ win, tries, undos, sends, used, strands, list, first });
  const move = (m, id) => {
    path.push({ st, move: m, id });
    const nx = cloneBoard(st);
    let before = null;
    if (first === undefined) first = typeof m === 'number' ? m : m.then;
    if (typeof m === 'number') { before = sendShows(nx, m); deploy(nx, m, land); sends++; }
    else { usePower(nx, m.power); used = true; if (m.then !== undefined) { before = sendShows(nx, m.then); deploy(nx, m.then, land); sends++; } }
    settle(nx);
    const s = strandOf(nx, before);
    if (s) { strands++; if (list.length < 5) list.push(s); }
    st = nx;
  };
  // Takes moves back until the one at `k` in the path is undone, and learns that it loses from there.
  const undoTo = k => {
    while (path.length > k + 1) { path.pop(); undos++; }
    const p = path.pop();
    undos++;
    st = p.st;
    if (typeof p.move === 'number') learned(keyOf(st), p.move);
    else learned(keyOf(st), 'power');
  };
  for (let guard = 0; guard < 2000; guard++) {
    if (isWon(st)) return end(true);
    const key = keyOf(st);
    const known = lessons.get(key);
    const forgot = x => !(known && known.has(x) && rand() < keep);
    // Out of room, or stuck with nothing left to send while some crew still wait.
    if (isJammed(st) || freeSlot(st) < 0 || !st.columns.some(c => c.length)) {
      // Out of room: the power-up first (a pad, or a lift of the crew member with the most left).
      const p = st.power;
      if (power && p && p.left > 0 && (p.kind === 'pad' || p.kind === 'lift') && st.columns.some(c => c.length) && forgot('power')) {
        const arg = p.kind === 'pad' ? -1 : st.slots.reduce((b, s, i) => (s && (b < 0 || s.count > st.slots[b].count) ? i : b), -1);
        if (canPower(st, arg)) { move({ power: arg }, null); continue; }
      }
      // A failed try: undo back to the send it blames.
      if (++tries > cap || !path.length) { tries = Math.min(tries, cap + 1); return end(false); }
      const stuck = st.slots.filter(Boolean).map(s => s.id);
      const at = path.map((p, k) => (stuck.includes(p.id) ? k : -1)).filter(k => k >= 0);
      let k = at.length ? at[0] : path.length - 1;
      if (at.length > 1 && rand() >= recall ** (path.length - 1 - k)) k = at[1 + Math.floor(rand() * (at.length - 1))];
      undoTo(k);
      continue;
    }
    const rated = sizeUp(st, rand, sigma).filter(([ci]) => forgot(ci));
    if (!rated.length) {
      // Every send from here has lost before: one more step back.
      if (!path.length) return end(false);
      undoTo(path.length - 1);
      continue;
    }
    rated.sort((a, b) => b[1] - a[1] || a[0] - b[0]);
    let [ci, r] = rated[0];
    if (r === -1) ci = rated[Math.floor(rand() * rated.length)][0];
    // A swap, when no front looks as if it will finish and the crew member second in a line would.
    const p = st.power;
    if (power && p && p.kind === 'swap' && p.left > 0 && r < 1 && forgot('power')) {
      const second = [];
      st.columns.forEach((c, j) => {
        if (c.length < 2 || c[1].hidden) return;
        const shown = st.exposed[c[1].color].size;
        if (shown && guess(shown, rand, sigma) >= c[1].count) second.push(j);
      });
      if (second.length) { const j = second[Math.floor(rand() * second.length)]; move({ power: j, then: j }, st.columns[j][1].id); continue; }
    }
    move(ci, st.columns[ci][0].id);
  }
  return end(false);
}

// A person's measures over `plays` plays from a fixed seed: rate (% won within HUMAN_TRIES tries),
// first (% won on the first try), tries (the median tries over every play, a play given up counting
// as more than any: null when over half are given up), undos and sends (medians of the won plays),
// strands (crew stranded, over every play: the no-stranding rule wants none).
// within[k] is the % of plays won within k tries (within[1] is first).
export const HUMAN_PLAYS = 120;
export function humanMeasure(board, { power = false, seed = 783, plays = HUMAN_PLAYS } = {}) {
  const rand = rng(seed);
  const tries = [], undos = [], sends = [], list = [];
  let wins = 0, strands = 0;
  for (let k = 0; k < plays; k++) {
    const r = human(board, rand, { power });
    wins += r.win;
    tries.push(r.win ? r.tries : Infinity);
    if (r.win) { undos.push(r.undos); sends.push(r.sends); }
    strands += r.strands;
    if (list.length < 10) list.push(...r.list.slice(0, 10 - list.length));
  }
  const t = median(tries);
  const within = [0];
  for (let k = 1; k <= HUMAN_TRIES; k++) within.push(Math.round((100 * tries.filter(x => x <= k).length) / plays));
  return { rate: Math.round((100 * wins) / plays), first: within[1], within, tries: Number.isFinite(t) ? t : null, undos: median(undos), sends: median(sends), strands, list };
}
// How far a person's measures miss a level's bands, 0 when inside (`margin` points inside the
// edges, for the quick looks of tools/traps.mjs design): `tries` [lo, hi], the median tries of a
// person using the power-up, is met when at least half the plays win within hi tries and fewer than
// half within lo - 1; `unaided` [lo, hi] is the % of plays a person who never uses it wins at all.
// The misses are in points of those shares, so a tuner can tell a near miss from a far one.
export function humanMisses(def, used, unaided, margin = 0) {
  let miss = 0;
  const out = [];
  if (def.tries) {
    const [lo, hi] = def.tries;
    const a = Math.max(0, 50 + margin - used.within[hi]), b = lo > 1 ? Math.max(0, used.within[lo - 1] - (50 - margin)) : 0;
    if (a || b) out.push(`a person using the power-up takes a median of ${used.tries ?? 'more than ' + HUMAN_TRIES} tries, outside ${lo}-${hi}`);
    miss += a + b;
  }
  if (def.unaided && unaided) {
    const [lo, hi] = def.unaided;
    const a = hi < 100 ? Math.max(0, unaided.rate - hi + margin) : 0, b = lo > 0 ? Math.max(0, lo + margin - unaided.rate) : 0;
    if (a || b) out.push(`a person who never uses the power-up wins ${unaided.rate}%, outside ${lo}-${hi}%`);
    // Too easy without it: also how soon those wins come (the shares won within 1 to 10 tries, up to
    // one point in all), so a tuner sees a level grow harder before its rate within ten tries falls.
    const soon = a && unaided.within ? unaided.within.slice(1).reduce((x, y) => x + y, 0) / 1000 : 0;
    miss += a + b + soon;
  }
  return { miss, text: out };
}
export const humanCheck = (board, power = true) => humanMeasure(board, { power });

// ---------- the curve: how much the forecast plays for you, level by level ----------
// Each level's `follow` band (js/levels.js) is the share of plays, in %, that the forecast
// follower (forecastCheck: forecastFirst, never undoing) must win, and its `undos` the most undos
// the median won play of the follower with undo (backtrackCheck) may take. Then, from one level to
// the next: the forecast follower may win at most STEP_MAX points more than on the level before,
// unless the level's band sits wholly above the band before it (a breather, like the lantern); and
// the median undos may rise by at most UNDO_RISE over the level before's and fall by at most
// UNDO_FALL, so they climb in small steps (a breather is left out: the level after it is compared
// with the level before it). The median jumps from 0 to a level's full depth once the follower
// wins less than half the time, so the first hard level may rise by 4 (decided on
// Work item 8.1nov, November 22nd). curveMisses() lists what a set of measures
// breaks; the tests, tools/difficulty.mjs and tools/pick-deals.mjs all use it.
export const STEP_MAX = 20;
export const UNDO_RISE = 4;
export const UNDO_FALL = 1;
export const isBreather = (defs, n) => n > 0 && defs[n].follow[0] > defs[n - 1].follow[1];
// m[n] = { fc, undos } for level n (undos null when it never won; a level with no m[n] is not
// checked). Each miss is { n, k, text }: level n breaks it, against level k (k = n for its own
// band and undos).
export function curveMisses(defs, m) {
  const out = [];
  for (let n = 0; n < defs.length; n++) {
    if (!m[n]) continue;
    const [lo, hi] = defs[n].follow;
    const where = `level ${n + 1} (${defs[n].name})`;
    if (m[n].fc < lo || m[n].fc > hi) out.push({ n, k: n, text: `${where}: the forecast follower wins ${m[n].fc}%, outside ${lo}-${hi}%` });
    if (m[n].undos === null || m[n].undos > defs[n].undos) out.push({ n, k: n, text: `${where}: the backtracking player's median is ${m[n].undos ?? 'no win'} undos, more than ${defs[n].undos}` });
    const p = n - 1;
    if (p >= 0 && m[p] && !isBreather(defs, n) && m[n].fc > m[p].fc + STEP_MAX) out.push({ n, k: p, text: `${where}: the forecast follower wins ${m[n].fc}%, more than ${STEP_MAX} points over level ${n}'s ${m[p].fc}%` });
    const q = p >= 1 && isBreather(defs, p) ? p - 1 : p; // the level after a breather is compared with the one before it
    if (q >= 0 && m[q] && !isBreather(defs, n) && m[n].undos !== null && m[q].undos !== null) {
      if (m[n].undos > m[q].undos + UNDO_RISE) out.push({ n, k: q, text: `${where}: ${m[n].undos} median undos, more than ${UNDO_RISE} over level ${q + 1}'s ${m[q].undos}` });
      if (m[n].undos < m[q].undos - UNDO_FALL) out.push({ n, k: q, text: `${where}: ${m[n].undos} median undos, more than ${UNDO_FALL} under level ${q + 1}'s ${m[q].undos}` });
    }
  }
  return out;
}

// How often, in %, the greedy player (waiting for the pads to stop before each send) leaves a crew
// member parked on a pad after one of its first three sends, over `plays` plays from a fixed seed.
// A level with `opening: 'park'` must open like that at least PARK_MIN % of the time: most players
// park someone early and then have to free them.
export const PARK_MIN = 50;
export function earlyParks(board, plays = 100) {
  const rand = rng(782);
  let parked = 0;
  for (let p = 0; p < plays; p++) {
    const st = cloneBoard(board);
    for (let k = 0; k < 3; k++) {
      settle(st);
      if (isWon(st) || freeSlot(st) < 0) break;
      const fronts = [];
      st.columns.forEach((c, i) => { if (c.length) fronts.push(i); });
      const open = fronts.filter(i => st.exposed[st.columns[i][0].color].size > 0);
      const pick = open.length ? open : fronts;
      deploy(st, pick[Math.floor(rand() * pick.length)]);
      settle(st);
      if (st.slots.some(Boolean) && !isWon(st)) { parked++; break; }
    }
  }
  return Math.round((100 * parked) / plays);
}

// The layers of a sculpture: how many of its colours are hidden at the start, fully (not one cube
// of it can be hit until cubes of another colour go) and partly (a crew of that colour, eating
// only its own colour as far as it reaches, leaves some of it that waits on another colour).
// A sculpture with neither is no puzzle under the outside rule: every crew could finish at once.
export function hiddenColours(board) {
  let full = 0, part = 0;
  board.remaining.forEach((total, c) => {
    if (!total) return;
    const sim = cloneBoard(board);
    let alone = 0;
    while (sim.exposed[c].size) for (const i of [...sim.exposed[c]]) { removeCube(sim, i); alone++; }
    if (!alone) full++; else if (alone < total) part++;
  });
  return { full, part };
}

const median = xs => { if (!xs.length) return null; const s = xs.slice().sort((a, b) => a - b); return s[Math.floor((s.length - 1) / 2)]; };

// Plays `player` `plays` times from a fixed seed: { rate (% won), sends (median per play),
// undos (median per won play, when the player undoes) }.
export function measure(player, board, seed, plays) {
  const rand = rng(seed);
  let wins = 0;
  const sends = [], undos = [];
  for (let k = 0; k < plays; k++) {
    const r = player(board, rand);
    wins += r.win;
    sends.push(r.sends);
    if (r.win && r.undos !== undefined) undos.push(r.undos);
  }
  return { rate: Math.round((100 * wins) / plays), sends: median(sends), undos: median(undos) };
}

// The measures the tests, tools/difficulty.mjs and tools/pick-deals.mjs share, from fixed seeds.
// Fewer plays than the greedy check: each decision runs a forecast per front.
export const FORECAST_PLAYS = 120;
export const forecastCheck = board => measure(forecastFirst, board, 779, FORECAST_PLAYS);
// The same player using the level's power-up well (forecastFirst with `power`), from the same seed.
export const powerCheck = board => measure((b, r) => forecastFirst(b, r, LAND, true), board, 779, FORECAST_PLAYS);
export const hastyForecastCheck = board => measure(hastyForecast, board, 780, FORECAST_PLAYS);
export const BACKTRACK_PLAYS = 40;
export const backtrackCheck = board => measure(backtrack, board, 781, BACKTRACK_PLAYS);
export const backtrackPowerCheck = board => measure((b, r) => backtrack(b, r, 50, LAND, true), board, 781, BACKTRACK_PLAYS);
// The curve's measures for a level (tests, tools/difficulty.mjs, tools/pick-deals.mjs and
// tools/traps.mjs): the forecast follower and the backtracking player, using the power-up on a level
// built around it (`needs`), never using it on the others. { fc, back, bare } where bare is the
// follower who never uses it (on a `needs` level, it must win at most the level's `bare` band).
export function curveChecks(def, board) {
  if (!def.needs) { const fc = forecastCheck(board); return { fc, back: backtrackCheck(board), bare: fc }; }
  return { fc: powerCheck(board), back: backtrackPowerCheck(board), bare: forecastCheck(board) };
}

// How long a winning line takes to fire, in seconds of the game's clock (onClock, the same speed
// rule as the game), for a player who sends the moment a pad is free (no thinking); Infinity when
// it does not win.
export function firingTime(board, line, land = LAND) {
  let k = 0;
  const r = onClock(board, 0, () => (k < line.length ? line[k++] : -1), land);
  return r.win ? r.seconds : Infinity;
}

const OUT = Symbol('out of budget');

// Returns { win: true | false | null (gave up after `budget` boards), boards, line, holds },
// where line is a winning order of lines (0 = leftmost) with the hidden crew as actually dealt,
// and holds says whether it passed `holds(line)` (lineHolds: it also wins with sends that
// overlap in time). Without `holds` the line is the first one found and holds is true. With
// `power`, it may use the level's power-up once, from a board with a pad free, as one more move,
// written into the line as { power: arg } (usePower in js/logic.js; playLine plays it).
export function plan(board, { budget = 60000, holds = null, lines = 400, power = false } = {}) {
  const st0 = cloneBoard(board);
  const pool = []; // the crew behind a "?", as colour:count; s.truth keeps where each really sits
  st0.columns.forEach(col => col.forEach(s => {
    if (!s.hidden) return;
    s.truth = `${s.color}:${s.count}`;
    pool.push(s.truth);
    s.color = -1; s.count = 0; s.unknown = true;
  }));
  settle(st0);
  const memo = new Map();
  let boards = 0;

  const keyOf = (st, pool) => {
    let k = `${st.h1},${st.h2}|`;
    for (const c of st.columns) k += c.length ? `${c.length}.${c[0].color}.${c[0].count},` : '0,';
    k += '|';
    for (const s of st.slots) k += s ? `${s.color}.${s.count},` : '_,';
    return k + '|' + pool.slice().sort().join(' ') + (power && st.power ? `|${st.power.left}` : '');
  };
  const free = st => st.slots.reduce((n, s) => n + !s, 0);

  // Every send from a settled board, settled again, best-looking first (most free pads, then
  // most cubes gone). `unknown` marks a send that turns a "?" into a front.
  const sends = st => {
    const kids = [];
    st.columns.forEach((c, ci) => {
      if (!c.length) return;
      const nx = cloneBoard(st);
      const d = deploy(nx, ci);
      settle(nx);
      kids.push({ nx, ci, unknown: !!(d.revealed && d.revealed.unknown), score: free(nx) * 1e6 + nx.cleared });
    });
    kids.sort((a, b) => b.score - a.score || a.ci - b.ci);
    // The power-up, tried after every send: each use it allows (a swap that would bring a "?" to the
    // front is left out, as the player cannot see it).
    if (power && st.power && st.power.left > 0) {
      const args = st.power.kind === 'pad' ? [-1] : st.power.kind === 'swap' ? st.columns.map((c, i) => (c.length >= 2 && !c[1].unknown ? i : -2)).filter(i => i >= 0) : st.slots.map((x, i) => (x ? i : -2)).filter(i => i >= 0);
      for (const arg of args) {
        const nx = cloneBoard(st);
        if (!usePower(nx, arg)) continue;
        settle(nx);
        kids.push({ nx, ci: { power: arg }, unknown: false, score: 0 });
      }
    }
    return kids;
  };
  const reveal = (st, ci, pool, j) => {
    const nx = cloneBoard(st);
    const [color, count] = pool[j].split(':').map(Number);
    Object.assign(nx.columns[ci][0], { color, count, unknown: false });
    return { nx, rest: pool.slice(0, j).concat(pool.slice(j + 1)) };
  };

  // st is settled. True when some send from here wins whatever the hidden crew turn out to be.
  function wins(st, pool) {
    if (isWon(st)) return true;
    if (freeSlot(st) < 0 || !st.columns.some(c => c.length)) return false;
    const key = keyOf(st, pool);
    const known = memo.get(key);
    if (known !== undefined) return known;
    if (++boards > budget) throw OUT;
    let ok = false;
    for (const kid of sends(st)) {
      if (kid.unknown ? everyReveal(kid.nx, kid.ci, pool) : wins(kid.nx, pool)) { ok = true; break; }
    }
    memo.set(key, ok);
    return ok;
  }

  // The front of line ci has just turned from "?" into one of the crew still hidden; win for each.
  function everyReveal(st, ci, pool) {
    const tried = new Set();
    for (let j = 0; j < pool.length; j++) {
      if (tried.has(pool[j])) continue;
      tried.add(pool[j]);
      const { nx, rest } = reveal(st, ci, pool, j);
      if (!wins(nx, rest)) return false;
    }
    return true;
  }

  let win;
  try { win = wins(st0, pool); } catch (e) { if (e !== OUT) throw e; win = null; }
  if (!win) return { win, boards, line: null, holds: false };

  // Follow the plan through the deal as it really is, for the record: the first winning send at
  // each step (every board on that path has been judged already, so this reads the memo). With
  // `holds`, a line it refuses sends the walk back to try the other winning sends, depth first,
  // until a line passes or `lines` lines have been tried; then the first line found is kept.
  let first = null, tried = 0;
  const follow = (st, p, line) => {
    if (isWon(st)) {
      if (!first) first = line.slice();
      tried++;
      return !holds || holds(line);
    }
    for (const kid of sends(st)) {
      if (tried >= lines) return false;
      if (!(kid.unknown ? everyReveal(kid.nx, kid.ci, p) : wins(kid.nx, p))) continue;
      let nx = kid.nx, rest = p;
      if (kid.unknown) ({ nx, rest } = reveal(kid.nx, kid.ci, p, p.indexOf(kid.nx.columns[kid.ci][0].truth)));
      line.push(kid.ci);
      if (follow(nx, rest, line)) return true;
      line.pop();
    }
    return false;
  };
  const line = [];
  let ok = false;
  budget += budget; // the walk may judge boards the search skipped
  try { ok = follow(st0, pool, line); } catch (e) { if (e !== OUT) throw e; }
  return { win, boards, line: ok ? line : first, holds: ok };
}
