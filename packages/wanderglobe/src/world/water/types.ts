/**
 * The water stage's shared types (docs/water/, D-993). A **water plan** gives every reach of the
 * global river network its form: a channel type, a bankfull discharge, a width, a depth, banks,
 * a valley and events. The river index carries it as two parallel records per segment: the twelve
 * fields every reader knows (`riverIndex.ts`) and the `EXTRA_FIELDS` below, which only the carving,
 * the water's drawing and its queries read.
 */

/**
 * The version of the plan's output. A stored record that was made against the rivers (the road
 * alignments, the seams) holds only for the version it was made with.
 */
export const WATER_VERSION = 3;

export const ChannelType = {
  /** Steep mountain streams: steps, pools and boulders. */
  Cascade: 0,
  /** Single channels too steep to meander and too poor in gravel to braid. */
  Straight: 1,
  Meandering: 2,
  /** Many shifting threads over gravel: glacial outwash and mountain fronts. */
  Braided: 3,
  /** A few stable threads round vegetated islands: wetlands. */
  Anastomosing: 4,
  /** A desert's sandy bed, dry but for floods. */
  Wash: 5,
  /** A delta's arm. */
  Distributary: 6,
  /** A loop cut off from its river: standing water. */
  Oxbow: 7,
} as const;
export type ChannelType = (typeof ChannelType)[keyof typeof ChannelType];

export const CHANNEL_TYPE_NAMES: readonly string[] = [
  'cascade',
  'straight',
  'meandering',
  'braided',
  'anastomosing',
  'wash',
  'distributary',
  'oxbow',
];

/** Words of a segment's extra record; `…A` at its upstream end, `…B` at its downstream end. */
export const EX = {
  /** Depth of the bed at the thalweg under the water's surface (m). */
  depthA: 0,
  depthB: 1,
  /** Height of each bank's top over the water (m), looking downstream. */
  leftA: 2,
  leftB: 3,
  rightA: 4,
  rightB: 5,
  /** The bend: −1 to 1, positive where the outer bank is the left one. */
  skewA: 6,
  skewB: 7,
  /** Half-width of the valley floor past the left bank (m); the right one's is `rightFloorA`. */
  floorA: 8,
  floorB: 9,
  /** Slope of the valley's wall past its floor (m/m). */
  wallA: 10,
  wallB: 11,
  /** The valley's form: 0 a V, 1 a glacial trough. */
  trough: 12,
  /** Stepped, near-vertical walls: 0 none, 1 a canyon in layered rock. */
  canyon: 13,
  /** Height of the natural levees over the floodplain (m). */
  levee: 14,
  /** Threads: 0 a single channel, 1 fully braided. */
  braid: 15,
  /** Top of the bars between threads over the water (m). */
  bar: 16,
  /** Distance along the river (m), running on from the main tributary. */
  stationA: 17,
  stationB: 18,
  /** `ChannelType`, plus `EX_FLAGS`. */
  type: 19,
  /** White water, 0 to 1. */
  whiteA: 20,
  whiteB: 21,
  /** Suspended sediment (mg/l). */
  silt: 22,
  /** Mean speed of the water (m/s). */
  speed: 23,
  /** River terraces past the floodplain: 0 none, 1 full. */
  terrace: 24,
  /** A number per river in [0, 1) that varies its patterns. */
  phase: 25,
  rightFloorA: 26,
  rightFloorB: 27,
  /** Bankfull discharge (m³/s). */
  flood: 28,
  /** Mean depth of the valley's cut below the global ground (m). */
  cut: 29,
  /** Distance along the river in its own widths: the clock of its patterns. */
  turnsA: 30,
  turnsB: 31,
} as const;
export const EXTRA_FIELDS = 32;

/** The channels' patterns repeat after this many widths (`channelSection.ts`). */
export const PATTERN_PERIOD = 64;

/** Flags added to the type word. */
export const EX_FLAGS = {
  /** No water stands or flows here: a wash. */
  dry: 16,
  /** A small stream (`streams.ts`): roads cross it on a culvert, nothing protects its channel. */
  stream: 32,
  /** The reach lies in a lake or the sea: no channel is cut. */
  drowned: 64,
  /** The face of a waterfall: the segment runs from its lip to its foot. */
  fall: 128,
  /** The plunge pool below a fall: nothing of it reaches up past the face. */
  foot: 256,
  /**
   * A stream's reach whose neighbor upstream, or downstream, falls about as steeply: its banks' level
   * runs on past that end as the reach falls (`channelSection.ts`).
   */
  runsUp: 512,
  runsDown: 1024,
} as const;

/** The channel type of a packed type word. */
export function channelTypeOf(word: number): ChannelType {
  return (word & 15) as ChannelType;
}
