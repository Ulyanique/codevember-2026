import { profile } from './geometry.js';

// Four lights in each hemicycle bay. Heights relative to the sill
// register the stone tracery and the baked glass on the same axes.
export const APSE_LIGHTS = {
  half: 1.1,
  gallery: { count: 4, spacing: .55, head: 2.22, rise: .56, foil: 3.19, radius: .453 },
  upper: { count: 4, spacing: .55, head: 6.50, rise: .66, foil: 7.57, radius: .446, wheel: 9.02, wheelRadius: .82, crown: 10.265 }
};

// In the straight choir the two triforium arcades have independent
// frames. One opening spans both groups in the clerestory.
export const CHOIR_LIGHTS = {
  gallery: { count: 3, spacing: 1, head: 1.85, rise: .70, foil: 3.13, radius: .97 },
  upper: { count: 6, spacing: 5.5 / 6, head: 8, rise: .91, foil: 9.78, radius: .946, wheel: 11.76, wheelRadius: 1.25 }
};

// End each lobe at the outer intersection of adjacent circles so the
// cusps form a single continuous opening. Walk the holes clockwise.
function foil(x, y, r, lobes, count = lobes === 3 ? 10 : 8) {
  const angle = Math.PI / lobes, d = r * (lobes === 3 ? .505 : .64);
  const halfArc = angle + Math.asin(d * Math.sin(angle) / (r - d));
  const points = [];
  for (let k = 0; k < lobes; k++) {
    const a = (lobes === 3 ? Math.PI / 2 : 0) + 2 * angle * k;
    for (let j = 0; j < count; j++) {
      const t = a + halfArc * (2 * j / count - 1);
      points.push([x + d * Math.cos(a) + (r - d) * Math.cos(t),
        y + d * Math.sin(a) + (r - d) * Math.sin(t)]);
    }
  }
  return points.reverse();
}

// The apse wheel has a separate eye, six pointed petals and six
// triangular lights between their tips. Radii are fractions of the rim.
function apseWheel(y, r) {
  const rotate = (a, [v, u]) => [
    r * (v * Math.cos(a) - u * Math.sin(a)),
    y + r * (v * Math.sin(a) + u * Math.cos(a))
  ];
  const holes = [Array.from({ length: 16 }, (_, i) => rotate(-i * Math.PI / 8, [.302, 0]))];
  const side = [[.417, .143], [.533, .218], [.655, .198], [.70, .122], [.835, .145], [.949, .088]];
  const petal = [[.342, 0], ...side, [1.008, 0], ...side.slice().reverse().map(([v, u]) => [v, -u])];
  const wedge = [[.645, 0], [.952, .24], [1, 0], [.952, -.24]];
  for (let k = 0; k < 6; k++) {
    const a = k * Math.PI / 3;
    holes.push(petal.map(p => rotate(a, p)), wedge.map(p => rotate(a + Math.PI / 6, p)));
  }
  return holes;
}

function lancet(x, bottom, spring, rise, half) {
  const side = [[1, 0], [.96, .21], [.79, .37], [.55, .46], [.34, .47],
    [.48, .61], [.44, .75], [.27, .88]];
  return [[x + half, bottom], [x - half, bottom],
    ...side.map(([u, v]) => [x - half * u, spring + rise * v]),
    [x, spring + rise],
    ...side.reverse().map(([u, v]) => [x + half * u, spring + rise * v])];
}

// A single pierced face, a bevel and a deep reveal. The reveals end at
// the glass or the dark passage. Mitre the bevels at the sharp cusps.
export function choirTracery(b, F, outline, sill, w, depth, level, centre = 0) {
  const { count, spacing, head, rise, wheel, wheelRadius } = level;
  const holes = [], groups = count === 3 ? [centre] : [-spacing * count / 4, spacing * count / 4];
  for (let i = 0; i < count; i++) {
    const x = centre + (i - (count - 1) / 2) * spacing;
    const half = spacing / 2 - (count === 4 ? .045 : .062);
    holes.push(lancet(x, sill + .045, sill + head, rise, half));
  }
  const foils = groups.map(c => foil(c, sill + level.foil, level.radius, 3));
  if (wheel && count === 6) foils.push(foil(0, sill + wheel, wheelRadius, 6));
  holes.push(...foils);
  if (wheel && count === 4) {
    holes.push(...apseWheel(sill + wheel, wheelRadius), foil(0, sill + level.crown, .244, 3, 6));
    for (const s of [-1, 1]) {
      const triangle = [[s * .96, sill + 8.15], [s * .68, sill + 8.13], [s * .94, sill + 8.46]];
      holes.push(s > 0 ? triangle : triangle.reverse());
    }
  }
  const front = F.W3.map(v => -v);
  b.polygon(outline, holes, F.at(0, 0, w), F.U3, [0, 1, 0], front);
  for (const hole of holes) {
    const contour = profile(hole, true);
    // Both normals at a crease must give the same inset vertex.
    const inset = contour.map((q, i) => {
      const next = contour[(i + 1) % contour.length], prev = contour[(i + contour.length - 1) % contour.length];
      const other = q.split ? next : prev.split ? prev : q;
      const d = 1 / (1 + q.nx * other.nx + q.ny * other.ny);
      return [d * (q.nx + other.nx), d * (q.ny + other.ny)];
    });
    // Turn the chamfer back towards the room at each foil. Keeping
    // this ridge on the reveal itself leaves no gap at the cusps.
    const chamfer = wheel && count === 4 ? .014 : .023;
    const steps = foils.includes(hole)
      ? [[0, 0], [-.029, .014], [.04, .036], [depth, .036]]
      : [[0, 0], [.04, chamfer], [depth, chamfer]];
    for (let k = 1; k < steps.length; k++) {
      const [t0, s0] = steps[k - 1], [t1, s1] = steps[k];
      const dt = t1 - t0, ds = s1 - s0, length = Math.hypot(dt, ds);
      const row = (t, s) => contour.map((q, i) => {
        const u = q.x + s * inset[i][0], v = q.y + s * inset[i][1];
        const normal = F.U3.map((a, j) =>
          (dt * (a * q.nx + (j === 1 ? q.ny : 0)) + ds * front[j]) / length);
        return b.vertex(...F.at(u, v, w + t), ...normal);
      });
      b.stitch([row(t0, s0), row(t1, s1)], true);
    }
  }
}
