/**
 * From the rules to the animator (P-051, section 5): the combat's events written into an
 * `ActorDrive`. One way only: the animator never answers.
 */
import { isAvoided } from '../combat/events';
import type { CombatEvent } from '../combat/events';
import type { AttackId } from '../combat/numbers';
import { isShot } from '../classes';
import { clamp } from './math';
import type { AttackVariant } from './roles';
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

/** An ability has its own blow, and the plain ones change about. */
/** How long the guard is up for a blow it meets (s). */
const MEETS = 0.4;
const BLOWS: Readonly<Partial<Record<AttackId, AttackVariant>>> = { strike: 3, hamstring: 2 };

/** Turns the combat's events into one character's. */
export class CombatDrive {
  private readonly from = { x: 0, z: 1 };

  constructor(readonly options: CombatDriveOptions) {}

  /**
   * Takes one event; events about others are left alone. `now` is the rules' clock as the frame
   * ends (s): of a wind-up told since, that much is over, and the clip lands with the blow.
   */
  take(e: Readonly<CombatEvent>, drive: ActorDrive, now = e.time): void {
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
    if (e.type === 'miss' && (e.by ?? e.target) === id && isAvoided(e.reason)) {
      // Weapon or shield goes up to meet it, or the body gives way; one that misses moves nobody.
      if (e.reason === 'parried' || e.reason === 'blocked')
        drive.events.push({ type: 'block', on: true, lasts: MEETS });
      else if (e.reason === 'evaded') drive.events.push({ type: 'hit', x: 0, z: 1, severity: 0.3 });
      return;
    }
    if ((e.type === 'stun' || e.type === 'sleep') && e.target === id)
      drive.events.push({ type: 'stun', on: true });
    if (e.id !== id) return;
    switch (e.type) {
      case 'windup':
        // The rules tell of the fight a step after its first blow: that one swings the weapon,
        // which is in the hand at once.
        drive.stance = 'combat';
        if (drawsWeapon) drive.drawn = true;
        drive.events.push({
          type: 'attack',
          windup: Math.max(0, e.duration - (now - e.time)),
          variant: BLOWS[e.ability],
        });
        break;
      case 'cast':
        drive.stance = 'combat';
        // A shot is a bow's blow with a long wind-up: drawn, held, and let go as the cast ends.
        if (isShot(e.spell)) {
          if (drawsWeapon) drive.drawn = true;
          const windup = Math.max(0, e.duration - (now - e.time));
          drive.events.push({ type: 'attack', windup });
        } else drive.events.push({ type: 'castStart' });
        break;
      case 'castEnd':
        // Let go, the hands fling it; broken off, they fall.
        if (e.how !== 'done') drive.events.push({ type: 'interrupt' });
        else if (!isShot(e.spell)) drive.events.push({ type: 'castRelease' });
        break;
      case 'enchant':
        // One laid at once is flung as an instant cast; one that was cast has been let go already.
        if (e.target !== id && !drive.events.some((x) => x.type === 'castRelease'))
          drive.events.push({ type: 'castRelease' });
        break;
      case 'miss':
        // A blow at one who is dead by then still swings; one broken off stops.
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
      case 'stunEnd':
      case 'sleepEnd':
        if (!e.still) drive.events.push({ type: 'stun', on: false });
        break;
      case 'death':
        drive.events.push({ type: 'death' });
        break;
      case 'revive':
        drive.events.push({ type: 'revive' });
        break;
      case 'heal':
        // One laid at once is flung; one that was cast has been let go already.
        if (e.spell && e.id === id && !drive.events.some((x) => x.type === 'castRelease'))
          drive.events.push({ type: 'castRelease' });
        break;
      case 'target':
      case 'held':
      case 'slow':
      case 'slowEnd':
      case 'refused':
        break;
    }
  }
}
