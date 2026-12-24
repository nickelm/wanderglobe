/** A straight line of the water plan along the equator, for the tests of what is put on lines. */
import { LP, LP_FIELDS } from '../../src/world/water/lines';
import { ChannelType } from '../../src/world/water/types';

export const LINE_RADIUS = 500_000;

export interface LineCase {
  /** Length and step between points (m); the line ends at longitude `end` (rad). */
  length: number;
  step?: number;
  end?: number;
  width?: number;
  flood?: number;
  depth?: number;
  /** The water's level (m) at a station. */
  level: (s: number) => number;
  /** Values that differ from the plain ones, by station. */
  set?: (s: number) => Partial<Record<keyof typeof LP, number>>;
}

/** The points of a line that runs east. */
export function waterLine(o: LineCase): Float64Array {
  const step = o.step ?? 50;
  const m = Math.round(o.length / step) + 1;
  const L = new Float64Array(m * LP_FIELDS);
  for (let i = 0; i < m; i++) {
    const s = i * step;
    const lon = (o.end ?? 0) - (o.length - s) / LINE_RADIUS;
    const values: Partial<Record<keyof typeof LP, number>> = {
      x: Math.sin(lon),
      y: 0,
      z: Math.cos(lon),
      width: o.width ?? 30,
      u: i,
      surf: o.level(s),
      step: o.level(s),
      depth: o.depth ?? 1.5,
      left: 1.2,
      right: 1.2,
      floor: 80,
      floorRight: 80,
      wall: 0.4,
      cut: 5,
      station: s,
      type: ChannelType.Straight,
      qbf: o.flood ?? 60,
      speed: 1,
      ...o.set?.(s),
    };
    for (const [k, v] of Object.entries(values)) L[i * LP_FIELDS + LP[k as keyof typeof LP]] = v;
  }
  return L;
}

/** Column `k` of a line. */
export const column = (L: Float64Array, k: keyof typeof LP): number[] =>
  Array.from({ length: L.length / LP_FIELDS }, (_, i) => L[i * LP_FIELDS + LP[k]]!);

/** The greatest rise from one value to the next. */
export const highestRise = (v: readonly number[]): number =>
  v.reduce((most, x, i) => (i > 0 ? Math.max(most, x - v[i - 1]!) : most), -Infinity);
