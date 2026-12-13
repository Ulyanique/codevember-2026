import test from 'node:test';
import assert from 'node:assert/strict';
import { arcSegments, tolerance, EYE } from '../detail.js';
import { buildCathedral, crossingAnchor, pendulumAnchor } from '../cathedral.js';
import { createPendulum, CROSSING_SWING } from '../pendulum.js';
import { createFurnishings } from '../furnishings.js';
import { MeshStandardNodeMaterial } from 'three/webgpu';

test('detail falls with height and never passes the count used up close', () => {
  assert.equal(tolerance(EYE), tolerance(EYE + .5));
  assert.ok(tolerance(30) > 20 * tolerance(EYE));
  for (const y of [0, 2, 14, 30, 42]) {
    const n = arcSegments(.4, Math.PI * 2, y, 24, 6);
    assert.ok(n >= 6 && n <= 24);
    // The chords' sag stays within the tolerance unless held at the minimum.
    const sag = .4 * (1 - Math.cos(Math.PI / n));
    assert.ok(n === 6 || n === 24 || sag <= tolerance(y), `y ${y}: ${n} segments sag ${sag}`);
  }
  assert.ok(arcSegments(.4, Math.PI * 2, 30, 24) < arcSegments(.4, Math.PI * 2, 2, 24));
});

test('the complete cathedral, furnishings and both pendulums fit the triangle budget', () => {
  const cathedral = buildCathedral();
  const material = new MeshStandardNodeMaterial();
  const furnishings = createFurnishings({ stone: material, brass: material, oak: material, oakPanels: material });
  // The original ceiling (844,046 building + 336,264 furnishings) now
  // includes the moving meshes as well as every static material.
  const settings = { radius: 1, height: .2, earth: 2000, amplitude: 5 };
  const nave = createPendulum(pendulumAnchor(), settings);
  const crossing = createPendulum(crossingAnchor(), settings, CROSSING_SWING);
  const all = [...cathedral.stone, cathedral.floor, cathedral.glass, cathedral.planks, cathedral.panels,
    ...[furnishings, nave, crossing].flatMap(part => part.group.children.map(mesh => mesh.geometry))];
  for (const g of all) {
    const n = g.attributes.position.count;
    assert.equal(g.index.array.BYTES_PER_ELEMENT, n <= 65535 ? 2 : 4);
    assert.ok(g.index.array.every(i => i < n), 'Index outside its local mesh');
  }
  const total = all.reduce((sum, geometry) => sum + (geometry.index ?? geometry.attributes.position).count / 3, 0);
  assert.ok(total <= 1180310, `${total} triangles across the full scene`);
  for (const geometry of all) geometry.dispose();
  material.dispose();
});
