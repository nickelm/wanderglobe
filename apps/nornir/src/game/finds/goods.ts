/**
 * What foes leave (WP-3.39, P-097): goods that are counted and have no make of their own, and coins. The
 * smith, the tanner and the cook will ask for them (WP-3.31); until then a hero carries them about.
 */
export interface Good {
  /** As one says it: `a fox pelt`, `3 fox pelts`. */
  one: string;
  many: string;
  sort: 'hide' | 'meat' | 'trophy';
}

export const GOODS = {
  foxPelt: { one: 'a fox pelt', many: 'fox pelts', sort: 'hide' },
  deerskin: { one: 'a deerskin', many: 'deerskins', sort: 'hide' },
  aurochsHide: { one: 'an aurochs hide', many: 'aurochs hides', sort: 'hide' },
  wolfPelt: { one: 'a wolf pelt', many: 'wolf pelts', sort: 'hide' },
  greatWolfPelt: { one: 'a great wolf pelt', many: 'great wolf pelts', sort: 'hide' },
  venison: { one: 'a haunch of venison', many: 'haunches of venison', sort: 'meat' },
  beef: { one: 'a side of aurochs beef', many: 'sides of aurochs beef', sort: 'meat' },
  antlers: { one: 'a pair of antlers', many: 'pairs of antlers', sort: 'trophy' },
  horn: { one: 'an aurochs horn', many: 'aurochs horns', sort: 'trophy' },
  wetMane: { one: 'a lock of wet mane', many: 'locks of wet mane', sort: 'trophy' },
  // A bjära is made of yarn and burnt sticks by whoever sends it out for milk.
  trollYarn: { one: 'a ball of charred yarn', many: 'balls of charred yarn', sort: 'trophy' },
} as const satisfies Record<string, Good>;
export type GoodId = keyof typeof GOODS;

export const isGood = (id: string): id is GoodId => Object.hasOwn(GOODS, id);

/** So many of a thing, in words. */
export const goodWords = (id: GoodId, n: number): string =>
  n === 1 ? GOODS[id].one : `${n} ${GOODS[id].many}`;

/** Coins are counted in copper, a hundred to the silver and a hundred of those to the gold. */
export function coinWords(copper: number): string {
  const words = (
    [
      [Math.floor(copper / 10_000), 'gold'],
      [Math.floor(copper / 100) % 100, 'silver'],
      [copper % 100, 'copper'],
    ] as const
  ).flatMap(([n, metal]) => (n > 0 ? [`${n} ${metal}`] : []));
  return words.length ? words.join(' ') : 'no coins';
}
