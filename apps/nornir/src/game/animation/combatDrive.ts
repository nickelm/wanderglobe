/**
 * From the rules to the animator (P-051, section 5): the combat's events and the controller's
 * state written into an `ActorDrive`. One way only: the animator never answers.
 */
import type { CharacterController } from '../character/controller';
import type { CombatEvent } from '../combat/events';
import { clamp, wrapAngle } from './math';
import type { ActorDrive } from './stateMachine';

export interface CombatDriveOptions {
  /** The fighter this character is, as the rules name it. */
  id: string;
  /**
   * Toward another fighter in this character's model space (+x left, +z forward), written into
   * `out`; false where it is not known. A blow then counts as from the front.
   */
  toward?: (id: string, out: { x: number; z: number }) => boolean;
  /** Damage that makes a full flinch (points). */
  fullBlow?: number;
  /** Whether a fight draws the weapon and its end puts it away. On by default. */
  drawsWeapon?: boolean;
}

/** Turns the combat's events into one character's. */
export class CombatDrive {
  private readonly from = { x: 0, z: 1 };

  constructor(readonly options: CombatDriveOptions) {}

  /** Takes one event; events about others are left alone. */
  take(e: Readonly<CombatEvent>, drive: ActorDrive): void {
    const { id, toward, fullBlow = 40, drawsWeapon = true } = this.options;
    if (e.type === 'hit') {
      if (e.target !== id || e.amount <= 0) return;
      const { from } = this;
      if (!toward?.(e.id, from)) {
        from.x = 0;
        from.z = 1;
      }
      const severity = clamp(e.amount / fullBlow, 0.15, 1);
      drive.events.push({ type: 'hit', x: from.x, z: from.z, severity });
      return;
    }
    if (e.id !== id) return;
    switch (e.type) {
      case 'windup':
        drive.events.push({ type: 'attack', windup: e.duration });
        break;
      case 'miss':
        // A blow that is stepped out of still swings; one broken off stops.
        if (e.reason === 'interrupted') drive.events.push({ type: 'interrupt' });
        break;
      case 'use':
        // The one ability without a wind-up is a breath drawn in, told as an instant cast.
        if (e.ability === 'secondWind') drive.events.push({ type: 'castRelease' });
        break;
      case 'combat':
        drive.stance = e.on ? 'combat' : 'relaxed';
        if (drawsWeapon && drive.drawn !== e.on) {
          drive.drawn = e.on;
          if (drive.weaponClass !== 'unarmed')
            drive.events.push({ type: e.on ? 'draw' : 'sheathe' });
        }
        break;
      case 'death':
        drive.events.push({ type: 'death' });
        break;
      case 'revive':
        drive.events.push({ type: 'revive' });
        break;
      case 'target':
      case 'slow':
      case 'slowEnd':
      case 'heal':
      case 'refused':
        break;
    }
  }
}

/** The part of the character controller the animation reads. */
export type ControllerState = Readonly<
  Pick<CharacterController, 'velocity' | 'heading' | 'height' | 'onGround' | 'lastFall'>
>;

/** Follows a controller: its velocity as it is, its turn and its climb from step to step. */
export class ControllerDrive {
  private heading = 0;
  private height = 0;
  private onGround = true;
  private fall: ControllerState['lastFall'] = null;
  private fresh = true;

  /** After a teleport, so that it is not read as a turn or a fall. */
  reset(): void {
    this.fresh = true;
  }

  /** Writes the state after the controller's steps, `dt` s after the last call. */
  update(c: ControllerState, drive: ActorDrive, dt: number): void {
    const still = this.fresh || !(dt > 0);
    drive.velocity.forward = c.velocity.forward;
    drive.velocity.right = c.velocity.right;
    drive.turnRate = still ? 0 : clamp(wrapAngle(c.heading - this.heading) / dt, -12, 12);
    drive.velocity.up = still ? 0 : clamp((c.height - this.height) / dt, -80, 80);
    drive.onGround = c.onGround;
    if (!this.fresh) {
      // The ground is left upward by a jump, and downward or level by a ledge.
      if (this.onGround && !c.onGround && drive.velocity.up > 0.5)
        drive.events.push({ type: 'jump' });
      if (c.lastFall && c.lastFall !== this.fall)
        drive.events.push({ type: 'land', speed: c.lastFall.speed });
    }
    this.heading = c.heading;
    this.height = c.height;
    this.onGround = c.onGround;
    this.fall = c.lastFall;
    this.fresh = false;
  }
}
