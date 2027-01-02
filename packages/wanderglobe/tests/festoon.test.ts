/**
 * Lamps in several colors and the small lights in the crowns (WP-2.266, `StylePack.festoon`): a
 * lamp's glass, glow and light agree on one color, the crown lights sit on the drawn leaves, and
 * no other pack has any of it.
 */
import { MASS_UNDER } from '../src/world/placement/crowns';
import { leavesOf } from '../src/world/settlements/grown/leaves';
import { Triangle, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import {
  crownLights,
  crownPoints,
  FESTOON,
  glassOf,
  houseLights,
  lampLight,
  lampLights,
} from '../src/render/world/city/festoon';
import { isColored, isPale, packPart } from '../src/render/world/city/kitProps';
import { SLOT_INDEX } from '../src/render/common/kit/kitGlb';
import { buildModel } from '../src/render/common/models/builder';
import { MODEL_SPECS } from '../src/render/common/models/library';
import { growSettlement } from '../src/world/settlements/grown';
import { kitOf, PACKS } from '../src/world/settlements/grown/packs';
import { place, valley } from './grownSites';

const pack = PACKS['celtic-greens']!;
const site = place('valley', 320, valley());
const plan = growSettlement(site.input, site.patch, 5, pack);
const { props, lanterns } = plan.grown;
const key = (c: readonly number[] | null) => (c ? c.join() : 'plain');

describe('lamps in several colors', () => {
  const lights = lampLights(pack, props, lanterns);

  it('gives each colored lamp’s own light its color, and leaves the others the pack’s', () => {
    const colored = props.filter((p) => lampLight(pack, p));
    expect(colored.length).toBeGreaterThan(3);
    expect(lights.filter((c) => c).length).toBe(colored.length);
    for (const p of colored) {
      let [least, at] = [Infinity, -1];
      for (let i = 0; i < lights.length; i++) {
        const d = Math.hypot(lanterns[3 * i]! - p.x, lanterns[3 * i + 1]! - p.y);
        if (d < least) [least, at] = [d, i];
      }
      expect(key(lights[at]!)).toBe(key(lampLight(pack, p)));
    }
    expect(new Set(lights.map(key)).size).toBeGreaterThan(2);
  });

  it('are the lamps alone: doors, towers and pavilions keep the pale one', () => {
    const ids = Object.keys(kitOf(pack)!.parts).filter(isColored);
    expect(ids.sort()).toEqual(['lamp-bough', 'lamp-hung']);
    expect(ids.every(isPale)).toBe(true);
  });

  it('have glass that keeps the light’s hue', () => {
    for (const c of pack.festoon!.colors) {
      const g = glassOf(c);
      expect(Math.max(...g)).toBeCloseTo(1, 6);
      expect(g.indexOf(Math.max(...g))).toBe(c.indexOf(Math.max(...c)));
    }
  });

  it('take it as the instance’s first tint', () => {
    const slots = [SLOT_INDEX.leaf, SLOT_INDEX.leaf, SLOT_INDEX.leaf, SLOT_INDEX.pane];
    const mesh = {
      position: new Float32Array(12),
      normal: new Float32Array(12),
      color: new Float32Array(12).fill(1),
      uv: new Float32Array(8),
      slot: Uint8Array.from(slots),
      index: Uint32Array.of(0, 1, 2),
    };
    expect(packPart(mesh, true, false, true, true).owners[0]).toBe(SLOT_INDEX.pane);
    expect(packPart(mesh, true, false, true).owners[0]).toBe(SLOT_INDEX.leaf);
  });
});

describe('lights in the crowns', () => {
  it('lie just off the leaves, apart from each other', () => {
    for (const id of ['tree-oak', 'tree-broadleaf', 'tree-birch']) {
      const m = buildModel(MODEL_SPECS[id]!);
      const box = [0, 1, 2].map((j) => {
        const v = Array.from({ length: m.triangles * 3 }, (_, i) => m.position[3 * i + j]!);
        return [Math.min(...v), Math.max(...v)] as const;
      });
      const p = crownPoints(id);
      expect(p.length / 3).toBeGreaterThan(100);
      for (let i = 0; i < p.length; i += 3) {
        // None on the trunk below the crown, none far outside the model.
        expect(p[i + 1]).toBeGreaterThan(4);
        for (let j = 0; j < 3; j++) {
          expect(p[i + j]).toBeGreaterThan(box[j]![0] - FESTOON.off - 0.01);
          expect(p[i + j]).toBeLessThan(box[j]![1] + FESTOON.off + 0.01);
        }
        for (let k = i + 3; k < p.length; k += 3)
          expect(
            Math.hypot(p[i]! - p[k]!, p[i + 1]! - p[k + 1]!, p[i + 2]! - p[k + 2]!),
          ).toBeGreaterThan(FESTOON.gap - 0.01);
      }
    }
  });

  it('stand clear of the leaves, or they would sink into them', () => {
    const m = buildModel(MODEL_SPECS['tree-oak']!);
    const v = (i: number) => new Vector3().fromArray(m.position, 3 * i);
    const faces = Array.from(
      { length: m.triangles },
      (_, t) => new Triangle(v(3 * t), v(3 * t + 1), v(3 * t + 2)),
    );
    const p = crownPoints('tree-oak');
    const [at, near] = [new Vector3(), new Vector3()];
    const clear = Array.from({ length: p.length / 3 }, (_, i) => {
      at.fromArray(p, 3 * i);
      return Math.min(...faces.map((f) => f.closestPointToPoint(at, near).distanceTo(at)));
    }).sort((a, b) => a - b);
    expect(clear[Math.floor(clear.length / 4)]).toBeGreaterThan(0.6 * FESTOON.off);
    expect(clear[clear.length - 1]).toBeLessThan(1.1 * FESTOON.off);
  });

  it('are held to a number a town can draw, spread over all its trees', () => {
    const many = Array.from({ length: 900 }, (_, i) => ({
      ...props.find((p) => p.part.startsWith('tree:'))!,
      seed: i * 7919,
      scale: 1,
      x: 20 * i,
    }));
    const lights = crownLights(pack, many);
    expect(lights.length).toBeLessThan(1.05 * FESTOON.most);
    expect(new Set(lights.map((l) => Math.round(l.x / 20))).size).toBeGreaterThan(600);
  });

  it('hang in most trees of the pack’s villages, in every color, and in no other pack’s', () => {
    const lights = crownLights(pack, props);
    const trees = props.filter((p) => p.part.startsWith('tree:'));
    const lit = trees.filter((t) =>
      lights.some((l) => Math.hypot(l.x - t.x, l.y - t.y) < 2 && l.z > t.z + 3 * t.scale),
    );
    expect(lit.length).toBeGreaterThan(0.6 * trees.length);
    expect(new Set(lights.map((l) => key(l.color))).size).toBe(pack.festoon!.colors.length);
    for (const l of lights)
      expect(Math.min(...trees.map((t) => Math.hypot(l.x - t.x, l.y - t.y)))).toBeLessThan(8);
    for (const other of Object.values(PACKS))
      if (other !== pack) expect(crownLights(other, props)).toEqual([]);
  });
});

describe('the small lights in the temple’s trees (WP-2.280)', () => {
  const town = place('town', 1500, valley());
  const { houses } = growSettlement(town.input, town.patch, 7, pack).grown;
  const temple = houses.find((h) => h.type === 'temple')!;

  it('hang over its roof, round the sky and not in it, in every color', () => {
    const lights = houseLights(pack, houses);
    expect(lights.length).toBeGreaterThan(60);
    expect(new Set(lights.map((l) => key(l.color))).size).toBe(pack.festoon!.colors.length);
    for (const l of lights) {
      const far = Math.hypot(l.x - temple.x, l.y - temple.y);
      expect(far).toBeGreaterThan(2);
      expect(far).toBeLessThan(8);
      expect(l.z - temple.floorZ).toBeGreaterThan(9);
    }
  });

  it('hang on the forest’s leaves, which ring the open roof and leave the sky free (WP-2.311)', () => {
    const leaves = leavesOf(pack, temple);
    expect(leaves).toHaveLength(48);
    for (const m of leaves) {
      const far = Math.hypot(m.x - temple.x, m.y - temple.y);
      // A card reaches a little out of its mass; the sign stands under the sky.
      expect(far - 1.12 * m.radius).toBeGreaterThan(1.9);
      expect(m.z - m.half - temple.floorZ).toBeGreaterThan(9);
    }
    for (const l of houseLights(pack, [temple])) {
      // Out of a mass's skin, which is flatter below; it may graze a neighbor's.
      const off = leaves.map((m) => {
        const tall = m.half * (l.z < m.z ? MASS_UNDER[m.kind] : 1);
        return Math.hypot((l.x - m.x) / m.radius, (l.y - m.y) / m.radius, (l.z - m.z) / tall) - 1;
      });
      expect(Math.min(...off)).toBeGreaterThan(-0.02);
      expect(Math.min(...off)).toBeLessThan(0.4);
    }
  });

  it('are lost with the leaves to a fire', () => {
    expect(leavesOf(pack, { ...temple, state: 'burnt' })).toEqual([]);
    expect(houses.filter((h) => h !== temple).flatMap((h) => leavesOf(pack, h))).toEqual([]);
  });

  it('are out where nobody lives, and hang on no other pack’s temple', () => {
    expect(houseLights(pack, [{ ...temple, state: 'burnt' }])).toEqual([]);
    expect(houseLights(PACKS['medieval-north']!, [temple])).toEqual([]);
  });
});
