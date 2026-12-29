/**
 * What makes a friend stronger (WP-2.219; P-066, part F): the strengthening spells of the Healer
 * and the Shaman, and the Runemaster's keen edge. There is one of each, which grows (D-1282): a base one with the level, a
 * line's with its rank. The figures are straight lines through the versions of the maker's class
 * pages (`tests/strengths.test.ts`); the names are ours.
 *
 * - **Held.** Most cost no mana and last for as long as their caster holds them: each takes some of its
 *   _concentration_, which grows with level and piety (`concentrationOf`). They end with the caster.
 * - **For a time.** What a Healer lays on itself alone, and the haste for the group, cost mana and run out.
 * - **The base ones and the line's** of the same kind add up; of two hastes the greater counts.
 */
import type { Build } from './build';
import { ranksAt } from './guard';
import { checkLevel, LEVELS } from './levels';
import type { LineId } from './lines';
import type { ClassId } from './sheets';

export type StrengthId =
  | 'lendArmor'
  | 'lendStrength'
  | 'lendConstitution'
  | 'lendDexterity'
  | 'lendMight'
  | 'lendGrace'
  | 'lendInsight'
  | 'lendEdge'
  | 'lendThorns'
  | 'hardArmor'
  | 'haste'
  | 'ownMight'
  | 'ownEdge'
  | 'thorns'
  | 'groupHaste'
  | 'keenEdge';

/** What one strengthened has more of. */
export interface Gifts {
  strength?: number;
  constitution?: number;
  dexterity?: number;
  quickness?: number;
  /** To the attribute its spells go by. */
  acuity?: number;
  /** To what its armor is worth, as `ArmorOver.factor`. */
  armor?: number;
  /** The share its swing is the shorter by. */
  haste?: number;
  /** Damage for each second of its swing: on what it hits, and on whoever hits it up close. */
  edge?: number;
  thorns?: number;
}

/** A strengthening as an enchantment: held by so much concentration, or for so long (s). */
export interface Strengthening {
  kind: 'strengthen';
  gives: Gifts;
  holds?: number;
  lasts?: number;
  /** All near have it; else one friend, or its caster. */
  group?: true;
}

export interface Strength {
  id: StrengthId;
  name: string;
  cast: number;
  mana: number;
  /** For its caster alone. */
  self?: true;
  does: Strengthening;
}

const MINUTE = 60;
/** The rank from which the Runemaster's edge goes to the whole group. */
export const EDGE_GROUP = 33;
/** A tenth of its caster's full mana: what the Healer's own cost. */
const TENTH = 0.1;

interface StrengthRule {
  name: string;
  line?: LineId;
  from: Partial<Record<ClassId, number>>;
  self?: true;
  /** By the level, or the line's rank. */
  of: (reached: number, mana: number) => Omit<Strength, 'id' | 'name' | 'self'>;
}

const held = (gives: Gifts, holds: number, cast = 3): ReturnType<StrengthRule['of']> => ({
  cast,
  mana: 0,
  does: { kind: 'strengthen', gives, holds: Math.max(1, Math.round(holds)) },
});
const timed = (
  gives: Gifts,
  mana: number,
  lasts: number,
  { cast = 3, group = false } = {},
): ReturnType<StrengthRule['of']> => ({
  cast,
  mana: Math.max(1, Math.round(mana)),
  does: { kind: 'strengthen', gives, lasts, ...(group ? { group } : {}) },
});
/** Points of armor, of which armor counts a fifth. */
const FIFTH = 0.2;
const edgeAt = (rank: number): number => 0.8 + 0.21 * rank;

/** In the order an interface offers them. */
export const STRENGTHS: Readonly<Record<StrengthId, StrengthRule>> = {
  haste: {
    name: 'Haste',
    line: 'strengthening',
    from: { priest: 2 },
    of: (r) => held({ haste: (7.6 + 0.245 * r) / 100 }, 0.37 * r, 3.5),
  },
  hardArmor: {
    name: 'Hard armor',
    line: 'strengthening',
    from: { priest: 6 },
    of: (r) => held({ armor: FIFTH * (12.5 + 1.235 * r) }, 0.735 * r - 1),
  },
  lendStrength: {
    name: 'Lend strength',
    from: { priest: 2, shaman: 2 },
    of: (l) => held({ strength: Math.round(9.6 + 0.8 * l) }, 0.365 * l),
  },
  lendArmor: {
    name: 'Lend armor',
    from: { priest: 1, shaman: 1 },
    of: (l) => held({ armor: FIFTH * (10 + l) }, 0.355 * l),
  },
  lendConstitution: {
    name: 'Lend constitution',
    from: { priest: 3, shaman: 3 },
    of: (l) => held({ constitution: Math.round(9.7 + 0.795 * l) }, 0.365 * l),
  },
  lendDexterity: {
    name: 'Lend dexterity',
    from: { priest: 11, shaman: 11 },
    of: (l) => held({ dexterity: Math.round(9.3 + 0.805 * l) }, 0.365 * l),
  },
  lendMight: {
    name: 'Lend might',
    line: 'strengthening',
    from: { shaman: 2 },
    of: (r) => {
      const points = Math.round(14.6 + 1.185 * r);
      return held({ strength: points, constitution: points }, 0.72 * r);
    },
  },
  lendGrace: {
    name: 'Lend grace',
    line: 'strengthening',
    from: { shaman: 3 },
    of: (r) => {
      const points = Math.round(14.7 + 1.175 * r);
      return held({ dexterity: points, quickness: points }, 0.72 * r);
    },
  },
  lendInsight: {
    name: 'Lend insight',
    line: 'strengthening',
    from: { shaman: 12 },
    of: (r) => held({ acuity: Math.round(10 + r) }, 0.355 * r),
  },
  lendEdge: {
    name: 'Lend edge',
    line: 'strengthening',
    from: { shaman: 1 },
    of: (r) => timed({ edge: 0.61 + 0.0905 * r }, 0.64 * r, 20 * MINUTE),
  },
  lendThorns: {
    name: 'Lend thorns',
    line: 'caverns',
    from: { shaman: 2 },
    of: (r) => held({ thorns: 0.63 + 0.0905 * r }, 0.37 * r, 4),
  },
  ownMight: {
    name: 'Own might',
    line: 'strengthening',
    from: { priest: 8 },
    self: true,
    of: (r, mana) => {
      const points = Math.round(14.6 + 1.19 * r);
      return timed({ strength: points, constitution: points }, TENTH * mana, 20 * MINUTE);
    },
  },
  ownEdge: {
    name: 'Own edge',
    line: 'strengthening',
    from: { priest: 1 },
    self: true,
    of: (r) => held({ edge: edgeAt(r) }, 0.37 * r),
  },
  thorns: {
    name: 'Thorns',
    line: 'strengthening',
    from: { priest: 6 },
    self: true,
    of: (r, mana) => timed({ thorns: 0.95 + 0.207 * r }, TENTH * mana, 20 * MINUTE),
  },
  keenEdge: {
    name: 'Keen edge',
    line: 'strikes',
    from: { mage: 5 },
    of: (r) =>
      timed({ edge: edgeAt(r) }, 0.64 * r, 10 * MINUTE, { cast: 4, group: r >= EDGE_GROUP }),
  },
  groupHaste: {
    name: 'Group haste',
    line: 'frid',
    from: { priest: 18 },
    of: (r) =>
      timed({ haste: (15.6 + 0.48 * r) / 100 }, 0.97 * r - 1, 20, { cast: 2, group: true }),
  },
};
export const STRENGTH_IDS = Object.keys(STRENGTHS) as StrengthId[];

/** The strengthening spells one of a class has, with that much mana at the most. */
export function strengthsAt(of: Build, mana: number): Strength[] {
  const level = checkLevel(of.level);
  const ranks = ranksAt(of);
  return STRENGTH_IDS.flatMap((id): Strength[] => {
    const { name, line, from, self, of: make } = STRENGTHS[id];
    const first = from[of.class];
    if (first === undefined || (line && level < LEVELS.classAt)) return [];
    const reached = line ? (ranks[line] ?? 0) : level;
    if (reached < first) return [];
    return [{ id, name, ...(self ? { self } : {}), ...make(reached, mana) }];
  });
}

/** Two spells of one kind in the original: whoever has both on it feels the greater alone. */
export const ONE_OF: readonly (readonly [StrengthId, StrengthId])[] = [
  ['ownMight', 'lendMight'],
  ['thorns', 'lendThorns'],
];

/** Of these the greatest that friends of a level can hold on one, by a line trained as high as the level. */
const READY = [
  'lendArmor',
  'hardArmor',
  'lendStrength',
  'lendConstitution',
  'lendDexterity',
  'lendMight',
  'lendGrace',
  'lendInsight',
  'haste',
] as const satisfies readonly StrengthId[];

/** What makes one of a level ready for a fight (D-1441): held by nobody, until it falls. */
export function readiness(level: number): Strength[] {
  checkLevel(level);
  return READY.map((id) => {
    const { name, of } = STRENGTHS[id];
    const { does } = of(level, 0);
    return { id, name, cast: 0, mana: 0, does: { kind: 'strengthen', gives: does.gives } };
  });
}

/** How much one can hold at once: 4.4 a level, and 1.4 for each point of piety over 50. */
export const concentrationOf = (level: number, piety: number): number =>
  Math.max(0, Math.floor((level * 8.8 + (piety - 50) * 2.8) / 2));
