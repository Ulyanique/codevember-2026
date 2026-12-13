import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RedFormat, RepeatWrapping } from 'three/webgpu';

// Shallow relief is read in metres by the normal shader. The repeat
// wraps around each capital an integral number of times.
function die(name, width, height, relief) {
  const data = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const h = relief((x + .5) / width, (y + .5) / height);
    data[y * width + x] = Math.round(255 * Math.max(0, Math.min(1, h)));
  }
  const map = new DataTexture(data, width, height, RedFormat);
  map.name = name;
  map.generateMipmaps = true;
  map.minFilter = LinearMipmapLinearFilter;
  map.magFilter = LinearFilter;
  map.wrapS = map.wrapT = RepeatWrapping;
  map.needsUpdate = true;
  return map;
}

// A pointed leaf with a raised midrib. Measure across and along the blade
// so that the lobes of a spray can turn outwards as they rise.
function blade(x, y, dx, dy, width) {
  const t = (x * dx + y * dy) / (dx * dx + dy * dy);
  if (t <= 0 || t >= 1) return 0;
  const u = (x * dy - y * dx) / (Math.hypot(dx, dy) * width);
  const section = Math.max(0, 4 * t * (1 - t) - u * u);
  return Math.sqrt(section) * (.68 + .32 * Math.exp(-32 * u * u));
}

// Leaf fans meet at half-pitch intervals. Alternate broad blades, narrow
// blades and inward curls on the top row. Keep the same lower spray at
// both ends of the strip so it closes even around an odd number of leaves.
function crocket(x, y, style) {
  const u = Math.abs(x - Math.round(x)), narrow = style % 2, roll = style >> 1;
  const stem = blade(u, y, 0, .54, .052);
  const tip = blade(u, y - .24, 0, .416, .13 - .04 * narrow);
  const side = blade(u, y - .18, .24 + .07 * narrow, .39, .109);
  const outer = blade(u, y - .1, .455, .22 + .05 * roll, .089);
  const edge = blade(u - .21, y - .23, .19, .19, .052);
  const vein = blade(u - .015, y - .34, .14, .21 + .08 * narrow, .063);
  const curl = Math.hypot((u - .29) / .13, (y - .48 - .034 * roll) / .094);
  return Math.max(stem * .73, tip, side * .84, outer * .7, edge * .76, vein * .91,
    .93 - 1.37 * Math.abs(curl - .66), .72 - curl * 1.23);
}

export const foliageMap = die('Limestone foliage', 512, 128, (x, y) => {
  const u = x * 4;
  return Math.max(crocket(u, y, 0), .92 * crocket(u - .5, y - .34, Math.floor(u)));
});

// The high backs have small staggered fleurs-de-lys between the ribs.
function lily(x, y) {
  const u = Math.abs(x - Math.round(x));
  const petal = blade(u, y, 0, .38, .083);
  const lobe = blade(u, y - .11, .215, .125, .068);
  const curl = blade(u - .18, y - .23, .063, -.082, .037);
  const foot = blade(u, y - .12, .13, -.077, .034);
  const belt = Math.min(1, (.128 - u) * 85, (.025 - Math.abs(y - .118)) * 105);
  return Math.max(petal, lobe, curl, foot, belt);
}
// One panel per seat. Draw the stepped stiles, ogee reveal, pierced
// spandrels and staggered lilies in a single mipmapped height field.
// The same cut darkens the heartwood and recesses the surface.
export const fleurMap = die('Stall backs', 192, 768, (x, y) => {
  const u = Math.abs(x - .5), h = y * 2.85;
  const arch = 2.72 - .76 * (1 - Math.sqrt(Math.max(0, 1 - u * 2.25))) - .48 * u;
  const groove = (d, r) => Math.max(0, 1 - Math.abs(d) / r);
  const inset = Math.max(u - .377, .135 - h, h - arch);
  const frame = Math.max(groove(inset, .023), groove(inset + .038, .009),
    .82 * groove(u - .451, .016), .77 * groove(h - .073, .035));
  if (inset < 0) {
    const row = (h - .13) / .516, v = row - Math.floor(row);
    const fleur = Math.max(lily(x * 3, v - .045), lily(x * 3 - .5, v - .545));
    return Math.max(frame, fleur * Math.min(1, -inset * 12));
  }
  const t = h / .32;
  const scroll = crocket(u * 6 - 2.63, (t - Math.floor(t)) * .67, 1);
  return Math.max(frame, .79 - .52 * scroll);
});
