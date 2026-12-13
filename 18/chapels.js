import { M, NAVE, NAVE_CHAPELS, derived } from './cathedral.js';
import { linePath, profile } from './geometry.js';

// Local u follows a screen, w points into its chapel, y is height.
// Columbia, Passages 2, 32 and 37: dark wrought screens, curved
// cresting, marble retables and a taller canopy in the axial chapel.
const UP = [0, 1, 0];
function frame(x, z, dx, dz) {
  return {
    front: [-dx, 0, -dz], along: [-dz, 0, dx],
    at: (u, y, w = 0) => [x - dz * u + dx * w, y, z + dx * u + dz * w]
  };
}

function block(b, F, u, y, w, width, height, depth) {
  const r = width / 2;
  b.slab([[-r, 0], [r, 0], [r, height], [-r, height]], [], F.at(u, y, w), F.along, UP, F.front, depth);
}

const rail = profile([[-.022, -.024], [.022, -.024], [.022, .024], [-.022, .024]], true);
function ironRail(b, F, u0, u1, bottom, top) {
  b.sweep(linePath(F.at(u0, bottom), F.at(u1, top), F.front, UP), rail);
}

// Flat strips of iron curl out from the vertical bars and back on
// themselves. Slightly bowed faces catch the light on the rolled edges.
function scroll(b, F, u, y, radius, side) {
  const row = [];
  for (let i = 0; i <= 13; i++) {
    const t = i / 13, angle = t * Math.PI * 1.94, r = radius * (1 - .73 * t);
    const c = Math.cos(angle), s = Math.sin(angle);
    const tilt = .55 * s, normal = F.front.map((v, j) =>
      (v + tilt * (j === 1 ? s : -side * c * F.along[j])) / Math.hypot(1, tilt));
    const pair = [-.013, .013].map(edge => b.vertex(...F.at(
      u + side * (radius - (r + edge) * c), y + (r + edge) * s, -.019 + edge * tilt
    ), ...normal));
    if (i) b.quad(row[0], row[1], pair[1], pair[0]);
    row[0] = pair[0]; row[1] = pair[1];
  }
}

function grille(b, F, half, height, gap, scallop) {
  const { iron, metal } = b;
  const start = gap / 2;
  const bars = Math.round((half - start) / .154);
  const top = t => height + scallop * t * t;
  for (const side of [-1, 1]) {
    const at = t => side * (start + t * (half - start));
    for (const y of [.105, .42]) ironRail(iron, F, at(0), at(1), y, y);
    const sections = scallop ? 4 : 1;
    for (let j = 0; j < sections; j++) {
      const a = j / sections, c = (j + 1) / sections;
      for (const dy of [-.32, 0]) ironRail(iron, F, at(a), at(c), top(a) + dy, top(c) + dy);
    }
    for (let i = 0; i <= bars; i++) {
      const t = i / bars, u = at(t), h = top(t), [x, , z] = F.at(u, 0);
      if (i === 0 && gap === 0 && side < 0) continue;
      if (i === 0 || i === bars) {
        iron.lathe([[.068, 0], [.068, h], [.104, h + .05], [.055, h + .13], [0, h + .32]], x, z, 5);
        metal.lathe([[.073, h - .07], [.078, h - .018]], x, z, 5);
      } else {
        iron.lathe([[.018, .1], [.018, h]], x, z, 3);
        if (i % 4 === 2) {
          for (const s of [-1, 1]) {
            scroll(iron, F, u, h - .16, .136, s);
            if (scallop && gap > 0) scroll(iron, F, u, .26, .115, s);
          }
          metal.lathe([[0, h], [.046, h + .075], [0, h + .185]], x, z, 4);
        }
      }
    }
  }
}

function rosette(radius) {
  return Array.from({ length: 24 }, (_, i) => {
    const angle = i * Math.PI / 12, r = radius * (.78 + .22 * Math.cos(angle * 6));
    return [r * Math.cos(angle), r * Math.sin(angle)];
  });
}

// Small carved figures in the retables: folded robes and sleeves
// beneath the cornice. The central Lady-chapel figure carries a small child.
function retableFigure(stone, F, u, y, w, h, child = false) {
  const point = (x, yy, z) => F.at(u + x, y + yy, w - z);
  const centre = point(0, h * .45, 0);
  const outward = p => p.map((v, i) => i === 1 ? 0 : v - centre[i]);
  stone.painted(4, () => {
    // A broad shoulder tapering to the neck. Let the folds wind from
    // the planted foot to the opposite hip, then cross beneath the arms.
    const turn = child ? -.6 : Math.sin(F.at(u, 0, w)[2] * 3 + u * 4);
    stone.surface((a, v) => {
      const t = a * Math.PI * 2, waist = Math.sin(v * Math.PI);
      const r = .149 - .048 * waist - .085 * v ** 16;
      const fold = 1 + .18 * Math.cos(6 * t + v * 4 + turn * 1.5);
      const hem = .041 * waist * Math.sin(t + turn);
      return point(h * (Math.cos(t) * r * fold + .026 * v * turn), h * (.823 * v + hem), h * Math.sin(t) * r * .78 * fold);
    }, 14, 6, outward);
    const head = (x, yy, z, scale) => stone.surface((u, v) => {
      const a = (u - .5) * Math.PI * 2, p = v * Math.PI;
      const nose = .024 * Math.max(0, 1 - Math.abs(a) * 2) * Math.max(0, 1 - Math.abs(v - .4) * 6);
      return point(x + Math.sin(a) * Math.sin(p) * scale * (.046 + .035 * v),
        yy - Math.cos(p) * scale * .091, z + scale * (Math.cos(a) * Math.sin(p) * .068 + nose));
    }, 8, 5, p => p.map((v, i) => v - point(x, yy, z)[i]));
    head(h * .026 * turn, h * .89, h * .028, h);
    for (const s of [-1, 1]) {
      const lift = child ? (s < 0 ? .53 : .43) : .619 + turn * s * .098;
      const wrist = child ? (s < 0 ? .124 : .022) : .042;
      // Wrist, elbow and shoulder in the plane of the retable.
      const sleeve = [[.062,.753,.02,.039,.02], [.117,.707,.029,.058,.008],
        [.139,.531,.057,.049,-.022], [.124,.505,.092,.026,-.047],
        [wrist,lift,.118,.018,-.038], [wrist,lift,.14,.008,-.018]];
      stone.surface((a, v) => {
        const i = Math.min(4, Math.floor(v * 5)), f = v * 5 - i;
        const [x, y, z, dx, dy] = sleeve[i].map((q, k) => q + f * (sleeve[i + 1][k] - q));
        const t = (a - .5) * Math.PI;
        return point(s * h * (x + Math.sin(t) * dx), h * (y + Math.sin(t) * dy), h * (z + .05 * Math.cos(t)));
      }, 5, 5, () => F.front);
      stone.surface((a, v) => {
        const t = a * Math.PI, r = .02 * Math.sin(v * Math.PI);
        return point(h * s * (wrist - .053 * v + r * Math.cos(t)), h * (lift + .05 * v + r * Math.cos(t)), h * (.144 + r * Math.sin(t)));
      }, 4, 3, () => F.front);
    }
    if (child) {
      head(-h * .1, h * .66, h * .11, h * .46);
      stone.surface((u, v) => {
        const t = u * Math.PI * 2, r = h * (.055 - .018 * v);
        return point(-h * .1 + Math.cos(t) * r, h * (.39 + v * .23), h * .11 + Math.sin(t) * r);
      }, 8, 3, outward);
    }
  });
}

function altar(b, F, depth, variant) {
  const { gilt: stone, metal, oakPanels } = b;
  const w = depth, material = variant === 1 ? oakPanels : stone;
  block(stone, F, 0, 0, w, 2.62, .14, 1.42);
  block(stone, F, 0, .14, w, 2.18, .88, .84);
  stone.painted(variant % 2 ? 11 : 10, () => block(stone, F, 0, .23, w - .43, 1.88, .71, .05));
  block(stone, F, 0, 1.02, w, 2.35, .105, 1.04);
  // A gilt lozenge with a scalloped centre in the marble frontal.
  const diamond = r => [[-r, 0], [0, .77 * r], [r, 0], [0, -.77 * r]];
  metal.slab(diamond(.33), [diamond(.29)], F.at(0, .585, w - .465), F.along, UP, F.front, .03);
  metal.polygon(rosette(.155), [], F.at(0, .585, w - .46), F.along, UP, F.front);
  for (const y of [.27, .86]) block(metal, F, 0, y, w - .46, 1.78, .018, .02);
  const cornice = [2.7, 2.94, 3.35, 1.65][variant];
  block(material, F, 0, 1.12, w + .28, 1.63, cornice - 1.12, .18);
  stone.painted(variant === 3 ? 10 : 4, () => block(stone, F, 0, 1.26, w + .163, 1.19, cornice - 1.4, .06));
  for (const s of [-1, 1]) {
    const [x, , z] = F.at(s * .756, 0, w + .12);
    material.lathe([[.13, 1.12], [.13, 1.23], [.09, 1.3], [.08, cornice - .2], [.14, cornice]], x, z, 8);
    block(metal, F, s * .568, 1.28, w + .125, .024, cornice - 1.45, .03);
    metal.lathe([[.14, cornice - .135], [.145, cornice - .07]], x, z, 6);
    // Paired volutes articulate the small retable capitals in silhouette.
    // Flat forged curls share the same brass batch as the altar mounts.
    for (const side of [-1, 1]) {
      let previous;
      for (let i = 0; i <= 8; i++) {
        const a = i / 8 * Math.PI * 1.7, r = .105 * (1 - .65 * i / 8);
        const u = s * .756 + side * .085;
        const pair = [-.013, .013].map(edge => metal.vertex(
          ...F.at(u + side * Math.cos(a) * (r + edge), cornice - .15 + Math.sin(a) * (r + edge), w - .012), ...F.front));
        if (previous) metal.quad(previous[0], previous[1], pair[1], pair[0]);
        previous = pair;
      }
    }
    const candle = F.at(s * .83, 0, w - .24);
    b.wax.lathe([[.035, 1.12], [.035, 1.5], [0, 1.5]], candle[0], candle[2], 5);
    b.flame.lathe([[0, 1.49], [.021, 1.52], [0, 1.59]], candle[0], candle[2], 4);
  }
  block(material, F, 0, cornice, w + .19, 2.04, .14, .43);
  block(metal, F, 0, cornice + .13, w + .18, 2.07, .034, .47);
  for (const y of [1.28, cornice - .195]) block(metal, F, 0, y, w + .125, 1.16, .025, .03);
  const head = [[-1, 0], [1, 0]];
  for (let i = 1; i < 8; i++) {
    const t = i * Math.PI / 8;
    head.push([Math.cos(t), (variant === 1 ? .26 : .49) * Math.sin(t)]);
  }
  if (variant !== 3) {
    stone.painted(4, () => stone.slab(head, [], F.at(0, cornice + .16, w + .17), F.along, UP, F.front, .19));
    metal.polygon(rosette(variant === 1 ? .105 : .19), [], F.at(0, cornice + (variant === 1 ? .29 : .38), w + .07), F.along, UP, F.front);
  }
  const centre = (cornice + 1.26) / 2;
  if (variant === 1) {
    // The restrained timber retable retains a cross without the repeated
    // sunburst formerly applied to every chapel.
    block(metal, F, 0, centre - .5, w + .105, .058, 1.07, .055);
    block(metal, F, 0, centre + .14, w + .105, .6, .06, .055);
  } else if (variant !== 3) {
    // Classical marble retables frame pale sculptural panels, as in
    // Passages 32. The reduction suggests the relief without inventing
    // an exact narrative scene or covering it with a gold sunburst.
    const panelHeight = cornice - 1.48;
    const outline = [[-.51, 0], [.51, 0], [.51, panelHeight], [-.51, panelHeight]];
    const inner = [[-.465, .045], [.465, .045], [.465, panelHeight - .045], [-.465, panelHeight - .045]];
    metal.slab(outline, [inner], F.at(0, 1.32, w + .09), F.along, UP, F.front, .025);
    retableFigure(stone, F, 0, 1.38, w + .075, panelHeight * .87);
  }
  if (variant === 3) {
    // The Lady chapel has an open Gothic canopy with a high central
    // gable, two lower arcades and a cluster of crocketed pinnacles.
    const base = cornice + .164;
    for (const i of [-1, 0, 1]) {
      const c = i * .65, a = i ? .2 : .4, rise = i ? 2.75 : 3.85;
      const arch = (r, h) => [[-r, 0], [-r, h * .39], [-r * .85, h * .59], [-r * .33, h * .77],
        [0, h], [r * .33, h * .77], [r * .85, h * .59], [r, h * .39], [r, 0]];
      const outline = [...arch(a, rise), ...arch(a - .08, rise - .24).reverse()];
      stone.slab(outline, [], F.at(c, base, w + .12), F.along, UP, F.front, .24);
      metal.slab(outline, [], F.at(c, base, w), F.along, UP, F.front, .026);
      retableFigure(stone, F, c, base + .1, w + .035, i ? 1.46 : 2.1, i === 0);
      const [x, , z] = F.at(c, 0, w + .12), y = base + rise;
      stone.lathe([[.09, y - .23], [.15, y], [.085, y + .14], [0, y + .88]], x, z, 8);
      metal.lathe([[.05, y + .62], [.08, y + .8], [0, y + 1.08]], x, z, 8);
      for (const side of [-1, 1]) {
        const [px, , pz] = F.at(c + side * a, 0, w + .12);
        stone.lathe([[.065, base], [.06, base + .6], [.088, base + .65], [0, base + 1.18]], px, pz, 6);
      }
    }
  }
}

// Racks of votive lights flank the entrance to the Lady chapel.
function votives(b, F) {
  for (const side of [-1, 1]) {
    const u = 1.68 * side;
    for (const offset of [-.49, .49]) {
      const [x, , z] = F.at(u + offset, 0, -.33);
      b.iron.lathe([[.095, 0], [.025, .12], [.022, .91]], x, z, 5);
    }
    block(b.iron, F, u, .9, -.33, 1.13, .064, .3);
    for (let i = 0; i < 8; i++) {
      const h = 1.04 + ((i * 5) % 7) * .023;
      const [x, , z] = F.at(u + (i - 3.5) * .136, 0, -.33 + .065 * (i % 2 ? 1 : -1));
      b.wax.lathe([[.027, .96], [.027, h], [0, h]], x, z, 5);
      b.flame.lathe([[0, h], [.014, h + .021], [0, h + .065]], x, z, 4);
    }
  }
}

export function buildChapelFittings(b) {
  for (const sign of [-1, 1]) {
    const bays = sign > 0 ? NAVE_CHAPELS.north : NAVE_CHAPELS.south;
    for (const j of bays) {
      const z = (j + .5) * M;
      const F = frame(sign * 2 * M, z, sign, 0);
      grille(b, F, 2.92, 2.46 + .23 * (j & 1), 1.62, j % 3 ? .48 : 0);
      // The altar is against the east partition. The centre of each
      // chapel stays accessible from the aisle, between the open leaves.
      const partition = frame(sign * (2 * M + 3.56), (j + 1) * M, 0, 1);
      altar(b, partition, -NAVE.outerWall / 2 - .63, (7 + j + (sign > 0 ? 1 : 0)) % 3);
    }
    // The two lateral bays between the narrative screens and the apse.
    for (const j of [4, 5]) {
      grille(b, frame(sign * M, (j + .5) * M, -sign, 0), M / 2 - .75, 3.62, j === 4 ? 1.55 : 0, .38);
    }
  }
  const angle = Math.PI / NAVE.apseSides;
  for (let k = 0; k < NAVE.apseSides; k++) {
    const theta = angle * (k + .5), dx = Math.cos(theta), dz = Math.sin(theta);
    const axial = k === (NAVE.apseSides - 1) / 2;
    const radius = 2 * M * Math.cos(angle / 2);
    const F = frame(dx * radius, derived.choirEnd + dz * radius, dx, dz);
    grille(b, F, 2 * M * Math.sin(angle / 2) - .5, axial ? 1.42 : 1.89, 1.58, axial ? 0 : .83);
    altar(b, F, axial ? 8.12 : 1.81, axial ? 3 : k % 3);
    if (axial) votives(b, F);
    const inner = frame(dx * radius / 2, derived.choirEnd + dz * radius / 2, -dx, -dz);
    grille(b, inner, M * Math.sin(angle / 2) - .47, 3.22, 0, 0);
  }
}
