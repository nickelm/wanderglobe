/**
 * A wash of color over the map's land (P-089): what a game wants to show by region, such as realms or
 * how dangerous the country is. One RGBA texel per cell of a cube grid; the relief shader lays it over
 * the land's fills and patterns, under the towns, the snow and the hillshade, so it takes the relief
 * like the land. While it shows, the night falls lightly. The map says nothing of what the colors mean.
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
import { cubeFaceUv } from '../common/climateTexture';

/** Colors by cell, in the order of `CubeGrid`: sRGB and the share of the land they cover, 0 to 255. */
export interface MapWash {
  /** Cells per face edge. */
  n: number;
  /** RGBA, 6 n² cells. */
  rgba: Uint8Array;
}

type V3 = Node<'vec3'>;

export class MapWashTexture {
  readonly texture: DataArrayTexture;

  constructor() {
    const t = new DataArrayTexture(new Uint8Array(24), 1, 1, 6);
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

  /** Replaces the wash in place (null clears it), keeping materials valid. */
  set(wash: MapWash | null): void {
    const { n, rgba } = wash ?? { n: 1, rgba: new Uint8Array(24) };
    if (rgba.length !== 24 * n * n) throw new Error(`A wash of ${n} cells an edge has ${24 * n * n} bytes.`); // prettier-ignore
    if ((this.texture.image as { width: number }).width !== n) this.texture.dispose();
    this.texture.image = { data: rgba, width: n, height: n, depth: 6 };
    this.texture.needsUpdate = true;
  }

  /** Color (sRGB) and cover at a direction (need not be normalized). */
  sample(dir: V3): Node<'vec4'> {
    const { face, uv } = cubeFaceUv(dir);
    return texture(this.texture, uv).depth(face).level(int(0)) as Node<'vec4'>;
  }

  dispose(): void {
    this.texture.dispose();
  }
}
