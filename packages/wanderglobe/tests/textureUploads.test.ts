import { describe, expect, it } from 'vitest';
import { DataArrayTexture } from 'three/webgpu';
import { dropAfterUpload, trimUploads, uploadPart } from '../src/render/common/textureUploads';

const bytes = Uint8Array.from({ length: 48 }, (_, i) => i);

describe('texture uploads (WP-2.153)', () => {
  it('passes a layer of an array texture by itself', () => {
    const part = uploadPart(bytes, { offset: 16, bytesPerRow: 8 }, { width: 2, height: 2 })!;
    expect([...part]).toEqual([...bytes.subarray(16, 32)]);
    expect(part.buffer).toBe(bytes.buffer);
  });

  it('counts the offset in bytes and from the start of a view', () => {
    const view = new Uint16Array(bytes.buffer, 8, 16);
    const part = uploadPart(view, { offset: 4, bytesPerRow: 4, rowsPerImage: 2 }, [2, 2, 2])!;
    expect([...part]).toEqual([...bytes.subarray(12, 28)]);
  });

  it('leaves a write of the whole array, and one whose rows it does not know', () => {
    expect(uploadPart(bytes, { bytesPerRow: 8 }, [2, 6])).toBeNull();
    expect(uploadPart(bytes, { offset: 8 }, [2, 1])).toBeNull();
  });

  it('hands the queue the part with the same rows and no offset', () => {
    const calls: unknown[][] = [];
    const queue = { writeTexture: (...a: unknown[]) => void calls.push(a) };
    const to = {} as GPUTexelCopyTextureInfo;
    const device = trimUploads({ queue: queue as unknown as GPUQueue });
    device.queue.writeTexture(to, bytes, { offset: 16, bytesPerRow: 8 }, [2, 2]);
    device.queue.writeTexture(to, bytes, { bytesPerRow: 8 }, [2, 6]);
    expect((calls[0]![1] as Uint8Array).byteLength).toBe(16);
    expect(calls[0]![2]).toEqual({ bytesPerRow: 8, offset: 0 });
    expect(calls[1]![1]).toBe(bytes);
  });

  it('lets go of the texels after the upload and keeps the size', () => {
    const t = new DataArrayTexture(new Uint8Array(32), 2, 2, 2);
    dropAfterUpload(t);
    t.onUpdate!(t);
    expect(t.image).toEqual({ data: null, width: 2, height: 2, depth: 2 });
    expect(t.onUpdate).toBeNull();
  });
});
