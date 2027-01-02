/**
 * The classes and their four bases as data (P-066, D-1200 to D-1217): one sheet each, the same
 * fields for all. What the model of a class has, ours has, at the original's ranks and levels
 * (D-1240); `departs` lists what does not follow it, with the decision that allows it.
 *
 * An ability says which part of P-066 builds its rule (`part`), or `built`. Those of a part still to
 * come do nothing yet; they stand here so that the whole of a class can be read and checked.
 */
import type { ArmorWeight } from '../items';
import type { AttributeId, WeaponTypeId } from '../rules';
import { LEVELS } from './levels';
import type { LineId } from './lines';

export type BaseId = 'fighter' | 'caster' | 'healer' | 'rogue';
export type ClassId =
  'tank' | 'lightTank' | 'mage' | 'summoner' | 'priest' | 'shaman' | 'archer' | 'assassin';

/** The original's name (D-1390), in the two forms an interface needs. */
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
  /** The class of Dark Age of Camelot it follows, which it is named after. */
  model: string;
  /** What it is for in a group (D-198). */
  role: 'tank' | 'damage' | 'healer';
  /** What only it does. */
  thing: string;
  /** The attributes that grow with its level, the fastest first. */
  grows: readonly [AttributeId, AttributeId, AttributeId];
  /** The value in the health formula. */
  health: number;
  /** A heavy tank: 1% more health for each level over 40, its Scars of Battle. */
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
    name: { one: 'viking', many: 'vikings' },
    lines: ['sword', 'axe', 'hammer', 'parry'],
  },
  caster: {
    id: 'caster',
    name: { one: 'mystic', many: 'mystics' },
    lines: ['strikes', 'binding'],
  },
  healer: {
    id: 'healer',
    name: { one: 'seer', many: 'seers' },
    lines: ['healing', 'strengthening'],
  },
  rogue: {
    id: 'rogue',
    name: { one: 'rogue', many: 'rogues' },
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
    name: { one: 'warrior', many: 'warriors' },
    model: 'Warrior',
    role: 'tank',
    thing: 'Guards a friend; the longest stun',
    grows: ['strength', 'constitution', 'dexterity'],
    health: 22,
    heavy: true,
    points: 2,
    damage: { with: { ...melee(23), spear: 23, staff: 22 }, other: 5 },
    armor: [
      [1, 'leather'],
      [5, 'mail'],
      [15, 'plate'],
    ],
    lines: ['sword', 'axe', 'hammer', 'parry', 'spear', 'shield'],
    reaches: { spear: 50, shield: 42 },
    abilities: [
      ability('guard', 'D', [5, 10, 15], 'Blocks blows meant for a friend beside it', {
        line: 'shield',
      }),
      ability('largeShield', 'B', [10], 'A shield that blocks three attackers'),
      ability('protect', 'D', [11, 20, 27], 'Takes the foes’ attention off a friend'),
      ability('intercept', 'D', [12], 'Takes the next blow meant for a friend'),
      ability('stag', 'built', [15, 25, 35, 45], 'The hjorthamn: 20 to 50% more health for 30 s'),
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
    name: { one: 'berserker', many: 'berserkers' },
    model: 'Berserker',
    role: 'damage',
    thing: 'The rage in its hamn',
    grows: ['strength', 'dexterity', 'constitution'],
    health: 22,
    points: 2,
    damage: { with: { ...melee(22), staff: 22 }, other: 5 },
    armor: [[1, 'leather']],
    lines: ['sword', 'axe', 'hammer', 'parry', 'twoWeapons'],
    reaches: { twoWeapons: 50, axe: 50 },
    abilities: [
      ability('hamn', 'built', [5], 'Björn, varg or galt: every hit a critical one for 30 s'),
      ability('evasion', 'B', [7, 13, 20], 'Evades blows'),
      ability('advancedEvasion', 'B', [7], 'Evades blows from every side', { ours: true }),
      ability('protect', 'D', [10], 'Takes the foes’ attention off a friend'),
      ability('charge', 'C', [30, 35, 40, 45, 50], 'A run of 15 s that nothing holds or slows'),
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
    name: { one: 'runemaster', many: 'runemasters' },
    model: 'Runemaster',
    role: 'damage',
    thing: 'The bolt from farthest away, the burst',
    grows: ['intelligence', 'dexterity', 'quickness'],
    health: 14,
    points: 1,
    damage: CASTER_DAMAGE,
    armor: [[1, 'cloth']],
    lines: ['strikes', 'binding', 'bolts'],
    reaches: { bolts: 50 },
    abilities: [
      ability('strike', 'built', [1], 'A strike of 2.6 s'),
      ability('bolt', 'built', [5], 'A bolt a quarter farther than a strike, every 20 s'),
      ability('heavyStrike', 'built', [5], 'A heavier strike of 2.8 s', { line: 'strikes' }),
      ability('greatBolt', 'built', [5], 'A heavier bolt, every 20 s', { line: 'bolts' }),
      ability('slowingStrike', 'built', [5], 'A strike that slows by 35% for 30 s', {
        line: 'binding',
      }),
      ability('burst', 'built', [2], 'A burst at the target', { line: 'bolts' }),
      ability('ownArmor', 'E', [2], 'Armor for itself'),
      ability('root', 'built', [3], 'Holds a foe where it stands'),
      ability('travel', 'E', [5, 45], 'The group travels at 126 to 156%'),
      ability('confusion', 'G', [8], 'Confuses a foe', { line: 'binding' }),
      ability('dullSight', 'G', [11], 'Dulls a foe’s sight', { line: 'binding' }),
      ability('groundBurst', 'H', [19], 'A burst on a place on the ground', { line: 'bolts' }),
      ability('ward', 'E', [26], 'A ward over the group that turns single blows', {
        line: 'binding',
      }),
      ability('hardened', 'E', [30, 41], 'Takes 5%, then 10% less from blows'),
      ability('quickCast', 'built', [LEVELS.classAt], 'One spell that nothing interrupts', {
        ours: true,
      }),
    ],
    departs: ['intelligence for piety (D-1147)', 'the shards’ schools for runes (P-030)'],
  },
  summoner: {
    id: 'summoner',
    base: 'caster',
    name: { one: 'spiritmaster', many: 'spiritmasters' },
    model: 'Spiritmaster',
    role: 'damage',
    thing: 'A lasting companion of its school',
    grows: ['intelligence', 'dexterity', 'quickness'],
    health: 14,
    points: 1,
    damage: CASTER_DAMAGE,
    armor: [[1, 'cloth']],
    lines: ['strikes', 'binding', 'companion'],
    reaches: { companion: 50 },
    abilities: [
      ability('strike', 'built', [1], 'A strike of 2.6 s'),
      ability('weaken', 'E', [1], 'A curse on strength'),
      ability('companion', 'I', [5], 'A companion at 88% of its caller’s level'),
      ability('drain', 'built', [5], '70 to 90% of the damage comes back as health', {
        line: 'strikes',
      }),
      ability('sleep', 'built', [5], 'Sleep for one foe', { line: 'binding' }),
      ability('sleepAround', 'built', [5, 21], 'Sleep for those round it, at last for a crowd', {
        line: 'strikes',
      }),
      ability('mendCompanion', 'I', [6], 'Mends the companion'),
      ability('companionForms', 'I', [7, 12, 20, 32], 'The companion’s later forms'),
      ability('strengthenCompanion', 'I', [5], 'Strengthens the companion', { line: 'companion' }),
      ability('slowSwing', 'E', [7], 'A slower swing for a foe', { line: 'binding' }),
      ability('burstRound', 'built', [8], 'A burst round itself', { line: 'binding' }),
      ability('root', 'built', [3], 'Holds a foe where it stands'),
      ability('wake', 'built', [19], 'Wakes a friend', { line: 'binding' }),
      ability('raise', 'built', [23], 'Raises the fallen', { line: 'companion' }),
      ability('giveHealth', 'built', [11], 'Gives a friend its own health', { line: 'binding' }),
      ability('quickCast', 'built', [LEVELS.classAt], 'One spell that nothing interrupts', {
        ours: true,
      }),
    ],
    departs: ['intelligence for piety (D-1147)', 'the companion is of its school (P-030)'],
  },
  priest: {
    id: 'priest',
    base: 'healer',
    name: { one: 'healer', many: 'healers' },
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
      [10, 'mail'],
    ],
    lines: ['healing', 'strengthening', 'frid'],
    reaches: { healing: 50 },
    abilities: [
      ability('heal', 'built', [1, 4, 5, 10], 'Heals a friend', { line: 'healing' }),
      ability('sleep', 'built', [5], 'Sleep for one foe'),
      ability('sleepCrowd', 'built', [6], 'Sleep for a crowd', { line: 'frid' }),
      ability('stunCrowd', 'built', [2], 'A stun for a crowd', { line: 'frid' }),
      ability('stun', 'built', [5], 'A stun of 6 s, at the end 11'),
      ability('root', 'built', [5], 'Holds a foe where it stands', { line: 'frid' }),
      ability('wake', 'built', [23], 'Wakes a friend'),
      ability('raise', 'built', [10, 15, 24, 40], 'Raises the fallen', { line: 'healing' }),
      ability('instantHeal', 'built', [12, 21], 'An instant heal, then one for the group', {
        line: 'healing',
      }),
      ability('groupHeal', 'built', [16], 'Heals the group', { line: 'healing' }),
      ability('groupHaste', 'built', [18], 'The group swings faster for 20 s', { line: 'frid' }),
      ability('cure', 'built', [6, 7], 'Ends a disease, then a blight too', { line: 'healing' }),
    ],
    departs: [],
  },
  shaman: {
    id: 'shaman',
    base: 'healer',
    name: { one: 'shaman', many: 'shamans' },
    model: 'Shaman',
    role: 'healer',
    thing: 'Strengthens a group the most; blight and disease',
    grows: ['piety', 'constitution', 'strength'],
    health: 18,
    points: 1,
    // As the Healer.
    damage: { with: { mace: 18, maul: 18 }, other: 5 },
    armor: [
      [1, 'cloth'],
      [5, 'leather'],
      [10, 'mail'],
    ],
    lines: ['healing', 'strengthening', 'caverns'],
    reaches: { strengthening: 50 },
    abilities: [
      ability('heal', 'built', [1, 4, 5], 'Heals a friend', { line: 'healing' }),
      ability('groupHeal', 'built', [15], 'Heals the group'),
      ability('renewal', 'built', [9], 'Health for a friend over 30 s', { line: 'healing' }),
      ability('groupRenewal', 'built', [26], 'And for the group', { line: 'healing' }),
      ability('raise', 'built', [10, 15], 'Raises the fallen', { line: 'healing' }),
      ability('cure', 'built', [6, 7], 'Ends a disease, then a blight too', { line: 'healing' }),
      ability('lendMight', 'built', [2, 3], 'Strength and constitution, dexterity and quickness', {
        line: 'strengthening',
      }),
      ability('lendInsight', 'built', [12], 'Harder spells for a caster', {
        line: 'strengthening',
      }),
      ability('lendEdge', 'built', [1], 'Damage with each blow', { line: 'strengthening' }),
      ability('lendThorns', 'built', [2], 'Hurts whoever strikes a friend', { line: 'caverns' }),
      ability('blight', 'built', [5], 'Damage every 4 s for 24 s'),
      ability('blightCloud', 'built', [17], 'The same for a crowd', { line: 'caverns' }),
      ability('disease', 'built', [5, 27], 'Slower, weaker and healed by half; then a crowd'),
      ability('diseaseCloud', 'built', [27], 'The same at once, round itself', { line: 'caverns' }),
      ability('root', 'built', [5], 'Holds a foe where it stands'),
      ability('rootCrowd', 'built', [22], 'Holds a crowd', { line: 'caverns' }),
      ability('stoneBolt', 'built', [2], 'A bolt, every 20 s', { line: 'caverns' }),
      ability('stoneStrike', 'built', [2], 'A strike, every 20 s', { line: 'caverns' }),
    ],
    departs: [
      'no endurance to give, for vigor comes back by itself (D-1445)',
      'no wards against heat, cold and matter, for damage has no kinds here (D-1445)',
    ],
  },
  archer: {
    id: 'archer',
    base: 'rogue',
    name: { one: 'hunter', many: 'hunters' },
    model: 'Hunter',
    role: 'damage',
    thing: 'The shot from hiding',
    grows: ['dexterity', 'quickness', 'strength'],
    health: 18,
    points: 2,
    damage: {
      with: {
        bow: 22,
        dagger: 19,
        sword: 19,
        axe: 19,
        greatsword: 19,
        greataxe: 19,
        spear: 19,
        staff: 18,
      },
      other: 5,
    },
    armor: [[1, 'leather']],
    lines: ['sword', 'stealth', 'bow', 'spear', 'beasts'],
    reaches: { bow: 50, spear: 50 },
    abilities: [
      ability('shot', 'E', [1, 2], 'A plain shot, then a long one', { line: 'bow' }),
      ability('wolf', 'I', [5], 'A wolf at 80 to 90% of its master’s level'),
      ability('hiddenShot', 'J', [5], 'The shot from hiding, two thirds stronger', {
        line: 'bow',
      }),
      ability('volley', 'H', [5], 'A volley on an area', { line: 'bow' }),
      ability('burstOfRunning', 'E', [9], 'Runs faster for 20 to 50 s'),
      ability('evasion', 'B', [30], 'Evades blows from before'),
    ],
    departs: [],
  },
  assassin: {
    id: 'assassin',
    base: 'rogue',
    name: { one: 'shadowblade', many: 'shadowblades' },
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
    reaches: { hiddenStrike: 50, twoWeapons: 50, stealth: 30, poison: 30 },
    abilities: [
      ability('hide', 'J', [1], 'Goes unseen', { line: 'stealth' }),
      ability('fromBehind', 'J', [5, 10], 'The blow from behind and unseen, which stuns', {
        line: 'hiddenStrike',
      }),
      ability('poison', 'K', [5], 'Poison on a blade', { line: 'poison' }),
      ability('fromBefore', 'J', [21, 34], 'The blow from the front, unseen, and the one after', {
        line: 'hiddenStrike',
      }),
      ability('climb', 'J', [25], 'Climbs walls', { line: 'stealth' }),
      ability('evasion', 'B', [5, 8, 13, 20, 28, 35, 43], 'Evades blows from before', {
        ours: true,
      }),
    ],
    departs: [],
  },
};

export const CLASS_IDS = Object.keys(CLASSES) as ClassId[];
export const BASE_IDS = Object.keys(BASES) as BaseId[];

/** The classes one of a base may become, in their order (D-1149). */
export const classesOf = (base: BaseId): ClassId[] =>
  CLASS_IDS.filter((id) => CLASSES[id].base === base);

/** The class whose sheet one of a level goes by: before `LEVELS.classAt` its base's first. */
export const classFor = (id: ClassId, level: number): ClassId =>
  level < LEVELS.classAt ? classesOf(CLASSES[id].base)[0]! : id;

/** What one is called: a viking until it has a class. */
export const callingOf = (id: ClassId, level: number): string =>
  (level < LEVELS.classAt ? BASES[CLASSES[id].base] : CLASSES[id]).name.one;

/** The names the classes had until D-1390: a script or an address that has one is still understood. */
const WERE: ReadonlyMap<string, ClassId> = new Map([
  ['huskarl', 'tank'],
  ['barsark', 'lightTank'],
  ['runristare', 'mage'],
  ['besvarjare', 'summoner'],
  ['helare', 'priest'],
  ['bagskytt', 'archer'],
  ['lonnmordare', 'assassin'],
]);

/** The class a word names: by its name, its id or the name it had. */
export function classNamed(word: string): ClassId | undefined {
  const w = word.trim().toLowerCase().replace(/[äå]/g, 'a').replace(/ö/g, 'o');
  return (
    CLASS_IDS.find((id) => CLASSES[id].name.one === w || id.toLowerCase() === w) ?? WERE.get(w)
  );
}
