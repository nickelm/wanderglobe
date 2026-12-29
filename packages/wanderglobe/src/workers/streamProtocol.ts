/**
 * What the workers that make the tiles' stream blocks are sent and answer (`stream.worker.ts`), and
 * their work, which the tests run in this thread.
 */
import type { TileKey } from '../core/tiles';
import type { StampLayout } from '../world/graph/landforms';
import type { TileBlocks } from '../world/water/tileBlocks';
import { tileBlocks } from '../world/water/tileBlocks';
import { WaterIndex } from '../world/water/waterIndex';
import type { FinishedWater } from '../world/water/waterIndex';
import { DrawnGround } from '../world/water/drawnGround';
import type { WaterRequest } from './waterProtocol';

/** Opens a worker on a plan. */
export interface StreamPlan extends Pick<WaterRequest, 'input' | 'ground' | 'options'> {
  water: FinishedWater;
  /** The lattice the kettles stand on (`WaterPools.useStamps`). */
  stamps: { layout: StampLayout; gates: Uint32Array } | null;
  /** The segments of streams it holds before it lets them go, and the bytes of their records kept. */
  segments: number;
  bytes: number;
}

/** Tiles to make the blocks of. */
export interface StreamJob {
  id: number;
  keys: TileKey[];
}

export type ToStreamWorker = StreamPlan | StreamJob;

export type FromStreamWorker =
  { id: number; blocks: TileBlocks[]; ms: number } | { id: number; error: string };

/** A worker's side: the first message opens the plan, each later one is a job. */
export class StreamSide {
  private index: WaterIndex | null = null;
  private limits = { segments: 0, bytes: 0 };
  private failed: string | null = null;

  constructor(private readonly post: (m: FromStreamWorker, transfer?: Transferable[]) => void) {}

  hear(m: ToStreamWorker): void {
    if (!('id' in m)) {
      try {
        this.open(m);
      } catch (err) {
        this.failed = String(err);
      }
      return;
    }
    const { id, keys } = m;
    try {
      if (!this.index) throw new Error(this.failed ?? 'no plan came');
      const t0 = performance.now();
      this.index.trimStreams(this.limits.segments, undefined, this.limits.bytes);
      const blocks = keys.map((k) => tileBlocks(this.index!, k));
      this.post(
        { id, blocks, ms: performance.now() - t0 },
        blocks.flatMap((b) => [b.water.buffer, b.pools.buffer]),
      );
    } catch (err) {
      this.post({ id, error: String(err) });
    }
  }

  private open({ input, ground, options, water, stamps, segments, bytes }: StreamPlan): void {
    const drawn = ground && new DrawnGround(ground);
    this.index = new WaterIndex({ ...input, drawn }, options, water);
    if (stamps) this.index.pools?.useStamps(stamps.layout, stamps.gates);
    this.limits = { segments, bytes };
  }
}
