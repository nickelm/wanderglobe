/**
 * The inside of the enterable houses as the renderer takes it (WP-2.226): no rain or snow lies on
 * or falls in a room or an earthen house's niche, every hearth has a fire's place, every room its
 * windows, and what closes the guild hall's stair stands where a body stops.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import earthJson from '../src/data/settlements/earthen-courts.kit.json';
import northJson from '../src/data/settlements/medieval-north.kit.json';
import { along, CellWriter, PANE, planBasis, planPoint } from '../src/render/common/kit/cellMesh';
import { kitUrl } from '../src/render/common/kit/kitFiles';
import { parseKit, SLOT_INDEX } from '../src/render/common/kit/kitGlb';
import {
  flicker,
  lightAt,
  lightFall,
  litRoomOf,
  placeIn,
  ROOM_LIGHTS,
  ROOM_LOOK,
  sheltersOf,
} from '../src/render/world/city/roomLight';
import { PLANET_RADIUS } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { SettlementFrame } from '../src/world/settlements/frame';
import { RockKind } from '../src/world/geology/rocks';
import { composeHouse } from '../src/world/settlements/grown/compose';
import { INSIDE, meshHouse } from '../src/world/settlements/grown/composeMesh';
import type { HouseBuild, HouseSolid } from '../src/world/settlements/grown/composeTypes';
import type { KitManifest } from '../src/world/settlements/grown/kitManifest';
import { PACKS } from '../src/world/settlements/grown/packs';
import type { HouseType } from '../src/world/settlements/grown/types';
import { sampleHouse } from '../tools/grownHouseSamples';

const kits = {
  'medieval-north': northJson as unknown as KitManifest,
  'earthen-courts': earthJson as unknown as KitManifest,
};
type Pack = keyof typeof kits;
const build = (pack: Pack, type: HouseType, seed: number): HouseBuild => {
  const p = PACKS[pack]!;
  return composeHouse(sampleHouse(p, type, seed, { slope: 0 }), p, kits[pack], RockKind.Granite);
};
const glb = readFileSync(fileURLToPath(kitUrl('earthen-courts')!));
const earth = parseKit(
  glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength) as ArrayBuffer,
);
/** Every part as the plain box the grammar laid it out by. */
const boxes = () => undefined;
const SEEDS = [0, 1, 2, 3, 4, 5, 6, 7];
const ROOMS = (['inn', 'guildhall'] as const).flatMap((t) => SEEDS.map((n) => [t, n] as const));

describe('what is inside a house', () => {
  it.each(ROOMS)('is marked in the %s, and nothing outside it is (%i)', (type, seed) => {
    const b = build('medieval-north', type, seed);
    const without = meshHouse(b, boxes, 0, { interior: false });
    const mesh = meshHouse(b, boxes, 0, { interior: true });
    expect(without.inside).toBeUndefined();
    const n = without.slot.length;
    expect(mesh.slot.length).toBeGreaterThan(n);
    expect(mesh.inside!.subarray(0, n).every((v) => v === INSIDE.none)).toBe(true);
    expect(mesh.inside!.subarray(n).every((v) => v !== INSIDE.none)).toBe(true);
    // Flames are panes, and both flames and windows are there.
    const kinds = new Set<string>();
    for (let i = n; i < mesh.slot.length; i++) {
      const pane = mesh.slot[i] === SLOT_INDEX.pane;
      if (mesh.inside![i] === INSIDE.flame) expect(pane).toBe(true);
      if (pane) kinds.add(mesh.inside![i] === INSIDE.flame ? 'flame' : 'window');
    }
    expect([...kinds].sort()).toEqual(['flame', 'window']);
  });

  it('reaches the material as a sign in the normal’s fourth byte', () => {
    const mesh = meshHouse(build('medieval-north', 'guildhall', 1), boxes, 0, { interior: true });
    const w = new CellWriter();
    w.add(
      mesh,
      { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1], o: [0, 0, 0] },
      { colors: new Float32Array(64 * 3).fill(0.5), lit: 1, seed: 1 },
    );
    const { kitNormal } = w.finish();
    const seen = new Set<number>();
    for (let i = 0; i < mesh.slot.length; i++) {
      const v = kitNormal[i * 4 + 3]!;
      seen.add(v);
      expect(v < 0).toBe(mesh.inside![i] !== INSIDE.none);
    }
    for (const v of [PANE.none, PANE.inside, PANE.within, PANE.flame]) expect(seen).toContain(v);
  });

  it('holds the niches of the earthen houses', () => {
    let found = 0;
    const p = PACKS['earthen-courts']!;
    for (const type of Object.keys(p.houses) as HouseType[])
      for (const seed of SEEDS) {
        const b = build('earthen-courts', type, seed);
        const mesh = meshHouse(b, (part, lod) => earth.get(part)?.lods[lod] ?? null, 0);
        const niches = b.niches?.length ?? 0;
        expect(sheltersOf(b)).toHaveLength(niches);
        if (!niches) continue;
        found++;
        for (const [k, q] of sheltersOf(b).entries()) {
          for (const c of [0, 1, 2]) expect(q.max[c]!).toBeGreaterThan(q.min[c]!);
          const f = b.footprint[b.niches![k]!.mass]!;
          expect(q.min[0]).toBeGreaterThanOrEqual(f[0]! - 0.01);
          expect(q.max[0]).toBeLessThanOrEqual(f[2]! + 0.01);
        }
        const marked = mesh.inside?.reduce((n, v) => n + Number(v > 0), 0) ?? 0;
        expect(marked).toBeGreaterThan(0);
        expect(marked).toBeLessThan(mesh.slot.length / 2);
      }
    expect(found).toBeGreaterThan(0);
  });
});

describe('a room as it is lit', () => {
  it.each(ROOMS)('has a hearth and windows in its walls: the %s (%i)', (type, seed) => {
    const b = build('medieval-north', type, seed);
    const room = litRoomOf(b)!;
    const box = room.rooms[0]!;
    expect(room.lights.filter((l) => l.kind === 'hearth')).toHaveLength(1);
    // Each window is a pane on a long wall or at an end.
    const panes = b.interior!.faces.filter((f) => f.slot === 'pane' && f.points.length === 12);
    expect(panes.length).toBeGreaterThan(3);
    for (const { points: p } of panes) {
      const [x, y, z] = [0, 1, 2].map((k) => (p[k]! + p[k + 3]! + p[k + 6]! + p[k + 9]!) / 4);
      const past = Math.max(
        Math.max(box.min[0] - x!, x! - box.max[0]),
        Math.max(box.min[2] - z!, z! - box.max[2]),
      );
      expect(Math.abs(past)).toBeLessThan(0.1);
      expect(y).toBeGreaterThan(0.4);
      expect(y).toBeLessThan(box.max[1]);
    }
  });

  it('is placed as its mesh is, high up too', () => {
    const p = PACKS['medieval-north']!;
    const house = { ...sampleHouse(p, 'inn', 2, { slope: 0 }), x: -80, y: 430, angle: 1.9 };
    const frame = new SettlementFrame([0.3, -0.4, 0.8], PLANET_RADIUS);
    for (const floorZ of [2, 3000]) {
      const at = { ...house, floorZ };
      const eye = new Vec3d(...planPoint(frame, house.x, house.y, floorZ));
      const place = placeIn(at, frame, eye);
      const b = planBasis(frame, house.x, house.y, floorZ, house.angle, [eye.x, eye.y, eye.z]);
      const [q, v] = [place(12, 3, -5), along(b, [12, 3, -5])];
      for (const k of [0, 1, 2]) expect(q[k]!).toBeCloseTo(b.o[k]! + v[k]!, 6);
      expect(Math.hypot(...place(12, 0, 0))).toBeCloseTo(12, 5);
    }
  });

  it('is lit by its flames alone at night: bright at a lamp, near dark away from it', () => {
    const at = (night: number, d: number): number => {
      const f = lightFall(night);
      return (f.even + lightAt(1, d * d, { ...f, half2: f.half ** 2 })) * f.strength;
    };
    expect(at(1, 1)).toBeGreaterThan(at(0, 1));
    expect(at(1, 1) / at(1, 7)).toBeGreaterThan(15);
    expect(at(1, 7)).toBeLessThan(at(0, 7) / 2);
    expect(at(1, 40)).toBeLessThan(0.02);
  });

  it('flickers about its strength', () => {
    let sum = 0;
    for (let t = 0; t < 200; t += 0.05) {
      const f = flicker(t);
      expect(Math.abs(f - 1)).toBeLessThanOrEqual(ROOM_LOOK.flicker);
      sum += f * 0.05;
    }
    expect(sum / 200).toBeCloseTo(1, 1);
  });
});

describe('under the stair', () => {
  const UNDER = /^stair (boards|post|rail|door)$/;

  it.each(SEEDS.flatMap((seed) => [['guildhall', seed] as const, ['inn', seed] as const]))(
    'of the %s boards close its high end where a body stops (%i)',
    (type, seed) => {
      const { interior } = build('medieval-north', type, seed);
      const steps = interior!.solids.filter((s) => s.what === 'stair');
      const boards = interior!.boxes.find((x) => x.what === 'stair boards')!;
      expect(steps.length).toBeGreaterThan(10);
      const last = steps[steps.length - 1]!;
      // From the floor to the gallery's beams, over the stair's whole width.
      expect(boards.at[1] - boards.half[1]).toBeCloseTo(0);
      expect(boards.at[1] + boards.half[1]).toBeGreaterThan(last.top - 0.35);
      expect(boards.half[2]).toBeCloseTo(last.halfZ);
      // All of it within the last step's solid, which goes down to the floor.
      expect(last.base).toBeLessThan(0);
      for (const x of interior!.boxes.filter((q) => UNDER.test(q.what))) {
        expect(Math.abs(x.at[0] - last.x) + x.half[0]).toBeLessThan(last.halfX + 0.02);
        expect(Math.abs(x.at[2] - last.z) + x.half[2]).toBeLessThan(last.halfZ + 0.03);
      }
    },
  );
});

describe('the kitchen', () => {
  it.each(ROOMS)(
    'lies behind a wall of the %s, with a hearth and the cook’s place (%i)',
    (type, seed) => {
      const { interior } = build('medieval-north', type, seed);
      const { min, max } = interior!.rooms[0]!;
      const cook = interior!.spots.find((s) => s.what === 'cook')!;
      const parting = interior!.solids.filter((s) => s.what === 'wall' && s.halfX < 0.09);
      expect(parting.length).toBe(2);
      const deep = Math.min(...[min[0], max[0]].map((x) => Math.abs(parting[0]!.x - x)));
      expect(deep).toBeGreaterThan(3.5);
      // The way through is wide enough for the widest people, 1.55 m across.
      const [a, b] = parting.sort((p, q) => p.z - q.z) as [HouseSolid, HouseSolid];
      expect(b.z - b.halfZ - (a.z + a.halfZ)).toBeGreaterThan(1.9);
      const entry = interior!.spots.find((s) => s.what === 'entry')!;
      expect(Math.sign(cook.at[0] - a.x)).toBe(-Math.sign(entry.at[0] - a.x));
      expect(interior!.boxes.some((x) => x.what === 'coals')).toBe(true);
      expect(interior!.lights.length).toBeLessThanOrEqual(ROOM_LIGHTS);
    },
  );
});
