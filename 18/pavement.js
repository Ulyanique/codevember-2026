import { CanvasTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, RedFormat } from 'three/webgpu';

// Durand's plan, in units of one band of the labyrinth. Each quarter of
// an octagon ends either in a U-turn or straight across the axis. The two
// sides of the entrance wind between one another on the way to the plaque.
// East is at the top of the drawing, west at the bottom.
const corners = Math.SQRT2 - 1;
const entrance = [
  [[4, 14], [6, 8], [10, 12], [16, 27], [18, 20], [22, 24]],
  [[2, 12], [4, 6], [8, 10], [14, 24], [16, 18], [20, 22]]
];

function junction(axis, ring, side) {
  if (axis === 2) {
    const [a, b] = entrance[side === 1 ? 0 : 1].find(pair => pair.includes(ring));
    return { next: a + b - ring, offset: b - a === 2 ? 3 : 1 };
  }
  const first = [4, 6, 0, 8][axis];
  for (let r = first; r < 24; r += 6) {
    if (ring === r || ring === r + 2) return { next: 2 * r + 2 - ring, offset: 1 };
  }
  return { next: ring, offset: 0 };
}

export function labyrinthRoute() {
  const points = [[-1, 27]];
  const point = (axis, radius, side, offset) => {
    const x = side * offset, y = -Math.min(radius, radius * Math.SQRT2 - offset);
    points.push([[x, y], [-y, x], [-x, -y], [y, -x]][axis]);
  };
  let axis = 2, ring = 16, side = 1;
  for (let quarter = 0; quarter < 44; quarter++) {
    const start = junction(axis, ring, side), end = (axis + side + 4) % 4;
    const finish = junction(end, ring, -side);
    point(axis, ring, side, start.offset);
    if (start.offset < ring * corners) point(axis, ring, side, ring * corners);
    if (finish.offset < ring * corners) point(end, ring, -side, ring * corners);
    point(end, ring, -side, finish.offset);
    axis = end;
    if (finish.next !== ring) side *= -1;
    ring = finish.next;
  }
  points.push([1, 2]);
  return points;
}

// Red selects light stone, green brass. A single filtered sample carries
// all 44 quarter turns and the plaque into the floor and both probes.
function labyrinthMap() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1024;
  const ctx = canvas.getContext('2d');
  ctx.translate(512, 512);
  ctx.scale(1024 / 53, 1024 / 53);
  const light = '#f00', dark = '#000', brass = '#0f0';
  function octagon(r, colour) {
    ctx.fillStyle = colour;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const angle = (i + .5) * Math.PI / 4;
      ctx.lineTo(Math.cos(angle) * r / Math.cos(Math.PI / 8), Math.sin(angle) * r / Math.cos(Math.PI / 8));
    }
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = dark;
  ctx.fillRect(-27, -27, 54, 54);
  ctx.fillStyle = light;
  for (let i = -21; i <= 21; i++) for (let j = -21; j <= 21; j++) {
    if ((i + j) % 2) ctx.fillRect((i - .5) * 1.2, (j - .5) * 1.2, 1.2, 1.2);
  }
  octagon(26.5, dark);
  octagon(25.5, light);
  ctx.strokeStyle = dark;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const point of labyrinthRoute()) ctx.lineTo(...point);
  ctx.stroke();

  // Black plaque, engraved brass surround, floriated cross and alternating
  // silhouettes of the four effigies and the smaller winged emblems.
  octagon(2.72, dark);
  octagon(2.53, brass);
  octagon(2.32, dark);
  ctx.save();
  for (let i = 0; i < 8; i++) {
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = '#005000';
    for (let j = -17; j <= 17; j++) ctx.fillRect(j * .054, -2.49, .024, j % 4 === 0 ? .07 : .12);
  }
  ctx.restore();
  ctx.rotate(-Math.PI / 8);
  const oval = (x, y, a, b, angle = 0) => {
    ctx.beginPath();
    ctx.ellipse(x, y, a, b, angle, 0, 2 * Math.PI);
    ctx.fill();
  };
  for (let i = 0; i < 4; i++) {
    ctx.rotate(Math.PI / 2);
    ctx.fillStyle = brass;
    ctx.fillRect(-.085, -1.12, .17, 1.2);
    ctx.fillRect(-.16, -.86, .32, .10);
    oval(0, -1.12, .085, .2);
    for (const s of [-1, 1]) oval(s * .11, -1.09, .061, .15, .34 * s);
    ctx.fillStyle = light;
    oval(0, -1.86, .12, .15);
    oval(0, -1.57, .145, .22);
    for (const s of [-1, 1]) oval(.21 * s, -1.76, .1, .31, -.77 * s);
    ctx.save();
    ctx.rotate(Math.PI / 4);
    ctx.beginPath();
    ctx.moveTo(-.13, -1.93);
    ctx.lineTo(.19, -1.83);
    ctx.lineTo(.25, -.73);
    ctx.lineTo(-.24, -.73);
    ctx.lineTo(-.2, -1.84);
    ctx.fill();
    oval(0, -2, .124, .169);
    ctx.fillStyle = '#450000';
    ctx.fillRect(-.11, -1.58, .035, .78);
    ctx.fillRect(.065, -1.46, .03, .54);
    ctx.restore();
  }
  const map = new CanvasTexture(canvas);
  map.flipY = false;
  map.anisotropy = 4;
  return map;
}

// Repeat units from the Amiens pavement diagram. A module spans 22
// stones. The two sides of the nave have independent fields.
const fields = {
  check: ['10', '01'],
  fret: [
    '1111010111110', '0001010100010', '0111010111010', '0000010000010',
    '1111111111110', '0000010000000', '1111111111110', '0000010000010',
    '0111010111010', '0001010100010', '1111010111110', '0000010000000'
  ],
  knot: [
    '1110101110', '1010001010', '1111111110', '0010001000', '1010101011',
    '0010001000', '1111111110', '1010001010', '1110101110', '0000100000'
  ],
  grid: ['001', '001', '110'],
  stair: ['11100011', '00100010', '00111010', '00001010', '10001110', '10000000', '10111110', '10100010'],
  dice: ['1100', '1100', '0010', '0001']
};
const nave = [
  ['check', 'dice', 'knot', 'fret', 'check', 'fret', 'stair'],
  ['check', 'dice', 'knot', 'fret', 'check', 'check', 'knot']
];
const aisle = [
  ['grid', 'stair', 'check', 'fret', 'knot', 'check', 'fret'],
  ['check', 'dice', 'fret', 'check', 'knot', 'check', 'stair']
];
const transept = [['knot', 'dice', 'stair', 'check'], ['fret', 'stair', 'check', 'fret']];
const choir = ['knot', 'check', 'fret', 'check', 'grid', 'check'];

// Four samples per slab preserve the stepped edges through mip filtering.
// Stone, joints, wear and reflections are evaluated in physical units.
export const pavingGrid = { cells: 22, width: 8, length: 17, west: 7 };
function tileMap() {
  const { cells, width, length } = pavingGrid, scale = 4;
  const stride = width * cells * scale, height = length * cells * scale;
  const data = new Uint8Array(stride * height);
  for (let z = 0; z < length * cells; z++) for (let x = 0; x < width * cells; x++) {
    const north = x >= width * cells / 2 ? 1 : 0;
    const col = Math.floor(Math.abs(x + .5 - 4 * cells) / cells), row = Math.floor(z / cells);
    const u = x % cells, v = z % cells;
    let pattern = 'check';
    if (row < 7 && col < 2) pattern = (col === 0 ? nave : aisle)[north][row];
    if (row === 7 || row === 8) pattern = transept[row - 7][col];
    if (row > 8 && col === 1) pattern = choir[(row - 9) % choir.length];
    const field = fields[pattern];
    if (u === 0 || v === 0 || field[v % field.length][u % field[0].length] === '1') {
      for (let k = 0; k < scale; k++) {
        const start = (z * scale + k) * stride + x * scale;
        data.fill(255, start, start + scale);
      }
    }
  }
  const map = new DataTexture(data, stride, height, RedFormat);
  map.magFilter = LinearFilter;
  map.minFilter = LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = 4;
  map.needsUpdate = true;
  return map;
}

let maps;
export function pavingMaps() {
  if (!maps) maps = { tiles: tileMap(), labyrinth: labyrinthMap() };
  return maps;
}
