/**
 * The rolling lowlands (WP-2.41, P-032): finds one window of each kind of lowland, synthesizes
 * its finest bake (level 6, about 48 m between samples) with the hill country off (generator
 * 10's kernel, `hillRelief` 0), as generator 11 drew it (WP-2.41a and b,
 * `HILL_COUNTRY_GENERATOR_11`; GEN11=0 leaves it out) and as today's tuning draws it, measures
 * each, draws their hillshades and lays out the render views (`VIEWS=lowlands` in
 * tools/render.preview.ts).
 *
 *   npx vitest run --config vitest.tools.config.ts tools/lowlands.preview.ts
 *
 * Env: SEEDS (1983,4: kinds the first seed lacks are looked for in the next), GRES (the app's
 * default), OUT (tools/out/wp241), SYNTH (JSON: tile kernel tuning for the "after" variant),
 * BEFORE (JSON tuning, `generator21` for the tiles before WP-2.63's landform stamps, or
 * `generator20` for the tiles before WP-2.62's relief at 50 to 500 m:
 * the first column is then that kernel, named BEFORE_NAME (20), in place of generators 10 and
 * 11, and the timing, the settlements' check and the change of the ground compare against it),
 * SURVEY (random lowland windows per seed for the share of hill country, 48), TIMING=0 skips
 * the kernel's timing, SETTLE (settlements checked per seed, 40), VIEWS_OUT (the render views'
 * file; written only when it does not exist yet, so before and after frames keep their poses;
 * default OUT/lowland-views.json), AFTER_NAME (the last column's name, 12), CANDIDATES (6).
 *
 * Kinds, from the landform masks the kernel reads (`hillCountry` in src/world/gpu/tileSynth.ts,
 * whose weights `weights` below mirrors) and the cell's rock: downs (layered limestone in the
 * cuestas' uplift band, outside the wet, warm biomes whose limestone stands in tower karst), vales (layered shale there), scarplands (layered sandstone there, the
 * window of the most relief among the best candidates), drumlins (soft rock under the ice),
 * knolls (old hard crystalline rock), foothills (unlayered rock in the foothills' uplift),
 * rolling (other soft rock: loess, ash), plains (layered rock far from any uplift) and a
 * floodplain (the widest slow lowland river). Each window is WINDOW samples square, centered
 * on the best cell (or the river), away from coasts, lakes and the mountains; for the hill kinds,
 * the window of the most hill relief (the median; the scarplands' 95th percentile) among the
 * CANDIDATES best cells 40 km or more apart, since the hills' height varies by district.
 *
 * Measures per window and variant, on the samples whose 2 km box lies inside the window:
 * - relief p50 and p95 within 2 km (max − min over a 41-sample box) of the ground, and of the
 *   hill relief: the ground over the global grid's surface (the kernel with every octave, the
 *   alpine relief, the gullies and the hills off: what the tiles add to the 1.5 km grid);
 * - hill country: the share of samples whose hill relief within 2 km is at least HILL m (30);
 * - flattest: the share of samples with a slope under 2% (central differences);
 * - slopes (WP-2.41c): the 50th and 95th percentiles and the shares over 10% and 20%, and the
 *   local relief within 1 km (max − min over a 21-sample box) at the 50th and 95th percentiles;
 * - WP-2.62's limits: the relief within 500 m (an 11-sample box) at the 50th and 95th
 *   percentiles, the steepest slope and the share over 100% (45°), and the change of the ground
 *   against the first column at the 95th percentile (|Δh|);
 * - floodplain: of the samples within a floodplain (8 widths and at least 250 m of a river at
 *   least 60 m wide whose water falls less than 0.2%, as the kernel's floodplain edit has it),
 *   the count, the share under 2% slope and the 95th percentile of slope.
 * The survey: SURVEY windows of 96 samples at random lowland cells (land under 1,500 m, uplift
 * under 500 m, no lake), the share of hill country over all their measured samples.
 * The settlements: villages, towns and cities in hill country (any kind's weight ≥ 0.3): the
 * largest change of the ground within the built-up radius, the steepest slope within it plus
 * 100 m (the wall's ring stops at 70%), and the fold: the center's ground minus the mean on a
 * ring 0.8 to 1.5 km beyond the built-up radius (negative: in a fold).
 *
 * Hillshades exaggerate the relief three times (the lowlands' swells barely shade at true scale).
 *
 * Views per kind: `walk` (1.7 m, the lowest open ground near the center, facing the highest
 * ground 1 to 3 km away), `high` (2 km over the ground, 4.5 km back), and WP-2.41c's `oblique`
 * (220 m over the ground, 2.5 km back, along the heading whose rays climb and fall the most)
 * and `rise` (1.7 m on an open top, facing across the deepest valley to its far side), both
 * facing within 50° of north or south, which the render preview lights by a low sun from the
 * side.
 *
 * Output: OUT/lowlands-<seed>.json, OUT/lowlands.md, OUT/lowlands-<seed>.png (hillshades, the
 * generators in columns, kinds in rows) and OUT/hillshade-<kind>-<generator>.png.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { cubeFaceUvToDirection, directionToCubeFace } from '../src/core/coords';
import type { CubeFace } from '../src/core/coords';
import { rng } from '../src/core/rng';
import { tileKey, tileKeyString, TILE_BORDER, TILE_STRIDE, TILE_TEXELS } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { bearing } from '../src/dev/bench/path';
import { offsetPoint } from '../src/world/edits/frame';
import { settlementsAtLeast, VILLAGE_MIN_POPULATION } from '../src/world/graph/graph';
import { builtUpRadius } from '../src/world/graph/urban';
import {
  HILL_COUNTRY_GENERATOR_11,
  LANDFORM_STAMPS_GENERATOR_21,
  MICRO_RELIEF_GENERATOR_20,
  TILE_SYNTH_TUNING,
  TileSynthesizer,
  tileSettlements,
} from '../src/world/gpu/tileSynth';
import type { TileData } from '../src/world/gpu/tileSynth';
import { rockOf, Rock, ROCK_NAMES } from '../src/world/lithology';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { RiverIndex, RIVER_SEGMENT_FIELDS } from '../src/world/riverIndex';
import { cellCenterDirection } from '../src/world/rivers';
import { PROVINCE_NAMES } from '../src/world/provinces';
import { Biome } from '../src/world/biomes';
import { buildWorld } from '../src/world/worldBuild';
import { testGpu } from '../tests/gpu/device';
import { encodePng } from './png';
import { composeSheet } from './sheet';
import { previewWorld } from './previewWorld';

/** The wet, warm biomes whose limestone stood in tower karst before WP-2.68a (the views' rule). */
const WET_WARM: ReadonlySet<number> = new Set([
  Biome.TropicalRainforest,
  Biome.TropicalSeasonalForest,
  Biome.CloudForest,
  Biome.Mangrove,
  Biome.Savanna,
  Biome.TemperateRainforest,
]);

const env = process.env;
const LEVEL = 6;
const WINDOW = 192;
const BOX = 41;
/** The local relief's box: 21 samples, about 1 km. */
const BOX_1K = 21;
/** The relief within 500 m (WP-2.62): 11 samples, about 480 m. */
const BOX_500 = 11;
/** Candidate windows per hill kind, the one of the most hill relief taken (CANDIDATES). */
const CANDIDATES = Number(process.env.CANDIDATES ?? 6);
/** The oblique view (WP-2.41c): its eye's height over the ground and its distance back (m). */
const OBLIQUE_GROUND = 220;
const OBLIQUE_BACK = 2500;
const HILL = 30;
const SCALE = 2;
/** The hillshades' vertical exaggeration: lowland swells barely shade at true scale. */
const EXAGGERATION = 3;
const KINDS = [
  'downs',
  'vales',
  'scarplands',
  'drumlins',
  'knolls',
  'foothills',
  'rolling',
  'plains',
  'floodplain',
] as const;
type Kind = (typeof KINDS)[number];

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** The hill country's weights at a cell, as `hillCountry` computes them (tileSynth.ts). */
function weights(m1: number[], m2: number[], up: number) {
  const T = TILE_SYNTH_TUNING;
  const mountain = smooth(500, 2500, up);
  const lay = smooth(0.3, 0.7, m2[1]!);
  const hard = m2[3]!;
  const knoll = (1 - lay) * smooth(0.55, 0.8, hard) * smooth(0.6, 0.9, m2[2]!);
  const drumlin =
    (1 - lay) *
    (1 - smooth(0.3, 0.55, hard)) *
    smooth(0.4, 0.62, m1[1]!) *
    (1 - 0.8 * smooth(0.86, 0.97, m1[1]!));
  const rolling =
    Math.max(1 - lay - knoll - drumlin, 0) * (1 - smooth(T.hillArid[0], T.hillArid[1], m1[0]!));
  const [u0, u1, u2, u3] = T.cuestaUplift;
  const band = lay * smooth(u0, u1, up) * (1 - smooth(u2, u3, up));
  const foot = (1 - lay) * smooth(T.foothillUplift[0], T.foothillUplift[1], up);
  return { mountain, lay, hard, knoll, drumlin, rolling, band, foot };
}

/**
 * A hillshade, light from the northwest at 40°, relief exaggerated EXAGGERATION times, tinted
 * by height (rows south to north).
 */
function hillshade(h: Float32Array, w: number, spacing: number, lo: number, hi: number) {
  const out = new Uint8Array(w * SCALE * w * SCALE * 3);
  const lx = -Math.SQRT1_2 * Math.cos(40 * DEG);
  const ly = Math.SQRT1_2 * Math.cos(40 * DEG);
  const lz = Math.sin(40 * DEG);
  const at = (x: number, y: number) =>
    h[Math.min(w - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))]!;
  for (let y = 0; y < w; y++)
    for (let x = 0; x < w; x++) {
      const gx = (EXAGGERATION * (at(x + 1, y) - at(x - 1, y))) / (2 * spacing);
      const gy = (EXAGGERATION * (at(x, y + 1) - at(x, y - 1))) / (2 * spacing);
      const n = Math.hypot(gx, gy, 1);
      const shade = Math.max(0, (-gx * lx - gy * ly + lz) / n);
      const t = Math.min(1, Math.max(0, (at(x, y) - lo) / Math.max(1, hi - lo)));
      const r = Math.round(255 * shade * (0.72 + 0.28 * t));
      const g = Math.round(255 * shade * (0.8 + 0.12 * t));
      const b = Math.round(255 * shade * (0.7 - 0.1 * t));
      for (let j = 0; j < SCALE; j++)
        for (let i = 0; i < SCALE; i++) {
          const o = (((w - 1 - y) * SCALE + j) * w * SCALE + x * SCALE + i) * 3;
          out[o] = r;
          out[o + 1] = g;
          out[o + 2] = b;
        }
    }
  return out;
}

/** Relief (max − min) over a `box`-sample box, at samples whose box lies inside the window. */
function relief2k(h: Float32Array, w: number, box = BOX): Float32Array {
  const r = box >> 1;
  const mx = new Float32Array(w * w).fill(-Infinity);
  const mn = new Float32Array(w * w).fill(Infinity);
  for (let y = 0; y < w; y++)
    for (let x = r; x < w - r; x++) {
      let a = -Infinity;
      let b = Infinity;
      for (let k = -r; k <= r; k++) {
        const v = h[y * w + x + k]!;
        if (v > a) a = v;
        if (v < b) b = v;
      }
      mx[y * w + x] = a;
      mn[y * w + x] = b;
    }
  const out = new Float32Array(w * w).fill(NaN);
  for (let y = r; y < w - r; y++)
    for (let x = r; x < w - r; x++) {
      let a = -Infinity;
      let b = Infinity;
      for (let k = -r; k <= r; k++) {
        a = Math.max(a, mx[(y + k) * w + x]!);
        b = Math.min(b, mn[(y + k) * w + x]!);
      }
      out[y * w + x] = a - b;
    }
  return out;
}

const pct = (v: number[], p: number) => {
  if (v.length === 0) return NaN;
  const s = [...v].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))]!;
};

interface Window {
  face: number;
  x0: number;
  y0: number;
  size: number;
}

it('finds and measures the kinds of lowland', async () => {
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  const seeds = (env.SEEDS ?? '1983,4').split(',');
  const gres = Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION);
  const out = env.OUT ?? join(import.meta.dirname, 'out', 'wp241');
  mkdirSync(out, { recursive: true });
  const after: Partial<typeof TILE_SYNTH_TUNING> = env.SYNTH ? JSON.parse(env.SYNTH) : {};
  const viewsFile = env.VIEWS_OUT ?? join(out, 'lowland-views.json');
  const writeViews = !existsSync(viewsFile);
  const views: unknown[] = writeViews ? [] : JSON.parse(readFileSync(viewsFile, 'utf8'));
  const md: string[] = ['# WP-2.41 lowlands', ''];
  const found = new Set<Kind>();

  for (const seedName of seeds) {
    const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed: seedName });
    const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
    const R = params.radius;
    const { world, global } = await previewWorld(gpu, params, COARSE_RESOLUTION, gres, built.graph);
    const index = new RiverIndex(global.finish.rivers, {
      height: global.height,
      radius: R,
      lakeDepth: global.finish.drainage.lakeDepth,
      channels: global.finish.channels,
    });
    const base = {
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
      lithology: global.finish.lithology,
      geology: global.geology,
      province: global.finish.province,
      basinCell: global.finish.drainage.basinCell,
      basinLevel: global.finish.drainage.basinLevel,
      index,
      settlements: tileSettlements(built.graph.settlements),
    };
    // BEFORE (WP-2.62): the first column is that kernel rather than generator 10's.
    const before: Partial<typeof TILE_SYNTH_TUNING> | null = env.BEFORE
      ? env.BEFORE === 'generator20'
        ? MICRO_RELIEF_GENERATOR_20
        : env.BEFORE === 'generator21'
          ? LANDFORM_STAMPS_GENERATOR_21
          : JSON.parse(env.BEFORE)
      : null;
    const synthOff = new TileSynthesizer(global.grid, {
      ...base,
      tuning: before ?? { hillRelief: 0 },
    });
    // The global grid's surface as the tiles carve it (rivers, coasts), without their relief.
    const synthBase = new TileSynthesizer(global.grid, {
      ...base,
      tuning: {
        hillRelief: 0,
        alpineRelief: [0, 0],
        gullies: 0,
        detailPlains: 0,
        detailPerUplift: 0,
      },
    });
    const synthOn = new TileSynthesizer(global.grid, { ...base, tuning: after });
    // Generator 11's hill country (WP-2.41a/b) for comparison, unless GEN11=0.
    const synthMid =
      env.GEN11 === '0' || before
        ? null
        : new TileSynthesizer(global.grid, { ...base, tuning: HILL_COUNTRY_GENERATOR_11 });
    const variants = [
      { name: before ? (env.BEFORE_NAME ?? '20') : '10', synth: synthOff },
      ...(synthMid ? [{ name: '11', synth: synthMid }] : []),
      { name: env.AFTER_NAME ?? '12', synth: synthOn },
    ];
    const words = await synthOn.readMasks();
    const n = global.n;
    const cells = global.height.length;
    const unpack = (w: number) => [0, 8, 16, 24].map((s) => ((w >>> s) & 0xff) / 255);
    const lith = global.finish.lithology!;
    const prov = global.finish.province!;
    const lakeDepth = global.finish.drainage.lakeDepth;
    const W: ReturnType<typeof weights>[] = new Array(cells);
    const m1s: number[][] = new Array(cells);
    for (let c = 0; c < cells; c++) {
      m1s[c] = unpack(words[c * 2]!);
      W[c] = weights(m1s[c]!, unpack(words[c * 2 + 1]!), global.uplift[c]!);
    }
    const size = TILE_TEXELS << LEVEL;
    const spacing = ((Math.PI / 2) * R) / size;
    const dirOf = (c: number) => cellCenterDirection(n, c);
    // Neighbors within ±k cells on the same face (windows near a face's edge are skipped).
    const block = (c: number, k: number): number[] | null => {
      const nn = n * n;
      const f = Math.floor(c / nn);
      const r = c - f * nn;
      const j = Math.floor(r / n);
      const i = r - j * n;
      if (i < k || j < k || i >= n - k || j >= n - k) return null;
      const outCells: number[] = [];
      for (let dj = -k; dj <= k; dj++)
        for (let di = -k; di <= k; di++) outCells.push(f * nn + (j + dj) * n + i + di);
      return outCells;
    };
    const dry = (c: number) =>
      global.height[c]! > 20 &&
      global.height[c]! < 1500 &&
      lakeDepth[c]! <= 0 &&
      m1s[c]![3]! < 0.2 &&
      W[c]!.mountain < 0.1;
    // Score a kind at a cell: the least weight over the 5×5 block (0 if any cell fails).
    const kindWeight = (k: Kind, c: number): number => {
      const w = W[c]!;
      const rock = rockOf(lith[c]!);
      switch (k) {
        case 'downs':
          // Outside the wet, warm biomes, where limestone stood in tower karst until WP-2.68a.
          return rock === Rock.Limestone && !WET_WARM.has(global.finish.biome[c]!) ? w.band : 0;
        case 'vales':
          return rock === Rock.Shale ? w.band : 0;
        case 'scarplands':
          return rock === Rock.Sandstone ? w.band * smooth(0.65, 0.85, w.hard) : 0;
        case 'drumlins':
          return w.drumlin;
        case 'knolls':
          return w.knoll;
        case 'foothills':
          return w.foot * (1 - w.mountain);
        case 'rolling':
          return w.rolling;
        case 'plains':
          return w.lay * (1 - smooth(5, 40, global.uplift[c]!)) * (1 - w.band);
        default:
          return 0;
      }
    };
    const taken: Vec3d[] = [];
    const farFromTaken = (d: Vec3d) =>
      taken.every((t) => Math.acos(Math.min(1, d.dot(t))) * R > 40_000);
    const windowAt = (d: Readonly<Vec3d>, w = WINDOW): Window => {
      const uv = directionToCubeFace(d);
      return {
        face: uv.face,
        x0: Math.max(0, Math.min(size - w, Math.round(uv.u * size) - w / 2)),
        y0: Math.max(0, Math.min(size - w, Math.round(uv.v * size) - w / 2)),
        size: w,
      };
    };
    const readWindow = async (synth: TileSynthesizer, win: Window) => {
      const keys = new Map<string, TileKey>();
      for (const sy of [win.y0, win.y0 + win.size - 1])
        for (const sx of [win.x0, win.x0 + win.size - 1]) {
          const k = tileKey(
            win.face as TileKey['face'],
            LEVEL,
            Math.floor(sx / TILE_TEXELS),
            Math.floor(sy / TILE_TEXELS),
          );
          keys.set(tileKeyString(k), k);
        }
      const data = new Map<string, TileData>();
      for (const t of await synth.generate([...keys.values()])) data.set(tileKeyString(t.key), t);
      const h = new Float32Array(win.size * win.size);
      const lake = new Float32Array(win.size * win.size);
      const river = new Uint8Array(win.size * win.size);
      const forest = new Uint8Array(win.size * win.size);
      for (let y = 0; y < win.size; y++)
        for (let x = 0; x < win.size; x++) {
          const sx = win.x0 + x;
          const sy = win.y0 + y;
          const k = tileKey(
            win.face as TileKey['face'],
            LEVEL,
            Math.floor(sx / TILE_TEXELS),
            Math.floor(sy / TILE_TEXELS),
          );
          const t = data.get(tileKeyString(k))!;
          const i =
            (sy - k.y * TILE_TEXELS + TILE_BORDER) * TILE_STRIDE +
            sx -
            k.x * TILE_TEXELS +
            TILE_BORDER;
          h[y * win.size + x] = t.height[i]!;
          lake[y * win.size + x] = t.lake[i]!;
          river[y * win.size + x] = (t.material[i]! >>> 8) & 0xff;
          forest[y * win.size + x] = t.material[i]! >>> 24;
        }
      return { h, lake, river, forest, keys: [...keys.values()] };
    };
    // A window sample's direction (sample k of a face's `size` lies at u = k / size).
    const sampleDir = (win: Window, x: number, y: number) =>
      cubeFaceUvToDirection(win.face as CubeFace, (win.x0 + x) / size, (win.y0 + y) / size);

    // Floodplain samples of a window: within max(250 m, 8 widths) of a river ≥ 60 m wide.
    const floodplain = (win: Window, keys: TileKey[]) => {
      const ids = new Set<number>();
      for (const k of keys) for (const s of index.forTile(k, 2500, R)) ids.add(s);
      const seg = index.segments.data;
      const mask = new Uint8Array(win.size * win.size);
      const d = new Vec3d();
      for (let y = 0; y < win.size; y++)
        for (let x = 0; x < win.size; x++) {
          d.copy(sampleDir(win, x, y));
          for (const s of ids) {
            const o = s * RIVER_SEGMENT_FIELDS;
            const w = Math.min(seg[o + 6]!, seg[o + 7]!);
            if (w < 60) continue;
            const segLen =
              Math.hypot(
                seg[o + 3]! - seg[o]!,
                seg[o + 4]! - seg[o + 1]!,
                seg[o + 5]! - seg[o + 2]!,
              ) * R;
            if (Math.max(0, seg[o + 8]! - seg[o + 9]!) / Math.max(segLen, 1) > 0.002) continue;
            const ax = seg[o]!;
            const ay = seg[o + 1]!;
            const az = seg[o + 2]!;
            const bx = seg[o + 3]! - ax;
            const by = seg[o + 4]! - ay;
            const bz = seg[o + 5]! - az;
            const t = Math.min(
              1,
              Math.max(
                0,
                ((d.x - ax) * bx + (d.y - ay) * by + (d.z - az) * bz) /
                  Math.max(bx * bx + by * by + bz * bz, 1e-20),
              ),
            );
            const dist = Math.hypot(d.x - ax - t * bx, d.y - ay - t * by, d.z - az - t * bz) * R;
            if (dist < Math.max(250, 8 * w)) {
              mask[y * win.size + x] = 1;
              break;
            }
          }
        }
      return mask;
    };

    const measure = (
      h: Float32Array,
      h0: Float32Array,
      w: number,
      fp: Uint8Array | null,
      hRef: Float32Array | null = null,
    ) => {
      const rel = relief2k(h, w);
      const rel500 = relief2k(h, w, BOX_500);
      const r500: number[] = [];
      const dh: number[] = [];
      let steepest = 0;
      let over100 = 0;
      const res = new Float32Array(h.length);
      for (let i = 0; i < h.length; i++) res[i] = h[i]! - h0[i]!;
      const hillRel = relief2k(res, w);
      const rel1 = relief2k(h, w, BOX_1K);
      const r = BOX >> 1;
      const rv: number[] = [];
      const hv: number[] = [];
      const r1: number[] = [];
      const sv: number[] = [];
      let flat = 0;
      let count = 0;
      const fpSlopes: number[] = [];
      for (let y = r; y < w - r; y++)
        for (let x = r; x < w - r; x++) {
          rv.push(rel[y * w + x]!);
          r500.push(rel500[y * w + x]!);
          if (hRef) dh.push(Math.abs(h[y * w + x]! - hRef[y * w + x]!));
          hv.push(hillRel[y * w + x]!);
          r1.push(rel1[y * w + x]!);
          const gx = (h[y * w + x + 1]! - h[y * w + x - 1]!) / (2 * spacing);
          const gy = (h[(y + 1) * w + x]! - h[(y - 1) * w + x]!) / (2 * spacing);
          const s = Math.hypot(gx, gy);
          sv.push(s);
          steepest = Math.max(steepest, s);
          if (s > 1) over100++;
          if (s < 0.02) flat++;
          count++;
          if (fp?.[y * w + x]) fpSlopes.push(s);
        }
      return {
        hill: hv.filter((v) => v >= HILL).length / hv.length,
        reliefP50: pct(rv, 0.5),
        reliefP95: pct(rv, 0.95),
        hillReliefP50: pct(hv, 0.5),
        hillReliefP95: pct(hv, 0.95),
        relief1kP50: pct(r1, 0.5),
        relief1kP95: pct(r1, 0.95),
        slopeP50: pct(sv, 0.5),
        slopeP95: pct(sv, 0.95),
        relief500P50: pct(r500, 0.5),
        relief500P95: pct(r500, 0.95),
        steepest,
        over100: over100 / count,
        changeP95: hRef ? pct(dh, 0.95) : NaN,
        over10: sv.filter((v) => v > 0.1).length / count,
        over20: sv.filter((v) => v > 0.2).length / count,
        flattest: flat / count,
        floodplain: fp
          ? {
              samples: fpSlopes.length,
              flat: fpSlopes.filter((v) => v < 0.02).length / Math.max(1, fpSlopes.length),
              slopeP95: pct(fpSlopes, 0.95),
            }
          : null,
      };
    };
    // The global grid's height range over a 5 × 5 block (m): how much the grid itself rolls.
    const range5 = (c: number) => {
      const blk = block(c, 2);
      if (!blk) return Infinity;
      let lo = Infinity;
      let hi = -Infinity;
      for (const b of blk) {
        lo = Math.min(lo, global.height[b]!);
        hi = Math.max(hi, global.height[b]!);
      }
      return hi - lo;
    };
    const flatEnough: Record<Kind, number> = {
      downs: 120,
      vales: 120,
      scarplands: 200,
      drumlins: 100,
      knolls: 100,
      foothills: 300,
      rolling: 100,
      plains: 40,
      floodplain: 100,
    };

    // The windows: the best cell of each kind not found yet.
    const picks: { kind: Kind; d: Vec3d; cell: number; note: string }[] = [];
    for (const kind of KINDS) {
      if (found.has(kind)) continue;
      if (kind === 'floodplain') {
        // The widest slow river in the lowlands, away from the coast and lakes.
        const seg = index.segments.data;
        const segs = seg.length / RIVER_SEGMENT_FIELDS;
        let best = -1;
        let bestW = 0;
        for (let s = 0; s < segs; s++) {
          const o = s * RIVER_SEGMENT_FIELDS;
          const w = Math.min(seg[o + 6]!, seg[o + 7]!);
          if (w <= bestW || seg[o + 8]! < -1e20) continue;
          const segLen =
            Math.hypot(
              seg[o + 3]! - seg[o]!,
              seg[o + 4]! - seg[o + 1]!,
              seg[o + 5]! - seg[o + 2]!,
            ) * R;
          if (Math.max(0, seg[o + 8]! - seg[o + 9]!) / Math.max(segLen, 1) > 0.002) continue;
          const d = new Vec3d(seg[o]!, seg[o + 1]!, seg[o + 2]!).normalize();
          const uv = directionToCubeFace(d);
          const c =
            uv.face * n * n +
            Math.min(n - 1, Math.floor(uv.v * n)) * n +
            Math.min(n - 1, Math.floor(uv.u * n));
          const blk = block(c, 3);
          if (!blk || !blk.every((b) => dry(b) || lakeDepth[b]! <= 0)) continue;
          if (!dry(c) || !farFromTaken(d) || range5(c) > flatEnough.floodplain) continue;
          // Hill country nearby, so the window shows the floodplain kept flat among hills.
          const wt = W[c]!;
          if (Math.max(wt.band, wt.knoll, wt.drumlin, wt.rolling, wt.foot) < 0.3) continue;
          best = s;
          bestW = w;
        }
        if (best < 0) continue;
        const o = best * RIVER_SEGMENT_FIELDS;
        const d = new Vec3d(seg[o]!, seg[o + 1]!, seg[o + 2]!).normalize();
        taken.push(d);
        picks.push({ kind, d, cell: -1, note: `river ${bestW.toFixed(0)} m wide` });
        found.add(kind);
        continue;
      }
      const cands: { c: number; score: number }[] = [];
      for (let c = 0; c < cells; c++) {
        if (!dry(c)) continue;
        const w0 = kindWeight(kind, c);
        if (w0 < 0.5 || range5(c) > flatEnough[kind]) continue;
        // Hill kinds in a climate that leaves them (no steppe or desert), so the window shows them.
        if (kind !== 'plains' && kind !== 'foothills' && m1s[c]![0]! > 0.12) continue;
        const blk = block(c, 2);
        if (!blk) continue;
        let least = Infinity;
        for (const b of blk) least = Math.min(least, dry(b) ? kindWeight(kind, b) : 0);
        if (least < 0.5) continue;
        cands.push({ c, score: least });
      }
      cands.sort((a, b) => b.score - a.score || a.c - b.c);
      const chosen: number[] = [];
      for (const { c } of cands) {
        if (chosen.length >= (kind === 'scarplands' ? 8 : kind === 'plains' ? 1 : CANDIDATES))
          break;
        const d = dirOf(c);
        if (!farFromTaken(d)) continue;
        if (chosen.some((o) => Math.acos(Math.min(1, d.dot(dirOf(o)))) * R < 40_000)) continue;
        chosen.push(c);
      }
      if (chosen.length === 0) continue;
      let pick = chosen[0]!;
      if (chosen.length > 1) {
        // The window with the most hill relief after among the best candidates: the scarplands'
        // at the 95th percentile (their faces), the other kinds' at the median, since the hills'
        // height varies by district (`hillRegion`) and a kind's window should show its hills.
        let most = -1;
        for (const c of chosen) {
          const win = windowAt(dirOf(c));
          const { h } = await readWindow(synthOn, win);
          const { h: h0 } = await readWindow(synthBase, win);
          const m = measure(h, h0, win.size, null);
          const score = kind === 'scarplands' ? m.hillReliefP95 : m.hillReliefP50;
          if (score > most) {
            most = score;
            pick = c;
          }
        }
      }
      const d = dirOf(pick);
      taken.push(d);
      picks.push({
        kind,
        d,
        cell: pick,
        note: `${PROVINCE_NAMES[prov[pick]!]}, ${ROCK_NAMES[rockOf(lith[pick]!)]}, uplift ${global.uplift[pick]!.toFixed(0)} m, grid ${global.height[pick]!.toFixed(0)} m ± ${(range5(pick) / 2).toFixed(0)} m`,
      });
      found.add(kind);
    }

    // Measure, draw and lay out the views.
    const report: Record<string, unknown> = { seed: seedName, windows: {} };
    const rows: Uint8Array[][] = [];
    const names = variants.map((v) => v.name).join(' / ');
    const f = (x: number, d = 0) => (Number.isFinite(x) ? x.toFixed(d) : '–');
    const share = (x: number) => `${(100 * x).toFixed(0)}%`;
    const slopeRows: string[] = [];
    const limitRows: string[] = [];
    md.push(`## Seed ${seedName}`, '', `Each cell: generator ${names}.`, '');
    md.push(
      '| kind | where | hill country | hill relief p50 | hill relief p95 | relief p50 | relief p95 | flattest | floodplain flat (slope p95) |',
      '| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
    );
    for (const p of picks) {
      const win = windowAt(p.d);
      const reads = [];
      for (const v of variants) reads.push(await readWindow(v.synth, win));
      const on = reads[reads.length - 1]!;
      const off = reads[0]!;
      const gr = await readWindow(synthBase, win);
      const fp = floodplain(win, on.keys);
      const ms = reads.map((r) => measure(r.h, gr.h, win.size, fp, off.h));
      const lat = Math.asin(p.d.y) / DEG;
      const lon = Math.atan2(p.d.x, p.d.z) / DEG;
      (report.windows as Record<string, unknown>)[p.kind] = {
        lat,
        lon,
        cell: p.cell,
        note: p.note,
        ...Object.fromEntries(variants.map((v, i) => [v.name, ms[i]])),
        meanRise:
          on.h.reduce((a, b) => a + b, 0) / on.h.length -
          off.h.reduce((a, b) => a + b, 0) / off.h.length,
      };
      const all = (g: (m: (typeof ms)[number]) => string) => ms.map(g).join(' / ');
      md.push(
        `| ${p.kind} | ${lat.toFixed(2)}°, ${lon.toFixed(2)}°; ${p.note} | ${all((m) => share(m.hill))} | ` +
          `${all((m) => f(m.hillReliefP50))} m | ${all((m) => f(m.hillReliefP95))} m | ` +
          `${all((m) => f(m.reliefP50))} m | ${all((m) => f(m.reliefP95))} m | ` +
          `${all((m) => share(m.flattest))} | ` +
          (ms[0]!.floodplain && ms[0]!.floodplain.samples > 0
            ? `${all((m) => share(m.floodplain!.flat))} (${all((m) => f(100 * m.floodplain!.slopeP95, 1))}%), ${ms[0]!.floodplain.samples} samples |`
            : '– |'),
      );
      console.log(md[md.length - 1]);
      slopeRows.push(
        `| ${p.kind} | ${all((m) => f(100 * m.slopeP50, 1))}% | ${all((m) => f(100 * m.slopeP95, 1))}% | ` +
          `${all((m) => share(m.over10))} | ${all((m) => share(m.over20))} | ` +
          `${all((m) => f(m.relief1kP50))} m | ${all((m) => f(m.relief1kP95))} m | ${all((m) => share(m.flattest))} |`,
      );
      console.log(slopeRows[slopeRows.length - 1]);
      limitRows.push(
        `| ${p.kind} | ${all((m) => f(m.relief500P50, 1))} m | ${all((m) => f(m.relief500P95, 1))} m | ` +
          `${all((m) => f(100 * m.steepest, 0))}% | ${all((m) => (100 * m.over100).toFixed(2))}% | ` +
          `${all((m) => f(m.changeP95, 1))} m |`,
      );
      console.log(limitRows[limitRows.length - 1]);
      let lo = Infinity;
      let hi = -Infinity;
      for (const r of reads)
        for (const v of r.h) {
          lo = Math.min(lo, v);
          hi = Math.max(hi, v);
        }
      const shades = reads.map((r) => hillshade(r.h, win.size, spacing, lo, hi));
      rows.push(shades);
      variants.forEach((v, i) =>
        writeFileSync(
          join(out, `hillshade-${p.kind}-${v.name}.png`),
          encodePng(win.size * SCALE, win.size * SCALE, shades[i]!),
        ),
      );
      if (writeViews) {
        // Walking height: the lowest dry sample within 1.2 km of the center, not on a river or
        // a lake and in open ground (no forest within three samples, so the canopy does not
        // hide the view), facing the highest ground 1 to 3 km away along 24 bearings (after).
        const open = (x: number, y: number) => {
          for (let dy = -3; dy <= 3; dy++)
            for (let dx = -3; dx <= 3; dx++) {
              const xx = x + dx;
              const yy = y + dy;
              if (xx < 0 || yy < 0 || xx >= win.size || yy >= win.size) continue;
              if (on.forest[yy * win.size + xx]! > 25) return false;
            }
          return true;
        };
        const c0 = win.size / 2;
        let eye = -1;
        // Out to 2.4 km where the first 1.2 km are all forest.
        for (const reach of [1200, 2400]) {
          const rr = Math.min(Math.round(reach / spacing), c0 - 3);
          for (let y = c0 - rr; y <= c0 + rr; y++)
            for (let x = c0 - rr; x <= c0 + rr; x++) {
              const i = y * win.size + x;
              if ((x - c0) ** 2 + (y - c0) ** 2 > rr * rr) continue;
              if (on.river[i]! > 0 || on.h[i]! < on.lake[i]! + 1 || on.h[i]! <= 1) continue;
              if (!open(x, y)) continue;
              if (eye < 0 || on.h[i]! < on.h[eye]!) eye = i;
            }
          if (eye >= 0) break;
        }
        if (eye < 0) eye = c0 * win.size + c0;
        const ex = eye % win.size;
        const ey = Math.floor(eye / win.size);
        const eyeDir = sampleDir(win, ex, ey);
        let bestH = -Infinity;
        let heading = 0;
        for (let k = 0; k < 24; k++) {
          const hd = (k * 15 * Math.PI) / 180;
          let top = -Infinity;
          for (let dist = 1000; dist <= 3000; dist += 200) {
            const q = offsetPoint(eyeDir, hd, dist, 0, R);
            const uv = directionToCubeFace(q);
            if (uv.face !== win.face) continue;
            const x = Math.round(uv.u * size) - win.x0;
            const y = Math.round(uv.v * size) - win.y0;
            if (x < 0 || y < 0 || x >= win.size || y >= win.size) continue;
            top = Math.max(top, on.h[y * win.size + x]!);
          }
          if (top > bestH) {
            bestH = top;
            heading = hd;
          }
        }
        const center = sampleDir(win, c0, c0);
        const highEye = offsetPoint(center, heading, -4500, 0, R);
        const ll = (d: Vec3d) => ({ lat: Math.asin(d.y), lon: Math.atan2(d.x, d.z) });
        // The views of WP-2.41c, lit by a low sun from the side (the render preview takes the
        // morning's or the evening's sun, whichever lights the heading from the side), so they
        // face within 50° of north or south. Heights on the "after" ground (nearest sample).
        const hAt = (q: Vec3d) => {
          const uv = directionToCubeFace(q);
          if (uv.face !== win.face) return NaN;
          const x = Math.round(uv.u * size) - win.x0;
          const y = Math.round(uv.v * size) - win.y0;
          if (x < 0 || y < 0 || x >= win.size || y >= win.size) return NaN;
          return on.h[y * win.size + x]!;
        };
        const sideHeadings: number[] = [];
        for (let k = 0; k < 24; k++)
          if (Math.abs(Math.cos(k * 15 * DEG)) >= Math.cos(50 * DEG))
            sideHeadings.push(k * 15 * DEG);
        // Oblique: OBLIQUE_GROUND m over the ground, OBLIQUE_BACK m back from the window's center,
        // along the heading whose rays (it and 15° to either side, 0.6 to 6.5 km out) climb and
        // fall the most (their summed rises and falls), looking toward the horizon over the
        // window's center.
        let oblique = { score: -1, heading: 0 };
        for (const hd of sideHeadings) {
          const eyeO = offsetPoint(center, hd, -OBLIQUE_BACK, 0, R);
          let score = 0;
          for (const da of [-15 * DEG, 0, 15 * DEG]) {
            let prev = NaN;
            for (let dist = 600; dist <= 6500; dist += 100) {
              const v = hAt(offsetPoint(eyeO, hd + da, dist, 0, R));
              if (Number.isFinite(v) && Number.isFinite(prev)) score += Math.abs(v - prev);
              prev = v;
            }
          }
          if (score > oblique.score) oblique = { score, heading: hd };
        }
        const obliqueEye = offsetPoint(center, oblique.heading, -OBLIQUE_BACK, 0, R);
        const obliqueDrop = hAt(obliqueEye) + OBLIQUE_GROUND - hAt(center);
        const obliquePitch = Math.min(
          -2 * DEG,
          Math.max(-10 * DEG, -0.7 * Math.atan2(obliqueDrop, OBLIQUE_BACK)),
        );
        // A rise: an open sample within 2.5 km of the center (no forest within three samples,
        // no river or lake) that no sample within three stands over by more than 3 m, facing
        // the heading where the ground falls most within 0.2 to 1.2 km and rises most again 1.2
        // to 3.2 km out: across a valley to its far side. Plains have none: there the highest
        // open sample, facing the most of the same.
        let rise = { score: -Infinity, i: -1, heading: 0, drop: 0 };
        const rr = Math.min(Math.round(2500 / spacing), c0 - 4);
        const clear = (x: number, y: number, most: number) => {
          for (let dy = -1; dy <= 1; dy++)
            for (let dx = -1; dx <= 1; dx++)
              if (on.forest[(y + dy) * win.size + x + dx]! > most) return false;
          return true;
        };
        // The forest at a direction (nearest sample; 255 outside the window).
        const forestAt = (q: Vec3d) => {
          const uv = directionToCubeFace(q);
          const x = Math.round(uv.u * size) - win.x0;
          const y = Math.round(uv.v * size) - win.y0;
          if (uv.face !== win.face || x < 0 || y < 0 || x >= win.size || y >= win.size) return 255;
          return on.forest[y * win.size + x]!;
        };
        // Open at the eye and for 400 m ahead, so neither a canopy nor a wood's edge fills the
        // frame. Relaxed step by step where a window has no such top over a valley 15 m deep:
        // tops within 12 m, then 30 m, then a light wood at the eye.
        for (const [over, most] of [
          [3, 25],
          [12, 25],
          [30, 25],
          [30, 85],
        ] as const) {
          for (let y = c0 - rr; y <= c0 + rr; y += 2)
            for (let x = c0 - rr; x <= c0 + rr; x += 2) {
              if ((x - c0) ** 2 + (y - c0) ** 2 > rr * rr) continue;
              const i = y * win.size + x;
              const he = on.h[i]!;
              if (on.river[i]! > 0 || he < on.lake[i]! + 1 || he <= 1 || !clear(x, y, most))
                continue;
              let top = true;
              for (let dy = -3; dy <= 3 && top; dy++)
                for (let dx = -3; dx <= 3; dx++)
                  if (on.h[(y + dy) * win.size + x + dx]! > he + over) {
                    top = false;
                    break;
                  }
              if (!top) continue;
              const d0 = sampleDir(win, x, y);
              for (const hd of sideHeadings) {
                let blocked = false;
                for (let dist = 50; dist <= 400 && !blocked; dist += 50)
                  blocked = forestAt(offsetPoint(d0, hd, dist, 0, R)) > 40;
                if (blocked) continue;
                let near = Infinity;
                let far = -Infinity;
                for (let dist = 200; dist <= 3200; dist += 100) {
                  const v = hAt(offsetPoint(d0, hd, dist, 0, R));
                  if (!Number.isFinite(v)) continue;
                  if (dist <= 1200) near = Math.min(near, v);
                  else far = Math.max(far, v);
                }
                if (!Number.isFinite(near) || !Number.isFinite(far)) continue;
                const drop = he - near;
                const score = (drop >= 15 ? 1000 : 0) + drop + 0.7 * (far - near);
                if (score > rise.score) rise = { score, i, heading: hd, drop };
              }
            }
          if (rise.drop >= 15) break;
        }
        if (rise.i < 0) rise = { score: 0, i: eye, heading, drop: 0 };
        const riseDir = sampleDir(win, rise.i % win.size, Math.floor(rise.i / win.size));
        views.push({
          seed: seedName,
          kind: p.kind,
          walk: { ...ll(eyeDir), heading, pitch: 2 * DEG, height: 1.7 },
          high: {
            ...ll(highEye),
            heading: bearing(highEye, center),
            pitch: -Math.atan2(2000, 4500),
            ground: 2000,
          },
          oblique: {
            ...ll(obliqueEye),
            heading: oblique.heading,
            pitch: obliquePitch,
            ground: OBLIQUE_GROUND,
          },
          rise: {
            ...ll(riseDir),
            heading: rise.heading,
            pitch: -Math.min(5 * DEG, Math.atan2(Math.max(rise.drop, 0), 1500)),
            height: 1.7,
            drop: rise.drop,
          },
        });
      }
    }
    md.push(
      '',
      `Slopes (central differences over 2 samples) and the local relief within 1 km (max − min over ${BOX_1K} samples), generator ${names}:`,
      '',
      '| kind | slope p50 | slope p95 | over 10% | over 20% | relief 1 km p50 | relief 1 km p95 | under 2% |',
      '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
      ...slopeRows,
      '',
      `WP-2.62's measures: the relief within 500 m (max − min over ${BOX_500} samples), the steepest slope, the share over 100% (45°) and the change of the ground against generator ${variants[0]!.name} at the 95th percentile, generator ${names}:`,
      '',
      '| kind | relief 500 m p50 | relief 500 m p95 | steepest | over 100% | change p95 |',
      '| --- | ---: | ---: | ---: | ---: | ---: |',
      ...limitRows,
    );
    if (rows.length > 0) {
      const sheet = composeSheet({
        tileW: WINDOW * SCALE,
        tileH: WINDOW * SCALE,
        columns: variants.map((v) => `GENERATOR ${v.name}`),
        rows: picks.map((p) => p.kind.toUpperCase()),
        tiles: rows,
        title: `SEED ${seedName} LEVEL 6, ${((WINDOW * spacing) / 1000).toFixed(1)} KM SQUARE, RELIEF X${EXAGGERATION}`,
      });
      writeFileSync(
        join(out, `lowlands-${seedName}.png`),
        encodePng(sheet.width, sheet.height, sheet.rgb),
      );
    }

    // The survey: random lowland windows, the share of hill country.
    const surveyN = Number(env.SURVEY ?? 48);
    if (surveyN > 0) {
      const r = rng(params.seed, 'lowland-survey');
      const land: number[] = [];
      for (let c = 0; c < cells; c++)
        if (
          global.height[c]! > 2 &&
          global.height[c]! < 1500 &&
          global.uplift[c]! < 500 &&
          lakeDepth[c]! <= 0
        )
          land.push(c);
      // Per variant: the means over the windows (all hold the same count of samples).
      const sums = variants.map(() => ({
        hill: 0,
        over10: 0,
        over20: 0,
        flattest: 0,
        slopeP95: 0,
        relief500P95: 0,
        steepest: 0,
        over100: 0,
        changeP95: 0,
      }));
      const perKind: Record<string, number[]> = {};
      const changes: number[] = [];
      const pooled: number[] = [];
      for (let k = 0; k < surveyN; k++) {
        const c = land[r.int(land.length)]!;
        const win = windowAt(dirOf(c), 96);
        const h0 = (await readWindow(synthBase, win)).h;
        const ms = [];
        let hRef: Float32Array | null = null;
        for (const v of variants) {
          const h = (await readWindow(v.synth, win)).h;
          hRef ??= h;
          ms.push(measure(h, h0, 96, null, hRef));
          if (v === variants[variants.length - 1])
            for (let i = 0; i < h.length; i++) pooled.push(Math.abs(h[i]! - hRef[i]!));
        }
        ms.forEach((m, i) => {
          const sm = sums[i]!;
          sm.hill += m.hill / surveyN;
          sm.over10 += m.over10 / surveyN;
          sm.over20 += m.over20 / surveyN;
          sm.flattest += m.flattest / surveyN;
          sm.slopeP95 += m.slopeP95 / surveyN;
          sm.relief500P95 += m.relief500P95 / surveyN;
          sm.steepest = Math.max(sm.steepest, m.steepest);
          sm.over100 += m.over100 / surveyN;
          sm.changeP95 += m.changeP95 / surveyN;
        });
        changes.push(ms[ms.length - 1]!.changeP95);
        const w = W[c]!;
        const kind =
          w.band > 0.4
            ? 'cuesta band'
            : w.foot > 0.4
              ? 'foothills'
              : w.knoll > 0.4
                ? 'knolls'
                : w.drumlin > 0.4
                  ? 'drumlins'
                  : w.rolling > 0.4
                    ? 'rolling'
                    : 'plains';
        (perKind[kind] ??= []).push(ms[ms.length - 1]!.hill);
      }
      const pc = (x: number) => `${(100 * x).toFixed(0)}%`;
      const line =
        `survey, ${surveyN} windows of 4.6 km on seed ${seedName}, generator ${names}: hill country ` +
        sums.map((m) => pc(m.hill)).join(' / ') +
        '; slopes over 10% ' +
        sums.map((m) => pc(m.over10)).join(' / ') +
        ', over 20% ' +
        sums.map((m) => pc(m.over20)).join(' / ') +
        ', under 2% ' +
        sums.map((m) => pc(m.flattest)).join(' / ') +
        '; slope p95 (mean of the windows) ' +
        sums.map((m) => pc(m.slopeP95)).join(' / ') +
        ', relief within 500 m p95 ' +
        sums.map((m) => `${m.relief500P95.toFixed(1)} m`).join(' / ') +
        ', steepest ' +
        sums.map((m) => pc(m.steepest)).join(' / ') +
        ', over 100% ' +
        sums.map((m) => `${(100 * m.over100).toFixed(3)}%`).join(' / ') +
        `, the change against generator ${variants[0]!.name}: p95 over all samples ${pct(pooled, 0.95).toFixed(1)} m, p99 ${pct(pooled, 0.99).toFixed(1)} m, the windows' p95 at the mean ${sums[sums.length - 1]!.changeP95.toFixed(1)} m and worst ${Math.max(...changes).toFixed(1)} m` +
        `; hill country by kind (generator ${variants[variants.length - 1]!.name}): ` +
        Object.entries(perKind)
          .map(
            ([k, v]) =>
              `${k} ${v.length} (${((100 * v.reduce((a, b) => a + b, 0)) / v.length).toFixed(0)}%)`,
          )
          .join(', ');
      console.log(line);
      md.push('', line);
      report.survey = {
        windows: surveyN,
        ...Object.fromEntries(variants.map((v, i) => [v.name, sums[i]])),
        perKind,
      };
    }

    // The settlements in hill country: level in their folds?
    const settleN = Number(env.SETTLE ?? 40);
    if (settleN > 0) {
      const s = built.graph.settlements;
      const count = settlementsAtLeast(s, VILLAGE_MIN_POPULATION);
      const rows2: string[] = [];
      const res: unknown[] = [];
      let checked = 0;
      for (let i = 0; i < count && checked < settleN; i++) {
        const d = new Vec3d(s.points[i * 3]!, s.points[i * 3 + 1]!, s.points[i * 3 + 2]!);
        const uv = directionToCubeFace(d);
        const c =
          uv.face * n * n +
          Math.min(n - 1, Math.floor(uv.v * n)) * n +
          Math.min(n - 1, Math.floor(uv.u * n));
        const w = W[c]!;
        if (Math.max(w.band, w.knoll, w.drumlin, w.rolling, w.foot) * (1 - w.mountain) < 0.3)
          continue;
        checked++;
        const rad = builtUpRadius(s.population[i]!);
        const span = Math.min(WINDOW, 2 * Math.ceil((rad + 1600) / spacing) + 4);
        const win = windowAt(d, span);
        const off = await readWindow(synthOff, win);
        const on = await readWindow(synthOn, win);
        let change = 0;
        const slopes = [0, 0];
        let center = 0;
        let ring = 0;
        let ringN = 0;
        let centerOff = 0;
        let ringOff = 0;
        for (let y = 1; y < span - 1; y++)
          for (let x = 1; x < span - 1; x++) {
            const q = sampleDir(win, x, y);
            const dist = Math.acos(Math.min(1, q.dot(d))) * R;
            const i2 = y * span + x;
            if (dist <= rad) change = Math.max(change, Math.abs(on.h[i2]! - off.h[i2]!));
            if (dist <= rad + 100)
              [off.h, on.h].forEach((h, v) => {
                const gx = (h[i2 + 1]! - h[i2 - 1]!) / (2 * spacing);
                const gy = (h[i2 + span]! - h[i2 - span]!) / (2 * spacing);
                slopes[v] = Math.max(slopes[v]!, Math.hypot(gx, gy));
              });
            if (dist <= 60) {
              center = on.h[i2]!;
              centerOff = off.h[i2]!;
            }
            if (dist >= rad + 800 && dist <= rad + 1500) {
              ring += on.h[i2]!;
              ringOff += off.h[i2]!;
              ringN++;
            }
          }
        const fold = center - ring / Math.max(1, ringN);
        const foldOff = centerOff - ringOff / Math.max(1, ringN);
        res.push({
          i,
          name: s.names[i],
          people: s.population[i],
          rad,
          change,
          slopes,
          fold,
          foldOff,
        });
        rows2.push(
          `| ${s.names[i]} | ${s.population[i]!.toFixed(0)} | ${rad.toFixed(0)} m | ${change.toFixed(1)} m | ` +
            `${(100 * slopes[0]!).toFixed(0)}% / ${(100 * slopes[1]!).toFixed(0)}% | ${foldOff.toFixed(0)} / ${fold.toFixed(0)} m |`,
        );
      }
      md.push(
        '',
        `Settlements in hill country on seed ${seedName} (${checked}):`,
        '',
        '| settlement | people | built-up radius | ground changed within it | steepest within it + 100 m, before / after | fold before / after |',
        '| --- | ---: | ---: | ---: | ---: | ---: |',
        ...rows2,
      );
      report.settlements = res;
      console.log(md.slice(-rows2.length - 3).join('\n'));
    }

    // The kernel's time: the same 16 lowland tiles, off and on, three rounds each.
    if (env.TIMING !== '0' && picks.length > 0) {
      const keys: TileKey[] = [];
      for (const p of picks) {
        const win = windowAt(p.d);
        keys.push(
          tileKey(
            win.face as TileKey['face'],
            LEVEL,
            Math.floor((win.x0 + WINDOW / 2) / TILE_TEXELS),
            Math.floor((win.y0 + WINDOW / 2) / TILE_TEXELS),
          ),
        );
      }
      while (keys.length < 16) keys.push(...keys.slice(0, 16 - keys.length));
      const times: Record<string, number[]> = { off: [], on: [] };
      for (let round = 0; round < 4; round++)
        for (const [name, s] of [
          ['off', synthOff],
          ['on', synthOn],
        ] as const) {
          const t0 = performance.now();
          await s.generate(keys);
          if (round > 0) times[name]!.push((performance.now() - t0) / keys.length);
        }
      const med = (v: number[]) => pct(v, 0.5);
      const line = `kernel, ${keys.length} level-6 tiles in a batch: ${med(times.off!).toFixed(1)} ms a tile off, ${med(times.on!).toFixed(1)} ms on (median of 3 rounds, this adapter)`;
      console.log(line);
      md.push('', line);
      report.timing = times;
    }
    md.push('');
    writeFileSync(join(out, `lowlands-${seedName}.json`), JSON.stringify(report, null, 2) + '\n');
    synthOff.dispose();
    synthMid?.dispose();
    synthOn.dispose();
    synthBase.dispose();
  }
  writeFileSync(join(out, 'lowlands.md'), md.join('\n') + '\n');
  if (writeViews) writeFileSync(viewsFile, JSON.stringify(views, null, 2) + '\n');
  console.log(`wrote ${join(out, 'lowlands.md')}`);
});
