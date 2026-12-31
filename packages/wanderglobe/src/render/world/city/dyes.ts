import { hash01 } from '../../common/kit/cellMesh';
import type { StylePack } from '../../../world/settlements/grown/stylePack';
import { Style } from '../../../world/settlements/types';
import type { GrownPlan } from '../../../world/settlements/grown/types';

/**
 * The colors a settlement's flags may take (sRGB; D-1431): the engine knows no realm, so a game
 * says which town flies which (`CityLayer.setBanner`).
 */
export const BANNERS = {
  blue: '#2B5C9E',
  green: '#2F7A3E',
  red: '#B0241C',
  /** Undyed: a people of no realm (D-1432). */
  linen: '#D6C49C',
} as const;

/**
 * What the peoples who build with a pack fly (D-1431, D-1432): blue the Norse, wherever they live,
 * and green the Celts; undyed linen those of no realm; red the north's others, of whom the engine cannot tell the
 * English from the Celts.
 */
const FLOWN: Readonly<Record<string, string>> = {
  'norse-longhouses': BANNERS.blue,
  'celtic-greens': BANNERS.green,
  'medieval-north': BANNERS.red,
  'earthen-courts': BANNERS.linen,
  'raised-timber': BANNERS.linen,
};

/**
 * What a settlement flies until the game says otherwise: by its houses' pack, or by its style
 * (blue the Nordic, red the others) where it has none.
 */
export const bannerOf = (style: Style, pack?: string): string =>
  (pack && FLOWN[pack]) || (style === Style.Nordic ? BANNERS.blue : BANNERS.red);

/** The steps sewn on a flag: dark on a pale one, pale on a strong color. */
export function stepsOn(flag: string): string {
  const v = parseInt(flag.slice(1), 16);
  const light = 0.3 * (v >> 16) + 0.59 * ((v >> 8) & 255) + 0.11 * (v & 255);
  return light > 140 ? '#4A3A2A' : '#E3D3B2';
}

/** A kit part that carries the flag's cloth (slot `leaf`) and its steps (slot `canvas`). */
export const isFlag = (part: string): boolean => part.startsWith('guild-');

/** A pack whose banners have `flag`'s color. Where a pack has dyes, `leaf` is its banners' alone. */
export function flaggedPack<P extends StylePack | null>(pack: P, flag: string): P {
  return pack?.dyes ? { ...pack, palette: { ...pack.palette, leaf: [flag] } } : pack;
}

/**
 * A pack in the dyes of one settlement: of the pack's sets of strong colors (`StylePack.dyes`) the
 * one its plan draws, in the paint of its doors and in its cloth (WP-2.225). A palette runs from
 * the poorest to the richest, so bare wood and undyed cloth come first. The pack itself where it
 * has none.
 */
export function dyedPack<P extends StylePack | null>(plan: GrownPlan, pack: P): P {
  const sets = pack?.dyes;
  if (!pack || !sets?.length) return pack;
  const set = sets[Math.floor(hash01(plan.grown.houses[0]?.seed ?? 0, 11) * sets.length)]!;
  const [a, b, c] = [set[0]!, set[1]!, set[2]!];
  const { paint = [], cloth = [] } = pack.palette;
  return {
    ...pack,
    palette: {
      ...pack.palette,
      paint: [...paint.slice(0, 2), a, a, b, c],
      cloth: [...cloth.slice(0, 1), c, b, a, c, b, a],
    },
  };
}
