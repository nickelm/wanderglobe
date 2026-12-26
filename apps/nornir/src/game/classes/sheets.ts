/**
 * The seven classes and their four bases as data (P-066, D-1200 to D-1217): one sheet each, the same
 * fields for all. What the model of a class has, ours has, with the original's ranks and levels
 * doubled (D-1201); `departs` lists what does not follow it, with the decision that allows it.
 *
 * An ability says which part of P-066 builds its rule (`part`), or `built`. Those of a part still to
 * come do nothing yet; they stand here so that the whole of a class can be read and checked.
 */
import type { ArmorWeight } from '../items';
import type { AttributeId, WeaponTypeId } from '../rules';
import { LEVELS } from './levels';
import type { LineId } from './lines';

export type BaseId = 'fighter' | 'caster' | 'healer' | 'rogue';
export type ClassId = 'tank' | 'lightTank' | 'mage' | 'summoner' | 'priest' | 'archer' | 'assassin';

/** A Swedish noun in the two forms an interface needs. */
export interface ClassName {
  one: string;
  many: string;
}

/** The parts of P-066's order, A to L, that an ability's rule comes with. */
export type Part = 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H' | 'I' | 'J' | 'K' | 'built';

export interface ClassAbility {
  id: string;
  /** What it does, in a few words. */
  text: string;
  /** The line whose ranks give it; left out where the class's level does. */
  line?: LineId;
  /** The levels, or the ranks of `line`, at which it comes and grows. */
  at: readonly number[];
  part: Part;
  /** Set by us, for no source says it. */
  ours?: true;
}

/** How hard a class strikes with a weapon: the original's damage table (D-1215). */
export interface DamageTable {
  with: Readonly<Partial<Record<WeaponTypeId, number>>>;
  /** With every other weapon. */
  other: number;
}

export interface BaseSheet {
  id: BaseId;
  name: ClassName;
  /** The library its classes share (D-1202). */
  lines: readonly LineId[];
}

export interface ClassSheet {
  id: ClassId;
  base: BaseId;
  name: ClassName;
  /** The class of Dark Age of Camelot it follows. */
  model: string;
  /** What it is for in a group (D-198). */
  role: 'tank' | 'damage' | 'healer';
  /** What only it does. */
  thing: string;
  /** The attributes that grow with its level, the fastest first. */
  grows: readonly [AttributeId, AttributeId, AttributeId];
  /** The value in the health formula. */
  health: number;
  /** A heavy tank: 1% more health for each of the original's levels over 40, its Scars of Battle. */
  heavy?: true;
  /** Training points a level, by the level. */
  points: number;
  damage: DamageTable;
  /** The heaviest armor from each level on. */
  armor: readonly (readonly [level: number, weight: ArmorWeight])[];
  /** What it trains: of its base's lines those it goes on with, and its own. */
  lines: readonly LineId[];
  /** Ranks its points must reach together at the last level: what the sheet promises. */
  reaches: Readonly<Partial<Record<LineId, number>>>;
  abilities: readonly ClassAbility[];
  /** What does not follow the model, and the decision that allows it. */
  departs: readonly string[];
}

export const BASES: Readonly<Record<BaseId, BaseSheet>> = {
  fighter: {
    id: 'fighter',
    name: { one: 'kämpe', many: 'kämpar' },
    lines: ['sword', 'axe', 'hammer', 'parry'],
  },
  caster: {
    id: 'caster',
    name: { one: 'trollkunnig', many: 'trollkunniga' },
    lines: ['strikes', 'binding'],
  },
  healer: {
    id: 'healer',
    name: { one: 'läkekunnig', many: 'läkekunniga' },
    lines: ['healing', 'strengthening'],
  },
  rogue: {
    id: 'rogue',
    name: { one: 'smygare', many: 'smygare' },
    lines: ['sword', 'axe', 'stealth'],
  },
};

/** One factor for all the blades, axes and hammers of a fighter. */
const melee = (factor: number) => ({
  dagger: factor,
  sword: factor,
  axe: factor,
  mace: factor,
  greatsword: factor,
  greataxe: factor,
  maul: factor,
});

const CASTER_DAMAGE: DamageTable = { with: { staff: 14 }, other: 5 };

const ability = (
  id: string,
  part: Part,
  at: readonly number[],
  text: string,
  more: { line?: LineId; ours?: true } = {},
): ClassAbility => ({ id, part, at, text, ...more });

export const CLASSES: Readonly<Record<ClassId, ClassSheet>> = {
  tank: {
    id: 'tank',
    base: 'fighter',
    name: { one: 'huskarl', many: 'huskarlar' },
    model: 'Warrior',
    role: 'tank',
    thing: 'Guards a friend; the longest stun',
    grows: ['strength', 'constitution', 'dexterity'],
    health: 22,
    heavy: true,
    points: 2,
    damage: { with: { ...melee(23), staff: 22 }, other: 5 },
    armor: [
      [1, 'leather'],
      [5, 'mail'],
      [30, 'plate'],
    ],
    lines: ['sword', 'axe', 'hammer', 'parry', 'spear', 'shield'],
    reaches: { spear: 100, shield: 84 },
    abilities: [
      ability('guard', 'D', [10, 20, 30], 'Blocks blows meant for a friend beside it', {
        line: 'shield',
      }),
      ability('largeShield', 'B', [20], 'A shield that blocks three attackers'),
      ability('protect', 'D', [22, 40, 54], 'Takes the foes’ attention off a friend'),
      ability('intercept', 'D', [24], 'Takes the next blow meant for a friend'),
      ability('stag', 'built', [30, 50, 70, 90], 'The hjorthamn: 20 to 50% more health for 30 s'),
    ],
    departs: [
      'the spear (D-1147)',
      'plate, the Armsman’s (D-1147)',
      'the stag, the Hero’s (D-1205)',
    ],
  },
  lightTank: {
    id: 'lightTank',
    base: 'fighter',
    name: { one: 'bärsärk', many: 'bärsärkar' },
    model: 'Berserker',
    role: 'damage',
    thing: 'The rage in its hamn',
    grows: ['strength', 'dexterity', 'constitution'],
    health: 22,
    points: 2,
    damage: { with: { ...melee(22), staff: 22 }, other: 5 },
    armor: [[1, 'leather']],
    lines: ['sword', 'axe', 'hammer', 'parry', 'twoWeapons'],
    reaches: { twoWeapons: 100, axe: 100 },
    abilities: [
      ability('hamn', 'built', [5], 'Björn, varg or galt: every hit a critical one for 30 s'),
      ability('evasion', 'B', [14, 26, 40], 'Evades blows from before'),
      ability('protect', 'D', [20], 'Takes the foes’ attention off a friend'),
      ability('charge', 'C', [60, 70, 80, 90, 100], 'A run of 15 s that nothing holds or slows'),
    ],
    departs: [
      'three hamnar with a gift each (D-1034)',
      'their clock of 30 s in 5 min (D-1029)',
      'the galt’s charge at one target (D-1070)',
    ],
  },
  mage: {
    id: 'mage',
    base: 'caster',
    name: { one: 'runristare', many: 'runristare' },
    model: 'Runemaster',
    role: 'damage',
    thing: 'The bolt from farthest away, the burst',
    grows: ['intelligence', 'dexterity', 'quickness'],
    health: 14,
    points: 1,
    damage: CASTER_DAMAGE,
    armor: [[1, 'cloth']],
    lines: ['strikes', 'binding', 'bolts'],
    reaches: { bolts: 100 },
    abilities: [
      ability('strike', 'E', [1], 'A strike of 2.6 s', { line: 'strikes' }),
      ability('slowingStrike', 'E', [2], 'A strike that slows by 35% for 30 s', {
        line: 'strikes',
      }),
      ability('burst', 'H', [4], 'A burst at the target', { line: 'bolts' }),
      ability('ownArmor', 'E', [4], 'Armor for itself', { line: 'binding' }),
      ability('bolt', 'H', [5], 'A bolt a quarter farther than a strike, every 20 s', {
        line: 'bolts',
      }),
      ability('root', 'G', [6], 'Holds a foe where it stands', { line: 'binding' }),
      ability('travel', 'E', [10, 90], 'The group travels at 126 to 156%'),
      ability('confusion', 'G', [16], 'Confuses a foe', { line: 'binding' }),
      ability('dullSight', 'G', [22], 'Dulls a foe’s sight', { line: 'binding' }),
      ability('groundBurst', 'H', [38], 'A burst on a place on the ground', { line: 'bolts' }),
      ability('ward', 'E', [52], 'A ward over the group that turns single blows', {
        line: 'binding',
      }),
      ability('hardened', 'E', [60, 82], 'Takes 5%, then 10% less from blows'),
      ability('quickCast', 'E', [LEVELS.classAt], 'One spell that nothing interrupts', {
        ours: true,
      }),
    ],
    departs: ['intelligence for piety (D-1147)', 'the shards’ schools for runes (P-030)'],
  },
  summoner: {
    id: 'summoner',
    base: 'caster',
    name: { one: 'besvärjare', many: 'besvärjare' },
    model: 'Spiritmaster',
    role: 'damage',
    thing: 'A lasting companion of its school',
    grows: ['intelligence', 'dexterity', 'quickness'],
    health: 14,
    points: 1,
    damage: CASTER_DAMAGE,
    armor: [[1, 'cloth']],
    lines: ['strikes', 'binding', 'companion', 'draining'],
    reaches: { companion: 100 },
    abilities: [
      ability('strike', 'E', [1], 'A strike of 2.6 s', { line: 'strikes' }),
      ability('weaken', 'E', [1], 'A curse on strength', { line: 'binding' }),
      ability('companion', 'I', [5], 'A companion at 88% of its caller’s level'),
      ability('drain', 'E', [5], '70 to 90% of the damage comes back as health', {
        line: 'draining',
      }),
      ability('sleep', 'G', [5, 42], 'Sleep for one foe and those round it, at last for a crowd', {
        line: 'binding',
      }),
      ability('mendCompanion', 'I', [12], 'Mends the companion', { line: 'companion' }),
      ability('companionForms', 'I', [14, 24, 40, 64], 'The companion’s later forms', {
        line: 'companion',
      }),
      ability('slowSwing', 'E', [14], 'A slower swing for a foe', { line: 'binding' }),
      ability('burstRound', 'H', [16], 'A burst round itself', { line: 'draining' }),
      ability('giveHealth', 'F', [22], 'Gives a friend its own health', { line: 'draining' }),
      ability('quickCast', 'E', [LEVELS.classAt], 'One spell that nothing interrupts', {
        ours: true,
      }),
    ],
    departs: ['intelligence for piety (D-1147)', 'the companion is of its school (P-030)'],
  },
  priest: {
    id: 'priest',
    base: 'healer',
    name: { one: 'helare', many: 'helare' },
    model: 'Healer',
    role: 'healer',
    thing: 'Heals a whole group; quiets a crowd',
    grows: ['piety', 'constitution', 'strength'],
    health: 18,
    points: 1,
    // The table has no hammer for the Healer; 18, the lowest of those who train a weapon, is ours.
    damage: { with: { mace: 18, maul: 18 }, other: 5 },
    // Mail at the end is the Healer's; the two levels on the way are ours.
    armor: [
      [1, 'cloth'],
      [5, 'leather'],
      [20, 'mail'],
    ],
    lines: ['healing', 'strengthening', 'frid'],
    reaches: { healing: 100 },
    abilities: [
      ability('heal', 'F', [1, 8, 10, 20], 'Heals a friend', { line: 'healing' }),
      ability('sleep', 'G', [5, 12], 'Sleep for one foe, then for a crowd', { line: 'frid' }),
      ability('stun', 'G', [5], 'A stun of 6 s, at the end 11', { line: 'frid' }),
      ability('raise', 'F', [20, 30, 48, 80], 'Raises the fallen', { line: 'healing' }),
      ability('instantHeal', 'F', [24, 42], 'An instant heal, then one for the group', {
        line: 'healing',
      }),
      ability('groupHeal', 'F', [32], 'Heals the group', { line: 'healing' }),
      ability('groupHaste', 'F', [36], 'The group swings faster for 20 s', { line: 'frid' }),
    ],
    departs: [],
  },
  archer: {
    id: 'archer',
    base: 'rogue',
    name: { one: 'bågskytt', many: 'bågskyttar' },
    model: 'Hunter',
    role: 'damage',
    thing: 'The shot from hiding',
    grows: ['dexterity', 'quickness', 'strength'],
    health: 18,
    points: 2,
    damage: {
      with: { bow: 22, dagger: 19, sword: 19, axe: 19, greatsword: 19, greataxe: 19, staff: 18 },
      other: 5,
    },
    armor: [[1, 'leather']],
    lines: ['sword', 'stealth', 'bow', 'spear', 'beasts'],
    reaches: { bow: 100, spear: 100 },
    abilities: [
      ability('shot', 'E', [1, 4], 'A plain shot, then a long one', { line: 'bow' }),
      ability('wolf', 'I', [5], 'A wolf at 80 to 90% of its master’s level'),
      ability('hiddenShot', 'J', [10], 'The shot from hiding, two thirds stronger', {
        line: 'bow',
      }),
      ability('volley', 'H', [10], 'A volley on an area', { line: 'bow' }),
      ability('burstOfRunning', 'E', [18], 'Runs faster for 20 to 50 s'),
      ability('evasion', 'B', [60], 'Evades blows from before'),
    ],
    departs: [],
  },
  assassin: {
    id: 'assassin',
    base: 'rogue',
    name: { one: 'lönnmördare', many: 'lönnmördare' },
    model: 'Shadowblade',
    role: 'damage',
    thing: 'The opening blow, and poison',
    grows: ['dexterity', 'quickness', 'strength'],
    health: 19,
    points: 2.8,
    damage: {
      with: { dagger: 18, sword: 18, axe: 18, greatsword: 18, greataxe: 18, staff: 16 },
      other: 5,
    },
    armor: [[1, 'leather']],
    lines: ['sword', 'axe', 'stealth', 'hiddenStrike', 'twoWeapons', 'poison'],
    reaches: { hiddenStrike: 100, twoWeapons: 100, stealth: 60, poison: 60 },
    abilities: [
      ability('hide', 'J', [1], 'Goes unseen', { line: 'stealth' }),
      ability('fromBehind', 'J', [5, 20], 'The blow from behind and unseen, which stuns', {
        line: 'hiddenStrike',
      }),
      ability('poison', 'K', [5], 'Poison on a blade', { line: 'poison' }),
      ability('fromBefore', 'J', [42, 68], 'The blow from the front, unseen, and the one after', {
        line: 'hiddenStrike',
      }),
      ability('climb', 'J', [50], 'Climbs walls', { line: 'stealth' }),
      ability('evasion', 'B', [5, 15, 25, 40, 55, 70, 85], 'Evades blows from before', {
        ours: true,
      }),
    ],
    departs: [],
  },
};

export const CLASS_IDS = Object.keys(CLASSES) as ClassId[];
export const BASE_IDS = Object.keys(BASES) as BaseId[];
