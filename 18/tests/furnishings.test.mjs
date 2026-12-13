import test from 'node:test';
import assert from 'node:assert/strict';
import { MeshBuilder } from '../geometry.js';
import { buildChair, createFurnishings } from '../furnishings.js';
import { buildChoirDetails } from '../choir.js';

test('chair geometry retains its size and unit normals after buried caps are removed', () => {
  const b = { oak: new MeshBuilder(), rush: new MeshBuilder() };
  buildChair(b, 0, 0);
  const all = Object.values(b), positions = all.flatMap(v => v.position);
  const x = positions.filter((_, i) => i % 3 === 0), y = positions.filter((_, i) => i % 3 === 1), z = positions.filter((_, i) => i % 3 === 2);
  assert.ok(Math.abs(Math.max(...x) - Math.min(...x) - .432) < 1e-8);
  assert.ok(Math.abs(Math.max(...z) - Math.min(...z) - .412) < 1e-8);
  assert.equal(Math.max(...y), .92);
  assert.equal(Math.min(...y), 0);
  assert.ok(all.reduce((n, v) => n + v.index.length / 3, 0) <= 90);
  for (const { normal } of all) for (let i = 0; i < normal.length; i += 3) {
    assert.ok(Math.abs(Math.hypot(...normal.slice(i, i + 3)) - 1) < 1e-8);
  }
});

test('furnishings and choir share one geometry allocation and remain finite', () => {
  const fittings = createFurnishings({}), b = [new MeshBuilder(), new MeshBuilder(), new MeshBuilder()];
  buildChoirDetails({ at: () => b[0], planks: b[1], panels: b[2], M: 7.3 });
  const own = Object.entries(fittings.trianglesByPart).filter(([key]) => key !== 'chapels').reduce((n, [, count]) => n + count, 0);
  const choir = b.reduce((n, builder) => n + builder.index.length / 3, 0);
  // Measured before this pass: 146,218 furnishings + 53,544 choir.
  // The former local choir cap is replaced by this stricter combined
  // baseline ceiling, so detailed canopies can use the Gloire savings.
  // Chapel fittings have a separate allocation and are counted by the caller.
  assert.ok(own + choir <= 199762, `${own + choir} furnishings and choir triangles`);
  for (const mesh of Object.values(fittings.meshes)) {
    assert.ok(mesh.geometry.attributes.position.array.every(Number.isFinite));
    assert.ok(mesh.geometry.attributes.normal.array.every(Number.isFinite));
    mesh.geometry.dispose();
  }
  assert.ok(b.every(builder => builder.position.every(Number.isFinite) && builder.normal.every(Number.isFinite)));
});
