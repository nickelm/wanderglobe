/** The fires of the camps (WP-3.22c): each burns while the hero is in the land round it, its smoke over the trees. */
import { Vec3d } from '@nickelm/wanderglobe/core';
import type { WorldQuery } from '@nickelm/wanderglobe/query';
import { campOn } from '../../game/director';
import type { CampGround, Haunt, Haunts } from '../../game/director';

/** Where smoke and flames are drawn: the world view's effects. */
export interface FireEffects {
  fixed(key: string, preset: 'campfire', source: { pos: Vec3d; floor: number }): unknown;
  remove(key: string): void;
}

/** The ground a fire is laid on (`WorldQuery`). */
export type FireGround = CampGround & Pick<WorldQuery, 'ground'>;

const FIRES = {
  /** Lit while the hero is this near (m); put out beyond the second. */
  near: 2_000,
  far: 2_400,
  /** How often they are looked at (s). */
  every: 1,
};

export class CampFires {
  private readonly lit = new Set<string>();
  private looked = -Infinity;

  constructor(
    private readonly fires: readonly Pick<Haunt, 'id' | 'dir'>[],
    private readonly effects: FireEffects,
    private readonly radius: number,
  ) {}

  step(
    time: number,
    spot: Readonly<Vec3d>,
    ground: FireGround,
    land: Pick<Haunts, 'outside'>,
  ): void {
    if (time - this.looked < FIRES.every) return;
    this.looked = time;
    for (const fire of this.fires) {
      const key = `camp ${fire.id}`;
      const away = new Vec3d(...fire.dir).distanceTo(spot) * this.radius;
      if (away > FIRES.far && this.lit.delete(key)) this.effects.remove(key);
      if (away > FIRES.near || this.lit.has(key)) continue;
      const at = campOn(ground, land, fire, this.radius);
      if (typeof at === 'string') continue;
      const on = ground.ground(at);
      if (!on) continue;
      const floor = this.radius + on.height;
      this.effects.fixed(key, 'campfire', { pos: at.clone().scale(floor + 0.15), floor });
      this.lit.add(key);
    }
  }

  /** Puts them all out. */
  clear(): void {
    for (const key of this.lit) this.effects.remove(key);
    this.lit.clear();
  }
}
