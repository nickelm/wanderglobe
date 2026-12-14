/**
 * The settle pass's study (WP-2.94b, D-492, D-500; D-577): a CPU reference of P-042's settle pass
 * on the benchmark sites' windows, to size the edit pages and judge the pass before it is built
 * on the GPU. Nothing here is stored or read by the app.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/settle.preview.ts
 *
 * Env: ALIGNMENTS (required: a record of tools/alignment.preview.ts, SAVE), SEED (1983), GRES,
 *   SITES (tools/bench/edits.json), OUT (tools/out/wp294b/settle), HALF (a window's half-width,
 *   70 m), REPOSE (the angle of repose as a run, m per m of height: 1.5), THERMAL (20), DIFFUSE
 *   (5), BLOCK (a page block's edge in cells: 16), RAMP (the residual eased in over this many
 *   cells from the held ones: 0), TAG (a suffix for the output's names).
 *
 * On each window round a benchmark site that is not a portal (`junction`, `switchback`,
 * `shortBore`, `rock`, `window`, and the benchmark cuttings and gorges), on a 1 m raster:
 *
 * 1. the base and the final surface through the CPU twin (tools/editsTwin.ts, as the edits
 *    report's scan);
 * 2. the cells the pass may move: within 10 m of an earthwork deeper than 1 m, where the edits
 *    moved the ground (more than 5 cm, widened by 2 m); held are the formation (the stack's
 *    cover over 0.99), the protected channels, the openings and everything else;
 * 3. `THERMAL` iterations of thermal settling to the repose (Jacobi, eight neighbors, only
 *    between free cells, half the excess over the repose moved, shared by the excess), then
 *    `DIFFUSE` of diffusion (κ = 0.2, four neighbors) on fresh fill (the final above the base);
 * 4. the residual, settled − final, as int8 decimeters (D-500), and the pages' size: blocks of
 *    `BLOCK` × `BLOCK` cells holding any non-zero residual, a byte a cell and 8 bytes a block;
 * 5. the spikes (edits/checks.ts, the edits report's threshold) before and after.
 *
 * Extrapolated to the world: the windows' block bytes per m² of free cells times the world's
 * bank area (`banks`: every road point on the ground more than 1 m off its ground, its length
 * times twice its banks' width, 2 · depth + 3 m).
 *
 * Output: OUT/settle-<seed>.md and OUT/settle-<seed>.json.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deserialize } from 'node:v8';
import { it } from 'vitest';
import { latLonToDirection } from '../src/core/coords';
import { Vec3d } from '../src/core/vec3d';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { channelHold, terrainEditsFor } from '../src/world/edits';
import {
  baseBreaks,
  EDIT_CHECKS,
  quantile,
  RasterWindow,
  scanWindow,
  spikeHits,
} from '../src/world/edits/checks';
import type { WindowScan } from '../src/world/edits/checks';
import { TileSynthesizer } from '../src/world/gpu/tileSynth';
import { STRUCTURE } from '../src/world/networks/alignment';
import { alignmentCorridors, mouthTerraform } from '../src/world/networks/alignments';
import type { Alignments } from '../src/world/networks/alignments';
import { openingHoles } from '../src/world/networks/editChecks';
import {
  boreHolds,
  tunnelInteriors,
  tunnelMouthSegments,
  tunnelRecords,
} from '../src/world/networks/tunnels';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { RiverIndex } from '../src/world/riverIndex';
import { buildWorld } from '../src/world/worldBuild';
import { testGpu } from '../tests/gpu/device';
import { EditsTwin, squareAround } from './editsTwin';
import { previewWorld } from './previewWorld';

const env = process.env;
const DEG = Math.PI / 180;

interface Site {
  kind: string;
  name: string;
  lat: number;
  lon: number;
  bench?: boolean;
}

/** The study's settle pass on a scan: the residual (m) per cell and the free cells. */
export function settle(
  scan: WindowScan,
  held: Uint8Array,
  opts: { repose: number; thermal: number; diffuse: number; ramp: number },
): { residual: Float64Array; free: Uint8Array } {
  const n = scan.window.n;
  const step = scan.window.step;
  const N = n * n;
  const moved = new Uint8Array(N);
  const deep = new Uint8Array(N);
  for (let k = 0; k < N; k++) {
    const d = Math.abs(scan.final[k]! - scan.base[k]!);
    if (d > 0.05) moved[k] = 1;
    if (d > 1) deep[k] = 1;
  }
  const near = dilate(deep, n, Math.round(10 / step));
  const edited = dilate(moved, n, Math.round(2 / step));
  const free = new Uint8Array(N);
  for (let k = 0; k < N; k++) if (near[k] && edited[k] && !held[k]) free[k] = 1;
  const h = Float64Array.from(scan.final);
  const delta = new Float64Array(N);
  const tan = 1 / opts.repose;
  const nb: [number, number, number][] = [];
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) if (dx || dy) nb.push([dx, dy, Math.hypot(dx, dy) * step]);
  const ex = new Float64Array(8);
  for (let it = 0; it < opts.thermal; it++) {
    delta.fill(0);
    for (let j = 1; j + 1 < n; j++)
      for (let i = 1; i + 1 < n; i++) {
        const k = j * n + i;
        if (!free[k]) continue;
        let sum = 0;
        let top = 0;
        for (let q = 0; q < 8; q++) {
          const [dx, dy, len] = nb[q]!;
          const m = k + dy * n + dx;
          ex[q] = 0;
          if (!free[m]) continue;
          const e = h[k]! - h[m]! - tan * len;
          if (e > 0) {
            ex[q] = e;
            sum += e;
            top = Math.max(top, e);
          }
        }
        if (!(sum > 0)) continue;
        // Half the largest excess leaves the cell, shared by the excess; a quarter for stability
        // as eight neighbors may each take from it.
        const out = 0.25 * top;
        delta[k] -= out;
        for (let q = 0; q < 8; q++)
          if (ex[q]! > 0) delta[k + nb[q]![1] * n + nb[q]![0]] += (out * ex[q]!) / sum;
      }
    for (let k = 0; k < N; k++) h[k] += delta[k]!;
  }
  for (let it = 0; it < opts.diffuse; it++) {
    delta.fill(0);
    for (let j = 1; j + 1 < n; j++)
      for (let i = 1; i + 1 < n; i++) {
        const k = j * n + i;
        if (!free[k] || !(scan.final[k]! > scan.base[k]! + 0.05)) continue;
        delta[k] = 0.2 * (h[k - 1]! + h[k + 1]! + h[k - n]! + h[k + n]! - 4 * h[k]!);
      }
    for (let k = 0; k < N; k++) h[k] += delta[k]!;
  }
  const residual = new Float64Array(N);
  for (let k = 0; k < N; k++) residual[k] = h[k]! - scan.final[k]!;
  // Eased toward the held cells over `ramp` cells (a smoothstep of the distance in cells).
  if (opts.ramp > 0) {
    let inside = free;
    const depth = new Float64Array(N);
    for (let r = 1; r <= opts.ramp; r++) {
      const next = new Uint8Array(N);
      for (let j = 1; j + 1 < n; j++)
        for (let i = 1; i + 1 < n; i++) {
          const k = j * n + i;
          if (inside[k] && inside[k - 1] && inside[k + 1] && inside[k - n] && inside[k + n])
            next[k] = 1;
        }
      for (let k = 0; k < N; k++) if (inside[k]) depth[k] = r;
      inside = next;
    }
    for (let k = 0; k < N; k++) {
      const t = Math.min(1, depth[k]! / opts.ramp);
      residual[k] *= t * t * (3 - 2 * t);
    }
  }
  return { residual, free };
}

function dilate(mask: Uint8Array, n: number, r: number): Uint8Array {
  const out = new Uint8Array(n * n);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      if (!mask[j * n + i]) continue;
      for (let y = Math.max(0, j - r); y <= Math.min(n - 1, j + r); y++)
        out.fill(1, y * n + Math.max(0, i - r), y * n + Math.min(n - 1, i + r) + 1);
    }
  return out;
}

it(
  'studies the settle pass on the benchmark windows',
  async () => {
    if (!env.ALIGNMENTS) throw new Error('ALIGNMENTS=path to a saved record is required');
    const seed = env.SEED ?? '1983';
    const outDir = env.OUT ?? join(import.meta.dirname!, 'out', 'wp294b', 'settle');
    const half = Number(env.HALF ?? 70);
    const opts = {
      repose: Number(env.REPOSE ?? 1.5),
      thermal: Number(env.THERMAL ?? 20),
      diffuse: Number(env.DIFFUSE ?? 5),
      ramp: Number(env.RAMP ?? 0),
    };
    const block = Number(env.BLOCK ?? 16);
    mkdirSync(outDir, { recursive: true });
    const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed });
    const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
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
    const holes = tunnelMouthSegments(records, R);
    const edits = terrainEditsFor({
      radius: R,
      channels: riverIndex,
      corridors: alignmentCorridors(al, params.seed),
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

    // The world's bank area: every road point on the ground more than 1 m off its ground.
    let banks = 0;
    for (let k = 0; k < al.count; k++)
      for (let i = al.offsets[k]! + 1; i < al.offsets[k + 1]!; i++) {
        if (al.structure[i] !== STRUCTURE.Corridor) continue;
        const len = Math.hypot(
          al.offset[i * 3]! - al.offset[i * 3 - 3]!,
          al.offset[i * 3 + 1]! - al.offset[i * 3 - 2]!,
          al.offset[i * 3 + 2]! - al.offset[i * 3 - 1]!,
        );
        const d = Math.max(
          Math.abs(al.design[i]! - al.ground[i]!),
          Math.abs(al.design[i - 1]! - al.ground[i - 1]!),
        );
        if (d > 1) banks += len * 2 * (2 * d + 3);
      }

    const sitesFile = env.SITES ?? join(import.meta.dirname!, 'bench', 'edits.json');
    const sites: Site[] = [];
    if (existsSync(sitesFile)) {
      const all = JSON.parse(readFileSync(sitesFile, 'utf8')) as {
        seeds: Record<string, { sites: Site[] }>;
      };
      for (const s of all.seeds[seed]?.sites ?? [])
        if (
          ['junction', 'switchback', 'shortBore', 'rock', 'window'].includes(s.kind) ||
          ((s.kind === 'cutting' || s.kind === 'gorge') && s.bench)
        )
          sites.push(s);
    }

    const scans: { site: Site; scan: WindowScan; held: Uint8Array; ms: number }[] = [];
    const d = new Vec3d();
    for (const s of sites) {
      const c = latLonToDirection(s.lat * DEG, s.lon * DEG);
      await twin.load(squareAround(c, half + 30, R));
      const t0 = performance.now();
      const w = new RasterWindow(c, half, 1, R);
      const scan = scanWindow(w, twin, EDIT_CHECKS.margin, openingHoles(holes, c, half * 1.5, R));
      const held = new Uint8Array(w.n * w.n);
      for (let j = 0; j < w.n; j++)
        for (let i = 0; i < w.n; i++) {
          w.dir(i, j, d);
          const k = j * w.n + i;
          if (scan.hidden[k] || edits.cover(d) > 0.99) {
            held[k] = 1;
            continue;
          }
          const ids = edits.stack.channelLister(edits.stack.tileAt(d))();
          if (ids.length > 0 && channelHold(riverIndex.segments, ids, d, R) > 0) held[k] = 1;
        }
      scans.push({ site: s, scan, held, ms: performance.now() - t0 });
    }
    const baseAll: number[] = [];
    for (const s of scans) for (const b of baseBreaks(s.scan)) baseAll.push(b);
    const threshold = Math.max(
      EDIT_CHECKS.creaseFloor,
      quantile(baseAll, EDIT_CHECKS.baseQuantile),
    );

    const rows: Record<string, number | string>[] = [];
    let freeAll = 0;
    let bytesAll = 0;
    let settleMs = 0;
    for (const { site, scan, held, ms } of scans) {
      const n = scan.window.n;
      const t0 = performance.now();
      const { residual, free } = settle(scan, held, opts);
      const t1 = performance.now() - t0;
      settleMs += t1;
      let cells = 0;
      let nonzero = 0;
      let worst = 0;
      const mags: number[] = [];
      const settled = Float64Array.from(scan.final);
      for (let k = 0; k < n * n; k++) {
        if (free[k]) cells++;
        const q = Math.max(-127, Math.min(127, Math.round(residual[k]! * 10)));
        settled[k] = scan.final[k]! + q / 10;
        if (q !== 0) {
          nonzero++;
          mags.push(Math.abs(residual[k]!));
          worst = Math.max(worst, Math.abs(residual[k]!));
        }
      }
      let blocks = 0;
      for (let by = 0; by < n; by += block)
        for (let bx = 0; bx < n; bx += block) {
          let any = false;
          for (let j = by; j < Math.min(n, by + block) && !any; j++)
            for (let i = bx; i < Math.min(n, bx + block); i++)
              if (Math.round(residual[j * n + i]! * 10) !== 0) {
                any = true;
                break;
              }
          if (any) blocks++;
        }
      const bytes = blocks * (block * block + 8);
      freeAll += cells;
      bytesAll += bytes;
      const before = spikeHits(scan, threshold).length;
      const after = spikeHits({ ...scan, final: settled }, threshold).length;
      rows.push({
        site: site.name,
        kind: site.kind,
        free: cells,
        nonzero,
        worst: Math.round(worst * 100) / 100,
        p95: Math.round(quantile(mags, 0.95) * 100) / 100,
        blocks,
        bytes,
        spikesBefore: before,
        spikesAfter: after,
        scanMs: Math.round(ms),
        settleMs: Math.round(t1),
      });
    }
    const perM2 = freeAll > 0 ? bytesAll / freeAll : 0;
    const worldBytes = perM2 * banks;
    const summary = {
      seed,
      opts,
      block,
      half,
      threshold,
      windows: rows.length,
      freeCells: freeAll,
      bytes: bytesAll,
      bytesPerM2: perM2,
      worldBankKm2: banks / 1e6,
      worldBytes,
      settleMs,
    };
    writeFileSync(
      join(outDir, `settle-${seed}${env.TAG ?? ''}.json`),
      JSON.stringify({ summary, rows }, null, 2),
    );
    const keys = Object.keys(rows[0] ?? {});
    const md = [
      `# The settle pass's study, seed ${seed}`,
      '',
      `Written by \`tools/settle.preview.ts\` (WP-2.94b, D-577). Record \`${env.ALIGNMENTS}\`. ${rows.length} windows of ${2 * half} m round the benchmark sites that are not portals, a 1 m raster; repose 1 : ${opts.repose}, ${opts.thermal} thermal and ${opts.diffuse} diffusion iterations, eased in over ${opts.ramp} m; blocks of ${block} × ${block} cells; the spike threshold ${threshold.toFixed(2)}.`,
      '',
      `Free cells ${freeAll}; page bytes ${bytesAll} (${perM2.toFixed(3)} B/m²). The world's banks ${(banks / 1e6).toFixed(1)} km², so about ${(worldBytes / 1e6).toFixed(0)} MB of pages a world at this density. The iterations took ${(settleMs / 1000).toFixed(1)} s on the CPU over the windows.`,
      '',
      `| ${keys.join(' | ')} |`,
      `| ${keys.map(() => '---').join(' | ')} |`,
      ...rows.map((r) => `| ${keys.map((k) => r[k]).join(' | ')} |`),
      '',
    ].join('\n');
    writeFileSync(join(outDir, `settle-${seed}${env.TAG ?? ''}.md`), md);
    console.log(md);
  },
  4 * 3600_000,
);
