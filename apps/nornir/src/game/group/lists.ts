/**
 * What the members of a group do, as data (WP-2.220; P-070, section 4). A plan is a list of rules for
 * each role. A member reads its own from the top and does the first that fits (`company.ts`). Nothing
 * in a list says who runs it: a band of foes or a simulated group may have the same one.
 */
import type { ClassSheet, SpellId } from '../classes';
import type { StyleSlot } from '../combat';

export type Role = ClassSheet['role'];

/** Whom a member fights: the first of these that is there. */
export type Aim =
  /** Who is after a member that is no tank, once those after the tank itself are held. */
  | 'loose'
  /** The main assist's target. */
  | 'assist'
  /** The leader's. */
  | 'leader'
  /** The nearest that is after any of the group. */
  | 'nearest';

interface When {
  /** In the group's fight alone, or out of one alone. */
  when?: 'fight' | 'rest';
}

export type Rule = When &
  (
    | {
        /** Casts the first of these it has and may, on the most hurt friend, itself included. */
        do: 'heal';
        spells: readonly SpellId[];
        /** While that friend has less than this share of its health. */
        under: number;
        /** For a heal of the whole group: while so many have. */
        many?: number;
      }
    /** Casts what raises, on a fallen friend. */
    | { do: 'raise' }
    /** Its _Second wind_, under this share of its health. */
    | { do: 'recover'; under: number }
    /** Guards, protects and will step in for the member that is struck most easily. */
    | { do: 'care' }
    /** Holds its line's style that taunts, while its target is after another. */
    | { do: 'taunt' }
    /** Holds a style of the first of these places that offers one. */
    | { do: 'style'; slots: readonly StyleSlot[] }
    /** Its _Charge_, at a target farther off than this (m). */
    | { do: 'charge'; over: number }
    /** Makes its next spell a quick one, where a blow has broken off the last. */
    | { do: 'quicken' }
    /** Takes its spear while a foe strikes at it from near, and its bow when none does. */
    | { do: 'swap' }
    /** Lays a curse on its target while that has more than this share of its health. */
    | { do: 'curse'; over: number }
    /** Its strike or shot that does the most for its time. */
    | { do: 'strike' }
    /** Its own armor and wards. */
    | { do: 'ward' }
    /** Haste for the whole group. */
    | { do: 'haste' }
    /** The next buff that somebody of the group wants. */
    | { do: 'strengthen' }
  );

export interface RoleList {
  aims: readonly Aim[];
  rules: readonly Rule[];
}

export type Plan = Readonly<Record<Role, RoleList>>;

/** The tank holds the foe, all strike its target, and the healer keeps the tank up. */
export const TANK_AND_ASSIST: Plan = {
  tank: {
    aims: ['loose', 'leader', 'nearest'],
    rules: [
      { do: 'care' },
      { do: 'recover', under: 0.4, when: 'fight' },
      { do: 'taunt', when: 'fight' },
      { do: 'style', slots: ['follow', 'answer', 'place', 'plain'], when: 'fight' },
    ],
  },
  damage: {
    aims: ['assist', 'leader', 'nearest'],
    rules: [
      { do: 'recover', under: 0.4, when: 'fight' },
      { do: 'swap' },
      { do: 'ward', when: 'rest' },
      { do: 'charge', over: 12, when: 'fight' },
      { do: 'quicken', when: 'fight' },
      { do: 'curse', over: 0.6, when: 'fight' },
      { do: 'strike', when: 'fight' },
      { do: 'style', slots: ['follow', 'answer', 'place', 'plain'], when: 'fight' },
      { do: 'raise', when: 'rest' },
    ],
  },
  healer: {
    aims: [],
    rules: [
      { do: 'heal', spells: ['instantHeal'], under: 0.3 },
      { do: 'heal', spells: ['instantGroupHeal'], under: 0.4, many: 2 },
      { do: 'heal', spells: ['greatHeal', 'heal', 'smallHeal'], under: 0.55 },
      { do: 'raise' },
      { do: 'heal', spells: ['groupHeal'], under: 0.75, many: 2 },
      { do: 'heal', spells: ['heal', 'smallHeal'], under: 0.8 },
      { do: 'haste', when: 'fight' },
      { do: 'heal', spells: ['smallHeal'], under: 0.95, when: 'rest' },
      { do: 'strengthen', when: 'rest' },
    ],
  },
};
