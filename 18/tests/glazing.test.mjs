import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector4 } from 'three/webgpu';
import { glassPlacements, glassKey, insideGlass, sublightAt, calibrateTransmission, meanTransmission, packGlassAtlas } from '../glazing.js';
import { finishPanelPixels, paneColour } from '../glass-panels.js';

test('atlas tiles separate design families but share roundoff-equivalent chapel shapes', () => {
  const tag = [2.75, 34, 5.6, 26];
  assert.notEqual(glassKey(tag, [1, 4, 1.375, 34]), glassKey(tag, [2, 6, 5.5 / 6, 34]));
  const a = [1.2, 11.2, 4.6, 3], b = [1.2 + 2e-14, 11.2, 4.6, 3];
  assert.equal(glassKey(a, [0, 1, 2.4, 11.2]), glassKey(b, [0, 1, 2.4 + 4e-14, 11.2]));
  assert.notEqual(glassKey(tag, [1, 4, 1.375, 34]), glassKey(tag, [1, 4, 1.375, 33]));
});

test('atlas packing retains every full-resolution tile and gutter without overlap', () => {
  const shapes = [[614, 1424], [1144, 1144], [1204, 1204], [1204, 1204], [274, 1304], [324, 604], [224, 264], [484, 1264]].map(([w, h]) => ({ w, h }));
  const result = packGlassAtlas(shapes);
  for (const a of shapes) {
    assert.ok(Number.isInteger(a.x) && Number.isInteger(a.y));
    assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.w <= result.w && a.y + a.h <= result.h);
    for (const b of shapes) if (a !== b) assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y);
  }
});

test('atlas packing respects both device dimensions without rescaling tiles', () => {
  const tiles = [[500, 800], [500, 800], [500, 200], [500, 200]];
  const shapes = tiles.map(([w, h]) => ({ w, h }));
  const result = packGlassAtlas(shapes, 1024);
  assert.ok(result.w <= 1024 && result.h <= 1024);
  assert.deepEqual(shapes.map(({ w, h }) => [w, h]), tiles);
  for (const a of shapes) {
    assert.ok(a.x + a.w <= result.w && a.y + a.h <= result.h);
    for (const b of shapes) if (a !== b) assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y);
  }
  const oversized = [{ w: 1025, h: 10 }];
  assert.throws(() => packGlassAtlas(oversized, 1024), /cannot fit.*1024px texture limit/);
  assert.deepEqual(oversized, [{ w: 1025, h: 10 }], 'failure must not partially assign unusable atlas UVs');
  assert.throws(() => packGlassAtlas([{ w: 4097, h: 1 }]), /4096px texture limit/);
  assert.throws(() => packGlassAtlas(shapes, 0), /positive GPU texture dimension/);
});

test('transmission samples exclude masonry outside pointed and circular openings', () => {
  const lancet = [2.75, 34, 5.6, 26], rose = [5.4, 31.5, 0, -1];
  assert.ok(insideGlass(lancet, 0, 39.6));
  assert.ok(!insideGlass(lancet, 2.5, 39));
  assert.ok(!insideGlass(lancet, 0, 25.9));
  assert.ok(insideGlass(rose, 0, 31.5));
  assert.ok(!insideGlass(rose, 5, 36.5));
});

test('four-light nave and six-light choir drawings centre on their stone sublights', () => {
  for (const count of [2, 4, 6]) {
    const spacing = 5.5 / count, style = [2, count, spacing, 34];
    for (let i = 0; i < count; i++) {
      const centre = (i - (count - 1) / 2) * spacing;
      assert.deepEqual(sublightAt(centre, style), { index: i, centre });
      assert.equal(sublightAt(centre + .4 * spacing, style).index, i);
      assert.equal(sublightAt(centre - .4 * spacing, style).index, i);
    }
  }
});

test('measured calibration preserves weighted baseline light including channel clipping', () => {
  const baseline = new Float32Array([.5, .6, .7, 1, .7, .6, .5, 1]);
  const current = new Float32Array([.02, .03, .01, .5, .8, .5, .6, 1]);
  const weights = [1, 3], result = calibrateTransmission(baseline, current, weights);
  assert.ok(result.gain > 1);
  assert.ok(Math.abs(result.current - meanTransmission(baseline, weights)) < 1e-7);
  assert.ok(current[4] * result.gain > 1, 'exercise the same clipping used by the shader');
  assert.deepEqual(calibrateTransmission(new Float32Array(8), current, weights), { gain: 0, baseline: 0, current: 0 });
  assert.throws(() => calibrateTransmission(baseline, new Float32Array(8), weights), /cannot reproduce/);
});

test('baked glass surface preserves independent antialiased lead and is deterministic', () => {
  const colour = new Uint8ClampedArray(32 * 32 * 4), coverage = new Uint8ClampedArray(colour.length);
  const levels = [0, 17, 64, 128, 203, 254, 255];
  for (let i = 0; i < colour.length; i += 4) {
    colour.set([180, 90, 45, 255], i);
    coverage[i] = levels[(i / 4) % levels.length];
  }
  const original = colour.slice(), lead = coverage.slice();
  const a = finishPanelPixels(colour.slice(), coverage, 32), b = finishPanelPixels(colour.slice(), coverage, 32);
  assert.deepEqual(a, b, 'the generated atlas must not change between reloads');
  assert.deepEqual(coverage, lead, 'colour finishing must not rewrite the lead mask');
  const glassReds = new Set();
  for (let i = 0; i < a.length; i += 4) {
    assert.equal(a[i + 3], coverage[i], 'keep partial lead coverage rather than thresholding dark RGB');
    if (coverage[i] > 245) assert.deepEqual(a.slice(i, i + 3), original.slice(i, i + 3), 'opaque lead is not clouded glass');
    else {
      glassReds.add(a[i]);
      assert.ok(Math.abs(a[i] - a[i + 1] * 2) <= 1, 'surface variation retains the pane hue');
      assert.ok(a[i] >= 135 && a[i] <= 191, 'surface variation remains bounded');
    }
  }
  assert.ok(glassReds.size > 10, 'otherwise flat panes need actual within-piece variation');
  assert.throws(() => finishPanelPixels(colour, coverage.subarray(4), 32), /equally sized RGBA/);
  assert.throws(() => finishPanelPixels(colour, coverage, 31), /pixel width/);
});

test('individual pane shades vary without tinting neutral glass or shifting its mean', () => {
  const shades = new Set();
  let total = 0;
  for (let seed = 0; seed < 2048; seed++) {
    const colour = paneColour('#7f7f7f', seed);
    assert.equal(colour, paneColour('#7f7f7f', seed));
    const channels = colour.slice(1).match(/../g).map(value => parseInt(value, 16));
    assert.equal(channels[0], channels[1]);
    assert.equal(channels[1], channels[2]);
    assert.ok(channels[0] >= 121 && channels[0] <= 133, 'keep pane variation subtle');
    total += channels[0];
    shades.add(colour);
    assert.equal(paneColour('#101116', seed), '#101116', 'leave opaque lead colour unchanged');
  }
  assert.ok(shades.size >= 10, 'avoid repeating one uniform pane value');
  assert.ok(Math.abs(total / 2048 - 127) < .25, 'variation must not systematically brighten the source');
});

test('reflected panels retain their centre, vertical scale and shared atlas entry', () => {
  const a = { tag: [2, 8, 3, 2], style: [1, 4, 1, 8] };
  const b = { tag: [...a.tag], style: [2, 4, 1, 8] };
  const rose = { tag: [4, 21, 0, -1] }, axial = { ...b, style: [6, 4, 1, 8] };
  const windows = [a, b, a, rose, rose, axial, axial, b, a];
  const atlas = new Vector4(.3, .7, .1, -.2);
  const shapes = new Map(windows.map(({ tag, style }) => [glassKey(tag, style), { atlas }]));
  const places = glassPlacements(windows, shapes);
  assert.deepEqual(places.map(v => v.z), [.1, .1, -.1, .1, .1, .1, .1, -.1, .1]);
  for (const v of places) assert.deepEqual([v.x, v.y, v.w], [.3, .7, -.2]);
  assert.equal(atlas.z, .1);
});
