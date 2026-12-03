// Scales a level's crew lines to a new size of its sculpture (Work item 3dec): each crew member's
// number grows by its colour's ratio of cubes, and the last crew member of a colour takes what is
// left, so every colour still adds up to its cubes exactly. The order of the lines, which crew are
// hidden and the solution stay; the result is a start for tools/traps.mjs design --tune.
//   node tools/scale-lines.mjs 12 1.45        prints the scaled lines as JSON
import { LEVELS, modelFor } from '../js/levels.js';
import { makeBoard } from '../js/logic.js';

export function scaleLines(def, scale) {
  const from = makeBoard(modelFor(def));
  const model = modelFor({ ...def, scale });
  const to = makeBoard(model);
  const names = model.names;
  const lines = def.lines.map(text => text.split(',').map(part => {
    const m = /^\s*(\?)?\s*([a-z]+)\s+(\d+)\s*$/.exec(part);
    return { hidden: !!m[1], name: m[2], c: names.indexOf(m[2]), count: Number(m[3]) };
  }));
  const crew = lines.flat();
  names.forEach((_, c) => {
    const mine = crew.filter(s => s.c === c);
    if (!mine.length) return;
    const ratio = to.remaining[c] / from.remaining[c];
    let left = to.remaining[c];
    mine.forEach((s, k) => {
      if (k === mine.length - 1) { s.count = left; return; }
      s.count = Math.max(1, Math.round(s.count * ratio));
      left -= s.count;
    });
    // A last crew member squeezed to nothing or below: take what it needs from the biggest.
    while (mine.at(-1).count < 1) {
      const big = mine.slice(0, -1).reduce((a, b) => (b.count > a.count ? b : a));
      const give = Math.min(big.count - 1, 1 - mine.at(-1).count);
      big.count -= give;
      mine.at(-1).count += give;
    }
  });
  return { lines: lines.map(l => l.map(s => `${s.hidden ? '?' : ''}${s.name} ${s.count}`).join(', ')), total: to.total };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [n, scale] = process.argv.slice(2);
  const def = LEVELS[Number(n) - 1];
  const out = scaleLines(def, Number(scale));
  console.log(JSON.stringify(out.lines));
  console.error(`${def.name} at ${scale}: ${out.total} cubes`);
}
