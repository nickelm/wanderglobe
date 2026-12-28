/**
 * The distant forest's benchmark scenes for WP-2.50: a forest floor, a forest edge and a hilltop
 * vista over forested valleys, found in a world from its global maps and its level-6 bake, and
 * laid out as render poses in the format of tools/treeViews.preview.ts's file, so the render
 * preview draws them (`VIEWS=forestviews`, `FORESTS=<file>`, files `render-<seed>-forest-<kind>`).
 *
 *   npx vitest run --config vitest.tools.config.ts tools/forestViews.preview.ts
 *
 * Env: SEED (1983), GRES (the app's default), OUT (tools/out/wp250; the file is
 * OUT/forest-views.json, written only when it does not exist yet, so before and after frames keep
 * their poses).
 *
 * - `floor`: 1.7 m over the ground inside closed forest, at least 400 m from open ground on every
 *   side, looking level along the flattest heading: what a walker sees among the trees.
 * - `edge`: 1.7 m over open ground 350 m from a large forest's edge, facing it, the forest
 *   running on for 2 km and more behind the edge: the near trees' band, the middle band and the
 *   far forest in one frame.
 * - `vista`: 1.7 m over an open hilltop that stands well above its surroundings, looking down
 *   toward the most forested heading: forested valleys from 1 to 10 km.
 *
 * The placement here ignores towns and roads; picks keep 3 km from the graph's settlements.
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
import { hamletStart } from '../src/world/graph/graph';
import { CANOPY_THRESHOLD } from '../src/world/canopy';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { offsetPoint } from '../src/world/edits/frame';
import { TileSynthesizer, tileSettlements } from '../src/world/gpu/tileSynth';
import type { TileData } from '../src/world/gpu/tileSynth';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { RiverIndex } from '../src/world/riverIndex';
import { cellCenterDirection } from '../src/world/rivers';
import { buildWorld } from '../src/world/worldBuild';
import { testGpu } from '../tests/gpu/device';
import { previewWorld } from './previewWorld';

const env = process.env;
const LEVEL = 6;

it('finds the distant forest scenes and lays out their poses', async () => {
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  const out = env.OUT ?? join(import.meta.dirname, 'out', 'wp250');
  mkdirSync(out, { recursive: true });
  const file = join(out, 'forest-views.json');
  if (existsSync(file)) {
    console.log(`${file} exists: the views keep their poses`);
    return;
  }
  const seedName = env.SEED ?? '1983';
  const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed: seedName });
  const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
  const R = params.radius;
  const { world, global } = await previewWorld(
    gpu,
    params,
    COARSE_RESOLUTION,
    Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION),
    built.graph,
  );
  const n = global.n;
  const h = global.height;
  const lake = global.finish.drainage.lakeDepth;
  const forest = global.finish.forest;
  const index = new RiverIndex(global.finish.rivers, {
    height: h,
    radius: R,
    lakeDepth: lake,
    channels: global.finish.channels,
  });
  const synth = new TileSynthesizer(global.grid, {
    seed: params.seed,
    reliefScale: params.reliefScale,
    radius: R,
    biome: global.finish.biome,
    lakeDepth: lake,
    height: h,
    forest,
    treeline: global.finish.treeline,
    // The prevailing wind of the climate stage, for the tree line's lee shelter (WP-2.108, D-559).
    windEast: world.maps.windEast,
    windNorth: world.maps.windNorth,
    lithology: global.finish.lithology!,
    geology: global.geology,
    province: global.finish.province!,
    basinCell: global.finish.drainage.basinCell,
    basinLevel: global.finish.drainage.basinLevel,
    index,
    settlements: tileSettlements(built.graph.settlements),
  });
  const sp = built.graph.settlements.points;
  const towns = Array.from(
    { length: hamletStart(built.graph.settlements) },
    (_, i) => new Vec3d(sp[i * 3]!, sp[i * 3 + 1]!, sp[i * 3 + 2]!),
  );
  const dist = (a: Readonly<Vec3d>, b: Readonly<Vec3d>) => Math.acos(Math.min(1, a.dot(b))) * R;
  const farFromTowns = (d: Readonly<Vec3d>) => towns.every((t) => dist(t, d) > 3000);
  const mainNorth = world.info.mainContinent[1] >= 0;

  // The level-6 bake, tile by tile as asked.
  const tiles = new Map<string, TileData>();
  const keyOf = (d: Readonly<Vec3d>): TileKey => {
    const uv = directionToCubeFace(d);
    const s = 1 << LEVEL;
    return tileKey(
      uv.face as CubeFace,
      LEVEL,
      Math.min(s - 1, Math.floor(uv.u * s)),
      Math.min(s - 1, Math.floor(uv.v * s)),
    );
  };
  const load = async (ds: Readonly<Vec3d>[]) => {
    const want = new Map<string, TileKey>();
    for (const d of ds) {
      const k = keyOf(d);
      if (!tiles.has(tileKeyString(k))) want.set(tileKeyString(k), k);
    }
    if (want.size === 0) return;
    for (const t of await synth.generate([...want.values()])) tiles.set(tileKeyString(t.key), t);
  };
  /** The nearest bake sample's index and tile, or null off the loaded bake. */
  const sampleOf = (d: Readonly<Vec3d>): [TileData, number] | null => {
    const k = keyOf(d);
    const t = tiles.get(tileKeyString(k));
    if (!t) return null;
    const uv = directionToCubeFace(d);
    const size = TILE_TEXELS << LEVEL;
    const sx = Math.round(uv.u * size - k.x * TILE_TEXELS);
    const sy = Math.round(uv.v * size - k.y * TILE_TEXELS);
    return [t, (sy + TILE_BORDER) * TILE_STRIDE + sx + TILE_BORDER];
  };
  const groundAt = (d: Readonly<Vec3d>) => {
    const s = sampleOf(d);
    return s ? s[0].height[s[1]]! : NaN;
  };
  const densityAt = (d: Readonly<Vec3d>) => {
    const s = sampleOf(d);
    return s ? (s[0].material[s[1]]! >>> 24) / 255 : NaN;
  };
  const ll = (d: Readonly<Vec3d>) => ({ lat: Math.asin(d.y), lon: Math.atan2(d.x, d.z) });
  /** Points round `c` at radii `rs` (m) on `k` headings. */
  const ring = (c: Readonly<Vec3d>, rs: number[], k = 16) =>
    rs.flatMap((r) =>
      Array.from({ length: k }, (_, i) => offsetPoint(c, (i / k) * 2 * Math.PI, r, 0, R)),
    );

  /** Global cells, scored, best first, spread at least 40 km apart and kept from towns. */
  const pick = (score: (c: number, d: Vec3d) => number, count = 10): number[] => {
    const list: { c: number; s: number }[] = [];
    for (let c = 0; c < h.length; c++) {
      if (lake[c]! > 0 || h[c]! < 20) continue;
      const d = cellCenterDirection(n, c);
      if (d.y >= 0 !== mainNorth) continue;
      const s = score(c, d);
      if (s > 0) list.push({ c, s });
    }
    list.sort((a, b) => b.s - a.s);
    const out: number[] = [];
    for (const { c } of list) {
      const d = cellCenterDirection(n, c);
      if (out.some((p) => dist(cellCenterDirection(n, p), d) < 40_000)) continue;
      if (!farFromTowns(d)) continue;
      out.push(c);
      if (out.length >= count) break;
    }
    return out;
  };
  const nn = n * n;
  /** Mean of `f` over the cells within ±k of `c` on its face. */
  const around = (c: number, k: number, f: (g: number) => number) => {
    const face = Math.floor(c / nn);
    const j = Math.floor((c - face * nn) / n);
    const i = c - face * nn - j * n;
    let sum = 0;
    let count = 0;
    for (let dj = -k; dj <= k; dj++)
      for (let di = -k; di <= k; di++) {
        const ii = i + di;
        const jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= n || jj >= n) continue;
        sum += f(face * nn + jj * n + ii);
        count++;
      }
    return sum / Math.max(count, 1);
  };
  const views: unknown[] = [];
  const shot = (kind: string, eye: Vec3d, heading: number, pitch: number, height = 1.7) =>
    views.push({ seed: seedName, kind, pose: { ...ll(eye), heading, pitch, height } });

  // The floor: deep in a large, closed forest.
  for (const c of pick(
    (c) => (h[c]! < 900 ? around(c, 3, (g) => forest[g]! / 255) - 0.7 : -1),
    12,
  )) {
    const center = cellCenterDirection(n, c);
    const probes = ring(center, [100, 200, 400, 600]);
    await load([center, ...probes]);
    let best: { eye: Vec3d; heading: number; score: number } | null = null;
    for (const p of [center, ...ring(center, [150, 300], 8)]) {
      if (ring(p, [100, 250, 400]).some((q) => !(densityAt(q) > CANOPY_THRESHOLD + 0.1))) continue;
      const g = groundAt(p);
      // The flattest heading: the least rise over 300 m.
      let heading = 0;
      let least = Infinity;
      for (let a = 0; a < 16; a++) {
        const rise = Math.abs(groundAt(offsetPoint(p, (a / 16) * 2 * Math.PI, 300, 0, R)) - g);
        if (rise < least) [least, heading] = [rise, (a / 16) * 2 * Math.PI];
      }
      const score = -least;
      if (!best || score > best.score) best = { eye: p, heading, score };
    }
    if (best) {
      console.log(`floor: ${JSON.stringify(ll(best.eye))}, rise ${-best.score} m over 300 m`);
      shot('floor', best.eye, best.heading, 2 * DEG);
      break;
    }
  }

  // The edge: open ground before a large forest that runs on for 2 km behind its edge.
  for (const c of pick((c) => {
    const f = forest[c]! / 255;
    if (f > 0.25 || h[c]! > 700) return -1;
    return around(c, 2, (g) => forest[g]! / 255) > 0.45
      ? around(c, 3, (g) => forest[g]! / 255)
      : -1;
  }, 16)) {
    const center = cellCenterDirection(n, c);
    await load([center, ...ring(center, [1500, 3000, 4500], 16)]);
    let best: { eye: Vec3d; heading: number; score: number } | null = null;
    for (let a = 0; a < 32; a++) {
      const heading = (a / 32) * 2 * Math.PI;
      // March to the edge in 25 m steps.
      let edge: Vec3d | null = null;
      for (let s = 0; s < 3000; s += 25) {
        const p = offsetPoint(center, heading, s, 0, R);
        if (densityAt(p) >= CANOPY_THRESHOLD) {
          edge = p;
          break;
        }
      }
      if (!edge) continue;
      const eye = offsetPoint(edge, heading, -350, 0, R);
      // Open ground from the eye to 50 m before the edge, and level.
      let open = true;
      for (let s = 0; s <= 300; s += 25)
        if (!(densityAt(offsetPoint(eye, heading, s, 0, R)) < 0.25)) open = false;
      const g = groundAt(eye);
      if (!open || !(Math.abs(groundAt(edge) - g) < 25)) continue;
      // The forest behind the edge.
      let behind = 0;
      for (const s of [200, 500, 900, 1400, 2000, 2600])
        if (densityAt(offsetPoint(edge, heading, s, 0, R)) > CANOPY_THRESHOLD) behind++;
      if (behind < 5) continue;
      const score = behind - Math.abs(groundAt(edge) - g) / 25;
      if (!best || score > best.score) best = { eye, heading, score };
    }
    if (best) {
      console.log(`edge: ${JSON.stringify(ll(best.eye))}, score ${best.score.toFixed(2)}`);
      shot('edge', best.eye, best.heading, 1.5 * DEG);
      break;
    }
  }

  // The vista: an open hilltop well above forested valleys.
  for (const c of pick((c) => {
    const hc = h[c]!;
    if (hc < 150 || hc > 1800) return -1;
    const low = around(c, 4, (g) => h[g]!);
    const prominence = hc - low;
    const wooded = around(c, 5, (g) => forest[g]! / 255);
    return prominence > 120 && wooded > 0.45 ? prominence * wooded : -1;
  }, 24)) {
    const center = cellCenterDirection(n, c);
    await load([center, ...ring(center, [1000, 3000, 6000, 9000], 16)]);
    // The highest sample within 1.5 km, on a grid of 50 m.
    const east = new Vec3d(0, 1, 0).cross(center).normalize();
    const north = center.clone().cross(east);
    let top: Vec3d | null = null;
    let topH = -Infinity;
    for (let y = -1500; y <= 1500; y += 50)
      for (let x = -1500; x <= 1500; x += 50) {
        const p = center
          .clone()
          .addScaled(east, x / R)
          .addScaled(north, y / R)
          .normalize();
        const g = groundAt(p);
        if (g > topH) [top, topH] = [p, g];
      }
    if (!top || !(densityAt(top) < CANOPY_THRESHOLD - 0.1)) continue;
    // A summit: the ground falls away on every side within 400 m.
    if (ring(top, [400], 12).some((q) => !(groundAt(q) < topH - 15))) continue;
    // The heading with the most forest from 1 to 8 km that the eye sees over the ground
    // before it (a ray test on the bake, with the planet's curvature).
    let heading = 0;
    let most = -1;
    for (let a = 0; a < 32; a++) {
      const hd = (a / 32) * 2 * Math.PI;
      let wooded = 0;
      let horizon = -Infinity;
      for (let s = 100; s <= 8000; s += 100) {
        const q = offsetPoint(top, hd, s, 0, R);
        const drop = (s * s) / (2 * R);
        const angle = (groundAt(q) - drop - topH - 1.7) / s;
        if (angle > horizon) {
          horizon = angle;
          if (s >= 1000 && densityAt(q) > CANOPY_THRESHOLD) wooded++;
        }
      }
      if (wooded > most) [most, heading] = [wooded, hd];
    }
    if (most < 12) continue;
    console.log(
      `vista: ${JSON.stringify(ll(top))}, ${topH.toFixed(0)} m, ${most} wooded samples seen`,
    );
    shot('vista', top, heading, -3 * DEG, 1.7);
    break;
  }

  synth.dispose();
  writeFileSync(file, JSON.stringify(views, null, 1));
  console.log(`wrote ${file}: ${views.length} views`);
}, 3_600_000);
