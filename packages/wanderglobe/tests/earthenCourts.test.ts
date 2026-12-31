/**
 * The earthen kit and what the grammar builds with it (P-069, WP-2.209): the committed GLB and its
 * manifest are one build, houses compose the same twice, walls close, a body goes from the street
 * through the gate to the doors and up the stair on to the terrace, what is drawn is what stops
 * it, and no level is heavier than the northern houses' own.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { rng } from '../src/core/rng';
import { Vec3d } from '../src/core/vec3d';
import earthJson from '../src/data/settlements/earthen-courts.kit.json';
import northJson from '../src/data/settlements/medieval-north.kit.json';
import { kitUrl } from '../src/render/common/kit/kitFiles';
import { KIT_SLOTS, parseKit } from '../src/render/common/kit/kitGlb';
import { isFlag } from '../src/render/world/city/dyes';
import { packPart } from '../src/render/world/city/kitProps';
import { KinematicBody } from '../src/world/body';
import { localFrame } from '../src/world/edits/frame';
import { RockKind } from '../src/world/geology/rocks';
import { inBlock, ObstacleField, solidBox } from '../src/world/query';
import { composeHouse } from '../src/world/settlements/grown/compose';
import { meshHouse, type HouseMesh } from '../src/world/settlements/grown/composeMesh';
import type { HouseBuild, HouseSolid } from '../src/world/settlements/grown/composeTypes';
import { EXPECTED_MASSIVE, partOf } from '../src/world/settlements/grown/grammarParts';
import type { KitManifest } from '../src/world/settlements/grown/kitManifest';
import { packForStyle, PACKS } from '../src/world/settlements/grown/packs';
import { buildSolids, houseSolids } from '../src/world/settlements/grown/solids';
import type { StylePack } from '../src/world/settlements/grown/stylePack';
import type { House, HouseState, HouseType } from '../src/world/settlements/grown/types';
import { validatePack } from '../src/world/settlements/grown/validate';
import { rotate } from '../src/world/settlements/grown/warp';
import { sampleHouse } from '../tools/grownHouseSamples';

const earth = PACKS['earthen-courts']!;
const north = PACKS['medieval-north']!;
const kit = earthJson as unknown as KitManifest;
const open = (id: string) => {
  const b = readFileSync(fileURLToPath(kitUrl(id)!));
  return {
    b,
    kit: parseKit(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer),
  };
};
const glb = open('earthen-courts');
const TYPES = Object.keys(earth.houses) as HouseType[];
const geometry = (k: typeof glb.kit) => (part: string, lod: number) =>
  k.get(part)?.lods[lod] ?? null;

const compose = (h: House, m: KitManifest | null = kit) =>
  composeHouse(h, earth, m, RockKind.Granite);
const meshed = (b: HouseBuild, lod: number): HouseMesh =>
  meshHouse(b, geometry(glb.kit), lod, { kit });

function anyHouse(type: HouseType, n: number): House {
  const r = rng(n, `earth/${type}`);
  const states: HouseState[] = ['new', 'patched', 'scorched', 'burnt', 'abandoned', 'ruined'];
  return sampleHouse(earth, type, n, {
    slope: r.chance(0.5) ? r.range(0, 4) : 0,
    state: r.chance(0.6) ? 'sound' : states[r.int(states.length)]!,
    party: [r.chance(0.2), r.chance(0.2)],
  });
}

describe('the earthen-courts kit', () => {
  it('is one build with its manifest, and holds what the grammar lays', () => {
    expect(createHash('sha256').update(glb.b).digest('hex')).toBe(kit.sha256);
    expect([...glb.kit.keys()].sort()).toEqual(Object.keys(kit.parts).sort());
    for (const [id, e] of Object.entries(EXPECTED_MASSIVE)) {
      const p = kit.parts[id];
      expect(p, id).toBeDefined();
      expect(p!.class, id).toBe(e.cls);
      if (/-(bay|half)$/.test(id)) expect(p!.size[0], id).toBeCloseTo(e.size[0], 3);
      if (e.opening) expect(p!.opening, id).toEqual(e.opening);
    }
  });

  it('gets lighter from level to level and is a fraction of the northern kit', () => {
    for (const [
      id,
      {
        triangles: [a, b, c],
      },
    ] of Object.entries(kit.parts)) {
      expect(b, id).toBeLessThan(a);
      expect(c, id).toBeLessThanOrEqual(b);
    }
    expect(glb.b.length).toBeLessThan(3_000_000);
  });

  it('is a whole pack that no style chooses yet', () => {
    expect(validatePack(earth)).toEqual([]);
    for (let s = -1; s < 40; s++) expect(packForStyle(s as never)?.id).not.toBe('earthen-courts');
  });
});

describe('earthen houses', () => {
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

  it('close their walls: the bays of a line meet end to end or at a corner', () => {
    for (const type of TYPES)
      for (let n = 0; n < 40; n++) {
        const b = compose(sampleHouse(earth, type, n));
        const lines = new Map<string, [number, number][]>();
        for (const p of b.parts) {
          if (!/^(wall|door|arcade|shop-front)-.*(bay|half)$/.test(p.part)) continue;
          const { info } = partOf(kit, p.part);
          const [out, ax] = [rotate(p.turn, [0, 0, 1]), rotate(p.turn, [1, 0, 0])];
          const face = p.at[0] * out[0] + p.at[2] * out[2];
          const s = p.at[0] * ax[0] + p.at[2] * ax[2];
          const half = (info.size[0] * p.scale[0]) / 2;
          const key = `${out.map((v) => Math.round(v))}/${face.toFixed(2)}/${p.at[1].toFixed(2)}`;
          lines.set(key, [...(lines.get(key) ?? []), [s - half, s + half]]);
        }
        for (const [key, spans] of lines) {
          spans.sort((p, q) => p[0] - q[0]);
          for (let i = 1; i < spans.length; i++) {
            const gap = spans[i]![0] - spans[i - 1]![1];
            // Another block's wall or a court lies between two pieces of one line.
            if (gap < 1.4) expect(Math.abs(gap), `${type} ${n} ${key}`).toBeLessThan(0.75);
            expect(gap, `${type} ${n} ${key} laps`).toBeGreaterThan(-0.01);
          }
        }
      }
  });

  it('have one way in from the street, a court with a gate among them', () => {
    let courts = 0;
    for (const type of TYPES)
      for (let n = 0; n < 40; n++) {
        const h = sampleHouse(earth, type, n);
        const b = compose(h);
        const main = b.doors.filter((d) => d.main);
        expect(main.length, `${type} ${n}`).toBe(1);
        expect(main[0]!.out[2], `${type} ${n}`).toBeCloseTo(1, 5);
        if (earth.houses[type]!.court) expect(b.court, `${type} ${n}`).toBeDefined();
        if (!b.court) continue;
        courts++;
        expect(main[0]!.open).toBe(true);
        expect(b.doors.length).toBeGreaterThanOrEqual(2);
      }
    expect(courts).toBeGreaterThan(150);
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

describe('a body in an earthen house', () => {
  /** Shortest ways over a court's floor round what stands in it, in steps of 0.2 m. */
  const reached = (b: HouseBuild, from: [number, number]): ((x: number, z: number) => boolean) => {
    const court = b.court!;
    const y = court.floor;
    const block = buildSolids(b).filter(
      (s) => s.cls !== 'floor' && s.top > y + 0.35 && s.base < y + 1.8,
    );
    const free = (x: number, z: number) =>
      x > court.x0 - 0.7 &&
      x < court.x1 + 0.7 &&
      z > court.z0 - 0.7 &&
      z < court.z1 + 1.6 &&
      block.every((s) => {
        const dx = Math.max(0, Math.abs(x - s.x) - s.halfX);
        const dz = Math.max(0, Math.abs(z - s.z) - s.halfZ);
        return dx * dx + dz * dz > 0.36 ** 2;
      });
    const key = (i: number, j: number) => `${i},${j}`;
    const at = (v: number) => Math.round(v / 0.2);
    const seen = new Set([key(at(from[0]), at(from[1]))]);
    const queue: [number, number][] = [[at(from[0]), at(from[1])]];
    for (const [i, j] of queue)
      for (const [di, dj] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const k = key(i + di, j + dj);
        if (seen.has(k) || !free((i + di) * 0.2, (j + dj) * 0.2)) continue;
        seen.add(k);
        queue.push([i + di, j + dj]);
      }
    return (x, z) =>
      [-1, 0, 1].some((i) => [-1, 0, 1].some((j) => seen.has(key(at(x) + i, at(z) + j))));
  };

  it('goes from the street through the gate to every door of the court and to the stair', () => {
    const bad: string[] = [];
    let doors = 0;
    for (const type of TYPES)
      for (let n = 0; n < 40; n++) {
        const h = sampleHouse(earth, type, n);
        const b = compose(h);
        if (!b.court) continue;
        const gate = b.doors.find((d) => d.main)!;
        const way = reached(b, [gate.at[0], b.court.z1 + 1.2]);
        for (const d of b.doors.filter((q) => !q.main)) {
          doors++;
          if (!way(d.at[0] + d.out[0] * 0.6, d.at[2] + d.out[2] * 0.6))
            bad.push(`${type} ${n}: door at ${d.at[0].toFixed(1)}, ${d.at[2].toFixed(1)}`);
        }
        if (b.stair && !way(b.stair.foot[0], b.stair.foot[2])) bad.push(`${type} ${n}: stair`);
      }
    expect(bad).toEqual([]);
    expect(doors).toBeGreaterThan(300);
  });

  it('walks in at the gate over its steps, and is stopped by the court wall beside it', () => {
    for (const type of ['farmhouse', 'inn', 'shrine', 'hall', 'guildhall'] as const)
      for (let n = 0; n < 8; n++) {
        const h = sampleHouse(earth, type, n);
        const b = compose(h);
        const gate = b.doors.find((d) => d.main)!;
        const w = walker(h, b);
        w.go(gate.at[0], h.halfWidth + 3);
        const inside = w.go(gate.at[0], gate.at[2] - 1.6);
        expect(inside.short, `${type} ${n}: ${inside.met}`).toBeLessThan(0.1);
        expect(inside.y, `${type} ${n}`).toBeCloseTo(b.court!.floor, 1);
        // A low wall stops it as a high one does.
        const wall = buildSolids(b)
          .filter((s) => s.what === 'court wall' && s.halfX > 1 && s.z > h.halfWidth - 1)
          .sort((p, q) => q.halfX - p.halfX)[0]!;
        w.place(wall.x, h.halfWidth + 3);
        const out = w.go(wall.x, h.halfWidth - 2);
        expect(out.short, `${type} ${n}`).toBeGreaterThan(1.2);
      }
  });

  it('climbs the outside stair to the terrace, and the parapet keeps it there', () => {
    const bad: string[] = [];
    let stairs = 0;
    for (const type of TYPES)
      for (let n = 0; n < 24; n++) {
        const h = sampleHouse(earth, type, n);
        const b = compose(h);
        if (!b.stair) continue;
        stairs++;
        const { foot, landing, terrace } = b.stair;
        const w = walker(h, b);
        w.place(foot[0], foot[2], b.court ? b.court.floor + 0.05 : undefined);
        const head = w.go(landing[0], landing[2]);
        const on = w.go(terrace[0], terrace[2]);
        const top = terrace[1];
        if (on.short > 0.1 || Math.abs(on.y - top) > 0.06)
          bad.push(
            `${type} ${n}: landing ${head.short.toFixed(2)} ${head.y.toFixed(2)} (${head.met}), terrace ${on.short.toFixed(2)} at ${on.y.toFixed(2)} for ${top} (${on.met})`,
          );
        // Away from the stair's gap it cannot walk off the roof, whichever way it runs.
        const m = b.masses.find(
          (q) =>
            Math.abs(q.y1 - top) < 0.02 &&
            terrace[0] > q.x0 &&
            terrace[0] < q.x1 &&
            terrace[2] > q.z0 &&
            terrace[2] < q.z1,
        )!;
        w.place((m.x0 + m.x1) / 2, (m.z0 + m.z1) / 2, top + 0.05);
        const [dx, dz] = [landing[0] - terrace[0], landing[2] - terrace[2]];
        const l = Math.hypot(dx, dz);
        const off = w.go((m.x0 + m.x1) / 2 - (dx / l) * 40, (m.z0 + m.z1) / 2 - (dz / l) * 40);
        if (off.y < top - 0.1) bad.push(`${type} ${n}: ran off the roof`);
      }
    expect(bad).toEqual([]);
    expect(stairs).toBeGreaterThan(80);
  });

  it('walks up every ladder to its terrace and down again, slowly and at a run', () => {
    const bad: string[] = [];
    const from = { ground: 0, terrace: 0 };
    for (const type of TYPES)
      for (let n = 0; n < 24; n++) {
        const h = sampleHouse(earth, type, n);
        const b = compose(h);
        for (const l of b.ladders ?? []) {
          from[l.foot[1] > 1 ? 'terrace' : 'ground']++;
          for (const [probe, pace] of [
            [0.3, 0.03],
            [0.6, 0.1],
          ] as const) {
            const w = walker(h, b, { ...SPEC, probe }, pace);
            w.place(l.foot[0], l.foot[2], l.foot[1] + 0.05);
            const on = w.go(l.terrace[0], l.terrace[2]);
            if (on.short > 0.1 || Math.abs(on.y - l.terrace[1]) > 0.06)
              bad.push(`${type} ${n}: up ${on.short.toFixed(2)} at ${on.y.toFixed(2)} (${on.met})`);
            const down = w.go(l.foot[0], l.foot[2]);
            if (down.short > 0.1 || Math.abs(down.y - l.foot[1]) > 0.25)
              bad.push(`${type} ${n}: down ${down.short.toFixed(2)} at ${down.y.toFixed(2)}`);
          }
        }
      }
    expect(bad).toEqual([]);
    expect(from.ground).toBeGreaterThan(60);
    expect(from.terrace).toBeGreaterThan(20);
  });

  it('comes into open courts without a door, more of them poor, some behind low walls', () => {
    const ways = { gate: 0, open: 0, low: 0 };
    const share = [0, 0];
    for (const type of ['farmhouse', 'shrine', 'hall'] as const)
      for (let n = 0; n < 40; n++) {
        const h = { ...sampleHouse(earth, type, n), wealth: n % 2 ? 0.9 : 0.1 };
        const b = compose(h);
        const gate = b.doors.find((d) => d.main)!;
        const leaves = b.parts.some((p) => p.part === 'gate-mud');
        ways[leaves ? 'gate' : 'open']++;
        if (!leaves) share[n % 2]!++;
        const wall = b.outside.find((s) => s.what === 'court wall' && s.halfX > 0.6)!;
        if (wall.top - b.court!.floor < 1.5) ways.low++;
        const w = walker(h, b);
        w.go(gate.at[0], h.halfWidth + 3);
        const inside = w.go(gate.at[0], gate.at[2] - 1.6);
        expect(inside.short, `${type} ${n}: ${inside.met}`).toBeLessThan(0.1);
        expect(inside.y, `${type} ${n}`).toBeCloseTo(b.court!.floor, 1);
      }
    expect(ways.gate).toBeGreaterThan(15);
    expect(ways.open).toBeGreaterThan(40);
    expect(ways.low).toBeGreaterThan(8);
    expect(share[0]).toBeGreaterThan(share[1]!);
  });

  it('walks into a ruin where its door was, and is stopped by its stumps', () => {
    let stopped = 0;
    for (const type of TYPES)
      for (const state of ['burnt', 'ruined'] as const)
        for (let n = 0; n < 4; n++) {
          const h = sampleHouse(earth, type, n, { state });
          const b = compose(h);
          const name = `${type} ${state} ${n}`;
          expect(
            b.parts.some((p) => /^(wall|door|gate|parapet)-/.test(p.part)),
            name,
          ).toBe(false);
          const way = b.doors.find((d) => d.main)!;
          const w = walker(h, b);
          w.go(way.at[0], h.halfWidth + 3);
          const inside = w.go(way.at[0], way.at[2] - 1.1);
          expect(inside.short, `${name}: ${inside.met}`).toBeLessThan(0.5);
          const high = b.outside
            .filter((s) => s.what === 'ruin' && s.halfX > s.halfZ && s.z > h.halfWidth - 0.7)
            .find((s) => s.top > 1);
          if (!high) continue;
          w.place(high.x, h.halfWidth + 3);
          const out = w.go(high.x, h.halfWidth - 1.5);
          if (out.met === 'ruin' || out.met === 'heap') stopped++;
        }
    expect(stopped).toBeGreaterThan(40);
  });

  it('goes into the open rooms of an arcade as far as they are drawn', () => {
    let rooms = 0;
    for (const type of ['inn', 'shrine', 'hall', 'guildhall'] as const)
      for (let n = 0; n < 6; n++) {
        const h = sampleHouse(earth, type, n);
        const b = compose(h);
        for (const q of (b.niches ?? []).filter((k) => k.side === 'front')) {
          const x = (q.from + q.to) / 2;
          const z = b.court!.z0;
          const w = walker(h, b);
          if (
            buildSolids(b).some(
              (s) =>
                s.cls === 'block' &&
                s.top > 0.4 &&
                s.base < 1 &&
                Math.abs(s.x - x) < s.halfX + 0.4 &&
                Math.abs(s.z - z - 0.5) < s.halfZ + 0.4,
            )
          )
            continue;
          rooms++;
          w.place(x, z + 0.5, 0.05);
          const inside = w.go(x, z - 0.5);
          expect(inside.short, `${type} ${n}: ${inside.met}`).toBeLessThan(0.1);
          expect(w.go(x, z - 3).short, `${type} ${n}`).toBeGreaterThan(1.2);
        }
      }
    expect(rooms).toBeGreaterThan(20);
  });
});

describe('what is drawn and what stops a body', () => {
  /** The heights at which a vertical line meets a mesh's faces that look up. */
  const tops = (m: HouseMesh, x: number, z: number): number[] => {
    const out: number[] = [];
    const p = m.position;
    for (let i = 0; i < m.index.length; i += 3) {
      const [a, b, q] = [m.index[i]! * 3, m.index[i + 1]! * 3, m.index[i + 2]! * 3];
      const [ax, az, bx, bz, cx, cz] = [p[a]!, p[a + 2]!, p[b]!, p[b + 2]!, p[q]!, p[q + 2]!];
      const area = (bx - ax) * (cz - az) - (cx - ax) * (bz - az);
      if (Math.abs(area) < 1e-9) continue;
      const u = ((bx - x) * (cz - z) - (cx - x) * (bz - z)) / area;
      const v = ((cx - x) * (az - z) - (ax - x) * (cz - z)) / area;
      if (u < 0 || v < 0 || u + v > 1) continue;
      out.push(u * p[a + 1]! + v * p[b + 1]! + (1 - u - v) * p[q + 1]!);
    }
    return out;
  };
  const near = (hs: number[], y: number) => Math.min(...hs.map((v) => Math.abs(v - y)), 9);

  it('agree on the terraces, the courts, the stairs and the walls about them', () => {
    const bad: string[] = [];
    for (const type of TYPES)
      for (let n = 0; n < 4; n++) {
        const h = sampleHouse(earth, type, n);
        const b = compose(h);
        const m = meshed(b, 0);
        const say = (what: string, d: number, limit: number) => {
          if (d > limit) bad.push(`${type} ${n}: ${what} ${d.toFixed(2)} m apart`);
        };
        for (const q of b.masses)
          for (const [u, v] of [
            [0.3, 0.35],
            [0.7, 0.6],
          ] as const) {
            const [x, z] = [q.x0 + u * (q.x1 - q.x0), q.z0 + v * (q.z1 - q.z0)];
            say('terrace', near(tops(m, x, z), q.y1), 0.06);
          }
        // The uppermost box of each dome.
        const domeTops = new Set(
          b.outside.filter(
            (s) =>
              s.what === 'dome' &&
              !b.outside.some(
                (q) => q.what === 'dome' && q.x === s.x && q.z === s.z && q.top > s.top,
              ),
          ),
        );
        const over = (s: HouseSolid) => near(tops(m, s.x + 0.03, s.z + 0.05), s.top);
        for (const s of buildSolids(b)) {
          if (s.what === 'stair') say('tread', over(s), 0.05);
          if (s.what === 'court')
            say('court', near(tops(m, s.x, s.z + s.halfZ - 1.2), s.top), 0.05);
          if (s.what === 'parapet' && Math.max(s.halfX, s.halfZ) > 0.5)
            say('parapet', over(s), 0.16);
          if (s.what === 'court wall' && Math.max(s.halfX, s.halfZ) > 0.5)
            say('court wall', over(s), 0.12);
          if (s.what === 'dome' && domeTops.has(s)) say('dome', over(s), 0.35);
        }
      }
    expect(bad).toEqual([]);
  });
});

describe('the weight of earthen houses', () => {
  const heaviest = (
    pack: StylePack,
    m: KitManifest,
    k: typeof glb.kit,
    type: HouseType,
    lod: number,
  ) => {
    let most = 0;
    for (let n = 0; n < 8; n++) {
      const b = composeHouse(sampleHouse(pack, type, n), pack, m, RockKind.Granite);
      most = Math.max(most, meshHouse(b, geometry(k), lod, { kit: m }).index.length / 3);
    }
    return most;
  };

  it('is at or under the northern houses of the same type at every level', () => {
    const cold = open('medieval-north').kit;
    const over: string[] = [];
    // A court house is three or four blocks and a wall: it may weigh as the largest northern ones.
    const limits = [0, 1, 2].map((lod) =>
      Math.max(
        ...(['inn', 'hall', 'guildhall'] as const).map((t) =>
          heaviest(north, northJson as unknown as KitManifest, cold, t, lod),
        ),
      ),
    );
    for (const type of TYPES)
      for (const lod of [0, 1, 2]) {
        const mine = heaviest(earth, kit, glb.kit, type, lod);
        const theirs = earth.houses[type]!.court
          ? limits[lod]!
          : heaviest(north, northJson as unknown as KitManifest, cold, type, lod);
        if (process.env.WEIGHTS) console.log(`${type} LOD ${lod}: ${mine} of ${theirs}`);
        if (mine > theirs) over.push(`${type} LOD ${lod}: ${mine} over ${theirs}`);
      }
    expect(over).toEqual([]);
  });

  it('gives what hangs in a town its dye, not to its ropes or its signs', () => {
    const dyed = {
      'guild-mast': 'leaf',
      'lane-cloth': 'cloth',
      'wall-banner': 'cloth',
      'pots-dyed': 'paint',
    } as const;
    for (const [part, slot] of Object.entries(dyed))
      for (const lod of [0, 1, 2] as const) {
        const { owners } = packPart(glb.kit.get(part)!.lods[lod]!, false, isFlag(part));
        const owner = owners[0];
        // The steps on a flag have a color of their own (D-1432).
        if (isFlag(part)) expect(KIT_SLOTS[owners[2]]).toBe('canvas');
        expect(`${part} ${lod} ${KIT_SLOTS[owner]}`).toBe(`${part} ${lod} ${slot}`);
      }
  });
});
