/**
 * The kinds of foes as data (WP-2.161; P-054, D-916): what every world knows of a kind, the same
 * in each. A kind's name is Swedish and is stored with its gender and four forms, because
 * generated sentences need them: _draug, draugar, draugen, draugarna_. Its lands and roles are
 * P-054's table (section 3); what a player can learn about it are the rules its package built.
 * The individuals (which draug, whose farm) are generated.
 *
 * The ids are plain letters. The nine here are the first zone's: the varg and the jättevarg, whose
 * rules are the wolves' (`../wolves`), and the bärsärk, the ulvhedin, the galtbärsärk, the
 * huskarl, the draug, the bjära and the rövare, whose rules are `Foes` (`foes.ts`).
 *
 * **Rövare.** Trolls are a people, so no monster is called a troll (P-054, section 2). No people
 * is hostile by birth, and any of them has members who rob (Niklas, 2026-12-24: "All races should
 * be able to have wild/evil individuals"): one kind, rövare, over all six peoples (D-1013), each
 * with numbers of its own (`numbers.ts`).
 */
import type { ClassId } from '../classes';
import { MEMBER_KINDS } from './members';

/** A Swedish noun's gender: _en_ words are utrum, _ett_ words neutrum. */
export type Gender = 'utrum' | 'neutrum';

/** A kind's name in the four forms a sentence may need, lower case. */
export interface KindName {
  gender: Gender;
  /** en draug */
  singular: string;
  /** draugar */
  plural: string;
  /** draugen */
  definite: string;
  /** draugarna */
  definitePlural: string;
}

/** Something a player can learn about a kind, and keep for the next world. */
export interface KindLore {
  id: string;
  text: string;
}

export const FOE_KIND_IDS = [
  'varg',
  'jattevarg',
  'barsark',
  'ulvhedin',
  'galtbarsark',
  'huskarl',
  'draug',
  'bjara',
  'rovare',
  'vildtroll',
  'vildvatte',
  'gast',
] as const;
export type FoeKindId = (typeof FOE_KIND_IDS)[number];
/** And the members of a group, by their classes (`members.ts`, WP-2.220). */
export type KindId = FoeKindId | ClassId;

export interface FoeKind {
  id: KindId;
  name: KindName;
  /** An animal, a monster, or members of the peoples. */
  being: 'animal' | 'monster' | 'people';
  /**
   * The peoples whose bodies it has (`PEOPLES` ids), the first the usual one; left out for a
   * body that is no people's.
   */
  peoples?: readonly string[];
  /**
   * Whether it is as likely to be of any of its peoples as of another: where nobody says which, the
   * group's own stream draws it. A kind without this is of its usual people then.
   */
  mixed?: true;
  /** The body its rules move: the wolf's, a people's on two legs, or the bjära's own. */
  body: 'wolf' | 'humanoid' | 'bjara';
  /** Where it is met (P-054's table). */
  lands: readonly string[];
  /** What it is in a zone (P-054's table): ordinary, first, elite, … */
  role: readonly string[];
  learn: readonly KindLore[];
  /** The kind whose body, blows and ways it has, where it has none of its own. */
  like?: FoeKindId;
  /** Attacks unasked only after dark; by day only who strikes it. */
  nightly?: true;
  /** Drawn nearly white and half transparent (D-1694). */
  ghost?: true;
}

const utrum = (
  singular: string,
  plural: string,
  definite: string,
  definitePlural: string,
): KindName => ({ gender: 'utrum', singular, plural, definite, definitePlural });

export const FOE_KINDS: readonly FoeKind[] = [
  {
    id: 'varg',
    name: utrum('varg', 'vargar', 'vargen', 'vargarna'),
    being: 'animal',
    body: 'wolf',
    lands: ['open country', 'forest'],
    role: ['ordinary'],
    learn: [
      {
        id: 'pack',
        text: 'Vargar hunt in packs of two to four: the first to see you howls, and the rest come.',
      },
      { id: 'night', text: 'After sunset a varg sees you from farther off.' },
      {
        id: 'refuge',
        text: 'A ledge, a steep ramp or deep water stops them: they circle below and give up.',
      },
      {
        id: 'flee',
        text: 'A badly hurt varg runs for its den, and comes back if the pack fights on.',
      },
    ],
  },
  {
    id: 'jattevarg',
    name: utrum('jättevarg', 'jättevargar', 'jättevargen', 'jättevargarna'),
    being: 'monster',
    body: 'wolf',
    lands: ['dark forest', 'tundra'],
    role: ['elite'],
    learn: [
      { id: 'leader', text: 'A jättevarg leads a pack and holds back until a varg has fallen.' },
      { id: 'fearless', text: 'It never flees.' },
      { id: 'rout', text: 'When the jättevarg falls, its pack runs.' },
    ],
  },
  {
    id: 'barsark',
    name: utrum('bärsärk', 'bärsärkar', 'bärsärken', 'bärsärkarna'),
    being: 'people',
    peoples: ['human', 'dvarg', 'alv', 'vatte', 'troll'],
    mixed: true,
    body: 'humanoid',
    lands: ['roads', 'camps', 'border forts'],
    role: ['ordinary', 'elite'],
    learn: [
      {
        id: 'rouse',
        text: 'A bärsärk that roars is about to rage, and until then it shrugs off half of every blow.',
      },
      {
        id: 'rage',
        text: 'Raging, it strikes harder and every hit is a critical one; it does not flee, and every blow hurts it more.',
      },
      {
        id: 'shape',
        text: 'It rages as a bear of its own height, for half a minute, and not again for five.',
      },
      { id: 'spent', text: 'After the rage it is spent: slow, and still easily hurt.' },
    ],
  },
  {
    // The bärsärk of the wolf's shape (P-056): it is met where a bärsärk is.
    id: 'ulvhedin',
    name: utrum('ulvhedin', 'ulvhednar', 'ulvhedinen', 'ulvhednarna'),
    being: 'people',
    peoples: ['human', 'dvarg', 'alv', 'vatte', 'troll'],
    mixed: true,
    body: 'humanoid',
    lands: ['roads', 'camps', 'border forts'],
    role: ['ordinary', 'elite'],
    learn: [
      {
        id: 'hide',
        text: 'An ulvhedin wears a gray or a black hide and fights with a sword, never with an axe.',
      },
      {
        id: 'rouse',
        text: 'One that howls is about to rage, and until then it shrugs off half of every blow.',
      },
      {
        id: 'shape',
        text: 'It rages as a wolf of its own height, for half a minute, and not again for five.',
      },
      {
        id: 'rage',
        text: 'Its blows come half again as often then, each a critical one.',
      },
      { id: 'spent', text: 'After the rage it is spent: slow, and still easily hurt.' },
    ],
  },
  {
    // The bärsärk of the boar's shape (P-056, D-1071): it is met where a bärsärk is. Its name is
    // provisional, made of words Niklas has accepted.
    id: 'galtbarsark',
    name: utrum('galtbärsärk', 'galtbärsärkar', 'galtbärsärken', 'galtbärsärkarna'),
    being: 'people',
    peoples: ['human', 'dvarg', 'alv', 'vatte', 'troll'],
    mixed: true,
    body: 'humanoid',
    lands: ['roads', 'camps', 'border forts'],
    role: ['ordinary', 'elite'],
    learn: [
      {
        id: 'hide',
        text: 'A galtbärsärk wears a red-brown or a tan hide and has a mace in each hand.',
      },
      {
        id: 'rouse',
        text: 'It roars as soon as it sees you, and until it is done it shrugs off half of every blow.',
      },
      {
        id: 'shape',
        text: 'It rages as a boar of its own height, for half a minute, and not again for five.',
      },
      {
        id: 'charge',
        text: 'Once in each rage it charges, from 7 to 23 m off: nobody outruns it, and nothing slows it.',
      },
      { id: 'near', text: 'It does not charge at one who stands close, nor at one on a ledge.' },
      { id: 'spent', text: 'After the rage it is spent: slow, and still easily hurt.' },
    ],
  },
  {
    // The tank among the classes (P-066, D-1206), whose shape is the stag's. A huskarl was a lord's
    // sworn guard; whose it is, and why it is hostile, is the world's to say.
    id: 'huskarl',
    name: utrum('huskarl', 'huskarlar', 'huskarlen', 'huskarlarna'),
    being: 'people',
    peoples: ['human', 'dvarg', 'alv', 'vatte', 'troll'],
    mixed: true,
    body: 'humanoid',
    lands: ['roads', 'camps', 'border forts'],
    role: ['ordinary', 'elite'],
    learn: [
      {
        id: 'arms',
        text: 'A huskarl wears mail and has a shield, or a sword, an axe or a hammer for both hands.',
      },
      {
        id: 'steady',
        text: 'It neither rages nor flees: it strikes as hard at the end as it did at first.',
      },
      { id: 'hide', text: 'It has a dark red or a brown hide down its back, the coat of a stag.' },
      {
        id: 'shape',
        text: 'Badly hurt, it turns into a stag of its own height, with a fifth more health for half a minute.',
      },
      { id: 'once', text: 'It turns only once in half an hour.' },
    ],
  },
  {
    id: 'draug',
    name: utrum('draug', 'draugar', 'draugen', 'draugarna'),
    being: 'monster',
    peoples: ['human'],
    body: 'humanoid',
    lands: ['abandoned farm', 'ruin', 'winter'],
    role: ['ordinary', 'elite'],
    learn: [
      {
        id: 'night',
        text: 'A draug walks at night and inside its ruin; by day it lies still unless you come close.',
      },
      { id: 'slow', text: 'It is strong and slow: whoever runs leaves it behind.' },
      { id: 'fade', text: 'It never flees, and fades when it falls.' },
      { id: 'burial', text: 'Sword, law or a proper burial ends a draug.' },
    ],
  },
  {
    id: 'bjara',
    name: utrum('bjära', 'bjäror', 'bjäran', 'bjärorna'),
    being: 'monster',
    body: 'bjara',
    lands: ['farmland round villages'],
    role: ['ordinary', 'first'],
    learn: [
      { id: 'thief', text: 'A bjära is a hare or a ball of yarn, made by magic to steal milk.' },
      { id: 'shy', text: 'It flees rather than fights, and bites only when it is cornered.' },
      { id: 'yarn', text: 'One blow ends it: it falls into yarn.' },
    ],
  },
  {
    id: 'rovare',
    name: utrum('rövare', 'rövare', 'rövaren', 'rövarna'),
    being: 'people',
    peoples: ['human', 'dvarg', 'alv', 'vatte', 'firbolg', 'troll'],
    body: 'humanoid',
    lands: ['roads', 'camps', 'forest'],
    role: ['ordinary', 'elite'],
    learn: [
      {
        id: 'robbers',
        text: 'Rövare are people who rob travelers. Every people has some, and none is born to it.',
      },
      { id: 'shout', text: 'The first to see you shouts, and the others near it come.' },
      {
        id: 'blow',
        text: 'A blow once begun lands, wherever you go: a rövare that swings at you comes after you.',
      },
      {
        id: 'human',
        text: 'Människor rob in twos and threes; one badly hurt runs, and comes back while the rest fight.',
      },
      {
        id: 'dvarg',
        text: 'A dvärg that robs wears mail behind a shield: slow, long to fell, and it never runs.',
      },
      {
        id: 'alv',
        text: 'Frostalver rob in pairs, quick and light: a frostalv gives ground when hurt and is soon back.',
      },
      {
        id: 'vatte',
        text: 'A kobold is weak alone, so kobolds rob four or five to a band, and stand all round you.',
      },
      {
        id: 'firbolg',
        text: 'A firbolg robs with a long sword in both hands: its blows are heavy, and slow to fall.',
      },
      {
        id: 'troll',
        text: 'A troll never flees. It is slow to turn, and strikes once it has come round to you.',
      },
    ],
  },
  {
    id: 'vildtroll',
    name: {
      gender: 'neutrum',
      singular: 'vildtroll',
      plural: 'vildtroll',
      definite: 'vildtrollet',
      definitePlural: 'vildtrollen',
    },
    being: 'people',
    peoples: ['troll'],
    body: 'humanoid',
    lands: ['great boulders in the forest'],
    role: ['elite'],
    learn: [
      {
        id: 'boulder',
        text: 'Some trolls live wild, each at a great mossy boulder, and want nobody near it.',
      },
      { id: 'some', text: 'Not every boulder has its troll: one never knows.' },
      {
        id: 'slow',
        text: 'It never flees and is slow to turn: bring a friend, or keep behind it.',
      },
    ],
    like: 'rovare',
  },
  {
    id: 'vildvatte',
    name: utrum('vildvätte', 'vildvättar', 'vildvätten', 'vildvättarna'),
    being: 'people',
    peoples: ['vatte'],
    body: 'humanoid',
    lands: ['under fallen giants of the forest'],
    role: ['ordinary'],
    learn: [
      {
        id: 'root',
        text: 'Vättar gone bad live under the roots of a fallen giant, more of them than one would think.',
      },
      { id: 'weak', text: 'One alone is weak. Keep out of the middle of them.' },
      { id: 'more', text: 'Fell one, and another climbs out within a minute or two.' },
    ],
    like: 'rovare',
  },
  {
    id: 'gast',
    name: utrum('gast', 'gastar', 'gasten', 'gastarna'),
    being: 'monster',
    peoples: ['human', 'dvarg', 'alv', 'vatte', 'firbolg', 'troll'],
    body: 'humanoid',
    lands: ['ruins', 'deserted farms'],
    role: ['ordinary'],
    learn: [
      {
        id: 'home',
        text: 'A gast is the ghost of somebody who lived where its ruin stands, of the people who built it.',
      },
      {
        id: 'pale',
        text: 'It is white and one sees through it, but its blows are as hard as ever.',
      },
      { id: 'dusk', text: 'By day it walks its walls and minds nobody. After dark it does.' },
    ],
    like: 'rovare',
    nightly: true,
    ghost: true,
  },
];

const BY_ID = new Map<string, FoeKind>([...FOE_KINDS, ...MEMBER_KINDS].map((k) => [k.id, k]));

/** The kind of an id; throws on one there is not. */
export function foeKind(id: KindId): FoeKind {
  const k = BY_ID.get(id);
  if (!k) throw new Error(`foes: no kind ${String(id)}`);
  return k;
}

/** Whether `id` names a kind of foe. */
export function isFoeKind(id: string): id is FoeKindId {
  return (FOE_KIND_IDS as readonly string[]).includes(id);
}

/** A kind's name as a label: the singular with a capital, "Rövare". */
export function kindLabel(kind: FoeKind): string {
  const s = kind.name.singular;
  return s.charAt(0).toLocaleUpperCase('sv') + s.slice(1);
}
