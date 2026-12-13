import test from 'node:test';
import assert from 'node:assert/strict';
import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three/webgpu';
import { buildCathedral, M } from '../cathedral.js';
import { MeshBuilder } from '../geometry.js';

// Record the unfiltered faces as they are emitted. This reconstructs the
// original overlapping solids without a second production build mode.
class CompleteBuilder extends MeshBuilder {
  allFaces = [];
  face(...vertices) {
    const first = this.index.length;
    super.face(...vertices);
    this.allFaces.push(...this.index.slice(first));
  }
  geometry(...args) {
    const filtered = this.index;
    this.index = this.allFaces;
    try { return super.geometry(...args); }
    finally { this.index = filtered; }
  }
}
const complete = buildCathedral({ Builder: CompleteBuilder }), efficient = buildCathedral();

test('enclosed-face removal preserves every vertex attribute and saves at least 15,000 triangles', () => {
  let removed = 0;
  assert.equal(complete.stone.length, efficient.stone.length);
  for (let k = 0; k < complete.stone.length; k++) {
    const before = complete.stone[k], after = efficient.stone[k];
    for (const key of Object.keys(before.attributes)) {
      const a = before.attributes[key].array, b = after.attributes[key].array;
      assert.ok(a.length === b.length && a.every((v, i) => v === b[i]), `Changed ${key} in batch ${k}`);
    }
    const a = before.index.array, b = after.index.array;
    let next = 0;
    for (let i = 0; i < a.length; i += 3) {
      if (next < b.length && a[i] === b[next] && a[i + 1] === b[next + 1] && a[i + 2] === b[next + 2]) next += 3;
    }
    assert.equal(next, b.length, 'The retained faces must be an unchanged ordered subset');
    removed += (a.length - b.length) / 3;
  }
  assert.ok(removed >= 15000, `Only ${removed} enclosed triangles removed`);
});

test('pier bases and capitals keep their visible depth from every accessible side', () => {
  const material = new MeshBasicMaterial({ side: DoubleSide });
  const before = complete.stone.map(g => new Mesh(g, material)), after = efficient.stone.map(g => new Mesh(g, material));
  const ray = new Raycaster(), target = new Vector3();
  const centres = [[-M, -4 * M], [M, -4 * M], [-M, 0], [M, 2 * M], [2 * M, 4 * M], [M, 6 * M]];
  for (const [x, z] of centres) for (const y of [.67, .82, 1.7, 13.5, 13.73, 13.94]) {
    target.set(x, y, z);
    for (let k = 0; k < 16; k++) {
      const a = (k + .25) * Math.PI / 8;
      const origin = new Vector3(x + 3 * Math.cos(a), y + .6, z + 3 * Math.sin(a));
      ray.set(origin, target.clone().sub(origin).normalize()); ray.far = 6;
      const aHit = ray.intersectObjects(before, false)[0], bHit = ray.intersectObjects(after, false)[0];
      assert.ok(aHit && bHit, `Missing pier surface near ${x},${z}`);
      assert.ok(Math.abs(aHit.distance - bHit.distance) < 1e-5,
        `Changed pier depth at ${x},${y},${z}, direction ${k}`);
    }
  }
  material.dispose();
});
