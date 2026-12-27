/**
 * The painted saga's benchmark scene (WP-2.49, P-037): finds its places on a seed and lays out
 * the stills' poses and the `saga` camera path, so every later package of the saga is judged
 * on the same views and flown along the same way.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/saga.preview.ts
 *
 * Env: SEED (1983; a list, e.g. 1983,7, lays out each), GRES (the app's default), OUT
 * (tools/bench). Writes `tools/bench/saga.json` (the stills of every seed laid out, merged with
 * what the file already holds for other seeds) and, for seed 1983, `tools/bench/paths/saga.json`.
 * `VIEWS=saga` in tools/render.preview.ts renders the stills; `PATHS=saga` flies the path in
 * both benchmarks (tools/terrainBench.preview.ts, `npm run bench`).
 *
 * The places, each found by a rule rather than chosen by hand:
 *
 * - **The saga's village** (stills 1, 2 and 4, and the path): of the villages (100 to 999
 *   people) nearest the main continent, the one whose ground, on the level-6 tiles, gives way to
 *   closed forest 150 to 450 m from its center on some heading, with a rise (the highest point
 *   within 400 m of the meadow before the edge, at least 5 m above it) and the most relief
 *   within 4 km short of mountains (rolling country). The green (still 1) is the village's
 *   own, framed by the render preview as `pw-green` is.
 * - **The meadow at the forest's edge** (still 2): 45 m short of the edge, facing it, the
 *   walker in the chase view.
 * - **The rise** (still 4): facing the range, the highest ground 12 to 40 km away.
 * - **A gorge from its floor** (still 3): in the country of the canyon spot
 *   (tools/landscapeSpots.ts) or, if the world has none, of the world's greatest relief within
 *   1.2 km, the point on the level-6 tiles whose walls rise highest on both sides within
 *   300 to 1,200 m while the ground along the valley stays low; facing along it.
 * - **A range from 30 km over a lake** (still 5): of the lakes' cells, the one with the highest
 *   ground 25 to 40 km off along a heading on which the first 2 km are lake; the eye on the
 *   lake's near shore, 25 m up, facing that ground.
 * - **Moorland** (still 7): the moorland cell with the most relief 3 to 10 km round it on
 *   gentle ground, facing the highest of it; rendered in rain.
 * - **A shard's field** (still 9): nothing in the world places shards before phase 3, and
 *   nothing draws a shard's field before WP-2.57. Its stand-in is the place where a shard
 *   would land (`docs/design.md`, Section 6: extreme places), framed from the wonder's own
 *   observer station: the world's first chosen wonder of a calving glacier, a crater lake, a
 *   blue hole or a monolith, in that order.
 * - **The walled town** (still 6) and **the readability views** (still 8) need no layout: the
 *   render preview frames the walled town from its road (`walltown`, as `pw-walltown`) and
 *   places the readability figures on the meadow, on the meadow under snow and on the green
 *   against the setting sun.
 *
 * The path (seed 1983, about 110 s): across the green on foot (5.5 m/s) to the meadow at the
 * edge, a turn to the rise and a ride up it (at most 15 m/s), a turn there to face the sun,
 * low in the evening (the path's `hour`: the sun 10° up at the rise on the benchmark's day),
 * then a glide toward the range: up to 300 m over the ground in 10 s and on at 30 m/s for 20 s.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { defaultEpoch, sunDirection, withLocalTime } from '../src/core/calendar';
import { DAY, DEG, HOUR } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { Biome } from '../src/world/biomes';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { TileSynthesizer, tileSettlements } from '../src/world/gpu/tileSynth';
import { settlementPoint, WonderKind } from '../src/world/graph/graph';
import { coverForest, groundCover, tileHeightSampler } from '../src/world/networks/tileHeights';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { RiverIndex } from '../src/world/riverIndex';
import { cellCenterDirection } from '../src/world/rivers';
import { TOWN_POPULATION } from '../src/world/settlements/tiers';
import { GENERATOR_VERSION } from '../src/world/worldStore';
import { buildWorld } from '../src/world/worldBuild';
import { tileForDirection, tileKeyString } from '../src/core/tiles';
import { wonderStations } from '../src/render/world/camera/observerStations';
import { testGpu } from '../tests/gpu/device';
import type { BenchKey, BenchPath } from '../src/dev/bench/path';
import { bearing, pathDuration } from '../src/dev/bench/path';
import { findSpots, WorldSampler } from './landscapeSpots';
import { previewWorld } from './previewWorld';

/** A still's pose: radians, the eye's height over the ground (m). */
export interface SagaPose {
  lat: number;
  lon: number;
  heading: number;
  pitch: number;
  height: number;
}

/** The stills of one seed (tools/bench/saga.json). */
export interface SagaStills {
  seed: string;
  generatorVersion: number;
  /** The saga's village: its settlement index and center (rad); the green is framed from it. */
  village: { index: number; people: number; lat: number; lon: number };
  /** The meadow 45 m short of the forest's edge, facing the forest (the walker stands here). */
  meadow: SagaPose;
  /** The rise near the village, facing the range. */
  rise: SagaPose;
  gorge: SagaPose | null;
  lake: SagaPose | null;
  moor: SagaPose | null;
  /** The shard's stand-in: what it is and the pose. */
  shard: { what: string; pose: SagaPose } | null;
  /** Why each place was chosen, for the log and the index. */
  notes: Record<string, string>;
}

const env = process.env;
const latOf = (d: Readonly<Vec3d>) => Math.asin(Math.max(-1, Math.min(1, d.y)));
const lonOf = (d: Readonly<Vec3d>) => Math.atan2(d.x, d.z);
const pose = (d: Readonly<Vec3d>, heading: number, pitch: number, height: number): SagaPose => ({
  lat: latOf(d),
  lon: lonOf(d),
  heading,
  pitch,
  height,
});
const key = (
  t: number,
  d: Readonly<Vec3d>,
  height: number,
  pitch: number,
  extra: Partial<BenchKey> = {},
): BenchKey => ({
  t: Math.round(t * 100) / 100,
  lat: latOf(d),
  lon: lonOf(d),
  height,
  pitch,
  ...extra,
});

it('lays out the painted saga benchmark scene', async () => {
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  const gres = Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION);
  const outDir = env.OUT ?? join(import.meta.dirname, 'bench');
  mkdirSync(join(outDir, 'paths'), { recursive: true });
  const stillsFile = join(outDir, 'saga.json');
  const all: SagaStills[] = existsSync(stillsFile)
    ? (JSON.parse(readFileSync(stillsFile, 'utf8')) as SagaStills[])
    : [];
  for (const seed of (env.SEED ?? '1983').split(',')) {
    const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed });
    const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
    const R = params.radius;
    const { world, global } = await previewWorld(gpu, params, COARSE_RESOLUTION, gres, built.graph);
    const s = new WorldSampler(global, R);
    const notes: Record<string, string> = {};
    const synth = new TileSynthesizer(global.grid, {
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
      geology: global.geology,
      province: global.finish.province,
      basinCell: global.finish.drainage.basinCell,
      basinLevel: global.finish.drainage.basinLevel,
      index: new RiverIndex(global.finish.rivers, {
        height: global.height,
        radius: R,
        lakeDepth: global.finish.drainage.lakeDepth,
        channels: global.finish.channels,
      }),
      settlements: tileSettlements(built.graph.settlements),
    });
    const LEVEL = 6;
    /** Height and cover of the level-6 tiles within `radius` m of `center`. */
    const groundNear = async (center: Readonly<Vec3d>, radius: number) => {
      const keys = new Map<string, ReturnType<typeof tileForDirection>>();
      for (let h = 0; h < 16; h++)
        for (let dist = 0; dist <= radius; dist += 400) {
          const k = tileForDirection(s.offset(center, (h * Math.PI) / 8, dist), LEVEL);
          keys.set(tileKeyString(k), k);
        }
      const tiles = await synth.generate([...keys.values()]);
      return tileHeightSampler(
        new Map(
          tiles.map((t) => [
            tileKeyString(t.key),
            { height: t.height, cover: groundCover(t.material) },
          ]),
        ),
        LEVEL,
      );
    };
    /** Points on a square grid of `step` m within `radius` m of `center`. */
    const around = (center: Readonly<Vec3d>, radius: number, step: number) => {
      const out: Vec3d[] = [];
      for (let y = -radius; y <= radius; y += step)
        for (let x = -radius; x <= radius; x += step) {
          const r = Math.hypot(x, y);
          if (r <= radius) out.push(r > 0 ? s.offset(center, Math.atan2(x, y), r) : center.clone());
        }
      return out;
    };
    /** The heading (of 72) toward the highest global ground `near` to `far` m from `p`. */
    const highest = (p: Readonly<Vec3d>, near: number, far: number) => {
      let top = -Infinity;
      let heading = 0;
      let at = near;
      for (let r = near; r <= far; r += 1000)
        for (let k = 0; k < 72; k++) {
          const a = (k / 72) * 2 * Math.PI;
          const h = s.height(s.offset(p, a, r));
          if (h > top) {
            top = h;
            heading = a;
            at = r;
          }
        }
      return { heading, top, at };
    };

    // ---- The saga's village: a forest edge, a rise and rolling country.
    const sp = built.graph.settlements;
    const main = new Vec3d(...world.info.mainContinent);
    const villages = [...sp.cells.keys()]
      .filter((i) => sp.population[i]! < TOWN_POPULATION && sp.population[i]! >= 100)
      .map((i) => ({ i, p: new Vec3d(...settlementPoint(sp, i)) }))
      .filter(({ p }) => {
        let best = 0;
        for (let h = 0; h < 8; h++)
          best = Math.max(
            best,
            global.finish.forest[s.cell(s.offset(p, (h * Math.PI) / 4, 1000))]!,
          );
        return best / 255 > 0.5;
      })
      .sort((a, b) => b.p.dot(main) - a.p.dot(main))
      .slice(0, 80);
    type Found = {
      i: number;
      p: Vec3d;
      heading: number;
      edge: number;
      meadow: Vec3d;
      rise: Vec3d;
      riseHeight: number;
      relief: number;
    };
    const found: Found[] = [];
    const why = { villages: villages.length, relief: 0, edge: 0, closed: 0, rise: 0 };
    for (const v of villages) {
      // Rolling country: relief within 4 km, short of mountains.
      const relief = s.relief(v.p, [1000, 2000, 4000]);
      if (relief > 600) {
        why.relief++;
        continue;
      }
      const ground = await groundNear(v.p, 1000);
      const forest = (d: Readonly<Vec3d>) => coverForest(ground.cover(d));
      let best: Found | null = null;
      for (let h = 0; h < 32; h++) {
        const heading = (h * 2 * Math.PI) / 32;
        let edge = -1;
        for (let d = 150; d <= 450; d += 10) {
          if (
            forest(s.offset(v.p, heading, d - 50)) < 0.25 &&
            forest(s.offset(v.p, heading, d + 20)) > 0.7
          ) {
            edge = d;
            break;
          }
        }
        if (edge < 0) continue;
        why.edge++;
        let closed = true;
        for (let d = edge + 20; d <= edge + 100; d += 20)
          if (forest(s.offset(v.p, heading, d)) < 0.6) closed = false;
        if (!closed) continue;
        why.closed++;
        const meadow = s.offset(v.p, heading, edge - 45);
        if (forest(meadow) > 0.2 || ground.height(meadow) <= 1) continue;
        let rise = meadow;
        for (const q of around(meadow, 400, 25))
          if (forest(q) < 0.3 && ground.height(q) > ground.height(rise)) rise = q;
        const riseHeight = ground.height(rise) - ground.height(meadow);
        if (riseHeight < 5) continue;
        why.rise++;
        if (!best || riseHeight > best.riseHeight)
          best = { i: v.i, p: v.p, heading, edge, meadow, rise, riseHeight, relief };
      }
      if (best) found.push(best);
      if (found.length >= 8) break;
    }
    if (found.length === 0)
      throw new Error(
        `seed ${seed}: no village with a forest edge and a rise (${JSON.stringify(why)})`,
      );
    // The most rolling of them: relief nearest 200 m.
    found.sort((a, b) => Math.abs(a.relief - 200) - Math.abs(b.relief - 200));
    const v = found[0]!;
    notes.village =
      `village ${v.i} (${sp.population[v.i]} people), relief ${v.relief.toFixed(0)} m within 4 km; ` +
      `forest edge ${v.edge} m out on ${(v.heading / DEG).toFixed(0)}°, a rise ${v.riseHeight.toFixed(0)} m ` +
      `over the meadow ${(Math.acos(Math.min(1, v.meadow.dot(v.rise))) * R).toFixed(0)} m from it`;
    const range = highest(v.rise, 12_000, 40_000);
    notes.rise = `the range ${range.top.toFixed(0)} m high ${(range.at / 1000).toFixed(0)} km off on ${(range.heading / DEG).toFixed(0)}°`;

    // ---- A gorge from its floor.
    let gorge: SagaPose | null = null;
    {
      const spots = await findSpots(global, R);
      let center = spots.get('canyon')?.point ?? null;
      if (!center) {
        let bestRelief = -1;
        for (let c = 0; c < global.height.length; c += 7) {
          if (global.height[c]! <= 0) continue;
          const d = cellCenterDirection(global.n, c);
          if (Math.abs(d.y) > 0.9) continue;
          const r = s.relief(d, [1200]);
          if (r > bestRelief) {
            bestRelief = r;
            center = d;
          }
        }
      }
      if (center) {
        const ground = await groundNear(center, 6500);
        let bestScore = -Infinity;
        for (const p of around(center, 5000, 100)) {
          const h0 = ground.height(p);
          if (h0 <= 2) continue;
          for (let k = 0; k < 8; k++) {
            const a = (k * Math.PI) / 8;
            const wall = (dir: number) => {
              let top = -Infinity;
              for (let r = 300; r <= 1200; r += 150)
                top = Math.max(top, ground.height(s.offset(p, dir, r)));
              return top - h0;
            };
            const depth = Math.min(wall(a), wall(a + Math.PI));
            const along = Math.max(
              ground.height(s.offset(p, a + Math.PI / 2, 600)),
              ground.height(s.offset(p, a - Math.PI / 2, 600)),
            );
            if (along - h0 > depth / 3) continue;
            if (depth > bestScore) {
              bestScore = depth;
              // Along the valley, toward its lower end so the floor opens ahead.
              const down =
                ground.height(s.offset(p, a + Math.PI / 2, 600)) <
                ground.height(s.offset(p, a - Math.PI / 2, 600))
                  ? a + Math.PI / 2
                  : a - Math.PI / 2;
              gorge = pose(p, down, 9 * DEG, 1.7);
            }
          }
        }
        notes.gorge = `walls ${bestScore.toFixed(0)} m on both sides within 1.2 km, near the ${spots.get('canyon') ? 'canyon spot' : "world's greatest relief"}`;
      }
    }

    // ---- A range from 30 km over a lake.
    let lake: SagaPose | null = null;
    {
      const depth = global.finish.drainage.lakeDepth;
      let bestScore = -Infinity;
      for (let c = 0; c < depth.length; c += 2) {
        if (depth[c]! < 2) continue;
        const d = cellCenterDirection(global.n, c);
        if (Math.abs(d.y) > 0.85) continue;
        const level = global.height[c]! + depth[c]!;
        for (let k = 0; k < 24; k++) {
          const a = (k / 24) * 2 * Math.PI;
          if (depth[s.cell(s.offset(d, a, 2000))]! <= 0) continue;
          let top = -Infinity;
          for (let r = 25_000; r <= 40_000; r += 1500)
            top = Math.max(top, s.height(s.offset(d, a, r)));
          const score = top - level;
          if (score > bestScore) {
            bestScore = score;
            // Back to the near shore: the first dry cell behind the lake cell.
            let shore = d;
            for (let r = 500; r <= 6000; r += 500) {
              const q = s.offset(d, a + Math.PI, r);
              if (depth[s.cell(q)]! <= 0) {
                shore = q;
                break;
              }
            }
            lake = pose(shore, a, 1 * DEG, 25);
          }
        }
      }
      notes.lake = `ground ${bestScore.toFixed(0)} m above the lake 25 to 40 km beyond it`;
    }

    // ---- Moorland.
    let moor: SagaPose | null = null;
    {
      const biome = global.finish.biome;
      let bestScore = -Infinity;
      for (let c = 0; c < biome.length; c += 3) {
        if (biome[c] !== Biome.Moorland) continue;
        const d = cellCenterDirection(global.n, c);
        if (s.relief(d, [1500]) > 120) continue;
        const r = s.relief(d, [3000, 6000, 10_000]);
        if (r > bestScore) {
          bestScore = r;
          const hi = highest(d, 3000, 10_000);
          moor = pose(d, hi.heading, 1 * DEG, 1.7);
        }
      }
      notes.moor = moor
        ? `moorland with ${bestScore.toFixed(0)} m of relief 3 to 10 km round it`
        : 'no moorland in this world';
    }

    // ---- A shard's field: its stand-in, an extreme place framed from its wonder station.
    let shard: SagaStills['shard'] = null;
    {
      const f = built.graph.features;
      const order: number[] = [
        WonderKind.CalvingGlacier,
        WonderKind.CraterLake,
        WonderKind.BlueHole,
        WonderKind.Monolith,
      ];
      const names = ['a calving glacier', 'a crater lake', 'a blue hole', 'a monolith'];
      for (let k = 0; k < order.length && !shard; k++) {
        const ids = built.graph.wonders.filter((i) => f.measure[i] === order[k]);
        const st = wonderStations(f, ids, R, (d) => s.height(d))[0];
        if (st)
          shard = {
            what: `${names[k]} (${f.names[ids[0]!] ?? 'unnamed'}), a place where a shard could land`,
            pose: pose(st.point, st.facing, st.pitch, st.height),
          };
      }
      notes.shard = shard ? shard.what : 'no extreme wonder in this world';
    }

    const stills: SagaStills = {
      seed,
      generatorVersion: GENERATOR_VERSION,
      village: { index: v.i, people: sp.population[v.i]!, lat: latOf(v.p), lon: lonOf(v.p) },
      meadow: pose(v.meadow, v.heading, -2 * DEG, 1.7),
      rise: pose(v.rise, range.heading, -1 * DEG, 1.7),
      gorge,
      lake,
      moor,
      shard,
      notes,
    };
    for (const [k, n] of Object.entries(notes)) console.log(`seed ${seed} ${k}: ${n}`);
    const at = all.findIndex((x) => x.seed === seed);
    if (at >= 0) all[at] = stills;
    else all.push(stills);

    // ---- The path, on the benchmark's seed.
    if (seed === '1983') {
      const calendar = defaultEpoch(main, params);
      // The local hour at which the sun at the rise stands 10° up in the evening, on the
      // benchmark's day (benchTime: day 2).
      let hour = 17;
      const sun = new Vec3d();
      for (let m = 12 * 60; m < 23 * 60; m++) {
        const t = withLocalTime(2 * DAY, lonOf(v.rise), (m / 60) * HOUR, params, calendar);
        if (sunDirection(t, params, calendar, sun).dot(v.rise) < Math.sin(10 * DEG)) {
          hour = Math.round((m / 60) * 100) / 100;
          break;
        }
      }
      const tSun = withLocalTime(2 * DAY, lonOf(v.rise), hour * HOUR, params, calendar);
      sunDirection(tSun, params, calendar, sun);
      const east = new Vec3d(0, 1, 0).cross(v.rise).normalize();
      const north = v.rise.clone().cross(east);
      const sunAz = Math.atan2(sun.dot(east), sun.dot(north));
      const dist = (a: Readonly<Vec3d>, b: Readonly<Vec3d>) => Math.acos(Math.min(1, a.dot(b))) * R;
      const walk = dist(v.p, v.meadow);
      const ride = dist(v.meadow, v.rise);
      const rideSpeed = Math.min(15, Math.max(5.5, ride / 20));
      const glideEnd = s.offset(v.rise, range.heading, 300 + 30 * 20);
      const keys: BenchKey[] = [];
      let t = 0;
      keys.push(key(t, v.p, 2, -0.1));
      t += walk / 5.5;
      keys.push(key(t, v.meadow, 2, -0.1));
      // Turn toward the rise in place, then ride up it.
      const toRise = bearing(v.meadow, v.rise);
      t += 2;
      keys.push(key(t, v.meadow, 2, -0.05, { heading: toRise }));
      t += ride / rideSpeed;
      keys.push(key(t, v.rise, 2, -0.02, { heading: toRise }));
      // Face the low sun, then turn toward the range.
      t += 3;
      keys.push(key(t, v.rise, 2, 0.02, { heading: sunAz }));
      t += 2;
      keys.push(key(t, v.rise, 2, 0.02, { heading: sunAz }));
      t += 3;
      keys.push(key(t, v.rise, 2, -0.02, { heading: range.heading }));
      // The glide: up to 300 m over the ground in 10 s while flying on, then on for 20 s.
      t += 10;
      keys.push(
        key(t, s.offset(v.rise, range.heading, 300), 300, -0.08, { heading: range.heading }),
      );
      t += 20;
      keys.push(key(t, glideEnd, 300, -0.08, { heading: range.heading }));
      const path: BenchPath = {
        name: 'saga',
        description:
          `The painted saga's benchmark path (WP-2.49, P-037): across the green of village ${v.i} on foot ` +
          `to a meadow 45 m short of a forest edge (${walk.toFixed(0)} m), a ride up a rise ${v.riseHeight.toFixed(0)} m ` +
          `over it (${ride.toFixed(0)} m at ${rideSpeed.toFixed(1)} m/s), facing the sun 10° up, then a glide ` +
          `300 m up at 30 m/s toward the range ${(range.at / 1000).toFixed(0)} km off`,
        seed,
        generatorVersion: GENERATOR_VERSION,
        globalResolution: gres,
        hour,
        keys,
      };
      writeFileSync(join(outDir, 'paths', 'saga.json'), JSON.stringify(path, null, 2) + '\n');
      console.log(
        `saga: ${keys.length} keys, ${pathDuration(path)} s at ${hour} h local; ${path.description}`,
      );
    }
    synth.dispose();
  }
  all.sort((a, b) => Number(a.seed) - Number(b.seed));
  writeFileSync(stillsFile, JSON.stringify(all, null, 2) + '\n');
}, 3_600_000);
