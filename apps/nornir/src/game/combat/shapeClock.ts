/**
 * The rule of a change of shape (D-1029, P-056): for how long one stays in it and how long it is
 * before the next; and what each shape is good at, its gift (D-1034). The bärsärk's three, the
 * bear, the wolf and the boar, go by one rule (`SHAPE_RULE`), and the huskarl's stag by another
 * (`STAG_RULE`, D-1205). It knows no foe and no body, so that those who are met
 * (`../foes/berserk.ts`, `../foes/huskarl.ts`) and those who are played (phase 5, D-1031) go by the
 * same ones.
 *
 * Whoever keeps a `ShapeClock` asks it whether a shape may be taken, tells it which and when, and
 * tells it when it is left: early, or once it is `over`. The clock lays on the fighter what the
 * shapes have in common (`IN_SHAPE`: each of its hits is a critical one, D-1040, which the stag
 * alone has not) and the shape's own gift, and takes both off again; what else a shape does to a
 * body or a fight is its owner's (`Fighter.taken` and `haste`, which no gift touches).
 *
 * A further shape is a row of `SHAPE_GIFTS`. Where its gift is a new one, that is a field of the
 * fighter's that the rules of the fight read, its name here and what it is without a shape in
 * `NO_SHAPE`, which `Combat.revive` lays on too. What reads the field has to be there for whoever
 * takes the shape. The boar's gift is an act of its own, with a start and an arrival: here is only
 * how many charges the shape brings, and the charge's rule is the combat's (`Combat.charge`).
 */
import type { Fighter } from './combat';

export interface ShapeRule {
  /** The shape lasts this long from when it is taken (s). */
  lasts: number;
  /** It may be taken again this long after it was taken, not after it was left (s). */
  every: number;
}

/** The bärsärk's shapes, by Niklas's figures: half a minute in every five (D-1029). */
export const SHAPE_RULE: ShapeRule = { lasts: 30, every: 300 };

/** The huskarl's stag, by the original's: half a minute in every thirty (D-1205). */
export const STAG_RULE: ShapeRule = { lasts: 30, every: 1800 };

/**
 * What the stag multiplies a huskarl's full health by, from which level on: the original's four
 * ranks at its levels (D-1205, D-1240). Whoever has no level has the first.
 */
export const STAG_HEALTH = [
  { level: 15, hale: 1.2 },
  { level: 25, hale: 1.3 },
  { level: 35, hale: 1.4 },
  { level: 45, hale: 1.5 },
] as const;

/** What a gift may be: the fighter's own fields that a shape lays its figure on. */
type Shaped = Pick<Fighter, 'critical' | 'might' | 'swift' | 'charges' | 'hale' | 'unguarded'>;
export type ShapeGift = Readonly<Partial<Shaped>>;
/** What the clock has to do with of a fighter: what a shape lays on it, and its health. */
export type ShapeBearer = Shaped & { health: number; readonly spec: { readonly health: number } };

/** A fighter out of every shape. */
export const NO_SHAPE: Readonly<Shaped> = {
  critical: false,
  might: 1,
  swift: 0,
  charges: 0,
  hale: 1,
  unguarded: false,
};

/** What a shape gives whoever is in it unless its row says otherwise: the original's critical hits, and no
 * evading, parrying or blocking (P-057). */
export const IN_SHAPE: Readonly<Pick<Fighter, 'critical' | 'unguarded'>> = {
  critical: true,
  unguarded: true,
};

/**
 * What each shape is good at, by its id (`../character/shapes.ts`): the bear's weapon strikes half
 * again as hard, and the wolf has a third of haste, which is half again as often (D-1034, D-1040).
 * So their plain blows are worth the same over a rage with every weapon whose calm swing is 2.25 s
 * or more; with a faster one the wolf would go under the floor of 1.5 s, and is held up. Styles
 * that go with the swing keep them equal: what one adds and what it costs both go by the swing
 * after haste, so the wolf's come oftener, lighter and cheaper (D-1068). The boar strikes as a
 * person does and has one charge for as long as it is in its shape, hence one in five minutes
 * (D-1070). The stag, whose bearer does not rage, has more health and nothing else: neither
 * critical hits nor speed (D-1205).
 */
export const SHAPE_GIFTS: Readonly<Record<string, ShapeGift>> = {
  bear: { might: 1.5 },
  wolf: { swift: 1 / 3 },
  boar: { charges: 1 },
  stag: { critical: false, unguarded: false, hale: STAG_HEALTH[0].hale },
};

/**
 * The gift of a shape at its bearer's level: the stag's grows by its ranks and is none below the
 * first, the others are the same at every level. Without a level, `SHAPE_GIFTS` as it stands.
 */
export function shapeGift(shape: string, level?: number): ShapeGift {
  const gift = SHAPE_GIFTS[shape];
  if (shape !== 'stag' || level === undefined) return gift;
  const rank = STAG_HEALTH.findLast((r) => level >= r.level);
  return { ...gift, hale: rank?.hale ?? 1 };
}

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
    private readonly fighter: ShapeBearer,
    /** Its bearer's level, for a gift that grows; left out where it has none. */
    private readonly level?: number,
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
   * clock for all of them: whoever has another shape by then waits for it as long. What a gift adds
   * to its full health it has at once.
   */
  take(now: number, shape: string): boolean {
    if (!this.ready(now)) return false;
    this.takenAt = now;
    this.on = true;
    const f = this.fighter;
    Object.assign(f, NO_SHAPE, IN_SHAPE, shapeGift(shape, this.level));
    f.health += (f.hale - 1) * f.spec.health;
    return true;
  }

  /**
   * Out of it, worn out or before. The next is no sooner for it. It keeps the health it has, up to
   * its own full health.
   */
  leave(): void {
    if (!this.on) return;
    this.on = false;
    const f = this.fighter;
    Object.assign(f, NO_SHAPE);
    f.health = Math.min(f.health, f.spec.health);
  }
}
