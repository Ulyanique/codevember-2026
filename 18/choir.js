import { profile, linePath } from './geometry.js';

// Present-day choir. Columbia's dedicated stall survey places the stalls
// along two bays; the published plan shows their ends extending partway
// into the third. Eight southern screen scenes fill the first two bays,
// followed by a lateral gate. The banks turn across the west end.
// https://projects.mcah.columbia.edu/amiens-arthum/map/choir-stalls-amiens-cathedral
// https://projects.mcah.columbia.edu/amiens-arthum/detail/cl%C3%B4ture-1
// https://projects.mcah.columbia.edu/amiens-arthum/sites/default/files/help-choir.jpg
// Preserve the arrangement of the 110 surviving seats and their silhouettes;
// the thousands of tiny carvings are represented by shallow relief.
export const CHOIR_SEATS = { highPerSide: 31, lowPerSide: 24, returnsPerSide: 4 };
const UP = [0, 1, 0];
const xyz = v => [v[0], 0, v[1]];
const at = (F, u, y, w = 0) => [F.O[0] + F.U[0] * u + F.W[0] * w, y, F.O[1] + F.U[1] * u + F.W[1] * w];
function box(b, F, u0, y0, w0, u1, y1, w1) {
  const p = at(F, u0, y0, w0), q = at(F, u1, y1, w1);
  b.box(Math.min(p[0], q[0]), y0, Math.min(p[2], q[2]), Math.max(p[0], q[0]), y1, Math.max(p[2], q[2]));
}
function face(b, F, points, w) {
  b.polygon(points, [], at(F, 0, 0, w), xyz(F.U), UP, xyz(F.W));
}
function raisedFace(b, F, points, w, depth) {
  const area = points.reduce((sum, p, i) => { const q = points[(i + 1) % points.length]; return sum + p[0] * q[1] - p[1] * q[0]; }, 0);
  if (area < 0) points = points.slice().reverse();
  face(b, F, points, w);
  // Side walls make the silhouettes read as low relief from the aisle,
  // without a hidden back face against the screen's continuous backing.
  for (let i = 0; i < points.length; i++) {
    const a = points[i], c = points[(i + 1) % points.length], dx = c[0] - a[0], dy = c[1] - a[1], l = Math.hypot(dx, dy);
    const normal = [F.U[0] * dy / l, -dx / l, F.U[1] * dy / l];
    const ids = [[a, w], [c, w], [c, w - depth], [a, w - depth]].map(([p, z]) => b.vertex(...at(F, p[0], p[1], z), ...normal));
    b.quad(...ids);
  }
}
function moulding(b, F, points, w, width = .035) {
  const path = points.map((p, i) => {
    const a = points[Math.max(0, i - 1)], c = points[Math.min(points.length - 1, i + 1)];
    const dx = c[0] - a[0], dy = c[1] - a[1], l = Math.hypot(dx, dy) || 1;
    return { p: at(F, p[0], p[1], w), N: [F.U[0] * dy / l, -dx / l, F.U[1] * dy / l], B: xyz(F.W) };
  });
  b.sweep(path, profile([[width, 0], [width * .7, .035], [-width * .7, .035], [-width, 0]]));
}
function ogee(c, spring, half, rise, segments = 8) {
  const left = Array.from({ length: segments + 1 }, (_, i) => {
    const t = i / segments, s = 1 - t;
    return [c - half * (s ** 3 + 2.7 * s * s * t + .75 * s * t * t), spring + rise * (2.1 * s * s * t + 1.95 * s * t * t + t ** 3)];
  });
  return [...left, ...left.slice(0, -1).reverse().map(([u, y]) => [2 * c - u, y])];
}
function finial(b, F, u, y, w, h, width) {
  const p = at(F, u, y, w);
  const outline = [[width, y], [width * .8, y + h * .35], [width * 1.15, y + h * .48], [0, y + h]];
  b.lathe(h < 0 ? outline.reverse() : outline, p[0], p[2], 4);
}

function stallBank(planks, panels, F, length, count, high) {
  const step = length / count, base = high ? .34 : 0, seat = base + .48;
  const carvedFront = { ...F, W: F.W.map(v => -v) };
  box(planks, F, 0, base, -.64, length, base + .12, .12);
  box(planks, F, 0, base + .12, -.08, length, seat, .08);
  box(planks, F, 0, seat - .07, -.55, length, seat, .03);
  if (high) {
    const previous = panels.tag;
    const repeat = 1 / step;
    panels.tag = [F.U[0] * repeat, F.U[1] * repeat, -(F.O[0] * F.U[0] + F.O[1] * F.U[1]) * repeat, 1];
    box(panels, F, 0, seat, .02, length, 4.05, .11);
    panels.tag = previous;
    box(planks, F, -.04, 4.05, -.55, length + .04, 4.2, .16);
    box(planks, F, -.06, 4.2, -.58, length + .06, 4.28, .19);
  }
  for (let k = 0; k <= count; k++) {
    const u = k * step;
    // Shared elbow-rest with a concave underside, only above the seat.
    const side = [[-.53, seat], [-.48, seat + .215], [-.551, seat + .289], [-.551, seat + .345],
      [-.512, seat + .375], [-.407, seat + .359], [-.298, seat + .432], [-.19, seat + .62],
      [.08, seat + .56], [.08, seat]];
    panels.slab(side, [], at(F, u, 0), xyz(F.W), UP, xyz(F.U), .045);
    if (high) {
      box(panels, F, u - .018, seat + .45, -.01, u + .018, 4.05, .055);
      finial(panels, F, u, 4.05, -.5, -.48, .06);
      finial(panels, F, u, 4.28, -.48, k % 2 ? 1.05 : 1.65, .075);
      // Crocket pairs give the pinnacles their carved, branching outline.
      for (let j = 0; j < 3; j++) for (const side of [-1, 1]) {
        const y = 4.55 + j * (k % 2 ? .22 : .36), reach = .12 - j * .02;
        raisedFace(panels, carvedFront, [[u, y - .07], [u + side * reach, y], [u + side * reach * .7, y + .08], [u, y + .04]], .52, .045);
      }
    }
    if (k === count) continue;
    box(planks, F, u + .035, seat, -.56, u + step - .035, seat + .035, -.03);
    if (!high) continue;
    const c = u + step / 2, half = step * .42;
    // Deep overhang, open ogees, alternating pinnacles and pendants.
    const front = { ...F, O: [F.O[0] - F.W[0] * .53, F.O[1] - F.W[1] * .53], W: F.W.map(v => -v) };
    moulding(panels, front, ogee(c, 4.26, step * .49, .89, 5), 0, .025);
    moulding(panels, front, ogee(c, 3.59, step * .48, .51, 4), 0, .027);
    for (const side of [-1, 1]) {
      moulding(panels, front, ogee(c + side * half * .45, 4.265, half * .43, .425, 3), .015, .018);
      for (let j = 0; j < 3; j++) {
        const u = c + side * half * (1 - j * .29), y = 4.4 + j * .23;
        raisedFace(panels, front, [[u, y - .05], [u + side * .08, y + .04], [u + side * .025, y + .12], [u - side * .025, y + .02]], .035, .035);
      }
    }
  }
}

// Western stalls of honour reach 13.5 m, with lower lateral end towers.
// https://amis-cathedrale-amiens.fr/des-timbres-pour-les-500-ans-des-stalles/
function stallSpire(b, x, z, top) {
  const bottom = 4.28, ring = [[-.4, -.4], [.4, -.4], [.4, .4], [-.4, .4]];
  const tie = (a, c) => {
    const d = c.map((v, i) => v - a[i]), l = Math.hypot(...d), h = Math.hypot(d[0], d[2]);
    const N = [-d[2] / h, 0, d[0] / h];
    const B = [d[1] * N[2] / l, (d[2] * N[0] - d[0] * N[2]) / l, -d[1] * N[0] / l];
    b.sweep(linePath(a, c, N, B), profile(Array.from({ length: 7 }, (_, i) => [Math.cos(i * Math.PI / 3) * .025, Math.sin(i * Math.PI / 3) * .025])));
  };
  for (let tier = 0; tier < 3; tier++) {
    const y0 = bottom + (top - bottom) * tier / 3, y1 = bottom + (top - bottom) * (tier + 1) / 3;
    const scale = 1 - tier * .26;
    for (let k = 0; k < 4; k++) {
      const a = ring[k].map(v => v * scale), c = ring[(k + 1) % 4].map(v => v * scale);
      const dx = c[0] - a[0], dz = c[1] - a[1], len = Math.hypot(dx, dz);
      const F = { O: [x + a[0], z + a[1]], U: [dx / len, dz / len], W: [dz / len, -dx / len] };
      b.lathe([[.045 * scale, y0], [.035 * scale, y1 - .1], [0, y1 + (tier < 2 ? .2 : 0)]], x + a[0], z + a[1], 5);
      moulding(b, F, [[0, y0 + .1], [len, y0 + .1]], 0, .035);
      moulding(b, F, ogee(len / 2, y0 + .2, len / 2, (y1 - y0) * .82, 5), 0, .026);
      moulding(b, F, [[0, y0 + .25], [len / 2, y1 - .35], [len, y0 + .25]], -.025, .017);
      const next = tier < 2 ? ring[k].map(v => v * (scale - .26)) : [0, 0];
      tie([x + a[0], y1 - .1, z + a[1]], [x + next[0], tier < 2 ? y1 + .1 : top - .25, z + next[1]]);
    }
  }
  b.lathe([[.07, top - .35], [.04, top - .1], [0, top]], x, z, 5);
}

// Only the front half of these forms is needed against a continuous
// screen. Curved normals retain the carved silhouette without spending
// triangles on backs buried in the relief. Paint 5–9: muted pigments.
function reliefOval(b, F, u, y, w, rx, ry, depth, lean = 0, segments = 6) {
  b.surface((a, v) => {
    const t = a * Math.PI, p = v * Math.PI, x = Math.cos(t) * Math.sin(p) * rx;
    const h = -Math.cos(p) * ry;
    return at(F, u + x + lean * h, y + h, w + Math.sin(t) * Math.sin(p) * depth);
  }, segments, 4, () => xyz(F.W));
}
// Rows from hem to neck give relative height, width and depth. A kneeling
// figure pushes the cloth forward at the knee.
const standing = [[0,.167,.13],[.09,.15,.115],[.41,.119,.091],[.61,.108,.105],[.79,.151,.105],[.933,.154,.099],[1,.052,.076]];
const kneeling = [[0,.17,.182],[.2,.161,.195],[.36,.14,.158],[.56,.115,.092],[.74,.153,.103],[.91,.155,.095],[1,.054,.08]];
function section(rows, v) {
  const f = v * (rows.length - 1), i = Math.min(rows.length - 2, Math.floor(f));
  return rows[i].map((n, j) => n + (f - i) * (rows[i + 1][j] - n));
}

// A carved face in local coordinates, from chin to hairline. Place rows
// at the lips, cheek, sockets and brow, so even a small head reads in
// raking light. The hair returns into the temples on either side.
function head(b, direction, point, turn, paint, mitre, small = false) {
  const front = () => direction;
  const local = (x, y, z) => point(x + turn * (.08 - y + z * .7), y + turn * x, z);
  const jaw = [[0,.02,.056],[.031,.045,.078],[.048,.052,.071],[.065,.057,.074],
    [.084,.06,.057],[.1,.061,.079],[.133,.057,.071],[.158,.023,.037]];
  b.painted(paint, () => b.surface((a, v) => {
    const [y, r, d] = section(jaw, v);
    const t = (a - .5) * Math.PI, x = Math.sin(t) * r;
    const nose = Math.max(0, 1 - Math.abs(y - .07) * 24) * Math.max(0, 1 - Math.abs(x) * 45);
    const eye = Math.max(0, 1 - Math.abs(y - .084) * 58) * Math.max(0, 1 - Math.abs(Math.abs(x) - .023) * 44);
    return local(x, y, .033 + Math.cos(t) * d + nose * .042 - eye * .011);
  }, small ? 5 : 8, small ? 4 : 7, front));
  b.painted(paint === 4 ? 4 : 8, () => {
    if (mitre) {
      const crown = [[.111,.07,.074],[.134,.078,.084],[.195,.072,.062],[.265,0,.018]];
      b.surface((a, v) => {
        const [y, r, d] = section(crown, v), t = (a - .5) * Math.PI;
        return local(Math.sin(t) * r, y, .036 + Math.cos(t) * d);
      }, 6, 3, front);
    } else {
      b.surface((a, v) => {
        const t = (a - .5) * 4.85, r = .047 + v * .037;
        return local(Math.sin(t) * r, .077 + Math.cos(t) * r * 1.27,
          .021 + (.085 + .011 * Math.cos(9 * t)) * Math.sin(v * Math.PI));
      }, small ? 5 : 8, 2, front);
    }
  });
}

function figure(b, F, u, foot, w, h, paint, bishop = false, kneel = false, monochrome = false) {
  const gesture = Math.sin((F.O[1] + u) * 4.1 + w * 16 + paint), turn = gesture * .26;
  const shoulder = kneel ? .556 : .8, lean = gesture * (kneel ? .075 : .042);
  // The west enclosure is shallow. Compress a complete figure in depth,
  // keeping hands and drapery in contact even at the pedestal's edge.
  const point = (x, y, z) => at(F, u + h * x, foot + h * y, w + h * z * (monochrome ? .57 : 1));
  const front = () => xyz(F.W), skin = monochrome ? 4 : 9;
  const rows = kneel ? kneeling : standing;
  const body = (a, v, lift = 0) => {
    const [t, width, depth] = section(rows, v), angle = (a - .5) * Math.PI;
    const fold = Math.cos(10 * angle + 4 * t + gesture * 3);
    const shift = lean * t + .024 * Math.sin(6.55 * t) * gesture;
    const x = Math.sin(angle) * width + shift;
    const drape = .052 * Math.sin(t * Math.PI) * (Math.sin(angle) * gesture + Math.cos(2 * angle));
    return point(x, shoulder * t - drape, (.94 + .2 * fold) * depth * Math.cos(angle) + lift);
  };
  b.painted(paint, () => b.surface(body, 14, 6, front));
  // An orphrey follows the fall of the chasuble, down from the neckline.
  if (bishop) b.painted(paint === 8 ? 5 : 8, () => b.surface((a, v) =>
    body(.46 + a * .08, v, .009), 2, 6, front));

  for (const s of [-1, 1]) {
    const raised = bishop ? s === -1 : s * gesture > .52;
    const wrist = raised ? .081 : .045, drop = raised ? .093 : .17 + s * gesture * .043;
    // Fan each sleeve down to the elbow and turn it in front of the
    // body. The last row tucks the cuff under the wrist. Each section
    // gives the centre, the radius vector in the plane, and relief.
    const sleeve = [
      [.073, -.047, .023, -.01, .006, .053],
      [.095, -.089, .059, .021, .019, .089],
      [.112, -.166, .056, .009, .016, .096],
      [.112, -.233, .053, -.022, .039, .088],
      [.105, -.217, .036, -.043, .069, .093],
      [(wrist + .1) / 2, (-drop - .226) / 2, raised ? .052 : .012, raised ? -.014 : -.04, .112, .064],
      [wrist, -drop, raised ? .039 : .005, raised ? -.014 : -.04, .133, .054],
      [wrist, -drop, raised ? .022 : .003, raised ? -.007 : -.02, .14, .021],
    ];
    b.painted(paint, () => b.surface((a, v) => {
      const [x, y, dx, dy, z, depth] = section(sleeve, v), angle = (a - .5) * Math.PI;
      const ripple = 1 + .1 * Math.cos(angle * 6 + v * 3);
      return point(lean + s * (x + Math.sin(angle) * dx), shoulder + y + Math.sin(angle) * dy, z + depth * Math.cos(angle) * ripple - .047 * Math.sin(angle) ** 2 * (1 - v));
    }, 6, 7, front));
    b.painted(skin, () => b.surface((a, v) => {
      const angle = a * Math.PI, r = Math.sin(v * Math.PI) * .021;
      const across = r * Math.cos(angle), along = (v - .26) * .085;
      return point(lean + s * (wrist + (raised ? across - along * .22 : -along)),
        shoulder - drop + (raised ? along : across + along * .31), .165 + r * Math.sin(angle));
    }, 4, 3, front));
  }
  head(b, xyz(F.W), (x, y, z) => point(lean + x, shoulder - .014 + y, z), turn, skin, bishop);
}

// The upper witnesses are only visible from the chest up. Recessing
// each successive tier leaves space around the principal figures.
function witnesses(b, F, variant) {
  for (let i = -2; i <= 2; i++) {
    const u = i * .22, turn = .24 * Math.sin(variant * 5 + i * 2);
    const y = 3.58 - .208 * Math.abs(i) + turn * .38;
    const depth = -.092 + .021 * Math.abs(i);
    b.painted([8,6,4,5,8][(i + 2 + variant) % 5], () =>
      b.surface((a, v) => {
        const t = (a - .5) * Math.PI, r = .173 - .11 * v ** 8;
        return at(F, u + Math.sin(t) * r + turn * .16 * (1 - v), 2.21 + (y - 2.19) * v,
          depth + Math.cos(t) * r * (.66 + .13 * Math.cos(t * 5 + variant)));
      }, 5, 4, () => xyz(F.W)));
    head(b, xyz(F.W), (x, h, z) => at(F, u + x * 1.28, y + h * 1.28, depth + z), turn, 9, false, true);
  }
}

// Longitudinal folds lie on the tomb slab. The elbows rest on the robe,
// with the forearms turning up to clasped hands above the chest.
function effigy(b, F, c) {
  const robe = [[-.99,.59,.038,.11],[-.88,.61,.152,.163],[-.7,.598,.161,.176],
    [-.29,.57,.132,.152],[.05,.57,.143,.157],[.39,.571,.134,.157],
    [.87,.553,.109,.149],[1.1,.563,.118,.164],[1.13,.542,.068,.124]];
  b.surface((a, v) => {
    const [x, y, height, depth] = section(robe, v);
    const t = (a - .5) * Math.PI * 1.58;
    const fold = 1 + .126 * Math.cos(13 * t + 8 * v) + .055 * Math.cos(t * 6 - 14 * v);
    return at(F, c + x, y + height * Math.cos(t) * fold, .297 + depth * Math.sin(t) * fold);
  }, 22, 8, p => [p[0] - F.O[0] - F.W[0] * .297, p[1] - .56, 0]);
  box(b, F, c - 1.38, .47, .13, c - .94, .566, .44);
  reliefOval(b, F, c - 1.13, .671, .267, .178, .133, .149);
  head(b, UP, (x, y, z) =>
    at(F, c - .968 - y * 1.94, .622 + (z - x * .32) * 1.57, .273 + (x + z * .32) * 1.57), 0, 4, false);
  for (const side of [-1, 1]) {
    const arm = [[-.861,.63,.091,.042],[-.778,.617,.15,.071],[-.441,.58,.212,.081],
      [-.373,.612,.211,.08],[-.458,.73,.123,.065],[-.489,.779,.049,.047],[-.56,.894,.02,.025]];
    b.surface((a, v) => {
      const [x, y, z, r] = section(arm, v), t = (a - .5) * Math.PI, s = Math.sin(t);
      return at(F, c + x + r * s * v, y + r * s * (1 - v), .298 + side * (z + r * Math.cos(t)));
    }, 8, 6, () => [side * F.W[0], 0, side * F.W[1]]);
    reliefOval(b, F, c + 1.135, .601, .277 + side * .067, .084, .115, .079, .25);
  }
}

function screenBay(b, F, length, south, bay) {
  b.painted(south ? 5 : 4, () => box(b, F, 0, 0, -.24, length, 1.55, .12));
  box(b, F, 0, 1.55, -.24, length, 4.25, -.12);
  for (const y of [1.5, 1.72, 4.28, 4.82]) box(b, F, -.03, y, -.28, length + .03, y + .1, .22);
  const count = 4, pitch = length / count;
  b.painted(4, () => {
    for (let k = 0; k <= count; k++) {
      const u = k * pitch, p = at(F, u, 0, .17);
      b.painted(k % 2 ? 11 : 7, () => b.lathe([[.09, 1.72], [.07, 3.08]], p[0], p[2], 5));
      b.lathe([[.07, 3.08], [.07, 4.28], [.11, 4.35], [.07, 5.25], [0, 5.72]], p[0], p[2], 5);
    }
    for (let k = 0; k < count; k++) {
      const c = (k + .5) * pitch, half = pitch * .46;
      moulding(b, F, ogee(c, 3.08, half, 1.18), .23, .055);
      // One continuous cusped edge; separate decorative loops would float
      // below the canopy instead of forming the opening's carved border.
      const cusps = Array.from({ length: 31 }, (_, j) => {
        const t = j / 30 * Math.PI, phase = Math.abs(Math.sin(5 * t));
        const r = .72 + .184 * Math.sqrt(phase);
        return [c + Math.cos(t) * half * r, 3.08 + Math.sin(t) * 1.18 * r];
      });
      moulding(b, F, [[c + half, 3.08], ...cusps, [c - half, 3.08]], .24, .024);
      for (let q = 0; q < 4; q++) {
        const cx = c + (q - 1.5) * pitch * .22;
        box(b, F, cx - pitch * .1, 4.38, .08, cx - pitch * .1 + .025, 4.74, .16);
        moulding(b, F, ogee(cx, 4.58, pitch * .1, .2, 3), .15, .014);
      }
      moulding(b, F, ogee(c, 4.9, half, .37, 4), .12, .022);
      finial(b, F, c, 5.23, .12, .3, .05);
      // Painted escutcheons at the canopy peaks, borne by the ribs.
      const tincture = (k + bay) % 2 ? 5 : 6;
      b.painted(tincture, () => raisedFace(b, F, [[c - .12, 4.37], [c + .12, 4.37],
        [c + .1, 4.22], [c, 4.14], [c - .1, 4.22]], .31, .102));
      b.painted(8, () => face(b, F, [[c - .107, 4.27], [c - .107, 4.33], [c, 4.26],
        [c + .107, 4.33], [c + .107, 4.27], [c, 4.2]], .313));
    }
  });
  for (let k = 0; k < count; k++) {
    const c = (k + .5) * pitch;
    // Keep the carved scene inside its opening, including the narrower
    // first bay. Scale along the screen only, about the centre of the arch.
    const scene = { ...F, O: [F.O[0] + c * F.U[0], F.O[1] + c * F.U[1]], U: F.U.map(v => v * pitch / 1.425) };
    b.painted(4, () => face(b, F, [[k * pitch + .08, 1.82], [(k + 1) * pitch - .08, 1.82], [(k + 1) * pitch - .08, 3.9], [k * pitch + .08, 3.9]], -.115));
    witnesses(b, scene, k + bay * 4 + (south ? 0 : 8));
    // Firmin as a bishop in the south; John and witnesses in the north.
    figure(b, scene, k % 2 ? -.035 : .018, 1.82, .094, [1.48, 1.62, 1.5, 1.55][k], south ? (k % 2 ? 4 : 8) : 7, south, !south && bay === 1 && k === 2);
    for (const side of [-1, 1]) {
      figure(b, scene, side * .407, 1.82, .003, 1.24, side < 0 ? 5 : 6, false, k === 1 && side > 0);
    }
  }
  if (south) {
    const c = length / 2;
    const niche = [[c-1.43,.4],[c+1.43,.4],[c+1.43,1.08],[c+1.14,1.28],[c-1.14,1.28],[c-1.43,1.08]];
    b.painted(10, () => face(b,F,niche,.125));
    b.painted(4, () => moulding(b,F,[...niche,niche[0]],.17,.045));
    for (const side of [-1,1]) for (const y of [.6,1.2]) {
      const x=c+side*(length/2-.47),r=.18;
      b.painted(7,()=>raisedFace(b,F,[[x-r,y],[x,y+r],[x+r,y],[x,y-r]],.135,.01));
      b.painted(4,()=>moulding(b,F,[[x-r,y],[x,y+r],[x+r,y],[x,y-r],[x-r,y]],.15,.014));
    }
    b.painted(11, () => box(b, F, c - 1.48, .18, .12, c + 1.48, .4, .4));
    b.painted(4, () => {
      box(b, F, c - 1.5, .38, .13, c + 1.5, .47, .44);
      effigy(b, F, c);
    });
  }

}

// The present western enclosure has pale blind arcades and two statues,
// not the eighteenth-century retables later moved to lateral chapels.
// Columbia Passages 15, native crop 2150,3700–4400,5700.
function westEnclosure(b, F, width) {
  b.painted(4, () => {
    // A facing on the timber returns. The rear edge of its cornice
    // clears the attached shaft on the diagonal of the crossing pier.
    box(b, F, 0, 0, -.01, width, 6.5, .12);
    for (const y of [.15, 5.98, 6.26, 6.5]) box(b, F, -.04, y, -.03, width + .04, y + .08, .19);
    for (let k=0;k<3;k++) {
      const c=(k+.5)*width/3, half=width/6-.08;
      const outline = [[c - half, .4], ...ogee(c, 5.1, half, 1.0, 6), [c + half, .4]];
      b.painted(6,()=>face(b,F,outline,.125));
      moulding(b,F,outline,.17,.045);
      for (const side of [-1,1]) {const p=at(F,c+side*half,0,.17);b.lathe([[.065,.4],[.05,5.1],[.09,5.18]],p[0],p[2],6);}
      // The patterned backing uses shallow rosettes in the blue-grey field.
      for (let row = k === 1 ? 7 : 0; row < 9; row++) {
        const y = .68 + row * .54;
        const ring = Array.from({ length: 17 }, (_, i) => {
          const t = i * Math.PI / 8, r = .17 + .055 * Math.cos(4 * t);
          return [c + Math.cos(t) * r, y + Math.sin(t) * r];
        });
        b.painted(8, () => moulding(b, F, ring, .13, .018));
        b.painted(1, () => face(b, F, [[c, y - .1], [c + .1, y], [c, y + .1], [c - .1, y]], .136));
      }
    }
    for (let k = 0; k <= 8; k++) finial(b, F, k * width / 8, 6.58, .08, k % 2 ? .23 : .42, .06);
  });
  b.painted(11,()=>box(b,F,width/2-.48,0,.14,width/2+.48,1.15,.35));
  box(b, F, width / 2 - .53, 1.07, .1, width / 2 + .53, 1.17, .395);
  figure(b, F, width / 2, 1.16, .085, 2.55, 4, false, false, true);
}

export function buildChoirDetails({ at: stoneAt, planks, panels, M }) {
  const z0 = 2 * M + .55, z1 = 4.5 * M - .35, length = z1 - z0;
  for (const s of [-1, 1]) {
    // W points towards the backs; the fronts face the choir axis.
    // Offset the long rows beyond the return seats to avoid overlapping
    // their corner boards and elbow-rests.
    // Keep the full backs and canopy rails inside the innermost
    // colonnette of the choir piers, even across a bay boundary.
    const high = M - 1.24, low = high - .94;
    stallBank(planks, panels, { O: [s * high, z0 + .75], U: [0, 1], W: [s, 0] }, length - .75, CHOIR_SEATS.highPerSide - CHOIR_SEATS.returnsPerSide, true);
    stallBank(planks, panels, { O: [s * low, z0 + 1.2], U: [0, 1], W: [s, 0] }, length - 1.2, CHOIR_SEATS.lowPerSide, false);
    stallBank(planks, panels, { O: [s * 3.2, z0], U: [s, 0], W: [0, -1] }, high - 3.2, CHOIR_SEATS.returnsPerSide, true);
    stallSpire(panels, s * 3.65, z0, 13.5);
    stallSpire(panels, s * (high - .28), z1 - .45, 10.7);
    westEnclosure(stoneAt(s * (M - 2), z0), { O: [s * 3.2, z0 - .095], U: [s, 0], W: [0, -1] }, M - 3.4);
    for (let bay = 0; bay < 2; bay++) {
      // Crossing shafts reach 1.535 m into the first bay. The other
      // shafts reach 1.00725 m. Seat the masonry against each shaft
      // without burying a scene or its outstretched hands in the pier.
      const start = (2 + bay) * M + (bay === 0 ? 1.54 : 1.01), end = (3 + bay) * M - 1.01;
      screenBay(stoneAt(s * M, (start + end) / 2), { O: [s * (M - .15), start], U: [0, 1], W: [s, 0] }, end - start, s < 0, bay);
    }
  }
  return { seats: 110, z0, z1 };
}
