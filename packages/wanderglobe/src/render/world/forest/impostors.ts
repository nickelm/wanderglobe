/**
 * Octahedral impostors of the tree kit (WP-2.50): each species baked from many directions over
 * the upper hemisphere into an atlas of color, normal and depth, never of light, so that a tree
 * in the middle distance is one quad that the forest's light (canopyPaint.ts) shades live, with
 * the sun, the day and the weather, as it shades the near trees.
 *
 * - **Views.** IMPOSTOR_FRAMES² directions on a hemi-octahedron (D-278): the square's grid
 *   points map to directions above the horizon, its border to the horizon itself. A frame is an
 *   orthographic view of the tree along its direction, framed by the model's bounding sphere.
 * - **Bake.** On the CPU, at the forest layer's start: each frame rasterized at SUPERSAMPLE
 *   times its cell, with a depth buffer, then reduced to the cell; per texel the color (the kit's
 *   vertex color with its baked occlusion, unlit) and coverage, and the normal (model space) and
 *   depth along the view (of the sphere's radius). No GPU and no render target, so the bake is
 *   the same in the browser, the headless renders and the tests.
 * - **Atlas.** One 2D texture per channel set (color and coverage; normal and depth), the
 *   species side by side, each with its mip levels made on the CPU from coverage-weighted means,
 *   down to IMPOSTOR_MAX_LOD (cells of 8 texels), so a far tree's frame keeps to its cell.
 * - **Lookup** (the impostor material in forestLayer.ts). The view from the tree's center to the
 *   eye in the tree's own frame picks the triangle of three frames round it on the grid; each
 *   frame is sampled where the eye's ray meets that frame's plane, and the three are blended by
 *   their barycentric weights, so a tree turns smoothly as the eye moves round it.
 */
import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RGBAFormat,
  UnsignedByteType,
} from 'three/webgpu';
import { dropAfterUpload } from '../../common/textureUploads';

/** Frames per side of the hemi-octahedral grid (IMPOSTOR_FRAMES² views per species). */
export const IMPOSTOR_FRAMES = 8;
/** Texels per frame, per side. */
export const IMPOSTOR_CELL = 64;
/** Rasterized at this many times the cell, then reduced (antialiasing). */
const SUPERSAMPLE = 2;
/** The coarsest mip level sampled (cells of IMPOSTOR_CELL / 2^n texels). */
export const IMPOSTOR_MAX_LOD = 3;
/** Species per row of the atlas. */
export const ATLAS_COLUMNS = 4;

/** What a species is baked from: triangles (three vertices each) with normals and colors. */
export interface ImpostorSource {
  position: Float32Array;
  normal: Float32Array;
  color: Float32Array;
}

/** A species' frame: center (model space, m) and the bounding sphere's radius (m). */
export interface ImpostorBounds {
  center: [number, number, number];
  radius: number;
}

type V = [number, number, number];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: V): V => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const cross = (a: V, b: V): V => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

/** The direction (unit, y up) of hemi-octahedral coordinates (u, v) in [0, 1]². */
export function hemiOctDecode(u: number, v: number): V {
  const px = u * 2 - 1;
  const py = v * 2 - 1;
  const x = (px + py) / 2;
  const z = (px - py) / 2;
  return norm([x, Math.max(0, 1 - Math.abs(x) - Math.abs(z)), z]);
}

/** Hemi-octahedral coordinates of a direction (y below 0 is taken as the horizon). */
export function hemiOctEncode(d: V): [number, number] {
  const y = Math.max(d[1], 0);
  const s = Math.abs(d[0]) + y + Math.abs(d[2]) || 1;
  const x = d[0] / s;
  const z = d[2] / s;
  return [(x + z) * 0.5 + 0.5, (x - z) * 0.5 + 0.5];
}

/**
 * A frame's basis: `right` and `up` across the image, `forward` toward the eye. The reference
 * up is the model's y, or −z for a view from straight above (the shader's twin agrees).
 */
export function frameBasis(forward: V): { right: V; up: V; forward: V } {
  const ref: V = Math.abs(forward[1]) > 0.999 ? [0, 0, -1] : [0, 1, 0];
  const right = norm(cross(ref, forward));
  return { right, up: cross(forward, right), forward };
}

/** The bounding sphere of a species: the box's center and the farthest vertex from it. */
export function impostorBounds(src: ImpostorSource): ImpostorBounds {
  const lo: V = [Infinity, Infinity, Infinity];
  const hi: V = [-Infinity, -Infinity, -Infinity];
  const p = src.position;
  for (let i = 0; i < p.length; i += 3)
    for (let c = 0; c < 3; c++) {
      lo[c] = Math.min(lo[c]!, p[i + c]!);
      hi[c] = Math.max(hi[c]!, p[i + c]!);
    }
  const center: V = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
  let r = 0;
  for (let i = 0; i < p.length; i += 3)
    r = Math.max(r, Math.hypot(p[i]! - center[0], p[i + 1]! - center[1], p[i + 2]! - center[2]));
  return { center, radius: r * 1.02 };
}

/**
 * Bakes one species: IMPOSTOR_FRAMES² frames of IMPOSTOR_CELL² texels, as two RGBA8 images of
 * (frames × cell)² texels: color and coverage; normal (model space, 0..1) and depth along the
 * view toward the eye (−radius..radius as 0..1).
 */
export function bakeImpostor(
  src: ImpostorSource,
  bounds: ImpostorBounds = impostorBounds(src),
): { color: Uint8Array; normal: Uint8Array; size: number } {
  const N = IMPOSTOR_FRAMES;
  const cell = IMPOSTOR_CELL;
  const S = cell * SUPERSAMPLE;
  const size = N * cell;
  const color = new Uint8Array(size * size * 4);
  const normal = new Uint8Array(size * size * 4);
  const tris = src.position.length / 9;
  // Per frame: depth, color, normal at the supersampled resolution.
  const depth = new Float32Array(S * S);
  const rgb = new Float32Array(S * S * 3);
  const nrm = new Float32Array(S * S * 3);
  const sx = new Float32Array(3);
  const sy = new Float32Array(3);
  const sz = new Float32Array(3);
  const { center, radius } = bounds;
  for (let fj = 0; fj < N; fj++)
    for (let fi = 0; fi < N; fi++) {
      const { right, up, forward } = frameBasis(hemiOctDecode(fi / (N - 1), fj / (N - 1)));
      depth.fill(-Infinity);
      for (let t = 0; t < tris; t++) {
        for (let k = 0; k < 3; k++) {
          const o = t * 9 + k * 3;
          const q: V = [
            src.position[o]! - center[0],
            src.position[o + 1]! - center[1],
            src.position[o + 2]! - center[2],
          ];
          // Texel coordinates, y up (row 0 at the bottom, as the texture's v).
          sx[k] = (dot(q, right) / radius) * 0.5 * S + S / 2;
          sy[k] = (dot(q, up) / radius) * 0.5 * S + S / 2;
          sz[k] = dot(q, forward) / radius;
        }
        const area = (sx[1]! - sx[0]!) * (sy[2]! - sy[0]!) - (sx[2]! - sx[0]!) * (sy[1]! - sy[0]!);
        if (Math.abs(area) < 1e-9) continue;
        const x0 = Math.max(0, Math.floor(Math.min(sx[0]!, sx[1]!, sx[2]!)));
        const x1 = Math.min(S - 1, Math.ceil(Math.max(sx[0]!, sx[1]!, sx[2]!)));
        const y0 = Math.max(0, Math.floor(Math.min(sy[0]!, sy[1]!, sy[2]!)));
        const y1 = Math.min(S - 1, Math.ceil(Math.max(sy[0]!, sy[1]!, sy[2]!)));
        for (let y = y0; y <= y1; y++)
          for (let x = x0; x <= x1; x++) {
            const px = x + 0.5;
            const py = y + 0.5;
            const w0 = ((sx[1]! - px) * (sy[2]! - py) - (sx[2]! - px) * (sy[1]! - py)) / area;
            const w1 = ((sx[2]! - px) * (sy[0]! - py) - (sx[0]! - px) * (sy[2]! - py)) / area;
            const w2 = 1 - w0 - w1;
            if (w0 < 0 || w1 < 0 || w2 < 0) continue;
            const z = w0 * sz[0]! + w1 * sz[1]! + w2 * sz[2]!;
            const i = y * S + x;
            if (z <= depth[i]!) continue;
            depth[i] = z;
            for (let c = 0; c < 3; c++) {
              const o = t * 9 + c;
              rgb[i * 3 + c] = w0 * src.color[o]! + w1 * src.color[o + 3]! + w2 * src.color[o + 6]!;
              nrm[i * 3 + c] =
                w0 * src.normal[o]! + w1 * src.normal[o + 3]! + w2 * src.normal[o + 6]!;
            }
          }
      }
      // Reduce to the cell: coverage, and the covered texels' mean color, normal and depth.
      for (let y = 0; y < cell; y++)
        for (let x = 0; x < cell; x++) {
          let n = 0;
          const c3 = [0, 0, 0];
          const n3 = [0, 0, 0];
          let z = 0;
          for (let b = 0; b < SUPERSAMPLE; b++)
            for (let a = 0; a < SUPERSAMPLE; a++) {
              const i = (y * SUPERSAMPLE + b) * S + x * SUPERSAMPLE + a;
              if (depth[i] === -Infinity) continue;
              n++;
              for (let c = 0; c < 3; c++) {
                c3[c]! += rgb[i * 3 + c]!;
                n3[c]! += nrm[i * 3 + c]!;
              }
              z += depth[i]!;
            }
          const o = ((fj * cell + y) * size + fi * cell + x) * 4;
          if (n === 0) {
            normal[o + 3] = 128;
            continue;
          }
          const nn = norm([n3[0]!, n3[1]!, n3[2]!]);
          for (let c = 0; c < 3; c++) {
            // Linear color in 8 bits through a square root, as the shader squares it back.
            color[o + c] = Math.round(Math.sqrt(Math.min(1, Math.max(0, c3[c]! / n))) * 255);
            normal[o + c] = Math.round((nn[c]! * 0.5 + 0.5) * 255);
          }
          color[o + 3] = Math.round((n / (SUPERSAMPLE * SUPERSAMPLE)) * 255);
          normal[o + 3] = Math.round(Math.min(1, Math.max(0, (z / n) * 0.5 + 0.5)) * 255);
        }
    }
  return { color, normal, size };
}

/** One mip level down: 2 × 2 texels to one, coverage-weighted (the color's square roots kept). */
function reduce(
  color: Uint8Array<ArrayBuffer>,
  normal: Uint8Array<ArrayBuffer>,
  w: number,
  h: number,
): { color: Uint8Array<ArrayBuffer>; normal: Uint8Array<ArrayBuffer> } {
  const W = w >> 1;
  const H = h >> 1;
  const c = new Uint8Array(W * H * 4);
  const n = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let a = 0;
      const cs = [0, 0, 0];
      const ns = [0, 0, 0];
      let z = 0;
      for (let b = 0; b < 2; b++)
        for (let k = 0; k < 2; k++) {
          const o = ((y * 2 + b) * w + x * 2 + k) * 4;
          const wt = color[o + 3]!;
          a += wt;
          for (let ch = 0; ch < 3; ch++) {
            const lin = (color[o + ch]! / 255) ** 2;
            cs[ch]! += lin * wt;
            ns[ch]! += (normal[o + ch]! / 255 - 0.5) * wt;
          }
          z += normal[o + 3]! * wt;
        }
      const o = (y * W + x) * 4;
      if (a === 0) {
        n[o + 3] = 128;
        continue;
      }
      const nn = norm([ns[0]!, ns[1]!, ns[2]!]);
      for (let ch = 0; ch < 3; ch++) {
        c[o + ch] = Math.round(Math.sqrt(cs[ch]! / a) * 255);
        n[o + ch] = Math.round((nn[ch]! * 0.5 + 0.5) * 255);
      }
      c[o + 3] = Math.round(a / 4);
      n[o + 3] = Math.round(z / a);
    }
  return { color: c, normal: n };
}

/** Texels an empty texel takes its neighbors' color from, at every level (DILATE passes). */
const DILATE = 4;

/**
 * Bleeds the covered texels' color, normal and depth into the empty texels round them, up to
 * DILATE texels, within each frame of `cell` texels (never across a frame's border). Coverage
 * (alpha) stays 0 there, so a texel's color is the tree's wherever the texture filter reaches:
 * without it the filter mixed a crown's rim with the black of the empty texels, and the shader's
 * weighting by coverage darkened it twice, a ring of dark specks round every impostor.
 */
function dilate(
  color: Uint8Array<ArrayBuffer>,
  normal: Uint8Array<ArrayBuffer>,
  w: number,
  h: number,
  cell: number,
): void {
  const known = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) known[i] = color[i * 4 + 3]! > 0 ? 1 : 0;
  const next = new Uint8Array(w * h);
  for (let pass = 0; pass < DILATE; pass++) {
    next.set(known);
    for (let y = 0; y < h; y++) {
      const y0 = y - (y % cell);
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (known[i]) continue;
        const x0 = x - (x % cell);
        let n = 0;
        const sum = [0, 0, 0, 0, 0, 0, 0];
        for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy;
          if (yy < y0 || yy >= y0 + cell) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx;
            if ((dx === 0 && dy === 0) || xx < x0 || xx >= x0 + cell) continue;
            const j = yy * w + xx;
            if (!known[j]) continue;
            n++;
            for (let c = 0; c < 3; c++) sum[c]! += color[j * 4 + c]!;
            for (let c = 0; c < 4; c++) sum[3 + c]! += normal[j * 4 + c]!;
          }
        }
        if (n === 0) continue;
        for (let c = 0; c < 3; c++) color[i * 4 + c] = Math.round(sum[c]! / n);
        for (let c = 0; c < 4; c++) normal[i * 4 + c] = Math.round(sum[3 + c]! / n);
        next[i] = 1;
      }
    }
    known.set(next);
  }
}

/** The atlas of every species: two textures with their mips, and each species' bounds. */
export interface ImpostorAtlas {
  color: DataTexture;
  normal: DataTexture;
  bounds: ImpostorBounds[];
  /** Atlas size in species (columns, rows). */
  columns: number;
  rows: number;
  /** Milliseconds the bake took. */
  bakeMs: number;
}

/** Bakes every species into one atlas, `ATLAS_COLUMNS` species to a row. */
export function buildImpostorAtlas(sources: ImpostorSource[]): ImpostorAtlas {
  const t0 = performance.now();
  const side = IMPOSTOR_FRAMES * IMPOSTOR_CELL;
  const columns = Math.min(ATLAS_COLUMNS, sources.length);
  const rows = Math.ceil(sources.length / columns);
  const W = columns * side;
  const H = rows * side;
  let color = new Uint8Array(W * H * 4);
  let normal = new Uint8Array(W * H * 4);
  for (let i = 3; i < normal.length; i += 4) normal[i] = 128;
  const bounds: ImpostorBounds[] = [];
  sources.forEach((src, s) => {
    const b = impostorBounds(src);
    bounds.push(b);
    const baked = bakeImpostor(src, b);
    const ox = (s % columns) * side;
    const oy = Math.floor(s / columns) * side;
    for (let y = 0; y < side; y++) {
      color.set(baked.color.subarray(y * side * 4, (y + 1) * side * 4), ((oy + y) * W + ox) * 4);
      normal.set(baked.normal.subarray(y * side * 4, (y + 1) * side * 4), ((oy + y) * W + ox) * 4);
    }
  });
  dilate(color, normal, W, H, IMPOSTOR_CELL);
  const colorMips = [{ data: color, width: W, height: H }];
  const normalMips = [{ data: normal, width: W, height: H }];
  let w = W;
  let h = H;
  for (let l = 1; l <= IMPOSTOR_MAX_LOD; l++) {
    const r = reduce(color, normal, w, h);
    w >>= 1;
    h >>= 1;
    dilate(r.color, r.normal, w, h, IMPOSTOR_CELL >> l);
    color = r.color;
    normal = r.normal;
    colorMips.push({ data: color, width: w, height: h });
    normalMips.push({ data: normal, width: w, height: h });
  }
  const texture = (mips: { data: Uint8Array; width: number; height: number }[]) => {
    const t = new DataTexture(mips[0]!.data, W, H, RGBAFormat, UnsignedByteType);
    t.mipmaps = mips as unknown as typeof t.mipmaps;
    t.generateMipmaps = false;
    t.minFilter = LinearMipmapLinearFilter;
    t.magFilter = LinearFilter;
    t.flipY = false;
    t.needsUpdate = true;
    dropAfterUpload(t);
    return t;
  };
  return {
    color: texture(colorMips),
    normal: texture(normalMips),
    bounds,
    columns,
    rows,
    bakeMs: performance.now() - t0,
  };
}
