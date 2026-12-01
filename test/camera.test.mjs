import test from 'node:test';
import assert from 'node:assert/strict';
import { camBack, viewDir, makeBoard, setView, pitchRad } from '../js/logic.js';

// The camera's framing helpers, on their own so they run in a second (the level suite takes about half an hour).

test('camBack stands the camera further back for a bigger sculpture and closer for a wider lens', () => {
  const at = (fov, aspect, reach) => camBack(fov, aspect, 6, reach, 0.3);
  const base = at(50, 0.6, 3);
  assert.ok(Number.isFinite(base) && base > 0, `a positive distance, got ${base}`);
  assert.ok(at(50, 0.6, 6) > base, 'a sculpture reaching further needs the camera further back');
  assert.ok(at(70, 0.6, 3) < base, 'a wider lens brings the camera closer');
  assert.ok(at(50, 1.2, 3) <= base, 'a wider picture never pushes the camera further back');
});

test('viewDir is a unit direction that follows the pitch, not a cached one', () => {
  const st = makeBoard({ sx: 1, sy: 1, sz: 1, cells: Uint8Array.from([1]), palette: ['#f00'] });
  const first = viewDir(st);
  assert.ok(Math.abs(Math.hypot(...first) - 1) < 1e-9, `a unit direction, got length ${Math.hypot(...first)}`);
  assert.deepEqual(viewDir(st), first, 'no change, the same direction again');
  const newPitch = st.pitch === 0 ? 1 : 0;
  assert.ok(setView(st, st.yaw, newPitch, 0));
  const turned = viewDir(st);
  assert.ok(Math.abs(turned[1] - Math.sin(pitchRad(newPitch))) < 1e-9, `the new pitch, got y ${turned[1]}`);
  assert.notDeepEqual(turned, first, 'not the cached direction from before the pitch changed');
});
