/**
 * Lays out the terrain benchmark's path through a village, where a player spends the time: in by a
 * street from the settlement's edge, to a stand before the door of its inn (or its hall, shrine,
 * smithy or shop) and a full turn there, up a lane into the thickest of its houses and down
 * another, in the order that makes the way shortest, and out of its far side by its street and,
 * where that ends on a road, up to 100 m of the road beyond. It keeps to the ground the fields'
 * walls and hedges leave free round the settlement (its built-up radius and 25 m), since they know
 * nothing of a plan's streets.
 *
 *   GIVEN=<the world as its history settled it> ALIGNMENTS=<a record with the roads near it> \
 *   npx vitest run --config vitest.tools.config.ts tools/benchVillage.preview.ts --disable-console-intercept
 *
 * Env: `VILLAGE` a settlement's name (Freksolm) or its index; `AT=lat,lon` (degrees; 51.3231,113.8414,
 * the middle of Freksolm on generator 47): where no settlement bears the name, the one of its kind
 * nearest there is walked, and the tool says so; `NAME` the path's (village); `SEED` (1983); `OUT`
 * (tools/bench/paths); `HOUR` (11); `SPEED` (m/s, 5.5, a run); `PLAN` (tools/out/village/plan.json)
 * the plan walked, for a check without a GPU: its houses, doors, solids, water, streets and walking
 * net, the frame that turns its meters into latitude and longitude, the way and its measure; `SITE`
 * a folder: the settlement with its ground is kept there (`<index>.json` and `.bin` as
 * tools/grownSites.ts records it, and `<index>.from.json`, what it was read from, which only this
 * tool writes), and a later run lays the way from that record without a world or a GPU;
 * `TERRACES=0` leaves the terraced fields out, which the app does not; `SCALE` the drawing's pixels
 * a meter (2); `UNCHECKED=1` lays a way on a plan the app does not grow (below).
 *
 * The plan must be the one the app grows, so the world needs the roads the app lays near the
 * settlement: a plan reads the laid lines of the roads within its reach and the ground their
 * corridors cut (not the footpaths, game trails and tracks, which cut none), and a corridor's
 * surface is drawn from its link's number and from its points' place in the record. `ALIGNMENTS` is
 * therefore the app's record up to the last road whose search band reaches the settlement: a
 * record of tools/alignment.preview.ts with `GIVEN`, `LIMIT=<that link's number + 1>` and `SAVE`,
 * without `NEAR` (for Freksolm road 408, link 456 of 674: `LIMIT=457`, some seven minutes on a
 * software GPU). The record says what it was made from in the note the alignment tool writes
 * beside it (tools/recordFrom.ts): the tool lays nothing on a record of another generator, seed,
 * history, water plan or cut, on one laid with other switches than the app's, on one without the
 * note, or on one that lacks a road the plan reads, and names what is wrong. A kept `SITE` is held
 * to the run the same way: its generator, and the seed, the history and the record the run names.
 *
 * The way keeps to the walking net's links along its streets (`GrownDetail.walk`; no alley, steps,
 * bridge or door way) that keep clear of everything solid the plan records, as the app's bodies
 * meet it, and of the eaves (tools/villageWay.ts, `MARGIN`). Its corners are arcs, as wide as the
 * streets leave clear and walked the slower the narrower, so that the direction the eye moves in
 * turns evenly. Every key has a heading: the eye looks where the way goes, turned over two
 * seconds, and turns in place where the way turns back. The path is then sampled as a runner
 * flies it, 60 times a second, and is written only if its heading never steps, the direction it
 * moves in never swings (`FLOWN`) and it keeps the least margins; the way is drawn into
 * `tools/out/bench-<name>-way.png`: the solids gray, eaves light, props brown, trunks green, water
 * blue, the walked streets pale, the way green to red by its gap to a house's walls, a tick where
 * the eye looks every two seconds, and the stops as squares.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { it } from 'vitest';
import { latLonToDirection } from '../src/core/coords';
import { normalizeSeed } from '../src/core/rng';
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import type { BenchPath } from '../src/dev/bench/path';
import { FIELD_BOUNDARY } from '../src/world/farmland/boundaries';
import { builtUpRadius } from '../src/world/graph/urban';
import { alignedPoint } from '../src/world/networks/alignments';
import type { Alignments } from '../src/world/networks/alignments';
import { bandForTask, NETWORK } from '../src/world/networks/link';
import { linkTasks } from '../src/world/networks/tasks';
import { DEFAULT_GLOBAL_RESOLUTION } from '../src/world/params';
import { SettlementFrame } from '../src/world/settlements/frame';
import { settlementReach } from '../src/world/settlements/fromGraph';
import { growSettlement } from '../src/world/settlements/grown';
import { tierOf } from '../src/world/settlements/tiers';
import { WATER_VERSION } from '../src/world/water/types';
import { GENERATOR_VERSION } from '../src/world/worldStore';
import { testGpu } from '../tests/gpu/device';
import { loadSite, readSite, sitePack, siteWorld, writeSite } from './grownSites';
import type { GrownSite, SiteWorld } from './grownSites';
import { encodePng } from './png';
import { previewGivenDigest } from './previewWorld';
import { recordFaults } from './recordFrom';
import {
  benchKeys,
  EYE,
  FLOWN,
  groundOf,
  layWay,
  MARGIN,
  measureWay,
  PACE,
  planDigest,
  planSolids,
  SOLID_KINDS,
  SolidIndex,
  streetNet,
  WAY,
  wayKeys,
} from './villageWay';
import type { WaySolid } from './villageWay';

const env = process.env;

/** What a kept site was read from. */
interface SiteFrom {
  /** 2: with the seed, the history's digest, the terraces and the record's size and date. */
  notes?: number;
  generatorVersion: number;
  seed?: string;
  /** The digest of the history that settled the world, or null: the engine's own towns (a boolean before notes 2). */
  given: string | boolean | null;
  terraces?: boolean;
  /** The record of aligned links, its size and when it was written. */
  alignments: string | null;
  record?: RecordFile | null;
  /** The record's roads that reach the settlement: link, line, points. */
  roads: { link: number; line: number; points: number }[];
  /** Why its plan is not the app's, each a clause (`UNCHECKED=1`). */
  lacking: string[];
  /** Why it is not the settlement asked for by name, where it is not. */
  instead?: string;
}

interface RecordFile {
  bytes: number;
  modified: string;
}

const recordFile = (file: string | undefined): RecordFile | null => {
  if (!file || !existsSync(file)) return null;
  const stat = statSync(file);
  return { bytes: stat.size, modified: stat.mtime.toISOString() };
};

/** A link's ends may lie so far from its road's in the graph (m) and still be that road. */
const ENDS_APART = 50;

/**
 * The roads whose search band can reach settlement `index`, so that its plan may read their laid
 * line or the ground their corridor cuts, and why the record is not the app's for them: each must
 * be there at its own number, ending where the graph's road ends, with every road before it, since
 * a corridor's surface is drawn from its link's number and from where its points lie in the record
 * (`alignmentCorridors`: `roadOrganic`, `roadSection`); and the record must say that it was made of
 * this world as the app lays it (tools/recordFrom.ts).
 */
function roadsOf(
  w: SiteWorld,
  index: number,
  file: string | undefined,
): Pick<SiteFrom, 'roads' | 'lacking'> {
  const R = w.params.radius;
  const sp = w.built.graph.settlements.points;
  const frame = new SettlementFrame([sp[index * 3]!, sp[index * 3 + 1]!, sp[index * 3 + 2]!], R);
  const reach = settlementReach(w.settlements, index);
  const al: Alignments | null = w.alignments;
  const roads: SiteFrom['roads'] = [];
  const lacking: string[] = [];
  const tasks = linkTasks(w.built.graph, R);
  const holds = (t: { id: number; line: number }): boolean =>
    al !== null &&
    t.id < al.count &&
    al.network[t.id] === NETWORK.Road &&
    al.line[t.id] === t.line &&
    al.offsets[t.id + 1]! > al.offsets[t.id]!;
  /** How far link `t.id`'s ends lie from the first and last anchors of its road (m), the farther. */
  const endsApart = (t: { id: number; anchors: Float64Array }): number => {
    const a = t.anchors;
    const off = (point: number, q: number): number => {
      const p = alignedPoint(al!, t.id, point);
      return Math.acos(Math.min(1, p.x * a[q]! + p.y * a[q + 1]! + p.z * a[q + 2]!)) * R;
    };
    return Math.max(off(al!.offsets[t.id]!, 0), off(al!.offsets[t.id + 1]! - 1, a.length - 3));
  };
  for (const t of tasks) {
    const a = t.anchors;
    let reaches = false;
    for (let q = 0; q + 5 < a.length && !reaches; q += 3) {
      const near = (i: number): boolean =>
        a[i]! * frame.cx + a[i + 1]! * frame.cy + a[i + 2]! * frame.cz > 0.5;
      if (!near(q) || !near(q + 3)) continue;
      const [px, py] = frame.toPlane(a[q]!, a[q + 1]!, a[q + 2]!);
      const [rx, ry] = frame.toPlane(a[q + 3]!, a[q + 4]!, a[q + 5]!);
      const chord = Math.hypot(rx - px, ry - py);
      const u = Math.min(1, Math.max(0, -(px * (rx - px) + py * (ry - py)) / (chord * chord)));
      reaches = Math.hypot(px + u * (rx - px), py + u * (ry - py)) <= bandForTask(t, chord) + reach;
    }
    if (!reaches) continue;
    const before = tasks.slice(0, t.id).filter((q) => !holds(q)).length;
    if (!holds(t) || before > 0) {
      lacking.push(
        'the record lacks ' +
          (holds(t) ? '' : `road ${t.line} as link ${t.id}`) +
          (holds(t) || before === 0 ? '' : ' and ') +
          (before === 0 ? '' : `${before} of the ${t.id} roads before link ${t.id}`) +
          ` (LIMIT=${t.id + 1})`,
      );
      continue;
    }
    const apart = endsApart(t);
    if (apart > ENDS_APART)
      lacking.push(
        `the record's link ${t.id} ends ${apart.toFixed(0)} m from where road ${t.line} of this world ends`,
      );
    else
      roads.push({ link: t.id, line: t.line, points: al!.offsets[t.id + 1]! - al!.offsets[t.id]! });
  }
  if (al && file) {
    const water = al.water ?? 0;
    if (water !== WATER_VERSION)
      lacking.push(`the record crosses the rivers of water version ${water}, not ${WATER_VERSION}`);
    lacking.push(
      ...recordFaults(file, {
        seed: String(w.params.seed),
        globalResolution: DEFAULT_GLOBAL_RESOLUTION,
        water: WATER_VERSION,
      }).map((f) => `the record ${f}`),
    );
  }
  return { roads, lacking: [...new Set(lacking)] };
}

/** The settlement asked for, with its ground: from the folder `SITE` where it is kept, else from the world. */
async function siteAsked(): Promise<{ site: GrownSite; from: SiteFrom }> {
  const village = env.VILLAGE ?? 'Freksolm';
  const dir = env.SITE;
  const unchecked = env.UNCHECKED === '1';
  if (dir && existsSync(dir)) {
    const kept = readdirSync(dir)
      .filter((f) => /^\d+\.json$/.test(f))
      .map((f) => Number(f.slice(0, -5)))
      .find((i) => {
        if (String(i) === village) return true;
        const head = JSON.parse(readFileSync(join(dir, `${i}.json`), 'utf8')) as GrownSite;
        return head.input.name === village;
      });
    if (kept !== undefined) {
      const note = join(dir, `${kept}.from.json`);
      if (!existsSync(note))
        throw new Error(
          `${dir}/${kept} has no ${kept}.from.json, which says what the settlement was read from: ` +
            'SITE takes a folder this tool wrote, not one of tools/grownSites.ts alone',
        );
      const from = JSON.parse(readFileSync(note, 'utf8')) as SiteFrom;
      if (from.generatorVersion !== GENERATOR_VERSION)
        throw new Error(
          `${dir}/${kept} was kept on generator ${from.generatorVersion}, not ${GENERATOR_VERSION}`,
        );
      // What the run names must be what the site was kept from.
      const history = (d: string | boolean | null): string =>
        d ? `the history ${d}` : 'no history';
      const named = recordFile(env.ALIGNMENTS);
      const unlike = [
        ...(from.notes === 2
          ? []
          : [
              'it was kept by an earlier version of this tool, without its seed, history, terraces and record',
            ]),
        ...(env.SEED !== undefined &&
        from.seed !== undefined &&
        String(normalizeSeed(env.SEED)) !== from.seed
          ? [`it is of seed ${from.seed}, and SEED is ${env.SEED}`]
          : []),
        ...(previewGivenDigest !== undefined &&
        from.notes === 2 &&
        from.given !== previewGivenDigest
          ? [
              `it was kept with ${history(from.given)}, and GIVEN names ${history(previewGivenDigest)}`,
            ]
          : []),
        ...(env.TERRACES === '0' && from.terraces !== false
          ? ['it was kept with the terraced fields, and TERRACES=0 asks for none']
          : []),
        ...(env.ALIGNMENTS !== undefined &&
        from.notes === 2 &&
        (named?.bytes !== from.record?.bytes || named?.modified !== from.record?.modified)
          ? [
              `it was kept from ${from.alignments ?? 'no record'}` +
                (from.record
                  ? ` of ${from.record.bytes} bytes, written ${from.record.modified}`
                  : '') +
                `, and ALIGNMENTS names ${env.ALIGNMENTS}` +
                (named
                  ? ` of ${named.bytes} bytes, written ${named.modified}`
                  : ', which is not there') +
                ': remove the settlement from the folder to read it anew',
            ]
          : []),
      ];
      const faults = [...from.lacking, ...unlike];
      if (faults.length > 0 && !unchecked)
        throw new Error(
          `${dir}/${kept} (kept from ${from.alignments ?? 'no record'}) does not hold the plan the app grows: ` +
            `${faults.join('; ')}. UNCHECKED=1 lays the way all the same`,
        );
      console.log(`site ${kept} from ${dir}, kept from ${from.alignments ?? 'no record'}`);
      return { site: loadSite(kept, dir), from: { ...from, lacking: faults } };
    }
  }
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  const terraces = env.TERRACES !== '0';
  const w = await siteWorld(gpu, {
    // As the alignment tool and the bench's runners name it, so the three share one kept world.
    seed: env.SEED ?? '1983',
    alignments: env.ALIGNMENTS,
    terraces,
  });
  const { names, points, population } = w.built.graph.settlements;
  let index = /^\d+$/.test(village) ? Number(village) : names.indexOf(village);
  let instead: string | undefined;
  if (index < 0) {
    // The name is gone with another generator or history: the village nearest where it stood.
    const [lat, lon] = (env.AT ?? '51.3231,113.8414').split(',').map(Number) as [number, number];
    const at = latLonToDirection(lat * DEG, lon * DEG);
    const kind = tierOf(212);
    let best = -1;
    let least = -Infinity;
    for (let i = 0; i < names.length; i++) {
      if (tierOf(population[i]!) !== kind) continue;
      const dot = points[i * 3]! * at.x + points[i * 3 + 1]! * at.y + points[i * 3 + 2]! * at.z;
      if (dot > least) [best, least] = [i, dot];
    }
    if (best < 0)
      throw new Error(`No settlement is called ${village}, and none of its kind is near`);
    index = best;
    instead =
      `no settlement is called ${village}: ${names[best]} (settlement ${best}), the village nearest ` +
      `${lat}°, ${lon}°, ${((Math.acos(Math.min(1, least)) * w.params.radius) / 1000).toFixed(1)} km from there`;
    console.log(instead);
  }
  const { roads, lacking } = roadsOf(w, index, env.ALIGNMENTS);
  if (!terraces) lacking.push('the world was opened without its terraced fields (TERRACES=0)');
  if (lacking.length > 0 && !unchecked)
    throw new Error(
      `The plan of ${names[index]} would not be the app's: ${lacking.join('; ')} ` +
        `(ALIGNMENTS=${env.ALIGNMENTS ?? ''}). Make the record with tools/alignment.preview.ts, the same ` +
        `GIVEN, that LIMIT and SAVE, without NEAR; UNCHECKED=1 lays the way all the same`,
    );
  const site = await readSite(w, index, true);
  if (gpu.errors.length > 0) throw new Error(gpu.errors.join('\n'));
  const from: SiteFrom = {
    notes: 2,
    generatorVersion: GENERATOR_VERSION,
    seed: String(w.params.seed),
    given: previewGivenDigest ?? null,
    terraces,
    alignments: env.ALIGNMENTS ?? null,
    record: recordFile(env.ALIGNMENTS),
    roads,
    lacking,
    ...(instead ? { instead } : {}),
  };
  console.log(
    `site ${index} ${names[index]} from the world: roads ` +
      (roads.map((r) => `${r.line} as link ${r.link} (${r.points} points)`).join(', ') || 'none') +
      (lacking.length ? `; UNCHECKED: ${lacking.join('; ')}` : ''),
  );
  if (dir) {
    writeSite(site, dir);
    writeFileSync(join(dir, `${site.index}.from.json`), JSON.stringify(from, null, 2) + '\n');
  }
  return { site, from };
}

/** What JSON cannot say of a solid without a base or a top. */
const finite = (_: string, v: unknown): unknown =>
  v === Infinity ? 1e9 : v === -Infinity ? -1e9 : v;
const r3 = (v: number): number => Math.round(v * 1000) / 1000;

it('lays out the village path', async () => {
  const { site, from } = await siteAsked();
  const index = site.index;
  const plan = growSettlement(site.input, site.patch, site.seed, sitePack(site.input));
  const { walk, houses, doors } = plan.grown;
  const digest = planDigest(plan);
  const frame = new SettlementFrame(plan.center, site.radius);
  const solids = planSolids(plan, site.patch, site.radius);
  const solidIndex = new SolidIndex(solids);
  const net = streetNet(plan, solidIndex);
  PACE.speed = Number(env.SPEED ?? PACE.speed);
  // The ground the fields' boundaries keep off (src/world/farmland/boundaries.ts, `townGround`).
  const within = builtUpRadius(site.input.population) + FIELD_BOUNDARY.townClear;
  const way = layWay(plan, solidIndex, net, {
    ...WAY,
    roads: (site.input.laid ?? site.input.arterials).map((a) => a.points),
    within,
  });
  const { keys: planKeys, door: doorSpan } = wayKeys(way, solidIndex);
  const keys = benchKeys(planKeys, frame);
  const house = houses[way.house]!;
  const name = env.NAME ?? 'village';
  const given = !!from.given;
  const a = (word: string): string => `${/^[aeiou]/.test(word) ? 'an' : 'a'} ${word}`;
  const path: BenchPath = {
    seed: String(site.seed),
    generatorVersion: GENERATOR_VERSION,
    ...(given ? { given: true } : {}),
    globalResolution: DEFAULT_GLOBAL_RESOLUTION,
    name,
    description: '',
    hour: Number(env.HOUR ?? 11),
    keys,
  };
  const m = measureWay(path, frame, solidIndex, walk.nodes, doorSpan);
  const deg = (rad: number): string => (rad / DEG).toFixed(1);
  let lanes = 0;
  const calls = way.order.map((what) =>
    what === 'door'
      ? `to a stand before the door of its ${house.type} and a full turn there`
      : lanes++ === 0
        ? 'up a lane into its thickest houses'
        : 'down another lane',
  );
  // The plan walked, for a check without a GPU.
  const c0 = new Vec3d(...frame.toSphere(0, 0)).normalize();
  path.description =
    `Through ${plan.name} (settlement ${index}, ${houses.length} houses, its middle at ` +
    `${(Math.asin(c0.y) / DEG).toFixed(4)}°, ${(Math.atan2(c0.x, c0.z) / DEG).toFixed(4)}°): ${m.length.toFixed(0)} m at ` +
    `up to ${PACE.speed} m/s by its streets: in from its edge, ${calls.join(', ')}, and out of its far side; ` +
    `the eye looks where the way goes, rounds the corners and turns in place where the way turns back ` +
    `(plan ${digest}, grown with ${from.roads.map((r) => `road ${r.line} as link ${r.link}`).join(', ') || 'no laid road'}` +
    `${from.lacking.length > 0 ? `; unchecked: ${from.lacking.join('; ')}` : ''})`;

  const dump = {
    about:
      'The plan the village path was laid on (tools/benchVillage.preview.ts). Meters in the ' +
      "settlement's frame, x east and y north; heights over the sea; angles in radians, a solid's " +
      'counterclockwise from east, a heading clockwise from north. A solid is a box (its length ' +
      'along `angle`) or, with `radius` over 0, a disc; 1e9 and -1e9 stand for no top and no base.',
    settlement: {
      index,
      name: plan.name,
      population: site.input.population,
      seed: String(site.seed),
      generatorVersion: GENERATOR_VERSION,
      given,
      pack: plan.grown.pack,
      lat: Math.asin(c0.y) / DEG,
      lon: Math.atan2(c0.x, c0.z) / DEG,
      ...(from.instead ? { instead: from.instead } : {}),
    },
    record: { alignments: from.alignments, roads: from.roads, lacking: from.lacking },
    digest,
    frame: {
      center: [frame.cx, frame.cy, frame.cz],
      east: frame.east,
      north: frame.north,
      radius: frame.radius,
      toSphere:
        'd = normalize(center + (x * east + y * north) / radius); lat = asin(d.y), lon = atan2(d.x, d.z)',
      toPlane: 'x = radius * (d . east) / (d . center), y = radius * (d . north) / (d . center)',
    },
    eye: EYE,
    within,
    flown: FLOWN,
    band: 'a solid counts where its top is 0.45 m or more over the feet and its base 2.5 m or less',
    margins: MARGIN,
    houses: houses.map((h, k) => ({
      index: k,
      id: h.id,
      type: h.type,
      state: h.state,
      x: r3(h.x),
      y: r3(h.y),
      angle: h.angle,
      halfLength: r3(h.halfLength),
      halfWidth: r3(h.halfWidth),
      wing: h.wing,
      floorZ: r3(h.floorZ),
      lowZ: r3(h.lowZ),
      ...(h.frontZ === undefined ? {} : { frontZ: r3(h.frontZ) }),
    })),
    doors,
    solids: solids.filter((s) => s.kind !== 'water'),
    softProps: plan.grown.props
      .filter((p) => !p.solid)
      .map((p) => ({ part: p.part, x: r3(p.x), y: r3(p.y), z: r3(p.z) })),
    water: {
      x0: site.patch.x0,
      y0: site.patch.y0,
      cell: site.patch.cell,
      nx: site.patch.nx,
      ny: site.patch.ny,
      rows: Array.from({ length: site.patch.ny }, (_, j) =>
        Array.from(site.patch.water.subarray(j * site.patch.nx, (j + 1) * site.patch.nx)).join(''),
      ),
      height: Array.from({ length: site.patch.ny }, (_, j) =>
        Array.from(
          site.patch.height.subarray(j * site.patch.nx, (j + 1) * site.patch.nx),
          (v) => Math.round(v * 100) / 100,
        ),
      ),
    },
    streets: plan.streets.map((s, k) => ({ ...plan.grown.streets[k]!, points: s.points })),
    roads: site.input.arterials.map((a) => a.points),
    walk: {
      nodes: Array.from(walk.nodes, r3),
      links: Array.from(walk.links),
      areas: walk.areas,
    },
    streetLinks: net.links,
    way,
    keys: planKeys,
    doorSpan,
    measure: m,
  };
  const planFile = env.PLAN ?? 'tools/out/village/plan.json';
  mkdirSync(dirname(planFile), { recursive: true });
  writeFileSync(planFile, JSON.stringify(dump, finite) + '\n');

  // The drawing, north up, two pixels a meter.
  const S = Number(env.SCALE ?? 2);
  const flown: [number, number][] = [];
  for (let t = 0; t <= m.seconds; t += 1 / 30) {
    const k = planKeys.findLastIndex((q) => q.t <= t);
    const [a, b] = [planKeys[k]!, planKeys[Math.min(k + 1, planKeys.length - 1)]!];
    const f = b.t > a.t ? (t - a.t) / (b.t - a.t) : 0;
    flown.push([a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f]);
  }
  const xs = [...flown.map((p) => p[0]), ...houses.map((h) => h.x)];
  const ys = [...flown.map((p) => p[1]), ...houses.map((h) => h.y)];
  const x0 = Math.min(...xs) - 30;
  const y0 = Math.min(...ys) - 30;
  const wide = Math.ceil((Math.max(...xs) + 30 - x0) * S);
  const high = Math.ceil((Math.max(...ys) + 30 - y0) * S);
  const rgb = new Uint8Array(wide * high * 3).fill(238);
  type Rgb = [number, number, number];
  const dot = (px: number, py: number, c: Rgb, r = 0): void => {
    for (let b = -r; b <= r; b++)
      for (let a = -r; a <= r; a++) {
        const i = Math.round((px - x0) * S) + a;
        const j = high - 1 - Math.round((py - y0) * S) + b;
        if (i >= 0 && j >= 0 && i < wide && j < high) rgb.set(c, (j * wide + i) * 3);
      }
  };
  const line = (a: readonly number[], b: readonly number[], c: Rgb, r = 0): void => {
    const n = Math.ceil(Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!) * S * 1.5) || 1;
    for (let q = 0; q <= n; q++)
      dot(a[0]! + ((b[0]! - a[0]!) * q) / n, a[1]! + ((b[1]! - a[1]!) * q) / n, c, r);
  };
  const fill = (s: WaySolid, c: Rgb): void => {
    if (s.radius > 0) {
      for (let u = -s.radius; u <= s.radius; u += 0.25)
        for (let v = -s.radius; v <= s.radius; v += 0.25)
          if (Math.hypot(u, v) <= s.radius) dot(s.x + u, s.y + v, c);
      return;
    }
    const [cos, sin] = [Math.cos(s.angle), Math.sin(s.angle)];
    for (let u = -s.halfLength; u <= s.halfLength; u += 0.25)
      for (let v = -s.halfWidth; v <= s.halfWidth; v += 0.25)
        dot(s.x + u * cos - v * sin, s.y + u * sin + v * cos, c);
  };
  const shade: Record<string, Rgb> = {
    water: [120, 170, 225],
    eaves: [212, 212, 212],
    bank: [150, 120, 90],
    deck: [170, 140, 100],
    prop: [150, 105, 60],
    tree: [60, 150, 70],
    house: [110, 110, 110],
  };
  for (const kind of ['water', 'eaves', 'bank', 'deck', 'prop', 'tree', 'house'] as const)
    for (const s of solids)
      if (s.kind === kind)
        fill(s, kind === 'house' && s.house === way.house ? [60, 90, 200] : shade[kind]!);
  const node = (i: number): [number, number] => [walk.nodes[i * 3]!, walk.nodes[i * 3 + 1]!];
  for (const l of net.links) line(node(l.a), node(l.b), [250, 250, 200]);
  // The way as it is flown, by its gap to the houses' walls.
  const groundAt = groundOf(walk.nodes);
  for (const [px, py] of flown) {
    const gap = solidIndex.gaps(px, py, groundAt(px, py), 12).house;
    const g = gap ? gap.gap : Infinity;
    dot(px, py, g < MARGIN.house.least ? [230, 30, 30] : g < 4 ? [235, 150, 20] : [30, 150, 60], 1);
  }
  for (let t = 0; t <= m.seconds; t += 2) {
    const k = planKeys.findLastIndex((q) => q.t <= t);
    const [a, b] = [planKeys[k]!, planKeys[Math.min(k + 1, planKeys.length - 1)]!];
    const f = b.t > a.t ? (t - a.t) / (b.t - a.t) : 0;
    const h = a.heading + (b.heading - a.heading) * f;
    const p = [a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f];
    line(p, [p[0]! + 4 * Math.sin(h), p[1]! + 4 * Math.cos(h)], [20, 20, 20]);
  }
  for (const s of way.stops)
    dot(
      s.at[0],
      s.at[1],
      s.kind === 'start' ? [30, 200, 60] : s.kind === 'door' ? [60, 90, 200] : [200, 40, 200],
      3,
    );
  mkdirSync('tools/out', { recursive: true });
  writeFileSync(join('tools/out', `bench-${name}-way.png`), encodePng(wide, high, rgb));

  const c = dump.settlement;
  console.log(
    `${plan.name} (settlement ${index}, pack ${plan.grown.pack}): plan ${digest}; houses ${houses.length}, ` +
      `doors ${doors.length}, solids ${solids.length}, net ${walk.nodes.length / 3} nodes and ` +
      `${walk.links.length / 2} links, ${net.links.length} of them along streets; the middle at ` +
      `${c.lat.toFixed(4)}°, ${c.lon.toFixed(4)}°; the way to house ${way.house} (${a(house.type)}), ` +
      `within ${within.toFixed(0)} m of the middle, ` +
      `lanes to houses ${way.lanes.join(' and ')}, stops ${way.stops.map((s) => s.kind).join(', ')}; ` +
      `links of the way under the margins wanted: ${JSON.stringify(way.narrow)}`,
  );
  console.log(
    `${name}: ${m.length.toFixed(0)} m, ${keys.length} keys, ${m.seconds.toFixed(1)} s; at ${m.rate} Hz: ` +
      `fastest ${m.speed.toFixed(2)} m/s; the heading turns at most ${deg(m.turning.rate)}°/s walking ` +
      `(at ${m.turning.t.toFixed(1)} s), ${deg(m.turningInPlace.rate)}°/s in place where the way turns ` +
      `back (at ${m.turningInPlace.t.toFixed(1)} s), ${deg(m.turningAtDoor.rate)}°/s in the stand at the ` +
      `door (${doorSpan[0].toFixed(1)} to ${doorSpan[1].toFixed(1)} s); largest step between two samples ` +
      `${deg(m.step)}°; the direction it moves in turns at most ${deg(m.swing.rate)}°/s over ${FLOWN.window} s ` +
      `(at ${m.swing.t.toFixed(1)} s); the heading at most ${deg(m.askew)}° off that direction while moving; ` +
      `the speed changes by ${m.jolt.toFixed(2)} m/s between two samples at most`,
  );
  console.log(
    'least gaps of the sampled path: ' +
      SOLID_KINDS.map((k) => {
        const g = m.gaps[k];
        return g
          ? `${k} ${g.gap.toFixed(2)} m at ${g.t.toFixed(1)} s (${g.what}${g.house === undefined ? '' : ` of house ${g.house}, ${a(houses[g.house]!.type)}`})`
          : `${k} none within 30 m`;
      }).join('; '),
  );
  console.log(
    `the stand ${Math.hypot(way.door.x - way.stops.find((s) => s.kind === 'door')!.at[0], way.door.y - way.stops.find((s) => s.kind === 'door')!.at[1]).toFixed(1)} m from the door; plan in ${planFile}`,
  );
  // Written only if it holds: the heading never steps, the direction it moves in never swings, and
  // nothing solid comes nearer than the least margins.
  const broken = [
    ...(m.step * m.rate > FLOWN.heading
      ? [`the heading steps ${deg(m.step)}° between two samples`]
      : []),
    ...(m.swing.rate > FLOWN.swing
      ? [
          `the direction it moves in turns ${deg(m.swing.rate)}°/s over ${FLOWN.window} s at ${m.swing.t.toFixed(1)} s`,
        ]
      : []),
    ...SOLID_KINDS.filter((k) => (m.gaps[k]?.gap ?? Infinity) < MARGIN[k].least).map(
      (k) => `${k} within ${m.gaps[k]!.gap.toFixed(2)} m at ${m.gaps[k]!.t.toFixed(1)} s`,
    ),
  ];
  if (broken.length > 0) throw new Error(`No path written: ${broken.join('; ')}`);
  const dir = env.OUT ?? 'tools/bench/paths';
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${name}.json`), JSON.stringify(path, null, 2) + '\n');
  console.log(`${name}: ${path.description}`);
}, 3_600_000);
