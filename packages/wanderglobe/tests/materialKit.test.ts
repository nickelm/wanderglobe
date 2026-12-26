import { describe, expect, it } from 'vitest';
import {
  bakeMaterial,
  MATERIAL,
  MATERIAL_KIT,
  MATERIAL_TONE_MAX,
  materialKit,
  materialKitBytes,
} from '../src/workers/materialKit';
import { faceUv, materialOfColor } from '../src/render/common/models/materials';
import { cityMaterials } from '../src/render/world/city/cityMesh';
import { buildModel } from '../src/render/common/models/builder';
import { modelSpec } from '../src/render/common/models/library';
import { Style } from '../src/world/settlements/types';

const N = 64;

describe('the objects painted kit (WP-2.55a)', () => {
  it('scales each built material to a mean tone of 1, so the mipmaps fade it to the part color', () => {
    for (const layer of [
      MATERIAL.plaster,
      MATERIAL.stone,
      MATERIAL.timber,
      MATERIAL.thatch,
      MATERIAL.tile,
      MATERIAL.gravel,
      MATERIAL.earth,
      MATERIAL.sett,
      MATERIAL.shingle,
      MATERIAL.turf,
    ]) {
      const { data } = bakeMaterial(layer, N);
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        for (let k = 0; k < N * N; k++) sum += (data[k * 4 + c]! / 255) * MATERIAL_TONE_MAX;
        expect(Math.abs(sum / (N * N) - 1)).toBeLessThan(0.01);
      }
    }
  });

  it('wraps every layer without a seam', () => {
    for (let layer = 0; layer < MATERIAL_KIT.layers.length - 1; layer++) {
      const { data } = bakeMaterial(layer, N);
      const at = (i: number, j: number) => data[((j % N) * N + (i % N)) * 4]!;
      // The step across the seam is no larger than the largest step inside the tile.
      let inside = 0;
      let seam = 0;
      for (let j = 0; j < N; j++) {
        for (let i = 0; i < N - 1; i++)
          inside = Math.max(inside, Math.abs(at(i + 1, j) - at(i, j)));
        seam = Math.max(seam, Math.abs(at(0, j) - at(N - 1, j)));
      }
      expect(seam).toBeLessThanOrEqual(inside);
    }
  });

  it('bakes the same bytes every time', () => {
    const a = bakeMaterial(MATERIAL.stone, N).data;
    const b = bakeMaterial(MATERIAL.stone, N).data;
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
    const kit = materialKit();
    expect(kit.data.length).toBe(MATERIAL_KIT.size ** 2 * 4 * MATERIAL_KIT.layers.length);
    expect(materialKitBytes()).toBeLessThanOrEqual(4 * 1024 * 1024);
  });

  it('names a material by color and by style', () => {
    expect(materialOfColor('plaster')).toBe(MATERIAL.plaster);
    expect(materialOfColor('stone-light')).toBe(MATERIAL.stone);
    expect(materialOfColor('timber-dark')).toBe(MATERIAL.timber);
    expect(materialOfColor('thatch')).toBe(MATERIAL.thatch);
    expect(materialOfColor('roof-red')).toBe(MATERIAL.tile);
    expect(materialOfColor('patch', 'masonry')).toBe(MATERIAL.stone);
    expect(materialOfColor('canvas')).toBe(MATERIAL.none);
    expect(cityMaterials(Style.Nordic, 0xe5e0d3, 0x2f3033, false)).toEqual({
      wall: MATERIAL.timber,
      roof: MATERIAL.tile,
    });
    expect(cityMaterials(Style.Western, 0xa86a52, 0x9e4e3a, false).wall).toBe(MATERIAL.stone);
    expect(cityMaterials(Style.Western, 0xd8cbb4, 0x9e4e3a, false).wall).toBe(MATERIAL.plaster);
    expect(cityMaterials(Style.Tropical, 0xefe8d8, 0xa88a58, false).roof).toBe(MATERIAL.thatch);
    expect(cityMaterials(Style.Arid, 0xd8c3a0, 0xcdbb98, true).roof).toBe(MATERIAL.plaster);
    // A kit model's faces carry their group's material.
    const m = buildModel(modelSpec('granary'), { noAo: true });
    const has = new Set(m.material);
    expect(has.has(MATERIAL.timber)).toBe(true);
    expect(has.has(MATERIAL.thatch)).toBe(true);
    expect(has.has(MATERIAL.stone)).toBe(true);
  });

  it('maps a wall level across and up, so courses stay level', () => {
    const uv = new Float32Array(6);
    // A vertical wall along x: v is the height.
    faceUv([0, 0, 0], [4, 0, 0], [4, 0, 3], [0, 0, 1], [1, 0, 0], [0, 1, 0], uv, 0);
    expect(Math.abs(uv[1]! - 0)).toBeLessThan(1e-6);
    expect(Math.abs(uv[5]! - 3)).toBeLessThan(1e-6);
    expect(Math.abs(Math.abs(uv[2]! - uv[0]!) - 4)).toBeLessThan(1e-6);
    // A roof slope: v runs up the slope, its length.
    faceUv([0, 0, 0], [4, 0, 0], [4, 3, 4], [0, 0, 1], [1, 0, 0], [0, 1, 0], uv, 0);
    expect(Math.abs(uv[5]! - uv[3]! - 5)).toBeLessThan(1e-5);
  });
});
