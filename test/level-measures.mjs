// Everything the level tests in test/logic.test.mjs measure about one level, as plain data, so the
// levels can be measured side by side in worker threads (test/level-worker.mjs): the big sculptures
// take many minutes each. The tests check the numbers; nothing here asserts.
import { buildLevel, LEVELS } from '../js/levels.js';
import { cloneBoard, deploy, settle, isWon } from '../js/logic.js';
import { plan, greedyMeasure, hastyCheck, lineHolds, playLine, earlyParks, hastyForecastCheck, powerCheck, curveChecks, firingTime, humanMeasure, lineStrands, GAPS } from '../tools/players.mjs';

export function measureLevel(n) {
  const def = LEVELS[n], L = buildLevel(n);
  const counts = new Array(L.model.palette.length).fill(0);
  for (const col of L.board.columns) for (const s of col) counts[s.color] += s.count;
  const out = {
    counts: [...counts], remaining: [...L.board.remaining], pads: L.board.slots.length, shooters: L.shooters, hidden: L.hidden,
    total: L.board.total, volley: L.board.volley,
    fronts: L.board.columns.map(col => col[0]?.hidden), lines: L.board.columns.map(col => col.map(s => (s.hidden ? `?${s.color}:${s.count}` : `${s.color}:${s.count}`))),
  };
  if (def.opening === 'park') out.park = earlyParks(L.board);
  const p = plan(L.board, { holds: line => lineHolds(L.board, line) });
  Object.assign(out, { win: p.win, boards: p.boards, holds: p.holds, line: p.line });
  if (p.win !== true) return out;
  // Its line, played with the game's own ticks, wins: waiting for the pads to stop before each send,
  // and with the sends 0, 150, 300 and 600 ms apart while shots are still in the air.
  const st = cloneBoard(L.board);
  out.sendsFit = p.line.every(ci => { settle(st); return !!deploy(st, ci); });
  settle(st);
  out.waitWins = isWon(st);
  out.gaps = GAPS.map(gap => playLine(L.board, p.line, gap));
  out.fire = firingTime(L.board, p.line);
  const g = greedyMeasure(L.board);
  out.greedy = g.rate;
  // A person's plays (tools/players.mjs human), using the power-up and never using it, and the
  // no-stranding rule over every play below and along the planning player's line and the solution.
  out.human = humanMeasure(L.board, { power: true });
  out.unaided = humanMeasure(L.board, { power: false });
  out.strands = { line: lineStrands(L.board, p.line), solution: def.solution ? lineStrands(L.board, def.solution) : [], greedy: g.strands, human: out.human.strands, unaided: out.unaided.strands };
  out.hasty = hastyCheck(L.board);
  // The curve's players (tools/players.mjs curveChecks): on a level built around its power-up
  // (`needs`) they use it, and the follower who never uses it must win rarely; elsewhere they never
  // use it. The follower using it on the other levels is measured only with POWER_FOLLOWER=1, and
  // the hasty follower only with HASTY_FOLLOWER=1 (on the big boards each is a long measure).
  const { fc, back, bare } = curveChecks(def, L.board);
  Object.assign(out, { fc, back, bare });
  out.used = def.needs ? fc : process.env.POWER_FOLLOWER ? powerCheck(L.board) : { rate: '-' };
  out.fch = process.env.HASTY_FOLLOWER ? hastyForecastCheck(L.board) : { rate: '-' };
  return out;
}
