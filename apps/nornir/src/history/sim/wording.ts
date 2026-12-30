/**
 * The many ways in which the commonest events are told (WP-3.17). A history has thousands of
 * foundings, leavings, successions and districts that came under a realm; each has its facts, and the
 * sentence round them is drawn here, never the one used last. `[a|b|c]` in a line is one of the three.
 */
import type { Rng } from '@nickelm/wanderglobe/core';
import type { Dwelling } from './land';
import type { PlaceKind } from '../snapshot/format';
import type { LivePerson, Sim } from './state';

/** One of each choice in a line. */
export const choose = (r: Rng, line: string): string =>
  line.replace(/\[([^\]]+)\]/g, (_, all: string) => r.pick(all.split('|')));

const lastOf = new WeakMap<Sim, Map<string, string[]>>();
/** A line of a list, none of the last few drawn from it, with its choices made. */
export function phrase(sim: Sim, key: string, lines: readonly string[]): string {
  const r = sim.rng('wording');
  let all = lastOf.get(sim);
  if (!all) lastOf.set(sim, (all = new Map()));
  let last = all.get(key);
  if (!last) all.set(key, (last = []));
  let line = r.pick(lines);
  for (let n = 0; n < 4 && last.includes(line); n++) line = r.pick(lines);
  last.push(line);
  if (last.length > lines.length / 2) last.shift();
  return choose(r, line);
}

const put = (line: string, words: Readonly<Record<string, string>>): string =>
  line.replace(/\{([a-z]+)\}/g, (_, key: string) => words[key]);

// ---- Foundings ----

const WHERE: Record<PlaceKind, readonly string[]> = {
  hilltop: ['on the hilltop', 'on a hill with a view of every road', 'where the hill is steep on three sides'],
  'river bank': ['on the river bank', 'where the river runs slow', 'on the dry side of the river'],
  cove: ['by the cove', 'at the head of the cove', 'where the boats could be pulled up'],
  'open ground': ['on open ground', 'where the soil was black', 'round a spring in the open', 'on a rise in the open fields', 'where two sheep paths crossed'],
  harbor: ['on a good harbor', 'behind the point, out of the wind', 'where a ship can lie in any weather'],
  ford: ['at the ford', 'where the river can be waded', 'by the stones of the crossing'],
  'mountain hall': ['in the mountain', 'behind a crack in the rock', 'where the mountain rang hollow'],
  'low hill': ['under a low hill', 'under the bank at the edge of the fields', 'beneath a hill where hares sit'],
  cave: ['in a cave', 'behind the mouth of a cave', 'where the cave is dry'],
}; // prettier-ignore
export const whereWords = (sim: Sim, kind: PlaceKind): string =>
  phrase(sim, `where ${kind}`, WHERE[kind]);

/** Who it was that founded a place, of the people `{folk}`. */
const FOUNDERS: Readonly<Record<Dwelling, readonly string[]>> = {
  above: [
    'The {folk}', '[Seven|Nine|Eleven|Fourteen] families of the {folk}', '[Two|Three|Four] brothers of the {folk}',
    'A widow of the {folk} and her [sons|daughters|six cows]', 'Shepherds of the {folk}', 'The younger children of the {folk}',
    'Two sisters of the {folk} who had quarreled with everybody else', 'A [smith|midwife|horse breeder] of the {folk} and those who trusted [her|him]',
    'Some of the {folk} who wanted no neighbors', 'A few households of the {folk}', 'Newly married couples of the {folk}, [five|eight] of them,',
    '[Hunters|Charcoal burners|Reed cutters|Drovers] of the {folk}',
  ],
  hall: ['The {folk}', 'Miners of the {folk}', 'A master of the {folk} and [nine|twelve|thirty] apprentices', '[Three|Five] clans of the {folk}', 'Stonecutters of the {folk}', 'The youngest sons and daughters of the {folk}'],
  bank: ['The {folk}', 'A family of the {folk}', '[Two|Three|Four] families of the {folk}', 'An old couple of the {folk}, with everything they owned on one sledge,', 'Cousins of the {folk}', 'A few of the {folk} who wanted a dry roof'],
}; // prettier-ignore
const FOUNDED: readonly string[] = [
  '{who} founded {at} {where}', '{who} founded {at} {where}', '{who} founded {at} {where}',
  '{who} built the first houses of {at} {where}', '{who} stopped {where} and called the place {at}',
  '{who} settled {where}, at what is {at} now',
]; // prettier-ignore
const CAME: readonly string[] = [
  '{who} came from {from} {into} and founded {at} {where}', '{who} came from {from} {into} and founded {at} {where}',
  '{who} left {from}, went {into} and stopped {where}, at what became {at}',
  '{who} set out from {from} {into}, and founded {at} {where}',
]; // prettier-ignore

export function foundingWords(
  sim: Sim,
  o: {
    folk: string;
    at: string;
    kind: PlaceKind;
    dwelling: Dwelling;
    from?: string;
    into?: string;
  },
): string {
  const who = put(phrase(sim, `founders ${o.dwelling}`, FOUNDERS[o.dwelling]), { folk: o.folk });
  const words = {
    who,
    at: o.at,
    where: whereWords(sim, o.kind),
    from: o.from ?? '',
    into: o.into ?? '',
  };
  return put(o.from ? phrase(sim, 'came', CAME) : phrase(sim, 'founded', FOUNDED), words);
}

/** What had filled a place up, so that some of its people founded another; `{at}` is the full one. */
const CROWDED: Readonly<Record<Dwelling, readonly string[]>> = {
  above: [
    '{at} had grown and its fields were far to walk', 'there was no land left at {at} for younger children',
    '{at} had grown, and its common would not feed another cow', 'the fields of {at} had been divided until a cart could not turn in them',
    '{at} had more mouths than it had plows for', 'the well of {at} was run dry every evening',
  ],
  hall: ['{at} had grown and its halls were full', '{at} had more hammers than it had rock face for', 'there was a waiting list for a room in {at}'],
  bank: ['{at} had grown and its hill had no room for another door', 'three families shared each hearth in {at}', '{at} had been heard from the road, and thought itself too large'],
}; // prettier-ignore
export const crowdedWords = (sim: Sim, dwelling: Dwelling, at: string): string =>
  put(phrase(sim, `crowded ${dwelling}`, CROWDED[dwelling]), { at });

// ---- Places left, and lived in again ----

const LEFT: Readonly<Record<Dwelling, readonly string[]>> = {
  above: [
    'The last families left {at}', 'The last [three|four|five|six] households of {at} loaded their carts', '{at} was left to the [jackdaws|nettles|wind]',
    'Nobody lit a fire at {at} that winter', 'Somebody locked the gate of {at} and took the key along', '{at} was empty by [the first snow|harvest|spring]',
    'The last to leave {at} [swept the floor first|took the door along|let the dogs loose]', 'The people of {at} carried the hearthstone out of their temple and left',
    'One old [man|woman] stayed at {at} when everybody else had gone, and then nobody did',
  ],
  hall: ['The last families left {at}', 'The last lamps of {at} were carried out through the gate', 'Those who were left at {at} shut the gate behind them and did not look back', 'The forges of {at} were let go cold'],
  bank: ['The last families left {at}', 'The last hearth of {at} was raked out', 'One spring no smoke came out of the hill at {at}', 'Those who were left at {at} went by night, with their pots tied up in cloth'],
}; // prettier-ignore
export const leftWords = (sim: Sim, dwelling: Dwelling, at: string, great: string): string =>
  great
    ? put(phrase(sim, 'left great', ['The last families left {at}, where {great} had once lived', '{at}, where {great} had once lived, had [nobody|a goatherd|nine people] in it that winter, and nobody the next', 'Grass grew in the streets of {at}, where {great} had once lived, and the last of them left']), { at, great }) // prettier-ignore
    : put(phrase(sim, `left ${dwelling}`, LEFT[dwelling]), { at });

/** A place found empty, and nobody to ask. */
export const goneWords = (sim: Sim, at: string): string =>
  put(phrase(sim, 'gone', ['One morning there was nobody at {at}: [the bread was in the ovens|the cows had not been milked|the tables were laid], and every door was shut', 'A tinker came to {at} and found it swept, locked and empty', 'The people of {at} were not at {at} any more when the snow melted, and no tracks led away from it']), { at }); // prettier-ignore

/** What is done to a place to live in it again: after generations, and after some years. */
const AGAIN: Readonly<Record<Dwelling, readonly [long: readonly string[], short: readonly string[]]>> = {
  above: [
    ['built on the old footings', 'cut the trees out of the streets', 'dug down to the old floors', 'followed the old walls', 'cleared the thorns from the well'],
    ['roofed the empty houses', 'mended the roofs', 'swept out the houses', 'hung new doors in the houses'],
  ],
  hall: [['cleared the fallen gate', 'dug through to the first hall', 'carried the rubble out', 'followed the old lamps in'], ['lit the fires in the dark halls', 'pumped out the lower halls', 'oiled the hinges of the gate']],
  bank: [['dug out the old rooms', 'found the old doors under the turf', 'propped the old roofs', 'followed a badger into the old rooms'], ['swept the empty rooms', 'turned the badgers out of the rooms', 'aired the rooms for a week']],
}; // prettier-ignore
export const againWords = (sim: Sim, dwelling: Dwelling, long: boolean): string =>
  phrase(sim, `again ${dwelling} ${long}`, AGAIN[dwelling][long ? 0 : 1]);

// ---- Realms ----

const JOINED: readonly string[] = [
  '{land} came under {realm}', '{land} sent {realm} [a sheaf of grain|a white horse|the key of its granary] and asked to belong to it',
  '{realm} set its boundary stones in {land}', 'A judge of {realm} held court in {land} for the first time',
  '{land} paid its first dues to {realm}, [in wool|in grain|under protest]', '{realm} built a guardhouse in {land}, and nobody tore it down',
  'An oath to {realm} was sworn in {land} by [the elders|everybody over twelve|a show of hands]', '{land} promised {realm} [twenty|forty|sixty] spears when it called, and to be left alone when it did not',
  '{realm} settled a quarrel in {land}, and stayed', 'The coin of {realm} was taken in {land}, and then its law',
  '{land} went on the map of {realm} in [red|green|a different hand], and heard of it a year later', '{realm} cleared the road to {land}, and its bailiff was the first to use it',
  'The elders of {land} ate at the table of {realm}, and went home as its [bailiffs|wardens|debtors]', '{realm} lent {land} seed corn in a bad year, and was not paid back in corn',
  'A weight stamped with the mark of {realm} came into use in {land}, and [nobody quarreled over flour|its tax came with it]', 'The seal of {land} was set beside that of {realm}, a good deal smaller',
]; // prettier-ignore
export const joinedWords = (sim: Sim, land: string, realm: string): string =>
  put(phrase(sim, 'joined', JOINED), { land, realm });
const NOBODY: readonly string[] = [
  'nobody else ruled there', 'the old chief there had left no heir', 'robbers had made its roads unsafe', 'its people already sold their grain there',
  'it wanted a judge who was nobody’s cousin', 'it had asked its other neighbors first', 'somebody there had married into the court',
]; // prettier-ignore
export const nobodyWords = (sim: Sim): string => phrase(sim, 'nobody', NOBODY);

const TRADE: readonly string[] = [
  '{a} and {b} opened their markets to each other: {gives} for {takes}', 'The first carts of {gives} went from {a} to {b} and came home with {takes}',
  '{a} and {b} agreed on one measure for {gives} and one for {takes}, [and hung both in the market|which took a year]', '{a} lifted its toll on the {takes} of {b}, and {b} its toll on the {gives} of {a}',
  'A merchant of {a} sold {gives} in {b} against the law; within a year it was the law, and {takes} came back the same way',
]; // prettier-ignore
export const tradeWords = (sim: Sim, words: { a: string; b: string; gives: string; takes: string }): string =>
  put(phrase(sim, 'trade', TRADE), words); // prettier-ignore

const TURNED: readonly string[] = [
  'The people of {land} took up the {faith}', 'The {faith} came to {land}, [with a teacher who had one book|with the drovers|by way of the mill]',
  '{land} turned to the {faith} [in one summer|a house at a time|after a long argument]', 'The first houses of the {faith} were built in {land}',
  'In {land} the old prayers were put away for those of the {faith}',
  'A preacher of the {faith} was [laughed at|pelted with turnips|listened to politely] in {land}, came back every spring, and was believed in the end',
  'The old feast days of {land} were kept, and given to the {faith}', 'The children of {land} learned the songs of the {faith} first, and their parents after them',
  'The temples of {land} were swept, painted and given to the {faith}', '{land} asked to be taught the {faith}, and got [an old woman and a bell|two novices|more teachers than it could feed]',
  'By then most graves in {land} were dug the way the {faith} digs them', '{land} went over to the {faith}, all but [one valley|the shepherds|the grandmothers]',
]; // prettier-ignore
export const turnedWords = (sim: Sim, land: string, faith: string): string =>
  put(phrase(sim, 'turned', TURNED), { land, faith });

// ---- Rulers ----

interface Reign {
  p: LivePerson;
  years: number;
  age: number;
  sex: 'f' | 'm';
}
/** What a ruler was remembered for at home, after a name and "who": only what fits the one who died. */
const REMEMBERED: readonly (readonly [line: string, when?: (x: Reign) => boolean])[] = [
  ['was happiest in the saddle', ({ p }) => p.martial > 0.7],
  ['had taught half the army to fence', ({ p }) => p.martial > 0.75],
  ['kept a sword over the bed and [never drew it|slept badly]', ({ p }) => p.martial > 0.55],
  ['had never worn armor but for the painter', ({ p }) => p.martial < 0.25],
  ['was sick at the sight of blood, and made peace for it', ({ p }) => p.martial < 0.2],
  ['had drawn the plans of the new granary with {their} own hand', ({ p }) => p.craft > 0.7],
  ['knew the price of everything in the market', ({ p }) => p.craft > 0.6],
  ['read every petition, and answered some of them', ({ p }) => p.craft > 0.55],
  ['could not write more than a name', ({ p }) => p.craft < 0.2],
  ['had left the ruling to [clerks|a cousin|whoever was awake]', ({ p }) => p.craft < 0.3],
  ['had fasted every ninth day', ({ p }) => p.piety > 0.7],
  ['spoke to the dead, and quoted them in council', ({ p }) => p.piety > 0.75],
  ['had laughed once in the temple and paid for a new roof', ({ p }) => p.piety < 0.35],
  ['had buried [two|three] heirs', ({ age, years }) => age > 66 && years > 25],
  ['had ruled since before most of the court was born', ({ years }) => years > 38],
  ['nobody living could remember coming to the throne', ({ years }) => years > 52],
  ['had hardly had time to have the coins changed', ({ years }) => years < 3],
  ['had only just learned the names of the council', ({ years }) => years < 2],
  ['had put on the crown at last with gray hair', ({ years, age }) => years < 6 && age > 55],
  ['kept bees'], ['had planted the lime trees along the road to the capital', ({ years }) => years > 15],
  ['slept in the afternoon and worked at night'], ['had a voice that carried across a river'], ['never forgot a [face|debt|dog]'],
  ['cheated at chess and [knew that everybody knew|always lost]'], ['kept [a tame crow|two wolfhounds|a goat] in the council chamber'],
  ['had never been heard to raise {their} voice'], ['paid {their} own debts, which was new', ({ years }) => years > 8],
  ['was feared at home and liked abroad', ({ years }) => years > 10], ['had given the kitchen its own seat in council', ({ years }) => years > 6],
  ['collected [maps|bells|clocks that did not go]'], ['wrote bad songs, which are still sung', ({ years }) => years > 12],
  ['had walked every road of the realm at least once', ({ years }) => years > 20], ['would not sit down to eat before the guard had eaten'],
  ['had [a wooden leg|one blue eye and one brown|a scar nobody asked about]'], ['had halved the dues and doubled the feasts', ({ years }) => years > 10],
  ['had made the wrong enemies early', ({ years }) => years < 12], ['trusted nobody but [a gardener|the old nurse|a deaf scribe]'],
]; // prettier-ignore

/** ", who kept bees," for a ruler who died; '' for one of whom only the years are told. */
export function rememberedWords(sim: Sim, p: LivePerson, years: number, age: number): string {
  const r = sim.rng('wording');
  if (r.chance(0.25) || age < 16) return '';
  const x: Reign = { p, years, age, sex: p.rec.sex };
  const lines = REMEMBERED.filter(([, when]) => !when || when(x)).map(([line]) => line);
  const line = phrase(sim, 'remembered', lines).replace('{their}', x.sex === 'f' ? 'her' : 'his');
  return line.startsWith('nobody living') ? `, whom ${line},` : `, who ${line},`;
}
