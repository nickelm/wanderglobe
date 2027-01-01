/**
 * What a growing settlement carries from era to era (P-065): its ground, its street net, its lots,
 * the square at its heart, and the rules its pack sets. The stages (`streets.ts`, `lanes.ts`,
 * `lots.ts`, `ramparts.ts`) each read and extend it.
 */
import { sq } from './lines';
import type { HarborPlace } from './harbor/site';
import type { Rng } from '../../../core/rng';
import { pointInPoly } from '../geom';
import type { Poly } from '../geom';
import type { SettlementInput } from '../types';
import type { StreetNet, Way } from './net';
import type { FoundingSite, SiteGround } from './site';
import type { FarmsteadRule, PlotRule, StylePack } from './stylePack';
import type { HouseType, Plot, QuarterKind } from './types';

/** A lot while the plan grows: a stretch of a street's side and the land behind it. */
export interface Lot {
  index: number;
  way: number;
  /** 0 the left side of the way, 1 its right. */
  side: 0 | 1;
  /** Arc lengths on the way of its two edges, ascending (m). */
  a0: number;
  a1: number;
  /** Counterclockwise: front (a → b), then the back. */
  polygon: Poly;
  /** Along +u of its house: the street on the right. */
  frontage: [number, number, number, number];
  depth: number;
  kind: QuarterKind;
  use: Plot['use'];
  era: number;
  /** Year taken up, or built over again. */
  year: number;
  /** Walking distance from the heart (m). */
  net: number;
  /** A building this lot is kept for. */
  /** `water`: the level (m) of the water a mill stands at; `flow`: its velocity in the plan (m/s). */
  claim: {
    type: HouseType;
    trade: string | null;
    water?: number;
    flow?: [number, number];
  } | null;
  /** Given up: merged into a neighbor. */
  gone: boolean;
  /** Laid at once with its neighbors, all alike. */
  regular: boolean;
  /** What the past did to it. */
  scar: 'none' | 'burnt' | 'rebuilt' | 'scorched' | 'abandoned' | 'ruined';
}

export interface Town {
  input: SettlementInput;
  pack: StylePack;
  ground: SiteGround;
  net: StreetNet;
  site: FoundingSite;
  lots: Lot[];
  /** The square's or green's edge (the ring street's middle line), or null. */
  square: { ring: Poly; use: 'market' | 'green' | 'yard'; way: number } | null;
  /** The walls built so far, oldest first. */
  walls: { ring: Poly; era: number; year: number; stone: boolean; standing: boolean }[];
  /** People living there in the era under way, and at its largest. */
  people: number;
  /** The homes they need. */
  homes: number;
  peak: number;
  era: number;
  year: number;
  /** Straight, even streets and lots in this era (a grid plan, or a boom). */
  regular: boolean;
  /** Where crafts gather: a unit direction from the heart, or null in a village. */
  crafts: [number, number] | null;
  /** The better houses' ground, or null. */
  high: { x: number; y: number; r: number } | null;
  /** The grid's direction (rad) in a pack that lays one. */
  axis: number;
  /** Where its harbor lies (WP-2.201); null inland, and where no shore is in reach. */
  harbor: HarborPlace | null;
  /** No room for farmsteads here: it takes up the rule's `close` lots (`growSettlement`). */
  tight: boolean;
  /** The lots with a house of a neighboring region's pack (`guests.ts`); null away from a border. */
  guests: { pack: StylePack; lots: ReadonlySet<Lot> } | null;
  rng: { lanes: Rng; lots: Rng; square: Rng; houses: Rng; marks: Rng; names: Rng };
}

/** The pack's lots for a quarter: a village's may differ from a town's. */
export function plotRule(t: Town, kind: QuarterKind): PlotRule {
  const { plots, loose } = t.pack.layout;
  if (t.tight && kind !== 'harbor') return t.pack.layout.farmsteads!.close;
  return (t.peak < TOWNLY && loose?.plots?.[kind]) || plots[kind];
}

/** What stands on a quarter's lots, with weights. */
export function mixRule(
  t: Town,
  kind: QuarterKind,
  pack = t.pack,
): Partial<Record<HouseType, number>> {
  const { mix, loose } = pack.layout;
  return (t.peak < TOWNLY && loose?.mix?.[kind]) || mix[kind];
}

/** The rule of a village or hamlet of loose farmsteads, in a pack that has them. */
export const farmsteads = (t: Town): FarmsteadRule | null =>
  (t.peak < TOWNLY && t.pack.layout.farmsteads) || null;

/** Whether houses stand wall to wall and fill their lots: in the towns of such a pack. */
export const isSolid = (t: Town): boolean => t.pack.layout.solid === true && t.peak >= TOWNLY;

/** The pack's numbers for a way's side: how deep its lots go at least. */
export const leastDepth = (t: Town, kind: QuarterKind): number =>
  Math.max(isSolid(t) ? 9 : 12, 0.62 * plotRule(t, kind).depth[0]);

/** What living outside the wall weighs, as walking distance (m). */
export const OUTSIDE = 320;

/** Whether a point lies outside the newest wall; false while there is none. */
export function beyondWall(t: Town, x: number, y: number): boolean {
  const wall = t.walls[t.walls.length - 1];
  return !!wall && !pointInPoly(x, y, wall.ring);
}

/** Whether a settlement of so many people has a town's quarters. */
export const TOWNLY = 900;

/** The quarter a front on `way` at walking distance `net` belongs to, as the town stands now. */
export function quarterAt(t: Town, way: Way, x: number, y: number, net: number): QuarterKind {
  if (way.level !== undefined) return 'harbor';
  if (t.people < TOWNLY) {
    if (way.kind === 'ring') return 'heart';
    if (way.kind === 'quay') return 'harbor';
    return net < 55 + 0.05 * t.people ? 'homes' : 'farms';
  }
  if (way.kind === 'ring') return 'market';
  if (beyondWall(t, x, y)) return 'suburb';
  if (way.kind === 'quay') return 'harbor';
  const heart = 45 + 0.9 * Math.sqrt(t.people);
  if (net < heart) return 'heart';
  if (t.crafts !== null) {
    const dx = x - t.site.x;
    const dy = y - t.site.y;
    const l = Math.sqrt(dx * dx + dy * dy) || 1;
    if (net < 3.2 * heart && (dx * t.crafts[0] + dy * t.crafts[1]) / l > 0.75) return 'craft';
  }
  if (t.high && sq(x - t.high.x) + sq(y - t.high.y) < sq(t.high.r)) return 'high';
  return 'homes';
}
