/**
 * The temple (P-077, WP-2.238): a house the kit holds whole, with a room open to the sky, the sign
 * of what a town's people hold to in its middle, and two healers.
 */
import { describe, expect, it } from 'vitest';
import { grammarModeler } from '../src/render/world/city/grownLayer';
import type { KitLibrary } from '../src/render/world/city/kitProps';
import { litRoomOf, sheltersOf, type Shelter } from '../src/render/world/city/roomLight';
import { RockKind } from '../src/world/geology/rocks';
import { solidsOf } from '../src/world/obstacles/grownSolids';
import { composeHouse } from '../src/world/settlements/grown/compose';
import { INSIDE, meshHouse } from '../src/world/settlements/grown/composeMesh';
import { FAR } from '../src/world/settlements/grown/composeTypes';
import { pointInPoly } from '../src/world/settlements/geom';
import { growSettlement } from '../src/world/settlements/grown';
import { believe, burning, middleOf } from '../src/world/settlements/grown/composeWhole';
import { kitOf, PACKS } from '../src/world/settlements/grown/packs';
import { hasRoom } from '../src/world/settlements/grown/stylePack';
import { overSolid } from '../src/world/settlements/grown/solids';
import {
  ASPECTS,
  STANCES,
  type GrownPlan,
  type House,
  type TempleSign,
} from '../src/world/settlements/grown/types';
import { sampleHouse } from '../tools/grownHouseSamples';
import { walkRoom } from '../tools/grownRoomWalk';
import { place, plain } from './grownSites';

const WITH = [
  'medieval-north',
  'norse-longhouses',
  'celtic-greens',
  'earthen-courts',
  'raised-timber',
] as const;
/** Each kit by one of its packs: the signs are in all of them. */
const KITS = ['medieval-north', 'earthen-courts', 'raised-timber'] as const;
/** The largest people of the game. */
const TROLL = { height: 3.2, radius: 0.773 };
const SIGNS: (TempleSign | undefined)[] = [
  undefined,
  ...ASPECTS.flatMap((aspect) => STANCES.map((stance) => ({ aspect, stance }))),
];
const temple = (id: string, sign?: TempleSign, o: Partial<House> = {}, slope = 0) => {
  const p = PACKS[id]!;
  const house = { ...sampleHouse(p, 'temple', 3, { slope }), ...o, ...(sign ? { sign } : {}) };
  return { house, b: composeHouse(house, p, kitOf(p), RockKind.Granite) };
};

describe('what stands in the middle', () => {
  it('is a hearth until somebody says, and a part the kit has for every faith', () => {
    expect(middleOf(undefined)).toEqual(['sign-hearth']);
    for (const pack of KITS) {
      const { parts } = kitOf(PACKS[pack]!)!;
      for (const s of SIGNS) for (const id of middleOf(s)) expect(Object.keys(parts)).toContain(id);
    }
    expect(new Set(SIGNS.map((s) => middleOf(s).join())).size).toBe(1 + 2 * ASPECTS.length + 1);
  });

  it('burns, and smokes, where it is a fire', () => {
    for (const s of SIGNS) {
      const { b } = temple('medieval-north', s);
      const fire = !s || (s.aspect === 'fire' && s.stance !== 'shun');
      expect(burning(s)).toBe(fire);
      expect(!!b.interior!.fire).toBe(fire);
      expect(b.smokes).toHaveLength(fire ? 1 : 0);
      expect(b.interior!.lights.length).toBeGreaterThan(0);
    }
  });
});

describe.each(WITH)('the temple of %s', (id) => {
  const pack = PACKS[id]!;

  it('is asked for in every place of a thousand people and more', () => {
    const s = pack.layout.services.find((q) => q.type === 'temple')!;
    expect(s.from).toBe(1000);
    expect(hasRoom(pack.houses.temple)).toBe(true);
    expect(hasRoom(pack.houses.cottage)).toBe(false);
  });

  it('has a door that stands open, a way in, and two healers on free floor, whatever it holds to', () => {
    for (const sign of SIGNS) {
      const { b } = temple(id, sign);
      expect(b.doors).toHaveLength(1);
      expect(b.doors[0]!.open).toBe(true);
      const { spots, solids } = b.interior!;
      expect(spots.filter((q) => q.what === 'healer')).toHaveLength(2);
      const stopped = [...solids, ...b.outside].filter((s) => s.cls !== 'floor');
      for (const q of spots)
        for (const s of stopped) {
          if (s.top < q.at[1] + 0.3 || s.base > q.at[1] + 1.8) continue;
          expect(overSolid(s, q.at[0], q.at[2], 0.3), `${q.what} in ${s.what}`).toBe(false);
        }
    }
  });

  it.each([0, 2.2])('is walked through by a man and by a troll, on a slope of %i m', (slope) => {
    for (const sign of SIGNS) {
      const { house, b } = temple(id, sign, { angle: 0.8 }, slope);
      expect(walkRoom(house, b).has('healer')).toBe(true);
      if (slope === 0) expect(walkRoom(house, b, TROLL).has('healer')).toBe(true);
    }
  });

  it('has two lanterns at its porch, and none once it burned', () => {
    expect(temple(id).b.lamps).toHaveLength(2);
    expect(temple(id, undefined, { state: 'burnt' }).b.lamps).toHaveLength(0);
  });

  it('marks its room as inside, its flames as flames, and is seen from afar as itself', () => {
    const { b } = temple(id);
    const none = () => undefined;
    const mesh = meshHouse(b, none, 0, { interior: true });
    expect(mesh.inside!.some((v) => v === INSIDE.flame)).toBe(true);
    expect(mesh.inside!.some((v) => v === INSIDE.none)).toBe(true);
    expect(b.parts.some((p) => p.lods & FAR)).toBe(true);
  });

  it('shows its room through the open door from across the market, not from afar', () => {
    const { house } = temple(id);
    const shape = grammarModeler(kitOf(pack))(house, {
      pack,
      stone: RockKind.Granite,
      year: 1000,
      kit: { geometryOf: () => undefined } as unknown as KitLibrary,
      flag: '#888888',
    });
    const roomAt = (level: 0 | 1 | 2) =>
      [...shape.shell(level)].some((m) => m.inside?.some((v) => v === INSIDE.room));
    expect([0, 1, 2].map((level) => roomAt(level as 0 | 1 | 2))).toEqual([true, true, false]);
  });

  it('is lit through its roof, and rain falls through the opening alone', () => {
    const { b } = temple(id);
    const room = litRoomOf(b)!;
    // A hall without walls is lit whole, its shell too.
    expect(room.marked).toBe(!b.interior!.airy);
    const { min, max } = room.rooms[0]!;
    const { open, cut = [0, 0, 1] } = b.interior!;
    const shelters = sheltersOf(b);
    expect(shelters.length).toBeLessThanOrEqual(9);
    const dry = (x: number, z: number) => shelters.some((s) => within(s, x, z));
    for (let x = min[0]; x <= max[0]; x += 0.31)
      for (let z = min[2]; z <= max[2]; z += 0.37) {
        const [ax, az] = [Math.abs(x), Math.abs(z)];
        if (cut[0] * ax + cut[1] * az > cut[2]) continue;
        // An eight-sided house has an eight-sided opening.
        const round = Math.abs(cut[0] - cut[1]) < 1e-3 ? (ax + az) * Math.SQRT1_2 : 0;
        if (ax < open!.x * 0.8 && az < open!.z * 0.8 && round < open!.z * 0.95)
          expect(dry(x, z), `${x} ${z}`).toBe(false);
        else if (ax > open!.x * 1.15 || az > open!.z * 1.15)
          expect(dry(x, z), `${x} ${z}`).toBe(true);
      }
  });
});

describe('the ground before its door', () => {
  it.each(WITH)('is open, and nothing stands in the way (%s)', (id) => {
    for (const seed of [7, 8, 9]) {
      const site = place('town', 1500, plain());
      const { houses, doors, props } = growSettlement(
        site.input,
        site.patch,
        seed,
        PACKS[id]!,
      ).grown;
      const door = doors.find((d) => houses[d.house]!.type === 'temple' && d.main)!;
      for (const q of props) {
        const [dx, dy] = [q.x - door.x, q.y - door.y];
        const out = dx * door.outX + dy * door.outY;
        const side = Math.abs(dx * door.outY - dy * door.outX);
        if (q.solid && out > 0 && out < 8) expect(side, `${q.part} at ${out} m`).toBeGreaterThan(2);
      }
    }
  });
});

describe('the ground beside it', () => {
  it('has no wall standing loose, as a house in an earthen row has one', () => {
    for (const seed of [7, 8, 9, 10]) {
      const site = place('town', 1500, plain());
      const pack = PACKS['earthen-courts']!;
      const { houses, plots, props } = growSettlement(site.input, site.patch, seed, pack).grown;
      const plot = plots[houses.find((h) => h.type === 'temple')!.plot]!;
      const own = props.filter(
        (q) => q.part === 'yard-wall' && pointInPoly(q.x, q.y, plot.polygon),
      );
      expect(own, `seed ${seed}`).toEqual([]);
    }
  });
});

describe('a town’s faith', () => {
  it('changes its temple and nothing else, and what a body meets in it', () => {
    const site = place('town', 1500, plain());
    const plan = growSettlement(site.input, site.patch, 7, PACKS['medieval-north']!);
    const k = plan.grown.houses.findIndex((h) => h.type === 'temple');
    const before: GrownPlan = structuredClone(plan);
    const first = solidsOf(plan, k);
    expect(solidsOf(plan, k)).toBe(first);
    expect(believe(plan, { aspect: 'ice', stance: 'ward' })).toBe(true);
    expect(believe(plan, { aspect: 'ice', stance: 'ward' })).toBe(false);
    const then = solidsOf(plan, k);
    expect(then).not.toEqual(first);
    expect(solidsOf(plan, k)).toBe(then);
    expect(believe(plan, null)).toBe(true);
    expect(plan).toEqual(before);
    expect(solidsOf(plan, k)).toEqual(first);
  });
});

function within({ min, max, turn = 0 }: Shelter, x: number, z: number): boolean {
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  // Back from the turned frame: (x, z) = (p·c + q·s, q·c − p·s).
  const [p, q] = [x * c - z * s, x * s + z * c];
  return p >= min[0] && p <= max[0] && q >= min[2] && q <= max[2];
}
