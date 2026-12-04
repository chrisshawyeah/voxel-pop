// Tells GlitchTip (Chris's error tracker, project crumble-crew) when the game breaks or plays slowly
// on someone's phone (5dec), so a fix can start without anyone writing in. It sends:
//   - an error: a script error or a promise rejected with nobody to catch it, from the first moment
//     (index.html keeps any that come before this file arrives, in window.__errs);
//   - "slow": the frames came slower than SLOW_MS on average for SLOW_FOR seconds in a row while the
//     page showed, with what the game held then (js/main.js window.crumble.held).
// Each carries the build (<meta name="build">), the level and the game's state, and nothing about the
// player: no address, no storage, no text they typed (there is none). At most MAX_EVENTS a visit, each
// kind of error once. Nothing is sent from a copy that is not the live game (build "dev"), nor from a
// browser a script drives (navigator.webdriver).
// index.html loads this only after the page has loaded, so it never holds up the first screen, and
// nothing in it can throw into the game. The key below is the project's public key: it can only send.
const HOST = 'https://srv-monitoring.tail049e82.ts.net:10000'; // GlitchTip's ingest door (Tailscale Funnel on the monitoring server: it takes events and nothing else)
const PROJECT = 86;
const KEY = 'a469ba62f4a74ecda719e383671243be';
const MAX_EVENTS = 8;
const SLOW_MS = 50;   // a frame every 50 ms is 20 a second
const SLOW_FOR = 6;   // seconds in a row

const build = (() => { try { return document.querySelector('meta[name="build"]')?.content || 'dev'; } catch { return 'dev'; } })();
// Nothing from a browser driven by a script (our own checks, screenshots and live checks): those draw
// without a graphics card, so they are always "slow", and their errors are not a player's. Every slow
// report and the WebGL error GlitchTip had by December 4th came from one of them.
const automated = (() => { try { return navigator.webdriver === true; } catch { return false; } })();
const live = (build !== 'dev' && !automated) || globalThis.__reportDev === true; // the checks turn it on
let sent = 0;
const seen = new Set();
const started = Date.now();

const hex = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => b.toString(16).padStart(2, '0')).join('');
// Where the game is, without anything about the player.
function where() {
  const g = globalThis.crumble;
  const out = { level: '?', state: '?' };
  try {
    if (g) {
      out.level = String(g.level + 1); out.state = String(g.state);
      const b = g.board;
      if (b) Object.assign(out, { tick: b.tick, cleared: `${b.cleared}/${b.total}`, sends: g.sends, undos: g.undos, speed: g.speed });
    }
  } catch { /* the game is not up yet */ }
  return out;
}
// A stack as frames GlitchTip can group by: the file inside the game, the line, the function.
function frames(stack) {
  const out = [];
  for (const line of String(stack || '').split('\n').slice(0, 30)) {
    const m = /^\s*(?:at\s+)?(?:(.*?)\s*\(|(.*?)@)?(\S+?):(\d+):(\d+)\)?\s*$/.exec(line);
    if (!m) continue;
    const file = m[3].replace(/^[a-z]+:\/\/[^/]+/i, '').replace(/[?#].*$/, '');
    out.push({ filename: file, function: (m[1] || m[2] || '?').replace(/^async\s+/, '') || '?', lineno: Number(m[4]), colno: Number(m[5]), in_app: !/vendor\//.test(file) });
  }
  return out.reverse(); // GlitchTip wants the oldest call first
}

function send(event) {
  if (!live || sent >= MAX_EVENTS) return;
  sent++;
  const at = new Date().toISOString();
  const body = {
    event_id: hex(16), timestamp: at, platform: 'javascript', release: build, environment: build === 'dev' ? 'dev' : 'live',
    tags: { level: where().level, state: where().state, build },
    extra: { ...where(), seconds_in: Math.round((Date.now() - started) / 1000), screen: `${innerWidth}x${innerHeight}@${devicePixelRatio || 1}`, app: globalThis.ReactNativeWebView ? 'iphone app' : 'browser' }, // the app's web view (ios-app/App.js) brings ReactNativeWebView
    request: { url: location.origin + location.pathname },
    ...event,
  };
  const envelope = `${JSON.stringify({ event_id: body.event_id, sent_at: at })}\n${JSON.stringify({ type: 'event' })}\n${JSON.stringify(body)}\n`;
  const url = `${HOST}/api/${PROJECT}/envelope/?sentry_key=${KEY}&sentry_version=7&sentry_client=crumble-crew%2F1`;
  // text/plain and no-cors: a plain request, no preflight; nobody waits for the answer.
  fetch(url, { method: 'POST', body: envelope, mode: 'no-cors', keepalive: true, credentials: 'omit', headers: { 'Content-Type': 'text/plain;charset=UTF-8' } }).catch(() => {});
}

function error(e, kind) {
  try {
    const err = e instanceof Error ? e : (e && e.error instanceof Error ? e.error : null);
    const type = err ? err.name || 'Error' : kind;
    const value = String(err ? err.message : (e && (e.message || e.reason)) || e).slice(0, 300);
    const stack = err ? err.stack : (e && e.filename ? `at ${e.filename}:${e.lineno}:${e.colno}` : '');
    const key = `${type}:${value}:${String(stack).split('\n')[1] || ''}`;
    if (seen.has(key)) return;
    seen.add(key);
    send({ level: 'error', exception: { values: [{ type, value, stacktrace: { frames: frames(stack) }, mechanism: { type: kind, handled: false } }] } });
  } catch { /* never into the game */ }
}

// The slow watch: its own frame callback measures the gaps between frames while the page shows,
// and judges each second of them: slow when they average over SLOW_MS. A gap over PAUSE_MS is the
// page put away or held (iOS can hold it without saying so), not a slow frame: it starts again.
const PAUSE_MS = 2000;
let gaps = [], covered = 0, slowSecs = 0, lastFrame = 0;
const slowLevels = new Set();
function frame(now) {
  try {
    const gap = now - lastFrame;
    lastFrame = now;
    if (document.visibilityState !== 'visible' || gap > PAUSE_MS) { gaps = []; covered = 0; slowSecs = 0; }
    else if (gap > 0) { gaps.push(gap); covered += gap; }
    if (covered >= 1000) {
      const mean = covered / gaps.length;
      slowSecs = mean > SLOW_MS ? slowSecs + 1 : 0;
      if (slowSecs >= SLOW_FOR) {
        slowSecs = 0;
        const lvl = where().level;
        if (!slowLevels.has(lvl) && slowLevels.size < 2) {
          slowLevels.add(lvl);
          const sorted = gaps.slice().sort((a, b) => a - b);
          let held = null;
          try { held = globalThis.crumble?.held || null; } catch { /* none */ }
          send({
            level: 'warning', message: { formatted: `Slow: under ${Math.round(1000 / SLOW_MS)} frames a second for ${SLOW_FOR} seconds` },
            fingerprint: ['slow'],
            extra: { ...where(), seconds_in: Math.round((Date.now() - started) / 1000), fps: Math.round(1000 / Math.max(1, mean)), frame_ms_p95: Math.round(sorted[Math.floor(sorted.length * 0.95)] || 0), heap_mb: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e6) : null, held, screen: `${innerWidth}x${innerHeight}@${devicePixelRatio || 1}` },
          });
        }
      }
      gaps = []; covered = 0;
    }
  } catch { /* never into the game */ }
  requestAnimationFrame(frame);
}

try {
  addEventListener('error', e => error(e, 'onerror'));
  addEventListener('unhandledrejection', e => error(e.reason ?? e, 'onunhandledrejection'));
  // The ones that came before this file, and from now on straight here.
  const early = Array.isArray(globalThis.__errs) ? globalThis.__errs : [];
  globalThis.__errs = { push() {} };
  for (const [e, kind] of early) error(e, kind);
  requestAnimationFrame(frame);
} catch { /* never into the game */ }

export { error, send }; // for the checks
globalThis.__report = () => ({ sent, slowSecs, slowLevels: [...slowLevels], live }); // what tools/report-check.mjs reads
