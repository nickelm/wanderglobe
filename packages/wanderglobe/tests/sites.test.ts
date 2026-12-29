import { describe, expect, it } from 'vitest';
import { PLANET_RADIUS } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { siteGround, siteTiles, SITE } from '../src/world/sites/site';
import type { SiteStone } from '../src/world/sites/site';
import { placeStone, SITE_FOOT, stoneSolids } from '../src/world/sites/stones';
import type { Solid } from '../src/world/obstacles';

const R = PLANET_RADIUS;
const stone = (o: Partial<SiteStone> = {}): SiteStone => ({
  dir: [0, 0, 1],
  heading: 0,
  size: [4, 1, 2],
  lean: 0,
  shape: 'wall',
  what: 'wall',
  ...o,
});
/** East, north and height over 100 m, of a place near latitude 0, longitude 0. */
const local = (p: Vec3d): number[] => [p.x, p.y, p.z - R - 100];
/** The corners of the kit's block (`stones.ts`) as a stone places it. */
const corners = (s: SiteStone): number[][] => {
  const p = placeStone(s, 100, R);
  return [-0.5, 0.5].flatMap((x) =>
    [-1, 0].flatMap((y) =>
      [0, 1].map((z) => local(p.at.clone().addScaled(p.x, x).addScaled(p.y, y).addScaled(p.z, z))),
    ),
  );
};
const span = (c: number[][], k: number): number[] => [
  Math.min(...c.map((p) => p[k]!)),
  Math.max(...c.map((p) => p[k]!)),
];

describe("a site's stones (P-079)", () => {
  it('stand on the ground at their size, along their heading, with a foot under it', () => {
    const c = corners(stone());
    const near = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 4));
    near(span(c, 0), [-0.5, 0.5]);
    near(span(c, 1), [-2, 2]);
    near(span(c, 2), [-2 * SITE_FOOT, 2]);
    // Turned to the east, its length runs east.
    near(span(corners(stone({ heading: Math.PI / 2 })), 0), [-2, 2]);
  });

  it('lean without leaving the ground', () => {
    const c = corners(stone({ lean: 0.3 }));
    expect(span(c, 2)[0]).toBeLessThan(0);
    expect(span(c, 2)[1]).toBeGreaterThan(1.8);
    expect(span(c, 0)[1]! - span(c, 0)[0]!).toBeGreaterThan(1.5);
  });

  it('are solids of what the host calls them', () => {
    const got: Solid[] = [];
    stoneSolids(
      [stone(), stone({ dir: [0, 1e-4, 1], what: 'gatepost' })],
      () => 100,
      R,
      (s) => got.push(s),
    );
    expect(got.map((s) => s.what)).toEqual(['wall', 'gatepost']);
  });
});

describe("a site's ground (P-079)", () => {
  const site = { at: [0, 0, 1] as [number, number, number], reach: 2000 };
  const dir = (x: number, y: number) => new Vec3d(x / R, y / R, 1).normalize();

  it('needs the tiles round its place, and is sea where none is held', () => {
    expect(siteTiles(site, R).length).toBeGreaterThan(0);
    const g = siteGround(
      { radius: R, seed: 1, edits: null, fineRelief: null, tile: () => null, towns: () => [] },
      site,
    );
    expect(g.wet(dir(0, 0))).toBe(true);
    expect(g.taken(dir(0, 0), 60)).toBe(false);
  });

  it('is taken round a settlement, as far as the site itself reaches', () => {
    const town = { dir: dir(1000, 0), radius: 200 };
    const g = siteGround(
      { radius: R, seed: 1, edits: null, fineRelief: null, tile: () => null, towns: () => [town] },
      site,
    );
    const edge = 1000 - town.radius - SITE.town;
    expect(g.taken(dir(edge - 61, 0), 60)).toBe(false);
    expect(g.taken(dir(edge - 59, 0), 60)).toBe(true);
  });
});
