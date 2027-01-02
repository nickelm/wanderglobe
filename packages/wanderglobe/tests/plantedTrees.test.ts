/**
 * A settlement's trees as the forest's (WP-2.294): what is taken out of the plan that is drawn, where
 * its hung lamps go, the heights that stand for a planted tree's year, and the crowns made of masses.
 */
import { describe, expect, it } from 'vitest';
import { crownLights, lampLight, lampLights } from '../src/render/world/city/festoon';
import { grownCrownPoints, plantedPlan } from '../src/render/world/city/planted';
import { crownsOf, footOf, LEAF_MASS, massForm } from '../src/render/world/forest/leafMass';
import { leaflessAt, warmed } from '../src/render/world/forest/settlementTrees';
import { CARD_REACH } from '../src/render/common/models/treeKit';
import { LAPSE_RATE, earthElevation } from '../src/world/climate';
import { grownKind, plantedTree } from '../src/world/placement/crowns';
import type { LeafMass } from '../src/world/placement/crowns';
import { growSettlement } from '../src/world/settlements/grown';
import { PACKS } from '../src/world/settlements/grown/packs';
import CROWNS from '../src/data/treeCrowns.json';
import { place, valley } from './grownSites';

const site = place('valley', 320, valley());
const pack = PACKS['celtic-greens']!;
// A seed whose green has its great tree, and so its hung lamps.
const plan = [5, 6, 7, 8, 9, 10, 11, 12]
  .map((seed) => growSettlement(site.input, site.patch, seed, pack))
  .find((p) => p.grown.props.some((q) => q.part === pack.greens!.hung))!;
const given = JSON.stringify(plan);
const drawn = plantedPlan(plan, pack, () => true);

/** Whether a point lies in the leaves of a planted tree. */
function inLeaves(
  t: { part: string; seed: number; scale: number; x: number; y: number; z: number; angle: number },
  p: readonly number[],
): boolean {
  const { id, size } = plantedTree(grownKind(t.part)!, t.seed, t.scale);
  const { masses, under } = (CROWNS as Record<string, { masses: number[][]; under: number }>)[id]!;
  const [dx, dy] = [p[0]! - t.x, p[1]! - t.y];
  const [c, s] = [Math.cos(t.angle), Math.sin(t.angle)];
  const [x, y, z] = [(c * dx + s * dy) / size, (c * dy - s * dx) / size, (p[2]! - t.z) / size];
  return masses.some(([mx, mz, my, r, h]) => {
    const tall = z < mz! ? h! * under : h!;
    return ((x - mx!) / r!) ** 2 + ((y - my!) / r!) ** 2 + ((z - mz!) / tall) ** 2 < 0.9;
  });
}

describe('a plan as it is drawn', () => {
  it('has none of its leafy trees left, and the plan itself is as it was', () => {
    expect(JSON.stringify(plan)).toBe(given);
    const was = plan.grown.props.filter((p) => p.part.startsWith('tree:'));
    expect(drawn.trees).toEqual(was);
    expect(drawn.plan.grown.props.some((p) => p.part.startsWith('tree:'))).toBe(false);
    expect(drawn.plan.grown.props.length).toBe(plan.grown.props.length - was.length);
    expect(drawn.plan.grown.lanterns.length).toBe(plan.grown.lanterns.length);
  });

  it('is the plan itself where the older trees are drawn', () => {
    expect(plantedPlan(plan, pack, () => false).plan).toBe(plan);
  });

  it('hangs its lamps under the new crowns, each with its light and its color', () => {
    const lamps = drawn.plan.grown.props.filter((p) => p.part === pack.greens!.hung);
    expect(lamps.length).toBeGreaterThan(2);
    const old = plan.grown.props.filter((p) => p.part === pack.greens!.hung);
    expect(lamps.length).toBe(old.length);
    const { lanterns } = drawn.plan.grown;
    const before = lampLights(pack, plan.grown.props, plan.grown.lanterns);
    const after = lampLights(pack, drawn.plan.grown.props, lanterns);
    lamps.forEach((p) => {
      const trees = drawn.trees.filter((t) => Math.hypot(t.x - p.x, t.y - p.y) < 8);
      // In the leaves at its top, with air round its body, over the ground.
      expect(trees.some((t) => inLeaves(t, [p.x, p.y, p.z + 0.25]))).toBe(true);
      for (const low of [0.9, 1.4, 2])
        expect(
          trees.some((t) => inLeaves(t, [p.x, p.y, p.z - low])),
          `${low}`,
        ).toBe(false);
      expect(p.z - 2.03 - trees[0]!.z).toBeGreaterThan(2);
      let [least, at] = [Infinity, -1];
      for (let i = 0; i < lanterns.length; i += 3) {
        const d = Math.hypot(lanterns[i]! - p.x, lanterns[i + 1]! - p.y);
        if (d < least) [least, at] = [d, i];
      }
      expect(least).toBeLessThan(0.01);
      expect(p.z - lanterns[at + 2]!).toBeCloseTo(1.65, 2);
      expect(after[at / 3]).toEqual(lampLight(pack, p));
    });
    expect(after.filter((c) => c).length).toBe(before.filter((c) => c).length);
  });

  it('has its crowns’ small lights on the new leaves', () => {
    const lights = crownLights(pack, plan.grown.props, grownCrownPoints);
    expect(lights.length).toBeGreaterThan(300);
    let out = 0;
    for (const l of lights) {
      const near = drawn.trees.filter((t) => Math.hypot(t.x - l.x, t.y - l.y) < 9);
      const p = [l.x, l.y, l.z] as const;
      if (!near.some((t) => inLeaves(t, p))) out++;
    }
    expect(out / lights.length).toBeGreaterThan(0.95);
  });

  it('keeps its posts’ lanterns out of the leaves', () => {
    const { lanterns } = drawn.plan.grown;
    let lost = 0;
    for (let i = 0; i < lanterns.length; i += 3) {
      const p = [lanterns[i]!, lanterns[i + 1]!, lanterns[i + 2]!];
      if (drawn.trees.some((t) => Math.hypot(t.x - p[0]!, t.y - p[1]!) < 9 && inLeaves(t, p)))
        lost++;
    }
    expect(lost).toBeLessThan(0.03 * (lanterns.length / 3) + 1);
  });
});

describe('a planted tree’s year', () => {
  const at = (h: number, c: number[]) => c[0]! - earthElevation(h, c[3]!, 0.157) * LAPSE_RATE;
  it('is its place’s where midsummer is warm enough', () => {
    expect(warmed(120, [12, 10, 0.5, 30], 0.157)).toBe(120);
  });
  it('has a summer of 14 °C in colder land, as far as the sea’s level gives one', () => {
    const c = [5, 12, 0.5, 60];
    const h = warmed(240, c, 0.157);
    expect(h).toBeLessThan(240);
    expect(at(h, c) + c[1]!).toBeCloseTo(14, 6);
    expect(warmed(240, [-2, 10, 0.5, 60], 0.157)).toBe(0);
  });
  it('loses its leaves as the forest’s trees do', () => {
    const d = [0, 0, 0, 0, 0.8, 0.6, 0, 1, 0, 1, 6, 12, 0];
    expect(leaflessAt(d, 0, 1, 0)).toBe(false);
    expect(leaflessAt(d, 0, -1, 0)).toBe(true);
    expect(leaflessAt(d, 0, 1, -32)).toBe(true);
  });
});

describe('a crown of masses', () => {
  const ring: LeafMass[] = Array.from({ length: 16 }, (_, i) => ({
    x: 4.3 * Math.cos((i * Math.PI) / 8),
    y: 4.3 * Math.sin((i * Math.PI) / 8),
    z: 12 + (i % 3) * 0.7,
    radius: 1.15 + 0.05 * (i % 4),
    half: 0.95,
    kind: 'leafy',
    seed: 100 + i,
  }));
  it('is one where its masses are near each other, kind by kind', () => {
    expect(crownsOf(ring).length).toBe(1);
    const far = { ...ring[0]!, x: 60 };
    const fir = { ...ring[1]!, kind: 'needle' as const };
    expect(crownsOf([...ring, far, fir]).map((c) => c.length)).toEqual([16, 1, 1]);
  });

  it('keeps every card on its mass, however it turns toward the eye, and the same each time', () => {
    const foot = footOf(ring);
    const turn = 0.7;
    const counts = ([0, 1, 2] as const).map((form) => {
      const m = massForm(ring, foot, turn, form);
      expect(m).toEqual(massForm(ring, foot, turn, form));
      for (let v = 0; v < m.position.length / 3; v += 4) {
        const arm = [0, 1, 2].map((c) => (m.offset[4 * v + c]! / 127) * CARD_REACH);
        const at = arm.map((a, c) => m.position[3 * v + c]! - a);
        const half = Math.hypot(...arm) / Math.SQRT2;
        const x = foot.x + at[0]! * Math.cos(turn) - at[2]! * Math.sin(turn);
        const y = foot.y + at[0]! * Math.sin(turn) + at[2]! * Math.cos(turn);
        const z = foot.z + at[1]!;
        const on = Math.min(
          ...ring.map(
            (q) => Math.hypot(x - q.x, y - q.y, z - q.z) + half - q.radius * LEAF_MASS.reach,
          ),
        );
        expect(on).toBeLessThan(0.03);
        // The middle of the ring stays open.
        expect(Math.hypot(x, y) - half).toBeGreaterThan(2.5);
      }
      return m.index.length / 3;
    });
    expect(counts[1]!).toBeLessThan(0.7 * counts[0]!);
    expect(counts[2]!).toBeLessThan(0.7 * counts[1]!);
  });
});
