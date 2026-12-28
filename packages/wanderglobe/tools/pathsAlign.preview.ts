/**
 * The fine routing of the graph's paths (WP-2.6, D-582) on a real world: a
 * sample of the path links — or all of them near a point — planned over the
 * same level-5 ground the roads align on and stored the way a path is stored
 * (`pathLink`: the ground it follows, no earthworks, D-066), with the numbers
 * the eager-vs-on-demand decision needs: the plan's cost per link and per
 * kilometer, the stored points per kilometer and the megabytes a whole seed's
 * paths would take, the forced and unrouted pieces, and the crossings split
 * into fords and footbridges. With NEAR, draws the routed lines over a
 * hillshade crop — the rivers, the roads and tracks, the straight topology the
 * graph keeps and the fine line the router made of it — as PNG evidence.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/pathsAlign.preview.ts
 *
 * Env: SEED (1983), SAMPLE (36 links, spread through the curve order),
 * NEAR=lat,lon,km (route every path link with an anchor that close, and draw
 * the crop around lat,lon), KM (the crop's half-width, 8), PX (crop pixels,
 * 2048), OUT (tools/out).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { latLonToDirection } from '../src/core/coords';
import { tileForDirection, tileKeyString } from '../src/core/tiles';
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { buildWorld } from '../src/world/worldBuild';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { PathClass } from '../src/world/graph/graph';
import type { PathNetwork, RoadNetwork, SettlementList } from '../src/world/graph/graph';
import { settlementKind } from '../src/world/graph/graph';
import { RiverIndex, RIVER_SEGMENT_FIELDS } from '../src/world/riverIndex';
import { TileSynthesizer, tileSettlements } from '../src/world/gpu/tileSynth';
import { CLASS_KEYS, groundField, NETWORK, pathLink, planLink } from '../src/world/networks/link';
import type { AlignedLink, LinkTask } from '../src/world/networks/link';
import { CROSSING_TUNING, taskRivers } from '../src/world/networks/riverCrossings';
import {
  ALIGN_LEVEL,
  COVER_WATER,
  coverForest,
  groundCover,
  tileHeightSampler,
} from '../src/world/networks/tileHeights';
import { linkTasks } from '../src/world/networks/tasks';
import { buildAlignments } from '../src/world/networks/build';
import { testGpu } from '../tests/gpu/device';
import { previewWorld } from './previewWorld';
import { encodePng } from './png';

const env = process.env;
const FOOTPATH_CODE = CLASS_KEYS.indexOf('footpath');

/** Per-class tally of the routed sample. */
class Tally {
  links = 0;
  km = 0;
  planMs = 0;
  worstMs = 0;
  storeMs = 0;
  pts = 0;
  forced = 0;
  unrouted = 0;
  fellBack = 0;
  violations = 0;
  expansions = 0;
  crossings = 0;
  fords = 0;
  bridges = 0;
  wades = 0;
  spanSum = 0;

  add(link: AlignedLink, planMs: number, storeMs: number): void {
    this.links++;
    this.km += link.length / 1000;
    this.planMs += planMs;
    this.worstMs = Math.max(this.worstMs, planMs);
    this.storeMs += storeMs;
    this.pts += link.points.length / 3;
    this.forced += link.forced;
    this.unrouted += link.unrouted;
    this.fellBack += link.fellBack;
    this.violations += link.violations;
    this.expansions += link.expansions;
    // A footpath fords a narrow stream and bridges a wide one; a trail wades anything.
    const foot = link.cls[0] === FOOTPATH_CODE;
    for (let c = 0; c < link.crossings.length / 10; c++) {
      const o = c * 10;
      const width = link.crossings[o + 5]!;
      this.spanSum += link.crossings[o + 6]!;
      this.crossings++;
      if (width <= CROSSING_TUNING.fordWidth) this.fords++;
      else if (foot) this.bridges++;
      else this.wades++;
    }
  }

  /** The sample's numbers, and what they say for the whole seed. */
  report(name: string, allKm: number, allLinks: number): string[] {
    const msPerKm = this.planMs / this.km;
    const ptsPerKm = this.pts / this.km;
    const crossingsPerKm = this.crossings / this.km;
    const allPts = allKm * ptsPerKm;
    const bytes = allPts * 34 + allKm * crossingsPerKm * 80;
    return [
      `${name}: ${this.links} links, ${this.km.toFixed(1)} km — plan ${(this.planMs / this.links).toFixed(0)} ms/link mean (${this.worstMs.toFixed(0)} worst, ${msPerKm.toFixed(1)} ms/km), store ${(this.storeMs / this.links).toFixed(1)} ms/link`,
      `  stored ${ptsPerKm.toFixed(1)} pts/km; forced ${this.forced}, unrouted ${this.unrouted}, fell back ${this.fellBack}, tight ${this.violations}, expansions ${(this.expansions / this.links / 1000).toFixed(0)}k/link`,
      `  crossings ${this.crossings}: ${this.fords} fords (<= ${CROSSING_TUNING.fordWidth} m wide), ${this.bridges} footbridges, ${this.wades} wide wades${this.crossings ? `, mean span ${(this.spanSum / this.crossings).toFixed(0)} m` : ''}`,
      `  whole seed (${allLinks} links, ${allKm.toFixed(0)} km): plan ≈ ${((allKm * msPerKm) / 60000).toFixed(1)} min on one core; stored ≈ ${(bytes / 1e6).toFixed(1)} MB (${(allPts / 1000).toFixed(0)}k pts)`,
    ];
  }
}

/** The arc length (m) of every link of a path network, by class. */
function pathTotals(net: PathNetwork, radius: number): { footpathKm: number; trailKm: number } {
  let footpath = 0;
  let trail = 0;
  for (let k = 0; k < net.count; k++) {
    const a = net.offsets[k]! * 3;
    const chord = Math.hypot(
      net.points[a]! - net.points[a + 3]!,
      net.points[a + 1]! - net.points[a + 4]!,
      net.points[a + 2]! - net.points[a + 5]!,
    );
    const arc = 2 * radius * Math.asin(Math.min(1, chord / 2));
    if (net.pathClass[k] === PathClass.Footpath) footpath += arc;
    else trail += arc;
  }
  return { footpathKm: footpath / 1000, trailKm: trail / 1000 };
}

/** Draws the crop: a hillshade of the router's own ground and the networks over it. */
function drawCrop(opts: {
  lat: number;
  lon: number;
  halfKm: number;
  px: number;
  out: string;
  seed: string;
  height: (d: Readonly<Vec3d>) => number;
  cover?: (d: Readonly<Vec3d>) => number;
  index: RiverIndex;
  roads: RoadNetwork;
  tracks: RoadNetwork;
  paths: PathNetwork;
  routed: AlignedLink[];
  settlements: SettlementList;
  millPoints: Float64Array;
  radius: number;
}): void {
  const {
    lat,
    lon,
    halfKm,
    px,
    out,
    seed,
    height,
    cover,
    index,
    roads,
    tracks,
    paths,
    routed,
    settlements,
    millPoints,
    radius,
  } = opts;
  const Hm = halfKm * 1000;
  const mpp = (2 * Hm) / px; // meters per pixel
  const c = latLonToDirection(lat * DEG, lon * DEG);
  const e = new Vec3d(0, 1, 0).cross(c).normalize();
  const n = c.clone().cross(e).normalize();
  const toPlane = (d: Readonly<Vec3d>): [number, number] => {
    const w = d.dot(c);
    return [(radius * d.dot(e)) / w, (radius * d.dot(n)) / w];
  };
  const dirOf = (i: number, j: number): Vec3d => {
    const x = ((i - px / 2 + 0.5) * mpp) / radius;
    const y = ((px / 2 - j - 0.5) * mpp) / radius;
    return new Vec3d(
      c.x + e.x * x + n.x * y,
      c.y + e.y * x + n.y * y,
      c.z + e.z * x + n.z * y,
    ).normalize();
  };
  // The hillshade, from the router's own level-5 ground.
  const img = new Uint8Array(px * px * 3);
  const h = new Float64Array(px * px);
  for (let j = 0; j < px; j++) for (let i = 0; i < px; i++) h[j * px + i] = height(dirOf(i, j));
  const Lx = -0.55;
  const Ly = 0.55;
  const Lz = 0.63;
  const Ll = Math.hypot(Lx, Ly, Lz);
  for (let j = 0; j < px; j++)
    for (let i = 0; i < px; i++) {
      const dx =
        (h[j * px + Math.min(px - 1, i + 1)]! - h[j * px + Math.max(0, i - 1)]!) / (2 * mpp);
      const dy =
        (h[Math.min(px - 1, j + 1) * px + i]! - h[Math.max(0, j - 1) * px + i]!) / (2 * mpp);
      const nx = -dx;
      const ny = -dy;
      const nz = 1;
      const nl = Math.hypot(nx, ny, nz);
      const b = 0.42 + 0.58 * Math.max(0, (nx * Lx + ny * Ly + nz * Lz) / (nl * Ll));
      let cr = 176;
      let cg = 170;
      let cb = 156;
      if (cover) {
        const cov = cover(dirOf(i, j));
        if (!(cov & COVER_WATER)) {
          const f = coverForest(cov);
          if (f > 0) {
            const a = 0.5 * f;
            cr = Math.round(cr * (1 - a) + 96 * a);
            cg = Math.round(cg * (1 - a) + 138 * a);
            cb = Math.round(cb * (1 - a) + 84 * a);
          }
        }
      }
      const o = (j * px + i) * 3;
      img[o] = Math.round(cr * b);
      img[o + 1] = Math.round(cg * b);
      img[o + 2] = Math.round(cb * b);
    }
  const splat = (x: number, y: number, r: number, col: readonly number[], a: number): void => {
    const cx = Math.round(x);
    const cy = Math.round(y);
    const R = Math.ceil(r);
    for (let dy = -R; dy <= R; dy++)
      for (let dx = -R; dx <= R; dx++) {
        if (dx * dx + dy * dy > r * r) continue;
        const i = cx + dx;
        const j = cy + dy;
        if (i < 0 || j < 0 || i >= px || j >= px) continue;
        const o = (j * px + i) * 3;
        img[o] = Math.round(img[o]! * (1 - a) + col[0]! * a);
        img[o + 1] = Math.round(img[o + 1]! * (1 - a) + col[1]! * a);
        img[o + 2] = Math.round(img[o + 2]! * (1 - a) + col[2]! * a);
      }
  };
  const line = (
    pts: readonly [number, number][],
    w: number,
    col: readonly number[],
    a: number,
  ): void => {
    for (let k = 1; k < pts.length; k++) {
      const [x0, y0] = pts[k - 1]!;
      const [x1, y1] = pts[k]!;
      const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / (0.5 * mpp)));
      for (let s = 0; s <= steps; s++)
        splat(
          px / 2 + (x0 + ((x1 - x0) * s) / steps) / mpp,
          px / 2 - (y0 + ((y1 - y0) * s) / steps) / mpp,
          w,
          col,
          a,
        );
    }
  };
  const near = (pts: readonly [number, number][], margin: number): boolean =>
    pts.some(([x, y]) => Math.abs(x) <= Hm + margin && Math.abs(y) <= Hm + margin);
  const MARGIN = 14_000; // a link longer than the crop may still cross it
  let drewRivers = 0; // Rivers first: the paths cross them.
  const rd = index.segments.data;
  for (let s = 0; s < index.segments.count; s++) {
    const o = s * RIVER_SEGMENT_FIELDS;
    const pts: [number, number][] = [
      toPlane(new Vec3d(rd[o]!, rd[o + 1]!, rd[o + 2]!)),
      toPlane(new Vec3d(rd[o + 3]!, rd[o + 4]!, rd[o + 5]!)),
    ];
    if (!near(pts, 2_000)) continue;
    drewRivers++;
    const w = Math.max(0.6, (0.5 * (rd[o + 6]! + rd[o + 7]!)) / mpp);
    line(pts, w, [96, 132, 168], 0.9);
  }
  // The roads and the tracks the lanes end at.
  const roadsDrawn = { n: 0 };
  const tracksDrawn = { n: 0 };
  let drewTopo = 0;
  const drawNet = (
    net: RoadNetwork,
    w: number,
    col: readonly number[],
    a: number,
    tally: { n: number },
  ): void => {
    let best = Infinity;
    for (let k = 0; k < net.count; k++) {
      const pts: [number, number][] = [];
      for (let p = net.offsets[k]!; p < net.offsets[k + 1]!; p++)
        pts.push(
          toPlane(new Vec3d(net.points[p * 3]!, net.points[p * 3 + 1]!, net.points[p * 3 + 2]!)),
        );
      if (near(pts, MARGIN)) {
        tally.n++;
        for (const [x, y] of pts) best = Math.min(best, Math.hypot(x, y));
        line(pts, w, col, a);
      }
    }
    if (tally.n)
      console.log(
        `  ${w > 1 ? 'roads' : 'tracks'}: ${tally.n} links, nearest vertex ${best < 1e8 ? (best / 1000).toFixed(1) : '—'} km from the crop's center`,
      );
  };
  drawNet(roads, 2, [44, 40, 36], 0.95, roadsDrawn);
  drawNet(tracks, 1.1, [78, 72, 64], 0.9, tracksDrawn);
  // The straight two-point topology, faint, under the routed lines.
  for (let k = 0; k < paths.count; k++) {
    const o = paths.offsets[k]!;
    const pts: [number, number][] = [];
    for (let p = o; p < o + 2; p++)
      pts.push(
        toPlane(
          new Vec3d(paths.points[p * 3]!, paths.points[p * 3 + 1]!, paths.points[p * 3 + 2]!),
        ),
      );
    if (near(pts, MARGIN)) {
      drewTopo++;
      line(pts, 0.5, [205, 200, 190], 0.75);
    }
  }
  console.log(
    `crop drew ${drewRivers} river segments, ${roadsDrawn.n} road links, ${tracksDrawn.n} track links, ${drewTopo} path links`,
  );
  // The routed paths, in their classes' colors.
  for (const link of routed) {
    const foot = link.cls[0] === FOOTPATH_CODE;
    const pts: [number, number][] = [];
    for (let p = 0; p < link.points.length / 3; p++)
      pts.push(
        toPlane(new Vec3d(link.points[p * 3]!, link.points[p * 3 + 1]!, link.points[p * 3 + 2]!)),
      );
    if (!near(pts, 0)) continue;
    line(pts, 1, foot ? [212, 116, 34] : [72, 138, 62], 1);
    // Crossings: a pale tick at a ford, a dark bar at a footbridge.
    for (let q = 0; q < link.crossings.length / 10; q++) {
      const o = q * 10;
      const [x, y] = toPlane(
        new Vec3d(link.crossings[o + 1]!, link.crossings[o + 2]!, link.crossings[o + 3]!),
      );
      if (Math.abs(x) > Hm || Math.abs(y) > Hm) continue;
      const bridge = foot && link.crossings[o + 5]! > CROSSING_TUNING.fordWidth;
      splat(
        px / 2 + x / mpp,
        px / 2 - y / mpp,
        bridge ? 2.4 : 1.8,
        bridge ? [52, 36, 24] : [250, 244, 224],
        1,
      );
    }
  }
  // Settlements, then the mill sites as rings.
  for (let s = 0; s < settlements.population.length; s++) {
    const [x, y] = toPlane(
      new Vec3d(
        settlements.points[s * 3]!,
        settlements.points[s * 3 + 1]!,
        settlements.points[s * 3 + 2]!,
      ),
    );
    if (Math.abs(x) > Hm || Math.abs(y) > Hm) continue;
    const kind = settlementKind(settlements.population[s]!);
    const r = kind === 'city' ? 4 : kind === 'town' ? 3 : kind === 'village' ? 2.4 : 1.7;
    splat(px / 2 + x / mpp, px / 2 - y / mpp, r, [92, 58, 44], 1);
  }
  for (let m = 0; m < millPoints.length / 3; m++) {
    const [x, y] = toPlane(
      new Vec3d(millPoints[m * 3]!, millPoints[m * 3 + 1]!, millPoints[m * 3 + 2]!),
    );
    if (Math.abs(x) > Hm || Math.abs(y) > Hm) continue;
    splat(px / 2 + x / mpp, px / 2 - y / mpp, 2.6, [128, 66, 20], 1);
    splat(px / 2 + x / mpp, px / 2 - y / mpp, 1.2, [236, 224, 200], 1);
  }
  mkdirSync(out, { recursive: true });
  const file = `${out}/paths-align-${seed}-${lat.toFixed(2)}-${lon.toFixed(2)}.png`;
  writeFileSync(file, encodePng(px, px, img));
  console.log(`crop ${file}: ${halfKm * 2} km wide, ${mpp.toFixed(1)} m/px`);
}

it('routes the paths of a world', async () => {
  const seed = env.SEED ?? '1983';
  const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed });
  const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
  // Before the graph is read: loading the world moves its settlements ashore (WP-2.202).
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  const { world, global } = await previewWorld(
    gpu,
    params,
    COARSE_RESOLUTION,
    Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION),
    built.graph,
  );
  const R = params.radius;
  const totals = pathTotals(built.graph.paths, R);
  const footLinks = built.graph.paths.pathClass.reduce(
    (a, c) => a + (c === PathClass.Footpath ? 1 : 0),
    0,
  );
  const allTasks = linkTasks(built.graph, R, { paths: true }).filter(
    (t) => t.network === NETWORK.Path,
  );
  const near = env.NEAR ? (env.NEAR.split(',').map(Number) as [number, number, number]) : null;
  let tasks: LinkTask[];
  if (near) {
    const [lat, lon, km] = near;
    const c = latLonToDirection(lat * DEG, lon * DEG);
    const cos = Math.cos((km * 1000) / R);
    tasks = allTasks.filter((t) => {
      for (let i = 0; i < t.anchors.length; i += 3)
        if (t.anchors[i]! * c.x + t.anchors[i + 1]! * c.y + t.anchors[i + 2]! * c.z >= cos)
          return true;
      return false;
    });
  } else {
    const sample = Math.max(1, Number(env.SAMPLE ?? 36));
    const k = Math.max(1, Math.floor(allTasks.length / sample));
    tasks = allTasks.filter((_, i) => i % k === 0);
  }
  console.log(
    `seed ${seed}: ${built.graph.paths.count} path links (${footLinks} footpath, ${built.graph.paths.count - footLinks} trail),` +
      ` ${(totals.footpathKm + totals.trailKm).toFixed(0)} km; routing ${tasks.length}`,
  );
  const index = new RiverIndex(global.finish.rivers, {
    height: global.height,
    radius: R,
    lakeDepth: global.finish.drainage.lakeDepth,
    channels: global.finish.channels,
  });
  const synth = new TileSynthesizer(global.grid, {
    seed: params.seed,
    reliefScale: params.reliefScale,
    radius: R,
    biome: global.finish.biome,
    lakeDepth: global.finish.drainage.lakeDepth,
    height: global.height,
    forest: global.finish.forest,
    treeline: global.finish.treeline,
    windEast: world.maps.windEast,
    windNorth: world.maps.windNorth,
    lithology: global.finish.lithology,
    geology: global.geology,
    province: global.finish.province,
    basinCell: global.finish.drainage.basinCell,
    basinLevel: global.finish.drainage.basinLevel,
    index,
    settlements: tileSettlements(built.graph.settlements),
  });
  const field = groundField(params.seed, R);
  const foot = new Tally();
  const trail = new Tally();
  const routed: AlignedLink[] = [];
  const spots: {
    lat: number;
    lon: number;
    cls: string;
    km: number;
    crossings: number;
    relief: number;
  }[] = [];
  const tAll = performance.now();
  let last = 0;
  await buildAlignments({
    tasks,
    radius: R,
    workers: 1,
    synthesize: async (keys) =>
      (await synth.generate(keys)).map((t) => ({
        height: t.height,
        cover: groundCover(t.material),
      })),
    rivers: (keys) => taskRivers(index, keys, R),
    run: async (task, tiles, riversNear) => {
      const t0 = performance.now();
      const ground = tileHeightSampler(new Map(tiles));
      const plan = planLink(
        task,
        {
          height: ground.height,
          cover: ground.cover,
          rivers: riversNear ?? undefined,
          field,
          seed: params.seed,
        },
        R,
      );
      const planMs = performance.now() - t0;
      const t1 = performance.now();
      const link = pathLink(plan, R);
      (task.cls === 'footpath' ? foot : trail).add(link, planMs, performance.now() - t1);
      routed.push(link);
      const o = ((link.points.length / 3) >> 1) * 3;
      const lat = (Math.asin(link.points[o + 1]!) / Math.PI) * 180;
      const lon = (Math.atan2(link.points[o]!, link.points[o + 2]!) / Math.PI) * 180;
      let lo = Infinity;
      let hi = -Infinity;
      for (let q = 0; q < link.points.length / 3; q++) {
        lo = Math.min(lo, plan.ground[q]!);
        hi = Math.max(hi, plan.ground[q]!);
      }
      spots.push({
        lat,
        lon,
        cls: task.cls,
        km: link.length / 1000,
        crossings: link.crossings.length / 10,
        relief: hi - lo,
      });
      return link;
    },
    onProgress: (f, done, total) => {
      if (f - last >= 0.05 || done === total) {
        last = f;
        console.log(`${(f * 100).toFixed(0)}% (${done}/${total} links)`);
      }
    },
  });
  console.log(
    `routed ${tasks.length} links in ${((performance.now() - tAll) / 1000).toFixed(1)} s, tiles included`,
  );
  for (const [name, tally, allKm, allLinks] of [
    ['footpath', foot, totals.footpathKm, footLinks],
    ['game trail', trail, totals.trailKm, built.graph.paths.count - footLinks],
  ] as const)
    if (tally.links) for (const row of tally.report(name, allKm, allLinks)) console.log(row);
  if (!near)
    for (const s of [...spots].sort((a, b) => b.relief - a.relief))
      console.log(
        `spot ${s.lat.toFixed(2)}, ${s.lon.toFixed(2)}: ${s.cls} ${s.km.toFixed(1)} km, ${s.crossings} crossings, relief ${s.relief.toFixed(0)} m`,
      );
  if (near) {
    const [lat, lon] = near;
    const halfKm = Number(env.KM ?? 8);
    const c = latLonToDirection(lat * DEG, lon * DEG);
    const e = new Vec3d(0, 1, 0).cross(c).normalize();
    const n = c.clone().cross(e).normalize();
    // The crop's ground: the level-5 tiles under it, the router's own relief.
    const keys = new Map<string, ReturnType<typeof tileForDirection>>();
    for (let x = -(halfKm + 12); x <= halfKm + 12; x += 2)
      for (let y = -(halfKm + 12); y <= halfKm + 12; y += 2) {
        const sx = (x * 1000) / R;
        const sy = (y * 1000) / R;
        const d = new Vec3d(
          c.x + e.x * sx + n.x * sy,
          c.y + e.y * sx + n.y * sy,
          c.z + e.z * sx + n.z * sy,
        ).normalize();
        const k = tileForDirection(d, ALIGN_LEVEL);
        keys.set(tileKeyString(k), k);
      }
    const tiles = await synth.generate([...keys.values()]);
    const ground = tileHeightSampler(
      new Map(
        tiles.map(
          (t) =>
            [tileKeyString(t.key), { height: t.height, cover: groundCover(t.material) }] as const,
        ),
      ),
    );
    drawCrop({
      lat,
      lon,
      halfKm,
      px: Number(env.PX ?? 2048),
      out: env.OUT ?? 'tools/out',
      seed,
      height: ground.height,
      cover: ground.cover,
      index,
      roads: built.graph.roads,
      tracks: built.graph.tracks,
      paths: built.graph.paths,
      routed,
      settlements: built.graph.settlements,
      millPoints: built.graph.mills.points,
      radius: R,
    });
  }
});
