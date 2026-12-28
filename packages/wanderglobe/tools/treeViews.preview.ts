/**
 * Tree views for WP-2.46 (P-034): finds a broadleaf wood's edge, a conifer forest's edge, a lone
 * oak in a meadow and birches by a river in a world, from the trees the forest layer places
 * (`placeTrees` on the level-6 bake, with the world's climate and rivers), and lays out render
 * views of each in the format of tools/rocks.preview.ts's file, so the render preview draws them
 * (`VIEWS=trees`, `TREES=<file>`, files `render-<seed>-tree-<kind>-<shot>`). A `winter` entry
 * repeats the broadleaf edge with the surface temperature 30 °C lower (bare crowns and snow).
 *
 *   npx vitest run --config vitest.tools.config.ts tools/treeViews.preview.ts
 *
 * Env: SEED (1983), GRES (the app's default), OUT (tools/out/wp246; the file is
 * OUT/tree-views.json, written only when it does not exist yet, so before and after frames keep
 * their poses), CANDIDATES (cells tried per kind, 12).
 *
 * Views per kind: `walk` (1.7 m over the ground, facing the subject, a little upward) and `high`
 * (300 m over the ground, 900 m back along the same heading, looking down at the subject, so the
 * near band's edge at 600 m and the whole trees' edge at 1.2 km lie in the frame).
 *
 * The placement here has no clearings (towns and roads clear trees in the app), so a pick near a
 * settlement may lose trees in the render; picks keep 3 km from the graph's settlements.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { directionToCubeFace } from '../src/core/coords';
import type { CubeFace } from '../src/core/coords';
import { Noise3 } from '../src/core/noise';
import { rng } from '../src/core/rng';
import { tileKey, tileKeyString, TILE_BORDER, TILE_STRIDE, TILE_TEXELS } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { bearing } from '../src/dev/bench/path';
import { Biome } from '../src/world/biomes';
import { hamletStart } from '../src/world/graph/graph';
import { ClimateTexture } from '../src/render/common/climateTexture';
import { habitabilityAt } from '../src/render/common/habitabilityTexture';
import type { MeshOptions } from '../src/render/common/terrain/tileMesh';
import { waterDistance } from '../src/world/channels/naturalBanks';
import {
  INSTANCE_FLOATS,
  placeTrees,
  riverStretches,
  TREE_SPLIT,
  TREE_TILE_LEVEL,
  treeDataTile,
} from '../src/render/world/forest/forestLayer';
import type { RiverStretch, TreeContext } from '../src/render/world/forest/forestLayer';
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
type Kind = 'broadleaf' | 'conifer' | 'oak' | 'birches';
const KINDS: Kind[] = ['broadleaf', 'conifer', 'oak', 'birches'];
/** Half the window (m) round a candidate cell whose trees are placed. */
const HALF = 2500;
const DECIDUOUS = new Set(['tree-oak', 'tree-broadleaf', 'tree-birch']);
const CONIFERS = new Set(['tree-fir', 'tree-pine']);

interface Tree {
  kind: string;
  variant: string;
  foot: Vec3d;
  h: number;
  scale: number;
}

it('finds tree subjects and lays out their views', async () => {
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  const out = env.OUT ?? join(import.meta.dirname, 'out', 'wp246');
  mkdirSync(out, { recursive: true });
  const file = join(out, 'tree-views.json');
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
  const biome = global.finish.biome;
  const h = global.height;
  const lake = global.finish.drainage.lakeDepth;
  const forest = global.finish.forest;
  const discharge = global.finish.drainage.discharge;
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
    biome,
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
  const climate = new ClimateTexture();
  climate.setWorld(world);
  climate.setValleyFloor(global.finish.display.valleyFloor ?? null, world.maps.height);
  const hab = built.graph.habitability;
  const coarseN = Math.round(Math.sqrt(hab.length / 6));
  const ctx: TreeContext = {
    climate: (d, o) => climate.sampleAt(d, o),
    habitability: (d) => habitabilityAt(hab, coarseN, d),
    rivers: (k) => riverStretches(index, k, R),
  };
  const opts: MeshOptions = {
    radius: R,
    reliefScale: params.reliefScale,
    mode: 'biome',
    detail: new Noise3(rng(params.seed, 'render-detail')),
    edits: null,
  };
  // Villages, towns and cities (hamlets clear little).
  const sp = built.graph.settlements.points;
  const towns = Array.from(
    { length: hamletStart(built.graph.settlements) },
    (_, i) => new Vec3d(sp[i * 3]!, sp[i * 3 + 1]!, sp[i * 3 + 2]!),
  );
  const farFromTowns = (d: Readonly<Vec3d>) =>
    towns.every((t) => Math.acos(Math.min(1, t.dot(d))) * R > 2500);
  const mainNorth = world.info.mainContinent[1] >= 0;
  const tiles = new Map<string, TileData>();
  const dataTile = async (k: TileKey) => {
    const s = tileKeyString(k);
    if (!tiles.has(s)) for (const t of await synth.generate([k])) tiles.set(s, t);
    return tiles.get(s)!;
  };

  /** Every tree placed within HALF of `center`. */
  const treesAround = async (center: Vec3d): Promise<{ trees: Tree[]; rivers: RiverStretch[] }> => {
    const east = new Vec3d(0, 1, 0).cross(center).normalize();
    const north = center.clone().cross(east);
    const keys = new Map<string, { k: TileKey; i: number; j: number }>();
    const size = 1 << TREE_TILE_LEVEL;
    for (let y = -HALF; y <= HALF; y += 200)
      for (let x = -HALF; x <= HALF; x += 200) {
        const d = center
          .clone()
          .addScaled(east, x / R)
          .addScaled(north, y / R)
          .normalize();
        const uv = directionToCubeFace(d);
        const kx = Math.min(size - 1, Math.floor(uv.u * size));
        const ky = Math.min(size - 1, Math.floor(uv.v * size));
        const k = tileKey(uv.face as CubeFace, TREE_TILE_LEVEL, kx, ky);
        const i = Math.min(TREE_SPLIT - 1, Math.floor((uv.u * size - kx) * TREE_SPLIT));
        const j = Math.min(TREE_SPLIT - 1, Math.floor((uv.v * size - ky) * TREE_SPLIT));
        keys.set(`${tileKeyString(k)}/${i}${j}`, { k, i, j });
      }
    const trees: Tree[] = [];
    const rivers = new Map<number, RiverStretch>();
    for (const { k, i, j } of keys.values()) {
      const data = await dataTile(treeDataTile(k));
      for (const r of ctx.rivers!(k)) rivers.set(r.id, r);
      const p = placeTrees(k, data, opts, params.seed, ctx, { i, j });
      for (const [key, v] of p.lists) {
        const [kind, variant] = key.split('/') as [string, string];
        for (let o = 0; o < v.length; o += INSTANCE_FLOATS) {
          const foot = new Vec3d(
            p.origin.x + v[o]!,
            p.origin.y + v[o + 1]!,
            p.origin.z + v[o + 2]!,
          ).normalize();
          trees.push({ kind, variant, foot, h: v[o + 6]!, scale: v[o + 7]! });
        }
      }
    }
    return { trees, rivers: [...rivers.values()] };
  };

  /** The level-6 bake's height (m) at a direction (nearest sample; NaN off the bake). */
  const groundAt = (d: Readonly<Vec3d>): number => {
    const uv = directionToCubeFace(d);
    const level = 6;
    const size = TILE_TEXELS << level;
    const tx = Math.min((1 << level) - 1, Math.floor(uv.u * (1 << level)));
    const ty = Math.min((1 << level) - 1, Math.floor(uv.v * (1 << level)));
    const t = tiles.get(tileKeyString(tileKey(uv.face as CubeFace, level, tx, ty)));
    if (!t) return NaN;
    const sx = Math.round(uv.u * size - tx * TILE_TEXELS);
    const sy = Math.round(uv.v * size - ty * TILE_TEXELS);
    return t.height[(sy + TILE_BORDER) * TILE_STRIDE + sx + TILE_BORDER]!;
  };
  const dist = (a: Readonly<Vec3d>, b: Readonly<Vec3d>) => Math.acos(Math.min(1, a.dot(b))) * R;
  /** A grid over the trees for neighbor queries (cells of 50 m in a local frame). */
  const gridOf = (trees: Tree[], center: Vec3d) => {
    const east = new Vec3d(0, 1, 0).cross(center).normalize();
    const north = center.clone().cross(east);
    const cell = 50;
    const at = (d: Readonly<Vec3d>) => [
      Math.floor((d.dot(east) * R) / cell),
      Math.floor((d.dot(north) * R) / cell),
    ];
    const map = new Map<string, Tree[]>();
    for (const t of trees) {
      const [x, y] = at(t.foot);
      const s = `${x},${y}`;
      if (!map.has(s)) map.set(s, []);
      map.get(s)!.push(t);
    }
    return (d: Readonly<Vec3d>, r: number): Tree[] => {
      const [x, y] = at(d);
      const reach = Math.ceil(r / cell);
      const outList: Tree[] = [];
      for (let dy = -reach; dy <= reach; dy++)
        for (let dx = -reach; dx <= reach; dx++)
          for (const t of map.get(`${x + dx},${y + dy}`) ?? [])
            if (dist(t.foot, d) <= r) outList.push(t);
      return outList;
    };
  };
  const ll = (d: Readonly<Vec3d>) => ({ lat: Math.asin(d.y), lon: Math.atan2(d.x, d.z) });

  /** Candidate cells per kind, best first. */
  const candidates = (kind: Kind): number[] => {
    const list: { c: number; score: number }[] = [];
    for (let c = 0; c < h.length; c++) {
      if (!(h[c]! > 20 && h[c]! < 900) || lake[c]! > 0) continue;
      const d = cellCenterDirection(n, c);
      if (d.y >= 0 !== mainNorth) continue;
      const lat = Math.abs(Math.asin(d.y)) / DEG;
      const b = biome[c]!;
      const f = forest[c]! / 255;
      let score = -1;
      if (kind === 'broadleaf' && b === Biome.TemperateForest && lat > 30 && lat < 50)
        score = 1 - Math.abs(f - 0.55);
      else if (kind === 'conifer' && b === Biome.Taiga && lat > 40) {
        // A large forest round the cell: the mean density over ±4 cells.
        const nn = n * n;
        const face = Math.floor(c / nn);
        const j = Math.floor((c - face * nn) / n);
        const i = c - face * nn - j * n;
        let sum = 0;
        let count = 0;
        for (let dj = -4; dj <= 4; dj++)
          for (let di = -4; di <= 4; di++) {
            const ii = i + di;
            const jj = j + dj;
            if (ii < 0 || jj < 0 || ii >= n || jj >= n) continue;
            sum += forest[face * nn + jj * n + ii]! / 255;
            count++;
          }
        score = f > 0.5 && f < 0.75 ? sum / count : -1;
      } else if (kind === 'oak' && (b === Biome.TemperateGrassland || b === Biome.TemperateForest))
        score = 1 - f;
      else if (
        kind === 'birches' &&
        (b === Biome.TemperateGrassland || b === Biome.TemperateForest)
      )
        score =
          discharge[c]! > 10 && discharge[c]! < 400 && f < 0.3
            ? (1 - f) * (lat > 40 ? 1 : 0.5)
            : -1;
      if (score > 0) list.push({ c, score });
    }
    list.sort((a, b) => b.score - a.score);
    // Spread the picks: no two candidates within 30 cells' index distance of each other.
    const picked: number[] = [];
    for (const { c } of list) {
      const d = cellCenterDirection(n, c);
      if (picked.some((p) => dist(cellCenterDirection(n, p), d) < 40_000)) continue;
      if (!farFromTowns(d)) continue;
      picked.push(c);
      if (picked.length >= Number(env.CANDIDATES ?? 12)) break;
    }
    return picked;
  };

  const views: unknown[] = [];
  const shots = (kind: string, eye: Vec3d, subject: Vec3d, subjectH: number, extra = {}) => {
    const heading = bearing(eye, subject);
    const back = offsetPoint(subject, heading, -900, 0, R);
    views.push({
      seed: seedName,
      kind,
      walk: { ...ll(eye), heading, pitch: 7 * DEG, height: 1.7 },
      high: { ...ll(back), heading, pitch: Math.atan2(-300, 900), ground: 300 },
      subject: { ...ll(subject), height: subjectH },
      ...extra,
    });
  };

  for (const kind of KINDS) {
    let done = false;
    const cands = candidates(kind);
    console.log(`${kind}: ${cands.length} candidate cells`);
    for (const c of cands) {
      if (done) break;
      const center = cellCenterDirection(n, c);
      const { trees, rivers } = await treesAround(center);
      console.log(`  cell ${c}: ${trees.length} trees, ${rivers.length} river stretches`);
      const near = gridOf(trees, center);
      const inWindow = (d: Readonly<Vec3d>) => dist(d, center) < HALF - 300;
      if (kind === 'broadleaf' || kind === 'conifer') {
        const want = kind === 'broadleaf' ? DECIDUOUS : CONIFERS;
        let best: { eye: Vec3d; t: Tree; score: number } | null = null;
        for (const t of trees) {
          if (t.variant !== 'whole' || !want.has(t.kind) || !inWindow(t.foot)) continue;
          const around = near(t.foot, 40);
          if (around.length < 12) continue;
          const share = around.filter((a) => want.has(a.kind)).length / around.length;
          if (share < 0.85) continue;
          // Into the forest: toward the neighbors' centroid.
          const inward = new Vec3d();
          for (const a of around) inward.add(a.foot.clone().sub(t.foot));
          const heading = bearing(t.foot, t.foot.clone().add(inward));
          const deep = offsetPoint(t.foot, heading, 50, 0, R);
          if (near(deep, 40).length < 25) continue;
          const eye = offsetPoint(t.foot, heading, -40, 0, R);
          if (near(eye, 15).length > 0 || near(eye, 30).length > 2) continue;
          // Level ground between the eye and the edge.
          if (!(Math.abs(groundAt(eye) - t.h) < 4)) continue;
          const rivered = rivers.length > 0 && waterDistance(rivers, eye, t.h, R) < 10;
          if (rivered) continue;
          const score = around.length + near(deep, 40).length;
          if (!best || score > best.score) best = { eye, t, score };
        }
        if (best) {
          console.log(
            `${kind}: edge ${best.t.kind} at ${(ll(best.t.foot).lat / DEG).toFixed(4)}, ${(ll(best.t.foot).lon / DEG).toFixed(4)}, ${best.t.h.toFixed(0)} m`,
          );
          shots(kind, best.eye, best.t.foot, best.t.h);
          if (kind === 'broadleaf')
            shots('winter', best.eye, best.t.foot, best.t.h, { tempOffset: -30 });
          done = true;
        }
      } else if (kind === 'oak') {
        for (const t of trees) {
          if (t.kind !== 'tree-oak' || t.scale < 1.5 || !inWindow(t.foot)) continue;
          if (near(t.foot, 60).length > 1) continue;
          for (let a = 0; a < 8 && !done; a++) {
            const eye = offsetPoint(t.foot, a * 45 * DEG, 45, 0, R);
            if (near(eye, 25).length > 0) continue;
            if (rivers.length > 0 && waterDistance(rivers, eye, t.h, R) < 10) continue;
            console.log(
              `oak: landmark at ${(ll(t.foot).lat / DEG).toFixed(4)}, ${(ll(t.foot).lon / DEG).toFixed(4)}, ${t.h.toFixed(0)} m, scale ${t.scale.toFixed(2)}`,
            );
            shots(kind, eye, t.foot, t.h);
            done = true;
          }
          if (done) break;
        }
      } else {
        if (rivers.length === 0) continue;
        let best: { eye: Vec3d; at: Vec3d; h: number; score: number } | null = null;
        for (const t of trees) {
          if (t.kind !== 'tree-birch' || t.variant !== 'whole' || !inWindow(t.foot)) continue;
          if (waterDistance(rivers, t.foot, t.h, R) > 25) continue;
          const birches = near(t.foot, 30).filter((a) => a.kind === 'tree-birch');
          if (birches.length < 3) continue;
          for (let a = 0; a < 16; a++) {
            const eye = offsetPoint(t.foot, a * 22.5 * DEG, 45, 0, R);
            const wd = waterDistance(rivers, eye, t.h, R);
            if (wd < 4 || near(eye, 10).length > 0) continue;
            const mid = offsetPoint(t.foot, a * 22.5 * DEG, 22, 0, R);
            // The river between the eye and the birches scores best.
            const score = birches.length * 10 - waterDistance(rivers, mid, t.h, R);
            if (!best || score > best.score) best = { eye, at: t.foot, h: t.h, score };
          }
        }
        if (best) {
          console.log(
            `birches: at ${(ll(best.at).lat / DEG).toFixed(4)}, ${(ll(best.at).lon / DEG).toFixed(4)}, ${best.h.toFixed(0)} m`,
          );
          shots(kind, best.eye, best.at, best.h);
          done = true;
        }
      }
    }
    if (!done) console.log(`${kind}: none found`);
  }
  synth.dispose();
  writeFileSync(file, JSON.stringify(views, null, 1));
  console.log(`wrote ${file}`);
}, 3_600_000);
