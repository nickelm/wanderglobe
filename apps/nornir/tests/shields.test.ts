/** The villages where one may begin, as the map marks them. */
import { expect, it } from 'vitest';
import { Vec3d } from '@nickelm/wanderglobe/core';
import { placesOf } from '../src/app/levels/shields';
import { REALMS } from '../src/game/hero';

it('marks each realm’s village with a shield of its own shape and color', () => {
  const places = placesOf(
    REALMS.map((realm, k) => ({ realm, dir: new Vec3d(0, 0, 1), village: `V${k}`, settlement: k })),
  );
  expect(places.map((p) => p.name)).toEqual(['V0', 'V1', 'V2']);
  expect(places.map((p) => p.settlement)).toEqual([0, 1, 2]);
  expect(new Set(places.map((p) => p.shield)).size).toBe(3);
  expect(new Set(places.map((p) => p.color)).size).toBe(3);
  expect(places[0]).toMatchObject({ at: [0, 0, 1], shield: 'shield-round', color: 0x2b5c9e });
});
