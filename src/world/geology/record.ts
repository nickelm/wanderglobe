/**
 * The geological record of a world (P-040, WP-2.69): what the `geology` stage writes and the rock
 * function (`rockAt.ts`) reads. Plain typed arrays and numbers, so a worker can post it and the
 * world cache can store it with the tectonic world (`WorldInfo.geology`).
 *
 * - **Domains**: connected regions that share a column, a datum and a structure; each coarse
 *   cell names its domain. The rock function looks a domain up at a direction warped by noise of
 *   1 to 5 km, so domain edges do not show the 6 km grid.
 * - **Columns**: ordered stacks of units, top first; the last unit of a column is its basement and
 *   reaches down without end.
 * - **Structure**: per domain a bed plane through the column's top: its height `datum` at the
 *   domain's anchor, plus the structural surface (the uplift's warp, per coarse cell), a regional
 *   dip (the beds descend along `dip`, whose length is the tangent of the dip) and folds (a
 *   sinusoid across the strike, along `foldAxis`).
 * - **Intrusions**: plutons (ellipses, granite below a roof height), serpentine slivers
 *   (segments along old sutures) and volcanic necks, cutting the columns.
 * - **Covers**: per coarse cell a cover rock and its thickness over the bedrock.
 */
import type { WorldSeed } from '../../core/rng';

/** The geologic setting a domain belongs to: the history's body type. */
export const GeoSetting = {
  Ocean: 0,
  Shield: 1,
  OldOrogen: 2,
  YoungOrogenCore: 3,
  FoldBelt: 4,
  Basin: 5,
  Platform: 6,
  Plateau: 7,
  Extension: 8,
  Rift: 9,
  Arc: 10,
  Hotspot: 11,
} as const;
export type GeoSetting = (typeof GeoSetting)[keyof typeof GeoSetting];

export const GEO_SETTING_NAMES: readonly string[] = [
  'ocean floor',
  'shield',
  'old orogen',
  'young orogen core',
  'fold belt',
  'basin',
  'carbonate platform',
  'plateau',
  'extension',
  'rift',
  'volcanic arc',
  'hotspot',
];

export const IntrusionKind = {
  /** A granite pluton: an ellipse in plan, granite below its roof. */
  Pluton: 0,
  /** A serpentine sliver: a segment with a half-width, through the whole column. */
  Sliver: 1,
  /** A volcanic neck: a small disc of basalt through the whole column. */
  Neck: 2,
} as const;
export type IntrusionKind = (typeof IntrusionKind)[keyof typeof IntrusionKind];

/** The era that laid a unit down (P-040's script), for the cross-sections and later readers. */
export const Era = {
  Basement: 1,
  OldOrogeny: 2,
  Basins: 3,
  Volcanism: 4,
  YoungOrogeny: 5,
} as const;
export type Era = (typeof Era)[keyof typeof Era];

/** Most coarse cells name two intrusions at most (`cellIntrusion` holds two slots per cell). */
export const INTRUSION_SLOTS = 2;
/** The basement's thickness: it reaches down without end. */
export const BASEMENT = 1e9;

export interface GeologyRecord {
  /** The world seed: the rock function's warp noise is drawn from `rng(seed, "geology")`. */
  seed: WorldSeed;
  radius: number;
  /** Coarse grid cells per face edge. */
  n: number;
  /** Domain per coarse cell. */
  domain: Uint16Array;

  domainCount: number;
  domainColumn: Uint16Array;
  domainSetting: Uint8Array;
  /** Unit direction of each domain's anchor, 3 per domain. */
  domainAnchor: Float64Array;
  /** Height (m) of the column's top at the anchor. */
  domainDatum: Float32Array;
  /** The tangent direction the beds descend toward, its length the tangent of the regional dip; 3 per domain. */
  domainDip: Float32Array;
  /** Unit tangent across the folds' strike, 3 per domain. */
  domainFoldAxis: Float32Array;
  /** Fold amplitude (m; 0 for none), wavelength (m) and phase (rad). */
  domainFoldAmp: Float32Array;
  domainFoldWave: Float32Array;
  domainFoldPhase: Float32Array;

  columnCount: number;
  /** First unit of each column in the unit arrays, and its unit count (top first, basement last). */
  columnStart: Uint16Array;
  columnLength: Uint8Array;

  unitCount: number;
  /** `RockKind` per unit. */
  unitRock: Uint8Array;
  /** Thickness (m); the basement's is `BASEMENT`. */
  unitThickness: Float32Array;
  /** Bed spacing within the unit (m): flows of a basalt stack, beds of a sandstone. */
  unitBed: Float32Array;
  /** Hardness factor on the rock's profile, 0.7 to 1.3: one sandstone a cliff-former, the next a slope. */
  unitHardness: Float32Array;
  /** A tint within the rock's family (0..3), e.g. buff to red sandstone. */
  unitTint: Uint8Array;
  /** The era that laid the unit down (`Era`). */
  unitEra: Uint8Array;

  intrusionCount: number;
  intrusionKind: Uint8Array;
  intrusionRock: Uint8Array;
  /** A pluton's or a neck's center, a sliver's first end; 3 per intrusion. */
  intrusionA: Float64Array;
  /** A pluton's major axis (unit tangent), a sliver's second end; 3 per intrusion. */
  intrusionB: Float64Array;
  /** A pluton's semi-major axis, a sliver's half-width, a neck's radius (m). */
  intrusionRadius: Float32Array;
  /** A pluton's semi-minor axis (m). */
  intrusionMinor: Float32Array;
  /** The intrusion's roof (m): its rock below, the column above. */
  intrusionRoof: Float32Array;
  /** Per coarse cell, `INTRUSION_SLOTS` intrusion indices plus one (0: none). */
  cellIntrusion: Uint16Array;

  /**
   * Era 6's structural surface per coarse cell (m): the share of the regional surface the beds
   * follow, since the uplift warped them with the land. The bed plane adds it, sampled
   * bilinearly; each domain's datum is set against it.
   */
  structure: Float32Array;

  /** Cover rock per coarse cell (`RockKind`, 0 for none). */
  cover: Uint8Array;
  /** Cover thickness per coarse cell (m). */
  coverDepth: Float32Array;

  /** The world's sea-level curve, oldest first (−1 deep sea .. 1 dry land), which the basins share. */
  seaLevel: Float32Array;
}

/** Bytes the record takes (P-040's budget: at most 4 MB in the world cache). */
export function geologyBytes(r: GeologyRecord): number {
  let b = 0;
  for (const v of Object.values(r)) if (ArrayBuffer.isView(v)) b += v.byteLength;
  return b;
}

/** The record's typed arrays, e.g. for a transfer list. */
export function geologyBuffers(r: GeologyRecord): ArrayBuffer[] {
  return Object.values(r)
    .filter((v): v is ArrayBufferView => ArrayBuffer.isView(v))
    .map((v) => v.buffer as ArrayBuffer);
}
