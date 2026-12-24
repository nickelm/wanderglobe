import { beforeAll, describe, expect, it } from 'vitest';
import { tileForDirection } from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import { Biome } from '../src/world/biomes';
import { Rock } from '../src/world/lithology';
import { Province } from '../src/world/provinces';
import {
  Fingerprint,
  fingerprintOf,
  riverFingerprint,
  riverParts,
} from '../src/world/water/fingerprint';
import type { WaterPlanInput } from '../src/world/water/plan';
import { WaterIndex } from '../src/world/water/waterIndex';
import type { FinishedWater } from '../src/world/water/waterIndex';
import { waterInput } from './helpers/waterInput';

describe('a fingerprint', () => {
  it('is 16 hexadecimal digits that stay the same from version to version', () => {
    // Stored and shown to people: a change of the hash is a change of this line.
    expect(fingerprintOf(Float32Array.of(1, -2.5, 0))).toBe('f88ba944c0f02fee');
    expect(fingerprintOf({ a: 1, b: 'two', c: [true, null] })).toBe('906a33d91eaba245');
  });

  it('tells apart arrays that differ in one bit, at any place and of any type', () => {
    for (const make of [
      Float64Array,
      Float32Array,
      Int32Array,
      Uint16Array,
      Int16Array,
      Uint8Array,
    ]) {
      for (const length of [1, 2, 3, 5, 66]) {
        const array = new make(length);
        for (let i = 0; i < length; i++) array[i] = 3 * i + 1;
        const seen = new Set([fingerprintOf(array)]);
        const bytes = new Uint8Array(array.buffer);
        for (let i = 0; i < bytes.length; i++)
          for (let bit = 0; bit < 8; bit++) {
            bytes[i]! ^= 1 << bit;
            seen.add(fingerprintOf(array));
            bytes[i]! ^= 1 << bit;
          }
        expect(seen.size, `${make.name} of ${length}`).toBe(8 * bytes.length + 1);
      }
    }
  });

  it('tells apart types, lengths, orders, signs of zero, and where a list ends', () => {
    const values = [
      new Uint8Array(4),
      new Uint8Array(8),
      new Int32Array(1),
      new Float32Array(1),
      Float32Array.of(-0),
      Float32Array.of(1, 2),
      Float32Array.of(2, 1),
      0,
      -0,
      1,
      '1',
      '',
      null,
      false,
      true,
      [],
      {},
      [[1], 2],
      [[1, 2]],
      [1, [2]],
      { a: { b: 1 } },
      { a: {}, b: 1 },
      Infinity,
      NaN,
    ];
    expect(new Set(values.map(fingerprintOf)).size).toBe(values.length);
  });

  it('takes every NaN for the same, and infinity for itself', () => {
    const wide = new Float64Array(2);
    const wideWords = new Uint32Array(wide.buffer);
    const of64 = (low: number, high: number) => {
      wideWords.set([low, high, 0, 0x3ff00000]);
      return fingerprintOf(wide);
    };
    const nan = of64(0, 0x7ff80000);
    expect(of64(0, 0xfff80000)).toBe(nan);
    expect(of64(1, 0x7ff00000)).toBe(nan);
    expect(of64(5, 0xffffffff)).toBe(nan);
    expect(of64(0, 0x7ff00000)).not.toBe(nan);
    expect(of64(0, 0xfff00000)).not.toBe(of64(0, 0x7ff00000));
    expect(of64(1, 0x7fefffff)).not.toBe(of64(0, 0x7fefffff));
    const word = new Uint32Array(1);
    const of32 = (w: number) => {
      word[0] = w;
      return fingerprintOf(new Float32Array(word.buffer));
    };
    expect(of32(0xffc00001)).toBe(of32(0x7fc00000));
    expect(of32(0x7f800000)).not.toBe(of32(0x7fc00000));
  });

  it('reads a stretch of a larger array as a copy of it', () => {
    const bytes = Uint8Array.from({ length: 41 }, (_, i) => 7 * i);
    for (const [a, b] of [
      [1, 40],
      [4, 9],
      [3, 3],
    ] as const)
      expect(fingerprintOf(bytes.subarray(a, b))).toBe(fingerprintOf(bytes.slice(a, b)));
  });

  it('reads records by their keys, whatever the order, and leaves timings and holes out', () => {
    const one = fingerprintOf({ a: 1, b: [2, 'c'] });
    expect(fingerprintOf({ b: [2, 'c'], a: 1 })).toBe(one);
    expect(fingerprintOf({ a: 1, b: [2, 'c'], c: undefined, timings: [3], ms: 4 })).toBe(one);
    expect(fingerprintOf({ a: 1, b: [2, 'c'], c: null })).not.toBe(one);
    expect(() => fingerprintOf(new Map())).toThrow(/No fingerprint/);
    expect(() => fingerprintOf({ f: () => 0 })).toThrow(/No fingerprint/);
  });

  it('can be fed piece by piece', () => {
    const a = new Fingerprint().text('a').bits(Uint8Array.of(1)).hex;
    expect(new Fingerprint().text('a').bits(Uint8Array.of(1)).hex).toBe(a);
    expect(new Fingerprint().text('a').bits(Uint8Array.of(2)).hex).not.toBe(a);
  });
});

/** The tests' small planet with a volcanic arc in its west, for crater lakes and hot springs. */
function world(): WaterPlanInput {
  const input = waterInput();
  const province = input.province!.slice();
  const lithology = input.lithology!.slice();
  for (let c = 0; c < input.height.length; c++)
    if (input.biome[c] === Biome.TemperateForest && input.height[c]! > 60) {
      province[c] = Province.VolcanicArc;
      lithology[c] = Rock.Basalt;
    }
  return { ...input, province, lithology };
}

describe("the rivers' fingerprint", () => {
  const input = world();
  let water: WaterIndex;
  let given: FinishedWater;
  let print: string;

  beforeAll(() => {
    water = new WaterIndex(input);
    // As it crosses from a worker: a copy, its vectors plain records.
    given = structuredClone(water.finished());
    print = riverFingerprint(given);
  }, 120_000);

  it('is the same again, of the same plan and of one made anew', () => {
    expect(print).toMatch(/^[0-9a-f]{16}$/);
    expect(riverFingerprint(given)).toBe(print);
    expect(riverFingerprint(new WaterIndex(input).finished())).toBe(print);
  });

  it('is the same for the plan handed over and the index opened, also with streams built', () => {
    expect(riverFingerprint(water)).toBe(print);
    const opened = new WaterIndex(input, {}, structuredClone(given));
    expect(riverFingerprint(opened)).toBe(print);
    for (const index of [water, opened]) {
      const before = index.plan.pool.all.count;
      for (let i = 0; i < 300; i++)
        index.source.forTile(
          tileForDirection(
            new Vec3d(0.5 + 0.4 * Math.sin(i), 0.5 * Math.sin(2.3 * i), 0.7).normalize(),
            7,
          ),
          700,
        );
      expect(index.source.streams!.stats.links).toBeGreaterThan(20);
      expect(index.plan.pool.all.count).toBeGreaterThan(before);
      expect(riverFingerprint(index)).toBe(print);
    }
  });

  it('covers every field a finished plan carries but its times and spare room', () => {
    const parts = riverParts(given);
    const { timings: _, ...plan } = given.plan;
    const { plan: _p, count: _c, data: _d, extra: _e, ...rest } = given;
    for (const [name, value] of Object.entries({ ...plan, ...rest }))
      expect(parts[name], name).toBe(value);
    expect(Object.keys(parts).length).toBe(Object.keys(plan).length + Object.keys(rest).length + 2);
    given.plan.timings.push({ stage: 'more', ms: 1 });
    given.data[given.data.length - 1]! += 1;
    expect(given.data.length).toBeGreaterThan(12 * given.count);
    expect(riverFingerprint(given)).toBe(print);
  });

  it('changes with one bit of any array and with any number or name of the lists', () => {
    // Every array, and every kind of field of the records, found by walking the whole plan.
    const changed = new Map<string, string>();
    const walk = (holder: Record<string, unknown>, key: string, at: string): void => {
      const v = holder[key];
      if (ArrayBuffer.isView(v)) {
        const bytes = new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
        for (const [where, i] of [
          ['first', 0],
          ['middle', bytes.length >> 1],
          ['last', bytes.length - 1],
        ] as const) {
          const path = `${at} ${where}`;
          if (bytes.length === 0 || changed.has(path)) continue;
          bytes[i]! ^= 1;
          changed.set(path, riverFingerprint(given));
          bytes[i]! ^= 1;
        }
      } else if (Array.isArray(v)) {
        const list = v as unknown as Record<string, unknown>;
        for (let i = 0; i < v.length; i++) walk(list, String(i), `${at}[]`);
      } else if (v && typeof v === 'object') {
        for (const k of Object.keys(v)) walk(v as Record<string, unknown>, k, `${at}.${k}`);
      } else if (v !== undefined && v !== null && !changed.has(at)) {
        holder[key] =
          typeof v === 'number' ? v + Math.max(1e-9, Math.abs(v) * 1e-15) : `${String(v)}.`;
        changed.set(at, riverFingerprint(given));
        holder[key] = v;
      }
    };
    const parts = riverParts(given);
    for (const name of Object.keys(parts))
      if (name !== 'salt' && name !== 'pools') walk(parts, name, name);
    const { pools } = given;
    walk({ sites: pools!.sites }, 'sites', 'pools.sites');
    expect(riverFingerprint(given)).toBe(print);
    for (const at of ['segments last', 'extra first', 'tide middle', 'streams.joins last'])
      expect([...changed.keys()]).toContain(at);
    for (const at of ['forms[].a.x', 'places[].kind', 'places[].height', 'pools.sites[].reach'])
      expect([...changed.keys()]).toContain(at);
    expect(changed.size).toBeGreaterThan(100);
    for (const [at, hash] of changed) expect(hash, at).not.toBe(print);
    for (const plan of [
      { ...given, plan: { ...given.plan, salt: given.plan.salt + 1 } },
      { ...given, pools: { ...pools!, volcanicKm2: pools!.volcanicKm2 + 1e-6 } },
      { ...given, pools: null },
      { ...given, streams: null },
      { ...given, count: given.count - 1 },
    ])
      expect(riverFingerprint(plan)).not.toBe(print);
  });
});
