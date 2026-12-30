/**
 * The heals of the Healer and the Shaman (WP-2.218; P-066, part F). There is one of each, which grows (Niklas,
 * 2026-12-27): a base one with the level, a line's with its rank in _Healing_. Where the original has
 * a base spell and a stronger one of the line for the same place, one button holds both: whoever
 * trains the line has the line's. The figures are straight lines through the maker's many versions
 * (`tests/heals.test.ts`); the names are ours.
 *
 * - **How much.** From a quarter to one and a quarter of the figure: the least rises with the rank in
 *   the line against the spell's own level. No attribute has a part in it, as in the original; piety
 *   gives mana.
 * - **For whom.** One friend or oneself; the whole group near; or the group with one amount shared
 *   out, the most hurt first.
 * - **At once.** Two cost nothing, are laid even while casting, and give a share of the healer's own
 *   full health. Each has a long wait.
 * - **Raising.** A fallen friend stands up again with a share of its health and mana, for a share of
 *   the healer's own full mana, and is sick for a while after (`SICKNESS`).
 * - **Over time.** The Shaman's renewal gives its figure every 6 s for 30 s; in a fight 3/7 of it, for
 *   there the original's comes every 14 s (WP-2.242).
 */
import type { Build } from './build';
import { ranksAt } from './guard';
import { checkLevel, LEVELS } from './levels';
import type { ClassId } from './sheets';

export type HealId =
  | 'smallHeal'
  | 'heal'
  | 'greatHeal'
  | 'groupHeal'
  | 'spreadHeal'
  | 'instantHeal'
  | 'instantGroupHeal'
  | 'renewal'
  | 'groupRenewal'
  | 'raise';

/** What a heal does. */
export interface Healing {
  to: 'one' | 'group' | 'spread';
  /** The least and the most it gives each (points); or a share of its healer's full health. */
  points?: readonly [number, number];
  share?: number;
  /** It gives its points every so often, for so long (s), and no draw changes them. */
  over?: { every: number; lasts: number };
  /** Its own health: half of what it gives is taken from who gives it (WP-2.219). */
  own?: true;
}

/** What a raised friend has of its health, and of its mana and vigor (shares). */
export interface Raising {
  health: number;
  mana: number;
}

/** A heal as one of a class and level casts it. */
export interface Heal {
  id: HealId;
  name: string;
  /** Seconds to cast it, before dexterity; 0 for one laid at once. */
  cast: number;
  mana: number;
  waits?: number;
  heals?: Healing;
  raises?: Raising;
}

type Line = readonly [flat: number, each: number];
/** One that grows by points: from which level or rank to the last of the original's. */
interface Grown {
  from: number;
  to: number;
  points: Line;
  mana: Line;
  /** Seconds at the first and at the last. */
  cast: readonly [first: number, last: number];
}
interface HealRule {
  name: string;
  to: Healing['to'];
  /** It comes with the level, and with the ranks of _Healing_. */
  base?: Grown;
  line?: Grown;
  /** The Shaman's of the same line, where it has another or the Healer has none. */
  shaman?: Grown;
  over?: true;
  /** One laid at once: the share of the healer's health from each rank on, and its wait (s). */
  /** One that raises: by the level's first, then by the rank. */
  raises?: { from: number; at: Raising; line: readonly (readonly [rank: number, at: Raising])[] };
  atOnce?: { shares: readonly (readonly [rank: number, share: number])[]; waits: number };
}

export const HEALS: Readonly<Record<HealId, HealRule>> = {
  smallHeal: {
    name: 'Small heal',
    to: 'one',
    base: { from: 1, to: 47, points: [3.5, 2.46], mana: [0.9, 0.345], cast: [2.3, 2.3] },
  },
  heal: {
    name: 'Heal',
    to: 'one',
    base: { from: 4, to: 46, points: [6.5, 4.88], mana: [1.7, 0.595], cast: [2.8, 2.8] },
    line: { from: 5, to: 42, points: [10.2, 8.97], mana: [2, 0.67], cast: [3.2, 2.5] },
    shaman: { from: 5, to: 42, points: [10.2, 8.97], mana: [5, 1.27], cast: [3.2, 3.2] },
  },
  greatHeal: {
    name: 'Great heal',
    to: 'one',
    line: { from: 10, to: 50, points: [14.5, 13.05], mana: [3.5, 1.91], cast: [2.6, 2] },
  },
  groupHeal: {
    name: 'Group heal',
    to: 'group',
    base: { from: 15, to: 45, points: [3, 2], mana: [4.6, 0.32], cast: [2.6, 2] },
    line: { from: 16, to: 46, points: [7, 6], mana: [12.5, 1.39], cast: [2.6, 2] },
  },
  spreadHeal: {
    name: 'Spread heal',
    to: 'spread',
    line: { from: 30, to: 48, points: [7, 6], mana: [30, 1.27], cast: [3.5, 3.5] },
  },
  instantHeal: {
    name: 'Instant heal',
    to: 'one',
    atOnce: {
      shares: [
        [12, 0.33],
        [22, 0.55],
        [32, 0.75],
        [43, 1],
      ],
      waits: 600,
    },
  },
  instantGroupHeal: {
    name: 'Instant group heal',
    to: 'group',
    atOnce: {
      shares: [
        [21, 0.5],
        [35, 0.75],
        [45, 1],
      ],
      waits: 900,
    },
  },
  renewal: {
    name: 'Renewal',
    to: 'one',
    over: true,
    shaman: { from: 9, to: 43, points: [3, 3], mana: [0, 1.02], cast: [3, 3] },
  },
  groupRenewal: {
    name: 'Group renewal',
    to: 'group',
    over: true,
    shaman: { from: 26, to: 46, points: [3, 3], mana: [-7.3, 2.2], cast: [4, 4] },
  },
  raise: {
    name: 'Resurrect',
    to: 'one',
    raises: {
      from: 10,
      at: { health: 0.1, mana: 0 },
      line: [
        [15, { health: 0.3, mana: 0.1 }],
        [24, { health: 0.5, mana: 0.25 }],
        [40, { health: 1, mana: 0.5 }],
      ],
    },
  },
};
/** How a renewal comes, and the share of it that comes in a fight (OpenDAoC's 14 s for 6). */
export const RENEWAL = { every: 6, lasts: 30, fighting: 6 / 14 } as const;
/** The best the Shaman's rank in the line does for one it raises: the rank from which. */
const SHAMAN_RAISES = 15;
/** Seconds to raise one, and what it costs of the healer's full mana. */
export const RAISING = { cast: 4, mana: 0.5 } as const;
/**
 * What one raised suffers from level `from` on: its blows, spells and heals are worth this share less
 * for so long (s), and half as long where it was raised with its full health. OpenDAoC's figures.
 */
export const SICKNESS = { from: 6, less: 0.3, lasts: 60, full: 0.5 } as const;
/** In the order an interface shows them: each keeps its place, had or not. */
export const HEAL_IDS = Object.keys(HEALS) as HealId[];
/** The classes that heal. */
const HEALERS: readonly ClassId[] = ['priest', 'shaman'];
export const isHealer = (id: ClassId): boolean => HEALERS.includes(id);

/**
 * The least and the most a heal gives, against its figure, by the healer's `rank` in the line and the
 * level or rank the spell itself has.
 */
export const healRange = (rank: number, of: number): readonly [least: number, most: number] => [
  Math.min(1.25, 0.25 + (Math.max(1, rank) - 1) / of),
  1.25,
];

const on = ([flat, each]: Line, at: number): number => flat + each * at;

/**
 * A Spiritmaster gives a friend its own health, by its rank in _Binding_: twice the share it loses
 * itself, and never its last point (WP-2.219; OpenDAoC's rule, the maker's figures).
 */
export const GIVING = { id: 'giveHealth', name: 'Give health', from: 11, cast: 3 } as const;
export function givingAt(of: Build): (Omit<Heal, 'id'> & { id: 'giveHealth' }) | null {
  const level = checkLevel(of.level);
  const rank = level < LEVELS.classAt || of.class !== 'summoner' ? 0 : (ranksAt(of).binding ?? 0);
  if (rank < GIVING.from) return null;
  const { id, name, cast } = GIVING;
  const share = 2 * (0.006 + 0.004 * rank);
  return { id, name, cast, mana: Math.round(0.52 * rank), heals: { to: 'one', share, own: true } };
}

/** And by its rank in _Companion_ it raises the fallen, for the mana a Healer pays (D-1348). */
export const RESTORING = { from: 23, at: { health: 0.1, mana: 0 } } as const;
export const restores = (of: Build): boolean =>
  of.class === 'summoner' &&
  checkLevel(of.level) >= LEVELS.classAt &&
  (ranksAt(of).companion ?? 0) >= RESTORING.from;

/** The heals one of a class has by its level and its rank in the line. */
export function healsAt(of: Build): Heal[] {
  const level = checkLevel(of.level);
  if (!isHealer(of.class)) return [];
  const rank = level < LEVELS.classAt ? 0 : (ranksAt(of).healing ?? 0);
  return HEAL_IDS.flatMap((id): Heal[] => {
    const { name, to, base, shaman, over, raises } = HEALS[id];
    const priest = of.class === 'priest';
    const line = priest ? HEALS[id].line : shaman;
    const atOnce = priest ? HEALS[id].atOnce : undefined;
    if (raises) {
      if (level < raises.from) return [];
      const at =
        raises.line.findLast(([from]) => rank >= from && (priest || from <= SHAMAN_RAISES))?.[1] ??
        raises.at;
      return [{ id, name, cast: RAISING.cast, mana: 0, raises: at }];
    }
    if (atOnce) {
      const share = atOnce.shares.findLast(([from]) => rank >= from)?.[1];
      if (share === undefined) return [];
      return [{ id, name, cast: 0, mana: 0, waits: atOnce.waits, heals: { to, share } }];
    }
    const lined = line && rank >= line.from;
    const grown = lined ? line : base;
    const at = lined ? rank : level;
    if (!grown || at < grown.from) return [];
    const points = on(grown.points, at);
    const [least, most] = healRange(rank, at);
    const far = Math.min(1, (at - grown.from) / (grown.to - grown.from));
    return [
      {
        id,
        name,
        cast: grown.cast[0] + (grown.cast[1] - grown.cast[0]) * far,
        mana: Math.max(1, Math.round(on(grown.mana, at))),
        heals: over
          ? { to, points: [points, points], over: { every: RENEWAL.every, lasts: RENEWAL.lasts } }
          : { to, points: [points * least, points * most] },
      },
    ];
  });
}
