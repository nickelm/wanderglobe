/**
 * The marks of places on the map: a yellow dot at each city, town and village, sized by its kind, and
 * the shields a game sets on places of its own (a realm's first village, its seat). Pure TypeScript.
 */
import { settlementKind } from '../../../world/graph/graph';
import type { Point, SettlementKind, SettlementList } from '../../../world/graph/graph';
import { ZOOM_BANDS } from '../zoomBands';
import type { ZoomBand } from '../zoomBands';
import type { MapOverlays, OverlayMark, PlaceShield } from './mapOverlayModel';

/** A place a game marks: its shield in every band, and its name above every other. */
export interface GamePlace {
  /** Unit direction; a settlement's place is its own. */
  at: Readonly<Point>;
  name: string;
  shield: PlaceShield;
  /** The shield's color (sRGB hex). */
  color: number;
  /** The shield's height (CSS px); `PLACE_SIZE` when absent. */
  size?: number;
  /** The settlement it is, whose own dot and name then give way. */
  settlement?: number;
}

/** `near`: the dots of the closest look alone (`buildNearMarks`). */
export type PlaceLayer = 'towns' | 'places' | 'near';

export const PLACE_SIZE = 26;

/** A settlement's dot: its width (CSS px) and the bands it shows in; hamlets have none. */
export const TOWN_DOT: Readonly<
  Partial<Record<SettlementKind, { size: number; bands: readonly ZoomBand[] }>>
> = {
  city: { size: 12, bands: ['continent', 'region'] },
  town: { size: 9, bands: ['continent', 'region'] },
  village: { size: 6, bands: ['region'] },
};
const DOT = { color: 0xf5c542, casingColor: 0x3a2a16, casing: 1.5 } as const;
/** A hamlet's dot on the round map (CSS px of its picture). */
export const HAMLET_DOT = 4.5;
/** The pale edge round a shield, which also fills its cuts (px). */
const SHIELD_CASING = 2;

/**
 * The dots that only the small map has: the settlements whose own dot gave way to a game's shield, for
 * it draws no shields, and the hamlets within `reach` (rad) of `at`, for it is the closest look at the
 * country; none with a reach of 0. They lie under the other dots.
 */
export function buildNearMarks(
  settlements: Pick<SettlementList, 'points' | 'population'>,
  places: readonly GamePlace[],
  at: Readonly<Point>,
  reach: number,
): MapOverlays<PlaceLayer> {
  const { points, population } = settlements;
  const taken = new Set(places.map((p) => p.settlement));
  const least = reach > 0 ? Math.cos(reach) : 2;
  const marks: OverlayMark<PlaceLayer>[] = [];
  for (let i = 0; i < population.length; i++) {
    const own = TOWN_DOT[settlementKind(population[i]!)];
    if (own && !taken.has(i)) continue;
    const [x, y, z] = [points[3 * i]!, points[3 * i + 1]!, points[3 * i + 2]!];
    if (!own && x * at[0] + y * at[1] + z * at[2] < least) continue;
    const size = own?.size ?? HAMLET_DOT;
    marks.push({
      ...DOT,
      axis: [0, 0, 0],
      outline: 0,
      layer: 'near',
      shape: 'dot',
      point: [x, y, z],
      length: size,
      width: size,
      casing: own ? DOT.casing : 1,
      bands: own?.bands ?? ['region'],
    });
  }
  return { lines: [], marks: marks.sort((a, b) => a.length - b.length) };
}

/** The marks, the smaller places first, so that the greater lie over them. */
export function buildPlaceMarks(
  settlements: Pick<SettlementList, 'points' | 'population'>,
  places: readonly GamePlace[] = [],
): MapOverlays<PlaceLayer> {
  const upright = { axis: [0, 0, 0] as Point, outline: 0 };
  const taken = new Set(places.map((p) => p.settlement));
  const { points, population } = settlements;
  const towns: OverlayMark<PlaceLayer>[] = [];
  for (let i = 0; i < population.length; i++) {
    const dot = TOWN_DOT[settlementKind(population[i]!)];
    if (!dot || taken.has(i)) continue;
    towns.push({
      ...upright,
      ...DOT,
      layer: 'towns',
      shape: 'dot',
      point: [points[3 * i]!, points[3 * i + 1]!, points[3 * i + 2]!],
      length: dot.size,
      width: dot.size,
      bands: dot.bands,
    });
  }
  towns.sort((a, b) => a.length - b.length);
  const shields = places.map(({ at, shield, color, size = PLACE_SIZE }) => ({
    ...upright,
    layer: 'places' as const,
    shape: shield,
    point: [...at] as Point,
    length: size,
    width: size,
    color,
    casing: SHIELD_CASING,
    bands: ZOOM_BANDS,
  }));
  return { lines: [], marks: [...towns, ...shields] };
}
