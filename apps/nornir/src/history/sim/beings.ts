/**
 * The beings that trouble a land (P-054, P-055, P-073). Each realm has those of its own tales and no
 * other's: the north's are Norse and Nordic, the west's Irish and Gaelic, the south's English, Cornish,
 * Scots of the Border and French. Neutral lands have beasts and robbers, and far lands beings of their
 * own. No god, hero or story is among them (D-974).
 */
import type { Aspect, Base, HallBeing } from '../record/types';

/** A being and how it is dealt with: most by arms, some by manners. */
export interface Being {
  name: string;
  /** The rings of strangeness it is met in (D-981). */
  rings?: readonly [from: number, to: number];
  /** What is done about it, where a fight is not the way; `{at}` is the place. */
  way?: readonly [text: string, what: string];
  danger?: number;
}

interface Bestiary {
  /** What a shard's land breeds. */
  shard: Partial<Record<Aspect, readonly Being[]>>;
  /** What troubles land that no shard has touched much. */
  plain: readonly Being[];
  /** What moves into a cave: in woods, in the cold, in open country, in the mountains. */
  lairs: readonly [wood: string, cold: string, open: string, rock: string];
}

const NORSE: Bestiary = {
  shard: {
  fire: [
    { name: 'an eldturs', danger: 6 },
    { name: 'a djävulshund', danger: 2 },
    { name: 'a pair of djävulshundar', danger: 6 },
    { name: 'a lindorm', danger: 4 },
  ],
  ice: [
    { name: 'a rimturs', danger: 6 },
    { name: 'a jättevarg', danger: 2 },
    { name: 'two rimtursar', danger: 10 },
    { name: 'a pack of white vargar' },
  ],
  deep: [
    { name: 'a bäckahäst' },
    { name: 'a lindorm', danger: 4 },
    { name: 'a swarm of lyktgubbar', way: ['put out the lyktgubbar that led walkers into the water at {at}', 'put out the lyktgubbar of {at}'] },
  ],
  storm: [
    { name: 'a bergrese', danger: 4 },
    { name: 'a pack of vargar' },
  ],
  stone: [
    { name: 'a bergrese', danger: 4 },
    { name: 'two bergresar', danger: 9 },
    { name: 'a lindorm', danger: 4 },
  ],
  bloom: [
    { name: 'a lindorm', danger: 4 },
    { name: 'a jättevarg', danger: 2 },
    { name: 'a skogsrå', way: ['brought gifts to the skogsrå of {at}, whom the shard had soured, and made peace between her and the woodcutters', 'made peace with the skogsrå of {at}'] },
  ],
  sand: [
    { name: 'an eldturs', danger: 6 },
    { name: 'a drake', danger: 10 },
  ],
},
  plain: [
  { name: 'a pack of vargar' },
  { name: 'a jättevarg', danger: 4 },
  { name: 'a bäckahäst', danger: 1 },
  { name: 'a bjära', way: ['caught the bjära that stole milk from the byres of {at}, in a snare of yarn', 'caught the bjära of {at}'] },
  { name: 'a gang of bärsärkar', way: ['turned back a gang of bärsärkar at the gate of {at}', 'turned back the bärsärkar at {at}'], danger: 6 },
],
  lairs: ['a lindorm', 'a jättevarg', 'a pack of vargar', 'a bergrese'],
}; // prettier-ignore

const CELTIC: Bestiary = {
  shard: {
    fire: [
      { name: 'a péist', danger: 4 },
      { name: 'a dullahan', way: ['threw a gold pin in the road before the dullahan that rode to {at}, and it turned its horse', 'turned the dullahan from the road to {at}'], danger: 2 },
    ],
    ice: [
      { name: 'a pack of white wolves' },
      { name: 'a sluagh', way: ['shut every western window of {at} and stood watch until the sluagh had flown over', 'kept the sluagh out of {at}'], danger: 4 },
      { name: 'a cú sí', danger: 2 },
    ],
    deep: [
      { name: 'an each-uisce', danger: 4 },
      { name: 'a péist', danger: 4 },
      { name: 'a fuath', danger: 2 },
      { name: 'a merrow', way: ['found the red cap of a merrow in the nets of {at} and gave it back to her, and the storms stopped', 'gave the merrow of {at} her cap again'] },
    ],
    storm: [
      { name: 'a sluagh', way: ['shut every western window of {at} and stood watch until the sluagh had flown over', 'kept the sluagh out of {at}'], danger: 4 },
      { name: 'a cú sí', danger: 2 },
      { name: 'a pack of wolves' },
    ],
    stone: [
      { name: 'a péist', danger: 4 },
      { name: 'two péisteanna', danger: 9 },
      { name: 'a fear dearg', way: ['gave the fear dearg of {at} the seat by the fire he asked for, and the bad dreams stopped', 'made room by the fire for the fear dearg of {at}'] },
    ],
    bloom: [
      { name: 'a péist', danger: 4 },
      { name: 'a púca', way: ['left the last of the harvest on the field for the púca of {at}, whom the shard had soured, and rode home on its back', 'made peace with the púca of {at}'] },
      { name: 'a cú sí', danger: 2 },
    ],
    sand: [
      { name: 'a péist', danger: 6 },
      { name: 'a fear gorta', way: ['shared their last bread with the fear gorta that sat by the well of {at}, and the well ran again', 'fed the fear gorta of {at}'] },
    ],
  },
  plain: [
    { name: 'a pack of wolves' },
    { name: 'a cú sí', danger: 4 },
    { name: 'an each-uisce', danger: 3 },
    { name: 'a púca', way: ['sat up with the púca that threw riders into the ditches of {at}, and got its word to leave them alone', 'got the word of the púca of {at}'] },
    { name: 'a band of robbers', way: ['turned back a band of robbers at the gate of {at}', 'turned back the robbers at {at}'], danger: 6 },
  ],
  lairs: ['a péist', 'a cú sí', 'a pack of wolves', 'a péist'],
}; // prettier-ignore

const ENGLISH: Bestiary = {
  shard: {
    fire: [
      { name: 'a firedrake', danger: 10 },
      { name: 'a black dog', danger: 2 },
      { name: 'a pair of black dogs', danger: 6 },
      { name: 'a worm', danger: 4 },
    ],
    ice: [
      { name: 'a pack of white wolves' },
      { name: 'a barghest', danger: 4 },
      { name: 'a loup-garou', danger: 3 },
    ],
    deep: [
      { name: 'a knucker', danger: 5 },
      { name: 'a grindylow', danger: 1 },
      { name: 'a swarm of will-o’-the-wisps', way: ['put out the will-o’-the-wisps that led walkers into the water at {at}', 'put out the will-o’-the-wisps of {at}'] },
      { name: 'a worm', danger: 4 },
    ],
    storm: [
      { name: 'a wyvern', danger: 5 },
      { name: 'a pack of wolves' },
      { name: 'a barghest', danger: 4 },
    ],
    stone: [
      { name: 'a redcap', danger: 3 },
      { name: 'a worm', danger: 4 },
      { name: 'a spriggan', way: ['turned their coats inside out and walked past the spriggans of {at}, who had forgotten why they were angry', 'walked past the spriggans of {at}'], danger: 2 },
    ],
    bloom: [
      { name: 'a loup-garou', danger: 3 },
      { name: 'a worm', danger: 4 },
      { name: 'a woodwose', way: ['brought bread and a warm coat to the woodwose of {at}, whom the shard had driven out of his wood', 'made a friend of the woodwose of {at}'] },
    ],
    sand: [
      { name: 'a firedrake', danger: 10 },
      { name: 'a black dog', danger: 2 },
      { name: 'a wyvern', danger: 5 },
    ],
  },
  plain: [
    { name: 'a pack of wolves' },
    { name: 'a black dog', danger: 2 },
    { name: 'a loup-garou', danger: 4 },
    { name: 'a boggart', way: ['tricked the boggart that soured the milk of {at} into taking the tops of the carrots and the roots of the corn', 'tricked the boggart of {at}'] },
    { name: 'a band of outlaws', way: ['turned back a band of outlaws at the gate of {at}', 'turned back the outlaws at {at}'], danger: 6 },
  ],
  lairs: ['a worm', 'a barghest', 'a pack of wolves', 'a redcap'],
}; // prettier-ignore

/** Beasts anywhere, and the beings of far lands where they are at home (P-055). */
const NEUTRAL: Bestiary = {
  shard: {
    deep: [
      { name: 'a triton', rings: [2, 2], way: ['left wine on the shore below {at} and bound the triton that came to drink it', 'bound the triton of {at}'] },
      { name: 'a skolex', rings: [3, 3], way: ['caught a skolex on hook and chain in the river below {at}', 'caught the skolex of {at}'], danger: 4 },
    ],
    storm: [
      { name: 'a griffin', rings: [2, 3], danger: 3 },
      { name: 'an empusa', rings: [2, 2], way: ['stood together on the night road to {at} and scolded an empusa until it fled', 'scolded the empusa from the road to {at}'] },
    ],
    stone: [
      { name: 'a ring of korred', rings: [1, 1], way: ['finished the verse the korred of {at} had sung for a year and a day, and they danced away', 'finished the song of the korred at {at}'] },
    ],
    bloom: [
      { name: 'a bashe', rings: [3, 3], danger: 8 },
      { name: 'a nest of jaculi', rings: [3, 3] },
    ],
    sand: [
      { name: 'a scorpion-man', rings: [2, 3], way: ['answered the scorpion-man that let nobody through the pass to {at}', 'answered the scorpion-man of {at}'] },
      { name: 'the gold-digging ants', rings: [2, 3], way: ['led the gold-digging ants away from the wells of {at} in the hottest hour of the day', 'led the ants from the wells of {at}'] },
      { name: 'a crocotta', rings: [3, 3] },
    ],
  },
  plain: [
    { name: 'a pack of wolves' },
    { name: 'a great bear', danger: 3 },
    { name: 'a wild boar', danger: 1 },
    { name: 'a band of robbers', way: ['turned back a band of robbers at the gate of {at}', 'turned back the robbers at {at}'], danger: 6 },
  ],
  lairs: ['a great bear', 'a great bear', 'a pack of wolves', 'a great bear'],
}; // prettier-ignore

const BESTIARIES: Readonly<Record<Base, Bestiary>> = {
  norse: NORSE,
  celtic: CELTIC,
  english: ENGLISH,
};
const of = (base: Base | null): Bestiary => (base ? BESTIARIES[base] : NEUTRAL);

/** What may be met in a land of a realm's peoples, or of others; `aspect` where a shard has bent it. */
export function beingsAt(base: Base | null, aspect: Aspect | null, ring: number): readonly Being[] {
  const { shard, plain } = of(base);
  const bred = (aspect ? (shard[aspect] ?? []) : []).filter(
    ({ rings }) => !rings || (ring >= rings[0] && ring <= rings[1]),
  );
  return bred.length > 0 ? bred : plain;
}
export const lairsOf = (base: Base | null): Bestiary['lairs'] => of(base).lairs;

/**
 * What the tales of a realm call those who hold a fallen hall, by the word the north has for them; the
 * longest first, since one word may be part of another.
 */
const HALL_WORDS: Partial<Record<Base, readonly (readonly [RegExp, string])[]>> = {
  english: [
    [/draugar/g, 'revenants'], [/Draugar/g, 'Revenants'], [/lindorm/g, 'worm'], [/drake/g, 'dragon'],
    [/jättar/g, 'ogres'], [/Rimtursar|Bergresar/g, 'Ogres'], [/rimtursar|bergresar/g, 'ogres'],
    [/gruvrå/g, 'bluecap'],
  ],
  celtic: [
    [/draugar/g, 'marbháin'], [/Draugar/g, 'Marbháin'], [/lindorm/g, 'péist'], [/drake/g, 'péist'],
    [/jättar/g, 'gruagaigh'], [/Rimtursar|Bergresar/g, 'Gruagaigh'], [/rimtursar|bergresar/g, 'gruagaigh'],
    [/gruvrå/g, 'glaistig'],
  ],
}; // prettier-ignore

/** A sentence of the north's halls as the people of another realm would say it. */
export function inTalesOf(base: Base | null, being: HallBeing, text: string): string {
  let out = text;
  for (const [from, to] of (base && HALL_WORDS[base]) ?? []) out = out.replace(from, to);
  // The bluecap is a light in the mine, and no lady.
  if (base === 'english' && being === 'gruvrå')
    out = out.replace(/\bshe\b/g, 'the bluecap').replace(/\bher\b/g, 'its');
  return out;
}
