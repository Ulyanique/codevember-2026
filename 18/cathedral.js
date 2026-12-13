import { Float32BufferAttribute } from 'three/webgpu';
import { arch, lancet, circle } from './arch.js';
import { MeshBuilder, profile, archPath, linePath, circlePath } from './geometry.js';
import { arcSegments, tolerance } from './detail.js';
import { APSE_LIGHTS, CHOIR_LIGHTS, choirTracery } from './choir-tracery.js';
import { buildChoirDetails } from './choir.js';

// Notre-Dame d'Amiens (1220–1288), the largest of the French High Gothic
// cathedrals, in metres. The nave runs along z, west (−z) to east (+z), the
// floor at y = 0, the crossing's west edge at z = 0.
//
// The plan is laid out on a module of 7.3 m, the distance between pier axes
// along the building: the aisle bays are squares of one module, the main
// vessels two modules wide (14.6 m between pier axes, 12.15 m clear). As in
// the building:
//   nave        seven bays with single aisles and eleven side chapels;
//   crossing    a square of two modules under a star vault;
//   transept    arms of three bays with aisles on both sides (29.2 m wide,
//               about 62 m from end to end), a rose in each end wall;
//   choir       four bays with double aisles;
//   apse        seven sides, the ambulatory round it single, opening into
//               seven radiating chapels, the axial (Lady) chapel deeper.
// Every main vessel rises to 42.3 m under quadripartite vaults; the aisles
// and ambulatory to 19.7 m, the chapels a little lower.
// The elevation: the arcade fills the lower half, up to a frieze of carved
// foliage at the triforium sill (21 m); the triforium (blind in the nave,
// glazed in the choir and transept) has two units of three trefoiled arches
// per bay; the nave clerestory four lights in two pairs, the choir six
// in two groups of three, each under its distinct foiled tracery. The piers are piliers cantonnés: a drum
// 1.38 m across with four colonnettes of 0.47 m, the one towards the main
// vessel rising to the vault. The aisle walls have a blind trefoiled arcade
// (the dado) under their windows.
// Sources: Structurae (dimensions), the Columbia University Amiens project
// (piers, elevation), Smarthistory (frieze), Labyrinth Locator (labyrinth).
export const M = 7.3;
export const NAVE = {
  bays: 7, bay: M, pierAxis: M, choirBays: 4, armBays: 3, apseSides: 7,
  wall: 1.3, outerWall: 1.5, pier: .69, colonnette: .235,
  arcadeSpring: 14, arcadeRise: 5.4, frieze: 21,
  triforiumSill: 21.2, triforiumSpring: 23.6, triforiumRise: 1.8,
  clerestorySill: 26, clerestorySpring: 34, clerestoryRise: 5.6,
  vaultSpring: 30, vaultRise: 12.3,
  aisleSpring: 14, aisleRise: 5.7,
  chapelSpring: 14, chapelRise: 4,
  pendulumBay: 3
};

export const derived = (() => {
  const n = NAVE, length = n.bays * M;
  return {
    length, z0: -length, z1: 0,               // the nave, west wall to crossing
    choirEnd: 6 * M,                          // the apse chord
    apse: [0, 6 * M],                         // centre of the hemicycle
    naveFace: M - n.wall / 2,                 // main-vessel side of the arcade wall
    aisleFace: M + n.wall / 2,
    outerFace: 2 * M - n.outerWall / 2,       // inside of the nave aisle wall
    crown: n.vaultSpring + n.vaultRise,
    aisleCrown: n.aisleSpring + n.aisleRise,
    boundary: i => -length + i * M,
    centre: i => -length + (i + .5) * M
  };
})();

// Bounds of the building, for the sun's view and the floor.
// The portal at the foot of each end wall: a lancet opening `half` either
// side of its axis, springing at `spring` and rising `rise`; the lintel's
// underside; how far into the wall from its inner face the trumeau, lintel,
// tympanum and doors stand (their plane), and the trumeau's radius. The
// doors are in furnishings.js.
export const PORTAL = { half: 2.6, spring: 6.5, rise: 3.6, lintel: 5.6, depth: .35, trumeau: .28 };
// The end walls with portals as frames on the plan (W pointing outside):
// the west front, then the south and north transepts.
export const PORTALS = [{ O: [0, derived.z0], U: [1, 0], W: [0, -1] }, ...[-1, 1].map(s => ({ O: [s * 4 * M, M], U: [0, s], W: [s, 0] }))];

export const BOUNDS = { min: [-4 * M - 2, -1, derived.z0 - 2], max: [4 * M + 2, derived.crown + 3, derived.choirEnd + 2 * M + 14] };

// The pendulum hangs from the boss of the middle bay of the nave and swings
// along it, over the labyrinth.
export function pendulumAnchor() {
  return [0, derived.crown - .55, derived.centre(NAVE.pendulumBay)];
}
// A second hangs from the boss of the crossing's star vault, swinging at
// first along the transepts, between their portals.
export function crossingAnchor() {
  return [0, derived.crown - .55, M];
}

// The plan as cells of one module, column i (x from i·M), row j (z from
// j·M): H a main vessel, L an aisle, '.' outside. East of row 5 is the apse.
export function cell(i, j) {
  const main = i === -1 || i === 0;
  if (i < -4 || i > 3 || j < -7 || j > 5) return '.';
  if (j <= -2) return main ? 'H' : i === -2 || i === 1 ? 'L' : '.';
  if (j === -1) return main ? 'H' : 'L';
  if (j <= 1) return 'H';
  if (j === 2) return main ? 'H' : 'L';
  return main ? 'H' : i >= -3 && i <= 2 ? 'L' : '.';
}

// Durand's plan: six north nave chapels and five south; the southwest
// slot is the porch below Saint-Lambert. Their outer wall is one bay
// beyond the aisle wall (about 0.84 bay clear in the measured drawing).
export const NAVE_CHAPELS = { depth: M, north: [-7, -6, -5, -4, -3, -2], south: [-6, -5, -4, -3, -2] };
const hasNaveChapel = (sign, j) => (sign > 0 ? NAVE_CHAPELS.north : NAVE_CHAPELS.south).includes(j);

// Mouldings, as [x, y] polylines for profile(): x runs along the sweep's N
// (into the opening or away from the surface), y across.
// Three distinct sections after Durand, figures 22–24. The nave aisles
// have a broad flat soffit between two rolls. Diagonals come to a pear,
// and the transverse arches of the ambulatory are substantially wider.
function ribSection(half, flat = false) {
  const points = half.concat(half.slice(0, flat ? half.length : -1).reverse().map(([x, y]) => [x, -y]));
  return profile(points);
}
const aisleArch = ribSection([[-.09, -.165], [.16, -.165], [.205, -.13], [.239, -.166], [.273, -.124], [.25, -.075]], true);
const diagonalRib = ribSection([[-.1, -.165], [.12, -.165], [.168, -.12], [.215, -.164], [.25, -.068], [.341, 0]]);
const ambulatoryArch = ribSection([[-.1, -.29], [.16, -.29], [.218, -.237], [.287, -.29], [.35, -.236], [.373, -.116], [.47, -.107], [.54, 0]]);
const wallRib = ribSection([[-.09, -.14], [.08, -.14], [.165, -.088], [.233, -.101], [.29, 0]]);
const apseRib = ribSection([[-.1, -.13], [.047, -.13], [.096, -.075], [.15, -.09], [.193, 0]]);
const highRib = ribSection([[-.12, -.17], [.05, -.17], [.22, -.11], [.30, -.13], [.36, -.06], [.42, 0]]);
const tierceronProfile = profile([[-.08, -.1], [.1, -.1], [.2, -.07], [.26, 0], [.2, .07], [.1, .1], [-.08, .1]]);
// Arch mouldings: x runs away from the opening across the wall face, y out
// of the face towards the viewer; the stone is x > 0, y < 0. A roll is cut on
// the arris, three quarters proud; a hood (label) stands off the face.
// The roll's quarter-less circle in as many segments as its height allows.
const rolls = new Map();
const rollProfile = y => {
  const r = .1, n = arcSegments(r, Math.PI * 1.5, y, 10, 3);
  if (!rolls.has(n)) {
    const pts = []; // ends land on or within the wall; buried strips are omitted
    for (let i = 0; i <= n; i++) { const t = i / n * Math.PI * 1.5; pts.push([Math.cos(t) * r, Math.sin(t) * r]); }
    rolls.set(n, profile(pts));
  }
  return rolls.get(n);
};
const hoodProfile = profile([[.12, -.05], [.12, .03], [.09, .08], [.03, .1], [-.04, .1], [-.04, -.05]]);
// The second order deep in the arcade is visible from the opposite aisle.
// A round roll stands proud of a hollow between two narrow fillets.
// Its last bevel returns into the soffit, closing the back of the roll.
const innerOrder = profile([[.17, -.02], [.14, .075], [.10, .086], [.065, .032], [.035, .04], [0, .128], [-.07, .15], [-.12, .09], [.05, -.16]]);
const stringCourse = profile([[-.05, -.16], [.07, -.16], [.16, -.1], [.18, -.04], [.12, .02], [.12, .07], [.04, .14], [-.05, .14]]);
// The foliage frieze: a deep band, carved (the stone material reads paint 3
// as leaves), between a roll below and a cornice above.
const friezeProfile = profile([[-.05, -.42], [.08, -.42], [.14, -.36], [.12, -.3], [.24, -.26], [.3, -.14], [.3, .08], [.24, .2], [.3, .26], [.3, .32], [.18, .36], [-.05, .36]]);
// A tracery bar: its face to the room (−y: every wall's W points away from
// the room it faces) chamfered 4 cm; high bars keep a sloping face while their fine fillet
// is omitted; its sides; no back, which looks out of the building (or at the
// wall it is set against) and is never seen. It still casts its shadow.
const barProfile = (w, y) => profile(2 * tolerance(y) < Math.min(.04, w * .45)
  ? [[-w, .17], [-w, -.13], [-w * .55, -.17], [w * .55, -.17], [w, -.13], [w, .17]]
  : [[-w, .17], [-w * .55, -.17], [w * .55, -.17], [w, .17]]);

// How far an attic base stands out from its shaft: half the radius of a
// colonnette, never more than 12 cm (a pier's drum is not a colonnette
// grown large).
const baseReach = r => Math.min(r * .5, .12);
// The attic base, 32 cm high: a lower torus, a fillet, the hollow scotia,
// a fillet and a smaller upper torus, then the shaft. Each point is how far
// out it stands, in parts of the reach, and its height.
// A broad lower roll, deep scotia and the two narrow beads below
// the drum on the nave piers (Durand, plate 28).
const PIER_BASE = [[.95, 0], [1, .044], [.88, .09], [.55, .121], [.2, .13], [.18, .16],
  [.54, .187], [.4, .211], [.56, .237], [.44, .271], [.1, .292], [0, .32]];
const ATTIC = [[.9, 0], [1, .035], [.9, .09], [.68, .11], [.48, .135], [.47, .165], [.6, .19], [.6, .21], [.56, .235], [.36, .26], [.12, .28], [0, .32]];
// Profile fillets are simplified to at most 2.5 pixels of sag (8 mm at
// height). This retains the base silhouette while spending vertices on
// the much larger tracery shapes rather than subpixel concentric rings.
function simplifyProfile(points, error) {
  if (points.length < 3) return points;
  const A = points[0], B = points.at(-1), dx = B[0] - A[0], dy = B[1] - A[1];
  let distance = 0, split = 0;
  for (let i = 1; i + 1 < points.length; i++) {
    const t = Math.max(0, Math.min(1, ((points[i][0] - A[0]) * dx + (points[i][1] - A[1]) * dy) / (dx * dx + dy * dy)));
    const d = Math.hypot(points[i][0] - A[0] - t * dx, points[i][1] - A[1] - t * dy);
    if (d > distance) { distance = d; split = i; }
  }
  return distance > error
    ? [...simplifyProfile(points.slice(0, split + 1), error).slice(0, -1), ...simplifyProfile(points.slice(split), error)]
    : [A, B];
}

// High crossing capitals have two courses of projecting foliage beneath
// a stepped abacus. The plain bell closes the back against the pier core.
function crossingCapital(b, cx, cz, r, top, facing) {
  const y = top - .55, sides = 8;
  const bellRadius = h => r * (1 + .40 * Math.max(0, Math.min(1, (h - .07) / .30)));
  const ring = points => b.lathe(points, cx, cz, sides, facing - Math.PI / sides, facing + 2 * Math.PI - Math.PI / sides);
  ring([[r * 1.10, y], [r * 1.13, y + .024], [r * 1.10, y + .047], [r, y + .07]]);
  b.painted(3, () => ring([[r, y + .07], [bellRadius(.37), y + .37]]));
  ring([[bellRadius(.37), y + .37], [r * 1.50, y + .39], [r * 1.53, y + .416],
    [r * 1.39, y + .438], [r * 1.39, y + .452], [r * 1.62, y + .497], [r * 1.62, top], [0, top]]);

  const leaves = r > .2 ? 8 : r > .12 ? 6 : 5;
  for (let tier = 0; tier < 2; tier++) for (let k = 0; k < leaves; k++) {
    const axis = facing + (k + tier * .5) * Math.PI * 2 / leaves;
    if (Math.cos(axis - facing) < -.4) continue;
    b.surface((u, v) => {
      const side = 2 * u - 1, arch = Math.sin(Math.PI * v);
      const lobes = .5 + .5 * Math.cos(3 * Math.PI * side);
      const h = .065 + .14 * tier + .16 * v + .023 * v * v * lobes;
      const angle = axis + (.10 * v + side * (.26 + .75 * Math.sin(2.2 * v))) * Math.PI / leaves;
      // The leaf rises from within the bell, folds out at its ridge, and
      // turns back under its tip. Its edges return inside the stone.
      const ridge = (1 - side * side) * (.20 + .25 * lobes) * arch * v;
      const radius = bellRadius(h) * (.97 + ridge);
      return [cx + radius * Math.cos(angle), y + h, cz + radius * Math.sin(angle)];
    }, 5, 4, p => [p[0] - cx, 0, p[2] - cz]);
  }
}

// The main bells have a shallow spread so that the smaller capitals
// around them keep their own silhouettes. Directly above the necking,
// the large crockets roll out beyond the smaller carved sprays.
function drumCapital(b, cx, cz, r, top, n, emit, sharedAbacus) {
  const y = top - .55, rim = r + .145;
  b.painted(4, () => emit([[r, y], [r + .043, y + .023], [r + .04, y + .05], [r, y + .07]], cx, cz, n));
  b.painted(3, () => emit([[r, y + .07], [r + .024, y + .24], [rim, y + .414]], cx, cz, n));
  if (!sharedAbacus) b.painted(4, () => emit([[rim, y + .414], [rim + .064, y + .43], [rim + .03, y + .47],
    [rim + .093, y + .51], [rim + .093, top], [0, top]], cx, cz, n));
  const leaves = r > .6 ? 16 : 12;
  const previous = b.tag;
  b.tag = [1, 1, y + .065, 1 / .36];
  b.painted(3, () => {
    for (let i = 0; i < leaves; i++) {
      b.surface((u, v) => {
        const side = 2 * u - 1, ridge = 1 - side * side;
        const angle = (i * 2 + side * (.32 + .64 * Math.sin(2.22 * v))) * Math.PI / leaves;
        const outward = Math.sin(Math.PI * v) * (.085 + .12 * v) * ridge * (1 + .19 * Math.cos(4 * Math.PI * u));
        const radius = r - .022 + .12 * v * v + outward;
        const h = y + .066 + v * (.325 + .034 * ridge);
        return [cx + radius * Math.cos(angle), h, cz + radius * Math.sin(angle)];
      }, 4, 3, p => [p[0] - cx, 0, p[2] - cz]);
    }
  });
  b.tag = previous;
}

// A colonnette or pier drum with an attic base and a crocket capital (its
// bell carved with leaves: paint 3).
// `seg` is the count up close; the base, shaft and capital each take what
// their height needs (a capital 30 m up a third of it). A shaft against a
// wall turns only through the angles a0 to a1 that stand clear of it.
function shaft(b, cx, cz, r, y0, y1, { base = true, capital = true, sharedAbacus = false, crossingFace = null, seg = 20, a0 = 0, a1 = Math.PI * 2, envelope = null } = {}) {
  const emit = (points, x, z, segments, ...rest) => {
    if (envelope) envelope.push({ points, inscribed: Math.cos((a1 - a0) / (2 * segments)) });
    b.lathe(points, x, z, segments, ...rest);
  };
  const previousTag = b.tag; b.tag = [1, 0, 0, 0]; // cylindrical masonry, independent of the view
  const part = (a1 - a0) / (Math.PI * 2);
  const round = (radius, y) => Math.max(3, Math.ceil(arcSegments(radius, Math.PI * 2, y, seg, 6) * part));
  emit([[r, y0 + (base ? .32 : 0)], [r, y1 - (capital ? .55 : 0)]], cx, cz, round(r, y0), a0, a1);
  const reach = baseReach(r);
  if (base) {
    const moulding = y0 === .6 && r >= .2 ? PIER_BASE : ATTIC;
    const points = moulding.map(([f, y]) => [r + reach * f, y0 + y]);
    const baseProfile = simplifyProfile(points, Math.min(.008, 2.5 * tolerance(y0)));
    // Smooth the broad rolls while keeping the deep hollows creased.
    b.painted(4, () => emit(baseProfile, cx, cz, round(r + reach, y0), a0, a1, Math.cos(Math.PI / 3)));
  }
  // UV.x is the fraction of a turn on a lathe. Fit a whole number of
  // paired leaf sprays to the bell and register the die between its rings.
  b.tag = [1, Math.max(3, Math.round(2 * Math.PI * r / .27)) * part, y1 - .49, 1 / (crossingFace === null ? .38 : .31)];
  if (capital && crossingFace !== null) {
    crossingCapital(b, cx, cz, r, y1, crossingFace);
  } else if (capital && r >= .55 && part === 1) {
    drumCapital(b, cx, cz, r, y1, round(r + .24, y1 - .55), emit, sharedAbacus);
  } else if (capital) {
    const y = y1 - .55, n = round(r * 1.62, y);
    const bell = [[r, y], [r * 1.08, y + .04], [r, y + .07], [r * 1.05, y + .2], [r * 1.25, y + .36], [r * 1.5, y + .44]];
    // Tiny engaged shafts retain the bell silhouette to six millimetres;
    // sub-centimetre neck rings need not repeat around every dado capital.
    b.painted(3, () => emit(r < .1 ? simplifyProfile(bell, .006) : bell, cx, cz, n, a0, a1));
    if (!sharedAbacus) b.painted(4, () => emit([[r * 1.5, y + .44], [r * 1.62, y + .47], [r * 1.62, y + .55], [0, y + .55]], cx, cz, n, a0, a1));
  }
  b.tag = previousTag;
}

function octagon(cx, cz, r) {
  const pts = [];
  for (let i = 0; i < 8; i++) { const t = (i + .5) / 8 * Math.PI * 2; pts.push([cx + Math.cos(t) * r, cz + Math.sin(t) * r]); }
  return pts;
}

// The convex hull of points in plan, counter-clockwise (Andrew's monotone
// chain).
function hull(points) {
  const pts = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const turn = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = list => {
    const out = [];
    for (const p of list) { while (out.length >= 2 && turn(out[out.length - 2], out[out.length - 1], p) <= 1e-9) out.pop(); out.push(p); }
    out.pop();
    return out;
  };
  return [...half(pts), ...half(pts.slice().reverse())];
}

// The footing of a compound pier, whose shafts' bases (each [x, z, radius])
// stand at y1: a plinth from y0 to y1 round them all (an octagon 2 cm clear
// of each base, and the hull of those), on a socle 10 cm broader from the
// floor to y0.
function footing(b, bases, y0, y1) {
  // Both offsets of each octagon share the same supporting directions.
  // Carry the inner point with its corner through the hull calculation.
  const corners = hull(bases.flatMap(([x, z, r]) => {
    const ring = clearance => octagon(x, z, (r + clearance) / Math.cos(Math.PI / 8));
    const inner = ring(.02);
    return ring(.12).map(([a, c], k) => [a, c, inner[k]]);
  }));
  plinth(b, corners.map(([x, z]) => [x, z]), corners.map(c => c[2]), y0, y1);
}

// Durand's nave plinth has four projecting octagons. Each returns to
// the diagonal of the central block between the neighbouring shafts.
function pierFootprint(x, z, core, small, distance, along, clearance) {
  const r = small + baseReach(small) + clearance, corner = r * Math.tan(Math.PI / 8);
  const joint = (core + baseReach(core) + clearance) * Math.SQRT2 - r;
  const reach = distance + r, shoulder = distance + corner;
  const quadrant = [[reach, corner], [shoulder, r], [joint, r], [r, joint], [r, shoulder], [corner, reach]];
  const points = [];
  let [dx, dz] = along;
  for (let k = 0; k < 4; k++) {
    for (const [u, v] of quadrant) points.push([x + u * dx - v * dz, z + u * dz + v * dx]);
    [dx, dz] = [-dz, dx];
  }
  return points;
}

function plinth(b, lower, upper, y0, y1) {
  const shoulder = y0 - .075;
  const skirt = (points, lo, hi) => b.reveal(profile(points, true), [0, (lo + hi) / 2, 0],
    [1, 0, 0], [0, 0, 1], [0, 1, 0], (hi - lo) / 2);
  skirt(lower, 0, shoulder);
  for (let i = 0; i < lower.length; i++) {
    const j = (i + 1) % lower.length, a = lower[i], c = lower[j];
    const n = unit([c[1] - a[1], 0, a[0] - c[0]]);
    const inset = (a[0] - upper[i][0]) * n[0] + (a[1] - upper[i][1]) * n[2];
    const normal = unit([n[0], inset / (y0 - shoulder), n[2]]);
    const point = (p, y) => b.vertex(p[0], y, p[1], ...normal);
    b.quad(point(a, shoulder), point(c, shoulder), point(upper[j], y0), point(upper[i], y0));
  }
  skirt(upper, y0, y1);
  b.polygon(upper, [], [0, y1, 0], [1, 0, 0], [0, 0, 1], [0, 1, 0]);
}

const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = v => { const l = Math.hypot(...v) || 1; return v.map(x => x / l); };
const lerp2 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

// A vertical frame on the floor plan: origin O (x, z), U along the wall, W
// across it (towards the aisle or the outside); at(a, y, w) is the point a
// along, y up and w across.
function frame(O, U, W) {
  return { O, U, W, U3: [U[0], 0, U[1]], W3: [W[0], 0, W[1]], at: (a, y, w = 0) => [O[0] + U[0] * a + W[0] * w, y, O[1] + U[1] * a + W[1] * w] };
}

// Remove only triangles wholly inside an existing solid. Bounding each
// curved profile by its inscribed cylinder over the triangle's full height
// keeps the test conservative, including wide bases and capital undercuts.
// Vertices, normals and tags are untouched; only hidden indices disappear.
function omitEnclosedFaces(b, first, solids) {
  const p = b.position, indices = b.index, end = indices.length;
  let out = first;
  for (let i = first; i < end; i += 3) {
    const vertices = [indices[i], indices[i + 1], indices[i + 2]];
    const lo = Math.min(...vertices.map(v => p[v * 3 + 1]));
    const hi = Math.max(...vertices.map(v => p[v * 3 + 1]));
    const hidden = solids.some(solid => {
      if (lo <= solid.bottom + .0001 || hi >= solid.top - .0001) return false;
      if (!solid.profiles) return vertices.every(v =>
        p[v * 3] > solid.minX + .0001 && p[v * 3] < solid.maxX - .0001 &&
        p[v * 3 + 2] > solid.minZ + .0001 && p[v * 3 + 2] < solid.maxZ - .0001);
      let radius = -1;
      for (const { points, inscribed } of solid.profiles) {
        if (lo < points[0][1] - 1e-8 || hi > points.at(-1)[1] + 1e-8) continue;
        let minimum = Infinity;
        for (let k = 0; k + 1 < points.length; k++) {
          const [ra, ya] = points[k], [rb, yb] = points[k + 1];
          if (yb <= ya || yb < lo || ya > hi) continue;
          for (const y of [Math.max(lo, ya), Math.min(hi, yb)]) {
            minimum = Math.min(minimum, ra + (rb - ra) * (y - ya) / (yb - ya));
          }
        }
        if (Number.isFinite(minimum)) radius = Math.max(radius, minimum * inscribed - .001);
      }
      return radius > 0 && vertices.every(v =>
        (p[v * 3] - solid.x) ** 2 + (p[v * 3 + 2] - solid.z) ** 2 < radius * radius);
    });
    if (!hidden) for (const vertex of vertices) indices[out++] = vertex;
  }
  indices.length = out;
}

// A shared, stepped abacus over the four bells. In plan u points out to
// the aisle and v along the arcade. The two returns are independent at
// the choir chord, where a straight bay meets a narrower, angled one.
function arcadeAbacus(b, x, z, towards, top, leftTurn, rightTurn) {
  const chord = leftTurn !== rightTurn;
  // The transverse arch in the ambulatory reaches .54 m beyond the
  // wall face. Leave 5 cm past its nose and the edges of the arch orders.
  const nose = leftTurn || rightTurn ? NAVE.wall / 2 + .54 + .05 : 1.19;
  const half = (sign, turned) => {
    const wing = turned
      ? [[.85, .51], [.75, .51], [.68, .9], [.36, .97],
        ...(chord ? [[.29, 1.19], [-.29, 1.19]] : []), [-.37, .97], [-.98, .59]]
      : [[.85, .94], [.78, 1.01], [.38, 1.01], [.30, 1.19],
        [-.30, 1.19], [-.38, 1.01], [-.78, 1.01], [-.85, .94], [-.85, .61]];
    return [[nose, .24], [nose - .13, .38], [.85, .38], ...wing, [turned ? -.98 : -.89, .24], [-.8, .16]]
      .map(([u, v]) => [x - u * towards[0] + sign * v * towards[1], z - u * towards[1] - sign * v * towards[0]]);
  };
  const plan = [...half(1, leftTurn), ...half(-1, rightTurn).reverse()];
  // The carved splay starts inside the drum and fills the hollows between
  // its bells. Above it are a bead, a recessed fillet and an upper lip
  // carried 1 cm into the springers to bury the open ends of the sweeps.
  const courses = [[.41, -.415], [.86, -.166], [.96, -.135], [.97, -.108], [.93, -.086], [.93, -.068], [1, -.035], [1, .01]];
  const previous = b.tag;
  const bed = [1, 1 / .31, top + courses[0][1], 1 / (courses[1][1] - courses[0][1])];
  const lip = [1, 0, 0, 0];
  let along = 0;
  for (let i = 0; i < plan.length; i++) {
    const a = plan[i], c = plan[(i + 1) % plan.length];
    const n = unit([c[1] - a[1], 0, a[0] - c[0]]);
    const distance = (a[0] - x) * n[0] + (a[1] - z) * n[2];
    const next = along + Math.hypot(c[0] - a[0], c[1] - a[1]);
    for (let j = 1; j < courses.length; j++) {
      const [lo, y0] = courses[j - 1], [hi, y1] = courses[j];
      const normal = unit([n[0], distance * (lo - hi) / (y1 - y0), n[2]]);
      const point = (p, r, y, u) => b.vertex(x + (p[0] - x) * r, top + y, z + (p[1] - z) * r, ...normal, u);
      b.tag = j === 1 ? bed : lip;
      b.painted(j === 1 ? 3 : 4, () => b.quad(point(a, lo, y0, along), point(c, lo, y0, next),
        point(c, hi, y1, next), point(a, hi, y1, along)));
    }
    along = next;
  }
  b.painted(4, () => b.polygon(plan, [], [0, top + courses.at(-1)[1], 0], [1, 0, 0], [0, 0, 1], [0, 1, 0]));
  b.tag = previous;
}

// In a pilier cantonné the shaft towards the main vessel runs up to
// the high vault. The other three and the drum share the arcade abacus.
// Only piers between two short apse bays use the smaller drum. At each
// end of the chord the full choir pier also carries a straight bay.
function pierCantonne(b, x, z, towards, apseIndex = null) {
  const leftTurn = apseIndex !== null && apseIndex < NAVE.apseSides;
  const rightTurn = apseIndex !== null && apseIndex > 0;
  const narrow = leftTurn && rightTurn;
  const core = narrow ? .55 : NAVE.pier, small = narrow ? .2 : NAVE.colonnette;
  const d = core + small * .35, top = NAVE.arcadeSpring, vault = NAVE.vaultSpring;
  const along = [-towards[1], towards[0]];
  const dirs = [along, [-along[0], -along[1]], towards, [-towards[0], -towards[1]]];
  const footprint = clearance => pierFootprint(x, z, core, small, d, along, clearance);
  plinth(b, footprint(.12), footprint(.02), .45, .6);
  const coreStart = b.index.length, attached = [];
  const enclosure = [];
  shaft(b, x, z, core, .6, top, { seg: 28, sharedAbacus: true, envelope: enclosure });
  for (const dir of dirs) {
    const cx = x + dir[0] * d, cz = z + dir[1] * d, rises = dir === towards;
    // The back third lies inside the drum (or the upper arcade wall).
    // Omitting it buys the missing aisle shafts without reducing visible detail.
    const t = Math.atan2(dir[1], dir[0]);
    const first = b.index.length, attachment = [];
    attached.push({ x: cx, z: cz, profiles: attachment, bottom: .6, top: rises ? vault : top });
    shaft(b, cx, cz, small, .6, rises ? vault : top, { seg: 12, a0: t - 2.2, a1: t + 2.2, sharedAbacus: !rises, envelope: attachment });
    omitEnclosedFaces(b, first, [{ x, z, profiles: enclosure, bottom: .6, top }]);
    if (!rises) continue;
    for (const y of [NAVE.frieze - .45, NAVE.clerestorySill - .25]) b.lathe([[small, y], [small + .06, y + .03], [small + .06, y + .14], [small, y + .17]], cx, cz, arcSegments(small + .06, Math.PI * 2, y, 12, 6));
    for (const o of [-.4, .4]) shaft(b, cx - dir[0] * .08 + along[0] * o, cz - dir[1] * .08 + along[1] * o, .13, top, vault, { base: false, seg: 10 });
  }
  // The attached shafts' omitted rear sectors are already inside the drum.
  // Their remaining surfaces close the exterior of this compound solid.
  omitEnclosedFaces(b, coreStart, attached);
  arcadeAbacus(b, x, z, towards, top, leftTurn, rightTurn);
}

// The intermediate piers of the double choir aisles carry four transverse
// ribs and four diagonals: four main colonnettes alternating with slender
// shafts, all below the aisle vault (Columbia's Amiens passage survey).
function aislePier(b, x, z) {
  const core = .55;
  const shafts = Array.from({ length: 8 }, (_, k) => {
    const t = k * Math.PI / 4, r = k % 2 ? .11 : .19, d = core + r * .35;
    return { x: x + Math.cos(t) * d, z: z + Math.sin(t) * d, r };
  });
  footing(b, [[x, z, core + baseReach(core)], ...shafts.map(s => [s.x, s.z, s.r + baseReach(s.r)])], .45, .6);
  const coreStart = b.index.length, attached = [];
  const enclosure = [];
  shaft(b, x, z, core, .6, NAVE.aisleSpring, { seg: 24, envelope: enclosure });
  for (const s of shafts) {
    const t = Math.atan2(s.z - z, s.x - x);
    const first = b.index.length, attachment = [];
    attached.push({ x: s.x, z: s.z, profiles: attachment, bottom: .6, top: NAVE.aisleSpring });
    shaft(b, s.x, s.z, s.r, .6, NAVE.aisleSpring, { seg: s.r > .15 ? 12 : 8, a0: t - 2.2, a1: t + 2.2, envelope: attachment });
    omitEnclosedFaces(b, first, [{ x, z, profiles: enclosure, bottom: .6, top: NAVE.aisleSpring }]);
  }
  omitEnclosedFaces(b, coreStart, attached);
}

// Durand's crossing section has a stepped core with sixteen shafts:
// four large cardinal shafts, four diagonal ribs and eight small shafts
// for the adjacent arch orders. The two inward cardinal shafts and the
// three main-vessel diagonals continue to the high vault springing.
// Small members beside an outward cardinal carry its lower arcade order;
// the inward companions remain visible on the high-vessel wall face.
function crossingPier(b, x, z) {
  const quadrant = [[1.14, -.35], [1.14, .35], [1.03, .35], [1.03, .47], [.79, .47], [.79, .79], [.47, .79], [.47, 1.03], [.35, 1.03]];
  const core = [];
  for (let k = 0; k < 4; k++) {
    const c = Math.cos(k * Math.PI / 2), sn = Math.sin(k * Math.PI / 2);
    for (const [u, v] of quadrant) core.push([x + c * u - sn * v, z + sn * u + c * v]);
  }
  const shafts = [];
  for (let k = 0; k < 4; k++) {
    const dx = Math.round(Math.cos(k * Math.PI / 2)), dz = Math.round(Math.sin(k * Math.PI / 2));
    const high = dx ? dx !== Math.sign(x) : dz !== Math.sign(z - M);
    shafts.push({ x: x + dx * 1.3, z: z + dz * 1.3, r: .235, high });
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const high = sx !== Math.sign(x) || sz !== Math.sign(z - M);
    shafts.push({ x: x + sx * .77, z: z + sz * .77, r: .16, high });
    for (const [u, v] of [[1.03, .47], [.47, 1.03]]) {
      const upper = u > v ? sx !== Math.sign(x) : sz !== Math.sign(z - M);
      shafts.push({ x: x + sx * u, z: z + sz * v, r: .105, high: upper });
    }
  }
  footing(b, [[x, z, 1.12], ...shafts.map(s => [s.x, s.z, s.r + baseReach(s.r)])], .45, .6);
  b.prism(core, .6, NAVE.vaultSpring);
  const first = b.index.length;
  for (const s of shafts) shaft(b, s.x, s.z, s.r, .6, s.high ? NAVE.vaultSpring : NAVE.arcadeSpring, {
    seg: s.r > .2 ? 16 : s.r > .12 ? 12 : 10,
    crossingFace: s.high ? Math.atan2(s.z - z, s.x - x) : null
  });
  // Five overlapping rectangles are wholly inside the stepped core.
  omitEnclosedFaces(b, first, [[.79, .79], [1.14, .35], [1.03, .47], [.47, 1.03], [.35, 1.14]].map(([a, c]) => ({
    minX: x - a, maxX: x + a, minZ: z - c, maxZ: z + c, bottom: .6, top: NAVE.vaultSpring
  })));
}

// A respond against a wall: a half drum with three shafts, `dir` into the
// room, up to `top`.
// The drum stands `face` metres along `dir` from (x, z), on the face of the
// wall, and only the `arc` either side of `dir` that clears the masonry is
// built; the plinth carries the shafts' bases.
function respond(b, x, z, dir, top, { face = .1, arc = Math.PI, footingOnly = false } = {}) {
  const perp = [-dir[1], dir[0]], cx = x + dir[0] * face, cz = z + dir[1] * face, t = Math.atan2(dir[1], dir[0]);
  b.prism([[-.8, -.05], [.8, -.05], [.7, .75], [-.7, .75]].map(([p, d]) => [cx + perp[0] * p + dir[0] * d, cz + perp[1] * p + dir[1] * d]), 0, .45);
  if (footingOnly) return; // Remaining shafts are enclosed by the chapel divider.
  const coreStart = b.index.length, attached = [];
  const envelope = [];
  shaft(b, cx, cz, .42, .45, top, { seg: 20, a0: t - arc, a1: t + arc, envelope });
  for (const o of [-.42, 0, .42]) {
    const dd = o ? .3 : .45;
    const first = b.index.length, attachment = [];
    const sx = cx + dir[0] * dd + perp[0] * o, sz = cz + dir[1] * dd + perp[1] * o;
    attached.push({ x: sx, z: sz, profiles: attachment, bottom: .45, top });
    shaft(b, sx, sz, o ? .12 : .17, .45, top, { seg: 12, envelope: attachment });
    // Former nave-aisle responds now stand in open chapel mouths; their
    // cut backs have no wall closure. Keep their overlapping faces intact.
    if (!(Math.abs(Math.abs(x) - 2 * M) < 1e-5 && z <= -M) && (!o || arc >= Math.PI / 2)) {
      omitEnclosedFaces(b, first, [{ x: cx, z: cz, profiles: envelope, bottom: .45, top }]);
    }
  }
  omitEnclosedFaces(b, coreStart, attached);
}

// Seat the crossing ribs on their own capitals rather than on the pier
// axis. The offset decays with plan advance, not height: the rib leaves
// its abacus vertically and never doubles back towards the pier. At the
// join both the offset and its derivative vanish. Vault webs are untouched.
function crossingSpringPath(path, kind) {
  const seats = [];
  for (const end of [0, path.length - 1]) {
    const f = path[end], p = f.p;
    if (Math.abs(p[1] - NAVE.vaultSpring) > .001 || Math.abs(Math.abs(p[0]) - M) > .001 || Math.min(Math.abs(p[2]), Math.abs(p[2] - 2 * M)) > .001) continue;
    const next = path[end === 0 ? 1 : path.length - 2].p;
    const dx = next[0] - p[0], dz = next[2] - p[2], sx = Math.sign(dx), sz = Math.sign(dz), alongX = Math.abs(dx) > Math.abs(dz);
    let offset, size = 1, mid = .15;
    if (kind === 'transverse') {
      offset = alongX ? [sx * 1.3, 0] : [0, sz * 1.3]; size = 1.15;
    } else if (kind === 'diagonal') {
      offset = [sx * .77, sz * .77]; size = .8;
    } else if (kind === 'wall') {
      offset = alongX ? [sx * .47, -Math.sign(p[2] - M) * 1.03] : [-Math.sign(p[0]) * 1.03, sz * .47]; size = .5;
    } else {
      offset = alongX ? [sx * 1.03, sz * .47] : [sx * .47, sz * 1.03]; size = .85; mid = .09;
    }
    const normal = unit([f.N[0], 0, f.N[2]]);
    seats.push({ end, origin: p, delta: [offset[0] - normal[0] * mid * size, 0, offset[1] - normal[2] * mid * size], size });
  }
  if (!seats.length) return path;
  const moved = path.map(f => {
    const p = [...f.p]; let weight = 0, size = 1;
    for (const seat of seats) {
      const advance = Math.hypot(f.p[0] - seat.origin[0], f.p[2] - seat.origin[2]);
      const w = Math.max(0, 1 - advance / 3.4) ** 2;
      p[0] += seat.delta[0] * w; p[2] += seat.delta[2] * w;
      p[1] -= .02 * w;
      weight = Math.max(weight, w); size += (seat.size - 1) * w;
    }
    return { ...f, p, weight, size };
  });
  return moved.map((f, i) => {
    if (!f.weight) return f;
    let tangent = unit(sub(moved[Math.min(i + 1, moved.length - 1)].p, moved[Math.max(0, i - 1)].p));
    if (seats.some(s => s.end === i)) tangent = [0, i === 0 ? 1 : -1, 0];
    const dot = f.N[0] * tangent[0] + f.N[1] * tangent[1] + f.N[2] * tangent[2];
    const normal = unit(sub(f.N, scale(tangent, dot)));
    let binormal = unit(cross(tangent, normal));
    if (binormal[0] * f.B[0] + binormal[1] * f.B[1] + binormal[2] * f.B[2] < 0) binormal = scale(binormal, -1);
    return { p: f.p, N: normal, B: binormal, size: f.size, weight: f.weight };
  });
}

// Keep the moulded front on the seated curve, but embed its hidden feet
// at the original rib/web intersection. This forms a solid springer bed
// instead of leaving an open-backed strip floating in front of the web.
// Width changes affect positions only; normals come from the resulting
// surfaces and stay unit length, including the extended backing faces.
function crossingRib(b, path, prof, kind) {
  const previous = b.tag;
  b.tag = [0, -1, 0, 0];
  sweepRib(b, path, prof, kind);
  b.tag = previous;
}

function sweepRib(b, path, prof, kind) {
  const frames = crossingSpringPath(path, kind);
  if (frames === path) return b.sweep(path, prof);
  const back = Math.min(...prof.map(q => q.x));
  const points = frames.map((f, i) => prof.map(q => {
    const size = f.size ?? 1, source = path[i];
    if (q.x === back && f.weight > 0) return source.p.map((v, k) => v + source.N[k] * q.x + source.B[k] * q.y * size);
    return f.p.map((v, k) => v + f.N[k] * q.x * size + f.B[k] * q.y * size);
  }));
  let along = 0;
  const rows = points.map((row, i) => {
    if (i) along += Math.hypot(...sub(frames[i].p, frames[i - 1].p));
    return row.map((p, j) => {
      const before = j > 0 && !prof[j - 1].split ? j - 1 : j;
      const after = j + 1 < row.length && !prof[j].split ? j + 1 : j;
      const across = sub(row[after], row[before]);
      const tangent = sub(points[Math.min(i + 1, points.length - 1)][j], points[Math.max(0, i - 1)][j]);
      let normal = unit(cross(tangent, across));
      const hint = frames[i].N.map((v, k) => v * prof[j].nx + frames[i].B[k] * prof[j].ny);
      if (normal[0] * hint[0] + normal[1] * hint[1] + normal[2] * hint[2] < 0) normal = scale(normal, -1);
      if (Math.hypot(...normal) < .5) normal = unit(hint);
      return b.vertex(...p, ...normal, along, prof[j].x);
    });
  });
  for (let i = 0; i + 1 < rows.length; i++) for (let j = 0; j + 1 < prof.length; j++) {
    if (!prof[j].split) b.quad(rows[i][j], rows[i][j + 1], rows[i + 1][j + 1], rows[i + 1][j]);
  }
}

// A rib vault over a convex polygon of springing points (on the wall faces,
// in plan), fanned to a boss: one web per side, from the side's boundary
// arch up to the boss, its courses copies of that arch scaled to meet the
// ribs to the side's two corners and a ridge rising gently to the boss.
// Rectangles give quadripartite vaults; the apse, the ambulatory and the
// chapels use the same fan. `sides[k]` (corner k to k + 1): { rise, rib:
// 'transverse' | 'wall' | null, open, halfEdges } — an open side has no
// web; halfEdges matches the two radial webs on the other side of a chord. Corner ribs are drawn unless `noRib` lists the corner. Returns the
// webs' surface functions, for ribs laid on them (the crossing's star).
// Webs have no silhouette (the ribs cover their edges and seams, 17 cm
// either side), so they may sag four times the tolerance, up to 8 cm;
// `fine` keeps them close to the surface, for the star's ribs that lie on it.
function vault(b, { corners, boss, ys, crown, sides, noRib = [], fine = false, webPaint = 0 }) {
  const n = corners.length, rise = crown - ys;
  const d = corners.map(c => Math.hypot(c[0] - boss[0], c[1] - boss[1]));
  const diag = d.map(dk => arch(dk, rise));
  const air = [boss[0], ys - 4, boss[1]];
  const towards = p => [air[0] - p[0], air[1] - p[1], air[2] - p[2]];
  const ridge = (start, v) => start + (rise - start) * v * (2 - v);
  const webs = [];
  // Every web meeting on a diagonal must sample that curve at the same
  // parameters, including asymmetric bays at the crossing and chapels.
  const sag = fine ? tolerance(ys) : Math.min(.08, 4 * tolerance(ys));
  const cut = (r, angle, error, max, min) => Math.max(min, Math.min(max, Math.ceil(angle / Math.sqrt(8 * error / r))));
  const nv = Math.max(...diag.map(a => cut(a.rho, 1.5 * a.angle, sag, 14, 4)));
  for (let k = 0; k < n; k++) {
    const side = sides[k];
    if (!side || side.open) continue;
    const A = corners[k], B = corners[(k + 1) % n], half = Math.hypot(B[0] - A[0], B[1] - A[1]) / 2;
    const boundary = arch(half, side.rise), ka = k, kb = (k + 1) % n;
    const S = (u, v) => {
      const Q = lerp2(lerp2(A, B, u), boss, v);
      const ra = diag[ka].y(d[ka] * (1 - v)), rb = diag[kb].y(d[kb] * (1 - v));
      const s = (ridge(side.rise, v) - (ra + rb) / 2) / side.rise;
      return [Q[0], ys + ra + (rb - ra) * u + s * boundary.y(-half + 2 * half * u), Q[1]];
    };
    // Across: the boundary arch, an even count so its apex is a vertex. Up:
    // the diagonal arches, sampled evenly in plan (steepest at the springing).
    // Shared transverse arches use one tolerance on both sides. The
    // crossing's finer interior must not change its boundary tessellation.
    const nu = side.halfEdges
      ? 2 * cut(boundary.rho, 1.5 * boundary.angle, Math.min(.08, 4 * tolerance(ys)), 14, 4)
      : 2 * cut(boundary.rho, boundary.angle, Math.min(.08, 4 * tolerance(ys)), 9, 3);
    const previousTag = b.tag; b.tag = [2, 0, 0, 0]; // vault masonry
    b.painted(webPaint, () => b.surface(S, nu, nv, towards));
    b.tag = previousTag;
    webs.push(S);
    if (side.rib) {
      const mid = lerp2(A, B, .5), H = [(B[0] - A[0]) / (2 * half), 0, (B[1] - A[1]) / (2 * half)];
      const path = archPath(boundary, [mid[0], ys, mid[1]], H, arcSegments(boundary.rho, boundary.angle, ys, 14, 3));
      const section = side.rib === 'apse' ? apseRib : ys === NAVE.vaultSpring ? highRib : side.rib === 'wall' ? wallRib
        : side.rib === 'ambulatory' ? ambulatoryArch : aisleArch;
      crossingRib(b, path, section, side.rib);
    }
  }
  // Corner ribs: half arches from each springing up to the boss.
  for (let k = 0; k < n; k++) {
    if (noRib.includes(k)) continue;
    const C = corners[k], H = [(C[0] - boss[0]) / d[k], 0, (C[1] - boss[1]) / d[k]];
    const path = archPath(diag[k], [boss[0], ys, boss[1]], H, arcSegments(diag[k].rho, diag[k].angle, ys, 14, 3));
    crossingRib(b, path.slice(Math.floor(path.length / 2)), ys === NAVE.vaultSpring ? highRib : diagonalRib, 'diagonal');
  }
  vaultBoss(b, boss, crown, fine || webPaint === 2);
  return webs;
}

// The aisle and nave keystones have small recessed eyes with a carved
// stone wreath. Reserve gilding for the crossing and the painted vault.
function vaultBoss(b, [x, z], crown, gilt) {
  const high = crown > 30, radius = high ? .42 : .32;
  const y = crown - (high ? .52 : .43), n = high ? 8 : 6;
  b.painted(10, () => b.lathe([[0, y + .046], [.105, y + .046]], x, z, n * 2));
  b.painted(gilt ? 1 : 4, () => {
    b.lathe([[.10, y + .047], [.11, y - .018], [.155, y - .02], [radius * .76, y + .055],
      [radius * .92, y + .14], [radius, crown + .018]], x, z, n * 2);
    // Scalloped outer edge and a ridge along the middle of each leaf.
    b.surface((u, v) => {
      const a = 2 * Math.PI * u;
      const leaf = .5 + .5 * Math.cos(n * a);
      const tip = radius * (.74 + .30 * leaf);
      const r = .132 + (tip - .132) * (v + .36 * Math.sin(Math.PI * v)) - .16 * radius * v ** 5;
      const h = y + .01 + .22 * v ** 4 - Math.sin(Math.PI * v) * (.015 + .052 * leaf);
      return [x + Math.cos(a) * r, h, z + Math.sin(a) * r];
    }, n * 3, 3, p => [p[0] - x, -.4, p[2] - z]);
  });
}

// A rib lying on a vault web S(u, v), along a path in (u, v).
function surfaceRib(b, S, path, n = 16) {
  const e = 1e-3, points = [];
  for (let i = 0; i <= n; i++) {
    const [u, v] = path(i / n), p = S(u, v);
    const du = sub(S(Math.min(1, u + e), v), S(Math.max(0, u - e), v)), dv = sub(S(u, Math.min(1, v + e)), S(u, Math.max(0, v - e)));
    let N = unit(cross(du, dv));
    if (N[1] > 0) N = scale(N, -1); // into the opening, below the web
    points.push({ p, N });
  }
  const frames = points.map((f, i) => {
    const T = unit(sub(points[Math.min(n, i + 1)].p, points[Math.max(0, i - 1)].p));
    return { p: f.p, N: f.N, B: unit(cross(T, f.N)) };
  });
  crossingRib(b, frames, tierceronProfile, 'tierceron');
}

// Glass for a lancet in a frame (a along U, y up), tagged with its shape for
// the stained-glass layout (materials.js); a rose tagged with its radius
// and centre. Each window is listed with its frame (`glass.windows`), for
// the sun to find where its light crossed the glass (sky.js).
export const GLASS = { MEDALLION: 0, NAVE: 1, CHOIR: 2, NORTH: 3, SOUTH: 4, WEST: 5, AXIAL: 6, NAVE_CHAPEL: 7 };
function glazing(glass, F, ac, w, halfWidth, sill, spring, rise, max = 22, style = [GLASS.MEDALLION, 1, halfWidth * 2, spring]) {
  pane(glass, F.at(ac, 0, w), F, [halfWidth, spring, rise, sill], style, () => opening(0, halfWidth, sill, spring, rise, max));
}
function glazeRose(glass, F, w, r, cy, family) {
  pane(glass, F.at(0, 0, w), F, [r, cy, 0, -1], [family, 1, 2 * r, cy], () => circle(0, cy, r, roseSegments(r, cy)));
}
function pane(glass, origin, F, tag, style, outline) {
  (glass.windows ??= []).push({ origin, u: F.U3, w: F.W3, tag, style, first: glass.count });
  glass.tag = tag;
  glass.polygon(outline(), [], origin, F.U3, [0, 1, 0], F.W3);
}
// Stone only needs local coordinates on rib sweeps and carved bands.
// Resolve their transforms once, reusing the last two tag components.
// This removes a separate UV buffer and varying from all stone batches.
function stoneGeometry(b) {
  const geometry = b.geometry({ uv: false });
  const tag = geometry.getAttribute('tag');
  for (let i = 0; i < b.count; i++) {
    const repeat = b.tags[4 * i + 1];
    if (repeat < 0) {
      tag.setZ(i, b.uv[2 * i]);
    } else if (b.paints[i] === 3) {
      const base = b.tags[4 * i + 2], scale = b.tags[4 * i + 3];
      const across = scale < 0 ? b.uv[2 * i + 1] : b.position[3 * i + 1];
      tag.setZ(i, b.uv[2 * i] * repeat);
      tag.setW(i, (across - base) * Math.abs(scale));
    }
  }
  return geometry;
}

// The glass, each vertex with the index of its window (`window`) and the
// windows in its userData.
function glassGeometry(glass) {
  const geometry = glass.geometry(), windows = glass.windows ?? [], index = new Float32Array(glass.count), styles = new Float32Array(glass.count * 4);
  windows.forEach((window, i) => {
    const end = windows[i + 1]?.first ?? index.length;
    index.fill(i, window.first, end);
    for (let v = window.first; v < end; v++) styles.set(window.style, v * 4);
  });
  geometry.setAttribute('window', new Float32BufferAttribute(index, 1));
  geometry.setAttribute('glassStyle', new Float32BufferAttribute(styles, 4));
  geometry.userData.windows = windows.map(({ origin, u, w, tag, style }) => ({ origin, u, w, tag, style }));
  return geometry;
}
// A lancet's outline with as many segments per half of its head, and a
// rose with as many round, as their height needs: the same for the hole in
// the wall and the glass in it.
const opening = (cx, halfWidth, sill, spring, rise, max) => { const a = arch(halfWidth, rise); return lancet(cx, halfWidth, sill, spring, rise, arcSegments(a.rho, a.angle, spring, max, 3)); };
const roseSegments = (r, cy) => arcSegments(r, Math.PI * 2, cy - r, 96, 24);

// A moulding round arch `a` springing at ys, centred at `ac` along the
// frame, on the face at `w`, standing out towards `toViewer`.
// `prof` may be a function of the height (rollProfile).
function mould(b, a, F, ac, ys, w, toViewer, prof, offset = 0, n = 14) {
  const curve = a.offset(offset), path = archPath(curve, F.at(ac, ys, w), F.U3, arcSegments(curve.rho, curve.angle, ys, n, 3));
  for (const f of path) { f.N = scale(f.N, -1); f.B = toViewer; }
  const previous = b.tag;
  b.tag = [0, -1, 0, 0];
  b.sweep(path, typeof prof === 'function' ? prof(ys) : prof);
  b.tag = previous;
}
// Tracery bars in the plane of a wall.
// `n` is the count up close (per half for an arch, round for a ring).
const bar = (b, F, path, width, omit) => b.sweep(path.map(f => ({ ...f, B: F.W3 })), barProfile(width, Math.min(...path.map(f => f.p[1]))), omit);
const archBar = (b, F, a, ac, ys, w, width, n = 12) => bar(b, F, archPath(a, F.at(ac, ys, w), F.U3, arcSegments(a.rho, a.angle, ys, n, 2)), width);
const lineBar = (b, F, a, y0, y1, w, width) => b.sweep(linePath(F.at(a, y0, w), F.at(a, y1, w), F.U3, F.W3), barProfile(width, y0));
// Tiny high oculi follow the same angular tolerance as their mouldings;
// large rose rims retain sixteen sides at minimum.
const ringBar = (b, F, ac, cy, w, r, width, n = 32) => bar(b, F, circlePath(F.at(ac, cy, w), F.U3, [0, 1, 0], r, arcSegments(r, Math.PI * 2, cy - r, n, Math.min(n, cy > 30 && r < .6 ? 8 : 16))), width);
// Circular lobes meet at sharp cusps, following Durand's tracery drawings.
function foilBar(b, F, ac, cy, w, r, width, lobes = 3, phase = Math.PI / 2) {
  const d = r / (1 + Math.sin(Math.PI / lobes)), rr = r - d;
  const sweep = Math.PI + 2 * Math.PI / lobes;
  // Always sample the apex. On the tiny high foils eight segments already
  // keep the sag below a pixel from the floor. Keep the finer silhouette
  // on the large foils and those visible from the triforium passage.
  const minimum = cy - r > 30 && rr < .23 ? 8 : cy - r > 20 && rr < .36 ? 10 : 12;
  const count = 2 * Math.ceil(arcSegments(rr, sweep, cy - r, 16, minimum) / 2), path = [];
  for (let k = 0; k < lobes; k++) {
    const a = phase + k * 2 * Math.PI / lobes, cx = ac + Math.cos(a) * d, yy = cy + Math.sin(a) * d;
    for (let j = 0; j <= count; j++) {
      const t = a - sweep / 2 + j / count * sweep, c = Math.cos(t), sn = Math.sin(t);
      path.push({ p: F.at(cx + c * rr, yy + sn * rr, w), N: [-c * F.U3[0], -sn, -c * F.U3[2]] });
    }
  }
  path.push(path[0]);
  // At the join the frames are opposite, at the same point. Sweeping
  // both halves of the symmetric profile draws the cusp face twice.
  bar(b, F, path, width, (k, q) => k % (count + 1) === count && q.x >= 0);
}
const trefoilBar = (b, F, ac, cy, w, r, width) => foilBar(b, F, ac, cy, w, r, width);

// A matching pierced opening behind the moulded foil. This is the
// edge of a stone spandrel; twelve samples per lobe match the swept rim
// so the reveal stays curved when viewed through from an oblique angle.
function foilOpening(ac, cy, r, inset, lobes = 3, phase = Math.PI / 2, samples = 12) {
  const d = r / (1 + Math.sin(Math.PI / lobes)), rr = r - d - inset;
  const sweep = Math.PI + 2 * Math.PI / lobes, points = [];
  for (let k = 0; k < lobes; k++) {
    const a = phase + k * 2 * Math.PI / lobes;
    for (let j = 0; j <= samples; j++) {
      const t = a - sweep / 2 + j / samples * sweep;
      points.push([ac + Math.cos(a) * d + Math.cos(t) * rr, cy + Math.sin(a) * d + Math.sin(t) * rr]);
    }
  }
  return points;
}

// Cubic paths preserve the cusps between their segments.
function bezierBar(b, F, segments, w, width, count = 6) {
  const path = [];
  for (const [A, B, C, D] of segments) for (let j = 0; j <= count; j++) {
    const t = j / count, q = 1 - t;
    const p = [0, 1].map(k => q ** 3 * A[k] + 3 * q * q * t * B[k] + 3 * q * t * t * C[k] + t ** 3 * D[k]);
    const d = [0, 1].map(k => 3 * q * q * (B[k] - A[k]) + 6 * q * t * (C[k] - B[k]) + 3 * t * t * (D[k] - C[k]));
    const length = Math.hypot(...d) || 1;
    path.push({ p: F.at(p[0], p[1], w), N: [F.U3[0] * d[1] / length, -d[0] / length, F.U3[2] * d[1] / length] });
  }
  bar(b, F, path, width);
}
function cuspedHead(ac, ys, a, h) {
  const left = [[[-a, 0], [-a, .42 * h], [-.86 * a, .68 * h], [-.28 * a, .55 * h]], [[-.28 * a, .55 * h], [-.42 * a, .78 * h], [-.18 * a, h], [0, h]]];
  const right = left.slice().reverse().map(segment => segment.slice().reverse().map(([x, y]) => [-x, y]));
  return [...left, ...right].map(segment => segment.map(([x, y]) => [ac + x, ys + y]));
}
function cuspedArchBar(b, F, ac, ys, w, a, h, width) {
  const size = Math.max(a, h);
  // Every cusp and crown remains an explicit endpoint. These small heads
  // need fewer intermediate samples than the broad rose's curved leaves.
  bezierBar(b, F, cuspedHead(ac, ys, a, h), w, width, size < .5 ? 4 : ys > 20 && size <= 1 ? 5 : 6);
}

// Durand's plates for the north and west roses, in fractions of the
// radius. Local x runs across a ray and y along it. Share the bars at
// sector boundaries and keep smaller details behind their larger ones.
function rose(b, F, cy, w, r, family) {
  const tau = 2 * Math.PI;
  const point = (a, x, y) => [r * (Math.cos(a) * y - Math.sin(a) * x), cy + r * (Math.sin(a) * y + Math.cos(a) * x)];
  const line = (A, B, width) => {
    const dx = B[0] - A[0], dy = B[1] - A[1], length = Math.hypot(dx, dy);
    const N = [F.U3[0] * dy / length, -dx / length, F.U3[2] * dy / length];
    bar(b, F, linePath(F.at(...A, w), F.at(...B, w), N, F.W3), width);
  };
  const curve = (a, parts, width, steps, sign = 1) => {
    bezierBar(b, F, parts.map(seg => seg.map(([x, y]) => point(a, x * sign, y))), w, width, steps);
  };
  const foil = (a, radius, size, lobes, phase, width) => {
    const [x, y] = point(a, 0, radius);
    foilBar(b, F, x, y, w, size * r, width, lobes, a + phase);
  };
  ringBar(b, F, 0, cy, w, r * .98, .1, 72);
  if (family === GLASS.NORTH) {
    // The downward-pointing star reaches into every fourth pair of
    // lancets. Three small compartments fit in each of its valleys.
    const step = tau / 20, tip = -Math.PI / 2;
    foilBar(b, F, 0, cy, w, r * .078, .043, 5, -tip);
    for (let k = 0; k < 5; k++) {
      const a = tip + k * tau / 5;
      line(point(a, 0, .464), point(a + 2 * tau / 5, 0, .464), .067);
      foil(a + Math.PI / 5, .119, .05, 3, 0, .03);
      foil(a, .269, .087, 3, 0, .042);
    }
    const cutouts = [circle(0, cy, r * .717, 100)];
    for (let k = 0; k < 20; k++) {
      const a = tip + k * step, between = a + step / 2;
      const star = k % 4 === 0, quatrefoil = k % 2 === 1;
      const main = point(a, 0, .83), small = point(between, 0, .914);
      const lobes = quatrefoil ? 4 : 3, phase = a + (quatrefoil ? 0 : Math.PI);
      cutouts.push(foilOpening(...main, r * .105, .022, lobes, phase, 8));
      cutouts.push(foilOpening(...small, r * .056, .018, 3, between, 8));
      foilBar(b, F, ...main, w, r * .105, .048, lobes, phase);
      foilBar(b, F, ...small, w, r * .056, .036, 3, between);
      line(point(a, 0, star ? .456 : .206), point(a, 0, .65), .048);
      line(point(between, 0, .36), point(between, 0, .659), .068);
      if (!star) {
        const centre = point(a, 0, .36);
        for (const side of [-1, 1]) {
          const end = point(a + side * step / 2, 0, .36);
          line(centre, end, .043);
          line(point(a, 0, .199), end, .035);
        }
      }
      for (const sign of [-1, 1]) {
        curve(a, [[[.103, .65], [.126, .81], [.091, .904], [0, .967]]], .052, 7, sign);
        curve(a, [[[0, .65], [0, .677], [.012, .703], [.026, .701]],
          [[.026, .701], [.039, .773], [.106, .735], [.103, .65]]], .039, 4, sign);
      }
    }
    // A pierced band of stone blocks the glass between the medallions.
    b.slab(circle(0, cy, r * .99, 100), cutouts, F.at(0, 0, w - .05), F.U3, [0, 1, 0], F.W3, .126);
  } else if (family === GLASS.SOUTH) {
    // Two coloured flames share a spine. Long petals alternate with
    // shorter ones around the central flower.
    for (let k = 0; k < 12; k++) {
      const a = (k + .5) * tau / 12, start = k % 2 ? .06 : .32;
      line(point(a, 0, .32), point(a, 0, .96), .052);
      for (const side of [-1, 1]) {
        curve(a, [[[0, start], [.042, .36], [.176, .42], [.145, .67]],
          [[.145, .67], [.135, .80], [.085, .89], [0, .962]]], .078, 6, side);
        curve(a, [[[0, .49], [.12, .50], [.113, .76], [0, .844]]], .035, 7, side);
      }
      const between = a + Math.PI / 12;
      for (const side of [-1, 1]) curve(between, [[[0, .606], [.002, .74], [.114, .84], [0, .968]]], .049, 6, side);
      if (k % 2) foil(a, .23, .083, 3, 0, .042);
    }
    ringBar(b, F, 0, cy, w, r * .058, .062, 20);
  } else {
    // Alternate broad curling ogees with narrow pointed leaves.
    ringBar(b, F, 0, cy, w, r * .061, .068, 20);
    for (let k = 0; k < 16; k++) {
      const a = k * tau / 16;
      const bend = k % 2 ? .133 : .1;
      line(point(a, 0, .395), point(a, 0, .96), .043);
      for (const side of [-1, 1]) {
        curve(a, [[[0, .064], [.009, .14], [.08, .22], [.068, .44]],
          [[.068, .44], [.025, .61], [bend, .699], [bend, .796]],
          [[bend, .796], [bend, .86], [.062, .94], [0, .965]]], .061, 6, side);
        curve(a, [[[0, .588], [.06, .714], [.103, .79], [0, .91]]], .034, 7, side);
      }
      const between = a + Math.PI / 16;
      for (const side of [-1, 1]) curve(between, [[[0, .386], [.045, .485], [.129, .68], [0, .844]]], .048, 7, side);
    }
  }
}

// The nave has a full-height shaft between its two arcades, flanked
// by shorter rolls at the springing. In the apse the jambs carry the
// outer ends of the pairs. Only turn the half facing the room.
function triforiumRespond(b, F, u, main, fullHeight, paired = false) {
  const n = NAVE, p = F.at(u, 0, main), r = (fullHeight ? .115 : .076) * (paired ? .84 : 1);
  const top = paired ? n.triforiumSill + APSE_LIGHTS.gallery.head : n.triforiumSpring - .55;
  const facing = Math.atan2(-F.W[1], -F.W[0]), start = facing - Math.PI / 2, end = start + Math.PI;
  const lathe = section => b.lathe(section, p[0], p[2], fullHeight ? 5 : 4, start, end);
  const bottom = n.triforiumSill;
  const old = b.tag;
  b.tag = [1, 0, 0, 0];
  b.painted(4, () => lathe([[1.44 * r, bottom], [1.44 * r, bottom + .105], [r, bottom + .15]]));
  lathe([[r, bottom + .15], [r, top - .25]]);
  b.tag = [1, 2, top - .25, 5];
  b.painted(3, () => lathe([[r, top - .25], [1.15 * r, top - .136], [1.48 * r, top - .046]]));
  b.painted(4, () => lathe([[1.48 * r, top - .046], [1.54 * r, top], [paired && !fullHeight ? 0 : r, top]]));
  // Return the short shafts to the spring of the large outer arch.
  // The central stem continues through to the clerestory string course.
  if (fullHeight) {
    lathe([[r, top], [r, n.clerestorySill - .26], [r + .045, n.clerestorySill - .2], [r + .045, n.clerestorySill]]);
  } else if (!paired) {
    lathe([[r, top], [r, n.triforiumSpring + .024]]);
  }
  b.tag = old;
}

// Durand and the Columbia hemicycle photographs show paired lights
// with gables over the triforium. The rear glazing stands clear of the lower
// arcade, while the clerestory glass sits directly behind its tracery.
function apseWindows(b, glass, F, holes, window, main, axial) {
  const { gallery, upper, half } = APSE_LIGHTS;
  const n = NAVE, low = n.triforiumSill, high = n.clerestorySill;
  const step = half / 2, family = axial ? GLASS.AXIAL : GLASS.CHOIR;
  choirTracery(b, F, holes[0], low, main + .016, .187, gallery);
  choirTracery(b, F, holes[1], high, -.178, .198, upper);
  glazing(glass, F, 0, .47, half, low, 24.9, .55, 12, [family, 4, step, low + gallery.head]);
  glazing(glass, F, 0, .02, half, high, window.spring, window.rise, 22, [family, 4, step, high + upper.head]);

  const front = scale(F.W3, -1);
  mould(b, arch(half, window.rise), F, 0, window.spring, main, front, rollProfile, .02);
  ringBar(b, F, 0, high + upper.wheel, -.21, upper.wheelRadius + .061, .045, 40);
  // The centre shaft continues between the two gables to the main
  // mullion. Four short shafts terminate under the small arch orders.
  for (let i = -2; i <= 2; i++) {
    triforiumRespond(b, F, i * step, main + .005, i === 0, true);
  }
  for (const s of [-1, 1]) {
    const c = s * step;
    lineBar(b, F, s * half, low + gallery.head, low + 3.35, main + .056, .047);
    archBar(b, F, arch(step, 1.03), c, low + 3.01, main + .051, .045, 8);
    archBar(b, F, arch(step, 1.04), c, high + 7.32, -.153, .042, 8);
    for (const dir of [-1, 1]) {
      archBar(b, F, arch(step / 2, gallery.rise + .062), c + dir * step / 2,
        low + gallery.head, main + .083, .035, 7);
      const y0 = low + 3.33, y1 = low + 4.27;
      const normal = unit([dir * F.U3[0] * (y1 - y0), step, dir * F.U3[2] * (y1 - y0)]);
      const A = F.at(c + dir * step, y0, main - .015), B = F.at(c, y1, main - .015);
      b.sweep(linePath(A, B, normal, F.W3), barProfile(.045, y0));
      // Small projecting crockets step up each gable. Their stems start
      // inside the sloping stone, with the tips turning back to the ridge.
      for (let j = 1; j <= 4; j++) {
        const t = j / 5, y = y0 + t * (y1 - y0);
        const [x, , z] = F.at(c + dir * (step * (1 - t) + .054), y, main - .115);
        b.painted(4, () => b.lathe([[0, y - .055], [.055, y + .038], [0, y + .117]], x, z, 5));
      }
    }
  }
}

// The three-storey elevation between two piers (a bay of a main vessel), in
// the frame of the wall's centre line, W towards the aisle: arcade, foliage
// frieze, triforium, clerestory; mouldings, tracery, glass, and the passage
// behind the triforium. Full bays (7.3 m) get the Amiens design; the narrow
// bays of the apse have two pairs in both storeys.
function elevation(b, glass, F, L, { glazedTriforium = false, gabledTriforium = false, axialGlass = false, crossingEnd = 0 } = {}) {
  const n = NAVE, hb = L / 2, wide = L > 5;
  const top = n.vaultSpring + 11.6;
  const arcade = arch(hb - (wide ? n.pier + .17 : .62), wide ? n.arcadeRise : 3.8);
  // Up to the frieze, the arcade wall; above it the upper wall, whose back
  // stands over the aisle roofs, outside.
  // Stop at the abaci. A rectangular wall continued to the floor would
  // fill the hollows between the round shafts and cut through their bases.
  const outline = [[-hb, n.arcadeSpring]], an = arcSegments(arcade.rho, arcade.angle, n.arcadeSpring, 20, 3);
  arcade.points(an).forEach((p, k) => { if (k !== an) outline.push([p.x, n.arcadeSpring + p.y]); });
  outline.push([hb, n.arcadeSpring], [hb, n.frieze], [-hb, n.frieze]);
  b.slab(outline, [], F.at(0, 0), F.U3, [0, 1, 0], F.W3, n.wall);
  const units = [-1.75, 1.75], unitHalf = 1.5;
  const window = wide ? { half: 2.75, spring: n.clerestorySpring, rise: n.clerestoryRise }
    : { half: APSE_LIGHTS.half, spring: 34.22, rise: 2.48 };
  const holes = wide ? units.map(c => opening(c, unitHalf, n.triforiumSill, n.triforiumSpring, n.triforiumRise, 12))
    : [opening(0, window.half, n.triforiumSill, 24.9, .55, 12)];
  holes.push(opening(0, window.half, n.clerestorySill, window.spring, window.rise, 22));
  b.slab([[-hb, n.frieze], [hb, n.frieze], [hb, top], [-hb, top]], holes, F.at(0, 0), F.U3, [0, 1, 0], F.W3, n.wall);
  const main = -n.wall / 2, aisle = n.wall / 2, toMain = scale(F.W3, -1);
  // Arcade mouldings on both faces; the foliage frieze and a string course
  // along the main face.
  for (const [w, view] of [[main, toMain], [aisle, F.W3]]) {
    mould(b, arcade, F, 0, n.arcadeSpring, w, view, innerOrder, .015);
    mould(b, arcade, F, 0, n.arcadeSpring, w, view, hoodProfile, .39);
  }
  const previous = b.tag;
  b.tag = [0, Math.round(L / .33) / L, n.frieze - .4, 1 / .54];
  b.painted(3, () => b.sweep(linePath(F.at(-hb, n.frieze - .1, main), F.at(hb, n.frieze - .1, main), toMain, [0, 1, 0]), friezeProfile));
  b.tag = previous;
  b.sweep(linePath(F.at(-hb, n.clerestorySill - .05, main), F.at(hb, n.clerestorySill - .05, main), toMain, [0, 1, 0]), stringCourse);

  if (!wide) {
    apseWindows(b, glass, F, holes, window, main, axialGlass);
    return;
  }

  // Triforium: each unit three trefoiled arches on colonnettes under its
  // arch, a pierced trefoil in the head; a colonnette rises from the middle
  // of the bay to the clerestory mullion.
  const tw = main + .12;
  for (const [i, c] of units.entries()) {
    mould(b, arch(unitHalf, n.triforiumRise), F, c, n.triforiumSpring, main, toMain, rollProfile, .02, 12);
    // Renaud de Cormont's choir has pointed gables over the triforium,
    // unlike the plain arch hoods of the nave and transept. Two straight
    // mouldings keep this distinctive silhouette inexpensive at 25 m up.
    if (gabledTriforium) for (const s of [-1, 1]) {
      const width = unitHalf + .12, y0 = n.triforiumSpring - .15, y1 = n.clerestorySill - .12;
      const normal = unit([s * F.U3[0] * (y1 - y0), width, s * F.U3[2] * (y1 - y0)]);
      b.sweep(linePath(F.at(c + s * width, y0, main - .08), F.at(c, y1, main - .08), normal, F.W3), barProfile(.065, y0));
    }
    if (gabledTriforium) choirTracery(b, F, holes[i], n.triforiumSill, tw, .21, CHOIR_LIGHTS.gallery, c);
    const lights = [-1, 0, 1];
    for (const l of lights) {
      // A second order wraps the cusps and carries the lower lobes
      // of the open trefoil between adjacent arch heads.
      archBar(b, F, arch(.45, glazedTriforium ? .805 : .7),
        c + l, n.triforiumSpring - .55, tw - (gabledTriforium ? .049 : 0), .056, 8);
    }
    for (let k = 0; k < lights.length - 1; k++) {
      const p = F.at(c + (lights[k] + lights[k + 1]) / 2, 0, tw);
      shaft(b, p[0], p[2], .07, n.triforiumSill, n.triforiumSpring - .55, { seg: 10 });
    }
    // Durand's nave elevation has pierced stone above the three small
    // arches, not an empty opening with a detached trefoil floating in it.
    // The lower arcade remains open onto the triforium passage.
    if (!glazedTriforium) {
      const upper = arch(unitHalf, n.triforiumRise).points(5)
        .filter((_, i) => i !== 5).map(p => [c + p.x, n.triforiumSpring + p.y]);
      const lower = lights.flatMap(l => arch(.45, .7).points(3)
        .filter((_, i) => i !== 3).map(p => [c + l + p.x, n.triforiumSpring - .55 + p.y]));
      const outline = [...upper, ...lower.reverse()];
      b.slab(outline, [foilOpening(c, n.triforiumSpring + .85, .7, .035)],
        F.at(0, 0, tw + .1), F.U3, [0, 1, 0], F.W3, .26);
    }
    if (glazedTriforium && !gabledTriforium) {
      // In the glazed bays there is no solid spandrel to carry a small
      // trefoil. Bed its lower two lobes directly on the arcade below.
      trefoilBar(b, F, c, n.triforiumSpring + .68, tw - .023, 1.112, .068);
    } else if (!glazedTriforium) {
      trefoilBar(b, F, c, n.triforiumSpring + .85, tw, .7, .05);
    }
  }
  triforiumRespond(b, F, 0, main, true);
  for (const s of [-1, 1]) triforiumRespond(b, F, s * .214, main, false);
  // Behind the triforium: the passage floor, the back wall (glazed in the
  // choir and transept) and the masonry over the passage.
  b.slab([[-hb, -.55], [hb, -.55], [hb, .55], [-hb, .55]], [], F.at(0, n.triforiumSill - .25, aisle + .55), F.U3, F.W3, [0, 1, 0], .5);
  // At the east crossing piers the two gallery backs turn a right
  // angle. Return them ahead of the corner and narrow the last window
  // to the two lights clear of the pier. A full third light here would
  // pass through the other wall and close its middle opening.
  const bottom = n.triforiumSill - .5, sill = n.triforiumSill + .2;
  const back = (a, z, w, thickness, openings) => {
    const outline = [[a, bottom], [z, bottom], [z, n.clerestorySill], [a, n.clerestorySill]];
    b.slab(outline, openings, F.at(0, 0, w), F.U3, [0, 1, 0], F.W3, thickness);
  };
  const backPane = (centre, w) => {
    const corner = Math.sign(centre) === crossingEnd;
    const c = corner ? centre - crossingEnd * .5 : centre;
    const half = corner ? .95 : unitHalf - .15, lights = corner ? 2 : 3;
    const spring = corner ? 24.65 : n.triforiumSpring, rise = corner ? .8 : n.triforiumRise - .2;
    glazing(glass, F, c, w, half, sill, spring, rise, 12, [GLASS.CHOIR, lights, 1, n.triforiumSpring - .55]);
    return opening(c, half, sill, spring, rise, 12);
  };
  if (crossingEnd) {
    const end = crossingEnd * (hb - 1.03);
    back(Math.min(0, end), Math.max(0, end), 1.18, .30, [backPane(1.75 * crossingEnd, 1.18)]);
    back(-.11, .11, 1.54, .42, []);
    const far = -hb * crossingEnd;
    back(Math.min(0, far), Math.max(0, far), aisle + 1.35, .5, [backPane(-1.75 * crossingEnd, aisle + 1.2)]);
  } else {
    back(-hb, hb, aisle + 1.35, .5, glazedTriforium ? units.map(c => backPane(c, aisle + 1.2)) : []);
  }
  const over = n.triforiumSpring + n.triforiumRise + .1;
  b.slab([[-hb, over], [hb, over], [hb, n.clerestorySill], [-hb, n.clerestorySill]], [], F.at(0, 0, aisle + .55), F.U3, [0, 1, 0], F.W3, 1.1);

  // Durand's nave: four lights, quatrefoils and an eight-lobed oculus.
  // The choir: two groups of three cusped lights, trefoils and six lobes.
  mould(b, arch(window.half, window.rise), F, 0, window.spring, main, toMain, rollProfile, .02);
  const lightCount = gabledTriforium ? 6 : 4, spacing = 2 * window.half / lightCount;
  if (gabledTriforium) {
    const level = CHOIR_LIGHTS.upper;
    choirTracery(b, F, holes.at(-1), n.clerestorySill, -.184, .204, level);
    ringBar(b, F, 0, n.clerestorySill + level.wheel, -.123, 1.378, .085, 40);
    for (let i = -2; i <= 2; i++) {
      lineBar(b, F, i * spacing, n.clerestorySill, window.spring, -.122, i ? .049 : .08);
    }
    for (const s of [-1, 1]) {
      const c = s * window.half / 2;
      archBar(b, F, arch(window.half / 2, 2.94), c, window.spring, -.122, .073);
      for (const i of [-1, 0, 1]) archBar(b, F, arch(spacing / 2, .985), c + i * spacing, window.spring, -.075, .046);
    }
  } else {
    lineBar(b, F, 0, n.clerestorySill, window.spring, 0, .1);
    for (const s of [-1, 1]) {
      const c = s * 1.375;
      archBar(b, F, arch(1.3, 2.6), c, window.spring, 0, .075);
      lineBar(b, F, c, n.clerestorySill, window.spring, 0, .06);
      for (const dir of [-1, 1]) archBar(b, F, arch(spacing / 2 - .06, 1.4), c + dir * spacing / 2, window.spring, 0, .05, 10);
      ringBar(b, F, c, window.spring + 1.85, 0, .44, .055, 24);
      foilBar(b, F, c, window.spring + 1.85, 0, .36, .04, 4, Math.PI / 4);
      ringBar(b, F, s * 2, window.spring + 2.5, 0, .27, .04, 20);
      trefoilBar(b, F, s * 2, window.spring + 2.5, 0, .21, .03);
    }
    ringBar(b, F, 0, window.spring + 3.8, 0, 1.4, .075, 40);
    foilBar(b, F, 0, window.spring + 3.8, 0, 1.25, .06, 8, Math.PI / 8);
  }
  glazing(glass, F, 0, .02, window.half, n.clerestorySill, window.spring, window.rise, 22, [glazedTriforium ? GLASS.CHOIR : GLASS.NAVE, lightCount, spacing, window.spring]);
}

// An outer wall of an aisle or a chapel between two supports, W pointing
// outside: a window over a string course, and in the aisles the blind
// trefoiled arcade of the dado under it, a stone bench at its foot.
function outerWall(b, glass, F, L, { height, sill, spring, rise, half, lights = 2, family = GLASS.MEDALLION, trefoilLights = false, paintedDado = false }) {
  const n = NAVE, hb = L / 2, inner = -n.outerWall / 2, toRoom = scale(F.W3, -1);
  b.slab([[-hb, 0], [hb, 0], [hb, height], [-hb, height]], [opening(0, half, sill, spring, rise, 18)], F.at(0, 0), F.U3, [0, 1, 0], F.W3, n.outerWall);
  mould(b, arch(half, rise), F, 0, spring, inner, toRoom, rollProfile, 0, 18);
  if (lights === 4) {
    lineBar(b, F, 0, sill, spring, .1, .08);
    for (const s of [-1, 1]) {
      const c = s * half / 2;
      lineBar(b, F, c, sill, spring, .1, .055);
      archBar(b, F, arch(half / 2 - .03, rise * .6), c, spring, .1, .065, 12);
      for (const o of [-half / 4, half / 4]) archBar(b, F, arch(half / 4 - .04, rise * .23), c + o, spring, .1, .045, 8);
    }
    for (const [c, y] of [[-half / 2, spring + rise * .39], [half / 2, spring + rise * .39], [0, spring + rise * .74]]) {
      const r = half * .31;
      if (trefoilLights) trefoilBar(b, F, c, y, .1, r * .98, .055);
      else {
        ringBar(b, F, c, y, .1, r, .06, 24);
        foilBar(b, F, c, y, .1, r * .82, .04, 6, 0);
      }
    }
  } else if (lights === 2) {
    lineBar(b, F, 0, sill, spring, .1, trefoilLights ? .048 : .07);
    for (const s of [-1, 1]) {
      if (trefoilLights) cuspedArchBar(b, F, s * half / 2, spring, .1, half / 2 - .02, rise * .37, .037);
      else archBar(b, F, arch(half / 2 - .03, rise * .5), s * half / 2, spring, .1, .06, 10);
    }
    // Seat the two lower lobes on the paired heads. The outer edges
    // of the foil reach the pointed reveal on either side.
    if (trefoilLights) trefoilBar(b, F, 0, spring + rise * .51, .1, half * .79, .044);
    else ringBar(b, F, 0, spring + rise * .62, .1, Math.min(.55, half * .3), .06, 24);
  }
  glazing(glass, F, 0, .12, half, sill, spring, rise, 18, [family, lights, 2 * half / lights, spring]);
  b.sweep(linePath(F.at(-hb, sill - .3, inner), F.at(hb, sill - .3, inner), toRoom, [0, 1, 0]), stringCourse);
  b.slab([[-hb, 0], [hb, 0], [hb, .45], [-hb, .45]], [], F.at(0, 0, inner - .22), F.U3, [0, 1, 0], F.W3, .45);
  // The chapel sills are much lower than the aisle windows. Spring the
  // cusped heads low enough to clear the projecting string course.
  const count = L < 3 ? 1 : Math.round(L / 1.2), step = (L - .6) / count;
  const head = Math.min(step * .58, .69), neck = Math.min(2.6, sill - .53 - head);
  for (let k = 0; k <= count; k++) {
    const p = F.at(-hb + .3 + step * k, 0, inner - .02);
    // The dado shafts are engaged in the wall, not floating in front of
    // it. Their omitted backs, including the widest base ring, are buried.
    const facing = Math.atan2(-F.W3[2], -F.W3[0]);
    b.painted(paintedDado ? 11 : 0, () =>
      shaft(b, p[0], p[2], .06, .45, neck, { seg: 8, a0: facing - 2, a1: facing + 2 }));
    if (k === count) break;
    const c = -hb + .3 + step * (k + .5);
    // Each of the four curves retains its endpoints at the cusps.
    b.painted(paintedDado ? 5 : 0, () =>
      bezierBar(b, F, cuspedHead(c, neck, step / 2 - .025, head), inner + .06, .05, 5));
  }
}

// An end wall of a main vessel, W pointing outside: a rose over a glazed
// band or tall lancets, a portal at the foot.
// The lower corners between the circular frame and the gallery are
// pierced too. The cut follows the underside of the rose. Mullions rise
// from the gallery axes, dividing the corner into progressively taller bays.
function roseCorners(b, F, inner, cy, r, band) {
  const base = cy - r + .04, outside = band.xs.at(-1) + band.half;
  const top = x => cy - Math.sqrt((r + .24) ** 2 - x * x);
  const edges = band.xs.filter(x => x > 2).map(x => x - band.half);
  edges.push(outside);
  while (top(edges[0]) < base + .06) edges.shift();
  const corners = [];
  for (const sign of [-1, 1]) {
    const x0 = edges[0], points = [[sign * x0, base], [sign * outside, base]];
    for (let i = 0; i <= 16; i++) {
      const x = outside + (x0 - outside) * i / 16;
      points.push([sign * x, top(x)]);
    }
    corners.push(points);
    for (let i = 1; i < edges.length; i++) {
      const l = edges[i - 1], h = edges[i], half = (h - l) / 2;
      const rise = Math.min(half * 1.45, top(l + half) - base - .04);
      const spring = Math.max(base, top(l) - .3);
      const w = inner + .15;
      lineBar(b, F, sign * l, base - .23, top(l) + .14, w, .067);
      cuspedArchBar(b, F, sign * (l + half), spring, w, half, rise, .048);
      if (top(h) - spring > 1.15) {
        lineBar(b, F, sign * (l + half), base - .25, spring + rise, w, .043);
        for (const k of [.5, 1.5]) archBar(b, F, arch(half / 2, .38), sign * (l + k * half), spring, w, .032);
        trefoilBar(b, F, sign * (h - .25), top(h - .25) - .33, w, .245, .041);
      }
    }
  }
  return corners;
}

function facade(b, glass, F, L, { roseY, roseR, lancets, family }) {
  const n = NAVE, hb = L / 2, top = derived.crown + 1.5, inner = -n.outerWall / 2, toRoom = scale(F.W3, -1);
  const { half, spring, rise, lintel, depth, trumeau } = PORTAL;
  // The transept façades have two separate glazed galleries. North has
  // ten pairs immediately below its rose; south eight. Below those are
  // five larger traceried arches aligned with the triforium.
  const bands = family === GLASS.WEST ? [{ ...lancets, kind: 'plain' }] : [
    { xs: [-4.4, -2.2, 0, 2.2, 4.4], half: .96, sill: 21.2, spring: 23.9, rise: 1.4, kind: 'lower' },
    { xs: Array.from({ length: family === GLASS.NORTH ? 10 : 8 }, (_, i) => {
      const count = family === GLASS.NORTH ? 10 : 8; return (i - (count - 1) / 2) * 11 / count;
    }), half: family === GLASS.NORTH ? .51 : .64, sill: 26.1, spring: 27.5, rise: .65, kind: 'upper' }
  ];
  const corners = family === GLASS.WEST ? [] : roseCorners(b, F, inner, roseY, roseR, bands[1]);
  const holes = [circle(0, roseY, roseR, roseSegments(roseR, roseY)), ...corners,
    ...bands.flatMap(band => band.xs.map(x => opening(x, band.half, band.sill, band.spring, band.rise, 12))),
    lancet(0, half, 0, spring, rise, 18)];
  b.slab([[-hb, 0], [hb, 0], [hb, top], [-hb, top]], holes, F.at(0, 0), F.U3, [0, 1, 0], F.W3, n.outerWall);
  rose(b, F, roseY, .1, roseR, family);
  glazeRose(glass, F, .12, roseR, roseY, family);
  // These lights share their rose's plane, identifier and atlas square.
  for (const points of corners) glass.polygon(points, [], F.at(0, 0, .12), F.U3, [0, 1, 0], F.W3);
  const rim = circlePath(F.at(0, roseY, inner), F.U3, [0, 1, 0], roseR, roseSegments(roseR, roseY));
  for (const f of rim) f.B = toRoom;
  b.sweep(rim, profile([[.075, -.28], [.075, .035], [.04, .105], [-.026, .13], [-.085, .07],
    [-.12, .04], [-.18, .09], [-.21, .13], [-.26, .1], [-.29, -.01]]));
  if (family === GLASS.WEST) {
    // On a circular frieze the second coordinate runs across the
    // moulding profile instead of vertically (negative scale).
    const previous = b.tag;
    const perimeter = 2 * (rim.length - 1) * roseR * Math.sin(Math.PI / (rim.length - 1));
    b.tag = [0, Math.round(perimeter / .34) / perimeter, -.57, -1 / .3];
    b.painted(3, () => b.sweep(rim, profile([[-.27, .035], [-.34, .11], [-.51, .11], [-.57, .035]])));
    b.tag = previous;
    ringBar(b, F, 0, roseY, inner, roseR + .59, .072, 96);
  } else {
    for (const sign of [-1, 1]) {
      for (const offset of [.28, .51]) {
        const p = F.at(sign * (roseR + offset), 0, inner);
        shaft(b, p[0], p[2], .125, 25.95, 33, { seg: 8 });
      }
    }
    for (const offset of [.28, .51]) mould(b, arch(roseR + offset, 6.83 + offset), F, 0, 33, inner, toRoom, hoodProfile);
  }
  for (const band of bands) {
    const lower = band.kind === 'lower', paired = band.kind !== 'plain';
    const lightCount = lower ? (family === GLASS.NORTH ? 3 : 4) : 2;
    const headY = lower ? (family === GLASS.NORTH ? 23.55 : 23.3) : 27.3;
    for (const x of band.xs) {
      mould(b, arch(band.half, band.rise), F, x, band.spring, inner, toRoom, rollProfile, .02, 12);
      if (paired) {
        const w = inner + .13, spacing = 2 * band.half / lightCount;
        for (let k = 1; k < lightCount; k++) {
          const axis = x - band.half + k * spacing;
          lineBar(b, F, axis, band.sill, headY, w, lower ? .055 : .045);
          if (lower && (family === GLASS.NORTH || k === 2)) {
            const p = F.at(axis, 0, w);
            shaft(b, p[0], p[2], .065, band.sill, headY, { base: false, seg: 8 });
          }
        }
        for (let k = 0; k < lightCount; k++) {
          const centre = x - band.half + (k + .5) * spacing;
          cuspedArchBar(b, F, centre, headY, w, spacing / 2 - .025,
            lower && family === GLASS.NORTH ? .7 : .35, lower ? .04 : .035);
        }
        if (lower) {
          if (family === GLASS.SOUTH) {
            for (const sign of [-1, 1]) cuspedArchBar(b, F, x + sign * band.half / 2, 23.55, w, band.half / 2 - .025, .75, .055);
            foilBar(b, F, x, 24.73, w, .4, .045, 4, Math.PI / 4);
            // At each end the gallery overlaps the masonry carrying the
            // rose archivolt: the outer two of its four lights are blind.
            if (Math.abs(x) > 4) {
              const lo = x < 0 ? x - band.half : x, hi = x < 0 ? x : x + band.half;
              b.slab([[lo, band.sill], [hi, band.sill], [hi, 25.3], [lo, 25.3]], [], F.at(0, 0, inner + .3), F.U3, [0, 1, 0], F.W3, .35);
            }
          } else {
            trefoilBar(b, F, x, 24.73, w, .37, .045);
            // Two later buttresses interrupt the northern gallery. The
            // blocked centre lights remain framed by their original bars.
            if (Math.abs(Math.abs(x) - 2.2) < .01) b.slab([[x - .33, band.sill], [x + .33, band.sill], [x + .33, 26.1], [x - .33, 26.1]], [], F.at(0, 0, inner + .3), F.U3, [0, 1, 0], F.W3, .35);
          }
          for (const sign of [-1, 1]) {
            const dy = 1.55, width = band.half + .12;
            const normal = unit([sign * F.U3[0] * dy, width, sign * F.U3[2] * dy]);
            b.sweep(linePath(F.at(x + sign * width, 24, inner - .045), F.at(x, 25.55, inner - .045), normal, F.W3), barProfile(.065, 24));
          }
        } else trefoilBar(b, F, x, 27.85, w, .21, .03);
      }
      glazing(glass, F, x, .12, band.half, band.sill, band.spring, band.rise, 12,
        [paired ? GLASS.AXIAL : GLASS.CHOIR, paired ? lightCount : 1, paired ? 2 * band.half / lightCount : 2 * band.half, paired ? headY : band.spring]);
    }
    b.sweep(linePath(F.at(-hb, band.sill - .3, inner), F.at(hb, band.sill - .3, inner), toRoom, [0, 1, 0]), stringCourse);
  }
  if (family === GLASS.WEST) {
    // Iliff's west nave photograph shows a separate cusped gallery
    // behind the organ pavilions, lit by the wider openings beyond.
    const step = 1.04, w = inner - .23, spring = 24.74, sill = 21.48;
    b.slab([[-hb, 0], [hb, 0], [hb, .24], [-hb, .24]], [], F.at(0, sill - .24, w), F.U3, [0, 1, 0], F.W3, .62);
    for (let i = -6; i <= 6; i++) {
      const [x, , z] = F.at(i * step, 0, w);
      shaft(b, x, z, .088, sill, spring, { seg: 10 });
      if (i === 6) break;
      const cx = (i + .5) * step;
      cuspedArchBar(b, F, cx, spring, w, step / 2 - .035, .72, .055);
      archBar(b, F, arch(step / 2, .93), cx, spring, w, .06, 6);
    }
    b.sweep(linePath(F.at(-hb, 25.76, w), F.at(hb, 25.76, w), toRoom, [0, 1, 0]), stringCourse);
  }
  // The interior faces differ substantially from the exterior portals:
  // north has a glazed spider tympanum and a crucifix above it, south a
  // small sculpted stone gable, west plain masonry above the oak doors.
  const portal = arch(half, rise), plane = inner + depth, wallFace = inner - .025;
  if (family !== GLASS.WEST) {
    const centres = family === GLASS.NORTH ? [-4.65, 4.65] : [-4.65, -1.55, 1.55, 4.65];
    for (const c of centres) {
      archBar(b, F, arch(1.35, 3.3), c, 15.5, wallFace, .065, 16);
      for (const x of [c - 1.35, c, c + 1.35]) {
        const y0 = family === GLASS.SOUTH && Math.abs(x) < half + .32
          ? 10.65 - Math.abs(x) / (half + .32) * 4.1 : 2.7;
        lineBar(b, F, x, y0, 15.5, wallFace, .065);
      }
      for (const x of [c - .67, c + .67]) {
        cuspedArchBar(b, F, x, 15.5, wallFace, .63, .8, .05);
        trefoilBar(b, F, x, 16.7, wallFace, .57, .05);
      }
      foilBar(b, F, c, 18, wallFace, .68, .05, 4, Math.PI / 4);
    }
  }
  mould(b, portal, F, 0, spring, inner, toRoom, rollProfile);
  if (family !== GLASS.WEST) mould(b, portal, F, 0, spring, inner, toRoom, hoodProfile, .28);
  const room = Math.atan2(toRoom[2], toRoom[0]);
  for (const s of [-1, 1]) {
    const p = F.at(s * half, 0, inner);
    shaft(b, p[0], p[2], .1, 0, spring, { seg: 12, a0: room - Math.PI / 2, a1: room + Math.PI / 2 });
  }
  const head = lintel + .25;
  b.slab([[-half, lintel], [half, lintel], [half, head], [-half, head]], [], F.at(0, 0, plane), F.U3, [0, 1, 0], F.W3, .3);
  if (family === GLASS.NORTH) {
    glazing(glass, F, 0, plane, half, head, spring, rise, 18, [GLASS.NAVE, 1, 2 * half, spring]);
    const w = plane - .1;
    trefoilBar(b, F, 0, 7.6, w, .3, .065);
    for (const [x, y] of [[-1.25, 7.75], [1.25, 7.75], [0, 6.5]]) trefoilBar(b, F, x, y, w, .63, .07);
    for (const [x, y] of [[0, 9.6], [-2.2, 6.05], [2.2, 6.05]]) {
      const dx = x, dy = y - 7.6, len = Math.hypot(dx, dy), normal = [dy / len * F.U3[0], -dx / len, dy / len * F.U3[2]];
      for (const offset of [-.14, .14]) {
        const ox = dy / len * offset, oy = -dx / len * offset;
        b.sweep(linePath(F.at(ox + dx * .14, 7.6 + oy + dy * .14, w), F.at(ox + dx * .88, 7.6 + oy + dy * .88, w), normal, F.W3), barProfile(.045, 6));
      }
    }
    for (const [x, y, r] of [[0, 9.7, .24], [-2.2, 6.35, .23], [2.2, 6.35, .23], [-.55, 8.85, .25], [.55, 8.85, .25]]) trefoilBar(b, F, x, y, w, r, .045);
  } else {
    b.slab(lancet(0, half, head, spring, rise, 18), [], F.at(0, 0, plane), F.U3, [0, 1, 0], F.W3, .3);
    // The doors' opaque rectangular backing is masked by these masonry
    // spandrels, so the shallow west and trefoiled south heads cannot leak.
    for (const s of [-1, 1]) {
      const cx = s * half / 2, a = half / 2 - .04, h = family === GLASS.SOUTH ? .6 : .35, ys = lintel - h;
      const headCurve = family === GLASS.SOUTH ? cuspedHead(cx, ys, a, h)
        : [[[cx - a, ys], [cx - a / 3, ys + 4 * h / 3], [cx + a / 3, ys + 4 * h / 3], [cx + a, ys]]];
      const outline = headCurve.flatMap(([A, B, C, D]) => Array.from({ length: 7 }, (_, j) => {
          const t = j / 6, q = 1 - t;
          return [0, 1].map(k => q ** 3 * A[k] + 3 * q * q * t * B[k] + 3 * q * t * t * C[k] + t ** 3 * D[k]);
        }));
      outline.push([cx + a, lintel + .02], [cx - a, lintel + .02]);
      b.slab(outline, [], F.at(0, 0, plane - .12), F.U3, [0, 1, 0], F.W3, .16);
      bezierBar(b, F, headCurve, plane - .21, .075, 6);
    }
    if (family === GLASS.SOUTH) {
      const p = F.at(0, 0, plane);
      shaft(b, p[0], p[2], trumeau, 0, lintel, { seg: 12 });
      for (const [x, y, r] of [[-1.3, 6.85, .82], [1.3, 6.85, .82], [0, 8.05, .96]]) trefoilBar(b, F, x, y, plane - .2, r, .065);
      for (const s of [-1, 1]) bezierBar(b, F, [[[s * (half + .32), spring - .05], [s * (half + .32) * 2 / 3, 7.8], [s * (half + .32) / 3, 9.2], [0, 10.55]]], inner - .12, .12, 1);
      trefoilBar(b, F, 0, 9.8, inner - .13, .24, .04);
    }
  }
}

export const LABYRINTH = { radius: 6.07 }; // 12.14 m across the flats of the octagon

export function buildCathedral({ Builder = MeshBuilder } = {}) {
  const n = NAVE, d = derived;
  // Stone in chunks, one module of z by thirds of x, for culling.
  const chunks = new Map();
  const at = (x, z) => {
    // The east crossing and the hemicycle have enough tracery to
    // exceed 16-bit indices. Split just these two bays on the axis.
    const bay = Math.floor(z / M);
    const split = bay === 2 || bay === 2 + n.choirBays;
    const section = x < -2.5 * M ? 'w' : x > 2.5 * M ? 'e' : split && x < 0 ? 'left' : 'c';
    const key = `${bay}:${section}`;
    if (!chunks.has(key)) chunks.set(key, new Builder());
    return chunks.get(key);
  };
  const floor = new MeshBuilder(), glass = new MeshBuilder(), planks = new MeshBuilder(), panels = new MeshBuilder();
  const piers = [], walkable = [];

  // The floor, in pieces that meet edge to edge: nave and aisles, transept,
  // choir, the hemicycle and ambulatory (the chapels add their own below).
  const pave = pts => floor.polygon(pts, [], [0, 0, 0], [1, 0, 0], [0, 0, 1], [0, 1, 0]);
  const rect = (x0, z0, x1, z1) => pave([[x0, z0], [x1, z0], [x1, z1], [x0, z1]]);
  rect(-2 * M, d.z0, 2 * M, -M);
  rect(-4 * M, -M, 4 * M, 3 * M);
  rect(-3 * M, 3 * M, 3 * M, d.choirEnd);

  // Supports at the nodes of the grid, by the cells round them: a pilier
  // cantonné between a main vessel and its aisle, a crossing pier where
  // three main vessels meet, a lighter pier between two aisles, a respond
  // against a wall. Nodes on the axis of a vessel stand in its open floor.
  for (let i = -4; i <= 4; i++) for (let j = -7; j <= 6; j++) {
    if (i === 0 || j === 1 || (j === 6 && Math.abs(i) <= 2)) continue;
    const x = i * M, z = j * M;
    const around = [[i - 1, j - 1], [i, j - 1], [i - 1, j], [i, j]].map(([a, c]) => ({ t: cell(a, c), x: a * M + M / 2 - x, z: c * M + M / 2 - z }));
    const H = around.filter(c => c.t === 'H'), L = around.filter(c => c.t === 'L'), out = around.filter(c => c.t === '.');
    const b = at(x, z);
    if (H.length === 3) { crossingPier(b, x, z); piers.push([x, z, 1.7]); }
    else if (H.length === 2 && L.length === 2) {
      const v = unit([H[0].x + H[1].x, H[0].z + H[1].z]);
      pierCantonne(b, x, z, v);
      piers.push([x, z, 1.3]);
    } else if (L.length === 4) {
      aislePier(b, x, z);
      piers.push([x, z, 1.0]);
    } else if (out.length && out.length < 4) {
      const inside = around.filter(c => c.t !== '.'), v = unit([inside.reduce((s, c) => s + c.x, 0), inside.reduce((s, c) => s + c.z, 0)]);
      // On a straight wall the drum stands on its face, half a thickness
      // from the node, and half of it shows; in a corner of the room on the
      // corner of the two faces, a quarter showing. Where the walls turn a
      // corner into the room it fills the notch between their ends.
      const half = n.outerWall / 2, corner = inside.length === 1, straight = inside.length === 2;
      respond(b, x, z, v, H.length ? n.vaultSpring : n.aisleSpring,
        straight ? { face: half, arc: Math.PI / 2 + .1 } : corner ? { face: half * Math.SQRT2, arc: Math.PI / 4 + .1 } : {});
      piers.push([x, z, .9]);
    }
  }

  // Walls on the cell edges: the elevation between a main vessel and its
  // aisle (W towards the aisle), an outer wall between an aisle and the
  // outside (W outwards). End walls of main vessels are the façades below.
  const edge = (P, Q, a, c) => {
    const ta = cell(...a), tc = cell(...c);
    if (ta === tc) return;
    const U = [(Q[0] - P[0]) / M, (Q[1] - P[1]) / M], mid = lerp2(P, Q, .5), nrm = [-U[1], U[0]];
    const centreC = [c[0] * M + M / 2 - mid[0], c[1] * M + M / 2 - mid[1]];
    const toC = nrm[0] * centreC[0] + nrm[1] * centreC[1] > 0 ? nrm : [-nrm[0], -nrm[1]], toA = [-toC[0], -toC[1]];
    const b = at(mid[0], mid[1]);
    // These former exterior aisle walls became chapel mouths after 1290.
    if (P[0] === Q[0] && Math.abs(P[0]) === 2 * M && (hasNaveChapel(Math.sign(P[0]), a[1]) || (P[0] < 0 && a[1] === -7))) return;
    // The chapels' eastern divider closes the adjoining transept aisle;
    // a glazed exterior wall here would shine into another interior room.
    if (P[1] === -M && Q[1] === -M && (a[0] === 2 || a[0] === -3)) return;
    if (ta + tc === 'HL' || ta + tc === 'LH') {
      const atPier = ([x, z]) => Math.abs(x) === M && z === 2 * M;
      elevation(b, glass, frame(mid, U, ta === 'L' ? toA : toC), M, {
        glazedTriforium: mid[1] > 0, gabledTriforium: mid[1] > 2 * M,
        crossingEnd: atPier(P) ? -1 : atPier(Q) ? 1 : 0
      });
    } else if (ta + tc === 'L.' || ta + tc === '.L') outerWall(b, glass, frame(mid, U, ta === '.' ? toA : toC), M, { height: d.aisleCrown + 1.5, sill: 6.8, spring: 13.6, rise: 3.6, half: 2.1, lights: mid[1] > 2 * M ? 4 : 2, family: mid[1] > 2 * M ? GLASS.CHOIR : GLASS.NAVE });
  };
  for (let i = -4; i <= 4; i++) for (let j = -7; j <= 5; j++) edge([i * M, j * M], [i * M, (j + 1) * M], [i - 1, j], [i, j]);
  for (let i = -4; i <= 3; i++) for (let j = -7; j <= 6; j++) {
    if (j === 6 && i >= -2 && i <= 1) continue; // into the apse and the ambulatory
    edge([i * M, j * M], [(i + 1) * M, j * M], [i, j - 1], [i, j]);
  }
  const [west, ...transepts] = PORTALS;
  facade(at(...west.O), glass, frame(west.O, west.U, west.W), 2 * M, { family: GLASS.WEST, roseY: 31.5, roseR: 5.4, lancets: { xs: [-4.4, -2.2, 0, 2.2, 4.4], half: .7, sill: 21.6, spring: 24.4, rise: 1.3 } });
  for (const end of transepts) facade(at(...end.O), glass, frame(end.O, end.U, end.W), 2 * M, { family: end.O[0] > 0 ? GLASS.NORTH : GLASS.SOUTH, roseY: 34, roseR: 5.7 });

  // Main-vessel vaults. Sides against a wall spring from its face and carry
  // a wall rib; between bays a transverse rib, drawn by one bay of the two.
  const ribT = draw => ({ inset: 0, rise: n.vaultRise - .3, rib: draw ? 'transverse' : null });
  const ribW = { inset: n.wall / 2, rise: 10.6, rib: 'wall' }, ribF = { inset: n.outerWall / 2, rise: 10.6, rib: 'wall' };
  const highVault = (x0, z0, x1, z1, [S, E, N, W], { fine = false, crossingSide = -1 } = {}) => {
    const corners = [[x0 + W.inset, z0 + S.inset], [x1 - E.inset, z0 + S.inset], [x1 - E.inset, z1 - N.inset], [x0 + W.inset, z1 - N.inset]];
    // At the crossing the side walls finish inside its broad piers. Let
    // the adjoining shell reach the same springing points as the crossing,
    // instead of leaving a crescent between two different-width arches.
    if (crossingSide === 0) { corners[0][0] = x0; corners[1][0] = x1; }
    if (crossingSide === 1) { corners[1][1] = z0; corners[2][1] = z1; }
    if (crossingSide === 2) { corners[2][0] = x1; corners[3][0] = x0; }
    if (crossingSide === 3) { corners[3][1] = z1; corners[0][1] = z0; }
    return vault(at((x0 + x1) / 2, (z0 + z1) / 2), {
      corners, boss: [(x0 + x1) / 2, (z0 + z1) / 2], ys: n.vaultSpring, crown: d.crown, sides: [S, E, N, W], fine
    });
  };
  for (let j = -7; j <= 5; j++) {
    if (j === 0 || j === 1) continue;
    const south = j === -7 ? ribF : ribT(j !== 2), north = { ...ribT(j === 5), halfEdges: j === 5 };
    highVault(-M, j * M, M, (j + 1) * M, [south, ribW, north, ribW], { crossingSide: j === -1 ? 2 : j === 2 ? 0 : -1 });
  }
  for (const s of [-1, 1]) for (let k = 1; k <= 3; k++) {
    const x0 = Math.min(s * k * M, s * (k + 1) * M), x1 = x0 + M;
    const inward = ribT(k > 1), outward = k === 3 ? ribF : ribT(false);
    highVault(x0, 0, x1, 2 * M, s > 0 ? [ribW, outward, ribW, inward] : [ribW, inward, ribW, outward], { crossingSide: k === 1 ? (s > 0 ? 3 : 1) : -1 });
  }
  // The crossing: quadripartite with tiercerons and liernes, a star, and
  // small bosses where they meet.
  const webs = highVault(-M, 0, M, 2 * M, [ribT(true), ribT(true), ribT(true), ribT(true)], { fine: true });
  const cb = at(0, M);
  for (const S of webs) {
    surfaceRib(cb, S, t => [t * .5, t * .62]);
    surfaceRib(cb, S, t => [1 - t * .5, t * .62]);
    surfaceRib(cb, S, t => [.5 - t * .5, .62 + t * .2]);
    surfaceRib(cb, S, t => [.5 + t * .5, .62 + t * .2]);
    const p = S(.5, .62);
    cb.painted(1, () => cb.lathe([[0, p[1] - .3], [.16, p[1] - .26], [.22, p[1] - .14], [.24, p[1] + .05]], p[0], p[2], arcSegments(.24, Math.PI * 2, p[1] - .3, 16, 6)));
  }

  // Aisle vaults: square bays. Transverse ribs drawn by the bay to the
  // south and to the west of each.
  const inset = (i, j, di, dj) => {
    const t = cell(i, j), o = cell(i + di, j + dj);
    if (dj === 0 && ((i === 1 && di === 1) || (i === -2 && di === -1)) && hasNaveChapel(Math.sign(di), j)) return 0;
    return t === o ? 0 : o === 'H' ? n.wall / 2 : n.outerWall / 2;
  };
  for (let i = -4; i <= 3; i++) for (let j = -7; j <= 5; j++) {
    if (cell(i, j) !== 'L') continue;
    const x0 = i * M, z0 = j * M, x1 = x0 + M, z1 = z0 + M, intoApse = j === 5 && (i === -2 || i === 1);
    const w = inset(i, j, -1, 0), e = inset(i, j, 1, 0), s = inset(i, j, 0, -1), nn = intoApse ? 0 : inset(i, j, 0, 1);
    const same = [cell(i, j - 1) === 'L', cell(i + 1, j) === 'L', cell(i, j + 1) === 'L' || intoApse, cell(i - 1, j) === 'L'];
    if (i === 1 && hasNaveChapel(1, j)) same[1] = true;
    if (i === -2 && hasNaveChapel(-1, j)) same[3] = true;
    const draw = [true, !same[1], !same[2] && !intoApse, true];
    // The aisle webs need to clear the heads of the arcade openings.
    // A lower crown leaves a slot to the roof along the soffit of each arch.
    const neighbours = [cell(i, j - 1), cell(i + 1, j), cell(i, j + 1), cell(i - 1, j)];
    const sides = same.map((sm, k) => ({ rise: neighbours[k] === 'H' ? n.arcadeRise + .22 : sm ? n.aisleRise - .3 : n.aisleRise - .9, rib: draw[k] ? (sm ? 'transverse' : 'wall') : null }));
    vault(at(x0 + M / 2, z0 + M / 2), { corners: [[x0 + w, z0 + s], [x1 - e, z0 + s], [x1 - e, z1 - nn], [x0 + w, z1 - nn]], sides, boss: [x0 + M / 2, z0 + M / 2], ys: n.aisleSpring, crown: d.aisleCrown });
  }

  // The southwest bay is the Saint-Christophe porch, with Saint-Lambert
  // above it, not a twelfth nave chapel. The west-nave panorama shows a
  // low dark timber entrance at this position.
  {
    const x0 = -3 * M, x1 = -2 * M, z0 = -7 * M, z1 = -6 * M, zc = (z0 + z1) / 2, b = at((x0 + x1) / 2, zc);
    rect(x0, z0, x1, z1);
    const F = frame([x1, zc], [0, 1], [-1, 0]), top = d.aisleCrown + 1.5;
    b.slab([[-M / 2, 0], [M / 2, 0], [M / 2, top], [-M / 2, top]], [[[-1.1, 0], [1.1, 0], [1.1, 3.8], [-1.1, 3.8]]], F.at(0, 0), F.U3, [0, 1, 0], F.W3, n.outerWall);
    planks.slab([[-1.1, 0], [1.1, 0], [1.1, 3.8], [-1.1, 3.8]], [], F.at(0, 0, -.4), F.U3, [0, 1, 0], F.W3, .16);
    bezierBar(planks, F, [[[-1.25, 3.8], [-.5, 4.3], [.5, 4.3], [1.25, 3.8]]], -.85, .13, 10);
    b.prism([[x0 - .75, z0], [x0 + .75, z0], [x0 + .75, z1], [x0 - .75, z1]], 0, top);
    b.prism([[x0, z0 - .75], [x1, z0 - .75], [x1, z0 + .75], [x0, z0 + .75]], 0, top);
    b.prism([[x0, z0], [x1, z0], [x1, z1], [x0, z1]], top - .3, top);
  }

  // Nave chapels occupy the spaces between the original buttresses. The
  // aisle mouth is shared exactly with its neighboring vault; divider
  // walls thicken towards the outer wall as in Durand's measured plan.
  for (const sign of [-1, 1]) {
    const bays = sign > 0 ? NAVE_CHAPELS.north : NAVE_CHAPELS.south;
    const xm = sign * 2 * M, xo = sign * (2 * M + NAVE_CHAPELS.depth), outer = xo - sign * n.outerWall / 2;
    for (const j of bays) {
      const z0 = j * M, z1 = (j + 1) * M, zc = (z0 + z1) / 2, F = frame([xm, zc], [0, 1], [sign, 0]), b = at((xm + xo) / 2, zc);
      rect(Math.min(xm, xo), z0, Math.max(xm, xo), z1);
      const mouthHalf = M / 2 - .65, mouthRise = n.aisleRise - .3;
      b.slab([[-M / 2, 0], [M / 2, 0], [M / 2, d.aisleCrown + 1.5], [-M / 2, d.aisleCrown + 1.5]], [opening(0, mouthHalf, 0, n.aisleSpring, mouthRise, 18)], F.at(0, 0), F.U3, [0, 1, 0], F.W3, n.outerWall);
      for (const side of [-1, 1]) mould(b, arch(mouthHalf, mouthRise), F, 0, n.aisleSpring, side * n.outerWall / 2, scale(F.W3, side), rollProfile, 0, 18);
      outerWall(b, glass, frame([xo, zc], [0, 1], [sign, 0]), M, { height: d.aisleCrown + 1.5, sill: 3.2, spring: 13.3, rise: 4.6, half: 2.3, lights: 4, family: GLASS.NAVE_CHAPEL, trefoilLights: true });
      const zs = z0 + (j === -7 ? n.outerWall / 2 : 0), zn = z1;
      const corners = sign > 0
        ? [[xm, zs], [outer, z0 + n.outerWall / 2], [outer, z1 - n.outerWall / 2], [xm, zn]]
        : [[outer, z0 + n.outerWall / 2], [xm, zs], [xm, zn], [outer, z1 - n.outerWall / 2]];
      const mouth = sign > 0 ? 3 : 1;
      const sides = corners.map((_, k) => ({ rise: k === mouth ? mouthRise : n.aisleRise - .9, rib: k === mouth ? (sign > 0 ? 'transverse' : null) : 'wall' }));
      // A quarter shaft at each rear junction, with a half shaft at
      // each return of the chapel mouth. Trim their backs at the walls.
      for (const side of [-1, 1]) {
        const z = zc + side * (M - n.outerWall) / 2;
        const angle = Math.atan2(-side, -sign);
        shaft(b, outer, z, .2, 0, n.aisleSpring, { seg: 16, a0: angle - Math.PI / 4, a1: angle + Math.PI / 4 });
        const inward = -side * Math.PI / 2;
        shaft(b, xm + sign * n.outerWall / 2, z, .15, 0, n.aisleSpring,
          { seg: 12, a0: inward - Math.PI / 2, a1: inward + Math.PI / 2 });
      }
      vault(b, { corners, boss: [(xm + outer) / 2, zc], ys: n.aisleSpring, crown: d.aisleCrown, sides });
      walkable.push({ rect: [Math.min(xm - sign * 1.3, outer + sign * -.4), z0 + 1.2, Math.max(xm - sign * 1.3, outer + sign * -.4), z1 - 1.2] });
    }
    for (let j = bays[0]; j <= bays.at(-1) + 1; j++) {
      const z = j * M, b = at((xm + xo) / 2, z);
      b.prism([[xm, z - n.outerWall / 2], [xo, z - n.outerWall / 2], [xo, z + n.outerWall / 2], [xm, z + n.outerWall / 2]], 0, d.aisleCrown + 1.5);
      respond(b, xo, z, [-sign, 0], n.aisleSpring, { face: n.outerWall / 2, arc: Math.PI / 2, footingOnly: true });
      respond(b, xm, z, [sign, 0], n.aisleSpring, { face: n.outerWall / 2, arc: Math.PI / 2, footingOnly: true });
      piers.push([xo, z, .9]);
    }
  }

  // The apse: seven sides on a semicircle of one module round (0, 6M); the
  // ambulatory round it; the radiating chapels beyond.
  const [ax, az] = d.apse, sides = n.apseSides;
  const ring = (r, k) => { const t = Math.PI * k / sides; return [ax + Math.cos(t) * r, az + Math.sin(t) * r]; };
  for (let k = 0; k <= sides; k++) {
    const [x, z] = ring(M, k), v = unit([ax - x, az - z]);
    const chord = k === 0 || k === sides;
    pierCantonne(at(x, z), x, z, v, k);
    piers.push([x, z, chord ? 1.3 : 1.1]);
  }
  for (let k = 0; k < sides; k++) {
    const P = ring(M, k), Q = ring(M, k + 1), mid = lerp2(P, Q, .5), L = Math.hypot(Q[0] - P[0], Q[1] - P[1]);
    elevation(at(mid[0], mid[1]), glass, frame(mid, [(Q[0] - P[0]) / L, (Q[1] - P[1]) / L], unit([mid[0] - ax, mid[1] - az])), L, { glazedTriforium: true, gabledTriforium: true, axialGlass: k === Math.floor(sides / 2) });
  }
  vault(at(ax, az + M / 2), {
    corners: Array.from({ length: sides + 1 }, (_, k) => ring(M - n.wall / 2, k)), boss: [ax, az], ys: n.vaultSpring, crown: d.crown - .3,
    sides: [...Array.from({ length: sides }, () => ({ rise: 11.1, rib: 'apse' })), { open: true }], noRib: [0, sides]
  });
  for (let k = 0; k <= sides; k++) {
    const [x, z] = ring(2 * M, k), v = unit([ax - x, az - z]);
    if (k === 0 || k === sides) aislePier(at(x, z), x, z);
    else respond(at(x, z), x, z, v, n.aisleSpring);
    piers.push([x, z, 1.0]);
  }
  // Chapel mouths are open: the outer springing is on the pier axes,
  // not inset as though there were a wall across each opening.
  const ambInner = M + n.wall / 2, ambOuter = 2 * M;
  const chapelMouthRise = n.chapelSpring + n.chapelRise - .4 - n.aisleSpring;
  pave([[2 * M, az], ...Array.from({ length: sides - 1 }, (_, k) => ring(2 * M, k + 1)), [-2 * M, az]]);
  for (let k = 0; k < sides; k++) {
    const a = ring(ambInner, k), b2 = ring(ambInner, k + 1), c = ring(ambOuter, k + 1), e = ring(ambOuter, k), boss = ring(1.5 * M, k + .5);
    vault(at(boss[0], boss[1]), {
      corners: [a, b2, c, e], boss, ys: n.aisleSpring, crown: d.aisleCrown,
      sides: [{ rise: 4.6, rib: 'wall' }, { rise: n.aisleRise - .3, rib: k === sides - 1 ? 'ambulatory' : null }, { rise: chapelMouthRise, rib: 'transverse' }, { rise: n.aisleRise - .3, rib: 'ambulatory' }]
    });
    // Five window bays face the ambulatory, with a window on axis above
    // the altar. The Lady chapel adds a full straight bay at the mouth.
    const P = ring(2 * M, k), Q = ring(2 * M, k + 1), mid = lerp2(P, Q, .5), half = Math.hypot(Q[0] - P[0], Q[1] - P[1]) / 2;
    const o = unit([mid[0] - ax, mid[1] - az]), along = [(Q[0] - P[0]) / (2 * half), (Q[1] - P[1]) / (2 * half)];
    const deep = k === 3 ? 6.5 : 0, R = half * (deep ? 1 : 1.05), push = deep + .4, centre = [mid[0] + o[0] * push, mid[1] + o[1] * push];
    const outline = [P];
    const facets = 5;
    for (let m = 0; m <= facets; m++) {
      const t = -Math.PI / 2 + Math.PI * m / facets, ct = Math.cos(t), st = Math.sin(t);
      outline.push([centre[0] + (o[0] * ct + along[0] * st) * R, centre[1] + (o[1] * ct + along[1] * st) * R]);
    }
    outline.push(Q);
    for (let m = 0; m + 1 < outline.length; m++) {
      const A = outline[m], B = outline[m + 1], L = Math.hypot(B[0] - A[0], B[1] - A[1]);
      const U = [(B[0] - A[0]) / L, (B[1] - A[1]) / L], mm = lerp2(A, B, .5), away = [mm[0] - centre[0], mm[1] - centre[1]];
      const nrm = [U[1], -U[0]], out = nrm[0] * away[0] + nrm[1] * away[1] > 0 ? nrm : [-nrm[0], -nrm[1]];
      const F = frame(mm, U, out), b = at(...mm), height = n.chapelSpring + n.chapelRise + 1.5;
      if (L < .5) {
        // Close the narrow return behind the pier at a short chapel mouth.
        b.slab([[-L / 2, 0], [L / 2, 0], [L / 2, height], [-L / 2, height]], [],
          F.at(0, 0), F.U3, [0, 1, 0], F.W3, n.outerWall);
      } else {
        const long = L > 3.2;
        outerWall(b, glass, F, L, { height, sill: 4.2, spring: 14, rise: 2.35,
          half: long ? 2.26 : L / 2 - .36, lights: long ? 4 : 2, trefoilLights: true, paintedDado: !!deep });
      }
    }
    const inner = outline.slice(1, -1).map(p => lerp2(p, centre, n.outerWall / 2 / Math.hypot(p[0] - centre[0], p[1] - centre[1])));
    // Slender responds carry each fan rib to the floor at a fold of
    // the polygon. Their backs are concealed between the two wall faces.
    for (const [x, z] of inner) {
      const face = Math.atan2(centre[1] - z, centre[0] - x);
      const b = at(x, z);
      b.painted(deep ? 7 : 0, () =>
        shaft(b, x, z, .137, 0, n.chapelSpring, { seg: 14, a0: face - 2, a1: face + 2 }));
    }
    if (deep) {
      // The Lady chapel has a straight bay before its polygonal apse.
      // Fanning the entire extension to one distant boss makes its long,
      // low circular ribs overshoot the crown and fold back down.
      const chordRise = n.aisleRise - .3;
      vault(at(...lerp2(mid, centre, .5)), {
        corners: [P, Q, inner.at(-1), inner[0]], boss: lerp2(mid, centre, .5), ys: n.aisleSpring, crown: d.aisleCrown,
        sides: [{ rise: chapelMouthRise, rib: null }, { rise: 3.4, rib: 'wall' }, { rise: chordRise, rib: 'transverse', halfEdges: true }, { rise: 3.4, rib: 'wall' }]
      });
      vault(at(centre[0], centre[1]), {
        // The axial half-vault has star-strewn blue webs behind pale ribs.
        corners: inner, boss: centre, ys: n.aisleSpring, crown: n.aisleSpring + chordRise, webPaint: 2,
        sides: [...inner.slice(1).map(() => ({ rise: 3.4, rib: 'wall' })), { open: true }], noRib: [0, inner.length - 1]
      });
      walkable.push({ rect: [Math.min(P[0], Q[0]) + .9, mid[1] - 1.2, Math.max(P[0], Q[0]) - .9, centre[1]] });
    } else {
      vault(at(centre[0], centre[1]), {
        corners: [P, ...inner, Q], boss: centre, ys: n.chapelSpring, crown: n.chapelSpring + n.chapelRise,
        sides: [...[P, ...inner].map(() => ({ rise: 3.4, rib: 'wall' })), { rise: chapelMouthRise, rib: null }]
      });
    }
    pave(outline);
    walkable.push({ circle: [centre[0], centre[1], R - .9] });
  }

  // The choir stalls (the rest of the furniture is in furnishings.js).
  buildChoirDetails({ at, planks, panels, M });

  walkable.push(
    { rect: [-2 * M + 1.2, d.z0 + 1.2, 2 * M - 1.2, 0] },
    { rect: [-4 * M + 1.2, -M + 1.2, 4 * M - 1.2, 3 * M - 1.2] },
    { rect: [-3 * M + 1.2, 2 * M, 3 * M - 1.2, d.choirEnd] },
    { ring: [ax, az, 2 * M - 1.2] }
  );
  return {
    stone: [...chunks.values()].filter(b => b.index.length).map(stoneGeometry),
    floor: floor.geometry(), glass: glassGeometry(glass), planks: planks.geometry(), panels: panels.geometry(),
    piers, walkable
  };
}
