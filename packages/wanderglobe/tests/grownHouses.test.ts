/**
 * The building grammar (P-065, stage 4): every type at many sizes composes whole, its walls and
 * roofs without a hole, its doors clear, the same twice; its collision boxes let a body in at the
 * inn's door, up the stair and out again.
 */
import { describe, expect, it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import { rng } from '../src/core/rng';
import northKit from '../src/data/settlements/medieval-north.kit.json';
import { KIT_SLOTS } from '../src/render/common/kit/kitGlb';
import { KinematicBody } from '../src/world/body';
import { localFrame } from '../src/world/edits/frame';
import { RockKind } from '../src/world/geology/rocks';
import { inBlock, ObstacleField, solidBox, type Solid } from '../src/world/query';
import { composeHouse } from '../src/world/settlements/grown/compose';
import { houseBoxes, meshHouse } from '../src/world/settlements/grown/composeMesh';
import { SLOTS, type HouseBuild, type V3 } from '../src/world/settlements/grown/composeTypes';
import { partOf } from '../src/world/settlements/grown/grammarParts';
import type { KitManifest } from '../src/world/settlements/grown/kitManifest';
import { PACKS } from '../src/world/settlements/grown/packs';
import { houseSolids } from '../src/world/settlements/grown/solids';
import type { StylePack } from '../src/world/settlements/grown/stylePack';
import type { House, HouseState, HouseType } from '../src/world/settlements/grown/types';
import { validatePack } from '../src/world/settlements/grown/validate';
import { rotate } from '../src/world/settlements/grown/warp';
import { sampleHouse } from '../tools/grownHouseSamples';

const north = PACKS['medieval-north']!;
const modern = PACKS['modern']!;
const kit = northKit as unknown as KitManifest;
const STATES: HouseState[] = [
  'new',
  'sound',
  'patched',
  'scorched',
  'burnt',
  'abandoned',
  'ruined',
];

const typesOf = (p: StylePack) => Object.keys(p.houses) as HouseType[];

/** A house of this type for draw `n`: any size, slope, state and neighbors. */
function anyHouse(pack: StylePack, type: HouseType, n: number): House {
  const r = rng(n, `any/${type}`);
  return sampleHouse(pack, type, n, {
    slope: r.chance(0.5) ? r.range(0, 5) : 0,
    state: r.chance(0.6) ? 'sound' : STATES[r.int(STATES.length)]!,
    party: [r.chance(0.2), r.chance(0.2)],
  });
}

const finite = (v: unknown, path = ''): string[] => {
  if (typeof v === 'number') return Number.isFinite(v) ? [] : [path];
  if (v && typeof v === 'object')
    return Object.entries(v).flatMap(([k, w]) => finite(w, `${path}.${k}`));
  return [];
};

interface Roof {
  part: string;
  at: V3;
  x: V3;
  y: V3;
  z: V3;
  min: readonly number[];
  max: readonly number[];
  clip: { n: V3; d: number }[];
}

/** The strips of a build's coverings: their frames and their reach on their planes. */
function strips(b: HouseBuild, k: KitManifest | null): Roof[] {
  return b.parts
    .filter((p) => /-(eave|field|verge|foot|ridge|cone|ridge-end)$/.test(p.part))
    .map((p) => {
      const { min, max } = partOf(k, p.part).info;
      const s = p.scale;
      return {
        part: p.part,
        at: p.at,
        x: rotate(p.turn, [1, 0, 0]),
        y: rotate(p.turn, [0, 1, 0]),
        z: rotate(p.turn, [0, 0, 1]),
        min: min.map((v, i) => v * s[i]!),
        max: max.map((v, i) => v * s[i]!),
        clip: (p.clip ?? []).map((i) => b.clips[i]!),
      };
    });
}

/** Whether a covering lies over a point of the plan: a vertical line meets a strip that is kept. */
function covered(roofs: readonly Roof[], x: number, z: number): boolean {
  return roofs.some((r) => {
    if (r.part.endsWith('cone'))
      return (x - r.at[0]) ** 2 + (z - r.at[2]) ** 2 < Math.min(r.max[0]!, r.max[2]!) ** 2;
    // The sheet through the middle of the covering's thickness.
    const o = (r.min[1]! + r.max[1]!) / 2;
    const p = [0, 1, 2].map((i) => r.at[i]! + r.y[i]! * o);
    if (Math.abs(r.y[1]) < 0.05) return false;
    const y = p[1]! - ((x - p[0]!) * r.y[0] + (z - p[2]!) * r.y[2]) / r.y[1];
    const q = [x - r.at[0], y - r.at[1], z - r.at[2]];
    const u = q[0]! * r.x[0] + q[1]! * r.x[1] + q[2]! * r.x[2];
    const w = q[0]! * r.z[0] + q[1]! * r.z[1] + q[2]! * r.z[2];
    if (u < r.min[0]! - 1e-6 || u > r.max[0]! + 1e-6) return false;
    if (w < r.min[2]! - 1e-6 || w > r.max[2]! + 1e-6) return false;
    // A cut runs through a covering's thickness: any of it that is kept closes the line.
    return [r.min[1]!, 0, r.max[1]!].some((h) => {
      const d = (h - o) / r.y[1];
      return r.clip.every((c) => c.n[0] * x + c.n[1] * (y + d) + c.n[2] * z <= c.d + 1e-6);
    });
  });
}

/** Holes in the roof over the walls and most of the eaves, seen from above. */
function holes(b: HouseBuild, k: KitManifest | null, over: number): string[] {
  const roofs = strips(b, k);
  const out: string[] = [];
  for (const m of b.masses) {
    const n = 14;
    for (let i = 0; i <= n; i++)
      for (let j = 0; j <= n; j++) {
        const party = 0.02;
        const x = m.x0 - over + party + ((m.x1 - m.x0 + 2 * (over - party)) * i) / n;
        const z = m.z0 - over + party + ((m.z1 - m.z0 + 2 * (over - party)) * j) / n;
        if (!covered(roofs, x, z)) out.push(`${x.toFixed(2)},${z.toFixed(2)}`);
      }
  }
  return out;
}

/** Bays of each wall line must meet end to end. Returns the gaps and laps over a centimeter. */
function wallGaps(b: HouseBuild, k: KitManifest | null): string[] {
  const lines = new Map<string, [number, number][]>();
  for (const p of b.parts) {
    if (!/^wall-.*-bay$/.test(p.part)) continue;
    const { info } = partOf(k, p.part);
    const out = rotate(p.turn, [0, 0, 1]);
    const ax = rotate(p.turn, [1, 0, 0]);
    const face = p.at[0] * out[0] + p.at[2] * out[2];
    const s = p.at[0] * ax[0] + p.at[2] * ax[2];
    const half = (info.size[0] * p.scale[0]) / 2;
    const key = `${out.map((v) => Math.round(v))}/${face.toFixed(2)}/${p.at[1].toFixed(2)}`;
    lines.set(key, [...(lines.get(key) ?? []), [s - half, s + half]]);
  }
  const wrong: string[] = [];
  const edges: number[] = b.masses.flatMap((m) => [m.x0, m.x1, m.z0, m.z1].flatMap((v) => [v, -v]));
  for (const [key, spans] of lines) {
    spans.sort((a, c) => a[0] - c[0]);
    for (let i = 1; i < spans.length; i++) {
      const gap = spans[i]![0] - spans[i - 1]![1];
      // A wing or an enterable door may stand in a real gap.
      const joined =
        gap > 1.5 && (b.masses.length > 1 || b.doors.some((d) => d.open)) && edges.length > 0;
      if (Math.abs(gap) > 0.01 && !joined) wrong.push(`${key}: ${gap.toFixed(3)}`);
    }
  }
  return wrong;
}

/** Openings on one wall face that overlap. */
function clashes(b: HouseBuild, k: KitManifest | null): string[] {
  const open = b.parts
    .filter((p) => /^(door|window|shop-counter|forge-hood)/.test(p.part))
    .map((p) => {
      const { info } = partOf(k, p.part);
      const ax = rotate(p.turn, [1, 0, 0]);
      const out = rotate(p.turn, [0, 0, 1]);
      const s = p.at[0] * ax[0] + p.at[2] * ax[2];
      const half = (info.size[0] * p.scale[0]) / 2;
      return {
        part: p.part,
        side: out.map((v) => Math.round(v)).join(),
        face: p.at[0] * out[0] + p.at[2] * out[2],
        s0: s - half,
        s1: s + half,
        y0: p.at[1],
        y1: p.at[1] + info.size[1] * p.scale[1],
      };
    });
  const wrong: string[] = [];
  open.forEach((a, i) =>
    open.slice(i + 1).forEach((c) => {
      if (a.side !== c.side || Math.abs(a.face - c.face) > 0.8) return;
      if (a.s1 > c.s0 + 0.01 && c.s1 > a.s0 + 0.01 && a.y1 > c.y0 + 0.02 && c.y1 > a.y0 + 0.02)
        wrong.push(`${a.part} on ${c.part}`);
    }),
  );
  return wrong;
}

describe('style packs', () => {
  it('are sound', () => {
    expect(validatePack(north)).toEqual([]);
    expect(validatePack(modern)).toEqual([]);
  });

  it('are refused when broken', () => {
    const broken = structuredClone(north);
    broken.houses.cottage!.length = [9, 7];
    broken.houses.inn!.door = 'door-of-air';
    broken.palette.board = ['brown'];
    const wrong = validatePack(broken);
    expect(wrong).toHaveLength(3);
    expect(wrong.join()).toContain('cottage.length');
  });

  it('count their slots as the kit does', () => {
    expect([...SLOTS]).toEqual([...KIT_SLOTS]);
  });
});

describe.each([
  ['with the kit', north, kit],
  ['without a kit', north, null],
  ['gray boxes', modern, null],
] as const)('composeHouse, %s', (_, pack, k) => {
  it.each(typesOf(pack))('composes a %s of any size', (type) => {
    const wrong: string[] = [];
    const say = (n: number, what: string, list: string[]) => {
      if (list.length) wrong.push(`${type} ${n}: ${what}: ${list.slice(0, 3).join('; ')}`);
    };
    for (let n = 0; n < 200; n++) {
      const house = anyHouse(pack, type, n);
      const b = composeHouse(house, pack, k, RockKind.Granite);
      const stands = b.roof !== null;
      say(n, 'not a number', finite(b));
      say(n, 'openings meet', clashes(b, k));
      if (stands) say(n, 'wall gaps', wallGaps(b, k));
      expect(b.parts.length).toBeGreaterThan(8);
      expect(b.footprint.length).toBe(b.masses.length);
      if (stands) expect(b.doors.filter((q) => q.main).length).toBe(1);
      const party = house.partyLeft || house.partyRight;
      if (stands && pack.roofs[b.roof!]!.parts) say(n, 'roof holes', holes(b, k, party ? 0 : 0.35));
      for (const p of b.parts) {
        if (p.scale.some((q) => !(Math.abs(q) > 0.02 && Math.abs(q) < 6)))
          wrong.push(`${type} ${n}: ${p.part} scaled ${p.scale.join()}`);
        // Nothing leaves the plot but eaves, porches and steps.
        if (Math.abs(p.at[0]) > house.halfLength + 5.2 || Math.abs(p.at[2]) > house.halfWidth + 11)
          wrong.push(`${type} ${n}: ${p.part} stands far off`);
      }
    }
    // One line of each kind says enough.
    const kinds = new Map(wrong.map((w) => [w.replace(/[-\d.,]+/g, '#'), w]));
    expect([...kinds.values()].slice(0, 12)).toEqual([]);
  });

  it('gives the same house twice', () => {
    for (const type of typesOf(pack)) {
      const house = anyHouse(pack, type, 7);
      const a = composeHouse(house, pack, k, RockKind.Limestone);
      expect(composeHouse(structuredClone(house), pack, k, RockKind.Limestone)).toEqual(a);
    }
  });
});

describe('meshHouse', () => {
  const none = () => undefined;

  it('bends a whole house without a broken number, at every level', () => {
    for (const type of typesOf(north)) {
      const b = composeHouse(anyHouse(north, type, 3), north, kit, RockKind.Granite);
      const sizes = [0, 1, 2].map((lod) => {
        const m = meshHouse(b, none, lod, { kit });
        for (const list of [m.position, m.normal, m.color, m.uv])
          expect(list.every(Number.isFinite)).toBe(true);
        const count = m.slot.length;
        expect(m.index.every((i) => i < count)).toBe(true);
        expect(m.slot.every((s) => s < SLOTS.length)).toBe(true);
        return m.index.length / 3;
      });
      // The far shell is a few dozen triangles.
      expect(sizes[2]).toBeGreaterThan(8);
      expect(sizes[2], type).toBeLessThan(type === 'inn' ? 420 : type === 'hall' ? 320 : 200);
    }
  });

  it('gives the far level its boxes', () => {
    const house = anyHouse(north, 'inn', 2);
    const b = composeHouse(house, north, kit, RockKind.Granite);
    const far = houseBoxes(house, b);
    expect(far.length).toBeGreaterThanOrEqual(1);
    expect(finite(far)).toEqual([]);
  });
});

/** A body as Nornir's: 1.8 m high, 0.35 m round, climbing steps of 0.35 m. */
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

describe('the inn', () => {
  const R = 1e6;
  const c = new Vec3d(0.3, 0.4, 0.86).normalize();
  const { east, north: up } = localFrame(c);
  const dir = (x: number, y: number) =>
    c
      .clone()
      .addScaled(east, x / R)
      .addScaled(up, y / R)
      .normalize();

  it.each([0, 1, 2, 3, 4, 5, 6, 7])('is entered, climbed and left again (%i)', (seed) => {
    const slope = seed % 3 === 2 ? 2.4 : 0;
    const house = { ...sampleHouse(north, 'inn', seed, { slope }), angle: seed * 0.8 };
    const b = composeHouse(house, north, kit, RockKind.Granite);
    const inside = b.interior!;
    expect(inside).not.toBeNull();
    const door = b.doors.find((q) => q.open)!;
    expect(door.width).toBeGreaterThanOrEqual(1.9);
    expect(door.height).toBeGreaterThanOrEqual(3.3);
    const list: Solid[] = houseSolids(house, b).map((s) => {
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
    // The build frame's x and z on the plan.
    const [cos, sin] = [Math.cos(house.angle), Math.sin(house.angle)];
    const spot = (x: number, z: number) =>
      dir(house.x + cos * x + sin * z, house.y + sin * x - cos * z);
    const ground = { height: () => house.frontZ! };
    const body = new KinematicBody(R, ground, SPEC);
    body.obstacles = field;
    field.follow(body);
    const front = door.at[2] + 7;
    body.place(spot(door.at[0], front));
    field.settle();
    const trail: string[] = [];
    const go = (what: string, x: number, z: number, y: number, slack = 0.35) => {
      const to = spot(x, z);
      let contact = '';
      for (let i = 0; i < 900; i++) {
        const way = to.clone().sub(body.spot);
        const long = way.length() * R;
        if (long < 0.05) break;
        const step = body.step(way.scale(Math.min(1, 0.045 / long) * R), 1 / 60);
        if (step.contact) contact = step.contact.what;
      }
      const left = to.distanceTo(body.spot) * R;
      const h = body.height - house.floorZ;
      trail.push(`${what}: ${left.toFixed(2)} m short at ${h.toFixed(2)} m (${contact})`);
      expect(left, trail.join('\n')).toBeLessThan(0.1);
      expect(Math.abs(h - y), trail.join('\n')).toBeLessThan(slack);
    };
    const { rooms, spots } = inside;
    const stairs = inside.solids.filter((s) => s.what === 'stair');
    const foot = stairs[0]!;
    const top = stairs[stairs.length - 1]!;
    const landing = spots.find((s) => s.what === 'landing')!;
    const before = Math.sign(foot.x - top.x) * 0.75;
    go('threshold', door.at[0], door.at[2] - 1, 0);
    go('to the stair', foot.x + before, foot.z + 1.4, 0);
    go('the foot', foot.x + before, foot.z, 0);
    go('the head', top.x - before * 0.9, top.z, landing.at[1]);
    go('the landing', landing.at[0], landing.at[2], landing.at[1]);
    expect(landing.at[1]).toBeGreaterThan(2.8);
    // A jump under the ceiling: no head in the roof.
    expect(rooms[0]!.max[1] - landing.at[1]).toBeGreaterThanOrEqual(3.3);
    go('back', top.x - before * 0.9, top.z, landing.at[1]);
    go('down', foot.x + before, foot.z, 0);
    go('to the hall', foot.x + before, foot.z + 1.4, 0);
    go('to the door', door.at[0], door.at[2] - 1, 0);
    go('out', door.at[0], front, house.frontZ! - house.floorZ, 0.1);
    // The walls hold: a body that runs at the side wall stays inside.
    body.place(spot(door.at[0], door.at[2] - 2), house.floorZ + 0.1);
    for (let i = 0; i < 400; i++)
      body.step(spot(0, -40).sub(body.spot).normalize().scale(0.06), 1 / 60);
    const p = body.spot.clone().sub(dir(house.x, house.y));
    const v = Math.abs(p.dot(up) * R * cos - p.dot(east) * R * sin);
    expect(v).toBeLessThan(house.halfWidth);
  });
});
