/** The forest kit (WP-2.54a's cost follow-up): bark and leaf clusters baked into tiling textures. */
import { describe, expect, it } from 'vitest';
import {
  BARK_KIT,
  BARK_MEANS,
  BARK_TONE_MAX,
  bakeBark,
  bakeLeaves,
  forestKit,
  forestKitBytes,
  LEAF_KIT,
} from '../src/workers/forestKit';

/**
 * The summed step across the wrap between the last column (row, slice) and the first, against
 * the largest such step between two neighbors inside the tile: a seam is a step well beyond any.
 */
function seam(
  at: (i: number, j: number, k: number, c: number) => number,
  n: number,
  m: number,
  channels: number,
) {
  const step = (j: number) => {
    let sum = 0;
    for (let i = 0; i < m; i++)
      for (let c = 0; c < channels; c++)
        sum += Math.abs(at(i, j, 0, c) - at(i, (j + 1) % n, 0, c));
    return sum;
  };
  let inside = 0;
  for (let j = 0; j < n - 1; j++) inside = Math.max(inside, step(j));
  return { wrap: step(n - 1), inside };
}

describe('the forest kit', () => {
  it('bakes the same kit every time', () => {
    const a = forestKit();
    const b = forestKit();
    expect(a.bark.data).toEqual(b.bark.data);
    expect(a.leaves.cluster).toEqual(b.leaves.cluster);
    expect(a.leaves.radial).toEqual(b.leaves.radial);
    expect(a.bark.layers).toBe(BARK_KIT.layers.length);
    expect(a.bark.data.length).toBe(BARK_KIT.width * BARK_KIT.height * 4 * BARK_KIT.layers.length);
    expect(a.leaves.size).toBe(LEAF_KIT.cells * LEAF_KIT.texels);
    expect(forestKitBytes()).toBeLessThan(8 * 2 ** 20);
  });

  it('knows each bark layer’s mean, so a far trunk is lifted to the tree’s own color', () => {
    BARK_KIT.layers.forEach((_, k) => {
      const { data, means } = bakeBark(k);
      for (let c = 0; c < 3; c++) {
        expect(Math.abs(means[c]! - BARK_MEANS[k]![c]!), `layer ${k} channel ${c}`).toBeLessThan(
          0.005,
        );
        // The bytes keep the tone within the encoding (no clipping at its top).
        let top = 0;
        for (let i = c; i < data.length; i += 4) top = Math.max(top, data[i]!);
        expect(top / 255).toBeLessThan(1);
      }
      expect(BARK_TONE_MAX).toBeGreaterThan(1);
    });
  });

  it('tiles the bark round the trunk and up it without a seam', () => {
    const w = BARK_KIT.width;
    const h = BARK_KIT.height;
    BARK_KIT.layers.forEach((layer, k) => {
      const { data } = bakeBark(k);
      const px = (x: number, y: number, c: number) => data[(y * w + x) * 4 + c]!;
      const across = seam((i, j, _, c) => px(j, i, c), w, h, 4);
      const up = seam((i, j, _, c) => px(i, j, c), h, w, 4);
      expect(across.wrap, `${layer.kind} round the trunk`).toBeLessThanOrEqual(
        across.inside * 1.05,
      );
      expect(up.wrap, `${layer.kind} up the trunk`).toBeLessThanOrEqual(up.inside * 1.05);
    });
  });

  it('tiles the leaf clusters on all three axes without a seam', () => {
    const { size, cluster, radial } = bakeLeaves();
    const at = (x: number, y: number, z: number, c: number) =>
      c < 4 ? cluster[((z * size + y) * size + x) * 4 + c]! : radial[(z * size + y) * size + x]!;
    for (const axis of [0, 1, 2]) {
      let wrap = 0;
      let inside = 0;
      // Over a few slices across the other two axes.
      for (const k of [0, 17, 40]) {
        const r = seam(
          (i, j, _, c) =>
            axis === 0 ? at(j, i, k, c) : axis === 1 ? at(i, j, k, c) : at(i, k, j, c),
          size,
          size,
          5,
        );
        wrap = Math.max(wrap, r.wrap);
        inside = Math.max(inside, r.inside);
      }
      expect(wrap, `axis ${axis}`).toBeLessThanOrEqual(inside * 1.05);
    }
  });

  it('gives the leaf clusters a tone of mean 1, darker in the gaps', () => {
    const { size, cluster, radial } = bakeLeaves();
    const n = size ** 3;
    let sum = 0;
    let gap = 0;
    let gaps = 0;
    for (let i = 0; i < n; i++) {
      const tone = (cluster[i * 4 + 3]! / 255) * 2;
      sum += tone;
      if (radial[i]! > 0.95 * 255) {
        gap += tone;
        gaps++;
      }
    }
    expect(Math.abs(sum / n - 1)).toBeLessThan(0.01);
    expect(gap / gaps).toBeLessThan(0.95);
  });
});
