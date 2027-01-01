/**
 * The player's figure in a fight, on whatever ground: the combat's events told to its animator, the traces
 * of its styles, the dust of its _Charge_, and whom it looks at. The page says where the figure stands.
 */
import { Matrix4, Vector3 } from 'three/webgpu';
import type { Object3D, Quaternion } from 'three/webgpu';
import { Vec3d } from '@nickelm/wanderglobe/core';
import type { Combat, CombatEvent } from '../../game/combat';
import { CombatDrive } from '../../game/animation';
import type { CharacterController } from '../../game/character/controller';
import type { CharacterFigure } from '../character/figure';
import type { PlayerFigure } from '../character/player';
import type { TraceActor } from '../fx/styleTraces';
import { ChargeDust } from './chargeDust';

export class FightingHero {
  /** Its part in the traces of the styles (WP-2.166). */
  trace: TraceActor | null = null;
  /** Where its feet are drawn, planet-centered (m). */
  readonly feet = new Vec3d();
  private readonly acts: CombatDrive;
  /** The dust of its _Charge_ (WP-2.205), from the first one on. */
  private dust: ChargeDust | null = null;
  private readonly basis = new Matrix4();
  private readonly side = new Vector3();
  private readonly up = new Vector3();
  private readonly ahead = new Vector3();
  private readonly aim = new Vec3d();

  constructor(
    private readonly combat: Combat,
    private readonly me: string,
    private readonly actor: () => PlayerFigure['actor'],
    /** Puts the dust into the page's scene. */
    private readonly add: (o: Object3D) => void,
  ) {
    this.acts = new CombatDrive({ id: me, toward: this.toward });
  }

  /** One of the frame's combat events. */
  readonly take = (e: Readonly<CombatEvent>): void =>
    this.acts.take(e, this.actor(), this.combat.time);

  /** What its head follows: the middle of its target's body, null without one. */
  get looksAt(): Vec3d | null {
    const { target } = this.combat.get(this.me);
    const t = target === null ? undefined : this.combat.fighters.get(target);
    return t && !t.dead ? this.aim.copy(t.feet).addScaled(t.up, 0.75 * t.spec.height) : null;
  }

  /** The figure stands here now, and looks along `forward`. Returns how it is turned. */
  stood(
    f: CharacterFigure,
    feet: Readonly<Vec3d>,
    up: Readonly<Vec3d>,
    forward: Readonly<Vec3d>,
    turned: Quaternion,
  ): void {
    this.feet.copy(feet);
    this.up.set(up.x, up.y, up.z);
    this.ahead.set(forward.x, forward.y, forward.z);
    // The model's frame: +x to its left, +y up, +z forward.
    this.side.crossVectors(this.up, this.ahead);
    turned.setFromRotationMatrix(this.basis.makeBasis(this.side, this.up, this.ahead));
    this.trace?.attach(f);
    this.trace?.stand(feet, turned);
  }

  /** One frame, once it stands. */
  frame(c: CharacterController, dt: number): void {
    const { surging, spec } = this.combat.get(this.me);
    const runs = surging !== null && c.speed > 1 && c.body.onGround;
    if (runs && !this.dust) {
      this.dust = new ChargeDust(spec.height);
      this.add(this.dust.object);
    }
    this.dust?.update(runs, this.feet, this.basis, dt);
  }

  place(eye: Readonly<Vec3d>): void {
    this.dust?.place(eye);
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
