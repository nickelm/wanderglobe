/**
 * The water's statistics per world: the rivers' widths, bends and banks, and what the water makes,
 * counted by kind and cause. The checks of its rules are in `waterChecks.preview.ts`.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/water.preview.ts
 *
 * Env: SEED (default 1983), STATIONS (default 240), WATER=0 (before the water stage), TAG,
 * OUT (default tools/out/water) → `stats-<seed>-<tag>.json`, and the same as Markdown tables in
 * `stats-<seed>-<tag>.md` and on the console.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { riverInvariants, median } from '../src/world/channels/invariants';
import { EX, EX_FLAGS, EXTRA_FIELDS } from '../src/world/water/types';
import {
  bankStats,
  bendLengths,
  percentiles,
  reaches,
  stations,
  waterCounts,
  waterTables,
  widthsByType,
} from './waterStats';
import { waterWorld } from './waterWorld';

const r1 = (x: number) => Math.round(x * 10) / 10;
const short = (_: string, v: unknown) => (typeof v === 'number' ? Number(v.toPrecision(6)) : v);
const r2 = (x: number) => Math.round(x * 100) / 100;

it('measures the water', async () => {
  const out = process.env.OUT ?? 'tools/out/water';
  mkdirSync(out, { recursive: true });
  const w = await waterWorld();
  const tag = process.env.TAG ?? (process.env.WATER === '0' ? 'before' : 'after');
  const rs = reaches(w);
  const km = rs.reduce((a, r) => a + r.length, 0) / 1000;
  const widths = percentiles(
    rs.map((r) => [r.width, r.length]),
    [0.05, 0.25, 0.5, 0.75, 0.9, 0.99, 1],
  );
  const over = (x: number) =>
    rs.filter((r) => r.width >= x).reduce((a, r) => a + r.length, 0) / 1000;
  const low = rs.filter((r) => r.gradient < 0.002 && r.length > 10 * r.width);
  const steep = rs.filter((r) => r.gradient > 0.02);
  // A river's line through a lake is not drawn: the lowland reaches outside them.
  const extra = w.water?.plan.pool.extra;
  const open = low.filter((r) => {
    let drowned = 0;
    for (let s = r.from; s < r.to && extra; s++)
      if ((extra[s * EXTRA_FIELDS + EX.type]! & EX_FLAGS.drowned) !== 0) drowned++;
    return 2 * drowned < r.to - r.from;
  });
  const inv = riverInvariants(w.index, w.global.finish.rivers.downstream, {
    radius: w.params.radius,
    cellSize: ((Math.PI / 2) * w.params.radius) / w.global.n,
  });
  const banks = await bankStats(w, stations(w, Number(process.env.STATIONS ?? 240)));
  const counts = waterCounts(w);
  const sorted = [...banks.heights].sort((a, b) => a - b);
  const stats = {
    seed: String(w.params.seed),
    tag,
    river_km: Math.round(km),
    width_m: {
      p5: r1(widths[0]!),
      p25: r1(widths[1]!),
      p50: r1(widths[2]!),
      p75: r1(widths[3]!),
      p90: r1(widths[4]!),
      p99: r1(widths[5]!),
      max: r1(widths[6]!),
    },
    km_over: {
      w50: Math.round(over(50)),
      w100: Math.round(over(100)),
      w200: Math.round(over(200)),
      w300: Math.round(over(300)),
    },
    sinuosity: {
      lowland: percentiles(
        low.map((r) => [r.sinuosity, r.length]),
        [0.1, 0.5, 0.9],
      ).map(r2),
      lowlandOutsideLakes: percentiles(
        open.map((r) => [r.sinuosity, r.length]),
        [0.1, 0.5, 0.9],
      ).map(r2),
      steep: percentiles(
        steep.map((r) => [r.sinuosity, r.length]),
        [0.1, 0.5, 0.9],
      ).map(r2),
    },
    bends: (({ cv, count, median: m }) => ({
      cv: r2(cv),
      count,
      medianHalfWavelengthWidths: r1(m),
    }))(bendLengths(w)),
    bank_height_m: {
      p10: r2(sorted[Math.floor(0.1 * sorted.length)]!),
      p50: r2(median(banks.heights)),
      p90: r2(sorted[Math.floor(0.9 * sorted.length)]!),
    },
    bank_at: banks.at.map((a) => ({ past: a.past, p50: r2(a.p50), p90: r2(a.p90) })),
    perched_share: r2(banks.perched),
    surface_rises: inv.surfaceRises,
    junction_rises: inv.junctionRises,
    width_by_type: widthsByType(w),
    counts,
  };
  const name = join(out, `stats-${w.params.seed}-${tag}`);
  writeFileSync(`${name}.json`, JSON.stringify(stats, short, 1));
  const tables = waterTables(stats);
  writeFileSync(`${name}.md`, tables);
  console.log(tables);
}, 7_200_000);
