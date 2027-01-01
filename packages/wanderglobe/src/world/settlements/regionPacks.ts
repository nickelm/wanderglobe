/**
 * What each settlement is built with by its style region (WP-2.211, D-1265, D-1267): the region's
 * pack, and near a border a share of the neighbors' houses. A people that names its own pack
 * (`GivenCulture.pack`, D-1439) builds in that alone, wherever it lives; the regions and everyone
 * else's settlements stay as they are without it.
 */
import { SETTLEMENT_PILES } from '../graph/graph';
import type { WorldGraph } from '../graph/graph';
import { desertAt, earthenAt } from './grown/dryLands';
import { packForStyle } from './grown/packs';
import { REGION_KITS } from './regionKits';
import { regionsOf } from './regions';
import type { StyleRegions } from './regions';
import { settlementStyles } from './styles';
import type { SettlementInput } from './types';

export const BORDER = {
  /** The share of a border settlement's houses that are the neighbors'. */
  share: 0.5,
  /** How far inside a region its settlements hold none (m). */
  depth: 15_000,
} as const;

export interface RegionPacks {
  regions: StyleRegions;
  /** What settlement `i`'s input takes from its people or its region; nothing where its style says the same. */
  of(i: number): Pick<SettlementInput, 'pack' | 'people' | 'desert' | 'guests'>;
  /** The kit its region waits for, or null. */
  waits(i: number): string | null;
  /** How far inside its region it lies (m), as far as `BORDER.depth`: half the way over the border. */
  inside(i: number): { distance: number; neighbor: number };
}

const made = new WeakMap<object, RegionPacks>();

/**
 * A world's packs by its regions, made once a graph. `biomeOf` and `moistureOf` give a settlement's
 * climate; one world has one of each.
 */
export function regionPacks(
  graph: Pick<WorldGraph, 'settlements' | 'nodes' | 'radius'>,
  biomeOf: (i: number) => number,
  moistureOf: (i: number) => number,
): RegionPacks {
  let packs = made.get(graph.settlements);
  if (!packs) made.set(graph.settlements, (packs = makePacks(graph, biomeOf, moistureOf)));
  return packs;
}

function makePacks(
  graph: Pick<WorldGraph, 'settlements' | 'nodes' | 'radius'>,
  biomeOf: (i: number) => number,
  moistureOf: (i: number) => number,
): RegionPacks {
  const s = graph.settlements;
  const regions = regionsOf(graph, biomeOf, moistureOf);
  const styles = settlementStyles(graph as WorldGraph, biomeOf);
  const kitOf = (i: number) => REGION_KITS[regions.kit[regions.of[i]!]!]!;
  /** The nearest settlement of a region with another kit, both of them built. */
  const inside = (i: number): { distance: number; neighbor: number } => {
    const own = kitOf(i).pack;
    let neighbor = -1;
    let least = (2 * BORDER.depth) / graph.radius;
    least *= least;
    if (own) {
      const [x, y, z] = [s.points[3 * i]!, s.points[3 * i + 1]!, s.points[3 * i + 2]!];
      for (let k = 0; k < s.cells.length; k++) {
        const dz = s.points[3 * k + 2]! - z;
        if (dz * dz >= least || regions.of[k] === regions.of[i]) continue;
        const [dx, dy] = [s.points[3 * k]! - x, s.points[3 * k + 1]! - y];
        const d = dx * dx + dy * dy + dz * dz;
        if (d >= least || s.node[k] !== s.node[i]) continue;
        const other = kitOf(k).pack;
        if (!other || other === own) continue;
        least = d;
        neighbor = k;
      }
    }
    return { distance: 0.5 * Math.sqrt(least) * graph.radius, neighbor };
  };
  return {
    regions,
    inside,
    waits: (i) => (kitOf(i).pack ? null : kitOf(i).id),
    of: (i) => {
      const named = s.packs?.[s.culture![i]!];
      const people = named ? { people: named } : {};
      // A village on piles is of raised timber in that kit's regions (D-1410) and of the northern
      // kit everywhere else (P-068), and has no neighbors' houses.
      if (s.flags[i]! & SETTLEMENT_PILES)
        return {
          ...people,
          ...(kitOf(i).pack === 'raised-timber' ? { pack: 'raised-timber' } : {}),
        };
      const style = styles[i]!;
      const taken = (pack: string) =>
        packForStyle(style as SettlementInput['style'])?.id === pack ? {} : { pack };
      const waste = desertAt(biomeOf(i));
      const desert = waste ? { desert: waste } : {};
      if (named) return { ...people, ...desert, ...taken(named) };
      const { pack } = kitOf(i);
      // Until its region's kit is built, a settlement is what its style and climate make it.
      if (!pack)
        return earthenAt(style, biomeOf(i), moistureOf(i)) ? { pack: 'earthen-courts' } : desert;
      const own = { ...desert, ...taken(pack) };
      const { distance, neighbor } = inside(i);
      if (neighbor < 0) return own;
      return {
        ...own,
        guests: {
          pack: kitOf(neighbor).pack!,
          share: BORDER.share * (1 - distance / BORDER.depth),
          toward: bearing(s.points, i, neighbor),
        },
      };
    },
  };
}

/** The unit direction (east, north) from one settlement to another, in the first's plane. */
function bearing(p: ArrayLike<number>, i: number, k: number): [number, number] {
  const [x, y, z] = [p[3 * i]!, p[3 * i + 1]!, p[3 * i + 2]!];
  const [dx, dy, dz] = [p[3 * k]! - x, p[3 * k + 1]! - y, p[3 * k + 2]! - z];
  const h = Math.sqrt(x * x + z * z) || 1;
  const east = (z * dx - x * dz) / h;
  const north = -(y * (x * dx + z * dz)) / h + h * dy;
  const l = Math.sqrt(east * east + north * north) || 1;
  return [east / l, north / l];
}
