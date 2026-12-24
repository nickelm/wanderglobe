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
import { planWater } from './plan';
import type { WaterPlan, WaterPlanInput } from './plan';
import type { WaterFeature } from './features';
import { lakePlaces, oxbowPlaces, poolPlaces } from './places';
import { WaterPools } from './pools';
import type { KeepOut } from './poolSites';
import { segmentDistance, SegmentBins } from './segmentBins';
import { STREAM_TUNING, StreamNetwork } from './streams';
import { TileWater } from './tileWater';
import { EX, EX_FLAGS, EXTRA_FIELDS } from './types';

/** Rivers and streams together, by tile. Segment ids are the pool's. */
export class WaterSource {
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
   * The streams' and washes' pieces within `reach` m of `p`, seven values each: the ends'
   * directions and the width (m). For what keeps out of them, as houses do.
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
        out.push(Math.max(data[o + 6]!, data[o + 7]!));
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
  /** Villages, towns and cities with their built-up radius (m), as `tileSettlements` gives them: no crater or hot spring stands in their folds. */
  settlements?: readonly KeepOut[];
  /** The ground the terrain draws (`drawnGround.ts`); without it the plan reads the global grid's. */
  drawn?: DrawnGround | null;
  /** Dams the world's peoples have built (`dams.ts`). */
  dams?: readonly BuiltDam[];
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

  constructor(input: WaterPlanInput, options: WaterIndexOptions = {}) {
    const plan = planWater(input);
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
    const t0 = performance.now();
    this.bins = new SegmentBins(segments, input.radius);
    const t1 = performance.now();
    const streams =
      options.streams === false
        ? null
        : new StreamNetwork(input, plan.fields, plan.pool, this.bins, plan.salt);
    this.source = new WaterSource(plan, this.bins, streams);
    this.tiles = new TileWater(plan, streams, input.radius);
    const t2 = performance.now();
    this.pools =
      options.pools === false
        ? null
        : new WaterPools(
            input,
            plan.fields,
            plan.pool,
            this.bins,
            streams,
            options.settlements ?? [],
            plan.salt,
          );
    this.pools?.useReaches((k) => this.tiles.records(k));
    this.tiles.pools = this.pools;
    const t3 = performance.now();
    this.places = [
      ...plan.features,
      ...lakePlaces(input, plan.fields.ice),
      ...oxbowPlaces(plan, input.radius),
      ...poolPlaces(this.pools?.features ?? []),
    ];
    plan.timings.push({ stage: 'bins', ms: t1 - t0 });
    plan.timings.push({ stage: 'stream nodes', ms: t2 - t1 });
    plan.timings.push({ stage: 'pools', ms: t3 - t2 });
    plan.timings.push({ stage: 'places', ms: performance.now() - t3 });
  }

  override forTile(k: TileKey, marginM: number, _radius: number): number[] {
    return this.bins.near(k, marginM);
  }
}

/** The water index of a finished world. */
export function waterIndexOf(
  global: GlobalWorld,
  params: Pick<PlanetParams, 'seed' | 'radius'>,
  options: WaterIndexOptions = {},
): WaterIndex {
  const f = global.finish;
  return new WaterIndex(
    {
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
      channels: f.channels,
      drawn: options.drawn,
      dams: options.dams,
    },
    options,
  );
}
