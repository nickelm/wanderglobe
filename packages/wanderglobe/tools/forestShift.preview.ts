/**
 * How far the tree line's shape (WP-2.80, D-371) moves the forest: the tile kernel's forest
 * density with the shaped tree line (`treelineShape` 1) against the level contour of before
 * (`treelineShape` 0), over the benchmark paths' areas and over a sample of the world's forested
 * land, split into ground under its valley floor (the lowland) and above it.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/forestShift.preview.ts
 *   env: SEED (1983), PLACES (walk,saga: bench paths, or lat,lon in degrees; `;` between),
 *        KM half-width round each place (3), LEVEL tile level for the places (6, the deepest the CPU reads),
 *        SAMPLES world tiles (240), WLEVEL their level (6)
 *
 * Prints per place the mean forest (0..1) over land with each shape, the share of samples that
 * changed by more than 0.05, and the cell's tree line, valley floor and height at the center;
 * for the world, the same split by lowland (ground under the valley floor) and upland.
 */
import { it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { buildWorld } from '../src/world/worldBuild';
import { TileSynthesizer } from '../src/world/gpu/tileSynth';
import type { TileData, TileSynthOptions } from '../src/world/gpu/tileSynth';
import { RiverIndex } from '../src/world/riverIndex';
import { globalMapSampler } from '../src/world/edits/samplers';
import { directionToCubeFace, latLonToDirection } from '../src/core/coords';
import type { CubeFaceUv } from '../src/core/coords';
import {
  tileForDirection,
  tileKeyString,
  tileSampleDirection,
  tileSampleIndex,
  TILE_TEXELS,
} from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { DEG, KM } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { testGpu } from '../tests/gpu/device';
import { previewWorld } from './previewWorld';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';

interface Tally {
  oldSum: number;
  newSum: number;
  n: number;
  changed: number;
  /** Changed samples by the global slope (m/m): under each of SLOPES, and above the last. */
  slopes: number[];
  /** Changed samples by the uplift (reference m): under each of UPLIFTS, and above the last. */
  uplifts: number[];
}
const UPLIFTS = [250, 500, 1000, 1500, 2500];
const SLOPES = [0.02, 0.05, 0.1, 0.2, 0.4];
const tally = (): Tally => ({
  oldSum: 0,
  newSum: 0,
  n: 0,
  changed: 0,
  slopes: SLOPES.map(() => 0).concat(0),
  uplifts: UPLIFTS.map(() => 0).concat(0),
});
const fmt = (t: Tally) =>
  t.n === 0
    ? 'no samples'
    : `forest ${(t.oldSum / t.n).toFixed(3)} before, ${(t.newSum / t.n).toFixed(3)} after ` +
      `(${(((t.newSum - t.oldSum) / Math.max(t.oldSum, 1e-9)) * 100).toFixed(1)} %), ` +
      `${((t.changed / t.n) * 100).toFixed(1)} % of ${t.n} samples changed; changed by global ` +
      `slope ${t.slopes.map((c, k) => `${k < SLOPES.length ? `<${SLOPES[k]}` : `>${SLOPES.at(-1)}`} ${c}`).join(', ')}; by uplift ` +
      `${t.uplifts.map((c, k) => `${k < UPLIFTS.length ? `<${UPLIFTS[k]}` : `>${UPLIFTS.at(-1)}`} ${c}`).join(', ')}`;

it('measures how the tree line shape moves the forest', { timeout: 3_600_000 }, async () => {
  const gpu = await testGpu();
  if (!gpu) throw new Error('No GPU adapter (Dawn)');
  const env = process.env;
  const seed = env.SEED ?? '1983';
  const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed });
  const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
  const { world, global } = await previewWorld(
    gpu,
    params,
    COARSE_RESOLUTION,
    Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION),
    built.graph,
  );
  const R = params.radius;
  const base: TileSynthOptions = {
    seed: params.seed,
    reliefScale: params.reliefScale,
    radius: R,
    biome: global.finish.biome,
    lakeDepth: global.finish.drainage.lakeDepth,
    height: global.height,
    forest: global.finish.forest,
    treeline: global.finish.treeline,
    // The prevailing wind of the climate stage, for the tree line's lee shelter (WP-2.108, D-559).
    windEast: world.maps.windEast,
    windNorth: world.maps.windNorth,
    valleyFloor: global.finish.display.valleyFloor,
    lithology: global.finish.lithology,
    province: global.finish.province,
    basinCell: global.finish.drainage.basinCell,
    basinLevel: global.finish.drainage.basinLevel,
    index: new RiverIndex(global.finish.rivers, {
      height: global.height,
      radius: R,
      lakeDepth: global.finish.drainage.lakeDepth,
      channels: global.finish.channels,
    }),
  };
  const shaped = new TileSynthesizer(global.grid, base);
  const contour = new TileSynthesizer(global.grid, { ...base, tuning: { treelineShape: 0 } });

  const n = global.n;
  const floor = global.finish.display.valleyFloor;
  const dn = floor ? Math.round(Math.sqrt(floor.length / 6)) : 0;
  const uv: CubeFaceUv = { face: 0, u: 0, v: 0 };
  const cellOf = (d: Readonly<Vec3d>, m: number) => {
    directionToCubeFace(d, uv);
    const j = Math.min(m - 1, Math.floor(uv.v * m));
    const i = Math.min(m - 1, Math.floor(uv.u * m));
    return (uv.face * m + j) * m + i;
  };
  const heightAt = globalMapSampler(global.height, n);
  const upliftAt = globalMapSampler(global.uplift, n);
  const cellAngle = Math.PI / 4 / n;
  const e1 = new Vec3d();
  const e2 = new Vec3d();
  const q = new Vec3d();
  /** The global slope (m/m) at d, by central differences a cell apart. */
  const slopeAt = (d: Readonly<Vec3d>) => {
    // Half a cell each way, as the kernel.
    e1.set(0, 1, 0).cross(d).normalize();
    e2.copy(d).cross(e1);
    const dh = (e: Vec3d) =>
      heightAt(q.copy(d).addScaled(e, cellAngle).normalize()) -
      heightAt(q.copy(d).addScaled(e, -cellAngle).normalize());
    return Math.hypot(dh(e1), dh(e2)) / (2 * cellAngle * R);
  };
  const floorAt = (d: Readonly<Vec3d>) => (floor ? Math.max(0, floor[cellOf(d, dn)]!) : 0);

  /** Both shapes' forest over a set of tiles, every `step`th sample, filtered. */
  const measure = async (
    keys: TileKey[],
    step: number,
    keep: (d: Vec3d) => boolean,
    out: { low: Tally; high: Tally; all: Tally },
  ) => {
    for (let k0 = 0; k0 < keys.length; k0 += 16) {
      const batch = keys.slice(k0, k0 + 16);
      const a = await shaped.generate(batch);
      const b = await contour.generate(batch);
      const byKey = new Map<string, TileData>(b.map((t) => [tileKeyString(t.key), t]));
      const d = new Vec3d();
      for (const ta of a) {
        const tb = byKey.get(tileKeyString(ta.key))!;
        for (let sy = 0; sy < TILE_TEXELS; sy += step) {
          for (let sx = 0; sx < TILE_TEXELS; sx += step) {
            const s = tileSampleIndex(sx, sy);
            const h = ta.height[s]!;
            if (h <= 0) continue;
            tileSampleDirection(ta.key, sx, sy, d);
            if (!keep(d)) continue;
            const fa = (ta.material[s]! >>> 24) / 255;
            const fb = (tb.material[s]! >>> 24) / 255;
            const lowland = h <= floorAt(d);
            for (const t of [out.all, lowland ? out.low : out.high]) {
              t.oldSum += fb;
              t.newSum += fa;
              t.n++;
              if (Math.abs(fa - fb) > 0.05) {
                t.changed++;
                const sl = slopeAt(d);
                const b = SLOPES.findIndex((x) => sl < x);
                t.slopes[b < 0 ? SLOPES.length : b]!++;
                const u = upliftAt(d);
                const bu = UPLIFTS.findIndex((x) => u < x);
                t.uplifts[bu < 0 ? UPLIFTS.length : bu]!++;
              }
            }
          }
        }
      }
    }
  };

  // The places.
  const paths = join(import.meta.dirname, 'bench', 'paths');
  const places = (env.PLACES ?? 'walk,saga').split(/[;]|,(?=[a-z])/i).map((p) => {
    if (/^[a-z]/i.test(p)) {
      const path = JSON.parse(readFileSync(join(paths, `${p}.json`), 'utf8')) as {
        keys: { lat: number; lon: number }[];
      };
      const k = path.keys;
      // The middle of the path's first leg (the walk's open ground and forest edge).
      return {
        name: p,
        d: latLonToDirection((k[0]!.lat + k[1]!.lat) / 2, (k[0]!.lon + k[1]!.lon) / 2),
      };
    }
    const [lat, lon] = p.split(',').map(Number);
    return { name: p, d: latLonToDirection(lat! * DEG, lon! * DEG) };
  });
  const level = Number(env.LEVEL ?? 6);
  const halfKm = Number(env.KM ?? 3);
  for (const place of places) {
    const c = cellOf(place.d, n);
    const east = new Vec3d(0, 1, 0).cross(place.d).normalize();
    const north = place.d.clone().cross(east);
    const keys = new Map<string, TileKey>();
    for (let j = -8; j <= 8; j++) {
      for (let i = -8; i <= 8; i++) {
        const p = place.d
          .clone()
          .addScaled(east, (i / 8) * ((halfKm * KM) / R))
          .addScaled(north, (j / 8) * ((halfKm * KM) / R))
          .normalize();
        const k = tileForDirection(p, level);
        keys.set(tileKeyString(k), k);
      }
    }
    const cosMax = Math.cos((halfKm * KM) / R);
    const out = { low: tally(), high: tally(), all: tally() };
    await measure([...keys.values()], 1, (d) => d.dot(place.d) >= cosMax, out);
    console.log(
      `${place.name}: cell tree line ${global.finish.treeline[c]!.toFixed(0)} m, valley floor ` +
        `${floorAt(place.d).toFixed(0)} m, height ${global.height[c]!.toFixed(0)} m, base forest ` +
        `${global.finish.forest[c]}/255, global slope ${slopeAt(place.d).toFixed(3)}, uplift ${upliftAt(place.d).toFixed(0)} m, within ${halfKm} km:\n  all ${fmt(out.all)}\n` +
        `  under the valley floor ${fmt(out.low)}\n  above it ${fmt(out.high)}`,
    );
  }

  // A sample of the world's forested land: tiles round cells with a base forest.
  const count = Number(env.SAMPLES ?? 240);
  const wlevel = Number(env.WLEVEL ?? 6);
  if (count > 0) {
    let state = 0x9e3779b9;
    const next = () => {
      state = (Math.imul(state ^ (state >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0;
      return state / 2 ** 32;
    };
    const keys = new Map<string, TileKey>();
    const d = new Vec3d();
    for (let tries = 0; keys.size < count && tries < count * 400; tries++) {
      const c = Math.floor(next() * global.height.length);
      if (global.height[c]! <= 0 || global.finish.forest[c]! < 20) continue;
      const face = Math.floor(c / (n * n));
      const j = Math.floor((c % (n * n)) / n);
      const i = c % n;
      // The cell's center direction, through a tile at wlevel.
      const k: TileKey = {
        face: face as TileKey['face'],
        level: wlevel,
        x: Math.floor(((i + 0.5) / n) * (1 << wlevel)),
        y: Math.floor(((j + 0.5) / n) * (1 << wlevel)),
      };
      tileSampleDirection(k, 0, 0, d);
      keys.set(tileKeyString(k), k);
    }
    const out = { low: tally(), high: tally(), all: tally() };
    await measure([...keys.values()], 4, () => true, out);
    console.log(
      `world, ${keys.size} forested tiles at level ${wlevel}:\n  all ${fmt(out.all)}\n` +
        `  under the valley floor ${fmt(out.low)}\n  above it ${fmt(out.high)}`,
    );
  }
  shaped.dispose();
  contour.dispose();
});
