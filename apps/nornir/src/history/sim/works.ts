/** What realms build to be remembered or to be reached: monuments, tombs and roads. */
import { counted } from '../chronicle/prose';
import type { Cause, Person } from '../record/types';
import { burialForm } from './burials';
import { lives } from './persons';
import { draw } from './state';
import type { LiveRealm, Sim } from './state';
import { phrase } from './wording';

export interface Road {
  realm: number;
  /** The people of the realm at the time, and the two towns it joins. */
  culture: number;
  ends: [number, number];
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
  /** The people of the realm at the time. */
  culture: number;
  event: number;
  /** How a tomb was made, in words. */
  burial: string;
  /** What it is and for what, in words: "an arch for {war/3}"; '' for a tomb. */
  what: string;
  /** The faith a temple is to, −1 for anything else. */
  faith: number;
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
  // A great mound is a grave too, or was to be one.
  if (sim.works.some((w) => w.rec.person === p.id)) return;
  if (['the Usurper', 'the Last'].includes(p.epithet.text) && live.regions.length < 20) return;
  // Long rule alone is remembered with a tomb only now and then; the lot falls once a person.
  if (p.epithet.text === 'the Old' && !sim.rng('tombs').fork(`old/${p.id}`).chance(0.3)) return;
  const culture = sim.cultures[live.rec.culture].rec;
  let { burial } = culture;
  let region = live.capitalRegion;
  if (burialForm(burial).word === 'sea') {
    const shore = shoreOf(sim, live);
    if (shore >= 0) region = shore;
    else burial = 'under a mound, for the sea was too far';
  }
  const e = sim.emit(
    'monument',
    region,
    `{realm/${live.id}} laid {person/${p.id}} to rest ${burial}, ${region === live.capitalRegion ? `near {settlement/${live.capital}}` : `off ${sim.place(region)}`}`,
    {
      who: [
        ['builder', `realm/${live.id}`],
        ['buried', `person/${p.id}`],
      ],
      because: [
        { event: p.deathEvent, how: `{person/${p.id}} had died` },
        { event: p.epithet.event, how: renown(sim, p) },
      ],
      effects: [{ what: 'gained', ref: `region/${region}`, text: 'has a tomb now' }],
      weight: 0.14,
      ...(region === live.capitalRegion ? { settlement: live.capital } : {}),
    },
  );
  sim.monuments.push({
    region,
    form: 'tomb',
    height: 4 + Math.min(14, live.regions.length / 5),
    person: p.id,
    realm: live.id,
    culture: culture.id,
    event: e.id,
    burial,
    what: '',
    faith: -1,
  });
}

/** What a ruler with an epithet did for it, in words that follow "because". */
export function renown(sim: Sim, p: Person): string {
  const who = `{person/${p.id}}`;
  const { text, event } = p.epithet!;
  const e = sim.events[event];
  const realm = e.who.find((w) => w.ref.startsWith('realm/'))?.ref;
  const crown = realm ? `{${realm}}` : 'the realm';
  switch (text) {
    case 'the Usurper':
      return `${who} had taken the throne of ${crown} from its heir`;
    case 'the Last':
      return `${who} had been the last to rule ${crown}`;
    case 'the Old': {
      const reign = sim.realms
        .flatMap((x) => x.rec.rulers)
        .filter((x) => x.person === p.id && x.to >= 0)
        .reduce((n, x) => Math.max(n, x.to - x.from), 0);
      return `${who} had ruled for ${counted(reign, 'year')}`;
    }
    case 'the Great':
      return `${who} had been the first to rule an empire there`;
    case 'the Conqueror':
      return `${who} had won more land than any ruler before`;
    case 'the Victorious':
      return `${who} had won three battles in one war`;
    case 'the Builder': {
      const work = e.effects.find((x) => x.ref.startsWith('work/'))?.ref;
      return work ? `${who} had finished {${work}}` : `${who} had built what others had not dared`;
    }
    case 'the Pious':
      return `${who} had brought ${crown} to the {${e.who.find((w) => w.role === 'faith')!.ref}}`;
    default:
      return `${who} was called ${text}`;
  }
}

/** The realm's own shore nearest its capital, −1 for an inland realm. */
function shoreOf(sim: Sim, live: LiveRealm): number {
  const { coast } = sim.land.s.regions;
  let best = -1;
  for (const i of live.regions)
    if (coast[i] > 0.3 && (best < 0 || live.far[i] < live.far[best])) best = i;
  return best;
}

const NOUNS: Record<Monument['form'], string> = {
  tomb: 'a tomb',
  pillar: 'a pillar',
  arch: 'an arch',
  stones: 'a ring of standing stones',
  temple: 'a temple',
};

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
    region = templeSite(sim, live);
    if (region < 0) return;
    because = [whyTemple(sim, live, region)];
    form = 'temple';
    what = `a temple to the {faith/${live.rec.faith}}`;
  } else {
    if (sim.monuments.some((m) => m.form === 'stones' && m.realm === live.id)) return;
    because = [
      { event: live.rec.bornEvent, how: `{realm/${live.id}} wished its founding remembered` },
    ];
    form = 'stones';
    what = 'a ring of standing stones for the founding of the realm';
  }
  if (!lives(sim, live.ruler)) return;
  const e = sim.emit(
    'monument',
    region,
    `{person/${live.ruler}} had ${what} raised in ${sim.place(region)}, of ${sim.cultures[live.rec.culture].rec.stone}`,
    {
      who: [
        ['builder', `person/${live.ruler}`],
        ['realm', `realm/${live.id}`],
      ],
      because,
      effects: [{ what: 'gained', ref: `region/${region}`, text: `has ${NOUNS[form]} now` }],
      weight: 0.13 + 0.04 * Math.max(0, t.piety),
    },
  );
  sim.monuments.push({
    region,
    form,
    height: 8 + Math.min(40, live.regions.length / 2) * r.range(0.6, 1.2),
    person: live.ruler,
    realm: live.id,
    culture: live.rec.culture,
    event: e.id,
    burial: '',
    what,
    faith: form === 'temple' ? live.rec.faith : -1,
  });
  live.lastWork = sim.year;
}

/**
 * Where a realm raises a temple to its faith: in the faith's holy place, by its capital, or in its
 * most peopled district of that faith, wherever none stands yet; −1 where all have one.
 */
function templeSite(sim: Sim, live: LiveRealm): number {
  const { faith } = live.rec;
  const has = new Set(sim.monuments.filter((m) => m.faith === faith).map((m) => m.region));
  const { holySite } = sim.faiths[faith].rec;
  if (sim.owner[holySite] === live.id && !has.has(holySite)) return holySite;
  if (!has.has(live.capitalRegion)) return live.capitalRegion;
  let best = -1;
  for (const i of live.regions)
    if (sim.faith[i] === faith && !has.has(i) && sim.seatOf(i) >= 0)
      if (best < 0 || sim.people[i] > sim.people[best]) best = i;
  return best;
}

/** Why a temple is raised there and then: the place, a faith new to the court, or the want of one. */
function whyTemple(sim: Sim, live: LiveRealm, region: number): Cause {
  const f = sim.faiths[live.rec.faith].rec;
  const faith = `the {faith/${f.id}}`;
  if (region === f.holySite)
    return { event: f.bornEvent, how: `${faith} had first been taught there` };
  const took = live.tookFaith;
  if (took?.faith === f.id && sim.year - sim.events[took.event].year <= 100)
    return { event: took.event, how: `{realm/${live.id}} had taken up ${faith}` };
  return { fact: `{realm/${live.id}} held to ${faith}, and there was no temple to it there` };
}

/** A road from the capital to the greatest town it has no road to yet. */
function buildRoad(sim: Sim, live: LiveRealm): void {
  const r = sim.rng('works');
  // Whoever laid it, one road between two places is enough.
  const done = new Set(
    sim.roads.flatMap(({ path: [first, ...rest] }) => {
      const last = rest[rest.length - 1];
      return first === live.capitalRegion ? [last] : last === live.capitalRegion ? [first] : [];
    }),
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
  const path = sim.ground.path(live.capitalRegion, to, 500, (i) => sim.owner[i] === live.id);
  if (path.length < 3) return;
  // A road does not go to sea.
  for (let k = 1; k < path.length; k++)
    if (!sim.ground.ways[path[k - 1]].some((w) => w.to === path[k] && !w.bySea)) return;
  const seat = sim.seatOf(to);
  if (seat < 0) return;
  const conquered = [...live.conquered.keys()].some((x) =>
    sim.realms[x].rec.capitals.some((c) => sim.settlements[c.settlement].rec.region === to),
  );
  const e = sim.emit(
    'road-built',
    to,
    phrase(sim, 'road', [
      '{realm} laid a road from {cap} to {to}',
      'A road was laid from {cap} to {to}, straight [but for one bend, which cost the builder the post|through whatever lay in the way|as a string]',
      '{realm} had {to} joined to {cap} by a road [wide enough for two carts|with a ditch on each side|with a milestone every hour]',
      'Soldiers of {realm} laid a road from {cap} to {to}, there being no war that year',
    ])
      .replace('{realm}', `{realm/${live.id}}`)
      .replace('{cap}', `{settlement/${live.capital}}`)
      .replace('{to}', `{settlement/${seat}}`),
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
              fact: `carts and tax-gatherers needed ${counted(Math.max(2, Math.round(live.far[to] / 25)), 'day')} for it before`,
            },
      ],
      effects: [
        { what: 'gained', ref: `settlement/${live.capital}`, text: 'lies on the new road' },
        { what: 'gained', ref: `settlement/${seat}`, text: 'lies on the new road' },
      ],
      weight: 0.08,
      settlement: seat,
    },
  );
  sim.roads.push({
    realm: live.id,
    culture: live.rec.culture,
    ends: [live.capital, seat],
    path,
    event: e.id,
    year: sim.year,
  });
  live.lastWork = sim.year;
  live.cohesion = Math.min(1, live.cohesion + 0.03);
}
