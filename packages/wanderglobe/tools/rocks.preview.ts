/**
 * Rock views for WP-2.42 (P-029): finds a granite ridge and a sandstone cliff in a world and lays
 * out render views of each in the format of tools/lowlands.preview.ts's file, so the render
 * preview draws them (`VIEWS=rocks`, `ROCKS=<file>`, files `render-<seed>-rock-<kind>-<shot>`).
 *
 *   npx vitest run --config vitest.tools.config.ts tools/rocks.preview.ts
 *
 * Env: SEEDS (1983,4,7: a kind the first seed lacks is looked for in the next), GRES (the app's
 * default), OUT (tools/out/wp242; the file is OUT/rock-views.json, or OUT/FILE, written only when
 * it does not exist yet, so before and after frames keep their poses), KINDS (granite,sandstone;
 * `beach` for WP-2.43's sand at walking height).
 *
 * Kinds, from the global grid (about 1.5 km cells):
 * - granite: granite and gneiss in a young collision range, the cell of the most relief within
 *   ±2 cells under 2,500 m whose ground lies between 1,200 and 3,800 m (bare rock rather than ice);
 * - sandstone: sandstone in a dry biome (hot, cold, rocky or red-rock desert, shrubland), the
 *   cell of the most relief within ±2 cells under 1,500 m.
 * - field (WP-2.44): a field's edge: a farmable lowland cell under 300 m where the farmland's
 *   decision (the terrain shader's `farmCover` from the graph's habitability and the biome,
 *   without its noise) crosses its middle within a cell of its center; `walk` stands 25 m off the
 *   field on its open side facing across the edge, pitched 8° down; `high` and `oblique` as for
 *   the beach.
 * - beach (WP-2.43): a dry coastal cell under 30 m with the sea beside it and the least relief;
 *   on its level-6 bake, the beach sample (the tile's sand cover) 1 to 4 m high nearest the
 *   cell's center with the sea within 200 m: `walk` stands on it facing along the shore (the
 *   sea 70° to the left), pitched 8° down; `high` and `oblique` as for the rocks, facing it.
 *
 * Views per kind, on the level-6 bake of a window 12 km across round the cell: `walk` (1.7 m on
 * the lowest sample 0.8 to 2.5 km from the highest within 2 km of the cell, facing it, pitched up toward it by
 * half its angle), `high` (2 km over the ground, 4.5 km back from the highest sample, facing it)
 * and `oblique` (220 m over the ground, 2.5 km back, facing it).
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { directionToCubeFace } from '../src/core/coords';
import type { CubeFace } from '../src/core/coords';
import { tileKey, tileKeyString, TILE_BORDER, TILE_STRIDE, TILE_TEXELS } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { bearing } from '../src/dev/bench/path';
import { Biome, TileCover } from '../src/world/biomes';
import { FARMABLE_BIOMES } from '../src/render/common/palette';
import { habitabilityAt } from '../src/render/common/habitabilityTexture';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { offsetPoint } from '../src/world/edits/frame';
import { TileSynthesizer, tileSettlements } from '../src/world/gpu/tileSynth';
import type { TileData } from '../src/world/gpu/tileSynth';
import { rockOf, Rock } from '../src/world/lithology';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { Province } from '../src/world/provinces';
import { RiverIndex } from '../src/world/riverIndex';
import { cellCenterDirection } from '../src/world/rivers';
import { buildWorld } from '../src/world/worldBuild';
import { testGpu } from '../tests/gpu/device';
import { previewWorld } from './previewWorld';

const env = process.env;
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** The biome of a tile sample's material word. */
const biomeOf = (m: number) => m & 0xff;
const LEVEL = 6;
/** The window's half width (m) round the chosen cell. */
const HALF = 6000;
type Kind = 'granite' | 'sandstone' | 'beach' | 'field';
const KINDS = (env.KINDS ?? 'granite,sandstone').split(',') as Kind[];
/** The most relief (m) within ±2 cells a pick may have: a ridge or a cliff, not a whole range. */
const MAX_RELIEF: Record<Kind, number> = {
  granite: 2500,
  sandstone: 1500,
  beach: 1e9,
  field: 1e9,
};
/** The top is looked for within this distance (m) of the picked cell's center. */
const TOP_REACH = 2000;
/** Coasts warm enough for a sunny beach at the views' date. */
const WARM_COAST = new Set<number>([
  Biome.TemperateGrassland,
  Biome.TemperateForest,
  Biome.Shrubland,
  Biome.Savanna,
  Biome.TropicalSeasonalForest,
  Biome.HotDesert,
]);
const DRY = new Set<number>([
  Biome.HotDesert,
  Biome.ColdDesert,
  Biome.RockyDesert,
  Biome.RedRockDesert,
  Biome.Shrubland,
]);

it('finds a granite ridge, a sandstone cliff or a beach and lays out their views', async () => {
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  const out = env.OUT ?? join(import.meta.dirname, 'out', 'wp242');
  mkdirSync(out, { recursive: true });
  const file = join(out, env.FILE ?? 'rock-views.json');
  if (existsSync(file)) {
    console.log(`${file} exists: the views keep their poses`);
    return;
  }
  const gres = Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION);
  const views: unknown[] = [];
  const found = new Set<Kind>();
  for (const seedName of (env.SEEDS ?? '1983,4,7').split(',')) {
    if (found.size === KINDS.length) break;
    const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed: seedName });
    const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
    const R = params.radius;
    const { world, global } = await previewWorld(gpu, params, COARSE_RESOLUTION, gres, built.graph);
    const n = global.n;
    const lith = global.finish.lithology!;
    const prov = global.finish.province!;
    const biome = global.finish.biome;
    const h = global.height;
    const lake = global.finish.drainage.lakeDepth;
    // Relief within ±2 cells on the same face (0 near a face's edge).
    const relief = (c: number) => {
      const nn = n * n;
      const f = Math.floor(c / nn);
      const r = c - f * nn;
      const j = Math.floor(r / n);
      const i = r - j * n;
      if (i < 2 || j < 2 || i >= n - 2 || j >= n - 2) return 0;
      let lo = Infinity;
      let hi = -Infinity;
      for (let dj = -2; dj <= 2; dj++)
        for (let di = -2; di <= 2; di++) {
          const v = h[f * nn + (j + dj) * n + i + di]!;
          lo = Math.min(lo, v);
          hi = Math.max(hi, v);
        }
      return hi - lo;
    };
    // The sea in a neighbouring cell on the same face.
    const seaBeside = (c: number) => {
      const nn = n * n;
      const f = Math.floor(c / nn);
      const r = c - f * nn;
      const j = Math.floor(r / n);
      const i = r - j * n;
      if (i < 1 || j < 1 || i >= n - 1 || j >= n - 1) return false;
      return [-1, 1, -n, n].some((o) => h[c + o]! < -2);
    };
    const hab = built.graph.habitability;
    const coarseN = Math.round(Math.sqrt(hab.length / 6));
    const farmDecision = (d: Readonly<Vec3d>, b: number) =>
      FARMABLE_BIOMES.has(b) ? smooth(0.25, 0.45, habitabilityAt(hab, coarseN, d)) : 0;
    const accepts = (k: Kind, c: number) => {
      if (k === 'field') {
        if (!(h[c]! > 10 && h[c]! < 300) || lake[c]! > 0 || !FARMABLE_BIOMES.has(biome[c]!))
          return false;
        const m = farmDecision(cellCenterDirection(n, c), biome[c]!);
        return m > 0.42 && m < 0.58;
      }
      if (k === 'beach')
        return (
          h[c]! > 2 && h[c]! < 30 && lake[c]! <= 0 && WARM_COAST.has(biome[c]!) && seaBeside(c)
        );
      if (h[c]! <= 50 || lake[c]! > 0) return false;
      const rock = rockOf(lith[c]!);
      if (k === 'granite')
        return (
          rock === Rock.Granite &&
          prov[c] === Province.YoungCollision &&
          h[c]! > 1200 &&
          h[c]! < 3800
        );
      return rock === Rock.Sandstone && DRY.has(biome[c]!);
    };
    const synth = new TileSynthesizer(global.grid, {
      seed: params.seed,
      reliefScale: params.reliefScale,
      radius: R,
      biome,
      lakeDepth: lake,
      height: h,
      forest: global.finish.forest,
      treeline: global.finish.treeline,
      // The prevailing wind of the climate stage, for the tree line's lee shelter (WP-2.108, D-559).
      windEast: world.maps.windEast,
      windNorth: world.maps.windNorth,
      lithology: lith,
      geology: global.geology,
      province: prov,
      basinCell: global.finish.drainage.basinCell,
      basinLevel: global.finish.drainage.basinLevel,
      index: new RiverIndex(global.finish.rivers, {
        height: h,
        radius: R,
        lakeDepth: lake,
        channels: global.finish.channels,
      }),
      settlements: tileSettlements(built.graph.settlements),
    });
    for (const kind of KINDS) {
      if (found.has(kind)) continue;
      let best = -1;
      let bestRelief = 0;
      for (let c = 0; c < h.length; c++) {
        if (!accepts(kind, c)) continue;
        const r = relief(c);
        // The beach and the field: the least relief (the score's sign turned); the rest: the most.
        const score = kind === 'beach' || kind === 'field' ? 1e6 - r : r;
        if (r > 0 && score > bestRelief && r < MAX_RELIEF[kind]) {
          bestRelief = score;
          best = c;
        }
      }
      if (best < 0) {
        console.log(`seed ${seedName}: no ${kind}`);
        continue;
      }
      found.add(kind);
      const center = cellCenterDirection(n, best);
      // The level-6 bake round the cell.
      const east = new Vec3d(0, 1, 0).cross(center).normalize();
      const north = center.clone().cross(east);
      const keys = new Map<string, TileKey>();
      const size = TILE_TEXELS << LEVEL;
      const at = (x: number, y: number) =>
        center
          .clone()
          .addScaled(east, x / R)
          .addScaled(north, y / R)
          .normalize();
      for (let y = -HALF - 4000; y <= HALF + 4000; y += 2000)
        for (let x = -HALF - 4000; x <= HALF + 4000; x += 2000) {
          const uv = directionToCubeFace(at(x, y));
          const k = tileKey(
            uv.face as CubeFace,
            LEVEL,
            Math.min((1 << LEVEL) - 1, Math.floor(uv.u * (1 << LEVEL))),
            Math.min((1 << LEVEL) - 1, Math.floor(uv.v * (1 << LEVEL))),
          );
          keys.set(tileKeyString(k), k);
        }
      const tiles = new Map<string, TileData>();
      for (const t of await synth.generate([...keys.values()])) tiles.set(tileKeyString(t.key), t);
      const heightAt = (d: Readonly<Vec3d>) => {
        const uv = directionToCubeFace(d);
        const tx = Math.min((1 << LEVEL) - 1, Math.floor(uv.u * (1 << LEVEL)));
        const ty = Math.min((1 << LEVEL) - 1, Math.floor(uv.v * (1 << LEVEL)));
        const t = tiles.get(tileKeyString(tileKey(uv.face as CubeFace, LEVEL, tx, ty)));
        if (!t) return NaN;
        const sx = Math.round(uv.u * size - tx * TILE_TEXELS);
        const sy = Math.round(uv.v * size - ty * TILE_TEXELS);
        return t.height[(sy + TILE_BORDER) * TILE_STRIDE + sx + TILE_BORDER]!;
      };
      const ll = (d: Readonly<Vec3d>) => ({ lat: Math.asin(d.y), lon: Math.atan2(d.x, d.z) });
      if (kind === 'field') {
        const biomeAt = (d: Readonly<Vec3d>) => {
          const uv = directionToCubeFace(d);
          const tx = Math.min((1 << LEVEL) - 1, Math.floor(uv.u * (1 << LEVEL)));
          const ty = Math.min((1 << LEVEL) - 1, Math.floor(uv.v * (1 << LEVEL)));
          const t = tiles.get(tileKeyString(tileKey(uv.face as CubeFace, LEVEL, tx, ty)));
          if (!t) return -1;
          const sx = Math.round(uv.u * size - tx * TILE_TEXELS);
          const sy = Math.round(uv.v * size - ty * TILE_TEXELS);
          return biomeOf(t.material[(sy + TILE_BORDER) * TILE_STRIDE + sx + TILE_BORDER]!);
        };
        // Farmland as the shader decides it, without the noise and the slope's gate.
        const farmAt = (d: Readonly<Vec3d>) => smooth(0.35, 0.65, farmDecision(d, biomeAt(d)));
        const spacing = 60;
        let pick: { d: Vec3d; field: Vec3d; r: number } | null = null;
        for (let y = -HALF / 2; y <= HALF / 2; y += spacing)
          for (let x = -HALF / 2; x <= HALF / 2; x += spacing) {
            const r2 = x * x + y * y;
            if (pick && r2 >= pick.r) continue;
            const d = at(x, y);
            const v = heightAt(d);
            if (!(v > 5) || farmAt(d) > 0.05) continue;
            // Open ground with a field 60 m off and level ground between.
            for (let k = 0; k < 8; k++) {
              const a = (k / 8) * 2 * Math.PI;
              const f = at(x + 60 * Math.cos(a), y + 60 * Math.sin(a));
              if (farmAt(f) > 0.95 && Math.abs(heightAt(f) - v) < 6) {
                pick = { d, field: f, r: r2 };
                break;
              }
            }
          }
        if (!pick) {
          console.log(`seed ${seedName}: no field edge near the cell`);
          found.delete(kind);
          continue;
        }
        const eyeH = heightAt(pick.d);
        const heading = bearing(pick.d, pick.field);
        const highEye = offsetPoint(pick.d, heading, -4500, 0, R);
        const obliqueEye = offsetPoint(pick.d, heading, -2500, 0, R);
        const aimAt = (alt: number, back: number) =>
          Math.max(-20 * DEG, Math.atan2(eyeH - alt, back));
        console.log(
          `seed ${seedName} field: ${eyeH.toFixed(1)} m at ${(ll(pick.d).lat / DEG).toFixed(4)}, ${(ll(pick.d).lon / DEG).toFixed(4)}`,
        );
        views.push({
          seed: seedName,
          kind,
          walk: { ...ll(pick.d), heading, pitch: -8 * DEG, height: 1.7 },
          high: {
            ...ll(highEye),
            heading: bearing(highEye, pick.d),
            pitch: aimAt(heightAt(highEye) + 2000, 4500),
            ground: 2000,
          },
          oblique: {
            ...ll(obliqueEye),
            heading: bearing(obliqueEye, pick.d),
            pitch: aimAt(heightAt(obliqueEye) + 300, 2500),
            ground: 300,
          },
        });
        continue;
      }
      if (kind === 'beach') {
        const coverAt = (d: Readonly<Vec3d>) => {
          const uv = directionToCubeFace(d);
          const tx = Math.min((1 << LEVEL) - 1, Math.floor(uv.u * (1 << LEVEL)));
          const ty = Math.min((1 << LEVEL) - 1, Math.floor(uv.v * (1 << LEVEL)));
          const t = tiles.get(tileKeyString(tileKey(uv.face as CubeFace, LEVEL, tx, ty)));
          if (!t) return -1;
          const sx = Math.round(uv.u * size - tx * TILE_TEXELS);
          const sy = Math.round(uv.v * size - ty * TILE_TEXELS);
          return t.material[(sy + TILE_BORDER) * TILE_STRIDE + sx + TILE_BORDER]! & 0xff;
        };
        const spacing = 50;
        let pick: { d: Vec3d; sea: Vec3d; r: number } | null = null;
        for (let y = -HALF; y <= HALF; y += spacing)
          for (let x = -HALF; x <= HALF; x += spacing) {
            const r2 = x * x + y * y;
            if (pick && r2 >= pick.r) continue;
            const d = at(x, y);
            const v = heightAt(d);
            if (!(v > 1 && v < 4) || coverAt(d) !== TileCover.Beach) continue;
            // The nearest sea sample within 200 m.
            let sea: Vec3d | null = null;
            for (let k = 0; k < 16 && !sea; k++)
              for (const rr of [50, 100, 150, 200]) {
                const a = (k / 16) * 2 * Math.PI;
                const s = at(x + rr * Math.cos(a), y + rr * Math.sin(a));
                if (heightAt(s) < -0.5) {
                  sea = s;
                  break;
                }
              }
            if (sea) pick = { d, sea, r: r2 };
          }
        if (!pick) {
          console.log(`seed ${seedName}: no beach sample near the cell`);
          found.delete(kind);
          continue;
        }
        const eyeH = heightAt(pick.d);
        const heading = bearing(pick.d, pick.sea) + 70 * DEG;
        const highEye = offsetPoint(pick.d, heading, -4500, 0, R);
        const obliqueEye = offsetPoint(pick.d, heading, -2500, 0, R);
        const aimAt = (alt: number, back: number) =>
          Math.max(-20 * DEG, Math.atan2(eyeH - alt, back));
        console.log(
          `seed ${seedName} beach: ${eyeH.toFixed(1)} m at ${(ll(pick.d).lat / DEG).toFixed(4)}, ${(ll(pick.d).lon / DEG).toFixed(4)}`,
        );
        views.push({
          seed: seedName,
          kind,
          walk: { ...ll(pick.d), heading, pitch: -8 * DEG, height: 1.7 },
          high: {
            ...ll(highEye),
            heading: bearing(highEye, pick.d),
            pitch: aimAt(heightAt(highEye) + 2000, 4500),
            ground: 2000,
          },
          oblique: {
            ...ll(obliqueEye),
            heading: bearing(obliqueEye, pick.d),
            pitch: aimAt(heightAt(obliqueEye) + 220, 2500),
            ground: 220,
          },
        });
        continue;
      }
      const step = 100;
      let top = { h: -Infinity, d: center };
      for (let y = -TOP_REACH; y <= TOP_REACH; y += step)
        for (let x = -TOP_REACH; x <= TOP_REACH; x += step) {
          if (x * x + y * y > TOP_REACH * TOP_REACH) continue;
          const d = at(x, y);
          const v = heightAt(d);
          if (v > top.h) top = { h: v, d };
        }
      // The eye: the lowest dry sample within 2.5 km of the top, at least 800 m from it.
      let eye = { h: Infinity, d: center };
      const te = new Vec3d(0, 1, 0).cross(top.d).normalize();
      const tn = top.d.clone().cross(te);
      for (let y = -2500; y <= 2500; y += step)
        for (let x = -2500; x <= 2500; x += step) {
          if (x * x + y * y > 2500 * 2500 || x * x + y * y < 800 * 800) continue;
          const d = top.d
            .clone()
            .addScaled(te, x / R)
            .addScaled(tn, y / R)
            .normalize();
          const v = heightAt(d);
          if (v > 2 && v < eye.h) eye = { h: v, d };
        }
      const heading = bearing(eye.d, top.d);
      const dist = Math.acos(Math.min(1, eye.d.dot(top.d))) * R;
      const highEye = offsetPoint(top.d, heading, -4500, 0, R);
      const obliqueEye = offsetPoint(top.d, heading, -2500, 0, R);
      // The pitch from an eye at `alt` (m) `back` m from the top toward halfway up the slope.
      const aim = (alt: number, back: number) =>
        Math.min(12 * DEG, Math.max(-20 * DEG, Math.atan2((top.h + eye.h) / 2 - alt, back)));
      const lat = Math.asin(top.d.y) / DEG;
      const lon = Math.atan2(top.d.x, top.d.z) / DEG;
      console.log(
        `seed ${seedName} ${kind}: high eye ${heightAt(highEye).toFixed(0)} m, top ${top.h.toFixed(0)} m at ${lat.toFixed(3)}, ${lon.toFixed(3)}; eye ${eye.h.toFixed(0)} m, ${dist.toFixed(0)} m off; cell relief ${bestRelief.toFixed(0)} m`,
      );
      views.push({
        seed: seedName,
        kind,
        walk: {
          ...ll(eye.d),
          heading,
          pitch: Math.min(12 * DEG, 0.5 * Math.atan2(top.h - eye.h, dist)),
          height: 1.7,
        },
        high: {
          ...ll(highEye),
          heading: bearing(highEye, top.d),
          pitch: aim(heightAt(highEye) + 2000, 4500),
          ground: 2000,
        },
        oblique: {
          ...ll(obliqueEye),
          heading: bearing(obliqueEye, top.d),
          pitch: aim(heightAt(obliqueEye) + 220, 2500),
          ground: 220,
        },
      });
    }
    synth.dispose();
  }
  writeFileSync(file, JSON.stringify(views, null, 1));
  console.log(`wrote ${file}`);
}, 3_600_000);
