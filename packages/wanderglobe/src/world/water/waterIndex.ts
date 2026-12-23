/**
 * The world's rivers with their planned forms. `WaterIndex` is a `RiverIndex`: everything that
 * plans over rivers (roads, towns, the map) reads the global rivers from it as before. Its `source`
 * adds the small streams of the regions asked for, for the readers that shape or draw the ground.
 */
import type { TileKey } from '../../core/tiles';
import { RiverIndex } from '../riverIndex';
import type { RiverSegments } from '../riverIndex';
import type { GlobalWorld } from '../globalPipeline';
import type { PlanetParams } from '../params';
import { planWater } from './plan';
import type { WaterPlan, WaterPlanInput } from './plan';
import { SegmentBins } from './segmentBins';
import { StreamNetwork } from './streams';
import { TileWater } from './tileWater';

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
   * Segments within `margin` m of tile `k`, sorted by id: the rivers' and, from level 5 down, the
   * streams', whose own reach is at most `STREAM_TUNING.reach`.
   */
  forTile(k: TileKey, margin: number, _radius?: number): number[] {
    const rivers = this.bins.near(k, margin);
    if (k.level < 5 || !this.streams) return rivers;
    return rivers.concat(this.streams.near(k, margin).sort((a, b) => a - b));
  }
}

export class WaterIndex extends RiverIndex {
  readonly plan: WaterPlan;
  readonly source: WaterSource;
  /** The reaches as the tile kernel reads them. */
  readonly tiles: TileWater;
  private readonly bins: SegmentBins;

  constructor(input: WaterPlanInput, options: { streams?: boolean } = {}) {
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
    plan.timings.push({ stage: 'bins', ms: t1 - t0 });
    plan.timings.push({ stage: 'stream nodes', ms: performance.now() - t1 });
  }

  override forTile(k: TileKey, marginM: number, _radius: number): number[] {
    return this.bins.near(k, marginM);
  }
}

/** The water index of a finished world. */
export function waterIndexOf(
  global: GlobalWorld,
  params: Pick<PlanetParams, 'seed' | 'radius'>,
): WaterIndex {
  const f = global.finish;
  return new WaterIndex({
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
    geology: global.geology,
    channels: f.channels,
  });
}
