/**
 * The landform masks' second word as a cube-face array texture (WP-2.42): one RGBA8 layer per
 * face at the global grid's resolution, sampled by direction like the climate texture. Its
 * channels are those of `landformMasks.ts`'s second word, blurred over kilometers as the tiles
 * read them: warm-coast proximity, layered rock, crest age (0 young, 1 old) and rock hardness.
 * The terrain's cragginess reads the last three (P-029).
 *
 * The masks live on the GPU with the tile synthesizer; `set` takes them read back
 * (`TileSynthesizer.readMasks`), two words per cell. Until then every texel is neutral
 * (`NEUTRAL`): not layered, middle-aged, middling hardness.
 */
import {
  ClampToEdgeWrapping,
  DataArrayTexture,
  LinearFilter,
  RGBAFormat,
  UnsignedByteType,
} from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { int, texture } from 'three/tsl';
import { cubeFaceUv } from './climateTexture';

type V3 = Node<'vec3'>;

/** A texel before the masks arrive: warm coast 0, layered 0, crest age 0.5, hardness 0.5. */
export const NEUTRAL = [0, 0, 128, 128] as const;

/** The second mask word of each cell, as RGBA bytes (cell index = face · n² + j · n + i). */
export function secondMaskWord(masks: Uint32Array): Uint8Array {
  const cells = masks.length >> 1;
  const words = new Uint32Array(cells);
  for (let c = 0; c < cells; c++) words[c] = masks[c * 2 + 1]!;
  return new Uint8Array(words.buffer);
}

export class LandformTexture {
  readonly texture: DataArrayTexture;

  constructor() {
    const t = new DataArrayTexture(neutral(1), 1, 1, 6);
    t.format = RGBAFormat;
    t.type = UnsignedByteType;
    t.magFilter = LinearFilter;
    t.minFilter = LinearFilter;
    t.wrapS = ClampToEdgeWrapping;
    t.wrapT = ClampToEdgeWrapping;
    t.generateMipmaps = false;
    t.needsUpdate = true;
    this.texture = t;
  }

  /**
   * Replaces the masks in place (`masks`: two words per cell, 6 · n² cells; null for neutral),
   * so materials that sample this texture keep working (three does not reallocate a GPU texture
   * whose image changes size: free it first).
   */
  set(masks: Uint32Array | null): void {
    const n = masks ? Math.round(Math.sqrt(masks.length / 12)) : 1;
    const data = masks && masks.length === 12 * n * n ? secondMaskWord(masks) : neutral(1);
    const size = data.length === 4 * 6 ? 1 : n;
    const img = this.texture.image as { width: number };
    if (img.width !== size) this.texture.dispose();
    this.texture.image = { data, width: size, height: size, depth: 6 };
    this.texture.needsUpdate = true;
  }

  /** Warm coast, layered rock, crest age and hardness, 0..1, at a direction (need not be normalized). */
  sample(dir: V3): Node<'vec4'> {
    const { face, uv } = cubeFaceUv(dir);
    return texture(this.texture, uv).depth(face).level(int(0)) as unknown as Node<'vec4'>;
  }

  dispose(): void {
    this.texture.dispose();
  }
}

function neutral(n: number): Uint8Array {
  const data = new Uint8Array(6 * n * n * 4);
  for (let k = 0; k < data.length; k += 4) data.set(NEUTRAL, k);
  return data;
}
