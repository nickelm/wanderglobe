/**
 * The bell tower on a large town's guild hall (WP-2.251, D-1434): every building style has one, it
 * stands clear of what else is on the roof, its bell and banners are there, and it is seen from afar.
 */
import { describe, expect, it } from 'vitest';
import earth from '../src/data/settlements/earthen-courts.kit.json';
import north from '../src/data/settlements/medieval-north.kit.json';
import raised from '../src/data/settlements/raised-timber.kit.json';
import { SLOT_INDEX } from '../src/render/common/kit/kitGlb';
import { BANNERS } from '../src/render/world/city/dyes';
import { grammarModeler } from '../src/render/world/city/grownLayer';
import type { KitLibrary } from '../src/render/world/city/kitProps';
import { RockKind } from '../src/world/geology/rocks';
import { composeHouse } from '../src/world/settlements/grown/compose';
import { houseBoxes } from '../src/world/settlements/grown/composeMesh';
import { FAR } from '../src/world/settlements/grown/composeTypes';
import type { KitManifest } from '../src/world/settlements/grown/kitManifest';
import { PACKS } from '../src/world/settlements/grown/packs';
import { sampleHouse } from '../tools/grownHouseSamples';

const KITS = {
  'medieval-north': north,
  'norse-longhouses': north,
  'celtic-greens': north,
  'earthen-courts': earth,
  'raised-timber': raised,
} as const;
const SEEDS = Array.from({ length: 24 }, (_, i) => i);
const hall = (id: keyof typeof KITS, seed: number, o: Parameters<typeof sampleHouse>[3] = {}) => {
  const p = PACKS[id]!;
  const house = sampleHouse(p, 'guildhall', seed, { slope: 0, tower: true, ...o });
  return {
    house,
    b: composeHouse(house, p, KITS[id] as unknown as KitManifest, RockKind.Granite),
  };
};

describe.each(Object.keys(KITS) as (keyof typeof KITS)[])('the bell tower of %s', (id) => {
  it('is asked for in towns of four thousand people and more', () => {
    expect(PACKS[id]!.houses.guildhall!.tower).toBe(4000);
  });

  it('stands on every hall, over its roof, with a bell and four banners', () => {
    for (const seed of SEEDS) {
      const { b } = hall(id, seed);
      const t = b.tower!;
      expect(t, `seed ${seed}`).toBeDefined();
      const main = b.masses[0]!;
      expect(t.top / main.top).toBeGreaterThan(1.7);
      expect(t.eaves).toBeGreaterThan(main.top + 1.5);
      // Within the hall's own walls, so that it takes no ground of the plan's.
      expect(t.x - t.half).toBeGreaterThan(main.x0);
      expect(t.x + t.half).toBeLessThan(main.x1);
      expect(t.z - t.half).toBeGreaterThan(main.z0);
      expect(t.z + t.half).toBeLessThan(main.z1);
      // Nothing of it hangs into the room under the roof.
      const room = b.interior?.rooms[0];
      if (room) expect(t.foot).toBeGreaterThan(room.max[1] + 0.05);
      for (const what of ['bell', 'banner'])
        expect(b.boxes.some((x) => x.what === what && x.lods & FAR)).toBe(true);
      const banners = b.parts.filter((p) => p.part.startsWith('guild-banner') && p.at[1] > main.top); // prettier-ignore
      expect(banners.length).toBeGreaterThanOrEqual(4);
      for (const p of b.parts.filter((q) => /^chimney|vent|lantern-ridge/.test(q.part)))
        if (p.at[1] > main.y1 - 0.5)
          expect(Math.max(Math.abs(p.at[0] - t.x), Math.abs(p.at[2] - t.z))).toBeGreaterThan(
            t.half + 0.5,
          );
    }
  });

  it('flies the settlement’s color at every distance', () => {
    const { house } = hall(id, 3);
    const library = {
      boxes: () => undefined,
      geometryOf: () => undefined,
    } as unknown as KitLibrary;
    for (const flag of [BANNERS.blue, BANNERS.linen]) {
      const shape = grammarModeler(KITS[id] as unknown as KitManifest)(house, {
        pack: PACKS[id]!,
        stone: RockKind.Granite,
        year: 1000,
        kit: library,
        flag,
      });
      const want = [1, 3, 5].map((k) => parseInt(flag.slice(k, k + 2), 16));
      for (const level of [0, 1, 2] as const) {
        let seen = 0;
        for (const m of shape.shell(level))
          m.slot.forEach((s, i) => {
            if (s !== SLOT_INDEX.leaf || !m.tint) return;
            seen++;
            expect([...m.tint.slice(i * 3, i * 3 + 3)]).toEqual(want);
          });
        if (level === 2) expect(seen).toBeGreaterThan(0);
      }
      expect(shape.colors.leaf).toBe(flag);
    }
  });

  it('is one more block among the far boxes, and falls with its hall', () => {
    const { house, b } = hall(id, 3);
    expect(houseBoxes(house, b).length).toBe(b.masses.length + 1);
    expect(hall(id, 3, { tower: false }).b.tower).toBeUndefined();
    expect(hall(id, 3, { state: 'ruined' }).b.tower).toBeUndefined();
  });
});
