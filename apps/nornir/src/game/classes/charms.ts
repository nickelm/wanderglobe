/**
 * What the two casters lay on a foe, on themselves and on their friends (WP-2.213; P-066, part E):
 * curses, armor, a ward and a chant for the road. There is one of each, which grows as the strikes do
 * (`spells.ts`): with the level for a base one, with its line's rank for a line's. The figures are
 * straight lines through the many versions of the maker's class pages (`tests/charms.test.ts`).
 *
 * - **A curse** is laid at once, moving or in the midst of a cast. It takes from an attribute, or
 *   makes a foe's swing the longer.
 * - **Armor** lies over what its caster wears.
 * - **A ward** turns one blow of a weapon, or of teeth, and is gone. From `WARDS.friend` on it is laid
 *   on a friend too, and from `WARDS.chant` on it is a chant, which renews it on all near while the
 *   mana lasts.
 * - **The travel chant** makes its singer and the friends near faster until they fight.
 *
 * And the Hunter's burst of running (WP-2.214), which is laid as they are and costs it nothing.
 */
import type { Build } from './build';
import { ranksAt } from './guard';
import { checkLevel, LEVELS } from './levels';
import type { LineId } from './lines';
import type { ClassId } from './sheets';
import type { Holding } from './holds';
import type { Ailing } from './ills';
import type { Strengthening } from './strengths';

export type CharmId =
  'weakness' | 'clumsiness' | 'sloth' | 'shardArmor' | 'ward' | 'travel' | 'burst';

/** What a charm does. */
export type Enchantment =
  /** Takes so many points of an attribute from a foe. */
  | { kind: 'curse'; attribute: 'strength' | 'dexterity'; points: number; lasts: number }
  /** A foe's swing takes this share longer. */
  | { kind: 'sloth'; share: number; lasts: number }
  /** So much more to what one's armor is worth, and what it absorbs besides. */
  | { kind: 'armor'; factor: number; absorbs: number; lasts: number }
  /** Turns a blow. `friend`: one near too. `chant`: renewed on all near every so often, for so much mana. */
  | { kind: 'ward'; lasts: number; friend: boolean; chant?: { every: number; mana: number } }
  /** This many times the speed, for all near, out of a fight. */
  | { kind: 'travel'; speed: number; chant: { every: number; mana: number } }
  /** This many times its own speed for a while, out of a fight (WP-2.214). */
  | { kind: 'burst'; speed: number; lasts: number }
  /** Asleep, rooted, stunned; or awake again (WP-2.222, `holds.ts`). */
  | Holding
  /** Ill, or well again (WP-2.242, `ills.ts`). */
  | Ailing
  /** One stronger, held or for a time (WP-2.219, `strengths.ts`). */
  | Strengthening;

/** A charm as one of a class and level casts it. */
export interface Charm {
  id: CharmId;
  name: string;
  /** Seconds to cast it, before dexterity; 0 for one laid at once. */
  cast: number;
  mana: number;
  waits?: number;
  does: Enchantment;
}

const MINUTE = 60;
/** The ranks at which a line's ward goes to a friend, and to all near as a chant. */
export const WARDS = { friend: 16, chant: 26, lasts: 20 * MINUTE } as const;
/** From which level the armor is hardened, and from which wholly. */
const HARD = [30, 41] as const;

/** A step of the original's, kept where it is no straight line. */
const at = <T>(steps: readonly (readonly [from: number, value: T])[], rank: number): T =>
  steps.findLast(([from]) => rank >= from)![1];

interface CharmRule {
  name: string;
  /** The line whose ranks give it, for each class that has it so; else it comes with the level. */
  line?: LineId;
  /** The level or the rank it begins at, and the classes that have it. */
  from: Partial<Record<ClassId, number>>;
  of: (reached: number, mana: number) => Omit<Charm, 'id' | 'name'>;
}

const curse =
  (attribute: 'strength' | 'dexterity', costs: number): CharmRule['of'] =>
  (level) => ({
    cast: 0,
    waits: 5,
    mana: Math.max(1, Math.round(costs * level)),
    does: { kind: 'curse', attribute, points: Math.round(10 + 0.8 * level), lasts: MINUTE },
  });

export const CHARMS: Readonly<Record<CharmId, CharmRule>> = {
  weakness: {
    name: 'Curse of weakness',
    from: { mage: 1, summoner: 1 },
    of: curse('strength', 0.5),
  },
  clumsiness: {
    name: 'Curse of clumsiness',
    from: { mage: 4, summoner: 4 },
    of: curse('dexterity', 0.64),
  },
  sloth: {
    name: 'Curse of sloth',
    line: 'binding',
    from: { summoner: 7 },
    of: (rank) => ({
      cast: 0,
      waits: 5,
      mana: Math.round(0.5 * rank),
      does: { kind: 'sloth', share: 0.1 + 0.0058 * rank, lasts: 30 + 1.75 * rank },
    }),
  },
  shardArmor: {
    name: 'Shard armor',
    from: { mage: 2, summoner: 2 },
    of: (level) => {
      const hard = (level - HARD[0]) / (HARD[1] - HARD[0]);
      return {
        cast: 3,
        mana: Math.round(0.64 * level),
        does: {
          kind: 'armor',
          // Its 5 points a level, of which armor counts a fifth.
          factor: level,
          absorbs: hard < 0 ? 0 : 0.05 + 0.05 * Math.min(1, hard),
          lasts: 20 * MINUTE,
        },
      };
    },
  },
  ward: {
    name: 'Ward',
    line: 'binding',
    from: { mage: 2, summoner: 19 },
    of: (rank, mana) => ({
      cast: 4,
      // The original has it for 8% of one's mana, and the chant for as much as a strike.
      mana: rank < WARDS.chant ? Math.round(0.08 * mana) : Math.round(0.64 * rank),
      does: {
        kind: 'ward',
        lasts: WARDS.lasts,
        friend: rank >= WARDS.friend,
        ...(rank >= WARDS.chant
          ? {
              chant: {
                every: at(
                  [
                    [26, 10],
                    [34, 8],
                    [44, 6],
                  ],
                  rank,
                ),
                mana: at(
                  [
                    [26, 4],
                    [34, 5],
                    [44, 7],
                  ],
                  rank,
                ),
              },
            }
          : {}),
      },
    }),
  },
  travel: {
    name: 'Travel chant',
    from: { mage: 5, priest: 6 },
    of: (level) => ({
      cast: 3,
      mana: 0,
      does: {
        kind: 'travel',
        speed: Math.min(1.56, 1.26 + 0.0075 * (level - 5)),
        chant: { every: 5, mana: 0 },
      },
    }),
  },
  burst: {
    name: 'Burst of running',
    from: { archer: 9 },
    of: (level) => ({
      cast: 0,
      waits: 10 * MINUTE,
      mana: 0,
      does: {
        kind: 'burst',
        speed: Math.min(1.95, 1.4 + 0.0155 * (level - 9)),
        lasts: Math.min(50, 20 + 0.9 * (level - 9)),
      },
    }),
  },
};

export const CHARM_IDS = Object.keys(CHARMS) as CharmId[];

/** The charms one of a class has by its level and the line it trains, with that much mana at the most. */
export function charmsAt(of: Build, mana: number): Charm[] {
  const level = checkLevel(of.level);
  const all = ranksAt(of);
  return CHARM_IDS.flatMap((id): Charm[] => {
    const { name, line, from, of: make } = CHARMS[id];
    const first = from[of.class];
    if (first === undefined) return [];
    // The Spiritmaster's ward is its _Companion_'s base one, which comes with the level and stays its own.
    const byLine = line && !(id === 'ward' && of.class === 'summoner');
    if (byLine && level < LEVELS.classAt) return [];
    const reached = byLine ? (all[line] ?? 0) : level;
    if (reached < first) return [];
    const rank = id === 'ward' && !byLine ? Math.min(reached, WARDS.friend - 1) : reached;
    return [{ id, name, ...make(rank, mana) }];
  });
}
