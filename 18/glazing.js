import { Fn, If, Loop, mx_cell_noise_float, abs, atan, cos, float, max, min, mix, select, sin, smoothstep, step, vec2, vec3, vec4 } from 'three/tsl';
import { APSE_LIGHTS, CHOIR_LIGHTS } from './choir-tracery.js';
import { geometricPanel } from './glass-panels.js';
import { noise } from './noise-volume.js';
import { potpack } from 'three/addons/libs/potpack.module.js';

export const GLASS_FAMILIES = Object.freeze({ chapel: 0, nave: 1, choir: 2, northRose: 3, southRose: 4, westRose: 5, axialChoir: 6, naveChapel: 7 });
export const glassStyle = (tag, style) => style ?? [tag[3] < 0 ? 5 : 0, 1, 2 * tag[0], tag[1]];
// Radial chapel coordinates differ by roundoff despite identical shapes.
// A micron is far below both construction detail and the atlas texel.
export const glassKey = (tag, style) => [...tag, ...glassStyle(tag, style)].map(value => Math.round(value * 1e6) / 1e6).join(',');

// All openings are centred on local x = 0. Reverse alternate copies of
// a repeated design without another atlas tile. Both the visible pane and
// the sunlight projection use this same signed transform.
export function glassPlacements(windows, shapes) {
  const alternate = new Set();
  return windows.map(({ tag, style }) => {
    const key = glassKey(tag, style), { atlas } = shapes.get(key);
    if (tag[3] < 0 || style?.[0] === GLASS_FAMILIES.axialChoir) return atlas;
    if (alternate.delete(key)) {
      const flipped = atlas.clone();
      flipped.z = -flipped.z;
      return flipped;
    }
    alternate.add(key);
    return atlas;
  });
}

// Try several container proportions at startup to pack tall windows more
// tightly within the device's texture limit. Every texel and mip gutter
// is retained; no UVs are rotated. Compatibility-mode WebGPU guarantees
// 4096, so callers without a device use that safe limit.
export function packGlassAtlas(shapes, maxDimension = 4096) {
  if (!Number.isInteger(maxDimension) || maxDimension < 1) throw new RangeError('Expected a positive GPU texture dimension limit');
  let best = null;
  for (let step = 4; step <= 64; step++) {
    const scale = step / 16;
    const boxes = shapes.map((shape, index) => ({ w: shape.w, h: shape.h * scale, index }));
    const packed = potpack(boxes), width = packed.w, height = Math.round(packed.h / scale);
    if (width > maxDimension || height > maxDimension) continue;
    if (best && width * height >= best.w * best.h) continue;
    best = { w: width, h: height, boxes: boxes.map(box => ({ index: box.index, x: box.x, y: Math.round(box.y / scale) })) };
  }
  if (!best) throw new Error(`Stained-glass atlas cannot fit this GPU's ${maxDimension}px texture limit at its full resolution`);
  for (const box of best.boxes) Object.assign(shapes[box.index], { x: box.x, y: box.y });
  return { w: best.w, h: best.h };
}

export function insideGlass([half, spring, rise, sill], x, y) {
  if (sill < 0) return x * x + (y - spring) ** 2 <= half * half + 1e-9;
  if (y < sill || Math.abs(x) > half) return false;
  if (y <= spring) return true;
  const radius = (half * half + rise * rise) / (2 * half), centre = half - radius;
  return (Math.abs(x) - centre) ** 2 + (y - spring) ** 2 <= radius * radius + 1e-9;
}

// Same placement as the shader: centres coincide with the stone lights.
export function sublightAt(x, [, count, spacing]) {
  const index = Math.max(0, Math.min(count - 1, Math.floor(x / spacing + count / 2)));
  return { index, centre: (index - (count - 1) / 2) * spacing };
}

// Measured RGBA atlas samples, weighted by window area and multiplicity.
// The same clamp is applied in the visible glass and the sun transmission.
export function meanTransmission(rgba, weights, gain = 1) {
  let sum = 0, total = 0;
  for (let i = 0; i < weights.length; i++) {
    const at = i * 4, w = weights[i];
    sum += w * (Math.min(1, rgba[at] * gain) * .2126 + Math.min(1, rgba[at + 1] * gain) * .7152 + Math.min(1, rgba[at + 2] * gain) * .0722);
    total += w;
  }
  return total > 0 ? sum / total : 0;
}

export function calibrateTransmission(baseline, current, weights) {
  const target = meanTransmission(baseline, weights);
  if (target === 0) return { gain: 0, baseline: 0, current: 0 };
  let lo = 0, hi = 1;
  while (meanTransmission(current, weights, hi) < target && hi < 64) hi *= 2;
  if (meanTransmission(current, weights, hi) + 1e-7 < target) throw new Error('Glass atlas cannot reproduce the baseline transmission');
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (meanTransmission(current, weights, mid) < target) lo = mid; else hi = mid;
  }
  const gain = (lo + hi) / 2;
  return { gain, baseline: target, raw: meanTransmission(current, weights), current: meanTransmission(current, weights, gain) };
}

const below = (lo, hi, x) => smoothstep(lo, hi, x).oneMinus();
const filled = (distance, px) => below(px.negate(), px, distance);
const line = (distance, half, px) => {
  const width = px.max(1e-6);
  return min(distance.add(width.mul(.5)), half).sub(max(distance.sub(width.mul(.5)), float(half).negate())).div(width).clamp(0, 1);
};

function archDistance(x, y, half, spring, rise, sill) {
  const radius = half.mul(half).add(rise.mul(rise)).div(half.mul(2)).max(.001), centre = half.sub(radius);
  return min(mix(half.sub(abs(x)), radius.sub(vec2(abs(x).sub(centre), y.sub(spring)).length()), step(spring, y)), y.sub(sill));
}

// Nearest feature distance of a jittered grid, the distance to the nearest
// cell's edge (the bisector with the second nearest feature: a true
// distance, so its lead can be filtered like a line), and the nearest cell.
export const voronoi = Fn(([pt]) => {
  const cell = pt.floor(), fr = pt.fract();
  const d1 = float(9).toVar(), d2 = float(9).toVar(), r1 = vec2(0).toVar(), r2 = vec2(0).toVar(), id = vec2(0).toVar();
  Loop(3, 3, ({ i, j }) => {
    const o = vec2(float(i).sub(1), float(j).sub(1)), k = cell.add(o);
    const jitter = vec2(mx_cell_noise_float(vec3(k, 1)), mx_cell_noise_float(vec3(k, 2))).mul(.8).add(.1);
    const rel = o.add(jitter).sub(fr), dd = rel.dot(rel);
    If(dd.lessThan(d1), () => { d2.assign(d1); r2.assign(r1); d1.assign(dd); r1.assign(rel); id.assign(k); }).ElseIf(dd.lessThan(d2), () => { d2.assign(dd); r2.assign(rel); });
  });
  return vec4(d1.sqrt(), d2.sub(d1).div(r2.sub(r1).length().mul(2).max(1e-6)), id);
});

function roseDrawing(local, tag, family, px, colour, lead) {
  const hw = tag.x, p = vec2(local.x, local.y.sub(tag.y)), radius = p.length(), r = radius.div(hw), angle = atan(p.y, p.x);
  const south = family.equal(GLASS_FAMILIES.southRose), north = family.equal(GLASS_FAMILIES.northRose);
  const sectors = select(south, float(24), select(north, float(20), float(16)));
  // Durand's north and west lights begin on the positive X axis. South
  // has twelve pairs, each offset half a 24-sector step from the axes.
  const sector = angle.mul(sectors.div(Math.PI * 2)).sub(select(south, float(.5), float(0)));
  const nearest = sector.round(), index = nearest.add(48), parity = index.mod(2);
  const petal = sector.sub(nearest).mul(Math.PI * 2).div(sectors);
  const folded = vec2(sin(petal).mul(radius), cos(petal).mul(radius));
  const ruby = vec3(.31, .012, .026), cobalt = vec3(.012, .035, .27);
  const amber = vec3(.39, .21, .036), ivory = vec3(.33, .34, .29), emerald = vec3(.022, .19, .12);
  const grid = vec2(folded.x.add(folded.y.mul(.55)), folded.y.sub(folded.x.mul(.65))).div(.18);
  const cell = grid.fract().sub(.5), id = grid.floor();
  const piece = sin(id.dot(vec2(12.9898, 78.233)).add(index.mul(19.19))).mul(4375.8545).fract();
  const cut = min(float(.5).sub(abs(cell.x)), float(.5).sub(abs(cell.y))).mul(.1425);
  const mosaic = select(piece.lessThan(.45), cobalt, select(piece.lessThan(.76), ruby, select(piece.lessThan(.90), amber, ivory)));
  const detail = float(1).toVar();
  colour.assign(mosaic);
  lead.assign(line(cut, .006, px));

  If(south, () => {
    // Twenty-four alternating tapered lozenges follow the paired flames.
    const scale = hw.mul(.095), fp = px.div(scale);
    const q = vec2(folded.x.div(scale), folded.y.div(hw).sub(.61).div(.36));
    const bend = sin(q.y.mul(Math.PI * .5)).mul(parity.mul(2).sub(1)).mul(.16);
    const distance = abs(q.x.sub(bend)).mul(1.1).add(abs(q.y).mul(.7)).sub(.7);
    const pane = filled(distance, fp), inner = filled(distance.add(.20), fp);
    detail.assign(max(pane, smoothstep(.84, .89, r)));
    const main = mix(ruby, cobalt, parity);
    const band = q.y.mul(3.5).add(index.mul(.5)), bandID = band.floor().add(12).mod(5);
    const inset = select(bandID.lessThan(1), amber, select(bandID.lessThan(2), ivory, select(bandID.lessThan(3), emerald, main)));
    // The real south glass has bright little cuts within a dark jewel
    // field. Break up the long abstract flames rather than bleaching the
    // broad spaces between them into a continuous pale fan.
    const ground = mix(main.mul(.55), mosaic.mul(.76), smoothstep(.84, .89, r));
    colour.assign(mix(ground, main, pane));
    colour.assign(mix(colour, inset, inner));
    colour.assign(mix(colour, amber, line(abs(distance.add(.11)), .014, fp).mul(pane)));
    const cross = q.y.mul(6).add(q.x.mul(.7));
    const joins = line(cross.sub(cross.round()).abs().div(6), .008, fp).mul(inner);
    lead.assign(max(line(cut, .0075, px).mul(detail), max(line(abs(distance), .026, fp), max(line(abs(distance.add(.20)), .018, fp), joins))));
    lead.assign(max(lead, line(band.sub(band.round()).abs().div(3.5), .012, fp).mul(inner)));
  }).ElseIf(family.equal(GLASS_FAMILIES.westRose), () => {
    // Nested kites and pointed lens ribbons occupy sixteen main lights.
    const scale = hw.mul(.105), fp = px.div(scale);
    const q = vec2(folded.x.div(scale), folded.y.div(hw).sub(.61).div(.36));
    const kite = abs(q.x.add(q.y.mul(.12))).add(abs(q.y).mul(.72)).sub(.75);
    const pane = filled(kite, fp);
    detail.assign(pane);
    const lens = vec2(abs(q.x).add(.67), q.y.add(.10)).length().sub(1.05);
    colour.assign(mix(cobalt, mix(ruby, cobalt.mul(.8), parity), pane));
    colour.assign(mix(colour, ivory, line(abs(kite.add(.13)), .034, fp).mul(pane)));
    colour.assign(mix(colour, amber, line(abs(lens), .033, fp).mul(pane)));
    const inset = filled(lens.add(.075), fp).mul(pane);
    const band = q.y.mul(4).add(index.mul(.5)), bandID = band.floor().add(12).mod(4);
    const fragments = select(bandID.lessThan(1), ivory, select(bandID.lessThan(2), emerald, select(bandID.lessThan(3), ruby, amber)));
    colour.assign(mix(colour, fragments, inset));
    lead.assign(max(line(abs(kite), .018, fp), max(line(abs(kite.add(.13)), .010, fp), line(abs(lens.add(.075)), .012, fp)).mul(pane)));
    lead.assign(max(lead, line(band.sub(band.round()).abs().div(4), .013, fp).mul(inset)));
    lead.assign(max(lead, line(abs(q.x.add(sin(q.y.mul(8)).mul(.13))), .012, fp).mul(inset)));
    // Small interstitial diamonds repeat between the main pointed ribbons.
    const between = sector.sub(.5), a = between.sub(between.round()).mul(Math.PI * 2).div(sectors);
    const x = sin(a).mul(r), y = cos(a).mul(r);
    const row = y.sub(.35).div(.2).round().clamp(0, 2), dy = y.sub(row.mul(.2).add(.35));
    const diamond = abs(x).add(abs(dy).mul(.62)).sub(.035), dp = px.div(hw);
    const accent = filled(diamond, dp).mul(smoothstep(.23, .28, r));
    colour.assign(mix(colour, amber, accent));
    lead.assign(max(lead, line(abs(diamond), .0017, dp).mul(smoothstep(.23, .28, r))));
  }).Else(() => {
    // The north rose is predominantly cobalt and violet. Keep its pale
    // pieces as small highlights, unlike the warmer south and west glass.
    const violet = vec3(.10, .017, .21);
    const northMosaic = select(piece.lessThan(.58), cobalt, select(piece.lessThan(.80), violet, select(piece.lessThan(.89), ruby, select(piece.lessThan(.92), amber, ivory))));
    const q = folded.div(hw);
    const rayX = abs(q.x).sub(q.y.mul(.077)).div(.025), rayY = q.y.sub(.545).div(.175);
    const rayShape = abs(rayX).add(rayY.mul(rayY).mul(.9)).sub(1);
    const rayPane = filled(rayShape, px.div(hw.mul(.025))).mul(step(.37, q.y)).mul(step(q.y, .72));
    const ray = smoothstep(.37, .40, r).mul(below(.69, .72, r));
    const diagonal = vec2(folded.x.add(folded.y), folded.x.sub(folded.y)).div(.25);
    const joins = min(diagonal.x.sub(diagonal.x.round()).abs(), diagonal.y.sub(diagonal.y.round()).abs()).mul(.25);
    const ground = mix(cobalt.mul(.68), violet.mul(.53), piece);
    colour.assign(mix(ground, northMosaic, rayPane));
    colour.assign(mix(colour, mix(ivory, cobalt, step(.60, piece)), ray.mul(parity).mul(rayPane).mul(.28)));
    lead.assign(max(line(cut, .006, px).mul(rayPane), line(abs(rayShape).mul(hw).mul(.025), .008, px).mul(ray)));
    lead.assign(max(lead, line(joins, .006, px).mul(rayPane)));
    const scale = hw.mul(.105), fp = px.div(scale);
    const foil = vec2(folded.x, folded.y.sub(hw.mul(.827))).div(scale);
    const diamond = abs(foil.x).add(abs(foil.y)).sub(.79), inner = diamond.add(.24);
    colour.assign(mix(colour, ivory, filled(diamond, fp)));
    colour.assign(mix(colour, mix(violet, cobalt, parity), filled(inner, fp)));
    colour.assign(mix(colour, amber, filled(inner.add(.29), fp)));
    lead.assign(max(lead, max(line(abs(diamond), .016, fp), max(line(abs(inner), .014, fp), line(abs(inner.add(.29)), .012, fp)))));
    const between = sector.sub(.5), a = between.sub(between.round()).mul(Math.PI * 2).div(sectors);
    const small = abs(sin(a).mul(r)).add(abs(cos(a).mul(r).sub(.91))).sub(.026), dp = px.div(hw);
    colour.assign(mix(colour, mix(amber, ruby, parity), filled(small, dp)));
    lead.assign(max(lead, line(abs(small).mul(hw), .007, px)));
  });

  If(family.greaterThan(GLASS_FAMILIES.northRose), () => {
    // A slender annulus ties the tips of the separate stone lights together.
    // Alternating small quadrilateral cuts pick up its rhythm at a distance.
    const radPx = px.div(hw), ringD = abs(r.sub(.884)).sub(.023);
    const segment = sector.mul(4).floor().mod(2);
    colour.assign(mix(colour, mix(amber, ruby, segment), filled(ringD, radPx)));
    lead.assign(max(lead, line(abs(ringD), .0023, radPx)));

    // Faceted inlays lie inside each main light with a clear margin around
    // them. Their opposite halves transmit different colours through the cut.
    const q = vec2(folded.x.div(hw), folded.y.div(hw).sub(select(south, .65, .69)));
    const inlay = abs(q.x).mul(select(south, 1.65, 1.2)).add(abs(q.y).mul(.70)).sub(.048);
    const jewel = mix(emerald, cobalt, parity);
    colour.assign(mix(colour, ivory, filled(inlay, radPx)));
    colour.assign(mix(colour, mix(jewel, amber, step(0, q.x)), filled(inlay.add(.010), radPx)));
    lead.assign(max(lead, max(line(abs(inlay), .0027, radPx), line(abs(q.x), .0017, radPx).mul(filled(inlay, radPx)))));
    lead.assign(max(lead, line(cut, .0075, px).mul(detail)));
  });

  const centreRadius = select(north, .36, .125), centre = below(centreRadius.sub(.005), centreRadius.add(.010), r);
  const centreAngle = select(north, angle.add(Math.PI / 2).mul(5), angle.mul(6)), spokes = abs(sin(centreAngle)).mul(radius);
  colour.assign(mix(colour, mix(cobalt, ruby, step(0, sin(centreAngle))), centre));
  lead.assign(max(lead, max(line(spokes, .007, px).mul(centre), line(r.sub(centreRadius).abs().mul(hw), .010, px))));
  // Smaller, individually cut and fired pieces sit inside the large
  // ornaments. The display and the transmitted sunlight both read this
  // drawing from the same baked atlas, including the narrow solder lines.
  const cuts = voronoi(p.mul(7.5)).toVar();
  const tint = mx_cell_noise_float(vec3(cuts.zw, 7)).toVar();
  const fire = mx_cell_noise_float(vec3(cuts.zw, 15)).toVar();
  const silver = select(north, .84, .94);
  const pale = step(silver, tint);
  const fragment = select(tint.lessThan(.22), cobalt, select(tint.lessThan(.48), ruby, select(tint.lessThan(.73), emerald, amber)));
  const base = select(r.greaterThan(1), mosaic, colour);
  const fleck = mix(base, fragment, step(.7, fire).mul(.49));
  const dyed = mix(fleck, ivory.mul(fire.add(1.1)), pale);
  const joint = cuts.y.div(7.5);
  const brush = below(.008, .025, joint).mul(.29);
  lead.assign(max(lead, line(joint, .0065, px)));
  const attenuation = mix(.08, .35, smoothstep(.05, .3, dyed.dot(vec3(.21, .72, .07))));
  const firing = fire.mul(.84).add(.56).mul(brush.oneMinus());
  colour.assign(dyed.mul(firing).mul(select(north, .89, attenuation)));
}

// The paired trefoils and the six-lobed wheel have their own radial
// leadwork. Fold each lobe around its axis, including the vertical axis
// of the two smaller foils. This drawing runs only when baking the atlas.
function foilGlass(p, wheel, apse, high, axial, px, colour, lead, quarries, diamond) {
  const n = select(wheel, 6, 3), sector = atan(p.y, p.x).sub(select(wheel, 0, Math.PI / 2)).mul(n).div(2 * Math.PI);
  const phase = sector.sub(sector.round()).mul(2 * Math.PI).div(n);
  const r = p.length(), u = sin(phase).mul(r), v = cos(phase).mul(r);
  const lobe = vec2(u, v.sub(select(wheel, .64, .505))).length();
  const edge = select(wheel, .36, .495).sub(lobe);
  const petals = abs(u).mul(select(wheel, 1.26, .92)).add(abs(v.sub(.56)).mul(.63));
  const star = r.add(cos(phase.mul(n)).mul(.055));
  const grid = p.mul(select(wheel, 11.5, 6.5)), pieces = voronoi(grid).toVar();
  const tint = mx_cell_noise_float(vec3(pieces.zw, 73));
  const silver = vec3(.36, .38, .35), gold = vec3(.29, .13, .014);
  const ruby = vec3(.142, .004, .012), lapis = vec3(.004, .024, .144);
  const field = select(axial, mix(lapis, ruby, step(.79, tint)), quarries);
  const rim = select(tint.lessThan(.63), lapis, gold);
  // Keep the surrounding diamond lattice visible in the pale lights.
  // A fine line of silver stain and blue fragments follows each lobe.
  const band = abs(edge.sub(.103)).sub(select(axial, .039, .024));
  const enamel = select(axial, rim, mix(quarries, rim, step(.31, tint).mul(.73)));
  colour.assign(mix(mix(quarries, field, step(.06, edge)), enamel, filled(band, px)));
  const petal = select(axial, select(tint.lessThan(.46), ruby, silver), mix(silver, gold, step(.85, tint)));
  colour.assign(mix(colour, petal, filled(petals.sub(.133), px)));
  colour.assign(mix(colour, select(tint.greaterThan(.55), gold, silver), filled(star.sub(.293), px)));
  colour.assign(mix(colour, select(v.add(abs(u)).lessThan(.115), gold, lapis), filled(r.sub(.16), px)));
  const cuts = min(abs(band), min(abs(petals.sub(.133)), min(abs(star.sub(.293)), abs(r.sub(.16)))));
  const solder = min(cuts, abs(u).add(step(.19, petals)));
  const width = select(wheel, .0042, .006);
  const facets = line(pieces.y.div(select(wheel, 11.5, 6.5)), width, px);
  lead.assign(max(line(solder, width, px), select(axial.or(r.lessThan(.28)), facets, diamond)));
  // The lower gallery has a second, recessed glazing plane. Spread
  // small coloured diamonds across it so they read from oblique views.
  If(apse.and(high.not()), () => {
    const distance = abs(u).add(abs(v.sub(.52)));
    const tile = select(sector.round().equal(0), ruby, vec3(.014, .115, .09));
    const piece = select(distance.lessThan(.072), gold, tile);
    colour.assign(mix(colour, piece, filled(distance.sub(.145), px)));
    lead.assign(max(lead, line(abs(distance.sub(.145)), .008, px)));
  });
  // The spokes of the east wheel frame alternating floral diamonds.
  // Continue the radial ironwork into the round central pane, with a
  // fine gold ring on the pale copies in the surrounding windows.
  If(apse.and(wheel), () => {
    const spoke = sector.round(), h = abs(u), k = abs(v.sub(.572));
    const flower = min(vec2(h, k.sub(.101)).length(), vec2(h.sub(.084), k).length()).sub(.071);
    const border = abs(flower).sub(.013);
    const ring = abs(r.sub(.224)).sub(.019);
    const lozenge = abs(p.x).add(abs(p.y));
    const boss = lozenge.sub(.079);
    const stripe = abs(v.sub(.854)).add(h.mul(.42)).sub(.046);
    const alternating = select(abs(spoke).mod(2).equal(0), ruby, lapis);
    const bloom = select(flower.lessThan(0), alternating, lapis.mul(.73));
    const tip = select(tint.lessThan(.66), lapis, select(tint.lessThan(.81), gold, ruby));
    const enamel = select(r.greaterThan(.755), tip, bloom);
    const band = select(r.lessThan(.31), ring, select(r.greaterThan(.755), stripe, border));
    const centre = select(lozenge.lessThan(.145), lapis, select(tint.lessThan(.38), gold, select(tint.lessThan(.71), ruby, lapis)));
    const gilded = select(axial, select(r.lessThan(.31), centre, enamel), quarries);
    const edge = select(r.lessThan(.31), gold, select(axial, silver, mix(gold, quarries, .66)));
    const accent = select(axial, 1, select(r.lessThan(.31), 1, .36));
    colour.assign(mix(gilded, edge, filled(band, px).mul(accent)));
    colour.assign(mix(colour, select(axial, silver, lapis), filled(boss, px)));
    const bars = line(h, .011, px).mul(step(.292, r));
    const seams = min(abs(boss), abs(band).add(select(axial.or(r.lessThan(.31)), 0, 1)));
    lead.assign(max(max(bars, line(seams, .004, px)), select(axial, facets, diamond)));
  });
  colour.mulAssign(tint.mul(.52).add(.74).mul(smoothstep(.002, .032, solder).mul(.23).add(.77)));
}

export function cathedralGlass(local, tag, style, grisaille) {
  const family = style.x, count = style.y.max(1), spacing = style.z.max(.1);
  const hw = tag.x, spring = tag.y, rise = tag.z, sill = tag.w;
  const isRose = sill.lessThan(0), y = local.y;
  const outer = archDistance(local.x, y, hw, spring, rise, sill);
  const radius = vec2(local.x, y.sub(spring)).length();
  // The two transept roses share their atlas squares with the pierced
  // spandrels below them. Leave a dark gutter outside the circular rim.
  const transept = family.equal(GLASS_FAMILIES.northRose).or(family.equal(GLASS_FAMILIES.southRose));
  const corner = min(min(hw.sub(abs(local.x)), y.sub(spring.sub(hw))), min(spring.sub(y), radius.sub(hw).sub(.11)));
  const roseEdge = max(hw.sub(radius), select(transept, corner, -1));
  const edge = select(isRose, roseEdge, outer);
  const density = noise(vec3(local.mul(vec2(.7, 1.8)), family.mul(2.1)), .5).level(0).toVar();
  const pattern = Fn(() => {
    const px = max(local.dFdx().length(), local.dFdy().length()).max(.001).toVar();
    const index = local.x.div(spacing).add(count.mul(.5)).floor().clamp(0, count.sub(1));
    const lightX = local.x.sub(index.sub(count.sub(1).mul(.5)).mul(spacing));
    const lightHalf = spacing.mul(.5).sub(.035).max(.12), head = style.w;
    const lightEdge = archDistance(lightX, y, lightHalf, head, lightHalf.mul(2.2), sill);
    const withinLight = step(0, lightEdge), borderD = min(outer, lightEdge);
    const border = below(.055, .065, borderD).mul(withinLight), borderLead = line(borderD.sub(.065).abs(), .005, px);
    const glassY = y.sub(sill);
    // The choir photographs have four to six small diamond quarries
    // across each light, with scattered fragments of silver stain. The
    // vertical straps and their joints follow the individual stone jambs.
    const axial = family.equal(GLASS_FAMILIES.axialChoir);
    const choirGlass = family.equal(GLASS_FAMILIES.choir).or(axial);
    const apse = choirGlass.and(count.equal(4)).and(abs(hw.sub(APSE_LIGHTS.half)).lessThan(.001));
    const sixLights = choirGlass.and(count.equal(6));
    const pitch = select(choirGlass, spacing.mul(.21).clamp(.142, .185), .235);
    const ripple = noise(vec3(local.mul(vec2(1.65, .72)), family), 1.25).level(0).toVar();
    const warp = density.rg.sub(.5).mul(.024).add(ripple.rg.sub(.5).mul(.014));
    const leadX = lightX.add(warp.x).add(glassY.mul(.89)).div(pitch);
    const leadY = lightX.add(warp.y).sub(glassY.mul(.89)).div(pitch);
    const leadHalf = density.b.mul(.0016).add(.0036);
    const cell = vec2(leadX.fract(), leadY.fract()).sub(.5);
    const paneEdge = float(.5).sub(max(abs(cell.x), abs(cell.y))).mul(pitch);
    const diamond = line(paneEdge, leadHalf, px);
    const quarry = vec2(leadX, leadY).floor();
    const tint = mx_cell_noise_float(vec3(quarry, index.add(family.mul(11)))).toVar();
    const neutral = mix(vec3(.27, .32, .34), vec3(.43, .43, .373), tint)
      .mul(density.r.mul(.24).add(.88)).mul(ripple.g.mul(.27).add(.865));
    const inset = abs(cell.x).add(abs(cell.y)).sub(.16).mul(pitch);
    const marked = quarry.x.add(quarry.y.mul(3)).mod(7).equal(0);
    const jewel = filled(inset, px).mul(marked);
    const borderPiece = glassY.div(.18).floor().add(index).mod(3);
    const ribbon = select(borderPiece.lessThan(1), vec3(.22, .035, .045), select(borderPiece.lessThan(2), vec3(.25, .16, .048), vec3(.065, .19, .14)));
    const join = glassY.div(.196).add(index.mul(.47));
    const silverJoin = join.fract().sub(.5).abs().mul(.196);
    const strip = select(index.mod(2).lessThan(1), vec3(.01, .048, .29), vec3(.34, .19, .021));
    const flashed = mx_cell_noise_float(vec3(join.floor(), index, step(0, lightX)));
    const choirRibbon = mix(strip.mul(flashed.mul(.62).add(.68)), neutral, below(.008, .015, silverJoin));
    const borderColour = select(choirGlass, choirRibbon, ribbon);
    const shardD = cell.x.add(cell.y.mul(select(tint.greaterThan(.926), -1, 1))).sub(.24).mul(pitch);
    const amberPane = step(.986, tint), shardMask = step(.869, tint).sub(amberPane);
    const shard = max(amberPane, filled(shardD.negate(), px).mul(shardMask));
    const amber = mix(vec3(.24, .105, .019), vec3(.44, .29, .055), tint.mul(29).fract());
    const quarries = select(choirGlass, mix(neutral, amber, shard), mix(neutral, vec3(.14, .19, .21), jewel));
    const quarryPaint = line(abs(abs(cell.x).add(abs(cell.y)).sub(.34)).mul(pitch), .0021, px)
      .mul(step(.83, tint)).mul(choirGlass.not());
    const edgeWash = below(.003, .019, paneEdge).mul(tint.mul(.13).add(.12));
    const pale = mix(quarries.mul(float(1).sub(quarryPaint.mul(.22)).sub(edgeWash)), borderColour, border);
    const insetLead = select(choirGlass, line(abs(shardD), .004, px).mul(shardMask), line(abs(inset), .004, px).mul(marked));
    const joints = select(choirGlass, line(silverJoin.sub(.013).abs(), .004, px), diamond);
    const lead = max(mix(max(diamond, insetLead), joints, border), borderLead).toVar(), colour = pale.toVar();

    const chapel = family.equal(GLASS_FAMILIES.naveChapel), radial = family.equal(GLASS_FAMILIES.chapel);
    If(chapel.or(choirGlass).or(radial).and(apse.not()), () => {
      const span = head.sub(sill).max(.2);
      // Keep the proportions of the panels in the smaller transept
      // galleries and the tall radiating chapels.
      const rows = select(radial, span.div(spacing.mul(2.65)).round().clamp(1, 6), select(axial, span.div(spacing.mul(2.65)).round().clamp(1, 2), 1));
      // Short axial lights form the galleries below the transept roses.
      // Their panels fill the entire opening, right to the cusps.
      const gallery = axial.and(span.lessThan(3));
      const height = select(radial.or(gallery), span, min(span.mul(.92), spacing.mul(2.85).mul(rows)));
      const bottom = span.sub(height).mul(select(chapel, .52, .15));
      const bandY = glassY.sub(bottom).div(height), row = bandY.mul(rows);
      const register = step(0, bandY).mul(step(bandY, 1)).mul(withinLight);
      const u = lightX.div(lightHalf.mul(2)).add(.5);
      // A different pair of plates for each family of windows.
      const plate = select(radial, 2, select(chapel.or(axial), 0, 1));
      const variant = index.mul(3).add(row.floor().mul(5));
      const t = row.fract(), bend = sin(index.mul(1.71).add(row.floor().mul(2.37))).mul(.018);
      // A gentle monotonic remapping varies the proportions within each
      // register while preserving its two ends and the stone light axis.
      const panelY = t.add(sin(t.mul(Math.PI * 2)).mul(bend));
      const panel = geometricPanel(u, panelY, variant, plate).toVar();
      const absorption = mix(.38, .72, smoothstep(.07, .33, panel.rgb.dot(vec3(.21, .72, .07))));

      // Small pale cuts in the side windows interrupt the repeating
      // registers and give the blue a silvery cast in transmitted light.
      const gris = select(radial, mix(.08, .27, tint), float(0));
      const silver = vec3(panel.rgb.dot(vec3(.21, .72, .07)));
      const pieces = mix(panel.rgb, silver, gris).mul(absorption).mul(ripple.g.mul(.5).add(.75)).toVar();
      const panelLead = panel.a.toVar();
      If(gallery, () => {
        // The short gallery lights have many smaller leaded fragments in
        // the photographs. Keep that dark structure legible in direct sun
        // instead of displaying enlarged uninterrupted colour blocks.
        const cuts = voronoi(vec2(lightX, glassY).mul(9.5).add(vec2(index.mul(3.17), 0))).toVar();
        const fire = mx_cell_noise_float(vec3(cuts.zw, index.add(39))).toVar();
        const joint = cuts.y.div(9.5);
        const paintedEdge = below(.004, .014, joint).mul(.20);
        const luminance = pieces.dot(vec3(.2126, .7152, .0722));
        pieces.assign(mix(pieces, vec3(luminance), fire.mul(.08).add(.08)));
        pieces.mulAssign(fire.mul(.24).add(.88).mul(paintedEdge.oneMinus()));
        panelLead.assign(max(panelLead, line(joint, .0045, px)));
      });
      colour.assign(mix(pale, pieces, register));
      lead.assign(mix(lead, panelLead, register));
    });
    // The axial and radiating chapel programmes continue through
    // their pointed heads. The nave and side choir keep clear quarries.
    If(axial.or(radial).and(apse.not()), () => {
      const inHead = step(head, y);
      // Irregular leaded pieces run through the cusps. Clusters of
      // pale glass punctuate the small blue and ruby pieces.
      const cuts = voronoi(local.mul(8.5)).toVar();
      const fire = mx_cell_noise_float(vec3(cuts.zw, 23)).toVar();
      const glass = select(fire.lessThan(.50), vec3(.007, .018, .095),
        select(fire.lessThan(.78), vec3(.13, .008, .018),
          select(fire.lessThan(.91), vec3(.16, .082, .016), vec3(.225, .24, .22))));
      colour.assign(mix(colour, glass.mul(tint.mul(.45).add(.58)), inHead));
      lead.assign(mix(lead, line(cuts.y.div(8.5), .006, px), inHead));
    });
    If(apse.or(sixLights), () => {
      const { upper, gallery } = APSE_LIGHTS, wide = CHOIR_LIGHTS.upper;
      const high = head.sub(sill).greaterThan(4);
      const height = head.sub(sill).add(select(sixLights, wide.rise, select(high, upper.rise, gallery.rise)));
      // The eastern registers continue up to the cusps. Narrow fields of
      // pale glass, emerald and gold break up the long blue and ruby bands.
      If(axial, () => {
        const row = glassY.div(height).clamp(0, .9999).mul(select(high, 4, 2));
        const band = row.floor().add(index);
        const u = lightX.div(spacing).add(.5), v = row.fract();
        const panel = geometricPanel(u, v, band, select(band.mod(3).equal(0), 2, 0)).toVar();
        const cuts = voronoi(vec2(lightX, glassY).mul(13).add(vec2(index.mul(8.73), 0))).toVar();
        const fire = mx_cell_noise_float(vec3(cuts.zw, 47)).toVar();
        const distance = abs(u.sub(.5)).mul(1.53).add(abs(v.sub(.5)));
        const jewel = select(band.mod(2).equal(0), vec3(.008, .131, .086), vec3(.335, .164, .022));
        const accent = select(fire.lessThan(.67), jewel, vec3(.37, .387, .342));
        const facet = step(.86, fire).mul(.42).add(filled(distance.sub(.32), float(.015)).mul(.58));
        const paleBand = select(high, .038, .137);
        colour.assign(mix(panel.rgb.mul(.51), accent, facet.add(paleBand).min(1))
          .mul(fire.mul(.44).add(.78)).mul(ripple.r.mul(.38).add(.81)));
        const rules = min(cuts.y.div(13), abs(distance.sub(.32)).mul(.32));
        lead.assign(max(panel.a, line(rules, .0038, px)));
      });
      If(glassY.greaterThan(height.add(.016)), () => {
        const centre = select(sixLights, wide.wheel, upper.wheel);
        const radius = select(sixLights, wide.wheelRadius, upper.wheelRadius);
        const wheel = high.and(glassY.greaterThan(centre.sub(radius).sub(.04)));
        const scale = select(wheel, radius, select(sixLights, wide.radius, select(high, upper.radius, gallery.radius)));
        const cy = select(wheel, centre, select(sixLights, wide.foil, select(high, upper.foil, gallery.foil)));
        const x = select(wheel, local.x, abs(local.x).sub(hw.mul(.5)));
        foilGlass(vec2(x, glassY.sub(cy)).div(scale), wheel, apse, high, axial.and(high), px.div(scale), colour, lead, quarries, diamond);
      });
    });
    If(isRose, () => roseDrawing(local, tag, family, px, colour, lead));
    const luminance = colour.dot(vec3(.2126, .7152, .0722));
    const desaturate = grisaille.mul(select(family.equal(GLASS_FAMILIES.nave), float(.28), float(.065)));
    const transmission = mix(colour, vec3(luminance), desaturate).mul(density.g.mul(.12).add(.94));
    const interval = select(apse, .454, .72);
    const barY = glassY.div(interval).fract().sub(.5).abs().mul(interval);
    const bars = line(barY, select(apse, .013, .016), px)
      .mul(select(isRose.or(apse.or(sixLights).and(y.greaterThan(head))), 0, 1));
    const opaque = max(lead, bars).clamp(0, 1);
    return vec4(transmission.mul(opaque.oneMinus()), opaque);
  })().toVar();
  return { clear: pattern.rgb, opaque: pattern.a, texture: density, edge };
}
