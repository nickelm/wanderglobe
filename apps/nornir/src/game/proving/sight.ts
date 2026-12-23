/**
 * The proving ground as the engine's world queries see it (WP-2.122): `WorldQuery` over its
 * height field, its water and what stands on it, and the combat rules' line of sight through it
 * (`querySight`), the same as on a world. The ramps, boxes, ledges, trunks and boulders hide; the
 * dummies do not.
 */
import { groundOf, WorldQuery } from '@nickelm/wanderglobe/query';
import type { ObstacleField } from '@nickelm/wanderglobe/query';
import { querySight } from '../combat/sight';
import type { Fighter } from '../combat';
import type { ProvingGround } from './provingGround';

export function provingQuery(
  ground: ProvingGround,
  obstacles: ObstacleField | null = null,
): WorldQuery {
  return new WorldQuery({
    radius: ground.radius,
    ground: groundOf(
      (d) => ground.height(d),
      (d) => ground.waterLevel(d),
    ),
    obstacles,
  });
}

/** The sight test for `Combat.sight` on the proving ground. */
export function provingSight(
  ground: ProvingGround,
  obstacles: ObstacleField | null = null,
): (from: Fighter, to: Fighter) => boolean {
  return querySight(provingQuery(ground, obstacles));
}
