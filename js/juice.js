// The cartoon moments made of page elements rather than of the 3D stage or the effects canvas: the
// stage shaking on a big moment, the combo's word popping over the stage, the card that names a
// level as it starts, and numbers that count up on the win. js/main.js calls them; none of it
// changes the board, and none of it waits on anything: the game plays on under all of it.

const calm = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// Crew finishing within COMBO_MS of the one before make a combo: "x2", "x3"... It is only
// feedback, worked out from when crew finish on the screen; the rules never see it. Crew sent one
// after another finish about a second apart on a small sculpture, so a combo means crew sent close
// together with numbers that match, not just a busy board.
export const COMBO_MS = 1200;
const COMBO_WORDS = ['', '', 'Nice', 'Great', 'Super', 'Amazing'];

export class Juice {
  constructor({ stage, word, intro }) {
    this.stageEl = stage;   // the element that shakes: the 3D view only, so words on the stage stay readable
    this.wordEl = word;     // the combo's word, over the top of the stage
    this.introEl = intro;   // the level's name card at its start
    this.shakeT = 0; this.shakeMax = 0; this.shakeAmp = 0;
    this.counters = [];     // numbers counting up: { el, from, to, t, max, fmt }
    this.combo = 0; this.best = 0; this.lastDone = -Infinity;
    // Its own frames: the shake and the counters move on with the page's frames, whatever the game's
    // loop is doing.
    let last = performance.now();
    const frame = now => {
      this.update(Math.max(0, Math.min(0.05, (now - last) / 1000)));
      last = now;
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  // A shake of `amp` pixels that dies away over `ms`. A smaller one does not cut a bigger one short.
  shake(amp, ms = 280) {
    if (calm()) return;
    const left = this.shakeMax ? this.shakeAmp * (this.shakeT / this.shakeMax) ** 2 : 0;
    if (amp < left) return;
    this.shakeAmp = amp; this.shakeMax = this.shakeT = ms / 1000;
  }

  // A crew member finished at `now` (ms): the combo goes up when it came soon after the last one.
  // Returns the combo now (1 when it starts again).
  done(now, color) {
    this.combo = now - this.lastDone <= COMBO_MS ? this.combo + 1 : 1;
    this.lastDone = now;
    this.best = Math.max(this.best, this.combo);
    if (this.combo >= 2) this.say(`${COMBO_WORDS[Math.min(this.combo, COMBO_WORDS.length - 1)]} x${this.combo}`, color, this.combo);
    return this.combo;
  }

  // Takes the combo's word away at once (the win has its own card).
  hush() { if (this.wordEl) { this.wordEl.getAnimations().forEach(a => a.cancel()); this.wordEl.hidden = true; } }

  // A new level, an undo or a restore: the combo starts again (the best is kept for the level).
  resetCombo(best = false) { this.combo = 0; this.lastDone = -Infinity; if (best) this.best = 0; }

  // Words popping in over the top of the stage, in heavy type with an ink edge and a hard shadow:
  // they jump in big, settle, hold, and float off. A word coming while one shows takes its place.
  say(text, color = '#ffc531', level = 2) {
    const el = this.wordEl;
    if (!el) return;
    el.textContent = text;
    el.style.setProperty('--c', color);
    el.style.setProperty('--size', `${Math.min(40, 24 + level * 3)}px`);
    el.hidden = false;
    el.getAnimations().forEach(a => a.cancel());
    const tilt = (Math.random() - 0.5) * 10;
    const a = el.animate(calm() ? [{ opacity: 0 }, { opacity: 1, offset: 0.2 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }] : [
      { transform: `translate(-50%, 18px) scale(0.3) rotate(${tilt * 2}deg)`, opacity: 0 },
      { transform: `translate(-50%, 0) scale(1.25) rotate(${-tilt}deg)`, opacity: 1, offset: 0.14 },
      { transform: `translate(-50%, 0) scale(0.95) rotate(${tilt * 0.4}deg)`, opacity: 1, offset: 0.24 },
      { transform: 'translate(-50%, 0) scale(1) rotate(0deg)', opacity: 1, offset: 0.7 },
      { transform: 'translate(-50%, -26px) scale(0.9) rotate(0deg)', opacity: 0 },
    ], { duration: 1100, easing: 'ease-out' });
    a.onfinish = () => { if (el.getAnimations().length === 0) el.hidden = true; };
  }

  // The level's card as it starts: its number small over its name big. It drops in tilted, lands
  // with a squash, holds, swells a little and pops away where it is; taps go through it (CSS:
  // pointer-events none).
  intro(number, name) {
    const el = this.introEl;
    if (!el) return;
    el.querySelector('small').textContent = number;
    el.querySelector('b').textContent = name;
    el.hidden = false;
    el.getAnimations().forEach(a => a.cancel());
    const a = el.animate(calm() ? [{ opacity: 0 }, { opacity: 1, offset: 0.15 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }] : [
      { transform: 'translate(-50%, -90px) scale(0.6) rotate(-8deg)', opacity: 0 },
      { transform: 'translate(-50%, 6px) scale(1.06, 0.92) rotate(3deg)', opacity: 1, offset: 0.17, easing: 'ease-out' },
      { transform: 'translate(-50%, -4px) scale(0.97, 1.04) rotate(-1.5deg)', opacity: 1, offset: 0.26 },
      { transform: 'translate(-50%, 0) scale(1) rotate(0deg)', opacity: 1, offset: 0.34 },
      { transform: 'translate(-50%, 0) scale(1) rotate(0deg)', opacity: 1, offset: 0.86, easing: 'ease-out' },
      { transform: 'translate(-50%, 0) scale(1.12) rotate(-2deg)', opacity: 1, offset: 0.92, easing: 'ease-in' },
      { transform: 'translate(-50%, 0) scale(0) rotate(8deg)', opacity: 1 },
    ], { duration: 1500, easing: 'cubic-bezier(.3,.7,.4,1)' });
    const gone = () => { if (el.getAnimations().length === 0) el.hidden = true; };
    a.onfinish = gone; a.oncancel = gone;
  }

  // Hides the card at once (another level started, or the page went over the game).
  hideIntro() { if (this.introEl) { this.introEl.getAnimations().forEach(a => a.cancel()); this.introEl.hidden = true; } }

  // `el`'s number counts up from 0 to `to` over `ms`, starting after `wait` ms, with fmt() for its text.
  count(el, to, ms = 700, wait = 0, fmt = n => n.toLocaleString('en-US')) {
    el.textContent = fmt(calm() ? to : 0);
    if (calm()) return;
    this.counters.push({ el, to, t: -wait / 1000, max: ms / 1000, fmt });
  }

  // Each frame: the shake and the counters move on.
  update(dt) {
    if (this.shakeT > 0) {
      this.shakeT = Math.max(0, this.shakeT - dt);
      const k = this.shakeT ? this.shakeAmp * (this.shakeT / this.shakeMax) ** 2 : 0;
      this.stageEl.style.transform = k ? `translate(${((Math.random() * 2 - 1) * k).toFixed(1)}px, ${((Math.random() * 2 - 1) * k).toFixed(1)}px)` : '';
    }
    for (let k = this.counters.length - 1; k >= 0; k--) {
      const c = this.counters[k];
      c.t += dt;
      if (c.t < 0) continue;
      const e = Math.min(1, c.t / c.max);
      c.el.textContent = c.fmt(Math.round(c.to * (1 - (1 - e) ** 3)));
      if (e >= 1) this.counters.splice(k, 1);
    }
  }

  // Counters still running when a level starts stop where they are.
  stopCounters() { this.counters.length = 0; }
}
