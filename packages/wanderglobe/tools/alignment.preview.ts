/**
 * The alignment stage on a real world, inline on one core: the
 * same tasks, tiles and link assembly as the app's worker pool. Prints the
 * time per kilometer, tile synthesis, structures, fallbacks and the record's
 * size, and optionally saves the record next to a browser world.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/alignment.preview.ts
 *
 * Env: SEED (1983), GRES (512), LIMIT (tasks, default all; without FROM and NEAR the record is the
 * app's cut after so many links: a road's corridor is drawn from its link's number and from its
 * points' place in the record, so only such a record gives the ground beside a road that a
 * settlement's plan reads in the app, tools/benchVillage.preview.ts), FROM (first task),
 * NEAR=lat,lon,km (only links with an anchor that
 * close; several places apart by semicolons), ROWS=1 (a line per link), SAVE=path (writes the record with
 * v8.serialize, for `ALIGNMENTS=path` in tools/render.preview.ts, and beside it `path.from.json`: the
 * generator, seed, history, water plan, cut and switches it was made with, tools/recordFrom.ts), LOAD=path
 * (measures a saved record instead of aligning: no GPU, no tiles),
 * PATHS=1 (aligns the footpaths and game trails with the roads, WP-2.6 part C:
 * they ride the record, D-582, and edit no ground — the corridors stay the roads'),
 * TRACKS=1 (the tracks too, each to its graph's end and not to a laid road),
 * ALIGN_TUNING='{"greed":1.5,"spacing":{"local":40}}', PLANS=path (also writes every link's plan,
 * the routed line and the ground along it, for tools/profile.preview.ts), ROUTER_GROUND=1 (the
 * profile reads the router's level-5 ground, as generator 27 did, not the drawn ground at the
 * plan's points, WP-2.93a), PROFILE_DETAIL=0 (the profile reads the level-6 data without the
 * render detail, for D-560's comparison), ROUTER_DETAIL=1 (the roads route over the level-6 data
 * with the render detail, D-667's variant; 0, the default, without it, D-669), ROUTER_LEVEL5=1 (the roads route over the level-5
 * relief, as generator 32 did, WP-2.112), BIG_FORMS=0 (without the mesa countries, WP-2.155).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { deserialize, serialize } from 'node:v8';
import { it } from 'vitest';
import { latLonToDirection } from '../src/core/coords';
import { DEG } from '../src/core/units';
import { BRIDGE_KIND_NAMES, BridgeKind, RoadClass } from '../src/world/graph/graph';
import { STRUCTURE } from '../src/world/networks/alignment';
import { buildWorld } from '../src/world/worldBuild';
import { TileSynthesizer, tileSettlements } from '../src/world/gpu/tileSynth';
import { tileWonders } from '../src/world/gpu/tileWonders';
import { groundOptions, wondersOn } from '../src/world/open/foundAshore';
import {
  alignedPoint,
  alignmentCorridors,
  alignmentStats,
  linksByLine,
  archSites,
  causeways,
  crossingKind,
  type Alignments,
  matchBridges,
} from '../src/world/networks/alignments';
import { buildAlignments } from '../src/world/networks/build';
import {
  CLASS_KEYS,
  UNROUTED,
  CROSSING_FIELDS,
  groundField,
  GROUND_TUNING,
  LINK_TUNING,
  NETWORK,
  planLink,
  profileLink,
  ROUTE_SPACING,
} from '../src/world/networks/link';
import type { LinkPlan } from '../src/world/networks/link';
import { linkTasks } from '../src/world/networks/tasks';
import { organicSwitchesFromEnv } from '../src/world/networks/organicRoads';
import { linkSides, softHeight } from '../src/world/networks/sides';
import { groundCover, tileHeightSampler } from '../src/world/networks/tileHeights';
import {
  drawnGroundSampler,
  drawnLakeSampler,
  drawnRouterGround,
  drawnTileOf,
  organicProfile,
  renderDetailNoise,
  ROUTER_GROUND,
} from '../src/world/networks/fineGround';
import { CROSSING_TUNING, TaskRiverLookup } from '../src/world/networks/riverCrossings';
import { Vec3d } from '../src/core/vec3d';
import { DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { RIVER_SEGMENT_FIELDS, RiverIndex } from '../src/world/riverIndex';
import { TerrainEdits } from '../src/world/edits';
import { testGpu } from '../tests/gpu/device';
import { previewGiven, previewWorld } from './previewWorld';
import { DEFAULT_GLOBAL_RESOLUTION } from '../src/world/params';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { riverTerrain } from '../src/world/water/worldRivers';
import { tileTuningFromEnv } from './tileTuning';
import { keptGround } from './keptGround';
import { raiseForms } from './previewForms';
import { writeRecordFrom } from './recordFrom';

const env = process.env;
// WP-2.112's study (D-667): the roads' router ground.
if (env.ROUTER_DETAIL) ROUTER_GROUND.detail = env.ROUTER_DETAIL === '1';
if (env.ROUTER_LEVEL5 === '1' || env.ROUTER_GROUND === '1') ROUTER_GROUND.drawn = false;
// ALIGN_TUNING='{"greed":1.5,"spacing":{"local":40}}' overrides LINK_TUNING and ROUTE_SPACING.
if (env.GROUND_TUNING) Object.assign(GROUND_TUNING, JSON.parse(env.GROUND_TUNING));
if (env.ALIGN_TUNING) {
  const t = JSON.parse(env.ALIGN_TUNING) as Record<string, unknown>;
  Object.assign(ROUTE_SPACING, t.spacing ?? {});
  delete t.spacing;
  Object.assign(LINK_TUNING, t);
}

it('aligns the network of a world', async () => {
  const built = buildWorld(
    { ...DEFAULT_PLANET_PARAMS, seed: env.SEED ?? '1983' },
    { given: previewGiven },
  );
  const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
  const R = params.radius;
  // Before the graph is read: loading the world moves its settlements ashore (WP-2.202).
  const load = async () => {
    const gpu = await testGpu();
    if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
    const n = Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION);
    return previewWorld(gpu, params, COARSE_RESOLUTION, n, built.graph);
  };
  const loaded = env.LOAD ? null : await load();
  let tasks = linkTasks(built.graph, R, {
    paths: env.PATHS === '1',
    ...(env.TRACKS === '1' && { tracks: null }),
  });
  if (env.NEAR) {
    const near = env.NEAR.split(';').map((q) => {
      const [lat, lon, km] = q.split(',').map(Number) as [number, number, number];
      return { c: latLonToDirection(lat * DEG, lon * DEG), cos: Math.cos((km * 1000) / R) };
    });
    tasks = tasks.filter(({ anchors: a }) => {
      for (let i = 0; i < a.length; i += 3)
        if (near.some(({ c, cos }) => a[i]! * c.x + a[i + 1]! * c.y + a[i + 2]! * c.z >= cos))
          return true;
      return false;
    });
  }
  const from = Number(env.FROM ?? 0);
  tasks = tasks.slice(from, env.LIMIT ? from + Number(env.LIMIT) : undefined);
  let synthMs = 0;
  let alignMs = 0;
  let missing = 0;
  let profileMs = 0;
  let sidesMs = 0;
  let groundSampleMs = 0;
  let groundSynthMs = 0;
  let slowest = { ms: 0, id: -1 };
  // D-670's deficit check (WP-2.112b): road pieces over the limit, and of them routed again within it.
  let deficitPieces = 0;
  let rerouted = 0;
  const planMs = new Map<number, number>();
  const byTask = new Map(tasks.map((t) => [t.id, t]));
  const detail = renderDetailNoise(params.seed);
  const organic = organicSwitchesFromEnv(env);
  console.log(`organic roads (WP-2.104a): wobble ${organic.wobble ? 'on' : 'off'}`);
  const plans: LinkPlan[] = [];
  const rows: string[] = [];
  let index = null as RiverIndex | null;
  let waterVersion = 0;
  const align = async (): Promise<Alignments> => {
    if (!loaded) throw new Error('No world: LOAD names a saved record');
    const { world, global } = loaded;
    // The ground the app's roads are laid over (`terrainOf`, src/world/open/openWorld.ts): with the
    // valley floors' tree line and the wonders' ground.
    const wonders = tileWonders(wondersOn(built.graph, global, R));
    const make = (index: RiverIndex, water: 'planned' | undefined) =>
      new TileSynthesizer(global.grid, {
        ...groundOptions(global, world, params),
        water,
        index,
        wonders,
        settlements,
        // TILE_TUNING: an earlier generator's tiles or overrides (tools/tileTuning.ts).
        tuning: tileTuningFromEnv(),
      });
    // The rivers the app aligns its roads over; WATER=0 those of before the water plan.
    const settlements = tileSettlements(built.graph.settlements);
    const terrain = await riverTerrain(global, params, make, {
      planned: env.WATER !== '0',
      settlements,
      ...keptGround(params.seed, global.n),
    });
    const { index: rivers, synth } = terrain;
    await raiseForms({ params, global, graph: built.graph, ...terrain });
    waterVersion = terrain.version;
    index = rivers;
    const lookup = new TaskRiverLookup(rivers, R);
    const field = groundField(params.seed, R);
    let last = 0;
    return buildAlignments({
      tasks,
      radius: R,
      workers: 1,
      synthesize: async (keys) => {
        const t0 = performance.now();
        const out = (await synth.generate(keys)).map((t) => ({
          height: t.height,
          cover: env.GROUND === '0' ? undefined : groundCover(t.material),
        }));
        synthMs += performance.now() - t0;
        return out;
      },
      rivers: env.RIVERS === '0' ? undefined : (keys) => lookup.of(keys),
      plan: (task, tiles, rivers) => {
        const t0 = performance.now();
        // A road over the drawn ground of its bands' data tiles (WP-2.112), a path over level 5.
        const ground =
          ROUTER_GROUND.drawn && task.network === NETWORK.Road
            ? drawnRouterGround(new Map(tiles), R, detail)
            : tileHeightSampler(new Map(tiles));
        const plan = planLink(
          task,
          {
            height: ground.height,
            cover: env.GROUND === '0' ? undefined : ground.cover,
            rivers: rivers ?? undefined,
            field: env.GROUND === '0' ? undefined : field,
            seed: env.WANDER === '0' ? undefined : params.seed,
          },
          R,
        );
        missing += ground.missing();
        planMs.set(plan.id, performance.now() - t0);
        deficitPieces += plan.deficitPieces ?? 0;
        rerouted += plan.rerouted ?? 0;
        return Promise.resolve(plan);
      },
      // The profile's ground (WP-2.93a): the data tiles under the plan's points.
      synthesizeGround: async (keys) => {
        if (env.ROUTER_GROUND === '1') return keys.map(() => ({ height: new Float32Array(0) }));
        const t0 = performance.now();
        const out = (await synth.generate(keys)).map(drawnTileOf);
        groundSynthMs += performance.now() - t0;
        return out;
      },
      profile: (planIn, tiles) => {
        const t0 = performance.now();
        // ROUTER_GROUND=1: the profile reads the router's level-5 ground, as generator 27 did.
        let plan = planIn;
        let groundMs = 0;
        let organicLink: ReturnType<typeof profileLink> | null = null;
        if (env.ROUTER_GROUND !== '1') {
          const ground = drawnGroundSampler(
            new Map(tiles.map(([k, t]) => [k, t.height])),
            R,
            detail,
            // PROFILE_DETAIL=0: the level-6 data alone, without the render detail (D-560).
            env.PROFILE_DETAIL === '0' ? [] : undefined,
          );
          // The organic roads' wobble (WP-2.104a, off by default, D-726): ROAD_WOBBLE=1 moves the plan.
          const got = organicProfile(
            planIn,
            ground.height,
            drawnLakeSampler(new Map(tiles)),
            R,
            params.seed,
            organic,
          );
          plan = got.plan;
          organicLink = got.link;
          groundMs = performance.now() - t0 - (got.link.profileMs ?? 0);
          missing += ground.missing();
        }
        if (env.PLANS) plans.push(plan);
        const profiled = organicLink ?? profileLink(plan, R);
        // The ground beside the road (WP-2.103), as the workers read it.
        const s0 = performance.now();
        const link = {
          ...profiled,
          sides: linkSides(
            profiled,
            softHeight(
              drawnGroundSampler(new Map(tiles.map(([k, t]) => [k, t.height])), R, detail),
            ),
            R,
          ),
        };
        sidesMs += performance.now() - s0;
        profileMs += link.profileMs ?? 0;
        groundSampleMs += groundMs;
        const linkMs = groundMs + (link.profileMs ?? 0);
        if (linkMs > slowest.ms) slowest = { ms: linkMs, id: plan.id };
        const task = byTask.get(plan.id)!;
        alignMs += (planMs.get(plan.id) ?? 0) + performance.now() - t0;
        rows.push(
          `  ${task.id} road ${task.line} (${task.cls}): ` +
            `${(link.length / 1000).toFixed(1)} km, ${link.design.length} points, ${link.fellBack} fell back, ` +
            `${link.forced} forced, ${link.unrouted} unrouted, ${link.violations} tight, ` +
            `${((planMs.get(plan.id) ?? 0) + performance.now() - t0).toFixed(0)} ms`,
        );
        return Promise.resolve({ ...link, groundMs });
      },
      onProgress: (f, done, total) => {
        if (f - last >= 0.05 || done === total) {
          last = f;
          console.log(`${(f * 100).toFixed(0)}% (${done}/${total} links)`);
        }
      },
    });
  };
  const al = env.LOAD ? (deserialize(readFileSync(env.LOAD)) as Alignments) : await align();
  // The plans (P-042's stage 1), for tools/profile.preview.ts to design the profile again.
  if (env.PLANS) writeFileSync(env.PLANS, serialize(plans.sort((x, y) => x.id - y.id)));
  if (!env.LOAD) {
    console.log(`profile and structures: ${(profileMs / 1000).toFixed(2)} s on one core`);
    console.log(
      `the ground beside the roads (WP-2.103): ${(sidesMs / 1000).toFixed(2)} s on one core`,
    );
    let routeMs = 0;
    for (const ms of planMs.values()) routeMs += ms;
    console.log(
      `routing: ${(routeMs / 1000).toFixed(2)} s on one core; ${deficitPieces} road pieces over ` +
        `the deficit limit, ${rerouted} of them routed again within it`,
    );
    // The profile's ground (WP-2.93a): its data tiles on the GPU, its sampling in the workers;
    // the pool's share of the ground and the profile, max(total / 8, the slowest link).
    const total = groundSampleMs + profileMs;
    console.log(
      `profile ground: ${al.groundTiles ?? 0} data tiles in ${(groundSynthMs / 1000).toFixed(1)} s ` +
        `(GPU), sampled in ${(groundSampleMs / 1000).toFixed(2)} s on one core; ground and profile ` +
        `${(total / 1000).toFixed(2)} s on one core, the slowest link ${(slowest.ms / 1000).toFixed(2)} s ` +
        `(link ${slowest.id}); the pool's share ${(Math.max(total / 8, slowest.ms) / 1000).toFixed(2)} s`,
    );
  }
  // Length against the anchors' chords, and the river crossings, from the record.
  let chordSum = 0;
  let lengthSum = 0;
  const byId = new Map(tasks.map((t) => [t.id, t]));
  {
    const sorted = [...byId.keys()].sort((x, y) => x - y);
    const p0 = new Vec3d();
    const p1 = new Vec3d();
    for (let k = 0; k < al.count; k++) {
      const task = byId.get(sorted[k]!)!;
      for (let i = 3; i < task.anchors.length; i += 3)
        chordSum +=
          Math.hypot(
            task.anchors[i]! - task.anchors[i - 3]!,
            task.anchors[i + 1]! - task.anchors[i - 2]!,
            task.anchors[i + 2]! - task.anchors[i - 1]!,
          ) * R;
      for (let i = al.offsets[k]! + 1; i < al.offsets[k + 1]!; i++)
        lengthSum += alignedPoint(al, k, i - 1, p0).distanceTo(alignedPoint(al, k, i, p1)) * R;
    }
  }
  const crossings = al.crossingLink.length;
  const spans: number[] = [];
  const widths: number[] = [];
  for (let c = 0; c < crossings; c++) {
    spans.push(al.crossings[c * CROSSING_FIELDS + 6]!);
    widths.push(al.crossings[c * CROSSING_FIELDS + 5]!);
  }
  const s = alignmentStats(al);
  const classes = new Map<string, number>();
  for (const c of al.cls) {
    const k = CLASS_KEYS[c] ?? 'unrouted';
    classes.set(k, (classes.get(k) ?? 0) + 1);
  }
  if (env.ROWS === '1') console.log(rows.join('\n'));
  const t0 = performance.now();
  const corridors = alignmentCorridors(al, params.seed);
  new TerrainEdits({ radius: R, corridors });
  console.log(
    `seed ${built.seed}: ${s.links} links, ${s.km.toFixed(0)} km in ${(al.ms / 1000).toFixed(1)} s ` +
      `(${(alignMs / s.km).toFixed(1)} ms/km aligning; tiles ${al.tiles} in ${(synthMs / 1000).toFixed(1)} s), ` +
      `${s.fellBack} pieces by a fallback class, ${s.forced} forced, ${s.unrouted} unrouted, ` +
      `${s.points} points (${(s.bytes / 2 ** 20).toFixed(1)} MiB), ` +
      `${corridors.length} corridors indexed in ${(performance.now() - t0).toFixed(0)} ms, ${missing} lookups off the tiles`,
  );
  console.log('points per class', Object.fromEntries(classes));
  if (env.PATHS === '1') {
    let roadLinks = 0;
    let pathLinks = 0;
    for (const n of al.network) {
      if (n === NETWORK.Road) roadLinks++;
      else pathLinks++;
    }
    const pathCauseways = causeways(al).filter(([k]) => al.network[k] === NETWORK.Path).length;
    console.log(
      `networks: ${roadLinks} road links, ${pathLinks} path links riding the record (D-582), ` +
        `${pathCauseways} causeways on them (0: a path edits no ground)`,
    );
    // The paths' crossings (WP-2.6 part D): each a ford under the ford width, a
    // footbridge over it, or a trail's bare wade, at its own place.
    for (let c = 0; c < al.crossingLink.length; c++) {
      const k = al.crossingLink[c]!;
      if (al.network[k] !== NETWORK.Path) continue;
      const o = c * CROSSING_FIELDS;
      const width = al.crossings[o + 5]!;
      const p = new Vec3d(al.crossings[o + 1]!, al.crossings[o + 2]!, al.crossings[o + 3]!);
      const lat = (Math.asin(p.y) / DEG).toFixed(4);
      const lon = (Math.atan2(p.x, p.z) / DEG).toFixed(4);
      const foot = al.cls[al.offsets[k]!] === CLASS_KEYS.indexOf('footpath');
      const kind = !foot
        ? 'wade (a trail)'
        : width > CROSSING_TUNING.fordWidth
          ? 'footbridge'
          : 'ford';
      console.log(
        `path crossing ${c}: ${kind}, ${width.toFixed(0)} m wide, at ${lat}, ${lon}, ` +
          `water ${(al.crossings[o + 7]! - al.crossings[o + 9]!).toFixed(0)} m, ` +
          `deck ${al.crossings[o + 7]!.toFixed(0)} m`,
      );
    }
  }
  const m = matchBridges(al, { road: built.graph.bridges });
  {
    // The structures (D-102): tunnels, stone bridges over valleys, rope bridges, causeways,
    // and what is left to the terrain edits.
    const sites = archSites(al);
    const mainCls = CLASS_KEYS.indexOf('main');
    let ropeCrossings = 0;
    for (let c = 0; c < al.crossingLink.length; c++) {
      const o = c * CROSSING_FIELDS;
      // The class at the crossing: the nearest point of its link along the line.
      const k = al.crossingLink[c]!;
      // A path's crossing is a ford or a footbridge, never a road bridge (WP-2.6).
      if (al.network[k] === NETWORK.Path) continue;
      const p = new Vec3d(al.crossings[o + 1]!, al.crossings[o + 2]!, al.crossings[o + 3]!);
      let best = al.offsets[k]!;
      let bestD = Infinity;
      for (let i = al.offsets[k]!; i < al.offsets[k + 1]!; i++) {
        const dd = alignedPoint(al, k, i).distanceTo(p);
        if (dd < bestD) {
          bestD = dd;
          best = i;
        }
      }
      const kind = crossingKind(al, c, al.cls[best] === mainCls, { road: built.graph.bridges });
      if (kind === BridgeKind.Rope) ropeCrossings++;
    }
    const ropeSites = sites.filter((x) => x.kind === BridgeKind.Rope).length;
    console.log(
      `tunnels: ${s.tunnel.count}, ${s.tunnel.km.toFixed(1)} km, longest ${s.tunnel.longest.toFixed(2)} km, steepest ${(100 * s.tunnel.steepest).toFixed(1)}% (${s.tunnel.steepKm.toFixed(1)} km over 12%); ` +
        `arches over valleys: ${s.arches.count} (${sites.length - ropeSites} stone, ${ropeSites} rope), ` +
        `${s.arches.km.toFixed(1)} km, longest ${s.arches.longest.toFixed(2)} km, ` +
        `${sites.reduce((n, x) => n + x.arches, 0)} arches; ` +
        `rope bridges over rivers: ${ropeCrossings}; causeways: ${causeways(al).length}, ${s.causeway.toFixed(1)} km; ` +
        `left to the edits: deepest fill ${s.deepestFill.toFixed(1)} m, cut ${s.deepestCut.toFixed(1)} m`,
    );
  }
  {
    // By the graph's class of each link's road and the class carrying each point (a forced
    // piece takes the mountain class): tunnel and arch km, forced pieces, and the fill on
    // main roads left to the edits.
    const roadOf = (k: number) =>
      built.graph.roads.roadClass[al.line[k]!] === RoadClass.Main ? 'main' : 'local';
    const tunnelKm = new Map<string, number>();
    const archKm = new Map<string, number>();
    const forcedBy = new Map<string, number>();
    const fill = new Map<string, number>();
    const fillKm = [15, 30, 60].map(() => 0);
    let deepest = 0;
    let anyCut = 0;
    let anyFill = 0;
    const earthKm = [0, 0, 0];
    const steepKm = [0, 0, 0, 0];
    const p0 = new Vec3d();
    const p1 = new Vec3d();
    for (let k = 0; k < al.count; k++) {
      const road = roadOf(k);
      forcedBy.set(road, (forcedBy.get(road) ?? 0) + al.forced[k]!);
      for (let i = al.offsets[k]! + 1; i < al.offsets[k + 1]!; i++) {
        const key = `${road} road/${CLASS_KEYS[al.cls[i]!] ?? 'unrouted'}`;
        const d = alignedPoint(al, k, i - 1, p0).distanceTo(alignedPoint(al, k, i, p1)) * R;
        if (al.structure[i] === STRUCTURE.Tunnel)
          tunnelKm.set(key, (tunnelKm.get(key) ?? 0) + d / 1000);
        if (al.structure[i] === STRUCTURE.Arches)
          archKm.set(key, (archKm.get(key) ?? 0) + d / 1000);
        if (al.structure[i] !== STRUCTURE.Corridor) continue;
        // Every road on the ground: its deepest earthworks and its steepest grades.
        const e = al.design[i]! - al.ground[i]!;
        anyCut = Math.max(anyCut, -e);
        anyFill = Math.max(anyFill, e);
        [30, 60, 120].forEach((t, q) => {
          if (Math.abs(e) > t) earthKm[q]! += d / 1000;
        });
        const g = d > 0 ? Math.abs(al.design[i]! - al.design[i - 1]!) / d : 0;
        [0.16, 0.25, 0.26, 0.31].forEach((t, q) => {
          if (g > t) steepKm[q]! += d / 1000;
        });
        if (road !== 'main') continue;
        const f = al.design[i]! - al.ground[i]!;
        fill.set(key, Math.max(fill.get(key) ?? 0, f));
        deepest = Math.max(deepest, f);
        [15, 30, 60].forEach((t, q) => {
          if (f > t) fillKm[q]! += d / 1000;
        });
      }
    }
    const list = (m: Map<string, number>, digits = 1) =>
      [...m].map(([key, v]) => `${key} ${v.toFixed(digits)}`).join(', ') || 'none';
    console.log(
      `tunnel km by road and class: ${list(tunnelKm)}; arch km: ${list(archKm)}; ` +
        `forced pieces by road: ${list(forcedBy, 0)}`,
    );
    console.log(
      `main roads' deepest fill left to the edits ${deepest.toFixed(1)} m (by class: ${list(fill)}); ` +
        `km filled over 15, 30, 60 m: ${fillKm.map((v) => v.toFixed(1)).join(', ')}`,
    );
    console.log(
      `all roads on the ground: deepest cut ${anyCut.toFixed(0)} m, fill ${anyFill.toFixed(0)} m; ` +
        `km cut or filled over 30, 60, 120 m: ${earthKm.map((v) => v.toFixed(1)).join(', ')}; ` +
        `km steeper than 16%, 25% (forced stretches at TUNNEL_GRADE, to float32), 26%, 31%: ${steepKm.map((v) => v.toFixed(1)).join(', ')}`,
    );
    const kinds = new Map<string, number>();
    for (const k of built.graph.bridges.kind) {
      const name = BRIDGE_KIND_NAMES[k] ?? String(k);
      kinds.set(name, (kinds.get(name) ?? 0) + 1);
    }
    console.log(`graph bridges by kind: ${list(kinds, 0)}`);
  }
  // Network bridges on the links aligned here (LIMIT and NEAR align a part of the network).
  let onLinks = 0;
  {
    const links = linksByLine(al, NETWORK.Road);
    for (const k of built.graph.bridges.road) if (links.has(k)) onLinks++;
  }
  if (env.BRIDGES === '1' && index) {
    // Each unmatched network bridge: its river's width, the nearest crossing on its link,
    // and the nearest rendered river segment.
    const seg = index.segments.data;
    const F = RIVER_SEGMENT_FIELDS;
    const matchedSet = new Set<string>();
    al.crossingBridge.forEach((b, c) => {
      if (b >= 0) matchedSet.add(`${al.network[al.crossingLink[c]!]}/${b}`);
    });
    for (const [net, list] of [[NETWORK.Road, built.graph.bridges]] as const) {
      const links = linksByLine(al, net);
      for (let b = 0; b < list.road.length; b++) {
        const k = links.get(list.road[b]!);
        if (k === undefined || matchedSet.has(`${net}/${b}`)) continue;
        const p = new Vec3d(list.points[b * 3]!, list.points[b * 3 + 1]!, list.points[b * 3 + 2]!);
        let nearCross = Infinity;
        al.crossingLink.forEach((kk, c) => {
          if (kk !== k) return;
          const o = c * CROSSING_FIELDS;
          nearCross = Math.min(
            nearCross,
            p.distanceTo(
              new Vec3d(al.crossings[o + 1]!, al.crossings[o + 2]!, al.crossings[o + 3]!),
            ) * R,
          );
        });
        let nearRiver = Infinity;
        let w = 0;
        for (let q = 0; q < index.segments.count; q++) {
          const a = new Vec3d(seg[q * F]!, seg[q * F + 1]!, seg[q * F + 2]!);
          const d = p.distanceTo(a) * R;
          if (d < nearRiver) {
            nearRiver = d;
            w = seg[q * F + 6]!;
          }
        }
        // The link's nearest approach to the bridge point.
        let nearLine = Infinity;
        for (let i = al.offsets[k]!; i < al.offsets[k + 1]!; i++)
          nearLine = Math.min(nearLine, p.distanceTo(alignedPoint(al, k, i)) * R);
        console.log(
          `  unmatched road bridge ${b} (coarse river ${list.riverWidth[b]!.toFixed(0)} m): ` +
            `crossing ${(nearCross / 1000).toFixed(1)} km, rendered river ${(nearRiver / 1000).toFixed(1)} km (${w.toFixed(0)} m wide), line ${(nearLine / 1000).toFixed(1)} km`,
        );
      }
    }
  }
  console.log(
    `bridges: ${m.matched} of the ${onLinks} network bridges on these links matched; ` +
      `${m.unmatchedCrossings} of ${m.crossings} crossings unknown to the network`,
  );
  const q = (v: number[], f: number) =>
    [...v].sort((a, b) => a - b)[Math.floor(f * (v.length - 1))] ?? 0;
  console.log(
    `${crossings} river crossings (${widths.filter((w) => w < 5).length} under 5 m wide); ` +
      `width median ${q(widths, 0.5).toFixed(0)} m, max ${q(widths, 1).toFixed(0)} m; ` +
      `span median ${q(spans, 0.5).toFixed(0)} m, 90% ${q(spans, 0.9).toFixed(0)} m, max ${q(spans, 1).toFixed(0)} m`,
  );
  // How straight: the share of length on straights over 2 km (no stored point turning more than 1°).
  {
    let straight = 0;
    let all = 0;
    // The same by class (the class of each stretch's first point), main roads above all.
    const byClass = new Map<string, { straight: number; all: number; sharp: number }>();
    const classOf = (i: number) =>
      al.cls[i] === UNROUTED ? 'unrouted' : (CLASS_KEYS[al.cls[i]!] ?? 'unrouted');
    const p0 = new Vec3d();
    const p1 = new Vec3d();
    const p2 = new Vec3d();
    const runByClass = new Map<string, number>();
    for (let k = 0; k < al.count; k++) {
      let run = 0;
      runByClass.clear();
      for (let i = al.offsets[k]! + 1; i < al.offsets[k + 1]!; i++) {
        alignedPoint(al, k, i - 1, p0);
        alignedPoint(al, k, i, p1);
        const L = p0.distanceTo(p1) * R;
        all += L;
        const ck = classOf(i - 1);
        const c = byClass.get(ck) ?? { straight: 0, all: 0, sharp: 0 };
        byClass.set(ck, c);
        c.all += L;
        let turn = 0;
        if (i + 1 < al.offsets[k + 1]!) {
          alignedPoint(al, k, i + 1, p2);
          const u = p1.clone().sub(p0).normalize();
          const v = p2.clone().sub(p1).normalize();
          turn = Math.acos(Math.min(1, u.dot(v)));
        }
        // A turn of more than 60° at one point: a switchback on a mountain road, a fold elsewhere.
        if (turn > 60 * DEG) c.sharp++;
        run += L;
        runByClass.set(ck, (runByClass.get(ck) ?? 0) + L);
        if (turn > DEG || i + 1 === al.offsets[k + 1]!) {
          if (run > 2000) {
            straight += run;
            for (const [key, v] of runByClass) byClass.get(key)!.straight += v;
          }
          run = 0;
          runByClass.clear();
        }
      }
    }
    console.log(
      `straights over 2 km: ${((100 * straight) / Math.max(all, 1)).toFixed(0)}% of the length; ` +
        `length ×${(lengthSum / Math.max(chordSum, 1)).toFixed(3)} the anchors' chords`,
    );
    console.log(
      'straights over 2 km by class: ' +
        [...byClass]
          .map(([key, v]) => `${key} ${((100 * v.straight) / Math.max(v.all, 1)).toFixed(0)}%`)
          .join(', '),
    );
    console.log(
      'turns over 60° at a point, per 100 km: ' +
        [...byClass]
          .map(([key, v]) => `${key} ${((1e5 * v.sharp) / Math.max(v.all, 1)).toFixed(1)}`)
          .join(', '),
    );
  }
  // Where to look: the 2 km of line with the most points (curves and grade breaks: switchbacks).
  {
    let best = 0;
    let at: [number, number] = [0, 0];
    const p = alignedPoint;
    for (let k = 0; k < al.count; k++) {
      const o = al.offsets[k]!;
      const e = al.offsets[k + 1]!;
      for (let i = o; i < e; i++) {
        const a = p(al, k, i);
        let j = i;
        while (j + 1 < e && p(al, k, j + 1).distanceTo(a) * R < 2000) j++;
        if (j - i > best) {
          best = j - i;
          const m = p(al, k, (i + j) >> 1);
          at = [Math.asin(m.y) / DEG, Math.atan2(m.x, m.z) / DEG];
        }
      }
    }
    console.log(`densest 2 km: ${best} points at ${at[0].toFixed(4)}, ${at[1].toFixed(4)}`);
  }
  if (env.SAVE) {
    if (organic.wobble) al.wobble = true;
    if (waterVersion > 0) al.water = waterVersion;
    writeFileSync(env.SAVE, serialize(al));
    // What it was made from, for a tool that needs the app's own record (tools/recordFrom.ts).
    if (!env.LOAD)
      writeRecordFrom(env.SAVE, {
        seed: String(params.seed),
        globalResolution: Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION),
        water: waterVersion,
        links: al.count,
      });
    console.log(`saved ${env.SAVE}`);
  }
}, 7_200_000);
