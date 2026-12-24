/**
 * The rule of a change of shape (D-1029, P-056): for how long one stays in it and how long it is
 * before the next, the same for every shape; and what each shape is good at, its gift (D-1034).
 * It knows no foe and no body, so that the bärsärk that is met (`../foes/berserk.ts`) and the
 * bärsärk that is played (phase 5, D-1031) go by the same one.
 *
 * Whoever keeps a `ShapeClock` asks it whether a shape may be taken, tells it which and when, and
 * tells it when it is left: early, or once it is `over`. The clock lays the shape's gift on the
 * fighter and takes it off again; what else a shape does to a body or a fight is its owner's (a
 * rage's haste, `Fighter.haste`, which no gift touches).
 *
 * A further shape is a row of `SHAPE_GIFTS`. Where its gift is a new one, that is a field of the
 * fighter's that the rules of the fight read, its name here and what it is without a shape in
 * `NO_GIFT`, which `Combat.revive` lays on too. What reads the field has to be there for whoever
 * takes the shape: `Fighter.speedFactor` moves the foes and the wolves, and nothing moves the
 * player by it yet. A gift that is an act of its own, with a start and an arrival (a charge), has
 * its rule with the foes or in the combat, and here only its figure.
 */
import type { Fighter } from './combat';

export interface ShapeRule {
  /** The shape lasts this long from when it is taken (s). */
  lasts: number;
  /** It may be taken again this long after it was taken, not after it was left (s). */
  every: number;
}

/** Niklas's figures: half a minute in every five (D-1029). */
export const SHAPE_RULE: ShapeRule = { lasts: 30, every: 300 };

/** What a gift may be: the fighter's own fields that a shape lays its figure on. */
type Gifts = Pick<Fighter, 'critical' | 'swift'>;
export type ShapeGift = Readonly<Partial<Gifts>>;

/** A fighter out of every shape. */
export const NO_GIFT: Readonly<Gifts> = { critical: 1, swift: 1 };

/**
 * What each shape is good at, by its id (`../character/shapes.ts`): the bear lands critical hits
 * and the wolf swings faster (D-1034). The figures are ours, and the same on purpose: over a rage
 * the wolf's many light blows do about what the bear's fewer heavy ones do.
 */
export const SHAPE_GIFTS: Readonly<Record<string, ShapeGift>> = {
  bear: { critical: 1.5 },
  wolf: { swift: 1.5 },
};

/** Clock comparisons forgive this much (s): a sum of fixed steps drifts by less. */
const EPS = 1e-9;

/** One fighter's changes of shape, by its owner's clock (s). */
export class ShapeClock {
  /** When it was last taken; -Infinity for never. */
  takenAt = -Infinity;
  /** Whether the fighter is in it now. */
  on = false;

  constructor(
    readonly rule: ShapeRule,
    private readonly fighter: Gifts,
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

  /**
   * Goes into the shape of an id; false, and nothing changes, where none may be taken yet. One
   * clock for all of them: whoever has another shape by then waits for it as long.
   */
  take(now: number, shape: string): boolean {
    if (!this.ready(now)) return false;
    this.takenAt = now;
    this.on = true;
    Object.assign(this.fighter, NO_GIFT, SHAPE_GIFTS[shape]);
    return true;
  }

  /** Out of it, worn out or before. The next is no sooner for it. */
  leave(): void {
    if (!this.on) return;
    this.on = false;
    Object.assign(this.fighter, NO_GIFT);
  }
}
