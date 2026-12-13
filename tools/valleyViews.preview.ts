/**
 * The mountain-forest valley's benchmark scenes for WP-2.108 (D-559): a valley floor the
 * rule woods where the representative ground stands above the tree line (the straddling
 * cell of the study tool, tools/mountainForest.preview.ts), the wall above it, and the
 * range from on high. The poses are chosen by geometry alone — the floor's depth under
 * the line, the wall's rise above it, never the trees — so the same poses frame the world
 * before and after the valley rule and the lee shelter, and the frames differ only in the
 * forest. The file is written only when it does not exist yet, so before and after frames
 * keep their poses (as tools/forestViews.preview.ts's do).
 *
 * Each entry carries a `pose` for VIEWS=valley (tools/render.preview.ts) and a `cam` with
 * an absolute altitude and degrees for VIEWS=cam, which any checkout can draw — the
 * before frames come from `main` that way.
 *
 * Env: SEED (1983), GRES (the app's default), OUT (tools/out/wp2108; the file is
 * OUT/valley-views.json).
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { daysPerYear, VERNAL_EQUINOX_DAY } from '../src/core/calendar';
import { directionToCubeFace } from '../src/core/coords';
import type { CubeFace } from '../src/core/coords';
import { tileKey, tileKeyString, TILE_BORDER, TILE_STRIDE, TILE_TEXELS } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { hamletStart } from '../src/world/graph/graph';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { earthElevation, LAPSE_RATE } from '../src/world/climate';
import { CubeGrid } from '../src/core/cubeGrid';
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
/** The valley rule's fired base (of 255): a straddling cell's floor carries woods. */
const FIRED = 150;
/** The poses' field of view (deg): wide enough for a wall from its floor. */
const FOV = 60;

it('finds the mountain-forest valley scenes and lays out their poses', async () => {
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  const out = env.OUT ?? join(import.meta.dirname, 'out', 'wp2108');
  mkdirSync(out, { recursive: true });
  const file = join(out, 'valley-views.json');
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
  );
  const n = global.n;
  const gGrid = new CubeGrid(n);
  const h = global.height;
  const lake = global.finish.drainage.lakeDepth;
  const forest = global.finish.forest;
  const treeline = global.finish.treeline;
  // The display maps' mean valley floor (physical m), on its own grid.
  const vf = global.finish.display?.valleyFloor;
  if (!vf) throw new Error('no valley floor map in the stored world');
  const dn = Math.round(Math.sqrt(vf.length / 6));
  if (dn < 2 || dn * dn * 6 !== vf.length)
    throw new Error('the valley floor map is not a cube grid');
  const floorGrid = new CubeGrid(dn);
  const floorAt = (d: Readonly<Vec3d>) => vf[floorGrid.cellOfDirection(d as Vec3d)]!;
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
    treeline,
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

  // The level-6 bake, tile by tile as asked.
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
  /** The nearest bake sample's height, or NaN off the loaded bake. */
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
  const ll = (d: Readonly<Vec3d>) => ({ lat: Math.asin(d.y), lon: Math.atan2(d.x, d.z) });
  /** Points round `c` at radii `rs` (m) on `k` headings. */
  const ring = (c: Readonly<Vec3d>, rs: number[], k = 16) =>
    rs.flatMap((r) =>
      Array.from({ length: k }, (_, i) => offsetPoint(c, (i / k) * 2 * Math.PI, r, 0, R)),
    );
  const heading = (d: Readonly<Vec3d>, a: number, s: number) => offsetPoint(d, a, s, 0, R);

  // Straddling cells: the representative ground above the line, the mean floor deep under
  // it, the rule fired — a valley the fix woods below a wall that stays bare. The score
  // prefers a representative about 600 m over the line: enough wall to see, close enough
  // that the kernel's synthesis dips under the line within the cell (the monsters a
  // kilometer over the line bottom far above it); the floor keeps its depth.
  const scratch = new Vec3d();
  const straddlers: { c: number; s: number }[] = [];
  for (let c = 0; c < h.length; c++) {
    if (lake[c]! > 0 || h[c]! < 20) continue;
    const t = treeline[c]!;
    if (t < 100) continue;
    scratch.copy(cellCenterDirection(n, c));
    const fl = floorAt(scratch);
    if (!(h[c]! >= t + 200) || !(fl <= t - 400)) continue;
    if (forest[c]! < FIRED) continue;
    straddlers.push({ c, s: -Math.abs(Math.min(h[c]! - t, 1200) - 600) });
  }
  straddlers.sort((a, b) => b.s - a.s);
  console.log(`${straddlers.length} straddling cells with fired floors; laying out the poses`);

  const views: unknown[] = [];
  // The renders keep the epoch's day (mid-August for a northern main continent): the
  // snow's noise can hold a winter pocket on a high valley floor. Each scene carries
  // the day of its own hemisphere's snow-free season instead — about a month past the
  // summer solstice, when the melt is deepest.
  const yearDays = daysPerYear(params);
  const mainNorth = world.info.mainContinent[1] >= 0;
  const epochDay = (226 / 365) * yearDays + (mainNorth ? 0 : yearDays / 2);
  const modY = (a: number) => ((a % yearDays) + yearDays) % yearDays;
  const summerDayFor = (north: boolean) =>
    Math.floor(modY(VERNAL_EQUINOX_DAY + (north ? 0.35 : 0.85) * yearDays - epochDay));
  /** One scene: the pose (for VIEWS=valley) and the cam numbers (for VIEWS=cam); the
   * far view rides its absolute altitude, the standing ones the ground. */
  const shot = (
    kind: string,
    eye: Readonly<Vec3d>,
    head: number,
    pitch: number,
    alt: number,
  ) => {
    const p = ll(eye);
    const pose =
      kind === 'far'
        ? { ...p, heading: head, pitch, altitude: alt, fov: FOV * DEG }
        : { ...p, heading: head, pitch, height: 1.7, fov: FOV * DEG };
    views.push({
      seed: seedName,
      kind,
      day: summerDayFor(p.lat >= 0),
      pose,
      cam: {
        lat: p.lat / DEG,
        lon: p.lon / DEG,
        altitude: alt,
        heading: head / DEG,
        pitch: pitch / DEG,
        fov: FOV,
      },
    });
  };

  // The floor's fine valleys are the erosion's channel network, below the rivers'
  // planform (which rides the representative heights): the eye is found by probing
  // the bake for ground at the display floor's depth, not beside a river.
  let done = false;
  let tried = 0;
  for (const { c } of straddlers.slice(0, 30)) {
    if (done) break;
    const center = cellCenterDirection(n, c);
    if (!farFromTowns(center)) continue;
    tried++;
    await load([center, ...ring(center, [300, 800, 1500, 2300, 2800, 3200], 24)]);
    // An eye on the floor: on the bank beside a river point (out of its channel),
    // near the mean floor, and level round it — and on ground the rule woods: the
    // eye's own global cell fired.
    // An eye on the fired floor (D-302's own glade test): the fine ground under the
    // eye's cell tree line, on a cell the rule fired, level round it. The display
    // floor's depth is the climate's fiction; the render's glades are the kernel's
    // fine ground under the line.
    const eyes: { eye: Vec3d; head: number; level: number; ground: number }[] = [];
    const why = { finite: 0, unfired: 0, under: 0, cold: 0, closed: 0, alone: 0, level: 0 };
    let underMiss = Infinity;
    // The climate stage's temperatures on the tectonic grid, each point reading the
    // tectonic cell its direction falls in (the box mapping).
    const wn = world.info.resolution;
    const tectCell = (d: Readonly<Vec3d>) => {
      const uv = directionToCubeFace(d);
      const face = uv.face as number;
      return (
        face * wn * wn +
        Math.min(wn - 1, Math.max(0, Math.floor(uv.v * wn))) * wn +
        Math.min(wn - 1, Math.max(0, Math.floor(uv.u * wn)))
      );
    };
    const seaLevelT = world.maps.temperature;
    const worldHeight = world.maps.height;
    const tempRange = world.maps.temperatureRange;
    const consider = (p: Readonly<Vec3d>) => {
      const g = groundAt(p);
      if (!Number.isFinite(g)) {
        why.finite++;
        return;
      }
      const cell = gGrid.cellOfDirection(p as Vec3d);
      if (forest[cell]! < FIRED) {
        why.unfired++;
        return;
      }
      const t = treeline[cell]!;
      underMiss = Math.min(underMiss, t - g);
      if (g > t - 300) {
        why.under++;
        return;
      }
      // A floor the snow leaves in summer: the warmest month at the eye's fine ground,
      // as the valley rule reads a floor's (the snow's own noise can hold a patch of
      // winter on any spot, but a warm floor keeps the frame green). The climate
      // stage's temperature sits at its cell's own ground; the sea level takes the
      // lapse back, as the global pipeline does.
      const tc = tectCell(p);
      const floor = floorAt(p);
      const seaLevel =
        seaLevelT[tc]! + (LAPSE_RATE * Math.max(0, worldHeight[tc]!)) / params.reliefScale;
      const summer =
        seaLevel + tempRange[tc]! - LAPSE_RATE * earthElevation(g, floor, params.reliefScale);
      if (summer < 8) {
        why.cold++;
        return;
      }
      // The eye stands in the open (the after state): well under the canopy threshold
      // (0.42), so no shell closes over the camera and no trunk crowds the lens — a
      // playa, a meadow bench — with the rule's woods close by, so the frame's
      // foreground carries them.
      const dens = densityAt(p);
      if (!Number.isFinite(dens) || dens > 0.15) {
        why.closed++;
        return;
      }
      let near = 0;
      for (const q of ring(p, [60, 150, 300], 8)) {
        const d = densityAt(q);
        if (Number.isFinite(d)) near = Math.max(near, d);
      }
      if (near < 0.6) {
        why.alone++;
        return;
      }
      // The flattest heading: the least rise over 300 m, up the valley's floor.
      let head = 0;
      let least = Infinity;
      for (let a = 0; a < 16; a++) {
        const rise = Math.abs(groundAt(heading(p, (a / 16) * 2 * Math.PI, 300)) - g);
        if (rise < least) [least, head] = [rise, (a / 16) * 2 * Math.PI];
      }
      if (least > 100) {
        why.level++;
        return;
      }
      eyes.push({ eye: p.clone(), head, level: least, ground: g });
    };
    for (const p of [center, ...ring(center, [200, 500, 900, 1300, 1800, 2400, 2800], 24)])
      consider(p);
    console.log(
      `candidate ${c}: ${eyes.length} floor eyes` +
        (eyes.length ? `, flattest ${Math.min(...eyes.map((e) => e.level)).toFixed(0)} m` : '') +
        (eyes.length === 0
          ? ` (off bake ${why.finite}, unfired ${why.unfired}, over the line ${why.under}` +
              `, cold floor ${why.cold}, closed ${why.closed}, alone ${why.alone}` +
              `, rough ${why.level}, deepest ground ` +
              (Number.isFinite(underMiss) ? `${underMiss.toFixed(0)} m under` : 'none') +
              ` the line)`
          : ''),
    );
    if (eyes.length === 0) continue;
    // The wall for each eye: the heading whose ground rises most within 2.5 km, and
    // how far it rises; its top must cross the line, so the frame holds the bare band
    // too. The shot also wants the near ground toward the wall open, so no crown
    // hangs in the frame; eyes with a clear shot rank first, then the flattest.
    const framed: {
      eye: Vec3d;
      head: number;
      level: number;
      ground: number;
      wallHead: number;
      rise: number;
      wallDist: number;
      clear: boolean;
    }[] = [];
    for (const e of eyes) {
      let wallHead = 0;
      let rise = 0;
      let wallDist = 1200;
      for (let a = 0; a < 48; a++) {
        const ang = (a / 48) * 2 * Math.PI;
        for (const s of [400, 800, 1200, 1800, 2500]) {
          const up = groundAt(heading(e.eye, ang, s)) - e.ground;
          if (up > rise) [rise, wallHead, wallDist] = [up, ang, s];
        }
      }
      const tEye = treeline[gGrid.cellOfDirection(e.eye)]!;
      if (rise < 200 || e.ground + rise < tEye + 50) continue;
      let approach = 0;
      for (const s of [40, 80, 150]) {
        const d = densityAt(heading(e.eye, wallHead, s));
        if (Number.isFinite(d)) approach = Math.max(approach, d);
      }
      framed.push({ ...e, wallHead, rise, wallDist, clear: approach <= 0.2 });
    }
    if (framed.length === 0) {
      console.log(`candidate ${c}: no eye's wall crosses the line; skipped`);
      continue;
    }
    framed.sort((a, b) => (b.clear ? 1 : 0) - (a.clear ? 1 : 0) || a.level - b.level);
    const best = framed[0]!;
    // The floor and the wall from the same eye; the wall's pitch centers its rise.
    shot('floor', best.eye, best.head, 2 * DEG, best.ground + 1.7);
    shot(
      'wall',
      best.eye,
      best.wallHead,
      Math.atan2(best.rise, best.wallDist) * 0.55,
      best.ground + 1.7,
    );
    // The range from on high: over the wall tops, looking down the valley's axis.
    let top = best.ground;
    for (const p of ring(best.eye, [1500, 2500, 3500], 16)) {
      const g = groundAt(p);
      if (Number.isFinite(g)) top = Math.max(top, g);
    }
    shot('far', best.eye, best.wallHead + Math.PI / 2, -68 * DEG, top + 2500);
    done = true;
    const p = ll(best.eye);
    console.log(
      `valley at ${(p.lat / DEG).toFixed(3)}, ${(p.lon / DEG).toFixed(3)}: wall ${best.rise.toFixed(0)} m ` +
        `over ${(best.wallDist / 1000).toFixed(1)} km, floor ` +
        `${(treeline[c]! - floorAt(best.eye)).toFixed(0)} m under the line`,
    );
  }
  if (!done) throw new Error(`no straddling valley framed of ${tried} candidates; widen the criteria`);
  writeFileSync(file, `${JSON.stringify(views, null, 2)}\n`);
  console.log(`${views.length} poses written to ${file}`);
});
