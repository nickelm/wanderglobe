/**
 * The names behind the codes a snapshot holds. The engine keeps these tables in its world layer,
 * which history may not import, so they are written out here and `tests/historySnapshot.test.ts`
 * compares them with the engine's source: a code that moves there fails here.
 */
export const BIOMES = [
  'deep ocean',
  'ocean',
  'shelf',
  'sea ice',
  'ice sheet',
  'tundra',
  'taiga',
  'temperate grassland',
  'temperate forest',
  'temperate rainforest',
  'cold desert',
  'hot desert',
  'shrubland',
  'savanna',
  'tropical seasonal forest',
  'tropical rainforest',
  'alpine meadow',
  'cloud forest',
  'mangrove',
  'rocky desert',
  'red rock desert',
  'fog desert',
  'moorland and heath',
  'wetland',
] as const;
export type BiomeName = (typeof BIOMES)[number];

/** `RockKind`, geology/rocks.ts. From `FIRST_COVER` on, loose deposits over the bedrock. */
export const ROCKS = [
  'none',
  'granite',
  'gneiss',
  'schist',
  'slate',
  'quartzite',
  'marble',
  'sandstone',
  'shale',
  'limestone',
  'dolomite',
  'evaporite',
  'basalt',
  'tuff',
  'serpentine',
  'conglomerate',
  'alluvium',
  'loess',
  'till',
  'ash fall',
  'dune sand',
] as const;
export type RockName = (typeof ROCKS)[number];
export const FIRST_COVER = 16;

/** `Rock`, lithology.ts: the byte's ten rocks, by the `RockKind` each stands for (`LEGACY_ROCK`). */
export const LITHOLOGY_OF_ROCK: readonly number[] = [
  0, 1, 1, 2, 2, 1, 5, 3, 4, 5, 5, 4, 6, 7, 2, 3, 0, 8, 9, 7, 0,
];
/** What to call each of the byte's rocks where the column names none of its kind. */
export const ROCK_OF_LITHOLOGY: readonly number[] = [0, 1, 3, 7, 8, 9, 12, 13, 17, 18];

export const PROVINCES = [
  'none',
  'young collision range',
  'high plateau',
  'old mountains',
  'shield',
  'basin and range',
  'rift',
  'volcanic arc',
  'hotspot',
  'sedimentary basin',
  'karst platform',
  'soft sediment',
  'glaciated lowland',
] as const;
export type ProvinceName = (typeof PROVINCES)[number];

export const FEATURES = [
  'continent',
  'island',
  'archipelago',
  'ocean',
  'sea',
  'bay',
  'strait',
  'lake',
  'range',
  'peak',
  'hills',
  'plain',
  'plateau',
  'desert',
  'forest',
  'wetland',
  'river',
  'salt flat',
  'wonder',
] as const;
export type FeatureName = (typeof FEATURES)[number];

export const WONDERS = [
  'tepui',
  'giant waterfall',
  'drowned karst bay',
  'sandstone pillar forest',
  'salt lake on a playa',
  'travertine terraces',
  'caldera crater lake',
  'calving glacier',
  'rainbow mineral hills',
  'monolith',
  'blue hole',
  'basalt causeway',
] as const;

/** Flags of a place: a harbor for ships, a river, the sea. The same bits as a settlement's in graph/graph.ts. */
export const PLACE_PORT = 1;
export const PLACE_RIVER = 2;
export const PLACE_COAST = 4;
