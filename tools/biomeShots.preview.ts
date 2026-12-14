/**
 * The biome reference shot list (docs/art-references/): for every biome of
 * tools/biomeShots.catalog.ts, one representative place in the world and two shots of it,
 * a vista from elevated ground and a walk at the chase camera's height, written to
 * docs/art-references/biome-shots.json (the poses VIEWS=biomeshots of tools/render.preview.ts
 * draws) and docs/art-references/biome-shots.md (the table).
 *
 * A place is chosen by geometry alone, from the global maps and the level-6 bake:
 * - purity: the share of land within a few kilometers in the same biome (other biomes kept
 *   out of frame), the sea not counted against it;
 * - away from cube-face edges (the tiles' seams), tunnels and towns' cores;
 * - the vista: the highest ground near a pure cell, facing the heading with the most of the
 *   biome, relief and water ahead and no near rise blocking the view;
 * - the walk: a drawn road (InfraScene's smoothed lines) through pure ground, facing along
 *   it toward the more level side; else open ground in the biome, facing its longest view;
 * - the time: the hemisphere's summer (as tools/valleyViews.preview.ts), the hour that puts
 *   the sun 12–30° up and about 120° off the vista's heading, 25–50° up and about 135° off
 *   the walk's (side and back light).
 *
 *   npx vitest run --config vitest.tools.config.ts tools/biomeShots.preview.ts
 *   env: SEED (1983), GRES (the app's default), OUT (docs/art-references), ONLY=slug,slug
 *        (lay out those biomes again and keep the others' entries from the existing file),
 *        AVOID=slug:lat,lon[;…] (degrees: keep a biome's place 25 km or more from a spot
 *        whose render failed), MD=1 rewrites the table from the JSON alone.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import {
  daysPerYear,
  defaultEpoch,
  sunDirection,
  VERNAL_EQUINOX_DAY,
  withLocalTime,
} from '../src/core/calendar';
import { cubeFaceUvToDirection, directionToCubeFace } from '../src/core/coords';
import type { CubeFace } from '../src/core/coords';
import { CubeGrid } from '../src/core/cubeGrid';
import {
  tileForDirection,
  tileKey,
  tileKeyString,
  TILE_BORDER,
  TILE_STRIDE,
  TILE_TEXELS,
} from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { DAY, DEG, HOUR } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { Biome, TileCover } from '../src/world/biomes';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { localFrame, offsetPoint } from '../src/world/edits/frame';
import { hamletStart, settlementKind } from '../src/world/graph/graph';
import { TileSynthesizer, tileSettlements } from '../src/world/gpu/tileSynth';
import type { TileData } from '../src/world/gpu/tileSynth';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { RiverIndex } from '../src/world/riverIndex';
import { cellCenterDirection } from '../src/world/rivers';
import { buildWorld } from '../src/world/worldBuild';
import {
  CROWN_SPACING,
  ROW_RUN,
  ROW_SHARE,
  SEED_ROW,
} from '../src/render/world/forest/forestLayer';
import { ROAD_TILE_LEVEL } from '../src/render/world/infra/infraScene';
import { habitabilityAt } from '../src/render/common/habitabilityTexture';
import { canopySeed, cellHash, hashBits } from '../src/world/canopy';
import { InfraScene } from '../src/render/world/infra/infraScene';
import { testGpu } from '../tests/gpu/device';
import { BIOME_CATALOG, NOT_SHOT } from './biomeShots.catalog';
import type { BiomeEntry } from './biomeShots.catalog';
import { previewWorld } from './previewWorld';

const env = process.env;
/** The capture's image size: the field of view is vertical, so the horizontal follows it. */
export const SHOT_WIDTH = 2560;
export const SHOT_HEIGHT = 1080;
/** Vertical fields of view (deg): about 78° and 88° across at 2560 × 1080. */
const VISTA_FOV = 38;
const WALK_FOV = 45;
/** The vista's eye over its high ground (m): over the crowns where the biome is forest. */
const VISTA_HEIGHT = 30;
const VISTA_HEIGHT_FOREST = 45;
/** The walker's chase eye (src/app/walker.ts's WALKER_RIG: 2.7 m over the feet). */
const WALK_HEIGHT = 2.7;

export interface ShotRecord {
  id: string;
  biome: string;
  slug: string;
  status: string;
  shot: 'vista' | 'walk';
  zone: string | null;
  lat: number;
  lon: number;
  groundElevation: number;
  cameraHeight: number;
  heading: number;
  pitch: number;
  fov: number;
  fovHorizontal: number;
  day: number;
  date: string;
  localTime: string;
  localHours: number;
  sun: { azimuth: number; elevation: number; relative: number };
  weather: string;
  clouds: string;
  reason: string;
  look: string;
  missing: string[];
  render: string;
  /** For VIEWS=biomeshots: radians, height over the drawn ground. */
  pose: { lat: number; lon: number; heading: number; pitch: number; height: number; fov: number };
}

export interface ShotFile {
  seed: string;
  generated: string;
  width: number;
  height: number;
  notes: string[];
  biomes: (Omit<BiomeEntry, 'weather'> & { shots: string[]; noLocation?: string })[];
  notShot: { name: string; why: string }[];
  shots: ShotRecord[];
}

const CLOUDS: Record<string, string> = {
  clear: 'clear sky, a little cirrus (0.3)',
  fair: 'fair-weather cumulus, a little cirrus (0.3)',
  overcast: 'overcast deck about 900 m over the ground, no sun on the ground',
  fog: 'fog over the ground under a low deck',
};

/** Biomes too dry for the forest layer's rows along roads (forestLayer.ts, moisture < 0.12). */
const ARID_BIOMES = new Set<number>([
  Biome.ColdDesert,
  Biome.HotDesert,
  Biome.RockyDesert,
  Biome.RedRockDesert,
  Biome.FogDesert,
]);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

it('lays out the biome reference shots', { timeout: 3_600_000 }, async () => {
  const out = env.OUT ?? join(import.meta.dirname, '..', 'docs', 'art-references');
  mkdirSync(out, { recursive: true });
  const jsonFile = join(out, 'biome-shots.json');
  if (env.MD === '1') {
    writeTable(JSON.parse(readFileSync(jsonFile, 'utf8')) as ShotFile, join(out, 'biome-shots.md'));
    return;
  }
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  const seedName = env.SEED ?? '1983';
  const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed: seedName });
  const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
  const R = params.radius;
  const { world, global } = await previewWorld(
    gpu,
    params,
    COARSE_RESOLUTION,
    Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION),
  );
  const n = global.n;
  const grid = new CubeGrid(n);
  const h = global.height;
  const biome = global.finish.biome;
  const lake = global.finish.drainage.lakeDepth;
  const zones = global.finish.zones;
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
  const infra = new InfraScene(built.graph, R);

  // Towns' and cities' cores (cobbles, buildings) and every settlement's point.
  const st = built.graph.settlements;
  const cores: { c: Vec3d; r: number }[] = [];
  for (let i = 0; i < hamletStart(st); i++) {
    const kind = settlementKind(st.population[i]!);
    const c = new Vec3d(st.points[i * 3]!, st.points[i * 3 + 1]!, st.points[i * 3 + 2]!);
    cores.push({ c, r: kind === 'city' ? 4000 : kind === 'town' ? 2500 : 900 });
  }
  const dist = (a: Readonly<Vec3d>, b: Readonly<Vec3d>) => Math.acos(Math.min(1, a.dot(b))) * R;
  const outsideCores = (d: Readonly<Vec3d>) => cores.every((s) => dist(s.c, d) > s.r);
  // Every settlement, hamlets too: their fields paint the open ground round them.
  const allSettlements = Array.from(
    { length: st.population.length },
    (_, i) => new Vec3d(st.points[i * 3]!, st.points[i * 3 + 1]!, st.points[i * 3 + 2]!),
  );
  const awayFromFields = (d: Readonly<Vec3d>) => allSettlements.every((c) => dist(c, d) > 2500);
  /**
   * Off the farmland the terrain paints wherever the graph's habitability passes about 0.3
   * (landShading.ts, farmCover), near a settlement or not.
   */
  const unfarmed = (d: Readonly<Vec3d>) =>
    habitabilityAt(infra.habitability, infra.habitabilityResolution, d) < 0.25;
  /** Off the cube faces' edges by at least 8 km (the tiles' seams). */
  const offSeams = (d: Readonly<Vec3d>) => {
    const uv = directionToCubeFace(d);
    const m = 8000 / ((Math.PI / 2) * R);
    return uv.u > m && uv.u < 1 - m && uv.v > m && uv.v < 1 - m;
  };
  const avoid = new Map<string, Vec3d[]>();
  for (const part of (env.AVOID ?? '').split(';').filter(Boolean)) {
    const [slug, at] = part.split(':') as [string, string];
    const [la, lo] = at.split(',').map(Number) as [number, number];
    const d = latLonDir(la * DEG, lo * DEG);
    avoid.set(slug, [...(avoid.get(slug) ?? []), d]);
  }

  // The level-6 bake, tile by tile as asked (as tools/valleyViews.preview.ts).
  const LEVEL = 6;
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
  /** Tiles a check read before they were loaded: `settled` loads them and runs it again. */
  const missing = new Map<string, TileKey>();
  const sample = (d: Readonly<Vec3d>) => {
    const k = keyOf(d);
    const t = tiles.get(tileKeyString(k));
    if (!t) {
      missing.set(tileKeyString(k), k);
      return null;
    }
    const uv = directionToCubeFace(d);
    const size = TILE_TEXELS << LEVEL;
    const sx = Math.round(uv.u * size - k.x * TILE_TEXELS);
    const sy = Math.round(uv.v * size - k.y * TILE_TEXELS);
    return { t, i: (sy + TILE_BORDER) * TILE_STRIDE + sx + TILE_BORDER };
  };
  const groundAt = (d: Readonly<Vec3d>) => {
    const s = sample(d);
    return s ? s.t.height[s.i]! : NaN;
  };
  const materialAt = (d: Readonly<Vec3d>) => {
    const s = sample(d);
    return s ? s.t.material[s.i]! : 0;
  };
  const coverAt = (d: Readonly<Vec3d>) => materialAt(d) & 0xff;
  const densityAt = (d: Readonly<Vec3d>) => (materialAt(d) >>> 24) / 255;
  const wetAt = (d: Readonly<Vec3d>) => {
    const s = sample(d);
    if (!s) return false;
    const m = s.t.material[s.i]!;
    return s.t.height[s.i]! <= 0 || ((m >>> 8) & 0xff) > 60 || ((m >>> 16) & 1) === 1;
  };

  /**
   * Runs a check until it reads no tile that was not loaded, so its answer never depends on
   * which tiles an earlier check happened to load (an ONLY run places as the full run does).
   */
  const settled = async <T>(f: () => Promise<T>): Promise<T> => {
    for (;;) {
      missing.clear();
      const r = await f();
      if (missing.size === 0) return r;
      for (const t of await synth.generate([...missing.values()]))
        tiles.set(tileKeyString(t.key), t);
    }
  };
  const cellOf = (d: Readonly<Vec3d>) => grid.cellOfDirection(d as Vec3d);
  const isLand = (c: number) => h[c]! > 0 && !(lake[c]! > 0);
  /** Whether a cell counts as the entry's biome (sea ice is a sea biome: its cells). */
  const matches = (e: BiomeEntry, c: number) =>
    e.kind === 'sea' ? biome[c] === e.code : isLand(c) && biome[c] === e.code;
  /** Share of the entry's biome among land cells on rings round d, and the land's share. */
  const purity = (e: BiomeEntry, d: Readonly<Vec3d>, radii: number[], k = 16) => {
    let same = 0;
    let land = 0;
    let all = 0;
    for (const r of radii)
      for (let i = 0; i < k; i++) {
        const c = cellOf(offsetPoint(d, (i / k) * 2 * Math.PI, r, 0, R));
        all++;
        if (e.kind === 'sea' ? h[c]! <= 0 : isLand(c)) land++;
        if (matches(e, c)) same++;
      }
    return { share: land ? same / land : 0, land: land / all };
  };
  const ll = (d: Readonly<Vec3d>) => ({ lat: Math.asin(d.y), lon: Math.atan2(d.x, d.z) });

  // The world's calendar as the renders keep it, and the summer of each hemisphere.
  const main = new Vec3d(...world.info.mainContinent);
  const calendar = defaultEpoch(main, params);
  const yearDays = daysPerYear(params);
  const epochDay = calendar.startDay;
  const modY = (a: number) => ((a % yearDays) + yearDays) % yearDays;
  const summerDayFor = (north: boolean) =>
    Math.floor(modY(VERNAL_EQUINOX_DAY + (north ? 0.3 : 0.8) * yearDays - epochDay));
  /** The time, the sun's azimuth and elevation (deg) at local hours `hr` on `day` at `d`. */
  const sunAt = (d: Readonly<Vec3d>, day: number, hr: number) => {
    const lon = Math.atan2(d.x, d.z);
    let t = withLocalTime(day * DAY, lon, hr * HOUR, params, calendar);
    if (t < 0) t = withLocalTime(day * DAY + DAY, lon, hr * HOUR, params, calendar);
    const s = sunDirection(t, params, calendar, new Vec3d());
    const up = d.clone().normalize();
    const { east, north } = localFrame(up);
    return {
      t,
      azimuth: (((Math.atan2(s.dot(east), s.dot(north)) / DEG) % 360) + 360) % 360,
      elevation: Math.asin(s.dot(up)) / DEG,
    };
  };
  /** The quarter hour between 06:00 and 18:00 nearest the wanted light. */
  const pickTime = (
    d: Readonly<Vec3d>,
    day: number,
    heading: number,
    el: [number, number],
    off: number,
  ) => {
    let best = { hr: 12, miss: Infinity };
    for (let q = 6 * 4; q <= 18 * 4; q++) {
      const hr = q / 4;
      const s = sunAt(d, day, hr);
      const rel = Math.abs(((s.azimuth - heading / DEG + 540) % 360) - 180);
      const elMiss =
        s.elevation < el[0] ? el[0] - s.elevation : s.elevation > el[1] ? s.elevation - el[1] : 0;
      const miss = 3 * elMiss + Math.abs(rel - off) + (s.elevation < 3 ? 1000 : 0);
      if (miss < best.miss) best = { hr, miss };
    }
    return best.hr;
  };
  const dateOf = (day: number) => {
    const doy = modY(epochDay + day);
    const m = Math.min(11, Math.floor((doy / yearDays) * 12));
    const dom =
      Math.floor(
        (doy / yearDays) * 365 - [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334][m]!,
      ) + 1;
    return `${dom} ${MONTHS[m]}`;
  };

  const only = env.ONLY?.split(',');
  const previous: ShotFile | null =
    only && existsSync(jsonFile) ? (JSON.parse(readFileSync(jsonFile, 'utf8')) as ShotFile) : null;
  const shots: ShotRecord[] = [];
  const noLocation = new Map<string, string>();

  // Candidates per biome, from a stride over the global grid.
  const byBiome = new Map<number, number[]>();
  for (let c = 0; c < h.length; c++) {
    const b = biome[c]!;
    if (b === Biome.SeaIce ? h[c]! > 0 : !isLand(c)) continue;
    let l = byBiome.get(b);
    if (!l) byBiome.set(b, (l = []));
    l.push(c);
  }
  for (const [b, l] of byBiome) console.log(`biome ${b}: ${l.length} cells`);

  for (const e of BIOME_CATALOG) {
    if (only && !only.includes(e.slug)) {
      shots.push(...(previous?.shots.filter((s) => s.slug === e.slug) ?? []));
      const was = previous?.biomes.find((x) => x.slug === e.slug)?.noLocation;
      if (was) noLocation.set(e.slug, was);
      continue;
    }
    if (e.kind === 'scar') {
      noLocation.set(
        e.slug,
        `No location: the scars come from the history simulation (phase 3). Paint over the ${e.proxy} shots.`,
      );
      continue;
    }
    const avoided = avoid.get(e.slug) ?? [];
    const okSite = (d: Readonly<Vec3d>) => offSeams(d) && avoided.every((a) => dist(a, d) > 25_000);
    // Beach: a tile cover. Its candidates are low coastal cells, kept once a bake sample
    // within 1 km of them is beach.
    const cells =
      e.kind === 'cover'
        ? [...byBiome.entries()]
            .filter(([b]) => b !== Biome.SeaIce)
            .flatMap(([, l]) => l)
            .filter((c) => h[c]! < 40 && purity(e, cellCenterDirection(n, c), [1500], 8).land < 0.9)
        : (byBiome.get(e.code!) ?? []);
    if (cells.length === 0) {
      noLocation.set(e.slug, `No ${e.name.toLowerCase()} in seed ${seedName}.`);
      console.log(`${e.slug}: none in this world`);
      continue;
    }
    // The biome's typical ground: the median height and |latitude| of its cells, so a place
    // is chosen where the biome usually is, not on its rare mountain outliers.
    const median = (xs: number[]) => xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;
    const tStride = Math.max(1, Math.floor(cells.length / 4000));
    const sampleCells = cells.filter((_, i) => i % tStride === 0);
    const typH = median(sampleCells.map((c) => h[c]!));
    const typLat = median(sampleCells.map((c) => Math.abs(cellCenterDirection(n, c).y)));
    const atypical = (c: number) =>
      Math.abs(Math.max(0, h[c]!) - Math.max(0, typH)) / 600 +
      Math.abs(Math.abs(cellCenterDirection(n, c).y) - typLat) / Math.sin(15 * DEG);
    console.log(
      `${e.slug}: typical ground ${typH.toFixed(0)} m, latitude ${(Math.asin(typLat) / DEG).toFixed(0)}°`,
    );
    const stride = Math.max(1, Math.floor(cells.length / 6000));
    const scored: { c: number; d: Vec3d; p: number; relief: number; water: number; typ: number }[] =
      [];
    for (let i = 0; i < cells.length; i += stride) {
      const c = cells[i]!;
      const d = cellCenterDirection(n, c).clone();
      if (!okSite(d)) continue;
      const near = e.kind === 'cover' ? { share: 1, land: 1 } : purity(e, d, [1500, 3000], 12);
      if (near.share < 0.85) continue;
      const far = e.kind === 'cover' ? { share: 1, land: 1 } : purity(e, d, [6000, 10000], 16);
      let lo = Infinity;
      let hi = -Infinity;
      let water = 0;
      let fsum = 0;
      let fland = 0;
      for (const r of [2000, 5000, 9000])
        for (let k = 0; k < 12; k++) {
          const q = cellOf(offsetPoint(d, (k / 12) * 2 * Math.PI, r, 0, R));
          lo = Math.min(lo, Math.max(0, h[q]!));
          hi = Math.max(hi, h[q]!);
          if (h[q]! <= 0 || lake[q]! > 0) water++;
          if (isLand(q)) {
            fsum += global.finish.forest[q]! / 255;
            fland++;
          }
        }
      const p = 0.6 * near.share + 0.4 * far.share;
      // Forest biomes want closed forest round them, not a thin stand of the class.
      if (e.forest && fsum / Math.max(1, fland) < 0.6) continue;
      // Coastal biomes (fog desert, mangrove) want the sea in reach.
      if (e.coastal && water === 0) continue;
      scored.push({ c, d, p, relief: hi - lo, water: water / 36, typ: atypical(c) });
    }
    // Vista candidates: purity first, then relief and some water in reach.
    // Biomes whose look rests on their landforms count relief to 1.2 km and typicality less.
    const vistaScore = (s: (typeof scored)[number]) =>
      3 * s.p +
      (e.relief ? Math.min(s.relief, 1200) / 400 : Math.min(s.relief, 700) / 700) +
      (s.water > 0 && s.water < 0.5 ? 0.3 : 0) -
      Math.min(2, s.typ) * (e.relief ? 0.25 : 1);
    scored.sort((a, b) => vistaScore(b) - vistaScore(a));
    console.log(`${e.slug}: ${cells.length} cells, ${scored.length} pure candidates`);
    if (scored.length === 0) {
      noLocation.set(
        e.slug,
        `No pure stand in seed ${seedName}: every ${e.name.toLowerCase()} cell lies within 3 km of another biome.`,
      );
      continue;
    }
    const zoneName = (d: Readonly<Vec3d>) => {
      const z = zones?.zone[cellOf(d)];
      return z !== undefined && zones?.records[z] ? zones.records[z].name : null;
    };
    const forestBiome = e.forest === true;
    /** The bake's forest density at q and round it (m), the least of them. */
    const closed = (q: Readonly<Vec3d>, rs: number[]) =>
      Math.min(densityAt(q), ...ringOf(q, rs, 8).map(densityAt));

    // ---- The vista.
    let vista: { eye: Vec3d; ground: number; head: number; pitch: number; why: string } | null =
      null;
    // A beach's candidates are many and mostly sandless: it tries more of them, flattest first.
    const vistaPool =
      e.kind === 'cover'
        ? scored
            .slice()
            .sort((a, b) => a.relief - b.relief)
            .slice(0, 120)
        : scored.slice(0, 12);
    type Vista = { eye: Vec3d; ground: number; head: number; pitch: number; why: string };
    // A biome whose look rests on a tile cover (wetland: marsh) wants it in view: every
    // shot first looks for it and falls back to the plain search where none is seen.
    let wantCover = e.cover !== undefined;
    const covered = (q: Readonly<Vec3d>) => e.cover !== undefined && coverAt(q) === e.cover;
    const tryVista = async (cand: (typeof scored)[number]): Promise<Vista | null> => {
      let beachAim: Vec3d[] | null = null;
      // The highest cell within 3 km that is still the biome, then the bake's highest sample
      // within 600 m of it. A forest biome's eye stays on wooded ground: its highest ground
      // often stands above the treeline, bare.
      const ring = [750, 1500, 2250, 3000].flatMap((r) =>
        Array.from({ length: 16 }, (_, k) => offsetPoint(cand.d, (k / 16) * 2 * Math.PI, r, 0, R)),
      );
      if (forestBiome) await load([cand.d, ...ring]);
      const woodedAt = (q: Readonly<Vec3d>) => !forestBiome || densityAt(q) >= 0.5;
      let top = cand.d;
      let topH = woodedAt(cand.d) ? h[cand.c]! : -Infinity;
      for (const q of ring) {
        const c = cellOf(q);
        if (matches(e, c) || (e.kind !== 'biome' && isLand(c)))
          if (h[c]! > topH && isLand(c) && woodedAt(q)) [top, topH] = [q, h[c]!];
      }
      if (e.kind === 'cover') {
        // A beach wants a headland: a rise over the coast within 1.5 km.
        await load([cand.d, ...ringOf(cand.d, [500, 1000, 1500], 16)]);
        const sand = [cand.d, ...ringOf(cand.d, [250, 500, 750, 1000], 16)].filter(
          (q) => coverAt(q) === TileCover.Beach,
        );
        if (sand.length < 3) return null;
        beachAim = sand;
      }
      await load([top, ...ringOf(top, [300, 600, 2000, 5000, 9000, 14000], 16)]);
      let eye = top;
      let eyeG = groundAt(top);
      for (const q of ringOf(top, [150, 300, 450, 600], 12)) {
        const g = groundAt(q);
        if (g > eyeG && (e.kind === 'cover' || matches(e, cellOf(q))) && woodedAt(q))
          [eye, eyeG] = [q, g];
      }
      if (!Number.isFinite(eyeG) || eyeG <= 0 || !outsideCores(eye) || !okSite(eye)) return null;
      const lift = forestBiome ? VISTA_HEIGHT_FOREST : VISTA_HEIGHT;
      const eyeAlt = eyeG + lift;
      let best: {
        head: number;
        score: number;
        pitch: number;
        share: number;
        relief: number;
        water: number;
      } | null = null;
      // Every tile the headings read, loaded first: a check never depends on what an earlier
      // biome happened to load.
      await load(
        Array.from({ length: 36 }, (_, a) =>
          [500, 2000, 5000, 9000, 12000, 14000].flatMap((s) =>
            [-0.35, 0, 0.35].map((side) =>
              offsetPoint(eye, (a / 36) * 2 * Math.PI + side, s, 0, R),
            ),
          ),
        ).flat(),
      );
      for (let a = 0; a < 36; a++) {
        const head = (a / 36) * 2 * Math.PI;
        let same = 0;
        let land = 0;
        let water = 0;
        let lo = Infinity;
        let hi = -Infinity;
        let blocked = 0;
        let wooded = 0;
        let woodedNear = 0;
        let landNear = 0;
        let cov = 0;
        const angles: number[] = [];
        for (const s of [500, 1000, 2000, 3500, 5000, 7000, 9000, 12000, 14000])
          for (const side of [-0.35, 0, 0.35]) {
            const q = offsetPoint(eye, head + side, s, 0, R);
            const c = cellOf(q);
            const g = groundAt(q);
            if (e.kind === 'sea' ? h[c]! <= 0 : isLand(c)) {
              land++;
              if (s <= 3500) landNear++;
            }
            if (matches(e, c)) same++;
            if (Number.isFinite(g)) {
              lo = Math.min(lo, Math.max(0, g));
              hi = Math.max(hi, g);
              if (wetAt(q)) water++;
              if (densityAt(q) >= 0.5) {
                wooded++;
                if (s <= 3500) woodedNear++;
              }
              if (covered(q)) cov++;
              // The curvature's drop, so far ground sits lower.
              const ang = Math.atan2(g - eyeAlt - (s * s) / (2 * R), s);
              if (side === 0) angles.push(ang);
              if (s <= 2000 && ang > 1 * DEG) blocked++;
            }
          }
        const share = land ? same / land : 0;
        const relief = hi - lo;
        const wfrac = water / 27;
        const score =
          3 * share +
          Math.min(relief, 1000) / 800 +
          (wfrac > 0.02 && wfrac < 0.5 ? 0.5 : 0) -
          blocked * 0.6 -
          (e.kind === 'biome' ? Math.max(0, wfrac - 0.5) * 2 : 0) +
          (forestBiome ? (3 * wooded) / 27 : 0) +
          (wantCover ? (6 * cov) / 27 : 0) -
          // Open biomes are seen in the open: copses yes, a wall of woods no.
          (!forestBiome && land ? 3 * Math.max(0, wooded / land - 0.25) : 0);
        // Pitch: down toward the ground 2 to 7 km out, the horizon kept in the upper third.
        const mid = angles.slice(2, 6).filter(Number.isFinite);
        const down = mid.length ? mid.reduce((x, y) => x + y, 0) / mid.length : -3 * DEG;
        const pitch = Math.max(-12 * DEG, Math.min(-1.5 * DEG, 0.6 * down));
        // A forest biome's vista looks over its forest, not past bare hills above the treeline
        // toward woods on the horizon: the near ground (to 3.5 km) is mostly wooded too.
        if (forestBiome && (wooded < 0.5 * land || woodedNear < 0.6 * landNear)) continue;
        if (wantCover && cov < 2) continue;
        if (!best || score > best.score) best = { head, score, pitch, share, relief, water: wfrac };
      }
      if (beachAim && best) {
        // A beach's vista looks down at its sand from the headland.
        const c = beachAim.reduce((a, q) => a.add(q), new Vec3d()).normalize();
        const { east, north } = localFrame(eye);
        const to = c.clone().sub(eye);
        const head = Math.atan2(to.dot(east), to.dot(north));
        const along = Math.max(200, dist(c, eye));
        best = {
          ...best,
          head,
          share: 1,
          pitch: Math.max(-14 * DEG, Math.min(-2 * DEG, Math.atan2(-eyeAlt, along) * 0.8)),
        };
      }
      if (!best || best.share < 0.7) return null;
      return {
        eye,
        ground: eyeG,
        head: best.head,
        pitch: best.pitch,
        why:
          `the highest ground of a stand ${(100 * cand.p).toFixed(0)}% ${e.kind === 'cover' ? 'coastal' : 'pure'} within 10 km; ` +
          `${(100 * best.share).toFixed(0)}% of the land ahead to 14 km is the biome, ` +
          `${best.relief.toFixed(0)} m of relief` +
          (best.water > 0.02 ? ', water in view' : '') +
          (wantCover ? ', its marsh ahead' : ''),
      };
    };
    for (const pass of wantCover ? [true, false] : [false]) {
      wantCover = pass;
      for (const cand of vistaPool) {
        vista = await settled(() => tryVista(cand));
        if (vista) break;
      }
      if (vista) break;
    }

    // ---- The walk: a road through pure ground near the best candidates.
    let walk: { eye: Vec3d; ground: number; head: number; pitch: number; why: string } | null =
      null;
    // Near the vista first (one place per biome), then the purest typical stands.
    const home = vista ? vista.eye : scored[0]!.d;
    const pool = scored
      .slice()
      .sort((a, b) => b.p - Math.min(2, b.typ) / 3 - (a.p - Math.min(2, a.typ) / 3));
    const anchors = [
      home,
      ...pool
        .filter((s) => dist(s.d, home) < 40_000)
        .sort((a, b) => dist(a.d, home) - dist(b.d, home))
        .slice(0, 20)
        .map((s) => s.d),
    ];
    const farAnchors = pool.slice(0, 40).map((s) => s.d);
    const roadPts: { p: Vec3d; tan: Vec3d; cls: number }[] = [];
    for (const line of infra.roadLines) {
      const pts = line.points;
      for (let i = 1; i + 1 < pts.length / 3; i++) {
        const p = new Vec3d(pts[i * 3]!, pts[i * 3 + 1]!, pts[i * 3 + 2]!);
        const a = new Vec3d(pts[i * 3 - 3]!, pts[i * 3 - 2]!, pts[i * 3 - 1]!);
        const b = new Vec3d(pts[i * 3 + 3]!, pts[i * 3 + 4]!, pts[i * 3 + 5]!);
        roadPts.push({ p, tan: b.sub(a), cls: line.roadClass });
      }
    }
    const roadNear = (d: Readonly<Vec3d>, within: number) =>
      roadPts.filter((r) => dist(r.p, d) < within);
    // The forest layer's rows of trees along roads (forestLayer.ts): a share of each road's
    // 500 m runs. An avenue is not the open biome's look, so a walk keeps its view free of them.
    const cSeed = canopySeed(params.seed);
    const rowsAhead = (p: Readonly<Vec3d>, head: number) => {
      const { east, north } = localFrame(p);
      // In view: within 700 m and 45° of the heading, or beside the eye.
      const inView = (q: Readonly<Vec3d>) => {
        const m = dist(q, p);
        if (m > 700) return false;
        if (m < 60) return true;
        const v = q.clone().sub(p);
        const off = Math.atan2(v.dot(east), v.dot(north)) - head;
        return Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) < 45 * DEG;
      };
      const keys = new Set<string>();
      for (let m = -100; m <= 800; m += 100)
        keys.add(tileKeyString(tileForDirection(offsetPoint(p, head, m, 0, R), ROAD_TILE_LEVEL)));
      for (const key of keys)
        for (const st of infra.roadsInTile(key)) {
          const len = st.a.distanceTo(st.b) * R;
          const steps = Math.max(1, Math.ceil(len / 25));
          for (let k = 0; k <= steps; k++) {
            const q = st.a
              .clone()
              .scale(1 - k / steps)
              .addScaled(st.b, k / steps)
              .normalize();
            if (!inView(q)) continue;
            const run = Math.floor((st.along + (k / steps) * len) / ROW_RUN);
            if (hashBits(cellHash(st.road, run, 0, cSeed ^ SEED_ROW), 0) < ROW_SHARE[st.roadClass]!)
              return true;
          }
        }
      return false;
    };
    type Walk = { eye: Vec3d; ground: number; head: number; pitch: number; why: string };
    const roadWalk = async (anchor: Vec3d): Promise<Walk | null> => {
      if (e.kind === 'sea') return null;
      const cands = roadNear(anchor, 12_000).filter(
        (r) =>
          outsideCores(r.p) &&
          okSite(r.p) &&
          matches(e, cellOf(r.p)) &&
          purity(e, r.p, [800, 1600, 2500], 12).share >= 0.85,
      );
      if (cands.length === 0) return null;
      cands.sort((x, y) => dist(x.p, anchor) - dist(y.p, anchor));
      for (const r of cands.slice(0, 6)) {
        await load([r.p, ...ringOf(r.p, [30, 200, 300, 1000], 8)]);
        const g = groundAt(r.p);
        if (!Number.isFinite(g) || g <= 0) continue;
        // Through the forest biomes the road runs between trees: closed woods 30 to 200 m round it.
        if (forestBiome && Math.min(...ringOf(r.p, [30, 60, 120, 200], 8).map(densityAt)) < 0.6)
          continue;
        // Through the open biomes it runs in the open, away from the fields round settlements:
        // no wood within 150 m of it.
        if (!forestBiome && !awayFromFields(r.p)) continue;
        if (!forestBiome && ![r.p, ...ringOf(r.p, [300, 700], 8)].every(unfarmed)) continue;
        if (!forestBiome && Math.max(...ringOf(r.p, [40, 80, 150], 8).map(densityAt)) > 0.4)
          continue;
        if (
          e.kind === 'cover' &&
          ![r.p, ...ringOf(r.p, [100, 250, 500], 8)].some((q) => coverAt(q) === TileCover.Beach)
        )
          continue;
        if (wantCover && ![r.p, ...ringOf(r.p, [50, 100, 200], 8)].some(covered)) continue;
        const { east, north } = localFrame(r.p);
        const along = Math.atan2(r.tan.dot(east), r.tan.dot(north));
        // The more level way along the road, and a pitch that follows its grade.
        const rise = (hd: number) => groundAt(offsetPoint(r.p, hd, 150, 0, R)) - g;
        const head =
          Math.abs(rise(along)) <= Math.abs(rise(along + Math.PI)) ? along : along + Math.PI;
        const grade = Math.atan2(rise(head), 150);
        // The layer plants no rows in arid land (moisture under 0.12): the deserts keep their roads.
        if (!ARID_BIOMES.has(e.code ?? -1) && rowsAhead(r.p, head)) continue;
        return {
          eye: r.p,
          ground: g,
          head,
          pitch: Math.max(-10 * DEG, Math.min(6 * DEG, 0.6 * grade - 3 * DEG)),
          why: `on a ${r.cls === 0 ? 'main road (gravel)' : 'local road (dirt)'} through ground ${(
            100 * purity(e, r.p, [800, 1600, 2500], 12).share
          ).toFixed(0)}% the biome within 2.5 km, facing along it on its more level side`,
        };
      }
      return null;
    };
    const openWalk = async (anchor: Vec3d): Promise<Walk | null> => {
      {
        const pts = [anchor, ...ringOf(anchor, [400, 900, 1500, 2200, 3000, 4000], 12)];
        // Every tile the walk's checks read round each point: the skyline to 4 km.
        await load(pts.flatMap((q) => [q, ...ringOf(q, [90, 1000, 2500, 4000], 8)]));
        let found: { eye: Vec3d; ground: number; head: number; pitch: number; why: string } | null =
          null;
        for (const p0 of pts) {
          // Under the trees, the eye stands on a corner of the crown lattice (forestLayer.ts:
          // trunks keep to the middle half of each 11 m cell of the face's coordinates), at
          // least about 3.9 m from any trunk, facing along a lane between the rows.
          const p = forestBiome ? latticeCorner(p0) : p0;
          if (!okSite(p) || !outsideCores(p)) continue;
          if (e.kind === 'sea' ? false : !matches(e, cellOf(p))) {
            if (e.kind !== 'sea' && e.kind !== 'cover') continue;
          }
          const g = groundAt(p);
          if (!Number.isFinite(g) || g <= 0 || wetAt(p)) continue;
          if (e.kind === 'cover' && coverAt(p) !== TileCover.Beach) continue;
          if (wantCover && ![p, ...ringOf(p, [40, 80, 150, 300], 8)].some(covered)) continue;
          if (e.kind === 'sea') {
            // A shore of sea ice: land within 150 m of the sea, looking out over it.
            const seaward = [...Array(16).keys()]
              .map((k) => (k / 16) * 2 * Math.PI)
              .filter(
                (a) =>
                  groundAt(offsetPoint(p, a, 300, 0, R)) <= 0 &&
                  matches(e, cellOf(offsetPoint(p, a, 3000, 0, R))),
              );
            if (seaward.length === 0) continue;
            found = {
              eye: p,
              ground: g,
              head: seaward[Math.floor(seaward.length / 2)]!,
              pitch: -2 * DEG,
              why: 'on the shore, facing out over the sea-ice cells',
            };
            break;
          }
          const dens = densityAt(p);
          // In the forest biomes the walk goes under the trees; elsewhere it keeps to the open.
          if (forestBiome ? closed(p, [25, 50, 90]) < 0.6 : dens > 0.25) continue;
          if (
            !forestBiome &&
            e.kind === 'biome' &&
            ![p, ...ringOf(p, [300, 700], 8)].every(unfarmed)
          )
            continue;
          // The most open heading: the lowest skyline of the bake's ground within 4 km (the
          // curvature's drop counted), among headings level enough to walk (90 m in 300 m),
          // the biome ahead preferred. The pitch puts that skyline a third down the frame.
          let best: { head: number; sky: number; score: number } | null = null;
          const headings = forestBiome
            ? latticeHeadings(p)
            : Array.from({ length: 24 }, (_, a) => (a / 24) * 2 * Math.PI);
          for (const hd of headings) {
            // Level enough to walk; under the trees, level enough to see down the lane.
            if (Math.abs(groundAt(offsetPoint(p, hd, 300, 0, R)) - g) > (forestBiome ? 30 : 90))
              continue;
            let sky = -Infinity;
            for (const s of [40, 80, 150, 300, 600, 1000, 1600, 2500, 4000]) {
              const q = groundAt(offsetPoint(p, hd, s, 0, R));
              if (Number.isFinite(q))
                sky = Math.max(sky, Math.atan2(q - g - WALK_HEIGHT - (s * s) / (2 * R), s));
            }
            let same = 0;
            for (const s of [500, 1500, 3000])
              if (e.kind !== 'biome' || matches(e, cellOf(offsetPoint(p, hd, s, 0, R)))) same++;
            let cov = 0;
            if (wantCover)
              for (const s of [30, 60, 100, 150, 250, 400])
                for (const side of [-0.3, 0, 0.3])
                  if (covered(offsetPoint(p, hd + side, s, 0, R))) cov++;
            // Under the trees a skyline over the horizon is a bank in the face.
            if (forestBiome && sky > 2 * DEG) continue;
            const score = -sky / DEG + 2 * same + cov;
            if (!best || score > best.score) best = { head: hd, sky, score };
          }
          if (!best) continue;
          found = {
            eye: p,
            ground: g,
            head: best.head,
            pitch: Math.max(-10 * DEG, Math.min(6 * DEG, best.sky - (WALK_FOV / 6) * DEG)),
            why: `no road through pure ${e.name.toLowerCase()} suits the shot: ${forestBiome ? 'under the trees' : 'on open ground'} in the stand, facing ${forestBiome ? 'down a lane between the trunks, the most open level one' : 'its most open level heading'} (skyline ${(best.sky / DEG).toFixed(1)}°)`,
          };
          break;
        }
        return found;
      }
    };
    // A road within 12 km of the vista or a stand near it; else open ground there; only then
    // the other stands. In the forest biomes the walk goes under the trees first: a road's
    // clearing (and the fields and glades the bake does not carry) reads as meadow.
    const tries: [Vec3d[], (a: Vec3d) => Promise<Walk | null>][] = [
      ...(forestBiome ? [[anchors.slice(0, 6), openWalk] as [Vec3d[], typeof openWalk]] : []),
      [anchors, roadWalk],
      [anchors.slice(0, 6), openWalk],
      [farAnchors, roadWalk],
      [farAnchors, openWalk],
    ];
    for (const pass of e.cover !== undefined ? [true, false] : [false]) {
      wantCover = pass;
      for (const [list, f] of tries)
        for (const a of list) if (!walk) walk = await settled(() => f(a));
      const w = walk as Walk | null;
      if (w && pass) {
        w.why += ', its marsh round the eye';
        break;
      }
    }
    if (!vista && !walk) {
      noLocation.set(
        e.slug,
        `No frame found in seed ${seedName}: the stands are too small or broken by water.`,
      );
      continue;
    }
    const push = (shot: 'vista' | 'walk', v: NonNullable<typeof vista>) => {
      const p = ll(v.eye);
      const day = summerDayFor(p.lat >= 0);
      const height =
        shot === 'vista' ? (forestBiome ? VISTA_HEIGHT_FOREST : VISTA_HEIGHT) : WALK_HEIGHT;
      const fov = shot === 'vista' ? VISTA_FOV : WALK_FOV;
      const hr =
        e.weather[shot] === 'overcast' || e.weather[shot] === 'fog'
          ? 11
          : shot === 'vista'
            ? pickTime(v.eye, day, v.head, [12, 30], 120)
            : forestBiome
              ? // Under a closed canopy a low sun leaves the floor black: a high one.
                pickTime(v.eye, day, v.head, [40, 60], 135)
              : pickTime(v.eye, day, v.head, [25, 50], 135);
      const sun = sunAt(v.eye, day, hr);
      const heading = (((v.head / DEG) % 360) + 360) % 360;
      const fovH = (2 * Math.atan(Math.tan((fov * DEG) / 2) * (SHOT_WIDTH / SHOT_HEIGHT))) / DEG;
      const id = `${e.slug}-${shot}`;
      shots.push({
        id,
        biome: e.name,
        slug: e.slug,
        status: e.status,
        shot,
        zone: zoneName(v.eye),
        lat: round(p.lat / DEG, 5),
        lon: round(p.lon / DEG, 5),
        groundElevation: Math.round(v.ground),
        cameraHeight: height,
        heading: round(heading, 1),
        pitch: round(v.pitch / DEG, 1),
        fov,
        fovHorizontal: round(fovH, 1),
        day,
        date: dateOf(day),
        localTime: `${String(Math.floor(hr)).padStart(2, '0')}:${String(Math.round((hr % 1) * 60)).padStart(2, '0')}`,
        localHours: hr,
        sun: {
          azimuth: round(sun.azimuth, 1),
          elevation: round(sun.elevation, 1),
          relative: round(Math.abs(((sun.azimuth - heading + 540) % 360) - 180), 1),
        },
        weather: e.weather[shot],
        clouds: CLOUDS[e.weather[shot]] ?? e.weather[shot],
        reason: v.why,
        look: e.look,
        missing: e.missing,
        render: `renders/${id}.png`,
        pose: {
          lat: p.lat,
          lon: p.lon,
          heading: v.head,
          pitch: v.pitch,
          height,
          fov: fov * DEG,
        },
      });
      console.log(
        `${id}: ${(p.lat / DEG).toFixed(4)}, ${(p.lon / DEG).toFixed(4)}, ground ${v.ground.toFixed(0)} m, ` +
          `heading ${heading.toFixed(0)}°, ${hr} h, sun ${sun.elevation.toFixed(0)}° up; ${v.why}`,
      );
    };
    if (vista) push('vista', vista);
    if (walk) push('walk', walk);
    if (!vista) noLocation.set(e.slug, 'No elevated vista found: the walk alone.');
    if (!walk) noLocation.set(e.slug, 'No walking spot found: the vista alone.');
  }

  const file: ShotFile = {
    seed: seedName,
    generated: new Date().toISOString().slice(0, 10),
    width: SHOT_WIDTH,
    height: SHOT_HEIGHT,
    notes: [
      'Angles in degrees; heading clockwise from north; pitch positive up; fov vertical (fovHorizontal at 2560 × 1080).',
      'groundElevation: the level-6 bake (about 48 m samples) under the eye, meters above sea level; cameraHeight: meters over the drawn ground.',
      "day: days after the world start (the renders' clock); the hemisphere's summer. localTime: local solar time at the shot.",
      "sun.relative: the angle between the sun's azimuth and the heading (180 = sun straight behind).",
      'pose: the same eye in radians, read by VIEWS=biomeshots in tools/render.preview.ts.',
    ],
    biomes: BIOME_CATALOG.map(({ weather: _w, ...e }) => ({
      ...e,
      shots: shots.filter((s) => s.slug === e.slug).map((s) => s.id),
      ...(noLocation.has(e.slug) ? { noLocation: noLocation.get(e.slug) } : {}),
    })),
    notShot: NOT_SHOT,
    shots,
  };
  writeFileSync(jsonFile, `${JSON.stringify(file, null, 2)}\n`);
  writeTable(file, join(out, 'biome-shots.md'));
  console.log(`${shots.length} shots written to ${jsonFile}`);

  /** The crown lattice's coordinate per face unit: cells of CROWN_SPACING m. */
  function latticeScale() {
    return ((Math.PI / 2) * R) / CROWN_SPACING;
  }
  /** The nearest corner of the crown lattice's cells to d. */
  function latticeCorner(d: Readonly<Vec3d>): Vec3d {
    const uv = directionToCubeFace(d);
    const k = latticeScale();
    const out = new Vec3d();
    cubeFaceUvToDirection(
      uv.face as CubeFace,
      Math.round(uv.u * k) / k,
      Math.round(uv.v * k) / k,
      out,
    );
    return out.normalize();
  }
  /** The headings (rad) of the lattice's four lanes through d: ±u and ±v of its face. */
  function latticeHeadings(d: Readonly<Vec3d>): number[] {
    const uv = directionToCubeFace(d);
    const { east, north } = localFrame(d);
    const at = (du: number, dv: number) => {
      const q = new Vec3d();
      cubeFaceUvToDirection(uv.face as CubeFace, uv.u + du, uv.v + dv, q);
      const to = q.normalize().sub(d);
      return Math.atan2(to.dot(east), to.dot(north));
    };
    const e = 1e-5;
    return [at(e, 0), at(-e, 0), at(0, e), at(0, -e)];
  }
  function ringOf(c: Readonly<Vec3d>, rs: number[], k = 16) {
    return rs.flatMap((r) =>
      Array.from({ length: k }, (_, i) => offsetPoint(c, (i / k) * 2 * Math.PI, r, 0, R)),
    );
  }
});

function latLonDir(lat: number, lon: number): Vec3d {
  return new Vec3d(Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon));
}

function round(x: number, k: number): number {
  const f = 10 ** k;
  return Math.round(x * f) / f;
}

/** The readable table, from the JSON alone. */
function writeTable(f: ShotFile, file: string): void {
  const md: string[] = [];
  md.push('# Biome reference shots');
  md.push('');
  md.push(
    `Reference shots for biome and style paint-overs, one place per biome in the world of seed ${f.seed}, generated ${f.generated} by \`tools/biomeShots.preview.ts\` from the catalog in \`tools/biomeShots.catalog.ts\`. The poses live in \`biome-shots.json\`; \`node tools/biomeShots.capture.mjs\` renders them at ${f.width} × ${f.height} into \`renders/<biome>-<shot>.png\`. The renders are not committed (\`.gitignore\`): they are reproducible from this JSON and the capture script, so run it after a fresh clone. \`gemini-prompts.md\` holds the paint-over prompts per shot, and \`concept/\` the paint-overs (\`concept/index.json\`, filed by \`node tools/concept.import.mjs\`).`,
  );
  md.push('');
  md.push('## Biomes');
  md.push('');
  md.push('| Biome | Status | What the renderer draws today | Shots |');
  md.push('| --- | --- | --- | --- |');
  for (const b of f.biomes)
    md.push(
      `| ${b.name} | ${b.status} | ${b.renderer.replace(/\|/g, '/')} | ${b.shots.length ? b.shots.map((s) => `\`${s}\``).join(', ') : (b.noLocation ?? '—')} |`,
    );
  md.push('');
  md.push('Not given shots:');
  md.push('');
  for (const x of f.notShot) md.push(`- **${x.name}.** ${x.why}`);
  md.push('');
  md.push('## Shots');
  md.push('');
  md.push(
    'Angles in degrees, heading clockwise from north, pitch positive up, field of view vertical (horizontal in parentheses). Ground elevation from the level-6 bake; camera height over the drawn ground. Sun: azimuth / elevation, and its angle off the heading (180° = behind the camera).',
  );
  md.push('');
  md.push(
    '| Shot | Biome | Type | Zone | Lat | Lon | Ground (m) | Cam (m) | Heading | Pitch | FOV | Date, time | Sun az / el (off) | Weather and clouds |',
  );
  md.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const s of f.shots)
    md.push(
      `| \`${s.id}\` | ${s.biome} | ${s.shot} | ${s.zone ?? '—'} | ${s.lat.toFixed(4)} | ${s.lon.toFixed(4)} | ${s.groundElevation} | ${s.cameraHeight} | ${s.heading.toFixed(0)}° | ${s.pitch.toFixed(1)}° | ${s.fov}° (${s.fovHorizontal.toFixed(0)}°) | day ${s.day} (${s.date}), ${s.localTime} | ${s.sun.azimuth.toFixed(0)}° / ${s.sun.elevation.toFixed(0)}° (${s.sun.relative.toFixed(0)}°) | ${s.weather}: ${s.clouds} |`,
    );
  md.push('');
  md.push('## Notes per biome');
  md.push('');
  for (const b of f.biomes) {
    md.push(`### ${b.name}`);
    md.push('');
    md.push(`*Status:* ${b.status}. *Source:* ${b.source}.`);
    md.push('');
    md.push(`*Intended look and mood:* ${b.look}`);
    md.push('');
    for (const id of b.shots) {
      const s = f.shots.find((x) => x.id === id)!;
      md.push(`- \`${id}\` (${s.shot}): ${s.reason}.`);
    }
    if (b.noLocation) md.push(`- ${b.noLocation}`);
    md.push(
      b.missing.length
        ? `- *Needs content that does not exist yet* (biome paint-over): ${b.missing.join('; ')}.`
        : "- *Style paint-over:* the renderer has the biome's content.",
    );
    md.push('');
  }
  writeFileSync(file, `${md.join('\n')}\n`);
}
