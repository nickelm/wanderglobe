/**
 * The drawn ground of a few data tiles as plain data (WP-2.123), so a worker reads the same heights
 * the world draws: the tiles, the part of the edit stack that reaches them (`EditStack.bakedFor`),
 * the rivers and streams near them, and once per world what the fine relief reads. `walkGround`
 * makes a `WalkGround` of it: `tileGround` through `WorldQuery`, no height of its own (Rule 12).
 */
import * as exact from '../../core/exact';
import { directionToCubeFace } from '../../core/coords';
import type { CubeFaceUv } from '../../core/coords';
import type { WorldSeed } from '../../core/rng';
import { MAX_TILE_LEVEL, parentTile, tileForDirection, tileKeyString } from '../../core/tiles';
import type { TileKey } from '../../core/tiles';
import { Vec3d } from '../../core/vec3d';
import type { ChannelSource } from '../edits/channels';
import type { BakedStack } from '../edits/stack';
import { TerrainEdits } from '../edits/terrainEdits';
import { fineReliefOf } from '../fineRelief';
import type { FineRelief } from '../fineRelief';
import type { GeologyRecord } from '../geology/record';
import { Biome, TileCover } from '../biomes';
import type { TileData } from '../gpu/tileSynth';
import { builtUpRadius } from '../graph/urban';
import { PROFILE_GROUND_LEVEL } from '../networks/fineGround';
import { CROWN_SPACING } from '../placement/trees';
import { tileGround } from '../query/ground';
import { EDGE_SLACK } from '../query/river';
import { WorldQuery } from '../query/worldQuery';
import { RIVER_SEGMENT_FIELDS } from '../riverIndex';
import type { RiverSegments } from '../riverIndex';
import { EDGE_REACH, plannedSource, widestHalf } from '../water/plannedWater';
import { CHANNEL_SECTION } from '../water/channelSection';
import type { SectionSource } from '../water/channelSection';
import { segmentDistance, tileCap } from '../water/segmentBins';
import { EX, EX_FLAGS, EXTRA_FIELDS } from '../water/types';
import { FINER } from './fill';
import type { WalkGround } from './fill';
import { PlaneGround } from './planeGround';
import type { PlaneParts } from './planeGround';

export const WALK_GROUND = {
  /** A walker's radius with a trunk's (m): what a tree takes of its place in the crown lattice. */
  trunk: 0.7,
  /** The share of a town's built-up ground that its houses and walls take. */
  town: 0.25,
  /** Rivers this wide (m) may be deep: their banks are read closer, this far past their edge (m). */
  river: 5,
  bank: 14,
} as const;

/** The biomes and covers without soil: ice, bare rock and gravel, and the rock over the tree line. */
const BARE: ReadonlySet<number> = new Set([
  Biome.SeaIce,
  Biome.IceSheet,
  Biome.Alpine,
  Biome.RockyDesert,
  Biome.RedRockDesert,
  TileCover.Gravel,
]);

/** What the fine relief and the towns are read from: the same for every tile of a world. */
export interface WalkWorldData {
  seed: WorldSeed;
  radius: number;
  /** The fine relief's inputs (`fineReliefOf`); null for a world drawn without it. */
  relief: {
    geology: GeologyRecord | null;
    windEast: Float32Array;
    windNorth: Float32Array;
    n: number;
    tunnels: { points: [number, number, number][]; s: number[]; portals: [number, number] }[];
  } | null;
  /** The settlements (`WorldGraph.settlements`): their calm ground and their houses. */
  settlements: { points: Float64Array; population: Float32Array };
}

/** The rivers and streams near some tiles: the rivers first, then the streams. */
export interface PlainWater {
  segments: RiverSegments;
  rivers: number;
  /** The water plan's extra records; null for the rivers of before it. */
  extra: Float32Array | null;
}

/** The ground of some level-6 tiles, to send. */
export interface PlainGround {
  tiles: TileData[];
  edits: BakedStack | null;
  water: PlainWater | null;
}

/** What the main thread cuts a `PlainGround` from. */
export interface WalkGroundSource {
  radius: number;
  edits: TerrainEdits | null;
  /** The world's river index (`OpenedWorld.riverIndex`). */
  rivers: ChannelSource | null;
}

/** How far from a tile a segment can still shape it or hold its water (m). */
const reachOf = (s: RiverSegments): number =>
  Math.max(CHANNEL_SECTION.widest + CHANNEL_SECTION.margin, widestHalf(s) * (1 + EDGE_REACH) + 60) +
  50;

/** The ground of `tiles` cut from the world's. The streams it asks for are the host's to trim. */
export function plainGround(src: WalkGroundSource, tiles: TileData[]): PlainGround {
  const keys = tiles.map((t) => t.key);
  const { edits, rivers } = src;
  if (edits?.deform || edits?.residual)
    throw new Error('walk: a world with layer 0 or a settled residual cannot be sent');
  return {
    tiles,
    edits: edits ? edits.stack.bakedFor(keys) : null,
    water: rivers ? plainWater(rivers, keys, src.radius) : null,
  };
}

function plainWater(src: ChannelSource, keys: readonly TileKey[], R: number): PlainWater {
  const plan = plannedSource(src);
  const margin = reachOf(src.segments);
  const of = (from: { forTile(k: TileKey, m: number, r: number): number[] }) => {
    const ids = new Set<number>();
    for (const k of keys) for (const id of from.forTile(k, margin, R)) ids.add(id);
    return ids;
  };
  const rivers = of(src);
  const all = [...rivers];
  if (plan)
    for (const id of of(plan as Required<Pick<SectionSource, 'forTile'>>))
      if (!rivers.has(id)) all.push(id);
  // Read after every call: asking for a tile's streams may have moved the arrays.
  const segments = plan ? plan.segments : src.segments;
  const F = segments.fields ?? RIVER_SEGMENT_FIELDS;
  const data = new Float64Array(all.length * F);
  const extra = plan ? new Float32Array(all.length * EXTRA_FIELDS) : null;
  all.forEach((id, i) => {
    data.set(segments.data.subarray(id * F, (id + 1) * F), i * F);
    extra?.set(plan!.extra.subarray(id * EXTRA_FIELDS, (id + 1) * EXTRA_FIELDS), i * EXTRA_FIELDS);
  });
  return {
    segments: { ...segments, count: all.length, data, fields: F },
    rivers: rivers.size,
    extra,
  };
}

/** The source of a `PlainWater`: lists by tile, a level-9 tile's kept for the tiles in it. */
export function waterSource(w: PlainWater, R: number): ChannelSource {
  const F = w.segments.fields ?? RIVER_SEGMENT_FIELDS;
  const wide = reachOf(w.segments);
  const lists = new Map<string, number[]>();
  const within = (ids: Iterable<number>, k: TileKey, margin: number): number[] => {
    const cap = tileCap(k);
    const most = exact.sin(cap.angle) * R + 1 + margin;
    const out: number[] = [];
    for (const id of ids)
      if (segmentDistance(w.segments.data, id, cap.center, R, F) <= most) out.push(id);
    return out;
  };
  const every = Array.from({ length: w.segments.count }, (_, i) => i);
  const near = (k: TileKey, margin: number): number[] => {
    if (k.level <= 9 || margin > wide) return within(every, k, margin);
    let up = k;
    while (up.level > 9) up = parentTile(up)!;
    const key = tileKeyString(up);
    let list = lists.get(key);
    if (!list) lists.set(key, (list = within(every, up, wide)));
    return within(list, k, margin);
  };
  return {
    segments: w.segments,
    forTile: (k, margin) => near(k, margin).filter((id) => id < w.rivers),
    ...(w.extra ? { source: { segments: w.segments, extra: w.extra, forTile: near } } : {}),
  };
}

/** The fine relief of a world's data; made once per thread. */
export function walkRelief(w: WalkWorldData): FineRelief | null {
  const r = w.relief;
  return (
    r &&
    fineReliefOf({
      seed: w.seed,
      radius: w.radius,
      geology: r.geology,
      maps: { windEast: r.windEast, windNorth: r.windNorth },
      mapsN: r.n,
      settlements: w.settlements,
      tunnels: r.tunnels.map((t) => ({ ...t, points: t.points.map((p) => new Vec3d(...p)) })),
    })
  );
}

/** The plan's channels with how far from each its water can stand (`RiverWater.at`). */
function channelsOf(plan: SectionSource | null): PlaneParts['channels'] {
  const n = plan?.segments.count ?? 0;
  const ends = new Float64Array(n * 6);
  const reach = new Float64Array(n);
  const depth = new Float32Array(n * 2);
  let count = 0;
  for (let s = 0; s < n; s++) {
    if ((plan!.extra[s * EXTRA_FIELDS + EX.type]! & EX_FLAGS.drowned) !== 0) continue;
    const { data, fields: F = RIVER_SEGMENT_FIELDS } = plan!.segments;
    ends.set(data.subarray(s * F, s * F + 6), count * 6);
    const half = Math.max(data[s * F + 6]!, data[s * F + 7]!) / 2;
    const x = s * EXTRA_FIELDS;
    const dry = (plan!.extra[x + EX.type]! & EX_FLAGS.dry) !== 0;
    if (!dry) depth.set([plan!.extra[x + EX.depthA]!, plan!.extra[x + EX.depthB]!], count * 2);
    reach[count++] = half * (1 + EDGE_REACH) + EDGE_SLACK;
  }
  return { count, ends, reach, depth };
}

/** The ground of `plain` as the field and the refined ways read it. */
export function walkGround(
  world: WalkWorldData,
  relief: FineRelief | null,
  plain: PlainGround,
): WalkGround {
  const R = world.radius;
  const tiles = new Map(plain.tiles.map((t) => [tileKeyString(t.key), t]));
  const rivers = plain.water ? waterSource(plain.water, R) : null;
  const edits = new TerrainEdits({ radius: R, channels: rivers, baked: plain.edits ?? undefined });
  const ground = tileGround({
    radius: R,
    seed: world.seed,
    edits,
    fineRelief: relief,
    tile: (k) => (k.level === PROFILE_GROUND_LEVEL ? tiles.get(tileKeyString(k)) : null),
  });
  const query = new WorldQuery({ radius: R, ground, rivers });

  // The towns that reach the tiles.
  const towns: { c: Vec3d; cos: number }[] = [];
  const { points, population } = world.settlements;
  const caps = plain.tiles.map((t) => tileCap(t.key));
  for (let i = 0; i < population.length; i++) {
    const c = new Vec3d(points[i * 3]!, points[i * 3 + 1]!, points[i * 3 + 2]!);
    const reach = builtUpRadius(population[i]!) / R;
    if (caps.some((cap) => cap.center.distanceTo(c) < cap.angle + reach + 0.001))
      towns.push({ c, cos: exact.cos(reach) });
  }
  const tree = Math.PI * exact.pow(WALK_GROUND.trunk / CROWN_SPACING, 2);

  // Per finest tile: an edit in it, or the wide rivers near it.
  const kinds = new Map<number, { edit: boolean; rivers: readonly number[] }>();
  const uv: CubeFaceUv = { face: 0, u: 0, v: 0 };
  const plan = rivers && plannedSource(rivers);
  const F = plain.water?.segments.fields ?? RIVER_SEGMENT_FIELDS;
  const data = plain.water?.segments.data;
  const kindAt = (d: Readonly<Vec3d>) => {
    directionToCubeFace(d, uv);
    const n = 1 << MAX_TILE_LEVEL;
    const at = (uv.face * n + Math.floor(uv.v * n)) * n + Math.floor(uv.u * n);
    let kind = kinds.get(at);
    if (!kind) {
      const t = tileForDirection(d, MAX_TILE_LEVEL);
      if (kinds.size > 4096) kinds.clear();
      kind = {
        edit: edits.stack.piecesForTile(t).length > 0,
        rivers: data
          ? (plan ?? rivers!)
              .forTile(t, 200, R)
              .filter((id) => Math.max(data[id * F + 6]!, data[id * F + 7]!) >= WALK_GROUND.river)
          : [],
      };
      kinds.set(at, kind);
    }
    return kind;
  };
  // Without a water plan the rivers' water follows the drawn ground: such a world reads no plane.
  const channels = !rivers || plan ? channelsOf(plan) : null;
  return {
    height: query.body.height,
    waterLevel: query.body.waterLevel,
    ...(channels && {
      plane: (frame) =>
        new PlaneGround({ facets: (f, x, y) => ground.facets!(f, x, y), channels }, frame),
    }),
    blocked(d) {
      for (const t of towns) if (t.c.dot(d) > t.cos) return WALK_GROUND.town;
      const m = ground.material!(d);
      return m === null ? 0 : ((m >>> 24) / 255) * tree;
    },
    soil(d) {
      const m = ground.material!(d);
      return m !== null && !BARE.has(m & 0xff);
    },
    finer(d) {
      const k = kindAt(d);
      if (k.edit) return FINER.edit;
      for (const id of k.rivers) {
        const half = Math.max(data![id * F + 6]!, data![id * F + 7]!) / 2;
        if (segmentDistance(data!, id, d, R, F) < half * (1 + EDGE_REACH) + WALK_GROUND.bank)
          return FINER.river;
      }
      return FINER.no;
    },
  };
}
