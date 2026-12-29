/**
 * What takes a foe out of a fight for a while (WP-2.222; P-066, part G): sleep, root and stun, and
 * what wakes a friend. There is one of each, which grows with the level where it is a base spell and
 * with the rank where it is a line's. The figures are straight lines through the original's many
 * versions (`tests/holds.test.ts`); how they take hold and end is `../combat/holds.ts`.
 */
import type { Build } from './build';
import { ranksAt } from './guard';
import { checkLevel, LEVELS } from './levels';
import type { LineId } from './lines';
import type { ClassId } from './sheets';

/** The three ways to be held. */
export const HOLDS = ['sleep', 'root', 'stun'] as const;
export type Hold = (typeof HOLDS)[number];
export type HoldId = Hold | 'wake';

/** What such a spell does. */
export type Holding = { kind: 'hold'; hold: Hold; lasts: number } | { kind: 'wake' };

/** One as a class and level casts it. */
export interface HoldSpell {
  id: HoldId;
  name: string;
  /** Seconds to cast it, before dexterity. */
  cast: number;
  mana: number;
  does: Holding;
}

interface Source {
  /** The line whose ranks give it; left out where it comes with the level. */
  line?: LineId;
  /** The level or the rank it begins at. */
  from: number;
  cast: number;
}

interface HoldRule {
  name: string;
  of: Partial<Record<ClassId, Source>>;
  /** How long it holds (s): so much at the original's first version, and so much more for each level or rank after that. */
  lasts?: { first: number; at: number; each: number };
  /** Mana for each level or rank, or a share of the most one has. */
  costs?: number;
  share?: number;
}

export const HOLD_SPELLS: Readonly<Record<HoldId, HoldRule>> = {
  sleep: {
    name: 'Sleep',
    of: {
      priest: { from: LEVELS.classAt, cast: 2.5 },
      summoner: { line: 'binding', from: 2, cast: 3 },
    },
    lasts: { first: 16, at: 1, each: 1.3 },
    costs: 0.62,
  },
  root: {
    name: 'Root',
    of: {
      mage: { from: 3, cast: 2.5 },
      summoner: { from: 3, cast: 2.5 },
      priest: { line: 'frid', from: 3, cast: 2.5 },
    },
    lasts: { first: 9, at: 3, each: 1.39 },
    costs: 0.5,
  },
  stun: {
    name: 'Stun',
    of: { priest: { from: LEVELS.classAt, cast: 2.5 } },
    lasts: { first: 6, at: 2, each: 0.104 },
    costs: 0.65,
  },
  wake: {
    name: 'Wake',
    of: {
      priest: { from: 23, cast: 3 },
      summoner: { line: 'binding', from: 19, cast: 3 },
    },
    share: 0.06,
  },
};
export const HOLD_IDS = Object.keys(HOLD_SPELLS) as HoldId[];

/** From which level anybody of a class can break free. */
export const BREAKS_FREE = LEVELS.classAt;

/** What one of a class has of them by its level and the line it trains, with that much mana at the most. */
export function holdsAt(of: Build, mana: number): HoldSpell[] {
  const level = checkLevel(of.level);
  const ranks = ranksAt(of);
  return HOLD_IDS.flatMap((id): HoldSpell[] => {
    const { name, of: classes, lasts, costs = 0, share = 0 } = HOLD_SPELLS[id];
    const source = classes[of.class];
    if (!source || (source.line && level < LEVELS.classAt)) return [];
    const reached = source.line ? (ranks[source.line] ?? 0) : level;
    if (reached < source.from) return [];
    return [
      {
        id,
        name,
        cast: source.cast,
        mana: Math.max(1, Math.round(costs * reached + share * mana)),
        does: lasts
          ? {
              kind: 'hold',
              hold: id as Hold,
              lasts: lasts.first + lasts.each * (reached - lasts.at),
            }
          : { kind: 'wake' },
      },
    ];
  });
}
