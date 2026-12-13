import test from 'node:test';
import assert from 'node:assert/strict';
import { createFurnishings } from '../furnishings.js';

test('sculptural detail stays within the existing furniture allocation and material batches', () => {
  const fittings = createFurnishings({});
  const total = Object.values(fittings.trianglesByPart).reduce((sum, count) => sum + count, 0);
  assert.ok(total <= 159691, `${total} total furniture triangles`);
  assert.ok(total - fittings.trianglesByPart.chapels <= 120966, 'chapels do not consume the other furniture allocation');
  assert.ok(fittings.group.children.length <= 9, 'detail remains merged by material');
  for (const mesh of Object.values(fittings.meshes)) {
    const { position, normal } = mesh.geometry.attributes;
    assert.ok(position.array.every(Number.isFinite));
    assert.ok(normal.array.every(Number.isFinite));
    mesh.geometry.dispose();
  }
});
