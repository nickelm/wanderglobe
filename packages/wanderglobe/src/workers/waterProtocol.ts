/** Messages between the main thread and the water plan's worker, and what the worker does. */
import { DrawnGround } from '../world/water/drawnGround';
import { riverFingerprint } from '../world/water/fingerprint';
import type { WaterPlanInput } from '../world/water/plan';
import { finishedBuffers, WaterIndex } from '../world/water/waterIndex';
import type { FinishedWater, WaterIndexOptions } from '../world/water/waterIndex';
import { buffersOf, packGround, unpackGround } from '../world/water/packedWater';
import type { PackedGround, UnpackedGround } from '../world/water/packedWater';

/** The plan's input and options as they cross to the worker: all copied, for this side keeps them. */
export interface WaterRequest {
  input: Omit<WaterPlanInput, 'drawn' | 'channels'>;
  /** The drawn ground's tiles (`DrawnGround`), or null without one. */
  ground: DrawnGround['tiles'] | null;
  options: Pick<WaterIndexOptions, 'streams' | 'pools' | 'settlements'>;
  /**
   * The ground and the plan are wanted packed for the cache too (`packedWater.ts`): `after` the plan
   * is handed over, of which the worker then keeps a copy (160 MB), or `before`, where memory is short.
   */
  pack?: 'after' | 'before';
}

/** A stored ground to open. */
export interface StoredRequest {
  stored: PackedGround;
}

export type FromWaterWorker =
  | { type: 'stage'; stage: string; share: number }
  /** `print`: the plan's `riverFingerprint`, taken here, where it holds up no frame. */
  | { type: 'planned'; water: FinishedWater; print: string }
  /** Null where packing failed. */
  | { type: 'packed'; packed: PackedGround | null }
  /** Null where the stored ground is not what was packed. */
  | { type: 'opened'; ground: UnpackedGround | null }
  | { type: 'error'; message: string };

export function waterRequest(input: WaterPlanInput, options: WaterIndexOptions): WaterRequest {
  const { drawn, channels: _channels, ...rest } = input;
  const { streams, pools, settlements } = options;
  return { input: rest, ground: drawn?.tiles ?? null, options: { streams, pools, settlements } };
}

type Post = (message: FromWaterWorker, transfer?: Transferable[]) => void;

/** Makes the index a request asks for and posts it, with word of each stage before. */
export function answerWater({ input, ground, options, pack }: WaterRequest, post: Post): void {
  try {
    const drawn = ground && new DrawnGround(ground);
    const onStage = (stage: string, share: number) => post({ type: 'stage', stage, share });
    const water = new WaterIndex({ ...input, drawn }, { ...options, onStage }).finished();
    const print = riverFingerprint(water);
    const planned = () => post({ type: 'planned', water, print }, finishedBuffers(water));
    if (!pack || !ground) return planned();
    // Copied: the arrays stay here to be packed.
    if (pack === 'after') post({ type: 'planned', water, print });
    void packGround(ground, water, print)
      .then(
        (packed) => post({ type: 'packed', packed }, buffersOf(packed)),
        (err: unknown) => {
          console.warn('The rivers could not be packed for the cache', err);
          post({ type: 'packed', packed: null });
        },
      )
      .then(() => pack === 'before' && planned());
  } catch (err) {
    post({ type: 'error', message: String(err) });
  }
}

/** Opens a stored ground and posts it. */
export async function answerStored({ stored }: StoredRequest, post: Post): Promise<void> {
  try {
    const ground = await unpackGround(stored);
    post({ type: 'opened', ground }, buffersOf(ground));
  } catch (err) {
    post({ type: 'error', message: String(err) });
  }
}
