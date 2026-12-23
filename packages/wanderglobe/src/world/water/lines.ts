/**
 * A finished line of the water plan: a river's, a stream's or a delta arm's points with every value
 * its segments need, as rows of one array.
 */

/** Values per point of a finished line. */
export const LP = {
  x: 0,
  y: 1,
  z: 2,
  width: 3,
  u: 4,
  surf: 5,
  step: 6,
  depth: 7,
  left: 8,
  right: 9,
  skew: 10,
  floor: 11,
  wall: 12,
  trough: 13,
  canyon: 14,
  levee: 15,
  braid: 16,
  bar: 17,
  station: 18,
  type: 19,
  white: 20,
  silt: 21,
  speed: 22,
  terrace: 23,
  qbf: 24,
  /** Half-width of the valley floor past the right bank (m); `floor` is the left one's. */
  floorRight: 25,
  /** The valley's cut below the global ground (m). */
  cut: 26,
  /** Distance along the river in its own widths. */
  turns: 27,
} as const;
export const LP_FIELDS = 28;
