/**
 * The world's rivers with their planned forms. `WaterIndex` is a `RiverIndex`: everything that
 * plans over rivers (roads, towns, the map) reads the global rivers from it as before. Its `source`
 * adds the small streams of the regions asked for, for the readers that shape or draw the ground.
 */
import { tileForDirection } from '../../core/tiles';
import type { TileKey } from '../../core/tiles';
import type { Vec3d } from '../../core/vec3d';
import { RIVER_SEGMENT_FIELDS, RiverIndex } from '../riverIndex';
import type { RiverSegments } from '../riverIndex';
import type { GlobalWorld } from '../globalPipeline';
import type { PlanetParams } from '../params';
import type { BuiltDam } from './dams';
import type { DrawnGround } from './drawnGround';
import { Coast } from './coast';
import { planGround } from './drawnGround';
import type { WaterFeature } from './features';
import { keptFields } from './fields';
import { formOf } from './forms';
import { PLAN_SHARE, planWater } from './plan';
import type { WaterPlan, WaterPlanInput } from './plan';
import { SegmentPool } from './pool';
import { lakePlaces, oxbowPlaces, poolPlaces } from './places';
import { WaterPools } from './pools';
import { PoolSiter } from './poolSites';
import type { KeepOut, PoolSites } from './poolSites';
import { segmentDistance, SegmentBins } from './segmentBins';
import type { BinTables } from './segmentBins';
import { STREAM_TUNING, StreamNetwork } from './streams';
import type { StreamState } from './streams';
import { TileWater } from './tileWater';
import { EX, EX_FLAGS, EXTRA_FIELDS } from './types';

/** Rivers and streams together, by tile. Segment ids are the pool's. */
export class WaterSource {
  /** Goes up whenever the streams are let go: ids of segments kept from before mean nothing. */
  era = 0;

  constructor(
    private readonly plan: WaterPlan,
    private readonly bins: SegmentBins,
    readonly streams: StreamNetwork | null,
  ) {}

  /** Every segment built so far: read `data` afresh after `forTile`, which may build streams. */
  get segments(): RiverSegments {
    return this.plan.pool.all;
  }

  /** The segments' extra records (`EX`), by the same ids. */
  get extra(): Float32Array {
    return this.plan.pool.extra;
  }

  /**
   * Segments within `margin` m of tile `k`: the rivers' by id and, from `STREAM_TUNING.level` down,
   * the streams', whose own reach is at most `STREAM_TUNING.reach`, by cell. A stream's ids tell
   * when it was asked for, so nothing may depend on their order.
   */
  forTile(k: TileKey, margin: number, _radius?: number): number[] {
    const rivers = this.bins.near(k, margin);
    if (k.level < STREAM_TUNING.level || !this.streams) return rivers;
    return rivers.concat(this.streams.near(k, margin));
  }

  /**
   * The streams' and washes' pieces within `reach` m of `p`, `BROOK_FIELDS` values each: the
   * ends' directions, the width (m) and the water's level at each end (m; `NO_SURFACE` in a dry
   * wash). For what keeps out of them, as houses do, or stands in them, as a mill's wheel does.
   */
  brooks(p: Readonly<Vec3d>, reach: number, radius: number): Float64Array {
    const out: number[] = [];
    const { streams } = this;
    if (!streams) return new Float64Array(0);
    for (const c of streams.cellsNear(tileForDirection(p, 12), reach)) {
      const [from, to] = streams.link(c);
      const { data } = this.segments;
      for (let s = from; s < to; s++) {
        const o = s * RIVER_SEGMENT_FIELDS;
        if ((this.extra[s * EXTRA_FIELDS + EX.type]! & EX_FLAGS.drowned) !== 0) continue;
        if (segmentDistance(data, s, p, radius) > reach) continue;
        for (let q = 0; q < 6; q++) out.push(data[o + q]!);
        out.push(Math.max(data[o + 6]!, data[o + 7]!), data[o + 10]!, data[o + 11]!);
      }
    }
    return Float64Array.from(out);
  }

  run(id: number): readonly [number, number] | null {
    return this.streams?.run(id) ?? null;
  }
}

export interface WaterIndexOptions {
  /** False leaves the small streams out. */
  streams?: boolean;
  /** False leaves the ponds, crater lakes and hot springs out. */
  pools?: boolean;
  /** Villages, towns and cities with their built-up radius (m), as `tileSettlements` gives them: no crater or hot spring stands in their folds. Its hamlets are passed over. */
  settlements?: readonly KeepOut[];
  /** The ground the terrain draws (`drawnGround.ts`); without it the plan reads the global grid's. */
  drawn?: DrawnGround | null;
  /** Dams the world's peoples have built (`dams.ts`). */
  dams?: readonly BuiltDam[];
  /** Called as each stage of the plan is done, with the share of the work behind it (0 to 1). */
  onStage?: (stage: string, share: number) => void;
}

/**
 * A water index as plain data, which a worker makes and hands over (`workers/water.worker.ts`):
 * everything that takes time to work out. `new WaterIndex(input, options, finished)` makes the
 * index from it, equal in every value to the one it was taken from.
 */
export interface FinishedWater {
  plan: Omit<WaterPlan, 'pool' | 'coast'> & { tide: Float32Array };
  /** The segments' two records (`pool.ts`), with room for the first streams. */
  count: number;
  data: Float64Array<ArrayBuffer>;
  extra: Float32Array<ArrayBuffer>;
  bins: BinTables;
  streams: StreamState | null;
  pools: PoolSites | null;
  places: readonly WaterFeature[];
}

/** The arrays of a finished index, to hand over without a copy. */
export function finishedBuffers(f: FinishedWater): ArrayBuffer[] {
  const { plan, streams } = f;
  const views = [
    f.data,
    f.extra,
    ...Object.values(f.bins),
    plan.lines,
    plan.oxbows,
    plan.arms,
    plan.phases,
    plan.tide,
    ...Object.values(plan.fields),
    ...Object.values(plan.reaches),
    ...(streams ? Object.values(streams) : []),
  ].filter((v): v is ArrayBufferView<ArrayBuffer> => ArrayBuffer.isView(v));
  return [...new Set(views.map((v) => v.buffer))];
}

export class WaterIndex extends RiverIndex {
  readonly plan: WaterPlan;
  readonly source: WaterSource;
  /** The reaches as the tile kernel reads them. */
  readonly tiles: TileWater;
  /** The ponds, crater lakes and hot springs: the world's list is `pools.features`. */
  readonly pools: WaterPools | null;
  /**
   * The world's water places in a fixed order (`features.ts`): falls, rapids, mouths, fans and
   * dams along the rivers, then lakes, oxbows, crater lakes and hot springs. Beaver dams stand on
   * streams, which exist by region (`source.streams.dams`), and are not in it.
   */
  readonly places: readonly WaterFeature[];
  private readonly bins: SegmentBins;

  /** `made`: what an index of the same input and options handed over (`finished`). */
  constructor(input: WaterPlanInput, options: WaterIndexOptions = {}, made?: FinishedWater) {
    const fresh = made ? null : planWater(input, options.onStage);
    // Only making the plan takes the order of the cells and their catchments: they are let go.
    const plan = fresh ? { ...fresh, fields: keptFields(fresh.fields) } : planOf(input, made!);
    const segments = plan.pool.view();
    super(input.rivers, {
      height: input.height,
      radius: input.radius,
      assembled: {
        segments,
        lines: plan.lines,
        oxbows: plan.oxbows,
        deltas: new Float64Array(0),
      },
    });
    this.plan = plan;
    let t0 = performance.now();
    const lap = (stage: string) => {
      const now = performance.now();
      if (fresh) plan.timings.push({ stage, ms: now - t0 });
      t0 = now;
    };
    const { pool, salt } = plan;
    this.bins = new SegmentBins(segments, input.radius, made?.bins);
    lap('bins');
    let streams: StreamNetwork | null = null;
    if (made?.streams)
      streams = new StreamNetwork(input, plan.fields, pool, this.bins, salt, made.streams);
    else if (fresh && options.streams !== false)
      streams = new StreamNetwork(input, fresh.fields, pool, this.bins, salt);
    this.source = new WaterSource(plan, this.bins, streams);
    this.tiles = new TileWater(plan, streams, input.radius);
    lap('stream nodes');
    if (fresh) options.onStage?.('stream nodes', PLAN_SHARE.nodes);
    let sited: PoolSites | null = made?.pools ?? null;
    if (fresh && options.pools !== false)
      sited = new PoolSiter(
        input,
        fresh.fields,
        pool,
        this.bins,
        streams,
        (options.settlements ?? []).filter((s) => !s.hamlet),
        salt,
      );
    streams?.settle();
    this.pools = sited && new WaterPools(input, sited, salt);
    this.pools?.useReaches((k) => this.tiles.records(k));
    this.tiles.pools = this.pools;
    lap('pools');
    this.places = made?.places ?? [
      ...plan.features,
      ...lakePlaces(input, plan.fields.ice),
      ...oxbowPlaces(plan, input.radius),
      ...poolPlaces(this.pools?.features ?? []),
    ];
    lap('places');
  }

  /**
   * Lets the small streams go once those built hold more than `most` segments (224 bytes each):
   * a build that reads the ground of a whole world would otherwise end with every stream there is,
   * about 1.4 GB. A tile that asks again gets the same water. To be called only where nothing holds
   * segments' ids or a tile's edits over the call: between the build's batches. `room` leaves the pool room for no more than that many segments,
   * and `keep` leaves the tiles that many bytes of the streams' records (`TileWater.forget`).
   */
  trimStreams(most = 0, room?: number, keep = 0): void {
    const { streams } = this.source;
    if (!streams) return;
    if (streams.held <= most) {
      // Records kept over an earlier call may be left without a link.
      if (streams.held === 0) this.tiles.forget(keep);
      return;
    }
    streams.forget(room);
    this.tiles.forget(keep);
    this.source.era++;
  }

  /** The index as plain data for another thread; to be taken before the first stream is built. */
  finished(): FinishedWater {
    const { pool, coast, ...plan } = this.plan;
    const { streams } = this.source;
    return {
      plan: { ...plan, tide: coast.tide },
      count: pool.all.count,
      data: pool.all.data as Float64Array<ArrayBuffer>,
      extra: pool.extra,
      bins: this.bins.tables,
      streams: streams && streams.state(),
      pools: this.pools && { sites: this.pools.sites, volcanicKm2: this.pools.volcanicKm2 },
      places: this.places,
    };
  }

  override forTile(k: TileKey, marginM: number, _radius: number): number[] {
    return this.bins.near(k, marginM);
  }
}

/** The plan of a handed-over index, over the main thread's own input. */
function planOf(input: WaterPlanInput, made: FinishedWater): WaterPlan {
  const { tide, ...plan } = made.plan;
  const ground = planGround(input.height, input.n, input.drawn);
  return {
    ...plan,
    pool: new SegmentPool(0, made),
    forms: plan.forms.map(formOf),
    coast: new Coast(input.height, input.n, input.radius, input.seed, ground, tide),
  };
}

/** What a water plan reads of a finished world. */
export function waterInputOf(
  global: GlobalWorld,
  params: Pick<PlanetParams, 'seed' | 'radius'>,
  options: WaterIndexOptions = {},
): WaterPlanInput {
  const f = global.finish;
  return {
    seed: params.seed,
    n: global.n,
    radius: params.radius,
    height: global.height,
    rivers: f.rivers,
    drainage: f.drainage,
    biome: f.biome,
    treeline: f.treeline,
    lithology: f.lithology,
    province: f.province,
    uplift: global.uplift,
    geology: global.geology,
    drawn: options.drawn,
    dams: options.dams,
  };
}

/** The water index of a finished world. */
export function waterIndexOf(
  global: GlobalWorld,
  params: Pick<PlanetParams, 'seed' | 'radius'>,
  options: WaterIndexOptions = {},
): WaterIndex {
  return new WaterIndex(waterInputOf(global, params, options), options);
}
