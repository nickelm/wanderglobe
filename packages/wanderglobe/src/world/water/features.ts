/**
 * The water's places worth finding: waterfalls, rapids, mouths, fans, lakes, springs and dams, as
 * one list per world in a fixed order. The director and the historian read it (docs/water/), so it
 * holds plain values only: a direction, a height and what the place is.
 */

export type FallCause =
  /** A hard bed over a soft one. */
  | 'caprock'
  /** The rock changes across a fault. */
  | 'fault'
  /** A small valley over the floor of a deeper one, most often a glacial trough. */
  | 'hanging';

export type WaterFeatureKind =
  | 'waterfall'
  | 'rapid'
  | 'delta'
  | 'estuary'
  | 'fan'
  | 'oxbow'
  | 'lake'
  | 'crater lake'
  | 'hot spring'
  | 'dam';

export interface WaterFeature {
  kind: WaterFeatureKind;
  /** Unit direction. */
  x: number;
  y: number;
  z: number;
  /** The water's level there (m): a fall's at its lip. */
  height: number;
  /** River line, or −1 for a stream or none. */
  river: number;
  /** A fall's drop, a run of rapids' descent, a dam's height (m); a delta's, fan's or lake's radius (m). */
  size: number;
  /** Width of the water (m). */
  width: number;
  /** Bankfull discharge (m³/s). */
  flood: number;
  cause?: FallCause;
  /** `RockKind` at a fall's lip. */
  rock?: number;
  /** Depth of a fall's plunge pool or of a lake (m); a rapid's highest single drop (m). */
  depth?: number;
  /** Length along the river (m): of a run of rapids, of the water behind a dam. */
  length?: number;
  /** Unit direction of the flow downstream, at falls and dams. */
  flow?: [number, number, number];
  /** Width of a dam's outlet (m). */
  sill?: number;
  /** A delta's form, a dam's or lake's origin. */
  form?: string;
  /** What the caller named it: a built dam's `tag`. */
  tag?: string;
}
