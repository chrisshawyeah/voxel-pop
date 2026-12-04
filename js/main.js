// Blockers, levels only: wires the rules, the 3D stage and the effects to the screen.
// There are no coins, power-ups or menus. Win a level and the next one starts; run out of
// room and a tap takes back the last send (again and again, to the start of the level); clear
// the last level, or the last one still missing, and the ending stays until a tap starts level 1.
// The undo button takes back a send at any time, the arrows move between levels (a level left
// half-played is kept and comes back), the level's name opens a page of every level (and Restart
// there starts the level again) and the speaker turns sound on or off. A win with no undo is a
// clean clear, and the level's name gets a star.
import { Fx } from './fx.js';
import { Sound, Buzz } from './audio.js';
import { Juice } from './juice.js';
import { LEVELS, buildLevel, levelPrint, levelShape } from './levels.js';
import * as R from './logic.js';
import * as V from './view.js';
import { Tries } from './tries.js';

const $ = id => document.getElementById(id);
const SAVE_KEY = 'crumble-crew.level';             // the level being played, 0 to 19
const SOUND_KEY = 'crumble-crew.sound';            // '0' when the player turned sound off
const DONE_KEY = 'crumble-crew.all-cleared';       // how many times every level has been cleared
const CLEARED_KEY = 'crumble-crew.cleared-levels'; // which levels have been won since then, one bit each
const CLEAN_KEY = 'crumble-crew.clean-levels';     // which levels have been won with no undo, one bit each
const STARS_KEY = 'crumble-crew.stars';            // the most stars each level has been won with, one digit a level
const PRINTS_KEY = 'crumble-crew.progress-prints'; // each level's shape (levelShape) as its stars and bits above were won
const SHAPES_KEY = 'crumble-crew.shapes';          // this version's shape of each level with marks, worked out once a version
const ATTEMPT_KEY = n => `crumble-crew.attempt.${n + 1}`; // level n half-played, by its number on screen
const OLD_ATTEMPT_KEY = 'crumble-crew.attempt';    // the one attempt the game kept before, for any level
const TAUGHT_KEY = 'crumble-crew.taught';          // the lessons seen, one bit each (SENT, PARK, TICK below)
const UPDATE_KEY = 'crumble-crew.update-to';       // the version the page last reloaded to load, and when
const FIRE_GAP = 1 / R.TICK_RATE; // seconds per tick of the rules (1/45 since 2dec, 1/30 before): each pad
                          // sends at most one shot a tick, and a shot lands R.FLIGHT ticks after it
                          // leaves (js/logic.js). R.pace() says when the ticks run R.FAST times as fast.
const LAND = 5;           // ticks (about 111 ms) a crew member takes to land on its pad before its first shot
const HOP_MS = Math.round(LAND * FIRE_GAP * 900);      // the hop onto a pad: 9/10 of the landing pause, so the
                                                     // first shot finds it standing (100 ms at 45 ticks a second, 150 at 30)
const HOP_CALM_MS = Math.round(LAND * FIRE_GAP * 720); // its fade with reduced motion (80 ms; 120 at 30 ticks)
const NEXT_AFTER = 2400;  // milliseconds of confetti and stars before the next level starts
const HOLD_MS = 300;      // a touch held this long on a front shows what sending it would do, and sends nobody
const RETRY_MS = 60000;   // a reload that came back as the old version is tried again after this long
const AWAY_MS = 60000;    // back after this long away, the game counts as reopened (a new version loads before the first touch)
const CHECK_MS = 30000;   // a check for a new version out longer than this (on the clock, so one frozen with the page counts) no longer holds up the next
const LIVE_MS = 5000;     // how long the live page has to answer
const RECHECK_MS = 10000; // a check that did not answer before the first touch since coming back is tried again after this long
const LAST = LEVELS.length - 1;
const TEACH_UNTIL = 2;    // levels 1 to 3 teach the first send and always show the forecast under each front
const BUILD = document.querySelector('meta[name="build"]')?.content || 'dev';
const calm = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches; // fewer and shorter moves
const ALL = (2 ** LEVELS.length) - 1;
const bit = n => 2 ** n;

// Browser storage can be missing or blocked; the game plays on without it, keeping in memory
// whatever it needs for the length of the visit.
const store = {
  get(key) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, String(value)); return true; } catch { return false; } },
  remove(key) { try { localStorage.removeItem(key); } catch { /* blocked */ } },
};

// A level number as written in the address (base 1) or saved (base 0), as a whole level index
// from 0 to LAST; NaN when it is no number at all. ?level=1.5, ?level=-25 or a broken save never
// stop the game (the inline script in index.html does the same for the first paint).
function levelOf(v, base) {
  if (v === null || v === undefined || !String(v).trim()) return NaN;
  const n = Math.round(Number(v)) - base;
  return Number.isFinite(n) ? Math.min(LAST, Math.max(0, n)) : NaN;
}

// ---------- which level: ?level=7 in the address wins (once), then the one saved last time ----------
let current = levelOf(new URLSearchParams(location.search).get('level'), 1);
if (Number.isNaN(current)) current = levelOf(store.get(SAVE_KEY), 0);
if (Number.isNaN(current)) current = 0;

// ---------- the pieces ----------
// The 3D stage comes last: its library (three.js) is most of the game's download, so on a slow
// connection the pads and crew are drawn first, with the placeholder (#loading) where the sculpture
// will stand. Until the stage has arrived a stand-in keeps what it is told (the board to draw, the
// view) and hands the last of it on; the rules do not tick (frame()) and a tap sends nobody
// (onSend()), so no cube goes before it can be seen.
let stage = {
  kick() {}, effects: {}, // the cartoon moments' calls (a shove, the effects alive)
  shown: 0, load(...a) { this.loaded = a; }, setView(...v) { this.view = v; },
  update() {}, resize() {}, measure() {}, screen: () => null, flash() {}, hit() {}, cleared() {}, finale() {}, renderer: null,
  cube1: 8, cubePx: 8, zoom: 1, panX: 0, panY: 0, // the pinch's lens and one cube's size, as js/render.js starts them (19dec)
};
let stageReady = false;
const NO_3D = 'This browser cannot draw 3D. Turn on graphics acceleration in its settings, or try another browser, then reload.';
function loadStage() {
  // Its three files at once: imported one by one, each would wait for the one before it to arrive.
  for (const href of ['js/render.js', 'vendor/three.module.js', 'vendor/three.core.js']) {
    const link = document.createElement('link');
    link.rel = 'modulepreload'; link.href = href;
    document.head.append(link);
  }
  import('./render.js').then(({ Stage }) => {
    let real;
    try { real = new Stage($('gl')); } catch (e) {
      // 16dec: a browser that cannot start 3D drawing (WebGL switched off, blocked, or no graphics
      // driver) throws here. Uncaught, "Building the sculpture" stayed up and the game showed
      // nothing (GlitchTip, December 2nd, level 1). The player is told what to do instead, and the
      // error still goes to GlitchTip (js/report.js hears it). tools/no3d-check.mjs checks both.
      $('loading-words').textContent = NO_3D;
      setTimeout(() => { throw e; }, 0);
      return;
    }
    const wait = stage;
    if (wait.loaded) real.load(...wait.loaded);
    if (wait.view) real.setView(...wait.view);
    real.onLand = landed;
    stage = real;
    stageReady = true;
    $('loading').hidden = true;
    if (state === 'play' && !levelsBox.open) { juice.intro(`Level ${current + 1}`, LEVELS[current].name); sound.start(); } // start() came before the stage
  }, () => { $('loading-words').textContent = 'The sculpture did not load. Reload the game to try again.'; });
}
const fx = new Fx($('fx'));
const sound = new Sound();
const buzz = new Buzz($('haptic'));
const juice = new Juice({ stage: $('gl'), word: $('combo'), intro: $('intro') });
// Each crew member's number when the level was dealt, by its id: how full it is on a pad (the body
// drains as it fires) and the "+120" it throws as it finishes. Kept for the level being played.
let fullOf = new Map();
let passed = 0; // how many of the progress marks (half, three quarters) this board has passed

// Only the cube a drawn ball lands on bursts into chips (js/fx.js BALL_GAP; 19dec): the others swell
// and pop, as the shooters' cubes do, so a big sculpture's hundreds of pops a second stay a few bursts.
const bursts = new Set();
let L, att, st, gen = 0, state = 'play', jamClock = 0, winClock = 0, bannerTimer = 0, partyTimer = 0, clock = 0;
let padEls = [], fronts = [];
let previewOf = -1;          // the line whose preview is open, -1 when none
let newBuild = '';           // a new version of the game is live and every file of it is fetched; it loads at the next level boundary
let reopenedAt = Date.now(); // a touch after this came after the page was last loaded, or came back after AWAY_MS or more away
let touchedAt = 0;           // the last touch, click or key on the page
let hiddenAt = 0;            // when the page was hidden, 0 while it shows
let lastWall = Date.now();   // the clock at the last frame: a gap of AWAY_MS or more means iOS held the page that long
let dragged = 0;             // how far the last press on the sculpture moved, in pixels
let speed = 1;               // 1, or R.FAST (R.pace in js/logic.js)
const pressed = new Set();   // the pointers down now: while one is, the ticks run at 1x (R.pace)
let clearedMask = Number(store.get(CLEARED_KEY)) || 0; // kept here too, so a visit with storage blocked still counts
let cleanMask = Number(store.get(CLEAN_KEY)) || 0;
// Stars: a level won with no undo earns three, with one or two undos two, with more one. The most
// each level has earned is kept; a level cleared clean before stars came keeps its three.
const starsFor = undos => (undos === 0 ? 3 : undos <= 2 ? 2 : 1);
const bestStars = String(store.get(STARS_KEY) || '').padEnd(LEVELS.length, '0').slice(0, LEVELS.length).split('').map(d => Math.min(3, Number(d) || 0));
LEVELS.forEach((_, n) => { if (cleanMask & bit(n)) bestStars[n] = 3; });
// Stars and bits won on a level whose shape has changed since (another sculpture, crew or pads under
// its number: levelShape in js/levels.js; new rules or a new shade of a colour are not one) are not
// the new level's: they go, and all-cleared and the level being played stay. Those kept from before
// the shapes were kept all go: levels 1 to 8 are new on 25nov, and on levels 9 to 20, new on 23nov,
// the game cannot tell a mark won on the levels before them from one won since, so it clears them all.
// Working out a shape deals the level, so each one is worked out once a version and kept.
const wonOn = (() => { try { const p = JSON.parse(store.get(PRINTS_KEY)); return Array.isArray(p) ? p : []; } catch { return []; } })();
const shapes = (() => { try { const s = JSON.parse(store.get(SHAPES_KEY)); return BUILD !== 'dev' && s.build === BUILD && Array.isArray(s.shapes) ? s.shapes : []; } catch { return []; } })();
const shapeOf = n => shapes[n] || (shapes[n] = levelShape(n));
if (LEVELS.map((_, n) => {
  if (!bestStars[n] && !((clearedMask | cleanMask) & bit(n))) return false; // nothing won there
  if (wonOn[n] && wonOn[n] === shapeOf(n)) return false;
  bestStars[n] = 0; clearedMask &= ~bit(n); cleanMask &= ~bit(n); wonOn[n] = null;
  return true;
}).some(Boolean)) {
  store.set(STARS_KEY, bestStars.join('')); store.set(CLEARED_KEY, clearedMask); store.set(CLEAN_KEY, cleanMask);
  store.set(PRINTS_KEY, JSON.stringify(wonOn));
}
store.set(SHAPES_KEY, JSON.stringify({ build: BUILD, shapes }));
const STAR_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 2.8 2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.6l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z"/></svg>';
const starRow = n => [1, 2, 3].map(k => STAR_SVG.replace('<svg', `<svg class="${k <= n ? 'on' : 'off'}"`)).join('');
let allCleared = Number(store.get(DONE_KEY)) || 0;
const clearedColours = new Set();
const leavers = new Set();   // crew that have sent their last shot, drawn leaving over a pad that is already free
const padState = [];         // per pad: who is on it, awake or not, parking or not, and since when
let quietPads = false;       // the board was just drawn from scratch: pads take their state without announcing it

const names = () => L.model.names;
const crewName = s => (s.hidden ? 'a hidden crew member' : `${names()[s.color]} ${s.count}`);

// ---------- the attempt kept in storage: a page that iOS stopped comes back where it was ----------
// One per level, so arrowing away and back finds the level as it was left. Kept: the sends (line
// and tick) with a check of the board after each, the undos so far, and the tick the board was at
// when it was last saved with its check (R.Attempt.save in js/logic.js), plus a fingerprint of the
// level as dealt (levelPrint in js/levels.js) and the landing pause. It is saved after each send
// and undo, when the page is hidden or closed, and when the player moves to another level.
// R.Attempt.restore plays the sends again with the game's own ticks up to that tick. A save that
// does not fit the level any more (it was changed, or the rules) starts the level again and says so.
// The game also keeps each level's attempt in memory for the visit (`kept`), so the arrows bring
// a level back as it was left even when storage is blocked or full.
const printOf = n => `${levelPrint(n)}:${LAND}`;
// Every attempt at a level, kept on the device and sent to us once it ends (js/tries.js, Work item 14nov).
// A browser a script drives (our checks play the live game too) records no tries: they are not his.
const automated = (() => { try { return navigator.webdriver === true; } catch { return false; } })();
const tries = new Tries({ store, build: BUILD, app: !!globalThis.ReactNativeWebView, live: (BUILD !== 'dev' && !automated) || globalThis.__playsDev === true });
const kept = new Map(); // level -> its attempt as it was left, this visit
const attemptText = (n, a) => JSON.stringify({ fp: printOf(n), ...a.save() }); // level n's attempt as storage keeps it
function saveAttempt() {
  if (!att || (state !== 'play' && state !== 'jam')) return;
  if (!att.sends.length && !att.undos) { kept.delete(current); store.remove(ATTEMPT_KEY(current)); }
  else { kept.set(current, att); store.set(ATTEMPT_KEY(current), attemptText(current, att)); }
}
function forgetAttempt(n) { kept.delete(n); store.remove(ATTEMPT_KEY(n)); }
// Level n's attempt as it was left (from memory, else played back from storage); 'changed' when
// the stored one no longer fits (it is removed); null when there is none.
function savedAttempt(n) {
  if (kept.has(n)) return kept.get(n);
  const text = store.get(ATTEMPT_KEY(n));
  if (!text) return null;
  try {
    const a = JSON.parse(text);
    const back = a && a.fp === printOf(n) ? R.Attempt.restore(buildLevel(n).board, a, LAND) : null;
    if (back) return back;
  } catch { /* not a save at all */ }
  store.remove(ATTEMPT_KEY(n));
  return 'changed';
}
// The game used to keep one attempt for whichever level was being played, with no fingerprint of
// its sculpture or of the rules, so nothing can show it still fits: that level starts again and
// says "Level changed. Restarted." the first time it is opened (a save with no fingerprint is
// turned down like any other that does not fit).
try {
  const old = JSON.parse(store.get(OLD_ATTEMPT_KEY));
  store.remove(OLD_ATTEMPT_KEY);
  const n = old && old.level;
  if (Number.isInteger(n) && n >= 0 && n <= LAST && Array.isArray(old.sends) && old.sends.length && !store.get(ATTEMPT_KEY(n))) {
    store.set(ATTEMPT_KEY(n), JSON.stringify({ fp: 'old' }));
  }
} catch { /* nothing kept, or nothing usable */ }

// ?level=7 opens level 7 once; then the address forgets it, so a reload comes back to the level
// being played and its saved attempt, never to an old link. With storage blocked the address is
// the only memory there is, so then it follows the level being played instead.
function syncAddress(kept) {
  try {
    const u = new URL(location.href);
    const want = kept ? null : String(current + 1);
    if (u.searchParams.get('level') === want) return;
    if (want) u.searchParams.set('level', want); else u.searchParams.delete('level');
    history.replaceState(history.state, '', u.href);
  } catch { /* an address that cannot change: nothing lost but the shortcut */ }
}

// ---------- level start ----------
// `fresh` starts from scratch and forgets the level's saved attempt (the level's name, out of room
// with nothing to undo); otherwise a level left half-played comes back as it was.
function start(n, fresh = false) {
  if (state === 'gone') return; // a new version is loading the level it was given: the next level due after a win does not change that
  n = Math.round(Number(n));
  n = Number.isFinite(n) ? ((n % LEVELS.length) + LEVELS.length) % LEVELS.length : 0; // the arrows wrap around
  if (att && n !== current) saveAttempt(); // the level being left is kept as it is now
  if (fresh) { forgetAttempt(n); tries.restart(n); } // started again from scratch: that attempt ends (js/tries.js)
  if (newBuild && reloadAt(n)) return; // a level boundary: the new version loads now (and nothing more is saved)
  gen++; bursts.clear();
  current = n;
  syncAddress(store.set(SAVE_KEY, current) && store.get(SAVE_KEY) === String(current));
  L = buildLevel(current); // a fresh copy of the level, dealt once and kept (js/levels.js)
  fullOf = new Map(L.board.columns.flat().map(s => [s.id, s.count]));
  const back = fresh ? null : savedAttempt(current);
  att = back instanceof R.Attempt ? back : new R.Attempt(L.board);
  tries.begin(current, LEVELS[current].name, printOf(current));
  if (!(back instanceof R.Attempt)) tries.restart(current); // nothing kept: an attempt still open there ended unseen
  clearTimeout(partyTimer);
  state = 'play'; jamClock = 0; winClock = 0; clock = 0;
  $('level-name').textContent = `Level ${current + 1}`;
  $('level-sub').textContent = LEVELS[current].name;
  showStar();
  $('ending').hidden = true;
  lessonBreak();
  showBoard(!(back instanceof R.Attempt));
  lookAtBoard();
  setLens(1, 0, 0); // every level opens at the whole sculpture
  if (back === 'changed') say('Level changed. Restarted.', 2500);
  else say('', 0);
  juice.resetCombo(true); juice.stopCounters();
  // The level's card drops in over the stage as it starts; not while the sculpture is still loading
  // (its outline and words are there then).
  if (stageReady) { juice.intro(`Level ${current + 1}`, LEVELS[current].name); sound.start(); } else juice.hideIntro();
}

// The sculpture landed at a level's start (js/render.js): a thump the stage feels.
function landed() {
  juice.shake(3, 220);
  sound.thud();
}

// One small star beside the level's name once it has been cleared clean (won with no undo).
function showStar() {
  const best = bestStars[current];
  const el = $('star');
  el.hidden = !best;
  if (el._n !== best) { el._n = best; el.innerHTML = starRow(best); }
  $('again').setAttribute('aria-label', `Level ${current + 1}, ${LEVELS[current].name}${best ? `, best ${best} star${best > 1 ? 's' : ''}` : ''}: choose a level`);
}

// Draws the attempt's board from scratch: at a level start, after an undo, after a restore.
// Shots in the air are drawn again from the rules; old effects go.
function showBoard(build = false) {
  st = att.board;
  stage.load(st, L.model, build);
  for (const el of leavers) el.remove();
  leavers.clear();
  clearedColours.clear();
  st.remaining.forEach((left, c) => { if (!left) clearedColours.add(c); });
  closePreview();
  inspecting = -1;
  lessonBreak();
  padState.length = 0;
  quietPads = true; // the pads are as they were: nobody newly parks or wakes
  fcOld.clear(); // another board: no front shows a forecast worked out on the one before
  boardChanged(true);
  renderPads(); renderQueues(false);
  passed = st.cleared >= st.total * 0.75 ? 2 : st.cleared >= st.total * 0.5 ? 1 : 0; // marks this board is already past say nothing
  progress();
  juice.resetCombo(); juice.hush(); fx.floats.length = 0; fx.comets.length = 0; // the old board's words and rewards go
  if (build && !calm()) {
    // A level's start: the pads and then the lines pop up one after another, as the sculpture drops.
    padEls.forEach((p, k) => p.animate([{ transform: 'scale(0.4)', opacity: 0 }, { transform: 'scale(1.1)', opacity: 1, offset: 0.6 }, { transform: 'none' }], { duration: 300, delay: 60 + k * 50, easing: 'ease-out', fill: 'backwards' }));
    [...$('queues').children].forEach((c, k) => c.animate([{ transform: 'translateY(40px) scale(0.6)', opacity: 0 }, { transform: 'translateY(-6px) scale(1.05)', opacity: 1, offset: 0.65 }, { transform: 'none' }], { duration: 360, delay: 160 + k * 60, easing: 'cubic-bezier(.3,.7,.4,1)', fill: 'backwards' }));
  }
  fx.shots.length = 0;
  for (const f of st.flying) shotFor(f);
  showReach(); teach();
  $('undo').disabled = !att.canUndo;
  armed = null; showPower();
}

// ---------- the level's power-up (js/logic.js usePower) ----------
// One per level, set by the level, used once: an extra pad straight away; a swap or a lift asks for
// a line or a pad first (`armed`; a tap on the button again puts it away). Out of room, a pad or a
// lift glows and the message offers it. Using it is a move like a send: undo takes it back.
const POWER_LOOK = {
  pad: { name: 'Extra pad', ask: '', icon: '<rect x="3.5" y="7" width="17" height="13" rx="4"/><path d="M12 1.5v7M8.5 5h7"/>' },
  swap: { name: 'Swap', ask: 'Tap a line', icon: '<path d="M7 4v13M3.5 13.5 7 17l3.5-3.5"/><path d="M17 20V7M13.5 10.5 17 7l3.5 3.5"/>' },
  lift: { name: 'Lift', ask: 'Tap a pad', icon: '<rect x="4" y="13" width="16" height="8" rx="3"/><path d="M12 11V2.5M8.5 6 12 2.5 15.5 6"/>' },
};
let armed = null; // 'swap' or 'lift' while the power-up waits for a line or a pad
// True when the power-up would get a player out of room going again: a pad, or a lift.
// Out of room: shown (jam()), or already so in the rules while jamClock waits to show it.
const stuck = () => state === 'jam' || R.isJammed(st);
const powerRescues = () => !!st.power && st.power.left > 0 && (st.power.kind === 'pad' ? R.canPower(st, -1) : st.power.kind === 'lift') && st.columns.some(c => c.length);
function showPower() {
  const el = $('power'), p = st && st.power;
  if (armed === 'lift' && !st.slots.some(Boolean)) armed = null; // the last crew member left its pad: nothing to lift
  if (armed === 'swap' && (stuck() || !st.columns.some((_, k) => R.canPower(st, k)))) armed = null; // nothing a swap could take now
  el.hidden = !p || (state !== 'play' && state !== 'jam'); // not over the win's card or the ending
  $('queues').classList.toggle('pick', armed === 'swap');
  $('pads').classList.toggle('pick', armed === 'lift');
  padEls.forEach((el, i) => { // while a lift waits, a taken pad is a button a keyboard or a screen reader can reach
    const can = armed === 'lift' && !!st.slots[i];
    el.setAttribute('role', can ? 'button' : 'img');
    if (can) el.tabIndex = 0; else el.removeAttribute('tabindex');
  });
  if (!p) return;
  const look = POWER_LOOK[p.kind], left = p.left > 0;
  if (el._kind !== p.kind) { el._kind = p.kind; el.querySelector('svg').innerHTML = look.icon; }
  $('power-name').textContent = armed ? look.ask : look.name;
  $('power-sub').textContent = armed ? 'tap here to cancel' : left ? '1 use' : 'used';
  el.classList.toggle('used', !left);
  el.classList.toggle('armed', !!armed);
  el.classList.toggle('glow', state === 'jam' && !armed && powerRescues()); // armed, it shows its dark ask instead
  el.setAttribute('aria-disabled', String(!left));
  el.setAttribute('aria-label', armed ? `${look.ask} to ${p.kind === 'swap' ? 'swap its front two crew' : 'lift its crew member back to its line'}, or tap here to cancel` : `${look.name}, power-up, ${left ? 'one use' : 'used'}`);
}
function onPower() {
  sound.unlock();
  if (armed) { armed = null; showPower(); return; } // a tap on it again puts it away
  // Out of room only a power-up that gets play going again is used (a swap there would be spent for
  // nothing, the pads still full); a swap or a lift is armed only with a line or a pad to take.
  if ((state !== 'play' && state !== 'jam') || !stageReady || !st.power || !(st.power.left > 0) || (stuck() && !powerRescues()) ||
    !(st.power.kind === 'pad' || (st.power.kind === 'swap' ? st.columns : st.slots).some((_, k) => R.canPower(st, k)))) { sound.nope(); return; }
  closePreview(); inspect(-1);
  if (st.power.kind === 'pad') { usePowerNow(-1); return; }
  armed = st.power.kind;
  showPower();
}
function usePowerNow(arg) {
  closePreview(); // a keyboard's Enter on a pad is no tap the page's click handler sees
  const keyboard = !!document.activeElement?.closest?.('#queues, #pads'); // keep a keyboard player's place, as onSend() does
  const r = att.power(arg);
  armed = null;
  if (!r) { sound.nope(); buzz.tick(); showPower(); return; }
  tries.power(r.kind, arg);
  sound.power(); buzz.tick();
  powerBurst();
  const liftFrom = r.kind === 'lift' ? padEls[r.slot]?.querySelector('.crew')?.getBoundingClientRect() : null;
  // Out of room nothing ticked, so the board kept none of the turning and tilting on the screen
  // (V.handFrame): it takes that view now, as undo() gives it, before the ticks go on.
  if (state === 'jam') { state = 'play'; jamClock = 0; padEls.forEach(p => p.classList.remove('stuck')); say('', 0); V.keepView(look, att, st.home); }
  boardChanged(true);
  saveAttempt();
  $('undo').disabled = false;
  if (r.kind === 'pad') {
    renderPads();
    padState.length = 0; quietPads = true; // the new pads' names say again who sleeps and who parks
    if (!calm()) padEls.at(-1).animate([{ transform: 'scale(0.3) rotate(-20deg)', opacity: 0 }, { transform: 'scale(1.2) rotate(6deg)', opacity: 1, offset: 0.55 }, { transform: 'scale(0.94) rotate(-2deg)', offset: 0.8 }, { transform: 'none' }], { duration: 420, easing: 'ease-out' });
    const p = padEls.at(-1).getBoundingClientRect(), b = $('power').getBoundingClientRect();
    fx.comet(b.left + b.width / 2, b.top + b.height / 2, p.left + p.width / 2, p.top + p.height / 2, '#ffc531', 0.4, () => {
      fx.ring(p.left + p.width / 2, p.top + p.height / 2, '#ffc531', 10, 48, 0.45, 5, 8);
      fx.spark(p.left + p.width / 2, p.top + p.height / 2, '#ffc531', 10, { speed: 300, up: 80, life: 0.6, size: 6, star: true });
    });
    announce(`Pad ${r.slot + 1} added`);
  } else if (r.kind === 'lift') {
    padState[r.slot] = null;
    if (lesson && lesson.id === r.shooter.id) { // the sleeper the lesson showed is back in its line: learned if it showed long enough (lessonBreak())
      countHint(performance.now());
      if (lesson.shown >= LESSON_MS) learn(PARK);
      lesson = null;
    }
    renderPad(r.slot); renderQueues();
    // The crew member hops from its pad back to the front of its line.
    const el = $('queues').children[r.line]?.querySelector('.front .crew');
    if (el && liftFrom) { el.getAnimations().forEach(a => a.cancel()); flyFrom(el, liftFrom); }
    announce(`${crewName(r.shooter)} lifted back to line ${r.line + 1}`);
  } else {
    const was = [...($('queues').children[r.line]?.querySelectorAll('.crew') || [])].slice(0, 2).map(e => e.getBoundingClientRect());
    renderQueues();
    const now = [...($('queues').children[r.line]?.querySelectorAll('.crew') || [])].slice(0, 2);
    if (!calm() && was.length === 2 && now.length === 2) { arc(now[0], was[1], -34); arc(now[1], was[0], 16); }
    const f = $('queues').children[r.line]?.querySelector('.front')?.getBoundingClientRect(), b = $('power').getBoundingClientRect();
    if (f) fx.comet(b.left + b.width / 2, b.top + b.height / 2, f.left + f.width / 2, f.top - 6, '#ffc531', 0.4, () => fx.spark(f.left + f.width / 2, f.top - 6, '#ffc531', 5, { speed: 220, up: 90, life: 0.45, size: 5, star: true }));

    if (r.revealed) sound.reveal();
    announce(`Line ${r.line + 1}: ${crewName(st.columns[r.line][0])} now in front`);
  }
  showReach(); teach(); showPower();
  if (keyboard && r.line !== undefined) $('queues').children[r.line]?.querySelector('button')?.focus({ preventScroll: true }); // its line's front
}
$('power').addEventListener('click', onPower);
// A crew member in a line moves from page rect `from` to where it stands now along an arc `lift`
// pixels up (or down), landing squashed: the swap's two crew trading places, one over the other.
function arc(el, from, lift) {
  el.getAnimations().forEach(a => a.cancel()); // first: renderQueues()'s slide would start it back where it was
  const to = el.getBoundingClientRect();
  const k = to.width / (el.offsetWidth || to.width); // the slot's own scale (crew behind the front stand smaller)
  const dx = (from.left - to.left) / k, dy = (from.top - to.top) / k;
  el.animate([
    { transform: `translate(${dx}px, ${dy}px)`, transformOrigin: '50% 100%' },
    { transform: `translate(${dx / 2}px, ${dy / 2 + lift}px) scale(0.9, 1.12)`, transformOrigin: '50% 100%', offset: 0.5 },
    { transform: 'translate(0, 0) scale(1.22, 0.8)', transformOrigin: '50% 100%', offset: 0.82 },
    { transform: 'none', transformOrigin: '50% 100%' },
  ], { duration: 380, easing: 'cubic-bezier(.3,.7,.4,1)' });
}

// The power-up button bursts as it is used: it squashes, and gold sparkles fly off it.
function powerBurst() {
  const b = $('power'), r = b.getBoundingClientRect();
  if (!(r.width > 0)) return;
  if (!calm()) b.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.25, 0.8)', offset: 0.25 }, { transform: 'scale(0.9, 1.12)', offset: 0.55 }, { transform: 'none' }], { duration: 380, easing: 'ease-out' });
  fx.ring(r.left + r.width / 2, r.top + r.height / 2, '#ffc531', Math.max(r.width, r.height) / 2 + 4, Math.max(r.width, r.height) / 2 + 34, 0.35, 4, 8);
  fx.spark(r.left + r.width / 2, r.top + r.height / 2, '#ffc531', 7, { speed: 420, up: 40, life: 0.5, size: 6, star: true });
  juice.shake(3, 200);
}

// ---------- crew ----------
const TICK = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 6.4 5 8.8l4.6-5.6"/></svg>';
function crewEl(s) {
  const el = document.createElement('span');
  el.className = 'crew' + (s.hidden ? ' egg' : '');
  el.dataset.id = s.id;
  if (!s.hidden) el.style.setProperty('--c', st.palette[s.color]);
  el.innerHTML = `<span class="body"><span class="eyes"><i></i><i></i></span><b class="n">${s.hidden ? '?' : s.count}</b></span>`;
  return el;
}
const markEl = () => Object.assign(document.createElement('i'), { className: 'fc', hidden: true });

// `slide`: crew still in the lines move from where they stood to where they stand now (after a
// send the line steps up), and crew coming into view from the back fade in. Not when the board is
// drawn from scratch.
function renderQueues(slide = true) {
  if (armed === 'swap') showPower(); // the lines changed under an armed swap: still something to take?
  const box = $('queues');
  const was = new Map();
  if (slide && !calm()) for (const el of box.querySelectorAll('.crew')) was.set(el.dataset.id, el.getBoundingClientRect());
  box.innerHTML = '';
  fronts = [];
  inspecting = -1;
  st.columns.forEach((col, ci) => {
    const c = document.createElement('div');
    c.className = 'col' + (col.length ? '' : ' empty');
    c.style.setProperty('--k', ci);
    // The front crew member is the button; the two behind it stand back and show what comes
    // next. Tapping one of them opens the whole line (preview()); it never sends.
    col.slice(0, 3).forEach((s, k) => {
      const slot = document.createElement(k < 2 ? 'button' : 'div');
      slot.className = `slot s${k + 1}` + (k ? ' rear' : ' front');
      const el = crewEl(s);
      if (!k) {
        slot.type = 'button';
        frontEvents(slot, ci);
        el.append(' ', markEl()); // the space keeps the number and the mark two words, as the front's name says them
        const tip = document.createElement('span');
        tip.className = 'tip';
        tip.hidden = true;
        tip.setAttribute('aria-hidden', 'true');
        slot.appendChild(tip);
        fronts[ci] = el;
      } else {
        if (k === 1) {
          slot.type = 'button';
          // Its name starts with the number it shows, so a player who speaks to the screen can say it (18nov).
          slot.setAttribute('aria-label', `${s.hidden ? '?' : s.count}, line ${ci + 1}: see all ${col.length} crew`);
        }
        slot.addEventListener('click', () => preview(ci));
      }
      slot.appendChild(el);
      c.appendChild(slot);
    });
    if (col.length > 3) {
      const more = document.createElement('span');
      more.className = 'more';
      more.setAttribute('aria-hidden', 'true');
      more.textContent = `+${col.length - 3}`;
      c.appendChild(more);
    }
    box.appendChild(c);
  });
  labelFronts(true);
  if (!was.size) return;
  for (const el of box.querySelectorAll('.crew')) {
    const r0 = was.get(el.dataset.id);
    if (!r0) {
      el.animate([{ opacity: 0, transform: 'translateY(10px) scale(0.8)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'ease-out' });
      continue;
    }
    const r1 = el.getBoundingClientRect();
    const k = r1.width / (el.offsetWidth || r1.width); // the slot's own scale (crew behind the front stand smaller)
    const dx = (r0.left - r1.left) / k, dy = (r0.top - r1.top) / k, sc = r0.width / r1.width;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
    el.animate([
      { transform: `translate(${dx}px, ${dy}px) scale(${sc})`, transformOrigin: '0 0' },
      { transform: 'none', transformOrigin: '0 0' },
    ], { duration: 260, easing: 'cubic-bezier(.25,.9,.3,1.12)' });
  }
}

// ---------- the whole of one line, front to back, without sending anyone ----------
// What the planning player in tools/players.mjs knows is all on the screen this way: every crew
// member in every line, a "?" as a "?", and which crew the "?" can be.
function preview(ci) {
  const col = st.columns[ci];
  if (!col?.length || (state !== 'play' && state !== 'jam')) return;
  inspect(-1);
  const box = $('preview');
  const chip = s => {
    const el = crewEl(s);
    el.classList.add('mini');
    return el.outerHTML;
  };
  const rows = col.map((s, k) => `<li><span class="at">${k ? k + 1 : 'front'}</span>${chip(s)}<span class="what">${s.hidden ? '?' : names()[s.color]}</span></li>`).join('');
  const hidden = st.columns.flat().filter(s => s.hidden).sort((a, b) => a.color - b.color || a.count - b.count);
  const pool = col.some(s => s.hidden)
    ? `<p class="pool">? is one of <span>${hidden.map(s => chip({ ...s, hidden: false })).join('')}</span></p>` : '';
  box.innerHTML = `<p class="head">Line ${ci + 1} <span>front first</span></p><ol>${rows}</ol>${pool}`;
  box.setAttribute('aria-label', `Line ${ci + 1}, front first: ${col.map(crewName).join(', ')}` +
    (pool ? `. The hidden crew are among ${hidden.map(s => crewName({ ...s, hidden: false })).join(', ')}` : '') + '. Tap anywhere to close.');
  box.style.left = box.style.top = '0px'; // measured with the whole width to grow into
  box.hidden = false;
  // Above its line, inside the window; it scrolls when the line is longer than the room there.
  const lineBox = $('queues').children[ci].getBoundingClientRect();
  const top = Math.max(8, document.querySelector('.top').getBoundingClientRect().top);
  box.style.maxHeight = `${Math.max(120, lineBox.top - 6 - top)}px`;
  const w = box.offsetWidth;
  box.style.left = `${Math.min(innerWidth - w - 8, Math.max(8, lineBox.left + lineBox.width / 2 - w / 2))}px`;
  box.style.top = `${Math.max(top, lineBox.top - 6 - box.offsetHeight)}px`;
  previewOf = ci;
  box.focus({ preventScroll: true });
}

function closePreview() {
  if (previewOf < 0) return;
  const ci = previewOf;
  previewOf = -1;
  const box = $('preview');
  const had = box.contains(document.activeElement);
  box.hidden = true;
  box.innerHTML = '';
  if (had) $('queues').children[ci]?.querySelector('.s2')?.focus({ preventScroll: true });
}

// Where each pad is on the page, read once a frame at most: a shot leaving read it after the counts and
// recoils of the shots before it had changed the page, which made the browser lay the page out again
// for every shot (up to five a tick).
let padRects = null;
const padRect = i => (padRects || (padRects = padEls.map(p => p.getBoundingClientRect())))[i];

function renderPads() {
  padRects = null;
  const box = $('pads');
  box.innerHTML = '';
  box.classList.toggle('six', st.slots.length > 5); // an extra pad on a level of five: six still fit
  padEls = st.slots.map((_, i) => {
    const pad = document.createElement('div');
    pad.className = 'pad';
    pad.style.setProperty('--k', i); // its crew blink on their own beat (css/game.css)
    pad.setAttribute('role', 'img');
    pad.addEventListener('click', () => { if (armed === 'lift') { if (st.slots[i]) usePowerNow(i); else sound.nope(); } }); // the lift's pad
    pad.addEventListener('keydown', e => { if (armed === 'lift' && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); pad.click(); } });
    box.appendChild(pad);
    return pad;
  });
  st.slots.forEach((_, i) => renderPad(i));
}

function renderPad(i, fromRect) {
  const pad = padEls[i];
  pad.innerHTML = '';
  const s = st.slots[i];
  padLabel(i);
  if (armed === 'lift') showPower(); // a pad taken or freed while a lift waits
  if (!s) return;
  const el = crewEl(s);
  el.appendChild(markEl());
  gauge(el, s);
  pad.appendChild(el);
  if (fromRect) flyFrom(el, fromRect);
}

// How full a crew member on a pad still is: its body drains from the top as it fires (css/game.css
// .pads .crew, --left from 1 to 0), so a pad shows at a glance who is nearly done.
function gauge(el, s) {
  const full = fullOf.get(s.id) || s.count;
  el.style.setProperty('--left', String(Math.max(0, Math.min(1, s.count / Math.max(1, full)))));
}

// A pad's name for a screen reader: empty, or who is on it, whether it is firing or waiting, and
// whether it will park if no more crew are sent.
function padLabel(i, awake = null, parks = 0) {
  const s = st.slots[i];
  padEls[i].setAttribute('aria-label', `Pad ${i + 1}: ` + (!s ? 'empty' : `${crewName(s)}, ${awake === false ? 'asleep, waiting for its colour' : 'firing'}${parks ? `, parks ${parks} if no more crew are sent` : ''}`));
}

// The flight up to the pad moves the crew member as a whole; the recoil of each shot squashes
// only its body inside, so the two never fight. The flight ends before the first shot (LAND).
function flyFrom(el, from) {
  const to = el.getBoundingClientRect();
  const dx = from.left - to.left, dy = from.top - to.top;
  if (calm()) { el.animate([{ opacity: 0.4 }, { opacity: 1 }], { duration: HOP_CALM_MS }); return; }
  // A hop: it crouches as it leaves its line, stretches and leans into the jump, arcs up over the
  // pads and lands with a squash, all within the landing pause (LAND: HOP_MS is 9/10 of it), so the
  // first shot finds it standing. The pad gives under it as it lands (onSend()).
  const lean = dx > 0 ? -1 : 1;
  el.animate([
    { transform: `translate(${dx}px, ${dy}px) scale(1.3, 0.75)` },
    { transform: `translate(${dx * 0.8}px, ${dy * 0.82 - 22}px) scale(0.8, 1.25) rotate(${lean * 10}deg)`, offset: 0.22 },
    { transform: `translate(${dx * 0.35}px, ${dy * 0.4 - 46}px) scale(0.88, 1.14) rotate(${lean * 4}deg)`, offset: 0.5 },
    { transform: `translate(0, -8px) scale(0.95, 1.08) rotate(${-lean * 3}deg)`, offset: 0.74 },
    { transform: 'translate(0, 5px) scale(1.3, 0.72)', offset: 0.88 },
    { transform: 'none' },
  ], { duration: HOP_MS, easing: 'cubic-bezier(.3,.7,.4,1)' });
}

function setCount(i, s) {
  const el = padEls[i]?.querySelector('.n');
  if (el) { el.textContent = s.count; gauge(el.parentElement.parentElement, s); }
  const p = padState[i];
  padLabel(i, p?.awake ?? null, p?.parks || 0);
}

function recoil(i) {
  const el = padEls[i]?.querySelector('.body');
  if (!el || calm() || el._t > performance.now() - 70) return; // still with reduced motion
  el._t = performance.now();
  el.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.14, 0.84) translateY(3px)', offset: 0.35 }, { transform: 'scale(0.96, 1.06)', offset: 0.7 }, { transform: 'scale(1)' }], { duration: 110 });
  // The number ticks down with a little pop, as a counter in a cartoon does.
  el.querySelector('.n')?.animate([{ transform: 'translateX(-50%) scale(1.22)' }, { transform: 'translateX(-50%) scale(1)' }], { duration: 110, easing: 'ease-out' });
}

// A screen reader hears who parks, who wakes and when a pad frees, never every shot. What happens
// close together is said as one line, set a moment after the region is emptied so a line said
// twice in a row is still read.
let srQueue = [], srTimer = 0;
function announce(text) {
  if (!srQueue.includes(text)) srQueue.push(text);
  if (srTimer) return;
  srTimer = setTimeout(() => {
    $('sr').textContent = '';
    srTimer = setTimeout(() => {
      $('sr').textContent = srQueue.join('. ');
      srQueue = []; srTimer = 0;
    }, 50);
  }, 100);
}

// ---------- what each crew member can reach, and what sending it would do ----------
// A colour can be hit when one of its cubes is on the outside of the sculpture (a face on the open
// air, from any side) and no shot has taken it yet: R's st.exposed, the same test the rules fire
// by. A front of a line is ready (a white rim and a glow) when its colour can be hit, otherwise
// covered (plain). Both switch the moment that test changes (only the glow fades, css/game.css).
// A crew member on a pad is awake while it has something to hit or a shot of its own in the air;
// otherwise it is asleep and its pad shows it is waiting.
//
// What sending a front now would do (R.forecast, the rules run on a copy of the board, if no more
// crew are sent after it): it finishes and frees its pad, or it parks with N still to fire; and it
// may strand crew already on a pad, which would have finished without it and park instead. Under
// the front: a tick (finishes, strands nobody), "parks N", or "strands" (it finishes but leaves
// someone parked). In words, above the front while it is held (HOLD_MS), hovered with a mouse or
// has keyboard focus: "finishes; strands red 12" over "with no more sends", wrapped to fit the
// window however many crew it strands (css/game.css .tip). A screen reader
// hears the words in the front's name. The marks show on levels 1 to 3, and on every level until
// the player has held a front once (marksShown); after that, from level 4, only the words, when
// asked. Worked out only when asked for and kept until the board changes (`rev`: a send, an undo, a
// shot leaving or landing, a crew member landing) or, while shots are in the air, the next tick
// (a send lands before or after a shot opens a cube), so what shows is right when it shows.
//
// A crew member already on a pad shows "parks N" as soon as a send has made it certain to park
// (R.fates: the board run on until nothing moves, once per send or undo, since nothing else
// changes where it is going; it is also what R.forecast compares with to find who a send strands).
let rev = 0, sentRev = 0, fcAt = '', fates = new Map();
const fcKinds = new Map(); // crew of the same colour and number fare the same
let inspecting = -1;       // the line whose front shows its forecast now, -1 when none
const marksShown = () => current <= TEACH_UNTIL || !(taught & HOLD);
// On a big sculpture (several shots a tick, R.volleyFor) one forecast runs the rules for hundreds
// of ticks, so while shots fly it is worked out again every BIG_FC changes, not every tick; once
// they have landed it is exact again.
const BIG_FC = 15;
const fcStamp = () => (!st.flying.length ? `${rev}` : st.volley > 1 ? `${sentRev}~${Math.floor(rev / BIG_FC)}` : `${rev}@${st.tick}`);

function boardChanged(sent) {
  rev++;
  if (sent) { sentRev++; fates = R.fates(st); }
}
// At most one forecast is worked out a frame (Work item 3dec). On the atom one forecast takes about
// 15 ms on a fast computer and twice that on a phone, and once the board changed the fronts' marks,
// their spoken names and the open tip asked for every line's in the same frame: a frame of 50 to 70 ms
// every few hundred milliseconds while shots flew, and two to three times that at a phone's speed.
// Now a front whose forecast is not worked out yet in this frame keeps the one it had before the
// board changed (fcOld), for a frame or two, and only a front that had none waits for nobody.
let fcSpent = 0, fcStale = false; // forecasts worked out in this frame; one shown from before since fcStale was cleared
const fcOld = new Map();
function forecastFor(ci) {
  const s = st.columns[ci]?.[0];
  if (!s || s.hidden || R.freeSlot(st) < 0) return null;
  const at = fcStamp();
  if (fcAt !== at) {
    for (const [k, f] of fcKinds) fcOld.set(k, f);
    fcKinds.clear(); fcAt = at;
  }
  const k = `${s.color}:${s.count}`;
  if (!fcKinds.has(k)) {
    if (fcSpent > 0 && fcOld.has(k)) { fcStale = true; return fcOld.get(k); }
    fcKinds.set(k, R.forecast(st, ci, LAND, fates));
    fcSpent++;
  }
  return fcKinds.get(k);
}
const IF_NONE = 'with no more sends';
const cleanSend = f => !!f && f.finishes && !f.strands.length; // finishes and strands nobody: the tick
const fcHead = f => (!f ? 'no free pad' : (f.finishes ? 'finishes' : `parks ${f.left}`) + f.strands.map(s => `; strands ${names()[s.color]} ${s.left}`).join(''));
const fcWords = f => (!f ? 'no free pad' : `${fcHead(f)}, ${IF_NONE}`);

// The fronts' names for a screen reader, with what sending each would do. Once the marks are off
// they are brought up to date at most twice a second (and at once after a send or undo or on
// focus), so the forecasts run on demand, not on every tick; and then one front a frame, so the
// forecasts behind them never pile into one frame (7dec: every half second a frame worked out a
// forecast for every line at once, a stutter on a big sculpture while shots flew).
let labelAt = '', labelMs = 0, labelNext = -1; // labelNext: the front to bring up to date next, -1 when none waits
function labelFronts(now = false) {
  const t = performance.now();
  fcStale = false;
  if (now || marksShown()) {
    if (!now && labelAt === fcStamp()) return;
    labelAt = fcStamp(); labelMs = t; labelNext = -1;
    fronts.forEach((el, ci) => labelFront(el, ci));
    if (fcStale) labelAt = ''; // a name took a forecast from before the change: named again next frame
    return;
  }
  if (labelNext < 0) {
    if (labelAt === fcStamp() || t - labelMs < (st.volley > 1 ? 1500 : 500)) return;
    labelAt = fcStamp(); labelMs = t; labelNext = 0;
  }
  labelFront(fronts[labelNext], labelNext);
  if (fcStale) return; // this front is named again next frame, with its own forecast
  if (++labelNext >= fronts.length) labelNext = -1;
}
function labelFront(el, ci) {
  const s = st.columns[ci]?.[0];
  if (!el || !s) return;
  const ready = st.exposed[s.color].size > 0;
  const f = forecastFor(ci);
  // The name starts with what the front shows, its number and the mark's words while the marks show,
  // so a player who speaks to the screen can say it (18nov).
  const shown = [s.hidden ? '?' : s.count, marksShown() && f ? markText(f) : ''].filter(Boolean).join(' ');
  el.parentNode.setAttribute('aria-label', `${shown}: send ${crewName(s)}, ${ready ? 'ready' : 'covered, other cubes hide its colour'}, ${fcWords(f)}`);
}

// The words of the mark under a front: none for the tick, else "strands" or "parks 12".
const markText = f => (cleanSend(f) ? '' : f.finishes ? 'strands' : `parks ${f.left}`);

function showReach() {
  const marks = marksShown();
  fronts.forEach((el, ci) => {
    const s = st.columns[ci]?.[0];
    if (!el || !s) return;
    const ready = st.exposed[s.color].size > 0;
    const open = ci === inspecting;
    const f = marks || open ? forecastFor(ci) : undefined;
    const key = `${ready}|${f === undefined ? '' : R.forecastKey(f)}|${open}|${marks}`;
    if (el._key === key) return;
    el._key = key;
    el.classList.toggle('ready', ready);
    el.classList.toggle('covered', !ready);
    const fc = el.querySelector('.fc');
    fc.hidden = !marks || !f;
    if (!fc.hidden) {
      fc.className = cleanSend(f) ? 'fc done' : 'fc park';
      fc.innerHTML = cleanSend(f) ? TICK : markText(f);
    }
    const tip = el.parentNode.querySelector('.tip');
    tip.hidden = !open;
    el.parentNode.parentNode.classList.toggle('open', open);
    if (open) {
      tip.className = `tip ${cleanSend(f) ? 'done' : 'park'}`;
      tip.innerHTML = `<b>${cleanSend(f) ? TICK : ''}${fcHead(f)}</b>${f ? `<small>${IF_NONE}</small>` : ''}`;
      tip.style.marginLeft = '0px'; // kept inside the window beside the first and last lines
      const r = tip.getBoundingClientRect();
      tip.style.marginLeft = `${Math.max(0, 6 - r.left) - Math.max(0, r.right - (innerWidth - 6))}px`;
    }
  });
  labelFronts();
  const now = performance.now();
  for (let i = 0; i < padEls.length; i++) {
    const s = st.slots[i];
    const awake = !!s && (R.canReach(st, i) || st.flying.some(f => f.id === s.id));
    const left = s ? fates.get(s.id) || 0 : 0;
    const parks = awake && left > 0 ? left : 0; // firing now, but its colour will run dry with `left` to go
    const el = padEls[i].firstChild;
    if (el) {
      el.classList.toggle('ready', awake); el.classList.toggle('asleep', !awake);
      const fc = el.querySelector('.fc');
      if (fc && fc._n !== parks) { fc._n = parks; fc.hidden = !parks; fc.className = 'fc park'; fc.textContent = `parks ${parks}`; }
    }
    padEls[i].classList.toggle('waiting', !!s && !awake);
    const was = padState[i];
    const who = s ? s.id : -1;
    if (was && was.who === who && was.awake === awake && was.parks === parks) continue;
    padState[i] = { who, awake, parks, since: was && was.who === who && was.awake === awake ? was.since : now };
    padLabel(i, awake, parks);
    if (quietPads || !s) continue;
    if (was?.who === who && was.awake !== awake) announce(awake ? `${names()[s.color]} wakes on pad ${i + 1}` : `${crewName(s)} is asleep on pad ${i + 1}, waiting for its colour`);
    else if (was?.who !== who && !awake) announce(`${crewName(s)} parks on pad ${i + 1}, waiting for its colour`);
    else if (parks && !was?.parks) announce(`${crewName(s)} on pad ${i + 1} will now park with ${parks} left`);
  }
  quietPads = false;
}

// Shows what sending line ci would do on its front (-1: on none). `hold` when a touch held it: that
// is the player using the preview, so the marks can go (HOLD). A mouse over a front or keyboard
// focus on it counts too once the words have been up HOLD_MS. Either counts only when it showed a
// real forecast (realPreview): the page in view and not covered by every level, a level being played
// and a free pad, so the words said what the send would do, not "no free pad".
let seenTimer = 0;
const realPreview = ci => state === 'play' && document.visibilityState === 'visible' && !levelsBox.open && forecastFor(ci) !== null;
function inspect(ci, hold = false) {
  if (ci >= 0 && (state !== 'play' && state !== 'jam')) ci = -1;
  clearTimeout(seenTimer);
  if (ci >= 0 && !(taught & HOLD)) {
    if (hold) { if (realPreview(ci)) learnHold(); }
    else seenTimer = setTimeout(() => { if (inspecting === ci && realPreview(ci)) learnHold(); }, HOLD_MS);
  }
  if (ci === inspecting) return;
  inspecting = ci;
  if (st) showReach();
}
function learnHold() {
  if (taught & HOLD) return;
  learn(HOLD);
  // The marks go, and their words with them from the fronts' spoken names: the board is the same,
  // so labelFronts() on its own would take the names for up to date and keep the words.
  if (st) { showReach(); labelFronts(true); teach(); }
}

// A front: a tap, a click, Enter or Space sends it at once. A touch held HOLD_MS shows its
// forecast until it lifts, and that press sends nobody; a mouse shows it while over the front, a
// keyboard while the front has focus.
let holdTimer = 0, held = false;
function frontEvents(slot, ci) {
  slot.addEventListener('pointerdown', e => {
    held = false;
    clearTimeout(holdTimer);
    if (e.pointerType === 'mouse') return;
    holdTimer = setTimeout(() => { held = true; inspect(ci, true); }, HOLD_MS);
  });
  const lift = () => {
    clearTimeout(holdTimer);
    if (held) inspect(-1);
  };
  slot.addEventListener('pointerup', lift);
  slot.addEventListener('pointercancel', lift);
  slot.addEventListener('pointerleave', e => { lift(); if (e.pointerType === 'mouse' && inspecting === ci) inspect(-1); });
  slot.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') inspect(ci); });
  slot.addEventListener('focus', () => { labelFronts(true); if (slot.matches(':focus-visible')) inspect(ci); });
  slot.addEventListener('blur', () => { if (inspecting === ci) inspect(-1); });
  slot.addEventListener('contextmenu', e => e.preventDefault()); // a long press is an inspection, not a menu
  slot.addEventListener('click', e => {
    if (held && e.detail !== 0) { held = false; return; } // the end of a hold: it only looked
    held = false;
    onSend(ci);
  });
}

// ---------- the lessons, one line at a time ----------
// "Tap the front crew" on levels 1 to 3, until a crew member has been sent. On level 1, just after
// that, what the tick means, for LESSON_MS. On any level, the first time a crew member sleeps on a
// pad (for half a second, not just between two shots), what that means, until that crew member
// wakes (seen by the rules: it fires a shot) and it has been on screen at least LESSON_MS. And from
// level 4, "Hold a front crew to preview. Tap to send." until the player has held a front once
// (inspect): then the marks under the fronts go too. Only time on screen counts toward LESSON_MS:
// not while the line is hidden (out of room, a win, the page in the background, a message over it)
// or covered by every level shown over the game (openLevels).
// A lesson that has been on screen LESSON_MS counts as seen even when an undo or a restart cuts it
// short. The browser remembers each (TAUGHT_KEY).
const SENT = 1, PARK = 2, TICK_SEEN = 4, HOLD = 8;
const HINT_SEND = 'Tap the front crew';
const HINT_TICK = `${TICK} it finishes and frees its pad, ${IF_NONE}`;
const HINT_PARK = 'Sleeping crew keep a pad. Clear the cubes covering their colour.';
const HINT_HOLD = 'Hold a front crew to preview. Tap to send.';
const LESSON_MS = 2500;
let taught = Number(store.get(TAUGHT_KEY)) || 0;
if (taught === 2) taught = SENT | PARK; // the old count: 2 meant both lessons seen
let tickShown = -1;   // ms the tick lesson has been on screen, -1 while it has not come up
let lesson = null;    // the parking lesson: { id of its sleeper, ms on screen, whether it has woken }
let hintOn = 0;       // when the line on screen was last counted, 0 while none is on screen
function learn(what) { taught |= what; store.set(TAUGHT_KEY, taught); }
// Adds the time the lesson line has been on screen since it was last counted to that lesson.
function countHint(now) {
  if (!hintOn) return;
  const text = $('hint')._text;
  if (text === HINT_TICK && tickShown >= 0) tickShown += now - hintOn;
  if (text === HINT_PARK && lesson) lesson.shown += now - hintOn;
  hintOn = now;
}
function lessonBreak() {
  countHint(performance.now());
  hintOn = 0;
  if (lesson && lesson.shown >= LESSON_MS) learn(PARK);
  if (tickShown >= LESSON_MS) learn(TICK_SEEN);
  lesson = null; tickShown = -1;
}
function teach() {
  let text = '';
  const now = performance.now();
  countHint(now);
  if (state === 'play') {
    if (current <= TEACH_UNTIL && !(taught & SENT) && !att.sends.some(s => s[0] >= 0)) text = HINT_SEND; // a power-up used is no send
    else if (current === 0 && (taught & SENT) && !(taught & TICK_SEEN)) {
      if (tickShown < 0) tickShown = 0;
      if (tickShown < LESSON_MS) text = HINT_TICK;
      else { learn(TICK_SEEN); tickShown = -1; }
    }
    if (!text && !(taught & PARK)) {
      if (!lesson && !levelsAt) { // not while every level shows, nor until its close is handled: that time is no sleep (levelsClosed())
        const p = padState.find(p => p && p.who >= 0 && !p.awake && now - p.since >= 500);
        if (p) lesson = { id: p.who, shown: 0, woke: false };
      }
      if (lesson && lesson.woke && lesson.shown >= LESSON_MS) { learn(PARK); lesson = null; }
      if (lesson) text = HINT_PARK;
    }
    if (!text && current > TEACH_UNTIL && !(taught & HOLD)) text = HINT_HOLD;
  }
  const h = $('hint');
  if (h._text !== text) { h._text = text; h.innerHTML = text; }
  h.hidden = !text || !$('banner').hidden; // a message ("Level changed. Restarted.") goes first
  hintOn = !h.hidden && !levelsBox.open && document.visibilityState === 'visible' ? now : 0;
  placeFit();
}

// ---------- the one thing the player does: send the front of a line up to a pad ----------
function onSend(ci) {
  sound.unlock();
  if (armed === 'swap') { if (R.canPower(st, ci) && !stuck()) usePowerNow(ci); else { sound.nope(); buzz.tick(); } return; } // the swap's line (out of room a swap frees no pad)
  if (state !== 'play' || !st.columns[ci]?.length || !stageReady) return;
  if (R.freeSlot(st) < 0) {
    sound.nope(); buzz.tick();
    $('pads').animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(6px)' }, { transform: 'translateX(0)' }], { duration: 220 });
    return;
  }
  const keyboard = !!document.activeElement?.closest?.('#queues'); // keep a keyboard player's place
  const from = $('queues').children[ci].querySelector('.slot').getBoundingClientRect();
  const res = att.send(ci, LAND);
  tries.send(ci);
  sound.send(); buzz.tick();
  if (!(taught & SENT)) learn(SENT);
  boardChanged(true);
  saveAttempt();
  $('undo').disabled = false;
  renderQueues();
  renderPad(res.slot, from);
  sendDust(from, res.slot);
  if (res.revealed) {
    sound.reveal();
    const el = $('queues').children[ci].querySelector('.crew');
    if (!calm()) el?.animate([{ transform: 'rotateY(90deg) scale(0.8)' }, { transform: 'rotateY(0) scale(1)' }], { duration: 300, easing: 'ease-out' });
  }
  showReach(); teach();
  if (keyboard) $('queues').children[ci].querySelector('button')?.focus({ preventScroll: true });
}

// A send kicks up a little dust where the crew member jumped from, and the pad gives under it as it
// lands (the hop takes HOP_MS, flyFrom(), and touches down at about 0.88 of it) with a soft bump and a ring.
function sendDust(from, slot) {
  const c = st.palette[st.slots[slot]?.color] || '#fff';
  fx.ring(from.left + from.width / 2, from.bottom + 2, 'rgba(255, 255, 255, 0.85)', 4, 18, 0.22, 3);
  fx.spark(from.left + from.width / 2, from.bottom, c, 3, { speed: 110, up: 40, life: 0.3, size: 3 });
  sound.land();
  const pad = padEls[slot], g = gen;
  if (!pad || calm()) return;
  pad.animate([{ transform: 'none' }, { transform: 'translateY(5px) scale(1.12, 0.84)', offset: 0.3 }, { transform: 'translateY(-2px) scale(0.96, 1.05)', offset: 0.65 }, { transform: 'none' }], { duration: 260, delay: HOP_MS * 0.8, easing: 'ease-out' });
  setTimeout(() => {
    if (g !== gen || padEls[slot] !== pad || !st.slots[slot]) return; // the pads built again (an extra pad) or this one emptied (a lift)
    const r = pad.getBoundingClientRect();
    for (const [x, side] of [[r.left + 4, -1], [r.right - 4, 1]]) {
      fx.spark(x, r.bottom - 3, '#ffffff', 3, { speed: 70, up: 20, life: 0.4, size: 5, fall: 0 });
      fx.spark(x + side * 6, r.bottom - 3, c, 2, { speed: 120, up: 40, life: 0.35, size: 3.5 });
    }
  }, HOP_MS * 0.93); // just after it touches down (93 ms; 140 at 30 ticks a second)
}

// ---------- undo: the board as it was just before the last send ----------
function undo() {
  if ((state !== 'play' && state !== 'jam') || !att.canUndo) return;
  sound.unlock();
  const home = st.home; // the height the player left the camera at, kept through the undo (V.keepView)
  att.undo(); // counts it: a win after this is not a clean clear
  tries.undo();
  gen++;
  state = 'play'; jamClock = 0; winClock = 0; clock = 0;
  st = att.board;
  bursts.clear(); // the shots in the air are gone with the board they flew at
  V.keepView(look, att, home); // the board from before the send keeps the view on the screen now
  say('', 0);
  saveAttempt();
  showBoard();
  sound.undo(); buzz.tick();
}

// ---------- the loop ----------
// The rules run in ticks of FIRE_GAP (R.tickGame in js/logic.js): the shots that are due land, then
// every pad that can fire sends one. The screen only draws what each tick did, on the same clock.
// Before every tick R.pace() says how fast it runs: R.FAST times as fast while there is nothing to
// send (every pad taken, or every line empty), otherwise 1x however long the player thinks; 1x
// while a finger is down, and never faster than 1x while a crew member is still landing on its
// pad. The test players keep the same clock (tools/players.mjs).
function tick(dt) {
  let left = dt; // real seconds of this frame still to run
  for (;;) {
    speed = R.pace(st, pressed.size > 0);
    const need = (FIRE_GAP - clock) / speed; // real seconds until the next tick
    if (left < need) { clock += left * speed; break; }
    viewBeforeTick(dt > 0 ? (dt - left + need) / dt : 1, dt * speed); // how far into this frame the tick falls, and the frame at normal speed
    // The camera is about to swing round for crew who wait: the screen glides there first and this
    // tick waits for it, so the cube the swing is for shows when its shot leaves (js/view.js).
    if (V.swingFirst(look, st)) { clock = FIRE_GAP; break; }
    left -= need; clock = 0;
    const landing = st.slots.some(s => s && s.land > 0);
    const was = V.viewOf(st);
    const { landed, shots, gone } = R.tickGame(st);
    V.afterTick(look, was, st);
    for (const shot of shots) launch(shot);
    if (landed.length) afterHit(landed, gone);
    // What a send would do changes when a shot leaves or lands or a crew member lands (and, while
    // shots fly, with every tick: forecastFor keys on it).
    if (landed.length || shots.length || gone.length || landing) boardChanged(false);
  }
  showReach();
  teach();
  if (R.isWon(st)) {
    if (!fx.busy) { winClock += dt; if (winClock > 0.25) win(); }
    return;
  }
  if (R.isJammed(st) && !fx.busy) { jamClock += dt; if (jamClock > 0.8) jam(); } else jamClock = 0;
}

// A shot in the air, drawn from its record in the rules: from its pad to its cube, as far along as
// the rules' clock says, so the dot reaches the cube on the tick the rules land it. Its cube starts
// to flash just before.
function shotFor(f) {
  const r = padRect(f.slot);
  const b = st, g = gen;
  if (fx.shoot(r.left + r.width / 2, r.top + 6, st.palette[f.color], () => stage.screen(f.cell),
    () => (g !== gen ? 1 : (b.tick + clock / FIRE_GAP - f.from) / (f.at - f.from)),
    () => { if (g === gen) stage.flash(f.cell); })) bursts.add(f.cell);
}

// A shot has left a pad for its cube. The cube is taken now and goes when the rules land the shot.
// A crew member that was asleep on that pad has woken (the rules say so, whatever a frame saw).
function launch({ slot, shooter, freed, flight }) {
  shotFor(flight);
  const p = padState[slot];
  if (p && p.who === shooter.id && !p.awake) {
    padState[slot] = { ...p, awake: true, since: performance.now() };
    announce(`${names()[shooter.color]} wakes on pad ${slot + 1}`);
  }
  if (lesson && lesson.id === shooter.id) lesson.woke = true;
  setCount(slot, shooter);
  recoil(slot);
  if (freed) leave(slot);
}

// A crew member with nothing left to do leaves at once: its pad is free for the next one right
// away, and the leaving picture is a copy laid over the page that nothing waits for.
function leave(slot) {
  const el = padEls[slot]?.firstChild;
  const r = el?.getBoundingClientRect();
  renderPad(slot);
  announce(`Pad ${slot + 1} is free`);
  // Crew finishing close together make a combo (js/juice.js): its word, a note a step higher each
  // time, a shake that grows with it. The progress bar bumps for every crew member done.
  const color = el?.style.getPropertyValue('--c') || '#ffc531';
  const combo = juice.done(performance.now(), color);
  if (combo >= 2) { sound.combo(combo); juice.shake(Math.min(6, 1 + combo), 240); } else sound.done();
  const bump = () => { if (!calm()) $('progress').animate([{ transform: 'scaleY(1)' }, { transform: 'scaleY(1.7)', offset: 0.3 }, { transform: 'scaleY(1)' }], { duration: 260, easing: 'ease-out' }); };
  if (!el) { bump(); return; }
  Object.assign(el.style, { position: 'fixed', left: `${r.left}px`, top: `${r.top}px`, margin: '0', zIndex: '5' });
  document.body.appendChild(el);
  leavers.add(el);
  const gone = () => { el.remove(); leavers.delete(el); };
  const x = r.left + r.width / 2, y = r.top + r.height / 2;
  fx.poof(x, y, color);
  const full = fullOf.get(el.dataset.id) ?? fullOf.get(Number(el.dataset.id));
  if (full) fx.float(`+${full}`, x, r.top - 34, color, combo >= 2 ? 26 : 22);
  // Its cubes fly up to the progress bar as a sparkle, and the bar bumps as it arrives.
  const bar = $('progress').getBoundingClientRect();
  if (bar.width > 0) fx.comet(x, r.top, bar.left + bar.width * (st.cleared / Math.max(1, st.total)), bar.top + bar.height / 2, color, 0.5, bump); else bump();
  // A happy hop: it springs up and spins, swells, and pops away into its sparkles.
  el.animate(calm() ? [{ opacity: 1 }, { opacity: 0 }] : [
    { transform: 'none', opacity: 1 },
    { transform: 'translateY(4px) scale(1.2, 0.8)', opacity: 1, offset: 0.15 },
    { transform: 'translateY(-26px) scale(0.86, 1.18) rotate(-12deg)', opacity: 1, offset: 0.45 },
    { transform: 'translateY(-36px) scale(1.3) rotate(8deg)', opacity: 1, offset: 0.75 },
    { transform: 'translateY(-38px) scale(0.2) rotate(20deg)', opacity: 0 },
  ], { duration: 420, easing: 'cubic-bezier(.3,.6,.5,1)' }).finished.then(gone, gone);
}

// Shots have landed, this tick, by the rules: their cubes pop now, the progress bar moves, a
// colour whose last cube went gets its pulse and chime, and crew whose colour is gone leave (a
// dealt level never needs that last part: its crew carry exactly as many shots as their colour
// has cubes).
function afterHit(landed, gone) {
  // Only the cube a drawn ball lands on bursts (chips, puff and two sparks); the rest swell and pop
  // (19dec: a big volley lands dozens a tick, and sparks on each made a cloud over the cubes).
  // The bursting cubes share the frame's chips (js/render.js CHIPS_A_FRAME).
  const drawn = landed.map(cell => bursts.delete(cell)), together = Math.max(1, drawn.filter(Boolean).length);
  for (let k = 0; k < landed.length; k++) {
    const cell = landed[k];
    stage.hit(cell, together, drawn[k]);
    const p = drawn[k] && stage.screen(cell);
    if (p) fx.hit(p.x, p.y, st.palette[L.model.cells[cell] - 1]);
  }
  sound.pop(); buzz.tick(110);
  progress();
  for (const cell of landed) {
    const c = L.model.cells[cell] - 1;
    if (c >= 0 && st.remaining[c] === 0 && !clearedColours.has(c)) { clearedColours.add(c); colourCleared(c); }
  }
  if (!gone.length) return;
  let queues = false;
  for (const g of gone) {
    if (g.where === 'slot') leave(g.slot);
    else queues = true;
  }
  if (queues) renderQueues();
}

function progress() {
  const f = st.cleared / Math.max(1, st.total);
  $('progress').firstChild.style.transform = `scaleX(${f})`;
  // Half the sculpture gone, then three quarters: a word, a chime and a sparkle off the bar. A board
  // drawn already past a mark (an undo, a level come back to) says nothing for it (showBoard()).
  const mark = f >= 0.75 ? 2 : f >= 0.5 ? 1 : 0;
  if (mark > passed && f < 1) {
    passed = mark;
    juice.say(mark === 1 ? 'Halfway!' : 'Nearly there!', '#ffc531', 2);
    sound.milestone();
    const b = $('progress').getBoundingClientRect();
    if (b.width > 0) fx.spark(b.left + b.width * f, b.top + b.height / 2, '#ffc531', 8, { speed: 200, up: 40, life: 0.6, size: 5, star: true, fall: 300 });
    if (!calm()) $('progress').animate([{ transform: 'scaleY(1)' }, { transform: 'scaleY(2)', offset: 0.3 }, { transform: 'scaleY(1)' }], { duration: 420, easing: 'ease-out' });
  }
}

function colourCleared(c) {
  const col = st.palette[c];
  stage.cleared(c);
  if (!calm()) $('progress').animate([ // the bar's bump, still with reduced motion
    { boxShadow: `0 0 0 0 ${col}`, transform: 'scaleY(1)' },
    { boxShadow: `0 0 0 4px ${col}`, transform: 'scaleY(1.8)', offset: 0.3 },
    { boxShadow: '0 0 0 9px transparent', transform: 'scaleY(1)' },
  ], { duration: 560, easing: 'ease-out' });
  if (!R.isWon(st)) { sound.clear(); buzz.tick(0); juice.shake(4, 260); } // the last colour gets the win's own fanfare
}

// Won: confetti, then the next level by itself. A win with no undo in this attempt is a clean
// clear: the banner says so and the level keeps a star. The ending comes after the last level,
// and as soon as every level has been won, whichever was the last one missing.
function win() {
  state = 'won';
  tries.won();
  armed = null; showPower();
  const clean = att.undos === 0;
  $('undo').disabled = true;
  closePreview(); inspect(-1); teach();
  forgetAttempt(current);
  wonOn[current] = shapeOf(current); store.set(PRINTS_KEY, JSON.stringify(wonOn)); // what the marks below were won on
  clearedMask |= bit(current);
  store.set(CLEARED_KEY, clearedMask);
  if (clean) { cleanMask |= bit(current); store.set(CLEAN_KEY, cleanMask); }
  const stars = starsFor(att.undos), newBest = stars > bestStars[current];
  if (newBest) { bestStars[current] = stars; store.set(STARS_KEY, bestStars.join('')); }
  showStar();
  // Zoomed in, the picture eases back to the whole sculpture in 300 ms, and then the card rises, so
  // the spot cleared last and the pads show whole (19dec).
  const zoomed = lens.zoom > 1.001 || !!lens.panX || !!lens.panY;
  fitLens(300);
  stage.finale(); fx.party(); buzz.tick(0);
  // A white flash over the stage and a shake as the last cube goes.
  juice.shake(8, 420);
  if (!calm()) $('flash').animate([{ opacity: 0.3 }, { opacity: 0 }], { duration: 160, easing: 'ease-out' });
  juice.hush(); fx.floats.length = 0; // the card says it all now
  if (current === LAST || (clearedMask & ALL) === ALL) return ending();
  store.set(SAVE_KEY, current + 1); // a page stopped during the confetti comes back on the next level
  sound.win();
  const card = () => sayWon(`${LEVELS[current].name} popped!${clean ? ' Clean clear' : ''}`, stars, newBest);
  const late = zoomed && !calm() ? 300 : 0; // zoomed in, the card waits for the ease out, and the next level as long
  if (late) { const g0 = gen; setTimeout(() => { if (g0 === gen) card(); }, late); }
  else card();
  // With every level showing, the next level waits for the page to close, so the tiles and Restart
  // stay on the level just won; a tile or Restart picked there starts its own level instead (gen).
  const g = gen;
  const next = () => {
    if (g !== gen) return;
    if (levelsBox.open) levelsBox.addEventListener('close', next, { once: true });
    else start(current + 1);
  };
  setTimeout(next, NEXT_AFTER + late);
}

// The ending stays, with confetti now and then, until a tap starts level 1. It says "All 20
// cleared", and counts one more full clear, when every level has been won since the last full
// clear; reaching level 20 without that (the arrows, the address) is "Level 20 cleared". Under it,
// how many levels have their clean-clear star ("7 of 20 clean clears"), or "All 20 clean" once
// every one has.
function ending() {
  state = 'done';
  showPower();
  const full = (clearedMask & ALL) === ALL;
  if (full) {
    allCleared++;
    store.set(DONE_KEY, allCleared);
    clearedMask = 0;
    store.set(CLEARED_KEY, 0);
  }
  store.set(SAVE_KEY, 0);
  sound.allClear();
  say('', 0);
  $('ending-title').textContent = full ? `All ${LEVELS.length} cleared` : `Level ${LEVELS.length} cleared`;
  const stars = LEVELS.filter((_, n) => cleanMask & bit(n)).length;
  $('ending-sub').textContent = `${stars === LEVELS.length ? `All ${stars} clean` : `${stars} of ${LEVELS.length} clean clears`}. Tap to play again`;
  $('ending').hidden = false;
  const g = gen;
  const more = () => {
    if (g !== gen || state !== 'done') return;
    if (!levelsBox.open && document.visibilityState === 'visible') { fx.party(); stage.finale(); } // none piles up under the page or on a hidden page (frame())
    partyTimer = setTimeout(more, 2600);
  };
  partyTimer = setTimeout(more, 2600);
}

// Out of room: every pad is full and none of them can hit anything. A tap takes back the last send.
function jam() {
  state = 'jam';
  tries.jam();
  sound.jam(); buzz.tick(0);
  closePreview(); inspect(-1); teach();
  padEls.forEach(p => p.classList.add('stuck'));
  saveAttempt();
  armed = null; showPower(); juice.hush();
  const kind = st.power && st.power.kind;
  if (powerRescues()) say(`Out of room. ${kind === 'pad' ? 'Use your extra pad' : 'Lift a crew member off a pad'}, or tap to ${att.canUndo ? 'undo' : 'try again'}.`, 0);
  else say(att.canUndo ? 'Out of room. Tap to undo your last send.' : 'Out of room. Tap to try again.', 0);
  // A bump: the stage shakes, the sculpture squashes, the pads jolt, and the crew on them wobble
  // dizzily while the message bounces in (css/game.css .pad.stuck, .banner.jam).
  $('banner').classList.add('jam');
  juice.shake(6, 360);
  stage.kick(2.2);
  if (!calm()) $('pads').animate([{ transform: 'none' }, { transform: 'translateX(-7px) rotate(-1deg)', offset: 0.12 }, { transform: 'translateX(6px) rotate(1deg)', offset: 0.3 }, { transform: 'translateX(-4px)', offset: 0.5 }, { transform: 'translateX(3px)', offset: 0.7 }, { transform: 'translateX(-1px)', offset: 0.85 }, { transform: 'none' }], { duration: 520, easing: 'ease-out' });
}

// The tap after running out of room, on the ending, or with a line's preview open, anywhere but
// the top bar (a preview closes on any tap, the top bar's too). It is taken before any button
// under the finger sees it, so it never also sends a crew member. Out of room, a tap behind the
// front of a line still opens that line, to look before undoing. The end of a touch held on a
// front only looked, so it does nothing here either. Only a real tap or key counts: the haptic
// switch's own click (js/audio.js) is not one.
window.addEventListener('click', e => {
  if (!e.isTrusted) return;
  touchedAt = Date.now(); // a key, or assistive tech, can click with no pointer down
  if (held && e.detail !== 0) {
    held = false;
    e.stopPropagation(); e.preventDefault();
    return;
  }
  if (previewOf >= 0) {
    e.stopPropagation(); e.preventDefault();
    closePreview();
    return;
  }
  if (state !== 'jam' && state !== 'done') return;
  if (e.target instanceof Element && e.target.closest('.top, #levels, #fit')) return; // the fit button only zooms out, never undoes
  if (state === 'jam' && e.target instanceof Element && (e.target.closest('#power') || (armed === 'lift' && padEls.some((p, i) => st.slots[i] && p.contains(e.target))) || (armed === 'swap' && e.target.closest('#queues')))) return; // the power-up, and the taken pad or the line it asks for
  if (state === 'jam' && e.target instanceof Element && e.target.closest('#queues .rear')) return;
  if (e.target === $('gl') && dragged > 8) return; // turning the sculpture is not a tap
  e.stopPropagation(); e.preventDefault();
  if (state === 'done') start(0);
  else if (att.canUndo) undo();
  else start(current, true);
}, true);
window.addEventListener('keydown', e => { touchedAt = Date.now(); if (e.key === 'Escape') closePreview(); }); // a key counts as a touch
// Every new press starts clean: a hold whose click never came (some browsers drop it after a long
// press) must not swallow the next tap, wherever it lands. While a finger is down (holding a front,
// turning the sculpture) the ticks run at 1x, even with every pad taken (R.pace).
window.addEventListener('pointerdown', e => { held = false; pressed.add(e.pointerId); touchedAt = Date.now(); }, true);
window.addEventListener('pointermove', () => { touchedAt = Date.now(); }, true); // a mouse moving over the page counts too (hovering a front reads its forecast)
const lifted = e => { pressed.delete(e.pointerId); };
window.addEventListener('pointerup', lifted, true);
window.addEventListener('pointercancel', lifted, true);
window.addEventListener('blur', () => pressed.clear()); // a lift that will never come

let last = performance.now(), prevFrame = last;
function frame(now) {
  const dt = Math.max(0, Math.min(0.05, (now - last) / 1000)); // the first frame's time can come before the script's
  last = now;
  fcSpent = 0; // one forecast a frame (forecastFor)
  // Where things are on the page, read before this frame changes anything (one layout, not one a shot).
  padRects = null;
  stage.measure();
  const wall = Date.now();
  // The frames stopped that long: the page was away. A touch since the last frame came after it
  // (one handled before this frame, or after the page showed and said so first).
  if (wall - lastWall >= AWAY_MS) reopened(lastWall);
  lastWall = wall;
  if (!levelsBox.open) V.handFrame(look, dt, att, state === 'play'); // a flick turns on before the ticks, so they look from where it is drawn
  if (state === 'play' && stageReady && !levelsBox.open) tick(dt); // the rules wait while every level shows
  // Play time (js/tries.js): the level on the screen, not under the level page.
  if ((state === 'play' || state === 'jam') && !levelsBox.open && document.visibilityState === 'visible') tries.tick(now - prevFrame);
  prevFrame = now;
  if (!levelsBox.open) { // and the page covers the whole game, so nothing under it moves or is drawn
    showView(dt);
    lensFrame(dt);
    stage.update(dt);
    fx.cube = stage.cubePx || 8; // what fx draws over the sculpture is sized from one cube (19dec)
    fx.update(dt);
  }
  requestAnimationFrame(frame);
}

// The win: its words, then its stars popping in one by one with sparkles, "New best" when it beat
// the level's best so far, and three tiles: the cubes popped (counting up), the best combo and the
// undos taken.
function sayWon(text, stars, newBest) {
  const cubes = st.total, combo = juice.best, undos = att.undos;
  const b = $('banner');
  clearTimeout(bannerTimer);
  b.classList.remove('jam');
  b.innerHTML = `<span class="won"></span><span class="stars">${starRow(stars)}</span>${newBest ? '<b class="best">New best</b>' : ''}` +
    `<span class="tiles" aria-hidden="true"><span class="tile t1"><small>Cubes</small><b></b></span><span class="tile t2"><small>Best combo</small><b>x${Math.max(1, combo)}</b></span><span class="tile t3"><small>Undos</small><b>${undos}</b></span></span>`;
  b.firstChild.textContent = text;
  b.setAttribute('aria-label', `${text}. ${stars} star${stars > 1 ? 's' : ''}${newBest ? ', a new best' : ''}`);
  b.classList.add('win');
  b.hidden = false;
  $('rays').hidden = false; // a slow burst of light turning behind the card (css/game.css .rays)
  juice.count(b.querySelector('.t1 b'), cubes, 800, 750); // as its tile lands (css/game.css .tile)
  for (let k = 0; k < stars; k++) sound.star(k);
  // Sparkles off each lit star as it lands (css/game.css: they pop in 0.25 s apart), drawn in the
  // card itself: it stands over the effects canvas (#fx), which would hide them. Where the star is
  // in its row is read as it lands (an svg has no offsetLeft), undoing the card's own scale then.
  const g = gen;
  if (!calm()) b.querySelectorAll('.stars svg.on').forEach((svg, k) => setTimeout(() => {
    if (g !== gen) return;
    const row = svg.parentElement, box = row.getBoundingClientRect(), r = svg.getBoundingClientRect();
    const sc = box.width / (row.offsetWidth || box.width) || 1;
    const x = (r.left - box.left + r.width / 2) / sc, y = (r.top - box.top + r.height / 2) / sc;
    for (let j = 0; j < 7; j++) {
      const spark = document.createElement('i'), a = (j / 7) * 2 * Math.PI + Math.random() * 0.5, d = 34 + Math.random() * 24;
      spark.className = 'spark';
      spark.style.left = `${x.toFixed(1)}px`; spark.style.top = `${y.toFixed(1)}px`;
      row.append(spark);
      spark.animate([
        { transform: 'translate(0, 0) scale(0.4)', opacity: 1 },
        { transform: `translate(${(Math.cos(a) * d).toFixed(1)}px, ${(Math.sin(a) * d - 10).toFixed(1)}px) scale(1) rotate(90deg)`, opacity: 1, offset: 0.5 },
        { transform: `translate(${(Math.cos(a) * d * 1.3).toFixed(1)}px, ${(Math.sin(a) * d * 1.3 + 8).toFixed(1)}px) scale(0.2) rotate(180deg)`, opacity: 0 },
      ], { duration: 600, easing: 'ease-out' }).onfinish = () => spark.remove(); // unseen after (css: opacity 0)
    }
  }, 420 + k * 250));
}

function say(text, ms) {
  const b = $('banner');
  clearTimeout(bannerTimer);
  b.classList.remove('win', 'jam'); b.removeAttribute('aria-label');
  $('rays').hidden = true;
  if (!text) { b.hidden = true; return; }
  b.textContent = text;
  b.hidden = false;
  if (ms) bannerTimer = setTimeout(() => { b.hidden = true; }, ms);
}

// ---------- a new version of the game ----------
// On a fresh load, when the page comes back into view, and when the iPhone app comes back to the
// front (ios-app/App.js), it asks for the live page and compares its build with its own. When
// there is a new one, every file of it is fetched again first; only when every one came back whole
// does the new version load, and only at a level boundary: a level with nothing sent or undone,
// the start of another level, or the ending. Otherwise it keeps playing this version and tries
// again next time. A level left half-played is kept (saveAttempt) and checked against the new
// version when it comes back.
// Reopened (the page freshly loaded, or back after AWAY_MS or more away: hidden that long, or its
// frames stopped that long while iOS held the app), the new version loads at once even in the
// middle of a level, until the first touch: the level is saved as it is first, and comes back as it
// was left, or starts again when the new version changed it (savedAttempt). After a touch it waits
// for a level boundary as before.
// (vendor/RoundedBoxGeometry.js is no longer used but stays in place: older versions still fetch it
// here before they load a new one.)
const FRESH = ['css/game.css', 'js/main.js', 'js/view.js', 'js/report.js', 'js/render.js', 'js/fx.js', 'js/audio.js', 'js/levels.js', 'js/logic.js', 'js/models.js',
  'vendor/three.module.js', 'vendor/three.core.js'];
let checking = 0; // when the check out now started (Date.now), 0 when none is
FRESH.push('js/juice.js'); // the cartoon moments (js/juice.js) must come through whole as well
// The version the page last reloaded to load, and when: "abc1234@1762850000000".
const lastReload = () => { const [build, at] = String(store.get(UPDATE_KEY) || '').split('@'); return { build, at: Number(at) || 0 }; };
if (lastReload().build === BUILD) store.remove(UPDATE_KEY); // that reload worked
// The live page's build, fetched past every cache; '' when it is not there, a throw when it does
// not answer within LIVE_MS.
async function liveBuild() {
  const page = await fetch(location.pathname, { cache: 'reload', signal: globalThis.AbortSignal?.timeout?.(LIVE_MS) });
  return (page.ok && /<meta name="build" content="([^"]*)"/.exec(await page.text())?.[1]) || '';
}
async function checkForUpdate() {
  if (BUILD === 'dev' || newBuild || Date.now() - checking < CHECK_MS) return;
  const started = checking = Date.now();
  try {
    const live = await liveBuild();
    if (!live || live === BUILD || live === 'dev') return;
    // The page reloaded for this version under a minute ago and still came back old: give the cache
    // time to let go, then try again (the next check after that, at a level boundary as always).
    const was = lastReload();
    if (was.build === live && Math.abs(Date.now() - was.at) < RETRY_MS) return;
    const got = await Promise.all(FRESH.map(f => fetch(f, { cache: 'reload' }).then(r => r.ok && r.arrayBuffer().then(() => true), () => false)));
    if (!got.every(Boolean)) return failed(); // a file did not come: no mix of old and new, try again later
    if (checking !== started) return; // a newer check is out (this one was held past CHECK_MS): it decides
    newBuild = live;
    loadNewBuildWhenFree();
  } catch { failed(); /* offline: soon again while untouched, else next time */ } finally { if (checking === started) checking = 0; }
}
// `at`: a touch after it came after the page came back.
function reopened(at = Date.now()) {
  reopenedAt = at; rechecks = 0;
  recheck();
}
const recheck = () => (newBuild ? loadNewBuildWhenFree() : checkForUpdate());
// A check that did not answer (offline, too slow) before the first touch since the page came back
// is tried again RECHECK_MS later, up to 3 times, while the page shows: a phone just back is often
// still reconnecting.
let rechecks = 0, recheckTimer = 0;
function failed() {
  if (recheckTimer || rechecks >= 3 || reopenedAt <= touchedAt) return;
  rechecks++;
  recheckTimer = setTimeout(() => { recheckTimer = 0; if (reopenedAt > touchedAt && document.visibilityState === 'visible') recheck(); }, RECHECK_MS);
}
// The new version loads now when nothing is lost by it: at the ending, on a level with nothing sent
// or undone, or reopened and not touched since, with the level saved as it is now. First it asks the
// live page again (a phone just back is often offline, and a reload that fails leaves the game on an
// error page) and goes only if it still answers with the new version and nothing is lost by it yet.
// When the live page has moved on to another version, that one is checked for instead (its files
// fetched first). Never while every level shows: the page is in use, and a tile or Restart there is
// a level boundary that loads it (start()).
const untouched = () => (state === 'play' || state === 'jam') && reopenedAt > touchedAt;
const free = () => newBuild && !levelsBox.open && (state === 'done' || (state === 'play' && !att.sends.length && !att.undos) || untouched());
async function loadNewBuildWhenFree() {
  if (!free()) return;
  const live = await liveBuild().catch(failed); // undefined when it did not answer
  if (live && live !== newBuild) { newBuild = ''; checkForUpdate(); return; }
  if (live !== newBuild || !free()) return;
  if (state === 'done') reloadAt(0);
  else if (state === 'play' && !att.sends.length && !att.undos) reloadAt(current);
  else { saveAttempt(); reloadAt(current); }
}
// The page is left for the new version: from here on nothing plays and nothing is saved, so a
// restart that has just forgotten its attempt is not saved again as the page goes. Not while
// storage (blocked or full) does not hold a level left half-played this visit exactly as it was
// left: the reload would lose it, so the new version waits (false).
function reloadAt(n) {
  if (![...kept].every(([k, a]) => store.get(ATTEMPT_KEY(k)) === attemptText(k, a))) return false;
  state = 'gone';
  store.set(SAVE_KEY, n);
  store.set(UPDATE_KEY, `${newBuild}@${Date.now()}`);
  const u = new URL(location.href);
  u.searchParams.delete('level'); // the saved level decides, so a page iOS stops later comes back right
  if (store.get(SAVE_KEY) !== String(n)) u.searchParams.set('level', n + 1); // storage blocked
  location.replace(u.href);
  return true;
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    const away = hiddenAt && Date.now() - hiddenAt >= AWAY_MS;
    hiddenAt = 0;
    if (away) reopened(); else checkForUpdate();
  } else { hiddenAt = Date.now(); saveAttempt(); pressed.clear(); if (st) teach(); } // iOS may stop the page from here on: keep the board as it is; a lesson stops counting
});
window.addEventListener('pagehide', () => saveAttempt());
window.addEventListener('pageshow', e => { if (e.persisted) checkForUpdate(); });

// ---------- the view: the player turns and tilts the sculpture ----------
// The crew hit only what the camera sees, so the view is part of the board (st.yaw, st.pitch and
// st.spin in js/logic.js) and the screen draws the board's view as the rules turn it (js/view.js). A finger
// or a mouse on the sculpture takes the view: sideways turns the sculpture, up and down tilts the
// camera, and before every tick while it is held the board takes the view the player sees
// (att.view, kept in the attempt, so a saved attempt plays back to the same cubes). Let go, a
// flick keeps it turning a moment; then it rests, and the sculpture takes up its own turn again,
// gently. Between levels and when out of room nothing ticks, and it just turns.
//
// A finger on the sculpture only turns and tilts it: the crew always hit the cube of their colour
// nearest the front, so turning the sculpture is how the player aims them. (A lens above the thumb
// that aimed them at the point under the finger came on 27nov and went on 1dec: it got in the way.
// The rules still read a finger's aim in an attempt saved in between, R.setAim, so it plays back.)
const look = V.newLook(); // the view on the screen and who has it (js/view.js)

// Before each tick: while the player has the sculpture, the board takes their view as it was at the
// tick's moment in the frame, `part` of the way through this frame, `dt` long at normal speed (and
// drops any aim an old attempt left); after the rest the sculpture's own turn comes back (V.beforeTick).
const viewBeforeTick = (part = 1, dt = 0) => V.beforeTick(look, att, null, part, dt);

// A level's start, or a level coming back: the screen shows the board's view as it is. A board
// left standing still (a page closed mid-drag) takes up its turn again. An aim left by a finger in
// an attempt saved 27nov to 1dec goes before the next tick, whichever way the view goes on, and the
// attempt keeps that (att.view), so it plays back the same.
function lookAtBoard() {
  if (st.aimAt) att.view(st.yaw, st.pitch, st.spin);
  V.settleOn(look, st);
  if (look.hand !== 'drag' && look.hand !== 'hold') look.hand = st.spin < R.TURN ? 'ramp' : 'auto';
}

// After the ticks: the screen shows the board's own view, as far as it has turned between two ticks,
// or the player's (V.boardFrame).
function showView(dt) {
  V.boardFrame(look, dt, st, state === 'play' && !!st, clock / FIRE_GAP, FIRE_GAP);
  stage.setView(look.yaw, look.pitch);
}

// The pinch (19dec): two fingers zoom the picture in and out about the point between them, and
// moving them together pans it. It follows the fingers exactly and stops dead at both ends, from the
// whole sculpture (1 time) to where a cube shows 45 px (V.zoomMax: at least 1.5 and at most 6.5
// times), and the picture never leaves the whole sculpture's frame. One finger turns and tilts as
// before, by less the more it is zoomed, so the cubes under it keep up (V.drag). A second finger
// ends a drag where it is (no fling); after a pinch nothing turns until every finger is up. The
// lens is the screen's alone: the rules and the crew still aim at the whole sculpture. The maths is
// in js/view.js (the lens), tested in test/view.test.mjs.
const lens = { zoom: 1, panX: 0, panY: 0 };
let lensEase = null; // { t, ms, from }: easing back to the whole sculpture (fitLens)
// A page point in parts of the stage's width and height from its top left corner (V.frameAt's u, v).
const stageAt = (x, y, r = $('gl').getBoundingClientRect()) => [(x - r.left) / (r.width || 1), (y - r.top) / (r.height || 1)];
const zoomMost = () => V.zoomMax(stage.cube1);
function putLens(l) {
  lens.zoom = l.zoom; lens.panX = l.panX; lens.panY = l.panY;
  showFit();
}
// Straight to zoom z with the window's centre at (px, py), kept inside the frame (the tests' hook,
// and every level's start).
function setLens(z, px, py) {
  lensEase = null;
  putLens(V.lensAt(z, px, py, 0.5, 0.5, zoomMost()));
}
// Back to the whole sculpture over `ms` (at once with reduced motion).
function fitLens(ms = V.FIT_MS) {
  if (calm() || ms <= 0 || (lens.zoom <= 1.001 && !lens.panX && !lens.panY)) return setLens(1, 0, 0);
  lensEase = { t: 0, ms, from: { ...lens } };
  showFit();
}
function lensFrame(dt) {
  if (lensEase) {
    lensEase.t += dt * 1000;
    const l = V.easeHome(lensEase.from, lensEase.t, lensEase.ms);
    if (lensEase.t >= lensEase.ms) lensEase = null;
    putLens(l);
  }
  // The most zoom shrank under it (the phone turned, the window or the camera's height changed): the
  // zoom comes down to it about the middle of the window at once, so the next pinch or key starts there.
  const most = zoomMost();
  if (!lensEase && lens.zoom > most + 1e-9) { const [fx, fy] = V.frameAt(lens, 0.5, 0.5); putLens(V.lensAt(most, fx, fy, 0.5, 0.5, most)); }
  stage.zoom = lens.zoom; stage.panX = lens.panX; stage.panY = lens.panY;
}
function showFit() { $('fit').hidden = !V.fitShown(lens.zoom, !!lensEase); placeFit(); }
// The fit button stands just above a hint or a message under it (19dec): in the bottom right corner
// of a phone it covered the end of "Hold a front crew to preview. Tap to send." Measured only when
// what is under it changes; teach() asks every frame.
let fitKey = '';
function placeFit() {
  const f = $('fit');
  if (f.hidden) return;
  const h = $('hint'), b = $('banner');
  const under = !h.hidden ? h : !b.hidden ? b : null;
  const key = under ? `${under.id}|${under.textContent}|${innerWidth}x${innerHeight}` : '';
  if (key === fitKey) return;
  fitKey = key;
  f.style.bottom = '';
  if (!under) return;
  const s = $('stage').getBoundingClientRect(), u = under.getBoundingClientRect(), r = f.getBoundingClientRect();
  if (u.right > r.left - 6 && u.bottom > r.top - 6) f.style.bottom = `${Math.round(s.bottom - u.top + 8)}px`;
}
// Zoomed by `k` about page point (x, y): the point under it stays under it.
function zoomAbout(k, x, y) {
  const [u, v] = stageAt(x, y);
  lensEase = null;
  putLens(V.zoomAbout(lens, k, u, v, zoomMost()));
}
$('fit').addEventListener('click', () => fitLens(V.FIT_MS));

{
  const cv = $('gl');
  const fingers = new Map(); // pointer id -> { x, y, type }, every finger (or mouse button) down on the stage
  let finger = null, lastX = 0, lastY = 0, lastT = 0, vy = 0, vp = 0;
  let pinch = null;  // { d0, z0, fx, fy }: the spread and zoom it went from, and the frame point between the fingers
  let after = false; // a pinch ended: nothing turns until every finger is up
  // The first two fingers down: how far apart, and the point between them.
  const two = () => { const [a, b] = fingers.values(); return { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 }; };
  // The pinch takes up from the fingers as they are now (two coming down, or a third lifting).
  const pinchFrom = () => {
    const { d, mx, my } = two();
    const [fx, fy] = V.frameAt(lens, ...stageAt(mx, my, cv.getBoundingClientRect()));
    pinch = { d0: Math.max(1, d), z0: lens.zoom, fx, fy, seen: { ...lens } };
  };
  cv.addEventListener('pointerdown', e => {
    sound.unlock();
    // A mouse and a touch together are not a pinch: only pointers of the first one's kind count.
    if (fingers.size && fingers.values().next().value.type !== e.pointerType) return;
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY, type: e.pointerType });
    cv.setPointerCapture(e.pointerId);
    if (fingers.size === 2) {
      // The drag stops where it is, with no fling, and the pinch starts. A pinch is never a tap. The
      // player keeps the view, still (V.hold): nothing turns on its own, and no rest counts down,
      // until every finger is up (end()). Let go here, the rest ran out under the fingers and the
      // sculpture slid round in the middle of a pinch.
      if (!levelsBox.open) V.hold(look);
      finger = null;
      dragged = Infinity;
      lensEase = null;
      pinchFrom();
      showFit();
      return;
    }
    if (fingers.size > 2 || after || finger !== null) return;
    finger = e.pointerId;
    dragged = 0;
    lastX = e.clientX; lastY = e.clientY; lastT = e.timeStamp; vy = vp = 0;
    V.grab(look);
  });
  // The speed is distance over time, smoothed over about 60 ms, so it does not depend on how often
  // the screen reports the finger.
  cv.addEventListener('pointermove', e => {
    const f = fingers.get(e.pointerId);
    if (!f) return;
    f.x = e.clientX; f.y = e.clientY;
    if (pinch && fingers.size >= 2) {
      // Something else moved the picture under the fingers (a win easing back to the whole sculpture,
      // a restart): the pinch takes up from the picture as it is now, and waits while an ease runs.
      const was = pinch.seen;
      if (lensEase || lens.zoom !== was.zoom || lens.panX !== was.panX || lens.panY !== was.panY) { pinchFrom(); if (lensEase) return; }
      const { d, mx, my } = two(), [u, v] = stageAt(mx, my, cv.getBoundingClientRect());
      const z = (pinch.z0 * d) / pinch.d0, l = V.lensAt(z, pinch.fx, pinch.fy, u, v, zoomMost());
      // Stopped at an end or an edge, the pinch takes up from there, so the fingers coming back move
      // the picture at once.
      if (l.zoom !== z) { pinch.d0 = Math.max(1, d); pinch.z0 = l.zoom; }
      [pinch.fx, pinch.fy] = V.frameAt(l, u, v);
      putLens(l);
      pinch.seen = { ...lens };
      return;
    }
    if (e.pointerId !== finger || look.hand !== 'drag') return; // let go as every level opened over it (openLevels)
    const dx = e.clientX - lastX, dy = e.clientY - lastY, ms = e.timeStamp - lastT;
    const y0 = look.yaw, p0 = look.pitch;
    V.drag(look, dx, dy, lens.zoom);
    if (ms > 0) {
      const k = Math.min(1, ms / 60);
      vy += ((look.yaw - y0) / (ms / 1000) - vy) * k;
      vp += ((look.pitch - p0) / (ms / 1000) - vp) * k;
    }
    dragged += Math.abs(dx) + Math.abs(dy); // on the screen, whatever the zoom
    lastX = e.clientX; lastY = e.clientY; lastT = e.timeStamp;
  });
  // Let go: a finger still moving leaves it turning (at most V.FLING); one that stopped first leaves
  // it still.
  const end = e => {
    if (!fingers.delete(e.pointerId)) return;
    if (pinch) {
      if (fingers.size >= 2) pinchFrom(); // a third finger lifted: the two left pinch on from here
      else { pinch = null; after = fingers.size > 0; }
      if (!fingers.size && look.hand === 'hold') V.letGo(look, 0, 0); // all up: the usual rest, then its own turn
      return;
    }
    if (after && !fingers.size) {
      // The finger left after a pinch lifted: it turned nothing, and the rest starts only now.
      after = false;
      if (look.hand === 'hold') V.letGo(look, 0, 0);
      return;
    }
    if (!fingers.size) after = false;
    if (e.pointerId !== finger) return;
    finger = null;
    if (look.hand !== 'drag') return; // let go already, as every level opened over it
    const still = e.timeStamp - lastT > 90;
    V.letGo(look, still ? 0 : vy, still ? 0 : vp);
  };
  cv.addEventListener('pointerup', end);
  cv.addEventListener('pointercancel', end);
  cv.addEventListener('lostpointercapture', end);
  // The page lost the focus or went out of sight with fingers down: their lifts may never come, so
  // every finger is forgotten and the view let go, still (a lift lost here made the next single touch
  // a pinch).
  const forget = () => {
    if (!fingers.size) return;
    fingers.clear(); pinch = null; after = false; finger = null;
    if (look.hand === 'drag' || look.hand === 'hold') V.letGo(look, 0, 0);
  };
  window.addEventListener('blur', forget);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') forget(); });
  // Desktop: ctrl + wheel (and a trackpad's pinch, which comes as one) zooms about the pointer.
  cv.addEventListener('wheel', e => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    const step = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY; // lines to px (Firefox)
    zoomAbout(Math.exp(-Math.max(-50, Math.min(50, step)) * 0.01), e.clientX, e.clientY);
  }, { passive: false });
  // The keys: + and - zoom 1.25 times about the middle, 0 shows the whole sculpture. The browser's
  // own zoom (ctrl or cmd with them) is left alone, and nothing zooms while a page is over the game.
  window.addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey || levelsBox.open) return;
    if (e.target.closest?.('input, textarea, select, dialog[open]')) return;
    const r = cv.getBoundingClientRect(), mx = r.left + r.width / 2, my = r.top + r.height / 2;
    if (e.key === '+' || e.key === '=') zoomAbout(1.25, mx, my);
    else if (e.key === '-' || e.key === '_') zoomAbout(1 / 1.25, mx, my);
    else if (e.key === '0') fitLens(V.FIT_MS);
  });
  // iOS Safari: the page itself never zooms under a pinch on the stage.
  for (const t of ['gesturestart', 'gesturechange']) document.addEventListener(t, e => e.preventDefault());
}

// ---------- sound on or off, remembered; off also stops the buzz ----------
function setSound(on) {
  sound.on = on; buzz.on = on;
  $('sound').setAttribute('aria-pressed', String(on));
}
setSound(store.get(SOUND_KEY) !== '0');
$('sound').addEventListener('click', () => {
  setSound(!sound.on);
  store.set(SOUND_KEY, sound.on ? 1 : 0);
  if (sound.on) { sound.unlock(); sound.send(); }
});

// ---------- every level on one page ----------
// The level's name opens it: a tile for every level in LEVELS with its number, name and best stars,
// "Playing" on the level being played and "Half-played" on any other left half-played. A tile
// starts its level, and one left half-played comes back as it was (start()); the tile of the level
// being played only closes the page. Restart starts that level again from scratch and forgets what
// was kept, as the level's name did before 6dec. The rules wait while the page is open (frame()).
const levelsBox = $('levels');
// A save from before the level or the rules changed (or the old one-level save) does not come back:
// its level starts again (savedAttempt()), so it is not half-played.
function halfPlayed(n) {
  if (kept.has(n)) return true;
  try { return JSON.parse(store.get(ATTEMPT_KEY(n))).fp === printOf(n); } catch { return false; }
}
// Chris's other games, a card each under the tiles ("More games"): one line a game. They live on the
// same site, so a plain link opens one in place, the iPhone app's web view too (the level being
// played is saved as the page goes, pagehide).
const MORE_GAMES = [
  { name: 'Tiddier', line: 'tidy the room', href: 'https://chrisshawyeah.github.io/cubby-crew/' },
  { name: 'Swallower', line: 'swallow the whole scene', href: 'https://chrisshawyeah.github.io/swallower/' },
];
// Each card's spoken name is the words it shows (18nov).
function renderMoreGames() {
  $('more-games').innerHTML = MORE_GAMES.map(g => `<li><a class="game" href="${g.href}"><span><b>${g.name}</b> — ${g.line}</span>` +
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg></a></li>').join('');
}
function renderLevels() {
  const playing = state === 'play' || state === 'jam';
  $('levels-total').textContent = `${bestStars.reduce((a, b) => a + b, 0)} of ${LEVELS.length * 3} stars`;
  $('restart-words').textContent = `Restart level ${current + 1}`;
  $('levels-list').innerHTML = LEVELS.map((def, n) => {
    const stars = bestStars[n];
    const tag = n === current ? (playing ? 'Playing' : '') : halfPlayed(n) ? 'Half-played' : '';
    // Its name starts with the words it shows, the number and the name (18nov).
    // Under it, the player's tries at it in a few words (js/tries.js, 14nov): "Won on try 2 in 3:10".
    const mine = tries.summary(n, printOf(n));
    const label = `${n + 1} ${def.name}, ${stars ? `best ${stars} star${stars > 1 ? 's' : ''}` : 'no stars yet'}${tag ? `, ${tag.toLowerCase()}` : ''}${mine ? `, ${mine}` : ''}`;
    return `<li><button type="button" class="lv" data-n="${n}"${n === current ? ' aria-current="true"' : ''} aria-label="${label}">` +
      `${tag ? `<span class="tag ${n === current ? 'now' : 'kept'}" aria-hidden="true">${tag}</span>` : ''}` +
      `<b>${n + 1}</b><span class="nm">${def.name}</span><span class="stars">${starRow(stars)}</span>${mine ? `<span class="tries" aria-hidden="true">${tries.short(n, printOf(n))}</span>` : ''}</button></li>`;
  }).join('');
  renderMoreGames();
}
let levelsAt = 0; // when the page opened (performance.now()): the rules wait from then until it shuts; 0 once its close is handled
function openLevels() {
  if (state === 'gone' || levelsBox.open) return;
  sound.unlock(); // a tap: a level left half-played can come back firing (closeLevels())
  closePreview(); inspect(-1);
  clearTimeout(holdTimer); // a touch resting on a front under the page never lifts there: its hold never shows
  if (look.hand === 'drag' || look.hand === 'hold') V.letGo(look, 0, 0); // and a finger on the sculpture lets go of it, still: behind the page it turns nothing
  renderLevels();
  levelsBox.showModal();
  levelsAt = performance.now();
  teach(); // a lesson under the page stops counting until the ticks come back
  const here = levelsBox.querySelector('.lv[aria-current]');
  here?.focus({ preventScroll: true });
  here?.scrollIntoView({ block: 'nearest' });
}
// However the page shuts (a tile, Restart, Close, Escape), what waited for it goes on at once, even
// with the sculpture still loading (no ticks yet): a lesson on screen counts again, and a new version
// loads if nothing is lost by it now. A crew member asleep since before it opened has slept no longer
// for it, since the rules waited too (the parking lesson's half a second, teach()). The page's close
// event comes a moment after it shuts, and a frame can tick before it: no sleeper starts the lesson
// until then.
function levelsClosed() {
  const paused = performance.now() - levelsAt;
  for (const p of padState) if (p && p.since <= levelsAt) p.since += paused;
  levelsAt = 0;
  teach();
  loadNewBuildWhenFree();
}
levelsBox.addEventListener('close', levelsClosed);
const closeLevels = () => { sound.unlock(); if (levelsBox.open) levelsBox.close(); }; // a tap: the level under it may be firing already
// A tile: the level being played goes on as it is; any other starts, as the arrows start it.
function pickLevel(n) {
  closeLevels();
  if (n === current && (state === 'play' || state === 'jam')) return;
  start(n);
}
$('levels-list').addEventListener('click', e => {
  const tile = e.target instanceof Element && e.target.closest('.lv');
  if (tile) pickLevel(Number(tile.dataset.n));
});
$('levels-close').addEventListener('click', closeLevels);
$('restart').addEventListener('click', () => { closeLevels(); start(current, true); });

$('undo').addEventListener('click', undo);
$('prev').addEventListener('click', () => { sound.unlock(); start(current - 1); }); // a level left half-played comes back firing
$('next').addEventListener('click', () => { sound.unlock(); start(current + 1); });
$('again').addEventListener('click', openLevels);
window.addEventListener('resize', () => { stage.resize(); fx.resize(); closePreview(); });
new ResizeObserver(() => stage.resize()).observe($('stage'));

start(current); // a level left half-played comes back where it was
requestAnimationFrame(frame);
loadStage(); // after the pads and crew are drawn: the sculpture fills in when its library arrives
// A fresh load can come from an old copy in the cache (after iOS stopped the page, say). Only with
// storage working: it is what stops a reload that keeps coming back old from trying again.
if (store.get(SAVE_KEY) === String(current)) setTimeout(checkForUpdate, 1500);

// For the automated checks: a small window onto the game. state is 'play', 'won', 'jam', 'done'
// (the ending) or 'gone' (a new version is loading); allCleared is how many times every level was
// cleared. sends is how many sends there are to take back, undos how many were taken back in this
// attempt, clean whether this level has been cleared clean, speed 1 or R.FAST (R.pace), newBuild
// the new version found with every file fetched ('' while none is).
// snapshot() is the board in plain text, drawn what the screen draws (shots in the air, cubes
// standing). start(n) starts level n from scratch (as the level's name does); send(line) and
// undo() are the player's two moves.
function snapshot() {
  return {
    state, level: current, tick: st.tick, cleared: st.cleared, hash: `${st.h1},${st.h2}`,
    lines: st.columns.map(c => c.map(x => `${x.color}:${x.count}${x.hidden ? '?' : ''}`).join(' ')).join(' | '),
    pads: st.slots.map(x => (x ? `${x.color}:${x.count}${x.land > 0 ? `+${x.land}` : ''}` : '_')).join(' '),
    flying: st.flying.map(f => `${f.cell}@${f.at}`).join(' '),
    sends: att.sends.length, undos: att.undos,
  };
}
window.crumble = {
  get state() { return state; }, get board() { return st; }, get level() { return current; },
  get allCleared() { return allCleared; }, get newBuild() { return newBuild; },
  get sends() { return att.sends.length; }, get undos() { return att.undos; },
  get clean() { return !!(cleanMask & bit(current)); }, get stars() { return bestStars[current]; }, get speed() { return speed; },
  get drawn() { return { shots: fx.shots.length, cubes: stage.shown }; },
  // What the page holds on to, for the long-play check (tools/soak.mjs): levels kept, undo copies,
  // effects alive, and three.js's own counts.
  get held() {
    const gl = stage.renderer?.info;
    return {
      kept: kept.size, before: att.before.length, views: att.views.length, leavers: leavers.size, forecasts: fcKinds.size, fates: fates.size,
      fx: { shots: fx.shots.length, rings: fx.rings.length, confetti: fx.confetti.length, flashes: fx.flashAt.size },
      gl: gl && { geometries: gl.memory.geometries, textures: gl.memory.textures, programs: gl.programs?.length ?? 0, calls: gl.render.calls, triangles: gl.render.triangles },
    };
  },
  get view() { return { yaw: st.yaw, pitch: st.pitch, spin: st.spin, hand: look.hand, shown: [look.yaw, look.pitch] }; },
  // The pinch's zoom and window now, and setting them (for the checks and the pictures; 19dec).
  get lens() { return { zoom: lens.zoom, panX: lens.panX, panY: lens.panY, max: zoomMost(), cubePx: stage.cubePx, cube1: stage.cube1 }; },
  setLens: (z, px = 0, py = 0) => setLens(z, px, py),
  snapshot,
  // The tries kept (js/tries.js): "your tries" for the level on the screen, and every finished attempt.
  get tries() { return { summary: tries.summary(current, printOf(current)), all: tries.all() }; },
  start: n => start(n, true), send: onSend, undo, checkForUpdate,
  // The level's power-up: { kind, left, armed }, and using it as the button does (a swap or a lift
  // with the line or pad, `arg`).
  get power() { return st.power && { ...st.power, armed }; },
  usePower: arg => (arg === undefined ? onPower() : (state === 'play' || state === 'jam') && stageReady && R.canPower(st, arg) && (!stuck() || powerRescues()) && usePowerNow(arg)),
  // The effects alive now, every one of them capped (js/fx.js, js/render.js), for the checks.
  get effects() { return { ...fx.counts, ...stage.effects }; },
};
