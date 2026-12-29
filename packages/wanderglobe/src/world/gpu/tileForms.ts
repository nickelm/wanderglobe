/**
 * The big forms in the data tiles (WP-2.155, D-964): a pass over the tile kernel's output that
 * raises the samples a form reaches to its coarse surface (`forms/formShape.ts`), so everything
 * that plans over the data meets it. It runs on the tiles with forms alone, after the kernel, whose
 * text knows nothing of it: a tile without one costs nothing. On and round a
 * form the strata follow its own bed plane, the record's (the kernel's own, which the land's small
 * relief carries along, lie up to some 75 m off it), and no forest is left on it.
 */
import type { TileKey } from '../../core/tiles';
import { TILE_BORDER, TILE_STRIDE } from '../../core/tiles';
import type { BigForms } from '../forms/bigForms';
import { formsWgsl } from '../forms/formShape';
import { exactKernelSoon } from './exact/exactKernel';
import type { GpuContext } from './gpuContext';
import { STRATA_WGSL } from './tileSynth';

const SAMPLES = TILE_STRIDE * TILE_STRIDE;
const GROUP = 64;

/** The pass's WGSL. */
export function tileFormsWgsl(): string {
  return /* wgsl */ `
@group(0) @binding(0) var<storage, read> forms: array<f32>;
@group(0) @binding(1) var<storage, read_write> samples: array<vec4u>;
struct Job { slot: u32, pad0: u32, pad1: u32, pad2: u32 }
@group(0) @binding(2) var<uniform> job: Job;
${STRATA_WGSL}
fn fw(i: u32) -> f32 { return forms[i]; }
${formsWgsl('fw', 'coarse')}
@compute @workgroup_size(${GROUP})
fn main(@builtin(global_invocation_id) gid: vec3u) {
  if (gid.x >= ${SAMPLES}u) { return; }
  let at = job.slot * ${SAMPLES}u + gid.x;
  let x = f32(gid.x % ${TILE_STRIDE}u) - ${TILE_BORDER}.0;
  let y = f32(gid.x / ${TILE_STRIDE}u) - ${TILE_BORDER}.0;
  let was = samples[at];
  let h = bitcast<f32>(was.x);
  let z = withCoarseForms(0u, h, x, y);
  var strata = was.w;
  if (strata != 0u && (z > h || fmBeds.y > 0.0)) {
    let s = strataS(strata) + z - h;
    strata = encodeStrata(s + (z + fmBeds.x - s) * fmBeds.y, strataCode(strata));
  }
  if (z <= h) {
    samples[at].w = strata;
    return;
  }
  samples[at] = vec4u(bitcast<u32>(z), was.y, was.z & 0xffffffu, strata);
}
`;
}

/** The pass's kernel, an exact one. */
export const formsKernel = (gpu: GpuContext): Promise<GPUComputePipeline> =>
  exactKernelSoon(gpu, tileFormsWgsl(), 'the big forms');

/** Raises the forms in `out`, the samples of `keys` in turn, by `formsKernel`. */
export function raiseForms(
  gpu: GpuContext,
  kernel: GPUComputePipeline,
  forms: BigForms,
  keys: readonly TileKey[],
  out: GPUBuffer,
): void {
  keys.forEach((k, slot) => {
    const words = forms.forTile(k);
    if (!words) return;
    const block = gpu.storageFrom(words, 'tiles.forms');
    const job = gpu.uniformFrom(new Uint32Array([slot, 0, 0, 0]), 'tiles.formsJob');
    gpu.dispatch(kernel, [block, out, job], [Math.ceil(SAMPLES / GROUP)]);
    gpu.flush();
    block.destroy();
    job.destroy();
  });
}
