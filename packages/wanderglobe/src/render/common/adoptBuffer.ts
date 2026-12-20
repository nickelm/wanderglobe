/**
 * Hands a GPU buffer written by a raw compute kernel to three.js as the buffer
 * of a vertex attribute (WP-2.12c): the tile meshes' data buffers are written by
 * the mesh kernel (terrain/meshKernel.ts) on the device three renders with, and
 * never pass through the CPU.
 *
 * three's WebGPU backend keeps each attribute's GPUBuffer in its data map and
 * creates one only when none is there (`WebGPUAttributeUtils.createAttribute`),
 * so a buffer set beforehand is the one it binds. The attribute's version must
 * stay 0, or three would upload its (dummy) array over it. three destroys the
 * buffer when the geometry is disposed after it has been drawn; the owner
 * destroys it too, for geometry that never was (destroy is idempotent).
 */
import type { BufferAttribute, InterleavedBuffer, WebGPURenderer } from 'three/webgpu';

export type AdoptBuffer = (data: InterleavedBuffer | BufferAttribute, buffer: GPUBuffer) => void;

/** An adopter for `renderer`'s backend. */
export function bufferAdopter(renderer: WebGPURenderer): AdoptBuffer {
  const backend = renderer.backend as unknown as { get(o: object): { buffer?: GPUBuffer } };
  return (data, buffer) => {
    backend.get(data).buffer = buffer;
  };
}
