/**
 * The `props` set's layout: the packs' four trim sheets stacked as full-width rows, so that a
 * trim repeats along u by the sampler's own wrap and no triangle needs a cut. `propsAtlas.json`
 * is this table written out for the rigid parts: u' = u0 + u · scaleU, v' = v0 + v · scaleV.
 */

/** The size of every set (px). */
export const SIZE = 1024;
/** Texels of the edge repeated round each sheet or cell (px), against bleeding in the mips. */
export const GUTTER = 8;

export interface AtlasRow {
  /** The sheet's name, without `_BaseColor.png`. */
  sheet: string;
  /** The row's first pixel and height in the atlas, gutters included. */
  y: number;
  height: number;
  /** The span of the sheet's v the row holds. */
  v: readonly [number, number];
}

export const PROPS_ROWS: readonly AtlasRow[] = [
  { sheet: 'T_Trim_Props', y: 0, height: 464, v: [0, 1] },
  { sheet: 'T_Trim_Metal', y: 464, height: 272, v: [0, 1] },
  { sheet: 'T_Trim_Furniture', y: 736, height: 160, v: [0.55, 1] },
  { sheet: 'T_Trim_Cloth', y: 896, height: 128, v: [0.5, 0.78] },
];

/** The pixels of a row that hold the sheet, without the gutters. */
export function rowInner(row: AtlasRow): { y: number; height: number } {
  return { y: row.y + GUTTER, height: row.height - 2 * GUTTER };
}

export interface AtlasCell {
  u0: number;
  v0: number;
  scaleU: number;
  scaleV: number;
  /** The sheet's v the atlas holds; a UV outside it reads another sheet. */
  covers: { v: readonly [number, number] };
  /** u may leave 0..1: the sampler repeats it. */
  repeatU: true;
}

/** The layout by the base color image's file name, as the packs' glTF names it. */
export function propsAtlas(): Record<string, AtlasCell> {
  return Object.fromEntries(
    PROPS_ROWS.map((row) => {
      const inner = rowInner(row);
      const scaleV = inner.height / SIZE / (row.v[1] - row.v[0]);
      const v0 = inner.y / SIZE - row.v[0] * scaleV;
      const cell: AtlasCell = {
        u0: 0,
        v0: Number(v0.toFixed(8)),
        scaleU: 1,
        scaleV: Number(scaleV.toFixed(8)),
        covers: { v: row.v },
        repeatU: true,
      };
      return [`${row.sheet}_BaseColor.png`, cell];
    }),
  );
}
