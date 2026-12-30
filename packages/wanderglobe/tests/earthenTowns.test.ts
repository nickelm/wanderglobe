/**
 * The dry lands' settlements as they are laid out (WP-2.210): the same twice, every door, court,
 * stair and ladder within reach on foot, a wall round a town with a gate where each street leaves
 * it and none round a village, few trees and no garden, and the rule by style and climate that
 * gives them their pack, off until sign-off; and the guild's flags, the cloths and the dyes
 * (WP-2.225).
 */
import { describe, expect, it } from 'vitest';
import {
  bannerOf,
  BANNERS,
  dyedPack,
  flaggedPack,
  isFlag,
  stepsOn,
} from '../src/render/world/city/dyes';
import { MODEL_SPECS } from '../src/render/common/models/library';
import { Biome } from '../src/world/biomes';
import { polyCentroid, segDist } from '../src/world/settlements/geom';
import { growSettlement } from '../src/world/settlements/grown';
import { EARTHEN_BY_DEFAULT, earthenAt } from '../src/world/settlements/grown/dryLands';
import { patchHeight } from '../src/world/settlements/grown/groundPatch';
import { kitOf, PACKS } from '../src/world/settlements/grown/packs';
import type { GrownPlan } from '../src/world/settlements/grown/types';
import { Style } from '../src/world/settlements/types';
import { walkPlan } from '../tools/grownWalk';
import { made, place, plain } from './grownSites';
import type { Site } from './grownSites';

const earth = PACKS['earthen-courts']!;
const kit = kitOf(earth)!;
const sloped = () => made(300, (x, y) => 60 + 0.05 * x + 4 * Math.sin(x / 80) * Math.cos(y / 90));
const sites: [string, Site, boolean][] = [
  ['a hamlet', place('hamlet', 40, plain(), { arterials: [] }), false],
  ['a village', place('plain', 500, plain()), false],
  ['a village on a slope', place('slope', 700, sloped()), false],
  ['a town', place('town', 3000, sloped()), true],
];
const grow = (s: Site): GrownPlan => growSettlement(s.input, s.patch, 11, earth);

describe.each(sites)('%s', (_, site, town) => {
  const plan = grow(site);
  const g = plan.grown;

  it('is the same twice', () => {
    expect(JSON.stringify(grow(site)) === JSON.stringify(plan)).toBe(true);
  });

  it('is within reach on foot: doors, courts, stairs and ladders', () => {
    const w = walkPlan(plan, site.patch, earth);
    expect(w.climbs).toBeGreaterThan(0);
    expect(w).toMatchObject({ shut: [], lost: [], closed: [], apart: [], joined: 1 });
  });

  it('is made of its own kit, with few trees and nothing green tended', () => {
    const trees = g.props.filter((p) => p.part.startsWith('tree:'));
    for (const p of g.props) {
      if (p.part.startsWith('tree:')) expect(['tree:acacia', 'tree:palm']).toContain(p.part);
      else if (!p.part.includes(':')) expect(kit.parts[p.part], p.part).toBeDefined();
    }
    expect(trees.length).toBeLessThan(4 + g.houses.length * 0.2);
    expect(g.props.some((p) => p.part === 'garden-bed' || p.part === 'haystack')).toBe(false);
    if (g.houses.length > 12) expect(g.props.some((p) => p.part === 'granary-mud')).toBe(true);
  });

  it('has its wall, or none, and a gate where a street passes it', () => {
    const bays = g.props.filter((p) => p.part === 'town-wall-bay');
    const gates = g.props.filter((p) => p.part === 'town-gate');
    if (!town) {
      expect(bays.length + gates.length).toBe(0);
      return;
    }
    expect(bays.length > 0).toBe(gates.length > 0);
    // No street runs through a bay: where one crosses the wall there is a gate or a breach.
    for (const b of bays) {
      const [c, s] = [Math.cos(b.angle), Math.sin(b.angle)];
      const half = 3.4 * b.stretch * b.scale;
      for (const { points: p } of plan.streets)
        for (let i = 0; i + 3 < p.length; i += 2)
          for (const f of [0, 0.25, 0.5, 0.75]) {
            const x = p[i]! + (p[i + 2]! - p[i]!) * f - b.x;
            const y = p[i + 1]! + (p[i + 3]! - p[i + 1]!) * f - b.y;
            expect(Math.abs(x * c + y * s) < half && Math.abs(y * c - x * s) < 1).toBe(false);
          }
    }
    for (const q of gates) {
      const d = Math.min(
        ...plan.streets.flatMap(({ points: p }) =>
          Array.from(
            { length: p.length / 2 - 1 },
            (_, i) => segDist(q.x, q.y, p[2 * i]!, p[2 * i + 1]!, p[2 * i + 2]!, p[2 * i + 3]!).d,
          ),
        ),
      );
      expect(d).toBeLessThan(1);
    }
  });
});

describe('the color of a town', () => {
  const site = place('town', 3000, sloped());
  const g = grow(site).grown;
  const of = (part: string) => g.props.filter((p) => p.part === part);

  it('flies the guild on the hall by the market and along the main streets', () => {
    const hall = g.houses.find((h) => h.type === 'guildhall')!;
    const market = g.plots.find((p) => p.use === 'market')!;
    const [cx, cy] = polyCentroid(market.polygon);
    expect(Math.hypot(hall.x - cx, hall.y - cy)).toBeLessThan(90);
    const masts = of('guild-mast');
    // On its roof: well over the tops of the houses round it.
    const high = masts.filter((p) => p.z > hall.floorZ + 3);
    expect(high.length).toBeGreaterThanOrEqual(2);
    expect(masts.length).toBeGreaterThan(high.length);
    expect(earth.houses.guildhall!.extras).toContain('guild');
    for (const [type, rule] of Object.entries(earth.houses))
      if (type !== 'guildhall') expect(rule!.extras).not.toContain('guild');
  });

  it('hangs its cloths over the heads of those who walk under them', () => {
    const cloths = of('lane-cloth');
    expect(cloths.length).toBeGreaterThan(0);
    for (const p of cloths) {
      expect(p.solid).toBe(false);
      const low = p.z - 0.68;
      for (const e of [-1.2, 0, 1.2]) {
        const [x, y] = [p.x - Math.sin(p.angle) * e, p.y + Math.cos(p.angle) * e];
        expect(low - patchHeight(site.patch, x, y)).toBeGreaterThan(2.2);
      }
    }
  });

  it('draws its dyes from the plan, bare wood and undyed cloth first', () => {
    const plan = grow(site);
    const pack = dyedPack(plan, earth);
    expect(dyedPack(plan, earth).palette).toEqual(pack.palette);
    expect(pack.palette.paint![0]).toBe(earth.palette.paint![0]);
    expect(pack.palette.cloth![0]).toBe(earth.palette.cloth![0]);
    expect(earth.dyes!.some((set) => pack.palette.paint!.includes(set[0]!))).toBe(true);
    const north = PACKS['medieval-north']!;
    expect(dyedPack(plan, north)).toBe(north);
  });

  it('flies the color of its realm, and changes no other (D-1431)', () => {
    const pack = flaggedPack(dyedPack(grow(site), earth), BANNERS.green);
    expect(pack.palette.leaf).toEqual([BANNERS.green]);
    expect({ ...pack.palette, leaf: null }).toEqual({
      ...dyedPack(grow(site), earth).palette,
      leaf: null,
    });
    // The north's leaves are leaves: its halls take the color house by house.
    const north = PACKS['medieval-north']!;
    expect(flaggedPack(north, BANNERS.green)).toBe(north);
    expect(bannerOf(Style.Nordic)).toBe(BANNERS.blue);
    expect(bannerOf(Style.Arid)).toBe(BANNERS.red);
  });

  it('flies undyed linen with dark steps where its people have no realm (D-1432)', () => {
    for (const pack of ['earthen-courts', 'raised-timber'])
      for (const style of [Style.Nordic, Style.Arid])
        expect(bannerOf(style, pack)).toBe(BANNERS.linen);
    // Who is Norse shows in the houses, not in the climate they stand in.
    for (const style of [Style.Nordic, Style.Western]) {
      expect(bannerOf(style, 'norse-longhouses')).toBe(BANNERS.blue);
      expect(bannerOf(style, 'medieval-north')).toBe(BANNERS.red);
    }
    const { linen, ...realms } = BANNERS;
    const pale = stepsOn(BANNERS.blue);
    for (const flag of Object.values(realms)) expect(stepsOn(flag)).toBe(pale);
    expect(stepsOn(linen)).not.toBe(pale);
    expect(['guild-banner', 'guild-mast', 'guild-portal'].every(isFlag)).toBe(true);
    expect(isFlag('market-stall')).toBe(false);
  });
});

describe('the pack by style and climate', () => {
  it('goes to the dry styles in desert, savanna and dry grassland alone', () => {
    for (const style of [Style.Arid, Style.Mediterranean]) {
      for (const b of [Biome.HotDesert, Biome.ColdDesert, Biome.FogDesert, Biome.Savanna])
        expect(earthenAt(style, b, 0.4)).toBe(true);
      expect(earthenAt(style, Biome.TemperateGrassland, 0.2)).toBe(true);
      expect(earthenAt(style, Biome.TemperateGrassland, 0.31)).toBe(false);
      expect(earthenAt(style, Biome.TemperateForest, 0.1)).toBe(false);
    }
    expect(earthenAt(Style.Nordic, Biome.HotDesert, 0)).toBe(false);
  });

  it('is on (D-1438)', () => {
    expect(EARTHEN_BY_DEFAULT).toBe(true);
  });
});

it('plants trees the renderer has', () => {
  const { court, water } = earth.plants!.dry!;
  for (const k of [...court, ...water]) expect(MODEL_SPECS).toHaveProperty(`tree-${k}`);
});
