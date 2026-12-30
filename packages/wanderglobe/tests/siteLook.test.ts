/** How a site's stones have aged (P-079, WP-3.8b): what each corner of its mesh is told. */
import { describe, expect, it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import { MATERIAL } from '../src/workers/materialKit';
import { kitModel, mergeParts } from '../src/render/world/infra/bridgeKit';
import { ageStones } from '../src/render/world/sites/siteLook';
import type { SiteLook, SiteStone } from '../src/world/sites/site';
import { placeStone, SITE_FOOT } from '../src/world/sites/stones';
import { at, R } from './madeWorld';

const wall = (x: number, high: number): SiteStone => {
  const d = at(x, 0);
  return {
    dir: [d.x, d.y, d.z],
    heading: 0,
    size: [6, 1, high],
    lean: 0,
    shape: 'wall',
    what: 'wall',
  };
};
const grounds = [100, 140];
function aged(look?: SiteLook) {
  const parts = [wall(0, 3), wall(20, 1.5)].map((s, i) => placeStone(s, grounds[i]!, R));
  const g = mergeParts(parts, new Vec3d(...wall(0, 3).dir).scale(R + 100));
  const plain = Float32Array.from(g.color);
  const stones = parts.map(({ model }, i) => ({
    corners: 3 * kitModel(model).triangles,
    ground: R + grounds[i]!,
  }));
  return { g, plain, stones, age: ageStones(g, look, stones) };
}

describe("a site's stones", () => {
  it('know their height over their own ground, each stone on its own', () => {
    const { stones, age } = aged();
    let from = 0;
    [3, 1.5].forEach((high, i) => {
      const own = Array.from({ length: stones[i]!.corners }, (_, k) => age[(from + k) * 3]!);
      expect(Math.max(...own)).toBeGreaterThan(0.85 * high);
      expect(Math.max(...own)).toBeLessThan(high + 0.02);
      // The wall's own foot; its rubble lies a little deeper.
      expect(Math.min(...own)).toBeLessThan(-SITE_FOOT * high + 0.02);
      expect(Math.min(...own)).toBeGreaterThan(-0.6 * high);
      from += stones[i]!.corners;
    });
    expect(age.length).toBe(from * 3);
  });

  it('carry the moss and soot of the host, and take its color', () => {
    const { g, plain, age } = aged({ moss: 0.5, soot: 0.25, color: '#B4895C' });
    expect([age[1], age[2]]).toEqual([0.5, 0.25]);
    // Sandstone: redder than the kit's gray, less blue.
    expect(g.color[0]! / plain[0]!).toBeGreaterThan(1);
    expect(g.color[2]! / plain[2]!).toBeLessThan(0.8);
    const { g: gray, plain: same } = aged();
    expect(gray.color).toEqual(same);
  });

  it('are of the painted masonry, not of a bare color', () => {
    for (const id of [
      'site-wall-a',
      'site-wall-b',
      'site-wall-c',
      'site-gable',
      'site-pier',
      'site-tower',
    ])
      expect(kitModel(id).material, id).toContain(MATERIAL.stone);
  });
});
