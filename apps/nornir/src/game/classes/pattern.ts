/**
 * The pattern of a style line (P-066, D-1204). 18 of the original's weapon lines learn a style at the
 * same sixteen ranks and hold much the same mix; where in a line each stands is what sets a weapon
 * apart. A line of ours fills the sixteen places, and `patternProblems` says where it departs.
 *
 * Here are the weapon lines of the kämpe's classes, by place and effect only. Their names, their
 * numbers and the rules behind them come with part C; the shield's line, which has ranks of its own,
 * comes with it too, and the hidden strikes with hiding (part J).
 */
import { LEVELS } from './levels';
import type { LineId } from './lines';

/** The ranks of the sixteen, the original's 1 to 50 doubled (D-1201); the first is there at once. */
export const STYLE_RANKS = [1, 4, 8, 12, 16, 20, 24, 30, 36, 42, 50, 58, 68, 78, 88, 100] as const;

/**
 * When a style can be used: at any time, from a place about the foe, after one's own defense, or
 * after another style of the line, given by its place (0 to 15).
 */
export type Opening = 'any' | 'side' | 'behind' | 'front' | 'block' | 'parry' | 'evade' | number;

/** What it does beyond its damage. */
export type Effect = 'taunt' | 'calm' | 'stun' | 'snare' | 'bleed' | 'slowSwing';

export interface StylePlace {
  readonly opens: Opening;
  readonly does?: Effect;
}

export interface StyleLine {
  /** What the line is like, in a few words. */
  readonly character: string;
  readonly places: readonly StylePlace[];
}

const at = (opens: Opening, does?: Effect): StylePlace => (does ? { opens, does } : { opens });

export const STYLE_LINES = {
  sword: {
    character: 'After a parry; wounds that bleed',
    places: [
      at('any'),
      at(0, 'bleed'),
      at('behind'),
      at('parry', 'slowSwing'),
      at('any', 'calm'),
      at('side', 'snare'),
      at(5, 'bleed'),
      at('parry', 'stun'),
      at('any', 'taunt'),
      at(7),
      at('front', 'slowSwing'),
      at(9, 'bleed'),
      at('any'),
      at('parry', 'slowSwing'),
      at('side', 'stun'),
      at(14),
    ],
  },
  axe: {
    character: 'From behind and the side; the heaviest chains',
    places: [
      at('any'),
      at(0),
      at('behind', 'bleed'),
      at('any', 'taunt'),
      at('any', 'calm'),
      at('side', 'snare'),
      at(5),
      at('behind', 'snare'),
      at(7, 'bleed'),
      at('parry', 'slowSwing'),
      at('side', 'slowSwing'),
      at(10),
      at('any'),
      at(8, 'bleed'),
      at('behind', 'stun'),
      at(14),
    ],
  },
  hammer: {
    character: 'From the front; stuns and slows the swing',
    places: [
      at('any'),
      at(0, 'slowSwing'),
      at('front'),
      at('any', 'taunt'),
      at('front', 'stun'),
      at('any', 'calm'),
      at(4),
      at('side', 'snare'),
      at('parry', 'slowSwing'),
      at(8, 'bleed'),
      at('any', 'slowSwing'),
      at(7),
      at('any'),
      at('front', 'stun'),
      at('parry', 'stun'),
      at(13),
    ],
  },
  spear: {
    character: 'Holds foes off: snares from every side',
    places: [
      at('any'),
      at(0),
      at('side', 'snare'),
      at('any', 'taunt'),
      at(2, 'bleed'),
      at('any', 'calm'),
      at('front', 'slowSwing'),
      at('parry', 'snare'),
      at(6),
      at('behind', 'snare'),
      at(9, 'bleed'),
      at('parry', 'slowSwing'),
      at('any'),
      at('side', 'snare'),
      at('front', 'stun'),
      at(14, 'bleed'),
    ],
  },
  twoWeapons: {
    character: 'After an evasion; many quick chains',
    places: [
      at('any'),
      at(0),
      at('evade', 'bleed'),
      at('any', 'taunt'),
      at(2),
      at('any', 'calm'),
      at('side', 'snare'),
      at(6, 'bleed'),
      at('evade', 'slowSwing'),
      at(8),
      at('behind', 'slowSwing'),
      at(10, 'bleed'),
      at('any'),
      at('evade', 'stun'),
      at('side', 'stun'),
      at(14),
    ],
  },
} as const satisfies Partial<Record<LineId, StyleLine>>;

/** How many of the sixteen, least and most, by what the original's lines have. */
const COUNTS = {
  any: [4, 7],
  place: [2, 5],
  defense: [1, 4],
  after: [4, 7],
  taunt: [1, 1],
  calm: [1, 1],
  stun: [1, 3],
  snare: [1, 4],
  bleed: [1, 5],
  slowSwing: [1, 5],
} as const;

const PLACES: readonly Opening[] = ['side', 'behind', 'front'];
const DEFENSES: readonly Opening[] = ['block', 'parry', 'evade'];

/** Where a line departs from the pattern, in words; empty where it follows it. */
export function patternProblems({ places }: StyleLine): string[] {
  const out: string[] = [];
  if (places.length !== STYLE_RANKS.length) out.push(`${places.length} styles, not sixteen`);
  if (places[0]?.opens !== 'any') out.push('the first cannot be used at any time');
  const counted: Record<keyof typeof COUNTS, number> = {
    any: 0,
    place: 0,
    defense: 0,
    after: 0,
    taunt: 0,
    calm: 0,
    stun: 0,
    snare: 0,
    bleed: 0,
    slowSwing: 0,
  };
  places.forEach(({ opens, does }, i) => {
    const rank = (STYLE_RANKS[i] ?? Infinity) / LEVELS.perOriginal;
    if (typeof opens === 'number') {
      counted.after++;
      if (!Number.isInteger(opens) || opens < 0 || opens >= i)
        out.push(`style ${i} follows ${opens}, which is not learned before it`);
    } else if (PLACES.includes(opens) || DEFENSES.includes(opens)) {
      counted[PLACES.includes(opens) ? 'place' : 'defense']++;
      if (rank < 4) out.push(`style ${i} needs a place or a defense before rank 4`);
    } else counted.any++;
    if (does) counted[does]++;
    if ((does === 'taunt' || does === 'calm') && (rank < 6 || rank > 18))
      out.push(`style ${i}, a ${does}, stands outside the ranks 6 to 18`);
  });
  for (const [what, [least, most]] of Object.entries(COUNTS)) {
    const n = counted[what as keyof typeof COUNTS];
    if (n < least || n > most) out.push(`${n} of ${what}, not ${least} to ${most}`);
  }
  return out;
}
