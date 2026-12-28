/**
 * The style packs by id, each joined from two data files of `src/data/settlements/`:
 * `<id>.layout.json` (how it lies: layout, levels, defenses, life, names) and
 * `<id>.houses.json` (how it is built: houses, roofs, warp, palette, kit).
 */
import earthHouses from '../../../data/settlements/earthen-courts.houses.json';
import earthKit from '../../../data/settlements/earthen-courts.kit.json';
import earthLayout from '../../../data/settlements/earthen-courts.layout.json';
import northHouses from '../../../data/settlements/medieval-north.houses.json';
import northKit from '../../../data/settlements/medieval-north.kit.json';
import northLayout from '../../../data/settlements/medieval-north.layout.json';
import modernHouses from '../../../data/settlements/modern.houses.json';
import modernLayout from '../../../data/settlements/modern.layout.json';
import { Style } from '../types';
import type { SettlementInput } from '../types';
import type { KitManifest } from './kitManifest';
import type { StylePack } from './stylePack';

const join = (layout: object, houses: object): StylePack =>
  ({ ...layout, ...houses }) as unknown as StylePack;

/**
 * Every pack a caller may name. `modern` is a test fixture that no style chooses (D-1177), and
 * `earthen-courts` waits for its towns (P-069, WP-2.210).
 */
export const PACKS: Readonly<Record<string, StylePack>> = {
  'medieval-north': join(northLayout, northHouses),
  'earthen-courts': join(earthLayout, earthHouses),
  modern: join(modernLayout, modernHouses),
};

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

const KITS: Readonly<Record<string, KitManifest>> = {
  'medieval-north': northKit as unknown as KitManifest,
  'earthen-courts': earthKit as unknown as KitManifest,
};

/** The manifest of a pack's kit; null where every part is a gray box. */
export function kitOf(pack: StylePack): KitManifest | null {
  return pack.kit === null ? null : (KITS[pack.kit] ?? null);
}
