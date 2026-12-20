/**
 * Detail retention measured (WP-2.102, D-535, D-546): how much of the ground's high band the
 * roads' formations keep, against the ground beside them, on a world's real roads.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/detailRetention.preview.ts
 *
 * Env: ALIGNMENTS (required: a record of tools/alignment.preview.ts, SAVE), SEED (1983), GRES,
 *   DETAIL_LEVEL (12: the render detail's finest level, D-175; at the default 9 the high band is
 *   small), PER_CLASS (12: sites per retention class), OUT (tools/out/wp2102).
 *
 * At each site, a stretch of road 120 m long in the middle of a corridor run long enough to
 * be clear of the pinned ends' fades, sampled every 0.5 m on the drawn ground's CPU twin
 * (tools/editsTwin.ts) along three lines: the centerline, and on either side a line 15 m past
 * the reach of the road's banks, kept where no edit touches it. Each line's high band is its
 * height less its Gaussian smoothing at σ = 3.75 m, whose response is a half at the cutoff's 20 m
 * as `highBandWeight`'s is; the measure is its root mean square. The first measure is the
 * kernel's own band: the root mean square of what the edits keep on the centerline (the
 * surface less the one with no high band handed to the edits) against that of the band
 * (`renderDetailBands`' `high`) along the lines beside. The Gaussian measures, the second set,
 * read the retained detail through the filter a second time, so it comes out under `κ`. The ratio of the formation's
 * to the ground's beside it is what the road keeps of the ground's detail, which the design
 * puts at `κ` (D-541); before WP-2.102 it is the formation's with no high band handed to the
 * edits. The design's own vertical curves, longer than the cutoff, add a little.
 *
 * Output: OUT/detail-retention-<seed>.json and a table on the log.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deserialize } from 'node:v8';
import { it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { terrainEditsFor } from '../src/world/edits';
import type { CorridorEdit } from '../src/world/edits';
import { TileSynthesizer } from '../src/world/gpu/tileSynth';
import { alignmentCorridors, mouthTerraform } from '../src/world/networks/alignments';
import type { Alignments } from '../src/world/networks/alignments';
import { boreHolds, tunnelInteriors, tunnelRecords } from '../src/world/networks/tunnels';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { RiverIndex } from '../src/world/riverIndex';
import { RENDER_DETAIL } from '../src/render/common/terrain/tileMesh';
import { testGpu } from '../tests/gpu/device';
import { EditsTwin } from './editsTwin';
import { previewWorld } from './previewWorld';

const env = process.env;
const STEP = 0.5;
const SIGMA = 3.75;
const LENGTH = 120;

/** Root mean square of the line's high band: the samples less their Gaussian smoothing. */
function highRms(z: readonly number[]): number {
  const r = Math.ceil((4 * SIGMA) / STEP);
  const w: number[] = [];
  for (let k = -r; k <= r; k++) w.push(Math.exp(-0.5 * ((k * STEP) / SIGMA) ** 2));
  const sw = w.reduce((a, b) => a + b, 0);
  let sum = 0;
  let n = 0;
  for (let i = r; i < z.length - r; i++) {
    let m = 0;
    for (let k = -r; k <= r; k++) m += w[k + r]! * z[i + k]!;
    const d = z[i]! - m / sw;
    sum += d * d;
    n++;
  }
  return Math.sqrt(sum / Math.max(1, n));
}

/** A corridor's centerline as unit directions and arc lengths (m). */
function lineOf(c: CorridorEdit, radius: number): { p: Vec3d[]; s: number[] } {
  const p: Vec3d[] = [];
  const s: number[] = [];
  for (let i = 0; i < c.points.length; i += 3) {
    const v = new Vec3d(c.points[i]!, c.points[i + 1]!, c.points[i + 2]!);
    s.push(p.length ? s[s.length - 1]! + v.distanceTo(p[p.length - 1]!) * radius : 0);
    p.push(v);
  }
  return { p, s };
}

/** The point at arc length `at` (m), `y` m to its left. */
function pointAt(l: { p: Vec3d[]; s: number[] }, at: number, y: number, radius: number): Vec3d {
  let i = 1;
  while (i < l.s.length - 1 && l.s[i]! < at) i++;
  const a = l.p[i - 1]!;
  const b = l.p[i]!;
  const t = (at - l.s[i - 1]!) / Math.max(1e-9, l.s[i]! - l.s[i - 1]!);
  const q = a
    .clone()
    .scale(1 - t)
    .addScaled(b, t)
    .normalize();
  const tangent = b.clone().sub(a).normalize();
  const left = q.clone().cross(tangent).normalize();
  return q.addScaled(left, y / radius).normalize();
}

const rms = (v: readonly number[]) => Math.sqrt(v.reduce((a, b) => a + b * b, 0) / v.length);

const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)]! : NaN;
};

it(
  'measures the high band kept on the formations',
  async () => {
    if (!env.ALIGNMENTS) throw new Error('ALIGNMENTS=path to a saved record is required');
    RENDER_DETAIL.finestLevel = Number(env.DETAIL_LEVEL ?? 12);
    const seed = env.SEED ?? '1983';
    const perClass = Number(env.PER_CLASS ?? 12);
    const outDir = env.OUT ?? join(import.meta.dirname!, 'out', 'wp2102');
    mkdirSync(outDir, { recursive: true });
    const params = { ...DEFAULT_PLANET_PARAMS, seed };
    const R = params.radius;
    const gpu = await testGpu();
    if (!gpu) throw new Error('No WebGPU adapter');
    const { world, global } = await previewWorld(
      gpu,
      params,
      COARSE_RESOLUTION,
      Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION),
    );
    const al = deserialize(readFileSync(env.ALIGNMENTS)) as Alignments;
    const riverIndex = new RiverIndex(global.finish.rivers, {
      height: global.height,
      radius: R,
      lakeDepth: global.finish.drainage.lakeDepth,
      channels: global.finish.channels,
    });
    const records = tunnelRecords(al);
    const edits = terrainEditsFor({
      radius: R,
      channels: riverIndex,
      corridors: alignmentCorridors(al, params.seed, global.geology ?? null),
      mouths: mouthTerraform(al),
      bores: boreHolds(records),
      interiors: tunnelInteriors(records, R),
    });
    const synth = new TileSynthesizer(global.grid, {
      seed: params.seed,
      reliefScale: params.reliefScale,
      radius: R,
      biome: global.finish.biome,
      lakeDepth: global.finish.drainage.lakeDepth,
      height: global.height,
      forest: global.finish.forest,
      treeline: global.finish.treeline,
      windEast: world.maps.windEast,
      windNorth: world.maps.windNorth,
      lithology: global.finish.lithology,
      geology: global.geology,
      province: global.finish.province,
      basinCell: global.finish.drainage.basinCell,
      basinLevel: global.finish.drainage.basinLevel,
      index: riverIndex,
    });
    const twin = new EditsTwin(synth, edits, params);

    // Corridor runs by retention class, long enough, spread over the record.
    const byClass = new Map<number, CorridorEdit[]>();
    for (const c of edits.corridors) {
      if (!c.retain) continue;
      const l = lineOf(c, R);
      if (l.s[l.s.length - 1]! < LENGTH + 2 * c.retain.fade[1] + 40) continue;
      const list = byClass.get(c.retain.surface) ?? [];
      list.push(c);
      byClass.set(c.retain.surface, list);
    }
    interface Site {
      kappa: number;
      retained: number;
      band: number;
      besideBand: number;
      beside: number;
      after: number;
      before: number;
      exact: number;
    }
    const sites: Site[] = [];
    for (const [kappa, list] of [...byClass].sort((a, b) => a[0] - b[0])) {
      const stride = Math.max(1, Math.floor(list.length / perClass));
      let taken = 0;
      for (let k = 0; k < list.length && taken < perClass; k += stride) {
        const c = list[k]!;
        const l = lineOf(c, R);
        const mid = 0.5 * l.s[l.s.length - 1]!;
        const out = c.halfWidth + c.reach + 15;
        const lines = [0, out, -out].map((y) => {
          const pts: Vec3d[] = [];
          for (let a = mid - LENGTH / 2; a <= mid + LENGTH / 2; a += STEP)
            pts.push(pointAt(l, a, y, R));
          return pts;
        });
        await twin.load(lines.flat().filter((_, i) => i % 40 === 0));
        const center: number[] = [];
        const plain: number[] = [];
        let exact = 0;
        let exactN = 0;
        for (const d of lines[0]!) {
          const h = twin.base(d);
          const hi = twin.lastHigh;
          const after = edits.apply(d, h, hi);
          const before = edits.apply(d, h, 0);
          center.push(after);
          plain.push(before);
          if (Math.abs(hi) > 0.02) {
            exact += (after - before) / hi;
            exactN++;
          }
        }
        const beside: number[] = [];
        const besideBand: number[] = [];
        for (const side of [lines[1]!, lines[2]!]) {
          const z: number[] = [];
          let band = 0;
          let touched = false;
          for (const d of side) {
            const h = twin.base(d);
            const f = edits.apply(d, h, twin.lastHigh);
            if (Math.abs(f - h) > 1e-6) touched = true;
            z.push(h);
            band += twin.lastHigh * twin.lastHigh;
          }
          if (touched) continue;
          beside.push(highRms(z));
          besideBand.push(Math.sqrt(band / side.length));
        }
        if (beside.length === 0) continue;
        taken++;
        sites.push({
          kappa,
          beside: beside.reduce((a, b) => a + b, 0) / beside.length,
          after: highRms(center),
          before: highRms(plain),
          retained: highRms(center.map((z, i) => z - plain[i]!)),
          band: rms(center.map((z, i) => z - plain[i]!)),
          besideBand: besideBand.reduce((a, b) => a + b, 0) / besideBand.length,
          exact: exactN ? exact / exactN : NaN,
        });
      }
    }
    const rows: string[] = [
      `Detail retention, seed ${seed}, render detail to level ${RENDER_DETAIL.finestLevel}`,
      '| κ | sites | band on the formation / beside | band beside (cm rms) | ground beside (cm rms) | formation before (cm) | after (cm) | retained (cm) | retained / beside | after / beside | before / beside | κ read back |',
      '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ];
    const summary: Record<string, unknown>[] = [];
    for (const kappa of [...new Set(sites.map((s) => s.kappa))].sort((a, b) => a - b)) {
      const of = sites.filter((s) => s.kappa === kappa);
      const row = {
        kappa,
        sites: of.length,
        beside: median(of.map((s) => s.beside)),
        before: median(of.map((s) => s.before)),
        after: median(of.map((s) => s.after)),
        bandRatio: median(of.map((s) => s.band / s.besideBand)),
        besideBand: median(of.map((s) => s.besideBand)),
        retained: median(of.map((s) => s.retained)),
        ratioRetained: median(of.map((s) => s.retained / s.beside)),
        ratioAfter: median(of.map((s) => s.after / s.beside)),
        ratioBefore: median(of.map((s) => s.before / s.beside)),
        readBack: median(of.map((s) => s.exact).filter((x) => !Number.isNaN(x))),
      };
      summary.push(row);
      rows.push(
        `| ${kappa} | ${row.sites} | ${row.bandRatio.toFixed(3)} | ${(row.besideBand * 100).toFixed(1)} | ${(row.beside * 100).toFixed(1)} | ${(row.before * 100).toFixed(1)} | ${(row.after * 100).toFixed(1)} | ${(row.retained * 100).toFixed(2)} | ${row.ratioRetained.toFixed(3)} | ${row.ratioAfter.toFixed(3)} | ${row.ratioBefore.toFixed(3)} | ${row.readBack.toFixed(3)} |`,
      );
    }
    console.log(rows.join('\n'));
    writeFileSync(
      join(outDir, `detail-retention-${seed}.json`),
      JSON.stringify({ seed, finestLevel: RENDER_DETAIL.finestLevel, summary, sites }, null, 2),
    );
    writeFileSync(join(outDir, `detail-retention-${seed}.md`), rows.join('\n') + '\n');
  },
  4 * 3600_000,
);
