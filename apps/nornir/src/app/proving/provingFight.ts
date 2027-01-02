/**
 * The fight on the proving ground (WP-2.126): the page's fight (`fight.ts`) with the training dummies and
 * their view. Sight is the ground's line of sight over its pieces and what stands on them (WP-2.127,
 * WP-2.122, D-838). The rules' rolls are seeded from `?seed=` (1983 by default) and `?attempt=` (1), D-710.
 */
import type { PerspectiveCamera } from 'three/webgpu';
import { Vec3d } from '@nickelm/wanderglobe/core';
import type { ObstacleField } from '@nickelm/wanderglobe/query';
import type { CombatEvent } from '../../game/combat';
import { addProvingDummies, provingObstacles, provingSight } from '../../game/proving';
import type { ProvingDummy, ProvingGround } from '../../game/proving';
import type { Action } from '../input/actions';
import { Fight, PLAYER } from './fight';
import type { Bodied, FightOptions, PickShape } from './fight';
import { FightView } from './fightView';

export class ProvingFight extends Fight {
  /** The trunks, the boulders and the standing dummies, for every body (WP-2.122). */
  readonly obstacles: ObstacleField;
  readonly dummies: ProvingDummy[];
  readonly view: FightView;

  constructor(
    readonly ground: ProvingGround,
    camera: PerspectiveCamera,
    opts: FightOptions,
    rise: () => void,
  ) {
    super(ground.radius, camera, opts, rise);
    this.obstacles = provingObstacles(ground, (i) => !this.combat.fighters.get(`dummy-${i}`)?.dead);
    // Line of sight over the pieces and past the trunks and boulders (D-838): the wolves' aggro,
    // Tab and attacks.
    this.combat.sight = provingSight(ground, this.obstacles);
    this.dummies = addProvingDummies(ground, this.combat);
    this.view = new FightView(this.combat, this.dummies, ground);
  }

  override frame(
    dt: number,
    player: Bodied,
    pressed: ReadonlySet<Action>,
    picks: readonly { x: number; y: number }[],
  ): void {
    this.obstacles.update();
    super.frame(dt, player, pressed, picks);
  }

  protected override showed(events: readonly CombatEvent[], dt: number): void {
    this.view.apply(events, PLAYER);
    this.view.update(dt, PLAYER);
  }

  protected override targets(): PickShape[] {
    const shown: PickShape[] = [];
    const a = new Vec3d();
    const b = new Vec3d();
    for (const d of this.dummies) {
      const f = this.combat.get(d.spec.id);
      const lie = this.view.dummies.get(d.spec.id)?.fall ?? 0;
      // A fallen dummy lies low: its axis is read from its foot to just over the ground.
      a.copy(f.feet).addScaled(f.up, 0.2);
      b.copy(f.feet).addScaled(f.up, lie > 0.5 ? 0.5 : f.spec.height + 0.1);
      const pa = this.project(a);
      const pb = this.project(b);
      if (!pa || !pb) continue;
      const span = Math.hypot(pb.x - pa.x, pb.y - pa.y);
      // About the body's width on the screen: its height's share of the drawn axis.
      shown.push({
        id: d.spec.id,
        a: pa,
        b: pb,
        width: (span * 0.6) / (f.spec.height + 0.1 - 0.2),
      });
    }
    return shown;
  }
}
