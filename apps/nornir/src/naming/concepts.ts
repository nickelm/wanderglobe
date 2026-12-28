/**
 * What the concepts mean in English, and what they can do in a name (P-053, Section 1): the gloss as
 * noun, modifier and plural, the word class, which concepts head which names, which pairs say
 * one thing twice, and what is true of anything of a type and so needs no license.
 */
import { CONCEPT_IDS, type ConceptId } from './conceptIds';
import type { NameType } from './types';

export interface Concept {
  id: ConceptId;
  index: number;
  noun: string;
  modifier: string;
  plural: string;
  /** `count` takes an article, `mass` does not, `quality` is an adjective. */
  kind: 'count' | 'mass' | 'quality';
  /** Common words have short roots. */
  common: boolean;
}

const words = (s: string): ConceptId[] => s.trim().split(/\s+/) as ConceptId[];

const QUALITIES = new Set(
  words(`old new great little high low long broad narrow deep black white red gray green golden cold
    warm dry wet windy misty bright dark quiet hidden holy lonely broken burnt fair steep far north
    south east west first last free middle strong brave wise beloved swift faithful`),
);
const MASS = new Set(
  words(`stone granite slate marble sandstone limestone basalt clay sand ash salt iron silver gold
    copper amber peace victory exile law fire frost winter summer snow ice rain thunder dust shadow
    light barley honey moss flax wine joy hope song laughter luck heather dawn sky land`),
);
const MODIFIERS: Partial<Record<ConceptId, string>> = {
  ash: 'ashen', dust: 'dusty', bloom: 'flowering', dream: 'dreaming', laughter: 'laughing',
  song: 'singing', luck: 'lucky', joy: 'joyful', peace: 'peaceful', light: 'shining',
  shadow: 'shadowed', mountain: 'mountain', north: 'northern', south: 'southern', east: 'eastern',
  west: 'western', king: "king's", queen: "queen's", lord: "lord's", warden: "warden's",
  stranger: "stranger's", mother: "mother's", father: "father's", son: "son's",
  daughter: "daughter's", child: "child's", friend: "friend's", people: "people's", god: "god's",
  exile: "exile's", heart: "heart's", hand: "hand's", eye: "eye's", guest: "guest's",
}; // prettier-ignore
const PLURALS: Partial<Record<ConceptId, string>> = {
  marsh: 'marshes', glacier: 'glaciers', gorge: 'gorges', pass: 'passes', wolf: 'wolves', ox: 'oxen',
  salmon: 'salmon', swan: 'swans', fox: 'foxes', birch: 'birches', child: 'children', oasis: 'oases',
  people: 'peoples', valley: 'valleys', bay: 'bays', volcano: 'volcanoes', victory: 'victories',
  quarry: 'quarries', watch: 'watches', luck: 'luck', peace: 'peace', heather: 'heather',
  stone: 'stones', reed: 'reeds', fern: 'ferns', song: 'songs', shadow: 'shadows', light: 'lights',
}; // prettier-ignore
/** Not even the commonest things have one-syllable names in every language, but these mostly do. */
const RARE = new Set(
  words(`confluence volcano sandstone limestone basalt granite marble glacier oasis jungle quarry
    beacon victory exile warden laughter stranger daughter faithful beloved waterfall strait middle
    lonely broken heather barley`),
);

export const CONCEPTS: readonly Concept[] = CONCEPT_IDS.map((id, index) => {
  const quality = QUALITIES.has(id);
  const mass = MASS.has(id);
  return {
    id,
    index,
    noun: id,
    modifier: MODIFIERS[id] ?? id,
    plural: PLURALS[id] ?? (mass || quality ? id : `${id}s`),
    kind: quality ? 'quality' : mass ? 'mass' : 'count',
    common: !RARE.has(id),
  };
});
const byId = new Map(CONCEPTS.map((c) => [c.id, c]));
export const concept = (id: ConceptId): Concept => {
  const c = byId.get(id);
  if (c === undefined) throw new RangeError(`Unknown concept: ${id}`);
  return c;
};

/** "the river", "salt", "the old": what follows "of" or "people of". */
export function withArticle(c: Concept): string {
  return c.kind === 'mass' ? c.noun : c.kind === 'quality' ? `the ${c.modifier}` : `the ${c.noun}`;
}

export type Weighted = readonly (readonly [ConceptId, number])[];
const weigh = (s: string): Weighted =>
  s
    .trim()
    .split(/\s+/)
    .map((w) => {
      const [id, n] = w.split(':');
      return [id as ConceptId, n === undefined ? 1 : Number(n)] as const;
    });

const LAND_HEADS = `river stream spring lake marsh sea bay harbor coast island ford mouth confluence
  mountain hill ridge peak pass valley plain forest grove field meadow desert dune oasis glacier
  volcano cliff cave gorge heath steppe jungle cape strait waterfall`;
const WORK_HEADS = `fort tower wall gate market shrine mill mine quarry bridge road grave watch
  beacon stone`;

/** Lands and waters no village is named as: it lies by one. */
const VAST = new Set(
  words('river sea mountain desert jungle volcano glacier land steppe confluence stone'),
);

/** Concepts that can head a name of a type, where the request licenses them. */
export const HEADS: Readonly<Record<NameType, ReadonlySet<ConceptId>>> = {
  settlement: new Set(words(`${LAND_HEADS} ${WORK_HEADS} home farm village town hall`).filter((id) => !VAST.has(id))),
  river: new Set(words('river stream confluence mouth waterfall')),
  lake: new Set(words('lake eye spring')),
  sea: new Set(words('sea bay strait coast')),
  mountain: new Set(words('mountain hill ridge peak cliff volcano glacier pass stone')),
  land: new Set(
    words(`land home coast plain steppe desert island valley cape forest marsh heath hill jungle
      mountain field dune`),
  ),
  wood: new Set(words('forest grove jungle')),
  cave: new Set(words('cave gate eye hall')),
  people: new Set(words('people clan')),
  person: new Set(),
  dynasty: new Set(words('clan people hall')),
  realm: new Set(words('land home hall people coast island plain steppe')),
  // A faith and a faction share no head, so that nobody takes the one for the other.
  faith: new Set(words('light oath song law eye dream dawn road')),
  god: new Set(words('mother father king queen lord warden light eye hand')),
  shard: new Set(words('shard heart eye star light')),
  faction: new Set(words('clan hand watch hall shield gate people spear')),
  war: new Set(words('battle winter storm oath')),
  battle: new Set(words(`battle ${LAND_HEADS} bridge gate wall hall`)),
  plague: new Set(words('winter shadow dust dream')),
  monument: new Set(words('stone tower gate watch hall grave beacon shrine wall oath eye')),
  ruin: new Set(words(`${LAND_HEADS} ${WORK_HEADS} home farm village town hall`)),
  age: new Set(words('winter summer dawn peace dream light shadow')),
  // Neither has a head of a faith's alone: what a hand can work, and what a blade or a cloak is told as.
  magic: new Set(words('hand song dream wind rain fire frost light')),
  heirloom: new Set(words('oath song light star heart eye storm frost thunder dawn dream winter shadow')),
}; // prettier-ignore

/** Heads that are true of anything of the type. */
export const NEUTRAL_HEADS: Readonly<Record<NameType, Weighted>> = {
  settlement: weigh('home:3 hall:1.6 farm:1.4 village:1 town:0.6'),
  river: weigh('river:5 stream:1'),
  lake: weigh('lake:5 eye:0.4'),
  sea: weigh('sea:1'),
  mountain: weigh('mountain:3 peak:1 ridge:1'),
  land: weigh('land:3 home:1'),
  wood: weigh('forest:3'),
  cave: weigh('cave:4 gate:0.4 hall:0.4 eye:0.2'),
  people: weigh('people:2 clan:1'),
  person: [],
  dynasty: weigh('clan:1'),
  realm: weigh('land:3 home:1 hall:0.6'),
  faith: weigh('light:1 oath:1 song:2 law:1 road:3 eye:1 dream:1 dawn:2'),
  god: weigh('mother:2 father:2 king:1 queen:1 lord:1 warden:1 light:1 eye:1 hand:1'),
  shard: weigh('shard:4 heart:2 eye:1 star:1'),
  faction: weigh('hand:1 watch:2 shield:2 hall:1 clan:1 gate:0.5 spear:1'),
  war: weigh('battle:1'),
  battle: weigh('battle:1'),
  plague: weigh('winter:1 shadow:1 dust:1'),
  monument: weigh('stone:3 tower:1 gate:1 watch:1 oath:1'),
  ruin: weigh('home:2 hall:3 fort:1'),
  age: weigh('winter:1 summer:1 peace:1 dream:1'),
  magic: weigh('hand:3 song:2 dream:1'),
  heirloom: weigh('oath:2 song:2 light:1 star:1 heart:1 eye:0.6 dawn:1 dream:0.6'),
};

/** Modifiers nobody can call false: a wish or a feeling, not a fact of the land. */
export const NEUTRAL_MODIFIERS: Readonly<Record<NameType, Weighted>> = {
  settlement: weigh('fair peace beloved hope luck guest friend quiet joy clan free laughter song'),
  river: weigh('old:2 long:2 quiet far great'),
  lake: weigh('old quiet deep:2 fair'),
  sea: weigh('great:2 broad:2 deep:2 far old quiet'),
  mountain: weigh('high:3 great:2 old steep lonely'),
  land: weigh('fair:2 broad:2 old far beloved free'),
  cave: weigh('deep:2 dark:2 hidden:2 old quiet lonely'),
  wood: weigh('old:2 deep:2 dark:2 quiet great'),
  people: weigh('free fair old brave first strong wise swift faithful'),
  person: [],
  dynasty: weigh(
    'oath spear sword shield eagle wolf stag brave golden wise strong faithful bright',
  ),
  realm: weigh('free:2 fair great broad oath'),
  faith: weigh('quiet:2 hidden:2 first:2 holy bright last old faithful'),
  god: weigh('first bright hidden quiet great star dawn wise'),
  shard: weigh('broken:2 bright hidden first old quiet'),
  faction: weigh('free:2 golden:2 quiet:2 old last:2 broken hidden bright iron silver gray'),
  war: weigh('long great last bright old'),
  battle: weigh('long great last'),
  plague: weigh('gray:2 quiet:2 long black cold'),
  monument: weigh('old quiet great high lonely first'),
  ruin: weigh('old:2 lonely quiet broken:2 hidden'),
  age: weigh('long:2 quiet golden:2 bright gray cold last'),
  magic: weigh('old quiet hidden far'),
  heirloom: weigh('bright:2 long old first last quiet golden silver cold broken lonely'),
};

/** Wishes, beasts and lights a child is named for. */
export const PERSON_CONCEPTS: Weighted = weigh(`strong:2 brave:2 wise:2 beloved:2 swift:2 faithful:2
  joy:2 hope:2 gift:2 shield spear sword song:2 laughter luck:2 stranger friend heart fair:2 bright:2
  golden free first quiet little high wolf:2 bear stag horse eagle:2 raven hawk:2 swan:2 seal
  salmon lion crane fox otter heron bee hare oak birch willow thorn rose fern heather honey
  star:2 moon sun:2 dawn:2 winter summer snow frost storm rain wind light:2 iron silver gold amber
  stone river sea hill oath peace:2 victory watch:0.5 guest:0.5 fire dream`);
/** The second half of a two-part given name: something a person can be or bring. */
export const PERSON_HEADS: Weighted =
  weigh(`gift:3 friend:2 shield:2 spear:2 heart:2 song:2 joy hope
  light:2 star:2 wolf bear eagle hawk swan stag oath peace:2 victory dawn sword hand:0.6 luck
  laughter watch:0.6 rose stone:0.6`);

/** What a place calls itself when it names one trait only: "high place", "water of wolves". */
export const PLACE_WORD: Readonly<Partial<Record<NameType, string>>> = {
  river: 'water',
  lake: 'water',
  sea: 'water',
  mountain: 'height',
  land: 'land',
  realm: 'land',
  wood: 'wood',
  people: 'people',
  dynasty: 'house',
  faith: 'way',
  god: 'one',
  shard: 'shard',
  faction: 'company',
  war: 'war',
  battle: 'battle',
  plague: 'sickness',
  monument: 'stone',
  age: 'age',
  magic: 'art',
  heirloom: 'heirloom',
};

/** What people build and own, on which a wish may stand; "Hopemarsh" would promise too much. */
const OWNED = new Set(words('home hall farm village town market land people clan'));
const WISHES = new Set(words('hope luck joy peace guest friend clan beloved laughter song'));
/** What people do, not what land does: "Lawgorge" is no place even where a law was given. */
const SOCIAL = new Set(words('law oath exile victory'));
/** Nouns that make no vow, relic or company: "the Law Light", "the Honey Shield". */
const PLAIN = new Set(
  words(`law oath exile victory battle hope gift field farm village town market clan hall mill mine
    quarry bridge ship honey barley wine apple flax goat ox bee hare clay`),
);
const VOWED: ReadonlySet<NameType> = new Set([
  'faith',
  'faction',
  'shard',
  'age',
  'plague',
  'heirloom',
]);
/** Whether a modifier makes sense on a head in a name of a type, licensed or not. */
export const suits = (modifier: ConceptId, head: ConceptId, type: NameType): boolean =>
  VOWED.has(type) ? !PLAIN.has(modifier) : !SOCIAL.has(modifier) || !LANDFORMS.has(head);

/** Whether a modifier that nobody licensed may go on a head. */
export const mayWish = (modifier: ConceptId, head: ConceptId): boolean =>
  OWNED.has(head) || !WISHES.has(modifier);

const LANDFORMS = new Set(words(LAND_HEADS));

/** What a trait's suffix would only say again: "the High Height", "the Water by the River". */
const TAUTOLOGY: Readonly<Partial<Record<NameType, ReadonlySet<ConceptId>>>> = {
  settlement: new Set(words('home farm village town hall sky')),
  ruin: new Set(words('home farm village town hall sky')),
  mountain: new Set([...HEADS.mountain, 'high' as const]),
  river: new Set([...HEADS.river, ...words('lake sea bay marsh spring ford wet')]),
  lake: new Set([...HEADS.lake, ...words('river stream sea bay marsh wet')]),
  sea: new Set([...HEADS.sea, ...words('river lake harbor island cape wet')]),
  wood: HEADS.wood,
  cave: HEADS.cave,
  land: new Set(words('home')),
  realm: new Set(words('home hall')),
  dynasty: HEADS.dynasty,
  people: HEADS.people,
};
/** Whether a trait and the suffix of a type say more than the type alone. */
export const affixable = (id: ConceptId, type: NameType): boolean =>
  TAUTOLOGY[type]?.has(id) !== true;

/** Features there is one of at a place: "place by the harbor", but "place of wolves". */
const FEATURES = new Set(words(`${LAND_HEADS} ${WORK_HEADS} land sky`));
export const isFeature = (id: ConceptId): boolean => FEATURES.has(id) && id !== 'stone';

/** Modifiers that do not go on a place: parts of the body and bare kin. */
const NO_MODIFIER = new Set(words('hand heart eye son daughter child people land home'));
export const canModify = (id: ConceptId): boolean => !NO_MODIFIER.has(id);
/** Whether a wish can come first in a given name: "Gift of the Bear", but not "Guest's Bear". */
export const leadsPerson = (id: ConceptId): boolean =>
  id !== 'gift' && !concept(id).modifier.endsWith("'s");

/** Families of near-synonyms and opposites: two of one family in a name say too little or nothing. */
const FAMILIES: readonly (readonly ConceptId[])[] = [
  words('river stream ford mouth confluence bridge strait waterfall spring lake wet'),
  words('sea bay harbor coast island cape strait ship lake wet mouth'),
  words('marsh wet lake stream spring moss reed'),
  words('mountain hill ridge peak pass cliff volcano high steep low'),
  words('glacier ice snow frost winter cold warm summer sun'),
  words('volcano fire burnt ash dust'),
  words('forest grove jungle'),
  words('field meadow plain farm heath steppe barley land'),
  words('desert dune oasis dry sand wet dust'),
  words('valley gorge deep'),
  words('gorge narrow broad deep cave cliff'),
  words('stone granite slate marble sandstone limestone basalt quarry cliff clay'),
  words('old new first last'),
  words('great little broad narrow long'),
  words('high low deep steep'),
  words('black white red gray green golden dark bright gold light shadow'),
  words('silver gold golden copper iron amber mine'),
  words('north south east west middle far dawn'),
  words('home farm village town hall people clan land'),
  words('fort tower wall gate watch beacon warden shield'),
  words('sky star moon sun dawn light bright shard'),
  words('storm rain wind windy thunder'),
  words('misty wet rain shadow dark'),
  words('king queen lord warden'),
  words('god holy shrine'),
  words('son daughter child mother father clan people king queen'),
  words('friend stranger guest'),
  words('oath faithful law'),
  words('god mother father king queen lord warden'),
  words('peace battle victory quiet laughter song thunder'),
  words('joy laughter luck hope gift'),
  words('spear sword shield'),
  words('brave strong free'),
  words('wolf bear boar stag horse ox eagle raven hawk swan seal whale salmon serpent lion crane goat fox otter heron bee hare'),
  words('oak birch pine yew willow palm cedar reed heather barley apple thorn moss fern rose flax wine grove'),
  words('broken burnt fair beloved'),
  words('market mill mine quarry'),
  words('road pass gate'),
  words('hidden far bright lonely'),
  words('grave hope joy peace'),
]; // prettier-ignore
/** Pairs that make a real place, a joke or an insult of the English. */
const PAIRS = `gold:coast ice:land green:land oak:land ox:ford salt:lake black:forest silver:lake
  iron:king snow:white holy:land star:battle broken:wind windy:broken broken:windy white:people
  black:people red:people white:clan black:clan red:clan burnt:child broken:child cold:child
  burnt:people white:land dark:land dark:people white:king black:king white:lord white:law
  white:victory first:people low:land low:people little:people golden:rain long:sword bear:home
  white:hall black:sea red:sea white:sea north:sea south:sea east:sea raven:home
  winter:fire iron:clan golden:horn black:watch white:hand red:hand iron:hand golden:gate
  long:island ice:king night:watch shield:wall star:light sun:light moon:light sword:law
  white:child black:child new:people sun:people fair:people white:shield
  white:mother black:mother holy:father holy:mother holy:oath stone:hand wet:people dry:people
  lonely:mountain misty:mountain iron:hill black:land black:gate white:tower dark:tower gray:harbor
  old:hand watch:hand wind:farm snow:mouth ice:mouth grave:coast grave:mouth
  white:queen black:queen white:oath burnt:king burnt:mother burnt:father little:king`;

const code = (a: number, b: number): number => (a < b ? a * 1000 + b : b * 1000 + a);
const clashing = new Set<number>();
for (const family of FAMILIES) {
  for (const a of family)
    for (const b of family) clashing.add(code(concept(a).index, concept(b).index));
}
for (const c of CONCEPTS) clashing.add(code(c.index, c.index));
for (const p of PAIRS.trim().split(/\s+/)) {
  const [a, b] = p.split(':');
  const x = byId.get(a as ConceptId);
  const y = byId.get(b as ConceptId);
  if (x !== undefined && y !== undefined) clashing.add(code(x.index, y.index));
}
/** Whether two concepts belong in one name. */
export const goTogether = (a: ConceptId, b: ConceptId): boolean =>
  !clashing.has(code(concept(a).index, concept(b).index));
