/**
 * What stands on the proving ground (WP-2.122, D-703): its trunks, boulders and training dummies
 * as the solids the engine's `ObstacleField` keeps, over a source of its own, so a body meets them
 * here as it meets the world's trees and rocks. The field holds the whole patch from the start;
 * the host calls its `update` once a frame, which takes a fallen dummy away and puts it back.
 */
import { inBlock, ObstacleField, solidDisc } from '@nickelm/wanderglobe/query';
import type { Solid } from '@nickelm/wanderglobe/query';
import { COMBAT } from '../combat/numbers';
import type { ProvingGround } from './provingGround';

/** A boulder as drawn: an icosahedron squashed to 0.7, its middle 0.4 of its radius up. */
export const BOULDER = { squash: 0.7, middle: 0.4, girth: 0.9 };
/** How far a solid reaches under its ground (m). */
const FOOT = 1;

/**
 * The patch's obstacles, in place. `standing(i)` tells whether the layout's dummy `i` stands
 * (`dummy-<i>` of the combat rules); a fallen one is walked over.
 */
export function provingObstacles(
  ground: ProvingGround,
  standing: (dummy: number) => boolean = () => true,
): ObstacleField {
  const fixed: Solid[] = [];
  const dummies: Solid[] = [];
  const at = (x: number, y: number) => {
    const d = ground.direction(x, y);
    return { d, h: ground.height(d) ?? ground.elevation };
  };
  for (const p of ground.layout.pieces) {
    if (p.kind === 'trunk') {
      const { d, h } = at(p.x, p.y);
      fixed.push(solidDisc('tree', 'block', d, p.radius, h - FOOT, h + p.height));
    } else if (p.kind === 'boulder') {
      const { d, h } = at(p.x, p.y);
      const top = h + p.radius * (BOULDER.middle + BOULDER.squash);
      fixed.push(solidDisc('rock', 'block', d, p.radius * BOULDER.girth, h - FOOT, top));
    } else if (p.kind === 'dummy') {
      const { d, h } = at(p.x, p.y);
      const n = COMBAT.dummy;
      // Open: a dummy does not hide itself, nor what is behind it, from the combat's sight.
      dummies.push(solidDisc('dummy', 'block', d, n.radius, h - FOOT, h + n.height, true));
    }
  }
  const field = new ObstacleField({
    radius: ground.radius,
    reach: ground.layout.half * Math.SQRT2,
    sources: [
      {
        version: () => 0,
        build: (block, put) => {
          const mine = inBlock(block);
          for (const s of fixed) if (mine(s.at)) put(s);
          return true;
        },
      },
      {
        version: () => dummies.map((_, i) => (standing(i) ? '1' : '0')).join(''),
        build: (block, put) => {
          const mine = inBlock(block);
          dummies.forEach((s, i) => {
            if (standing(i) && mine(s.at)) put(s);
          });
          return true;
        },
      },
    ],
  });
  field.follow({ spot: ground.origin });
  field.settle();
  return field;
}
