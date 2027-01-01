/**
 * The building grammar (P-065, stage 4): every type at many sizes composes whole, its walls and
 * roofs without a hole, its doors clear, the same twice; its collision boxes let a body in at the
 * inn's door, up the stair and out again.
 */
import { describe, expect, it } from 'vitest';
import { rng } from '../src/core/rng';
import northKit from '../src/data/settlements/medieval-north.kit.json';
import { KIT_SLOTS } from '../src/render/common/kit/kitGlb';
import { RockKind } from '../src/world/geology/rocks';
import { composeHouse } from '../src/world/settlements/grown/compose';
import { houseBoxes, meshHouse } from '../src/world/settlements/grown/composeMesh';
import { SLOTS, type HouseBuild, type V3 } from '../src/world/settlements/grown/composeTypes';
import { partOf } from '../src/world/settlements/grown/grammarParts';
import type { KitManifest } from '../src/world/settlements/grown/kitManifest';
import { PACKS } from '../src/world/settlements/grown/packs';
import type { StylePack } from '../src/world/settlements/grown/stylePack';
import type { House, HouseState, HouseType } from '../src/world/settlements/grown/types';
import { validatePack } from '../src/world/settlements/grown/validate';
import { rotate } from '../src/world/settlements/grown/warp';
import { sampleHouse } from '../tools/grownHouseSamples';
import { walkRoom } from '../tools/grownRoomWalk';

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
      // A temple is one piece, its roof with it, and steps.
      if (type !== 'temple') expect(b.parts.length).toBeGreaterThan(8);
      expect(b.footprint.length).toBe(b.masses.length);
      if (stands) expect(b.doors.filter((q) => q.main).length).toBe(1);
      const party = house.partyLeft || house.partyRight;
      if (stands && type !== 'temple' && pack.roofs[b.roof!]!.parts)
        say(n, 'roof holes', holes(b, k, party ? 0 : 0.35));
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
      expect(sizes[2], type).toBeLessThan(type === 'inn' ? 420 : /hall$/.test(type) ? 320 : 200);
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

const TROLL = { height: 3.2, radius: 0.773 };

describe('the guild hall of the north', () => {
  it('hangs the guild on its front, clear of the door and the windows, and on no other house', () => {
    for (const type of ['guildhall', 'inn', 'hall', 'townhouse'] as HouseType[])
      for (let n = 0; n < 24; n++) {
        const house = sampleHouse(north, type, n);
        const b = composeHouse(house, north, kit, RockKind.Granite);
        const hung = b.parts.filter((p) => p.part === 'guild-banner');
        if (type !== 'guildhall') expect(hung.length, `${type} ${n}`).toBe(0);
        else if (house.state === 'sound') expect(hung.length, `${n}`).toBeGreaterThan(0);
        const door = b.doors.find((d) => d.main);
        for (const p of hung) if (door) expect(Math.abs(p.at[0] - door.at[0])).toBeGreaterThan(1.5);
      }
  });
});

describe('the rooms', () => {
  it.each(
    ['inn', 'guildhall'].flatMap((t) =>
      [0, 1, 2, 3, 4, 5, 6, 7].map((i): [HouseType, number] => [t as HouseType, i]),
    ),
  )('of the %s are entered, climbed and left again (%i)', (type, seed) => {
    const slope = seed % 3 === 2 ? 2.4 : 0;
    const house = { ...sampleHouse(north, type, seed, { slope }), angle: seed * 0.8 };
    const b = composeHouse(house, north, kit, RockKind.Granite);
    expect(b.interior).not.toBeNull();
    const kinds = walkRoom(house, b);
    expect(kinds).toContain(type === 'inn' ? 'bar' : 'sparring floor');
  });

  // The tallest people of the game, 3.2 m high and 1.55 m across: every place but the seats.
  it.each(
    ['inn', 'guildhall'].flatMap((t) =>
      [0, 1, 2, 3, 4, 5, 6, 7].map((i): [HouseType, number] => [t as HouseType, i]),
    ),
  )('of the %s have room for a troll (%i)', (type, seed) => {
    const house = { ...sampleHouse(north, type, seed, { slope: 0 }), angle: seed * 0.8 };
    walkRoom(house, composeHouse(house, north, kit, RockKind.Granite), TROLL);
  });
});
