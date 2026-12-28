/**
 * The riparian groves' study for WP-2.109 (D-568, amending D-303): measures the
 * grove-likelihood gradient — the forest density the tile kernel bakes, in bands out
 * from the bank — across the marginal biomes: savanna, grassland, shrubland, wetland,
 * moorland, tundra, alpine, and the deserts, where the gallery may be the only trees.
 * The tundra and alpine kinds read zero wherever the tree line cuts them, as they
 * should. Run on `main` (an untracked copy of this file) it measures the corridor rule
 * the gradient replaced: the world is the same on both, no stored map changes with
 * generator 29.
 *
 * It also finds the three scenes for the before/after pairs — the dry country's river
 * (the corridor's core belt, which the gradient keeps), a moorland stream (the
 * gradient's clearest change) and a road the removed rows would have lined (D-567) —
 * and writes their poses only when the file does not
 * exist yet, so before and after frames keep their poses (as tools/valleyViews.preview.ts's
 * do). Each entry carries a `pose` for
 * VIEWS=riparian (tools/render.preview.ts) and a `cam` with an absolute altitude and
 * degrees for VIEWS=cam, which any checkout draws — the before frames come from `main`
 * that way.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/riparianGroves.preview.ts
 *
 * Env: SEED (1983), GRES (the app's default), SPOTS (rivers measured per biome; 3),
 * OUT (tools/out/wp2109) → OUT/riparian-report.json and OUT/riparian-views.json.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { daysPerYear, VERNAL_EQUINOX_DAY } from '../src/core/calendar';
import { directionToCubeFace } from '../src/core/coords';
import {
  tileKeyString,
  tileForDirection,
  TILE_BORDER,
  TILE_STRIDE,
  TILE_TEXELS,
} from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { bearing } from '../src/dev/bench/path';
import { canopySeed, cellHash, hashBits } from '../src/world/canopy';
import { hamletStart } from '../src/world/graph/graph';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { CubeGrid } from '../src/core/cubeGrid';
import { offsetPoint } from '../src/world/edits/frame';
import { TileSynthesizer, tileSettlements } from '../src/world/gpu/tileSynth';
import type { TileData } from '../src/world/gpu/tileSynth';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { RiverIndex } from '../src/world/riverIndex';
import { buildWorld } from '../src/world/worldBuild';
import { Biome } from '../src/world/biomes';
import { ClimateTexture } from '../src/render/common/climateTexture';
import { testGpu } from '../tests/gpu/device';
import { previewWorld } from './previewWorld';

const env = process.env;
/** Distances from the bank (m) at which the baked density is read. */
const BANDS = [10, 25, 50, 100, 200, 400, 800];
/** The canopy threshold: bake density at or over it is a closed grove (D-296). */
const CLOSED = 0.42;
/** The green belt's tuning, as the kernel reads it (tileSynth's `green*`). */
const BELT_WIDTHS = 9;
const BELT_MIN = 250;
const BELT_MAX = 2300;
/** The pose's field of view (deg). */
const FOV = 60;
/** The marginal biomes the report walks, each row of it. */
const KINDS: { kind: string; biomes: Biome[] }[] = [
  { kind: 'savanna', biomes: [Biome.Savanna] },
  { kind: 'grassland', biomes: [Biome.TemperateGrassland] },
  { kind: 'shrubland', biomes: [Biome.Shrubland] },
  { kind: 'wetland', biomes: [Biome.Wetland] },
  { kind: 'moorland', biomes: [Biome.Moorland] },
  { kind: 'tundra', biomes: [Biome.Tundra] },
  { kind: 'alpine', biomes: [Biome.Alpine] },
  {
    kind: 'desert',
    biomes: [
      Biome.HotDesert,
      Biome.ColdDesert,
      Biome.RockyDesert,
      Biome.RedRockDesert,
      Biome.FogDesert,
    ],
  },
];
/** The dry-country biomes the pose scene's river runs through. */
const DRY: Biome[] = [Biome.Savanna, Biome.TemperateGrassland, Biome.Shrubland];

it('measures the riparian groves and lays out the dry river scene', async () => {
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  const out = env.OUT ?? join(import.meta.dirname, 'out', 'wp2109');
  mkdirSync(out, { recursive: true });
  const seedName = env.SEED ?? '1983';
  const spots = Number(env.SPOTS ?? 3);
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
  const gGrid = new CubeGrid(n);
  const h = global.height;
  const lake = global.finish.drainage.lakeDepth;
  const biome = global.finish.biome;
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
    forest: global.finish.forest,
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
  const sp = built.graph.settlements.points;
  const towns = Array.from(
    { length: hamletStart(built.graph.settlements) },
    (_, i) => new Vec3d(sp[i * 3]!, sp[i * 3 + 1]!, sp[i * 3 + 2]!),
  );
  const dist = (a: Readonly<Vec3d>, b: Readonly<Vec3d>) => Math.acos(Math.min(1, a.dot(b))) * R;
  const farFromTowns = (d: Readonly<Vec3d>) => towns.every((t) => dist(t, d) > 3000);

  // The level-6 bake, as tools/valleyViews.preview.ts reads it.
  const LEVEL = 6;
  const tiles = new Map<string, TileData>();
  const keyOf = (d: Readonly<Vec3d>): TileKey => tileForDirection(d, LEVEL);
  const load = async (ds: Readonly<Vec3d>[]) => {
    const want = new Map<string, TileKey>();
    for (const d of ds) {
      const k = keyOf(d);
      if (!tiles.has(tileKeyString(k))) want.set(tileKeyString(k), k);
    }
    if (want.size === 0) return;
    for (const t of await synth.generate([...want.values()])) tiles.set(tileKeyString(t.key), t);
  };
  /** The nearest bake sample's forest density (0..1), or NaN off the loaded bake. */
  const densityAt = (d: Readonly<Vec3d>) => {
    const k = keyOf(d);
    const t = tiles.get(tileKeyString(k));
    if (!t) return NaN;
    const uv = directionToCubeFace(d);
    const size = TILE_TEXELS << LEVEL;
    const sx = Math.round(uv.u * size - k.x * TILE_TEXELS);
    const sy = Math.round(uv.v * size - k.y * TILE_TEXELS);
    return (t.material[(sy + TILE_BORDER) * TILE_STRIDE + sx + TILE_BORDER]! >>> 24) / 255;
  };
  /** The nearest bake sample's height (m), or NaN off the loaded bake. */
  const groundAt = (d: Readonly<Vec3d>) => {
    const k = keyOf(d);
    const t = tiles.get(tileKeyString(k));
    if (!t) return NaN;
    const uv = directionToCubeFace(d);
    const size = TILE_TEXELS << LEVEL;
    const sx = Math.round(uv.u * size - k.x * TILE_TEXELS);
    const sy = Math.round(uv.v * size - k.y * TILE_TEXELS);
    return t.height[(sy + TILE_BORDER) * TILE_STRIDE + sx + TILE_BORDER]!;
  };

  /** The bake's height at a direction, bilinear between texel centers, exactly as the
   * render preview's own ground read (tools/render.preview.ts's `bakedGround`) does it:
   * the number the poses' altitudes ride, identical on both checkouts, so the `pose`
   * and the `cam` numbers place the eye at the same absolute altitude either way. */
  const groundBilinear = (d: Readonly<Vec3d>) => {
    const k = keyOf(d);
    const t = tiles.get(tileKeyString(k));
    if (!t) return NaN;
    const uv = directionToCubeFace(d);
    const size = TILE_TEXELS << LEVEL;
    const fx = uv.u * size - k.x * TILE_TEXELS;
    const fy = uv.v * size - k.y * TILE_TEXELS;
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const tx = fx - x0;
    const ty = fy - y0;
    const at = (x: number, y: number) =>
      t.height[(y + TILE_BORDER) * TILE_STRIDE + x + TILE_BORDER]!;
    return (
      (at(x0, y0) * (1 - tx) + at(x0 + 1, y0) * tx) * (1 - ty) +
      (at(x0, y0 + 1) * (1 - tx) + at(x0 + 1, y0 + 1) * tx) * ty
    );
  };
  /** True while every point 2.5 km out on eight headings is land above the sea: the
   * far view spans hardly more than a kilometer, so a shore beyond the ring stays out
   * of the frame. */
  const inland = (d: Readonly<Vec3d>) => {
    for (let i = 0; i < 8; i++) {
      const c = cellOf(offsetPoint(d, (i / 8) * 2 * Math.PI, 2500, 0, R));
      if (h[c]! <= 0 || lake[c]! > 0) return false;
    }
    return true;
  };

  // A river segment worth measuring: its middle's cell is land of `kinds`, out of
  // lakes (its own cell and the neighbors round both ends), a real river width.
  const seg = index.segments.data;
  const F = index.segments.fields ?? 12;
  const cellOf = (d: Readonly<Vec3d>) => gGrid.cellOfDirection(d as Vec3d);
  const nearLake = (d: Readonly<Vec3d>) => {
    const uv = directionToCubeFace(d);
    const face = uv.face;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const x = Math.min(n - 1, Math.max(0, Math.floor(uv.u * n) + dx));
        const y = Math.min(n - 1, Math.max(0, Math.floor(uv.v * n) + dy));
        if (lake[face * n * n + y * n + x]! > 0) return true;
      }
    return false;
  };
  interface Spot {
    a: Vec3d;
    b: Vec3d;
    mid: Vec3d;
    across: Vec3d;
    width: number;
    belt: number;
    cell: number;
  }
  const spotOf = (s: number): Spot | null => {
    const a = new Vec3d(seg[s * F]!, seg[s * F + 1]!, seg[s * F + 2]!);
    const b = new Vec3d(seg[s * F + 3]!, seg[s * F + 4]!, seg[s * F + 5]!);
    const mid = a.clone().add(b).normalize();
    const cell = cellOf(mid);
    const width = (seg[s * F + 6]! + seg[s * F + 7]!) / 2;
    if (width < 8 || width > 120 || h[cell]! < 5 || nearLake(mid)) return null;
    const across = mid.clone().cross(b.clone().sub(a)).normalize();
    return {
      a,
      b,
      mid,
      across,
      width,
      belt: Math.min(BELT_MAX, Math.max(BELT_MIN, BELT_WIDTHS * width)),
      cell,
    };
  };
  const picks = (accept: (c: number) => boolean): Spot[] => {
    const found: Spot[] = [];
    for (let s = 0; s < index.segments.count && found.length < spots; s++) {
      const spot = spotOf(s);
      if (!spot || !accept(spot.cell)) continue;
      // Well separated: at least 150 km from the picks before it.
      if (found.some((f) => dist(f.mid, spot.mid) < 150_000)) continue;
      found.push(spot);
    }
    return found;
  };

  // The report: per kind, the mean baked density per band out from the bank (both
  // sides), and the share of a band's samples that hold a closed grove.
  const report: Record<string, unknown>[] = [];
  for (const { kind, biomes } of KINDS) {
    const set = new Set<number>(biomes as number[]);
    const chosen = picks((c) => set.has(biome[c] as number));
    if (chosen.length === 0) {
      report.push({ kind, spots: 0, note: 'no such river in this world' });
      console.log(`${kind}: no river through it found`);
      continue;
    }
    const samples = chosen.flatMap((spot) =>
      BANDS.flatMap((band) =>
        [-1, 1].map((side) => ({
          spot,
          band,
          d: spot.mid
            .clone()
            .addScaled(spot.across, (side * (spot.width / 2 + band)) / R)
            .normalize(),
        })),
      ),
    );
    await load(samples.map((s) => s.d));
    const rows = BANDS.map((band) => {
      const ds = samples
        .filter((s) => s.band === band)
        .map((s) => densityAt(s.d))
        .filter(Number.isFinite);
      const mean = ds.reduce((a, b) => a + b, 0) / Math.max(1, ds.length);
      const closed = ds.filter((d) => d >= CLOSED).length / Math.max(1, ds.length);
      return { band, mean: +mean.toFixed(3), closed: +closed.toFixed(2) };
    });
    report.push({
      kind,
      spots: chosen.length,
      width: +chosen[0]!.width.toFixed(1),
      belt: +chosen[0]!.belt.toFixed(0),
      bands: rows,
    });
    console.log(
      `${kind}: ${chosen.length} river${chosen.length > 1 ? 's' : ''} of ${chosen
        .map((s) => s.width.toFixed(0))
        .join('/')} m — ` +
        `density by band (m from the bank): ${rows.map((r) => `${r.band}: ${r.mean}`).join(', ')}`,
    );
  }
  writeFileSync(
    join(out, 'riparian-report.json'),
    `${JSON.stringify({ seed: seedName, generator: 'this checkout', kinds: report }, null, 1)}\n`,
  );

  // The two river scenes: the dry country's — the corridor's core belt, which the
  // gradient keeps by design, and its outer quarter, which it now woods — and a
  // moorland stream, the gradient's clearest change: woods where the corridor never
  // reached. The wetlands' base forest already woods their rivers and the tundra's and
  // alpine's stay bare under the tree line's cut, as the report's rows show.
  const views: unknown[] = [];
  const viewFile = join(out, 'riparian-views.json');
  if (existsSync(viewFile)) {
    console.log(`${viewFile} exists: the views keep their poses`);
    return;
  }
  // The renders keep the epoch's day; each scene carries the day of its own hemisphere's
  // summer (as tools/valleyViews.preview.ts).
  const yearDays = daysPerYear(params);
  const mainNorth = world.info.mainContinent[1] >= 0;
  const epochDay = (226 / 365) * yearDays + (mainNorth ? 0 : yearDays / 2);
  const modY = (a: number) => ((a % yearDays) + yearDays) % yearDays;
  const summerDay = (y: number) =>
    Math.floor(modY(VERNAL_EQUINOX_DAY + (y >= 0 ? 0.35 : 0.85) * yearDays - epochDay));
  /** One scene: two poses — one near the bank looking along the river, and 2 km
   * over it looking down — each carrying a `pose` (VIEWS=riparian) and `cam`
   * numbers (VIEWS=cam, for the before frames from `main`). Both ride the eye's
   * absolute altitude, so either reader places the eye identically. `near` lifts the
   * near shot over the shrub layer where the bank's own woods would block it.
   * False when the river has no bank the bake holds above the water within 200 m
   * (a marsh river). */
  const scene = async (
    spot: Spot,
    kinds: [string, string],
    note: Record<string, unknown>,
    near: { up: number; pitch: number } = { up: 1.7, pitch: 0 },
  ) => {
    // The eye on the bank: the nearest side and offset whose ground the level-6 bake
    // holds above the water, then its height from the level-9 bake. A level-9 sample
    // still in the channel steps 30 m farther out along the same side.
    let eye: Vec3d | null = null;
    let side = 1;
    let off = 0;
    for (const s of [1, -1]) {
      for (const o of [10, 30, 60, 120, 200]) {
        const at = spot.mid
          .clone()
          .addScaled(spot.across, (s * (spot.width / 2 + o)) / R)
          .normalize();
        await load([at]);
        const g = groundAt(at);
        if (Number.isFinite(g) && g > 1) {
          eye = at;
          side = s;
          off = o;
          break;
        }
      }
      if (eye) break;
    }
    if (!eye) return false;
    let bank: Vec3d = eye;
    let ground = NaN;
    for (let step = 0; step < 4 && !Number.isFinite(ground); step++) {
      const at =
        step === 0
          ? bank
          : spot.mid
              .clone()
              .addScaled(spot.across, (side * (spot.width / 2 + off + 30 * step)) / R)
              .normalize();
      await load([at]);
      const g = groundBilinear(at);
      if (Number.isFinite(g) && g > 0.5) {
        bank = at;
        ground = g;
      }
    }
    if (!Number.isFinite(ground)) ground = Math.max(groundAt(bank), 1.7);
    const along = bearing(spot.mid, spot.b);
    const day = summerDay(bank.y);
    const p = { lat: Math.asin(bank.y), lon: Math.atan2(bank.x, bank.z) };
    const shot = (name: string, pitch: number, altitude: number) => {
      views.push({
        seed: seedName,
        kind: name,
        day,
        ...note,
        pose: { ...p, heading: along, pitch, altitude, fov: FOV * DEG },
        cam: {
          lat: p.lat / DEG,
          lon: p.lon / DEG,
          altitude,
          heading: along / DEG,
          pitch: pitch / DEG,
          fov: FOV,
        },
      });
    };
    shot(kinds[0]!, near.pitch, ground + near.up);
    shot(kinds[1]!, -62 * DEG, ground + 2000);
    console.log(
      `${kinds[0]} river at ${(p.lat / DEG).toFixed(3)}, ${(p.lon / DEG).toFixed(3)}: ` +
        `biome ${biome[spot.cell]}, width ${spot.width.toFixed(0)} m, belt ${spot.belt.toFixed(0)} m`,
    );
    return true;
  };
  // The dry-country rivers by dryness, away from towns, until one has a bank.
  const scratch = new Float32Array(4);
  const drys: { spot: Spot; moisture: number }[] = [];
  for (let s = 0; s < index.segments.count; s++) {
    const spot = spotOf(s);
    if (!spot || !DRY.includes(biome[spot.cell] as Biome)) continue;
    if (!farFromTowns(spot.mid)) continue;
    climate.sampleAt(spot.mid, scratch);
    drys.push({ spot, moisture: scratch[2]! });
  }
  drys.sort((a, b) => a.moisture - b.moisture);
  for (const d of drys)
    if (
      await scene(d.spot, ['bank', 'far'], {
        moisture: +d.moisture.toFixed(2),
        width: +d.spot.width.toFixed(1),
      })
    )
      break;
  if (views.length === 0)
    throw new Error('no dry-country river with a bank in this world; widen the criteria');
  // The moorland streams by width — the widest belt to read in a frame — until one
  // has a bank. The pick stays inland: the coast's shallows would fill the far view.
  const moors: Spot[] = [];
  for (let s = 0; s < index.segments.count; s++) {
    const spot = spotOf(s);
    if (!spot || biome[spot.cell] !== Biome.Moorland) continue;
    if (!farFromTowns(spot.mid)) continue;
    if (!inland(spot.mid)) continue;
    moors.push(spot);
  }
  moors.sort((a, b) => b.width - a.width);
  const before = views.length;
  for (const m of moors)
    if (
      await scene(
        m,
        ['moor-bank', 'moor-far'],
        { width: +m.width.toFixed(1) },
        {
          up: 25,
          pitch: -12 * DEG,
        },
      )
    )
      break;
  if (views.length === before)
    throw new Error('no moorland river with a bank in this world; widen the criteria');
  // The road scene for D-567: a stretch the removed rule would have lined — the road's
  // own run gate (share 0.2 and 0.3 by class, seed 0x4ac215) passing for every run whose
  // stretches could cover the pose point — in open wet country away from towns, the eye
  // 80 m over the road looking down its length. Both sides draw it with VIEWS=cam.
  const roadNet = built.graph.roads;
  const share = (cls: number) => (cls ? 0.3 : 0.2);
  const roadSeed = canopySeed(params.seed) ^ 0x4ac215;
  let roadPick: { k: number; r: number; at: Vec3d; heading: number } | null = null;
  scan: for (let k = 0; k < roadNet.count && !roadPick; k++) {
    const cls = roadNet.roadClass[k]!;
    const rowed = (r: number) =>
      [-1, 0, 1].every(
        (dr) => r + dr >= 0 && hashBits(cellHash(k, r + dr, 0, roadSeed), 0) < share(cls),
      );
    let along = 0;
    for (let p = roadNet.offsets[k]!; p < roadNet.offsets[k + 1]! - 1; p++) {
      const a = new Vec3d(
        roadNet.points[p * 3]!,
        roadNet.points[p * 3 + 1]!,
        roadNet.points[p * 3 + 2]!,
      );
      const b = new Vec3d(
        roadNet.points[p * 3 + 3]!,
        roadNet.points[p * 3 + 4]!,
        roadNet.points[p * 3 + 5]!,
      );
      const length = a.distanceTo(b) * R;
      for (let r = Math.floor(along / 500); r <= Math.floor((along + length) / 500); r++) {
        const mid = r * 500 + 250;
        if (mid < along || mid > along + length || !rowed(r)) continue;
        const at = a
          .clone()
          .scale(1 - (mid - along) / Math.max(length, 1e-9))
          .addScaled(b, (mid - along) / Math.max(length, 1e-9))
          .normalize();
        const cell = cellOf(at);
        if (h[cell]! < 5) continue;
        if (biome[cell] === Biome.Savanna || global.finish.forest[cell]! >= 40) continue;
        if (!farFromTowns(at)) continue;
        climate.sampleAt(at, scratch);
        if (scratch[2]! <= 0.3) continue;
        roadPick = { k, r, at, heading: bearing(a, b) };
        break scan;
      }
      along += length;
    }
  }
  if (!roadPick) throw new Error('no road the removed rule would have lined in this world');
  {
    const { at, heading, k, r } = roadPick;
    await load([at]);
    const gb = groundBilinear(at);
    const ga = groundAt(at);
    const base = Number.isFinite(gb) && gb > 0.5 ? gb : Number.isFinite(ga) ? ga : 0;
    const altitude = base + 80;
    const day = summerDay(at.y);
    const p = { lat: Math.asin(at.y), lon: Math.atan2(at.x, at.z) };
    views.push({
      seed: seedName,
      kind: 'road',
      day,
      road: k,
      run: r,
      pose: { ...p, heading, pitch: -35 * DEG, altitude, fov: FOV * DEG },
      cam: {
        lat: p.lat / DEG,
        lon: p.lon / DEG,
        altitude,
        heading: heading / DEG,
        pitch: -35,
        fov: FOV,
      },
    });
    console.log(
      `road scene: road ${k} run ${r} of class ${roadNet.roadClass[k]} at ` +
        `${(p.lat / DEG).toFixed(3)}, ${(p.lon / DEG).toFixed(3)}`,
    );
  }
  writeFileSync(viewFile, `${JSON.stringify(views, null, 2)}\n`);
  console.log(`${views.length} poses written to ${viewFile}`);
});
