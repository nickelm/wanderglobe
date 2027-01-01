/**
 * The player's character on the proving ground (P-051): the host of `PlayerFigure` in the page's
 * plain scene, and the combat's events told to its animator.
 *
 * - **Floors.** The feet find the ground the body stands on: the patch, its pieces, and the tops
 *   of what stands on it.
 * - **Light.** The scene's own sun and its shadow map, on a surface the page's other characters
 *   share (`sharedSurface`, WP-2.161): one material, one table of dyes and one set of texture
 *   arrays for the hero and the foes.
 * - **The fight.** A wind-up swings, a blow taken flinches, a fight draws the weapon and its end
 *   puts it away; the head follows the target.
 */
import { Vec3d } from '@nickelm/wanderglobe/core';
import type { ObstacleField } from '@nickelm/wanderglobe/query';
import { placeCameraRelative } from '@nickelm/wanderglobe/render';
import type { Combat, CombatEvent } from '../../game/combat';
import type { ProvingGround } from '../../game/proving';
import { sceneSurface } from '../character/material';
import type { SurfaceSource } from '../character/sharedSurface';
import { PlayerFigure } from '../character/player';
import type { PlayerOptions } from '../character/player';
import type { FloorAt } from '../character/playerGround';
import type { TraceActor } from '../fx/styleTraces';
import { FightingHero } from './fightingHero';
import type { ProvingPlayer } from './player';
import type { ProvingScene, SceneExtra } from './scene';

/** The floors of the proving ground and of what stands on it. */
export function provingFloor(ground: ProvingGround, obstacles: ObstacleField): FloorAt {
  const support = { floor: 0, slope: 0, ceiling: 0 };
  const shape = { radius: 0, height: 0, step: 0 };
  return (d, feet, reach) => {
    const c = ground.layers(d, feet, reach);
    shape.step = reach;
    obstacles.support(d, feet, shape, support);
    const floor = Math.max(c?.floor ?? -Infinity, support.floor);
    return floor === -Infinity ? null : floor;
  };
}

export { sharedSurface } from '../character/sharedSurface';

export class ProvingHero implements SceneExtra {
  readonly player: PlayerFigure;
  private readonly acts: FightingHero;
  private body: ProvingPlayer | null = null;
  private readonly view = {
    eye: new Vec3d(),
    forward: new Vec3d(),
    follows: true,
    target: null as Vec3d | null,
  };
  private readonly pose = { spot: new Vec3d(), heading: 0, height: 0, radius: 0 };

  constructor(
    scene: ProvingScene,
    combat: Combat,
    obstacles: ObstacleField,
    me: string,
    options: PlayerOptions = {},
    /** The page's shared surface; a surface of the hero's own where left out. */
    surface: SurfaceSource = (assets) => sceneSurface(assets, scene.sun, scene.renderer),
  ) {
    const { ground } = scene;
    this.pose.radius = ground.radius;
    this.acts = new FightingHero(
      combat,
      me,
      () => this.player.actor,
      (o) => void scene.scene.add(o),
    );
    this.player = new PlayerFigure(
      {
        radius: ground.radius,
        floorAt: provingFloor(ground, obstacles),
        surface,
        add: (f) => void scene.scene.add(f.object),
        place: (f, feet, up, forward) => this.acts.stood(f, feet, up, forward, f.object.quaternion),
        turn: (heading) => {
          if (this.body) this.body.controller.heading = heading;
        },
      },
      { standIn: scene.figure, ...options },
    );
    scene.extras.push(this);
    this.player.visible = true;
  }

  /** One of the frame's combat events. */
  readonly take = (e: Readonly<CombatEvent>): void => this.acts.take(e);

  /** Where its feet are drawn, planet-centered (m). */
  get feet(): Vec3d {
    return this.acts.feet;
  }

  /** Its part in the traces of the styles (WP-2.166). */
  set trace(t: TraceActor) {
    this.acts.trace = t;
  }

  /** One frame, once the player is posed and the camera has its place. */
  frame(
    p: ProvingPlayer,
    eye: Readonly<Vec3d>,
    forward: Readonly<Vec3d>,
    follows: boolean,
    dt: number,
  ): void {
    const { pose, view } = this;
    this.body = p;
    pose.spot.copy(p.renderSpot);
    pose.heading = p.renderHeading;
    pose.height = p.renderHeight;
    view.eye.copy(eye);
    view.forward.copy(forward);
    view.follows = follows;
    view.target = this.acts.looksAt;
    this.player.update(p.controller, pose, view, dt);
    this.acts.frame(p.controller, dt);
  }

  /** The scene's call before each frame is drawn. */
  place(eye: Readonly<Vec3d>): void {
    const f = this.player.figure;
    if (f) placeCameraRelative(f.object, this.feet, eye);
    this.acts.place(eye);
  }
}
