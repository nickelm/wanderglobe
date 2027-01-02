/**
 * The fine relief's stamps (world/fineStamps.ts, WP-2.15a) on made-up data tiles: where gullies
 * and talus fans stand and where they do not, that they are decided the same way every time and
 * in the same order for every tile, their closed-form gradient, and that they end inside their
 * data tile and are smooth.
 */
import { describe, expect, it } from 'vitest';
import { cubeFaceUvToDirection, CubeFace } from '../src/core/coords';
import { Noise3 } from '../src/core/noise';
import { rng } from '../src/core/rng';
import {
  tileForDirection,
  TILE_BORDER,
  TILE_STRIDE,
  TILE_TEXELS,
  tileKey,
} from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import { Biome } from '../src/world/biomes';
import { FineRelief } from '../src/world/fineRelief';
import type { CalmSite, FineData } from '../src/world/fineRelief';
import {
  FAN_WORDS,
  FINE_STAMPS,
  GULLY_WORDS,
  noStamp,
  packStamps,
  STAMP_ANCHOR_WORDS,
  stampsAt,
} from '../src/world/fineStamps';
import type { StampList } from '../src/world/fineStamps';
import { encodeStrata, NO_LAKE } from '../src/world/gpu/tileSynth';
import { dataHeight } from '../src/world/tileSurface';

const R = 500_000;
const KEY = tileKey(CubeFace.PosZ, 6, 40, 37);
const SAMPLE = ((Math.PI / 2) * R) / (64 * TILE_TEXELS);
const SCALE = { gully: 1, fan: 1 };

/** Ground of height h(x, y) over data samples, of one biome and river byte. */
function ground(h: (x: number, y: number) => number, river = 0): FineData {
  const n = TILE_STRIDE * TILE_STRIDE;
  const d: FineData = {
    key: KEY,
    height: new Float32Array(n),
    material: new Uint32Array(n).fill((Biome.TemperateGrassland | (river << 8)) >>> 0),
    lake: new Float32Array(n).fill(NO_LAKE),
    strata: new Uint32Array(n),
  };
  for (let j = 0; j < TILE_STRIDE; j++)
    for (let i = 0; i < TILE_STRIDE; i++)
      d.height[j * TILE_STRIDE + i] = h(i - TILE_BORDER, j - TILE_BORDER);
  return d;
}
/** A hillside falling along x at the slope given, rolling a little. */
const hill = (slope: number) => (x: number, y: number) =>
  4000 - x * SAMPLE * slope + 14 * Math.sin(x / 9) * Math.cos(y / 7);
/** Terraces of rock 300 m high at 45° over gentle ground, across x. */
const cliffs = (x: number) => {
  const q = x / 40;
  const f = q - Math.floor(q);
  const s = Math.min(1, Math.max(0, (f - 0.4) / 0.16));
  return 4000 - 300 * (Math.floor(q) + s) - 60 * f;
};

const relief = (calm: CalmSite[] = [], seed = 'stamps') =>
  new FineRelief({
    radius: R,
    noise: new Noise3(rng(seed, 'fine-relief')),
    geology: null,
    wind: null,
    calm,
    seed,
  });
const dirAt = (x: number, y: number) =>
  cubeFaceUvToDirection(
    KEY.face as CubeFace,
    (KEY.x * TILE_TEXELS + x) / (64 * TILE_TEXELS),
    (KEY.y * TILE_TEXELS + y) / (64 * TILE_TEXELS),
  );
const sample = noStamp;
const words = (l: StampList) => [...(packStamps(l, [{ dir: dirAt(128, 128) }], R, 0) ?? [])];

describe('the fine relief’s gullies and talus fans', () => {
  it('stand on their own ground', () => {
    const w = relief().stamps!;
    const slope = w.all(ground(hill(0.3)));
    expect(slope.gullies.length).toBeGreaterThan(100);
    expect(slope.fans.length).toBe(0);
    const flat = w.all(ground(hill(0.02)));
    expect(flat.gullies.length + flat.fans.length).toBeLessThan(10);
    const wall = w.all(ground(cliffs));
    expect(wall.fans.length).toBeGreaterThan(30);
    // A river's floor holds none.
    expect(w.all(ground(hill(0.3), 200)).gullies.length).toBe(0);
  });

  it('keep clear of settlements and tunnels', () => {
    const d = ground(hill(0.3));
    const at = dirAt(128, 128);
    const site = { dir: at, inner: 300, outer: 900, fieldInner: 0, fieldOuter: 0 } as CalmSite;
    const l = relief([site]).stamps!.all(d);
    expect(l.gullies.length).toBeGreaterThan(50);
    for (const g of l.gullies) {
      const out = sample();
      expect(g.at.distanceTo(at) * R).toBeGreaterThan(900);
      stampsAt({ gullies: [g], fans: [] }, at, R, 1e4, new Vec3d(), 3, SCALE, out);
      expect(out.h).toBe(0);
    }
  });

  it('are the same however they are asked for, and another seed’s are others', () => {
    const d = ground(hill(0.3));
    const all = relief().stamps!.all(d);
    const later = relief().stamps!;
    // A tile's own list first, so the blocks are decided in another order.
    for (const [x, y] of [
      [60, 60],
      [3, 40],
    ] as const)
      later.near(d, tileKey(KEY.face, 12, KEY.x * 64 + x, KEY.y * 64 + y), 3);
    expect(words(later.all(d))).toEqual(words(all));
    expect(words(relief([], 'other').stamps!.all(d))).not.toEqual(words(all));
    // Every tile's list keeps the one order.
    const near = later.near(d, tileKey(KEY.face, 9, KEY.x * 8 + 3, KEY.y * 8 + 4), 12);
    const order = near.gullies.map((g) => later.all(d).gullies.indexOf(g));
    expect(order.length).toBeGreaterThan(3);
    expect(order.every((k) => k >= 0)).toBe(true);
    const again = later.near(d, tileKey(KEY.face, 9, KEY.x * 8 + 4, KEY.y * 8 + 4), 12);
    const shared = near.gullies.filter((g) => again.gullies.includes(g));
    expect(again.gullies.filter((g) => near.gullies.includes(g))).toEqual(shared);
  });

  it('lie on their ground: no rubble or cut far beyond its size', () => {
    const d = ground((x, y) => cliffs(x) + 60 * Math.sin(y / 5) * Math.sin(x / 11));
    const l = relief().stamps!.all(d);
    expect(l.fans.length).toBeGreaterThan(10);
    const out = sample();
    let laid = 0;
    let dug = 0;
    for (let y = 2; y < 254; y++)
      for (let x = 2; x < 254; x++) {
        const h0 = d.height[(y + 2) * TILE_STRIDE + x + 2]!;
        stampsAt(l, dirAt(x, y), R, h0, new Vec3d(), 3, SCALE, out);
        laid = Math.max(laid, out.laid);
        dug = Math.max(dug, out.dug);
      }
    expect(laid).toBeLessThan(2 * FINE_STAMPS.fan.thick.max);
    expect(dug).toBeLessThan(1.5 * FINE_STAMPS.gully.depth.max);
  });

  it('are packed to the bit', () => {
    const l = relief().stamps!.all(ground(cliffs));
    const list = { gullies: l.gullies.slice(0, 3), fans: l.fans.slice(0, 3) };
    const p = packStamps(list, [{ dir: dirAt(0, 0) }, { dir: dirAt(128, 0) }], R, 1000)!;
    const f = new Float32Array(p.buffer);
    for (const a of [0, 1]) {
      const [g0, gn, f0, fn] = p.subarray(a * STAMP_ANCHOR_WORDS, (a + 1) * STAMP_ANCHOR_WORDS);
      expect([gn, fn]).toEqual([list.gullies.length, list.fans.length]);
      list.gullies.forEach((g, k) => {
        const o = g0! - 1000 + k * GULLY_WORDS;
        expect([...f.subarray(o + 9, o + 15)]).toEqual(
          [g.length, g.depth, g.half, g.head, g.foot, g.taper].map(Math.fround),
        );
        expect([...f.subarray(o + 15, o + GULLY_WORDS)]).toEqual([...g.line]);
      });
      list.fans.forEach((g, k) => {
        const o = f0! - 1000 + k * FAN_WORDS;
        expect([...f.subarray(o + 6, o + 12)]).toEqual(
          [g.top, g.rest, g.round, g.reach, g.flat, g.half].map(Math.fround),
        );
        expect(p[o + 12]).toBe(g.rock);
      });
    }
  });

  it('have their gradient in closed form, and no step or crease', () => {
    for (const [d, kind] of [
      [ground(hill(0.3)), 'gullies'],
      [ground(cliffs), 'fans'],
    ] as const) {
      const all = relief().stamps!.all(d);
      const list = { gullies: [], fans: [], [kind]: all[kind].slice(0, 60) } as StampList;
      const pick = rng('stamps', 'points');
      const e = 0.05;
      const out = sample();
      const at = (p: Vec3d, h0: number) => stampsAt(list, p, R, h0, new Vec3d(), 3, SCALE, out).h;
      let seen = 0;
      for (const s of list[kind]) {
        for (let q = 0; q < 12; q++) {
          const p = s.at
            .clone()
            .addScaled(s.across, ((pick.nextFloat() - 0.5) * 60) / R)
            .addScaled(s.across.clone().cross(s.at), (pick.nextFloat() * 120) / R)
            .normalize();
          // Level ground 12 m under a fan's top, so the slope is the stamp's own.
          const h0 = 'top' in s ? s.top - 12 : 0;
          const u = s.across.clone().addScaled(p, -s.across.dot(p)).normalize();
          const h = at(p, h0);
          const g = out.g.dot(u);
          if (Math.abs(h) < 0.05) continue;
          seen++;
          const h1 = at(
            p
              .clone()
              .addScaled(u, e / R)
              .normalize(),
            h0,
          );
          const h2 = at(
            p
              .clone()
              .addScaled(u, -e / R)
              .normalize(),
            h0,
          );
          expect(Math.abs((h1 - h2) / (2 * e) - g)).toBeLessThan(0.02);
          // The slope turns by no more than a few percent a decimeter; where two rims cross, a
          // hand's breadth deep, over that depth.
          expect(Math.abs(h1 + h2 - 2 * h) / (e * e)).toBeLessThan(
            Math.max(0.6, 0.25 / Math.abs(h)),
          );
        }
      }
      expect(seen).toBeGreaterThan(100);
    }
  });

  it('give the snow one hollow at every level, past the walls too', () => {
    const w = relief().stamps!;
    const d = ground(hill(0.3));
    const out = sample();
    let seen = 0;
    let lip = 0;
    for (const g of w.all(d).gullies.slice(0, 80))
      for (const s of [0.3, 0.6, 0.8])
        for (let y = -45; y <= 45; y += 5) {
          const p = g.at
            .clone()
            .addScaled(g.along, (s * g.length) / R)
            .addScaled(g.across, y / R)
            .normalize();
          const at = [9, 10, 11, 12].map((level) => {
            const spacing = 3 * 2 ** (12 - level);
            const l = w.near(d, tileForDirection(p, level), spacing);
            stampsAt(l, p, R, 0, new Vec3d(), spacing, SCALE, out);
            return out.hollow;
          });
          expect(Math.max(...at) - Math.min(...at)).toBeLessThan(1e-9);
          if (at[3]! > 0) seen++;
          if (at[3]! > 0.05 && out.dug === 0) lip++;
        }
    expect(seen).toBeGreaterThan(1000);
    expect(lip).toBeGreaterThan(100);
  });

  it('end inside their data tile, the 40 m a deformation moves the ground included', () => {
    const w = relief().stamps!;
    for (const d of [ground(hill(0.3)), ground(cliffs)]) {
      const l = w.all(d);
      const out = sample();
      const m = 40 / SAMPLE;
      for (let k = 0; k <= 2000; k++) {
        const a = (k / 2000) * TILE_TEXELS;
        for (const [x, y] of [
          [m, a],
          [TILE_TEXELS - m, a],
          [a, m],
          [a, TILE_TEXELS - m],
        ] as const) {
          const h0 = d.height[(Math.round(y) + 2) * TILE_STRIDE + Math.round(x) + 2]!;
          expect(stampsAt(l, dirAt(x, y), R, h0, new Vec3d(), 3, SCALE, out).h).toBe(0);
        }
      }
    }
  });

  it('keep the gullies off the fans, and give the rubble one share at every level', () => {
    const d = ground((x, y) => cliffs(x) + 60 * Math.sin(y / 5) * Math.sin(x / 11));
    d.strata!.fill(encodeStrata(-40, 307));
    const w = relief().stamps!;
    const l = w.all(d);
    expect(l.fans.length).toBeGreaterThan(10);
    expect(l.fans.every((f) => f.rock === 307)).toBe(true);
    const out = sample();
    let both = 0;
    let covered = 0;
    for (let y = 2; y < 254; y += 0.5)
      for (let x = 2; x < 254; x += 0.5) {
        const p = dirAt(x, y);
        const h0 = dataHeight(d, x, y);
        stampsAt(l, p, R, h0, new Vec3d(), 3, SCALE, out);
        const { fan, dug } = out;
        if (fan > 0.5) covered++;
        if (fan > 0.5 && dug > 0.3) both++;
        // Where rubble lies thick it covers the ground whole.
        if (out.laid > 6) expect(fan).toBeGreaterThan(0.9);
        if (x % 8 !== 0 || y % 8 !== 0) continue;
        for (const level of [9, 10, 11, 12]) {
          const spacing = 3 * 2 ** (12 - level);
          const near = w.near(d, tileForDirection(p, level), spacing);
          stampsAt(near, p, R, h0, new Vec3d(), spacing, SCALE, out);
          expect(out.fan).toBeCloseTo(fan, 9);
        }
      }
    expect(l.gullies.length).toBeGreaterThan(20);
    expect(covered).toBeGreaterThan(500);
    expect(both).toBe(0);
  });

  it('thin away along a gully’s foot', () => {
    const l = relief().stamps!.all(ground(hill(0.3)));
    const free = l.gullies.filter((g) => g.taper === FINE_STAMPS.gully.taper);
    expect(free.length).toBeGreaterThan(l.gullies.length / 3);
    const out = sample();
    for (const g of free.slice(0, 40)) {
      // The depth and the width along the chord, over the line's own strays.
      const cut = (s: number) => {
        let deep = 0;
        let wide = 0;
        for (let y = -90; y <= 90; y += 1) {
          const p = g.at
            .clone()
            .addScaled(g.along, (s * g.length) / R)
            .addScaled(g.across, y / R)
            .normalize();
          const one = { gullies: [g], fans: [] };
          stampsAt(one, p, R, 0, new Vec3d(), 3, SCALE, out);
          deep = Math.max(deep, out.dug);
          if (out.dug > 0) wide++;
        }
        return { deep, wide };
      };
      const [a, b, c] = [cut(0.45), cut(0.7), cut(0.88)];
      expect(b.deep).toBeLessThan(0.75 * a.deep);
      expect(c.deep).toBeLessThan(0.15 * a.deep);
      expect(c.wide).toBeLessThan(0.75 * a.wide);
    }
  });

  it('come in with the vertices that carry them', () => {
    const d = ground(hill(0.3));
    const w = relief().stamps!;
    const g = w.all(d).gullies[0]!;
    const list = { gullies: [g], fans: [] };
    const p = g.at
      .clone()
      .addScaled(g.along, (0.4 * g.length) / R)
      .normalize();
    const out = sample();
    const deep = (spacing: number) => {
      let most = 0;
      for (let y = -60; y <= 60; y += 2)
        most = Math.max(
          most,
          stampsAt(
            list,
            p
              .clone()
              .addScaled(g.across, y / R)
              .normalize(),
            R,
            0,
            new Vec3d(),
            spacing,
            SCALE,
            out,
          ).dug,
        );
      return most;
    };
    expect(deep(3)).toBeGreaterThan(0.7 * g.depth);
    // What a tile's vertices miss of it counts as its error: less at each finer level.
    const under = (level: number, spacing: number) =>
      w.error(d, tileForDirection(g.at, level), spacing, SCALE);
    expect(under(9, 24)).toBeGreaterThan(0.3 * FINE_STAMPS.seen * g.depth);
    expect(under(11, 6)).toBeLessThan(under(9, 24));
    expect(under(12, 3)).toBeLessThan(under(11, 6));
    expect(under(8, 48)).toBe(0);
    // The relief keeps a tile's error for its data tile and its scales: the same asked again,
    // another tile's its own, and made anew once the scales change.
    const kept = relief();
    const [nine, eleven] = [tileForDirection(g.at, 9), tileForDirection(g.at, 11)];
    const made = (t: typeof nine, spacing: number) =>
      kept.stamps!.error(d, t, spacing, kept.heights.stamps);
    for (let again = 0; again < 2; again++) {
      expect(kept.stampError(d, nine, 24)).toBe(under(9, 24));
      expect(kept.stampError(d, eleven, 6)).toBe(under(11, 6));
    }
    expect(kept.setScales({ gullies: 2 })).toBe(true);
    expect(made(nine, 24)).toBeGreaterThan(under(9, 24));
    expect(kept.stampError(d, nine, 24)).toBe(made(nine, 24));
    expect(kept.stampError(d, eleven, 6)).toBe(made(eleven, 6));
    // Farther apart they draw it wider and shallower, and too far apart not at all.
    const far = deep(g.half / FINE_STAMPS.gully.resolved[1]);
    expect(far).toBeLessThan(0.65 * deep(3));
    expect(far).toBeGreaterThan(0.35 * deep(3));
    expect(deep(g.half / FINE_STAMPS.gully.resolved[0])).toBe(0);
    expect(w.near(d, tileKey(KEY.face, 8, KEY.x * 4, KEY.y * 4), 24).gullies.length).toBe(0);
  });
});
