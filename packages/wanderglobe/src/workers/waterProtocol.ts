/** Messages between the main thread and the water plan's worker, and what the worker does. */
import { DrawnGround } from '../world/water/drawnGround';
import { riverFingerprint } from '../world/water/fingerprint';
import type { WaterPlanInput } from '../world/water/plan';
import { finishedBuffers, WaterIndex } from '../world/water/waterIndex';
import type { FinishedWater, WaterIndexOptions } from '../world/water/waterIndex';

/** The plan's input and options as they cross to the worker: all copied, for this side keeps them. */
export interface WaterRequest {
  input: Omit<WaterPlanInput, 'drawn' | 'channels'>;
  /** The drawn ground's tiles (`DrawnGround`), or null without one. */
  ground: DrawnGround['tiles'] | null;
  options: Pick<WaterIndexOptions, 'streams' | 'pools' | 'settlements'>;
}

export type FromWaterWorker =
  | { type: 'stage'; stage: string; share: number }
  /** `print`: the plan's `riverFingerprint`, taken here, where it holds up no frame. */
  | { type: 'planned'; water: FinishedWater; print: string }
  | { type: 'error'; message: string };

export function waterRequest(input: WaterPlanInput, options: WaterIndexOptions): WaterRequest {
  const { drawn, channels: _channels, ...rest } = input;
  const { streams, pools, settlements } = options;
  return { input: rest, ground: drawn?.tiles ?? null, options: { streams, pools, settlements } };
}

/** Makes the index a request asks for and posts it, with word of each stage before. */
export function answerWater(
  { input, ground, options }: WaterRequest,
  post: (message: FromWaterWorker, transfer?: Transferable[]) => void,
): void {
  try {
    const drawn = ground && new DrawnGround(ground);
    const onStage = (stage: string, share: number) => post({ type: 'stage', stage, share });
    const water = new WaterIndex({ ...input, drawn }, { ...options, onStage }).finished();
    post({ type: 'planned', water, print: riverFingerprint(water) }, finishedBuffers(water));
  } catch (err) {
    post({ type: 'error', message: String(err) });
  }
}
