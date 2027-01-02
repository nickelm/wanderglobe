/**
 * Roads that run in a river: how many, where, and how deep they stand in its water.
 *
 *   ALIGNMENTS=<record> npx vitest run --config vitest.tools.config.ts tools/roadsInRivers.preview.ts
 *
 * From a saved alignment record (`SAVE=` of tools/alignment.preview.ts) and the world's rivers it
 * walks every road a few meters at a time and lists the stretches that no bridge carries
 * - **in the channel**: the road's middle between the water's edges;
 * - **bed in the channel**: an edge of the road's bed past the water's edge;
 * and, with `GROUND=1`, which reads the drawn ground with the roads' and the rivers' edits in it
 * through the edits' CPU twin,
 * - **under water**: the drawn ground at the road's middle below the river's level.
 * The first two are geometry alone and take seconds; the last makes a data tile on the GPU for every
 * 12 km of road near a river.
 *
 * Env: SEED (1983), GIVEN (the history's record, as in tools/previewWorld.ts), GRES,
 * ALIGNMENTS=path (several by commas: parts of one world's roads), LEAST (10: the shortest stretch
 * counted, m), STEP (2, m), GROUND=1, PATHS=1 (footpaths, trails and tracks too; what they wade at a
 * crossing in the record is not counted), STREAMS=1 (with GROUND, the small streams count too),
 * LAKES=1 (with GROUND, a road on the ground under a lake's or a pond's level counts as well; reads
 * every road's tiles), NEAR=lat,lon,km or #settlement,km (the roads there alone), ROWS (40: the
 * stretches printed of each kind), OUT=path (all of them as JSON), AT=lat,lon,m or #settlement,m (the
 * ground across and along the nearest road, every EVERY (4) m for that far either way, instead of
 * the count).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { deserialize } from 'node:v8';
import { it } from 'vitest';
import { latLonToDirection } from '../src/core/coords';
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { terrainEditsFor } from '../src/world/edits';
import { TileSynthesizer, tileSettlements } from '../src/world/gpu/tileSynth';
import {
  ALIGNMENT_VERSION,
  alignmentCorridors,
  joinAlignments,
  mouthTerraform,
} from '../src/world/networks/alignments';
import type { Alignments } from '../src/world/networks/alignments';
import { CLASS_KEYS, CROSSING_FIELDS } from '../src/world/networks/link';
import { boreHolds, tunnelRecords } from '../src/world/networks/tunnels';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { BROOK_FIELDS } from '../src/world/riverIndex';
import type { RiverIndex } from '../src/world/riverIndex';
import { damWalls } from '../src/world/water/damWalls';
import {
  CHANNEL_TYPE_NAMES,
  channelTypeOf,
  EX,
  EX_FLAGS,
  EXTRA_FIELDS,
} from '../src/world/water/types';
import type { WaterIndex } from '../src/world/water/waterIndex';
import { riverTerrain } from '../src/world/water/worldRivers';
import { buildWorld } from '../src/world/worldBuild';
import { testGpu } from '../tests/gpu/device';
import { EditsTwin } from './editsTwin';
import { keptGround } from './keptGround';
import { raiseForms } from './previewForms';
import { previewGiven, previewWorld } from './previewWorld';
import { bedHalf, isRoad, RIVER_LOOK, RiverLook, riverRuns, roadPoints } from './roadRiverRuns';
import type { RiverRun, RoadPoint } from './roadRiverRuns';

const env = process.env;
const STEP = Number(env.STEP ?? 2);
const LEAST = Number(env.LEAST ?? 10);

const latLon = (p: Readonly<Vec3d>): string =>
  `${(Math.asin(p.y) / DEG).toFixed(6)},${(Math.atan2(p.x, p.z) / DEG).toFixed(6)}`;
const km = (m: number): string => (m / 1000).toFixed(2);
const mean = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0) / (xs.length || 1);

async function riverWorld(seed: number) {
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed }, { given: previewGiven });
  const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
  const n = Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION);
  const { world, global } = await previewWorld(gpu, params, COARSE_RESOLUTION, n, built.graph);
  const f = global.finish;
  const settlements = tileSettlements(built.graph.settlements);
  // As tools/alignment.preview.ts makes them, so that the rivers are those the roads were laid by.
  const make = (index: RiverIndex, water: 'planned' | undefined) =>
    new TileSynthesizer(global.grid, {
      water,
      seed: params.seed,
      reliefScale: params.reliefScale,
      radius: params.radius,
      biome: f.biome,
      lakeDepth: f.drainage.lakeDepth,
      height: global.height,
      forest: f.forest,
      treeline: f.treeline,
      windEast: world.maps.windEast,
      windNorth: world.maps.windNorth,
      lithology: f.lithology,
      geology: global.geology,
      province: f.province,
      basinCell: f.drainage.basinCell,
      basinLevel: f.drainage.basinLevel,
      index,
      settlements,
    });
  const terrain = await riverTerrain(global, params, make, {
    settlements,
    ...keptGround(params.seed, global.n),
  });
  await raiseForms({ params, global, graph: built.graph, ...terrain });
  return { params, global, graph: built.graph, water: terrain.water!, synth: terrain.synth };
}

/** What a stretch's river is: its form, width, flood and whether it is dry. */
function riverOf(water: WaterIndex, p: RoadPoint) {
  const e = water.source.extra;
  const o = p.id * EXTRA_FIELDS;
  const word = e[o + EX.type]!;
  return {
    form: CHANNEL_TYPE_NAMES[channelTypeOf(word)]!,
    dry: (word & EX_FLAGS.dry) !== 0,
    drowned: (word & EX_FLAGS.drowned) !== 0,
    flood: e[o + EX.flood]!,
    depth: e[o + EX.depthA]!,
  };
}

interface Row {
  kind: string;
  link: number;
  line: number;
  cls: string;
  at: string;
  length: number;
  width: number;
  form: string;
  flood: number;
  /** |sin| between the road and the river, and the design over the water, as means. */
  sin: number;
  over: number;
  /** Meters to the nearest crossing in the record (−1: the link has none). */
  crossing: number;
  across: boolean;
  /** The deepest the road stands under the water (m), with GROUND. */
  depth?: number;
}

it('finds the roads that run in a river', { timeout: 7_200_000 }, async () => {
  const seed = Number(env.SEED ?? 1983);
  if (!env.ALIGNMENTS) throw new Error('ALIGNMENTS names the roads (SAVE= of alignment.preview)');
  const al = env.ALIGNMENTS.split(',')
    .map((f) => deserialize(readFileSync(f)) as Alignments)
    .reduce(joinAlignments);
  if (al.version !== ALIGNMENT_VERSION) throw new Error(`a record of version ${al.version}`);
  const { params, global, graph, water, synth } = await riverWorld(seed);
  const R = params.radius;
  /** "lat,lon,x" or "#settlement,x" as a direction and x. */
  const place = (text: string): [Vec3d, number] => {
    const v = text.split(',');
    if (!v[0]!.startsWith('#'))
      return [latLonToDirection(Number(v[0]) * DEG, Number(v[1]) * DEG), Number(v[2])];
    const o = 3 * Number(v[0]!.slice(1));
    const { points, names } = graph.settlements;
    const at = new Vec3d(points[o]!, points[o + 1]!, points[o + 2]!);
    console.log(`settlement ${o / 3}: ${names[o / 3]} at ${latLon(at)}`);
    return [at, Number(v[1])];
  };
  const look = new RiverLook(water, R);
  const edits = terrainEditsFor({
    radius: R,
    channels: water,
    corridors: alignmentCorridors(al, params.seed, global.geology ?? null),
    mouths: mouthTerraform(al),
    bores: boreHolds(tunnelRecords(al)),
    operators: damWalls(water.places, R),
  });
  const twinOf = (): EditsTwin => new EditsTwin(synth, edits, params);
  if (env.AT) return profileAt(al, look, water, twinOf, place(env.AT));
  const area = env.NEAR ? place(env.NEAR) : null;

  const t0 = performance.now();
  const rows: Row[] = [];
  let links = 0;
  let meters = 0;
  let tiles = 0;
  let fits = 0;
  const near = { roads: 0, samples: 0 };
  const walked: { k: number; points: RoadPoint[] }[] = [];
  for (let k = 0; k < al.count; k++) {
    if (env.PATHS !== '1' && !isRoad(al, k)) continue;
    let points = roadPoints(al, k, look, STEP);
    if (area) points = points.filter((p) => p.dir.distanceTo(area[0]) * R < area[1] * 1000);
    if (points.length < 2) continue;
    links++;
    meters += points[points.length - 1]!.s - points[0]!.s;
    walked.push({ k, points });
    const half = bedHalf(al, k);
    const crossings = [...al.crossingLink.keys()].filter((c) => al.crossingLink[c] === k);
    // A path wades where its record says so; a road has a bridge at every crossing it knows.
    const waded = (p: RoadPoint): boolean =>
      !isRoad(al, k) &&
      crossings.some(
        (c) =>
          Math.abs(al.crossings[c * CROSSING_FIELDS]! - p.s) <
          0.5 * al.crossings[c * CROSSING_FIELDS + 6]!,
      );
    const wet = (p: RoadPoint): boolean => {
      if (p.id < 0) return false;
      const { dry, drowned } = riverOf(water, p);
      return !dry && !drowned;
    };
    const open = (p: RoadPoint): boolean => !p.carried && !waded(p) && wet(p);
    const note = (kind: string, run: RiverRun, depth?: number) =>
      rows.push(rowOf(al, water, kind, run, depth));
    for (const run of riverRuns(al, k, points, (p) => open(p) && p.edge < 0, LEAST))
      note('in the channel', run);
    for (const run of riverRuns(al, k, points, (p) => open(p) && p.edge < half, LEAST))
      note('bed in the channel', run);
  }
  // The drawn ground, a few roads at a time: a twin keeps every tile it has read.
  for (let from = 0; env.GROUND === '1' && from < walked.length; from += 24) {
    const twin = twinOf();
    const part = walked.slice(from, from + 24);
    const all = env.STREAMS === '1' || env.LAKES === '1';
    const wanted = (p: RoadPoint): boolean => !p.carried && (all || p.id >= 0);
    await twin.load(part.flatMap(({ points }) => points.filter(wanted).map((p) => p.dir)));
    tiles += twin.tiles;
    for (const { k, points } of part) {
      if (points.some(wanted)) near.roads++;
      const lake = new Float64Array(points.length).fill(-Infinity);
      const depth = points.map((p, i) => {
        if (!wanted(p)) return -Infinity;
        near.samples++;
        const h = twin.final(p.dir);
        if (Math.abs(h - p.design) < 0.3) fits++;
        const level = twin.river;
        lake[i] = twin.lake(p.dir) - h;
        return level - h;
      });
      const river = (i: number) => points[i]!.edge < RIVER_LOOK;
      const runs = (kind: string, is: (i: number) => boolean, deep: ArrayLike<number> = depth) => {
        for (const run of riverRuns(al, k, points, (_, i) => deep[i]! > 0.05 && is(i), LEAST)) {
          const first = points.indexOf(run.points[0]!);
          note(kind, run, Math.max(...run.points.map((_, i) => deep[first + i]!)));
        }
      };
      const note = (kind: string, run: RiverRun, deep: number) =>
        rows.push(rowOf(al, water, kind, run, deep));
      runs('under water', river);
      if (env.STREAMS === '1') runs('under a stream', (i) => !river(i));
      if (env.LAKES === '1') runs('in a lake or pond', () => true, lake);
    }
    if (env.STREAMS === '1') water.trimStreams(200_000);
  }
  const took = (performance.now() - t0) / 1000;
  console.log(
    `seed ${seed}: ${links} links, ${km(meters)} km, every ${STEP} m in ${took.toFixed(1)} s` +
      (env.GROUND === '1'
        ? `; ${tiles} data tiles, ${near.roads} links near a river, ` +
          `${((100 * fits) / near.samples).toFixed(0)}% of ${near.samples} points within 0.3 m of the design`
        : ''),
  );
  const kinds = [
    'in the channel',
    'bed in the channel',
    'under water',
    'under a stream',
    'in a lake or pond',
  ];
  for (const kind of kinds) {
    const of = rows.filter((r) => r.kind === kind);
    if (of.length === 0) continue;
    const sum = (rs: Row[]) => km(rs.reduce((a, r) => a + r.length, 0));
    const part = (name: string, is: (r: Row) => boolean) => {
      const rs = of.filter(is);
      return `${name} ${rs.length} (${sum(rs)} km)`;
    };
    console.log(
      `${kind}, over ${LEAST} m: ${of.length} stretches on ${new Set(of.map((r) => r.link)).size} ` +
        `links, ${sum(of)} km, the longest ${Math.max(...of.map((r) => r.length)).toFixed(0)} m; ` +
        [
          part(
            'beside a recorded crossing (within 100 m)',
            (r) => r.crossing >= 0 && r.crossing < 100,
          ),
          part(
            'from bank to bank elsewhere',
            (r) => !(r.crossing >= 0 && r.crossing < 100) && r.across,
          ),
          part('back to the same bank', (r) => !(r.crossing >= 0 && r.crossing < 100) && !r.across),
        ].join(', ') +
        '; by class ' +
        [...new Set(of.map((r) => r.cls))].map((c) => part(c, (r) => r.cls === c)).join(', '),
    );
  }
  const most = Number(env.ROWS ?? 40);
  for (const kind of kinds)
    for (const r of rows
      .filter((x) => x.kind === kind)
      .sort((a, b) => b.length - a.length)
      .slice(0, most))
      console.log(
        `  ${kind}: link ${r.link} road ${r.line} (${r.cls}) ${r.length.toFixed(0)} m at ${r.at}; ` +
          (Number.isFinite(r.over)
            ? `${r.form} ${r.width.toFixed(0)} m wide, flood ${r.flood.toFixed(0)} m³/s, ` +
              `|sin| ${r.sin.toFixed(2)}, design ${r.over >= 0 ? '+' : ''}${r.over.toFixed(1)} m over the water`
            : r.form) +
          (r.depth === undefined ? '' : `, ${r.depth.toFixed(1)} m deep`) +
          `; ${r.crossing < 0 ? 'no crossing on the link' : `crossing ${r.crossing.toFixed(0)} m off`}` +
          `${r.across ? ', from bank to bank' : ''}`,
      );
  if (env.OUT) writeFileSync(env.OUT, JSON.stringify(rows, null, 1));
});

function rowOf(
  al: Alignments,
  water: WaterIndex,
  kind: string,
  run: RiverRun,
  depth?: number,
): Row {
  const mid = run.points[run.points.length >> 1]!;
  const of = mid.id >= 0 ? riverOf(water, mid) : { form: 'stream or pond', flood: 0 };
  return {
    kind,
    link: run.link,
    line: al.line[run.link]!,
    cls: CLASS_KEYS[al.cls[al.offsets[run.link]!]!] ?? 'unrouted',
    at: latLon(mid.dir),
    length: run.to - run.from,
    width: mid.width,
    form: of.form,
    flood: of.flood,
    sin: mean(run.points.map((p) => p.sin)),
    over: mean(run.points.map((p) => p.design - p.level)),
    crossing: Number.isFinite(run.crossing) ? run.crossing : -1,
    across: run.across,
    ...(depth === undefined ? {} : { depth }),
  };
}

/** The ground along the road nearest AT, and across it at the nearest point. */
async function profileAt(
  al: Alignments,
  look: RiverLook,
  water: WaterIndex,
  twinOf: () => EditsTwin,
  [at, reach]: [Vec3d, number],
): Promise<void> {
  const R = look.radius;
  let found: { k: number; points: RoadPoint[]; i: number } | null = null;
  let d = Infinity;
  for (let k = 0; k < al.count; k++) {
    if (env.PATHS !== '1' && !isRoad(al, k)) continue;
    const points = roadPoints(al, k, look, STEP);
    for (let i = 0; i < points.length; i++) {
      const far = points[i]!.dir.distanceTo(at) * R;
      if (far >= d) continue;
      d = far;
      found = { k, points, i };
    }
  }
  if (!found) throw new Error('no road in the record');
  const { k, points, i } = found;
  const twin = twinOf();
  const mid = points[i]!;
  const part = points.filter((p) => Math.abs(p.s - mid.s) <= reach);
  await twin.load([...part.map((p) => p.dir), at]);
  const near = mid.id >= 0 ? riverOf(water, mid) : null;
  const half = bedHalf(al, k);
  console.log(
    `link ${k} of the record, road ${al.line[k]} (${CLASS_KEYS[al.cls[al.offsets[k]!]!]}), ` +
      `${km(points[points.length - 1]!.s)} km from ${latLon(points[0]!.dir)} to ` +
      `${latLon(points[points.length - 1]!.dir)}; ${d.toFixed(1)} m from AT, at s ${mid.s.toFixed(0)}; ` +
      `bed ${2 * half} m wide`,
  );
  al.crossingLink.forEach((l, c) => {
    if (l !== k) return;
    const v = al.crossings.subarray(c * CROSSING_FIELDS, (c + 1) * CROSSING_FIELDS);
    console.log(
      `  crossing in the record at s ${v[0]!.toFixed(0)}: segment ${v[4]}, ${v[5]!.toFixed(0)} m wide, ` +
        `span ${v[6]!.toFixed(0)} m, deck ${v[7]!.toFixed(1)} m, |sin| ${v[8]!.toFixed(2)}`,
    );
  });
  if (near)
    console.log(
      `river: segment ${mid.id}, ${near.form}, ${mid.width.toFixed(1)} m wide, ${near.depth.toFixed(1)} m ` +
        `deep, flood ${near.flood.toFixed(0)} m³/s${near.dry ? ', dry' : ''}`,
    );
  // The small streams beside it: how far each piece's ends stand from AT's point, and their levels.
  const brooks = water.source.brooks(mid.dir, 90, R);
  for (let o = 0; o < brooks.length; o += BROOK_FIELDS) {
    const b = brooks.subarray(o, o + BROOK_FIELDS);
    const end = (q: number) => new Vec3d(b[q]!, b[q + 1]!, b[q + 2]!);
    const off = [end(0), end(3)].map((e) => (e.distanceTo(mid.dir) * R).toFixed(0));
    console.log(
      `  brook ${b[6]!.toFixed(1)} m wide: ${latLon(end(0))} (${off[0]} m off, level ${b[7]!.toFixed(2)}) ` +
        `to ${latLon(end(3))} (${off[1]} m off, level ${b[8]!.toFixed(2)})`,
    );
  }
  console.log(
    '| s (m) | lat,lon | to the river (m) | past its edge (m) | |sin| | segment | stored ground | carved ground | design | drawn ground | water | road − water | lake | carried |',
  );
  console.log(
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  );
  const every = Number(env.EVERY ?? 4);
  let next = -Infinity;
  for (const p of part) {
    if (p.s < next) continue;
    next = p.s + every - 1e-6;
    const base = twin.base(p.dir);
    const carved = twin.edits.carved(p.dir, base);
    const h = twin.final(p.dir);
    const w = twin.river;
    const lake = twin.lake(p.dir);
    console.log(
      `| ${(p.s - mid.s).toFixed(0)} | ${latLon(p.dir)} | ${p.line.toFixed(1)} | ${p.edge.toFixed(1)} | ` +
        `${p.sin.toFixed(2)} | ${p.id} | ${p.ground.toFixed(2)} | ${carved.toFixed(2)} | ${p.design.toFixed(2)} | ` +
        `${h.toFixed(2)} | ${w > -1e9 ? w.toFixed(2) : '—'} | ${w > -1e9 ? (h - w).toFixed(2) : '—'} | ${lake > -1e9 ? lake.toFixed(2) : '—'} | ${p.carried ? 'yes' : ''} |`,
    );
  }
}
