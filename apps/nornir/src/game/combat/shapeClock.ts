/**
 * The rule of a change of shape (D-1029, P-056): for how long one stays in it, how long it is
 * before the next, and what every hit is worth meanwhile. It knows no foe and no beast, so that
 * the bärsärk that is met (`../foes/berserk.ts`) and the bärsärk that is played (phase 5, D-1031)
 * go by the same one.
 *
 * Whoever keeps a `ShapeClock` asks it whether the shape may be taken, tells it when it is, and
 * tells it when it is left: early, or once it is `over`. The clock lays the critical hits on the
 * fighter and takes them off again; what else a shape does to a body or a fight is its owner's.
 */
import type { Fighter } from './combat';

export interface ShapeRule {
  /** The shape lasts this long from when it is taken (s). */
  lasts: number;
  /** It may be taken again this long after it was taken, not after it was left (s). */
  every: number;
  /** Every hit landed in it is a critical one, and does this many times the damage. */
  critical: number;
}

/** Niklas's figures: half a minute in every five, always critical (D-1029); the 1.5 is ours. */
export const SHAPE_RULE: ShapeRule = { lasts: 30, every: 300, critical: 1.5 };

/** Clock comparisons forgive this much (s): a sum of fixed steps drifts by less. */
const EPS = 1e-9;

/** One fighter's shape, by its owner's clock (s). */
export class ShapeClock {
  /** When it was last taken; -Infinity for never. */
  takenAt = -Infinity;
  /** Whether the fighter is in it now. */
  on = false;

  constructor(
    readonly rule: ShapeRule,
    private readonly fighter: Pick<Fighter, 'critical'>,
  ) {}

  /** Whether it may be taken at `at`: now, or a moment ahead that a roar leads up to. */
  ready(at: number): boolean {
    return !this.on && this.wait(at) <= EPS;
  }

  /** Seconds from `now` until it may be taken again; 0 where it may. */
  wait(now: number): number {
    return Math.max(0, this.takenAt + this.rule.every - now);
  }

  /** Seconds of it left at `now`; 0 out of it. */
  left(now: number): number {
    return this.on ? Math.max(0, this.takenAt + this.rule.lasts - now) : 0;
  }

  /** Whether it is worn out: its owner leaves it then. */
  over(now: number): boolean {
    return this.on && this.left(now) <= EPS;
  }

  /** Goes into it; false, and nothing changes, where it may not be taken yet. */
  take(now: number): boolean {
    if (!this.ready(now)) return false;
    this.takenAt = now;
    this.on = true;
    this.fighter.critical = this.rule.critical;
    return true;
  }

  /** Out of it, worn out or before. The next is no sooner for it. */
  leave(): void {
    if (!this.on) return;
    this.on = false;
    this.fighter.critical = 1;
  }
}
