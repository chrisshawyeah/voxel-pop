// A person's recorded tries (js/tries.js) set against the human-like test player's forecast for
// each level (tools/players.mjs human, Work item 14nov).
//
//   node tools/tries.mjs fetch > plays.json
//        every play in GlitchTip's plays-only project (blockers-plays), read inside GlitchTip's web
//        container as helm's glitchtip-work reads the error project: PLAYS_SSH is the command that
//        reaches the monitoring server's shell (for example "ssh um690 ssh root@<monitoring server>")
//   node tools/tries.mjs compare plays.json [--all] [--plays=120]
//        for each level, as it is now: the tries each win took, the time played, the sends and
//        undos, and the power-up; and what the test player forecast for the same level: how many
//        tries a person takes (median, and the share of its plays that took as many tries as you
//        or more), how often it wins at all, and its first send against yours. Plays from the
//        iPhone app only, unless --all. A file can also be a page's own storage: the value of
//        crumble-crew.tries, copied out of the browser.
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { LEVELS, buildLevel, levelPrint } from '../js/levels.js';
import { rng } from '../js/levels.js';
import { human, HUMAN_TRIES } from './players.mjs';

const LAND = 5; // js/main.js LAND: the game's fingerprint of a level is levelPrint(n) and it
export const printOf = n => `${levelPrint(n)}:${LAND}`;

// The plays in a file: GlitchTip's (an array of plays, or of events with extra.play) or a page's
// storage ({ done: [...] }).
export function readPlays(text) {
  const d = JSON.parse(text);
  const list = Array.isArray(d) ? d : Array.isArray(d.done) ? d.done : Array.isArray(d.plays) ? d.plays : [];
  return list.map(x => (x && x.extra && x.extra.play) || (x && x.play) || x).filter(p => p && Number.isInteger(p.level) && Array.isArray(p.moves));
}

// The test player's forecast for level n: plays of a person using the power-up, from a fixed seed.
// { within (% won within k tries), rate, tries (median, null over half given up), first (line of the
// first send: % of plays) }.
export function forecastFor(n, plays = 120) {
  const L = buildLevel(n), rand = rng(783);
  const tries = [], firsts = new Map();
  let wins = 0;
  for (let k = 0; k < plays; k++) {
    const r = human(L.board, rand, { power: true });
    wins += r.win;
    tries.push(r.win ? r.tries : Infinity);
    if (r.first !== undefined) firsts.set(r.first, (firsts.get(r.first) || 0) + 1);
  }
  const within = [0];
  for (let k = 1; k <= HUMAN_TRIES; k++) within.push(Math.round((100 * tries.filter(x => x <= k).length) / plays));
  const s = tries.slice().sort((a, b) => a - b), mid = s[Math.floor((plays - 1) / 2)];
  return { plays, within, rate: Math.round((100 * wins) / plays), tries: Number.isFinite(mid) ? mid : null, tryList: tries, first: new Map([...firsts].map(([k, v]) => [k, Math.round((100 * v) / plays)])) };
}

const clock = ms => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

// Lines of text comparing the plays with the forecast, level by level.
export function compare(plays, { all = false, n: count = 120, forecast = forecastFor } = {}) {
  const out = [];
  const mine = plays.filter(p => all || p.app);
  for (let n = 0; n < LEVELS.length; n++) {
    const here = mine.filter(p => p.level === n + 1);
    if (!here.length) continue;
    const now = here.filter(p => p.fp === printOf(n)), older = here.length - now.length;
    const name = `${n + 1} ${LEVELS[n].name}`;
    if (!now.length) { out.push(`${name}: ${older} plays, all on an older version of the level`); continue; }
    const f = forecast(n, count);
    const wins = now.filter(p => p.end === 'won');
    const sends = now.reduce((a, p) => a + p.moves.filter(m => m[0] === 's').length, 0);
    const undos = now.reduce((a, p) => a + (p.undos || 0), 0), jams = now.reduce((a, p) => a + (p.jams || 0), 0);
    const power = now.filter(p => p.power).length, ms = now.reduce((a, p) => a + (p.ms || 0), 0);
    const firstSends = now.map(p => p.moves.find(m => m[0] === 's')).filter(Boolean).map(m => m[1]);
    const words = [`${name}: ${now.length} attempts${older ? ` (and ${older} on an older version)` : ''}, ${clock(ms)} played, ${sends} sends, ${undos} undos, out of room ${jams} times, the power-up used in ${power}`];
    for (const w of wins) {
      const atLeast = Math.round((100 * f.tryList.filter(t => t >= w.tries).length) / f.plays);
      words.push(`  won on try ${w.tries} (${clock(w.total ?? w.ms)}): the forecast's median is ${f.tries ?? `over ${HUMAN_TRIES}`} ${f.tries === 1 ? 'try' : 'tries'}, and ${atLeast}% of its plays took ${w.tries} or more`);
    }
    if (!wins.length) words.push(`  not won yet: the forecast wins ${f.within[1]}% on the first try, ${f.within[3]}% within 3, ${f.rate}% within ${HUMAN_TRIES}`);
    if (firstSends.length) {
      const yours = [...new Set(firstSends)].map(l => `line ${l + 1}`).join(', ');
      const fc = [...f.first].sort((a, b) => b[1] - a[1]).map(([l, p]) => `line ${l + 1} ${p}%`).join(', ');
      words.push(`  first send: yours ${yours}; the forecast's ${fc}`);
    }
    out.push(words.join('\n'));
  }
  return out;
}

const main = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (main) {
  const [cmd, file] = process.argv.slice(2).filter(a => !a.startsWith('--'));
  const opt = (k, d) => { const a = process.argv.find(x => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
  if (cmd === 'fetch') {
    const ssh = process.env.PLAYS_SSH;
    if (!ssh) { console.error('Set PLAYS_SSH to the command that reaches the monitoring server, for example "ssh um690 ssh root@<monitoring server>".'); process.exit(2); }
    // Inside GlitchTip's web container: every event of the plays project, oldest first, as its play.
    const code = `import json
from apps.issue_events.models import IssueEvent
out = []
for e in IssueEvent.objects.filter(issue__project__slug="blockers-plays", issue__project__organization__slug="chris").order_by("timestamp"):
    d = e.data or {}
    p = (d.get("extra") or {}).get("play") if isinstance(d.get("extra"), dict) else None
    if isinstance(p, dict): out.append(p)
print("PLAYS " + json.dumps(out))
`;
    const parts = ssh.split(/\s+/).filter(Boolean);
    const text = execFileSync(parts[0], [...parts.slice(1), 'docker exec -i glitchtip-web timeout -k 10 110 ./manage.py shell'], { input: code, encoding: 'utf8', maxBuffer: 64 << 20, timeout: 150000 });
    const line = text.split('\n').find(l => l.startsWith('PLAYS '));
    if (!line) { console.error('GlitchTip did not answer with the plays'); process.exit(1); }
    console.log(line.slice(6));
  } else if (cmd === 'compare' && file) {
    const plays = readPlays(readFileSync(file, 'utf8'));
    const lines = compare(plays, { all: process.argv.includes('--all'), n: Number(opt('plays', 120)) });
    console.log(lines.length ? lines.join('\n') : `no plays${process.argv.includes('--all') ? '' : ' from the iPhone app (--all takes every play)'}`);
  } else {
    console.error('usage: node tools/tries.mjs fetch > plays.json | node tools/tries.mjs compare plays.json [--all] [--plays=120]');
    process.exit(2);
  }
}
