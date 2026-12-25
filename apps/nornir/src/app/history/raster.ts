/**
 * The map's pixels. For a view of the globe: which region each pixel shows, found from the
 * borders' lines so that fills and lines agree, and how light the ground is there. A year then
 * only looks its colors up, region by region, so the timeline can be dragged.
 */
import { CUBE_FACES, Vec3d } from '@nickelm/wanderglobe/core';
import type { CubeGrid } from '@nickelm/wanderglobe/core';
import type { HistorySnapshot } from '../../history/snapshot/format';
import type { Mesh } from './mesh';
import { groundOf, mix } from './palette';
import type { Rgb, Theme } from './palette';
import type { Dir, Projection } from './projection';

/** Steps of light a fill is drawn in. */
export const SHADES = 32;

/** Channels of the ground's texture: land color, light, sea color. */
const CHANNELS = 7;

/** The coarse grid as six textures with a margin of one cell, for smooth sampling over seams. */
export class Ground {
  private readonly side: number;
  private readonly texels: Uint8Array;
  private readonly at = new Vec3d();

  constructor(
    private readonly grid: CubeGrid,
    private readonly snapshot: Readonly<HistorySnapshot>,
    theme: Theme,
  ) {
    const { n } = grid;
    const { height, biome, region } = snapshot.grid;
    const count = grid.cellCount;
    const cells = new Uint8Array(count * CHANNELS);
    const at = grid.centers;
    for (let c = 0; c < count; c++) {
      const land = region[c] >= 0;
      // Color: the cell's own on its side of the coast, its neighbors' beyond it.
      const color = (wantLand: boolean): Rgb => {
        const near = [c];
        for (let k = 0; k < 8; k++) near.push(grid.neighbors8[c * 8 + k]);
        for (const q of near) {
          if (q < 0 || region[q] >= 0 !== wantLand) continue;
          if (wantLand) return groundOf(biome[q], theme.dark);
          if (biome[q] === 3) return groundOf(3, theme.dark);
          return mix(theme.sea, theme.deep, Math.min(1, -height[q] / 2600));
        }
        return wantLand ? theme.wild : theme.sea;
      };
      cells.set(color(true), c * CHANNELS);
      cells.set(color(false), c * CHANNELS + 4);
      // Light from the northwest on the slope of the ground.
      const [x, y, z] = [at[3 * c], at[3 * c + 1], at[3 * c + 2]];
      const flat = Math.max(1e-6, Math.hypot(x, z));
      let [west, north] = [0, 0];
      for (let k = 0; k < 8; k++) {
        const q = grid.neighbors8[c * 8 + k];
        if (q < 0) continue;
        const dh = Math.max(0, height[q]) - Math.max(0, height[c]);
        const [dx, dy, dz] = [at[3 * q] - x, at[3 * q + 1] - y, at[3 * q + 2] - z];
        const east = (dx * z - dz * x) / flat;
        const up = dy;
        const l = Math.hypot(east, up) || 1;
        west -= (dh * east) / l;
        north += (dh * up) / l;
      }
      // Ground that rises to the southeast faces the light.
      const slope = land ? (-west - north) / 1500 : 0;
      const high = land ? Math.min(1, height[c] / 1200) : 0;
      cells[c * CHANNELS + 3] = Math.round(
        255 * Math.max(0, Math.min(1, 0.56 + slope * 0.95 + high * 0.1)),
      );
    }
    this.side = n + 2;
    this.texels = new Uint8Array(6 * this.side * this.side * CHANNELS);
    for (let f = 0; f < 6; f++)
      for (let j = -1; j <= n; j++)
        for (let i = -1; i <= n; i++) {
          const cell = grid.cellAtFaceCoords(f, i + 0.5, j + 0.5);
          this.texels.set(
            cells.subarray(cell * CHANNELS, (cell + 1) * CHANNELS),
            ((f * this.side + j + 1) * this.side + i + 1) * CHANNELS,
          );
        }
  }

  /** Bilinear sample at a direction: red, green, blue and light of the land, or of the sea. */
  sample(x: number, y: number, z: number, sea: boolean, out: Uint8ClampedArray): void {
    const ax = Math.abs(x);
    const ay = Math.abs(y);
    const az = Math.abs(z);
    const f =
      ax >= ay && ax >= az ? (x >= 0 ? 0 : 1) : ay >= az ? (y >= 0 ? 2 : 3) : z >= 0 ? 4 : 5;
    const { normal: N, uAxis: U, vAxis: V } = CUBE_FACES[f];
    const d = x * N.x + y * N.y + z * N.z;
    const n = this.side - 2;
    const s = (2 / Math.PI) * n;
    const u = Math.atan((x * U.x + y * U.y + z * U.z) / d) * s + n / 2 + 0.5;
    const v = Math.atan((x * V.x + y * V.y + z * V.z) / d) * s + n / 2 + 0.5;
    const i = Math.min(n, Math.floor(u));
    const j = Math.min(n, Math.floor(v));
    const fu = u - i;
    const fv = v - j;
    const p = ((f * this.side + j) * this.side + i) * CHANNELS;
    const q = p + this.side * CHANNELS;
    const t = this.texels;
    const [w00, w10, w01, w11] = [(1 - fu) * (1 - fv), fu * (1 - fv), (1 - fu) * fv, fu * fv];
    const first = sea ? 4 : 0;
    for (let k = 0; k < (sea ? 3 : 4); k++) {
      const o = first + k;
      out[k] =
        t[p + o] * w00 + t[p + CHANNELS + o] * w10 + t[q + o] * w01 + t[q + CHANNELS + o] * w11;
    }
  }

  /** The region of the cell at a direction, for what the lines cannot say. */
  regionAt(d: Dir): number {
    return this.snapshot.grid.region[this.grid.cellOfDirection(this.at.set(d[0], d[1], d[2]))];
  }
}

/** One view of the globe in pixels. */
export interface Raster {
  width: number;
  height: number;
  /** Raster pixels per CSS pixel. */
  ratio: number;
  /** Region of every pixel: −1 sea, −2 off the globe. */
  region: Int16Array;
  /** The land's pixels sorted by region: those of region r are [starts[r], starts[r + 1]). */
  starts: Uint32Array;
  pixels: Uint32Array;
  /** Light 0..SHADES−1 of each, and its color as bare ground and as unclaimed land. */
  shade: Uint8Array;
  ground: Uint32Array;
  wild: Uint32Array;
  /** The picture: sea and rim are done, the land is `paint`'s. */
  image: ImageData;
}

/** Points of the mesh on a view, and which could not be placed. */
export interface Projected {
  x: Float32Array;
  y: Float32Array;
}

export function projectMesh(mesh: Mesh, view: Projection): Projected {
  const count = mesh.points.length / 3;
  const x = new Float32Array(count);
  const y = new Float32Array(count);
  const at: [number, number] = [0, 0];
  for (let i = 0; i < count; i++) {
    const p = mesh.points;
    const ok = view.project(p[3 * i], p[3 * i + 1], p[3 * i + 2], at);
    x[i] = ok ? at[0] : NaN;
    y[i] = at[1];
  }
  return { x, y };
}

/** Little-endian RGBA, as `ImageData` keeps it. */
export const pack = (r: number, g: number, b: number): number =>
  ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;

export function buildRaster(
  mesh: Mesh,
  points: Projected,
  view: Projection,
  ground: Ground,
  regions: number,
  theme: Theme,
  ratio: number,
): Raster {
  const width = Math.max(1, Math.round(view.width * ratio));
  const height = Math.max(1, Math.round(view.height * ratio));

  // Where the borders cross each row, and what lies to the right of the crossing.
  const arcs = mesh.left.length;
  const jump = view.scale * ratio * 0.7;
  const counts = new Uint32Array(height + 1);
  let xs = new Float32Array(0);
  let sides = new Int16Array(0);
  let fill = counts;
  for (const pass of [0, 1]) {
    for (let a = 0; a < arcs; a++) {
      const left = mesh.left[a];
      const right = mesh.right[a];
      for (let k = mesh.offsets[a] + 1; k < mesh.offsets[a + 1]; k++) {
        const y0 = points.y[k - 1] * ratio - 0.5;
        const y1 = points.y[k] * ratio - 0.5;
        const lo = Math.max(0, Math.ceil(Math.min(y0, y1)));
        const hi = Math.min(height, Math.ceil(Math.max(y0, y1)));
        if (lo >= hi) continue;
        const x0 = points.x[k - 1] * ratio;
        const x1 = points.x[k] * ratio;
        // An edge through the point opposite the center runs all round the rim: leave it out.
        if (!(Math.abs(x1 - x0) + Math.abs(y1 - y0) < jump)) continue;
        for (let row = lo; row < hi; row++) {
          if (pass === 0) counts[row + 1]++;
          else {
            const at = fill[row]++;
            xs[at] = x0 + ((x1 - x0) * (row - y0)) / (y1 - y0);
            // Going down the screen, the line's left is the right-hand side.
            sides[at] = y1 > y0 ? left : right;
          }
        }
      }
    }
    if (pass === 0) {
      for (let row = 0; row < height; row++) counts[row + 1] += counts[row];
      xs = new Float32Array(counts[height]);
      sides = new Int16Array(counts[height]);
      fill = counts.slice();
    }
  }

  const region = new Int16Array(width * height).fill(-2);
  const starts = new Uint32Array(regions + 2);
  const dir: Dir = [0, 0, 0];
  const rim = 2 * view.scale * ratio;
  for (let row = 0; row < height; row++) {
    const y = row + 0.5 - height / 2;
    if (Math.abs(y) >= rim) continue;
    const half = Math.sqrt(rim * rim - y * y);
    const from = Math.max(0, Math.ceil(width / 2 - half - 0.5));
    const to = Math.min(width, Math.floor(width / 2 + half - 0.5) + 1);
    const a = counts[row];
    const b = counts[row + 1];
    for (let i = a + 1; i < b; i++) {
      const x = xs[i];
      const s = sides[i];
      let j = i - 1;
      for (; j >= a && xs[j] > x; j--) {
        xs[j + 1] = xs[j];
        sides[j + 1] = sides[j];
      }
      xs[j + 1] = x;
      sides[j + 1] = s;
    }
    let now = -1;
    if (view.invert((width / 2 - half) / ratio + 0.5, (row + 0.5) / ratio, dir))
      now = ground.regionAt(dir);
    let x = from;
    for (let i = a; i <= b; i++) {
      const until = i === b ? to : Math.min(to, Math.max(from, Math.ceil(xs[i] - 0.5)));
      if (until > x) {
        region.fill(now, row * width + x, row * width + until);
        if (now >= 0) starts[now + 2] += until - x;
        x = until;
      }
      if (i < b) now = sides[i];
    }
  }
  for (let r = 0; r <= regions; r++) starts[r + 1] += starts[r];
  const total = starts[regions + 1];
  const pixels = new Uint32Array(total);
  const shade = new Uint8Array(total);
  const landColor = new Uint32Array(total);
  const wild = new Uint32Array(total);

  const image = new ImageData(width, height);
  const out = new Uint32Array(image.data.buffer);
  const rgb = new Uint8ClampedArray(4);
  const [wr, wg, wb] = theme.wild;
  const { c, e, n } = view;
  const k = 1 / (view.scale * ratio);
  for (let row = 0; row < height; row++) {
    const y = (height / 2 - row - 0.5) * k;
    // The sea is smooth, so four pixels share a sample.
    let sea = 0;
    let sampled = -9;
    for (let col = 0; col < width; col++) {
      const p = row * width + col;
      const r = region[p];
      if (r === -2) continue;
      if (r === -1) {
        if (row % 2 === 1 && row > 0 && region[p - width] === -1) {
          out[p] = out[p - width];
          continue;
        }
        if (col - sampled < 2) {
          out[p] = sea;
          continue;
        }
      }
      const x = (col + 0.5 - width / 2) * k;
      const r2 = Math.min(4, x * x + y * y);
      const cos = 1 - r2 / 2;
      const s = Math.sqrt(1 - r2 / 4);
      const dx = cos * c[0] + s * (x * e[0] + y * n[0]);
      const dy = cos * c[1] + s * (x * e[1] + y * n[1]);
      const dz = cos * c[2] + s * (x * e[2] + y * n[2]);
      ground.sample(dx, dy, dz, r === -1, rgb);
      if (r === -1) {
        sea = pack(rgb[0], rgb[1], rgb[2]);
        sampled = col;
        out[p] = sea;
        continue;
      }
      const at = starts[r + 1]++;
      pixels[at] = p;
      const light = rgb[3] / 255;
      shade[at] = Math.min(SHADES - 1, light * SHADES);
      const lit = 0.72 + 0.5 * light;
      const u = Math.min(255, rgb[0] * lit) | 0;
      const v = Math.min(255, rgb[1] * lit) | 0;
      const w = Math.min(255, rgb[2] * lit) | 0;
      landColor[at] = pack(u, v, w);
      const pale = 0.62;
      wild[at] = pack(
        (u + (wr - u) * pale) | 0,
        (v + (wg - v) * pale) | 0,
        (w + (wb - w) * pale) | 0,
      );
    }
  }
  return {
    width,
    height,
    ratio,
    region,
    starts,
    pixels,
    shade,
    ground: landColor,
    wild,
    image,
  };
}

/** What a region is filled with: a color, bare ground, or pale unclaimed land. */
export type Fill = number;
export const FILL_GROUND = -1;
export const FILL_WILD = -2;
export const rgbFill = ([r, g, b]: Rgb): Fill => (r << 16) | (g << 8) | b;

/** Strokes laid over a region's fill. */
export const MARK_NONE = 0;
export const MARK_WAR = 1;
export const MARK_SICK = 2;

/**
 * Paints the land into the picture. Only regions whose fill or marks differ from `last` are
 * touched; pass the same arrays again to scrub, or fill `last` with −9 to paint everything.
 */
export function paint(
  raster: Raster,
  fills: Int32Array,
  marks: Uint8Array,
  inks: { war: Rgb; sick: Rgb },
  last: Int32Array,
): boolean {
  const { starts, pixels, shade, ground, wild, width } = raster;
  const out = new Uint32Array(raster.image.data.buffer);
  const ramp = new Uint32Array(SHADES);
  const period = Math.max(5, Math.round(6 * raster.ratio));
  const thick = Math.max(1, Math.round(1.3 * raster.ratio));
  let changed = false;
  for (let r = 0; r < fills.length; r++) {
    const key = fills[r] * 4 + marks[r];
    if (last[r] === key) continue;
    last[r] = key;
    changed = true;
    const from = starts[r];
    const to = starts[r + 1];
    const fill = fills[r];
    if (fill >= 0) {
      const [fr, fg, fb] = [fill >> 16, (fill >> 8) & 255, fill & 255];
      for (let s = 0; s < SHADES; s++) {
        const lit = 0.79 + (0.38 * (s + 0.5)) / SHADES;
        ramp[s] = pack(
          Math.min(255, fr * lit) | 0,
          Math.min(255, fg * lit) | 0,
          Math.min(255, fb * lit) | 0,
        );
      }
      for (let i = from; i < to; i++) out[pixels[i]] = ramp[shade[i]];
    } else {
      const plain = fill === FILL_GROUND ? ground : wild;
      for (let i = from; i < to; i++) out[pixels[i]] = plain[i];
    }
    if (marks[r] === MARK_NONE) continue;
    const [ir, ig, ib] = marks[r] === MARK_WAR ? inks.war : inks.sick;
    for (let i = from; i < to; i++) {
      const p = pixels[i];
      const x = p % width;
      const y = Math.floor(p / width);
      // War is hatched; sickness is spotted, every other row half a step on.
      const on =
        marks[r] === MARK_WAR
          ? (x + y) % period < thick
          : y % period <= thick &&
            (x + (Math.floor(y / period) % 2) * (period >> 1)) % period <= thick;
      if (!on) continue;
      const c = out[p];
      out[p] = pack(
        ((c & 255) + ir * 3) >> 2,
        (((c >> 8) & 255) + ig * 3) >> 2,
        (((c >> 16) & 255) + ib * 3) >> 2,
      );
    }
  }
  return changed;
}
