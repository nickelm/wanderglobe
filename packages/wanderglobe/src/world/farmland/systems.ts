/**
 * Field systems and boundary styles (P-039 section 5, D-313, WP-2.64a): what kind of fields a
 * settlement works and how it bounds them.
 *
 * - **The tradition** is a cultural region's: a plain attribute (`FieldTradition`, a field system
 *   and a boundary style it prefers), keyed today to the interim style regions (D-171) through
 *   `TRADITIONS`, and from phase 3 to the history simulation's cultures (D-046), which hand the
 *   same attribute per settlement (Rule 14). Nothing here knows the game's rules.
 * - **The ground** varies it: a settlement's own facts (`FieldGround`: the slope round it, its
 *   rock, its soil's weight, its dryness, a river beside it) decide where the tradition fits,
 *   and where it does not, the ground's own system takes over (`fieldSystemFor`): terraces on
 *   slopes, basins in dry country by a river, small walled fields on hard rock and thin soil,
 *   enclosed fields on rolling ground, open field on heavy lowland soil.
 * - **The boundary** follows the system and the ground (`boundaryFor`): stone walls on hard
 *   rock, thin soil and treeless uplands; hedges on banks in wet lowland; bunds round basins;
 *   none (headlands and balks) in open-field country.
 *
 * Deterministic: a function of the graph and the coarse maps, with one draw per settlement from
 * rng(seed, "field-systems") in settlement order, which only breaks ties within a region.
 * The walls, hedges and terraces themselves are WP-2.64b and WP-2.64c; WP-2.64a draws the open
 * field's ridge-and-furrow (furlongs.ts).
 */
import * as exact from '../../core/exact';
import { directionToCubeFace } from '../../core/coords';
import { rng } from '../../core/rng';
import type { WorldSeed } from '../../core/rng';
import { Vec3d } from '../../core/vec3d';
import { Biome } from '../biomes';
import type { WorldGraph } from '../graph/graph';
import { SETTLEMENT_RIVER } from '../graph/graph';
import { Rock, rockOf } from '../lithology';
import { KIT_STYLES, kitOfPack } from '../settlements/regionKits';
import { regionsOf } from '../settlements/regions';
import { settlementStyles } from '../settlements/styles';
import { Style } from '../settlements/types';

/** The field systems of P-039's table. */
export const FieldSystem = {
  /** Ridge-and-furrow in furlongs, headlands between them: lowland villages on heavy soil. */
  OpenField: 0,
  /** Irregular fields within hedges or walls: rolling lowland, scattered farmsteads. */
  Enclosed: 1,
  /** Stone walls, clearance cairns, little relief: uplands, hard rock, thin soil. */
  SmallWalled: 2,
  /** Steps along the contour (lynchets): slopes near settlements (WP-2.64b draws them). */
  Terraces: 3,
  /** Low earth bunds round level plots, channels between: dry valleys with a river. */
  Basins: 4,
} as const;
export type FieldSystem = (typeof FieldSystem)[keyof typeof FieldSystem];
export const FIELD_SYSTEM_NAMES: readonly string[] = [
  'open field',
  'enclosed fields',
  'small walled fields',
  'terraces',
  'basins',
];

/** How fields are bounded (WP-2.64c builds them; WP-2.64a assigns them). */
export const BoundaryStyle = {
  /** No boundary: headlands and balks, the furlongs' edges show. */
  Open: 0,
  /** Hedgerows on banks with a ditch (D-121). */
  Hedge: 1,
  /** Dry-stone walls. */
  Wall: 2,
  /** Post-and-rail fences. */
  Fence: 3,
  /** Low earth bunds. */
  Bund: 4,
} as const;
export type BoundaryStyle = (typeof BoundaryStyle)[keyof typeof BoundaryStyle];
export const BOUNDARY_STYLE_NAMES: readonly string[] = ['open', 'hedge', 'wall', 'fence', 'bund'];

/**
 * A cultural region's field tradition: the system it prefers where the ground allows it, the one
 * it falls back to on ground that does not, and its boundary where the ground leaves the choice.
 * The history simulation hands this per culture from phase 3 (Rule 14).
 */
export interface FieldTradition {
  system: FieldSystem;
  /** The second choice, on ground the first does not suit. */
  fallback: FieldSystem;
  boundary: BoundaryStyle;
}

/** The interim style regions' traditions (D-171): tuning, until cultures own them (D-046). */
export const TRADITIONS: Record<Style, FieldTradition> = {
  [Style.Western]: {
    system: FieldSystem.OpenField,
    fallback: FieldSystem.Enclosed,
    boundary: BoundaryStyle.Open,
  },
  [Style.Mediterranean]: {
    system: FieldSystem.Terraces,
    fallback: FieldSystem.SmallWalled,
    boundary: BoundaryStyle.Wall,
  },
  [Style.Nordic]: {
    system: FieldSystem.SmallWalled,
    fallback: FieldSystem.Enclosed,
    boundary: BoundaryStyle.Wall,
  },
  [Style.Arid]: {
    system: FieldSystem.Basins,
    fallback: FieldSystem.SmallWalled,
    boundary: BoundaryStyle.Bund,
  },
  [Style.Tropical]: {
    system: FieldSystem.Terraces,
    fallback: FieldSystem.Basins,
    boundary: BoundaryStyle.Bund,
  },
};

/** A settlement's ground, as the assignment reads it. */
export interface FieldGround {
  /** The coarse ground's slope round the settlement (m per m). */
  slope: number;
  /** Rock code (`Rock`). */
  rock: number;
  /** Relative moisture 0..1 (the climate's). */
  moisture: number;
  /** A river runs by the settlement (`SETTLEMENT_RIVER`, or discharge in its cell). */
  river: boolean;
  /** Biome code. */
  biome: number;
}

/**
 * The thresholds of the ground's rules: tuning values. The slope is the coarse grid's round the
 * settlement (cells of about 6 km on the 500 km planet, heights at its relief scale), so it ranks
 * settlements by how hilly their country is rather than measuring a field's slope: of seed
 * 1983's settlements half lie under 0.0015, nine in ten under 0.006, one in a hundred over 0.011.
 * A field's own slope gates its terraces in WP-2.64b.
 */
export const FIELD_GROUND = {
  /** Coarse slope from which a tradition that terraces steps its fields. */
  terraceSlope: 0.006,
  /** And from which any tradition terraces. */
  steepSlope: 0.011,
  /** Coarse slope under which ground counts as level lowland (open field). */
  levelSlope: 0.004,
  /** Moisture below which ground counts as dry (basins by a river). */
  dryMoisture: 0.22,
  /** Moisture above which a lowland's enclosures are hedged. */
  wetMoisture: 0.42,
} as const;

const HARD_ROCK = new Set<number>([Rock.Granite, Rock.Schist, Rock.Basalt]);
/** Heavy, deep soils: clays of shale and till, loess's deep loam, limestone's marls. */
const HEAVY_SOIL = new Set<number>([Rock.Shale, Rock.Till, Rock.Loess, Rock.Limestone]);
const TREELESS_UPLAND = new Set<number>([Biome.Moorland, Biome.Tundra, Biome.Alpine]);

/** Whether a system suits a settlement's ground. */
export function suits(system: FieldSystem, g: FieldGround): boolean {
  const T = FIELD_GROUND;
  switch (system) {
    case FieldSystem.OpenField:
      return g.slope < T.levelSlope && HEAVY_SOIL.has(g.rock) && g.moisture >= T.dryMoisture;
    case FieldSystem.Enclosed:
      return g.slope < T.steepSlope && !HARD_ROCK.has(g.rock);
    case FieldSystem.SmallWalled:
      return g.slope < T.steepSlope;
    case FieldSystem.Terraces:
      return g.slope >= T.terraceSlope;
    case FieldSystem.Basins:
      return g.slope < T.terraceSlope && g.moisture < T.dryMoisture && g.river;
    default:
      return false;
  }
}

/**
 * A settlement's field system: its tradition's where the ground suits it, else the fallback's,
 * else the ground's own (steep ground terraces, dry ground by a river takes basins, hard rock
 * small walled fields, heavy level soil open field, the rest enclosed fields). `draw` in [0, 1)
 * lets a share of a region's villages on mixed ground take the fallback (variety within a region).
 */
export function fieldSystemFor(t: FieldTradition, g: FieldGround, draw = 0.5): FieldSystem {
  const T = FIELD_GROUND;
  if (g.slope >= T.steepSlope) return FieldSystem.Terraces;
  const first = suits(t.system, g);
  const second = suits(t.fallback, g);
  // On ground that suits both, one in six takes the fallback.
  if (first && (!second || draw >= 1 / 6)) return t.system;
  if (second) return t.fallback;
  if (suits(FieldSystem.Terraces, g)) return FieldSystem.Terraces;
  if (suits(FieldSystem.Basins, g)) return FieldSystem.Basins;
  if (HARD_ROCK.has(g.rock) || TREELESS_UPLAND.has(g.biome)) return FieldSystem.SmallWalled;
  if (suits(FieldSystem.OpenField, g)) return FieldSystem.OpenField;
  return FieldSystem.Enclosed;
}

/** A settlement's boundary style, from its system, its tradition and the ground. */
export function boundaryFor(system: FieldSystem, t: FieldTradition, g: FieldGround): BoundaryStyle {
  switch (system) {
    case FieldSystem.OpenField:
      return BoundaryStyle.Open;
    case FieldSystem.SmallWalled:
      return BoundaryStyle.Wall;
    case FieldSystem.Basins:
      return BoundaryStyle.Bund;
    case FieldSystem.Terraces:
      // Stone-faced risers on hard rock or where the tradition walls; grassy ones otherwise.
      return HARD_ROCK.has(g.rock) || t.boundary === BoundaryStyle.Wall
        ? BoundaryStyle.Wall
        : BoundaryStyle.Open;
    default:
      // Enclosed: walls on hard rock and treeless uplands, hedges on banks in wet lowland,
      // else the tradition's own, a fence where that is none.
      if (HARD_ROCK.has(g.rock) || TREELESS_UPLAND.has(g.biome)) return BoundaryStyle.Wall;
      if (g.moisture >= FIELD_GROUND.wetMoisture) return BoundaryStyle.Hedge;
      return t.boundary === BoundaryStyle.Open ? BoundaryStyle.Fence : t.boundary;
  }
}

/** The coarse maps the assignment reads, at the graph's resolution (`WorldMaps`' fields). */
export interface FieldMaps {
  /** Cells per cube-face edge. */
  resolution: number;
  height: Float32Array;
  biome: Uint8Array;
  /** Rock per cell; absent reads as shale (heavy, soft). */
  lithology?: Uint8Array;
  /** Relative moisture 0..1; absent reads as 0.5. */
  moisture?: Float32Array;
  /** River discharge (m³/s); absent reads as none. */
  discharge?: Float32Array;
}

/** Discharge (m³/s) in a settlement's cell from which a river counts as beside it. */
const RIVER_DISCHARGE = 20;

/** Per settlement: its field system, boundary style, tradition's style and ground. */
export interface SettlementFields {
  system: Uint8Array;
  boundary: Uint8Array;
  /** The interim style the tradition came from (`Style`). */
  style: Uint8Array;
}

/** The coarse cell of a direction on a grid of `n` cells per face edge (CubeGrid's indexing). */
export function coarseCellOf(d: Readonly<Vec3d>, n: number): number {
  const uv = directionToCubeFace(d);
  const i = Math.min(n - 1, Math.max(0, Math.floor(uv.u * n)));
  const j = Math.min(n - 1, Math.max(0, Math.floor(uv.v * n)));
  return (uv.face * n + j) * n + i;
}

/**
 * The ground of a settlement at unit direction `p`: the coarse slope from the cells one coarse
 * step (`step` m) round it, its cell's rock, moisture, biome and river.
 */
export function settlementGround(
  maps: FieldMaps,
  p: Readonly<Vec3d>,
  radius: number,
  riverFlag: boolean,
): FieldGround {
  const n = maps.resolution;
  const cell = coarseCellOf(p, n);
  const step = ((Math.PI / 2) * radius) / n;
  // Tangent frame at p.
  const up = new Vec3d(p.x, p.y, p.z).normalize();
  const ref = Math.abs(up.y) < 0.9 ? new Vec3d(0, 1, 0) : new Vec3d(1, 0, 0);
  const east = ref.clone().cross(up).normalize();
  const north = up.clone().cross(east).normalize();
  const q = new Vec3d();
  const h = (e: number, nn: number) => {
    q.copy(up)
      .addScaled(east, (e * step) / radius)
      .addScaled(north, (nn * step) / radius)
      .normalize();
    return Math.max(0, maps.height[coarseCellOf(q, n)] ?? 0);
  };
  const gx = (h(1, 0) - h(-1, 0)) / (2 * step);
  const gy = (h(0, 1) - h(0, -1)) / (2 * step);
  return {
    slope: exact.hypot(gx, gy),
    rock: maps.lithology ? rockOf(maps.lithology[cell] ?? 0) : Rock.Shale,
    moisture: maps.moisture ? (maps.moisture[cell] ?? 0.5) : 0.5,
    river: riverFlag || (maps.discharge?.[cell] ?? 0) >= RIVER_DISCHARGE,
    biome: maps.biome[cell] ?? 0,
  };
}

/**
 * Every settlement's field system and boundary style (WP-2.64a): its cultural region's tradition
 * (the interim style's, D-171, where the style region's or the people's kit knows it, else that
 * kit's own, D-1399) varied by its ground. Deterministic for a seed.
 */
export function settlementFields(
  graph: WorldGraph,
  maps: FieldMaps,
  radius: number,
  seed: WorldSeed,
): SettlementFields {
  const s = graph.settlements;
  const count = s.cells.length;
  const out: SettlementFields = {
    system: new Uint8Array(count),
    boundary: new Uint8Array(count),
    style: new Uint8Array(count),
  };
  // The country's ways are its region's or its people's (D-1399), not the single place's climate.
  const biomeOf = (i: number) => maps.biome[s.cells[i]!] ?? 0;
  const regions = regionsOf(graph, biomeOf, (i) => maps.moisture?.[s.cells[i]!] ?? 1);
  const r = rng(seed, 'field-systems');
  const styles = settlementStyles(graph, biomeOf);
  const p = new Vec3d();
  for (let i = 0; i < count; i++) {
    const draw = r.nextFloat();
    const named = s.packs?.[s.culture![i]!];
    const ways = KIT_STYLES[named ? kitOfPack(named) : regions.kit[regions.of[i]!]!]!;
    const own = styles[i]! as Style;
    const style = ways.includes(own) ? own : ways[0]!;
    const t = TRADITIONS[style];
    p.set(s.points[i * 3]!, s.points[i * 3 + 1]!, s.points[i * 3 + 2]!);
    const g = settlementGround(maps, p, radius, (s.flags[i]! & SETTLEMENT_RIVER) !== 0);
    const system = fieldSystemFor(t, g, draw);
    out.system[i] = system;
    out.boundary[i] = boundaryFor(system, t, g);
    out.style[i] = style;
  }
  return out;
}
