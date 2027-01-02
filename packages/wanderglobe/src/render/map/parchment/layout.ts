/** Where the framed ground lies in the parchment picture (WP-2.295), and the colors of its inks. */

/** The paper's margin round the framed ground, as a share of the picture's side. */
export const PARCHMENT_MARGIN = 0.07;

export interface ParchmentLayout {
  /** The picture's side (px) and the pens' unit: 1 at 1024 px. */
  size: number;
  u: number;
  /** The framed ground: its west and north edge, and its side (px). */
  x0: number;
  y0: number;
  field: number;
  metersPerPixel: number;
  /** The ground alone, to the picture's edge: a piece that a round map slides over. */
  bare: boolean;
}

/** How a picture is laid out: the pens' size against a sheet's, and whether it is the ground alone. */
export interface SheetCut {
  ink?: number;
  bare?: boolean;
}

export function parchmentLayout(size: number, side: number, cut: SheetCut = {}): ParchmentLayout {
  const { ink = 1, bare = false } = cut;
  const x0 = bare ? 0 : size * PARCHMENT_MARGIN;
  const field = size - 2 * x0;
  // A bare piece has pixels for its scale, and its pens the size they are asked for.
  const u = bare ? ink : (ink * size) / 1024;
  return { size, u, x0, y0: x0, field, metersPerPixel: side / field, bare };
}

/** Pixels right and down of a place `x` m east and `y` m north of the middle. */
export const toPixel = (l: ParchmentLayout, x: number, y: number): [number, number] => [
  l.size / 2 + x / l.metersPerPixel,
  l.size / 2 - y / l.metersPerPixel,
];

/** Sepia, oak gall and a few washes: what a mapmaker's table holds. */
export const INK = {
  paper: [233, 215, 174] as const,
  line: '#3a2818',
  soft: 'rgba(74, 50, 28, 0.62)',
  faint: 'rgba(92, 64, 36, 0.4)',
  /** Water: its wash, its shore's line, its lines along the shore, its names. */
  water: '#b9cdc0',
  shore: '#35545c',
  ripple: 'rgba(58, 98, 106, 0.5)',
  waterName: '#2c4f5c',
  dry: 'rgba(120, 88, 52, 0.7)',
  /** Roads: their case and their fill. */
  road: '#f5e7c3',
  roadCase: '#4a301b',
  track: '#6b4426',
  /** Woods: the wash under them, a crown's two tones and its line. */
  wood: [122, 138, 82] as const,
  crown: '#b9bd84',
  crownShade: '#8b9a60',
  fir: '#a3ae7c',
  firShade: '#73875a',
  treeLine: '#45472a',
  hedge: '#5f6b3c',
  name: '#2c1c10',
} as const;
