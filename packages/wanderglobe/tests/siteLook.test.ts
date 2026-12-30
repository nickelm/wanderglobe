/** How a site's stones have aged (P-079, P-083): what each corner of its mesh is told. */
import { describe, expect, it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import { hexToLinear } from '../src/render/common/models/palettes';
import { MATERIAL } from '../src/workers/materialKit';
import { kitModel, mergeParts } from '../src/render/world/infra/bridgeKit';
import { siteGeometry } from '../src/render/world/sites/siteMesh';
import type { SiteLook, SiteStone } from '../src/world/sites/site';
import { placeStone, SITE_FOOT } from '../src/world/sites/stones';
import { at, R } from './madeWorld';

const stone = (x: number, high: number, o: Partial<SiteStone> = {}): SiteStone => {
  const d = at(x, 0);
  return {
    ...{ dir: [d.x, d.y, d.z], heading: 0, size: [6, 1, high], lean: 0, shape: 'pier' },
    ...{ what: 'wall', ...o },
  };
};
const DUST = [0.5, 0.4, 0.2] as const;
const grounds = [100, 140];
/** Two piers and a wall, on ground 100, 140 and 100 m high. */
const STONES = [stone(0, 3), stone(20, 1.5), stone(40, 3, { shape: 'wall' })];
function made(look?: SiteLook, stones = STONES) {
  const origin = new Vec3d(...stones[0]!.dir).scale(R + 100);
  const feet = stones.map((_, i) => grounds[i] ?? 100);
  return siteGeometry(stones, feet, origin, R, look, DUST, () => () => 0);
}
const corners = (s: SiteStone): number => 3 * kitModel(placeStone(s, 100, R).model).triangles;

describe("a site's stones", () => {
  it('know their height over their own ground, each stone on its own', () => {
    const { age, position } = made();
    let from = 0;
    [3, 1.5].forEach((high, i) => {
      const n = corners(STONES[i]!);
      const own = Array.from({ length: n }, (_, k) => age[(from + k) * 4]!);
      expect(Math.max(...own)).toBeGreaterThan(0.85 * high);
      expect(Math.max(...own)).toBeLessThan(high + 0.02);
      expect(Math.min(...own)).toBeGreaterThan(-(SITE_FOOT + 0.05) * high);
      from += n;
    });
    // The wall is built after them.
    expect(position.length / 3).toBeGreaterThan(from);
    expect(age.length / 4).toBe(position.length / 3);
  });

  it('carry the moss, soot and dust of the host, and take its color', () => {
    const look = { moss: 0.5, soot: 0.25, dust: 0.75, color: '#B4895C' };
    const g = made(look);
    const plain = made();
    expect([g.age[1], g.age[3]]).toEqual([0.5, 0.75]);
    expect([...plain.age.subarray(1, 4)]).toEqual([0, 0, 0]);
    // Sandstone: redder than the kit's gray, less blue.
    expect(g.color[0]! / plain.color[0]!).toBeGreaterThan(1);
    expect(g.color[2]! / plain.color[2]!).toBeLessThan(0.8);
    // The kit's own color where the host names none, its occlusion in it.
    const origin = new Vec3d(...STONES[0]!.dir).scale(R + 100);
    const kit = mergeParts([placeStone(STONES[0]!, 100, R)], origin, true);
    kit.ao.forEach((ao, v) => expect(plain.color[v * 3]!).toBeCloseTo(kit.color[v * 3]! * ao, 6));
  });

  it('burned by a fire more here than there, but none where there was no fire', () => {
    const walls = Array.from({ length: 40 }, (_, k) => stone(10 * k, 2));
    const n = corners(walls[0]!);
    const soot = (look: SiteLook) => {
      const { age } = made(look, walls);
      return walls.map((_, i) => age[i * n * 4 + 2]!);
    };
    const got = soot({ soot: 0.8 });
    expect(Math.min(...got)).toBeLessThan(0.3);
    expect(Math.max(...got)).toBeGreaterThan(0.8);
    expect(new Set(soot({}))).toEqual(new Set([0]));
  });

  it("have earth in the land's color along their feet, without soot", () => {
    const g = made({ soot: 1, color: '#66666A' }, [stone(0, 3, { shape: 'wall' })]);
    const [r, , b] = hexToLinear('#66666A');
    let [earth, wall] = [0, 0];
    for (let v = 0; v < g.age.length / 4; v++) {
      const [x, , z] = g.color.subarray(v * 3, v * 3 + 3);
      if (g.paint[v * 3 + 2] === MATERIAL.earth) {
        earth++;
        expect(x! / z!).toBeCloseTo(DUST[0] / DUST[2], 3);
        expect(g.age[v * 4 + 2]).toBe(0);
      } else {
        wall++;
        expect(x! / z!).toBeCloseTo(r / b, 3);
        expect(g.age[v * 4 + 2]).toBeGreaterThan(0.2);
      }
    }
    expect(earth).toBeGreaterThan(30);
    expect(wall).toBeGreaterThan(100);
  });

  it('are of the painted masonry, not of a bare color', () => {
    expect(kitModel('site-pier').material).toContain(MATERIAL.stone);
    const { paint } = made(undefined, [stone(0, 3, { shape: 'wall' })]);
    const kinds = new Set(Array.from({ length: paint.length / 3 }, (_, v) => paint[v * 3 + 2]));
    expect(kinds).toEqual(new Set([MATERIAL.stone, MATERIAL.rock, MATERIAL.earth]));
  });
});
