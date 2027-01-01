/**
 * Flowering meadows to look at (WP-2.160b): open ground of a few climates where the bloom
 * (`bloom.ts`) is fullest within a few kilometers, found on the level-6 tiles without a renderer,
 * as poses for `VIEWS=biomeshots BIOME_SHOTS=<file>` in the render preview. Each meadow is seen from
 * standing height in it (`<kind>`) and from 150 m off and some way over it (`<kind>-far`).
 *
 *   npx vitest run --config vitest.tools.config.ts tools/flowerMeadows.preview.ts
 *   env: SEED (1983), KINDS=cool,warm,high,dry,moor,wood,none, TRIES (60 places a kind),
 *        OUT (tools/out/flowers/meadows-<seed>.json)
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { it } from 'vitest';
import { defaultEpoch, seasonPhase, VERNAL_EQUINOX_DAY } from '../src/core/calendar';
import { localFrame, tangentHeading } from '../src/core/greatCircle';
import { directionToCubeFace } from '../src/core/coords';
import { rng } from '../src/core/rng';
import { tileForDirection, TILE_TEXELS } from '../src/core/tiles';
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import {
  colorFor,
  dataHeight,
  forestDensityAt,
  materialAt,
} from '../src/render/common/terrain/tileMesh';
import { habitabilityAt } from '../src/render/common/habitabilityTexture';
import { srgbToLinear } from '../src/render/common/palette';
import {
  bloomAt,
  bloomNoise,
  CLUSTER_CELL,
  DRIFT_CELL,
  localHalf,
  localYear,
  MEADOW_CELL,
  NUMBER_OPS,
} from '../src/render/world/ground/bloom';
import { FLOWER_SORTS } from '../src/world/placement/flowerSorts';
import { wrapWave } from '../src/render/world/terrain/snowDepth';
import { earthElevation, LAPSE_RATE } from '../src/world/climate';
import { testGpu } from '../tests/gpu/device';
import { forestWorld } from './forestWorld';

const env = process.env;

interface Kind {
  mean: [number, number];
  moisture: [number, number];
  /** The day of a year of 365 from January 1 in the north; the south's half a year on. */
  day: number;
  woods?: boolean;
  /** Meters over the sea at least. */
  above?: number;
  none?: boolean;
  /** Green grassland alone, no heath, steppe or tundra. */
  green?: boolean;
}
const KINDS: Record<string, Kind> = {
  cool: { mean: [6, 10], moisture: [0.5, 0.85], day: 160, green: true },
  warm: { mean: [14, 19], moisture: [0.25, 0.5], day: 158 },
  high: { mean: [-4, 1.5], moisture: [0.4, 1], day: 200, above: 600 },
  dry: { mean: [14, 26], moisture: [0.1, 0.3], day: 95 },
  moor: { mean: [2, 6], moisture: [0.5, 1], day: 230 },
  wood: { mean: [9, 13], moisture: [0.45, 0.9], day: 112, woods: true },
  none: { mean: [6, 12], moisture: [0.5, 0.85], day: 160, none: true, green: true },
};

it('finds flowering meadows', { timeout: 3_600_000 }, async () => {
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  const seed = env.SEED ?? '1983';
  const w = await forestWorld(gpu, seed);
  const { R } = w;
  const r = rng(w.params.seed, 'flower-meadows');
  const climate = new Float32Array(4);

  const orbit = w.params;
  const cal = defaultEpoch(new Vec3d(...w.world.info.mainContinent), orbit);
  /** The world's whole days as the render preview counts them: day 0 is not the year's first. */
  const phaseOf = (day: number) => seasonPhase(day * orbit.solarDay, orbit, cal);
  const dayAt = (phase: number) => {
    let best = 0;
    const off = (d: number) => Math.abs(((phaseOf(d) - phase + 1.5) % 1) - 0.5);
    for (let d = 1; d < 366; d++) if (off(d) < off(best)) best = d;
    return best;
  };

  /** The global grid's cell under a direction, and whether a lake lies in it or beside it. */
  const cellOf = (d: Vec3d) => {
    const grid = w.global.n;
    const uv = directionToCubeFace(d);
    const on = (x: number) => Math.min(grid - 1, Math.floor(x * grid));
    return (uv.face * grid + on(uv.v)) * grid + on(uv.u);
  };
  const lake = (d: Vec3d) =>
    [0, 1, -1, w.global.n, -w.global.n].some(
      (k) => (w.global.finish.drainage.lakeDepth[cellOf(d) + k] ?? 0) > 0,
    );

  /** The ground at a direction whose tile is loaded, and what flowers there on a day. */
  const at = (d: Vec3d, day: number) => {
    const t = tileForDirection(d, 6);
    const data = w.data(tileForDirection(d, 9));
    if (!data) return null;
    const { u, v } = directionToCubeFace(d);
    const size = TILE_TEXELS << 6;
    const fx = u * size - t.x * TILE_TEXELS;
    const fy = v * size - t.y * TILE_TEXELS;
    const h = dataHeight(data, fx, fy);
    if (h < 2 || lake(d)) return null;
    const cell = (Math.PI / 2 / size) * R;
    const steep = Math.hypot(
      (dataHeight(data, fx + 1, fy) - dataHeight(data, fx - 1, fy)) / (2 * cell),
      (dataHeight(data, fx, fy + 1) - dataHeight(data, fx, fy - 1)) / (2 * cell),
    );
    const forest = forestDensityAt(data, fx, fy);
    const rgb = colorFor('biome', h, materialAt(data, fx, fy), 9, false, w.params.reliefScale);
    const [cr, cg, cb] = rgb.map(srgbToLinear) as [number, number, number];
    const green = Math.min(1, Math.max(0, (cg - Math.max(cr, cb)) * 14));
    w.ctx.climate(d, climate);
    const mean = climate[0]! - earthElevation(h, climate[3]!, w.params.reliefScale) * LAPSE_RATE;
    const phase = phaseOf(day);
    const [x, y, z] = [d.x, d.y, d.z].map((c) => wrapWave(c * (R + h))) as [number, number, number];
    const wooded = forest > 0.5 ? 1 : 0;
    const open = steep > 0.5 ? 0 : Math.max(green, 0.75) * (1 - Math.min(1, forest * 2.5));
    const b = bloomAt(NUMBER_OPS, {
      climate: {
        mean,
        half: localHalf(climate[1]!, d.y),
        moisture: climate[2]!,
        year: localYear(phase, d.y),
      },
      open,
      wet: 0,
      woods: wooded,
      meadow: bloomNoise(x, y, z, MEADOW_CELL),
      drift: bloomNoise(x, y, z, DRIFT_CELL),
      cluster: bloomNoise(x, y, z, CLUSTER_CELL)[0],
      detail: 0,
    });
    return { h, steep, forest, green, open, mean, moisture: climate[2]!, b };
  };
  const step = (d: Vec3d, heading: number, m: number) => {
    const { east, north } = localFrame([d.x, d.y, d.z]);
    const e = (Math.sin(heading) * m) / R;
    const n = (Math.cos(heading) * m) / R;
    return new Vec3d(
      d.x + east[0] * e + north[0] * n,
      d.y + east[1] * e + north[1] * n,
      d.z + east[2] * e + north[2] * n,
    ).normalize();
  };

  const shots: object[] = [];
  for (const kind of (env.KINDS ?? Object.keys(KINDS).join(',')).split(',')) {
    const k = KINDS[kind]!;
    let best: { score: number; d: Vec3d; heading: number; off: Vec3d; day: number } | null = null;
    let tried = 0;
    for (let i = 0; i < 400_000 && tried < Number(env.TRIES ?? 60); i++) {
      const z = r.nextFloat() * 1.8 - 0.9;
      const a = r.nextFloat() * 2 * Math.PI;
      const s = Math.sqrt(1 - z * z);
      const c = new Vec3d(s * Math.sin(a), z, s * Math.cos(a));
      w.ctx.climate(c, climate);
      if (climate[2]! < k.moisture[0] || climate[2]! > k.moisture[1]) continue;
      const cell = cellOf(c);
      const h = w.global.height[cell]!;
      if (h < (k.above ?? 20) || lake(c)) continue;
      const mean = climate[0]! - earthElevation(h, climate[3]!, w.params.reliefScale) * LAPSE_RATE;
      if (mean < k.mean[0] || mean > k.mean[1]) continue;
      const forest = w.global.finish.forest[cell]! / 255;
      if (k.woods ? forest < 0.55 : forest > 0.25) continue;
      if (habitabilityAt(w.infra.habitability, w.infra.habitabilityResolution, c) > 0.25) continue;
      tried++;
      await w.load([c]);
      const day = dayAt(((k.day - VERNAL_EQUINOX_DAY) / 365 + (c.y < 0 ? 0.5 : 0) + 1) % 1);
      for (let gy = -12; gy <= 12; gy++)
        for (let gx = -12; gx <= 12; gx++) {
          const d = step(step(c, 0, gy * 110), Math.PI / 2, gx * 110);
          const here = at(d, day);
          if (!here || (k.woods ? here.forest < 0.6 : here.open < 0.6)) continue;
          if (here.steep > 0.3 || (k.green && here.green < 0.8)) continue;
          // The mean bloom round it, and the best way to look.
          const ring = (head: number, m: number) => at(step(d, head, m), day);
          let sum = here.b.density;
          let n = 1;
          let bestHead = 0;
          let most = -1;
          for (let q = 0; q < 8; q++) {
            const head = (q * Math.PI) / 4;
            const near = [12, 35, 80, 150].map((m) => ring(head, m));
            if (near.some((p) => !p)) continue;
            const full = near.reduce((v, p) => v + p!.b.density, 0);
            sum += full;
            n += 4;
            // Ground that rises ahead shows more of itself.
            const rise = Math.min(25, Math.max(-5, near[3]!.h - here.h)) * 0.02;
            if (full + rise > most) {
              most = full + rise;
              bestHead = head;
            }
          }
          const score = k.none ? 0.5 - (10 * sum) / n : sum / n + most * 0.1 + here.steep * 0.3;
          if (!best || score > best.score) {
            // From 150 m off: across the slope, whichever way the ground lies lowest.
            const ways = Array.from({ length: 12 }, (_, q) => (q * Math.PI) / 6)
              .map((head) => step(d, head, 170))
              .map((p) => ({ p, g: at(p, day) }))
              .filter((p) => p.g && p.g.forest < 0.3)
              .sort((p, q) => p.g!.h - q.g!.h);
            if (!ways[0]) continue;
            best = { score, d, heading: bestHead, off: ways[0].p, day };
          }
        }
    }
    if (!best) {
      console.log(`${kind}: none found in ${tried} places`);
      continue;
    }
    const g = at(best.d, best.day)!;
    const lead = g.b.shares
      .map((s, i) => [s, FLOWER_SORTS[i]!.name] as const)
      .filter(([s]) => s > 0.1)
      .map(([s, n]) => `${n} ${(s * 100).toFixed(0)}%`);
    const ll = (d: Vec3d) => ({ lat: Math.asin(d.y), lon: Math.atan2(d.x, d.z) });
    console.log(
      `${kind}: ${(ll(best.d).lat / DEG).toFixed(4)}, ${(ll(best.d).lon / DEG).toFixed(4)} day ${best.day}, ${g.h.toFixed(0)} m, mean ${g.mean.toFixed(1)} °C, moisture ${g.moisture.toFixed(2)}, slope ${g.steep.toFixed(2)}, score ${best.score.toFixed(2)}, here ${g.b.density.toFixed(2)}: ${lead.join(', ')} (${tried} places)`,
    );
    const shot = (id: string, d: Vec3d, heading: number, pitch: number, height: number) => ({
      id,
      day: best!.day,
      localHours: 10.5,
      weather: 'fair',
      pose: { ...ll(d), heading, pitch, height, fov: 60 * DEG },
    });
    shots.push(shot(kind, best.d, best.heading, -7 * DEG, 1.7));
    const dir = best.d.clone().addScaled(best.off, -best.d.dot(best.off));
    const drop = at(best.off, best.day)!.h + 14 - g.h;
    shots.push(
      shot(
        `${kind}-far`,
        best.off,
        tangentHeading([best.off.x, best.off.y, best.off.z], [dir.x, dir.y, dir.z]),
        -Math.atan2(drop, 170),
        14,
      ),
    );
  }
  const file = env.OUT ?? join(import.meta.dirname, 'out', 'flowers', `meadows-${seed}.json`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify({ seed, shots }, null, 1));
  w.dispose();
});
