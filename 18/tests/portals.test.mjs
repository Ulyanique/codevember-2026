import test from 'node:test';
import assert from 'node:assert/strict';
import { Mesh, MeshBasicNodeMaterial, Raycaster, Vector3, DoubleSide } from 'three/webgpu';
import { MeshBuilder } from '../geometry.js';
import { PORTAL, PORTALS, NAVE } from '../cathedral.js';
import { buildPortalFurnishings } from '../furnishings.js';

const fixtures = PORTALS.map(portal => {
  const builders = Object.fromEntries(['gilt', 'oakPanels', 'iron'].map(key => [key, new MeshBuilder()]));
  buildPortalFurnishings(builders, [portal]);
  return { portal, builders };
});

test('interior timber doors block daylight across every opening', () => {
  const material = new MeshBasicNodeMaterial({ side: DoubleSide });
  for (const { portal: { O, U, W }, builders } of fixtures) {
    const mesh = new Mesh(builders.oakPanels.geometry(), material);
    const south = O[0] < 0 && O[1] > 0;
    const ray = new Raycaster();
    for (let i = 0; i <= 24; i++) for (let j = 0; j <= 16; j++) {
      const a = -PORTAL.half + .01 + i * (2 * PORTAL.half - .02) / 24;
      if (south && Math.abs(a) < PORTAL.trumeau) continue;
      const y = .01 + j * (PORTAL.lintel - .02) / 16;
      const room = -NAVE.outerWall / 2 - .5;
      ray.set(new Vector3(O[0] + U[0] * a + W[0] * room, y, O[1] + U[1] * a + W[1] * room), new Vector3(W[0], 0, W[1]));
      assert.ok(ray.intersectObject(mesh).length, `Unclosed door at ${O}, ${a}, ${y}`);
    }
    mesh.geometry.dispose();
  }
  material.dispose();
});

test('the three interior programs remain distinct and within their geometry budget', () => {
  const [west, south, north] = fixtures.map(f => f.builders);
  assert.equal(west.gilt.count, 0, 'The west interior is plain below the organ');
  assert.ok(south.gilt.paints.every(paint => paint === 4), 'South reliefs are unpainted stone');
  assert.ok(north.gilt.paints.includes(1), 'North crucifix retains its small gilt glory');
  const builders = fixtures.flatMap(f => Object.values(f.builders));
  const triangles = builders.reduce((sum, b) => sum + b.index.length / 3, 0);
  assert.ok(triangles < 5000, `${triangles} portal triangles`);
  assert.ok(builders.every(b => b.position.every(Number.isFinite)));
});
