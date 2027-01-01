/**
 * The longhouses of the north (WP-2.250, D-1437), built from the kit of `medieval-north` with six
 * parts of their own: low walls that run in a curve, a ridge that is highest in its middle, smoke
 * from the ridge and no chimney, and doors a body can go up to although the eaves are low.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { rng } from '../src/core/rng';
import { Vec3d } from '../src/core/vec3d';
import { kitUrl } from '../src/render/common/kit/kitFiles';
import { parseKit } from '../src/render/common/kit/kitGlb';
import { KinematicBody } from '../src/world/body';
import { localFrame } from '../src/world/edits/frame';
import { RockKind } from '../src/world/geology/rocks';
import { inBlock, ObstacleField, solidBox } from '../src/world/query';
import type { ObstacleSource } from '../src/world/query';
import { ROOM_LIGHTS } from '../src/render/world/city/roomLight';
import { growSettlement } from '../src/world/settlements/grown';
import { composeHouse } from '../src/world/settlements/grown/compose';
import { meshHouse } from '../src/world/settlements/grown/composeMesh';
import type { HouseBuild } from '../src/world/settlements/grown/composeTypes';
import { kitOf, packForStyle, PACKS } from '../src/world/settlements/grown/packs';
import { buildSolids, houseSolids } from '../src/world/settlements/grown/solids';
import type { House, HouseState, HouseType } from '../src/world/settlements/grown/types';
import { validatePack } from '../src/world/settlements/grown/validate';
import { bowAt, rotate, warpPoint, warpRigid } from '../src/world/settlements/grown/warp';
import { REGION_KITS } from '../src/world/settlements/regionKits';
import { checkPlan } from '../tools/grownChecks';
import { sampleHouse } from '../tools/grownHouseSamples';
import { recorded } from './grownSites';

const pack = PACKS['norse-longhouses']!;
const kit = kitOf(pack)!;
const bytes = readFileSync(fileURLToPath(kitUrl('medieval-north')!));
const glb = parseKit(
  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
);
const TYPES = Object.keys(pack.houses) as HouseType[];
const LOW: HouseType[] = ['farmhouse', 'cottage'];
const compose = (h: House, m: typeof kit | null = kit) =>
  composeHouse(h, pack, m, RockKind.Granite);
const geometry = (part: string, lod: number) => glb.get(part)?.lods[lod] ?? null;

function anyHouse(type: HouseType, n: number): House {
  const r = rng(n, `norse/${type}`);
  const states: HouseState[] = ['new', 'patched', 'scorched', 'burnt', 'abandoned', 'ruined'];
  return sampleHouse(pack, type, n, {
    slope: r.chance(0.5) ? r.range(0, 4) : 0,
    state: r.chance(0.6) ? 'sound' : states[r.int(states.length)]!,
    party: [r.chance(0.2), r.chance(0.2)],
  });
}

describe('the pack of longhouses', () => {
  it('is whole, on the kit of the north, and only a people’s own word chooses it', () => {
    expect(validatePack(pack, kit)).toEqual([]);
    expect(pack.kit).toBe('medieval-north');
    expect(TYPES.sort()).toEqual(Object.keys(PACKS['medieval-north']!.houses).sort());
    for (let s = -1; s < 40; s++) expect(packForStyle(s as never)?.id).not.toBe('norse-longhouses');
    expect(REGION_KITS.some((k) => (k.pack as string) === 'norse-longhouses')).toBe(false);
  });

  it('keeps what is its own from the other packs', () => {
    for (const p of Object.values(PACKS)) {
      if (p === pack) continue;
      expect([p.warp.bow, p.warp.rise], p.id).toEqual([undefined, undefined]);
      for (const r of Object.values(p.houses))
        expect([r.vents, r.entry]).toEqual([undefined, undefined]);
      for (const r of Object.values(p.roofs)) expect(r?.barge, p.id).toBeUndefined();
    }
  });

  it('composes the same twice, every number finite, with or without the kit', () => {
    for (const type of TYPES)
      for (let n = 0; n < 40; n++) {
        const h = anyHouse(type, n);
        const text = JSON.stringify(compose(h));
        expect(JSON.stringify(compose(h)) === text, `${type} ${n}`).toBe(true);
        expect(text.includes('null,null'), `${type} ${n}`).toBe(false);
        // A temple is one piece and its steps.
        if (type !== 'temple') expect(compose(h, null).parts.length).toBeGreaterThan(8);
      }
  });

  it('gets lighter with distance', () => {
    for (const type of TYPES)
      for (let n = 0; n < 3; n++) {
        const b = compose(sampleHouse(pack, type, n));
        const count = [0, 1, 2].map((lod) => meshHouse(b, geometry, lod, { kit }).index.length / 3);
        expect(count[1]!, type).toBeLessThan(count[0]! * 0.5);
        expect(count[2]!, type).toBeLessThan(500);
        expect(count[2]!, type).toBeGreaterThan(20);
      }
  });
});

describe('a village of longhouses', () => {
  it('grows on a recorded place, its houses apart, dry and reached, its farms long', () => {
    const s = recorded(386);
    const plan = growSettlement(s.input, s.patch, s.seed, pack);
    const found = checkPlan(plan, s.patch);
    expect([found.overlaps, found.onStreet, found.wet, found.unreached]).toEqual([0, 0, 0, 0]);
    const long = plan.grown.houses
      .filter((h) => h.type === 'farmhouse')
      .map((h) => 2 * Math.max(h.halfLength, h.halfWidth));
    expect(long.length).toBeGreaterThan(8);
    expect(long.reduce((a, b) => a + b, 0) / long.length).toBeGreaterThan(16);
  });
});

describe('a longhouse', () => {
  it('smokes from its ridge and has no chimney', () => {
    for (const type of TYPES)
      for (let n = 0; n < 24; n++) {
        const b = compose(sampleHouse(pack, type, n));
        const why = `${type} ${n}`;
        expect(
          b.parts.some((p) => p.part.startsWith('chimney')),
          why,
        ).toBe(false);
        const vents = b.parts.filter((p) => p.part === 'smoke-hood').length;
        const [lo, hi] = pack.houses[type]!.vents ?? [0, 0];
        expect(vents, why).toBeGreaterThanOrEqual(lo);
        expect(vents, why).toBeLessThanOrEqual(hi);
        if (!vents) continue;
        expect(b.smokes.length, why).toBe(vents);
        for (const s of b.smokes) {
          expect(s[1], why).toBeGreaterThan(b.masses[0]!.top);
          expect(s[1], why).toBeLessThan(b.masses[0]!.top + 2.4);
        }
      }
    const empty = compose(sampleHouse(pack, 'farmhouse', 1, { state: 'abandoned' }));
    expect(empty.smokes).toEqual([]);
  });

  it('is 18 to 30 m long under a roof that comes down to the waist', () => {
    for (let n = 0; n < 40; n++) {
      const h = sampleHouse(pack, 'farmhouse', n);
      expect(h.halfLength * 2).toBeGreaterThanOrEqual(18);
      expect(h.halfLength * 2).toBeLessThanOrEqual(30);
    }
    for (const type of LOW)
      for (let n = 0; n < 12; n++) {
        const h = sampleHouse(pack, type, n);
        const m = meshHouse(compose(h), geometry, 2, { kit });
        const ground = h.frontZ! - h.floorZ;
        // The drip: the lowest that is drawn a half meter and more outside the long walls.
        let drip = Infinity;
        for (let i = 0; i < m.position.length; i += 3)
          if (m.position[i + 2]! < -h.halfWidth - 0.4)
            drip = Math.min(drip, m.position[i + 1]! - ground);
        expect(drip, `${type} ${n}`).toBeGreaterThan(0.5);
        expect(drip, `${type} ${n}`).toBeLessThan(1.25);
      }
  });

  it('bows its long walls, and its ridge is highest in the middle', () => {
    for (const type of [...LOW, 'hall', 'storehouse'] as HouseType[])
      for (let n = 0; n < 20; n++) {
        const h = sampleHouse(pack, type, n);
        const b = compose(h);
        const why = `${type} ${n}`;
        expect(b.warp.bow, why).toBeGreaterThan(0.1);
        expect(b.warp.bow, why).toBeLessThanOrEqual(pack.warp.bow![1]);
        const { mid, half, spanMid, top, ridge } = b.warp;
        const high = (a: number) =>
          ridge === 'x'
            ? warpPoint(b.warp, a, top, spanMid, [0, 0, 0])[1]
            : warpPoint(b.warp, spanMid, top, a, [0, 0, 0])[1];
        expect(high(mid), why).toBeGreaterThan(high(mid - half * 0.95) + 0.05);
        expect(high(mid), why).toBeGreaterThan(high(mid + half * 0.95) + 0.05);
      }
    // A house one goes into keeps its walls straight, as its room is.
    for (const type of ['inn', 'guildhall'] as const) {
      const b = compose(sampleHouse(pack, type, 2));
      expect(b.interior, type).toBeTruthy();
      expect(b.warp.bow, type).toBeUndefined();
    }
  });

  it('stops a body where its walls are drawn', () => {
    for (const type of TYPES)
      for (let n = 0; n < 16; n++) {
        const h = sampleHouse(pack, type, n);
        const b = compose(h);
        if (!b.warp.bow) continue;
        const { ridge, spanMid } = b.warp;
        const m = b.masses[0]!;
        const [lo, hi] = ridge === 'x' ? [m.x0, m.x1] : [m.z0, m.z1];
        const across = (ridge === 'x' ? m.z1 - m.z0 : m.x1 - m.x0) / 2;
        const block = buildSolids(b).filter((s) => s.what === 'building');
        for (let k = 0; k <= 20; k++) {
          const a = lo + 0.01 + ((hi - lo - 0.02) * k) / 20;
          const s = block.find((q) =>
            ridge === 'x' ? Math.abs(q.x - a) <= q.halfX : Math.abs(q.z - a) <= q.halfZ,
          )!;
          expect(s, `${type} ${n}: a gap at ${a}`).toBeDefined();
          const wide = ridge === 'x' ? s.halfZ : s.halfX;
          expect(Math.abs((ridge === 'x' ? s.z : s.x) - spanMid)).toBeLessThan(1e-9);
          expect(Math.abs(wide - across * bowAt(b.warp, a)), `${type} ${n}`).toBeLessThan(0.12);
        }
      }
  });

  it('leans its posts outside its walls, on the ground and under the eaves', () => {
    let all = 0;
    for (const type of TYPES)
      for (let n = 0; n < 10; n++) {
        const h = sampleHouse(pack, type, n);
        const posts = compose(h).parts.filter((p) => p.part === 'post-raking');
        if (!pack.houses[type]!.extras.includes('raking posts')) {
          expect(posts).toEqual([]);
          continue;
        }
        expect(posts.length, `${type} ${n}`).toBeGreaterThan(3);
        all += posts.length;
        for (const p of posts) expect(p.at[1]).toBeCloseTo(h.frontZ! - h.floorZ, 6);
      }
    expect(all).toBeGreaterThan(400);
  });

  it('has a wide door for the cattle in one gable', () => {
    let byres = 0;
    for (let n = 0; n < 30; n++) {
      const b = compose(sampleHouse(pack, 'farmhouse', n));
      const wide = b.doors.filter((d) => !d.main && d.width > 2);
      expect(wide.length).toBeLessThanOrEqual(1);
      if (!wide.length) continue;
      byres++;
      const [byre, main] = [wide[0]!, b.doors.find((d) => d.main)!];
      expect(Math.abs(byre.out[0])).toBe(1);
      // At the end away from the people's door.
      expect(byre.at[0] * main.at[0]).toBeLessThanOrEqual(0.5);
      expect(byre.height).toBeGreaterThan(1.9);
    }
    expect(byres).toBe(30);
  });
});

// ---- Its doors ----

const R = 1e6;
const c = new Vec3d(0.3, 0.4, 0.86).normalize();
const { east, north: up } = localFrame(c);
const dir = (x: number, y: number) =>
  c
    .clone()
    .addScaled(east, x / R)
    .addScaled(up, y / R)
    .normalize();
const SPEC = {
  height: 1.8,
  radius: 0.35,
  footprint: 0.12,
  step: 0.35,
  stepDown: 0.3,
  climb: (40 * Math.PI) / 180,
  probe: 0.3,
  stand: (46 * Math.PI) / 180,
  gravity: 24,
};

/** A body on level ground among a house's solids, walked from one point to the next. */
function walk(house: House, b: HouseBuild, spec: typeof SPEC, from: number[], ...way: number[][]) {
  const list = houseSolids(house, b).map((s) => {
    const at = dir(s.x, s.y);
    const long = dir(s.x + Math.cos(s.angle), s.y + Math.sin(s.angle))
      .sub(at)
      .normalize();
    return solidBox(s.what, s.cls, at, long, s.halfLength, s.halfWidth, s.base, s.top);
  });
  const build: ObstacleSource['build'] = (key, put) => {
    const mine = inBlock(key);
    for (const s of list) if (mine(s.at)) put(s);
    return true;
  };
  const field = new ObstacleField({ radius: R, sources: [{ version: () => 1, build }] });
  const spot = (p: number[]) => dir(house.x + p[0]!, house.y - p[1]!);
  const body = new KinematicBody(R, { height: () => house.frontZ! }, spec);
  body.obstacles = field;
  field.follow(body);
  body.place(spot(from));
  field.settle();
  let short = 0;
  let met = '';
  for (const to of way) {
    const goal = spot(to);
    for (let i = 0; i < 900; i++) {
      const left = goal.clone().sub(body.spot);
      const long = left.length() * R;
      if (long < 0.04) break;
      const step = body.step(left.scale(Math.min(1, 0.045 / long) * R), 1 / 60);
      if (step.contact) met = step.contact.what;
    }
    short = Math.max(short, goal.distanceTo(body.spot) * R);
  }
  return { short, met };
}

describe('the inn', () => {
  it('has tables down its length and room for the tallest between them', () => {
    for (let n = 0; n < 12; n++) {
      const h = sampleHouse(pack, 'inn', n);
      const b = compose(h);
      const spot = (what: string) => b.interior!.spots.find((s) => s.what === what)!.at;
      expect(b.interior!.spots.filter((s) => s.what === 'seat').length).toBeGreaterThanOrEqual(6);
      const [entry, bar] = [spot('entry'), spot('bar')];
      const near = bar[0] + 1.2 * Math.sign(entry[0] - bar[0]);
      const tall = { ...SPEC, height: 3.2, radius: 0.775 };
      // Between the hearth and the posts before the tables, to the bar, and round the fire.
      const fire = b.interior!.solids.find((s) => s.what === 'hearth')!;
      const post = b.interior!.solids.find((s) => s.what === 'post' && s.z > 0)!;
      const way = (fire.z + fire.halfZ + post.z - post.halfZ) / 2;
      const far = fire.x - Math.sign(bar[0] - fire.x) * (fire.halfX + 0.9);
      const door = [entry[0], h.halfWidth + 5];
      const back = 2 * fire.z - way;
      const round = [
        [entry[0], way],
        [near, way],
        [near, 0],
        [near, back],
        [far, back],
        [far, way],
        [near, way],
      ];
      const got = walk(h, b, tall, door, ...round);
      expect(got.short, `inn ${n}: ${got.met}`).toBeLessThan(0.15);
    }
  });
});

describe('the rooms of a longhouse', () => {
  const rooms = (['inn', 'guildhall'] as const).flatMap((type) =>
    [0, 1, 2, 3, 4, 5, 6, 7].map((n) => ({ type, n, h: sampleHouse(pack, type, n) })),
  );

  it('are of boards, with no lime, no leaded pane and no fireplace', () => {
    for (const { type, n, h } of rooms) {
      const { faces, boxes, unglazed } = compose(h).interior!;
      const why = `${type} ${n}`;
      expect([...faces, ...boxes].filter((f) => f.slot === 'plaster').length, why).toBe(0);
      expect(unglazed, why).toBe(true);
      expect(
        boxes.some((x) => /mantel|breast|jamb|fireback/.test(x.what)),
        why,
      ).toBe(false);
      expect(
        boxes.some((x) => x.what === 'window bar'),
        why,
      ).toBe(true);
    }
  });

  it('have a long hearth in the floor, with fire, light and smoke at the same place', () => {
    for (const { type, n, h } of rooms) {
      const b = compose(h);
      const why = `${type} ${n}`;
      const { fire, lights, solids, boxes, rooms: at } = b.interior!;
      const hearth = solids.find((s) => s.what === 'hearth')!;
      expect(hearth.halfX, why).toBeGreaterThan(1.5);
      expect(hearth.halfX, why).toBeGreaterThan(2 * hearth.halfZ);
      // In the middle of the floor, a way round it.
      const { min, max } = at[0]!;
      expect(Math.abs(hearth.z - (min[2] + max[2]) / 2), why).toBeLessThan(0.01);
      expect(hearth.x - hearth.halfX - min[0], why).toBeGreaterThan(1.55);
      expect(max[0] - hearth.x - hearth.halfX, why).toBeGreaterThan(1.55);
      const over = (p: readonly number[], slack: number) =>
        Math.abs(p[0]! - hearth.x) < hearth.halfX + slack &&
        Math.abs(p[2]! - hearth.z) < hearth.halfZ + slack;
      expect(over(fire!.at, 0), why).toBe(true);
      expect(((fire!.count - 1) * fire!.apart) / 2, why).toBeLessThan(hearth.halfX);
      // Each fire over embers of its own.
      expect(boxes.filter((x) => x.what === 'ember').length, why).toBe(fire!.count);
      const glow = lights.filter((l) => l.kind === 'hearth');
      expect(glow.length, why).toBe(2);
      for (const l of glow) expect(over(l.at, 0.2), why).toBe(true);
      expect(b.smokes.length, why).toBe(2);
      for (const s of b.smokes) expect(over(s, 0.4), why).toBe(true);
    }
  });

  it('light no more than the shader takes, and none in the north has such a fire', () => {
    for (const { type, n, h } of rooms) {
      const { lights } = compose(h).interior!;
      expect(lights.length, `${type} ${n}`).toBeLessThanOrEqual(ROOM_LIGHTS);
      const north = PACKS['medieval-north']!;
      const other = composeHouse(sampleHouse(north, type, n), north, kit, RockKind.Granite);
      expect([other.interior!.fire, other.interior!.unglazed]).toEqual([undefined, undefined]);
    }
  });
});

describe('the doors under low eaves', () => {
  it('are as high as elsewhere, with nothing drawn across them', () => {
    for (const type of TYPES)
      for (let n = 0; n < 8; n++) {
        const h = sampleHouse(pack, type, n);
        const b = compose(h);
        const m = meshHouse(b, geometry, 0, { kit });
        for (const d of b.doors) {
          const why = `${type} ${n}`;
          if (d.main) expect(d.height, why).toBeGreaterThanOrEqual(type === 'shed' ? 1.8 : 2.05);
          // The way to the door, clear of the leaf's own iron and of the steps' stone.
          const [hw, top] = [d.width / 2 - 0.1, Math.min(d.height - 0.15, 2.05)];
          let over = 0;
          for (let i = 0; i < m.position.length; i += 3) {
            const [dx, y, dz] = [
              m.position[i]! - d.at[0],
              m.position[i + 1]!,
              m.position[i + 2]! - d.at[2],
            ];
            const out = dx * d.out[0] + dz * d.out[2];
            const off = Math.abs(dx * d.out[2] - dz * d.out[0]);
            if (off < hw && out > 0.35 && out < 2 && y > 0.12 && y < top) over++;
          }
          expect(over, `${why}: drawn before a door`).toBe(0);
        }
      }
  });

  it('are reached by a body, and in the inn and the guild hall by the tallest', () => {
    const bad: string[] = [];
    for (const type of TYPES)
      for (let n = 0; n < 12; n++) {
        const h = sampleHouse(pack, type, n);
        const b = compose(h);
        const tall = { ...SPEC, height: 3.2, radius: 0.775 };
        for (const spec of b.interior ? [SPEC, tall] : [SPEC])
          for (const d of b.doors) {
            const way = b.interior ? -1.6 : spec.radius + 0.12;
            const to = (k: number) => [d.at[0] + d.out[0] * k, d.at[2] + d.out[2] * k];
            const got = walk(h, b, spec, to(5), to(way));
            if (got.short > 0.15)
              bad.push(
                `${type} ${n} (${spec.height} m): ${got.short.toFixed(2)} short, ${got.met}`,
              );
          }
      }
    expect(bad).toEqual([]);
  });

  it('stand upright with all that is in and on them, also what stands lower than the floor', () => {
    const over = new Set<string>();
    for (const type of TYPES)
      for (let n = 0; n < 8; n++) {
        const b = compose(sampleHouse(pack, type, n, { slope: (n % 2) * 0.8 }));
        for (const p of b.parts) {
          const was = rotate(p.turn, [0, 1, 0])[1];
          const is = rotate(warpRigid(b.warp, p.at, p.turn, p.about).turn, [0, 1, 0])[1];
          if (Math.abs(is - was) > 0.3) over.add(`${type}: ${p.part}`);
        }
        // Smoke leaves over the eaves, a forge's too (Niklas in Freksholm, 2026-12-30).
        for (const q of b.smokes) if (q[1] < b.masses[0]!.y1) over.add(`${type}: smoke`);
      }
    expect([...over]).toEqual([]);
  });
});
