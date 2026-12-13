import test from 'node:test';
import assert from 'node:assert/strict';
import { labyrinthRoute } from '../pavement.js';

test('labyrinth is one nonintersecting 234 m route through eleven bands to the plaque', () => {
  const route = labyrinthRoute();
  assert.ok(route.every(point => point.length === 2 && point.every(Number.isFinite)));
  // Straight quarter joins may repeat their shared endpoint. Collapse only
  // those zero-length segments before checking the actual drawn route.
  const points = route.filter((point, i) => i === 0 || Math.hypot(point[0] - route[i - 1][0], point[1] - route[i - 1][1]) > 1e-9);
  const segments = points.slice(1).map((end, i) => [points[i], end]);
  const length = segments.reduce((sum, [a, b]) => sum + Math.hypot(b[0] - a[0], b[1] - a[1]), 0) * 12.14 / 53;
  assert.ok(length > 233 && length < 236, `route is ${length.toFixed(2)} m long`);
  assert.ok(points[0][1] > 26.5 && Math.abs(points[0][0]) < 2, 'entrance crosses the west perimeter');
  assert.ok(Math.hypot(...points.at(-1)) < 2.32, 'route reaches the central plaque');

  const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const onSegment = (p, a, b) => Math.abs(cross(a, b, p)) < 1e-9 &&
    p[0] >= Math.min(a[0], b[0]) - 1e-9 && p[0] <= Math.max(a[0], b[0]) + 1e-9 &&
    p[1] >= Math.min(a[1], b[1]) - 1e-9 && p[1] <= Math.max(a[1], b[1]) + 1e-9;
  for (let i = 0; i < segments.length; i++) {
    const [a, b] = segments[i];
    for (let j = i + 2; j < segments.length; j++) {
      const [c, d] = segments[j];
      const crosses = cross(a, b, c) * cross(a, b, d) < -1e-9 && cross(c, d, a) * cross(c, d, b) < -1e-9;
      const touches = onSegment(a, c, d) || onSegment(b, c, d) || onSegment(c, a, b) || onSegment(d, a, b);
      assert.ok(!crosses && !touches, `nonadjacent route segments ${i} and ${j} intersect`);
    }
  }

  // Each diagonal crosses every circuit exactly once. This catches a
  // disconnected/shortened quarter even if the total route length is close.
  for (const [sx, sy] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) {
    const bands = [];
    for (const [a, b] of segments) {
      const from = sx * a[0] - sy * a[1], to = sx * b[0] - sy * b[1];
      if (from * to >= 0) continue;
      const t = from / (from - to), x = a[0] + t * (b[0] - a[0]), y = a[1] + t * (b[1] - a[1]);
      if (sx * x > 0 && sy * y > 0) bands.push(Math.SQRT2 * Math.abs(x));
    }
    bands.sort((a, b) => a - b);
    assert.equal(bands.length, 11, `diagonal ${sx},${sy} must visit eleven bands`);
    for (let i = 0; i < bands.length; i++) {
      // The innermost entrance turn clips one diagonal by .24 band units.
      assert.ok(Math.abs(bands[i] - (4 + i * 2)) < .3, `diagonal ${sx},${sy} misses band ${i + 1}`);
    }
  }
});
