// The player's tries, level by level (Work item 14nov, Chris on November 27th: "tracking when I
// succeed on a challenge that you've devised and when I fail on it"). Every attempt at a level on
// this device is kept in its storage, and once it ends it is sent to us, so how a person really plays
// each level can be set against the human-like test player's forecast (tools/players.mjs human;
// tools/tries.mjs compares them).
//
// An attempt starts with the first move on a level started fresh, and ends when the level is won,
// started again from scratch (its name, or "Tap to try again"), or comes back changed by a new
// version. A level left half-played keeps its attempt, and it goes on when the player comes back.
// Each attempt keeps, in order, its moves: ['s', line, ms] a send from line `line` (0 at the left),
// ['u', ms] an undo, ['p', kind, arg, ms] the power-up used, ['j', ms] out of room; ms is the time
// played since the attempt began, counting only time with the level on the screen. With them: the
// level (its number from 1, its name and its fingerprint, levelPrint in js/levels.js, so a try on an
// older version of the level is told apart), the build, how it ended, the time played, and the tries
// a win took: the times out of room (but not one the power-up got it out of), and each attempt given
// up with none, since the level's last win (or since it was first played), plus one.
//
// What is sent is the play and nothing else: no name, no address, no time of day, nothing typed. It
// goes to GlitchTip's plays-only project (blockers-plays, project 87 on the monitoring server), not to
// the game's error project, whose new issues each start a fix (helm's glitchtip-work reads only
// that one). It goes through the same door the error reports use (js/report.js on main): a door that
// takes events and nothing else, and drops the sender's address. A play that cannot be sent (no
// signal) waits in storage and goes the next time the game starts or a play ends. A copy that is not
// the live game (build "dev") sends nothing, unless a check asks it to.
export const TRIES_KEY = 'crumble-crew.tries';
export const MAX_DONE = 300;   // finished attempts kept on the device, the oldest dropped first
export const MAX_MOVES = 600;  // moves kept in one attempt; more are counted, not listed
export const MAX_QUEUE = 100;  // plays waiting to be sent
export const MAX_GAP = 2000;   // a frame gap longer than this (ms) is the page put away: not play time
const HOST = 'https://srv-monitoring.tail049e82.ts.net:10000';
const PROJECT = 87;
const KEY = 'd8c765e3a275454fa9511b00ed97d01b'; // the plays project's public key: it can only send

const fresh = () => ({ v: 1, seq: 0, open: {}, levels: {}, done: [], queue: [] });
const isObj = x => !!x && typeof x === 'object' && !Array.isArray(x);

export class Tries {
  // store: { get(key), set(key, value) } (js/main.js `store`); send(record): sends one play and
  // returns a promise (the default posts it to GlitchTip); build: the version; app: true in the iPhone app.
  constructor({ store, build = 'dev', app = false, send = null, live = build !== 'dev' }) {
    this.store = store; this.build = build; this.app = app; this.live = live;
    this.post = send || (rec => postPlay(rec));
    this.d = fresh();
    try {
      const d = JSON.parse(store.get(TRIES_KEY));
      if (isObj(d) && d.v === 1 && isObj(d.open) && isObj(d.levels) && Array.isArray(d.done) && Array.isArray(d.queue)) this.d = { ...fresh(), ...d, seq: Number(d.seq) || 0 };
    } catch { /* none kept yet, or a broken copy: start again */ }
    this.flushing = false;
  }
  save() { this.store.set(TRIES_KEY, JSON.stringify(this.d)); }
  // The level's own record: its fingerprint, the failures since its last win, the time played since,
  // and its last wins. A new fingerprint (the level changed) starts it again.
  level(n, fp) {
    let lv = this.d.levels[n];
    if (!isObj(lv) || lv.fp !== fp) lv = this.d.levels[n] = { fp, fails: 0, ms: 0, wins: [] };
    return lv;
  }
  // Level n (fingerprint fp) is on the screen. An attempt kept from an older version of it ends.
  begin(n, name, fp) {
    this.n = n; this.name = name; this.fp = fp;
    const a = this.d.open[n];
    if (a && a.fp !== fp) this.end(n, 'changed');
    this.level(n, fp);
    this.save();
    this.flush();
  }
  // The open attempt on the level on the screen, made at its first move.
  attempt() {
    const n = this.n;
    if (n === undefined) return null;
    if (!this.d.open[n]) this.d.open[n] = { id: ++this.d.seq, level: n + 1, name: this.name, fp: this.fp, build: this.build, app: this.app, moves: [], count: 0, jams: 0, undos: 0, power: null, ms: 0, end: null };
    return this.d.open[n];
  }
  // Play time: ms more with the level on the screen and being played (a gap over MAX_GAP is not).
  tick(ms) {
    const a = this.n !== undefined && this.d.open[this.n];
    if (!a || !(ms > 0) || ms > MAX_GAP) return;
    a.ms += ms;
    this.level(this.n, this.fp).ms += ms;
  }
  move(m) {
    const a = this.attempt();
    if (!a) return;
    a.count++;
    if (a.moves.length < MAX_MOVES) a.moves.push([...m, Math.round(a.ms)]);
    // Out of room and then the power-up (the extra pad, a lift) is a rescue, not a failed try, as the
    // test player counts it (tools/players.mjs human).
    if (m[0] === 'p' && a.last === 'j') { a.jams--; a.rescues = (a.rescues || 0) + 1; }
    if (m[0] === 'j') a.jams++;
    if (m[0] === 'u') a.undos++;
    if (m[0] === 'p') a.power = m[1];
    a.last = m[0];
    this.save();
  }
  send(line) { this.move(['s', line]); }
  undo() { this.move(['u']); }
  power(kind, arg) { this.move(['p', kind, arg]); }
  jam() { this.move(['j']); }
  // Won: the attempt ends with the tries the win took.
  won() {
    const n = this.n, a = this.d.open[n];
    if (!a) return;
    const lv = this.level(n, this.fp);
    a.tries = lv.fails + a.jams + 1;
    a.total = Math.round(lv.ms);
    lv.wins = [...lv.wins, { tries: a.tries, ms: a.total }].slice(-5);
    lv.fails = 0; lv.ms = 0;
    this.end(n, 'won');
  }
  // Started again from scratch: an attempt with no time out of room counts as a try given up.
  restart(n = this.n) {
    const a = this.d.open[n];
    if (!a) return;
    const lv = this.d.levels[n];
    if (!a.jams && isObj(lv) && lv.fp === a.fp) lv.fails++;
    this.end(n, 'restart');
  }
  end(n, how) {
    const a = this.d.open[n];
    if (!a) return;
    delete this.d.open[n];
    const lv = this.d.levels[n];
    if (how !== 'won' && lv && lv.fp === a.fp) lv.fails += a.jams;
    a.end = how;
    a.ms = Math.round(a.ms);
    this.d.done = [...this.d.done, a].slice(-MAX_DONE);
    if (this.live) this.d.queue = [...this.d.queue, a.id].slice(-MAX_QUEUE);
    this.save();
    this.flush();
  }
  // Sends what waits, one at a time; one that fails stays for next time.
  async flush() {
    if (!this.live || this.flushing) return;
    this.flushing = true;
    try {
      while (this.d.queue.length) {
        const id = this.d.queue[0];
        const rec = this.d.done.find(a => a.id === id);
        if (rec) await this.post(rec);
        this.d.queue.shift();
        this.save();
      }
    } catch { /* no signal: the rest wait */ } finally { this.flushing = false; }
  }
  // "Your tries" for level n as it is now (fingerprint fp), in a few words for the level page: the
  // tries its last wins took, newest first, with the time the last one took; else the tries so far.
  summary(n, fp) {
    const lv = this.d.levels[n];
    if (!isObj(lv) || lv.fp !== fp) return '';
    const a = this.d.open[n];
    const sofar = lv.fails + (a && a.fp === fp ? a.jams : 0);
    const wins = Array.isArray(lv.wins) ? lv.wins.slice().reverse() : [];
    const clock = ms => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
    if (wins.length) {
      const [last, ...before] = wins;
      return `Won on try ${last.tries} in ${clock(last.ms)}${before.length ? `; before: ${before.map(w => w.tries).join(', ')}` : ''}${sofar ? `; ${sofar} missed since` : ''}`;
    }
    if (sofar) return `${sofar} ${sofar === 1 ? 'try' : 'tries'} so far`;
    return a && a.fp === fp ? 'First try' : '';
  }
  // The same in a level page tile's few characters: "Try 2 · 3:10" for the last win, "3 tries" so far.
  short(n, fp) {
    const lv = this.d.levels[n];
    if (!isObj(lv) || lv.fp !== fp) return '';
    const a = this.d.open[n];
    const sofar = lv.fails + (a && a.fp === fp ? a.jams : 0);
    const last = Array.isArray(lv.wins) ? lv.wins.at(-1) : null;
    const s = last ? Math.round(last.ms / 1000) : 0;
    if (last && !sofar) return `Try ${last.tries} · ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    return sofar ? `${sofar} ${sofar === 1 ? 'try' : 'tries'}` : '';
  }
  // Every finished attempt kept here, oldest first (tools/tries.mjs reads them from a page's storage
  // or from GlitchTip).
  all() { return this.d.done.slice(); }
}

// One play to GlitchTip's plays project, as an event its pages can list and tools/tries.mjs can read
// back. All plays of a level group under one issue ("Level 7 plays").
const hex = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => b.toString(16).padStart(2, '0')).join('');
export function playEvent(rec) {
  const at = new Date().toISOString();
  return {
    event_id: hex(16), timestamp: at, platform: 'javascript', level: 'info', release: rec.build, environment: 'live',
    message: { formatted: `Level ${rec.level} plays` }, fingerprint: ['play', String(rec.level)],
    tags: { level: String(rec.level), end: rec.end, build: rec.build, app: rec.app ? 'yes' : 'no' },
    extra: { play: rec },
  };
}
export function postPlay(rec) {
  const body = playEvent(rec);
  const envelope = `${JSON.stringify({ event_id: body.event_id, sent_at: body.timestamp })}\n${JSON.stringify({ type: 'event' })}\n${JSON.stringify(body)}\n`;
  const url = `${HOST}/api/${PROJECT}/envelope/?sentry_key=${KEY}&sentry_version=7&sentry_client=blockers-plays%2F1`;
  // text/plain and no-cors: a plain request, no preflight; the answer cannot be read, only that it went.
  return fetch(url, { method: 'POST', body: envelope, mode: 'no-cors', keepalive: true, credentials: 'omit', headers: { 'Content-Type': 'text/plain;charset=UTF-8' } });
}
