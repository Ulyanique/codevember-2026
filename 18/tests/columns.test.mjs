import test from 'node:test';
import assert from 'node:assert/strict';
import { BufferGeometry, Float32BufferAttribute, FrontSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three/webgpu';
import { buildCathedral, derived, M, NAVE, NAVE_CHAPELS } from '../cathedral.js';
import { MeshBuilder } from '../geometry.js';

const shafts = [];
class ColumnRecorder extends MeshBuilder {
  lathe(points, x, z, ...rest) {
    if (points.length === 2 && points[0][0] === points[1][0]) {
      shafts.push({ x, z, r: points[0][0], bottom: points[0][1], top: points[1][1], tag: this.tag[0] });
    }
    super.lathe(points, x, z, ...rest);
  }
}
const cathedral = buildCathedral({ Builder: ColumnRecorder });
// Inspect the finished geometry, independent of whether a rib came from
// a regular sweep or the directly emitted, variable-profile springer mesh.
// Exclude cylindrical capitals (tag 1) and vault webs (tag 2); remaining
// wall faces sit behind the tight support/visibility checks below.
const highRibTriangles = [];
for (const geometry of cathedral.stone) {
  const positions = geometry.getAttribute('position').array;
  const tags = geometry.getAttribute('tag'), indices = geometry.index.array;
  for (let i = 0; i < indices.length; i += 3) {
    const vertices = [indices[i], indices[i + 1], indices[i + 2]];
    if (vertices.some(index => tags.getX(index) !== 0)) continue;
    const offsets = vertices.map(index => index * 3);
    const y = offsets.map(at => positions[at + 1]);
    if (Math.max(...y) < NAVE.vaultSpring || Math.min(...y) > NAVE.vaultSpring + .5) continue;
    const x = offsets.map(at => positions[at]), z = offsets.map(at => positions[at + 2]);
    const nearPierX = [-M, M].some(cx => Math.min(...x) <= cx + 2 && Math.max(...x) >= cx - 2);
    const nearPierZ = [0, 2 * M].some(cz => Math.min(...z) <= cz + 2 && Math.max(...z) >= cz - 2);
    if (!nearPierX || !nearPierZ) continue;
    for (const at of offsets) highRibTriangles.push(positions[at], positions[at + 1], positions[at + 2]);
  }
}
const material = new MeshBasicMaterial({ side: FrontSide });
const meshes = cathedral.stone.map(g => new Mesh(g, material));
const highRibGeometry = new BufferGeometry();
highRibGeometry.setAttribute('position', new Float32BufferAttribute(highRibTriangles, 3));
const highRibs = new Mesh(highRibGeometry, material);
const ray = new Raycaster();
const near = (a, b) => Math.abs(a - b) < 1e-5;
const lowShafts = (x, z) => shafts.filter(s => near(s.bottom, .92) && Math.hypot(s.x - x, s.z - z) < 1.6 && s.r < .3);

function visibleShaft(s, dir, y) {
  ray.set(new Vector3(s.x + dir[0] * 1.5, y, s.z + dir[1] * 1.5), new Vector3(-dir[0], 0, -dir[1]));
  ray.far = 1.6;
  const hit = ray.intersectObjects(meshes, false)[0];
  assert.ok(hit, `Missing outward face of shaft ${s.x},${s.z} at ${y}`);
  assert.ok(Math.abs(hit.distance - (1.5 - s.r)) < .02, `Shaft buried or clipped at ${s.x},${s.z}`);
  assert.equal(hit.object.geometry.getAttribute('tag').getX(hit.face.a), 1, 'Visible shaft lost its masonry tag');
}

test('ordinary nave piers retain four visible primary colonnettes and two high companions', () => {
  for (const sign of [-1, 1]) for (let j = 1 - NAVE.bays; j < 0; j++) {
    const x = sign * M, z = j * M, lower = lowShafts(x, z);
    assert.equal(lower.length, 4);
    assert.ok(lower.every(s => near(s.r, NAVE.colonnette)));
    for (const s of lower) {
      const length = Math.hypot(s.x - x, s.z - z), dir = [(s.x - x) / length, (s.z - z) / length];
      visibleShaft(s, dir, 3);
    }
    const upper = shafts.filter(s => near(s.r, .13) && near(s.bottom, NAVE.arcadeSpring) && Math.hypot(s.x - x, s.z - z) < 1);
    assert.equal(upper.length, 2);
    for (const s of upper) {
      assert.ok(near(s.top, NAVE.vaultSpring - .55));
      visibleShaft(s, [-sign, 0], 24);
    }
  }
});

test('round nave pier cores remain exposed between their colonnettes from base to capital', () => {
  // Cardinal rays can still hit a colonnette when a rectangular wall fills
  // its hollows. Diagonal rays must reach the circular drum itself.
  for (const sign of [-1, 1]) for (let j = 1 - NAVE.bays; j < 0; j++) {
    const x = sign * M, z = j * M;
    for (const y of [1.2, 6, NAVE.arcadeSpring - 1]) for (const dx of [-1, 1]) for (const dz of [-1, 1]) {
      const direction = new Vector3(dx, 0, dz).normalize();
      ray.set(new Vector3(x, y, z).addScaledVector(direction, 2), direction.clone().negate());
      ray.far = 2;
      const hit = ray.intersectObjects(meshes, false)[0];
      assert.ok(hit, `Missing pier core at ${x},${z}, height ${y}`);
      assert.ok(Math.abs(hit.distance - (2 - NAVE.pier)) < .01,
        `A wall fills the shaft hollow at ${x},${z}, height ${y}, quadrant ${dx},${dz}`);
      assert.equal(hit.object.geometry.getAttribute('tag').getX(hit.face.a), 1);
    }
  }
});

test('nave chapel corner shafts face the room on both sides of each divider', () => {
  const half = NAVE.outerWall / 2;
  for (const sign of [-1, 1]) for (const j of sign > 0 ? NAVE_CHAPELS.north : NAVE_CHAPELS.south) {
    for (const side of [-1, 1]) {
      const z = (j + .5) * M + side * (M / 2 - half);
      const outer = sign * (2 * M + NAVE_CHAPELS.depth - half);
      const mouth = sign * (2 * M + half);
      for (const x of [outer, mouth]) {
        const shaft = shafts.find(s => near(s.x, x) && near(s.z, z));
        assert.ok(shaft && near(shaft.top, NAVE.aisleSpring - .55));
        const direction = x === outer ? [-sign * Math.SQRT1_2, -side * Math.SQRT1_2] : [0, -side];
        visibleShaft(shaft, direction, 7);
      }
    }
  }
});

test('each crossing pier has sixteen visible shafts with correctly seated high and low capitals', () => {
  for (const x of [-M, M]) for (const z of [0, 2 * M]) {
    const bundle = lowShafts(x, z);
    assert.equal(bundle.length, 16);
    for (const [r, count] of [[.235, 4], [.16, 4], [.105, 8]]) assert.equal(bundle.filter(s => near(s.r, r)).length, count);
    assert.equal(bundle.filter(s => near(s.top, NAVE.vaultSpring - .55)).length, 9);
    assert.equal(bundle.filter(s => near(s.top, NAVE.arcadeSpring - .55)).length, 7);
    for (const s of bundle) {
      assert.equal(s.tag, 1);
      const dx = s.x - x, dz = s.z - z, length = Math.hypot(dx, dz), dir = [dx / length, dz / length];
      visibleShaft(s, dir, 6);
      const onArchOrder = !near(s.r, .16);
      const high = onArchOrder ? (Math.abs(dx) > Math.abs(dz) ? Math.sign(dx) !== Math.sign(x) : Math.sign(dz) !== Math.sign(z - M))
        : Math.sign(dx) !== Math.sign(x) || Math.sign(dz) !== Math.sign(z - M);
      assert.ok(near(s.top, (high ? NAVE.vaultSpring : NAVE.arcadeSpring) - .55));
      if (high) visibleShaft(s, dir, 24);
    }
  }
});

test('the arcade walls and complete rib feet sit on their abaci, including all eight apse piers', () => {
  const spring = NAVE.arcadeSpring, seats = [];
  const piers = cathedral.piers.filter(([x, z]) => lowShafts(x, z).length === 4)
    .map(([x, z]) => ({ x, z, points: new Map() }));
  assert.equal(piers.length, 34);
  assert.equal(piers.filter(p => p.z >= derived.choirEnd - 1e-5).length, NAVE.apseSides + 1);

  // Collect the actual arch profiles and wall corners at the springing.
  // A check at the sweep centre alone misses a projecting nose or roll.
  // Only the flat stone bearing surfaces can support these points.
  for (const g of cathedral.stone) {
    const { position, tag, paint } = g.attributes, index = g.index.array;
    for (let i = 0; i < index.length; i += 3) {
      const a = index[i];
      if (tag.getX(a) === 0) {
        for (let j = i; j < i + 3; j++) {
          const v = index[j];
          if (!near(position.getY(v), spring)) continue;
          const x = position.getX(v), z = position.getZ(v);
          const pier = piers.find(p => Math.hypot(x - p.x, z - p.z) < 1.45);
          if (pier) pier.points.set([x, z].join(','), [x, z]);
        }
      } else if (tag.getX(a) === 1 && paint.getX(a) === 4 && Math.abs(position.getY(a) - spring) < .02) {
        const face = [a, index[i + 1], index[i + 2]];
        if (face.every(v => near(position.getY(v), position.getY(a)))) {
          for (const v of face) seats.push(position.getX(v), position.getY(v), position.getZ(v));
        }
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(seats, 3));
  const bearings = new Mesh(geometry, material);
  for (const pier of piers) {
    assert.ok(pier.points.size > 50, `Missing arch profiles at ${pier.x},${pier.z}`);
    for (const [x, z] of pier.points.values()) {
      ray.set(new Vector3(x, spring + .04, z), new Vector3(0, -1, 0));
      ray.far = .04 + 1e-5;
      assert.ok(ray.intersectObject(bearings, false).length, `Unsupported springer at ${x},${z}`);
    }
  }
  geometry.dispose();
});

test('the rolls on both faces of the choir arch return into the soffit', () => {
  // Look outwards from inside the opening, 5 cm clear of the jamb.
  // The back of the roll must be solid before the wall face is reached.
  for (const side of [-1, 1]) for (const dir of [-1, 1]) {
    ray.set(new Vector3(side * M, NAVE.arcadeSpring + .2, derived.choirEnd - NAVE.pier - .17 - .05),
      new Vector3(dir, 0, 0));
    ray.far = NAVE.wall / 2;
    const hit = ray.intersectObjects(meshes, false)[0];
    assert.ok(hit && hit.distance > ray.far - .17, `Open moulding at choir pier on side ${side}, face ${dir}`);
    assert.equal(hit.object.geometry.attributes.tag.getY(hit.face.a), -1);
  }
});

// The five capitals facing into the crossing, in order from the main
// transverse arch through its companion, diagonal rib and the other arch.
function crossingCapitals(x, z) {
  const sx = -Math.sign(x), sz = -Math.sign(z - M);
  return [[1.3, 0, NAVE.colonnette], [1.03, .47, .105], [.77, .77, .16], [.47, 1.03, .105], [0, 1.3, NAVE.colonnette]].map(([dx, dz, r]) => {
    const length = Math.hypot(dx, dz);
    return { x: x + sx * dx, z: z + sz * dz, r, dir: [sx * dx / length, sz * dz / length] };
  });
}

// Cut the emitted triangles with a horizontal plane. These line segments
// describe physical rib surfaces, including any sideways placement error.
function ribSection(y) {
  const segments = [];
  for (let i = 0; i < highRibTriangles.length; i += 9) {
    const points = [];
    for (let k = 0; k < 3; k++) {
      const a = i + k * 3, b = i + ((k + 1) % 3) * 3;
      const ay = highRibTriangles[a + 1], by = highRibTriangles[b + 1];
      if ((ay <= y && by > y) || (by <= y && ay > y)) {
        const t = (y - ay) / (by - ay);
        points.push([highRibTriangles[a] + t * (highRibTriangles[b] - highRibTriangles[a]), highRibTriangles[a + 2] + t * (highRibTriangles[b + 2] - highRibTriangles[a + 2])]);
      }
    }
    if (points.length === 2) segments.push(points);
  }
  return segments;
}

function distanceToSection(x, z, segments) {
  let nearest = Infinity;
  for (const [a, b] of segments) {
    const dx = b[0] - a[0], dz = b[1] - a[1], length2 = dx * dx + dz * dz;
    const t = length2 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / length2)) : 0;
    nearest = Math.min(nearest, Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t));
  }
  return nearest;
}

test('all five inward high capitals at every crossing pier physically meet an arch or rib', () => {
  const y = NAVE.vaultSpring + .06, section = ribSection(y);
  assert.ok(section.length > 0, 'No high rib geometry was emitted');
  for (const x of [-M, M]) for (const z of [0, 2 * M]) {
    for (const capital of crossingCapitals(x, z)) {
      const distance = distanceToSection(capital.x, capital.z, section);
      // The abacus reaches 1.62 times the shaft radius. Allow two centimetres
      // for the rib's initial bend, but never a detached parallel moulding.
      assert.ok(distance <= capital.r * 1.62 + .02, `No rib over capital ${capital.x},${capital.z}: nearest surface is ${distance.toFixed(3)} m away`);
    }
  }
});

test('crossing-facing arch orders remain visible immediately above each high capital', () => {
  for (const y of [NAVE.vaultSpring + .06, NAVE.vaultSpring + .45]) {
    for (const x of [-M, M]) for (const z of [0, 2 * M]) {
      for (const capital of crossingCapitals(x, z)) {
        const [dx, dz] = capital.dir;
        ray.set(new Vector3(capital.x + dx, y, capital.z + dz), new Vector3(-dx, 0, -dz));
        ray.far = 1.2;
        const hit = ray.intersectObject(highRibs, false)[0];
        assert.ok(hit, `Missing outward rib face over ${capital.x},${capital.z} at y=${y}`);
        assert.ok(hit.distance >= .35, `Rib over ${capital.x},${capital.z} projects away from its support at y=${y}`);
      }
    }
  }
});
