/** What realms build to be remembered or to be reached: monuments, tombs and roads. */
import type { Cause } from '../record/types';
import { lives } from './persons';
import { draw } from './state';
import type { LiveRealm, Sim } from './state';

export interface Road {
  realm: number;
  path: number[];
  event: number;
  year: number;
}
export interface Monument {
  region: number;
  form: 'tomb' | 'pillar' | 'arch' | 'stones' | 'temple';
  height: number;
  person: number;
  realm: number;
  event: number;
}

export function buildWorks(sim: Sim): void {
  const r = sim.rng('works');
  for (const live of sim.living) {
    if (live.regions.length < 6 || live.cohesion < 0.45 || live.wars.size > 0) continue;
    bury(sim, live);
    if (sim.year - live.lastWork < 45) continue;
    if (r.chance(0.05)) buildRoad(sim, live);
    else if (r.chance(0.035)) raise(sim, live);
  }
}

/** A ruler of note is given a tomb by whoever follows. */
function bury(sim: Sim, live: LiveRealm): void {
  const rulers = live.rec.rulers;
  const last = rulers[rulers.length - 2];
  if (!last || last.to < sim.year - 5) return;
  const p = sim.persons[last.person].rec;
  if (!p.epithet || p.died < 0 || p.deathEvent < 0) return;
  if (sim.monuments.some((m) => m.person === p.id)) return;
  if (['the Usurper', 'the Last'].includes(p.epithet.text) && live.regions.length < 20) return;
  const culture = sim.cultures[live.rec.culture].rec;
  const region = live.capitalRegion;
  const e = sim.emit(
    'monument',
    region,
    `{realm/${live.id}} laid {person/${p.id}} to rest ${culture.burial}, near {settlement/${live.capital}}`,
    {
      who: [
        ['builder', `realm/${live.id}`],
        ['buried', `person/${p.id}`],
      ],
      because: [
        { event: p.deathEvent, how: `{person/${p.id}} had died` },
        { event: p.epithet.event, how: 'they were remembered for it' },
      ],
      weight: 0.14,
      settlement: live.capital,
    },
  );
  sim.monuments.push({
    region,
    form: 'tomb',
    height: 4 + Math.min(14, live.regions.length / 5),
    person: p.id,
    realm: live.id,
    event: e.id,
  });
}

/** Something great to look at, for something great that was done. */
function raise(sim: Sim, live: LiveRealm): void {
  const r = sim.rng('works');
  const t = sim.cultures[live.rec.culture].rec.traits;
  let because: Cause[];
  let what: string;
  let form: Monument['form'];
  let region = live.capitalRegion;
  const won = [...sim.wars]
    .reverse()
    .find(
      (w) =>
        w.end >= sim.year - 40 &&
        sim.events[w.events[w.events.length - 1]].who.some(
          (x) => x.role === 'victor' && x.ref === `realm/${live.id}`,
        ),
    );
  if (won) {
    because = [{ event: won.events[won.events.length - 1], how: `it had won {war/${won.id}}` }];
    form = r.pick(['pillar', 'arch']);
    const arches = sim.cultures[live.rec.culture].rec.crafts.find(
      (c) => c.craft === 'masonry arches',
    );
    if (!arches) form = 'pillar';
    else if (form === 'arch')
      because.push({ event: arches.event, how: 'its masons knew how to turn an arch' });
    what = `${form === 'arch' ? 'an arch' : 'a pillar'} for {war/${won.id}}`;
    if (sim.owner[won.goal] === live.id) region = won.goal;
  } else if (live.rec.faith >= 0) {
    const f = sim.faiths[live.rec.faith].rec;
    because = [{ event: f.bornEvent, how: `it held to the {faith/${f.id}}` }];
    form = 'temple';
    what = `a temple to the {faith/${f.id}}`;
    if (sim.owner[f.holySite] === live.id) region = f.holySite;
  } else {
    because = [
      { event: live.rec.bornEvent, how: `{realm/${live.id}} wished its founding remembered` },
    ];
    form = 'stones';
    what = 'a ring of standing stones';
  }
  if (!lives(sim, live.ruler)) return;
  const e = sim.emit(
    'monument',
    region,
    `{person/${live.ruler}} had ${what} raised by ${sim.place(region)}, in ${sim.cultures[live.rec.culture].rec.stone}`,
    {
      who: [
        ['builder', `person/${live.ruler}`],
        ['realm', `realm/${live.id}`],
      ],
      because,
      weight: 0.13 + 0.04 * Math.max(0, t.piety),
    },
  );
  sim.monuments.push({
    region,
    form,
    height: 8 + Math.min(40, live.regions.length / 2) * r.range(0.6, 1.2),
    person: live.ruler,
    realm: live.id,
    event: e.id,
  });
  live.lastWork = sim.year;
}

/** A road from the capital to the greatest town it has no road to yet. */
function buildRoad(sim: Sim, live: LiveRealm): void {
  const r = sim.rng('works');
  const done = new Set(
    sim.roads.filter((x) => x.realm === live.id).map((x) => x.path[x.path.length - 1]),
  );
  const at = draw(
    r,
    live.regions.map((i) =>
      i === live.capitalRegion || done.has(i) || live.far[i] < 55 || live.far[i] === Infinity
        ? 0
        : sim.people[i],
    ),
  );
  if (at < 0) return;
  const to = live.regions[at];
  const path = sim.land.path(live.capitalRegion, to, 500, (i) => sim.owner[i] === live.id);
  if (path.length < 3) return;
  // A road does not go to sea.
  for (let k = 1; k < path.length; k++)
    if (!sim.land.ways[path[k - 1]].some((w) => w.to === path[k] && !w.bySea)) return;
  const seat = sim.seatOf(to);
  if (seat < 0) return;
  const conquered = [...live.conquered.keys()].some((x) =>
    sim.realms[x].rec.capitals.some((c) => sim.settlements[c.settlement].rec.region === to),
  );
  const e = sim.emit(
    'road-built',
    to,
    `{realm/${live.id}} laid a road from {settlement/${live.capital}} to {settlement/${seat}}`,
    {
      who: [
        ['builder', `realm/${live.id}`],
        ['place', `settlement/${live.capital}`],
        ['place', `settlement/${seat}`],
      ],
      because: [
        conquered
          ? {
              event: sim.lastOwnerEvent[to],
              how: `the country there had been won and was to be held`,
            }
          : {
              fact: `carts and tax-gatherers needed ${Math.round(live.far[to] / 25)} days for it before`,
            },
      ],
      weight: 0.08,
      settlement: seat,
    },
  );
  sim.roads.push({ realm: live.id, path, event: e.id, year: sim.year });
  live.lastWork = sim.year;
  live.cohesion = Math.min(1, live.cohesion + 0.03);
}
