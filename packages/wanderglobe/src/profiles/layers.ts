/**
 * The world view's ground detail as named layers (WP-2.138, P-050, D-814): what each draws, and
 * the budget a profile gives it. Data only: the renderer reads these and nothing else for the
 * layers' switches, ranges and shares (`src/render/world/sceneLayers.ts`).
 */

/**
 * Every ground detail the world view draws over the terrain, the water and the sky, by name.
 * The terrain itself, the water, the sky, the clouds and the weather are the shared core and
 * are not layers: no profile switches them off.
 *
 * - `grass`: the grass carpet's clumps and shells near a low camera (`GrassLayer`).
 * - `flowers`: the flowering meadows: heads in the grass near the camera (`FlowerLayer`, which
 *   stands in the carpet of `grass`) and their color on the ground from afar (WP-2.160b).
 * - `cover`: the ground cover, bushes, rocks and the understory (`GroundCoverLayer`).
 * - `forestFloor`: what lies under the trees: ferns, moss, branches, stones and the set pieces
 *   (`GroundCoverLayer` with the floor's kit, WP-2.231a).
 * - `buildings`: the buildings of industry sites and the town scatter where no planned
 *   settlement draws (`StructureLayer`).
 * - `trees`: the tree kit's mesh trees (`ForestLayer`).
 * - `impostors`: the trees' impostor tier beyond the mesh trees, and the crests' trees.
 * - `canopy`: the canopy shell over the forests beyond the trees.
 * - `fieldBoundaries`: the fields' walls, hedges, gates, stiles and cairns.
 * - `terraceFaces`: the terraces' draped stone faces (off by default, D-772).
 * - `footpaths`: the paths' worn marks painted on the ground (WP-2.6).
 * - `tunnelInteriors`: the carved tunnels' bores, torches and portals, and the openings'
 *   throats (`TunnelLayer`, `OpeningLayer`).
 * - `settlementDetail`: the planned settlements drawn from their plans, from the kit near to
 *   boxes and prisms far (`CityLayer`); off, the town scatter of `buildings` stands in.
 * - `roads`: the roads' paint and their profile near the camera.
 * - `bridges`: the bridge kit and the fords (`BridgeLayer`).
 * - `sites`: the stones of the host's sites (`SiteLayer`, P-079); their earthworks are the ground's
 *   and stay.
 * - `fineBands`: the terrain's finest band, the painted ground's albedo and normal maps near the
 *   camera (WP-2.43b).
 * - `fineRelief`: the shapes of 6 to 50 m by kind of ground, ledges, hummocks, sand ridges
 *   (WP-2.145). The layer decides whether they are drawn; the world's ground holds them under
 *   every profile (D-869).
 */
export const LAYER_NAMES = [
  'grass',
  'flowers',
  'cover',
  'forestFloor',
  'buildings',
  'trees',
  'impostors',
  'canopy',
  'fieldBoundaries',
  'terraceFaces',
  'footpaths',
  'tunnelInteriors',
  'settlementDetail',
  'roads',
  'bridges',
  'sites',
  'fineBands',
  'fineRelief',
] as const;

export type LayerName = (typeof LAYER_NAMES)[number];

/** A layer's budget in a profile. Distances in meters from the eye, SI throughout. */
export interface LayerBudget {
  /** Whether the layer is built and drawn; off, it holds no geometry and does no work. */
  readonly enabled: boolean;
  /**
   * The band of distance the layer draws in (m): from, to. `to` may be `Infinity` for paint
   * drawn wherever the ground is (roads, footpaths).
   */
  readonly range: readonly [from: number, to: number];
  /** The highest the eye may be over the ground for the layer to draw (m); none: no ceiling. */
  readonly ceiling?: number;
  /**
   * The layer's weight in the world view's shared build budget (`BuildScheduler`): what it is
   * held back for a layer that waits, against the other waiting layers' weights. Null: the
   * layer builds outside the shared budget (its own count per frame, or with the terrain).
   */
  readonly share: number | null;
  /** Inner bands of the layer's range, by name (m): where its finer kit gives way. */
  readonly bands?: Readonly<Record<string, number>>;
}

/** The layers of a profile, every one named. */
export type ProfileLayers = Readonly<Record<LayerName, LayerBudget>>;

/** A partial change to layers: per layer, the fields that change. */
export type LayerPatch = Partial<Record<LayerName, Partial<LayerBudget>>>;

/** True when `name` names a layer. */
export function isLayerName(name: string): name is LayerName {
  return (LAYER_NAMES as readonly string[]).includes(name);
}

/**
 * The benchmark's names for its layer switches (`OFF=`, `?benchOff=`) that name a profile's
 * layer under an older name: the bench writes the same layer (WP-2.138).
 */
export const LAYER_ALIASES: Readonly<Record<string, LayerName>> = {
  shell: 'canopy',
  boundaries: 'fieldBoundaries',
  tunnels: 'tunnelInteriors',
  paint: 'fineBands',
  cities: 'settlementDetail',
};

/** The layer a name or alias names, or null. */
export function layerNamed(name: string): LayerName | null {
  const n = name.trim();
  if (isLayerName(n)) return n;
  return LAYER_ALIASES[n] ?? null;
}

/**
 * The layers named in a comma-separated list (`grass,cover` or `all`), with the names that are
 * none; `all` is every layer.
 */
export function parseLayerList(list: string | null | undefined): {
  layers: LayerName[];
  unknown: string[];
} {
  const layers: LayerName[] = [];
  const unknown: string[] = [];
  for (const raw of (list ?? '').split(',')) {
    const n = raw.trim();
    if (!n) continue;
    if (n === 'all') {
      for (const l of LAYER_NAMES) if (!layers.includes(l)) layers.push(l);
      continue;
    }
    const l = layerNamed(n);
    if (l === null) unknown.push(n);
    else if (!layers.includes(l)) layers.push(l);
  }
  return { layers, unknown };
}
