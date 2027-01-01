/**
 * The flowers' sorts (WP-2.160b), as data: how each looks, where it grows and when it flowers.
 * `render/world/ground/bloom.ts` has the rule that reads them, `workers/flowerPaint.ts` paints their heads.
 */

/** How a sort's head is painted (`flowerAtlas.ts`) and stands (`flowerLayer.ts`). */
export type FlowerShape =
  'daisy' | 'buttercup' | 'poppy' | 'cornflower' | 'cushion' | 'spike' | 'gold' | 'iris' | 'bell';

export interface FlowerSort {
  readonly name: FlowerShape;
  /** The head's own color as it is seen from afar (sRGB): its picture's mean (a test holds it). */
  readonly color: number;
  /** The head's width and, of a spike, its height (m). */
  readonly size: number;
  readonly tall?: number;
  /** How high it stands, over the height of the grass round it. */
  readonly height: number;
  /** How far its rim rises over its middle (negative: hangs), over its half width. */
  readonly cup: number;
  /** The year's mean temperature (°C) and the moisture (0..1) it grows in, from and to. */
  readonly mean: readonly [number, number];
  readonly moisture: readonly [number, number];
  /** Its weeks: the middle and the half width on the growing season's −1 to 1. */
  readonly weeks: readonly [number, number];
  /** Its share beside others that grow in the same place. */
  readonly share: number;
  /** Where it grows: open ground, wet hollows of it, or a leafy wood's floor. */
  readonly ground: 'open' | 'wet' | 'woods';
}

/**
 * The sorts, in the order the drifts turn through them: neighbors in a climate lie side by side
 * (at most sixteen: three to a `packSorts`).
 */
export const FLOWER_SORTS: readonly FlowerSort[] = [
  {
    // Small cushions of pink, high up and in the cold.
    name: 'cushion',
    color: 0xe090b6,
    size: 0.15,
    height: 0.5,
    cup: 0.1,
    mean: [-9, 3],
    moisture: [0.15, 1],
    weeks: [-0.05, 0.62],
    share: 1.6,
    ground: 'open',
  },
  {
    // Moor and cool, wet heath, from the height of summer on.
    name: 'spike',
    color: 0xbd77a2,
    size: 0.085,
    tall: 0.24,
    height: 1.05,
    cup: 0,
    mean: [-1, 8],
    moisture: [0.35, 1],
    weeks: [0.3, 0.42],
    share: 1.2,
    ground: 'open',
  },
  {
    name: 'daisy',
    color: 0xebe7d2,
    size: 0.1,
    height: 1.1,
    cup: -0.12,
    mean: [2, 15],
    moisture: [0.3, 1],
    weeks: [-0.12, 0.62],
    share: 1.5,
    ground: 'open',
  },
  {
    name: 'buttercup',
    color: 0xeecb2b,
    size: 0.07,
    height: 1.2,
    cup: 0.42,
    mean: [1, 14],
    moisture: [0.4, 1],
    weeks: [-0.34, 0.42],
    share: 1,
    ground: 'open',
  },
  {
    // By water and in wet hollows.
    name: 'iris',
    color: 0x8e7cda,
    size: 0.125,
    height: 1.4,
    cup: 0.12,
    mean: [4, 27],
    moisture: [0.5, 1],
    weeks: [-0.25, 0.4],
    share: 1.5,
    ground: 'wet',
  },
  {
    name: 'cornflower',
    color: 0x5a76e2,
    size: 0.085,
    height: 1.2,
    cup: 0.15,
    mean: [7, 19],
    moisture: [0.2, 0.72],
    weeks: [-0.02, 0.46],
    share: 0.9,
    ground: 'open',
  },
  {
    name: 'poppy',
    color: 0xe0462a,
    size: 0.115,
    height: 1.25,
    cup: 0.5,
    mean: [9, 26],
    moisture: [0.16, 0.68],
    weeks: [-0.34, 0.36],
    share: 1.3,
    ground: 'open',
  },
  {
    // Dry country, for the few weeks after its rains.
    name: 'gold',
    color: 0xe6991f,
    size: 0.095,
    height: 0.95,
    cup: 0.05,
    mean: [10, 32],
    moisture: [0.05, 0.36],
    weeks: [-0.56, 0.2],
    share: 1.6,
    ground: 'open',
  },
  {
    // A leafy wood's floor, before the crowns close.
    name: 'bell',
    color: 0x727dc5,
    size: 0.085,
    tall: 0.2,
    height: 1.15,
    cup: 0,
    mean: [4, 15],
    moisture: [0.35, 1],
    weeks: [-0.74, 0.24],
    share: 1,
    ground: 'woods',
  },
];

/** A sort's place in `FLOWER_SORTS`. */
export const sortIndex = (name: FlowerShape): number =>
  FLOWER_SORTS.findIndex((s) => s.name === name);
