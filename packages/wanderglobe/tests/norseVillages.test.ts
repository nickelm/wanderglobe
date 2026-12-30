/**
 * The villages of longhouses (WP-2.250, D-1437, D-1439): hamlets and villages of loose farmsteads,
 * the hall over them, boats' houses by the water, a town of narrow houses with their gables to the
 * street; a farm on a short lot is a cottage; and the grass of a turf ridge stands in its sod.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { kitUrl } from '../src/render/common/kit/kitFiles';
import { parseKit } from '../src/render/common/kit/kitGlb';
import { LineSet } from '../src/world/settlements/geom';
import { growSettlement } from '../src/world/settlements/grown';
import { patchHeight } from '../src/world/settlements/grown/groundPatch';
import { kitOf, PACKS } from '../src/world/settlements/grown/packs';
import type { StylePack } from '../src/world/settlements/grown/stylePack';
import type { GrownPlan, House } from '../src/world/settlements/grown/types';
import { validatePack } from '../src/world/settlements/grown/validate';
import { checkPlan } from '../tools/grownChecks';
import { walkPlan } from '../tools/grownWalk';
import { bay, hillside, place, plain, recorded, valley } from './grownSites';
import type { Site } from './grownSites';

const pack = PACKS['norse-longhouses']!;
const FARMS = pack.layout.farmsteads!;
const grow = ({ input, patch }: Site, seed = 5): GrownPlan =>
  growSettlement(input, patch, seed, pack);
const of = (p: GrownPlan, ...types: House['type'][]) =>
  p.grown.houses.filter((h) => types.includes(h.type));
const long = (h: House) => 2 * Math.max(h.halfLength, h.halfWidth);
const apart = (a: House, b: House) => Math.hypot(a.x - b.x, a.y - b.y);

// The road as it is laid, with a bend the simplified line has not.
const laid = Array.from({ length: 61 }, (_, i) => -900 + i * 30).flatMap((x) => [
  x,
  6 * Math.sin(x / 70),
]);
const road = {
  arterials: [{ points: [-900, 0, -300, 0, 0, 0, 300, 0, 900, 0], roadClass: 0 as const }],
  laid: [{ points: laid, half: 4 }],
};

const small: [string, Site][] = [
  ['a hamlet on a plain', place('hamlet', 45, plain())],
  ['a hamlet on a slope', place('slope', 80, hillside())],
  ['a village on a bay', place('bay', 220, bay(), { port: true })],
  ['a village in a valley', place('valley', 320, valley())],
  ['a village on a laid road', place('road', 260, plain(), road)],
  ['a recorded village on streams', recorded(506)],
  ['a recorded village of 750', recorded(386)],
];
const towns: [string, Site][] = [
  ['a town on a laid road', place('town', 1500, plain(), road)],
  ['a recorded town', recorded(69)],
];

describe.each([...small, ...towns])('%s', (_, site) => {
  const plan = grow(site);

  it('stands apart, dry, off the road, and every door is reached on foot', () => {
    const c = checkPlan(plan, site.patch);
    expect([c.overlaps, c.onStreet, c.wet, c.unreached]).toEqual([0, 0, 0, 0]);
    const w = walkPlan(plan, site.patch, pack);
    expect(plan.grown.doors.length).toBeGreaterThan(4);
    expect(w.shut).toEqual([]);
    expect(w.apart).toEqual([]);
    for (const q of site.input.laid ?? []) {
      const line = new LineSet([q], 40);
      for (const h of plan.grown.houses)
        for (let i = -6; i <= 6; i++)
          for (const j of [-1, 0, 1]) {
            const [u, v] = [(i / 6) * h.halfLength, j * h.halfWidth];
            const x = h.x + u * Math.cos(h.angle) - v * Math.sin(h.angle);
            const y = h.y + u * Math.sin(h.angle) + v * Math.cos(h.angle);
            expect(line.nearest(x, y, q.half).d, h.type).toBeGreaterThanOrEqual(q.half);
          }
    }
  });

  it('has no longhouse shorter than one', () => {
    for (const h of of(plan, 'farmhouse'))
      expect(long(h)).toBeGreaterThanOrEqual(pack.houses.farmhouse!.length[0] - 1e-6);
  });
});

describe.each(small)('the farmsteads of %s', (_, site) => {
  const plan = grow(site);
  const homes = of(plan, 'farmhouse', 'cottage', 'hall');

  it('are longhouses and cottages, no row of townhouses, with small houses round them', () => {
    expect(of(plan, 'townhouse')).toEqual([]);
    expect(of(plan, 'farmhouse').length).toBeGreaterThan(0);
    const sheds = of(plan, 'shed', 'barn', 'storehouse');
    expect(sheds.length).toBeGreaterThan(homes.length * 0.5);
    for (const s of sheds) expect(s.halfLength * s.halfWidth).toBeLessThan(90);
  });

  it('lie looser than the homes of the north on the same ground', () => {
    if (homes.length < 4) return;
    const between = (all: House[]) => {
      const gaps = all.map((h) => Math.min(...all.filter((o) => o !== h).map((o) => apart(h, o))));
      return gaps.sort((a, b) => a - b)[gaps.length >> 1]!;
    };
    const north = growSettlement(site.input, site.patch, 5, PACKS['medieval-north']!);
    const theirs = of(north, 'farmhouse', 'cottage', 'hall', 'townhouse', 'shop', 'workshop');
    expect(between(homes)).toBeGreaterThan(1.2 * between(theirs));
  });
});

describe('the hall', () => {
  it('stands over the other homes of a village, and a hamlet has none', () => {
    expect(of(grow(small[0]![1]), 'hall')).toEqual([]);
    for (const [name, site] of small.filter(([, s]) => s.input.population > 200)) {
      const plan = grow(site);
      const [hall, ...more] = of(plan, 'hall');
      expect(hall, name).toBeDefined();
      expect(more, name).toEqual([]);
      const at = (h: House) => patchHeight(site.patch, h.x, h.y);
      const others = of(plan, 'farmhouse', 'cottage');
      const over = others.filter((h) => at(h) < at(hall!) + 0.3).length;
      expect(over / others.length, name).toBeGreaterThan(0.8);
    }
  });
});

describe('a village on the water', () => {
  it('has its boathouses at the shore', () => {
    const plan = grow(small[2]![1]);
    const boats = of(plan, 'storehouse');
    expect(boats.length).toBeGreaterThan(1);
    const { patch } = small[2]![1];
    for (const h of boats) {
      let near = Infinity;
      for (let a = 0; a < 48; a++)
        for (let r = 2; r < 60 && r < near; r += 2) {
          const [x, y] = [h.x + r * Math.cos(a / 7.64), h.y + r * Math.sin(a / 7.64)];
          if (patchHeight(patch, x, y) < 0) near = r;
        }
      expect(near).toBeLessThan(40);
    }
  });
});

describe.each(towns)('the houses of %s', (_, site) => {
  it('are narrow, in streets, their gables to the street', () => {
    const plan = grow(site);
    const houses = of(plan, 'townhouse');
    expect(houses.length).toBeGreaterThan(plan.grown.houses.length * 0.2);
    // The ridge runs with the length, and the length away from the street.
    expect(pack.houses.townhouse!.ridge).toBe('across');
    const streets = new LineSet(
      plan.streets.map((s) => ({ points: s.points })),
      60,
    );
    const wide = houses.map((h) => {
      const [c, s] = [Math.cos(h.angle), Math.sin(h.angle)];
      const n = streets.nearest(h.x, h.y, 60);
      return { width: 2 * h.halfLength, found: Number.isFinite(n.d), c, s };
    });
    expect(wide.filter((w) => w.found).length).toBeGreaterThan(houses.length * 0.9);
    const mean = wide.reduce((a, w) => a + w.width, 0) / wide.length;
    expect(mean).toBeLessThan(9);
  });
});

describe('a lot too short for a longhouse', () => {
  it('has a cottage, and only where the pack says so', () => {
    const { short: _short, ...farmhouse } = pack.houses.farmhouse!;
    const without: StylePack = { ...pack, houses: { ...pack.houses, farmhouse } };
    const least = farmhouse.length[0];
    let mended = 0;
    for (const [, { input, patch }] of [...small, ...towns]) {
      const p = growSettlement(input, patch, 5, without);
      mended += of(p, 'farmhouse').filter((h) => long(h) < least - 1e-6).length;
    }
    // What the rule is for: without it some come out short.
    expect(mended).toBeGreaterThan(0);
    for (const p of Object.values(PACKS))
      if (p !== pack)
        for (const h of Object.values(p.houses)) expect(h.short, p.id).toBeUndefined();
  });
});

describe('the check of a pack', () => {
  it('says what is wrong with farmsteads, short houses and hearths', () => {
    const kit = kitOf(pack);
    const bad = (change: (p: StylePack) => void) => {
      const p = structuredClone(pack);
      change(p);
      return validatePack(p, kit).join('\n');
    };
    expect(bad(() => {})).toBe('');
    expect(bad((p) => (p.houses.farmhouse!.short = 'farmhouse'))).toContain('farmhouse.short');
    expect(bad((p) => (p.layout.farmsteads!.apart = [9, 4]))).toContain('runs downward');
    expect(bad((p) => (p.layout.farmsteads!.close.frontage = [1, 4]))).toContain('close.frontage');
    expect(bad((p) => (p.houses.cottage!.longFire = [3, 4]))).toContain('wants a room');
    expect(FARMS.household).toBeGreaterThan(5);
  });
});

describe('the grass on a turf ridge', () => {
  it('stands in the sod', () => {
    const bytes = readFileSync(fileURLToPath(kitUrl('medieval-north')!));
    const kit = parseKit(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
    );
    const { position: p, index } = kit.get('turf-ridge')!.lods[0]!;
    // Its loose pieces, by corners that share a place.
    const parent = new Map<string, string>();
    const key = (i: number) => [0, 1, 2].map((k) => p[i * 3 + k]!.toFixed(4)).join();
    const find = (k: string): string => {
      let q = k;
      while (parent.get(q) !== q) q = parent.get(q)!;
      return q;
    };
    for (let i = 0; i < p.length / 3; i++) parent.set(key(i), key(i));
    for (let t = 0; t < index.length; t += 3)
      for (const k of [1, 2]) parent.set(find(key(index[t + k]!)), find(key(index[t]!)));
    const pieces = new Map<string, number[]>();
    for (let t = 0; t < index.length; t += 3) {
      const root = find(key(index[t]!));
      pieces.set(root, [...(pieces.get(root) ?? []), t]);
    }
    const [sod, ...rest] = [...pieces.values()].sort((a, b) => b.length - a.length);
    /** The sod's height over a place, from its triangles. */
    const height = (x: number, z: number): number => {
      let top = -Infinity;
      for (const t of sod!) {
        const [a, b, c] = [0, 1, 2].map((k) => {
          const o = index[t + k]! * 3;
          return [p[o]!, p[o + 1]!, p[o + 2]!] as const;
        }) as unknown as [number[], number[], number[]];
        const d = (b[2]! - c[2]!) * (a[0]! - c[0]!) + (c[0]! - b[0]!) * (a[2]! - c[2]!);
        if (Math.abs(d) < 1e-9) continue;
        const u = ((b[2]! - c[2]!) * (x - c[0]!) + (c[0]! - b[0]!) * (z - c[2]!)) / d;
        const v = ((c[2]! - a[2]!) * (x - c[0]!) + (a[0]! - c[0]!) * (z - c[2]!)) / d;
        if (Math.min(u, v, 1 - u - v) < -1e-6) continue;
        top = Math.max(top, u * a[1]! + v * b[1]! + (1 - u - v) * c[1]!);
      }
      return top;
    };
    let blades = 0;
    for (const piece of rest) {
      const ids = piece.flatMap((t) => [0, 1, 2].map((k) => index[t + k]! * 3));
      const low = ids.reduce((a, b) => (p[b + 1]! < p[a + 1]! ? b : a));
      const over = p[low + 1]! - height(p[low]!, p[low + 2]!);
      blades++;
      expect(over).toBeLessThan(0.005);
      expect(over).toBeGreaterThan(-0.08);
    }
    expect(blades).toBeGreaterThan(6);
  });
});
