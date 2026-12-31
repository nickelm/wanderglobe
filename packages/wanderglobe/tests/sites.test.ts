import { describe, expect, it } from 'vitest';
import { PLANET_RADIUS } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { buildModel } from '../src/render/common/models/builder';
import { modelSpec } from '../src/render/common/models/library';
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
      [stone(), stone({ dir: [0, 1e-4, 1], shape: 'standing', what: 'gatepost' })],
      () => 100,
      R,
      (s) => got.push(s),
    );
    expect([...new Set(got.map((s) => s.what))]).toEqual(['wall', 'gatepost']);
  });

  it('stop a body only as high as the wall is drawn there, and let sight pass over it', () => {
    for (const shape of ['wall', 'gable'] as const)
      for (const heading of [0, 0.7, 2.4]) {
        const wall = stone({ size: [8, 1, 3], shape, heading });
        const got: Solid[] = [];
        stoneSolids([wall], () => 100, R, (s) => got.push(s)); // prettier-ignore
        const part = placeStone(wall, 100, R);
        const { position } = buildModel(modelSpec(part.model));
        const tops: number[] = [];
        for (let k = 0; k < 16; k++) {
          // The highest corner of the drawn boxes over this place, which are flat on top.
          const x = -0.463 + (0.921 * k) / 15;
          let drawn = -Infinity;
          for (let i = 0; i < position.length; i += 9) {
            const c = [0, 3, 6].map((q) => position.subarray(i + q, i + q + 3));
            const [xs, ys, zs] = [0, 1, 2].map((q) => c.map((v) => v[q]!));
            if (Math.max(...ys!) - Math.min(...ys!) > 1e-4) continue;
            if (Math.min(...xs!) > x || Math.max(...xs!) < x) continue;
            if (Math.min(...zs!) > 0.5 || Math.max(...zs!) < 0.5) continue;
            drawn = Math.max(drawn, ys![0]!);
          }
          const at = part.at.clone().addScaled(part.x, x).addScaled(part.z, 0.5).normalize();
          const stops = got.filter((b) => {
            const d = at.clone().sub(b.at);
            return (
              Math.abs(d.dot(b.ax)) * R <= b.halfLength &&
              Math.abs(d.dot(b.side)) * R <= b.halfWidth
            );
          });
          const top = Math.max(...stops.map((b) => b.top)) - 100;
          expect(Math.abs(top - 3 * (1 + drawn * (1 + SITE_FOOT)))).toBeLessThan(0.02);
          tops.push(top);
        }
        // From its full height down to what a jump of 1.5 m clears.
        expect(Math.max(...tops)).toBeGreaterThan(2.9);
        expect(Math.min(...tops)).toBeLessThan(1.5);
      }
  });

  it("stop a body at a tower's two walls and let it into the corner between them", () => {
    const got: Solid[] = [];
    const tower = stone({ size: [8, 6, 12], shape: 'tower', what: 'tower' });
    stoneSolids([tower], () => 100, R, (s) => got.push(s)); // prettier-ignore
    const inside = (x: number, y: number): boolean =>
      got.some((b) => {
        const d = new Vec3d(x / R, y / R, 1).sub(b.at);
        return (
          Math.abs(d.dot(b.ax)) * R < b.halfLength + 0.1 &&
          Math.abs(d.dot(b.side)) * R < b.halfWidth + 0.1
        );
      });
    // Its drawn walls to a hand's breadth, each corner of them above the ground, and the empty quarter beside them.
    const { model, at, x, y, z } = placeStone(tower, 100, R);
    const { position } = buildModel(modelSpec(model));
    let walls = 0;
    for (let i = 0; i < position.length; i += 3) {
      const [a, b, c] = position.subarray(i, i + 3);
      if (b! < -0.6 || c! < 0.02 || Math.abs(a!) > 0.49) continue;
      const p = local(at.clone().addScaled(x, a!).addScaled(y, b!).addScaled(z, c!)); // prettier-ignore
      walls++;
      expect(inside(p[0]!, p[1]!), `${a} ${b} ${c}`).toBe(true);
    }
    expect(walls).toBeGreaterThan(20);
    const open = local(at.clone().addScaled(x, 0.25).addScaled(z, 0.7));
    expect(inside(open[0]!, open[1]!)).toBe(false);
  });
});

describe('the parts of an arcade (WP-3.14)', () => {
  const bay = (o: Partial<SiteStone> = {}): SiteStone =>
    stone({ size: [12, 2, 6], shape: 'arch', stands: { top: 120, ground: 100 }, ...o });
  const R0 = (p: Vec3d): number[] => [p.x, p.y, p.z - R];

  it('are built to a height of their own, whatever ground is given', () => {
    for (const ground of [0, 100]) {
      const p = placeStone(bay(), ground, R);
      expect(R0(p.at)[2]).toBeCloseTo(120, 4);
      expect(p.y.length()).toBeCloseTo(6, 6);
      // Their middle is the stone's own, not its near side.
      expect(R0(p.at)[0]).toBeCloseTo(0, 4);
    }
  });

  it('stop a body at the piers and let it through under the arch', () => {
    const got: Solid[] = [];
    stoneSolids([bay()], () => 0, R, (s) => got.push(s)); // prettier-ignore
    // Along the heading is north: the piers lie 5.2 m from the middle.
    const at = (y: number, h: number) =>
      got.some((b) => {
        const d = new Vec3d(0, y / R, 1).sub(b.at);
        return (
          Math.abs(d.dot(b.ax)) * R < b.halfLength &&
          Math.abs(d.dot(b.side)) * R < b.halfWidth &&
          h > b.base &&
          h < b.top
        );
      });
    expect(at(5.5, 116)).toBe(true);
    expect(at(-5.5, 116)).toBe(true);
    expect(at(0, 116)).toBe(false);
    expect(at(0, 119)).toBe(true);
  });

  it('have a model each', () => {
    for (const shape of ['arch', 'arch-broken', 'conduit', 'block'] as const) {
      const { position } = buildModel(modelSpec(placeStone(bay({ shape }), 0, R).model));
      const [x, y, z] = [0, 1, 2].map((k) => position.filter((_, i) => i % 3 === k));
      expect(Math.max(...x!.map(Math.abs)), shape).toBeLessThan(0.52);
      expect(Math.max(...y!), shape).toBeLessThan(0.03);
      expect(Math.min(...y!), shape).toBeCloseTo(-1, 1);
      expect(Math.max(...z!.map(Math.abs)), shape).toBeLessThan(0.55);
    }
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
    expect(g.way(dir(0, 0), 60)).toBe(false);
    expect(g.land(dir(0, 0))).toEqual({ height: -1, wet: true });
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
