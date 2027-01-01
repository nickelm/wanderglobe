/**
 * Model palettes and patch schemes (visual-style, Palette), as data shared by
 * the model builder and the model viewer. Colors are sRGB hex strings as the
 * guide writes them; the builder converts them to linear.
 */

/** A patch scheme: large flat patches over the faces of `patch` groups (rock, timber, cloth). */
export interface PatchScheme {
  name: string;
  /** Patch colors, drawn by a low-frequency pattern over face centers. */
  colors: readonly string[];
  /** Underside color for faces facing down, if any. */
  underside?: string;
  /** Patch size (m): the pattern's feature size. */
  patch: number;
}

/** The patch schemes. */
export const SCHEMES: Record<string, PatchScheme> = {
  // Burnt: every patched face charred to browns and black.
  burnt: { name: 'Burnt', colors: ['#2E2A26', '#3B342D', '#211F1C'], patch: 1.5 },
  // Ground cover: rock shades per face, and gray rock with lichen, cool grays a little
  // darker than warm open ground so boulders stand out from it; the bounce light keeps
  // their shaded sides from going black.
  rock: { name: 'Rock', colors: ['#77736E', '#8A857E', '#64605B'], patch: 0.35 },
  'rock-lichen': {
    name: 'Rock with lichen',
    colors: ['#77736E', '#8A857E', '#8F8E5E', '#64605B'],
    patch: 0.3,
  },
  sandstone: { name: 'Sandstone', colors: ['#B8693C', '#C98D58', '#A65A36'], patch: 0.5 },
  // Bark of stumps and fallen logs (the near cover kit): browns in large patches, under the
  // ground cover's bark texture since WP-2.54b (D-355).
  bark: { name: 'Bark', colors: ['#4A3A2C', '#56442F', '#3F3226'], patch: 0.45 },
  // Timber and cloth, for figures and props.
  timber: { name: 'Timber', colors: ['#6B4F32', '#7D5C3A', '#5A4229'], patch: 0.4 },
  // Dressed stone of bridges and walls: warm grays in large patches, the soffits of arches
  // in shadow-dark stone so an arch reads from below.
  masonry: {
    name: 'Masonry',
    colors: ['#A89F8F', '#B6AD9B', '#998F80'],
    underside: '#6C645A',
    patch: 0.3,
  },
  cloth: { name: 'Cloth', colors: ['#6C7A9C', '#5B6888'], patch: 0.3 },
};

/** Named colors specs may use for a group (the style guide's tables, plus model materials). */
export const MODEL_COLORS: Record<string, string> = {
  // Buildings (pale concrete and muted paint).
  concrete: '#A9A69E',
  'concrete-dark': '#8D8A83',
  'paint-green': '#5E6B4F',
  'paint-sand': '#B3A585',
  'paint-white': '#D9D7D0',
  steel: '#7A7C7E',
  opening: '#1A1B1D',
  glass: '#2C3A44',
  earth: '#6E6450',
  // Settlements (Part I, Terrain and Water: walls and roofs).
  wall: '#C9BFAF',
  'wall-dark': '#B5A898',
  'roof-red': '#8E5A48',
  'roof-gray': '#5E5E62',
  // Vegetation (Part I, Palette: the canopy shades of temperate and conifer forest, plus
  // a lighter birch green and barks; tree kit). The painterly crowns (WP-2.46) run by value
  // from a dark core to a light rim: a shade under each kind's darkest and dry and birch ramps.
  'leaf-shade': '#253C22',
  'leaf-conifer-dark': '#24382A',
  'leaf-conifer': '#2C4434',
  'leaf-conifer-light': '#35503C',
  'leaf-dark': '#2F4A2A',
  leaf: '#3B5A33',
  'leaf-light': '#466B3B',
  'leaf-birch-dark': '#435F30',
  'leaf-birch': '#52713A',
  'leaf-birch-light': '#5F7E40',
  'leaf-dry-dark': '#585832',
  'leaf-dry': '#6B6A3A',
  'leaf-dry-light': '#7E7B46',
  // Dry country's gray bushes (WP-2.160a).
  'leaf-gray-dark': '#565A42',
  'leaf-gray': '#74785A',
  'leaf-gray-light': '#949874',
  bark: '#4A3A2C',
  'bark-dark': '#3A2E24',
  'bark-pale': '#BDB8AA',
  'bark-dead': '#6A625A',
  // Ground cover: grass from Part I's grassland shades, dry grass from
  // savanna's, reeds, and muted flowers; the cover takes the ground's color in the scene.
  'grass-dark': '#6B7C40',
  grass: '#7A8C4A',
  'grass-light': '#8A9A55',
  'grass-dry': '#A89A5A',
  'grass-dry-light': '#B8AA68',
  reed: '#7F8A4A',
  'reed-head': '#5A3E28',
  'flower-cream': '#E3D9B8',
  'flower-yellow': '#D4B04A',
  'flower-violet': '#9A86AE',
  // The near cover kit: ferns a little greener than the grass (they take the ground's
  // color in the scene too), cut and weathered wood, and mushrooms in muted caps.
  'fern-dark': '#4F6A2E',
  fern: '#62823A',
  'fern-light': '#769846',
  'fern-dead': '#7A5230',
  wood: '#A8875C',
  'wood-gray': '#8C8475',
  'cap-brown': '#7A5638',
  'cap-tan': '#B09470',
  'cap-red': '#8E4B3A',
  stem: '#D2C6AE',
  // Figures.
  skin: '#B88A6A',
  cloth: '#6C7A9C',
  'cloth-dark': '#3B3F4A',
  leather: '#2A2724',
  timber: '#6B4F32',
  // The bridge kit: warm gray dressed stone, setts on stone decks, timber and hemp rope.
  stone: '#9D9486',
  'stone-light': '#B9B09E',
  'stone-dark': '#7E766A',
  // A ford's stepping stones, wet and dark against the water (WP-2.135).
  'stone-wet': '#5A544C',
  setts: '#958B7C',
  'timber-light': '#8A6A45',
  'timber-dark': '#4E3A26',
  rope: '#A8905F',
  // The settlement kit (WP-2.4d): limewashed plaster, thatch and market canvas.
  plaster: '#D8CDB8',
  thatch: '#A8905A',
  canvas: '#C8B48A',
  'canvas-red': '#A85A42',
};

/** Emissive colors (visual-style, Light and Emissives). */
export const EMISSIVE_COLORS: Record<string, string> = {
  beacon: '#FF3B30',
  lamp: '#FFD27A',
  flood: '#FFD27A',
  window: '#FFC98A',
  ember: '#FFB347',
};

export function hexToLinear(hex: string): [number, number, number] {
  const v = parseInt(hex.slice(1), 16);
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return [lin((v >> 16) & 255), lin((v >> 8) & 255), lin(v & 255)];
}
