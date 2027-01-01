/**
 * The style packs by id, each joined from two data files of `src/data/settlements/`:
 * `<id>.layout.json` (how it lies: layout, levels, defenses, life, names) and
 * `<id>.houses.json` (how it is built: houses, roofs, warp, palette, kit).
 */
import celticHouses from '../../../data/settlements/celtic-greens.houses.json';
import celticLayout from '../../../data/settlements/celtic-greens.layout.json';
import earthHouses from '../../../data/settlements/earthen-courts.houses.json';
import earthKit from '../../../data/settlements/earthen-courts.kit.json';
import earthLayout from '../../../data/settlements/earthen-courts.layout.json';
import northHouses from '../../../data/settlements/medieval-north.houses.json';
import northKit from '../../../data/settlements/medieval-north.kit.json';
import northLayout from '../../../data/settlements/medieval-north.layout.json';
import norseHouses from '../../../data/settlements/norse-longhouses.houses.json';
import norseLayout from '../../../data/settlements/norse-longhouses.layout.json';
import raisedHouses from '../../../data/settlements/raised-timber.houses.json';
import raisedKit from '../../../data/settlements/raised-timber.kit.json';
import raisedLayout from '../../../data/settlements/raised-timber.layout.json';
import modernHouses from '../../../data/settlements/modern.houses.json';
import modernLayout from '../../../data/settlements/modern.layout.json';
import { Style } from '../types';
import type { SettlementInput } from '../types';
import type { PackId } from '../packIds';
import type { KitManifest } from './kitManifest';
import type { StylePack } from './stylePack';
import { composeHouse } from './compose';
import type { HouseBuild } from './composeTypes';
import type { House } from './types';
import type { RockKind } from '../../geology/rocks';

const join = (layout: object, houses: object): StylePack =>
  ({ ...layout, ...houses }) as unknown as StylePack;

/**
 * Every pack a caller may name. `modern` is a test fixture that no style chooses (D-1177), and
 * `earthen-courts` and `raised-timber` stand where the region rule sets them (`regionKits.ts`).
 * `norse-longhouses` (WP-2.250) and `celtic-greens` (WP-2.266) are built of the northern kit; they
 * stand where a people names them (`GivenCulture.pack`), and no region chooses them. `packIds.ts` has the names without the data.
 */
export const PACKS: Readonly<Record<string, StylePack>> = {
  'medieval-north': join(northLayout, northHouses),
  'earthen-courts': join(earthLayout, earthHouses),
  'raised-timber': join(raisedLayout, raisedHouses),
  'norse-longhouses': join(norseLayout, norseHouses),
  'celtic-greens': join(celticLayout, celticHouses),
  modern: join(modernLayout, modernHouses),
} satisfies Record<PackId, StylePack>;

/** The pack a style's settlements are grown with; null keeps the ward planner (D-1171). */
export function packForStyle(style: Style): StylePack | null {
  return style === Style.Nordic || style === Style.Western ? PACKS['medieval-north']! : null;
}

/**
 * The pack a settlement is grown with. A village on piles is built of timber in every style: where
 * a style has no kit yet, the northern one stands in (P-068). An input may name its pack itself.
 */
export function packFor(s: Pick<SettlementInput, 'style' | 'piles' | 'pack'>): StylePack | null {
  const named = s.pack === undefined ? undefined : PACKS[s.pack];
  return named ?? packForStyle(s.style) ?? (s.piles ? PACKS['medieval-north']! : null);
}

/** The pack one house of a settlement is built by: the settlement's, or its own (WP-2.211). */
export const packOf = <P extends StylePack | null>(
  own: P,
  house: { pack?: string },
): P | StylePack => (house.pack === undefined ? own : (PACKS[house.pack] ?? own));

const KITS: Readonly<Record<string, KitManifest>> = {
  'medieval-north': northKit as unknown as KitManifest,
  'earthen-courts': earthKit as unknown as KitManifest,
  'raised-timber': raisedKit as unknown as KitManifest,
};

/** The manifest of a pack's kit; null where every part is a gray box. */
export function kitOf(pack: StylePack): KitManifest | null {
  return pack.kit === null ? null : (KITS[pack.kit] ?? null);
}

/** The names of the kit files a pack's settlements are drawn with (`render/common/kit/kitFiles.ts`). */
export const packFiles = ({ kit, kitFiles = [] }: Pick<StylePack, 'kit' | 'kitFiles'>): string[] =>
  kit === null ? [] : [kit, ...kitFiles.map((f) => `${kit}.${f}`)];

/** One house as it is built: by the settlement's pack, or by its own. */
export function buildHouse(house: House, own: StylePack, stone: RockKind): HouseBuild {
  const pack = packOf(own, house);
  return composeHouse(house, pack, kitOf(pack), stone);
}
