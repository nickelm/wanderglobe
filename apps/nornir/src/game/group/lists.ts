/**
 * What the members of a group do, as data (WP-2.220, WP-2.221; P-070, section 4; P-072, section 2). A
 * plan is a list of rules for each role, and may have one for a class of its own. A member reads its
 * list from the top and does the first that fits (`company.ts`). Nothing in a list says who runs it: a
 * band of foes or a simulated group may have the same one. Players write them as text (`script.ts`).
 */
import type { Care, ClassId, ClassSheet, Hold, LineStyleId, SpellId } from '../classes';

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
  | 'nearest'
  /** Whoever is after the member itself. */
  | 'mine'
  /** The one with the least health that is after any of the group. */
  | 'weakest';

/** One of the group by its place in it. */
export type Friend = 'tank' | 'healer' | 'leader' | 'assist';
export type Who = Friend | 'me';

/** What a player sees on somebody (WP-2.222; D-1383). `held` is asleep, rooted or stunned. */
export type State =
  | 'asleep'
  | 'rooted'
  | 'stunned'
  | 'held'
  | 'slowed'
  | 'cursed'
  | 'diseased'
  | 'blighted'
  | 'casting';

/** What has to hold. One about a friend also says who `them` is in what is done. */
export type Condition =
  /** The group fights, or it does not. */
  | { is: 'fight' | 'rest' }
  /** So many of the group have less than this share of their health; `them` is the most hurt. */
  | { is: 'hurt'; count: number; share: number }
  /** One has less, or more, than this share of its health. */
  | { is: 'health'; of: Who | 'target'; under: boolean; share: number }
  | { is: 'mana'; under: boolean; share: number }
  /** A friend has fallen, and nobody is raising them. */
  | { is: 'fallen' }
  /** Its target is farther off, or nearer, than this (m). */
  | { is: 'away'; under: boolean; m: number }
  /** Its target is after it, or after another. */
  | { is: 'after'; me: boolean }
  /** Somebody is asleep, or casts, or is not; of `friend`, whoever of the group is, and that is `them`. */
  | { is: 'state'; of: Who | 'friend' | 'target'; state: State; not?: true }
  /** Its target is of a role, or of a class. */
  | { is: 'kind'; role: Role }
  | { is: 'kind'; class: ClassId }
  /** At least so many foes are after one; 0 is for none. */
  | { is: 'beset'; of: Who; count: number }
  /** At least so many foes are near its target, or near itself, near enough for one burst. */
  | { is: 'crowd'; of: 'me' | 'target'; count: number };

/**
 * A foe to be held: one that is awake and that nobody of the group fights; whoever is after the member
 * itself; one that is casting; or as many spare ones as one spell reaches, two at the least.
 */
export type Foe = 'spare' | 'mine' | 'casting' | 'crowd';

/** Whom a spell or a care is for. */
export type For = Who | 'them';

export type Action =
  /** The first of these that it has and may cast. */
  | { do: 'cast'; spells: readonly SpellId[]; on?: For }
  /** Whatever it has that raises, on the fallen friend. */
  | { do: 'raise' }
  | { do: 'secondWind' }
  | { do: 'breakFree' }
  /** Puts a foe to sleep, roots or stuns it, where that would take. */
  | { do: 'hold'; hold: Hold; foe: Foe }
  /** Guards, protects and will step in for the member that is struck most easily. */
  | { do: 'care' }
  | { do: 'keep'; care: Care; on: Friend }
  /** Holds its line's style that taunts, while its target is after another. */
  | { do: 'taunt' }
  /** Holds the style that is offered: after another, after a defense, by its place, at any time. */
  | { do: 'style' }
  | { do: 'use'; style: LineStyleId }
  | { do: 'charge' }
  /** Makes its next spell a quick one, where a blow has broken off the last. */
  | { do: 'quicken' }
  /** Takes its spear while a foe strikes at it from near, and its bow when none does. */
  | { do: 'swap' }
  | { do: 'curse' }
  /** Its strike or shot that does the most for its time. */
  | { do: 'strike' }
  /** A burst at its target, or round itself, where nobody sleeps that it would wake. */
  | { do: 'burst'; round?: true }
  /** Its own armor and wards. */
  | { do: 'ward' }
  /** Haste for the whole group. */
  | { do: 'haste' }
  /** The next buff that somebody of the group wants. */
  | { do: 'strengthen' };

export interface Rule {
  when: readonly Condition[];
  act: Action;
  /** The line of the text it was read from, from 1. */
  line: number;
}

export interface RoleList {
  aims: readonly Aim[];
  rules: readonly Rule[];
}

export interface Plan {
  name: string;
  /** The text it was read from. */
  text: string;
  roles: Readonly<Record<Role, RoleList>>;
  /** A class that has its own list in place of its role's. */
  classes: Partial<Readonly<Record<ClassId, RoleList>>>;
}

export const listFor = (plan: Plan, of: ClassId | undefined, role: Role): RoleList =>
  (of && plan.classes[of]) ?? plan.roles[role];
