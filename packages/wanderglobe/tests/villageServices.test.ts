import { describe, expect, it } from 'vitest';
import { hillside, place, plain, river, valley } from './grownSites';
import { growSettlement } from '../src/world/settlements/grown';
import { PACKS } from '../src/world/settlements/grown/packs';

/** A hero begins in a village of a hundred people and needs an inn, a smithy and a shrine there (D-1554). */
describe('the services of a village of a hundred', () => {
  for (const id of [
    'medieval-north',
    'celtic-greens',
    'norse-longhouses',
    'earthen-courts',
    'raised-timber',
  ])
    it(`${id}: an inn, a smithy and a shrine on every ground`, () => {
      const pack = PACKS[id]!;
      for (const [name, ground] of Object.entries({ plain, hillside, valley, river }))
        for (let k = 0; k < 5; k++) {
          const { input, patch } = place(`t${k}`, 100, ground(), { pack: id });
          const { houses } = growSettlement(input, patch, k, pack).grown;
          for (const type of ['inn', 'smithy', 'shrine'])
            expect(
              houses.filter((h) => h.type === type),
              `${name} ${k}: ${type}`,
            ).toHaveLength(1);
        }
    });
});
