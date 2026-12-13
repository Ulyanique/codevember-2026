import test from 'node:test';
import assert from 'node:assert/strict';
import { MeshBuilder } from '../geometry.js';
import { buildChoirDetails } from '../choir.js';

class RecordedBuilder extends MeshBuilder {
  seats = [];
  box(x0, y0, z0, x1, y1, z1) {
    // Hinged seat boards are 35 mm thick; count the built geometry rather
    // than relying on the layout's metadata or intended seat count.
    if (Math.abs(y1 - y0 - .035) < 1e-8) this.seats.push({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, y: y0 });
    super.box(x0, y0, z0, x1, y1, z1);
  }
}
const M = 7.3, stone = new MeshBuilder(), planks = new RecordedBuilder(), panels = new MeshBuilder();
const layout = buildChoirDetails({ at: () => stone, planks, panels, M });

test('the choir has 62 high and 48 low seats including eight west returns', () => {
  assert.equal(planks.seats.length, 110);
  assert.equal(planks.seats.filter(p => p.y > .6).length, 62);
  assert.equal(planks.seats.filter(p => p.y < .6).length, 48);
  assert.equal(planks.seats.filter(p => p.z < layout.z0 + .7).length, 8);
  for (const sign of [-1, 1]) assert.equal(planks.seats.filter(p => Math.sign(p.x) === sign).length, 55);
});

test('choir fittings keep the entrance and the sanctuary bay clear', () => {
  for (const b of [stone, planks, panels]) {
    for (let i = 0; i < b.position.length; i += 3) {
      const [x, y, z] = b.position.slice(i, i + 3);
      assert.ok(Math.abs(x) > 3, 'A fitting obstructs the central entrance');
      assert.ok(z > 2 * M && z < 5 * M, 'A fitting enters the crossing or sanctuary bay');
      assert.ok(Number.isFinite(x + y + z));
    }
  }
});

test('the long rows of stalls clear the attached shafts at the choir piers', () => {
  const clear = M - (.69 + .235 * 1.35);
  for (const b of [panels, planks]) for (let i = 0; i < b.position.length; i += 3) {
    const x = b.position[i], z = b.position[i + 2];
    if (Math.min(Math.abs(z - 3 * M), Math.abs(z - 4 * M)) < .235) {
      assert.ok(Math.abs(x) < clear, `timber intersects stone at ${x}, ${z}`);
    }
  }
});

test('faces and hands on both screens clear the crossing and choir shafts', () => {
  const crossingReach = 1.3 + .235;
  const choirReach = .69 + .235 * 1.35;
  const groups = new Set();
  for (let i = 0; i < stone.count; i++) {
    if (stone.paints[i] !== 9) continue;
    const [x, , z] = stone.position.slice(i * 3, i * 3 + 3);
    const bay = z < 3 * M ? 2 : 3;
    groups.add(Math.sign(x) * bay);
    assert.ok(z - bay * M > (bay === 2 ? crossingReach : choirReach), 'West end of relief buried in a pier');
    assert.ok((bay + 1) * M - z > choirReach, 'East end of relief buried in a pier');
  }
  assert.equal(groups.size, 4);
});

test('the carved oak pattern is centred on every high seat, including both returns', () => {
  const backs = new Set();
  for (let i = 0; i < panels.count; i++) {
    if (panels.tags[4 * i + 3] === 1) backs.add(panels.tags.slice(4 * i, 4 * i + 3).join(','));
  }
  const profiles = [...backs].map(key => key.split(',').map(Number));
  for (const { x, y, z } of planks.seats) {
    if (y < .6) continue;
    assert.ok(profiles.some(([u, v, offset]) => {
      if ((z < layout.z0 + .7) !== (v === 0)) return false;
      const centre = x * u + z * v + offset;
      return Math.abs(centre - Math.floor(centre) - .5) < 1e-7;
    }));
  }
});
