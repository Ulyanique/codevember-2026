import { Color, DoubleSide, Group, Mesh, MeshBasicNodeMaterial, MeshStandardNodeMaterial } from 'three/webgpu';
import { attribute, positionGeometry, positionLocal, smoothstep, vec3, mix, max, fwidth } from 'three/tsl';
import { MeshBuilder, profile, linePath, circlePath, archPath } from './geometry.js';
import { arch, circle, lancet } from './arch.js';
import { derived, NAVE, M, PORTAL, PORTALS } from './cathedral.js';
import { buildChapelFittings } from './chapels.js';

// Present-day fittings, guided by Columbia's native panoramas and
// Passages photographs and David Iliff's west-nave/choir photographs.
// The pulpit has pale figures and panels, gilt mounts and folded cloth.
// The choir gate has a Marian medallion and crucifix; its lateral stone
// enclosure is built in choir.js. The Gloire has pale clouds and straight
// gilded rays. The organ includes its forward positif and pointed gallery.
// Modern rush chairs follow Columbia's seating arrangement (Iliff also
// records benches). The four former hanging crystal chandeliers and the
// duplicate Baroque altars on the western crossing piers are absent from
// these present-day photographs, and are omitted. Chapel altars/grilles
// are built separately, in their actual chapel bays.
// Geometry is merged by material; paint 1 is gilding, 4 carved stone,
// 5–9 muted polychromy, 10 dark marble, and 11 red marble.
const EAST = 1;

export function createFurnishings({ stone, brass, oak, oakPanels }) {
  const b = Object.fromEntries(['gilt', 'oak', 'oakPanels', 'metal', 'iron', 'rush', 'wax', 'flame', 'tin'].map(k => [k, new MeshBuilder()]));
  const candles = [], trianglesByPart = {};
  const triangleCount = () => Object.values(b).reduce((n, builder) => n + builder.index.length / 3, 0);
  const build = (name, fn) => { const before = triangleCount(); fn(); trianglesByPart[name] = triangleCount() - before; };
  build('naveChairs', () => chairs(b, pulpitAt));
  build('choirChairs', () => choirChairs(b));
  build('pulpit', () => pulpit(b, pulpitAt));
  build('choirGate', () => choirGate(b));
  build('sanctuary', () => b.gilt.painted(4, () => sanctuary(b, candles)));
  build('organ', () => organ(b));
  build('portals', () => buildPortalFurnishings(b));
  build('chapels', () => {
    buildChapelFittings(b);
    // Two small banks in the axial chapel, facing the altar.
    const mouth = derived.choirEnd + 2 * M * Math.cos(Math.PI / (2 * NAVE.apseSides));
    for (const side of [-1, 1]) for (let row = 0; row < 3; row++) {
      for (const x of [.96, 1.51]) buildChair(b, side * x, mouth + 1.86 + row * .91);
    }
  });
  build('candles', () => { for (const c of candles) candle(b, ...c); });

  const materials = {
    gilt: stone, oak, oakPanels, metal: brass, iron: createIron(), rush: createRush(), wax: createWax(),
    flame: createFlame(), tin: createTin()
  };
  const group = new Group(), meshes = {};
  for (const [key, builder] of Object.entries(b)) {
    if (!builder.count) continue;
    const mesh = meshes[key] = new Mesh(builder.geometry(), materials[key]);
    mesh.name = key[0].toUpperCase() + key.slice(1);
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
  }
  return {
    group, meshes, trianglesByPart,
    // Baked with the building: the gilding and oak.
    baked: [meshes.gilt, meshes.oak, meshes.oakPanels].filter(Boolean),
    // What casts shadows: everything but the flames.
    solid: Object.entries(meshes).filter(([key]) => key !== 'flame').map(([, mesh]) => mesh)
  };
}

// The pulpit's pier: the north arcade (+x), two bays west of the crossing.
const pulpitAt = { x: M, z: derived.boundary(NAVE.bays - 2) };

// Rows of rush-seated chairs facing east, 52 cm apart, rows 90 cm apart,
// from the labyrinth's east edge to the crossing, a 2.6 m walk between.
function chairs(b, avoid) {
  const first = derived.centre(NAVE.pendulumBay) + 7.6, last = derived.z1 - 1.4;
  for (let z = first; z <= last; z += .9) for (const s of [-1, 1]) for (let k = 0; k < 9; k++) {
    const x = s * (1.55 + k * .52);
    // Clear of the pulpit and its stair.
    if (s * Math.sign(avoid.x) > 0 && Math.abs(x) > 3.9 && z > avoid.z - 4.6 && z < avoid.z + 1.8) continue;
    buildChair(b, x, z);
  }
}

// A rush-seated chair (chaise paillée): legs 3 cm square, a 40 × 38 cm seat
// at 45 cm, back posts to 92 cm with two back rails and two side stretchers.
export function buildChair(b, x, z) {
  const w = .2, d = .19, f = EAST, front = z + d * f, back = z - d * f;
  const post = (px, pz, top) => b.oak.box(px - .016, 0, pz - .016, px + .016, top, pz + .016, { startCap: false });
  post(x - w, front, .45); post(x + w, front, .45);
  post(x - w, back, .92); post(x + w, back, .92);
  b.rush.tag = [x, 0, z, 0];
  b.rush.box(x - w, .425, Math.min(front, back), x + w, .46, Math.max(front, back));
  b.rush.tag = [0, 0, 0, 0];
  for (const y of [.64, .82]) b.oak.box(x - w, y, back - .012, x + w, y + .065, back + .012, { startCap: false, endCap: false });
  for (const xx of [x - w, x + w]) b.oak.box(xx - .01, .16, Math.min(front, back), xx + .01, .185, Math.max(front, back), { startCap: false, endCap: false });
}

// Columbia's Choir panorama, face 3: individual rush chairs, with an
// uninterrupted centre walk and space between these and the low stalls.
function choirChairs(b) {
  for (let z = 2 * M + 2.6; z <= 4.6 * M; z += 1.05) for (const s of [-1, 1]) {
    for (let k = 0; k < 7; k++) buildChair(b, s * (1.1 + k * .52), z);
  }
}

// A rough ellipsoid with a few slow bumps: clouds, drapery, sculpture seen
// from a distance.
function blob(builder, [cx, cy, cz], [rx, ry, rz], seed = 0, nu = 14, nv = 9) {
  const bump = (t, p) => 1 + .1 * Math.sin(3 * t + seed * 1.7) * Math.sin(2 * p + seed) + .05 * Math.sin(7 * t + seed * 3.1);
  builder.surface((u, v) => {
    const t = u * Math.PI * 2, p = v * Math.PI, k = bump(t, p);
    return [cx + Math.cos(t) * Math.sin(p) * rx * k, cy - Math.cos(p) * ry * k, cz + Math.sin(t) * Math.sin(p) * rz * k];
  }, nu, nv, q => [q[0] - cx, q[1] - cy, q[2] - cz]);
}

// The pulpit against the pier at `at`, facing into the nave (−x).
function pulpit(b, at) {
  const x = at.x - 2.0, z = at.z, top = 2.55;
  b.gilt.painted(1, () => {
    b.gilt.lathe([[.5, 0], [.5, .18], [.36, .3], [.24, .5], [.2, 1.9], [.38, 2.2], [.62, 2.42], [.66, top]], x, z, 24);
    // The tub, rounded, its rim, and the reading desk.
    // Let each ring share its edge with the tub. Detached bands
    // cast small slashes of light through the flared foot.
    const course = section => b.gilt.lathe(section.map(([r, dy]) => [r, top + dy]), x, z, 32);
    course([[.66, 0], [.79, .08], [.89, .11], [.9, .15], [.875, .18], [.946, .228], [.96, .27]]);
    b.gilt.painted(4, () => course([[.96, .27], [.94, .35], [.94, .91], [.962, .943]]));
    course([[.962, .943], [.987, .963], [.964, 1.035], [1, 1.07], [1, 1.12], [.9, 1.12]]);
    for (let k = 0; k < 24; k++) {
      const t = k / 24 * Math.PI * 2;
      b.gilt.lathe([[.025, top + .27], [.025, top + .95]], x + Math.cos(t) * .94, z + Math.sin(t) * .94, 4);
    }
    // Three small oval wreaths interrupt the tub's vertical gilt fillets.
    for (let k = 0; k < 3; k++) {
      const t = Math.PI + (k - 1) * .85, c = Math.cos(t), sn = Math.sin(t);
      const oval = (rx, ry) => circle(0, 0, 1, 20).map(([u, v]) => [u * rx, v * ry]);
      const centre = [x + c * .947, top + .59, z + sn * .947];
      b.gilt.slab(oval(.14, .23), [oval(.11, .195)], centre, [-sn, 0, c], [0, 1, 0], [c, 0, sn], .052);
    }
    b.gilt.box(x - .35, top + 1.1, z - .3, x - .05, top + 1.2, z + .3);
    // The sounding board.
    b.gilt.lathe([[1.3, 7.6], [1.45, 7.69], [1.45, 7.77], [1.2, 7.87], [.6, 7.98], [0, 8.02]], x, z, 32);
    b.gilt.lathe([[0, 7.6], [1.3, 7.6]], x, z, 32);
    // Its valance: gilt cloth hanging from the rim in sixteen swags, falling
    // in folds, caught up at a tassel between each.
    const swag = t => .24 + .12 * Math.sin(8 * t) ** 2;
    const fringe = (t, v, inset = 0) => {
      const r = 1.38 + .022 * Math.cos(64 * t) + .035 * v * Math.sin(8 * t) ** 2 - inset;
      return [x + Math.cos(t) * r, 7.62 - v * swag(t), z + Math.sin(t) * r];
    };
    // A closed hem remains visible from the nave below the sounding board.
    for (const inset of [0, .045]) {
      b.gilt.surface((u, v) => fringe(u * Math.PI * 2, v, inset), 96, 3,
        q => [(q[0] - x) * (inset ? -1 : 1), 0, (q[2] - z) * (inset ? -1 : 1)]);
    }
    b.gilt.surface((u, v) => fringe(u * Math.PI * 2, 1, v * .045), 96, 1, () => [0, -1, 0]);
    for (let k = 0; k < 16; k++) {
      const t = k / 16 * Math.PI * 2, tx = x + Math.cos(t) * 1.402, tz = z + Math.sin(t) * 1.402, y = 7.62 - swag(t);
      b.gilt.lathe([[0, y - .2], [.035, y - .17], [.045, y - .08], [.02, y - .03], [.03, y], [0, y + .02]], tx, tz, 8);
    }
  });
  // Native nave photograph: broad folded golden drapery behind the
  // speaker, with pale supporting Virtues and a pale crowning angel.
  const panelFront = x + .5, y0 = top + 1.1, y1 = 7.6;
  b.oakPanels.box(panelFront, y0, z - .6, x + .9, y1, z + .6);
  b.gilt.painted(1, () => {
    // A gathered, rounded volume, with broad diagonal folds and rolled
    // edges. Its closed section avoids a paper-thin silhouette from the aisle.
    b.gilt.surface((u, v) => {
      const angle = u * Math.PI * 2, across = Math.sin(angle);
      // The cloth is caught up on one side. Each fold hangs in a
      // shallow arc, with less fabric near the upper fastening.
      const fullness = Math.sin(v * Math.PI), width = .65 + .13 * fullness;
      const drape = across * (.11 + v * .17) + across * across * .095;
      const pleat = Math.sin((v - drape) * Math.PI * 11 + .43 * Math.cos(angle * 5));
      const depth = .205 + .14 * fullness + .083 * pleat * (1 - .38 * across);
      return [panelFront - .12 - Math.cos(angle) * depth,
        y0 + v * (y1 - y0), z + across * width];
    }, 28, 34, q => [q[0] - panelFront + .12, 0, q[2] - z]);
  });
  for (let k = 0; k < 3; k++) {
    const t = k / 3 * Math.PI * 2 + Math.PI, fwd = [Math.cos(t), 0, Math.sin(t)];
    carvedFigure(b.gilt, frameAt([x + fwd[0] * .45, .08, z + fwd[2] * .45], [0, 1, 0], [-fwd[2], 0, fwd[0]], fwd), 2.35, k, { halo: false, paint: 4, pose: 'support' });
  }
  carvedFigure(b.gilt, frameAt([x, 7.97, z], [0, 1, 0], [0, 0, 1], [-1, 0, 0]), 2.2, 7, { seated: true, halo: false, paint: 4, wings: true, pose: 'raised' });
  // The stair from the west along the pier, with a gilt rail on balusters.
  const steps = 13, z0 = z - 4.4, z1 = z - .95, x0 = x - .1, x1 = x + .78;
  for (let k = 0; k < steps; k++) {
    const y = (k + 1) * top / steps, za = z0 + (z1 - z0) * k / steps;
    b.oak.box(x0, y - .05, za, x1, y, za + (z1 - z0) / steps + .02);
    b.oakPanels.box(x0, 0, za, x0 + .03, y, za + (z1 - z0) / steps);
  }
  // Pale raking panels with gilded borders follow the continuous stair slope.
  const stairPanel = [[z0, .2], [z1, top + .2], [z1, top + .91], [z0, .91]];
  b.gilt.painted(4, () => b.gilt.slab(stairPanel, [], [x0 - .03, 0, 0],
    [0, 0, 1], [0, 1, 0], [-1, 0, 0], .045));
  b.gilt.painted(1, () => {
    const railProfile = profile([[-.024, -.024], [.024, -.024], [.024, .024], [-.024, .024], [-.024, -.024]]);
    for (const lift of [.19, .94]) {
      b.gilt.sweep(linePath([x0 - .05, lift, z0], [x0 - .05, top + lift, z1],
        [1, 0, 0], [0, 1, 0]), railProfile);
    }
    const F = frameAt([x0 - .078, 0, 0], [0, 1, 0], [0, 0, 1], [-1, 0, 0]);
    for (let k = 0; k < 6; k++) {
      const za = z0 + (z1 - z0) * (k + .12) / 6;
      const zb = z0 + (z1 - z0) * (k + .88) / 6;
      const ya = (za - z0) / (z1 - z0) * top;
      const yb = (zb - z0) / (z1 - z0) * top;
      const outline = [[za, ya + .29], [zb, yb + .29], [zb, yb + .81], [za, ya + .81], [za, ya + .29]];
      b.gilt.sweep(outline.map(([z, y]) => ({ p: F(z, y, 0), N: [0, 1, 0], B: [-1, 0, 0] })),
        profile([[-.017, 0], [-.017, .02], [.017, .02], [.017, 0]]));
    }
    b.gilt.sweep(linePath([x0 + .02, .95, z0], [x0 + .02, top + .95, z1], [0, 1, 0], [1, 0, 0], 1), profile([[-.03, -.03], [.03, -.03], [.03, .03], [-.03, .03], [-.03, -.03]]));
    for (let k = 1; k < steps; k += 2) {
      const y = k * top / steps, za = z0 + (z1 - z0) * (k + .5) / steps;
      b.gilt.lathe([[.025, y], [.04, y + .3], [.02, y + .6], [.03, y + .92]], x0 + .02, za, 6);
    }
  });
}

// The choir gate between the eastern crossing piers: iron bars on rails,
// a gilt crest rising in the middle.
function choirGate(b) {
  const z = 2 * M + .55, half = 3.2, top = 6.15;
  b.iron.box(-half, 0, z - .06, half, .18, z + .06);
  for (const y of [1.2, top - .35, top]) b.iron.box(-half, y - .05, z - .04, half, y, z + .04);
  for (let x = -half + .06; x <= half; x += .13) b.iron.box(x - .012, .18, z - .012, x + .012, top - .05, z + .012);
  b.gilt.painted(1, () => {
    for (let x = -half + .06; x <= half; x += .39) b.gilt.lathe([[0, top], [.035, top + .08], [0, top + .22]], x, z, 6);
    // Native Passages 15: an open Marian monogram surrounded by stars,
    // not a clock face. The crest is crowned by a tall crucifix.
    const cy = top + 1.1;
    // The crest springs off the top rail and supports the openwork
    // monogram, its ring of twelve stars and the stem of the cross.
    for (const s of [-1, 1]) {
      planarLine(b.gilt, [[s * 2.98, top, z], [s * 2.7, top + .18, z], [s * 1.83, top + .33, z],
        [s * 1.08, top + .52, z], [s * .62, top + .74, z - .06]], .042);
      planarLine(b.gilt, [[s * 1.1, top, z], [s * 1.1, cy, z]], .03);
      planarLine(b.gilt, [[s * .3, top, z], [s * .3, cy - .55, z - .07]], .03);
    }
    b.iron.box(-.022, cy - .67, z - .12, .022, cy + 1.24, z - .064);
    b.gilt.slab(circle(0, 0, .7, 32), [circle(0, 0, .62, 32)], [0, cy, z - .07], [1,0,0], [0,1,0], [0,0,-1], .045);
    for (let k = 0; k < 12; k++) {
      const a = k / 12 * Math.PI * 2, dx = Math.sin(a), dy = Math.cos(a);
      const star = Array.from({ length: 8 }, (_, i) => {
        const t = i * Math.PI / 4, r = i % 2 ? .026 : .064;
        return [dx * .52 + Math.cos(t) * r, cy + dy * .52 + Math.sin(t) * r];
      });
      b.gilt.slab(star, [], [0, 0, z - .12], [1, 0, 0], [0, 1, 0], [0, 0, -1], .018);
      planarLine(b.gilt, [[dx * .52, cy + dy * .52, z - .12], [dx * .66, cy + dy * .66, z - .08]], .013);
    }
    for (const line of [[[-.25,-.3],[0,.32],[.25,-.3]],[[-.15,-.05],[.15,-.05]],[[-.3,-.3],[-.3,.29],[0,-.15],[.3,.29],[.3,-.3]]]) planarLine(b.gilt,line.map(([x,y])=>[x,cy+y,z-.12]),.018);
    b.iron.box(-.035,top+2.25,z-.02,.035,top+4.6,z+.04);
    b.iron.box(-.68,top+3.9,z-.02,.68,top+3.96,z+.04);
    blob(b.gilt,[0,top+3.6,z-.11],[.09,.26,.065],11,8,5);
    blob(b.gilt,[0,top+3.95,z-.11],[.065,.085,.065],12,8,5);
    for (const side of [-1,1]) {
      planarLine(b.gilt,[[side*.08,top+3.81,z-.11],[side*.5,top+3.91,z-.11]],.026);
      blob(b.gilt,[side*.04,top+3.18,z-.11],[.035,.25,.04],13+side,6,4);
    }
    for (const side of [-1, 1]) for (let k = 0; k < 3; k++) {
      const cx = side * (.95 + k * .7), yy = top + .4 + (2-k) * .25;
      const points = Array.from({length:17}, (_,i) => { const t = i / 16 * Math.PI * 1.8, r = .45 * (1 - i / 24); return [cx + side * Math.cos(t) * r, yy + Math.sin(t) * r, z]; });
      planarLine(b.gilt, points, .025);
    }
    planarLine(b.gilt, Array.from({length:25},(_,i)=>{const a=i/24*Math.PI;return [Math.cos(a)*1.1, cy+Math.sin(a)*1.25,z];}), .025);

  });
  for (let x = -half; x <= half + .01; x += 2 * half / 6) b.iron.box(x - .05, 0, z - .05, x + .05, top + .1, z + .05);
  // Paired C-scrolls decorate the upper and lower panels while keeping
  // the centre visible through the gate.
  for (const cx of [-2.55,-1.7,-.85,.85,1.7,2.55]) for (const cy of [.65,5.15]) for (const side of [-1,1]) {
    const points=Array.from({length:15},(_,i)=>{const t=i/14*Math.PI*1.85,r=.34*(1-i/22);return [cx+side*(.18+Math.cos(t)*r),cy+Math.sin(t)*r,z-.03];});
    planarLine(b.iron,points,.014);
  }

}

// A rectangular forged strip following a curve in a vertical plane.
function planarLine(builder, points, radius) {
  builder.sweep(points.map((p,i) => {
    const a=points[Math.max(0,i-1)],c=points[Math.min(points.length-1,i+1)],dx=c[0]-a[0],dy=c[1]-a[1],l=Math.hypot(dx,dy)||1;
    return {p,N:[-dy/l,dx/l,0],B:[0,0,1]};
  }),profile([[-radius,-radius],[radius,-radius],[radius,radius],[-radius,radius],[-radius,-radius]]));
}

// Sculpture, in a frame: `o` the foot, `up`, `right` and `fwd` (towards the
// viewer) unit vectors; local (x right, y up, z forward).
const frameAt = (o, up, right, fwd) => (x, y, z) => [0, 1, 2].map(i => o[i] + right[i] * x + up[i] * y + fwd[i] * z);
// An ellipsoid with slow bumps, in a frame (blob(), turned).
function lump(builder, F, [cx, cy, cz], [rx, ry, rz], seed = 0, nu = 10, nv = 6) {
  const bump = (t, p) => 1 + .08 * Math.sin(3 * t + seed * 1.7) * Math.sin(2 * p + seed) + .04 * Math.sin(7 * t + seed * 3.1);
  const centre = F(cx, cy, cz);
  builder.surface((u, v) => {
    const t = u * Math.PI * 2, p = v * Math.PI, k = bump(t, p);
    return F(cx + Math.cos(t) * Math.sin(p) * rx * k, cy - Math.cos(p) * ry * k, cz + Math.sin(t) * Math.sin(p) * rz * k);
  }, nu, nv, q => [q[0] - centre[0], q[1] - centre[1], q[2] - centre[2]]);
}
// Sculptures share a continuous robe, a turned head and articulated sleeves.
// The high altar angels sit with bent knees; the pulpit Virtues reach up
// to the bowl. Small portal reliefs retain the same readable silhouette.
function carvedFigure(builder, F, h, seed, { seated = false, halo = true, paint = 4, wings = false, pose = null } = {}) {
  const fine = h > .8, shoulder = h * (seated ? .57 : .77);
  const lean = Math.sin(seed * 2.1) * .026 * h;
  const origin = F(0, 0, 0), axis = (x, y, z) => F(x, y, z).map((v, i) => v - origin[i]);
  const outward = q => {
    const d = q.map((v, i) => v - origin[i]), up = axis(0, 1, 0);
    const along = d.reduce((sum, v, i) => sum + v * up[i], 0);
    return d.map((v, i) => v - up[i] * along);
  };
  builder.painted(paint, () => {
    builder.surface((u, v) => {
      const a = u * Math.PI * 2, front = Math.max(0, Math.sin(a));
      const waist = Math.exp(-(((v - .7) / .16) ** 2));
      const width = h * ((seated ? .19 : .15) - .048 * waist - .018 * v);
      const pleat = 1 + (.12 - .065 * v) * Math.cos(8 * a + 2.3 * v + seed);
      const knee = seated ? h * .18 * Math.exp(-(((v - .37) / .2) ** 2)) * front ** 3 : 0;
      return F(lean * v + Math.cos(a) * width * pleat, v * shoulder,
        Math.sin(a) * width * .69 * pleat + knee);
    }, fine ? 20 : 12, fine ? 8 : 4, outward);
    lump(builder, F, [lean, shoulder - h * .018, 0], [h * .135, h * .055, h * .083], seed, 8, 4);
    lump(builder, F, [lean, shoulder + h * .045, 0], [h * .035, h * .054, h * .036], seed, 6, 3);
    // Jaw, cheek and forehead are one surface, avoiding a separate ball face.
    const headY = shoulder + h * .13;
    builder.surface((u, v) => {
      const a = u * Math.PI * 2, p = v * Math.PI;
      const jaw = .78 + .22 * Math.sin(p / 2);
      const turn = .14 * Math.sin(seed);
      const xx = Math.cos(a) * Math.sin(p) * h * .063 * jaw;
      const zz = Math.sin(a) * Math.sin(p) * h * .061;
      return F(lean + xx * Math.cos(turn) + zz * Math.sin(turn),
        headY - Math.cos(p) * h * .088, zz * Math.cos(turn) - xx * Math.sin(turn));
    }, fine ? 10 : 8, fine ? 7 : 4, q => q.map((v, i) => v - F(lean, headY, 0)[i]));
    lump(builder, F, [lean, headY + h * .025, -h * .025], [h * .068, h * .075, h * .052], seed, 8, 4);
    if (fine) {
      lump(builder, F, [lean, headY - h * .004, h * .06], [h * .013, h * .023, h * .018], seed, 6, 3);
      for (const side of [-1, 1]) lump(builder, F,
        [lean + side * h * .026, headY + h * .017, h * .052], [h * .022, h * .008, h * .01], seed, 6, 3);
    }
    // A separate mantle crosses the torso and gathers at the opposite hip.
    builder.surface((u, v) => {
      const a = -.12 * Math.PI + u * 1.24 * Math.PI;
      const r = h * (.139 + .035 * v + .012 * Math.sin(a * 7 + v * 3));
      return F(lean + Math.cos(a) * r, shoulder - h * (.03 + v * (.2 + .1 * u)),
        Math.sin(a) * r * .72 + h * .012);
    }, fine ? 16 : 10, 3, outward);
    for (const side of [-1, 1]) {
      const raised = pose === 'support' || (pose === 'raised' && side < 0);
      const start = [lean + side * h * .12, shoulder - h * .025, 0];
      const elbow = [lean + side * h * (raised ? .21 : .16), shoulder + h * (raised ? .1 : -.15), h * .05];
      const hand = [lean + side * h * (raised ? .18 : .075),
        pose === 'support' ? h * 1.035 : shoulder + h * (raised ? .29 : -.2), h * (raised ? .035 : .14)];
      const centre = t => start.map((v, i) => (1 - t) ** 2 * v + 2 * t * (1 - t) * elbow[i] + t * t * hand[i]);
      builder.surface((u, v) => {
        const c = centre(v), a = u * Math.PI * 2, r = h * (.055 - .028 * v);
        const tangent = centre(Math.min(1, v + .01)).map((x, i) => x - centre(Math.max(0, v - .01))[i]);
        const length = Math.hypot(tangent[0], tangent[1]) || 1;
        return F(c[0] - Math.cos(a) * r * tangent[1] / length,
          c[1] + Math.cos(a) * r * tangent[0] / length, c[2] + Math.sin(a) * r);
      }, fine ? 8 : 6, 4, p => {
        let nearest, distance = Infinity;
        for (let i = 0; i <= 12; i++) {
          const c = F(...centre(i / 12));
          const d = p.reduce((sum, v, j) => sum + (v - c[j]) ** 2, 0);
          if (d < distance) { distance = d; nearest = c; }
        }
        return p.map((v, i) => v - nearest[i]);
      });
      lump(builder, F, hand, [h * .03, h * .043, h * .027], seed + side, 6, 3);
      lump(builder, F, [side * h * .06, h * .018, h * (seated ? .15 : .075)],
        [h * .031, h * .023, h * .065], seed, 6, 3);
    }
    if (wings) for (const side of [-1, 1]) {
      const wing = frameAt(F(side * h * .09, shoulder - h * .04, -h * .09),
        axis(side * .45, .89, -.1), axis(.89, -side * .45, 0), axis(0, 0, 1));
      lump(builder, wing, [0, h * .22, -h * .025], [h * .087, h * .27, h * .035], seed, 8, 5);
      for (let i = 0; i < 4; i++) lump(builder, wing,
        [(i - 1.5) * h * .032, h * (.25 + .025 * i), 0],
        [h * .02, h * (.19 - .018 * i), h * .017], i, 6, 3);
    }
  });
  if (halo) builder.painted(1, () => {
    const c = F(lean, shoulder + h * .13, -h * .075);
    builder.slab(circle(0, 0, h * .105, 20), [circle(0, 0, h * .085, 20)],
      c, axis(1, 0, 0), axis(0, 1, 0), axis(0, 0, 1), .02);
  });
}
// The interior faces have different, relatively spare programs. The dense
// Last Judgment archivolts belong outside the west front, not in the nave.
// Native Columbia photos: passages-16 (north), passages-19 (south), and
// Nave-West-End-V2 panorama face 2 (west); see reference-study.json.
export function buildPortalFurnishings(b, portals = PORTALS) {
  portalDoors(b, portals);
  portalSculpture(b, portals);
}

function portalFrame({ O, U, W }) {
  const at = (a, y, w) => [O[0] + U[0] * a + W[0] * w, y, O[1] + U[1] * a + W[1] * w];
  const right = [U[0], 0, U[1]], up = [0, 1, 0], front = [-W[0], 0, -W[1]];
  return {
    at, right, up, front, kind: O[1] < 0 ? 'west' : O[0] < 0 ? 'south' : 'north',
    upright: (a, y, w) => frameAt(at(a, y, w), up, right, front),
    box(builder, a0, y0, w0, a1, y1, w1) {
      const p = at(a0, y0, w0), q = at(a1, y1, w1);
      builder.box(Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.min(p[2], q[2]), Math.max(p[0], q[0]), Math.max(p[1], q[1]), Math.max(p[2], q[2]));
    }
  };
}

// Low-relief figures are rounded at their silhouette; their backs sit in
// the wall. At this height the robe, head and raised wings carry the form.
function portalRelief(builder, F, h, seed, wings = false) {
  builder.painted(4, () => {
    const origin = F(0, 0, 0);
    builder.surface((u, v) => {
      const t = u * Math.PI * 2, r = h * (.17 - .045 * Math.sin(v * Math.PI));
      const fold = 1 + .06 * Math.sin(t * 6 + seed) * (1 - v * .6);
      return F(Math.cos(t) * r * fold, h * (.04 + .73 * v), Math.sin(t) * r * .55 * fold);
    }, 12, 5, p => [p[0] - origin[0], 0, p[2] - origin[2]]);
    lump(builder, F, [0, h * .78, 0], [h * .15, h * .075, h * .09], seed, 8, 4);
    lump(builder, F, [0, h * .91, 0], [h * .07, h * .09, h * .07], seed + 1, 8, 5);
    for (const side of [-1, 1]) {
      lump(builder, F, [side * h * .12, h * .62, h * .065], [h * .045, h * .17, h * .045], seed + side, 6, 4);
      if (wings) {
        const foot = F(side * h * .12, h * .71, -h * .04);
        const o = F(0, 0, 0), dir = p => p.map((v, i) => v - o[i]);
        const wing = frameAt(foot, dir(F(side * .43, .9, 0)), dir(F(.9, -side * .43, 0)), dir(F(0, 0, 1)));
        lump(builder, wing, [0, h * .2, 0], [h * .11, h * .29, h * .035], seed + 2 + side, 8, 4);
      }
    }
  });
}

function portalSculpture(b, portals) {
  const inner = -NAVE.outerWall / 2, g = b.gilt;
  for (const portal of portals) {
    const F = portalFrame(portal), { kind, upright, box } = F;
    if (kind === 'west') continue;
    if (kind === 'south') {
      // Three angels in the blind trefoils above the double doors, and a
      // small upright figure above the point of the gable. No gilding.
      for (const [i, a] of [-1.3, 0, 1.3].entries()) {
        const y = a === 0 ? 7.0 : 6.1, h = a === 0 ? 1.45 : 1.35;
        portalRelief(g, upright(a, y, inner - .14), h, 10 + i, true);
        g.painted(4, () => box(g, a - .2, y - .12, inner - .3, a + .2, y, inner + .02));
      }
      portalRelief(g, upright(0, 10.6, inner - .12), 1.25, 17);
      continue;
    }
    // The north wall carries a timber crucifix with a restrained gilt
    // glory, between two tall blind tracery panels and above the spider
    // window. Mary and John stand on small brackets beside that window.
    for (const side of [-1, 1]) {
      portalRelief(g, upright(side * 3.05, 8.05, inner - .12), 1.6, 20 + side);
      g.painted(4, () => {
        box(g, side * 3.05 - .27, 7.93, inner - .36, side * 3.05 + .27, 8.05, inner + .04);
        const p = F.at(side * 3.05, 0, inner - .12);
        g.lathe([[.08, 7.52], [.25, 7.92]], p[0], p[2], 6);
      });
    }
    box(b.oakPanels, -.13, 10.4, inner - .2, .13, 16.7, inner -.07);
    box(b.oakPanels, -1.8, 14.75, inner - .2, 1.8, 15.03, inner -.07);
    // Rays are confined to the small nimbus behind the cross intersection.
    g.painted(1, () => {
      const centre = F.at(0, 14.82, inner - .04);
      for (let k = 0; k < 20; k++) {
        const a = k / 20 * Math.PI * 2, r = k % 2 ? 1.12 : 1.35;
        const radial = (d, t = a) => [Math.cos(t) * d, Math.sin(t) * d];
        g.slab([radial(.48, a - .04), radial(r), radial(.48, a + .04)], [], centre, F.right, F.up, F.front, .025);
      }
    });
    // Body and outstretched arms, with the loincloth as the broadest mass.
    // Unlike the robed portal saints this must read as a crucifix in silhouette.
    const C = upright(0, 11.5, inner - .31);
    g.painted(4, () => {
      lump(g, C, [0, 2.63, .04], [.22, .51, .12], 30, 10, 6);
      lump(g, C, [-.07, 3.23, .06], [.13, .17, .12], 31, 8, 5);
      lump(g, C, [0, 2.01, .04], [.28, .25, .15], 32, 10, 5);
      for (const side of [-1, 1]) {
        lump(g, C, [side * .10, 1.12, .04], [.09, .75, .085], 33 + side, 8, 5);
        const A = frameAt(C(side * .29, 2.95, 0), [F.right[0] * side * .97, .24, F.right[2] * side * .97], [F.right[0] * -.24, side * .97, F.right[2] * -.24], F.front);
        lump(g, A, [0, .53, .02], [.07, .63, .075], 35 + side, 8, 5);
      }
    });
  }
}

// Plain close-jointed timber on the inside. Paris's exterior scrollwork
// and lion masks do not belong on these doors. Full backing closes every
// joint; only a central seam and small dark hinges interrupt the boards.
function portalDoors(b, portals) {
  const { half, lintel, depth, trumeau } = PORTAL, plane = -NAVE.outerWall / 2 + depth;
  for (const portal of portals) {
    const F = portalFrame(portal), { box, kind } = F;
    const middle = kind === 'south' ? trumeau - .015 : 0;
    for (const side of [-1, 1]) {
      const lo = side < 0 ? -half : middle, hi = side < 0 ? -middle : half;
      // Overlap the backing at the centre and behind the stone jambs.
      box(b.oakPanels, lo - .025, 0, plane + .025, hi + .025, lintel + .025, plane + .10);
      box(b.oakPanels, lo, 0, plane - .045, hi, lintel, plane + .025);
      for (const a of [lo + .065, hi - .065]) box(b.oakPanels, a - .035, .08, plane - .075, a + .035, lintel - .06, plane - .044);
      for (const y of [.14, lintel - .15]) box(b.oakPanels, lo + .03, y - .035, plane - .075, hi - .03, y + .035, plane - .044);
      const hinge = side * (half - .035);
      for (const y of [1.15, 3.0, 4.85]) box(b.iron, hinge - .03, y - .10, plane - .09, hinge + .03, y + .10, plane - .075);
    }
  }
}

// The two standing altar saints turn towards the cloud group. Their
// scale and raised southern hand follow the native choir panorama.
function altarFigure(builder, side, floor, z) {
  const forward = [-side * .22, 0, -.975];
  const F = frameAt([side * 3.25, floor + 1.85, z], [0, 1, 0],
    [-forward[2], 0, forward[0]], forward);
  carvedFigure(builder, F, 2.04, 15 + side,
    { halo: false, paint: 4, pose: side < 0 ? 'raised' : null });
}

// The high altar and the Gloire at the entrance to the apse.
function sanctuary(b, candles) {
  const zA = derived.choirEnd - 1.4, zG = derived.choirEnd - .2;
  for (let k = 0; k < 3; k++) b.gilt.painted(11, () => b.gilt.box(-6.4 + k * .15, k * .18, 34.7 + k * .35, 6.4 - k * .15, (k + 1) * .18, derived.choirEnd + 1.2));
  const floor = .54;
  sanctuaryForecourt(b, floor, zA, candles);
  // Continuous marble plinths and backing join the clouds to the altar.
  for (const side of [-1,1]) {
    b.gilt.painted(11,()=>b.gilt.box(side*2.4-1.35,floor,zG-.25,side*2.4+1.35,floor+.45,zG+.75));
    b.gilt.box(side*2.4-1.3,floor+.45,zG-.22,side*2.4+1.3,floor+1.75,zG+.65);
    b.gilt.box(side*2.4-1.4,floor+1.75,zG-.36,side*2.4+1.4,floor+1.86,zG+.75);
  }
  b.gilt.box(-1.25,floor+.25,zG+.08,1.25,floor+2.3,zG+.66);
  // The altar: a marble tomb, gilt mounts, a gradine with the candlesticks,
  // the tabernacle in the middle.
  b.gilt.painted(10, () => b.gilt.box(-1.7, floor, zA - .55, 1.7, floor + 1.0, zA + .5));
  b.gilt.box(-1.8, floor + 1.0, zA - .62, 1.8, floor + 1.08, zA + .55);
  b.gilt.painted(1, () => {
    for (const y of [floor + .1, floor + .9]) b.gilt.box(-1.7, y, zA - .59, 1.7, y + .06, zA - .55);
    for (const x of [-1.55, 1.55]) b.gilt.box(x - .035, floor + .1, zA - .59, x + .035, floor + .96, zA - .55);
    b.gilt.box(-1.86, floor + 1.08, zA + .1, 1.86, floor + 1.3, zA + .5);
    b.gilt.box(-.38, floor + 1.3, zA + .05, .38, floor + 2.05, zA + .5);
    b.gilt.lathe([[.4, floor + 2.05], [.3, floor + 2.25], [.12, floor + 2.4], [0, floor + 2.5]], 0, zA + .27, 12);
  });
  for (const x of [-1.76, -1.23, -.72, .72, 1.23, 1.76]) candlestick(b, x, floor + 1.3, zA + .3, 1.4, candles, 1.52);
  // Andrew Tallon's choir panorama, face 1. The dove is below the
  // middle of the Gloire, framed by a pale recess and a suspended crown.
  const eye = floor + 4.22, centre = zG - .61;
  b.gilt.painted(1, () => {
    // Bundles of flat, overlapping rays broaden into three sprays at the top.
    const rays = 104;
    for (let k = 0; k < rays; k++) {
      // Closer spacing at the crown, broader shafts at the flanks.
      const phase = k * Math.PI * 2 / rays;
      const t = phase + .45 * Math.cos(phase), c = Math.cos(t), sn = Math.sin(t);
      const length = .89 + .11 * ((k * 7 % 5) / 4);
      const height = sn > 0 ? 4.93 + 1.05 * Math.exp(-11 * c * c) : 2.45;
      const dx = c * 3.52 * (1 - .32 * Math.max(sn, 0)) * length, dy = sn * height * length;
      const span = Math.hypot(dx, dy);
      const half = (.118 - .07 * Math.max(0, sn)) * (.83 + .31 * (k % 3) / 2);
      const nx = -dy * half / span, ny = dx * half / span;
      const sx = dx / span, sy = dy / span;
      const strip = [[sx + nx * .35, sy + ny * .35], [dx + nx, dy + ny],
        [dx - nx, dy - ny], [sx - nx * .35, sy - ny * .35]];
      b.gilt.slab(strip, [], [0, eye, zG + .204 + .036 * (k % 5)], [1, 0, 0], [0, 1, 0], [0, 0, -1], .03);
    }
    b.gilt.painted(4, () => {
      // A continuous backing spans the spaces between the outer curls.
      b.gilt.surface((u, v) => {
        const angle = 2 * Math.PI * u;
        const width = (2.53 - 1.74 * v + .36 * Math.sin(v * Math.PI)) * (1 - v ** 24);
        return [Math.cos(angle) * width, floor + 1.72 + v * 6.17, zG + .09 + .37 * (1 - v ** 24) * Math.sin(angle)];
      }, 16, 6, p => [p[0] * .1, 0, p[2] - zG - .09]);
      const puff = (x, y, r, seed) => {
        const depth = zG - .15 - .09 * Math.sin(seed * 1.42);
        blob(b.gilt, [x, y, depth], [r * 1.08, r * .89, r * .6], seed, 10, 6);
        for (const side of [-1, 1]) {
          const phase = seed * 2.1 + side * 1.25;
          blob(b.gilt, [x + r * .63 * Math.cos(phase), y + r * .44 * Math.sin(phase), depth - r * .38],
            [r * .59, r * .49, r * .40], seed + side, 8, 4);
        }
      };
      const widths = [2.55, 1.98, 1.68, 1.61, 1.42, 1.22, .97, .52];
      for (const [row, width] of widths.entries()) {
        const y = floor + 1.99 + row * .81;
        for (const side of [-1, 1]) puff(side * width, y + side * .12, .59 + .07 * Math.sin(row * 2.1), row * 3 + side);
        if (row < 2 || row > 4) puff(row % 2 ? -.24 : .23, y + .17, .64, row + 30);
        if (row < 2) for (const side of [-1, 1]) puff(side * 1.19, y - .05, .62, row + 45 + side);
      }
      blob(b.gilt, [0, eye + .15, centre + .25], [.92, 1.17, .16], 41, 12, 7);
      for (let k = 0; k < 14; k++) {
        const t = k * Math.PI / 7;
        blob(b.gilt, [Math.cos(t) * .91, eye + .12 + Math.sin(t) * 1.17, centre + .23],
          [.31, .25 + .06 * Math.cos(k * 2.2), .24], 90 + k, 8, 5);
      }
    });
    const dove = [[-.25, .02], [-.15, .08], [-.06, .06], [0, .12], [.06, .06],
      [.15, .08], [.25, .02], [.05, -.01], [.08, -.1], [-.08, -.1], [-.05, -.01]];
    b.gilt.painted(10, () => b.gilt.slab(dove, [], [0, eye, centre + .053], [1, 0, 0], [0, 1, 0], [0, 0, -1], .036));
    b.gilt.lathe([[0, eye + .4], [.115, eye + .4], [.16, eye + .47], [.12, eye + .58], [.032, eye + .66],
      [.014, eye + 1.97], [.61, eye + 2.01], [.75, eye + 2.1], [.63, eye + 2.2], [0, eye + 2.2]], 0, centre - .26, 18);
    for (let i = 0; i < 12; i++) {
      const t = i * Math.PI / 6;
      blob(b.gilt, [.69 * Math.cos(t), eye + 2.12, centre - .26 + .69 * Math.sin(t)], [.18, .12, .16], i, 6, 4);
    }
    // Pendants on the small hanging crown.
    for (let k = 0; k < 8; k++) {
      const a = Math.PI * k / 4;
      b.gilt.lathe([[0, eye + .3], [.02, eye + .325], [.009, eye + .4]],
        .10 * Math.cos(a), centre - .26 + .10 * Math.sin(a), 5);
    }
    // Cherubs: a head between two small wings, here and there in the clouds.
    b.gilt.painted(4, () => {
      for (let i = 0; i < 8; i++) {
        const t = Math.PI * (.09 + i / 4), wreath = 1.08 + .14 * Math.sin(i * 3.1);
        const hx = Math.cos(t) * wreath, hy = eye + .28 + Math.sin(t) * wreath * 1.47, hz = centre;
        blob(b.gilt, [hx, hy, hz], [.13, .15, .13], 50 + i, 8, 6);
        for (const s of [-1, 1]) lump(b.gilt, frameAt([hx + s * .12, hy - .02, hz + .05], [s * .55, .83, 0], [.83, -s * .55, 0], [0, 0, -1]), [0, .1, 0], [.07, .16, .03], 60 + i * 2 + s, 8, 5);
      }
    });
  });
  for (const s of [-1, 1]) {
    const fwd = [-s * .5, 0, -.85].map(v => v / Math.hypot(.5, .85));
    carvedFigure(b.gilt, frameAt([s * 2.5, floor + 2.0, zG - .7], [0, 1, 0], [-fwd[2], 0, fwd[0]], fwd), 1.7, 9 + s, { seated: true, halo: false, paint: 4, wings: true });
    altarFigure(b.gilt, s, floor, zG - .005);
    sanctuaryLamp(b, s * 4.15, floor + 4.25, zA - .5);
  }
}

// The modern altar stands forward of the historic altar, on the same
// raised sanctuary. Its linen ends hang below the pale tabletop.
function sanctuaryForecourt(b, floor, zA, candles) {
  const z = zA - 4.5, top = floor + 1.05;
  // Columbia's Choir panorama, face 1. Pale inlays with dark lobed
  // borders break up the red marble around the celebration altar.
  const inlay = (paint, outline, holes = []) => b.gilt.painted(paint, () => {
    b.gilt.polygon(outline, holes, [0, floor + .004, z], [1, 0, 0], [0, 0, 1], [0, 1, 0]);
  });
  const lobes = r => Array.from({ length: 96 }, (_, i) => {
    const a = i * Math.PI / 48, d = r * (1 - .18 * Math.abs(Math.sin(4 * a)));
    return [Math.cos(a) * d, Math.sin(a) * d * .77];
  });
  inlay(4, lobes(2.56));
  inlay(10, lobes(2.76), [lobes(2.56)]);
  inlay(4, circle(0, 0, 3.02, 96).map(([x, y]) => [x, y * .77]), [lobes(2.76)]);
  for (const side of [-1, 1]) {
    const cx = side * 4.34;
    inlay(4, circle(cx, 0, 1.24, 56), [circle(cx, 0, .83, 48)]);
    inlay(10, circle(cx, 0, .83, 48), [circle(cx, 0, .75, 48)]);
    candlestick(b, side * 1.98, floor, z, 1.12, candles, .16);
    // Gold mounts on the marble plinth behind the altar.
    for (let i = 0; i < 3; i++) {
      const centre = side * (1.6 + i * .8);
      const garland = Array.from({ length: 13 }, (_, k) =>
        [centre + (k - 6) * .068, floor + 1.75 - .23 * Math.sin(k * Math.PI / 12), derived.choirEnd - .446]);
      planarLine(b.metal, garland, .042);
    }
  }
  // The dark lectern on the south side, with a raked reading surface.
  const xBook = -3.62;
  b.iron.lathe([[.32, floor], [.32, floor + .045], [.05, floor + .12], [.028, top + .24]], xBook, z, 10);
  const rest = [[-.26, -.12], [.26, .09], [.26, .13], [-.26, -.08]];
  b.oakPanels.slab(rest, [], [xBook, top + .22, z], [0, 0, 1], [0, 1, 0], [1, 0, 0], .68);
  b.gilt.painted(10,()=>b.gilt.box(-1.45,floor,z-.55,1.45,top-.06,z+.55));
  b.gilt.painted(4,()=>{
    b.gilt.box(-1.65,top-.06,z-.72,1.65,top,z+.72);
    for(const side of [-1,1]) b.gilt.surface((u,v)=>[side*(1.65+.025*Math.sin(u*Math.PI*10)*v),top-v*.78,z-.72+u*1.44],16,3,()=>[side,0,0]);
    b.gilt.surface((u,v)=>[-1.65+u*3.3,top-v*.2,z-.72-.025*Math.sin(u*Math.PI*18)*v],24,2,()=>[0,0,-1]);
  });
  // North-side throne and its hanging canopy. Dark curtains, gilt valance
  // and a timber-backed seat keep the canopy physically supported.
  const x=5.15, cz=zA-1.6, roof=floor+5.2;
  b.gilt.painted(11,()=>b.gilt.box(x-1.0,floor,cz-.85,x+1.0,floor+.22,cz+.85));
  b.oakPanels.box(x-.58,floor+.22,cz-.4,x+.58,floor+.78,cz+.55);
  b.oakPanels.box(x-.62,floor+.75,cz+.45,x+.62,floor+2.35,cz+.58);
  b.gilt.painted(5,()=>{
    b.gilt.box(x-.5,floor+.77,cz-.38,x+.5,floor+.85,cz+.43);
    b.gilt.box(x-.48,floor+.88,cz+.4,x+.48,floor+2.2,cz+.44);
    b.gilt.surface((u,v)=>[x-1+2*u,floor+.22+v*4.98,cz+.68+.07*Math.sin(u*Math.PI*16)],24,5,()=>[0,0,-1]);
    for(const side of [-1,1]) b.gilt.surface((u,v)=>[x+side*(.94-.28*Math.sin(v*Math.PI/2))+.05*Math.sin(u*Math.PI*10),floor+.3+v*4.9,cz-.45+u*1.14],12,5,()=>[-side,0,0]);
  });
  for(const side of [-1,1]) b.oak.box(x+side*.95-.04,floor+.22,cz+.6,x+side*.95+.04,roof,cz+.68);
  b.oakPanels.box(x-1.08,roof,cz-.66,x+1.08,roof+.24,cz+.85);
  b.gilt.painted(1,()=>{
    for(const y of [roof,roof+.22]) b.gilt.box(x-1.1,y,cz-.7,x+1.1,y+.055,cz+.85);
    for(let k=0;k<5;k++) {
      const cx=x+(k-2)*.42;
      planarLine(b.gilt,Array.from({length:9},(_,i)=>{const t=i/8*Math.PI;return [cx-Math.cos(t)*.2,roof-Math.sin(t)*.26,cz-.71];}),.025);
      b.gilt.lathe([[0,roof-.43],[.035,roof-.35],[.02,roof-.26]],cx,cz-.71,6);
    }
    for(const side of [-1,1]) b.gilt.box(x+side*.58-.025,floor+.85,cz-.37,x+side*.58+.025,floor+1.25,cz+.45);
  });
}

// Two brass hanging sanctuary lamps: bowl, crown and three chains.
function sanctuaryLamp(b, x, y, z) {
  b.metal.lathe([[0,y-.45],[.11,y-.31],[.28,y-.17],[.34,y+.08],[.3,y+.16],[.4,y+.2],[.26,y+.25]],x,z,12);
  b.metal.lathe([[.05,y+3.3],[.2,y+3.4],[.22,y+3.48],[0,y+3.57]],x,z,10);
  for (let k=0;k<3;k++) {
    const a=k/3*Math.PI*2,dx=Math.cos(a),dz=Math.sin(a);
    b.metal.sweep(linePath([x+dx*.3,y+.22,z+dz*.3],[x+dx*.13,y+3.4,z+dz*.13],[dx,0,dz],[-dz,0,dx]),profile([[-.012,-.012],[.012,-.012],[.012,.012],[-.012,.012],[-.012,-.012]]));
    for(let j=1;j<7;j++) blob(b.metal,[x+dx*(.3-j*.025),y+.22+j*.45,z+dz*(.3-j*.025)],[.027,.055,.027],j,6,4);
  }
  b.iron.lathe([[.013,y+3.5],[.013,derived.crown-1.2]],x,z,4);
  b.metal.lathe([[.012,y+2.22],[.012,y+3.4]],x,z,4);
  b.metal.lathe([[.09,y+1.98],[.09,y+2.02]],x,z,8);
  b.gilt.painted(5,()=>b.gilt.lathe([[.07,y+2],[.09,y+2.24],[.07,y+2.3]],x,z,8));
}

// A brass candlestick `h` tall at (x, y, z) with its candle.
function candlestick(b, x, y, z, h, candles, waxHeight = .3) {
  b.metal.lathe([[.08, y], [.08, y + .03], [.035, y + .08], [.02, y + h * .45], [.04, y + h * .5], [.018, y + h * .9], [.045, y + h * .95], [.03, y + h]], x, z, 10);
  candles.push([x, y + h, z, waxHeight, .022]);
}

// A candle of wax with its flame.
function candle(b, x, y, z, height, radius) {
  b.wax.lathe([[radius, y], [radius, y + height], [radius * .6, y + height + .005], [0, y + height + .008]], x, z, 8);
  const f = y + height + .012;
  b.flame.lathe([[0, f], [.006, f + .006], [.009, f + .016], [.007, f + .028], [0, f + .042]], x, z, 6);
}

// The great organ on its gallery across the west end of the nave.
function organ(b) {
  const wall = derived.z0 + NAVE.outerWall / 2, front = wall + 3.2, half = M - .75, floor = 11.2;
  // The dark timber gallery has gilt edging, not a pale stone balustrade.
  b.oak.box(-half, floor - .6, wall, half, floor, front);
  const rail = [[-half, 0], [half, 0], [half, 1.05], [-half, 1.05]], holes = [];
  for (let k = 0; k < 18; k++) { const cx = -half + .5 + k * (2 * half - 1) / 17; holes.push(lancet(cx, .18, .15, .65, .2, 6)); }
  b.oakPanels.slab(rail, holes, [0, floor, front - .1], [1, 0, 0], [0, 1, 0], [0, 0, 1], .2);
  b.gilt.painted(1, () => {
    for (const y of [floor + .05, floor + 1.0]) b.gilt.box(-half, y, front, half, y + .045, front + .055);
    // Crossed fillets over the pierced gallery rail.
    for (const s of [-1, 1]) for (let k = 0; k < 29; k++) {
      const x = s * (1.7 + k * .16);
      for (const d of [-1, 1]) planarLine(b.gilt, [[x, floor + .08, front + .012],
        [x + d * .3, floor + 1, front + .012]], .012);
    }
  });
  // Four pointed hanging corbels distinguish the medieval gallery from
  // a flat shelf (David Iliff, native west-nave photograph).
  for (let k = 0; k < 4; k++) {
    const pitch = half / 2, cx = -half + (k + .5) * pitch, spring = floor - 2.8;
    const curve = arch(pitch / 2 - .04, 2.35).points(12).filter((_, i) => i !== 12);
    const outline = [...curve.map(q => [cx + q.x, spring + q.y]), [cx + pitch / 2, floor], [cx - pitch / 2, floor]];
    b.oakPanels.slab(outline, [], [0, 0, front - .18], [1, 0, 0], [0, 1, 0], [0, 0, 1], .32);
    b.gilt.painted(1, () => {
      const path = curve.map(q => ({p: [cx + q.x, spring + q.y, front - .03], N: [q.nx, q.ny, 0], B: [0, 0, 1]}));
      b.gilt.sweep(path, profile([[-.045, 0], [-.035, .045], [.035, .045], [.045, 0]]));
      const gable = [[cx - pitch / 2, floor + .02], [cx, floor + 1.1], [cx + pitch / 2, floor + .02]];
      b.gilt.sweep(gable.map(([x,y]) => ({p:[x,y,front+.01],N:[0,1,0],B:[0,0,1]})), profile([[-.03,0],[-.03,.03],[.03,.03],[.03,0]]));
    });
  }
  // The small positif projects from the gallery, below the large case.
  const pf = front + .43, base = floor + .1;
  b.oakPanels.box(-1.7, base, front - .28, 1.7, base + .55, pf);
  for (let k = 0; k < 5; k++) {
    const cx = (k - 2) * .65, width = .6, height = k % 2 ? 1.85 : k === 2 ? 2.75 : 3.3;
    b.oak.box(cx - width / 2, base + .55, front - .2, cx + width / 2, base + height, pf - .15);
    for (let j = 0; j < 5; j++) {
      const px = cx + (j - 2) * .105, py = base + .7, top = base + height - .2 - Math.abs(j - 2) * .14;
      b.tin.lathe([[.04, py], [.014, py + .25], [.044, py + .4], [.044, top], [.036, top]], px, pf + .05 + (k % 2 ? 0 : .1 * (1 - Math.abs(j - 2) / 3)), 8);
    }
    b.gilt.painted(1, () => {
      for (const y of [base + .53, base + height]) b.gilt.box(cx - .34, y, pf - .06, cx + .34, y + .08, pf + .16);
      for (const side of [-1,1]) b.gilt.box(cx + side * .31 - .025, base + .55, pf + .08, cx + side * .31 + .025, base + height, pf + .13);
      b.gilt.lathe([[.15, base + height + .08], [.2, base + height + .18], [.05, base + height + .36], [0, base + height + .52]], cx, pf, 8);
    });
  }
  // The case, Flamboyant Gothic like the one of 1429: a dark oak buffet,
  // its face in panels under a blind arcade, gilt; on it three towers
  // bowing forward on corbels and two flats between, of tin pipes, each with
  // its mouth under a gilt lip (as in French cases) and open at the top;
  // gilt tracery under the cornices, a cresting of fleurons, crocketed
  // pinnacles, and three narrow open pavilions above the pipe case. The
  // main case stops below the gallery glazing; only the light pavilions
  // overlap it (David Iliff's native west-nave photograph).
  const back = wall + .3, face = wall + 2.3, w = 4.8, buffet = floor + 3.4;
  b.oak.box(-w, floor, back, w, buffet, face);
  b.gilt.painted(1, () => {
    b.gilt.box(-w - .1, buffet, back, w + .1, buffet + .25, face + .12);
    b.gilt.box(-w, floor + .22, face, w, floor + .3, face + .03);
    b.gilt.box(-w, buffet - .3, face, w, buffet - .22, face + .03);
    const panels = 12, pw = 2 * w / panels, bar = profile([[-.02, 0], [-.02, .03], [.02, .03], [.02, 0]]);
    for (let k = 0; k <= panels; k++) b.gilt.box(-w + k * pw - .03, floor + .22, face, -w + k * pw + .03, buffet - .22, face + .04);
    for (let k = 0; k < panels; k++) {
      const path = archPath(arch(pw / 2 - .08, .4), [-w + (k + .5) * pw, buffet - .85, face + .01], [1, 0, 0], 10);
      for (const f of path) f.B = [0, 0, 1];
      b.gilt.sweep(path, bar);
    }
  });
  const pinnacle = (x, z, y, h) => {
    const crockets = [];
    for (let i = 0; i <= 6; i++) { const v = i / 6, r = .11 * (1 - v * .85); crockets.push([r, y + .3 * h + v * .6 * h], [r * (i % 2 ? 1.45 : 1), y + .3 * h + (v + .06) * .6 * h]); }
    b.gilt.lathe([[.13, y], [.13, y + .3 * h], ...crockets.slice(0, -1), [0, y + .92 * h]], x, z, 6);
    blob(b.gilt, [x, y + .96 * h, z], [.07, .08, .07], x * 3 + z, 6, 4);
  };
  const fields = [[-w, -3.25, 5.15, 3], [-3.25, -.69, 3.76, 2], [-.69, .69, 6.12, 3], [.69, 3.25, 3.76, 2], [3.25, w, 5.15, 3]];
  for (const [fi, [x0, x1, height, kind]] of fields.entries()) {
    const y0 = buffet + .25, y1 = y0 + height, tower = kind === 3, bulge = tower ? .5 : 0;
    // Plan of the field's front: straight for a flat, bowed for a tower.
    const frontAt = t => face - .2 + bulge * Math.sin(Math.PI * t);
    const plan = (out, n = 12) => [[x0 - out, back], [x1 + out, back], ...Array.from({ length: n + 1 }, (_, i) => { const t = 1 - i / n; return [x0 + (x1 - x0) * t + (t - .5) * 2 * out, frontAt(t) + .2 + out]; })];
    b.oak.box(x0, y0, back, x1, y1, face - .35);
    b.oak.box(x0 - .06, y0, face - .4, x0 + .06, y1, frontAt(0) + .25);
    b.oak.box(x1 - .06, y0, face - .4, x1 + .06, y1, frontAt(1) + .25);
    // The pipes: wider the longer they are.
    const n = Math.round((x1 - x0) / .21);
    for (let k = 0; k < n; k++) {
      const t = (k + .5) / n, px = x0 + (x1 - x0) * t, pz = frontAt(t), curve = 1 - Math.abs(t - .5) * (tower ? .6 : 1.28);
      const top = y0 + .7 + (height - 1.56) * curve, r = Math.min(.095, .05 + .006 * (top - y0)), mouth = y0 + .68;
      b.tin.lathe([[r * 1.15, y0 + .05], [r * .3, y0 + .5], [r, y0 + .65], [r, top], [r * .85, top], [r * .85, top - .1]], px, pz, 8);
      b.iron.box(px - r * .55, mouth, pz + r * .8, px + r * .55, mouth + r * .9, pz + r + .002);
      b.gilt.painted(1, () => b.gilt.slab([[-r * .62, 0], [r * .62, 0], [0, r * 1.5]], [], [px, mouth + r * .9, pz + r + .006], [1, 0, 0], [0, 1, 0], [0, 0, 1], .006));
    }
    b.gilt.painted(1, () => {
      // Under the cornice, a band of openwork: pointed arches on a rail.
      const shade = .75, cols = Math.max(3, Math.round((x1 - x0) / .32));
      for (let k = 0; k < cols; k++) {
        const t = (k + .5) / cols, cx = x0 + (x1 - x0) * t, cz = frontAt(t) + .05, hw = (x1 - x0) / cols / 2 - .02;
        const path = archPath(arch(hw, shade * .55), [cx, y1 - shade, cz], [1, 0, 0], 8);
        for (const f of path) f.B = [0, 0, 1];
        b.gilt.sweep(path, profile([[-.025, -.02], [-.025, .02], [.025, .02], [.025, -.02]]));
        b.gilt.lathe([[.025, y1 - shade - .05], [.025, y1 - shade + .02]], cx - hw, cz, 4);
      }
      b.gilt.box(x0, y1 - shade - .08, frontAt(.5) - .05, x1, y1 - shade - .02, frontAt(.5) + .1);
      // Pierced pipe shades follow the descending ranks at the sides
      // of each flat. Keep the central pipes visible up to their tips.
      if (!tower) {
        const mid = (x0 + x1) / 2, z = face + .015;
        for (const side of [-1, 1]) {
          const edge = side < 0 ? x0 : x1;
          const low = y0 + 1.24, high = y1 - .78;
          planarLine(b.gilt, [[edge, low, z], [mid, high, z], [edge, high, z], [edge, low, z]], .033);
          for (let k = 0; k < 5; k++) {
            const r = .26 - .036 * k, x = edge - side * (r + .035), y = high - .26 - .29 * k;
            const scroll = Array.from({ length: 13 }, (_, j) => {
              const t = j / 12 * 2 * Math.PI, radius = r * (1 - j / 17);
              return [x + side * Math.cos(t) * radius, y + Math.sin(t) * radius, z];
            });
            planarLine(b.gilt, scroll, .022);
          }
        }
      }
      if (!tower) {
        const mid = (x0 + x1) / 2;
        const hood = Array.from({ length: 17 }, (_, k) => {
          const t = k / 16;
          return [x0 + (x1 - x0) * t, y1 + .33 + .6 * Math.sin(t * Math.PI) ** 2, face + .14];
        });
        planarLine(b.gilt, hood, .055);
        blob(b.gilt, [mid, y1 + .81, face + .15], [.14, .12, .065], fi, 10, 5);
      }
      // The cornice and its corbel, following the field's plan.
      b.oak.prism(plan(.06), y1, y1 + .32);
      b.gilt.prism(plan(.08), y1, y1 + .055);
      b.gilt.prism(plan(.08), y1 + .26, y1 + .32);
      if (tower) {
        b.oak.prism(plan(.04), y0 - .5, y0);
        b.gilt.prism(plan(.06), y0 - .07, y0);
      }
      // Small spaced fleurons accent the moulding. The native photograph
      // has sparse carved edging, not a uniform fence of tall gilt spikes.
      const fleurons = Math.max(3, Math.round((x1 - x0) / .34));
      for (let k = 0; k <= fleurons; k++) {
        const t = k / fleurons, fx = x0 + (x1 - x0) * t;
        b.gilt.lathe([[.035, y1 + .32], [.055, y1 + .38], [.02, y1 + .43], [0, y1 + .49]],
          fx, frontAt(t) + .28, 6);
      }
      pinnacle(x0, face - .05, y1 + .32, tower ? .8 : 1.4);
      pinnacle(x1, face - .05, y1 + .32, tower ? .8 : 1.4);
      if (!tower) pinnacle((x0 + x1) / 2, face - .05, y1 + .32, 1.4);
    });
    if (tower) {
      const cx = (x0 + x1) / 2, hw = (x1 - x0) * .26, y = y1 + .32;
      const top = y + (fi === 2 ? 2.44 : 2.12), z0 = face - .3, z1 = face + .22;
      // Four slender posts leave the glazing behind them visible.
      for (const x of [cx - hw, cx + hw]) for (const z of [z0, z1]) b.oak.box(x - .04, y, z - .04, x + .04, top, z + .04);
      for (const yy of [y + .12, top - .72, top - .12]) b.oak.box(cx - hw - .08, yy, z0 - .06, cx + hw + .08, yy + .12, z1 + .06);
      b.oakPanels.slab([[-hw - .12, 0], [0, .52], [hw + .12, 0]], [], [cx, top, z1], [1, 0, 0], [0, 1, 0], [0, 0, 1], .08);
      b.gilt.painted(1, () => {
        for (const yy of [y + .13, top - .12]) b.gilt.box(cx - hw - .08, yy, z1 + .065, cx + hw + .08, yy + .035, z1 + .09);
        for (const s of [-1, 1]) b.gilt.sweep(linePath([cx + s * (hw + .13), top, z1 + .05], [cx, top + .54, z1 + .05], [0, 0, 1], [1, 0, 0]), profile([[-.025, -.025], [.025, -.025], [.025, .025], [-.025, .025]], true));
        pinnacle(cx, z1, top + .52, .7);
      });
    }
  }
}

function createIron() {
  const material = new MeshStandardNodeMaterial({ side: DoubleSide, color: new Color().setRGB(.018, .021, .022), metalness: .7, roughness: .52 });
  material.name = 'Wrought iron';
  return material;
}

function createRush() {
  const material = new MeshStandardNodeMaterial({ roughness: .88 });
  material.name = 'Rush seats';
  const tag = attribute('tag', 'vec4'), p = positionGeometry.xz.sub(tag.xz);
  // Rush is wound in four triangular sectors towards the centre. Fade
  // the fine strands before they become smaller than a pixel.
  const winding = max(p.x.abs(), p.y.abs().mul(1.053));
  const strand = winding.mul(900), visible = smoothstep(.25, 1.0, fwidth(strand)).oneMinus();
  const weave = strand.sin().mul(.09).mul(visible).add(.92);
  material.colorNode = mix(vec3(.28,.19,.075),vec3(.48,.34,.14),p.x.add(p.y).mul(9).sin().mul(.08).add(.55)).mul(weave);
  material.roughnessNode = weave.mul(-.08).add(.96);
  return material;
}

function createTin() {
  const material = new MeshStandardNodeMaterial({ color: new Color().setRGB(.61, .63, .62), metalness: .95, roughness: .29 });
  material.name = 'Organ pipes';
  // Broad, subdued patina; no fine unfiltered stripes on the long pipes.
  const tone = positionGeometry.y.mul(.7).sin().mul(.025).add(.98);
  material.colorNode = vec3(.61,.63,.62).mul(tone);
  return material;
}

function createWax() {
  const material = new MeshStandardNodeMaterial({ color: new Color().setRGB(.78, .72, .58), roughness: .5 });
  material.name = 'Wax';
  return material;
}

// Flames and candle bulbs: a warm glow, bright enough to bloom (about
// 3,000 cd/m²).
function createFlame() {
  const material = new MeshBasicNodeMaterial();
  material.name = 'Flames';
  const warm = kelvinToLinear(1900);
  material.colorNode = vec3(warm.r, warm.g, warm.b).mul(smoothstep(-.05, .3, positionGeometry.y.fract()).mul(.4).add(.6)).mul(3000);
  return material;
}

// Black-body colour (Kang et al. 2002 fit of the Planckian locus to CIE xy),
// converted to linear sRGB and normalised to unit luminance.
export function kelvinToLinear(kelvin, target = new Color()) {
  const T = Math.max(1667, Math.min(25000, kelvin)), t = 1e3 / T, t2 = t * t, t3 = t2 * t;
  const x = T <= 4000 ? -.2661239 * t3 - .234358 * t2 + .8776956 * t + .17991 : -3.0258469 * t3 + 2.1070379 * t2 + .2226347 * t + .24039;
  const x2 = x * x, x3 = x2 * x;
  const y = T <= 2222 ? -1.1063814 * x3 - 1.3481102 * x2 + 2.18555832 * x - .20219683
    : T <= 4000 ? -.9549476 * x3 - 1.37418593 * x2 + 2.09137015 * x - .16748867
    : 3.081758 * x3 - 5.8733867 * x2 + 3.75112997 * x - .37001483;
  const X = x / y, Z = (1 - x - y) / y;
  const r = 3.2404542 * X - 1.5371385 - .4985314 * Z, g = -.969266 * X + 1.8760108 + .041556 * Z, b = .0556434 * X - .2040259 + 1.0572252 * Z;
  const luminance = .2126 * r + .7152 * g + .0722 * b;
  return target.setRGB(Math.max(0, r) / luminance, Math.max(0, g) / luminance, Math.max(0, b) / luminance);
}
