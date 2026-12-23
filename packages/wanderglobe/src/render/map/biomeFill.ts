/**
 * The world map's land colors (visual-style Part II, Map Palette): one fill per biome, painted into a cube-face texture and sampled
 * by direction, so biome boundaries blend over a few kilometers at any zoom.
 *
 * - **Resolution.** Two global cells per texel along each axis (1024² cells per face
 *   give 512² texels of about 3 km on the 1,000 km planet).
 * - **Blend.** Each texel averages the fills of its land cells; a 3 × 3 tent filter
 *   (weights 1-2-1) widens that to about 9 km, and bilinear sampling smooths it
 *   between texels. Sea cells carry no weight, so coasts keep their land color.
 * - **Sea texels.** Texels with no land in reach take their neighbors' color by
 *   dilation, so bilinear filtering at the coast never mixes in a sea color; the
 *   shader draws water there anyway.
 * - **Seams.** The filter stays within a face and the sampler clamps at face edges;
 *   the fills are smooth at 9 km, so the step across a cube seam is slight.
 *
 * Colors are linear RGB in a half-float `DataArrayTexture`, laid out like the
 * climate texture (face-major, row j, column i). Alpha holds farmability:
 * the blended share of open lowland biomes where fields may lie.
 */
import {
  ClampToEdgeWrapping,
  DataArrayTexture,
  DataUtils,
  HalfFloatType,
  LinearFilter,
  RGBAFormat,
  UnsignedByteType,
} from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { int, texture } from 'three/tsl';
import { Biome, BIOME_COUNT } from '../../world/biomes';
import { cubeFaceUv } from '../common/climateTexture';
import { FARMABLE_BIOMES, srgbToLinear } from '../common/palette';

type V3 = Node<'vec3'>;

/**
 * Part II land fills (sRGB hex) per biome; null for sea biomes. The guide has no
 * shrubland row: its fill is the midpoint of grassland and savanna. Alpine terrain
 * takes the steep-rock fill. Farmland, wetland and urban fills wait for data that
 * marks them.
 */
export const MAP_BIOME_FILL: readonly (number | null)[] = (() => {
  const f: (number | null)[] = new Array<number | null>(BIOME_COUNT).fill(null);
  f[Biome.IceSheet] = 0xf1f3f2;
  f[Biome.Tundra] = 0xb1ad94;
  f[Biome.Taiga] = 0x5e7a5c;
  f[Biome.TemperateGrassland] = 0xa3ae78;
  f[Biome.TemperateForest] = 0x6e8a5a;
  f[Biome.TemperateRainforest] = 0x5f8a55;
  f[Biome.ColdDesert] = 0xdcc195;
  f[Biome.HotDesert] = 0xdcc195;
  f[Biome.Shrubland] = 0xb3b27b;
  f[Biome.Savanna] = 0xc2b57e;
  f[Biome.TropicalSeasonalForest] = 0x6e8a5a;
  f[Biome.TropicalRainforest] = 0x5f8a55;
  f[Biome.Alpine] = 0x9c948a;
  // Part I's middle shades mixed about 35% toward paper (#F4EFE4).
  f[Biome.CloudForest] = 0x7fae8b;
  f[Biome.Mangrove] = 0x73998a;
  f[Biome.RockyDesert] = 0xd0a98a;
  f[Biome.RedRockDesert] = 0xd09a6c;
  f[Biome.FogDesert] = 0xd8cdbb;
  f[Biome.Moorland] = 0xb09ca3;
  f[Biome.Wetland] = 0x8fa083;
  return f;
})();

/** Steep-rock fill (sRGB), blended in by the shader on steep displayed slopes. */
export const STEEP_ROCK_FILL = 0x9c948a;
/** Fallback for texels with no land anywhere near: grassland. */
const FALLBACK = 0xa3ae78;

/** Linear RGB of an sRGB hex color. */
export function hexToLinear(h: number): [number, number, number] {
  return [
    srgbToLinear(((h >> 16) & 255) / 255),
    srgbToLinear(((h >> 8) & 255) / 255),
    srgbToLinear((h & 255) / 255),
  ];
}

/** Linear RGB and farmability per biome; null for sea biomes. */
const FILL_LINEAR = MAP_BIOME_FILL.map((h, b) =>
  h === null ? null : ([...hexToLinear(h), FARMABLE_BIOMES.has(b) ? 1 : 0] as const),
);

/**
 * Linear RGB texels of the blended fill, with farmability in alpha, for a biome map of `n` cells per
 * face edge, at `n / factor` texels per face edge.
 */
export function biomeFillTexels(biome: Uint8Array, n: number, factor = 2): Float32Array {
  return blendBiomeChannels(biome, n, factor, FILL_LINEAR, [...hexToLinear(FALLBACK), 0]);
}

/**
 * Pattern masks per biome: R hot (sand) desert, G tundra, B ice
 * sheet, A wetland. The world has no wetland biome yet, so A stays 0 until data
 * marks wetlands.
 */
const MASKS: readonly (readonly number[] | null)[] = MAP_BIOME_FILL.map((h, b) =>
  h === null
    ? null
    : [b === Biome.HotDesert ? 1 : 0, b === Biome.Tundra ? 1 : 0, b === Biome.IceSheet ? 1 : 0, 0],
);

/** Blended pattern masks (see MASKS), 0..1, at `n / factor` texels per face edge. */
export function biomeMaskTexels(biome: Uint8Array, n: number, factor = 2): Float32Array {
  return blendBiomeChannels(biome, n, factor, MASKS, [0, 0, 0, 0]);
}

/**
 * Four channels per biome, averaged over the land cells of each texel, tent-filtered
 * and dilated out to sea (see the header); `fallback` where no land is near. Nothing crosses a face's
 * edge, so the faces are filled one after another over one face's scratch arrays (WP-2.153).
 */
function blendBiomeChannels(
  biome: Uint8Array,
  n: number,
  factor: number,
  table: readonly (readonly number[] | null)[],
  fallback: readonly number[],
): Float32Array {
  const m = Math.max(1, Math.floor(n / factor));
  const T = m * m;
  const out = new Float32Array(6 * T * 4);
  const sum = new Float64Array(T * 4);
  const w = new Float64Array(T);
  const row = new Float64Array(T * 4);
  const rowW = new Float64Array(T);
  const known = new Uint8Array(T);
  const next = new Uint8Array(T);
  for (let face = 0; face < 6; face++) {
    // 1. Land-weighted sums per texel.
    sum.fill(0);
    w.fill(0);
    for (let j = 0; j < n; j++) {
      const J = Math.min(m - 1, Math.floor(j / factor));
      for (let i = 0; i < n; i++) {
        const c = table[biome[(face * n + j) * n + i]!];
        if (!c) continue;
        const t = J * m + Math.min(m - 1, Math.floor(i / factor));
        for (let k = 0; k < 4; k++) sum[t * 4 + k] += c[k]!;
        w[t]! += 1;
      }
    }
    // 2. 3 × 3 tent filter (separable, clamped at the edges).
    tent(sum, w, row, rowW, m, true);
    tent(row, rowW, sum, w, m, false);
    // 3. Normalize; texels without land wait for dilation.
    const rgba = out.subarray(face * T * 4, (face + 1) * T * 4);
    for (let t = 0; t < T; t++) {
      const wt = w[t]!;
      known[t] = wt > 0 ? 1 : 0;
      if (wt > 0) for (let ch = 0; ch < 4; ch++) rgba[t * 4 + ch] = sum[t * 4 + ch]! / wt;
    }
    // 4. Dilate land colors a few texels out to sea, then fall back to grassland.
    for (let pass = 0; pass < 4; pass++) {
      next.set(known);
      for (let J = 0; J < m; J++)
        for (let I = 0; I < m; I++) {
          const t = J * m + I;
          if (!known[t] && dilate(rgba, known, m, I, J)) next[t] = 1;
        }
      known.set(next);
    }
    for (let t = 0; t < T; t++) {
      if (known[t]) continue;
      for (let ch = 0; ch < 4; ch++) rgba[t * 4 + ch] = fallback[ch]!;
    }
  }
  return out;
}

/** One pass (weights 1-2-1) of the tent filter over a face of `m` texels an edge, into `out`. */
function tent(
  src: Float64Array,
  srcW: Float64Array,
  out: Float64Array,
  outW: Float64Array,
  m: number,
  horizontal: boolean,
): void {
  out.fill(0);
  outW.fill(0);
  for (let J = 0; J < m; J++) {
    for (let I = 0; I < m; I++) {
      const t = J * m + I;
      for (let d = -1; d <= 1; d++) {
        const k = d === 0 ? 2 : 1;
        const II = horizontal ? Math.min(m - 1, Math.max(0, I + d)) : I;
        const JJ = horizontal ? J : Math.min(m - 1, Math.max(0, J + d));
        const s = JJ * m + II;
        for (let ch = 0; ch < 4; ch++) out[t * 4 + ch] += src[s * 4 + ch]! * k;
        outW[t]! += srcW[s]! * k;
      }
    }
  }
}

const ACC = new Float64Array(4);

/** Gives texel (I, J) the mean of its known neighbors, east, west, south and north; false with none. */
function dilate(rgba: Float32Array, known: Uint8Array, m: number, I: number, J: number): boolean {
  ACC.fill(0);
  let k = 0;
  for (let e = 0; e < 4; e++) {
    const II = e === 0 ? I + 1 : e === 1 ? I - 1 : I;
    const JJ = e === 2 ? J + 1 : e === 3 ? J - 1 : J;
    if (II < 0 || JJ < 0 || II >= m || JJ >= m) continue;
    const s = JJ * m + II;
    if (!known[s]) continue;
    for (let ch = 0; ch < 4; ch++) ACC[ch]! += rgba[s * 4 + ch]!;
    k++;
  }
  if (k === 0) return false;
  const t = J * m + I;
  for (let ch = 0; ch < 4; ch++) rgba[t * 4 + ch] = ACC[ch]! / k;
  return true;
}

/** The blended fill as a cube-face texture array. */
export class BiomeFillTexture {
  readonly texture: DataArrayTexture;
  /** Pattern masks (biomeMaskTexels), RGBA8. */
  readonly masks: DataArrayTexture;
  private m = 1;

  constructor() {
    this.texture = BiomeFillTexture.make(1);
    this.masks = BiomeFillTexture.makeMasks(1);
    const g = hexToLinear(FALLBACK);
    this.fill(new Float32Array(6 * 4).map((_, i) => [g[0], g[1], g[2], 0][i % 4]!));
  }

  private static make(m: number): DataArrayTexture {
    const t = new DataArrayTexture(new Uint16Array(6 * m * m * 4), m, m, 6);
    t.format = RGBAFormat;
    t.type = HalfFloatType;
    t.magFilter = LinearFilter;
    t.minFilter = LinearFilter;
    t.wrapS = ClampToEdgeWrapping;
    t.wrapT = ClampToEdgeWrapping;
    t.generateMipmaps = false;
    return t;
  }

  private static makeMasks(m: number): DataArrayTexture {
    const t = new DataArrayTexture(new Uint8Array(6 * m * m * 4), m, m, 6);
    t.format = RGBAFormat;
    t.type = UnsignedByteType;
    t.magFilter = LinearFilter;
    t.minFilter = LinearFilter;
    t.wrapS = ClampToEdgeWrapping;
    t.wrapT = ClampToEdgeWrapping;
    t.generateMipmaps = false;
    return t;
  }

  private fill(texels: Float32Array): void {
    const half = this.texture.image.data as Uint16Array;
    for (let i = 0; i < texels.length; i++) half[i] = DataUtils.toHalfFloat(texels[i]!);
    this.texture.needsUpdate = true;
  }

  /** Loads a world's biome map (`n` cells per face edge). */
  setBiomes(biome: Uint8Array, n: number, factor = 2): void {
    const m = Math.max(1, Math.floor(n / factor));
    if (m !== this.m) {
      // Three does not reallocate a GPU texture whose image changes size (see ClimateTexture).
      this.m = m;
      this.texture.dispose();
      this.texture.image = { data: new Uint16Array(6 * m * m * 4), width: m, height: m, depth: 6 };
      this.masks.dispose();
      this.masks.image = { data: new Uint8Array(6 * m * m * 4), width: m, height: m, depth: 6 };
    }
    this.fill(biomeFillTexels(biome, n, factor));
    const bytes = this.masks.image.data as Uint8Array;
    const masks = biomeMaskTexels(biome, n, factor);
    for (let i = 0; i < masks.length; i++) bytes[i] = Math.round(masks[i]! * 255);
    this.masks.needsUpdate = true;
  }

  /** Linear land fill (rgb) and farmability (a) at a direction. */
  sample(dir: V3): Node<'vec4'> {
    const { face, uv } = cubeFaceUv(dir);
    return texture(this.texture, uv).depth(face).level(int(0)) as Node<'vec4'>;
  }

  /** Pattern masks at a direction: desert, tundra, ice, wetland (0..1). */
  sampleMasks(dir: V3): Node<'vec4'> {
    const { face, uv } = cubeFaceUv(dir);
    return texture(this.masks, uv).depth(face).level(int(0)) as Node<'vec4'>;
  }

  dispose(): void {
    this.texture.dispose();
    this.masks.dispose();
  }
}
