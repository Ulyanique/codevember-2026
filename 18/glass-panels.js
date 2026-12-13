import { DataTexture, LinearFilter, SRGBColorSpace } from 'three/webgpu';
import { texture, vec2 } from 'three/tsl';

// Six abstract designs: two treatments for each window family. The drawing
// is rasterised once, then sampled only while baking the shared glass atlas.
const WIDTH = 120, HEIGHT = 320, PLATES = 6, SCALE = 2;
const INK = '#101116', PALE = '#bac2b8', AMBER = '#bf8d32';
const COBALT = ['#133487', '#203b93', '#192a73'];
const RUBY = ['#97132c', '#a51a32', '#7d1731'];
const VIOLET = ['#392574', '#493078', '#302569'];
const CLEAR = ['#bac1bc', '#b4bdbb', '#c2c5b9'];
const EMERALD = '#25745b';
let panels;

// A small batch-to-batch difference in each cut pane. Preserve its hue;
// opacity is supplied separately by the lead layer, never by this tint.
export function paneColour(colour, seed) {
  const channels = colour.slice(1).match(/../g).map(value => parseInt(value, 16));
  if (Math.max(...channels) < 32) return colour;
  let value = Math.imul(seed + 137, 1597334677);
  value = Math.imul(value ^ (value >>> 16), 3812015801);
  const scale = .955 + .09 * ((value >>> 0) / 4294967295);
  return '#' + channels.map(channel => Math.min(255, Math.round(channel * scale)).toString(16).padStart(2, '0')).join('');
}

function polygon(points) {
  const path = new Path2D();
  path.moveTo(...points[0]);
  for (let i = 1; i <= points.length; i++) {
    const a = points[i - 1], b = points[i % points.length];
    const dx = b[0] - a[0], dy = b[1] - a[1], length = Math.hypot(dx, dy);
    const x = (a[0] + b[0]) * .5, y = (a[1] + b[1]) * .5;
    // The same edge bows identically when traversed in reverse, so
    // neighbouring hand-cut pieces meet without cracks or double leads.
    const sign = dx > 0 || (dx === 0 && dy > 0) ? 1 : -1;
    const bow = Math.sin(x * 1.73 + y * .81) * Math.min(.34, length * .04) * sign / (length || 1);
    path.quadraticCurveTo(x + dy * bow, y - dx * bow, ...b);
  }
  path.closePath();
  return path;
}

function regularPolygon(x, y, radius, sides, rotation = -Math.PI / 2) {
  return polygon(Array.from({ length: sides }, (_, i) => {
    const angle = rotation + i * Math.PI * 2 / sides;
    return [x + Math.cos(angle) * radius, y + Math.sin(angle) * radius];
  }));
}

function quatrefoil(x, y, radius) {
  const path = new Path2D();
  const at = (a, b) => [x + a * radius, y + b * radius];
  path.moveTo(...at(0, -1));
  for (const points of [
    [.45, -1, .55, -.65, .4, -.4], [.65, -.55, 1, -.45, 1, 0],
    [1, .45, .65, .55, .4, .4], [.55, .65, .45, 1, 0, 1],
    [-.45, 1, -.55, .65, -.4, .4], [-.65, .55, -1, .45, -1, 0],
    [-1, -.45, -.65, -.55, -.4, -.4], [-.55, -.65, -.45, -1, 0, -1]
  ]) {
    path.bezierCurveTo(...at(points[0], points[1]), ...at(points[2], points[3]), ...at(points[4], points[5]));
  }
  path.closePath();
  return path;
}

function lens(x, y, halfWidth, halfHeight) {
  const path = new Path2D();
  path.moveTo(x, y - halfHeight);
  path.quadraticCurveTo(x - halfWidth * 2, y, x, y + halfHeight);
  path.quadraticCurveTo(x + halfWidth * 2, y, x, y - halfHeight);
  path.closePath();
  return path;
}

function drawPanel(ctx, mask, family, variant) {
  const clear = family === 1;
  // A dark blue ground and claret lozenges alternate with the violet
  // chains in the next light (Columbia, Passages 31, 32 and 37).
  const primary = family === 2 ? ['#142561', '#182d6e', '#243159'] : variant ? RUBY : COBALT;
  const secondary = family === 2 ? (variant ? ['#661e39', '#6b253d', '#47194a'] : VIOLET) : variant ? COBALT : RUBY;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  mask.lineJoin = 'round';
  mask.lineCap = 'round';
  let pane = family * 97 + variant * 31;
  function piece(path, fill, width = 1.55) {
    if (fill) {
      ctx.fillStyle = paneColour(fill, pane++);
      ctx.fill(path);
      // A thin fired wash sits just inside the lead. It remains coloured
      // transmission, rather than being confused with opaque metal.
      ctx.save();
      ctx.clip(path);
      ctx.strokeStyle = '#17131c';
      ctx.globalAlpha = clear ? .10 : .23;
      ctx.lineWidth = width + 2.6;
      ctx.stroke(path);
      ctx.restore();
      mask.fillStyle = '#000';
      mask.fill(path);
    }
    ctx.strokeStyle = INK;
    ctx.lineWidth = width;
    ctx.stroke(path);
    mask.strokeStyle = '#fff';
    mask.lineWidth = width;
    mask.stroke(path);
  }
  function ribbon(path, colour, width) {
    ctx.strokeStyle = INK;
    ctx.lineWidth = width + 2.5;
    ctx.stroke(path);
    ctx.strokeStyle = colour;
    ctx.lineWidth = width;
    ctx.stroke(path);
    mask.strokeStyle = '#fff';
    mask.lineWidth = width + 2.5;
    mask.stroke(path);
    mask.strokeStyle = '#000';
    mask.lineWidth = width;
    mask.stroke(path);
  }

  function engraving(path, width = .65, opacity = .64) {
    ctx.strokeStyle = '#272420';
    ctx.globalAlpha = opacity;
    ctx.lineWidth = width;
    ctx.stroke(path);
    ctx.globalAlpha = 1;
  }

  // The field stays orderly at window scale, but every shared intersection
  // is cut a little off the rule. Both neighbouring panes use that same
  // intersection, so the irregularity never opens cracks in the leading.
  const quarryPoint = (x, y) => [
    x + Math.sin(x * .73 + y * .29 + variant * 2.3) * .85,
    y + Math.sin(x * .31 - y * .47 + family * 1.7) * .95
  ];
  ctx.fillStyle = clear ? CLEAR[0] : primary[0];
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  mask.fillStyle = '#000';
  mask.fillRect(0, 0, WIDTH, HEIGHT);
  for (let row = -1; row <= 16; row++) {
    for (let col = -1; col <= 5; col++) {
      const x = col * 24 + (row % 2) * 12, y = row * 20;
      const index = ((row + 18) * 7 + col + 8 + variant) % 17;
      const colour = clear ? CLEAR[index % 3] : index === 0 ? EMERALD : index % 5 < 2 ? secondary[index % 3] : primary[index % 3];
      const corners = [[x, y - 20], [x + 12, y], [x, y + 20], [x - 12, y]].map(([a, b]) => quarryPoint(a, b));
      piece(polygon(corners), colour, clear ? .85 : .9);
      if (!clear) {
        // Unequal curved cuts break the broad blue/ruby field. Their
        // colours stay within the same batch instead of making confetti.
        const shoulder = index % 2 ? -1 : 1;
        const cut = new Path2D();
        cut.moveTo(...corners[0]);
        cut.quadraticCurveTo(x + shoulder * (3 + index % 3), y - 4, ...corners[2]);
        piece(cut, null, .6);
        const inset = new Path2D();
        inset.moveTo(x - 5, y + 8);
        inset.bezierCurveTo(x - 8, y - 3, x - 2, y - 13, x + 3, y - 9);
        inset.bezierCurveTo(x + 7, y - 5, x + 4, y + 2, x + 1, y + 1);
        engraving(inset, .62, .52);
        for (let hatch = 0; hatch < 3; hatch++) {
          engraving(pathFrom([[x - 5 + hatch, y + 3 - hatch * 3], [x - 2 + hatch, y + 5 - hatch * 3]]), .42, .5);
        }
      } else if (index % 5 === 0) {
        engraving(pathFrom([[x - 7, y], [x, y - 12], [x + 7, y], [x, y + 12], [x - 7, y]]), .45, .48);
      }
    }
  }

  function star(x, y, radius, points, phase = 0) {
    const vertices = Array.from({ length: points * 2 }, (_, i) => {
      const angle = -Math.PI / 2 + phase + i * Math.PI / points;
      const r = i % 2 ? radius * .42 : radius;
      return [x + Math.cos(angle) * r, y + Math.sin(angle) * r];
    });
    const colours = clear ? [primary[0], PALE, secondary[1], AMBER] : [primary[1], secondary[0], AMBER, primary[2]];
    for (let i = 0; i < vertices.length; i++) {
      const a = vertices[i], b = vertices[(i + 1) % vertices.length];
      piece(polygon([[x, y], a, b]), colours[(i + variant) % colours.length], .72);
      // Thin facets and a curved fired stroke within each point retain a
      // bright edge without outlining every pane with a second black line.
      const tip = i % 2 ? b : a;
      const at = t => [x + (tip[0] - x) * t, y + (tip[1] - y) * t];
      const curve = new Path2D();
      curve.moveTo(...at(.43));
      curve.quadraticCurveTo((a[0] + b[0] + x) / 3, (a[1] + b[1] + y) / 3, ...at(.84));
      engraving(curve, .5, .6);
      if (i % 4 === (variant ? 1 : 0)) {
        const centre = [(a[0] + b[0] + x) / 3, (a[1] + b[1] + y) / 3];
        piece(polygon([at(.58), at(.82), centre]), PALE, .48);
      }
    }
    piece(polygon(vertices), null, 1.2);
    piece(regularPolygon(x, y, 6.2, points), PALE, .9);
    // A small ring of coloured tesserae, rather than one flat central disc.
    for (let i = 0; i < points; i++) {
      const a = i * Math.PI * 2 / points + phase;
      const at = (r, offset) => [x + Math.cos(a + offset) * r, y + Math.sin(a + offset) * r];
      piece(polygon([at(3.1, 0), at(5.5, -.22), at(5.5, .22)]), i % 2 ? secondary[0] : AMBER, .42);
    }
    piece(regularPolygon(x, y, 2.6, 4), variant ? AMBER : secondary[0], .7);
  }

  function compass(x, y, radius, count, row) {
    // Interlaced pointed cells turn the large central disc into a small
    // rose: the primary geometry is still readable after atlas reduction,
    // while silver slivers and hatched colour fill its individual cuts.
    for (let i = 0; i < count; i++) {
      const angle = i * Math.PI * 2 / count + row * .11;
      const width = Math.PI / count * .84;
      const at = (r, offset = 0) => [x + Math.cos(angle + offset) * r, y + Math.sin(angle + offset) * r];
      const cell = new Path2D();
      cell.moveTo(...at(radius * .33));
      cell.bezierCurveTo(...at(radius * .63, -width), ...at(radius * .88, -width * .8), ...at(radius));
      cell.bezierCurveTo(...at(radius * .88, width * .8), ...at(radius * .63, width), ...at(radius * .33));
      cell.closePath();
      const colour = clear ? CLEAR[(i + row) % 3] : (i + row) % 3 ? secondary[i % 3] : primary[(i + 1) % 3];
      piece(cell, colour, .72);
      const facet = new Path2D();
      facet.moveTo(...at(radius * .48));
      facet.quadraticCurveTo(...at(radius * .79, -width * .48), ...at(radius * .94));
      facet.quadraticCurveTo(...at(radius * .82, width * .30), ...at(radius * .48));
      facet.closePath();
      piece(facet, (i + row) % 4 === 0 ? PALE : (i + row) % 3 === 0 ? AMBER : primary[i % 3], .48);
      for (let mark = 0; mark < 3; mark++) {
        const r = radius * (.59 + mark * .075);
        engraving(pathFrom([at(r, -width * .2), at(r + .8, width * .16)]), .42, .55);
      }
    }
  }

  function satellites(x, y, radius, count, phase = 0) {
    for (let i = 0; i < count; i++) {
      const angle = phase + i * Math.PI * 2 / count;
      const dx = Math.cos(angle), dy = Math.sin(angle);
      const at = (along, across) => [x + dx * along - dy * across, y + dy * along + dx * across];
      const fill = clear ? (i % 2 ? PALE : AMBER) : i % 4 === 0 ? EMERALD : i % 2 ? AMBER : PALE;
      piece(polygon([at(radius - 8, 0), at(radius, 4), at(radius + 6, 0), at(radius, -4)]), fill, 1);
      engraving(pathFrom([at(radius - 5, 0), at(radius + 3, 0)]));
    }
  }

  function diaper(x, y, outline, row) {
    // Curved, pointed cuts fit into each lobe. The small silver/ochre cuts
    // and fired hatching give the medallions the density seen in the chapel
    // photographs without introducing figures or literal foliage.
    for (const drawing of [ctx, mask]) {
      drawing.save();
      drawing.clip(outline);
    }
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4;
      const at = (r, offset = 0) => [x + Math.cos(a + offset) * r, y + Math.sin(a + offset) * r];
      const path = new Path2D();
      path.moveTo(...at(23, -.39));
      path.quadraticCurveTo(...at(32, -.44), ...at(41, -.39));
      path.lineTo(...at(41, .39));
      path.quadraticCurveTo(...at(32, .44), ...at(23, .39));
      path.closePath();
      const colour = clear ? CLEAR[(i + row) % 3] : i % 3 ? secondary[(i + row) % 3] : primary[(i + variant) % 3];
      piece(path, colour, .75);
      const inner = new Path2D();
      inner.moveTo(...at(25));
      inner.bezierCurveTo(...at(30, -.24), ...at(38, -.20), ...at(40));
      inner.bezierCurveTo(...at(35, .16), ...at(29, .18), ...at(25));
      inner.closePath();
      piece(inner, clear ? CLEAR[(i + 1) % 3] : i % 4 === 0 ? PALE : i % 3 === 0 ? AMBER : primary[(i + 1) % 3], .65);
      for (let hatch = 0; hatch < 4; hatch++) {
        const radius = 28 + hatch * 2.2;
        engraving(pathFrom([at(radius, -.08), at(radius + 1.5, .07)]), .42, .62);
      }
      const arc = new Path2D();
      arc.moveTo(...at(26, -.29));
      arc.quadraticCurveTo(...at(34, -.34), ...at(39, -.25));
      engraving(arc, .65, .6);
      if ((i + row) % 2 === 0) piece(regularPolygon(...at(35, .29), 1.7, 4), clear ? AMBER : PALE, .45);
    }
    for (const drawing of [ctx, mask]) drawing.restore();
  }

  function rimCuts(outline, inner, x, y, radius, count, phase) {
    const band = new Path2D(outline);
    band.addPath(inner);
    for (const drawing of [ctx, mask]) {
      drawing.save();
      drawing.clip(band, 'evenodd');
    }
    for (let i = 0; i < count; i++) {
      const angle = phase + i * Math.PI * 2 / count;
      const at = r => [x + Math.cos(angle) * r, y + Math.sin(angle) * r];
      piece(pathFrom([at(0), at(radius * 1.2)]), null, .6 + .12 * Math.sin(i * 2.3));
    }
    for (const drawing of [ctx, mask]) drawing.restore();
  }

  function lensMosaic(x, y, row) {
    for (const drawing of [ctx, mask]) {
      drawing.save();
      drawing.clip(lens(x, y, 23, 43));
    }
    for (let j = -3; j <= 3; j++) {
      for (let i = -2; i <= 2; i++) {
        const px = x + i * 10 + (j % 2) * 5, py = y + j * 13;
        const phase = (i + j * 3 + row + 20) % 7;
        const colour = phase === 0 ? secondary[1] : phase === 1 ? primary[2] : secondary[phase % 3];
        piece(polygon([[px, py - 13], [px + 5, py], [px, py + 13], [px - 5, py]]), colour, .55);
        const arc = new Path2D();
        arc.moveTo(px - 2, py + 6);
        arc.quadraticCurveTo(px - 4, py - 3, px + 2, py - 5);
        engraving(arc, .45, .57);
      }
    }
    for (const drawing of [ctx, mask]) drawing.restore();
  }

  if (family === 2 && !variant) {
    // Pointed lenses form continuous chains up the radiating chapel glass.
    // Their alternating rims overlap at the tips, with a jewel at each knot.
    for (let row = 0; row < 3; row++) {
      const y = 54 + row * 106;
      piece(lens(60, y, 42, 66), secondary[(row + variant) % 3], 2.1);
      piece(lens(60, y, 36, 58), row % 2 ? AMBER : PALE, 1.1);
      piece(lens(60, y, 33, 55), primary[(row + variant) % 3], 1.1);
      piece(lens(60, y, 23, 43), secondary[(row + 1) % 3], 1.2);
      lensMosaic(60, y, row);
      rimCuts(lens(60, y, 36, 58), lens(60, y, 33, 55), 60, y, 66, 24, row * .13);
      for (const side of [-1, 1]) {
        const seam = new Path2D();
        seam.moveTo(60, y - 40);
        seam.quadraticCurveTo(60 + side * 30, y, 60, y + 40);
        ribbon(seam, row % 2 ? primary[1] : secondary[0], .8);
      }
      // Smaller repeated cuts carry the long blue/violet field. The pale
      // glass is restricted to narrow borders and isolated bright jewels.
      for (const dy of [-32, 32]) {
        piece(regularPolygon(60, y + dy, 7, 4), RUBY[row % 3], 1.2);
        piece(regularPolygon(60, y + dy, 3, 4), AMBER, .8);
      }
      star(60, y, row === 1 ? 19 : 17, [8, 6, 4][row], row * Math.PI / 12);
      satellites(60, y, 29, 4, Math.PI / 4);
      for (const side of [-1, 1]) {
        const x = 60 + side * 44;
        piece(polygon([[x, y + 38], [x + 6, y + 49], [x, y + 60], [x - 6, y + 49]]), PALE, 1);
      }
    }
  } else {
    // Opposing arcs weave through the lattice. Alternating drawing order
    // reverses which ribbon passes over the other at each junction.
    for (let row = -1; row < 5; row++) {
      const y = row * 80;
      for (const side of row % 2 ? [1, -1] : [-1, 1]) {
        const path = new Path2D();
        path.moveTo(60, y);
        path.quadraticCurveTo(60 + side * 84, y + 40, 60, y + 80);
        ribbon(path, clear ? PALE : side > 0 ? PALE : AMBER, clear ? 1.6 : 2.6);
      }
    }
    for (let row = 0; row < (variant ? 3 : 2); row++) {
      const y = variant ? 54 + row * 106 : 88 + row * 144, radius = clear ? 40 : 44;
      // The second cartoon has three smaller registers, rather than a
      // colour-swapped copy of the neighbouring two-medallion light.
      for (const drawing of [ctx, mask]) {
        drawing.save();
        drawing.translate(60, y);
        drawing.scale(variant ? .77 : 1, variant ? .77 : 1);
        drawing.translate(-60, -y);
      }
      const outline = (r) => variant ? regularPolygon(60, y, r, 8, Math.PI / 8) : quatrefoil(60, y, r);
      piece(outline(radius), PALE, 1.7);
      piece(outline(radius - 2.7), AMBER, .9);
      piece(outline(radius - 5), clear ? CLEAR[(row + variant) % 3] : secondary[(row + variant) % 3], 1.05);
      rimCuts(outline(radius), outline(radius - 5), 60, y, radius, variant ? 24 : 32, row * .08);
      diaper(60, y, outline(radius - 5.8), row);
      // Divide the large medallions into curved and angular panes. A dark
      // inner ring gives the central star a smaller, brighter focal point.
      piece(regularPolygon(60, y, 27, 8, Math.PI / 8), clear ? PALE : primary[(row + 1) % 3], 1.15);
      const points = variant ? [4, 8, 6][row] : [8, 6][row];
      compass(60, y, 26, points === 6 ? 12 : 8, row);
      satellites(60, y, 33, 4, row % 2 ? Math.PI / 4 : 0);
      const starRadius = (clear ? 12 : 13.5) * (row === 1 ? .92 : 1);
      star(60, y, starRadius, points, row * Math.PI / 12);
      if (family === 2) {
        for (let k = 0; k < 8; k++) {
          const a = Math.PI * k / 4, x = Math.cos(a), dy = Math.sin(a);
          ribbon(pathFrom([[60 + x * 23, y + dy * 23], [60 + x * 39, y + dy * 39]]), PALE, .9);
        }
      }
      for (const drawing of [ctx, mask]) drawing.restore();
    }
    for (const y of variant ? [0, 107, 213, 320] : [20, 160, 300]) {
      piece(regularPolygon(60, y, 8, 4), clear ? primary[0] : PALE, 1.3);
      piece(regularPolygon(60, y, 3.6, 4), clear ? PALE : AMBER, .8);
    }
  }

  // White outside margin, then a broken jewel border. This creates the
  // alternating bright/dark edge of the Amiens panes without literal art.
  for (const side of [-1, 1]) {
    const x = side < 0 ? 3 : WIDTH - 7;
    piece(polygon([[x, 0], [x + 4, 0], [x + 4, HEIGHT], [x, HEIGHT]]), PALE, 1.25);
    const inner = side < 0 ? 10 : WIDTH - 10;
    ribbon(pathFrom([[inner, 0], [inner, HEIGHT]]), clear && variant ? primary[0] : AMBER, 1);
    if (!clear) {
      const a = side < 0 ? 9 : WIDTH - 20, b = a + 11;
      piece(polygon([[a, 0], [b, 0], [b, HEIGHT], [a, HEIGHT]]), INK, 1.2);
      ribbon(pathFrom([[side < 0 ? b : a, 0], [side < 0 ? b : a, HEIGHT]]), PALE, .8);
    }
    let segment = 0;
    for (let y = 10; y < HEIGHT; y += 20) {
      piece(pathFrom([[x, y], [x + 4, y]]), null, .8);
      if (!clear) {
        const bx = side < 0 ? 14.5 : WIDTH - 14.5;
        const colours = family === 2 ? [RUBY[1], AMBER, VIOLET[0], PALE] : [RUBY[1], EMERALD, AMBER, PALE];
        const centre = y + Math.sin(segment * 2.17 + variant) * .65;
        piece(lens(bx, centre, 4.2, 9), colours[(segment * 3 + variant) % 4], .85);
        const corner = side < 0 ? bx + 3.8 : bx - 3.8;
        piece(polygon([[corner, centre + 6], [corner + side * 3, centre + 9], [corner, centre + 12]]), secondary[segment % 3], .6);
        piece(polygon([[bx, centre - 5.7], [bx + 2.4, centre], [bx, centre + 5.7], [bx - 2.4, centre]]), family === 2 ? primary[0] : PALE, .7);
        engraving(pathFrom([[bx, centre - 4], [bx, centre + 4]]), .65);
      }
      segment++;
    }
  }
  piece(pathFrom([[3, 3], [117, 3], [117, 317], [3, 317], [3, 3]]), null, 1.3);

  // A deterministic, very faint fired surface is baked once. Its fine
  // strokes vanish into the atlas mipmaps rather than shimmer at runtime.
  let seed = 157 + family * 97 + variant * 23;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  ctx.strokeStyle = '#191921';
  ctx.lineWidth = .35;
  for (let i = 0; i < 420; i++) {
    const x = random() * WIDTH, y = random() * HEIGHT;
    ctx.globalAlpha = .025 + random() * .055;
    ctx.stroke(pathFrom([[x, y], [x + .8 + random() * 2.5, y - .3 + random() * .6]]));
  }
  ctx.globalAlpha = 1;
}

function pathFrom(points) {
  const path = new Path2D();
  path.moveTo(...points[0]);
  for (const point of points.slice(1)) {
    path.lineTo(...point);
  }
  return path;
}

// Surface variation is baked into RGB; independent lead coverage occupies
// alpha. Fine dark flecks and stretched cloudy variation are visible in the
// native St Agnes / chapel-loom photographs, inside otherwise vivid panes.
export function finishPanelPixels(rgba, coverage, width) {
  if (rgba.length !== coverage.length || rgba.length % 4 || !Number.isInteger(width) || width < 1 || (rgba.length / 4) % width) {
    throw new RangeError('Expected equally sized RGBA layers and their pixel width');
  }
  const hash = (x, y) => {
    let value = Math.imul(x + 71, 374761393) ^ Math.imul(y + 113, 668265263);
    value = Math.imul(value ^ (value >>> 13), 1274126177);
    return ((value ^ (value >>> 16)) >>> 0) / 4294967295;
  };
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i + 3] = coverage[i];
    if (coverage[i] > 245) continue;
    const x = (i / 4) % width, y = Math.floor(i / (width * 4));
    const u = x / 13, v = y / 21, gx = Math.floor(u), gy = Math.floor(v);
    const fx = u - gx, fy = v - gy, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const a = hash(gx, gy), b = hash(gx + 1, gy), c = hash(gx, gy + 1), d = hash(gx + 1, gy + 1);
    const cloud = (a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy;
    const seed = hash(x, y);
    const fire = Math.max(.92, Math.min(1.055, Math.sqrt(.78 + .38 * cloud + .06 * (seed - .5))));
    const factor = fire * (seed < .018 ? .82 : 1);
    for (let channel = 0; channel < 3; channel++) rgba[i + channel] = Math.min(255, Math.round(rgba[i + channel] * factor));
  }
  return rgba;
}

function makePanels() {
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH * PLATES * SCALE;
  canvas.height = HEIGHT * SCALE;
  const leadCanvas = document.createElement('canvas');
  leadCanvas.width = canvas.width;
  leadCanvas.height = canvas.height;
  const ctx = canvas.getContext('2d'), mask = leadCanvas.getContext('2d');
  for (const drawing of [ctx, mask]) drawing.scale(SCALE, SCALE);
  for (let family = 0; family < 3; family++) {
    for (let variant = 0; variant < 2; variant++) {
      for (const drawing of [ctx, mask]) {
        drawing.save();
        drawing.translate((family * 2 + variant) * WIDTH, 0);
        drawing.beginPath();
        drawing.rect(0, 0, WIDTH, HEIGHT);
        drawing.clip();
      }
      drawPanel(ctx, mask, family, variant);
      for (const drawing of [ctx, mask]) drawing.restore();
    }
  }
  // Store real antialiased lead coverage in the existing alpha channel.
  // Inferring it by thresholding dark RGB broke thin curves into dots when
  // the source plates were reduced into the metre-scaled window atlas.
  const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  const coverage = mask.getImageData(0, 0, canvas.width, canvas.height).data;
  finishPanelPixels(rgba, coverage, canvas.width);
  const map = new DataTexture(rgba, canvas.width, canvas.height);
  map.name = 'Geometric stained glass panels';
  map.colorSpace = SRGBColorSpace;
  map.flipY = true;
  map.generateMipmaps = false;
  map.minFilter = map.magFilter = LinearFilter;
  map.needsUpdate = true;
  return map;
}

// x and y run from 0 to 1, with y up. The family is a TSL node:
// 0 nave chapels, 1 choir, 2 radiating chapels. RGB is coloured glass, alpha
// is antialiased lead coverage. Samples stay within a plate.
export function geometricPanel(x, y, variant, family) {
  panels ??= makePanels();
  const plate = family.round().clamp(0, 2).mul(2).add(variant.mod(2));
  // Reversed cartoons alter the asymmetrical coloured cuts in later
  // sublights without allocating another atlas tile or texture sample.
  const flip = variant.div(2).floor().mod(2);
  const localX = x.mul(flip.mul(-2).add(1)).add(flip);
  const u = plate.add(localX.clamp(.5 / (SCALE * WIDTH), 1 - .5 / (SCALE * WIDTH))).div(PLATES);
  const v = y.clamp(.5 / (SCALE * HEIGHT), 1 - .5 / (SCALE * HEIGHT));
  return texture(panels, vec2(u, v)).level(0);
}
