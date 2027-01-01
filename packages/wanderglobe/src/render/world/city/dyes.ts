import { hash01 } from '../../common/kit/cellMesh';
import type { StylePack } from '../../../world/settlements/grown/stylePack';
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

/** What the peoples of the three realms fly (D-1431), by the pack each names for its own. */
const FLOWN: Readonly<Record<string, string>> = {
  'norse-longhouses': BANNERS.blue,
  'celtic-greens': BANNERS.green,
  'medieval-north': BANNERS.red,
};

/**
 * What a settlement flies until the game says otherwise: its realm's color, by the pack its people
 * names (`SettlementInput.people`), wherever and in whatever houses it lives; undyed linen where it
 * names none (D-1432, D-1530).
 */
export const bannerOf = (people?: string): string => (people && FLOWN[people]) || BANNERS.linen;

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

/** Turf that the sun has dried (sRGB). */
const DRY_TURF = ['#93804A', '#9E8B52', '#8A7646'];

/** A pack whose sods are dry where a plan's ground is a dry land's (WP-2.281). */
export function driedPack<P extends StylePack | null>(plan: GrownPlan, pack: P): P {
  const { dressing } = plan.grown;
  if (!pack?.palette.turf || !dressing || dressing.damp) return pack;
  return { ...pack, palette: { ...pack.palette, turf: DRY_TURF } };
}
