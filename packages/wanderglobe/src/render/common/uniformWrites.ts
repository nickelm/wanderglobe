/**
 * One write to the GPU for an object's uniforms, in place of one for each that changed
 * (2027-01-01).
 *
 * three r187 keeps an object's uniforms in one small buffer and sends the GPU only the values
 * that changed, a `writeBuffer` for each run of them that touch. Few touch: a `vec3` fills twelve
 * of its sixteen bytes, so the next value never adjoins it. In the village benchmark that was
 * some 540 writes of twelve bytes in a frame of 62 draws, nine a draw, each a call of its own
 * into the GPU's queue. With this on a renderer a buffer with more than one such run is sent
 * whole, once: a few hundred bytes in one call.
 *
 * It reaches into three's inner parts as drawingPipelines.ts does, so it is tied to r187:
 * `WebGPUBackend.updateBinding` asks `bindingUtils.updateBinding` anew at each call, and a binding
 * without update ranges is written whole.
 */
import type { WebGPURenderer } from 'three/webgpu';

/* eslint-disable @typescript-eslint/no-explicit-any -- three's own inner parts, which it does not type */
type Inner = any;

const done = new WeakSet<object>();

/** Turns it on for a renderer that has been initialized; false where three has no such part. */
export function writeUniformsOnce(renderer: WebGPURenderer): boolean {
  const utils = (renderer as Inner).backend?.bindingUtils as Inner;
  if (!utils || typeof utils.updateBinding !== 'function') return false;
  if (done.has(utils)) return true;
  done.add(utils);
  const update = utils.updateBinding.bind(utils) as (binding: Inner) => void;
  utils.updateBinding = (binding: Inner) => {
    // Without ranges three writes the whole buffer; it clears them itself after the write.
    if (binding.updateRanges.length > 1) binding.clearUpdateRanges();
    update(binding);
  };
  return true;
}
