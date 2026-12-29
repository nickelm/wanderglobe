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
export type HoldId = Hold | 'wake' | 'sleepCrowd' | 'sleepRound' | 'stunCrowd' | 'rootCrowd';

/** What such a spell does. */
export type Holding = { kind: 'hold'; hold: Hold; lasts: number } | { kind: 'wake' };

/** One as a class and level casts it. */
export interface HoldSpell {
  id: HoldId;
  name: string;
  /** Seconds to cast it, before dexterity. */
  cast: number;
  mana: number;
  /** It holds every foe within so far (m), of its target or, where it is its `own`, of its caster. */
  area?: number;
  own?: true;
  does: Holding;
}

interface Source {
  /** The line whose ranks give it; left out where it comes with the level. */
  line?: LineId;
  /** The level or the rank it begins at. */
  from: number;
  cast: number;
  /** Where it is another's than the rule's: how long, over how far. */
  lasts?: Lasts;
  area?: number;
}
/** Seconds: so many at the original's first version, and so many more for each level or rank after that. */
interface Lasts {
  first: number;
  at: number;
  each: number;
}

interface HoldRule {
  name: string;
  of: Partial<Record<ClassId, Source>>;
  /** What it does, and for how long; left out for the one that wakes. */
  hold?: Hold;
  lasts?: Lasts;
  /** It holds every foe within so far (m) of its target, or `round` its caster. */
  area?: number;
  round?: true;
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
    hold: 'sleep',
    lasts: { first: 16, at: 1, each: 1.3 },
    costs: 0.62,
  },
  root: {
    name: 'Root',
    of: {
      mage: { from: 3, cast: 2.5 },
      summoner: { from: 3, cast: 2.5 },
      priest: { line: 'frid', from: 3, cast: 2.5 },
      shaman: { from: LEVELS.classAt, cast: 2.5, lasts: { first: 18, at: 2, each: 1.5 } },
    },
    hold: 'root',
    lasts: { first: 9, at: 3, each: 1.39 },
    costs: 0.5,
  },
  stun: {
    name: 'Stun',
    of: { priest: { from: LEVELS.classAt, cast: 2.5 } },
    hold: 'stun',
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
  // Those for a crowd (WP-2.223).
  sleepCrowd: {
    name: 'Crowd sleep',
    of: {
      priest: { line: 'frid', from: 6, cast: 3 },
      summoner: {
        line: 'strikes',
        from: 21,
        cast: 3,
        lasts: { first: 18, at: 21, each: 0.517 },
        area: 6,
      },
    },
    hold: 'sleep',
    lasts: { first: 16, at: 6, each: 1.29 },
    area: 7,
    costs: 0.64,
  },
  sleepRound: {
    name: 'Sleep ring',
    of: { summoner: { line: 'strikes', from: 2, cast: 2 } },
    hold: 'sleep',
    lasts: { first: 9, at: 2, each: 0.5 },
    area: 6,
    round: true,
    costs: 0.64,
  },
  stunCrowd: {
    name: 'Crowd stun',
    of: { priest: { line: 'frid', from: 2, cast: 2.5 } },
    hold: 'stun',
    lasts: { first: 6, at: 1, each: 0.104 },
    area: 5,
    costs: 0.65,
  },
  rootCrowd: {
    name: 'Crowd root',
    of: { shaman: { line: 'caverns', from: 22, cast: 3 } },
    hold: 'root',
    lasts: { first: 38, at: 22, each: 1.3 },
    area: 7,
    costs: 0.64,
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
    const { name, of: classes, hold, round, costs = 0, share = 0 } = HOLD_SPELLS[id];
    const source = classes[of.class];
    if (!source || (source.line && level < LEVELS.classAt)) return [];
    const reached = source.line ? (ranks[source.line] ?? 0) : level;
    if (reached < source.from) return [];
    const lasts = source.lasts ?? HOLD_SPELLS[id].lasts;
    const area = source.area ?? HOLD_SPELLS[id].area;
    return [
      {
        id,
        name,
        cast: source.cast,
        mana: Math.max(1, Math.round(costs * reached + share * mana)),
        ...(area ? { area } : {}),
        ...(round ? { own: true as const } : {}),
        does:
          hold && lasts
            ? {
                kind: 'hold',
                hold,
                lasts: lasts.first + lasts.each * (reached - lasts.at),
              }
            : { kind: 'wake' },
      },
    ];
  });
}
