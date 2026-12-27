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
import { Matrix4, Vector3 } from 'three/webgpu';
import { Vec3d } from '@nickelm/wanderglobe/core';
import type { ObstacleField } from '@nickelm/wanderglobe/query';
import { placeCameraRelative } from '@nickelm/wanderglobe/render';
import type { Combat, CombatEvent } from '../../game/combat';
import { CombatDrive } from '../../game/animation';
import type { ProvingGround } from '../../game/proving';
import type { CharacterAssets } from '../character/assets';
import type { CharacterFigure } from '../character/figure';
import { sceneSurface } from '../character/material';
import type { CharacterSurface } from '../character/material';
import { PlayerFigure } from '../character/player';
import type { PlayerOptions } from '../character/player';
import type { FloorAt } from '../character/playerGround';
import type { TraceActor } from '../fx/styleTraces';
import { ChargeDust } from './chargeDust';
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

/** Hands out a host's one surface for its characters. */
export type SurfaceSource = (assets: CharacterAssets) => CharacterSurface;

/**
 * One surface for every character a scene draws, made when the first of them asks. Whoever has
 * it cannot give it back (`dispose` does nothing): it is the page's, and lasts as long.
 */
export function sharedSurface(
  make: (assets: CharacterAssets) => CharacterSurface,
): SurfaceSource & { readonly made: CharacterSurface | null } {
  let own: CharacterSurface | null = null;
  let lent: CharacterSurface | null = null;
  const source = (assets: CharacterAssets): CharacterSurface => {
    own ??= make(assets);
    const { material, dyes, textures } = own;
    return (lent ??= { material, dyes, textures, dispose() {} });
  };
  return Object.defineProperty(source, 'made', { get: () => own }) as SurfaceSource & {
    readonly made: CharacterSurface | null;
  };
}

export class ProvingHero implements SceneExtra {
  readonly player: PlayerFigure;
  /** Its part in the traces of the styles (WP-2.166). */
  trace: TraceActor | null = null;
  private readonly acts: CombatDrive;
  /** The dust of its _Charge_ (WP-2.205), from the first one on. */
  private dust: ChargeDust | null = null;
  private body: ProvingPlayer | null = null;
  /** Where its feet are drawn, planet-centered (m). */
  readonly feet = new Vec3d();
  private readonly basis = new Matrix4();
  private readonly side = new Vector3();
  private readonly up = new Vector3();
  private readonly ahead = new Vector3();
  private readonly view = {
    eye: new Vec3d(),
    forward: new Vec3d(),
    follows: true,
    target: null as Vec3d | null,
  };
  private readonly aim = new Vec3d();
  private readonly pose = { spot: new Vec3d(), heading: 0, height: 0, radius: 0 };

  constructor(
    private readonly scene: ProvingScene,
    private readonly combat: Combat,
    obstacles: ObstacleField,
    private readonly me: string,
    options: PlayerOptions = {},
    /** The page's shared surface; a surface of the hero's own where left out. */
    surface: SurfaceSource = (assets) => sceneSurface(assets, scene.sun, scene.renderer),
  ) {
    const { ground } = scene;
    this.pose.radius = ground.radius;
    this.player = new PlayerFigure(
      {
        radius: ground.radius,
        floorAt: provingFloor(ground, obstacles),
        surface,
        add: (f) => void scene.scene.add(f.object),
        place: (f, feet, up, forward) => this.stand(f, feet, up, forward),
        turn: (heading) => {
          if (this.body) this.body.controller.heading = heading;
        },
      },
      { standIn: scene.figure, ...options },
    );
    this.acts = new CombatDrive({ id: me, toward: this.toward });
    scene.extras.push(this);
    this.player.visible = true;
  }

  /** One of the frame's combat events. */
  readonly take = (e: Readonly<CombatEvent>): void =>
    this.acts.take(e, this.player.actor, this.combat.time);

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
    const { target } = this.combat.get(this.me);
    const t = target === null ? undefined : this.combat.fighters.get(target);
    view.target = t && !t.dead ? this.aim.copy(t.feet).addScaled(t.up, 0.75 * t.spec.height) : null;
    this.player.update(p.controller, pose, view, dt);
    const { surging, spec } = this.combat.get(this.me);
    const runs = surging !== null && p.controller.speed > 1 && p.controller.body.onGround;
    if (runs && !this.dust) {
      this.dust = new ChargeDust(spec.height);
      this.scene.scene.add(this.dust.object);
    }
    this.dust?.update(runs, this.feet, this.basis, dt);
  }

  /** The scene's call before each frame is drawn. */
  place(eye: Readonly<Vec3d>): void {
    const f = this.player.figure;
    if (f) placeCameraRelative(f.object, this.feet, eye);
    this.dust?.place(eye);
  }

  private stand(
    f: CharacterFigure,
    feet: Readonly<Vec3d>,
    up: Readonly<Vec3d>,
    forward: Readonly<Vec3d>,
  ): void {
    this.feet.copy(feet);
    this.up.set(up.x, up.y, up.z);
    this.ahead.set(forward.x, forward.y, forward.z);
    // The model's frame: +x to its left, +y up, +z forward.
    this.side.crossVectors(this.up, this.ahead);
    f.object.quaternion.setFromRotationMatrix(this.basis.makeBasis(this.side, this.up, this.ahead));
    this.trace?.attach(f);
    this.trace?.stand(feet, f.object.quaternion);
  }

  /** Where another fighter stands, in the figure's own frame. */
  private readonly toward = (id: string, out: { x: number; z: number }): boolean => {
    const o = this.combat.fighters.get(id);
    if (!o) return false;
    const { feet, side, ahead } = this;
    const x = o.feet.x - feet.x;
    const y = o.feet.y - feet.y;
    const z = o.feet.z - feet.z;
    out.x = x * side.x + y * side.y + z * side.z;
    out.z = x * ahead.x + y * ahead.y + z * ahead.z;
    return true;
  };
}
