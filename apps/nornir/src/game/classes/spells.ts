/**
 * The spells of the two casters (WP-2.206; P-066, part E), as the ladders the original has them in:
 * a spell comes in ranks by its caster's level, each with its damage and its cost in mana, and one
 * always casts the best it has. The ladders, the times and the shares are the maker's class pages
 * (Runemaster and Spiritmaster); the names are ours.
 *
 * Intelligence makes a spell the stronger as an attribute does a weapon's blow (`attributeFactor`),
 * and gives mana; dexterity makes it the faster.
 */
import { attributeFactor, SPREAD } from '../rules';
import { build } from './build';
import type { Build } from './build';
import { checkLevel } from './levels';
import { CLASSES } from './sheets';
import type { ClassId } from './sheets';

export type SpellId = 'shardStrike' | 'slowingStrike' | 'drain';
/** From which level, how much damage, and how much mana. */
type Rank = readonly [level: number, damage: number, mana: number];

interface Ladder {
  name: string;
  /** Seconds to cast it before dexterity. */
  cast: number;
  ranks: readonly Rank[];
  /** What it leaves on its target: this share of its speed, for so long (s). */
  slows?: { factor: number; lasts: number };
  /** The share of the damage that comes back to the caster as health, from a level on. */
  drains?: readonly (readonly [level: number, share: number])[];
}

export const CASTING = {
  /**
   * How far a strike goes, between the bodies (m). The original's 1,500 of its units are over 60 m
   * by its running speed and ours; with this a bolt, a quarter farther, still has its target
   * within Tab's 40.
   */
  range: 30,
  /** Dexterity over `plain` takes 1/`per` a point off a cast; over `most` no more. */
  dexterity: { plain: 60, per: 600, most: 390 },
  /** Mana: so much a level, and a point for each point of intelligence over `plain`. */
  mana: { level: 5, plain: 50 },
} as const;

/** The strike of the library that both casters share. */
const STRIKE: readonly Rank[] = [
  [1, 5, 2],
  [2, 9, 2],
  [3, 13, 3],
  [5, 21, 4],
  [8, 33, 5],
  [12, 45, 8],
  [15, 57, 9],
  [20, 73, 12],
  [26, 96, 16],
  [33, 120, 21],
  [43, 155, 27],
  [50, 179, 33],
];

export const SPELLS: Readonly<Record<SpellId, Ladder>> = {
  shardStrike: { name: 'Shard strike', cast: 2.6, ranks: STRIKE },
  slowingStrike: {
    name: 'Slowing strike',
    cast: 2.8,
    slows: { factor: 0.65, lasts: 30 },
    ranks: [
      [1, 5, 2],
      [5, 21, 4],
      [9, 37, 6],
      [13, 49, 8],
      [17, 64, 10],
      [23, 85, 14],
      [33, 120, 21],
      [41, 148, 26],
      [50, 179, 33],
    ],
  },
  drain: {
    name: 'Draining strike',
    cast: 2.5,
    drains: [
      [1, 0.7],
      [30, 0.8],
      [47, 0.9],
    ],
    ranks: [
      [1, 4, 2],
      [3, 13, 3],
      [6, 26, 4],
      [10, 39, 6],
      [13, 51, 8],
      [17, 68, 10],
      [23, 90, 14],
      [30, 114, 19],
      [37, 144, 23],
      [47, 183, 30],
    ],
  },
};

/** Which spells a class has, in the order an interface shows them. */
const OF: Readonly<Partial<Record<ClassId, readonly SpellId[]>>> = {
  mage: ['shardStrike', 'slowingStrike'],
  summoner: ['shardStrike', 'drain'],
};
/** From which level a class has one that its line gives later than the first. */
const FROM: Readonly<Partial<Record<SpellId, number>>> = { drain: 5 };

/** A spell as one of a class, level and people casts it. */
export interface Spell {
  id: SpellId;
  name: string;
  /** Seconds to cast it, and how far it goes (m). */
  cast: number;
  range: number;
  /** The least and the most it does (points). */
  damage: readonly [number, number];
  mana: number;
  slows?: { factor: number; lasts: number };
  drains?: number;
}

/** The share of its time a cast takes with that much dexterity. */
export function dexterityFactor(dexterity: number): number {
  const { plain, per, most } = CASTING.dexterity;
  return 1 - (Math.min(dexterity, most) - plain) / per;
}

const upTo = <T extends readonly [number, ...number[]]>(level: number, rows: readonly T[]) =>
  rows.findLast(([from]) => from <= level);

/** The spells one of a class has by a level, each at its best rank. */
export function spellsOf(of: Build): Spell[] {
  const level = checkLevel(of.level);
  const { intelligence, dexterity } = build(of).attributes;
  const strong = attributeFactor(intelligence);
  return (OF[of.class] ?? []).flatMap((id): Spell[] => {
    const { name, cast, ranks, slows, drains } = SPELLS[id];
    const rank = level >= (FROM[id] ?? 1) ? upTo(level, ranks) : undefined;
    if (!rank) return [];
    const mean = rank[1] * strong;
    return [
      {
        id,
        name,
        cast: cast * dexterityFactor(dexterity),
        range: CASTING.range,
        damage: [mean * (1 - SPREAD), mean * (1 + SPREAD)],
        mana: rank[2],
        ...(slows ? { slows } : {}),
        ...(drains ? { drains: upTo(level, drains)![1] } : {}),
      },
    ];
  });
}

/** The most mana one has: none for who has no spell. */
export function manaOf(of: Build): number {
  if (!OF[of.class]) return 0;
  const { level, plain } = CASTING.mana;
  return of.level * level + Math.max(0, build(of).attributes.intelligence - plain);
}

/** Whether a class has _Quick Cast_ by a level: the two casters alone (Niklas, 2026-12-26). */
export const quickCastAt = ({ class: id, level }: Build): boolean =>
  CLASSES[id].abilities.some((a) => a.id === 'quickCast' && a.at[0] <= level);
