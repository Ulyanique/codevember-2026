import test from 'node:test';
import assert from 'node:assert/strict';
import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three/webgpu';
import { M, NAVE, NAVE_CHAPELS, derived } from '../cathedral.js';
import { buildChapelFittings } from '../chapels.js';
import { MeshBuilder } from '../geometry.js';

const builders = Object.fromEntries(['iron', 'metal', 'gilt', 'oakPanels', 'wax', 'flame'].map(k => [k, new MeshBuilder()]));
buildChapelFittings(builders);
const material = new MeshBasicMaterial({ side: DoubleSide });
const mesh = key => new Mesh(builders[key].geometry(), material);
const iron = mesh('iron'), altars = mesh('gilt');
const ray = new Raycaster();
function hit(target, origin, direction, far) {
  ray.set(new Vector3(...origin), new Vector3(...direction));
  ray.far = far;
  return ray.intersectObject(target, false)[0];
}

// Test the generated triangles at both sides of every opening. The rails
// should run across the wings of the grille but leave the aisle accessible.
function entrance(x, z, dx, dz) {
  for (const offset of [-1.3, 0, 1.3]) {
    const origin = [x - dx - dz * offset, .42, z - dz + dx * offset];
    const contact = hit(iron, origin, [dx, 0, dz], 2);
    assert.equal(!!contact, offset !== 0, `grille at ${x}, ${z}, offset ${offset}`);
  }
}

test('all eleven nave chapels have open grilles and an altar at the eastern partition', () => {
  for (const side of [-1, 1]) {
    const bays = side > 0 ? NAVE_CHAPELS.north : NAVE_CHAPELS.south;
    for (const j of bays) {
      const z = (j + .5) * M;
      entrance(side * 2 * M, z, side, 0);
      const altar = hit(altars, [side * 2.5 * M, .68, z], [0, 0, 1], M / 2 - NAVE.outerWall / 2);
      assert.ok(altar && altar.distance > 1, `altar at ${side}, ${j}`);
    }
  }
});

test('seven chapel screens follow the apse and the Lady altar is set in its extension', () => {
  const step = Math.PI / NAVE.apseSides, radius = 2 * M * Math.cos(step / 2);
  for (let k = 0; k < NAVE.apseSides; k++) {
    const dx = Math.cos((k + .5) * step), dz = Math.sin((k + .5) * step);
    const x = dx * radius, z = derived.choirEnd + dz * radius;
    entrance(x, z, dx, dz);
    const altar = hit(altars, [x, .68, z], [dx, 0, dz], 9);
    assert.ok(altar && altar.distance > 1);
    assert.equal(altar.distance > 6, k === 3);
  }
});
