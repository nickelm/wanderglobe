/**
 * Aqueducts (WP-3.14): a town that has outgrown its wells has water brought from the hills. The
 * history says which town, on whose order, why, and what became of it; where the spring is and which
 * way the channel runs, the ground says (`writer/aqueducts.ts`), since the history knows the land
 * only to a few kilometers. An aqueduct changes nothing in the simulation but its own tale: all its
 * chance comes from a stream of its own, so the towns, realms and names are those there were without.
 */
import type { Rng } from '@nickelm/wanderglobe/core';
import type { Cause, EventKind } from '../record/types';
import { thousands } from '../chronicle/prose';
import { lives } from './persons';
import type { LiveSettlement, Sim } from './state';
import { choose } from './wording';

export const AQUEDUCT_TUNING = {
  /** The least people of a town that has one built, and how much the hills must rise near it (m, estimated). */
  people: 2600,
  rise: 70,
  /** The chance a year in such a town, by a river and away from one, and years a realm rests between two. */
  chance: [0.0016, 0.005],
  rest: 40,
  /** What a blow still remembered adds to the wish, and how long it is remembered (years). */
  blow: 5,
  remembered: 30,
  /** The chance that an army before the walls cuts it, and a year that it fails by itself. */
  cut: 0.5,
  fails: 0.0011,
  /** Years within which a town that still stands and holds so many mends it, and the chance a year. */
  mends: [3, 40],
  again: 0.05,
  keeps: 1200,
} as const;

export interface Aqueduct {
  settlement: number;
  region: number;
  culture: number;
  realm: number;
  person: number;
  year: number;
  /** The event that built it, and the last one that had it run. */
  built: number;
  event: number;
  /** When and by which event it stopped; it may run again. */
  left?: { year: number; event: number; why: 'war' | 'age' | 'town' };
}

interface Store {
  all: Aqueduct[];
  /** The events looked at so far. */
  seen: number;
  /** The last year a realm began one. */
  last: Map<number, number>;
  used: Map<string, Set<string>>;
}
const store = new WeakMap<Sim, Store>();
function of(sim: Sim): Store {
  let x = store.get(sim);
  if (!x) store.set(sim, (x = { all: [], seen: 0, last: new Map(), used: new Map() }));
  return x;
}
export const aqueductsOf = (sim: Sim): readonly Aqueduct[] => of(sim).all;

const BUILT = [
  '{lord} had water brought to {town} from the hills, over arches where the ground fell away',
  'After [six|nine|eleven] years of cutting and vaulting the water of a hill spring ran into {town}, and [the whole town stood there with buckets|{lord} drank the first cup|nobody could hear the speeches for it]',
  '{realm} paid for a channel from the hills to {town}, on arches the height of [four|six] houses',
  'The surveyors of {lord} had a cup of water run downhill all the way to {town}, and then the masons built what they had pegged out',
  '{town} was given water that nobody had to carry, and [three|five|seven] fountains to spill it',
  'Masons of {realm} finished the arches that carry a spring from the hills to {town}. [One had been paid by the arch and had proposed a longer way|Two of them had grown old on it|The last stone was set by a child on a shoulder]',
  'A spring in the hills was led to {town} [in stone|under slabs|in a channel a boy could crawl through], and the last of the way it went on arches',
  '{lord} asked for water at {town} within [three|five] years, and had it after [eight|ten|twelve]',
  'The people of {town} dug, the masons of {realm} vaulted, and by autumn a hill stream came in over the roofs',
  'Water from the hills reached {town}. The first of it was brown, and [the priests drank it anyway|a dog got it|it was thrown at the surveyor]',
  '{realm} brought the hills to {town}, as people said there: a channel of stone that never rises and never stops',
  'A row of arches went up outside {town} to carry water, and [swallows moved in before the water did|courting couples found the shade of it first|every child in town could say how many there were]',
  'At {town} they opened the sluice of the new aqueduct and waited. The water took [half a day|a night and a morning] to come down from the spring',
  'A channel was cut along the hillsides to {town}. Where a valley was in the way they built across it, because water does not climb',
  '{lord} was shown the plans for water at {town}, asked what the arches were for, and signed',
  'The aqueduct of {town} was finished, and the water carriers [moved to another town|became its keepers|sold their donkeys on the same day]',
  '[Forty|Sixty|A hundred] masons of {realm} left {town} with full purses, and behind them ran a river on legs',
  'The bath house, the tanners and the governor of {town} each got a pipe of the new water, and quarreled about whose was widest',
  'A spring that had belonged to [nobody|some goats|a hermit] was walled in and sent down to {town} for {lord}',
  'Water ran into {town} for the first time without anybody holding it',
]; // prettier-ignore
const FACTS = [
  '{town} had {people} people and [nine|fourteen|twenty] wells, and queues at all of them', 'the wells of {town} had begun to taste of the tanners', 'the water carriers of {town} had doubled their price',
  '{people} people drank from wells dug for [three|five] hundred', 'every summer the wells of {town} gave mud before they gave water', 'the bath house of {town} had been closed [two|three] summers running',
  'a bucket of water cost a loaf in {town}, and in August two',
  'the river side of {town} smelled, and people drank from it',
  '{town} had grown up the slope, and its wells had stayed at the bottom',
  'half the maids of {town} did nothing all day but carry water',
  'a well in {town} had fallen in with [a donkey|two men] in it',
  'the last fire in {town} had been fought with [milk|beer|sand]',
  '{town} had {people} people, and at night they stole each other’s water',
  'the town over the hill had fountains, and {town} had none',
  '{lord} had been given a cup of the well water of {town}, and had asked what it was',
  'each new well at {town} drew the old ones dry',
  'the doctors of {town} agreed about the wells, and about nothing else',
  'the horses of the garrison at {town} had to be watered an hour away',
  'the brewers of {town} had petitioned for it [four|seven] times',
]; // prettier-ignore
/** How a blow is told as the reason, by its kind. */
const BLOWS: Partial<Record<EventKind, readonly string[]>> = {
  drought: ['the wells of {town} had gone dry in the drought'],
  famine: ['a hungry year had shown {town} how little water it had'],
  plague: ['the sickness had begun round the wells of {town}'],
  siege: ['{town} had been besieged, and its wells had not been enough'],
}; // prettier-ignore
const CUT = [
  'The army before {town} broke [three|four|a dozen] arches of the aqueduct, and the fountains stopped the same evening', 'Soldiers pulled down a pier of the aqueduct of {town} with ropes and oxen. The town was thirsty by morning',
  'Before anything else the besiegers cut the water of {town}',
  'It took the army before {town} an hour to find the channel under the grass, and a minute to break it',
  'A shepherd showed the besiegers of {town} where the water ran',
  'The army at {town} drank from the aqueduct as long as it stayed, and knocked it down when it left',
  'Somebody in the army before {town} had once been a mason, and knew which stone to take out of the aqueduct',
  'Dead sheep were put in the channel above {town}, and then stones, and then the arches went too',
]; // prettier-ignore
const AGED = [
  'The aqueduct of {town} had leaked for a generation when [five|two|nine] of its arches came down in one night', 'Lime closed the channel of {town} to the width of a hand, and then altogether',
  'The keepers of the water at {town} had gone unpaid, and roots got into the channel. One spring it ran dry', 'The ground shifted under the aqueduct of {town}, no more than a hand, and that was enough',
  'Farmers had bored so many holes in the aqueduct of {town} that nothing was left for the town',
  'A flood took [two|three] piers of the aqueduct of {town}, and the water after that fell into the valley',
  'The spring that fed {town} moved, as springs do, and came out below the channel',
  'Frost split the arches of the aqueduct of {town} in a winter when nobody went out to look',
  'The water of {town} got less every year, and in the end a cat was seen walking down the channel',
  'One arch of the aqueduct of {town} fell on a [cart|cowshed|wedding], and the rest were left as they were',
  'The lead went from the aqueduct of {town} in a single summer. Several roofs there were new by autumn',
  'A tree had grown through the aqueduct of {town}; when a storm took the tree, it took the arch along',
  'The man who knew where the sluices were at {town} died without telling anybody',
  'The council of {town} voted the money for the aqueduct to [a statue|a banquet|its own salaries], and in spring the channel broke',
  '{town} let its aqueduct go: there were wells again, and fewer to drink from them',
]; // prettier-ignore
const MENDED = [
  '{lord} had the aqueduct of {town} mended, with [darker stone|brick|stones from an old temple] where the gap had been', 'The water came back to {town} after {years} years. The oldest [woman|man] there said that it had tasted better before',
  'The arches that had fallen at {town} were raised again, and a plate with the name of {lord} was put on them, larger than the old one',
  'After {years} years somebody at {town} followed the dry channel uphill, and found the water still coming out at the top',
  '{lord} sent masons to {town}. They found the gap no wider than a cart, and were angry on behalf of everybody who had carried a bucket since',
  'The water of the hills came back to {town}, {years} years late',
  'The aqueduct of {town} was mended by the children of those who had let it go',
]; // prettier-ignore

/** One of a list, none twice before all of them have been used, with its choices made. */
function line(sim: Sim, r: Rng, key: string, lines: readonly string[]): string {
  const { used } = of(sim);
  let gone = used.get(key);
  if (!gone || gone.size === lines.length) used.set(key, (gone = new Set()));
  const one = r.pick(lines.filter((l) => !gone.has(l)));
  gone.add(one);
  return choose(r, one);
}
const put = (text: string, words: Readonly<Record<string, string>>): string =>
  text.replace(/\{([a-z]+)\}/g, (_, key: string) => words[key]);
const upper = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** Every year: what is built, what breaks and what is mended. */
export function keepAqueducts(sim: Sim): void {
  const T = AQUEDUCT_TUNING;
  const x = of(sim);
  const r = sim.rng('aqueducts');
  const armies = sim.events
    .slice(x.seen)
    .filter((e) => e.kind === 'siege' || e.kind === 'settlement-sacked');
  for (const a of x.all) {
    const s = sim.settlements[a.settlement];
    const words = { town: `{settlement/${a.settlement}}`, lord: '', years: '' };
    if (s.state === 'ruined') {
      if (a.left?.why === 'town') continue;
      const { year, event } = s.rec.states[s.rec.states.length - 1];
      if (!a.left) a.left = { year, event, why: 'town' };
      continue;
    }
    if (a.left) {
      const ago = sim.year - a.left.year;
      const ruler = rulerOf(sim, s);
      if (ago < T.mends[0] || ago > T.mends[1] || s.people < T.keeps || ruler < 0) continue;
      if (!r.chance(T.again)) continue;
      const text = line(sim, r, 'mended', MENDED);
      const e = sim.emit('aqueduct-mended', a.region, upper(put(text, { ...words, lord: `{person/${ruler}}`, years: String(ago) })), {
        who: [['place', words.town.slice(1, -1) as 'settlement/0'], ['builder', `person/${ruler}`]],
        because: [{ event: a.left.event, how: `the water of ${words.town} had stopped` }],
        weight: 0.05,
        settlement: a.settlement,
      }); // prettier-ignore
      a.event = e.id;
      delete a.left;
      continue;
    }
    const army = armies.find((e) => e.region === a.region);
    const cut = army !== undefined && r.chance(T.cut);
    if (!cut && !r.chance(T.fails)) continue;
    const because: Cause[] = cut
      ? [{ event: army.id, how: `an army lay before ${words.town}` }]
      : [
          {
            event: a.event,
            how: `the channel was ${sim.year - sim.events[a.event].year} years old`,
          },
        ];
    const e = sim.emit('aqueduct-lost', a.region, upper(put(cut ? line(sim, r, 'cut', CUT) : line(sim, r, 'aged', AGED), words)), {
      who: [['place', `settlement/${a.settlement}`]],
      because,
      weight: 0.05,
      settlement: a.settlement,
    }); // prettier-ignore
    a.left = { year: sim.year, event: e.id, why: cut ? 'war' : 'age' };
  }
  x.seen = sim.events.length;

  for (const live of sim.living) {
    if (live.wars.size > 0 || sim.year - (x.last.get(live.id) ?? -T.rest) < T.rest) continue;
    const arch = sim.cultures[live.rec.culture].rec.crafts.find(
      (c) => c.craft === 'masonry arches',
    );
    if (!arch || !lives(sim, live.ruler)) continue;
    for (const region of live.regions) {
      const s = sim.standing[region]
        .map((id) => sim.settlements[id])
        .find((t) => t.people >= T.people && t.site.dwelling === 'above');
      if (!s || sim.land.s.regions.rise[region] < T.rise) continue;
      if (x.all.some((a) => a.settlement === s.rec.id)) continue;
      const words = {
        town: `{settlement/${s.rec.id}}`,
        lord: `{person/${live.ruler}}`,
        realm: `{realm/${live.id}}`,
        people: thousands(Math.round(s.people / 100) * 100),
      };
      const blow = sim.blows[region].findLast(
        (b) => BLOWS[sim.events[b.event].kind] && sim.year - b.year <= T.remembered,
      );
      if (!r.chance(T.chance[s.site.river ? 0 : 1] * (blow ? T.blow : 1))) continue;
      const kind = blow && sim.events[blow.event].kind;
      const e = sim.emit('aqueduct-built', region, upper(put(line(sim, r, 'built', BUILT), words)), {
        who: [
          ['builder', `person/${live.ruler}`],
          ['realm', `realm/${live.id}`],
          ['place', `settlement/${s.rec.id}`],
        ],
        because: [
          blow
            ? { event: blow.event, how: put(r.pick(BLOWS[kind!]!), words) }
            : { fact: put(line(sim, r, 'fact', FACTS), words) },
          { event: arch.event, how: 'its masons knew how to turn an arch' },
        ],
        effects: [{ what: 'gained', ref: `settlement/${s.rec.id}`, text: 'has water from the hills' }],
        weight: 0.1,
        settlement: s.rec.id,
      }); // prettier-ignore
      x.all.push({ settlement: s.rec.id, region, culture: live.rec.culture, realm: live.id, person: live.ruler, year: sim.year, built: e.id, event: e.id }); // prettier-ignore
      x.last.set(live.id, sim.year);
      break;
    }
  }
}

/** Who rules the town, −1 where nobody grown does. */
function rulerOf(sim: Sim, s: LiveSettlement): number {
  const live = sim.living.find((l) => l.id === sim.owner[s.rec.region]);
  return live && lives(sim, live.ruler) ? live.ruler : -1;
}
