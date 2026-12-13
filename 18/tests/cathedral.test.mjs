import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCathedral, derived, M, NAVE, GLASS, NAVE_CHAPELS } from '../cathedral.js';
import { APSE_LIGHTS, CHOIR_LIGHTS } from '../choir-tracery.js';
import { MeshBuilder } from '../geometry.js';
import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three/webgpu';

const surfaces = [], shafts = [];
class RecordedBuilder extends MeshBuilder {
  surface(S, nu, nv, ...rest) {
    if (this.tag[0] === 2) surfaces.push({ S, nu, nv });
    super.surface(S, nu, nv, ...rest);
  }
  lathe(points, x, z, ...rest) {
    if (points.length === 2 && points[0][0] === points[1][0]) shafts.push({ r: points[0][0], x, z, top: points[1][1] });
    super.lathe(points, x, z, ...rest);
  }
}
const cathedral = buildCathedral({ Builder: RecordedBuilder });
const distance = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
const pointKey = p => p.map(v => Math.round(v * 1e4)).join(',');
const edgeKey = (a, b) => [pointKey(a), pointKey(b)].sort().join('/');
const edges = new Map();
for (const { S, nu, nv } of surfaces) {
  for (const [sample, count] of [[t => S(t, 0), nu], [t => S(0, t), nv], [t => S(1, t), nv]]) {
    const a = sample(0), b = sample(1);
    if (distance(a, b) < 1e-5) continue;
    const points = Array.from({ length: count + 1 }, (_, i) => sample(i / count));
    if (pointKey(a) > pointKey(b)) points.reverse();
    const key = edgeKey(a, b);
    if (!edges.has(key)) edges.set(key, []);
    edges.get(key).push(points);
  }
}

function assertPaired(a, b) {
  const pair = edges.get(edgeKey(a, b));
  assert.equal(pair?.length, 2, `Unjoined roof boundary ${a} → ${b}`);
}

test('shared vault edges have identical sampled vertices, including asymmetric bays', () => {
  let pairs = 0;
  for (const [key, group] of edges) {
    if (group.length !== 2) continue;
    pairs++;
    const [a, b] = group;
    assert.equal(a.length, b.length, `Different tessellation on ${key}`);
    for (let i = 0; i < a.length; i++) assert.ok(distance(a[i], b[i]) < 1e-4, `Roof crack on ${key} at vertex ${i}`);
  }
  assert.ok(pairs > 350);
});

test('all four crossing openings connect to the neighboring vaults', () => {
  for (const z of [0, 2 * M]) assertPaired([-M, NAVE.vaultSpring, z], [M, NAVE.vaultSpring, z]);
  for (const x of [-M, M]) assertPaired([x, NAVE.vaultSpring, 0], [x, NAVE.vaultSpring, 2 * M]);
});

test('aisle vault webs overlap the arcade heads without a daylight slot', () => {
  const material = new MeshBasicMaterial({ side: DoubleSide });
  const stone = cathedral.stone.map(g => new Mesh(g, material)), ray = new Raycaster();
  const near = (a, b) => Math.abs(a - b) < 1e-5;
  let checked = 0;
  for (const { S } of surfaces) {
    const a = S(0, 0), b = S(1, 0);
    if (!near(a[1], NAVE.aisleSpring) || !near(b[1], NAVE.aisleSpring)) continue;
    let outward;
    if (near(a[0], b[0]) && near(Math.abs(a[0]), M + NAVE.wall / 2)) outward = [Math.sign(a[0]), 0, 0];
    else if (near(a[2], b[2]) && (near(a[2], -NAVE.wall / 2) || near(a[2], 2 * M + NAVE.wall / 2))) outward = [0, 0, Math.sign(a[2] - M)];
    else continue;
    // Locate the real boundary's centre: the end bays are shortened by
    // their end walls. Test emitted web triangles, excluding the mouldings.
    const midpoint = a.map((v, k) => (v + b[k]) / 2 + outward[k] * .01);
    ray.set(new Vector3(...midpoint), new Vector3(0, 1, 0)); ray.far = NAVE.aisleRise;
    const hit = ray.intersectObjects(stone, false).find(h => h.object.geometry.getAttribute('tag').getX(h.face.a) === 2);
    assert.ok(hit, `Missing aisle web above ${midpoint}`);
    assert.ok(hit.point.y >= NAVE.arcadeSpring + NAVE.arcadeRise + .20,
      `Aisle web at ${midpoint} does not cover the arcade head: ${hit.point.y}`);
    checked++;
  }
  assert.equal(checked, 34, 'Check both sides of every nave, choir and transept arcade');
  material.dispose();
});

test('the ambulatory joins the choir aisles and all seven chapel mouths', () => {
  const az = derived.choirEnd;
  for (const sign of [-1, 1]) assertPaired([sign * (M + NAVE.wall / 2), NAVE.aisleSpring, az], [sign * 2 * M, NAVE.aisleSpring, az]);
  const ring = k => [Math.cos(Math.PI * k / NAVE.apseSides) * 2 * M, NAVE.aisleSpring, az + Math.sin(Math.PI * k / NAVE.apseSides) * 2 * M];
  for (let k = 0; k < NAVE.apseSides; k++) assertPaired(ring(k), ring(k + 1));
});

test('both halves of the apse shell weld to the last choir arch', () => {
  const r = M - NAVE.wall / 2, z = derived.choirEnd, boss = [0, derived.crown - .3, z];
  const left = [-r, NAVE.vaultSpring, z], right = [r, NAVE.vaultSpring, z];
  const choir = edges.get(edgeKey(left, right));
  assert.equal(choir?.length, 1);
  const halfEdges = [left, right].map(p => edges.get(edgeKey(p, boss)));
  assert.ok(halfEdges.every(group => group?.length === 1));
  const apsePoints = halfEdges.flat(2);
  assert.equal(choir[0].length, halfEdges[0][0].length + halfEdges[1][0].length - 1);
  for (const p of choir[0]) assert.ok(apsePoints.some(q => distance(p, q) < 1e-4), `Unwelded apse vertex ${p}`);
});

test('the Lady chapel straight bay joins its apse without a folded crown', () => {
  const half = 2 * M * Math.sin(Math.PI / (2 * NAVE.apseSides));
  const z = derived.choirEnd + 2 * M * Math.cos(Math.PI / (2 * NAVE.apseSides)) + 6.9;
  const r = half - NAVE.outerWall / 2;
  const left = [-r, NAVE.aisleSpring, z], right = [r, NAVE.aisleSpring, z];
  const boss = [0, derived.aisleCrown - .3, z];
  const chord = edges.get(edgeKey(left, right));
  assert.equal(chord?.length, 1);
  const halves = [left, right].map(p => edges.get(edgeKey(p, boss)));
  assert.ok(halves.every(group => group?.length === 1));
  const apsePoints = halves.flat(2);
  for (const p of chord[0]) assert.ok(apsePoints.some(q => distance(p, q) < 1e-4), `Unwelded Lady chapel vertex ${p}`);
  for (const { S } of surfaces) {
    const crown = S(.5, 1)[1];
    for (let u = 0; u <= 20; u++) for (let v = 0; v <= 20; v++) {
      assert.ok(S(u / 20, v / 20)[1] <= crown + 1e-4, 'A vault folds above its crown');
    }
  }
});

test('the apse chord has its two supports and choir aisle piers have eight shafts', () => {
  for (const sign of [-1, 1]) assert.ok(cathedral.piers.some(([x, z]) => Math.abs(x - sign * M) < 1e-4 && Math.abs(z - derived.choirEnd) < 1e-4));
  for (const sign of [-1, 1]) {
    const x = sign * 2 * M, z = 4 * M;
    const attached = shafts.filter(s => s.r < .3 && Math.hypot(s.x - x, s.z - z) < .8 && Math.abs(s.top - (NAVE.aisleSpring - .55)) < 1e-4);
    assert.equal(attached.length, 8);
    assert.equal(attached.filter(s => s.r > .15).length, 4);
  }
});

test('shaft and vault masonry tags survive geometry batching', () => {
  const counts = [0, 0, 0];
  for (const geometry of cathedral.stone) {
    const tag = geometry.getAttribute('tag');
    for (let i = 0; i < tag.count; i++) {
      const kind = tag.getX(i);
      assert.ok(Number.isInteger(kind) && kind >= 0 && kind < counts.length);
      counts[kind]++;
    }
    // Interpolating a tag across a face would switch the material's
    // projection within that triangle instead of at a masonry boundary.
    const index = geometry.index.array;
    for (let i = 0; i < index.length; i += 3) {
      assert.equal(tag.getX(index[i]), tag.getX(index[i + 1]));
      assert.equal(tag.getX(index[i]), tag.getX(index[i + 2]));
    }
  }
  assert.ok(counts.every(count => count > 0));
});


test('all stone batches fit 16-bit indices, including the crossing and apse', () => {
  assert.ok(cathedral.stone.every(g => g.index.array instanceof Uint16Array));
});

test('stone batches carry the rib lengths and carved relief coordinates in their masonry tags', () => {
  let longest = 0, repeats = 0, height = 0;
  for (const geometry of cathedral.stone) {
    const { tag, paint } = geometry.attributes;
    assert.ok(geometry.index.count && !geometry.boundingBox.isEmpty());
    assert.ok(!geometry.hasAttribute('uv'));
    for (let i = 0; i < tag.count; i++) {
      if (tag.getY(i) < 0) longest = Math.max(longest, tag.getZ(i));
      if (paint.getX(i) === 3) {
        assert.ok(tag.getY(i) > 0);
        repeats = Math.max(repeats, tag.getZ(i));
        height = Math.max(height, tag.getW(i));
      }
    }
  }
  assert.ok(longest > M && repeats > 1 && height >= 1);
});

test('all eleven nave chapel roofs meet their aisles without cracks', () => {
  for (const sign of [-1, 1]) for (const j of sign > 0 ? NAVE_CHAPELS.north : NAVE_CHAPELS.south) {
    const z0 = j * M + (j === -7 ? NAVE.outerWall / 2 : 0), z1 = (j + 1) * M;
    assertPaired([sign * 2 * M, NAVE.aisleSpring, z0], [sign * 2 * M, NAVE.aisleSpring, z1]);
  }
});

test('nave chapel floors connect to the aisle and remain separated by their walls', () => {
  const walkable = (x, z) => cathedral.walkable.some(({ rect }) => rect && x >= rect[0] && x <= rect[2] && z >= rect[1] && z <= rect[3]);
  for (const sign of [-1, 1]) for (const j of sign > 0 ? NAVE_CHAPELS.north : NAVE_CHAPELS.south) {
    const z = (j + .5) * M;
    for (let x = 1.7 * M; x < 2.8 * M; x += .2) assert.ok(walkable(sign * x, z), `Disconnected chapel ${sign},${j} at ${x}`);
    assert.ok(!walkable(sign * 2.5 * M, j * M), 'A walk region passes through a chapel divider');
  }
  assert.ok(!walkable(-2.5 * M, -6.5 * M), 'The southwest porch is not a twelfth chapel');
});

test('window geometry and metadata agree on each architectural glass family', () => {
  const g = cathedral.glass, windows = g.userData.windows, styles = g.getAttribute('glassStyle'), ids = g.getAttribute('window');
  assert.equal(styles.itemSize, 4);
  assert.equal(styles.count, ids.count);
  for (let v = 0; v < styles.count; v++) {
    const style = windows[ids.getX(v)].style;
    for (let k = 0; k < 4; k++) assert.ok(Number.isFinite(style[k]) && Math.abs(styles.array[v * 4 + k] - style[k]) < 1e-4);
  }
  const roses = windows.filter(w => w.tag[3] < 0);
  assert.deepEqual(roses.map(w => w.style[0]).sort(), [GLASS.NORTH, GLASS.SOUTH, GLASS.WEST]);
  const nave = windows.filter(w => w.tag[3] === NAVE.clerestorySill && w.origin[2] < 0 && Math.abs(Math.abs(w.origin[0]) - (M + .02)) < 1e-4);
  assert.equal(nave.length, 14);
  assert.ok(nave.every(w => w.style[0] === GLASS.NAVE && w.style[1] === 4));
  const choir = windows.filter(w => w.tag[3] === NAVE.clerestorySill && w.origin[2] > 2 * M && w.origin[2] < derived.choirEnd && Math.abs(Math.abs(w.origin[0]) - (M + .02)) < 1e-4);
  assert.equal(choir.length, 8);
  assert.ok(choir.every(w => w.style[0] === GLASS.CHOIR && w.style[1] === 6));
  const axial = windows.filter(w => w.style[0] === GLASS.AXIAL && w.origin[2] > derived.choirEnd);
  assert.equal(axial.length, 2);
  assert.ok(axial.every(w => Math.abs(w.origin[0]) < 1e-5 && w.style[1] === 4));
  assert.deepEqual(axial.map(w => w.tag[3]).sort((a, b) => a - b), [NAVE.triforiumSill, NAVE.clerestorySill]);
  const naveChapels = windows.filter(w => Math.abs(Math.abs(w.origin[0]) - (3 * M + .12)) < 1e-4 && w.origin[2] < -M);
  assert.equal(naveChapels.length, 11);
  assert.ok(naveChapels.every(w => w.style[0] === GLASS.NAVE_CHAPEL && w.style[1] === 4));
});

test('the four- and six-light choir windows remain pierced through the stone and vault ribs', () => {
  const material = new MeshBasicMaterial({ side: DoubleSide });
  const glass = new Mesh(cathedral.glass, material);
  const ray = new Raycaster();
  const panes = cathedral.glass.userData.windows.filter(w =>
    w.origin[2] > 2 * M && w.tag[3] >= NAVE.triforiumSill &&
    (w.origin[2] > derived.choirEnd || w.w[2] === 0) &&
    (w.style[0] === GLASS.CHOIR || w.style[0] === GLASS.AXIAL));
  assert.equal(panes.length, 2 * NAVE.apseSides + 6 * NAVE.choirBays);
  const curved = panes.filter(w => w.origin[2] > derived.choirEnd);
  assert.equal(curved.length, 2 * NAVE.apseSides);
  const scene = [...cathedral.stone.map(g => new Mesh(g, material)), glass];
  // Look outwards through the completed meshes. Start inside the wall
  // ribs so a formeret masking the top of the glass fails this test.
  for (const w of panes) {
    const apse = w.origin[2] > derived.choirEnd;
    const high = w.tag[3] === NAVE.clerestorySill;
    const design = apse ? APSE_LIGHTS : CHOIR_LIGHTS;
    const level = high ? design.upper : design.gallery;
    const { count, spacing, foil, radius, wheel, wheelRadius } = level;
    const corner = !high && !apse && w.origin[2] < 2.5 * M;
    const lights = corner ? 2 : count;
    assert.equal(w.style[1], lights);
    assert.equal(w.style[2], spacing);
    const dir = new Vector3(...w.w);
    const at = (offset, height, clear) => {
      const origin = new Vector3(...w.origin).addScaledVector(dir, -3.2)
        .addScaledVector(new Vector3(...w.u), offset);
      origin.y = w.tag[3] + height;
      ray.set(origin, dir);
      ray.far = 3.21;
      const hit = ray.intersectObjects(scene, false)[0];
      assert.ok(hit && (hit.object === glass) === clear,
        `Expected ${clear ? 'glass' : 'stone'} in bay ${w.origin} at ${offset}, ${origin.y}`);
      if (clear) assert.ok(Math.abs(hit.distance - 3.2) < 1e-4, 'An adjacent pane crosses the opening');
    };
    for (let i = 0; i < lights; i++) {
      const x = (i - (lights - 1) / 2) * spacing;
      at(x, 1, true);
      at(x, w.style[3] - w.tag[3] + level.rise * .68, true);
      if (i) at(x - spacing / 2, 1, false);
    }
    // The return pane is centred on the two exposed lights. The
    // trefoil above still spans all three arches of the front screen.
    const centres = count === 3 ? [corner ? -.5 : 0] : [-count * spacing / 4, count * spacing / 4];
    for (const c of centres) {
      for (let j = 0; j < 3; j++) {
        const a = Math.PI / 2 + j * 2 * Math.PI / 3;
        at(c + Math.cos(a) * radius * .53, foil + Math.sin(a) * radius * .53, true);
      }
    }
    if (high) {
      at(0, wheel, true);
      if (apse) {
        at(0, level.crown + .08, true);
        for (const side of [-1, 1]) at(side * .866, 8.24, true);
      }
      for (let j = 0; j < 12; j++) {
        const a = j * Math.PI / 6, x = Math.cos(a) * wheelRadius, y = Math.sin(a) * wheelRadius;
        at(x * .84, wheel + y * .84, apse || j % 2 === 0);
        if (apse) at(x * .57, wheel + y * .57, j % 2 === 0);
      }
    }
  }
  material.dispose();
});

test('chapel roofs and glazing seal the rooms while each aisle mouth stays open', () => {
  const material = new MeshBasicMaterial({ side: DoubleSide });
  const envelope = [...cathedral.stone, cathedral.glass, cathedral.floor].map(g => new Mesh(g, material));
  const ray = new Raycaster();
  const hit = (p, d, distance) => {
    ray.set(new Vector3(...p), new Vector3(...d)); ray.far = distance;
    return ray.intersectObjects(envelope, false)[0];
  };
  for (const sign of [-1, 1]) for (const j of sign > 0 ? NAVE_CHAPELS.north : NAVE_CHAPELS.south) {
    const z = (j + .5) * M;
    for (const dx of [2.25, 2.5, 2.7]) for (const dz of [-1.5, 0, 1.5]) {
      assert.ok(hit([sign * dx * M, 2, z + dz], [0, 1, 0], 20), `Roof leak in chapel ${sign},${j}`);
    }
    assert.ok(!hit([sign * 1.75 * M, 2, z], [sign, 0, 0], .8 * M), 'A retained aisle wall blocks the chapel mouth');
    for (const y of [2, 8, 16]) assert.ok(hit([sign * 2.5 * M, y, z], [sign, 0, 0], M), 'An exterior wall or glazing seal is missing');
  }
  material.dispose();
});


test('transept end walls retain their distinct lower and upper galleries beneath the roses', () => {
  const windows = cathedral.glass.userData.windows;
  const material = new MeshBasicMaterial({ side: DoubleSide });
  const glass = new Mesh(cathedral.glass, material);
  const stone = cathedral.stone.map(g => new Mesh(g, material));
  const ray = new Raycaster();
  for (const sign of [-1, 1]) {
    const panes = windows.filter(w => Math.abs(w.origin[0] - sign * (4 * M + .12)) < 1e-5 && w.tag[3] > 20);
    const lower = panes.filter(w => w.tag[3] === 21.2), upper = panes.filter(w => w.tag[3] === 26.1);
    assert.equal(lower.length, 5);
    assert.equal(upper.length, sign > 0 ? 10 : 8);
    assert.ok(panes.every(w => w.style[0] === GLASS.AXIAL));
    assert.ok(lower.every(w => w.style[1] === (sign > 0 ? 3 : 4)));
    assert.ok(upper.every(w => w.style[1] === 2));
    const rose = windows.find(w => w.tag[3] === -1 && w.style[0] === (sign > 0 ? GLASS.NORTH : GLASS.SOUTH));
    assert.ok(rose.tag[1] - rose.tag[0] > Math.max(...upper.map(w => w.tag[1] + w.tag[2])), 'Rose overlaps its upper gallery');
    for (const pane of panes) for (let k = 0; k < pane.style[1]; k++) {
      const offset = -pane.tag[0] + (k + .5) * pane.style[2];
      const z = pane.origin[2] + pane.u[2] * offset;
      const local = (pane.origin[2] - M) * pane.u[2];
      const blocked = pane.tag[3] === 21.2 && (sign > 0
        ? Math.abs(Math.abs(local) - 2.2) < .01 && k === 1
        : (local < -4 && k < 2) || (local > 4 && k >= 2));
      ray.set(new Vector3(sign * (4 * M - 2), pane.tag[3] + .35, z), new Vector3(sign, 0, 0));
      ray.far = 3;
      const hit = ray.intersectObjects([...stone, glass], false)[0];
      assert.ok(hit, 'A gallery opening is missing its glazing');
      assert.equal(hit.object === glass, !blocked,
        blocked ? 'A historic blind light has become transparent' : 'Masonry blocks a gallery light');
    }
  }
  material.dispose();
});

test('north rose has twenty main and twenty secondary openings separated by solid stone', () => {
  const rose = cathedral.glass.userData.windows.find(w => w.style[0] === GLASS.NORTH && w.tag[3] === -1);
  assert.ok(rose);
  const material = new MeshBasicMaterial({ side: DoubleSide });
  const glass = new Mesh(cathedral.glass, material), stone = cathedral.stone.map(g => new Mesh(g, material));
  const ray = new Raycaster(), [radius, centreY] = rose.tag;
  const at = (angle, scale) => {
    const x = radius * scale * Math.cos(angle), y = centreY + radius * scale * Math.sin(angle);
    // Start behind the separate vault formeret, immediately before the
    // rose's stone face, so it cannot hide an unpierced tracery compartment.
    ray.set(new Vector3(rose.origin[0] + rose.u[0] * x - rose.w[0] * .42, y,
      rose.origin[2] + rose.u[2] * x - rose.w[2] * .42), new Vector3(...rose.w));
    ray.far = .6;
    return ray.intersectObjects([...stone, glass], false)[0];
  };
  for (let k = 0; k < 20; k++) {
    const angle = -Math.PI / 2 + k * Math.PI / 10, between = angle + Math.PI / 20;
    assert.ok(at(angle, .83)?.object === glass, `Main rose opening ${k} is obstructed`);
    assert.ok(at(between, .914)?.object === glass, `Secondary rose opening ${k} is obstructed`);
    const spandrel = at(between, .83);
    assert.ok(spandrel && spandrel.object !== glass, `Missing stone between rose openings ${k} and ${(k + 1) % 20}`);
  }
  material.dispose();
});

test('blind nave triforium spandrels are stone while the arcade and trefoil remain pierced', () => {
  const material = new MeshBasicMaterial({ side: DoubleSide });
  const stone = cathedral.stone.map(g => new Mesh(g, material)), ray = new Raycaster();
  const mid = -3.5 * M, c = -1.75;
  const distance = (y, z) => {
    ray.set(new Vector3(6, y, z), new Vector3(1, 0, 0)); ray.far = 4;
    return ray.intersectObjects(stone, false)[0]?.distance ?? Infinity;
  };
  assert.ok(distance(24.05, mid + c + 1.15) < 1, 'The triangular stone above the small arches is missing');
  assert.ok(distance(22, mid + c) > 1.9, 'The passage arcade has been filled in');
  assert.ok(distance(24.45, mid + c) > 1.9, 'The trefoil opening has been filled in');
  material.dispose();
});

test('triforium shafts stand proud of the wall and glazed trefoils meet their arcade', () => {
  const material = new MeshBasicMaterial({ side: DoubleSide });
  const stone = cathedral.stone.map(g => new Mesh(g, material)), ray = new Raycaster();
  const face = M - NAVE.wall / 2;
  const depth = (y, z) => {
    ray.set(new Vector3(face - 1, y, z), new Vector3(1, 0, 0));
    ray.far = 1.35;
    return ray.intersectObjects(stone, false)[0]?.distance ?? Infinity;
  };
  for (const mid of [-3.5 * M, 3.5 * M]) {
    for (const y of [22, 23.3, 24.8]) assert.ok(depth(y, mid) < .91, 'A centre shaft is buried in the wall');
    for (const side of [-1, 1]) {
      assert.ok(depth(22, mid + side * .214) < .94, 'Missing side shaft');
      const c = mid + side * 1.75;
      assert.equal(depth(22, c), Infinity, 'Arcade opening obstructed');
      if (mid < 0) continue;
      assert.equal(depth(24.28, c), Infinity, 'Glazed trefoil obstructed');
      // Cross the junction from the outer lancet to the trefoil above it.
      for (const sign of [-1, 1]) for (let i = 0; i <= 8; i++) {
        assert.ok(Number.isFinite(depth(23.55 + .02 * i, c + sign * .803)), 'Floating trefoil');
      }
    }
  }
  material.dispose();
});

test('each radiating chapel has five paired windows, a central light bay and six vault responds', () => {
  const angle = Math.PI / NAVE.apseSides;
  const lights = cathedral.glass.userData.windows.filter(w => w.style[0] === GLASS.MEDALLION && w.tag[3] === 4.2);
  assert.equal(lights.filter(w => w.style[1] === 2).length, 35);
  assert.equal(lights.filter(w => w.style[1] === 4).length, 2);
  for (let k = 0; k < NAVE.apseSides; k++) {
    const t = angle * (k + .5), dx = Math.cos(t), dz = Math.sin(t);
    const depth = 2 * M * Math.cos(angle / 2) + .4 + (k === 3 ? 6.5 : 0);
    const cx = dx * depth, cz = derived.choirEnd + dz * depth;
    const windows = lights.filter(({ origin }) => Math.hypot(origin[0] - cx, origin[2] - cz) < 3.5);
    assert.equal(windows.filter(w => w.style[1] === 2).length, 5);
    assert.ok(windows.some(w => Math.abs(w.w[0] - dx) + Math.abs(w.w[2] - dz) < 1e-6));
    const supports = shafts.filter(s => Math.abs(s.top - (NAVE.chapelSpring - .55)) < 1e-4 &&
      Math.hypot(s.x - cx, s.z - cz) < 2.8 && s.r < .15);
    assert.equal(supports.length, 6);
    for (const { x, z } of supports) {
      const foot = [x, NAVE.chapelSpring, z];
      assert.ok(surfaces.some(({ S }) => distance(S(0, 0), foot) < 1e-5 || distance(S(1, 0), foot) < 1e-5));
    }
  }
});

test('pierced transept corners receive glass from the same atlas tile as their rose', () => {
  const material = new MeshBasicMaterial({ side: DoubleSide });
  const glass = new Mesh(cathedral.glass, material);
  const envelope = [glass, ...cathedral.stone.map(g => new Mesh(g, material))];
  const ray = new Raycaster();
  ray.far = 3;
  for (const end of [-1, 1]) for (const side of [-1, 1]) {
    const id = cathedral.glass.userData.windows.findIndex(w => w.style[0] === (end > 0 ? GLASS.NORTH : GLASS.SOUTH));
    const [r, y] = cathedral.glass.userData.windows[id].tag;
    const dx = side * 4.68, dy = -r + .24;
    assert.ok(Math.hypot(dx, dy) > r && Math.abs(dx) < r && Math.abs(dy) < r);
    ray.set(new Vector3(end * (4 * M - 2), y + dy, M + dx), new Vector3(end, 0, 0));
    const hit = ray.intersectObjects(envelope, false)[0];
    assert.ok(hit && hit.object === glass, 'The spandrel light is missing or blocked');
    assert.equal(cathedral.glass.getAttribute('window').getX(hit.face.a), id);
    assert.ok(Math.abs(Math.abs(hit.uv.x) - Math.abs(dx)) < 1e-5 && Math.abs(hit.uv.y - y - dy) < 1e-5);
  }
  material.dispose();
});
