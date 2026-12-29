/**
 * Deep roads (D-1144): two halls of one realm with a pass between them dig toward each other. Such a
 * road is walked in any weather, carries grain past an army that lies before one of its gates, and is
 * walled up at the end that still stands when the other falls.
 */
import { wayOf } from '../record/kinds';
import { counted } from '../chronicle/prose';
import type { Cause, DeepRoad } from '../record/types';
import { hallOf, setGate } from './halls';
import { lives } from './persons';
import { apartKm } from './spots';
import { draw } from './state';
import type { Sim } from './state';

export const DEEP_ROADS_TUNING = {
  /** A tick's chance that a realm of dvärgar with two fit halls has them dig. */
  chance: 0.02,
  /** Fewest people and floors of a hall at the end of one, and the longest there is (km). */
  people: 450,
  levels: 4,
  longest: 60,
  /** The least a way over the ground must cost (km of easy walking) to be worth going under. */
  pass: 25,
  /** What a kilometer of it costs against one of easy walking over the ground. */
  ease: 0.8,
  /** Years between two of one realm. */
  between: 120,
} as const;

export const roadsOf = (sim: Sim, id: number): DeepRoad[] =>
  sim.deepRoads.filter((x) => x.closed < 0 && x.ends.includes(id));

/** Every few years: realms that dig, and roads whose two ends have come under two realms. */
export function digRoads(sim: Sim): void {
  const T = DEEP_ROADS_TUNING;
  for (const x of sim.deepRoads) {
    if (x.closed >= 0) continue;
    const [a, b] = x.regions.map((i) => sim.owner[i]);
    if (a === b || a < 0 || b < 0) continue;
    // A war of both, in which they fight each other.
    const war = [...sim.realms[a].wars].find(
      (w) => sim.realms[b].wars.has(w) && sim.wars[w].attackers.includes(a) !== sim.wars[w].attackers.includes(b),
    ); // prettier-ignore
    if (war === undefined) continue;
    wall(sim, x, 0, `{war/${war}} had put its two ends on two sides`, sim.wars[war].events[0]);
  }
  for (const live of sim.living) {
    if (wayOf(sim.cultures[live.rec.culture].rec.people) !== 'hall' || live.regions.length < 3) continue;
    if (live.cohesion < 0.5 || live.wars.size > 0 || !lives(sim, live.ruler)) continue;
    const mine = sim.deepRoads.findLast((x) => x.realm === live.id);
    if (mine && sim.year - mine.made < T.between) continue;
    const r = sim.rng('deep roads');
    if (!r.chance(T.chance)) continue;
    const fit = (i: number): number => {
      const id = sim.seatOf(i, (s) => s.site.dwelling === 'hall');
      if (id < 0 || sim.settlements[id].people < T.people) return -1;
      return sim.settlements[id].rec.levels >= T.levels ? id : -1;
    };
    const pairs: { a: number; b: number; km: number; cost: number }[] = [];
    for (const i of live.regions) {
      const a = fit(i);
      if (a < 0) continue;
      for (const w of sim.ground.ways[i]) {
        if (w.to < i || w.bySea || w.cost < T.pass || sim.owner[w.to] !== live.id) continue;
        const b = fit(w.to);
        if (b < 0 || sim.deepRoads.some((x) => x.ends.includes(a) && x.ends.includes(b))) continue;
        const km = apartKm(sim.settlements[a].rec.dir, sim.settlements[b].rec.dir, sim.land.s.source.radius);
        // Whoever digs has lived at both ends, under this realm, since before they began.
        if (sim.year - Math.max(live.rec.born, sinceWhen(sim, a), sinceWhen(sim, b)) < yearsOf(km, 5)) continue;
        if (km <= T.longest && km * T.ease < w.cost) pairs.push({ a, b, km, cost: w.cost });
      }
    }
    if (pairs.length === 0) continue;
    const pick = pairs[draw(r, pairs.map((p) => p.cost / p.km))]; // prettier-ignore
    const [A, B] = [pick.a, pick.b].map((id) => `{settlement/${id}}`);
    const regions = [pick.a, pick.b].map((id) => sim.settlements[id].rec.region) as [number, number]; // prettier-ignore
    const cold = Math.min(...regions.map((i) => sim.land.s.regions.temperature[i])) < 3;
    const blow = regions
      .flatMap((i, k) => sim.blows[i].map((b) => ({ ...b, at: [A, B][k], kind: sim.events[b.event].kind })))
      .find((b) => sim.year - b.year < 40 && ['siege', 'famine', 'battle'].includes(b.kind));
    const because: Cause[] = [
      ...(blow ? [{ event: blow.event, how: blow.kind === 'siege' ? `${blow.at} had been shut in, and no cart had come to it` : blow.kind === 'famine' ? `there had been no bread in ${blow.at}` : `armies had closed the road to ${blow.at}` }] : []),
      {
        fact: cold
          ? `the pass between ${A} and ${B} was under snow for five months of the year`
          : `the way over the pass between ${A} and ${B} took longer than the crossing of a plain ${counted(3, 'time')} as wide`,
      },
    ];
    const years = yearsOf(pick.km, r.int(6));
    const e = sim.emit(
      'deep-road',
      regions[0],
      [
        `The miners of ${A} and ${B} met under the mountain after ${counted(years, 'year')}, less than an arm's length off, and there was a deep road between the two halls`,
        `After ${counted(years, 'year')} of digging from both ends, a lamp from ${A} shone into the works of ${B}, and carts went under the pass from then on`,
        `${A} and ${B} were joined by a deep road; the crews had heard each other's hammers for the last of ${counted(years, 'year')}`,
      ][(pick.a + pick.b) % 3],
      {
        who: [
          ['realm', `realm/${live.id}`],
          ['ruler', `person/${live.ruler}`],
          ['place', `settlement/${pick.a}`],
          ['place', `settlement/${pick.b}`],
        ],
        because,
        effects: [
          { what: 'gained', ref: `settlement/${pick.a}`, text: 'a deep road to another hall' },
          { what: 'gained', ref: `settlement/${pick.b}`, text: 'a deep road to another hall' },
        ],
        weight: 0.22,
        settlement: pick.a,
      },
    );
    const id = sim.deepRoads.length;
    sim.deepRoads.push({
      id,
      realm: live.id,
      culture: live.rec.culture,
      ends: [pick.a, pick.b],
      regions,
      length: Math.round(pick.km * 1000),
      begun: sim.year - years,
      made: sim.year,
      event: e.id,
      closed: -1,
      closedEvent: -1,
    });
    sim.ground.by(sim.year, e.id).openRoad(id, regions[0], regions[1], pick.km * T.ease);
    for (const end of [pick.a, pick.b]) {
      setGate(sim, hallOf(sim, end), 'open', e.id, { kind: 'deep road', road: id });
      sim.settlements[end].rec.events.push(e.id);
    }
  }
} // prettier-ignore

/** Years two crews need for so many kilometers, with a few more for bad rock. */
const yearsOf = (km: number, more: number): number => Math.max(4, Math.round(km * 0.6 + more));

/** Since when a hall has been lived in and its district been held by the realm that holds it. */
function sinceWhen(sim: Sim, id: number): number {
  const { region, states } = sim.settlements[id].rec;
  const left = states.findLastIndex((s) => s.state === 'ruined');
  const owned = sim.lastOwnerEvent[region];
  return Math.max(states[left + 1].year, owned < 0 ? 0 : sim.events[owned].year);
}

const WALLS = [
  'The people of {here} walled up the deep road to {there}, three walls one behind the other',
  'In {here} they brought the roof down over the deep road to {there}, and set a wall before the rubble',
  'The deep road from {here} to {there} was closed with cut stone from floor to roof, and the lamps along it were taken home',
] as const;

/** One end of a road walls it up. */
function wall(sim: Sim, x: DeepRoad, end: 0 | 1, how: string, event: number): void {
  const [here, there] = [x.ends[end], x.ends[1 - end]];
  const { region } = sim.settlements[here].rec;
  const e = sim.emit(
    'deep-road-closed',
    region,
    WALLS[(x.id + region) % WALLS.length].replace('{here}', `{settlement/${here}}`).replace('{there}', `{settlement/${there}}`),
    {
      who: [['place', `settlement/${here}`]],
      because: [{ event, how }],
      effects: [{ what: 'lost', ref: `settlement/${here}`, text: 'its deep road' }],
      weight: 0.12,
      settlement: here,
    },
  ); // prettier-ignore
  sim.settlements[here].rec.events.push(e.id);
  setGate(sim, hallOf(sim, here), 'sealed', e.id, { kind: 'deep road', road: x.id, by: `settlement/${here}` }); // prettier-ignore
  setGate(sim, hallOf(sim, there), 'sealed', e.id, { kind: 'deep road', road: x.id, by: `settlement/${here}` }); // prettier-ignore
  [x.closed, x.closedEvent] = [sim.year, e.id];
  sim.ground.by(sim.year, e.id).closeRoad(x.id);
}

/** A hall is lost: those at the other end of its roads wall them up. */
export function closeRoads(sim: Sim, id: number, event: number): void {
  for (const x of roadsOf(sim, id)) {
    const end = x.ends[0] === id ? 1 : 0;
    if (sim.settlements[x.ends[end]].state === 'ruined') {
      [x.closed, x.closedEvent] = [sim.year, event];
      sim.ground.by(sim.year, event).closeRoad(x.id);
      continue;
    }
    wall(sim, x, end, `{settlement/${id}} had fallen, and nobody knew what would come along it`, event);
  }
} // prettier-ignore
