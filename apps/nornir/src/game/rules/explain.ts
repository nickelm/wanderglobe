/**
 * A swing taken apart, for an interface to print (WP-2.172): what the weapon, the quickness and the
 * haste each have in the time it takes, whether the floor holds it, and what a blow does.
 */
import { RULES, WEAPONS } from './numbers';
import type { WeaponTypeId } from './numbers';
import {
  attributeFor,
  criticalFactor,
  gearFactor,
  hasted,
  quicknessFactor,
  speedOf,
} from './swing';
import type { SwingSpec } from './swing';

/** What lies on a fighter for a while and changes its swing or its blow. */
export interface SwingMood {
  /** All its haste together: a fraction, under 0 for one that is slowed. */
  haste: number;
  /** What its weapon's blow is multiplied by (a bear's gift). */
  might: number;
  /** Whether every hit is a critical one. */
  critical: boolean;
}

/** One swing, taken apart. Times in seconds, damage in points. */
export interface SwingAccount {
  /** What it swings and how fast each is; none for one that has no weapon. */
  weapons: { type: WeaponTypeId; speed: number }[];
  /** The swing's speed before anything else: the weapon's, or the mean of the two. */
  speed: number;
  /** What the quickness adds to that; under 0 it is the faster for it. Null without a weapon. */
  quickness: { points: number; adds: number } | null;
  /** What the gear worn adds to that: 0 or under. */
  gear: { share: number; adds: number };
  /** What the haste adds to that, before the floor. */
  haste: { share: number; adds: number };
  /** Whether it would be shorter than any swing may be, and is held up. */
  floor: boolean;
  /** The time from one swing to the next. */
  every: number;
  /** What a gift multiplies the blow by (a bear's 1.5); 1 for none. `blow` has it in it. */
  might: number;
  /** The attribute points that the blow goes by; null without a weapon. */
  attribute: number | null;
  /** A plain hit's least and most, in whole points as it lands. */
  blow: [number, number];
  /** A critical hit's least and most, where its hits are; else null. */
  critical: [number, number] | null;
  /** What it does a second on average, every blow landing. */
  perSecond: number;
}

const CALM: SwingMood = { haste: 0, might: 1, critical: false };

/** Takes a fighter's swing apart, as it is with what lies on it now. */
export function explainSwing(swing: SwingSpec, on: Readonly<SwingMood> = CALM): SwingAccount {
  const { made, interval } = swing;
  const speed = made ? speedOf(made.weapons, made.speeds) : interval;
  const worn = 1 - gearFactor(made?.gear);
  const every = hasted(interval, on.haste);
  const [lo, hi] = swing.damage.map((x) => x * on.might);
  const meanCritical = on.critical ? criticalFactor(0.5) : 1;
  return {
    weapons: (made?.weapons ?? []).map((type, i) => ({
      type,
      speed: made?.speeds?.[i] ?? WEAPONS[type].speed,
    })),
    speed,
    quickness: made
      ? {
          points: made.attributes.quickness,
          adds: speed * (quicknessFactor(made.attributes.quickness) - 1),
        }
      : null,
    gear: { share: worn, adds: interval - interval / (1 - worn) },
    haste: { share: on.haste, adds: -interval * on.haste },
    floor: interval * (1 - on.haste) < RULES.swing.least,
    every,
    might: on.might,
    attribute: made ? attributeFor(made.weapons, made.attributes) : null,
    blow: [Math.round(lo), Math.round(hi)],
    critical: on.critical
      ? [Math.round(lo * criticalFactor(0)), Math.round(hi * criticalFactor(1))]
      : null,
    perSecond: (((lo + hi) / 2) * meanCritical) / every,
  };
}
