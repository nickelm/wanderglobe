import { describe, expect, it } from 'vitest';
import {
  bakeImpostor,
  buildImpostorAtlas,
  frameBasis,
  hemiOctDecode,
  hemiOctEncode,
  impostorBounds,
  IMPOSTOR_CELL,
  IMPOSTOR_FRAMES,
  IMPOSTOR_MAX_LOD,
} from '../src/render/world/forest/impostors';
import { FOREST_TIERS } from '../src/render/world/forest/impostorMaterial';
import { treeGeometry } from '../src/render/world/forest/forestLayer';
import { buildModel } from '../src/render/common/models/builder';
import { MODEL_SPECS } from '../src/render/common/models/library';

const oak = treeGeometry(buildModel(MODEL_SPECS['tree-oak']!), 'whole');

describe('impostor frames (WP-2.50, D-278)', () => {
  it('round-trips the upper hemisphere through hemi-octahedral coordinates', () => {
    for (let i = 0; i <= 10; i++)
      for (let j = 0; j <= 10; j++) {
        const d = hemiOctDecode(i / 10, j / 10);
        expect(Math.hypot(...d)).toBeCloseTo(1, 6);
        expect(d[1]).toBeGreaterThanOrEqual(0);
        const [u, v] = hemiOctEncode(d);
        expect(u).toBeCloseTo(i / 10, 5);
        expect(v).toBeCloseTo(j / 10, 5);
      }
    // Straight above is the middle of the image; the horizon its rim.
    expect(hemiOctEncode([0, 1, 0])).toEqual([0.5, 0.5]);
  });

  it('gives every frame an orthonormal basis, the zenith included', () => {
    for (let i = 0; i < IMPOSTOR_FRAMES; i++)
      for (let j = 0; j < IMPOSTOR_FRAMES; j++) {
        const f = hemiOctDecode((i + 0.5) / IMPOSTOR_FRAMES, (j + 0.5) / IMPOSTOR_FRAMES);
        const { right, up, forward } = frameBasis(f);
        const dot = (a: number[], b: number[]) => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
        expect(dot(right, up)).toBeCloseTo(0, 6);
        expect(dot(right, forward)).toBeCloseTo(0, 6);
        expect(dot(up, forward)).toBeCloseTo(0, 6);
        expect(Math.hypot(...right)).toBeCloseTo(1, 6);
        expect(Math.hypot(...up)).toBeCloseTo(1, 6);
      }
    const top = frameBasis([0, 1, 0]);
    expect(Math.hypot(...top.right)).toBeCloseTo(1, 6);
  });

  it('bakes a tree into every frame, with coverage, normals and depth but no light', () => {
    const b = impostorBounds(oak);
    expect(b.radius).toBeGreaterThan(1);
    const baked = bakeImpostor(oak, b);
    expect(baked.size).toBe(IMPOSTOR_FRAMES * IMPOSTOR_CELL);
    const S = baked.size;
    for (let fy = 0; fy < IMPOSTOR_FRAMES; fy++)
      for (let fx = 0; fx < IMPOSTOR_FRAMES; fx++) {
        let covered = 0;
        let empty = 0;
        for (let y = 0; y < IMPOSTOR_CELL; y++)
          for (let x = 0; x < IMPOSTOR_CELL; x++) {
            const o = ((fy * IMPOSTOR_CELL + y) * S + fx * IMPOSTOR_CELL + x) * 4;
            if (baked.color[o + 3]! > 128) covered++;
            if (baked.color[o + 3]! === 0) empty++;
          }
        // The tree fills part of each frame and never spills over its sphere.
        expect(covered).toBeGreaterThan(IMPOSTOR_CELL * IMPOSTOR_CELL * 0.1);
        expect(empty).toBeGreaterThan(IMPOSTOR_CELL * IMPOSTOR_CELL * 0.1);
      }
    // Normals are unit vectors where covered.
    let checked = 0;
    for (let i = 0; i < baked.color.length; i += 4 * 97)
      if (baked.color[i + 3] === 255) {
        const n = [0, 1, 2].map((c) => (baked.normal[i + c]! / 255) * 2 - 1);
        expect(Math.hypot(...n)).toBeGreaterThan(0.9);
        expect(Math.hypot(...n)).toBeLessThan(1.1);
        checked++;
      }
    expect(checked).toBeGreaterThan(100);
  });

  it('packs the species into an atlas with mips down to IMPOSTOR_MAX_LOD', () => {
    const atlas = buildImpostorAtlas([oak, oak, oak, oak, oak]);
    expect(atlas.columns).toBe(4);
    expect(atlas.rows).toBe(2);
    expect(atlas.bounds).toHaveLength(5);
    const mips = atlas.color.mipmaps as unknown as { width: number; height: number }[];
    expect(mips).toHaveLength(IMPOSTOR_MAX_LOD + 1);
    expect(mips[0]!.width).toBe(4 * IMPOSTOR_FRAMES * IMPOSTOR_CELL);
    expect(mips[IMPOSTOR_MAX_LOD]!.width).toBe(mips[0]!.width >> IMPOSTOR_MAX_LOD);
    // The empty texels next to a crown carry its color (dilated), at every level, so the
    // filter never mixes a rim with black.
    const levels = atlas.color.mipmaps as unknown as { data: Uint8Array; width: number }[];
    for (const m of levels) {
      let rim = 0;
      let dark = 0;
      const W = m.width;
      for (let i = W + 1; i < m.data.length / 4 - W - 1; i++) {
        if (m.data[i * 4 + 3] !== 0) continue;
        const next = [i - 1, i + 1, i - W, i + W].some((j) => m.data[j * 4 + 3]! > 0);
        if (!next) continue;
        rim++;
        if (m.data[i * 4]! + m.data[i * 4 + 1]! + m.data[i * 4 + 2]! === 0) dark++;
      }
      expect(rim).toBeGreaterThan(0);
      expect(dark / rim).toBeLessThan(0.02);
    }
    // A frame is still at least 8 texels across in the last mip.
    expect(IMPOSTOR_CELL >> IMPOSTOR_MAX_LOD).toBeGreaterThanOrEqual(8);
  });
});

describe('forest tiers (D-277)', () => {
  it('orders the tiers: meshes, then impostors, the shell beyond, crests farthest', () => {
    const t = FOREST_TIERS;
    expect(t.meshRange + t.meshFade / 2).toBeLessThan(t.impostorRange - t.impostorFade / 2);
    expect(t.shellNear + t.shellRise).toBeLessThanOrEqual(t.impostorRange + t.impostorFade / 2);
    expect(t.shellNear).toBeGreaterThanOrEqual(2000);
    expect(t.crestRange).toBeGreaterThan(t.impostorRange);
    expect(t.shellFull[0]).toBeLessThan(t.shellFull[1]);
    expect(t.shellSink).toBeLessThan(1);
  });
});
