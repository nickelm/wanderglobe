/**
 * A pack where its people live in a desert (WP-2.281): the same houses on the desert's own ground.
 * Nothing is sown, mown or hedged there; a few trees stand by the water and dry brush grows wild.
 * The packs made for dry and for wet land are as they are.
 */
import type { SettlementInput } from '../types';
import type { StylePack } from './stylePack';

/** What a household keeps there, as a share of what its pack gives it. */
const KEPT: Readonly<Record<string, number>> = {
  hedge: 0,
  garden: 0,
  orchard: 0,
  haystack: 0,
  woodpile: 0.3,
};

const TREES = {
  /** On the green where the pack wants one, and in stands by the water. */
  warm: { green: ['acacia'], water: ['palm', 'palm', 'palm', 'acacia'] },
  cold: { green: null, water: [] },
} as const;

const made = new Map<string, StylePack>();

export function inDesert(pack: StylePack, desert: SettlementInput['desert']): StylePack {
  if (!desert || pack.massive || pack.damp) return pack;
  const key = `${pack.id}/${desert}`;
  let own = made.get(key);
  if (!own) {
    const { green, water } = TREES[desert];
    const life = Object.fromEntries(
      Object.entries(pack.life).map(([id, n]) => [id, n * (KEPT[id] ?? 1)]),
    );
    own = {
      ...pack,
      life,
      plants: {
        green: [...(green ?? pack.plants?.green ?? [])],
        street: [],
        orchard: [],
        dry: { court: [], water: [...water], wild: ['bush-dry', 'tuft-dry'] },
      },
    };
    made.set(key, own);
  }
  return own;
}
