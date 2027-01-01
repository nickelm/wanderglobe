/** No light hangs on nothing: every pane of a room that glows touches what holds it. */
import { expect, it } from 'vitest';
import { RockKind } from '../src/world/geology/rocks';
import { composeHouse } from '../src/world/settlements/grown/compose';
import type { BoxPiece } from '../src/world/settlements/grown/composeTypes';
import { kitOf, PACKS } from '../src/world/settlements/grown/packs';
import type { HouseType } from '../src/world/settlements/grown/types';
import { sampleHouse } from '../tools/grownHouseSamples';

/** Whether two boxes touch, within 3 cm; a turned one counts with its longer side both ways. */
function touch(a: BoxPiece, b: BoxPiece): boolean {
  const wide = (o: BoxPiece) => Math.max(o.half[0], o.half[2]);
  const level = (o: BoxPiece, k: 0 | 2) => (o.turn[3] === 1 ? o.half[k] : wide(o));
  return ([0, 1, 2] as const).every((k) => {
    const reach = k === 1 ? a.half[1] + b.half[1] : level(a, k) + level(b, k);
    return Math.abs(a.at[k] - b.at[k]) < reach + 0.03;
  });
}

it.each(['medieval-north', 'norse-longhouses', 'celtic-greens'] as const)(
  '%s: lanterns hang from a chain or an arm',
  (id) => {
    const pack = PACKS[id]!;
    const kit = kitOf(pack)!;
    let lanterns = 0;
    for (const type of Object.keys(pack.houses) as HouseType[])
      for (let n = 0; n < 6; n++) {
        const b = composeHouse(sampleHouse(pack, type, n, {}), pack, kit, RockKind.Granite);
        const boxes = b.interior?.boxes ?? [];
        for (const q of boxes) {
          if (q.slot !== 'pane') continue;
          const held = boxes.filter((o) => o.slot !== 'pane' && touch(o, q));
          expect(held.length, `${type} ${n}: ${q.what}`).toBeGreaterThan(0);
          if (q.what !== 'lantern') continue;
          lanterns++;
          const cap = held.find((o) => o.what === 'lantern cap')!;
          expect(
            boxes.some((o) => /^(chain|bracket)$/.test(o.what) && touch(o, cap)),
            `${type} ${n}`,
          ).toBe(true);
        }
      }
    expect(lanterns).toBeGreaterThan(5);
  },
);
