/**
 * The spells of the casters (WP-2.206; P-066, part E). There is one of each, which grows with its
 * caster (Niklas, 2026-12-27): a base spell with the level, a line's with how far that line is
 * trained. The original has ten or so of each in its place, each a little stronger than the last; what
 * they do and cost lies on a straight line, which these figures are (`tests/casting.test.ts` holds
 * them to it). The times and the shares are the maker's too, from its class pages (Runemaster and
 * Spiritmaster); the names are ours.
 *
 * Intelligence makes a spell the stronger as an attribute does a weapon's blow (`attributeFactor`),
 * and gives mana; dexterity makes it the faster.
 */
import { attributeFactor, trainedRange } from '../rules';
import { build } from './build';
import type { Build } from './build';
import { CHARMS, charmsAt } from './charms';
import type { CharmId, Enchantment } from './charms';
import { ranksAt } from './guard';
import {
  GIVING,
  givingAt,
  HEAL_IDS,
  HEALS,
  healsAt,
  isHealer,
  RAISING,
  RESTORING,
  restores,
} from './heals';
import type { Healing, HealId, Raising } from './heals';
import { HOLD_SPELLS, holdsAt } from './holds';
import type { HoldId } from './holds';
import { ILLS, illsAt } from './ills';
import type { IllId } from './ills';
import { concentrationOf, STRENGTHS, strengthsAt } from './strengths';
import type { StrengthId } from './strengths';
import { checkLevel, LEVELS } from './levels';
import type { LineId } from './lines';
import { CLASSES } from './sheets';
import { SHOTS } from './shots';
import type { ClassId } from './sheets';

/** The spells that do damage. */
export type StrikeId =
  | 'shardStrike'
  | 'shardBolt'
  | 'heavyStrike'
  | 'greatBolt'
  | 'slowingStrike'
  | 'drain'
  | 'stoneStrike'
  | 'stoneBolt'
  | 'blight'
  | AreaId;
/** Those that strike every foe in an area (WP-2.223). */
export type AreaId = 'shardBurst' | 'heavyBurst' | 'slowingBurst' | 'ringBurst' | 'blightCloud';
/** And the archer's shots (`shots.ts`). */
export type ShotId = 'shot' | 'closeShot' | 'powerShot' | 'longShot';
export type SpellId =
  StrikeId | CharmId | ShotId | HealId | StrengthId | HoldId | IllId | 'giveHealth';
interface SpellRule {
  name: string;
  /** Seconds to cast it before dexterity. */
  cast: number;
  /**
   * The line whose ranks give it: one has it only by training that line, from the class's level on
   * (Niklas, 2026-12-27). Left out for a base spell, which comes as the level rises.
   */
  line?: LineId;
  /** The lines of a base spell's schools: one that is trained steadies it (WP-2.215). */
  schools?: readonly LineId[];
  /** What it does (points): so much, and so much more for each level, or rank of its line. */
  damage: readonly [flat: number, each: number];
  /** How many times as far as `CASTING.range` it goes, and how long until the next (s). */
  farther?: number;
  waits?: number;
  /** The rank of its line it begins at, where that is not the second. */
  from?: number;
  /** It strikes every foe within so far (m) of its target, or `round` its caster. */
  area?: number;
  round?: true;
  /** Mana for each level or rank, where it is not `CASTING.costs`. */
  costs?: number;
  /** What it leaves on its target: this share of its speed, for so long (s). */
  slows?: { factor: number; lasts: number };
  /** It does its damage every so often, for so long (s), and the first of it at once. */
  over?: { every: number; lasts: number };
  /** The share of the damage that comes back to the caster as health, at the first rank and the last. */
  drains?: readonly [first: number, last: number];
}

export const CASTING = {
  /**
   * How far a strike goes, between the bodies (m). The original's 1,500 of its units are over 60 m
   * by its running speed and ours; with this a bolt, a quarter farther, still has its target
   * within Tab's 40.
   */
  range: 30,
  /** How far a heal goes, and how near a friend has to be for the group's (m): a third farther. */
  heals: 40,
  raises: 30,
  /** And a strengthening (m); one that is held is felt so far from whoever holds it, as in OpenDAoC. */
  strengthens: 30,
  holds: 100,
  /** Dexterity over `plain` takes 1/`per` a point off a cast; over `most` no more. */
  dexterity: { plain: 60, per: 600, most: 390 },
  /** Mana: so much a level, and a point for each point of intelligence, or of a Healer's piety, over `plain`. */
  mana: { level: 5, plain: 50 },
  /** What every spell costs for each level or rank it has, however hard it hits. */
  costs: 0.64,
} as const;

/** Six times in all: at once, and five times more. */
const BLIGHT = { every: 4, lasts: 20 } as const;

export const SPELLS: Readonly<Record<StrikeId, SpellRule>> = {
  shardStrike: {
    name: 'Shard strike',
    // Both casters have a base strike in _Strikes_ and in _Binding_, and the Runemaster in _Bolts_.
    schools: ['strikes', 'binding', 'bolts'],
    cast: 2.6,
    damage: [4, 3.5],
  },
  shardBolt: {
    name: 'Shard bolt',
    schools: ['bolts'],
    cast: 2,
    damage: [5, 4.95],
    farther: 1.25,
    waits: 20,
  },
  heavyStrike: { name: 'Heavy strike', line: 'strikes', cast: 2.8, damage: [3.5, 4.4] },
  greatBolt: {
    name: 'Great bolt',
    line: 'bolts',
    cast: 2,
    damage: [5, 6.4],
    farther: 1.25,
    waits: 20,
  },
  slowingStrike: {
    name: 'Slowing strike',
    line: 'binding',
    cast: 2.8,
    damage: [3.5, 3.6],
    slows: { factor: 0.65, lasts: 30 },
  },
  drain: {
    name: 'Draining strike',
    line: 'strikes',
    cast: 2.5,
    damage: [3, 3.7],
    drains: [0.7, 0.9],
  },
  // Three bursts at a target, one a line of the Runemaster's, and the Spiritmaster's round itself. An
  // area of the original's 350 is 7 m at our 30 m for its 1,500.
  shardBurst: { name: 'Shard burst', line: 'bolts', cast: 3, damage: [2.9, 3.5], area: 7 },
  heavyBurst: {
    name: 'Heavy burst',
    line: 'strikes',
    from: 9,
    cast: 3,
    damage: [2.9, 2.72],
    area: 7,
    waits: 20,
    costs: 0.84,
  },
  slowingBurst: {
    name: 'Slowing burst',
    line: 'binding',
    from: 7,
    cast: 3,
    damage: [2.4, 2.74],
    area: 7,
    slows: { factor: 0.65, lasts: 30 },
    costs: 0.85,
  },
  ringBurst: {
    name: 'Ring burst',
    line: 'binding',
    from: 8,
    cast: 2.5,
    damage: [5.8, 6.5],
    area: 6,
    round: true,
  },
  // The Shaman's (WP-2.242). Of two blights on one the greater alone is felt.
  stoneStrike: { name: 'Stone strike', line: 'caverns', cast: 3, damage: [1.5, 3.58], waits: 20 },
  stoneBolt: {
    name: 'Stone bolt',
    line: 'caverns',
    cast: 2.5,
    damage: [2, 5.6],
    farther: 1.25,
    waits: 20,
  },
  blight: { name: 'Blight', schools: ['caverns'], cast: 3, damage: [0, 1.8], over: BLIGHT },
  blightCloud: {
    name: 'Blight cloud',
    line: 'caverns',
    from: 17,
    cast: 3,
    damage: [0, 1.8],
    over: BLIGHT,
    area: 7,
    costs: 1.02,
  },
};

/** The spells of a class, the base ones first, in the order an interface shows them. */
const OF: Readonly<Partial<Record<ClassId, readonly StrikeId[]>>> = {
  mage: [
    'shardStrike',
    'shardBolt',
    'heavyStrike',
    'greatBolt',
    'slowingStrike',
    'shardBurst',
    'heavyBurst',
    'slowingBurst',
  ],
  summoner: ['shardStrike', 'drain', 'ringBurst'],
  shaman: ['stoneBolt', 'stoneStrike', 'blight', 'blightCloud'],
};
/** What only a class has, and its base class has not (P-066). */
const OF_THE_CLASS: readonly StrikeId[] = ['shardBolt', 'blight'];

/** A spell as one of a class, level and people casts it. */
export interface Spell {
  id: SpellId;
  name: string;
  /** Seconds to cast it, 0 for one laid at once, and how far it goes (m). */
  cast: number;
  range: number;
  /** The least and the most it does (points); left out where it does none. */
  damage?: readonly [number, number];
  mana: number;
  /** It comes to every foe within so far (m) of its target, or of its caster where that is its `own`. */
  area?: number;
  /** Until it may be cast again after it is let go (s), where that takes longer than a cast. */
  waits?: number;
  slows?: { factor: number; lasts: number };
  drains?: number;
  /** Its damage comes every so often, for so long (s), the first at once. */
  over?: { every: number; lasts: number };
  /** The points of the attribute its damage was reckoned with. */
  by?: number;
  /**
   * One shot with a bow (WP-2.214): its mean points, which go on top of the bow's own blow. `damage`
   * is theirs alone. It costs vigor in place of mana.
   */
  shot?: { points: number; breaksWard?: true };
  vigor?: number;
  /** What a heal gives, and to whom (WP-2.218). One for `one` goes to a friend or to its caster. */
  heals?: Healing;
  /** What a fallen friend that it raises has. */
  raises?: Raising;
  /** What a charm does in place of damage (WP-2.213), and whether its caster casts it on itself. */
  does?: Enchantment;
  own?: boolean;
}
/** One that does damage. */
export interface Strike extends Spell {
  id: StrikeId;
  damage: readonly [number, number];
}

export const spellName = (id: SpellId): string =>
  id in SPELLS
    ? SPELLS[id as StrikeId].name
    : id in SHOTS
      ? SHOTS[id as ShotId].name
      : id in HEALS
        ? HEALS[id as HealId].name
        : id in STRENGTHS
          ? STRENGTHS[id as StrengthId].name
          : id in HOLD_SPELLS
            ? HOLD_SPELLS[id as HoldId].name
            : id in ILLS
              ? ILLS[id as IllId].name
              : id === GIVING.id
                ? GIVING.name
                : CHARMS[id as CharmId].name;
/** Whether an id is a spell's. */
export const isSpell = (id: string): id is SpellId =>
  id === GIVING.id ||
  [SPELLS, CHARMS, SHOTS, HEALS, STRENGTHS, HOLD_SPELLS, ILLS].some((all) =>
    Object.hasOwn(all, id),
  );

/** The line whose ranks give one of a class a spell; null where it comes with the level. */
export function spellLine(of: Build, id: SpellId): LineId | null {
  if (id === GIVING.id) return 'binding';
  if (id in SPELLS) return SPELLS[id as StrikeId].line ?? null;
  if (id in CHARMS) return CHARMS[id as CharmId].line ?? null;
  if (id in STRENGTHS) return STRENGTHS[id as StrengthId].line ?? null;
  if (id in ILLS) return ILLS[id as IllId].line ?? null;
  if (id in HOLD_SPELLS) return HOLD_SPELLS[id as HoldId].of[of.class]?.line ?? null;
  if (id in SHOTS) return 'bow';
  if (!isHealer(of.class)) return 'companion';
  const { base, raises, line, shaman } = HEALS[id as HealId];
  if (raises) return null;
  // One that the level gives becomes the line's once its rank is as far.
  const own = of.class === 'priest' ? line : shaman;
  const rank = of.level < LEVELS.classAt ? 0 : (ranksAt(of).healing ?? 0);
  return base && !(own && rank >= own.from) ? null : 'healing';
}

/** The share of its time a cast takes with that much dexterity. */
export function dexterityFactor(dexterity: number): number {
  const { plain, per, most } = CASTING.dexterity;
  return 1 - (Math.min(dexterity, most) - plain) / per;
}

/** The share of its time a cast takes for one of a class: by its dexterity, and by what it wears. */
export const castFactor = (of: Build): number =>
  dexterityFactor(build(of).attributes.dexterity) * (of.geared ? 1 - LEVELS.items.casting : 1);

/** The strikes one of a class has by its level and by the line it trains. */
export function spellsOf(of: Build): Strike[] {
  const level = checkLevel(of.level);
  const by = build(of).attributes[isHealer(of.class) ? 'piety' : 'intelligence'];
  const strong = attributeFactor(by);
  const all = ranksAt(of);
  // The first rank of every line is a gift and gives nothing: one has the spells one trains.
  const trained = (line: LineId) => ((all[line] ?? 0) > 1 ? all[line]! : 0);
  return (OF[of.class] ?? []).flatMap((id): Strike[] => {
    const { name, line, schools, cast, damage, slows, drains, farther = 1, waits } = SPELLS[id];
    const { from = 1, area, round, over, costs = CASTING.costs } = SPELLS[id];
    if ((line || OF_THE_CLASS.includes(id)) && level < LEVELS.classAt) return [];
    const reached = line ? trained(line) : level;
    if (reached < from) return [];
    const mean = (damage[0] + damage[1] * reached) * strong;
    const school = Math.max(0, ...(schools ?? [line!]).map((l) => all[l] ?? 0));
    const [least, most] = trainedRange(school / level);
    const far = (reached - 1) / (LEVELS.most - 1);
    return [
      {
        id,
        name,
        cast: cast * castFactor(of),
        range: CASTING.range * farther,
        damage: [mean * least, mean * most],
        mana: Math.max(1, Math.round(costs * reached)),
        by,
        ...(over ? { over } : {}),
        ...(area ? { area } : {}),
        ...(round ? { own: true } : {}),
        ...(waits ? { waits } : {}),
        ...(slows ? { slows } : {}),
        ...(drains ? { drains: drains[0] + (drains[1] - drains[0]) * far } : {}),
      },
    ];
  });
}

/** And its curses, its armor, its wards and its chant, or an archer's burst of running. */
export function charmsOf(of: Build): Spell[] {
  const quick = castFactor(of);
  return charmsAt(of, manaOf(of)).map((charm) => {
    const foe = charm.does.kind === 'curse' || charm.does.kind === 'sloth';
    return {
      ...charm,
      cast: charm.cast * quick,
      range: CASTING.range,
      ...(foe ? {} : { own: true }),
    };
  });
}

/** And what holds a foe, or wakes a friend (WP-2.222). */
export function holdsOf(of: Build): Spell[] {
  const quick = castFactor(of);
  return holdsAt(of, manaOf(of)).map((s) => ({ ...s, cast: s.cast * quick, range: CASTING.range }));
}

/** And what makes a foe ill, or a friend well again (WP-2.242). */
export function illsOf(of: Build): Spell[] {
  const quick = castFactor(of);
  return illsAt(of, manaOf(of)).map((s) => ({ ...s, cast: s.cast * quick, range: CASTING.range }));
}

/** And what makes a friend stronger (WP-2.219). */
export function strengthsOf(of: Build): Spell[] {
  const quick = castFactor(of);
  return strengthsAt(of, manaOf(of)).map(({ self, ...spell }) => ({
    ...spell,
    cast: spell.cast * quick,
    range: CASTING.strengthens,
    ...(self || spell.does.group ? { own: true } : {}),
  }));
}

/** How much one can hold at once (WP-2.219); nothing for whoever has nothing to hold. */
export const concentrationFor = (of: Build): number =>
  strengthsAt(of, 0).some((s) => s.does.holds)
    ? concentrationOf(of.level, build(of).attributes.piety)
    : 0;

/** Whether these are the spells of one who heals. */
export const tending = (spells: readonly Spell[] = []): boolean =>
  spells.some((s) => s.id === 'smallHeal');

/** And a Healer's heals (WP-2.218), or what a Spiritmaster has of a healer's: the gift of its own health, or raising. */
export function healsOf(of: Build): Spell[] {
  const quick = castFactor(of);
  const gift = givingAt(of);
  if (gift) return [{ ...gift, cast: gift.cast * quick, range: CASTING.heals }];
  const mana = manaOf(of);
  if (restores(of))
    return [
      {
        id: 'raise',
        name: HEALS.raise.name,
        cast: RAISING.cast * quick,
        mana: Math.round(RAISING.mana * mana),
        range: CASTING.raises,
        raises: RESTORING.at,
      },
    ];
  return healsAt(of).map((heal) => ({
    ...heal,
    cast: heal.cast * quick,
    range: heal.raises ? CASTING.raises : CASTING.heals,
    ...(heal.raises ? { mana: Math.round(RAISING.mana * mana) } : {}),
    ...(heal.heals && heal.heals.to !== 'one' ? { own: true } : {}),
  }));
}

/** Whether they are a Shaman's. */
const blighting = (spells: readonly Spell[]): boolean => spells.some((s) => s.id === 'blight');
const HEALER_BAR: readonly SpellId[] = HEAL_IDS.filter((id) => !HEALS[id].over);
const SHAMAN_BAR: readonly SpellId[] = [
  'smallHeal',
  'heal',
  'renewal',
  'groupHeal',
  'groupRenewal',
  'stoneBolt',
  'stoneStrike',
  'raise',
];
/** The second bar: what holds, wakes, cures, and what the Shaman lays on a foe. */
const SECOND_BAR: readonly SpellId[] = [
  'sleep',
  'root',
  'stun',
  'wake',
  'sleepCrowd',
  'sleepRound',
  'stunCrowd',
];
const HEALER_SECOND: readonly SpellId[] = SECOND_BAR.map((id) =>
  id === 'sleepRound' ? 'cure' : id,
);
const SHAMAN_SECOND: readonly SpellId[] = [
  'blight',
  'root',
  'disease',
  'cure',
  'blightCloud',
  'rootCrowd',
  'diseaseCloud',
];
/** What stands at each place of the second bar, a hole where one has nothing. */
export function placedSecond(spells: readonly Spell[] = []): (Spell | undefined)[] {
  const ids = blighting(spells) ? SHAMAN_SECOND : tending(spells) ? HEALER_SECOND : SECOND_BAR;
  return ids.map((id) => spells.find((s) => s.id === id));
}

/**
 * What stands at each place of a bar, a hole where one has nothing yet: the strikes or the shots as
 * they come, and each heal in its own place.
 */
export function placed(spells: readonly Spell[] = []): (Spell | undefined)[] {
  const of = (ids: readonly SpellId[]) => ids.map((id) => spells.find((s) => s.id === id));
  if (blighting(spells)) return of(SHAMAN_BAR);
  if (tending(spells)) return of(HEALER_BAR);
  return spells.filter((s) => s.damage || s.heals || s.raises);
}

/** The most mana one has: none for who has no spell. */
export function manaOf(of: Build): number {
  const by = isHealer(of.class) ? 'piety' : OF[of.class] ? 'intelligence' : null;
  if (!by) return 0;
  const { level, plain } = CASTING.mana;
  return of.level * level + Math.max(0, build(of).attributes[by] - plain);
}

/** Whether a class has _Quick Cast_ by a level: the two casters alone (Niklas, 2026-12-26). */
export const quickCastAt = ({ class: id, level }: Build): boolean =>
  CLASSES[id].abilities.some((a) => a.id === 'quickCast' && a.at[0] <= level);
