import test from 'node:test';
import assert from 'node:assert/strict';
import { RedFormat, RepeatWrapping } from 'three/webgpu';
import { foliageMap, fleurMap } from '../carving.js';

test('each carved relief has recessed and raised areas and wraps continuously around its support', () => {
  for (const map of [foliageMap, fleurMap]) {
    const { data, width, height } = map.image;
    assert.equal(map.format, RedFormat);
    assert.equal(map.wrapS, RepeatWrapping);
    assert.equal(map.generateMipmaps, true);
    assert.equal(data.length, width * height);
    assert.ok(data.includes(0) && data.some(h => h > 240));
    for (let i = 0; i < height; i++) {
      assert.equal(data[i * width], data[(i + 1) * width - 1], map.name + ' seam at row ' + i);
    }
  }
});

test('all four sprays vary but can close on a capital of any repeat count', () => {
  const { data, width, height } = foliageMap.image;
  const period = width / 4;
  const sprays = Array.from({ length: 4 }, () => []);
  for (let y = 0; y < height; y++) {
    for (let n = 0; n < sprays.length; n++) {
      const start = y * width + n * period;
      assert.equal(data[start], data[y * width]);
      assert.equal(data[start + period - 1], data[y * width]);
      sprays[n].push(...data.subarray(start, start + period));
    }
  }
  for (let i = 0; i < sprays.length; i++) for (let j = 0; j < i; j++) {
    assert.ok(sprays[i].some((value, k) => Math.abs(value - sprays[j][k]) > 32));
  }
});
