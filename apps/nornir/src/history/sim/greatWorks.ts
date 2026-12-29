/**
 * Great works (D-1140 to D-1142): what a ruler has many people do for many years. A work is begun
 * only for a reason the record holds, at a site the snapshot offers, by a realm with hands to spare.
 * It costs harvests, strength, unity and lives while it lasts; a war, a sickness or an heir with
 * other wishes ends it half done; finished, it changes what the land allows until it fails, and what
 * follows from that names it as its cause.
 *
 * `begin` and its motives come first, then the years of labor, then what a finished work changes and
 * how it is lost. `sim/workSites.ts` has the sites; the changes to the land go through `sim.ground`,
 * which keeps the log of them.
 */
import { wayOf } from '../record/kinds';
import type { Way } from '../record/kinds';
import { counted, thousands } from '../chronicle/prose';
import { clamp, clamp01, lerp, ramp } from '../maths';
import type {
  Cause,
  Effect,
  EventKind,
  GreatWork,
  HistoryEvent,
  PeopleKind,
  WorkKind,
  WorkMotive,
} from '../record/types';
import { LAND_TUNING } from './land';
import type { Site } from './land';
import { abandon, settle } from './peoples';
import { earn, lives } from './persons';
import { inForce } from './realms';
import { lostWords } from './shards';
import { apartKm, beside, between } from './spots';
import type { Dir } from './spots';
import { draw, STRAIT, TICK } from './state';
import type { Blow, LiveRealm, Sim } from './state';
import { DWELLS } from './under';
import { again, strength } from './wars';
import { renown } from './works';
import { DAM_MOST, workSites } from './workSites';
import type { DamSite, Neck } from './workSites';

export const GREAT_WORKS_TUNING = {
  /** Chance a tick that a realm with the means looks for a work to do, and that it digs a canal it has reason to. */
  chance: 0.07,
  canal: 0.004,
  /** Chance that a founder of an empire or a conqueror is given a great mound, and a tick that one builds their own. */
  burial: 0.08,
  own: 0.005,
  /** Fewest districts and people of a realm that begins one, and years between two. */
  regions: 6,
  people: 6000,
  between: 70,
  /** Share of its people a realm can send, and the most. */
  hands: 0.045,
  most: 9000,
  /** Longest a ruler thinks a work may take (years); they guess low. */
  patience: 28,
  /** Chance a year at sea that a fleet sent the long way round is lost. */
  storm: 0.05,
} as const;

/** What each kind of people would rather do: dvärgar dam and cut, trolls raise stones. */
const LEANS: Readonly<Record<Way, Readonly<Record<WorkKind, number>>>> = {
  field: { canal: 1.3, dam: 1, wall: 1.2, mound: 1, causeway: 1, terraces: 1, drain: 1.2 },
  hall: { canal: 1.5, dam: 2.4, wall: 1.1, mound: 0.6, causeway: 0.6, terraces: 0.5, drain: 0.3 }, // prettier-ignore
  wood: { canal: 0.8, dam: 0.6, wall: 0.7, mound: 0.8, causeway: 1.5, terraces: 1.6, drain: 0.7 },
  bank: { canal: 0.7, dam: 0.8, wall: 0.6, mound: 0.4, causeway: 0.7, terraces: 1.4, drain: 2 },
  stone: { canal: 0.6, dam: 0.6, wall: 1.4, mound: 2.2, causeway: 1.6, terraces: 0.6, drain: 0.5 },
  dry: { canal: 1.8, dam: 1.6, wall: 1.1, mound: 0.6, causeway: 0.6, terraces: 1.2, drain: 0.3 },
};
/** Deaths a year among so many hands. */
const DEATHS: Readonly<Record<WorkKind, number>> = {
  canal: 0.012,
  dam: 0.01,
  wall: 0.006,
  mound: 0.005,
  causeway: 0.012,
  terraces: 0.002,
  drain: 0.008,
};
/** Chance a tick that it is lost while someone looks after it, and once nobody does. */
const LOST: Readonly<Record<WorkKind, readonly [tended: number, left: number]>> = {
  canal: [0.004, 0.09],
  dam: [0.004, 0.06],
  wall: [0, 0.1],
  mound: [0, 0],
  causeway: [0.004, 0.05],
  terraces: [0.002, 0.05],
  drain: [0.004, 0.09],
};

/** A way a work opens: two regions and what it costs to go between them (km). */
interface Opens {
  a: number;
  b: number;
  cost: number;
}

/** A work someone has reason to begin. */
interface Plan extends Pick<
  GreatWork,
  'kind' | 'motive' | 'region' | 'regions' | 'reach' | 'dir' | 'line' | 'length' | 'height' | 'need'
> {
  because: Cause[];
  want: number;
  /** The name: a template, and the name it is built on. */
  name: readonly [template: string, base: number];
  /** What is begun, to stand after the name: ", a wall of 80 km". */
  what: string;
  /** The verb of the builders: "dig", "raise". */
  verb: string;
  person?: number;
  neck?: number;
  dam?: number;
  /** The realm a wall is built against, −1 for none. */
  foe?: number;
  opens?: Opens[];
  /** Districts it feeds or drowns, and by how many people. */
  feeds?: [region: number, people: number][];
  /** For a wall: the ways it stands across, as [inside, outside]. */
  bars?: [number, number][];
  /** The older wall it takes up. */
  after?: number;
  steps?: number;
}

export interface LiveWork {
  rec: GreatWork;
  plan: Plan;
  /** The ruler who last chose to go on with it. */
  ruler: number;
  /** The war it was begun in, −1 for none. */
  war: number;
  /** Since when nobody has looked after it, and why. */
  left: { year: number; because: Cause[] } | null;
}

const ref = (w: LiveWork): `work/${number}` => `work/${w.rec.id}`;
/** Terraces and drains go by a name for many. */
const wasOf = (rec: GreatWork): string =>
  rec.kind === 'terraces' || rec.kind === 'drain' ? 'were' : 'was';
const said = (w: LiveWork): string => `{work/${w.rec.id}}`;
const kindOf = (sim: Sim, live: LiveRealm): PeopleKind => sim.cultures[live.rec.culture].rec.people;
/** "about 1,200 people" without its last word. */
const about = (n: number): string => lostWords(n).replace(/ people$/, '');
const km = (meters: number): string => `${Math.max(1, Math.round(meters / 1000))} km`;

/**
 * One of several ways to say a thing of a kind of work, by how many of them have come so far (`like`:
 * begun, done or lost), so that no words come back in a history before all of them have been used.
 */
const oneOf = <T>(
  sim: Sim,
  kind: WorkKind | null,
  ways: readonly T[],
  like: (w: GreatWork) => boolean = () => true,
): T =>
  ways[
    sim.works.filter((w) => (kind === null || w.rec.kind === kind) && like(w.rec)).length %
      ways.length
  ];
const wasDone = (w: GreatWork): boolean => w.finished >= 0;
const wasLost = (w: GreatWork): boolean => w.fate === 'failed';
const wasStopped = (w: GreatWork): boolean => w.fate === 'given up';

/** The works of a kind that stand, or are being made. */
const present = (sim: Sim, kind: WorkKind): LiveWork[] =>
  sim.works.filter((w) => w.rec.kind === kind && (w.rec.fate === 'standing' || w.rec.fate === 'building')); // prettier-ignore

// ---- Reasons to begin ----

/** Every few years: who has a reason, a site and the means. */
export function considerWorks(sim: Sim): void {
  if (sim.year >= sim.end) return;
  const r = sim.rng('great works');
  const T = GREAT_WORKS_TUNING;
  const { necks } = workSites(sim.land);
  const busy = new Set(sim.works.filter((w) => w.rec.fate === 'building').map((w) => w.rec.realm));
  /** Realms that hold a whole neck, by neck: few, and asked at every step. */
  const cuts = new Map<number, Neck[]>();
  for (const n of necks) {
    const holder = sim.owner[n.regions[0]];
    if (holder < 0 || n.regions.some((i) => sim.owner[i] !== holder)) continue;
    cuts.set(holder, [...(cuts.get(holder) ?? []), n]);
  }
  for (const live of [...sim.living]) {
    if (busy.has(live.id) || live.regions.length < T.regions || live.people < T.people) continue;
    if (!lives(sim, live.ruler) || sim.age(live.ruler) < 17) continue;
    const mound = burial(sim, live, r.nextFloat());
    if (mound) {
      begin(sim, live, mound);
      continue;
    }
    const rested = sim.year - live.lastGreat >= T.between;
    const necksHeld = cuts.get(live.id) ?? [];
    const canals = necksHeld.flatMap((n) => canal(sim, live, n) ?? []);
    for (const plan of canals)
      if (
        (plan.motive === 'lost fleet' ||
          (rested && live.wars.size === 0 && live.cohesion > 0.45)) &&
        r.chance(T.canal * plan.want * LEANS[wayOf(kindOf(sim, live))].canal) &&
        feasible(sim, live, plan, r.range(0.35, 1))
      ) {
        begin(sim, live, plan);
        busy.add(live.id);
        break;
      }
    if (busy.has(live.id) || !rested || live.wars.size > 0 || live.cohesion < 0.5) continue;
    if (!r.chance(T.chance * sim.industry)) continue;
    const plans = [
      dam(sim, live),
      wall(sim, live),
      causeway(sim, live),
      terraces(sim, live),
      drain(sim, live),
    ].filter((p) => p !== null);
    const guess = r.range(0.35, 1);
    const at = draw(
      r,
      // Often enough a ruler looks, and lets it be.
      [
        ...plans.map((p) =>
          feasible(sim, live, p, guess) ? p.want * LEANS[wayOf(kindOf(sim, live))][p.kind] : 0,
        ),
        0.4,
      ],
    );
    if (at >= 0 && at < plans.length) begin(sim, live, plans[at]);
  }
}

/** People a realm can put to work in a year. */
function hands(sim: Sim, live: LiveRealm, motive: WorkMotive): number {
  const T = GREAT_WORKS_TUNING;
  const craft = live.ruler >= 0 ? sim.persons[live.ruler].craft : 0.3;
  // A war takes them, unless the work is for the war.
  const war = live.wars.size > 0 && motive !== 'lost fleet' && motive !== 'raids' ? 0.3 : 1;
  return Math.round(
    Math.min(
      T.most,
      live.people * T.hands * (0.5 + 0.7 * craft) * (0.4 + 0.7 * live.cohesion) * war,
    ),
  );
}

/** Whether a ruler believes they will see the end of it: `guess` is how much of the labor they expect. */
const feasible = (sim: Sim, live: LiveRealm, p: Plan, guess: number): boolean =>
  (p.need * guess) / Math.max(1, hands(sim, live, p.motive)) <= GREAT_WORKS_TUNING.patience;

const recent = (sim: Sim, event: number, years: number): boolean =>
  sim.year - sim.events[event].year <= years;

/** The work last lost or left at the same site, if nobody has taken it up since. */
const older = (sim: Sim, fits: (w: GreatWork) => boolean): LiveWork | undefined =>
  sim.works.findLast((w) => fits(w.rec));

/** What is said of a site where one tried before. */
function before(sim: Sim, w: LiveWork | undefined, years = 400): Cause[] {
  if (!w || !recent(sim, w.rec.endedEvent, years)) return [];
  const lay = w.rec.fate === 'given up' ? 'lay unfinished there' : 'had once served there';
  return [{ event: w.rec.endedEvent, how: `${said(w)} ${lay}` }];
}

/** Why ships should not have to go round: a fleet lost there, or ports of friends on two waters. */
function canal(sim: Sim, live: LiveRealm, n: Neck): Plan | null {
  if (present(sim, 'canal').some((w) => w.rec.neck === n.id)) return null;
  const friend = (x: number): number => {
    if (x < 0 || x === live.id) return -1;
    const rel = sim.known(live.id, x);
    return rel && inForce(sim, rel.trade) ? rel.trade : rel && inForce(sim, rel.alliance) ? rel.alliance : -1; // prettier-ignore
  };
  /** Its own coasts and its friends' off a shore, the best harbors first. */
  const ports = (side: 0 | 1): { region: number; km: number; treaty: number }[] =>
    n.coasts[side]
      .filter((c) => !n.coasts[1 - side].some((x) => x.region === c.region && x.km < c.km))
      .filter((c) => sim.people[c.region] >= 120 && sim.seatOf(c.region) >= 0)
      .map((c) => ({ ...c, treaty: friend(sim.owner[c.region]) }))
      .filter((c) => c.treaty >= 0 || sim.owner[c.region] === live.id)
      .sort((x, y) => worth(y) - worth(x) || x.region - y.region);
  const worth = (c: { region: number; km: number }): number =>
    (0.2 + sim.ground.harbor[c.region]) * Math.sqrt(sim.people[c.region]) * ramp(c.km, 260, 0);
  const [from, to] = [ports(0), ports(1)];
  const far = to.find((c) => c.region !== from[0]?.region);
  const near = from[0];
  if (!near || !far) return null;
  const [x, y] = [near, far].map((c) => `{settlement/${sim.seatOf(c.region)}}`);
  const cause: Cause[] = [];
  let motive: WorkMotive = 'way round';
  let want = 0.7;
  const { fleet } = live;
  if (fleet?.neck === n.id && recent(sim, fleet.event, 25)) {
    motive = 'lost fleet';
    want = 40;
    cause.push({
      event: fleet.event,
      how: `a fleet of {realm/${live.id}} had been lost on the way round`,
    });
  } else {
    // Something brought the two waters together: a treaty, or land won.
    const treaty = [far, near].find((c) => c.treaty >= 0);
    if (treaty) {
      const t = sim.treaties[treaty.treaty];
      const bond = `{realm/${live.id}} and {realm/${sim.owner[treaty.region]}} ${t.kind === 'trade' ? `traded ${t.goods!.join(' for ')}` : 'were sworn friends'}`;
      // What was agreed before anyone's grandparents were born is no news: a new ruler is.
      cause.push(
        recent(sim, t.startEvent, 120)
          ? { event: t.startEvent, how: `${bond}, and their ports lay on two waters` }
          : {
              event: live.since,
              how: `{person/${live.ruler}} had come to rule in a time when ${bond} as they always had, over two waters`,
            },
      );
    } else {
      const last = Math.max(...[near, far].map((c) => sim.lastOwnerEvent[c.region]));
      if (recent(sim, last, 80)) {
        cause.push({
          event: last,
          how: `{realm/${live.id}} had come to hold both shores`,
        });
      }
    }
  }
  // A long way round is no news: something must have made it matter.
  if (cause.length === 0) return null;
  const old = older(sim, (w) => w.neck === n.id);
  if (old && !recentlyLeft(sim, old, 60)) return null;
  const place = sim.place(n.regions[n.regions.length >> 1]);
  cause.push(...before(sim, old), {
    fact:
      n.detour > 0
        ? `ships from ${x} to ${y} went ${thousands(Math.round(n.detour / 10) * 10)} km round, and the neck between the two waters was ${km(n.length)} wide`
        : `no ship could go from ${x} to ${y} at all, and the neck between the two waters was ${km(n.length)} wide`,
  });
  // Tides of earth: the channel, and the cutting down to it through what the ground rises on the way.
  const [width, depth] = [22, 5];
  const cut = 0.45 * n.top;
  const need = (n.length * (width * depth + cut * (width + cut))) / 300;
  const opens: Opens[] = [];
  const { sea, embark } = LAND_TUNING;
  // Whoever lies nearest the mouths comes through, whosever they are.
  const berths = (side: 0 | 1): { region: number; km: number }[] =>
    n.coasts[side]
      .filter((c) => !n.coasts[1 - side].some((o) => o.region === c.region && o.km <= c.km))
      .slice()
      .sort((a, b) => worthOf(b) - worthOf(a) || a.region - b.region)
      .slice(0, 3);
  const worthOf = (c: { region: number; km: number }): number =>
    (0.3 + sim.ground.harbor[c.region]) * ramp(c.km, 240, 0);
  for (const a of berths(0))
    for (const b of berths(1)) {
      if (a.region === b.region) continue;
      const harbor = Math.max(0.4, (sim.ground.harbor[a.region] + sim.ground.harbor[b.region]) / 2);
      const cost = sea * (a.km + n.length / 1000 + b.km) + embark * (1.6 - Math.min(1, harbor));
      opens.push({ a: a.region, b: b.region, cost: Math.round(cost * 10) / 10 });
    }
  if (opens.length === 0) return null;
  const mouth = n.mouths[0] ?? n.mouths[1];
  const town = mouth ? standingAt(sim, mouth) : -1;
  const ruler = sim.persons[live.ruler].rec.name;
  return {
    kind: 'canal',
    motive,
    region: n.regions[n.regions.length >> 1],
    regions: n.regions,
    reach: [...new Set(opens.flatMap((o) => [o.a, o.b]))],
    dir: between(n.shores[0], n.shores[1], 0.5),
    line: [...n.shores[0], ...n.shores[1]],
    length: Math.round(n.length),
    height: depth,
    need,
    because: cause,
    want,
    name:
      motive === 'lost fleet' || town < 0
        ? ["{0}'s Canal", ruler]
        : ['the Canal of {0}', sim.settlementName(town)],
    what: `, a canal of ${km(n.length)} for ships, through the neck of land in ${place}`,
    verb: wayOf(kindOf(sim, live)) === 'hall' ? 'cut' : 'dig',
    neck: n.id,
    opens,
  };
}

/** The settlement that stands on a site, −1 for none. */
const standingAt = (sim: Sim, site: Site): number =>
  sim.standing[site.region].find((id) => sim.settlements[id].site === site) ?? -1;

/** How full a district is. */
const crowd = (sim: Sim, i: number): number => sim.people[i] / Math.max(1, sim.carries(i));

/** Hunger that is still remembered in a district or its realm, as a cause. */
function hunger(sim: Sim, live: LiveRealm, region: number): Cause | null {
  let last: Blow | null = null;
  for (const b of [...sim.blows[region], ...live.blows])
    if (sim.events[b.event].kind === 'famine' && sim.year - b.year <= 60)
      if (!last || b.event > last.event) last = b;
  return last && { event: last.event, how: last.how };
}

/** A river that has been called something, where it passes; or "the river". */
function riverIn(sim: Sim, region: number): string {
  const { features } = sim.land.s;
  const f = sim.land.features[region].find(
    (x) => features[x].kind === 'river' && sim.features.some((y) => y.feature === x),
  );
  return f === undefined ? 'the river' : `{feature/${f}}`;
}

/** Water held back for fields that hunger has emptied before. */
function dam(sim: Sim, live: LiveRealm): Plan | null {
  const taken = new Set(present(sim, 'dam').flatMap((w) => [...w.rec.regions, ...w.rec.reach]));
  let best: { d: DamSite; cause: Cause; score: number } | null = null;
  for (const d of workSites(sim.land).dams) {
    if (sim.owner[d.region] !== live.id || d.height < 12 || d.below.length === 0) continue;
    const field = d.below[0];
    if (sim.owner[field] !== live.id || taken.has(field) || taken.has(d.region)) continue;
    if (sim.people[field] < 200 || crowd(sim, field) < 0.72) continue;
    const cause = hunger(sim, live, field);
    if (!cause) continue;
    const score = Math.sqrt(sim.people[field]) * d.height * ramp(d.river, 0, 8);
    if (score > 0 && (!best || score > best.score)) best = { d, cause, score };
  }
  if (!best) return null;
  const { d, cause } = best;
  const old = older(sim, (w) => w.dam === d.id);
  if (old && !recentlyLeft(sim, old, 60)) return null;
  // A people builds as high as it needs and dares, never past what the slopes bear.
  const height = Math.min(DAM_MOST, d.height, 14 + Math.round(live.regions.length * 0.7));
  const feeds: [number, number][] = [];
  [0.34, 0.2, 0.12, 0.08].forEach((share, k) => {
    const i = d.below[k];
    if (i === undefined) return;
    const flow = ramp(d.river, 0, 12) * lerp(0.6, 1.1, height / DAM_MOST);
    const dry = sim.land.isDry(i) ? 1.5 : 1;
    const more = Math.round(sim.ground.capacity[i] * share * flow * dry);
    if (more >= 10) feeds.push([i, more]);
  });
  if (feeds.length === 0) return null;
  // The lake: as long as the water stands, and a few hundred meters wide.
  const lake = (d.water / 1000) * (height / d.height) * (0.3 + height / 60);
  for (const i of [d.region, ...d.above.filter((x) => x !== d.region)].slice(0, 2)) {
    const { area } = sim.land.s.regions;
    const less = Math.max(
      5,
      Math.round(sim.ground.capacity[i] * Math.min(0.4, (3 * lake) / area[i])),
    );
    const same = feeds.find((f) => f[0] === i);
    if (same) same[1] -= less;
    else feeds.push([i, -less]);
  }
  const field = d.below[0];
  const seat = sim.seatOf(d.region);
  const base = seat >= 0 ? sim.settlementName(seat) : live.country;
  return {
    kind: 'dam',
    motive: 'hunger',
    region: d.region,
    regions: [d.region],
    reach: [...new Set([...feeds.map((f) => f[0])])],
    dir: d.dir,
    line: [],
    length: height * 6,
    height,
    need: 0.13 * height * height * height + 500,
    because: [
      cause,
      ...before(sim, old),
      {
        fact: oneOf(sim, 'dam', [
          `the fields of ${sim.place(field)} fed no more mouths, and ${riverIn(sim, d.region)} ran past them to the sea`,
          `in spring ${riverIn(sim, d.region)} drowned the fields of ${sim.place(field)}, and in late summer they cracked for want of it`,
          `${riverIn(sim, d.region)} ran full past ${sim.place(field)} in the months when nothing grew, and was a string of pools when the corn stood in the ear`,
          `two dry summers in a row had left the lower fields of ${sim.place(field)} bare, with ${riverIn(sim, d.region)} in sight of them`,
          `the ditches of ${sim.place(field)} took what ${riverIn(sim, d.region)} gave them, and it never gave enough after midsummer`,
        ]),
      },
    ],
    want: 1.3,
    name: ['the Dam of {0}', base],
    what: `, a dam ${height} m high across ${riverIn(sim, d.region)} in ${sim.place(d.region)}`,
    verb: 'build',
    dam: d.id,
    feeds: feeds.filter((f) => f[1] !== 0),
  };
}

/** Whether what stood there was left long enough ago to be tried again. */
const recentlyLeft = (sim: Sim, w: LiveWork, years: number): boolean =>
  w.rec.ended >= 0 && sim.year - w.rec.ended >= years;

/** Raids on a realm that are still remembered in one of its districts: the event and who came. */
function raids(sim: Sim, live: LiveRealm, region: number): { event: number; by: number }[] {
  const out: { event: number; by: number }[] = [];
  for (const b of sim.blows[region]) {
    const e = sim.events[b.event];
    if (!['battle', 'siege', 'settlement-sacked'].includes(e.kind) || sim.year - e.year > 90)
      continue;
    const by = Number(e.who.find((w) => w.role === 'attacker')!.ref.slice(6));
    if (e.who.some((w) => w.role === 'defender' && w.ref === `realm/${live.id}`))
      out.push({ event: e.id, by });
  }
  return out;
}

/** A wall where the same neighbor has come more than once, or has taken land and may come again. */
function wall(sim: Sim, live: LiveRealm): Plan | null {
  const walled = new Set(present(sim, 'wall').flatMap((w) => w.rec.regions));
  let best: { region: number; foe: number; events: number[]; score: number } | null = null;
  for (const i of live.regions) {
    if (walled.has(i)) continue;
    const foes = new Set(sim.ground.ways[i].filter((w) => !w.bySea).map((w) => sim.owner[w.to]));
    for (const foe of foes) {
      if (foe < 0 || foe === live.id || sim.realms[foe].overlord === live.id) continue;
      const near = [i, ...sim.ground.ways[i].filter((w) => sim.owner[w.to] === live.id).map((w) => w.to)]; // prettier-ignore
      const events = new Set(near.flatMap((x) => raids(sim, live, x).filter((y) => y.by === foe).map((y) => y.event))); // prettier-ignore
      const rel = sim.known(live.id, foe);
      for (const c of rel?.claims ?? [])
        if (
          c.by === live.id &&
          c.kind === 'land' &&
          c.heirOf === undefined &&
          recent(sim, c.event, 90)
        )
          events.add(c.event);
      const wars = new Set([...events].map((e) => sim.events[e].war ?? -e));
      if (events.size < 2 || wars.size < 2) continue;
      const score = events.size + sim.people[i] / 4000;
      if (!best || score > best.score)
        best = { region: i, foe, events: [...events].sort((a, b) => a - b), score };
    }
  }
  if (!best) return null;
  const { foe } = best;
  const line = border(sim, live, foe, best.region);
  if (!line) return null;
  const height = Math.min(9, 4 + Math.round(live.regions.length / 20));
  const events = best.events.slice(-2);
  const F = `{realm/${foe}}`;
  const how = (e: number, k: number): string => {
    const { kind } = sim.events[e];
    const first = sim.events[events[0]].year;
    return k === 0
      ? kind === 'settlement-sacked'
        ? `${F} had come over that border and plundered`
        : `${F} had come over that border`
      : `it had come again, ${counted(sim.events[e].year - first, 'year')} later`;
  };
  const named = sim.persons[live.ruler].rec.name;
  return {
    kind: 'wall',
    motive: 'raids',
    region: best.region,
    regions: [...new Set(line.bars.map((x) => x[0]))],
    reach: [...new Set(line.bars.map((x) => x[1]))],
    dir: line.middle,
    line: line.points.flat(),
    length: Math.round(line.km * 1000),
    height,
    need: line.km * 16 * height,
    because: [
      ...events.map((event, k) => ({ event, how: how(event, k) })),
      // Whoever builds along an older wall sees it, however old it is.
      ...before(sim, sim.works[line.after], Infinity),
    ],
    want: 1.6,
    name: sim.claimText(`wall/${sim.names.names[named].text}`)
      ? ["{0}'s Wall", named]
      : ['the Wall of {0}', live.country],
    what: `, a wall of ${Math.round(line.km)} km with a ditch before it, against ${F}`,
    verb: 'raise',
    foe,
    bars: line.bars,
    ...(line.after >= 0 ? { after: line.after } : {}),
  };
}

/** Longest wall anyone tries (km), and the farthest two points of it lie apart. */
const WALL_MOST = 160;
const WALL_STEP = 60;

/** The last wall across each way between two districts, whichever side it was built from. */
function walls(sim: Sim): ReadonlyMap<number, LiveWork> {
  const out = new Map<number, LiveWork>();
  for (const w of sim.works)
    if (w.rec.kind === 'wall') for (const [a, b] of w.plan.bars!) out.set(pair(a, b), w);
  return out;
}

/**
 * A line along the border with a neighbor round one district, between its middles and theirs. It ends
 * where another wall stands or lies. One such wall it may take up and go on with, if that one is lost
 * or was never finished: `after`, −1 for none.
 */
function border(
  sim: Sim,
  live: LiveRealm,
  foe: number,
  start: number,
): { points: Dir[]; bars: [number, number][]; km: number; middle: Dir; after: number } | null {
  const { land } = sim;
  const { radius } = land.s.source;
  const pairs: { bar: [number, number]; at: Dir }[] = [];
  for (const i of live.regions)
    for (const w of sim.ground.ways[i])
      if (!w.bySea && w.work < 0 && sim.owner[w.to] === foe)
        pairs.push({ bar: [i, w.to], at: between(land.dir(i), land.dir(w.to), 0.5) });
  const old = walls(sim);
  let after = -1;
  const free = ({ bar }: { bar: [number, number] }): boolean => {
    const w = old.get(pair(...bar));
    return !w || w.rec.id === after || (after < 0 && w.rec.ended >= 0);
  };
  const first = pairs.findIndex((p) => p.bar[0] === start && free(p));
  if (first < 0) return null;
  const takesUp = ({ bar }: { bar: [number, number] }): void => {
    after = old.get(pair(...bar))?.rec.id ?? after;
  };
  takesUp(pairs[first]);
  const path = pairs.splice(first, 1);
  let length = 0;
  while (pairs.length > 0) {
    // The next point off either end, the nearest first.
    let pick = -1;
    let head = false;
    let least = WALL_STEP;
    pairs.forEach((p, k) => {
      const [a, b] = [path[0], path[path.length - 1]].map((x) => apartKm(x.at, p.at, radius));
      const d = Math.min(a, b);
      if (d < least) [pick, head, least] = [k, a < b, d];
    });
    if (pick < 0 || length + least > WALL_MOST || !free(pairs[pick])) break;
    takesUp(pairs[pick]);
    const [next] = pairs.splice(pick, 1);
    if (head) path.unshift(next);
    else path.push(next);
    length += least;
  }
  if (path.length < 2 || length < 12) return null;
  return {
    // Two stretches of a border may have the same middle, to the last figure.
    points: path
      .map((p) => p.at)
      .filter((at, k, all) => k === 0 || at.some((x, j) => x !== all[k - 1][j])),
    bars: path.map((p) => p.bar),
    km: length,
    middle: path[path.length >> 1].at,
    after,
  };
}

/** A way through narrow water: to a holy place, to the court, or to a neighbor of the same realm. */
function causeway(sim: Sim, live: LiveRealm): Plan | null {
  const laid = present(sim, 'causeway');
  const holy = live.rec.faith >= 0 ? sim.faiths[live.rec.faith].rec.holySite : -1;
  let best: { a: number; b: number; km: number; motive: WorkMotive; want: number } | null = null;
  for (const n of workSites(sim.land).narrows) {
    if (sim.owner[n.a] !== live.id || sim.owner[n.b] !== live.id) continue;
    if (laid.some((w) => w.rec.regions.includes(n.a) && w.rec.regions.includes(n.b))) continue;
    if (sim.seatOf(n.a) < 0 || sim.seatOf(n.b) < 0) continue;
    const has = (x: number): boolean => x === n.a || x === n.b;
    // `b` is where it leads.
    const [a, b] = has(holy) ? [holy === n.a ? n.b : n.a, holy] : has(live.capitalRegion) ? [n.a === live.capitalRegion ? n.b : n.a, live.capitalRegion] : sim.people[n.a] > sim.people[n.b] ? [n.a, n.b] : [n.b, n.a]; // prettier-ignore
    const motive = has(holy) ? 'holy place' : has(live.capitalRegion) ? 'court' : 'crossing';
    if (motive === 'crossing' && Math.min(sim.people[a], sim.people[b]) < 250) continue;
    const want = { 'holy place': 1, court: 0.6, crossing: 0.12 }[motive];
    if (!best || want > best.want) best = { a, b, km: n.km, motive, want };
  }
  if (!best) return null;
  const { a, b, motive, want } = best;
  const old = older(sim, (w) => w.kind === 'causeway' && w.regions.includes(a) && w.regions.includes(b)); // prettier-ignore
  if (old && !recentlyLeft(sim, old, 150)) return null;
  const [x, y] = [a, b].map((i) => `{settlement/${sim.seatOf(i)}}`);
  const f = `the {faith/${live.rec.faith}}`;
  const took = live.tookFaith;
  const won = Math.max(sim.lastOwnerEvent[a], sim.lastOwnerEvent[b]);
  const both: Cause[] = recent(sim, won, 100)
    ? [{ event: won, how: `{realm/${live.id}} had come to hold both shores` }]
    : [];
  // Two shores that always had each other need more than that to be joined.
  if (motive === 'crossing' && both.length === 0) return null;
  const because: Cause[] =
    motive === 'holy place'
      ? [
          took?.faith === live.rec.faith && recent(sim, took.event, 120)
            ? { event: took.event, how: `{realm/${live.id}} had taken up ${f}` }
            : {
                event: live.since,
                how: `{person/${live.ruler}} had come to rule, and held to ${f}`,
              },
          {
            fact: `the holy place of ${f} lay over the water, and boats with pilgrims went down there every autumn`,
          },
        ]
      : motive === 'court'
        ? [
            both[0] ?? { event: live.since, how: `{person/${live.ruler}} had come to rule` },
            {
              fact: `the court of {realm/${live.id}} at ${y} lay across the water from ${x}, and in a storm no message came through`,
            },
          ]
        : [
            ...both,
            {
              fact: oneOf(sim, 'causeway', [
                `${x} and ${y} lived by each other's markets, and the ferry was drawn up half the winter`,
                `the ferry between ${x} and ${y} had gone down with everyone in it`,
                `at the lowest water one could see the ground from ${x} almost to ${y}`,
              ]),
            },
          ];
  return {
    kind: 'causeway',
    motive,
    region: b,
    regions: [a, b],
    reach: [a, b],
    dir: between(sim.land.dir(a), sim.land.dir(b), 0.5),
    line: [...sim.land.dir(a), ...sim.land.dir(b)],
    length: Math.round(best.km * 1000),
    height: 5,
    need: best.km * 330,
    because: [...because, ...before(sim, old)],
    want,
    name: ['the Causeway of {0}', sim.settlementName(sim.seatOf(b))],
    what: `, a causeway of ${Math.round(best.km)} km through the water from ${x} to ${y}`,
    verb: 'lay',
    opens: [{ a, b, cost: Math.round(best.km * 11.5) / 10 }],
  };
}

/** One district made to feed more, for one that has hungered: its slopes cut into steps, or its marsh drained. */
function fields(
  sim: Sim,
  live: LiveRealm,
  kind: 'terraces' | 'drain',
  gain: (region: number) => number,
): { region: number; more: number; cause: Cause } | null {
  const taken = new Set(present(sim, kind).map((w) => w.rec.region));
  let best: { region: number; more: number; cause: Cause } | null = null;
  for (const i of live.regions) {
    if (taken.has(i) || sim.people[i] < 150 || sim.corruption[i] > 0.2 || sim.seatOf(i) < 0)
      continue;
    const more = Math.round(gain(i));
    if (more < 40 || (best && more <= best.more) || crowd(sim, i) < 0.78) continue;
    const cause = hunger(sim, live, i);
    if (cause) best = { region: i, more, cause };
  }
  return best;
}

function terraces(sim: Sim, live: LiveRealm): Plan | null {
  const { relief, moisture } = sim.land.s.regions;
  const at = fields(sim, live, 'terraces', (i) =>
    relief[i] < 22 || moisture[i] < 0.25
      ? 0
      : sim.ground.capacity[i] * 0.4 * ramp(relief[i], 15, 70) * ramp(moisture[i], 0.2, 0.5),
  );
  if (!at) return null;
  const { region, more, cause } = at;
  const old = older(sim, (w) => w.kind === 'terraces' && w.region === region);
  if (old && !recentlyLeft(sim, old, 60)) return null;
  const seat = sim.seatOf(region);
  return {
    kind: 'terraces',
    motive: 'hunger',
    region,
    regions: [region],
    reach: [region],
    dir: beside(
      sim,
      region,
      `terraces/${sim.works.length}`,
      sim.settlements[seat].rec.dir,
      0.03,
      0.1,
    ),
    line: [],
    length: Math.round(Math.min(3500, 600 + 140 * Math.sqrt(more))),
    height: 2,
    need: more * 14,
    because: [
      cause,
      ...before(sim, old),
      {
        fact: oneOf(sim, 'terraces', [
          `the valley floor of ${sim.place(region)} was full, and there was only the slope left`,
          `every level field of ${sim.place(region)} was plowed to its edge, and the young had begun to go elsewhere`,
          `there was sun and good earth on the slopes of ${sim.place(region)}, and every rain washed some of it down`,
          `in ${sim.place(region)} three families shared a farm that had fed one, and only goats used the hill`,
          `the slopes over ${sim.place(region)} had been cleared for firewood, and nothing was planted there yet`,
        ]),
      },
    ],
    want: 0.8,
    name: ['the Terraces of {0}', sim.settlementName(seat)],
    what: `, steps of field up the slopes of ${sim.place(region)}, for ${counted(Math.round(more / 10) * 10, 'more mouth')}`, // prettier-ignore
    verb: 'cut',
    feeds: [[region, more]],
  };
}

function drain(sim: Sim, live: LiveRealm): Plan | null {
  const { marsh, area, temperature } = sim.land.s.regions;
  const at = fields(sim, live, 'drain', (i) =>
    marsh[i] < 0.15 || temperature[i] < 1
      ? 0
      : Math.min(0.55 * sim.ground.capacity[i] + 60, area[i] * marsh[i] * 2.6),
  );
  if (!at) return null;
  const { region, more, cause } = at;
  const old = older(sim, (w) => w.kind === 'drain' && w.region === region);
  if (old && !recentlyLeft(sim, old, 60)) return null;
  const seat = sim.seatOf(region);
  const wide = Math.sqrt((more / 5.2 / 3.1416) * 1e6);
  return {
    kind: 'drain',
    motive: 'crowding',
    region,
    regions: [region],
    reach: [region],
    dir: beside(
      sim,
      region,
      `drain/${sim.works.length}`,
      sim.settlements[seat].rec.dir,
      0.04,
      0.14,
    ),
    line: [],
    length: Math.round(Math.min(9000, wide)),
    height: 2,
    need: more * 12,
    because: [
      cause,
      ...before(sim, old),
      {
        fact: oneOf(sim, 'drain', [
          `${sim.place(region)} was full up to the edge of the marsh, and the marsh was good soil under water`,
          `the best soil of ${sim.place(region)} lay under a foot of water, and there was no other left to give out`,
          `the cattle of ${sim.place(region)} sank to the belly in the only pasture that was nobody's yet`,
          `reeds grew higher than a rider in the marsh of ${sim.place(region)}, and where reeds grow so, barley will`,
          `a fever came up off the marsh of ${sim.place(region)} every summer, and there was land under it besides`,
        ]),
      },
    ],
    want: 0.7,
    name: ['the {0} Drains', sim.settlementName(seat)],
    what: `, ditches to take the water off the marsh of ${sim.place(region)}`,
    verb: 'dig',
    feeds: [[region, more]],
  };
}

/** Those who founded an empire or won one, as a cause to remember them by. */
function greatness(sim: Sim, person: number): Cause | null {
  const p = sim.persons[person].rec;
  if (!p.epithet || !['the Great', 'the Conqueror'].includes(p.epithet.text)) return null;
  return { event: p.epithet.event, how: renown(sim, p) };
}

/** A great mound for a founder or a conqueror who has died, or for one who will. */
function burial(sim: Sim, live: LiveRealm, u: number): Plan | null {
  const T = GREAT_WORKS_TUNING;
  const lean = LEANS[wayOf(kindOf(sim, live))].mound * sim.industry;
  const { rulers } = live.rec;
  const last = rulers[rulers.length - 2];
  const has = (p: number): boolean =>
    sim.monuments.some((m) => m.person === p && m.form === 'tomb') ||
    sim.works.some((w) => w.rec.person === p);
  if (last && last.to >= sim.year - TICK && live.wars.size === 0 && u < T.burial * lean) {
    const p = sim.persons[last.person].rec;
    const great = greatness(sim, p.id);
    // Whoever took a life does not raise a hill over it.
    const taken = p.deathEvent >= 0 && sim.events[p.deathEvent].kind === 'usurpation';
    if (
      great &&
      !taken &&
      p.died >= 0 &&
      p.deathEvent >= 0 &&
      live.regions.length >= 12 &&
      !has(p.id)
    )
      return mound(sim, live, p.id, 'burial', [
        { event: p.deathEvent, how: `{person/${p.id}} had died` },
        great,
      ]);
  }
  const { ruler } = live;
  if (u < T.own * lean && live.wars.size === 0 && sim.age(ruler) >= 45 && !has(ruler)) {
    const great = greatness(sim, ruler);
    if (great && live.regions.length >= 12)
      return mound(sim, live, ruler, 'own tomb', [
        great,
        { fact: `{person/${ruler}} was ${sim.age(ruler)}, and trusted no heir to do it` },
      ]);
  }
  return null;
}

function mound(
  sim: Sim,
  live: LiveRealm,
  person: number,
  motive: WorkMotive,
  because: Cause[],
): Plan {
  const { culture } = live.rec;
  const people = kindOf(sim, live);
  // A people builds its great graves one way: round, or in steps.
  const stepped =
    wayOf(people) !== 'stone' && sim.rng('great works/mounds').fork(`${culture}`).chance(0.45);
  const size = Math.min(1, live.regions.length / 90);
  const height = Math.round(stepped ? lerp(22, 58, size) : lerp(18, 45, size));
  const radius = Math.round(height * (stepped ? 1.6 : 2.3));
  const region = live.capitalRegion;
  const seat = sim.settlements[live.capital].rec;
  const what = wayOf(people) === 'stone' ? 'a hill of great stones' : stepped ? 'a stepped mound' : 'a round mound'; // prettier-ignore
  return {
    kind: 'mound',
    motive,
    region,
    regions: [region],
    reach: [region],
    dir: beside(sim, region, `great mound/${person}`, seat.dir, 0.05, 0.12),
    line: [],
    length: radius,
    height,
    need:
      (3.1416 * radius * radius * height) / 3 / (stepped || wayOf(people) === 'stone' ? 18 : 30),
    because,
    want: 1,
    name: [
      wayOf(people) === 'stone' ? 'the Stone Hill of {0}' : stepped ? 'the Stepped Hill of {0}' : 'the Great Mound of {0}', // prettier-ignore
      sim.persons[person].rec.name,
    ],
    what: `, ${what} ${height} m high near {settlement/${live.capital}}, ${motive === 'burial' ? `over the grave of {person/${person}}` : `for the day of ${sim.persons[person].rec.sex === 'f' ? 'her' : 'his'} own death`}`, // prettier-ignore
    verb: 'heap up',
    person,
    ...(stepped ? { steps: 4 + Math.round(height / 12) } : {}),
  };
}

// ---- The beginning ----

/** The share of a wall that runs where an older one did. */
function shared(old: LiveWork, plan: Plan): number {
  const were = new Set(old.plan.bars!.map(([a, b]) => pair(a, b)));
  return plan.bars!.filter(([a, b]) => were.has(pair(a, b))).length / plan.bars!.length;
}

function begin(sim: Sim, live: LiveRealm, plan: Plan): void {
  const id = sim.works.length;
  const { kind } = plan;
  const same = (w: GreatWork): boolean =>
    (kind === 'canal' && w.neck === plan.neck) || (kind === 'dam' && w.dam === plan.dam) || (['causeway', 'terraces', 'drain'].includes(kind) && w.kind === kind && w.region === plan.region); // prettier-ignore
  const old = plan.after !== undefined ? sim.works[plan.after] : plan.person === undefined ? older(sim, same) : undefined; // prettier-ignore
  // Of an older wall only the stretch the new one runs along is any help.
  const along = plan.after === undefined ? 1 : shared(old!, plan);
  // What was dug before is there still, less what the years have filled in.
  const kept =
    old && old.rec.ended >= 0
      ? (0.75 * along * Math.min(1, old.rec.done / old.rec.need)) /
        (1 + (sim.year - old.rec.ended) / 300)
      : 0;
  const men = hands(sim, live, plan.motive);
  const work = `{work/${id}}`;
  const e = sim.emit(
    'work-begun',
    plan.region,
    `{person/${live.ruler}} of {realm/${live.id}} ${oneOf(sim, null, [
      `set ${about(men)} people to`,
      `called up ${about(men)} people to`,
      `sent ${about(men)} people to`,
    ])} ${plan.verb} ${work}${plan.what}`,
    {
      who: [
        ['builder', `person/${live.ruler}`],
        ['realm', `realm/${live.id}`],
        ...(plan.person !== undefined && plan.person !== live.ruler
          ? ([['buried', `person/${plan.person}`]] as const)
          : []),
        ...(plan.foe !== undefined ? ([['feared', `realm/${plan.foe}`]] as const) : []),
      ],
      because: plan.because,
      effects: [{ what: 'founded', ref: `work/${id}` }],
      weight: 0.2 + Math.min(0.2, plan.need / 60_000),
    },
  );
  const [template, base] = plan.name;
  const text = sim.names.names[base].text;
  const name = sim.compose(
    `work/${id}`,
    'monument',
    live.rec.culture,
    { event: e.id },
    again(sim, template, text),
    [{ name: base }],
  );
  const need = Math.max(200, Math.round(plan.need * (1 - kept)));
  const rec: GreatWork = {
    id,
    kind,
    name,
    motive: plan.motive,
    realm: live.id,
    culture: live.rec.culture,
    builders: [{ person: live.ruler, from: sim.year }],
    person: plan.person ?? -1,
    neck: plan.neck ?? -1,
    dam: plan.dam ?? -1,
    region: plan.region,
    regions: [...plan.regions],
    reach: [...plan.reach],
    dir: [...plan.dir],
    line: [...plan.line],
    length: plan.length,
    height: plan.height,
    need,
    done: 0,
    hands: 0,
    dead: 0,
    fate: 'building',
    begun: sim.year,
    finished: -1,
    ended: -1,
    begunEvent: e.id,
    finishedEvent: -1,
    endedEvent: -1,
    after: old && old.rec.ended >= 0 ? old.rec.id : -1,
    trace: -1,
  };
  const war = plan.motive === 'lost fleet' ? (live.fleet?.war ?? -1) : -1;
  sim.works.push({ rec, plan, ruler: live.ruler, war, left: null });
  live.lastGreat = sim.year;
}

// ---- The years of labor ----

/** Every year: hands, harvests and lives go into what is being made, and some of it is given up. */
export function labor(sim: Sim): void {
  sendFleets(sim);
  for (const w of sim.works) {
    if (w.rec.fate !== 'building' || w.rec.begun === sim.year) continue;
    const live = sim.realms[w.rec.realm];
    const why = w.rec.done > 0 || live.rec.died >= 0 ? stops(sim, w, live) : null;
    if (why) {
      giveUp(sim, w, why);
      continue;
    }
    work(sim, w, live);
    if (w.rec.done >= w.rec.need) finish(sim, w, live);
  }
}

function work(sim: Sim, w: LiveWork, live: LiveRealm): void {
  const { rec } = w;
  const men = hands(sim, live, rec.motive);
  const r = sim.rng('great works/labor');
  live.hands = men;
  rec.hands = Math.max(rec.hands, men);
  rec.done = Math.min(rec.need, rec.done + men);
  const dead = Math.round(men * DEATHS[rec.kind] * r.range(0.4, 1.6));
  rec.dead += dead;
  const at = live.capitalRegion;
  sim.people[at] = Math.max(10, sim.people[at] - dead);
  const share = men / Math.max(1, live.people);
  // Bread for those who do not plow, and nobody at home to bring the harvest in.
  live.stress = clamp01(live.stress + 0.11 * share);
  const vain = rec.kind === 'mound' ? 2 : 1;
  live.cohesion = clamp01(live.cohesion - 0.08 * share * vain);
  if (sim.year - rec.begun === 9)
    sim.strikeRealm(
      live,
      rec.begunEvent,
      `${said(w)} had taken a hand from every house of {realm/${live.id}} for years`,
      0.22 * vain,
    );
}

/** The blows of this year that empty a building site. */
const blowNow = (sim: Sim, live: LiveRealm, kind: EventKind): Blow | undefined =>
  live.blows.find((b) => b.year >= sim.year - 1 && sim.events[b.event].kind === kind);

/** Why a work is not gone on with this year, or null. */
function stops(sim: Sim, w: LiveWork, live: LiveRealm): Cause[] | null {
  const { rec } = w;
  const R = `{realm/${rec.realm}}`;
  const r = sim.rng('great works/fates');
  if (live.rec.died >= 0) return [{ event: live.rec.endEvent, how: `${R} was gone` }];
  const lost = rec.regions.find((i) => sim.owner[i] !== live.id);
  if (lost !== undefined && rec.kind !== 'wall')
    return [{ event: sim.lastOwnerEvent[lost], how: `${sim.place(lost)} was no longer ${R}'s` }];
  if (rec.kind === 'wall' && sim.owner[rec.region] !== live.id)
    return [
      {
        event: sim.lastOwnerEvent[rec.region],
        how: `the land it was to guard was no longer ${R}'s`,
      },
    ];
  if (!lives(sim, live.ruler)) return null;
  if (live.ruler !== w.ruler) {
    // The heir cares, or does not.
    const p = sim.persons[live.ruler];
    const care = 0.3 + 0.45 * p.craft + (CARES[rec.motive] ?? 0) + 0.25 * (rec.done / rec.need);
    if (!r.chance(care))
      return [
        {
          event: live.since,
          how: `{person/${live.ruler}} had come to rule, and had other uses for the hands`,
        },
      ];
    w.ruler = live.ruler;
    rec.builders.push({ person: live.ruler, from: sim.year });
  }
  if (w.war >= 0 && sim.wars[w.war].end >= 0 && r.chance(0.12)) {
    const { events } = sim.wars[w.war];
    return [
      {
        event: events[events.length - 1],
        how: `{war/${w.war}} was over, and no fleet waited for it`,
      },
    ];
  }
  const war = [...live.wars][0];
  if (war !== undefined && war !== w.war && r.chance(rec.motive === 'raids' ? 0.03 : 0.09))
    return [{ event: sim.wars[war].events[0], how: `{war/${war}} needed the hands` }];
  const plague = blowNow(sim, live, 'plague');
  if (plague && r.chance(0.35)) return [{ event: plague.event, how: plague.how }];
  const famine = rec.motive === 'hunger' ? undefined : blowNow(sim, live, 'famine');
  if (famine && r.chance(0.35)) return [{ event: famine.event, how: famine.how }];
  if (live.cohesion < 0.38 && r.chance(0.12))
    return [
      ...sim.causesOf(live.blows, 1).filter((c) => 'event' in c && c.event !== rec.begunEvent),
      { fact: `{realm/${live.id}} was at odds with itself` },
    ];
  const fault = HAZARD[rec.kind];
  if (
    fault &&
    r.chance(fault.chance * (rec.kind === 'canal' ? clamp(rec.need / 20_000, 0.3, 3) : 1))
  )
    return [{ fact: r.pick(fault.facts) }];
  if (sim.year - rec.begun > 45 && r.chance(0.08))
    return [
      {
        fact: `it had been dug at for ${counted(sim.year - rec.begun, 'year')}, and those who had wanted it were dead`,
      },
    ];
  return null;
}

/** How much more, or less, an heir cares for a work begun for this. */
const CARES: Partial<Record<WorkMotive, number>> = {
  hunger: 0.15,
  raids: 0.2,
  burial: 0.1,
  'holy place': 0.1,
  'own tomb': -0.15,
  'lost fleet': -0.1,
};

/** What the ground does to a work before it is done. */
const HAZARD: Partial<Record<WorkKind, { chance: number; facts: readonly string[] }>> = {
  canal: {
    chance: 0.012,
    facts: [
      'the sides of the cut slid in faster than the earth could be carried out',
      'they had come upon rock that no pick would bite',
      'water rose in the cut from below, and nobody knew how to keep it out',
      'a wet winter had filled the cut with mud from end to end',
      'they had dug toward a hill that was higher than anyone had said',
    ],
  },
  dam: {
    chance: 0.01,
    facts: [
      'a spring flood had carried off all that stood of it',
      'the river had found a way under it',
      'one flank of it had slid down into the river bed while the masons slept',
      'ice had come down in the thaw and broken the timber it was built with',
    ],
  },
  causeway: {
    chance: 0.012,
    facts: [
      'the sea took back every winter what had been laid in summer',
      'the bottom fell away in the middle, and the stones went down without an end',
      'the current ran so hard in the gap that was left that no stone stayed in it',
    ],
  },
  drain: {
    chance: 0.006,
    facts: [
      'the water stood higher in the river than in the marsh, and ran back in',
      'the sides of the ditches would not stand, and what was dug by day had closed by morning',
      'a flood had filled every ditch with sand',
    ],
  },
};

const DONE: readonly [number, string][] = [
  [0.12, 'when it had hardly been begun'],
  [0.37, 'with about a quarter of it done'],
  [0.62, 'with about half of it done'],
  [0.88, 'with most of it done'],
  [2, 'when it was all but done'],
];
const shareWords = (rec: GreatWork): string =>
  DONE.find(([most]) => rec.done / rec.need < most)![1];

const deadWords = (rec: GreatWork): string =>
  rec.dead > 0
    ? `; ${rec.dead < 10 ? counted(rec.dead, 'worker') : lostWords(rec.dead)} had died at it`
    : '';

function giveUp(sim: Sim, w: LiveWork, because: Cause[]): void {
  const { rec } = w;
  const live = sim.realms[rec.realm];
  const e = sim.emit(
    'work-given-up',
    rec.region,
    `The work on ${said(w)} was given up after ${counted(sim.year - rec.begun, 'year')}, ${shareWords(rec)}${deadWords(rec)}`,
    {
      who: live.rec.died < 0 ? [['realm', `realm/${live.id}`]] : [],
      because: [
        ...because,
        {
          event: rec.begunEvent,
          how: oneOf(
            sim,
            null,
            [
              'it had been begun and was not done',
              'it had taken longer than anyone had said when it was begun',
              `${about(rec.hands)} people had been kept from their fields for it`,
              'nothing of it was of use before all of it was done',
            ],
            wasStopped,
          ),
        },
      ],
      effects: [{ what: 'ended', ref: ref(w), text: 'was left as it lay' }],
      weight: 0.14 + Math.min(0.16, rec.done / 60_000),
    },
  );
  rec.fate = 'given up';
  rec.ended = sim.year;
  rec.endedEvent = e.id;
  live.hands = 0;
  if (live.rec.died >= 0) return;
  live.lastGreat = sim.year;
  live.cohesion = clamp01(live.cohesion - 0.03);
  // From here on it is not the labor that is held against it, but that it was for nothing.
  if (rec.done > 0.2 * rec.need) {
    live.blows = live.blows.filter((b) => b.event !== rec.begunEvent);
    sim.strikeRealm(
      live,
      e.id,
      `${said(w)} had cost {realm/${live.id}} ${counted(sim.year - rec.begun, 'year')} and ${wasOf(rec)} of no use to anyone`,
      0.3,
    );
  }
}

// ---- What a finished work changes ----

const RESULT: Readonly<Record<WorkKind, readonly string[]>> = {
  canal: [
    ', and the first ships went through it from water to water',
    ', and ships were drawn through it by oxen on the bank',
    ', and pilots from both shores quarreled over who was to take the ships through',
    ', and gulls from the one sea followed the boats to the other',
  ],
  dam: [
    ', and the water rose behind it',
    ', and by the next summer there was a lake where the valley had been',
    ', and the gates were opened for the first time in the dry month',
    ', and the river below it ran at one height all year',
    ', and the farms whose land lay under the lake were given other land below it',
  ],
  wall: [
    ', and a watch was set on it',
    ', and fires were kept on it every night',
    ', and from then on carts went through at its gates and nowhere else',
    ', and those who watched on it were given land behind it',
  ],
  mound: [
    '',
    ', and grass was sown on it',
    ', and nothing was built within sight of it',
    ', and the ground the earth had been taken from filled with water',
    ', and it could be seen a day before one came to it',
  ],
  causeway: [
    ', and the first carts went over it dry',
    ', and the ferrymen went looking for other work',
    ', and cattle were driven over it to market before winter',
  ],
  terraces: [
    ', and the first harvest was brought in from them',
    ', and barley stood where goats had climbed',
    ', and every family that had cut a step was given one',
    ', and water was led from step to step in wooden channels',
    ', and beans were planted along the edges',
  ],
  drain: [
    ', and the first furrow was cut where reeds had stood',
    ', and cattle went where a boat had been needed',
    ', and the ground sank by a hand and bore a heavy harvest',
    ', and the new fields were shared out by lot',
    ', and geese that had nested there looked for other water',
  ],
};

function finish(sim: Sim, w: LiveWork, live: LiveRealm): void {
  const { rec, plan } = w;
  const alive = live.ruler;
  const effects: Effect[] = [{ what: 'changed', ref: ref(w), text: 'was done' }];
  const many = rec.builders.length;
  const e = sim.emit(
    'work-finished',
    rec.region,
    `${said(w)} ${wasOf(rec)} done after ${counted(sim.year - rec.begun, 'year')}${many > 1 ? ` under ${counted(many, 'ruler')}` : ''}${oneOf(sim, rec.kind, RESULT[rec.kind], wasDone)}${deadWords(rec)}`,
    {
      who: [
        ...(lives(sim, alive) ? ([['builder', `person/${alive}`]] as const) : []),
        ['realm', `realm/${live.id}`],
      ],
      because: [
        {
          event: rec.begunEvent,
          how: oneOf(
            sim,
            null,
            [
              `${about(rec.hands)} people had worked at it`,
              `${about(rec.hands)} people had been called to it from every district`,
              `${about(rec.hands)} people had lived in huts beside it`,
              `the realm had fed ${about(rec.hands)} people there`,
              `in its busiest year ${about(rec.hands)} people were at it`,
            ],
            wasDone,
          ),
        },
      ],
      effects,
      weight: 0.3 + Math.min(0.25, rec.need / 60_000),
    },
  );
  rec.fate = 'standing';
  rec.finished = sim.year;
  rec.finishedEvent = e.id;
  live.hands = 0;
  live.lastGreat = sim.year;
  live.cohesion = clamp01(live.cohesion + 0.05);
  if (lives(sim, alive) && rec.kind !== 'mound' && rec.need >= 1500)
    earn(sim, alive, 'the Builder', e.id);
  const ground = sim.ground.by(sim.year, e.id);
  for (const { a, b, cost } of plan.opens ?? [])
    ground.openWay(rec.id, a, b, cost, rec.kind === 'canal');
  for (const [region, people] of plan.feeds ?? []) {
    ground.feed(rec.id, region, people);
    effects.push({
      what: people > 0 ? 'gained' : 'lost',
      ref: `region/${region}`,
      text: people > 0 ? `could feed ${people} more` : `could feed ${-people} fewer`,
    });
  }
  if (rec.kind === 'canal') openMouths(sim, w, e);
  if (rec.kind === 'dam') drown(sim, w, e);
  if (rec.kind === 'causeway') {
    const [a, b] = rec.regions;
    for (const i of [a, b])
      effects.push({ what: 'gained', ref: `region/${i}`, text: 'could be reached on foot over the water' }); // prettier-ignore
  }
  if (rec.kind === 'wall')
    for (const i of rec.regions)
      effects.push({ what: 'gained', ref: `region/${i}`, text: 'had a wall before it' });
  if (rec.kind === 'mound')
    effects.push({ what: 'gained', ref: `region/${rec.region}`, text: 'had it in sight from every farm' }); // prettier-ignore
}

/** Where a canal meets the water, ships wait and are looked after: a landing, and a town if there was none. */
function openMouths(sim: Sim, w: LiveWork, e: HistoryEvent): void {
  const { rec } = w;
  const n = workSites(sim.land).necks[rec.neck];
  const opened = new Set<number>();
  for (const site of new Set(n.mouths)) {
    if (!site || sim.culture[site.region] < 0) continue;
    const { region } = site;
    let id = standingAt(sim, site);
    if (id < 0 && DWELLS[sim.kindIn(region)!] === 'above') {
      const why = { event: e.id, how: `ships waited there for their turn through ${said(w)}` };
      if (settle(sim, region, [why], sim.culture[region], -1, site) > 0) id = standingAt(sim, site);
    }
    // Both mouths of a short one may lie in one district: it has the harbor once.
    if (id < 0 && opened.has(region)) continue;
    opened.add(region);
    sim.ground.by(sim.year, e.id).openPort(rec.id, region, 0.75, id >= 0 ? site.place : -1);
    e.effects.push({
      what: 'gained',
      ref: id >= 0 ? `settlement/${id}` : `region/${region}`,
      text: `lay at the mouth of the canal`,
    });
    if (id >= 0) sim.settlements[id].pull *= 1.6;
  }
}

/** The village that stood where the lake is. */
function drown(sim: Sim, w: LiveWork, e: HistoryEvent): void {
  const { rec } = w;
  const d = workSites(sim.land).dams[rec.dam];
  const { radius } = sim.land.s.source;
  const near = Math.max(4, d.water / 1000 + 1.5);
  const above = d.above.length > 0 ? d.above : [d.region];
  let found = -1;
  let least = near;
  for (const i of above)
    for (const id of sim.standing[i]) {
      const s = sim.settlements[id];
      if (!['river bank', 'ford', 'open ground'].includes(s.site.kind)) continue;
      const far = apartKm(s.rec.dir, d.dir, radius);
      if (far < least && !sim.living.some((x) => x.capital === id)) [found, least] = [id, far];
    }
  if (found < 0) return;
  sim.settlements[found].spent = 'drowned';
  abandon(sim, found, [{ event: e.id, how: `the water behind ${said(w)} had risen over its fields and its doors` }], 0.12); // prettier-ignore
}

// ---- What others make of it ----

const standing = (w: LiveWork): boolean => w.rec.fate === 'standing';

/** The key of two realms, whichever comes first. */
const pair = (a: number, b: number): number => (a < b ? a * 32768 + b : b * 32768 + a);

/** Notes that two realms meet by a way a work opened: `surveyBorders` asks this at every such way. */
export function joinBy(sim: Sim, a: number, b: number, work: number): void {
  sim.joined.set(pair(a, b), work);
}
/** The work by which two realms meet, if one does, and whether they meet nowhere else. */
export function joining(sim: Sim, a: number, b: number): { work: LiveWork; only: boolean } | null {
  const id = sim.joined.get(pair(a, b));
  if (id === undefined || !standing(sim.works[id])) return null;
  const [x, y] = [a, b].map((i) => sim.realms[i].regions.length);
  const [from, to] = x < y ? [a, b] : [b, a];
  const only = !sim.realms[from].regions.some((i) =>
    sim.ground.ways[i].some(
      (w) => w.work < 0 && sim.owner[w.to] === to && (!w.bySea || w.cost < STRAIT),
    ),
  );
  // Nobody calls a way short that has been there for two hundred years.
  return only || recent(sim, sim.works[id].rec.finishedEvent, 200)
    ? { work: sim.works[id], only }
    : null;
}
/** That a work brought two realms together, as a cause of what they do; empty where none did. */
export function broughtTogether(sim: Sim, a: number, b: number): Cause[] {
  const by = joining(sim, a, b);
  if (!by) return [];
  const { rec } = by.work;
  const what = rec.kind === 'canal' ? 'ships' : 'carts';
  return [
    {
      event: rec.finishedEvent,
      how: by.only
        ? `${said(by.work)} had made neighbors of {realm/${a}} and {realm/${b}}`
        : `${said(by.work)} had shortened the way of their ${what} to each other`,
    },
  ];
}

/** How an army that came by a way a work opened got there, as a cause; empty where it came otherwise. */
export function cameBy(sim: Sim, from: number, at: number, realm: number): Cause[] {
  const ways = sim.ground.ways[from].filter((w) => w.to === at);
  if (ways.length === 0 || !ways.some((w) => w.work >= 0)) return [];
  const best = ways.reduce((a, b) => (b.cost < a.cost ? b : a));
  if (best.work < 0) return [];
  const w = sim.works[best.work];
  return [
    {
      event: w.rec.finishedEvent,
      how: best.bySea
        ? `the ships of {realm/${realm}} had come through ${said(w)}`
        : `{realm/${realm}} had marched over ${said(w)}`,
    },
  ];
}

/** The manned wall between two districts, seen from outside, or null. */
export function wallBefore(sim: Sim, at: number, from: number): LiveWork | null {
  for (const w of sim.works)
    if (
      w.rec.kind === 'wall' &&
      standing(w) &&
      !w.left &&
      w.plan.bars!.some(([inside, outside]) => inside === at && outside === from)
    )
      return w;
  return null;
}
export const heldBehind = (w: LiveWork, realm: number): Cause => ({
  event: w.rec.finishedEvent,
  how: `{realm/${realm}} had stood behind ${said(w)}`,
});

/** An army is through a wall: now and then what it broke is not mended. */
export function breach(sim: Sim, w: LiveWork, by: LiveRealm, battle: HistoryEvent): void {
  if (!sim.rng('great works/fates').chance(0.3)) return;
  fail(sim, w, [{ event: battle.id, how: `{realm/${by.id}} had won the fight before it` }], `The host of {realm/${by.id}} broke down ${said(w)} for the length of an hour's walk, and nobody closed the gap`); // prettier-ignore
}

/** Tolls and trade at the mouths of canals, added to what each district's towns are due. */
export function tolls(sim: Sim, due: Float64Array): void {
  for (const w of sim.works) {
    if (w.rec.kind !== 'canal' || !standing(w) || w.left) continue;
    const holder = sim.owner[w.rec.region];
    let folk = 0;
    for (const i of w.rec.reach) folk += sim.people[i];
    const n = workSites(sim.land).necks[w.rec.neck];
    for (const site of new Set(n.mouths))
      if (site) due[site.region] += Math.min(3500, 400 + 0.12 * folk);
    if (holder >= 0) sim.realms[holder].stress = clamp01(sim.realms[holder].stress - 0.004);
  }
}

/** The canal a settlement lies at the mouth of, as a cause of its size. */
export function atMouth(sim: Sim, settlement: number): Cause[] {
  const { site } = sim.settlements[settlement];
  for (const w of sim.works)
    if (w.rec.kind === 'canal' && standing(w))
      if (workSites(sim.land).necks[w.rec.neck].mouths.includes(site))
        return [{ event: w.rec.finishedEvent, how: `every ship through ${said(w)} stopped there` }];
  return [];
}
/** The settlements at the mouths of all canals that ships go through. */
export function atMouths(sim: Sim): ReadonlySet<number> {
  const out = new Set<number>();
  for (const w of sim.works)
    if (w.rec.kind === 'canal' && standing(w))
      for (const site of workSites(sim.land).necks[w.rec.neck].mouths)
        if (site) out.add(standingAt(sim, site));
  return out;
}

/** The young work that lets a district feed more, as a cause of what grows there. */
export function fedBy(sim: Sim, region: number): Cause[] {
  for (const w of sim.works)
    if (standing(w) && sim.year - w.rec.finished <= 80)
      if (w.plan.feeds?.some(([i, more]) => i === region && more > 0))
        return [{ event: w.rec.finishedEvent, how: `${said(w)} had made new fields there` }];
  return [];
}

/** A work that fed a district until not long ago, as a cause of its hunger. */
export function lostTo(sim: Sim, region: number): Cause[] {
  for (const w of sim.works)
    if (w.rec.fate === 'failed' && sim.year - w.rec.ended <= 40)
      if (w.plan.feeds?.some(([i, more]) => i === region && more > 0))
        return [{ event: w.rec.endedEvent, how: `the fields ${said(w)} had made were gone` }];
  return [];
}

/** What works do to a year's harvest: dams make up for some of the rain, and a building site takes hands. */
export function water(sim: Sim): void {
  for (const w of sim.works) {
    if (w.rec.fate === 'building') for (const i of w.rec.regions) sim.harvest[i] *= 0.94;
    else if (w.rec.kind === 'dam' && standing(w))
      for (const [i, more] of w.plan.feeds!)
        if (more > 0) sim.harvest[i] = 1 - 0.45 * (1 - Math.min(1, sim.harvest[i]));
  }
}

/** A realm would have what a canal brings in: its tolls, as a reason for war. */
export function tollsOf(
  sim: Sim,
  a: LiveRealm,
  b: LiveRealm,
): { region: number; cause: Cause; work: string } | null {
  // prettier-ignore
  for (const w of sim.works) {
    if (w.rec.kind !== 'canal' || !standing(w) || w.left) continue;
    if (sim.owner[w.rec.region] !== b.id) continue;
    if (!w.rec.reach.some((i) => sim.owner[i] === a.id)) continue;
    return {
      region: w.rec.region,
      work: said(w),
      cause: {
        event: w.rec.finishedEvent,
        how: `every ship of {realm/${a.id}} that went through ${said(w)} paid {realm/${b.id}} for it`,
      },
    };
  }
  return null;
}

// ---- How a work is lost ----

/** Every few years: who still looks after what was made, and what the years and the water take. */
export function wear(sim: Sim): void {
  const r = sim.rng('great works/wear');
  for (const w of [...sim.works]) {
    const { rec } = w;
    if (!standing(w) || rec.kind === 'mound' || rec.finished === sim.year) continue;
    const why = untended(sim, w);
    // Why nobody looks after it now, which need not be why they stopped.
    w.left = why && { year: w.left?.year ?? sim.year, because: why };
    const [kept, left] = LOST[rec.kind];
    if (!r.chance(w.left ? left : kept)) continue;
    // A year or two without care does no harm.
    if (w.left && sim.year - w.left.year < 10) continue;
    decay(sim, w, w.left);
  }
}

/** Why nobody looks after a work, or null where someone does. */
function untended(sim: Sim, w: LiveWork): Cause[] | null {
  const { rec } = w;
  const at =
    rec.kind === 'wall' ? (rec.regions.find((i) => sim.owner[i] >= 0) ?? rec.region) : rec.region;
  const holder = sim.owner[at];
  const last = sim.lastOwnerEvent[at];
  const known = (how: string, fact: string): Cause[] => [
    last >= 0 && recent(sim, last, 60) ? { event: last, how } : { fact },
  ];
  if (sim.people[at] < 60) {
    const [blow] = sim.causesOf(sim.blows[at], 1);
    return [...(blow ? [blow] : []), { fact: 'hardly anyone lived there any more' }];
  }
  if (holder < 0) return known('nobody ruled there any more', 'nobody ruled there');
  if (rec.kind === 'wall') {
    const guards = w.plan.bars!.some(
      ([i, o]) => sim.owner[i] >= 0 && sim.owner[o] !== sim.owner[i],
    );
    if (!guards) return known(`{realm/${holder}} held the land on both sides of it`, `{realm/${holder}} held the land on both sides of it`); // prettier-ignore
  }
  if (sim.realms[holder].cohesion < 0.3)
    return [
      ...sim.causesOf(sim.realms[holder].blows, 1),
      { fact: `{realm/${holder}} was at odds with itself, and nobody was sent to mend it` },
    ];
  return null;
}

type Fault = readonly [fact: string, text: string];
/** How each kind goes: while it was cared for, and after. */
const FAULTS: Readonly<
  Partial<Record<WorkKind, readonly [tended: readonly Fault[], left: readonly Fault[]]>>
> = {
  canal: [
    [
      ['three storms in one winter had driven the sand of the whole shore into its mouth', '{w} silted up, and no ship came through any more'],
      ['a bank had formed off its mouth, and it grew by the year', 'The last ship to try {w} stuck fast in it, and the others went the long way round again'],
    ],
    [
      ['the sand comes in with every tide, and nobody had cleared it', '{w} silted up, and no ship came through any more'],
      ['its sides had not been mended, and they slid in with every rain', '{w} was so shallow by then that children waded through it'],
      ['nobody was left who took a toll there, or who paid for the clearing', 'Reeds closed {w} from bank to bank'],
    ],
  ],
  dam: [
    [
      ['rain had fallen on deep snow, and the water stood higher than it had been built for', '{w} burst in the night, and the water came down the valley'],
      ['a slope over the lake had come down into it, and the wave went over the top', '{w} was cut through by the wave, and the lake ran out in one afternoon'],
      ['the river had worked for years at the rock on one side of it', 'The river broke round the end of {w}, and took the side of the valley with it'],
    ],
    [
      ['nobody had stopped the first small leaks', '{w} burst, and the water came down the valley'],
      ['its gates had rusted shut, and the spring water had nowhere to go but over it', 'The water went over {w} for nine days and then through it'],
      ['trees had taken root in it, and a storm had torn them out', '{w} gave way in the middle, and the lake emptied over the fields below'],
    ],
  ],
  wall: [
    [['', '']],
    [
      ['farmers had carried off its stones for barns', '{w} stood without a watch, and gaps were broken in it for carts and cattle'],
      ['nobody was paid any more to stand on it', 'The watch went home from {w}, and its gates were taken for firewood'],
      ['the ditch before it had filled with leaves and earth', 'Sheep grazed over {w} from one side to the other'],
    ],
  ],
  causeway: [
    [
      ['a storm had stood on it for three days', 'The sea broke {w} in the middle, and there were boats again'],
      ['ice had lain against it all winter and moved in one night', 'The ice took {w} with it, and left a row of stones at low water'],
    ],
    [
      ['the sea takes a stone here and a stone there, and nobody had put them back', 'The sea broke {w} in the middle, and there were boats again'],
      ['nobody had filled the holes, and carts had made them deeper', '{w} lay under water at every tide, and the last cart that tried it was lost'],
    ],
  ],
  terraces: [
    [
      ['a week of rain had loosened the whole slope', 'The slope came down, and {w} with it'],
      ['the spring that watered them had found another way through the hill', '{w} dried out from the top step down, and the soil blew off them'],
    ],
    [
      ['nobody had mended the walls that held the soil', 'One step of {w} slid down on the next, until it was a slope again'],
      ['goats had been let in, and they had kicked the walls down', '{w} went back to thistles and loose stone'],
      ['those who had worked the upper steps were gone', 'Rain washed the earth of {w} down to the valley floor, step by step'],
    ],
  ],
  drain: [
    [
      ['the river had broken its bank above them', 'The water came back over the fields of {w}'],
      ['the drained ground had sunk until it lay lower than the river', 'The water of the river seeped back into the fields of {w}, and no ditch would carry it off'],
    ],
    [
      ['nobody had cleared the ditches', 'The ditches of {w} closed, and the marsh came back over the fields'],
      ['the sluice had rotted, and nobody hung a new one', 'The river ran in through {w} the wrong way, and the fields were a marsh by autumn'],
      ['cattle had trodden the banks of the ditches flat', 'Reeds stood again on the fields of {w}'],
    ],
  ],
}; // prettier-ignore

function decay(sim: Sim, w: LiveWork, left: LiveWork['left']): void {
  const [fact, text] = oneOf(sim, w.rec.kind, FAULTS[w.rec.kind]![left ? 1 : 0], wasLost);
  fail(sim, w, [...(left ? left.because : []), { fact }], text.replace('{w}', said(w)));
}

function fail(sim: Sim, w: LiveWork, because: Cause[], text: string): void {
  const { rec, plan } = w;
  const holder = sim.owner[rec.region];
  const effects: Effect[] = [{ what: 'ruined', ref: ref(w), text: 'was of no more use' }];
  const r = sim.rng('great works/fates');
  // A lake let go at once: those nearest below it, and fewer the farther down.
  const flood: { region: number; dead: number }[] = [];
  if (rec.kind === 'dam')
    workSites(sim.land)
      .dams[rec.dam].below.slice(0, 2)
      .forEach((region, k) => {
        const dead = Math.round(sim.people[region] * (rec.height / DAM_MOST) * r.range(0.05, 0.2) * (k === 0 ? 1 : 0.4)); // prettier-ignore
        if (dead >= 1) flood.push({ region, dead });
      });
  const dead = flood.reduce((s, x) => s + x.dead, 0);
  const e = sim.emit(
    'work-fails',
    rec.region,
    text + (dead > 0 ? `; ${lostWords(dead)} drowned` : ''),
    {
      who: holder >= 0 ? [['realm', `realm/${holder}`]] : [],
      because: [
        ...because,
        {
          event: rec.finishedEvent,
          how: oneOf(
            sim,
            null,
            [
              `it had stood ${counted(sim.year - rec.finished, 'year')}`,
              `it was ${counted(sim.year - rec.finished, 'year')} old`,
              `${counted(sim.year - rec.finished, 'year')} had gone since it was done`,
            ],
            wasLost,
          ),
        },
      ],
      effects,
      weight: 0.16 + Math.min(0.3, dead / 4000) + (rec.kind === 'canal' ? 0.1 : 0),
    },
  );
  rec.fate = 'failed';
  rec.ended = sim.year;
  rec.endedEvent = e.id;
  sim.ground.by(sim.year, e.id).undo(rec.id);
  for (const [region, people] of plan.feeds ?? [])
    effects.push({
      what: people > 0 ? 'lost' : 'gained',
      ref: `region/${region}`,
      text: `fed ${Math.abs(people)} ${people > 0 ? 'fewer' : 'more'} again`,
    });
  for (const { region, dead: n } of flood) {
    effects.push({ what: 'lost', ref: `region/${region}`, amount: n, text: 'people' });
    sim.people[region] -= n;
    sim.waste[region] = Math.min(1, sim.waste[region] + 0.35);
    sim.strike(region, e.id, `the water of ${said(w)} had come down over it`, 0.65);
  }
  for (const [region, people] of plan.feeds ?? [])
    if (people > 0 && !flood.some((x) => x.region === region))
      sim.strike(region, e.id, `the fields ${said(w)} had made were gone`, 0.45);
  if (holder < 0) return;
  const live = sim.realms[holder];
  if (rec.kind === 'canal')
    sim.strikeRealm(live, e.id, `${said(w)} had silted up, and its tolls were gone`, 0.4);
  else if (dead > 0)
    sim.strikeRealm(live, e.id, `${said(w)} had burst over the fields of {realm/${holder}}`, 0.35);
}

// ---- Fleets that go the long way round ----

/**
 * A realm that holds a neck and has a foe on the other water must send its ships all the way round,
 * and now and then a storm meets them there. That is what a canal is first wished for.
 */
function sendFleets(sim: Sim): void {
  const r = sim.rng('great works/fleets');
  for (const n of workSites(sim.land).necks) {
    if (n.detour < 0) continue;
    const holder = sim.owner[n.regions[0]];
    if (holder < 0 || n.regions.some((i) => sim.owner[i] !== holder)) continue;
    const live = sim.realms[holder];
    if (live.wars.size === 0 || !lives(sim, live.ruler)) continue;
    if (present(sim, 'canal').some((w) => w.rec.neck === n.id && standing(w))) continue;
    for (const id of live.wars) {
      const war = sim.wars[id];
      if (war.start === sim.year) continue;
      const foes = (war.attackers.includes(holder) ? war.defenders : war.attackers).filter((x) => sim.isAlive(x)); // prettier-ignore
      const side = [0, 1].find(
        (k) =>
          foes.some((x) => sim.realms[x].regions.some((i) => n.waters[k].has(i))) &&
          live.regions.some((i) => n.waters[1 - k].has(i) && sim.ground.harbor[i] >= 0.2),
      );
      if (side === undefined || !r.chance(GREAT_WORKS_TUNING.storm)) continue;
      if (!sim.isNews(`fleet/${n.id}`, 40)) continue;
      const foe = foes.find((x) => sim.realms[x].regions.some((i) => n.waters[side].has(i)))!;
      const drowned = Math.max(40, Math.round(strength(sim, live) * r.range(0.15, 0.4)));
      const place = sim.place(n.regions[n.regions.length >> 1]);
      const e = sim.emit(
        'fleet-lost',
        n.regions[0],
        `{person/${live.ruler}} sent the ships of {realm/${holder}} ${thousands(Math.round(n.detour / 10) * 10)} km round ${place} against {realm/${foe}}, and a storm broke them on the way; ${lostWords(drowned)} drowned`,
        {
          who: [
            ['ruler', `person/${live.ruler}`],
            ['attacker', `realm/${holder}`],
            ['defender', `realm/${foe}`],
          ],
          because: [
            { event: war.events[0], how: `{realm/${holder}} and {realm/${foe}} were at war` },
            { fact: 'there was no shorter way by sea' },
          ],
          effects: [{ what: 'lost', ref: `realm/${holder}`, amount: drowned, text: 'people' }],
          weight: 0.22 + Math.min(0.15, drowned / 8000),
          war: id,
        },
      );
      sim.people[live.capitalRegion] = Math.max(10, sim.people[live.capitalRegion] - drowned);
      sim.strikeRealm(live, e.id, `the fleet of {realm/${holder}} had been lost at sea`, 0.4);
      live.fleet = { neck: n.id, event: e.id, war: id };
      break;
    }
  }
}
