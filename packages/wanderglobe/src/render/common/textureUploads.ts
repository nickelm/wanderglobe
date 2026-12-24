/**
 * What an upload to a texture hands the browser, and what stays behind it (WP-2.153, D-958).
 *
 * three writes an array texture layer by layer and passes the whole array each time, with an
 * offset. Safari's page hands its graphics process a copy of all it is given, so the painted
 * ground's 16 MiB asked for 182 MiB of copies. `trimUploads` passes each write its own part.
 */
import type { Texture } from 'three/webgpu';

/** The queue's texture writes on this device pass the bytes they read, and no more. */
export function trimUploads<T extends { readonly queue: Pick<GPUQueue, 'writeTexture'> }>(
  device: T,
): T {
  const queue = device.queue;
  const write = queue.writeTexture.bind(queue);
  queue.writeTexture = ((
    to: GPUTexelCopyTextureInfo,
    data: GPUAllowSharedBufferSource,
    layout: GPUTexelCopyBufferLayout,
    size: GPUExtent3DStrict,
  ) => {
    const part = uploadPart(data, layout, size);
    write(to, part ?? data, part ? { ...plain(layout), offset: 0 } : layout, size);
  }) as GPUQueue['writeTexture'];
  return device;
}

/** The layout's numbers by themselves: three passes one object it writes to again. */
const plain = (l: GPUTexelCopyBufferLayout): GPUTexelCopyBufferLayout => ({
  ...(l.bytesPerRow === undefined ? {} : { bytesPerRow: l.bytesPerRow }),
  ...(l.rowsPerImage === undefined ? {} : { rowsPerImage: l.rowsPerImage }),
});

/** The bytes a write reads, from its offset on, or null where that is all of them or unknown. */
export function uploadPart(
  data: GPUAllowSharedBufferSource,
  layout: GPUTexelCopyBufferLayout,
  size: GPUExtent3DStrict,
): Uint8Array<ArrayBuffer> | null {
  if (!layout.bytesPerRow) return null;
  const list = Symbol.iterator in size ? [...size] : null;
  const s = size as GPUExtent3DDict;
  const height = (list ? list[1] : s.height) ?? 1;
  const layers = (list ? list[2] : s.depthOrArrayLayers) ?? 1;
  const offset = layout.offset ?? 0;
  // A compressed format has fewer rows than texels: then the part is longer than need be.
  const need = layout.bytesPerRow * (layout.rowsPerImage ?? height) * layers;
  const bytes = Math.min(need, data.byteLength - offset);
  if (bytes <= 0 || bytes === data.byteLength) return null;
  const view = ArrayBuffer.isView(data);
  return new Uint8Array(
    (view ? data.buffer : data) as ArrayBuffer,
    (view ? data.byteOffset : 0) + offset,
    bytes,
  );
}

/**
 * Lets go of a texture's texels once they are on the GPU, for one that is never written again:
 * three keeps them for as long as the texture lives. The image's size stays, which three reads.
 */
export function dropAfterUpload(texture: Texture): void {
  texture.onUpdate = () => {
    const { width, height, depth } = texture.image as {
      width: number;
      height: number;
      depth?: number;
    };
    texture.image = { data: null, width, height, depth };
    for (const mip of texture.mipmaps ?? []) (mip as unknown as { data: null }).data = null;
    texture.onUpdate = null;
  };
}
