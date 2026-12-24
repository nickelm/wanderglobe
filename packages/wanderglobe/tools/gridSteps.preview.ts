/**
 * The steps along the global grid's lines (WP-2.167): the tile kernel reads the 1.5 km global grid
 * by a spline whose pieces meet on the lines through the cells' centers, and a piece that does not
 * meet its neighbor leaves a straight cut there. This measures the level-6 data tiles, 48 m between
 * samples, on those lines against the 31 lines parallel to them in every cell, along both grid
 * directions:
 *
 * - `step`: how much the rise from one sample to the next differs from the mean of the rises before
 *   and after it (m), a cut within 48 m;
 * - `bend`: the slope over the next 144 m less the slope over the last 144 m (m/m), a crease;
 * - `cuts`: straight runs of `CUT.run` samples (380 m) or longer along one line whose steps are all
 *   of one sign and `CUT.step` m or more;
 * - `cliffs`: over the steepest tiles, the mean of a tile's relief (m), and the shares of the ground
 *   over 45° and 60° (%), the gaps on the lines left out: what a cure must keep.
 *
 * Half of the tiles are the steepest of the global grid, where the cuts stood; half are land drawn
 * at random. Env: `SEEDS` (1983,4,7,27), `TILES` (240 a seed), `TAG` (names the report). `AT=x,y,z`
 * takes one place instead: `TERMS=1` switches the kernel's terms off one at a time over the tile
 * there, with the global grid's spline alone last; without `TERMS` it draws the tile as a shaded relief from
 * above, light from the upper left, its grid lines ticked on the edges. Several places are given as
 * `AT=x,y,z;x,y,z`. Writes `tools/out/wp2167/steps-<tag>-<seeds>.json` and
 * `relief-<tag>-<seed>-<n>.png`.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { rng } from '../src/core/rng';
import {
  TILE_TEXELS,
  tileForDirection,
  tileKeyString,
  tileSampleDirection,
  tileSampleIndex,
} from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import { TILE_SYNTH_TUNING, TileSynthesizer, tileSettlements } from '../src/world/gpu/tileSynth';
import type { TileData } from '../src/world/gpu/tileSynth';
import { splineMapSampler } from '../src/world/water/ground';
import { encodePng } from './png';
import { walkabilityWorld } from './walkabilityWorld';
import type { WalkabilityWorld } from './walkabilityWorld';

const SEEDS = (process.env.SEEDS ?? '1983,4,7,27').split(',');
const TILES = Number(process.env.TILES ?? 240);
const TAG = process.env.TAG ?? 'now';
const AT = process.env.AT?.split(';').map((p) => p.split(',').map(Number));
const OUT = join(import.meta.dirname, 'out/wp2167');
const LEVEL = 6;
const CUT = { run: 8, step: 10 };
const num = (v: number, d = 2) => Number(v.toFixed(d));

interface Cut {
  /** The cut's middle, its length (m), the mean step (m), and whether it lies on a grid line. */
  at: [number, number, number];
  length: number;
  step: number;
  phase: number;
  on: boolean;
  tile: string;
}

/** The cuts are counted again by their mean step (m). */
const SIZES = [10, 15, 20, 30, 50, 80];

/** What is counted per phase, the samples' place between two of the grid's lines. */
class Phases {
  readonly count: Float64Array;
  readonly square: Float64Array;
  readonly most: Float64Array;
  readonly over: Float64Array;
  readonly bend: Float64Array;
  readonly bendOver: Float64Array;
  readonly runs: Float64Array;
  readonly cuts: Cut[] = [];
  readonly cliffs = { relief: 0, tiles: 0, over45: 0, over60: 0, all: 0 };

  constructor(
    readonly per: number,
    readonly spacing: number,
  ) {
    const make = () => new Float64Array(per);
    this.count = make();
    this.square = make();
    this.most = make();
    this.over = make();
    this.bend = make();
    this.bendOver = make();
    this.runs = make();
  }

  /** A tile's heights: the gaps between samples k and k + 1 along both axes. */
  add(key: TileKey, height: Float32Array, steep = true): void {
    const half = this.per / 2;
    if (steep) this.cliff(height);
    for (const across of [0, 1]) {
      const at = (k: number, l: number) =>
        height[across ? tileSampleIndex(l, k) : tileSampleIndex(k, l)]!;
      for (let k = 1; k < TILE_TEXELS - 2; k++) {
        // Phase 0 is the gap that ends on a line, where the line's own sample falls to either side.
        const phase = (k + 1 - half + this.per * 64) % this.per;
        let run = 0;
        let sum = 0;
        const end = (l: number) => {
          if (Math.abs(run) >= CUT.run) {
            this.runs[phase]!++;
            const [sx, sy] = across
              ? [l - Math.abs(run) / 2, k + 0.5]
              : [k + 0.5, l - Math.abs(run) / 2];
            const d = tileSampleDirection(key, sx, sy, new Vec3d());
            this.cuts.push({
              at: [num(d.x, 6), num(d.y, 6), num(d.z, 6)],
              length: Math.round(Math.abs(run) * this.spacing),
              step: num(sum / Math.abs(run), 1),
              phase,
              on: phase === 0 || phase === 1,
              tile: tileKeyString(key),
            });
          }
          run = 0;
          sum = 0;
        };
        for (let l = 0; l < TILE_TEXELS; l++) {
          const a = at(k - 1, l);
          const b = at(k, l);
          const c = at(k + 1, l);
          const d = at(k + 2, l);
          if (a <= 0 && b <= 0 && c <= 0 && d <= 0) {
            end(l);
            continue;
          }
          // Beside a line across this one only that line's own cut would show.
          const beside = (l - half + this.per * 64) % this.per;
          if (beside <= 1 || beside === this.per - 1) continue;
          const step = c - b - 0.5 * (b - a + d - c);
          this.count[phase]!++;
          this.square[phase]! += step * step;
          this.most[phase] = Math.max(this.most[phase]!, Math.abs(step));
          if (Math.abs(step) >= CUT.step) {
            this.over[phase]!++;
            if (run !== 0 && Math.sign(run) !== Math.sign(step)) end(l);
            run += Math.sign(step);
            sum += Math.abs(step);
          } else end(l);
          if (k >= 3 && k < TILE_TEXELS - 3) {
            // At sample k + 1, so phase 0 is the line itself.
            const bend = (at(k + 4, l) - 2 * c + at(k - 2, l)) / (3 * this.spacing);
            this.bend[phase]! += bend * bend;
            if (Math.abs(bend) >= 0.25) this.bendOver[phase]!++;
          }
        }
        end(TILE_TEXELS);
      }
    }
  }

  private cliff(height: Float32Array): void {
    const c = this.cliffs;
    const half = this.per / 2;
    let lo = Infinity;
    let hi = -Infinity;
    const at = (x: number, y: number) => height[tileSampleIndex(x, y)]!;
    for (let y = 0; y < TILE_TEXELS; y++)
      for (let x = 0; x < TILE_TEXELS; x++) {
        const h = at(x, y);
        lo = Math.min(lo, h);
        hi = Math.max(hi, h);
        const [px, py] = [(x + 1 + half) % this.per, (y + 1 + half) % this.per];
        if (h <= 0 || px <= 1 || py <= 1) continue;
        const slope = Math.hypot(at(x + 1, y) - h, at(x, y + 1) - h) / this.spacing;
        c.all++;
        if (slope > 1) c.over45++;
        if (slope > Math.sqrt(3)) c.over60++;
      }
    c.relief += hi - lo;
    c.tiles++;
  }

  /** The lines (the gaps on both sides of them) against the gaps between them. */
  table() {
    const n = this.per;
    const on = (a: Float64Array) => 0.5 * (a[0]! + a[1]!);
    const off = (a: Float64Array) => {
      const rest = Array.from(a.slice(4, n - 2));
      return {
        mean: rest.reduce((x, y) => x + y, 0) / rest.length,
        most: Math.max(...rest),
      };
    };
    const rms = (a: Float64Array) => a.map((v, i) => Math.sqrt(v / Math.max(1, this.count[i]!)));
    const row = (a: Float64Array, line: number, d: number) => {
      const o = off(a);
      return { line: num(line, d), between: num(o.mean, d), betweenMost: num(o.most, d) };
    };
    return {
      stepRms: row(rms(this.square), Math.max(...rms(this.square).slice(0, 2)), 3),
      stepMost: row(this.most, Math.max(this.most[0]!, this.most[1]!), 1),
      stepsOver: row(this.over, Math.max(this.over[0]!, this.over[1]!), 1),
      cuts: row(this.runs, Math.max(this.runs[0]!, this.runs[1]!), 2),
      bendRms: row(rms(this.bend), rms(this.bend)[0]!, 4),
      bendsOver: row(this.bendOver, this.bendOver[0]!, 1),
      samples: Math.round(on(this.count)),
      bySize: Object.fromEntries(
        SIZES.map((size) => {
          const a = new Float64Array(n);
          for (const c of this.cuts) if (c.step >= size) a[c.phase]!++;
          return [size, row(a, Math.max(a[0]!, a[1]!), 1)];
        }),
      ),
      phases: { cuts: Array.from(this.runs), stepsOver: Array.from(this.over) },
      cliffs: {
        relief: num(this.cliffs.relief / Math.max(1, this.cliffs.tiles), 1),
        over45: num((100 * this.cliffs.over45) / Math.max(1, this.cliffs.all), 3),
        over60: num((100 * this.cliffs.over60) / Math.max(1, this.cliffs.all), 3),
      },
    };
  }
}

/** The steepest level-6 tiles of the global grid, and as many of the rest of the land at random. */
function chosen(w: WalkabilityWorld, seed: string): TileKey[] {
  const n = w.global.n;
  const per = 1 << LEVEL;
  const cells = n / per;
  const h = w.global.height;
  const land: { key: TileKey; relief: number }[] = [];
  for (let face = 0; face < 6; face++)
    for (let y = 0; y < per; y++)
      for (let x = 0; x < per; x++) {
        let relief = 0;
        let dry = 0;
        for (let j = 0; j < cells; j++)
          for (let i = 0; i < cells; i++) {
            const c = (face * n + y * cells + j) * n + x * cells + i;
            if (h[c]! > 0) dry++;
            if (i > 0) relief = Math.max(relief, Math.abs(h[c]! - h[c - 1]!));
            if (j > 0) relief = Math.max(relief, Math.abs(h[c]! - h[c - n]!));
          }
        if (dry > 0.7 * cells * cells)
          land.push({ key: { face: face as TileKey['face'], level: LEVEL, x, y }, relief });
      }
  land.sort((a, b) => b.relief - a.relief);
  const steep = land.splice(0, Math.ceil(TILES / 2));
  const r = rng(seed, 'grid-steps');
  const rest = Array.from(
    { length: Math.min(land.length, Math.floor(TILES / 2)) },
    () => land.splice(Math.floor(r.nextFloat() * land.length), 1)[0]!,
  );
  return [...steep, ...rest].map((t) => t.key);
}

const line = (t: ReturnType<Phases['table']>) =>
  (['stepRms', 'stepMost', 'stepsOver', 'cuts', 'bendRms', 'bendsOver'] as const)
    .map((k) => `${k} ${t[k].line} / ${t[k].between} (${t[k].betweenMost})`)
    .join('; ');

it.skipIf(AT)('the steps along the grid lines', async () => {
  mkdirSync(OUT, { recursive: true });
  const report: Record<string, unknown> = {};
  for (const seed of SEEDS) {
    const w = await walkabilityWorld(seed);
    const per = (TILE_TEXELS << LEVEL) / w.global.n;
    const spacing = (w.params.radius * Math.PI) / 2 / (TILE_TEXELS << LEVEL);
    const p = new Phases(per, spacing);
    const keys = chosen(w, seed);
    let ms = 0;
    for (let i = 0; i < keys.length; i += 8) {
      const t0 = performance.now();
      const got = await w.tiles(keys.slice(i, i + 8));
      ms += performance.now() - t0;
      got.forEach((t, j) => p.add(t.key, t.height, i + j < Math.ceil(TILES / 2)));
    }
    p.cuts.sort((a, b) => b.step * b.length - a.step * a.length);
    const table = p.table();
    report[seed] = {
      ...table,
      tiles: keys.length,
      synthMs: Math.round(ms),
      worst: p.cuts.filter((c) => c.on).slice(0, 12),
      worstBetween: p.cuts.filter((c) => !c.on).slice(0, 6),
    };
    console.log(
      `seed ${seed}, ${keys.length} tiles, line / between (most): ${line(table)}; by size ${JSON.stringify(table.bySize)}; cliffs ${JSON.stringify(table.cliffs)}`,
    );
    writeFileSync(
      join(OUT, `steps-${TAG}-${SEEDS.join('-')}.json`),
      JSON.stringify(report, null, 1),
    );
  }
});

/** A tile from above, two pixels a sample: light from the upper left, and ticks at the grid lines. */
function relief(height: Float32Array, per: number, spacing: number): Buffer {
  const size = 2 * TILE_TEXELS;
  const rgb = new Uint8Array(size * size * 3);
  const at = (x: number, y: number) => height[tileSampleIndex(x, y)]!;
  for (let py = 0; py < size; py++)
    for (let px = 0; px < size; px++) {
      const x = px >> 1;
      const y = TILE_TEXELS - 1 - (py >> 1);
      const gx = (at(x + 1, y) - at(x, y)) / spacing;
      const gy = (at(x, y + 1) - at(x, y)) / spacing;
      const light = (0.55 * gx - 0.55 * gy + 0.63) / Math.hypot(gx, gy, 1);
      let v = 40 + 205 * Math.max(0, Math.min(1, light));
      const edge = Math.min(px, py, size - 1 - px, size - 1 - py) < 6;
      if (edge && ((px < 6 || px >= size - 6 ? y : x) + per / 2) % per === 0) v = 0;
      const wet = at(x, y) <= 0;
      rgb.set([wet ? v * 0.5 : v, wet ? v * 0.7 : v, v], (py * size + px) * 3);
    }
  return encodePng(size, size, rgb);
}

it.runIf(AT && process.env.TERMS !== '1')('the tiles at the places from above', async () => {
  mkdirSync(OUT, { recursive: true });
  const seed = SEEDS[0]!;
  const w = await walkabilityWorld(seed);
  const per = (TILE_TEXELS << LEVEL) / w.global.n;
  const spacing = (w.params.radius * Math.PI) / 2 / (TILE_TEXELS << LEVEL);
  for (const [i, a] of AT!.entries()) {
    const key = tileForDirection(new Vec3d(a[0]!, a[1]!, a[2]!).normalize(), LEVEL);
    const [t] = await w.tiles([key]);
    writeFileSync(join(OUT, `relief-${TAG}-${seed}-${i}.png`), relief(t!.height, per, spacing));
    console.log(
      `${i}: tile ${tileKeyString(key)}, ${num(t!.minHeight, 0)} to ${num(t!.maxHeight, 0)} m`,
    );
  }
});

it.runIf(AT && process.env.TERMS === '1')('the terms of the kernel at one place', async () => {
  mkdirSync(OUT, { recursive: true });
  const seed = SEEDS[0]!;
  const w = await walkabilityWorld(seed);
  const { global, params, built } = w;
  const f = global.finish;
  const at = new Vec3d(AT![0]![0]!, AT![0]![1]!, AT![0]![2]!).normalize();
  const key = tileForDirection(at, LEVEL);
  const per = (TILE_TEXELS << LEVEL) / global.n;
  const spacing = (params.radius * Math.PI) / 2 / (TILE_TEXELS << LEVEL);
  const say = (name: string, height: Float32Array) => {
    const p = new Phases(per, spacing);
    p.add(key, height);
    const c = p.cuts.filter((v) => v.on).sort((a, b) => b.step * b.length - a.step * a.length)[0];
    console.log(
      `${name.padEnd(34)} ${line(p.table())}; worst ${c ? `${c.step} m over ${c.length} m at ${c.at.join(',')}` : 'none'}`,
    );
  };
  const [whole] = await w.tiles([key]);
  say('as drawn, with the water', whole!.height);
  const make = (tuning: Partial<typeof TILE_SYNTH_TUNING>, o: Record<string, unknown> = {}) =>
    new TileSynthesizer(global.grid, {
      seed: params.seed,
      reliefScale: params.reliefScale,
      radius: params.radius,
      biome: f.biome,
      lakeDepth: f.drainage.lakeDepth,
      height: global.height,
      forest: f.forest,
      treeline: f.treeline,
      valleyFloor: f.display.valleyFloor,
      lithology: f.lithology,
      geology: global.geology,
      province: f.province,
      basinCell: f.drainage.basinCell,
      basinLevel: f.drainage.basinLevel,
      index: w.index,
      water: 'planned',
      settlements: tileSettlements(built.graph.settlements),
      tuning,
      ...o,
    });
  const none: Partial<typeof TILE_SYNTH_TUNING> = {
    landformStamps: 0,
    microRelief: 0,
    hillRelief: 0,
    layeredRemap: 0,
    gullies: 0,
    alpineRelief: [0, 0],
    detailPlains: 0,
    detailPerUplift: 0,
  };
  const rows: [string, Partial<typeof TILE_SYNTH_TUNING>, Record<string, unknown>?][] = [
    ['without the water', {}],
    ['also without the stamps', { landformStamps: 0 }],
    ['… the relief at 50 to 500 m', { landformStamps: 0, microRelief: 0 }],
    ['… the hill country', { landformStamps: 0, microRelief: 0, hillRelief: 0 }],
    [
      '… the layered rock',
      { landformStamps: 0, microRelief: 0, hillRelief: 0, layeredRemap: 0 },
      { geology: undefined },
    ],
    [
      '… the gullies',
      { ...none, alpineRelief: [1150, 900], detailPlains: 6, detailPerUplift: 0.008 },
      { geology: undefined },
    ],
    [
      '… the alpine ridges',
      { ...none, detailPlains: 6, detailPerUplift: 0.008 },
      { geology: undefined },
    ],
    ['… the detail: the grid alone', none, { geology: undefined }],
  ];
  let last: TileData | null = null;
  for (const [name, tuning, o] of rows) {
    const s = make(tuning, o);
    [last] = (await s.bare([key])) as [TileData];
    say(name, last.height);
    s.dispose();
  }
  // The global grid's spline by itself, from the CPU.
  const spline = splineMapSampler(global.height, global.n);
  const flat = new Float32Array(last!.height.length);
  let off = 0;
  for (let y = 0; y <= TILE_TEXELS; y++)
    for (let x = 0; x <= TILE_TEXELS; x++) {
      const i = tileSampleIndex(x, y);
      flat[i] = spline(tileSampleDirection(key, x, y));
      off = Math.max(off, Math.abs(flat[i]! - last!.height[i]!));
    }
  say(`the CPU's spline (off by ${num(off, 3)} m)`, flat);
  expect(whole).toBeTruthy();
});
