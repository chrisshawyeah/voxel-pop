// Every sound is made on the spot with the Web Audio API; there are no sound files.
// The sound button in the top bar sets `on` for both the sounds and the buzz (js/main.js).

// Ordinary pops are soft, low and nearly the same note, and however many shots land (the pads
// fire about 45 shots a second each) at most one sounds every POP_GAP seconds. The bright rising
// notes are kept for a crew member finishing, a colour cleared and a level won.
const POPS = [392, 440, 392, 415.3];
const POP_GAP = 0.11; // about 9 pops a second at most
const VOLUME = 0.5;

export class Sound {
  constructor() {
    this._on = true;
    this.ctx = null;
    this.lastPop = 0;
    this.popIndex = 0;
  }

  // Off silences everything at once, notes already playing or scheduled (a fanfare) included:
  // the master volume goes to 0 within 5 ms. On brings it back.
  get on() { return this._on; }
  set on(v) {
    this._on = !!v;
    if (!this.master) return;
    const g = this.master.gain, t = this.ctx.currentTime;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(this._on ? VOLUME : 0, t + 0.005);
  }

  // Browsers start audio only after a tap.
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this._on ? VOLUME : 0;
      this.master.connect(this.ctx.destination);
    }
    // Not only 'suspended': iOS leaves a context 'interrupted' after a call or the lock screen, and
    // until it runs no note ends and lets go. A refused start waits for the next tap, and is no error.
    if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
  }

  tone(freq, dur, { type = 'sine', vol = 0.3, slide = 0, delay = 0 } = {}) {
    if (!this.on || !this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    // A finished note lets go of the master: Safari keeps nodes still connected, and a session makes
    // thousands of notes (up to 9 pops a second).
    o.onended = () => { o.disconnect(); g.disconnect(); };
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  // A cube pops (many landing together make one soft pop).
  pop() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (now - this.lastPop < POP_GAP) return;
    this.lastPop = now;
    this.popIndex = (this.popIndex + 1) % POPS.length;
    this.tone(POPS[this.popIndex], 0.06, { type: 'triangle', vol: 0.1, slide: 1.3 });
  }

  send() { this.tone(330, 0.12, { vol: 0.25, slide: 1.8 }); }
  done() { this.tone(784, 0.1, { vol: 0.16 }); this.tone(1046, 0.14, { vol: 0.14, delay: 0.07 }); }
  star(k) { this.tone([988, 1175, 1568][k] || 1568, 0.12, { vol: 0.14, delay: 0.25 + k * 0.25 }); }
  clear() { [659, 880, 1175, 1568].forEach((f, i) => this.tone(f, 0.16, { type: 'triangle', vol: 0.17, delay: i * 0.06 })); }
  reveal() { [1318, 1568, 2093].forEach((f, i) => this.tone(f, 0.09, { vol: 0.08, delay: i * 0.05 })); }
  nope() { this.tone(220, 0.12, { type: 'square', vol: 0.06 }); }
  undo() { this.tone(523, 0.1, { vol: 0.14, slide: 0.6 }); }
  win() { [523, 659, 784, 1046, 1318].forEach((f, i) => this.tone(f, 0.22, { type: 'triangle', vol: 0.2, delay: i * 0.09 })); }
  allClear() {
    [523, 659, 784, 1046, 784, 1046, 1318, 1568, 2093].forEach((f, i) => this.tone(f, 0.26, { type: 'triangle', vol: 0.2, delay: i * 0.11 }));
  }
  jam() { [392, 330, 262].forEach((f, i) => this.tone(f, 0.25, { type: 'triangle', vol: 0.18, delay: i * 0.14 })); this.thud(0.02); }

  // ---------- the cartoon moments (js/juice.js and js/main.js) ----------
  // A crew member lands on its pad: a soft low bump, under the send's own note.
  land() { this.tone(150, 0.09, { vol: 0.16, slide: 0.55, delay: 0.13 }); }
  // Crew finishing close together: each step of the combo a little higher (two semitones), up to
  // an octave and a bit, so a long run climbs and never squeaks.
  combo(n) {
    const f = 523 * 2 ** (Math.min(8, Math.max(2, n)) * 2 / 12 - 4 / 12);
    this.tone(f, 0.08, { type: 'triangle', vol: 0.15 });
    this.tone(f * 1.5, 0.14, { type: 'triangle', vol: 0.13, delay: 0.06 });
  }
  // The power-up used: a quick sparkle up and a swish.
  power() {
    [784, 988, 1175, 1568, 1976].forEach((f, i) => this.tone(f, 0.1, { vol: 0.09, delay: i * 0.035 }));
    this.whoosh(0.28, 600, 3200, 0.12);
  }
  // A level starts: a swish as its card drops in, and a bright two-note ding as it lands.
  start() {
    this.whoosh(0.3, 300, 1800, 0.1);
    this.tone(1046, 0.12, { type: 'triangle', vol: 0.12, delay: 0.22 });
    this.tone(1568, 0.18, { type: 'triangle', vol: 0.1, delay: 0.3 });
  }
  // Half and three quarters of the sculpture gone: a small chime.
  milestone() { this.tone(880, 0.1, { vol: 0.12 }); this.tone(1318, 0.16, { vol: 0.11, delay: 0.08 }); }
  // A dull bump (out of room, a big landing).
  thud(delay = 0) {
    this.tone(95, 0.18, { vol: 0.28, slide: 0.6, delay });
    this.whoosh(0.12, 900, 200, 0.08, delay);
  }
  // Air rushing: white noise through a band that slides from `from` to `to` hertz.
  whoosh(dur, from, to, vol = 0.1, delay = 0) {
    if (!this.on || !this.ctx) return;
    if (!this.noise) {
      const n = Math.round(this.ctx.sampleRate * 0.6);
      this.noise = this.ctx.createBuffer(1, n, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let k = 0; k < n; k++) d[k] = Math.random() * 2 - 1;
    }
    const t = this.ctx.currentTime + delay;
    const s = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
    s.buffer = this.noise;
    f.type = 'bandpass'; f.Q.value = 1.4;
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + dur * 0.3);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.master);
    s.onended = () => { s.disconnect(); f.disconnect(); g.disconnect(); }; // Safari keeps finished nodes otherwise
    s.start(t);
    s.stop(t + dur + 0.02);
  }
}

// Haptics. Android has navigator.vibrate; iPhone Safari (iOS 18 and later) gives a tick when
// a switch-style checkbox is toggled, so a hidden one is clicked.
export class Buzz {
  constructor(label) { this.label = label; this.on = true; this.last = 0; }
  tick(gap = 60) {
    if (!this.on) return;
    const now = performance.now();
    if (now - this.last < gap) return;
    this.last = now;
    if (navigator.vibrate) navigator.vibrate(8);
    else if (this.label) this.label.click();
  }
}
