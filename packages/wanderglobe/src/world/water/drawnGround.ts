/**
 * The ground the terrain draws, before any water: the tile kernel's own heights at level 3 (384 m
 * between samples), over the whole world. The kernel raises hills, ridges and dells of tens to
 * hundreds of meters on the global grid's ground, which only it knows. A water plan that read the
 * global grid alone would lay its rivers across them, in trenches and on dams; with this map its
 * valleys follow the land that is there.
 *
 * It is generated once per world in about 400 tiles, of which the ones with land are kept.
 */
import { cubeFaceUvToDirection, directionToCubeFace } from '../../core/coords';
import type { CubeFace, CubeFaceUv } from '../../core/coords';
import { tileSampleIndex, TILE_TEXELS } from '../../core/tiles';
import type { TileKey } from '../../core/tiles';
import { Vec3d } from '../../core/vec3d';
import type { TileData } from '../gpu/tileSynth';
import { bicubicMapSampler, catmullRom } from './ground';

export const DRAWN_GROUND = {
  level: 3,
  /** Tiles generated at once. */
  batch: 8,
  /** Meters per unit of the stored heights. */
  unit: 0.25,
  /** Counts up with every change of the stored form or of the kernel's ground without water. */
  version: 1,
};

export type Ground = (d: Readonly<Vec3d>) => number;

/** What gives the kernel's bare ground: a tile synthesizer whose water is still to come. */
export interface BareTiles {
  bare(keys: readonly TileKey[]): Promise<TileData[]>;
}

export class DrawnGround {
  /** `tiles`: per level-3 tile its texel centers' heights in `DRAWN_GROUND.unit`, null over the sea. */
  constructor(readonly tiles: readonly (Int16Array | null)[]) {}

  /** The ground at a direction; where no tile is kept, `global`'s. */
  sampler(global: Ground): Ground {
    const n = TILE_TEXELS << DRAWN_GROUND.level;
    const per = 1 << DRAWN_GROUND.level;
    const { unit } = DRAWN_GROUND;
    const { tiles } = this;
    const uv: CubeFaceUv = { face: 0, u: 0, v: 0 };
    const uw: CubeFaceUv = { face: 0, u: 0, v: 0 };
    const w = new Vec3d();
    const texel = (face: number, i: number, j: number): number => {
      const x = Math.floor(i / TILE_TEXELS);
      const y = Math.floor(j / TILE_TEXELS);
      const t = tiles[(face * per + y) * per + x];
      if (t) return t[(j - y * TILE_TEXELS) * TILE_TEXELS + i - x * TILE_TEXELS]! * unit;
      cubeFaceUvToDirection(face as CubeFace, (i + 0.5) / n, (j + 0.5) / n, w);
      return global(w);
    };
    const at = (face: number, i: number, j: number): number => {
      if (i >= 0 && j >= 0 && i < n && j < n) return texel(face, i, j);
      cubeFaceUvToDirection(face as CubeFace, (i + 0.5) / n, (j + 0.5) / n, w);
      directionToCubeFace(w, uw);
      const ci = Math.min(n - 1, Math.max(0, Math.floor(uw.u * n)));
      const cj = Math.min(n - 1, Math.max(0, Math.floor(uw.v * n)));
      return texel(uw.face, ci, cj);
    };
    return (d) => {
      directionToCubeFace(d, uv);
      const { face } = uv;
      const fi = uv.u * n - 0.5;
      const fj = uv.v * n - 0.5;
      const i0 = Math.floor(fi) - 1;
      const j0 = Math.floor(fj) - 1;
      const tx = fi - (i0 + 1);
      const ty = fj - (j0 + 1);
      if (i0 >= 0 && j0 >= 0) {
        // Nearly always all sixteen texels lie in one tile.
        const x = Math.floor(i0 / TILE_TEXELS);
        const y = Math.floor(j0 / TILE_TEXELS);
        const i = i0 - x * TILE_TEXELS;
        const j = j0 - y * TILE_TEXELS;
        const t = x < per && y < per ? tiles[(face * per + y) * per + x] : null;
        if (t && i <= TILE_TEXELS - 4 && j <= TILE_TEXELS - 4) {
          const o = j * TILE_TEXELS + i;
          const row = (q: number) =>
            catmullRom(t[q]! * unit, t[q + 1]! * unit, t[q + 2]! * unit, t[q + 3]! * unit, tx);
          return catmullRom(
            row(o),
            row(o + TILE_TEXELS),
            row(o + 2 * TILE_TEXELS),
            row(o + 3 * TILE_TEXELS),
            ty,
          );
        }
      }
      const row = (j: number) =>
        catmullRom(
          at(face, i0, j),
          at(face, i0 + 1, j),
          at(face, i0 + 2, j),
          at(face, i0 + 3, j),
          tx,
        );
      return catmullRom(row(j0), row(j0 + 1), row(j0 + 2), row(j0 + 3), ty);
    };
  }
}

/** Generates the drawn ground of a world with the global heights `height` (`n` cells a face). */
export async function drawnGround(
  source: BareTiles,
  height: Float32Array,
  n: number,
): Promise<DrawnGround> {
  const per = 1 << DRAWN_GROUND.level;
  const cells = n / per;
  const tiles: (Int16Array | null)[] = new Array<Int16Array | null>(6 * per * per).fill(null);
  const keys: TileKey[] = [];
  for (let face = 0; face < 6; face++)
    for (let y = 0; y < per; y++)
      for (let x = 0; x < per; x++) {
        let land = false;
        for (let j = 0; j < cells && !land; j++)
          for (let i = 0; i < cells && !land; i++)
            land = height[(face * n + y * cells + j) * n + x * cells + i]! > 0;
        if (land) keys.push({ face: face as CubeFace, level: DRAWN_GROUND.level, x, y });
      }
  for (let i = 0; i < keys.length; i += DRAWN_GROUND.batch)
    for (const { key, height: h } of await source.bare(keys.slice(i, i + DRAWN_GROUND.batch))) {
      const out = new Int16Array(TILE_TEXELS * TILE_TEXELS);
      for (let y = 0; y < TILE_TEXELS; y++)
        for (let x = 0; x < TILE_TEXELS; x++) {
          // The samples stand on the texels' corners.
          const z =
            0.25 *
            (h[tileSampleIndex(x, y)]! +
              h[tileSampleIndex(x + 1, y)]! +
              h[tileSampleIndex(x, y + 1)]! +
              h[tileSampleIndex(x + 1, y + 1)]!);
          out[y * TILE_TEXELS + x] = Math.max(
            -32768,
            Math.min(32767, Math.round(z / DRAWN_GROUND.unit)),
          );
        }
      tiles[(key.face * per + key.y) * per + key.x] = out;
    }
  return new DrawnGround(tiles);
}

/** The ground a water plan reads: the drawn one where there is one, else the global grid's. */
export function planGround(
  height: Float32Array,
  n: number,
  drawn: DrawnGround | null | undefined,
): Ground {
  const global = bicubicMapSampler(height, n);
  return drawn ? drawn.sampler(global) : global;
}
