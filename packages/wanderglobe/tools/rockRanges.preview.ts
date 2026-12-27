/**
 * Ranges of different rock, seen from afar (WP-2.74): for P-040's distinct-ranges check and the
 * far views of the rock paint. Per seed, the global grid's mountain cells (relief over the
 * window round them) are grouped by the family of the rock at their surface (the rock function's
 * bedrock at the cell's height); per family the cell of the most relief whose window is mostly
 * of that family. The views stand `DIST` m from it (or 1.5 or 2 times that) where the line of
 * sight to the range's upper half clears the ground, `UP` m over the ground, facing it; written as `VIEWS=geology` views (only `far`).
 *
 *   npx vitest run --config vitest.tools.config.ts tools/rockRanges.preview.ts
 *
 * Env: SEEDS (1983,9,4), GRES (512), OUT (tools/out/wp274; the file is OUT/ranges.json, written
 * only when absent, so before and after keep their poses), PER_SEED (3), DIST (16000), UP (1200),
 * RELIEF (900: the least relief, m, over the window), WINDOW (5 cells each way, about 7.5 km).
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { cubeFaceUvToDirection, directionToCubeFace } from '../src/core/coords';
import type { CubeFace } from '../src/core/coords';
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { bearing } from '../src/dev/bench/path';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { offsetPoint } from '../src/world/edits/frame';
import { newRockSample, RockFunction } from '../src/world/geology/rockAt';
import { ROCK_KIND_NAMES, RockKind } from '../src/world/geology/rocks';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { buildWorld } from '../src/world/worldBuild';
import { testGpu } from '../tests/gpu/device';
import { previewWorld } from './previewWorld';

/** The families a range is told apart by: what the rock paint colors alike. */
export const RANGE_FAMILY: Record<number, string> = {
  [RockKind.Granite]: 'granite',
  [RockKind.Gneiss]: 'gneiss',
  [RockKind.Quartzite]: 'quartzite',
  [RockKind.Schist]: 'schist-slate',
  [RockKind.Slate]: 'schist-slate',
  [RockKind.Limestone]: 'carbonate',
  [RockKind.Dolomite]: 'carbonate',
  [RockKind.Marble]: 'carbonate',
  [RockKind.Sandstone]: 'redbeds',
  [RockKind.Conglomerate]: 'redbeds',
  [RockKind.Shale]: 'shale',
  [RockKind.Evaporite]: 'shale',
  [RockKind.Basalt]: 'volcanic',
  [RockKind.Tuff]: 'volcanic',
  [RockKind.Serpentine]: 'serpentine',
};

it('finds ranges of different rock', async () => {
  const env = process.env;
  const out = env.OUT ?? join(import.meta.dirname, 'out', 'wp274');
  mkdirSync(out, { recursive: true });
  const file = join(out, 'ranges.json');
  if (existsSync(file)) {
    console.log(`${file} exists: the views keep their poses`);
    return;
  }
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  const seeds = (env.SEEDS ?? '1983,9,4').split(',');
  const gres = Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION);
  const perSeed = Number(env.PER_SEED ?? 3);
  const dist = Number(env.DIST ?? 16_000);
  const up = Number(env.UP ?? 1200);
  const minRelief = Number(env.RELIEF ?? 900);
  const win = Number(env.WINDOW ?? 5);
  const views: unknown[] = [];
  const taken = new Set<string>();
  for (const name of seeds) {
    const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed: name });
    const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
    const R = params.radius;
    const { global } = await previewWorld(gpu, params, COARSE_RESOLUTION, gres, built.graph);
    const rocks = new RockFunction(built.world.info.geology!);
    const sample = newRockSample();
    const n = global.n;
    const nn = n * n;
    const h = global.height;
    const dirOf = (c: number, o = new Vec3d()) => {
      const f = Math.floor(c / nn);
      const r = c - f * nn;
      const j = Math.floor(r / n);
      return cubeFaceUvToDirection(f as CubeFace, (r - j * n + 0.5) / n, (j + 0.5) / n, o);
    };
    const family = new Array<string>(h.length).fill('');
    const d = new Vec3d();
    for (let c = 0; c < h.length; c++) {
      if (h[c]! < 300) continue;
      rocks.sample(dirOf(c, d), h[c]!, sample);
      family[c] = RANGE_FAMILY[sample.bedrock] ?? '';
    }
    type Best = { cell: number; relief: number; share: number; rock: number };
    const best = new Map<string, Best>();
    for (let f = 0; f < 6; f++)
      for (let j = win; j < n - win; j += 2)
        for (let i = win; i < n - win; i += 2) {
          const c = (f * n + j) * n + i;
          const fam = family[c]!;
          if (!fam || h[c]! < 800) continue;
          let lo = Infinity;
          let hi = -Infinity;
          let same = 0;
          let all = 0;
          for (let dj = -win; dj <= win; dj++)
            for (let di = -win; di <= win; di++) {
              const k = (f * n + j + dj) * n + i + di;
              lo = Math.min(lo, h[k]!);
              hi = Math.max(hi, h[k]!);
              if (h[k]! > 300) {
                all++;
                if (family[k] === fam) same++;
              }
            }
          const relief = hi - lo;
          const share = same / Math.max(1, all);
          if (relief < minRelief || share < 0.6 || h[c]! < hi - 200) continue;
          const b = best.get(fam);
          if (!b || relief * share > b.relief * b.share) {
            rocks.sample(dirOf(c, d), h[c]!, sample);
            best.set(fam, { cell: c, relief, share, rock: sample.bedrock });
          }
        }
    const list = [...best.entries()]
      .filter(([fam]) => !taken.has(fam))
      .sort((a, b) => b[1].relief * b[1].share - a[1].relief * a[1].share)
      .slice(0, perSeed);
    for (const [fam, b] of list) {
      taken.add(fam);
      const peak = dirOf(b.cell);
      // The eye: over twelve headings and three distances, the nearest whose line of sight to
      // the range's upper half clears the ground (sampled every 1/24 of the way, to 5/6 of it), from the
      // lowest ground among those.
      const uv = { face: 0 as CubeFace, u: 0, v: 0 };
      const heightAt = (p: Vec3d) => {
        directionToCubeFace(p, uv);
        const i = Math.min(n - 1, Math.floor(uv.u * n));
        const j = Math.min(n - 1, Math.floor(uv.v * n));
        return Math.max(0, h[(uv.face * n + j) * n + i]!);
      };
      const target = h[b.cell]! - 0.4 * b.relief;
      let pick: { eye: Vec3d; ground: number; dist: number } | null = null;
      for (const dd of [dist, 1.5 * dist, 2 * dist]) {
        for (let k = 0; k < 12; k++) {
          const hd = (k * 30 * Math.PI) / 180;
          const eye = offsetPoint(peak, hd, dd, 0, R).normalize();
          const ground = heightAt(eye);
          const eyeH = ground + up;
          let clear = true;
          for (let q = 1; q < 20 && clear; q++) {
            const f = q / 24;
            const p = offsetPoint(peak, hd, dd * (1 - f), 0, R).normalize();
            if (heightAt(p) > eyeH + (target - eyeH) * f) clear = false;
          }
          if (clear && (!pick || ground < pick.ground)) pick = { eye, ground, dist: dd };
        }
        if (pick) break;
      }
      if (!pick) {
        const eye = offsetPoint(peak, 0, 2 * dist, 0, R).normalize();
        pick = { eye, ground: heightAt(eye), dist: 2 * dist };
      }
      const { eye, ground } = pick;
      const pose = {
        lat: Math.asin(eye.y),
        lon: Math.atan2(eye.x, eye.z),
        heading: bearing(eye, peak),
        pitch: Math.max(
          -10 * DEG,
          Math.min(8 * DEG, Math.atan2(target - (ground + up), pick.dist)),
        ),
        ground: up,
      };
      const lat = Math.asin(peak.y) / DEG;
      const lon = Math.atan2(peak.x, peak.z) / DEG;
      views.push({
        seed: name,
        kind: `range-${fam}`,
        lowSun: false,
        rock: ROCK_KIND_NAMES[b.rock],
        peak: { lat: +lat.toFixed(3), lon: +lon.toFixed(3), height: Math.round(h[b.cell]!) },
        relief: Math.round(b.relief),
        share: +b.share.toFixed(2),
        walk: pose,
        near: pose,
        far: pose,
      });
      console.log(
        `${name} ${fam} (${ROCK_KIND_NAMES[b.rock]}): ${lat.toFixed(2)}°, ${lon.toFixed(2)}°, ` +
          `${Math.round(h[b.cell]!)} m, relief ${Math.round(b.relief)} m, share ${b.share.toFixed(2)}, from ${(pick.dist / 1000).toFixed(0)} km`,
      );
    }
  }
  writeFileSync(file, JSON.stringify(views, null, 2) + '\n');
  console.log(`wrote ${file}`);
}, 7_200_000);
