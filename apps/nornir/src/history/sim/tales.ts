/**
 * What happens to a town that is not war, plague or a change of kings (WP-3.17), as data. A tale is
 * one event: when it can be, how it is told, and what it follows from. Most follow from something:
 * an earlier tale of the same place (`after`), something that struck the land round it (`echo`), or a
 * change of lords or faith. `towns.ts` chooses among them and writes the events.
 *
 * In the sentences `{at}` is the town, `{near}` another town close by, `{lord}` who rules there,
 * `{realm}` the realm, `{folk}` the people, `{faith}` their faith, `{river}` a named river of the
 * country, `{child}` the person a tale is about, with `{she}`, `{her}` and `{object}` for them, `{feast}` and `{against}` the customs of the people,
 * and `[a|b|c]` one of the three. A sentence that asks for something the town has not is passed over.
 */
import type { EventKind, Raises } from '../record/types';
import type { Dwelling } from './land';

export type TaleKind = Extract<
  EventKind,
  'town-raises' | 'town-struck' | 'town-mends' | 'town-quarrel' | 'town-tale'
>;

/** What a tale may ask of a place. */
export interface Asks {
  people?: readonly [least: number, most?: number];
  river?: true;
  coast?: true;
  quay?: true;
  dry?: true;
  cold?: true;
  warm?: true;
  wood?: true;
  steep?: true;
  /** Ground that shakes. */
  shakes?: true;
  ore?: true;
  watermills?: true;
  arches?: true;
  raises?: Raises;
  /** Only in one way of living; without it, in any. */
  dwelling?: Dwelling;
  /** The share of history that must have passed. */
  from?: number;
}

export interface Tale {
  key: string;
  kind: TaleKind;
  /** How often it is told, against the others. */
  weight: number;
  asks?: Asks;
  tells: readonly string[];
  /** Facts that complete "because …", one of them told. */
  because?: readonly string[];
  /** Tales of the same place it follows from, with the words that name each as the cause. */
  after?: Readonly<Record<string, string>>;
  /** Years between them. */
  within?: readonly [least: number, most: number];
  /** Kinds of blow to the land it follows from; the blow itself is the cause. */
  echo?: readonly EventKind[];
  /** It follows a new lord, a new faith, or a road. */
  since?: 'lord' | 'faith' | 'road';
  /** Share of the people it costs. */
  harm?: number;
  /** Years before the same can happen there again; once in a place's life without it. */
  again?: number;
  /** The most places of a world it is told of: an odd thing is odd because it happens seldom. */
  most?: number;
  /** How much it matters to the world. */
  matters?: number;
  /** Who it is about: someone new, who goes; or who came of an earlier tale, and comes back or dies. */
  child?: 'goes' | 'returns' | 'dies';
}

export const TALES: readonly Tale[] = [
  // ---- What towns raise ----
  {
    key: 'well', kind: 'town-raises', weight: 0.8, asks: { dwelling: 'above' }, again: 700,
    tells: [
      'The people of {at} dug [forty|sixty|ninety] feet through [clay|gravel|rock] before their well gave water',
      '{at} dug a new well where [a goat|an old woman|a child] had said there was water, and there was',
    ],
    because: ['the spring they had drunk from failed two summers running', 'the old well had begun to taste of iron', 'the brook ran dry by midsummer'],
  },
  {
    key: 'shrine', kind: 'town-raises', weight: 1.4, since: 'faith',
    tells: [
      '{at} built a house for {faith}, [no larger than a barn|with a door on each side|round, with the fire in the middle], and everybody carried one stone to it',
      'The first teachers of {faith} slept in the threshing barn of {at} for a year; then the town built them a house',
      '{at} pulled down its old holy place and built one for {faith} on the same footings',
    ],
  },
  {
    key: 'temple', kind: 'town-raises', weight: 3, asks: { people: [500] }, matters: 0.06,
    after: { shrine: 'the shrine there had grown too small', miracle: 'people had come from far off since the healing there' }, within: [40, 500],
    tells: [
      'A temple went up at {at} round the old shrine, which was left standing inside it',
      '{at} built a temple whose roof could be seen from {near}, and that was the reason for its height',
      'It took {at} [thirty|forty|sixty] years to build its temple; the masons who laid the floor never saw the roof',
    ],
  },
  {
    key: 'temple roof', kind: 'town-struck', weight: 1.2, most: 40, after: { temple: 'it had been built higher than anyone there had built before' }, within: [3, 220],
    tells: [
      'The roof of the temple at {at} came down in the night, and the only one hurt was the cat',
      'A crack ran through the temple of {at} from floor to roof; they filled it with lead and prayed under it all the same',
    ],
  },
  {
    key: 'market', kind: 'town-raises', weight: 1.3, asks: { people: [260] }, matters: 0.05,
    tells: [
      '{lord} gave {at} the right to hold a market [every ninth day|on the day after each new moon|for three days after harvest]',
      '{at} paid {lord} [forty oxen|a boat of salt fish|a year of its wool] for the right to hold a market',
    ],
    because: ['the carts stopped there anyway', 'it lay a day from everywhere that mattered', '{realm} wanted the tolls', 'its people had been trading behind the barns for years'],
  },
  {
    key: 'fair', kind: 'town-raises', weight: 2, asks: { people: [500] }, after: { market: 'it had the right to a market' }, within: [30, 400],
    tells: [
      'The market of {at} grew into a fair that lasted [nine days|a fortnight], and [horse dealers|weavers|bell founders|spice sellers] came to it from other realms',
      'So many came to the market of {at} that the town drew chalk lines on the road to say whose stall was whose',
    ],
  },
  {
    key: 'market moves', kind: 'town-struck', weight: 1.2, most: 80, after: { market: 'it had lived by its market' }, within: [60, 500],
    tells: ['The traders went over to {near}, where the tolls were lower, and grass grew on the market place of {at}'],
  },
  {
    key: 'freedom', kind: 'town-raises', weight: 1, most: 60, asks: { people: [900], from: 0.2 }, matters: 0.1,
    tells: [
      '{lord} sold {at} its freedom, and from then on it chose its own judge',
      '{at} locked the collector of {realm} in his own strongroom until {lord} agreed that it could count its own taxes',
    ],
    because: ['{realm} needed silver more than it needed the town', 'its guilds had grown richer than its lords', 'the last judge {realm} sent them could not read'],
  },
  {
    key: 'walls', kind: 'town-raises', weight: 1, asks: { people: [600], dwelling: 'above' }, matters: 0.06,
    after: { barns: 'soldiers had eaten it bare once', raiders: 'raiders had walked in by its open streets', robbers: 'robbers had come in by its open streets' }, within: [2, 60],
    tells: [
      '{at} put a wall round itself, and the last house outside it was pulled down for the stone',
      'Every household of {at} built the stretch of wall behind its own yard, and to this day no two stretches are the same height',
    ],
  },
  {
    key: 'mill', kind: 'town-raises', weight: 1.6, asks: { watermills: true, river: true },
    tells: [
      '{at} dammed its stream and set a mill below the dam',
      'A miller from {near} built the first wheel at {at} and kept one sack in twelve for it',
    ],
    because: ['its women had struck against the hand mills', 'grinding by hand took one day in three', 'the lord of the place wanted flour he could sell'],
  },
  {
    key: 'mill flood', kind: 'town-struck', weight: 2, harm: 0.04, after: { mill: 'the mill dam had held back more than it could bear' }, within: [10, 260],
    tells: ['The mill dam of {at} gave way at the spring thaw and took [the lower street|six houses and the smithy|the bridge] with it'],
  },
  {
    key: 'bridge', kind: 'town-raises', weight: 1.4, asks: { river: true, people: [350], dwelling: 'above' }, matters: 0.05,
    tells: [
      '{at} built a bridge, [timber on oak piles|one arch wide|with a chapel in the middle of it], and took a toll from everybody but [midwives|the drowned|bakers]',
      'The ferryman of {at} left all he had for a bridge, on condition that no ferryman was ever asked to pay on it',
    ],
    because: ['the ferry had gone down with a wedding party on board', 'the ford drowned somebody every spring', 'the carts had to go round by {near}'],
  },
  {
    key: 'bridge falls', kind: 'town-struck', weight: 1.4, most: 70, after: { bridge: 'the piles had stood in the water too long' }, within: [40, 400],
    tells: ['The ice took the bridge of {at} away in one piece and set it down, whole, on a meadow downstream', 'The bridge of {at} fell on a market day; for a year the town was two towns'],
  },
  {
    key: 'inn', kind: 'town-raises', weight: 3, since: 'road',
    tells: ['An inn opened at {at}, [the first for two days either way|with beds for forty and one stable|in what had been the bakehouse]', 'The people of {at} moved their doors round to face the new road'],
  },
  {
    key: 'school', kind: 'town-raises', weight: 0.8, most: 70, asks: { people: [700], from: 0.25 }, matters: 0.06,
    tells: [
      '{at} hired a teacher and found that half of those who came to learn were grown',
      'The scribes of {at} opened a school, and paid for it by writing letters for people who could not',
    ],
    because: ['a treaty had been read to it wrongly, and it had signed', 'nobody was left who could read the town’s own charter', 'the merchants wanted clerks who could count past a score'],
  },
  {
    key: 'books', kind: 'town-raises', weight: 2, asks: { people: [900] }, after: { school: 'it had had a school for generations' }, within: [50, 500], matters: 0.08,
    tells: ['{at} built a house for its books, with [stone floors and no hearth|a well in the cellar in case of fire|one chained copy of each and one to lend]'],
  },
  {
    key: 'books burn', kind: 'town-struck', weight: 1.4, after: { books: 'the town had gathered them under one roof' }, within: [20, 500], matters: 0.12,
    tells: ['The house of books at {at} burned; people carried out what they could, and [the cookery books|the tax rolls|a book on bees] are most of what is left', 'Damp got into the house of books at {at}, and nobody opened the lower shelves until it was too late'],
  },
  {
    key: 'light', kind: 'town-raises', weight: 1.4, most: 60, asks: { quay: true, people: [350] }, matters: 0.05,
    tells: ['{at} built a tower on the point and kept a fire in it for the ships', 'The widows of {at} paid for a light at the harbor mouth, and took turns to keep it'],
    because: ['two ships had gone down within sight of the quay in one winter', 'the rocks off the point had taken a boat every autumn'],
  },
  {
    key: 'light out', kind: 'town-struck', weight: 1.4, after: { light: 'every ship on that coast had come to steer by it' }, within: [30, 400],
    tells: ['The light of {at} went out one night, and [three ships|a grain ship|the herring fleet] steered for a lamp in a window instead'],
  },
  {
    key: 'mole', kind: 'town-raises', weight: 1, most: 24, asks: { quay: true, people: [900] }, matters: 0.06,
    tells: ['{at} sank [eleven|twenty|thirty] old ships full of stone to make itself a harbor wall'],
    because: ['the autumn storms came straight into the harbor'],
  },
  {
    key: 'granary', kind: 'town-raises', weight: 2.6, echo: ['famine', 'drought', 'cold-years'],
    tells: ['{at} built a granary on stone feet and gave [three keys to three families|the key to its oldest widow], so that nobody could open it alone', '{at} swore never to go hungry again, and cut a grain pit for every tenth house'],
  },
  {
    key: 'granary saves', kind: 'town-mends', weight: 6, echo: ['famine', 'drought', 'cold-years'], after: { granary: 'the last hunger had taught it to store its grain' }, within: [15, 500],
    tells: ['The granary of {at} was opened, and nobody there died of the hunger; [it fed {near} too|people walked to it from three days away|it turned nobody from the door]'],
  },
  {
    key: 'orchard', kind: 'town-raises', weight: 0.7, most: 24, asks: { dwelling: 'above' },
    tells: ['{at} planted an orchard for each child born in one year, [forty-one trees|sixty trees|nineteen trees]', 'A peddler paid for a night at {at} with a bag of apple cores; the orchard is older than any house there'],
    because: ['nineteen children had been born in one year', 'the winter before had taken the old trees'],
  },
  {
    key: 'pots', kind: 'town-raises', weight: 0.8, most: 50,
    tells: ['The potters of {at} found a [blue|red|green] glaze and told nobody how it was made', '{at} began to fire roof tiles, and in thirty years there was not a thatched roof within a day of it'],
    because: ['there was good clay under the meadow', 'a potter from far off had married there'],
  },
  {
    key: 'glaze lost', kind: 'town-struck', weight: 1.4, after: { pots: 'only one family had known how the glaze was made' }, within: [40, 500],
    tells: ['The last potter of {at} died without telling anybody how the glaze was made; since then people have dug for shards of it'],
  },
  {
    key: 'cloth', kind: 'town-raises', weight: 0.9, most: 80, asks: { people: [250] },
    tells: ['The weavers of {at} sold a cloth so close that it kept out rain, and wore wool sacks themselves', 'Dyers settled at {at}, and the stream ran [yellow|blue|red] on workdays'],
    because: ['the sheep of that country have long wool', 'the water there is soft'],
  },
  {
    key: 'salt', kind: 'town-raises', weight: 1.1, most: 50, asks: { coast: true },
    tells: ['{at} cut pans in the flats and let the sun make salt', '{at} boiled the sea for salt until there was not a tree left in sight'],
    because: ['its fish spoiled before they reached a market'],
  },
  {
    key: 'silver', kind: 'town-raises', weight: 1.3, most: 60, asks: { ore: true }, matters: 0.08,
    tells: ['A [goatherd|charcoal burner|dog] of {at} found silver in a stream bed; within five years the hill was full of holes', 'They found copper under the common of {at}, and the common was gone'],
    because: ['the rock there carries ore'],
  },
  {
    key: 'silver ends', kind: 'town-struck', weight: 2, harm: 0.15, after: { silver: 'half of its people had come for the metal' }, within: [15, 160],
    tells: ['The metal of {at} gave out, and those who had come for it were gone by winter', 'The mine at {at} struck water, and the pumps ate what the ore brought in'],
  },
  {
    key: 'wine', kind: 'town-raises', weight: 0.9, most: 50, asks: { warm: true, dwelling: 'above' },
    tells: ['{at} planted vines on the slope where nothing else would grow, and waited seven years for a cup of it'],
    because: ['the slope was too steep to plow'],
  },
  {
    key: 'bees', kind: 'town-raises', weight: 0.6, most: 40, asks: { wood: true },
    tells: ['{at} took to keeping bees, and paid its dues in [wax|honey|candles] from then on'],
    because: ['bears had stopped coming to the wood', 'the lime trees round it had come of age'],
  },
  {
    key: 'hospital', kind: 'town-raises', weight: 2.6, echo: ['plague'], asks: { people: [400] },
    tells: ['{at} built a house outside its walls for the sick, and those who had lived through it nursed there', 'Two sisters of {at} who had lost everybody opened their house to the sick, and never closed it'],
  },
  {
    key: 'ferry', kind: 'town-raises', weight: 0.8, most: 50, asks: { river: true, people: [40, 500] },
    tells: ['A family of {at} began to row people over [the river|{river}] for a [loaf|copper] a head, and their children still do'],
    because: ['the nearest bridge was at {near}', 'the ford there was gone after the last flood'],
  },
  {
    key: 'towers', kind: 'town-raises', weight: 2.4, most: 90, asks: { raises: 'towers', people: [150] },
    tells: ['Two families of {at} each raised a tower to look down on the other’s; [both still lean|they are the same height to a hand]', '{at} raised a watchtower, as {folk} do wherever they mean to stay'],
    because: ['no town of {folk} is thought finished without a tower'],
  },
  {
    key: 'bridges', kind: 'town-raises', weight: 2.4, most: 50, asks: { raises: 'bridges', river: true },
    tells: ['{at} built a footbridge where nobody crossed; {folk} hold that a road will come to a bridge in time'],
    because: ['{folk} build a bridge before they build a temple'],
  },
  {
    key: 'ring wall', kind: 'town-raises', weight: 2.4, most: 90, asks: { raises: 'walls', dwelling: 'above' },
    tells: ['{at} walled its fields in one winter, [an hour’s walk of it|laid dry, with a stile for each house]', '{at} went round itself with a wall, and left one stone out of it on purpose'],
    because: ['{folk} are uneasy in a place without a wall'],
  },
  {
    key: 'stones', kind: 'town-raises', weight: 2.4, most: 90, asks: { raises: 'standing stones' },
    tells: ['{at} set up a stone taller than any house there and danced round it; [nobody wrote down why|it stands a little out of true]', 'Each family of {at} set a stone on the hill, and a family that dies out has its stone laid down'],
    because: ['{folk} do not count a year as over until a stone is set up for it'],
  },
  {
    key: 'gardens', kind: 'town-raises', weight: 2.4, most: 50, asks: { raises: 'gardens' },
    tells: ['{at} led water to a garden that belongs to nobody, and whoever picks there must plant there'],
    because: ['{folk} judge a town by its shade'],
  },
  {
    key: 'baths', kind: 'town-raises', weight: 2.4, most: 70, asks: { raises: 'baths', people: [200] },
    tells: ['{at} built a bathhouse, and its council has met in the hot room ever since', 'Even the thieves of {at} went to the new bathhouse; it is told that most quarrels there ended in it'],
    because: ['{folk} settle nothing until they have bathed'],
  },
  {
    key: 'halls', kind: 'town-raises', weight: 2.4, most: 80, asks: { raises: 'halls', people: [150] },
    tells: ['{at} raised a hall with room for all its people, and for as many guests', 'The hall of {at} was built round a living tree, which has since lifted one corner of the roof'],
    because: ['{folk} hold that people who do not eat under one roof are not one people'],
  },
  {
    key: 'wells', kind: 'town-raises', weight: 2.4, most: 50, asks: { raises: 'wells' },
    tells: ['{at} cut a well with a stair going down to the water, [ninety steps|and carved every step]'],
    because: ['{folk} think it a shame to draw water by a rope that a stranger has not got'],
  },
  {
    key: 'paving', kind: 'town-raises', weight: 2.4, most: 50, asks: { raises: 'roads' },
    tells: ['{at} paved the way to {near} at its own cost, and set a white stone at every thousandth step'],
    because: ['{folk} pave before they roof'],
  },
  {
    key: 'lamps', kind: 'town-raises', weight: 2.4, most: 50, asks: { raises: 'lamps' },
    tells: ['{at} hung a lamp at each door, and swore that none of them would go out while somebody was on the road'],
    because: ['{folk} came through the dark by one lamp and have not forgotten it'],
  },

  // ---- What strikes them ----
  {
    key: 'fire', kind: 'town-struck', weight: 1.1, asks: { dwelling: 'above', people: [120] }, harm: 0.08, again: 260,
    tells: [
      'Half of {at} burned [on the night of a wedding|while the men were at the hay|in a dry spring wind]',
      'A fire that began in [the bakehouse|a drying barn|the smithy|an inn] took {at} from one end to the other; the only thing left standing was [the chimney of the inn|the well house|one apple tree|a gate]',
      '{number} houses of {at} burned, and [the people of {near} brought bread and straw|{near} sent buckets, the day after|the people slept in the temple until harvest]',
      'Lightning struck [the granary|the tallest house|a haystack] at {at}, and the street beside it burned down',
      'Fire ran along the roofs of {at} faster than a boy could along the street, and [the brook stopped it|stopped at the house of a widow, who never said why]',
    ],
    because: ['its roofs were thatch and stood wall to wall', 'there had been no rain for nine weeks', 'a candle had been left burning for somebody who was late', 'sparks had blown over from the charcoal pits'],
  },
  {
    key: 'flood', kind: 'town-struck', weight: 1.3, asks: { river: true, dwelling: 'above' }, harm: 0.06, again: 240,
    tells: [
      '[The river|{river}] came into {at} by night and stood [knee deep in the temple|up to the window sills] for a week',
      'The spring flood took the lower houses of {at}; a cradle was found two days downstream, and the child in it was well',
      '{at} woke on an island, and [ferried its cows in pairs|stayed one for a month|ate eels]',
      'The [bridge|mill|washing place] of {at} went by [in one piece|on its side|with somebody on it] when the water rose',
      'Brown water took {number} houses of {at} and left a field of gravel where the gardens had been',
    ],
    because: ['snow had lain late in the hills and then gone in three days', 'the woods upstream had been felled', 'an ice jam had broken above the town'],
  },
  {
    key: 'storm', kind: 'town-struck', weight: 1.3, asks: { coast: true, dwelling: 'above' }, harm: 0.05, again: 260,
    tells: ['The sea came over the bar at {at} and took [the net sheds|the lowest street|eleven boats and the slip they lay on]', 'All the boats of {at} were out when the wind turned, and [two|five|none of the first seven] came back'],
    because: ['the swallows had left early, and nobody had asked why', 'they had cut the dune grass for their roofs', 'the shoals had come in late, and the boats stayed out for them'],
  },
  {
    key: 'slide', kind: 'town-struck', weight: 1.3, asks: { steep: true, dwelling: 'above' }, harm: 0.06,
    tells: ['The hill above {at} came down after a wet week and stopped at the [temple steps|mill|last house but one]', 'Snow slid onto {at} in the night; they dug for four days and got out [thirty|sixty] alive and the innkeeper’s dog'],
    because: ['goats had stripped the slope', 'the pines above it had been cut for ships', 'it had rained for forty days'],
  },
  {
    key: 'shaking', kind: 'town-struck', weight: 2.2, most: 110, asks: { shakes: true }, harm: 0.07, again: 300,
    tells: ['The ground shook under {at} while everybody was at supper, and the wells ran [warm|dry|white] for a month', 'The earth moved at {at}, and since then the street has a step in it that was not there before'],
    because: ['the ground there is never quite still'],
  },
  {
    key: 'murrain', kind: 'town-struck', weight: 0.9, harm: 0.03, again: 200,
    tells: [
      'The [cattle|oxen|draft horses] of {at} died [in one month|within a week of each other], and the people drew the plows themselves',
      'A sickness took the [sheep|cattle|pigs|goats] of {at}; the first animal to stay well was carried round the fields and never slaughtered',
      '{at} lost [half|two in three|all but nine] of its [cows|sheep|oxen] and ate [cabbage|turnips|the rest] that winter',
      'The shepherds of {at} drove what was left of the flocks up to the high pastures and stayed there with them until the snow',
      'The people of {at} burned {number} [sheds|carts of hay|barns] to be rid of a sickness of cattle, and it went on to {near}',
    ],
    because: ['a drover had sold them a sick cow cheaply', 'the summer had been wet, and the hay was black'],
  },
  {
    key: 'wolves', kind: 'town-struck', weight: 0.9, most: 90, asks: { wood: true, people: [0, 600] }, again: 240,
    tells: ['Wolves came into the street of {at} [three nights running|at noon], and the town slept in its temple until the thaw'],
    because: ['the winter had driven the deer out of the hills', 'the woods had been hunted empty'],
  },
  {
    key: 'rye', kind: 'town-struck', weight: 0.7, most: 12, asks: { dwelling: 'above' }, harm: 0.02,
    tells: ['For a week in summer the people of {at} saw things that were not there; [two of them could not stop dancing|they remember it as the best week of their lives]', 'The bread of {at} went bad in a way nobody could taste, and half of the town walked into the river to put out fires that were not burning'],
    because: ['there had been black grains in the rye'],
  },
  {
    key: 'locusts', kind: 'town-struck', weight: 1.4, most: 110, asks: { dry: true, dwelling: 'above' }, harm: 0.04, again: 260,
    tells: ['Locusts ate the fields of {at} down to the ground, and then [the washing|the thatch|the leather of the harness]'],
    because: ['the rains had come twice that year'],
  },
  {
    key: 'raiders', kind: 'town-struck', weight: 1.2, most: 110, asks: { coast: true, from: 0.1 }, harm: 0.08, again: 260,
    tells: ['Ships nobody knew put in at {at} at dawn, and were gone by noon with [the silver of the temple|every sheep on the common|forty of its young people]', 'Raiders came to {at} from the sea and found [the houses empty and the soup still warm|only one old man, who gave them the wrong way to the silver]'],
    because: ['it was rich, and the nearest garrison was days away', 'a fisher had bragged in a foreign port'],
  },
  {
    key: 'robbers', kind: 'town-struck', weight: 0.8, most: 70, asks: { people: [100, 1500] }, again: 260,
    tells: ['Robbers held {at} for a whole winter and [mended the roofs before they left|kept better order than the bailiff|ate everything but the seed corn]'],
    because: ['soldiers who had not been paid had taken to the woods', 'there was nobody left to call for help'],
  },
  {
    key: 'bad air', kind: 'town-struck', weight: 1.6, most: 70, asks: { dwelling: 'hall' }, harm: 0.05, again: 300,
    tells: ['Bad air put out the lamps in the low halls of {at}, one after another, and those who carried them', 'A gallery under {at} came down with [nine|fourteen] miners behind it; they were heard knocking for six days, and on the seventh they were out'],
    because: ['they had followed the vein past the last shaft'],
  },
  {
    key: 'plow roof', kind: 'town-struck', weight: 1.6, most: 22, asks: { dwelling: 'bank' }, again: 260,
    tells: ['A plow horse came through the roof of {at} and into somebody’s supper; both sides paid for the damage', 'Badgers dug into {at} from the far side, and [the two sides agreed on a door|it took a winter to get them to leave]'],
    because: ['the hill above them had been plowed too deep', 'they had dug wider than they had told anybody'],
  },

  // ---- What the great events are like from below ----
  {
    key: 'barns', kind: 'town-struck', weight: 4, echo: ['battle', 'conquest', 'siege', 'war-begins'], harm: 0.05, again: 90,
    tells: [
      'Soldiers slept in the barns of {at} for [a month|a winter] and left nothing in them, not even the doors',
      'The army took the horses of {at} and paid in [paper|promises|a coin nobody would change]',
      '{at} fed one army in spring and the other in autumn, and was fined by both',
    ],
  },
  {
    key: 'wounded', kind: 'town-tale', weight: 3, most: 90, echo: ['battle', 'siege'], again: 200,
    tells: [
      'The wounded of both sides lay in one barn at {at}, and nobody there would say which were whose',
      '{at} buried the dead of the battle, and [half of the graves have no name|put a jug of beer in each grave|kept the boots]',
      'A captain left for dead was nursed at {at} all winter by the woman whose cow his men had eaten',
    ],
  },
  {
    key: 'signposts', kind: 'town-tale', weight: 2, most: 26, echo: ['battle', 'war-begins', 'siege'], again: 200,
    tells: ['{at} turned its signposts round, and an army spent three days in the marsh', '{at} hid [its bell in the pond|its cattle in a quarry|its young men under the temple floor] until the soldiers had gone by'],
  },
  {
    key: 'captain pays', kind: 'town-raises', weight: 4, most: 14, after: { wounded: 'a wounded captain had been nursed there' }, within: [6, 40],
    tells: ['A stranger with a limp paid for a new [barn|bell|roof on the temple] at {at}, and would not say why'],
  },
  {
    key: 'pit', kind: 'town-struck', weight: 4, echo: ['plague'], again: 120,
    tells: [
      '{at} shut its gates from the inside when the sickness came, so that nobody could carry it on to {near}; [a third|half] of them died, and {near} lived',
      '{at} buried its dead of the sickness in one trench and planted [thorn|yew|roses] on it, and nobody has dug there since',
      'There were not enough people left at {at} to ring the bell and bury the dead at once, so they stopped ringing the bell',
    ],
  },
  {
    key: 'near thanks', kind: 'town-raises', weight: 6, most: 50, after: { pit: 'it had kept the sickness behind its own gates' }, within: [5, 60],
    tells: ['{near} sends {at} a cartload of [bread|candles|apples] every year, and has done so since the sickness'],
  },
  {
    key: 'seed corn', kind: 'town-struck', weight: 3.4, echo: ['famine', 'drought', 'cold-years', 'eruption'], again: 90,
    tells: [
      'The people of {at} ate their seed corn in the hungry year, and had to beg for more at {near}',
      '{at} baked bread out of [bark|bracken|acorns] that winter, and there is still a loaf of it on the temple wall',
      '{at} sent its children away to kin who had food, and [nearly all|not all] came home',
    ],
  },
  {
    key: 'debt', kind: 'town-quarrel', weight: 4, after: { 'seed corn': 'it had borrowed seed there in the hungry year' }, within: [2, 40],
    tells: ['{near} asked {at} for its seed corn back, with interest, and was given [a sack of stones|exactly what it had lent, grain for grain]'],
  },
  {
    key: 'ash', kind: 'town-struck', weight: 4, most: 60, echo: ['eruption'],
    tells: ['The people of {at} shoveled ash off their roofs for a month, and the fields grew nothing for three years and then more than ever before', 'It was dark at noon at {at}, and [the hens went to roost|people forgave each other their debts, and were sorry afterward]'],
  },
  {
    key: 'turned', kind: 'town-tale', weight: 4, most: 50, echo: ['corruption', 'shard-fall'], again: 200, matters: 0.05,
    tells: ['After the shard broke out, [the milk of {at} would not sour|no two shadows at {at} fell the same way|the dead of {at} were buried face down, to be safe]', '{at} would not say what came to its wells that year; it dug new ones and filled in the old'],
  },
  {
    key: 'own law', kind: 'town-raises', weight: 4, most: 260, echo: ['realm-falls'], asks: { people: [200] },
    tells: [
      'With {realm} gone, {at} lived by its own law for a generation, and [remembers it as the good years|wrote it on the temple door]',
      'The garrison of {at} was never told that its realm had fallen; it married into the town and kept the watch',
      'The people of {at} burned the tax rolls of the fallen realm, and then could not prove who owned what',
      '{at} took down the arms of {realm} from its gate, [turned the board over and painted a pig on it|and put them up again whenever a stranger came]',
      'The last judge {realm} had sent to {at} went on holding court there, unpaid, until [{number} years later|there was nobody left to judge]',
      'The coins of {realm} went on being taken at {at} for [{number}|forty] years, by weight',
    ],
  },
  {
    key: 'no owner', kind: 'town-quarrel', weight: 4, most: 16, after: { 'own law': 'nobody could prove any more who owned what' }, within: [3, 50],
    tells: ['Two families of {at} plowed the same field for a whole generation, one by day and one by night'],
  },
  {
    key: 'refugees', kind: 'town-tale', weight: 3, most: 90, echo: ['settlement-sacked', 'realm-falls', 'conquest'], again: 200,
    tells: ['Carts of people from the burned country came to {at}, and it [took them in|took in every second cart|made them camp on the common for a year, and then married them]'],
  },
  {
    key: 'refugee street', kind: 'town-raises', weight: 4, after: { refugees: 'those who had fled there had stayed' }, within: [20, 160],
    tells: ['There is a street at {at} where people say a different word for bread; that is where those who fled had settled'],
  },
  {
    key: 'measured', kind: 'town-struck', weight: 2.2, since: 'lord',
    tells: [
      'The new lords measured the fields of {at} with a longer rod, and so every field was smaller than it had been',
      '{at} swore to {lord} with one hand on the book and the other behind its back',
      'The bailiff of {realm} moved into the best house at {at}, whose owners moved into the barn and [spat in the soup|waited]',
    ],
  },
  {
    key: 'tax riot', kind: 'town-quarrel', weight: 5, after: { measured: 'its fields had been measured by strangers' }, within: [2, 60], matters: 0.06,
    tells: ['{at} threw the bailiff of {realm} [into the millpond|out of a window, onto a dung heap|into the well, and pulled him out when he promised]', 'The women of {at} sat down in the road before the tax carts of {realm} and stayed there for nine days'],
  },
  {
    key: 'fined', kind: 'town-struck', weight: 5, after: { 'tax riot': 'it had laid hands on the lord’s man' }, within: [1, 5],
    tells: ['{lord} took the bell of {at} away for what it had done, and [the town rang a plowshare instead|gave it back when he wanted soldiers]', '{at} was fined [a horse from every house|its woods|ten years of its market]'],
  },
  {
    key: 'good lord', kind: 'town-raises', weight: 1.4, most: 120, since: 'lord',
    tells: ['{lord} came to {at} in person, forgave it [a year’s dues|its old debts], and [slept badly there|asked what it needed, and it could not agree]', '{at} opened its gate to {realm} before anybody had asked, and kept its rights for it'],
  },
  {
    key: 'old rights', kind: 'town-quarrel', weight: 4, after: { 'good lord': 'its rights had been promised to it' }, within: [20, 160],
    tells: ['{at} read its old rights aloud in the market before the men of {realm}, who [laughed|asked for a copy|had never heard of them], and was left alone'],
  },

  // ---- How they get over it ----
  {
    key: 'rebuilt', kind: 'town-mends', weight: 6, within: [1, 14],
    after: { fire: 'it had burned', flood: 'the water had taken its lower houses', slide: 'the hill had come down on it', storm: 'the sea had taken its lower street', shaking: 'the ground had thrown down its walls', 'mill flood': 'the dam had gone' },
    tells: [
      '{at} built itself up again [in stone this time|with wider streets|in the same places, to the hand]',
      '{at} was built again, a bowshot farther [up the slope|from the water|toward the morning]',
      'Every house of {at} was up again within two summers; {near} had sent [timber|carpenters|nails, by weight]',
      '{at} built its houses again and could not agree where the street had been, which is why it bends',
    ],
  },
  {
    key: 'watch', kind: 'town-raises', weight: 3, after: { fire: 'it had burned once', 'books burn': 'its books had burned' }, within: [1, 40],
    tells: ['{at} has kept a fire watch since then: one person walks the streets all night, [calling the hours|with a horn and a wet broom]'],
  },
  {
    key: 'bucket day', kind: 'town-tale', weight: 3, after: { fire: 'it had burned on that day', flood: 'the water had come on that day', slide: 'the hill had come down on that day', storm: 'the boats had been lost on that day' }, within: [1, 40],
    tells: ['No fire is lit at {at} on the day it happened, and the town eats cold food in the street, together', '{at} rings its bell once for each of the lost, every year, and [children learn to count by it|stops the mill while it rings]'],
  },
  {
    key: 'blame', kind: 'town-quarrel', weight: 2.4, after: { fire: 'it had burned, and somebody must have done it', murrain: 'its cattle had died, and it wanted somebody to blame', rye: 'the town had seen things, and wanted to know why', wolves: 'the wolves had come, and it wanted somebody to blame' }, within: [1, 5],
    tells: ['{at} drove out [a tinker|the baker’s whole family|an old couple who kept to themselves] for it; [years later it learned that it had been wrong|the well has been called after them ever since]'],
  },
  {
    key: 'sorry', kind: 'town-mends', weight: 6, after: { blame: 'it had driven out people who had done nothing' }, within: [12, 70],
    tells: ['{at} set a place at its feast for those it had driven out, and one year [somebody came and sat down in it|a grandchild of theirs came]'],
  },
  {
    key: 'wolf stone', kind: 'town-raises', weight: 3, after: { wolves: 'the wolves had come into its street' }, within: [1, 30],
    tells: ['{at} dug a wolf pit so well that it caught [the priest|two bailiffs|the hunter who had dug it] first'],
  },
  {
    key: 'raiders again', kind: 'town-mends', weight: 3, after: { raiders: 'raiders had come once, and it had learned' }, within: [4, 50],
    tells: ['The raiders came back to {at}, and this time the town was [on the cliff with stones|waiting in the reeds|drunk, and won all the same]'],
  },
  {
    key: 'stolen return', kind: 'town-tale', weight: 3, after: { raiders: 'raiders had carried off its young people' }, within: [15, 45],
    tells: ['A woman stepped off a foreign ship at {at} and asked in a child’s words for her mother; she had been taken from there as a girl'],
  },

  // ---- Quarrels with the next town ----
  {
    key: 'meadow', kind: 'town-quarrel', weight: 1.7, most: 320, again: 700,
    tells: [
      '{at} and {near} both cut the hay of the same meadow, and [came home with a broken arm each|met there with scythes]',
      'The boundary stone between {at} and {near} was found to have moved in the night, [forty steps|and moved back the next]',
      '{near} dammed the stream above {at}, and {at} sent somebody up with a pickax',
      'A pig of {near} ate the turnips of {at}, and {at} ate the pig',
    ],
    because: ['nobody had ever written down whose it was', 'both had it from their grandfathers', 'the summer had been dry, and there was not enough for two'],
  },
  {
    key: 'hay', kind: 'town-quarrel', weight: 6, after: { meadow: 'they had quarreled over the boundary', debt: 'they had quarreled over the seed corn', bell: 'they had quarreled over the bell' }, within: [1, 12],
    tells: ['Somebody burned the hay of {at}, and {at} did not ask who; it burned the hay of {near}', 'The young men of {at} and {near} met on the bridge between them, and nobody could cross it for a day', 'No one from {near} could buy bread at {at} that year, nor at {near} anybody from {at}'],
  },
  {
    key: 'feud wedding', kind: 'town-quarrel', weight: 3, after: { hay: 'there was bad blood between the two' }, within: [2, 30], matters: 0.05,
    tells: ['A man of {at} was killed at a wedding in {near}, and for forty years the two towns buried somebody of the other’s each spring'],
  },
  {
    key: 'feud ends', kind: 'town-mends', weight: 5, after: { hay: 'the two had burned each other’s hay', 'feud wedding': 'they had buried enough' }, within: [6, 90],
    tells: [
      'The judge gave the land that {at} and {near} had fought over to neither of them, and it is the best wood in the country now',
      'A girl of {at} married a boy of {near} before either town knew, and the quarrel ended for lack of people who would go on with it',
      '{at} and {near} let a wrestling match decide it; [{at} lost, and says that he slipped|it was a draw, and they hold it again each year]',
    ],
  },
  {
    key: 'match', kind: 'town-tale', weight: 3, after: { 'feud ends': 'their quarrel had ended in a match' }, within: [20, 260],
    tells: ['The match between {at} and {near} went on through the night, with no rule that anyone could remember, and [a barn was lost|the prize, a dried eel, went to {near}]'],
  },
  {
    key: 'bell', kind: 'town-quarrel', weight: 0.8, most: 24, asks: { people: [200] },
    tells: ['{at} hung a bell so loud that {near} set its day by it, and complained'],
    because: ['{near} had bought one first'],
  },

  // ---- People who are remembered there ----
  {
    key: 'child', kind: 'town-tale', weight: 0.9, most: 260, child: 'goes', again: 500,
    tells: [
      '{child}, a [tanner|ferryman|goatherd|midwife]’s child of {at}, left home with one shoe and a loaf',
      '{child} was sent home from every trade there was at {at}, and went to look for another',
      '{child} of {at} had never spoken a word until {she} was seven, and then asked the way to the next town',
    ],
    because: ['there were nine of them at home and food for six', 'somebody had passed through who could do what nobody there could', 'the town was small, and {she} was not'],
  },
  {
    key: 'child returns', kind: 'town-tale', weight: 9, child: 'returns', after: { child: '{child} had gone out from there' }, within: [14, 45], matters: 0.07,
    tells: [
      '{child} came home to {at} [the best harper in three realms|with a map of coasts nobody had seen|a healer whom kings had sent for], and was asked to [mend the fence|sing something cheerful|pay for a broken window]',
      '{child} built the arch over the gate of {at}, the [first|widest] of its kind there, and stood under it when the props came out',
      '{child} came back to {at} with forty followers and a new prayer; [half the town knelt|{her} aunt told {object} to come in and eat|the town let {object} speak, and then got on with the harvest]',
    ],
  },
  {
    key: 'child dies', kind: 'town-tale', weight: 9, child: 'dies', after: { 'child returns': '{child} had come home' }, within: [2, 40],
    tells: ['{child} died at {at}, and more people walked behind the coffin than lived there', '{child} was buried at {at}, and [three other towns|{near}] claim to have the grave'],
  },
  {
    key: 'pilgrims', kind: 'town-raises', weight: 4, after: { 'child dies': 'a grave there was known far away' }, within: [10, 200], matters: 0.05,
    tells: ['People began to walk to the grave at {at}, and the town began to sell them [ribbons|small clay birds|water]'],
  },

  // ---- Customs and strange things ----
  {
    key: 'feast', kind: 'town-tale', weight: 1, most: 80, again: 900,
    tells: [
      '{at} kept {feast} for the first time with a guest from every town of {folk}, and ran out of [beer|benches|bread] by noon',
      'At {feast} the people of {at} chose the poorest among them king for a day; he [abolished washing days|pardoned the hangman|asked for boots], and it stood',
      'A stranger came to {at} for {feast}, ate for four, sang until morning, and left a gold ring in the bread',
    ],
    because: ['{folk} keep {feast} wherever they live', 'there had been a good harvest for once'],
  },
  {
    key: 'against', kind: 'town-tale', weight: 0.9, most: 70, again: 900,
    tells: ['{at} caught a family that did not {against}, and [made them do it twice|let it be, and waited to see what would happen]', 'A traveler asked at {at} why {folk} {against}; [nobody could say|he was told, and slept badly]'],
    because: ['{folk} have feared {fears} since their first years'],
  },
  {
    key: 'whale', kind: 'town-tale', weight: 0.9, most: 14, asks: { coast: true },
    tells: ['A whale came ashore at {at}, and the town lived on it all winter and [smelled of it until summer|built a gate of its jaws]'],
    because: ['the tide had gone out farther than anyone had seen'],
  },
  {
    key: 'miracle', kind: 'town-tale', weight: 0.8, most: 18, matters: 0.05,
    tells: ['A blind woman washed her face at the spring of {at} and [counted the birds on the roof|told her husband that she had expected someone taller]', 'It is said that the stone in the temple of {at} was warm to the hand all one winter'],
    because: ['nobody at {at} has ever agreed on what it was'],
  },
  {
    key: 'pilgrim trade', kind: 'town-raises', weight: 3, after: { miracle: 'the sick had begun to come there' }, within: [5, 90],
    tells: ['The sick walked to {at} from [ten days away|other realms]; it built them a long house, and the crutches hang in it still'],
  },
  {
    key: 'spring dry', kind: 'town-struck', weight: 2, after: { 'pilgrim trade': 'the town had sold more of the water than there was' }, within: [40, 400],
    tells: ['The holy spring of {at} ran dry, and the town [filled it by night with buckets|said so, to general surprise]'],
  },
  {
    key: 'bear', kind: 'town-tale', weight: 0.6, most: 5, asks: { wood: true },
    tells: ['A bear went to sleep in the temple of {at} in autumn, and the town prayed outside until spring'],
    because: ['somebody had left the door open after the harvest feast'],
  },
  {
    key: 'long wedding', kind: 'town-tale', weight: 0.6, most: 8,
    tells: ['A wedding at {at} lasted eleven days, because it was snowing, and [four more came of it|the bride’s father had to sell his cow]'],
    because: ['the pass had closed behind the guests'],
  },
  {
    key: 'two moons', kind: 'town-tale', weight: 0.5, most: 8,
    tells: ['The people of {at} saw a light go over from [north to south|west to east] without a sound, and [all the dogs lay down|wrote down the hour of it]', 'Two winters running, nobody was born at {at} and nobody died'],
    because: ['nobody has ever explained it'],
  },
  {
    key: 'old coin', kind: 'town-tale', weight: 0.9, most: 26,
    tells: ['A plow at {at} turned up a pot of coins with a face on them that nobody knew, and [the town paid its dues with them for three years|the finder never told, and roofed his barn with slate]'],
    because: ['people had lived there before anyone remembers'],
  },
  {
    key: 'wager', kind: 'town-tale', weight: 0.6, most: 14, asks: { people: [80] },
    tells: ['The innkeeper of {at} lost the inn at dice to a [priest|girl of nine|horse dealer], who kept it better', '{at} bet {near} its bell that it could build a barn in a day, and the barn is still standing'],
    because: ['it had rained for a month, and there was nothing else to do'],
  },
  {
    key: 'spared', kind: 'town-mends', weight: 1.4, most: 40, echo: ['plague', 'battle', 'famine'], again: 300,
    tells: ['It went by {at}, and nobody there knew why; [they have left one field unsown ever since, as thanks|they do not like to be asked about it]'],
  },

  // ---- What any town may come to ----
  {
    key: 'guild', kind: 'town-raises', weight: 1.6, asks: { people: [220] }, again: 500,
    tells: [
      'The {trades} of {at} formed a guild, [and a stranger with their tools was sent home without them|and would not say what it was for|with a chest that took three keys to open]',
      'The {trades} and the {rivals} of {at} fell out over [a street|a bell|who walks first in the procession], and each built a hall of its own',
      'The {trades} of {at} put down their tools for {number} days, and got [a shorter day|a copper more|a new well]',
      '{at} forbade its {trades} to work [inside the gate|after dark|on feast days], and they moved to the other bank and did better',
    ],
    because: ['there were {number} of them by then', 'the {trades} of {near} had one', 'work had been bought from outside the town', 'the smell had been spoken of'],
  },
  {
    key: 'known for', kind: 'town-raises', weight: 1.8, again: 600,
    tells: [
      '{at} became known for its {goods}, which were sold at markets where nobody could say where {at} was',
      '{at} began to live by {goods}; before that it had lived by what it could grow',
      'It was at {at} that {goods} were first marked with the maker’s sign, after {near} had sold bad ones under its name',
      'A {maker} came to {at} for one night and stayed for good; the {goods} of the place are [her|his] doing',
    ],
    because: ['a {maker} from far off had married there', 'the soil was too thin to live by', 'the winters are long there, and hands get restless', '{near} paid well for them'],
  },
  {
    key: 'known no more', kind: 'town-struck', weight: 1, harm: 0.04, after: { 'known for': 'it had lived by one thing' }, within: [50, 500],
    tells: ['Nobody wanted the {goods} of {at} any longer, and the {makers} went back to digging', 'Better {goods} came up the road from {near}, at half the price of those of {at}', 'The last {maker} of {at} had no apprentice'],
  },
  {
    key: 'crop', kind: 'town-raises', weight: 1.3, asks: { dwelling: 'above' }, again: 600,
    tells: [
      '{at} sowed {crop} for the first time, [on the worst field it had|against the advice of everybody over fifty|from one hatful of seed]',
      '{at} drained the wet end of its fields and got {number} more loads of {crop} that year',
      'The people of {at} cleared the slope behind the town, {number} strips of it, and drew lots for them',
    ],
    because: ['the old seed had failed twice', 'there were more mouths than the year before', 'a peddler had paid with a bag of seed', 'the common had been grazed bare'],
  },
  {
    key: 'case', kind: 'town-quarrel', weight: 1.4, again: 500,
    tells: [
      'Two households of {at} both claimed one {beast}; the judge let it loose in the street, and it went home with [the poorer one|neither]',
      'A {trade} of {at} was tried for [watering the beer|moving a fence|calling the judge by {number} wrong names], and fined a {beast}',
      'The will of a {trade} of {at} left everything to a {beast}, and it took {number} years to settle',
      'A judge at {at} was found to have sold the same field to {number} people, and was [made to plow it|put in charge of the drains]',
    ],
    because: ['neither had ever put anything in writing', 'it had been a long winter', 'the last judge had been paid in ale'],
  },
  {
    key: 'case told', kind: 'town-tale', weight: 1.4, after: { case: 'nobody there had let the matter rest' }, within: [15, 160],
    tells: ['{at} plays the case of the {beast} every winter, with masks, and [the family still leaves the room|the judge is played by the {beast}]'],
  },
  {
    key: 'hands', kind: 'town-raises', weight: 1.1, asks: { people: [120] }, again: 700,
    tells: [
      '{at} elected its first council, {number} households with one vote each, and the first thing it settled was [the width of the street|who feeds the bull|the price of bread]',
      'The council of {at} moved out of the inn and into a house of its own, and [drank less|decided less|met twice as often]',
      'The women of {at} took over the [council|market|night watch] for {number} years, and [the roofs were mended|the accounts agreed|nobody asked for it back]',
      '{at} gave every household a turn at the keys of the granary, a week each, and has done so ever since',
      '{at} wrote its rules on the wall of the [bakehouse|temple|bath], [nine of them|as many as there was wall for]',
      'The elders of {at} were asked to go home, politely, and a council of [drawn lots|craft masters|widows] sat down in their chairs',
    ],
    because: ['its elders had died in one winter', 'nobody had paid the shepherd for {number} years', 'half of its men were away with the herds'],
  },
  {
    key: 'yard', kind: 'town-raises', weight: 1, again: 600,
    tells: [
      '{at} opened a new burial ground, and the first to lie in it was [the {trade} who had measured it out|a stranger|nobody anyone would lie beside]',
      '{at} moved its burial ground, and found {number} more graves than there were names',
    ],
    because: ['the old one was full to the wall', 'the old one had begun to slide toward the houses'],
  },
  {
    key: 'hard winter', kind: 'town-struck', weight: 1.1, asks: { cold: true }, harm: 0.03, again: 240,
    tells: ['The snow at {at} reached the eaves, and the people dug [streets|{number} tunnels] from door to door', 'It was so cold at {at} that [the ale froze in the jugs|birds fell out of the air], and three families slept to a hearth'],
    because: ['the wind had stayed in the north for {number} weeks'],
  },
  {
    key: 'drought there', kind: 'town-struck', weight: 1, asks: { dry: true }, harm: 0.03, again: 240,
    tells: ['No rain fell on {at} for {number} months, and [a cup of water cost a hen|the judge weighed the water himself]', '{at} walked [two|three|five] hours to the next water, and back, all summer'],
    because: ['the clouds had broken on the hills before it'],
  },
  {
    key: 'collapse', kind: 'town-struck', weight: 0.9, asks: { people: [250], dwelling: 'above' }, most: 120,
    tells: ['The [granary|council house|great barn] of {at} fell in on a feast day, [while everybody was dancing outside it|an hour after the last guest had left]'],
    because: ['its builder had been paid by the day', 'the beams were green when they were laid', '{number} jackdaws’ nests had been found in the walls, and nobody had asked what had been taken out for them'],
  },
  {
    key: 'rebuilt hall', kind: 'town-mends', weight: 3, after: { collapse: 'the old one had fallen in' }, within: [1, 12],
    tells: ['{at} built it again, twice as thick, and [nobody has danced in it since|made the builder sleep in it for a year]'],
  },
  {
    key: 'new street', kind: 'town-raises', weight: 1.4, asks: { people: [500] }, again: 500,
    tells: ['{at} laid out a new quarter with [straight streets|a square in the middle|room for {number} houses], and the {trades} moved into it', '{at} paved its market place with [river stones|old millstones|broken tiles set on edge]'],
    because: ['people had been building in the ditch', '{number} families had come in one year'],
  },
  {
    key: 'foreigners', kind: 'town-tale', weight: 1.1, asks: { people: [700] }, most: 130, again: 700,
    tells: ['{trades} from another realm were given a street of their own at {at}, [and a gate to lock it with|and taught the town to eat {crop}]'],
    because: ['nobody at {at} knew their craft', 'they had been driven out where they came from'],
  },
  {
    key: 'hero beast', kind: 'town-tale', weight: 0.7, most: 40,
    tells: ['A {beast} of {at} woke the town when [the river rose|a barn was burning|thieves came], and was never worked again', 'The oldest {beast} of {at} was buried with a stone of its own, and people leave {crop} there'],
    because: ['it had been tied where it could see the road'],
  },
]; // prettier-ignore

/** How a place of each kind was chosen, as the first cause of what the ground does to it in the end. */
export const CHOSEN: Readonly<Record<string, string>> = {
  hilltop: 'it had been built high, when there was something to fear below',
  'river bank': 'those who founded it had wanted the water at their doors',
  ford: 'those who founded it had wanted the water at their doors',
  cove: 'it had been founded where a boat could be pulled up',
  harbor: 'it had been founded for its harbor',
  'open ground': 'it had been founded where the ground was easiest to clear',
  'mountain hall': 'those who founded it had gone in where the rock was softest',
  'low hill': 'those who founded it had dug where the digging was easy',
  cave: 'it had begun in a cave, because the cave was there',
};

/**
 * How a place comes to its end, by the ending `peoples.ts` chose for it: the first sign, what its
 * people did about it, and only then the leaving.
 */
export interface Doom {
  omen: readonly string[];
  stand: readonly string[];
  /** How the first sign brought about the second, and an earlier tale that brought on the first. */
  so: string;
  after?: Readonly<Record<string, string>>;
}

export const DOOMS: Readonly<Record<string, Doom>> = {
  gone: {
    omen: ['The people of {at} stopped coming to market[ at {near}|, and said that they were busy|, one after the other]', 'A light was seen going round the houses of {at} every night that year, always the same way'],
    stand: ['A shepherd counted fewer lamps at {at} each week, and was told [to mind the sheep|that oil was dear]', '{at} asked its nearest neighbors for the loan of {number} carts and would not say what for'],
    so: 'something had been wrong there for a while',
  },
  cart: { omen: ['The first cart to try the new way up to {at} rolled back down and through the smith’s wall', 'A family of {at} moved down to the fields below the hill, and the others called them fools'], stand: ['{at} cut a road into its hillside, and [the first rain took it|carts still would not come up it in winter]'], so: 'the carts no longer came up to it' },
  'hill well': { omen: ['The well of {at} had to be let down by [two|three] more ropes that year'], stand: ['The people of {at} carried their water up from the valley, [two hundred steps|every morning], for as long as their knees allowed'], so: 'the water had sunk out of reach' },
  wind: { omen: ['The wind took the temple roof of {at} and set it down in {near}'], stand: ['{at} tied its roofs down with chains and stones'], so: 'the roofs had begun to go' },
  slide: { omen: ['A crack opened in the slope below {at}, wide enough to put an arm in'], stand: ['{at} drove oak piles into the slope below it and [planted willows|prayed]'], so: 'the slope had begun to move' },
  bed: { omen: ['[The river|{river}] began to cut a new bed on the far side of the meadows, away from {at}'], stand: ['{at} dug a channel to bring [the river|{river}] back, and the river filled it with sand'], so: 'the river was leaving it' },
  flood: { omen: ['The water stood in the streets of {at} at [the thaw|midsummer], higher than the old marks on the temple door'], stand: ['{at} raised its floors, and then its streets, and then its floors again'], so: 'the river had begun to come in', after: { mill: 'the mill dam had raised the stream' } },
  bank: { omen: ['[The river|{river}] took the first garden of {at}, and the week after that the wall round it'], stand: ['{at} faced its bank with [stone from its own temple yard|willow and clay], and the river went in behind it'], so: 'the river was eating its bank', after: { bridge: 'the bridge had turned the current against the bank' } },
  fever: { omen: ['The first child of {at} took the fever at haymaking, and by harvest there was one sick in every house'], stand: ['{at} burned juniper in the streets all summer and moved its beds upstairs'], so: 'the fever had come' },
  harbor: { omen: ['A ship that had called at {at} for years touched bottom at the quay'], stand: ['{at} dredged its harbor with oxen and rakes, [a spring tide at a time|and each winter the sand came back]'], so: 'the harbor was filling with sand', after: { mole: 'the harbor wall held the sand in' } },
  silt: { omen: ['Reeds came up in the cove of {at}, where boats had lain'], stand: ['{at} dragged its boats over the mud on rollers, a little farther each year'], so: 'the cove was filling' },
  surge: { omen: ['The sea came into the lowest houses of {at}, [and left a seal in one of them|for the first time that anybody knew of]'], stand: ['{at} built a bank against the sea, and the sea came round the end of it'], so: 'the sea had begun to come in', after: { storm: 'the sea had come over the bar once before' } },
  fish: { omen: ['The shoals passed {at} by that summer, and the summer after'], stand: ['The boats of {at} went out farther each year and [came back with less|did not all come back]'], so: 'the fish had gone' },
  keels: { omen: ['The first of the big ships looked into the cove of {at}, and turned away'], stand: ['{at} went out to the big ships in small boats, and was paid in small coin'], so: 'the ships had grown too large for it' },
  wells: { omen: ['Two of the wells of {at} gave mud'], stand: ['{at} locked its last good well and shared the water out by the cup'], so: 'the wells were failing' },
  soil: { omen: ['The fields of {at} gave back [three grains for one|hardly more than was sown]'], stand: ['{at} left every second field empty for a year, and then every second house'], so: 'the fields were tired', after: { 'seed corn': 'it had eaten its seed corn once and sown the worst of the rest' } },
  dust: { omen: ['A brown wind blew at {at} for nine days, and the topsoil went with it'], stand: ['{at} dug its fields out with shovels each spring'], so: 'the soil had begun to blow' },
  wet: { omen: ['The cellars of {at} filled that spring and did not drain'], stand: ['{at} laid [planks between its houses|brushwood under its streets], and the planks sank'], so: 'the ground was turning to marsh' },
  vein: { omen: ['The vein of {at} pinched down to the width of a finger'], stand: ['The miners of {at} cut three blind galleries looking for the vein again'], so: 'the vein was running out', after: { silver: 'it had been dug faster than anybody meant to' } },
  water: { omen: ['Water came up through the floor of the lowest hall of {at}'], stand: ['{at} carried its water out in leather buckets, in three shifts, day and night'], so: 'the water had begun to rise' },
  roof: { omen: ['Dust fell from the roof of the oldest hall of {at} at every footstep'], stand: ['{at} propped its oldest hall with whole pines, and people stopped sleeping there'], so: 'the roof had begun to move' },
  smoke: { omen: ['The smoke of {at} stayed under its roofs that winter'], stand: ['{at} cut a new shaft, and [struck loose rock|the mountain closed it in a year]'], so: 'its shafts were closing' },
  carts: { omen: ['The grain carts came up to {at} [half as often|a month late] that year'], stand: ['{at} terraced its slopes for barley, which ripened one year in three'], so: 'the grain had stopped coming' },
  slip: { omen: ['The bank over {at} sagged after the rains, and two doors would not open'], stand: ['{at} shored its bank with timber and dug [new doors on the dry side|round the wet place]'], so: 'the bank had begun to slip' },
  seep: { omen: ['Every bed at {at} was damp that spring'], stand: ['{at} lined its rooms with birch bark, and the water found the seams'], so: 'the water had found its way in' },
  plow: { omen: ['A plowshare came through the ceiling of {at}'], stand: ['{at} left gifts on the plowed field, and then thorns, and the field was plowed all the same'], so: 'the plows had come down to its roofs', after: { 'plow roof': 'a horse had come through the roof before that' } },
  roots: { omen: ['A root as thick as an arm came through the wall of {at}'], stand: ['{at} cut the roots each winter, and they came back each spring'], so: 'the wood had begun to come in' },
  fire: { omen: ['Fire took half of {at} in one dry night'], stand: ['{at} built up one street of what had burned, and lived in it'], so: 'half of it had burned', after: { fire: 'it had burned before, and had been built up in thatch again' } },
  wood: { omen: ['The last big tree within sight of {at} was cut, for a coffin'], stand: ['{at} burned dung, and then its own fences'], so: 'there was no more wood', after: { salt: 'the salt pans had eaten the woods', silver: 'the mines had eaten the woods', halls: 'its great hall had taken the last tall oaks' } },
  young: { omen: ['Nobody was married at {at} that year', 'The school bench at {at} had room on it for the first time'], stand: ['{at} offered a house and a cow to any couple who would come and live there, and [one couple came|the cow died of age]'], so: 'its young people had begun to leave' },
  road: { omen: ['The innkeeper of {at} shut up the stable'], stand: ['{at} set boys at the crossroads to call the carts in'], so: 'the carts had stopped coming by', after: { inn: 'it had lived by the road', market: 'it had lived by its market' } },
  port: { omen: ['The traders of {at} moved their stores down to {near}, for the time being'], stand: ['{at} lowered its tolls, and then gave them up'], so: 'its trade had begun to go to the ships' },
  mill: { omen: ['{at} began to carry its grain to the wheels at {near}'], stand: ['{at} built a windmill, and there was not enough wind'], so: 'its grain went elsewhere to be ground' },
  dues: { omen: ['Three families of {at} left by night before the dues of {realm} were collected'], stand: ['{at} sent somebody to {realm} to ask for a year without dues, who [came back with a new list|did not come back]'], so: 'its dues had begun to drive people out', after: { measured: 'its fields had been measured with a longer rod' } },
  shard: { omen: ['The bees of {at} left it, and then the storks'], stand: ['{at} moved its houses to the far side of the hill, away from what lay under the shard'], so: 'the ground had begun to turn', after: { turned: 'something had come to its wells before' } },
}; // prettier-ignore

/** Where nothing more could be done after all: how a place that was failing held on. */
export const SAVED: readonly string[] = [
  '{at} was given up by everybody but the people who lived there, and they stayed',
  'Those who had meant to leave {at} had packed their carts when [the news came that it was no better elsewhere|the first good year came]; they unpacked them',
];

/** Words a sentence may draw one of: `{number}`, `{trade}`. */
export const WORDS: Readonly<Record<string, readonly string[]>> = {
  number: ['three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'eleven', 'twelve', 'fourteen', 'sixteen', 'nineteen', 'twenty'],
  trade: ['tanner', 'cooper', 'smith', 'weaver', 'dyer', 'mason', 'potter', 'candle maker', 'saddler', 'rope maker', 'fuller', 'baker', 'brewer', 'hatter', 'cutler', 'basket maker', 'wheelwright', 'thatcher', 'carver', 'bell founder'],
  trades: ['tanners', 'coopers', 'smiths', 'weavers', 'dyers', 'masons', 'potters', 'candle makers', 'saddlers', 'rope makers', 'fullers', 'bakers', 'brewers', 'hatters', 'cutlers', 'basket makers', 'wheelwrights', 'carters', 'carvers', 'butchers'],
// maker : makers : what they make
  goods: ['cutler:cutlers:knives', 'cheese maker:cheese makers:cheeses', 'rope maker:rope makers:ropes', 'hatter:hatters:felt hats', 'saddler:saddlers:saddles', 'weaver:weavers:blankets', 'candle maker:candle makers:candles', 'cooper:coopers:barrels', 'smith:smiths:axes', 'carver:carvers:combs', 'smith:smiths:fish hooks', 'baker:bakers:honey cakes', 'glassblower:glassblowers:glass beads', 'shoemaker:shoemakers:boots', 'drum maker:drum makers:drums', 'sieve maker:sieve makers:sieves', 'butcher:butchers:smoked hams', 'needle maker:needle makers:needles', 'glover:glovers:gloves', 'bow maker:bow makers:bows', 'lamp maker:lamp makers:lamps', 'potter:potters:jugs', 'basket maker:basket makers:baskets', 'dyer:dyers:red cloth', 'joiner:joiners:chests'],
  crop: ['barley', 'flax', 'hops', 'lentils', 'oats', 'buckwheat', 'turnips', 'peas', 'millet', 'hemp', 'cabbages', 'beans'],
  beast: ['ox', 'mule', 'sow', 'goat', 'gander', 'mare', 'ram', 'heifer'],
}; // prettier-ignore
