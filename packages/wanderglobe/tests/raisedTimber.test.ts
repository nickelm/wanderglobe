/**
 * The raised-timber kit and what the grammar builds with it (P-069, WP-2.212): the committed GLB
 * and its manifest are one build, houses compose the same twice, a body goes from the street up
 * the ladder or stair to the door and along the veranda, the ground under a house is open but for
 * its posts and what is kept there, and what is drawn is what stops it.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { rng } from '../src/core/rng';
import { Vec3d } from '../src/core/vec3d';
import raisedJson from '../src/data/settlements/raised-timber.kit.json';
import { kitUrl } from '../src/render/common/kit/kitFiles';
import { parseKit } from '../src/render/common/kit/kitGlb';
import { KinematicBody } from '../src/world/body';
import { localFrame } from '../src/world/edits/frame';
import { RockKind } from '../src/world/geology/rocks';
import { inBlock, ObstacleField, solidBox } from '../src/world/query';
import { composeHouse } from '../src/world/settlements/grown/compose';
import { meshHouse } from '../src/world/settlements/grown/composeMesh';
import type { HouseBuild } from '../src/world/settlements/grown/composeTypes';
import { EXPECTED_RAISED, partOf } from '../src/world/settlements/grown/grammarParts';
import type { KitManifest } from '../src/world/settlements/grown/kitManifest';
import { packForStyle, PACKS } from '../src/world/settlements/grown/packs';
import { buildSolids, houseSolids } from '../src/world/settlements/grown/solids';
import type { House, HouseState, HouseType } from '../src/world/settlements/grown/types';
import { validatePack } from '../src/world/settlements/grown/validate';
import { REGION_KITS } from '../src/world/settlements/regionKits';
import { sampleHouse } from '../tools/grownHouseSamples';

const pack = PACKS['raised-timber']!;
const kit = raisedJson as unknown as KitManifest;
const bytes = readFileSync(fileURLToPath(kitUrl('raised-timber')!));
const glb = parseKit(
  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
);
const TYPES = Object.keys(pack.houses) as HouseType[];
const compose = (h: House, m: KitManifest | null = kit) =>
  composeHouse(h, pack, m, RockKind.Granite);
const geometry = (part: string, lod: number) => glb.get(part)?.lods[lod] ?? null;

function anyHouse(type: HouseType, n: number): House {
  const r = rng(n, `raised/${type}`);
  const states: HouseState[] = ['new', 'patched', 'scorched', 'burnt', 'abandoned', 'ruined'];
  return sampleHouse(pack, type, n, {
    slope: r.chance(0.5) ? r.range(0, 4) : 0,
    state: r.chance(0.6) ? 'sound' : states[r.int(states.length)]!,
    party: [r.chance(0.2), r.chance(0.2)],
  });
}

describe('the raised-timber kit', () => {
  it('is one build with its manifest, and holds what the grammar lays', () => {
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(kit.sha256);
    expect([...glb.keys()].sort()).toEqual(Object.keys(kit.parts).sort());
    for (const [id, e] of Object.entries(EXPECTED_RAISED)) {
      const p = kit.parts[id];
      expect(p, id).toBeDefined();
      expect(p!.class, id).toBe(e.cls);
      if (/-bay$/.test(id)) expect(p!.size[0], id).toBeCloseTo(e.size[0], 3);
    }
    expect(bytes.length).toBeLessThan(1_500_000);
  });

  it('gets lighter from level to level, and nothing of it is gone from afar', () => {
    for (const [id, p] of Object.entries(kit.parts)) {
      const [a, b, c] = p.triangles;
      expect(b, id).toBeLessThan(a);
      expect(c, id).toBeLessThanOrEqual(b);
      expect(c, id).toBeGreaterThan(0);
    }
  });

  it('is a whole pack that no style and no region chooses yet', () => {
    expect(validatePack(pack)).toEqual([]);
    for (let s = -1; s < 40; s++) expect(packForStyle(s as never)?.id).not.toBe('raised-timber');
    expect(REGION_KITS.some((k) => (k.pack as string | null) === 'raised-timber')).toBe(false);
  });

  it('keeps red for the guild (D-1391)', () => {
    for (const type of TYPES)
      for (let n = 0; n < 30; n++) {
        const red = compose(sampleHouse(pack, type, n)).parts.some((p) =>
          p.part.startsWith('guild-'),
        );
        expect(red, `${type} ${n}`).toBe(type === 'guildhall');
      }
  });
});

describe('houses on posts', () => {
  it('compose the same twice, every number finite, with or without the kit', () => {
    for (const type of TYPES)
      for (let n = 0; n < 60; n++) {
        const h = anyHouse(type, n);
        const text = JSON.stringify(compose(h));
        expect(JSON.stringify(compose(h)) === text, `${type} ${n}`).toBe(true);
        expect(text.includes('null,null'), `${type} ${n}`).toBe(false);
        expect(compose(h, null).parts.length).toBeGreaterThan(8);
      }
  });

  it('get lighter with distance, and are roofs on posts and no boxes from afar', () => {
    for (const type of TYPES)
      for (let n = 0; n < 4; n++) {
        const b = compose(sampleHouse(pack, type, n));
        const count = [0, 1, 2].map((lod) => meshHouse(b, geometry, lod, { kit }).index.length / 3);
        expect(count[1]!, type).toBeLessThan(count[0]!);
        expect(count[2]!, type).toBeLessThan(count[1]!);
        expect(count[2]!, type).toBeLessThan(700);
        expect(count[2]!, type).toBeGreaterThan(40);
        expect(b.raised!.under).toBeLessThan(0);
      }
  });

  it('hang nothing over the lane lower than 2.4 m', () => {
    for (const type of TYPES)
      for (let n = 0; n < 30; n++) {
        const h = sampleHouse(pack, type, n);
        const ground = h.frontZ! - h.floorZ;
        for (const p of compose(h).parts)
          if (/^(sign-bracket|guild-banner)$/.test(p.part))
            expect(p.at[1] - ground, `${type} ${n} ${p.part}`).toBeGreaterThan(2.4);
      }
  });
});

// ---- A body in them ----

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

/** A body among a house's solids on level ground, and how it walks to a point of the build frame. */
function walker(house: House, b: HouseBuild, spec = SPEC, pace = 0.045) {
  const list = houseSolids(house, b).map((s) => {
    const at = dir(s.x, s.y);
    const long = dir(s.x + Math.cos(s.angle), s.y + Math.sin(s.angle))
      .sub(at)
      .normalize();
    return solidBox(s.what, s.cls, at, long, s.halfLength, s.halfWidth, s.base, s.top);
  });
  const field = new ObstacleField({
    radius: R,
    sources: [
      {
        version: () => 1,
        build: (key, put) => {
          const mine = inBlock(key);
          for (const s of list) if (mine(s.at)) put(s);
          return true;
        },
      },
    ],
  });
  const spot = (x: number, z: number) => dir(house.x + x, house.y - z);
  const body = new KinematicBody(R, { height: () => house.frontZ! }, spec);
  body.obstacles = field;
  field.follow(body);
  body.place(spot(0, house.halfWidth + 6));
  field.settle();
  /** Walks straight there; how far short it stopped, its height over the floor, what it met. */
  const go = (x: number, z: number) => {
    const to = spot(x, z);
    let met = '';
    for (let i = 0; i < 1200; i++) {
      const way = to.clone().sub(body.spot);
      const long = way.length() * R;
      if (long < 0.04) break;
      const step = body.step(way.scale(Math.min(1, pace / long) * R), 1 / 60);
      if (step.contact) met = step.contact.what;
    }
    return { short: to.distanceTo(body.spot) * R, y: body.height - house.floorZ, met };
  };
  const place = (x: number, z: number, y?: number) =>
    body.place(spot(x, z), y === undefined ? undefined : house.floorZ + y);
  return { go, place };
}

describe('a body at a house on posts', () => {
  it('walks up every ladder and stair to the veranda and the door, and down again', () => {
    const bad: string[] = [];
    let ways = 0;
    for (const type of TYPES)
      for (let n = 0; n < 24; n++) {
        const h = sampleHouse(pack, type, n);
        const b = compose(h);
        const door = b.doors.find((d) => d.main);
        for (const l of b.ladders ?? []) {
          ways++;
          for (const [probe, pace] of [
            [0.3, 0.03],
            [0.6, 0.1],
          ] as const) {
            const w = walker(h, b, { ...SPEC, probe }, pace);
            w.go(l.foot[0], l.foot[2] + 1);
            w.go(l.foot[0], l.foot[2]);
            w.go(l.landing[0], l.landing[2]);
            const on = w.go(l.terrace[0], l.terrace[2]);
            if (on.short > 0.1 || Math.abs(on.y) > 0.06)
              bad.push(`${type} ${n}: up ${on.short.toFixed(2)} at ${on.y.toFixed(2)} (${on.met})`);
            if (door) {
              const at = w.go(door.at[0] + door.out[0] * 0.5, door.at[2] + door.out[2] * 0.5);
              if (at.short > 0.15 || Math.abs(at.y) > (type === 'shed' ? 0.35 : 0.06))
                bad.push(`${type} ${n}: door ${at.short.toFixed(2)} (${at.met})`);
              w.go(l.terrace[0], l.terrace[2]);
            }
            w.go(l.landing[0], l.landing[2]);
            const down = w.go(l.foot[0], l.foot[2]);
            if (down.short > 0.1 || Math.abs(down.y - l.foot[1]) > 0.1)
              bad.push(`${type} ${n}: down ${down.short.toFixed(2)} at ${down.y.toFixed(2)}`);
          }
        }
      }
    expect(bad).toEqual([]);
    expect(ways).toBe(TYPES.length * 24);
  });

  it('is held on the veranda by its rail, and may leave one without by the edge', () => {
    let held = 0;
    for (const type of TYPES)
      for (let n = 0; n < 16; n++) {
        const h = sampleHouse(pack, type, n);
        const b = compose(h);
        const l = b.ladders![0]!;
        const rail = b.outside.filter(
          (s) => s.what === 'rail' && s.halfX > 0.8 && s.z > l.landing[2],
        );
        const at = rail.sort((p, q) => q.halfX - p.halfX)[0];
        if (!at) continue;
        const w = walker(h, b);
        w.place(at.x, at.z - 0.45, 0.02);
        const off = w.go(at.x, at.z + 3);
        expect(off.y, `${type} ${n}`).toBeGreaterThan(-0.1);
        held++;
      }
    expect(held).toBeGreaterThan(60);
  });

  it('goes under the floor between the posts, and is stopped by a post', () => {
    const bad: string[] = [];
    let [posts, low] = [0, 0];
    for (const type of TYPES)
      for (let n = 0; n < 16; n++) {
        const h = sampleHouse(pack, type, n);
        const b = compose(h);
        const ground = h.frontZ! - h.floorZ;
        // Under a lower floor nobody goes: its beams stop a head.
        if (ground > -2.3) {
          low++;
          if (ground > -0.5) continue;
          const w = walker(h, b);
          w.place(h.halfLength + 1.5, 0);
          if (w.go(0, 0).short < h.halfLength - 0.4) bad.push(`${type} ${n}: under a low floor`);
          continue;
        }
        // Every place under the floor a body can stand in, from the outside in steps of 0.2 m.
        const block = buildSolids(b).filter(
          (s) => s.cls !== 'floor' && s.top > ground + 0.35 && s.base < ground + 1.8,
        );
        expect(
          block.some((s) => s.what === 'building'),
          `${type} ${n}: a box under the floor`,
        ).toBe(false);
        const [ex, ez] = [h.halfLength + 1.2, h.halfWidth + 1.2];
        const free = (x: number, z: number) =>
          block.every((s) => {
            const dx = Math.max(0, Math.abs(x - s.x) - s.halfX);
            const dz = Math.max(0, Math.abs(z - s.z) - s.halfZ);
            return dx * dx + dz * dz > 0.36 ** 2;
          });
        const [ni, nj] = [Math.floor(ex / 0.2), Math.floor(ez / 0.2)];
        const seen = new Set<string>();
        const queue: [number, number][] = [];
        for (let i = -ni; i <= ni; i++)
          for (const j of [-nj, nj]) if (free(i * 0.2, j * 0.2)) queue.push([i, j]);
        for (const [i, j] of queue) seen.add(`${i},${j}`);
        for (const [i, j] of queue)
          for (const [di, dj] of [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ] as const) {
            const [a, c0] = [i + di, j + dj];
            if (Math.abs(a) > ni || Math.abs(c0) > nj || seen.has(`${a},${c0}`)) continue;
            if (!free(a * 0.2, c0 * 0.2)) continue;
            seen.add(`${a},${c0}`);
            queue.push([a, c0]);
          }
        let [open, all] = [0, 0];
        for (let i = -ni; i <= ni; i++)
          for (let j = -nj; j <= nj; j++) {
            if (Math.abs(i * 0.2) > h.halfLength || Math.abs(j * 0.2) > h.halfWidth) continue;
            all++;
            if (seen.has(`${i},${j}`)) open++;
          }
        if (open / all < 0.35) bad.push(`${type} ${n}: ${((100 * open) / all).toFixed(0)}% open`);
        const w = walker(h, b);
        const outer = b.outside.filter((q) => q.what === 'post' && q.base < ground);
        const met = outer.some((q) => {
          w.place(q.x, q.z + 0.7);
          return w.go(q.x, q.z - 0.1).met === 'post';
        });
        if (met) posts++;
        else bad.push(`${type} ${n}: no post stops it`);
      }
    expect(bad).toEqual([]);
    expect(posts + low).toBe(TYPES.length * 16);
    expect(posts).toBeGreaterThanOrEqual(9 * 16);
  });

  it('finds a fallen house without its door, its walls no box', () => {
    for (const type of ['farmhouse', 'cottage', 'inn'] as const)
      for (const state of ['burnt', 'ruined'] as const)
        for (let n = 0; n < 6; n++) {
          const h = sampleHouse(pack, type, n, { state });
          const b = compose(h);
          expect(b.fallen).toBe(true);
          expect(b.parts.some((p) => partOf(kit, p.part).id.startsWith('door-'))).toBe(false);
          expect(buildSolids(b).some((q) => q.what === 'building')).toBe(false);
        }
  });
});
