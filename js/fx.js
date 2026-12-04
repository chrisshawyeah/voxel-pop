// The flat effects layer over everything, drawn in a cartoon style (round shapes with a dark ink
// edge, white shines, four-point sparkles): shots that home in on their cube, the flash as each
// leaves its pad, two sparks where it lands, the puff when a crew member leaves, numbers that
// float up, and confetti. Everything here is capped, so a big sculpture firing hundreds of shots a
// second never piles effects up: shots by the rules themselves (each one is a shot in the air), the
// rest by the counts below, the oldest giving way first.

const NEAR = 2 / 3;   // the cube starts to glow for the last third of a shot's flight (js/render.js GLOW:
                      // 67 ms, as a shot flies R.FLIGHT ticks, 0.2 s at 45 ticks a second)
const TRAIL = 6;      // points kept of each shot's path, for its tail
// One ball drawn a pad at most every BALL_GAP ms (19dec): a big sculpture's pad fires 45 to 135
// shots a second and drew 80 balls in the air at once, the "blob" (Chris, 2dec). The references fire
// 26 to 30 a second from one shooter with at most 4 to 5 in the air. A shot not drawn (a ghost) still
// flies by the rules, takes a cube that shows on the screen, glows and swells it, and pops it on the
// tick the rules land it; only its ball is not drawn.
const BALL_GAP = 40;
const WHOLE = 48;     // shots drawn whole (rim, tail); past that, a big sculpture's volleys, the
                      // rest are drawn as plain dots, in one path per colour
const BALL = 0.8;     // a ball is this much of a cube across (the references' white ball: 0.6 to 1) ...
const BALL_MIN = 4;   // ... and never under 4 px (raise it to 6 if it is hard to see on a phone) ...
const BALL_MAX = 12;  // ... or over 12 px, however far the pinch zooms in
const STRETCH = 1.3;  // the most a ball stretches along its way (1.9 before 19dec)
const SHRINK = 0.7;   // a ball narrows evenly to this much of its width where it lands (Cube Land's bullet minScale 0.7)
const TAIL = 4;       // a tail is at most this many cubes of path
const MAX_RINGS = 80;
const MAX_SPARKS = 240;
const SPARK_CUBE = 24; // the sparks where a ball lands are sized from a cube this wide at most (px)
const HITS_A_FRAME = 2; // landings that throw sparks, at most this many a frame (a big sculpture lands 60 a tick)
const MAX_FLOATS = 10;
const MAX_CONFETTI = 360;
const MAX_COMETS = 8;
const INK = '#1f2547';
const COLORS = ['#ff4b5c', '#ffd23f', '#36c46f', '#3f7cff', '#ff6fb3', '#9a5cf5', '#ff9a2e', '#1fc6bd'];
const calm = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
// A ball's width in px on cubes `cube` px across (19dec).
export const ballPx = cube => clamp(BALL * cube, BALL_MIN, BALL_MAX);

export class Fx {
  constructor(canvas) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d');
    this.shots = [];
    this.rings = [];   // puffs and bursts: expanding rings that fade
    this.flashAt = new Map(); // when each pad (by its x) last flashed
    this.ballAt = new Map();  // when each pad (by its x) last had a ball drawn (BALL_GAP)
    this.confetti = [];
    this.sparks = [];  // small dots and four-point sparkles thrown out, falling or floating
    this.floats = [];  // "+120" and the like, floating up
    this.comets = [];  // sparkles flying from one place to another (a reward on its way)
    this.hitsNow = 0;  // landings that threw sparks this frame
    // One cube's width on the screen in CSS px (js/render.js cubePx, set by js/main.js each frame):
    // what is drawn over the sculpture is sized from it, as the references size theirs (19dec).
    this.cube = 8;
    this.resize();
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.dpr = dpr;
    this.w = window.innerWidth; this.h = window.innerHeight;
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
    this.drew = true;
  }

  // A shot from (x, y) to wherever target() says its cube is now. It keeps the rules' clock:
  // progress() says how far along it is, 0 to 1, and it is gone at 1, the tick the rules land it
  // (js/main.js pops the cube then). near() runs once, when it is NEAR of the way there. A pad
  // (by its x, as flashAt) that drew a ball under BALL_GAP ago sends this one as a ghost: it keeps
  // its clock and its near(), and draws nothing. Returns true for a drawn ball (js/main.js bursts
  // its cube into chips as it lands).
  shoot(x, y, color, target, progress, near) {
    // It bows at most 2.5 cubes to one side (8 to 45 px; it was 45 px on any sculpture).
    const key = Math.round(x), now = performance.now();
    const ghost = this.ballAt.get(key) > now - BALL_GAP;
    if (!ghost) this.ballAt.set(key, now);
    this.shots.push({ x0: x, y0: y, color, target, progress, near, ghost, bend: (Math.random() - 0.5) * 2 * clamp(2.5 * this.cube, 8, 45), trail: [], px: x, py: y });
    // A flash at the pad, at most one every 90 ms there (a pad can fire every tick): a spark or two
    // thrown up. No ring: it was drawn over the crew member's number.
    if (!(this.flashAt.get(key) > now - 90)) {
      this.flashAt.set(key, now);
      this.spark(x, y - 6, color, 2, { speed: 140, up: 160, life: 0.28, size: 3 });
    }
    return !ghost;
  }

  // A ring at (x, y) growing from r0 to r1 pixels over `life` seconds as it fades.
  ring(x, y, color, r0, r1, life, width, dots = 0) {
    if (this.rings.length >= MAX_RINGS) this.rings.shift();
    this.rings.push({ x, y, color, r0, r1, life, max: life, width, dots });
  }

  // A crew member leaves: a puff of its colour, with sparkles thrown out.
  poof(x, y, color) {
    this.ring(x, y, color, 10, 44, 0.36, 6, 7);
    this.spark(x, y, color, 6, { speed: 260, up: 120, life: 0.55, size: 6, star: true });
  }

  // `n` sparks from (x, y): dots, or four-point sparkles with `star`, thrown out at about `speed`
  // pixels a second and `up` more upward, falling with `fall` (pixels a second a second).
  spark(x, y, color, n, { speed = 200, up = 0, life = 0.5, size = 4, star = false, fall = 700, colors = null } = {}) {
    if (calm()) n = Math.min(n, 2);
    for (let k = 0; k < n; k++) {
      if (this.sparks.length >= MAX_SPARKS) this.sparks.shift();
      const a = Math.random() * Math.PI * 2, v = speed * (0.45 + Math.random() * 0.75);
      const l = life * (0.7 + Math.random() * 0.5);
      this.sparks.push({
        x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - up, life: l, max: l, fall,
        size: size * (0.7 + Math.random() * 0.6), star, color: colors ? colors[k % colors.length] : color, spin: (Math.random() - 0.5) * 8, r: Math.random() * 3,
      });
    }
  }

  // A drawn ball landed at (x, y) (js/main.js calls this for those only): two sparks a third of a
  // cube across, and only where a cube shows 10 px or more, so they never cover the cubes. A big
  // volley lands dozens a tick, so only HITS_A_FRAME throw sparks a frame. No white star since 19dec:
  // the references' hit cube swells and goes with nothing drawn over it (the cube's own glow and
  // swell are js/render.js's).
  hit(x, y, color) {
    const c = this.cube;
    if (c < 10 || this.hitsNow >= HITS_A_FRAME) return;
    this.hitsNow++;
    // Zoomed in, a cube can show 45 to 90 px: the sparks stay the size of a 24 px cube's, so they
    // never fly far or grow into blobs (19dec).
    const k = Math.min(c, SPARK_CUBE);
    this.spark(x, y, color, 2, { speed: 12 * k, up: 5 * k, life: 0.25, size: 0.15 * k }); // size is a radius
  }

  // Words or a number floating up from (x, y), in heavy type with an ink edge: "+120" as a crew
  // member finishes. It pops in bigger, settles, rises and fades.
  float(text, x, y, color, size = 22) {
    if (this.floats.length >= MAX_FLOATS) this.floats.shift();
    this.floats.push({ text, x, y, color, size, life: 0.75, max: 0.75 });
  }

  // A sparkle flying from (x0, y0) to (x1, y1) over `life` seconds along a bow, trailing glitter;
  // arrive() runs as it lands: a reward on its way to where it counts (a crew member's cubes to the
  // progress bar, a power-up to its pad).
  comet(x0, y0, x1, y1, color, life = 0.45, arrive = null) {
    if (calm()) { arrive?.(); return; }
    if (this.comets.length >= MAX_COMETS) { this.comets[0].arrive?.(); this.comets.shift(); }
    this.comets.push({ x0, y0, x1, y1, color, life, max: life, arrive, bow: (Math.random() < 0.5 ? -1 : 1) * Math.min(90, Math.hypot(x1 - x0, y1 - y0) * 0.35) });
  }

  get busy() { return this.shots.length > 0; }

  // Confetti for a win: a fountain from the middle, then a cannon from each lower corner, in
  // squares, strips, dots and curls that flutter as they fall.
  party() {
    const n = calm() ? 40 : 120;
    const piece = (x, y, vx, vy, k) => {
      if (this.confetti.length >= MAX_CONFETTI) this.confetti.shift();
      this.confetti.push({
        x, y, vx, vy, r: Math.random() * 6, vr: (Math.random() - 0.5) * 14, kind: k % 4,
        w: 8 + Math.random() * 8, h: 4 + Math.random() * 5, color: COLORS[k % COLORS.length], life: 2.2 + Math.random(), wob: Math.random() * 6,
      });
    };
    for (let k = 0; k < n; k++) piece(this.w / 2 + (Math.random() - 0.5) * 60, this.h * 0.38, (Math.random() - 0.5) * 900, -300 - Math.random() * 700, k);
    if (calm()) return;
    for (const side of [-1, 1]) {
      for (let k = 0; k < 60; k++) {
        const a = -Math.PI / 2 - side * (0.35 + Math.random() * 0.4), v = 900 + Math.random() * 700;
        piece(side < 0 ? -10 : this.w + 10, this.h * 0.72, Math.cos(a) * v, Math.sin(a) * v, k + 3);
      }
    }
  }

  update(dt) {
    const g = this.g;
    this.hitsNow = 0;
    // Nothing drawn last frame and nothing to draw: the canvas is left alone, so the browser has no
    // full-screen layer to clear and send to the screen again (most frames have no shot or confetti).
    const any = this.rings.length || this.shots.length || this.confetti.length || this.sparks.length || this.floats.length || this.comets.length;
    if (!any && !this.drew) return;
    this.drew = any;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.clearRect(0, 0, this.w, this.h);
    g.lineCap = 'round'; g.lineJoin = 'round';
    for (let k = this.rings.length - 1; k >= 0; k--) {
      const r = this.rings[k];
      r.life -= dt;
      if (r.life <= 0) { this.rings.splice(k, 1); continue; }
      const e = Math.min(1, Math.max(0, 1 - r.life / r.max)), ease = 1 - (1 - e) ** 3;
      const rad = r.r0 + (r.r1 - r.r0) * ease;
      g.globalAlpha = (1 - e) * 0.9;
      g.strokeStyle = r.color;
      g.lineWidth = r.width * (1 - e * 0.6);
      g.beginPath(); g.arc(r.x, r.y, rad, 0, Math.PI * 2); g.stroke();
      if (r.dots) {
        g.fillStyle = r.color;
        for (let q = 0; q < r.dots; q++) {
          const a = (q / r.dots) * Math.PI * 2 + 0.4;
          g.beginPath(); g.arc(r.x + Math.cos(a) * rad * 1.25, r.y + Math.sin(a) * rad * 1.25, 3.5 * (1 - e), 0, Math.PI * 2); g.fill();
        }
      }
    }
    this.drawShots(g);
    this.drawSparks(g, dt);
    this.drawConfetti(g, dt);
    this.drawFloats(g, dt);
    this.drawComets(g, dt);
    g.globalAlpha = 1;
  }

  drawComets(g, dt) {
    for (let k = this.comets.length - 1; k >= 0; k--) {
      const c = this.comets[k];
      c.life -= dt;
      if (c.life <= 0) { this.comets.splice(k, 1); c.arrive?.(); continue; }
      const e = 1 - c.life / c.max, t = e * e * (3 - 2 * e);
      // Along a bow to one side of the straight line, faster in the middle.
      const nx = -(c.y1 - c.y0), ny = c.x1 - c.x0, d = Math.hypot(nx, ny) || 1, b = Math.sin(Math.PI * t) * c.bow;
      const x = c.x0 + (c.x1 - c.x0) * t + (nx / d) * b, y = c.y0 + (c.y1 - c.y0) * t + (ny / d) * b;
      if (Math.random() < 0.35) this.spark(x, y, c.color, 1, { speed: 30, life: 0.22, size: 2.5, fall: 60 });
      g.save();
      g.translate(x, y); g.rotate(e * 8);
      g.globalAlpha = 1;
      starPath(g, 4, 16, 5);
      g.fillStyle = c.color; g.fill();
      g.lineWidth = 2.5; g.strokeStyle = '#fff'; g.stroke();
      g.restore();
    }
  }

  drawShots(g) {
    const lite = new Map(); // colour -> pellet points, drawn together at the end
    let whole = 0;
    for (let k = this.shots.length - 1; k >= 0; k--) {
      const s = this.shots[k];
      const p = s.progress();
      if (p >= 1) { this.shots.splice(k, 1); continue; }
      // A ghost (BALL_GAP) is never drawn: it only glows its cube, once its cube is on the screen.
      if (s.ghost) { if (p >= NEAR && s.near && s.target()) { s.near(); s.near = null; } continue; }
      // No cube on the screen yet: a game kept with shots in the air comes back before the 3D stage
      // has arrived (js/main.js). The shot waits for it, and so does its cube's glow; reading the
      // missing point threw before the next frame was asked for, and the game stopped for good.
      const end = s.target();
      if (!end) continue;
      if (p >= NEAR && s.near) { s.near(); s.near = null; }
      // A quick start that eases off and then dives in: out of the pad with a kick, slower over the
      // top of its arc, and fast into the cube, ending on the tick the rules land it.
      const q = Math.max(0, p), t = 0.4 * q + 0.6 * (q < 0.5 ? 0.5 * (1 - (1 - 2 * q) ** 2) : 0.5 + 0.5 * (2 * q - 1) ** 2);
      // The bow rises at most 1.5 cubes over the higher end (4 to 24 px; it was 40).
      const rise = clamp(1.5 * this.cube, 4, 24);
      const mx = (s.x0 + end.x) / 2 + s.bend, my = Math.min(s.y0, end.y) - rise;
      const x = (1 - t) * (1 - t) * s.x0 + 2 * (1 - t) * t * mx + t * t * end.x;
      const y = (1 - t) * (1 - t) * s.y0 + 2 * (1 - t) * t * my + t * t * end.y;
      const vx = x - s.px, vy = y - s.py;
      s.px = x; s.py = y;
      if (whole >= WHOLE) {
        let pts = lite.get(s.color);
        if (!pts) lite.set(s.color, (pts = []));
        pts.push(x, y);
        continue;
      }
      whole++;
      s.trail.push(x, y);
      if (s.trail.length > TRAIL * 2) s.trail.splice(0, 2);
      cutTrail(s.trail, TAIL * this.cube); // at most 4 cubes long, as the references' tails (2.5-6 cubes)
      const d = ballPx(this.cube) * (1 - (1 - SHRINK) * Math.min(1, q)); // full width (at least 4 px) at its pad, 0.7 of it at its cube
      // The tail: one tapered shape, as wide as the ball at its head and coming to a point.
      const n = s.trail.length / 2;
      if (n > 1) {
        g.globalAlpha = 0.55;
        g.fillStyle = s.color;
        g.beginPath();
        for (let i = 0; i < n; i++) {
          const [ax, ay] = this.tailPoint(s.trail, i, n, 1, d / 2);
          if (i) g.lineTo(ax, ay); else g.moveTo(ax, ay);
        }
        for (let i = n - 1; i >= 0; i--) {
          const [ax, ay] = this.tailPoint(s.trail, i, n, -1, d / 2);
          g.lineTo(ax, ay);
        }
        g.fill();
      }
      // The ball: white with a rim of the crew's colour, stretched along its way at most STRETCH
      // times and narrowing to SHRINK of its width as it nears its cube, with no shine.
      const sp = Math.hypot(vx, vy), st = Math.min(STRETCH, 1 + sp / 28), ang = Math.atan2(vy, vx);
      const rim = clamp(0.2 * d, 1, 2.5);
      g.save();
      g.translate(x, y); g.rotate(ang); g.scale(st, 1 / Math.sqrt(st));
      g.globalAlpha = 1;
      g.fillStyle = '#fff'; g.strokeStyle = s.color; g.lineWidth = rim;
      g.beginPath(); g.arc(0, 0, Math.max(0.5, d / 2 - rim / 2), 0, Math.PI * 2); g.fill(); g.stroke();
      g.restore();
    }
    g.globalAlpha = 1;
    const r = ballPx(this.cube) / 2; // past WHOLE, plain dots the ball's size
    for (const [color, pts] of lite) {
      g.fillStyle = color;
      g.beginPath();
      for (let i = 0; i < pts.length; i += 2) { g.moveTo(pts[i] + r, pts[i + 1]); g.arc(pts[i], pts[i + 1], r, 0, Math.PI * 2); }
      g.fill();
    }
  }

  // Point i of a tail of n, offset to one side (side 1) or the other (-1) by its half width.
  tailPoint(tr, i, n, side = 1, half = 6) {
    const x = tr[i * 2], y = tr[i * 2 + 1];
    const j = Math.min(n - 1, i + 1), h = Math.max(0, i - 1);
    let dx = tr[j * 2] - tr[h * 2], dy = tr[j * 2 + 1] - tr[h * 2 + 1];
    const d = Math.hypot(dx, dy) || 1;
    dx /= d; dy /= d;
    const w = half * (i / (n - 1)) * side; // as wide as the ball at its head, tapering to nothing
    return [x - dy * w, y + dx * w];
  }

  drawSparks(g, dt) {
    for (let k = this.sparks.length - 1; k >= 0; k--) {
      const s = this.sparks[k];
      s.life -= dt;
      if (s.life <= 0) { this.sparks.splice(k, 1); continue; }
      s.vy += s.fall * dt; s.vx *= Math.pow(0.3, dt); s.vy *= Math.pow(0.6, dt);
      s.x += s.vx * dt; s.y += s.vy * dt; s.r += s.spin * dt;
      const e = s.life / s.max, size = s.size * Math.min(1, e * 2.5);
      g.globalAlpha = Math.min(1, e * 3);
      g.fillStyle = s.color;
      if (s.star) {
        g.save(); g.translate(s.x, s.y); g.rotate(s.r);
        starPath(g, 4, size * 1.6, size * 0.45);
        g.fill();
        g.lineWidth = 1.5; g.strokeStyle = '#fff'; g.stroke();
        g.restore();
      } else {
        g.beginPath(); g.arc(s.x, s.y, size, 0, Math.PI * 2); g.fill();
      }
    }
  }

  drawConfetti(g, dt) {
    for (let k = this.confetti.length - 1; k >= 0; k--) {
      const c = this.confetti[k];
      c.life -= dt;
      if (c.life <= 0 || c.y > this.h + 40) { this.confetti.splice(k, 1); continue; }
      c.vy += 900 * dt; c.vx *= Math.pow(0.5, dt); c.vy *= Math.pow(0.7, dt);
      c.wob += dt * 9;
      c.x += (c.vx + Math.sin(c.wob) * 40) * dt; c.y += c.vy * dt; c.r += c.vr * dt;
      g.save();
      g.translate(c.x, c.y); g.rotate(c.r);
      g.fillStyle = c.color; g.strokeStyle = c.color;
      g.globalAlpha = Math.min(1, c.life);
      if (c.kind === 1) { // a dot
        g.beginPath(); g.arc(0, 0, c.h * 0.8, 0, Math.PI * 2); g.fill();
      } else if (c.kind === 2) { // a curl
        g.lineWidth = 3;
        g.beginPath(); g.moveTo(-c.w / 2, 0); g.quadraticCurveTo(-c.w / 4, -c.h * Math.sin(c.wob), 0, 0); g.quadraticCurveTo(c.w / 4, c.h * Math.sin(c.wob), c.w / 2, 0); g.stroke();
      } else { // a square or a strip, turning over as it falls
        g.scale(1, Math.cos(c.r * 1.7));
        g.fillRect(-c.w / 2, -c.h / 2, c.kind === 3 ? c.w * 1.4 : c.w, c.h);
      }
      g.restore();
    }
  }

  drawFloats(g, dt) {
    for (let k = this.floats.length - 1; k >= 0; k--) {
      const f = this.floats[k];
      f.life -= dt;
      if (f.life <= 0) { this.floats.splice(k, 1); continue; }
      const e = 1 - f.life / f.max;
      const sc = e < 0.15 ? 0.5 + (e / 0.15) * 0.75 : e < 0.3 ? 1.25 - ((e - 0.15) / 0.15) * 0.25 : 1;
      g.save();
      g.translate(f.x, f.y - 46 * (1 - (1 - e) ** 2)); g.scale(sc, sc);
      g.globalAlpha = e > 0.7 ? (1 - e) / 0.3 : 1;
      g.font = `900 ${f.size}px ui-rounded, "SF Pro Rounded", "Nunito", system-ui, sans-serif`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.lineWidth = 5; g.strokeStyle = INK; g.strokeText(f.text, 0, 0);
      g.fillStyle = f.color; g.fillText(f.text, 0, 0);
      g.restore();
    }
  }

  // How many of each effect are alive now (window.crumble.effects, for the checks).
  get counts() {
    return { shots: this.shots.length, rings: this.rings.length, sparks: this.sparks.length, floats: this.floats.length, confetti: this.confetti.length, comets: this.comets.length };
  }
}

// Cuts a tail's points (x, y pairs, oldest first) to at most `len` px of path, moving its oldest
// kept point part of the way along.
function cutTrail(tr, len) {
  let acc = 0;
  for (let i = tr.length - 2; i >= 2; i -= 2) {
    const dx = tr[i] - tr[i - 2], dy = tr[i + 1] - tr[i - 1], d = Math.hypot(dx, dy);
    if (acc + d > len) {
      const f = (len - acc) / d;
      tr[i - 2] = tr[i] - dx * f; tr[i - 1] = tr[i + 1] - dy * f;
      tr.splice(0, i - 2);
      return;
    }
    acc += d;
  }
}

// A star of `points` points, from radius `outer` to `inner`, as the current path.
function starPath(g, points, outer, inner) {
  g.beginPath();
  for (let k = 0; k < points * 2; k++) {
    const r = k % 2 ? inner : outer, a = (k / (points * 2)) * Math.PI * 2 - Math.PI / 2;
    if (k) g.lineTo(Math.cos(a) * r, Math.sin(a) * r); else g.moveTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  g.closePath();
}
