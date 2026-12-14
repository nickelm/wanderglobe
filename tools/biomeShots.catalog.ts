/**
 * The biome catalog behind the art-reference shot list (docs/art-references/): every biome
 * the design documents, the proposals and `src/world/biomes.ts` plan, with how far the
 * renderer draws it today, what is missing, the weather each shot asks for and a two-sentence
 * description of the intended look and mood for image prompts. The descriptions paraphrase
 * docs/world-design.md (stage 5), docs/visual-style.md (Terrain, Vegetation, Map Palette) and
 * the proposals named in `source`; the status reads the code as of 2026-12-14.
 *
 * Read by tools/biomeShots.preview.ts, which finds the locations in a world and writes the
 * JSON and the table.
 */
import { Biome, TileCover } from '../src/world/biomes';
import type { WeatherPreset } from '../src/world/weather/presets';

export type BiomeStatus = 'implemented' | 'partial' | 'planned';

export interface BiomeEntry {
  /** File-safe id: the renders are `<slug>-<shot>.png`. */
  slug: string;
  name: string;
  /** The code in `Biome` or `TileCover`; null for a biome with no code yet. */
  code: number | null;
  /** `biome` a global biome code; `cover` a tile cover the global grid never classifies; `sea` a sea biome; `scar` the planned corrupted land. */
  kind: 'biome' | 'cover' | 'sea' | 'scar';
  status: BiomeStatus;
  /** What the world view draws today, and what it lacks. */
  renderer: string;
  /** Where the biome is defined or planned. */
  source: string;
  /** Two sentences: the intended look and mood. */
  look: string;
  /** A forest biome: its places stand in closed forest (the forest map, not only the class). */
  forest?: boolean;
  /** The biome lives on coasts: its places keep the sea in reach. */
  coastal?: boolean;
  /** Its look rests on its landforms (ranges, mesas): the vista weights relief over typicality. */
  relief?: boolean;
  /** A tile cover its look rests on (the wetland's marsh): the shots look for it first. */
  cover?: number;
  /** Weather for the vista and the walk (presets of src/world/weather/presets.ts). */
  weather: { vista: WeatherPreset; walk: WeatherPreset };
  /** Content the shots need that the renderer does not have (empty: a style paint-over). */
  missing: string[];
  /** For a biome with no code: the existing shot a paint-over can start from. */
  proxy?: string;
}

const temperateKit =
  'draws the temperate tree kit (fir, pine, oak, broadleaf, birch) at tropical heights (P-045, parked)';

export const BIOME_CATALOG: BiomeEntry[] = [
  {
    slug: 'ice-sheet',
    name: 'Ice sheet',
    code: Biome.IceSheet,
    kind: 'biome',
    status: 'implemented',
    renderer:
      'Firn over the whole sheet, glacier-blue bare ice on steeper slopes, rock outcrops from about 40°, snow drifts and sparkle (WP-2.44, D-247). Known gap: the blue ice can read as a pale halo round outcrops.',
    source: 'src/world/biomes.ts; world-design stage 5; visual-style Rock and snow',
    look: 'A clean white plain of firn under a deep sky, its drifts shaped by the wind and its steeper slopes breaking into glacier-blue ice round dark rock outcrops. The mood is vast, silent and cold: the edge of the world, where travel itself is the challenge.',
    weather: { vista: 'clear', walk: 'fair' },
    missing: ['crevasses, ice cliffs and seracs at the sheet edge'],
  },
  {
    slug: 'tundra',
    name: 'Tundra',
    code: Biome.Tundra,
    kind: 'biome',
    status: 'implemented',
    renderer:
      'Olive and khaki shades, tussock cover, a few dwarf trees (forest base 0.08), snow patches on cold ground.',
    source: 'src/world/biomes.ts; world-design stage 5; visual-style Map Palette (tussocks)',
    look: 'Low, open ground in olive, khaki and tawny tones, covered in tussocks and lichen, with lingering snow in the hollows and a rare stunted tree. It is wide, windswept and melancholy, a land where every cairn and shelter matters.',
    weather: { vista: 'fair', walk: 'fair' },
    missing: [],
  },
  {
    slug: 'taiga',
    forest: true,
    name: 'Taiga (boreal forest)',
    code: Biome.Taiga,
    kind: 'biome',
    status: 'implemented',
    renderer:
      'Fir and pine stands with stand-height steps, dark green shades, birch mixed in, snow on conifer tiers in the cold.',
    source: 'src/world/biomes.ts; visual-style Tree Kit and Boreal forest shades',
    look: 'Endless dark firs and pines in drooping tiers, broken by birch stands, bogs and lakes, the skyline stepping where one stand gives way to the next. It feels deep, quiet and a little ominous, the forest of trappers, wolves and long roads between lodges.',
    weather: { vista: 'fair', walk: 'fair' },
    missing: [],
  },
  {
    slug: 'temperate-grassland',
    name: 'Temperate grassland',
    code: Biome.TemperateGrassland,
    kind: 'biome',
    status: 'implemented',
    renderer:
      'The grass carpet, rolling hill country, copses and groves (base 0.30, D-301), farmland fields, hedgerows and road rows.',
    source:
      'src/world/biomes.ts; visual-style Hill country, Grass carpet, Lines and singles; P-038',
    look: 'Rolling green and gold downs under a big sky, with copses, hedged fields, lone landmark oaks and dirt roads winding between villages. This is the cozy heartland: bright, pastoral and inviting, the country an adventurer starts from.',
    weather: { vista: 'fair', walk: 'fair' },
    missing: [],
  },
  {
    slug: 'temperate-forest',
    forest: true,
    name: 'Temperate deciduous forest',
    code: Biome.TemperateForest,
    kind: 'biome',
    status: 'implemented',
    renderer:
      'Broadleaf, oak and birch stands mixed with conifers, glades and forest edges, autumn colors and bare winter models, painted bark and leaves.',
    source: 'src/world/biomes.ts; visual-style Vegetation (stands, clearings, seasons)',
    look: 'A mosaic of rounded oak, beech-like broadleaf and birch crowns in many greens, opening into sunny glades, with ferns, logs and mushrooms at the edges. It is the storybook forest: friendly by day, with paths that invite exploration and a hint of mystery deeper in.',
    weather: { vista: 'fair', walk: 'fair' },
    missing: [],
  },
  {
    slug: 'temperate-rainforest',
    forest: true,
    name: 'Temperate rainforest',
    code: Biome.TemperateRainforest,
    kind: 'biome',
    status: 'partial',
    renderer:
      'Dark green shades and dense forest (base 0.95) from the temperate kit; no giant conifers, moss, hanging lichen or fern carpets of its own.',
    source: 'src/world/biomes.ts; visual-style Temperate rainforest shades',
    look: 'Towering dark conifers over a floor of moss and ferns, wet and dim, with mist on the slopes and fast streams under fallen trunks. The mood is ancient and hushed, a green cathedral that swallows sound.',
    weather: { vista: 'overcast', walk: 'overcast' },
    missing: [
      'giant conifers taller than the temperate kit',
      'moss-covered trunks, hanging lichen, fern carpets',
    ],
  },
  {
    slug: 'cold-desert',
    name: 'Cold desert and steppe',
    code: Biome.ColdDesert,
    kind: 'biome',
    status: 'implemented',
    renderer:
      'Dun and khaki shades, sparse scrub tufts and thickets of bushes, bare rock on the hills, ochre dust roads.',
    source: 'src/world/biomes.ts; visual-style Cold desert and steppe shades, Roads',
    look: 'Dry, dun-colored steppe and gravel plains under a pale sky, with sparse sage scrub, bare ridges and distant snowy ranges. It feels austere and far-flung, the road of caravans, nomads and wind.',
    weather: { vista: 'clear', walk: 'clear' },
    missing: [],
  },
  {
    slug: 'hot-desert',
    name: 'Hot desert (sand sea)',
    code: Biome.HotDesert,
    kind: 'biome',
    status: 'partial',
    renderer:
      'Sand shades and painted sand ripples on the ground; no dune relief in the height field (P-039 plans dunes), dune ripples only as off-by-default micro-facets and as glyphs on the map.',
    source: 'src/world/biomes.ts; visual-style Sand sea shades; P-017 and P-039 (dunes)',
    look: 'An orange and gold sand sea of crescent dunes with sharp crests and long shadows, broken by rock islands and the occasional palm oasis. It is harsh and majestic, beautiful from afar and dangerous to cross.',
    weather: { vista: 'clear', walk: 'clear' },
    missing: ['dune relief (crescent dunes, sharp crests)', 'palm oases'],
  },
  {
    slug: 'shrubland',
    name: 'Mediterranean scrub (shrubland)',
    code: Biome.Shrubland,
    kind: 'biome',
    status: 'partial',
    renderer:
      'Sage-olive shades, scrub and bush thickets, groves at base 0.30; trees from the temperate kit, no cypress, olive or umbrella pine of its own.',
    source: 'src/world/biomes.ts; visual-style Mediterranean scrub shades',
    look: 'Sun-baked hills of sage-green and olive scrub over pale rock, with dark cypress-like spires, gnarled groves and terraced slopes above a bright sea. It is warm, fragrant and relaxed, the land of vineyards, shrines and whitewashed villages.',
    weather: { vista: 'clear', walk: 'clear' },
    missing: ['cypress, olive and umbrella-pine silhouettes'],
  },
  {
    slug: 'savanna',
    name: 'Savanna',
    code: Biome.Savanna,
    kind: 'biome',
    status: 'implemented',
    renderer:
      'Golden grass shades, acacia trees and landmark acacias, groves at base 0.30, red-clay and ochre roads.',
    source: 'src/world/biomes.ts; visual-style Tree Kit (acacia), Savanna shades',
    look: 'Golden grass plains dotted with flat-topped acacias and lone great trees, under towering afternoon clouds, with inselbergs on the horizon. It feels open, warm and alive, a land of herds, watering holes and long golden evenings.',
    weather: { vista: 'fair', walk: 'fair' },
    missing: ['flat-topped trees scattered over the grass (the renderer has rare singles only)'],
  },
  {
    slug: 'tropical-seasonal-forest',
    forest: true,
    name: 'Tropical seasonal (monsoon) forest',
    code: Biome.TropicalSeasonalForest,
    kind: 'biome',
    status: 'partial',
    renderer: `Monsoon-green shades and forest density; ${temperateKit}.`,
    source: 'src/world/biomes.ts; visual-style Monsoon forest shades; P-045',
    look: 'A lighter, broken tropical forest of broad crowns, teak-like trees and bamboo thickets, lush green after the rains and dusty gold in the dry season. It is humid and lively, with temple ruins and river villages under the trees.',
    weather: { vista: 'fair', walk: 'fair' },
    missing: ['tropical tree kit (broad flat crowns, bamboo, palms)'],
  },
  {
    slug: 'tropical-rainforest',
    forest: true,
    name: 'Tropical rainforest',
    code: Biome.TropicalRainforest,
    kind: 'biome',
    status: 'partial',
    renderer: `Rainforest shades, dense forest (base 0.95) at 28 m stand heights; ${temperateKit}.`,
    source: 'src/world/biomes.ts; visual-style Tropical rainforest shades; P-045',
    look: 'A dense, layered jungle of emergent giants, buttressed trunks, palms, lianas and broad leaves, steaming after rain along brown rivers. It is overwhelming, loud and mysterious, the place for lost temples and hidden waterfalls.',
    weather: { vista: 'fair', walk: 'fair' },
    missing: ['tropical tree kit (emergents, buttress roots, palms, lianas)', 'jungle understory'],
  },
  {
    slug: 'alpine-meadow',
    name: 'Alpine meadow',
    code: Biome.Alpine,
    kind: 'biome',
    status: 'implemented',
    renderer:
      'Alpine green shades, grass carpet and flower tufts, rock and scree on steep ground, snowfields above, the tree line and valley woods below (WP-2.108).',
    source: 'src/world/biomes.ts; visual-style Rock and snow, Alpine meadow shades',
    look: 'Bright green high pastures scattered with flowers and boulders, below gray crags, snowfields and sharp peaks, with the last firs in the valleys beneath. It is airy, majestic and refreshing, the reward at the top of a long climb.',
    weather: { vista: 'fair', walk: 'fair' },
    missing: [],
  },
  {
    slug: 'cloud-forest',
    forest: true,
    name: 'Cloud forest',
    code: Biome.CloudForest,
    kind: 'biome',
    status: 'partial',
    renderer: `Cloud-forest shades on tropical mountains; ${temperateKit}; no tree ferns, epiphytes or standing cloud of its own.`,
    source:
      'src/world/biomes.ts (tropical mountains in cloud); visual-style Cloud forest shades; P-045',
    look: 'Steep tropical mountainsides wrapped in drifting cloud, the trees gnarled and draped in moss and epiphytes, with tree ferns and waterfalls in every ravine. It feels dreamlike and secret, the green, dripping realm between the jungle and the peaks.',
    weather: { vista: 'overcast', walk: 'fog' },
    missing: [
      'tree ferns, moss-draped gnarled trees, epiphytes',
      'cloud that stands on the slopes in fair weather',
    ],
  },
  {
    slug: 'mangrove',
    forest: true,
    coastal: true,
    name: 'Mangrove',
    code: Biome.Mangrove,
    kind: 'biome',
    status: 'partial',
    renderer:
      'Mangrove shades on warm, low, wet coasts and the forest density; no stilt roots, and trees never stand in water (visual-style Natural banks).',
    source:
      'src/world/biomes.ts; visual-style Wetlands (warm, low coasts grow mangroves); P-045 (stilt roots)',
    look: 'Dense, glossy-green thickets standing on arching stilt roots in shallow, tea-colored tidal water, threaded by channels and mudflats. It is close, humid and tangled, a maze where boats and hidden things move slowly.',
    weather: { vista: 'fair', walk: 'fair' },
    missing: [
      'mangrove trees on stilt roots standing in tidal water',
      'mudflats and tidal channels',
    ],
  },
  {
    slug: 'rocky-desert',
    relief: true,
    name: 'Rocky desert',
    code: Biome.RockyDesert,
    kind: 'biome',
    status: 'implemented',
    renderer:
      'Bare faceted rock and stony plains in the rocky desert shades, rock paint by lithology with desert varnish and rust, sparse scrub.',
    source: 'src/world/biomes.ts; visual-style Layered rock, Rock in the paint',
    look: 'Stony plains of brown and rust gravel under bare, faceted ranges, with dry washes, boulder fields and heat haze. It is stark and sunlit, a land that shows its bones and rewards whoever knows its springs.',
    weather: { vista: 'clear', walk: 'clear' },
    missing: [
      'faceted bare-rock ranges and boulder fields (its relief draws as smooth ochre slopes)',
    ],
  },
  {
    slug: 'red-rock-desert',
    relief: true,
    name: 'Red rock desert',
    code: Biome.RedRockDesert,
    kind: 'biome',
    status: 'implemented',
    renderer:
      'Layered sandstone mesas, buttes, cuestas and ledges from the geological record (WP-2.71), sienna and burnt-orange paint by bed (WP-2.74); arches and hoodoos not yet.',
    source: 'src/world/biomes.ts; visual-style Layered rock and Red rock shades; P-040',
    look: 'Sienna and burnt-orange mesas and buttes stepped in ledges, standing over red scree and pale sage flats under a deep blue sky. It feels epic and timeless, a land of canyons, cliff dwellings and long views.',
    weather: { vista: 'clear', walk: 'clear' },
    missing: ['arches, hoodoos and slot canyons'],
  },
  {
    slug: 'fog-desert',
    coastal: true,
    name: 'Fog desert',
    code: Biome.FogDesert,
    kind: 'biome',
    status: 'partial',
    renderer:
      'Gray-beige shades on coasts by a cold current; the fog itself is only the weather preset, not tied to the biome.',
    source: 'src/world/biomes.ts (cold currents, fog); visual-style Fog desert shades',
    look: 'A pale, gray-beige coastal desert where a cold sea sends banks of fog over bare dunes and gravel, and lichens and odd succulents live on the mist. It is eerie and muted, a coast of shipwrecks, bleached bones and sudden silence.',
    weather: { vista: 'overcast', walk: 'fog' },
    missing: [
      'a standing fog bank from the cold sea in fair weather',
      'fog-fed succulents and lichen fields',
    ],
  },
  {
    slug: 'moorland',
    name: 'Moorland and heath',
    code: Biome.Moorland,
    kind: 'biome',
    status: 'implemented',
    renderer:
      'Heather and peat shades, the low heather carpet, sparse trees (base 0.12), granite tors where the rock allows.',
    source:
      'src/world/biomes.ts (acidic rock, wet, cool); visual-style Moorland shades, Grass carpet',
    look: 'Rolling uplands of purple heather and brown peat under low, moving clouds, with granite tors, standing stones and dark tarns. It is wild, brooding and romantic, beautiful in a rain-washed way.',
    weather: { vista: 'overcast', walk: 'overcast' },
    missing: [],
  },
  {
    slug: 'wetland',
    cover: TileCover.Marsh,
    name: 'Wetland',
    code: Biome.Wetland,
    kind: 'biome',
    status: 'implemented',
    renderer:
      'Wetland shades with dark pools, the marsh tile cover with reeds and sedge, groves at base 0.30.',
    source: 'src/world/biomes.ts (flat, wet, low); visual-style Wetlands and Marsh',
    look: 'Flat green fen and reed beds threaded by slow channels and dark pools reflecting the sky, with willows and alders on the drier islands. It is still and soft, alive with birds, and turns eerie in mist.',
    weather: { vista: 'fair', walk: 'fair' },
    missing: [
      'reed beds, pools and channels that read at eye height (the marsh cover draws as meadow with sedge)',
    ],
  },
  {
    slug: 'beach',
    name: 'Beach (tile cover)',
    code: TileCover.Beach,
    kind: 'cover',
    status: 'implemented',
    renderer:
      'Sand on low, gentle coasts in coves and bays, a pale shallow shelf, surf on warm reefs; the detail tiles alone classify it.',
    source: 'src/world/biomes.ts (TileCover); visual-style Coasts, Shallows and reefs',
    look: 'Warm sand coves between rocky headlands, with turquoise shallows over a pale shelf and a line of surf on the reef. It is bright, calm and welcoming, the place for a fishing village or a first glimpse of the sea.',
    weather: { vista: 'fair', walk: 'fair' },
    missing: ['palms on tropical coasts (P-045)'],
  },
  {
    slug: 'sea-ice',
    name: 'Sea ice',
    code: Biome.SeaIce,
    kind: 'sea',
    status: 'partial',
    renderer:
      'Classified on polar seas below −10 °C and painted on the map; the world view draws open water there.',
    source: 'src/world/biomes.ts; visual-style Map Palette (cracked-ice lines for ice caps)',
    look: 'A frozen sea of white floes and pressure ridges cracked by dark leads of open water, meeting the land at an icy shore. It is desolate and luminous, the end of the sailing routes.',
    weather: { vista: 'clear', walk: 'fair' },
    missing: ['sea ice on the water (floes, pressure ridges, leads)'],
  },
  {
    slug: 'scar-glassed-sand',
    name: 'Corrupted land: glassed sand',
    code: null,
    kind: 'scar',
    status: 'planned',
    renderer:
      'None: a scar of shard corruption in the present (D-207, P-031), from the history simulation (phase 3) and zone recipes.',
    source: 'docs/design.md Section 5; D-207; P-031',
    look: 'Desert sand fused into fields of glassy, glinting crust round a shard of the sundered god, with elemental spawns roaming the glare. It should feel scorched, wrong and dangerous, a high-level place that the land itself warns against.',
    weather: { vista: 'clear', walk: 'clear' },
    missing: ['the whole scar: corruption intensity, recipes, glassed surface'],
    proxy: 'hot-desert',
  },
  {
    slug: 'scar-frozen-forest',
    name: 'Corrupted land: frozen forest',
    code: null,
    kind: 'scar',
    status: 'planned',
    renderer: 'None: a scar of shard corruption in the present (D-207, P-031).',
    source: 'docs/design.md Section 5; D-207; P-031',
    look: 'A forest locked in unnatural ice, its trees rimed and brittle in a season that should be green, with frozen spawns among the trunks. It should feel still, cold and haunted, beautiful in a way that is wrong.',
    weather: { vista: 'fair', walk: 'fair' },
    missing: ['the whole scar: rime-locked trees, frozen ground out of season'],
    proxy: 'taiga',
  },
  {
    slug: 'scar-poisoned-marsh',
    name: 'Corrupted land: poisoned marsh',
    code: null,
    kind: 'scar',
    status: 'planned',
    renderer: 'None: a scar of shard corruption in the present (D-207, P-031).',
    source: 'docs/design.md Section 5; D-207; P-031',
    look: 'A wetland gone sickly, its pools discolored and its reeds dead and gray, with dead trees and a low, tinted haze. It should feel stagnant and menacing, a place the villages downstream fear.',
    weather: { vista: 'overcast', walk: 'overcast' },
    missing: ['the whole scar: discolored water, dead reeds and trees, tinted haze'],
    proxy: 'wetland',
  },
];

/** Codes that are water or landforms, listed in the inventory but given no shots. */
export const NOT_SHOT: { name: string; why: string }[] = [
  {
    name: 'Deep ocean, ocean, shelf',
    why: 'Sea biomes (Biome codes 0–2): water, seen in the beach, mangrove and fog desert shots.',
  },
  {
    name: 'Marsh (tile cover)',
    why: 'The wetland cover of the detail tiles; the wetland shots show it.',
  },
  {
    name: 'Gravel (tile cover)',
    why: 'River-bank bars on steep or glacial rivers; a detail of other biomes, not a biome.',
  },
  {
    name: 'Glaciers, salt flats, karst, badlands, tower karst',
    why: 'Landforms and rock (Rule 13), not biomes: they sit inside the biomes above.',
  },
];
