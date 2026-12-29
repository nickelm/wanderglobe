/**
 * Rule below the ground (D-1145). Who holds the fields need not hold what lies beneath them: folk of the banks
 * have their doors under other peoples' farms, and a hall may keep its own lord when an army takes the
 * valley at its foot.
 *
 * The counts stay where they were: in a mixed district the largest minority and its share say how many
 * live which way. What this adds is a **stratum**, only where it says something the map above does not:
 * who lives beneath, who rules them, what they believe. Three things then happen to it. Bands of folk of the banks
 * go and dig under the farms of others (`nestle`). Those who live under a lord of another people come
 * to terms with them for something the lord has use for (`agree`), and the terms end for a reason the
 * record holds (`part`). And when the land over their heads changes hands they go with it, or do not
 * (`tend`, `fieldsLost`).
 */
import { clamp01, ramp } from '../maths';
import { counted } from '../chronicle/prose';
import type { Cause, Tenancy, TenancyEnd } from '../record/types';
import { floorsOf } from './halls';
import { abandon, arrive, lodges } from './peoples';
import { lives } from './persons';
import { draw } from './state';
import type { LiveRealm, Sim } from './state';
import { DWELLS } from './under';

export const BELOW_TUNING = {
  /** Chance a tick that a hill full of folk of the banks sends a band under the farms of a neighbor. */
  bands: 0.3,
  band: 45,
  /** How many a hill has before some go, and how many farmers a district has that is worth going to. */
  full: 160,
  farmers: 400,
  /** Longest way a band goes (km of easy walking), and years a district that drove them out is left alone. */
  walk: 160,
  shy: 150,
  /** People beneath a realm in all before there is anything to agree on, and a tick's chance that it is. */
  heads: 300,
  agree: 0.12,
  /** A tick's chance that terms come to an end, at the least. */
  quarrel: 0.006,
  /** What good terms add to what a district feeds: open drains, dry cellars, someone who hears an army. */
  gain: 0.05,
  /** Fewest people and floors of a hall that can shut its gate on whoever took the valley, and the chance. */
  holds: { people: 400, levels: 3, chance: 0.6 },
} as const;

/** The people beneath a district and their lord, where they are not those above it. */
export interface Stratum {
  culture: number;
  owner: number;
  faith: number;
  /** Who ruled the fields when it was last looked at. */
  over: number;
  /** Its terms, an index into `sim.tenancies`, −1 for none. */
  tenancy: number;
}

/** The culture that digs in a district another people lives in too, −1 where there is none. */
function digger(sim: Sim, i: number): number {
  if (!lodges(sim, i)) return -1;
  const m = sim.minority[i];
  const c = DWELLS[sim.cultures[m].rec.people] !== 'above' ? m : sim.culture[i];
  return sim.standingOf(i, DWELLS[sim.cultures[c].rec.people]).length > 0 ? c : -1;
}

/** How many live beneath a district. */
export const headsBelow = (sim: Sim, i: number): number => {
  const s = sim.below[i];
  return s ? sim.people[i] * sim.shareOf(i, DWELLS[sim.cultures[s.culture].rec.people]) : 0;
};

/**
 * Whether a hall whose people have the fields too is told apart from them: it kept its lord when the
 * land changed hands, or it has come to terms with the new one, or shut its doors on them.
 */
function holdsOut(sim: Sim, i: number, s: Stratum): boolean {
  if (sim.culture[i] !== s.culture || DWELLS[sim.cultures[s.culture].rec.people] !== 'hall') return false; // prettier-ignore
  if (sim.seatOf(i, (x) => x.site.dwelling === 'hall') < 0) return false;
  const over = sim.owner[i];
  if (s.owner === s.over) return s.tenancy >= 0 && s.owner === over;
  if (s.owner < 0) return over >= 0 && s.over === over;
  return s.owner !== over && sim.isAlive(s.owner);
}

const kin = (sim: Sim, realm: number, culture: number): boolean =>
  sim.cultures[sim.realms[realm].rec.culture].rec.people === sim.cultures[culture].rec.people;

// ---- Bands that go under other peoples' farms ----

const CAME = [
  'where people keep grain there are mice, and whoever keeps the mice down is welcome under the floor',
  'the frost never goes deep under a plowed field',
  'a farm throws away more than a family under the ground can eat',
  'the farmers there left milk on their doorsteps for whoever wanted it',
  'the banks between the fields were dry and nobody used them',
] as const;

/** Kobolds and lurikeen whose own hills are full go and dig under the fields of farmers. */
export function nestle(sim: Sim): void {
  const T = BELOW_TUNING;
  const { under, people } = sim;
  let r: ReturnType<Sim['rng']> | null = null;
  for (let i = 0; i < sim.land.count; i++) {
    if (under.can.bank[i] === 0 || people[i] < T.full) continue;
    const heads = people[i] * sim.shareOf(i, 'bank');
    if (heads < T.full) continue;
    r ??= sim.rng('below');
    if (!r.chance(T.bands)) continue;
    const mine = sim.wayIn(i) === 'bank' ? sim.culture[i] : sim.minority[i];
    const ways = sim.ground.ways[i].filter((w) => !w.bySea && w.cost <= T.walk);
    const at = draw(
      r,
      ways.map(({ to, cost }) => {
        const c = sim.culture[to];
        if (c < 0 || under.can.bank[to] === 0 || people[to] < T.farmers || lodges(sim, to)) return 0;
        if (DWELLS[sim.cultures[c].rec.people] !== 'above' || sim.corruption[to] > 0.3) return 0;
        if (sim.year - (sim.shut.get(to) ?? -1e4) < T.shy) return 0;
        const { openness, insularity } = sim.cultures[c].rec.traits;
        return (people[to] * (1 + 0.6 * openness - 0.5 * insularity)) / (30 + cost);
      }),
    ); // prettier-ignore
    if (at < 0) continue;
    const { to } = ways[at];
    people[i] -= T.band;
    arrive(sim, i, to, T.band, mine, [
      ...sim.causesOf(sim.blowsOn(i, 'bank'), 1, 0.3),
      { fact: r.pick(CAME) },
    ]);
  }
}

// ---- Terms ----

/** What a people beneath can do for a realm, by what its land is like: in words that follow its name. */
function dues(sim: Sim, hall: boolean, at: number, live: LiveRealm): string {
  const s = sim.land.s.regions;
  const all: [string, number][] = hall
    ? [
        ['gave one bar of iron in ten', 2 * s.ore[at]],
        ['gave one sack of salt in ten', 1.5 * s.salt[at]],
        ['cut the stone for its walls and bridges', 0.4],
        ['mended its plows and shod its horses', 0.5],
        ['kept its coin in their vaults and never asked who came for it', 0.2],
      ]
    : [
        ['kept the drains under the fields open', ramp(s.moisture[at], 0.45, 0.8) + 3 * s.marsh[at]],
        ['kept the wells from falling in', ramp(s.moisture[at], 0.45, 0.15)],
        ['kept the grain dry and free of mice in cellars under the hills', 0.6],
        ['sent word when horses came over the hills by night', live.wars.size > 0 ? 1.2 : 0.5],
        ['brought roots, honey and mushrooms to market in the hungry months', 0.2 + s.forest[at]],
        ['gave one sack of salt in ten', 1.2 * s.salt[at]],
        ['minded the lambs in the nights of spring', ramp(s.relief[at], 10, 40) * 0.6],
      ]; // prettier-ignore
  // Not what those of the district had agreed to the last two times.
  const old = sim.tenancies
    .filter((t) => t.regions.some((x) => x.region === at))
    .slice(-2)
    .map((t) => t.pays);
  const by = all.map(([pays, w]) => (old.includes(pays) ? 0.02 * w : w));
  return all[draw(sim.rng('below'), by)][0];
}

const LEAVE = [
  'and no plow was to go over their doors',
  'and nobody was to dig where smoke came out of the ground',
  'and what they judged among themselves was no business of the court',
  'and they were to pay nothing else',
  'and the hills they lived in were theirs for good',
] as const;

/** Those beneath a realm's fields come to terms with it, all of one people at once. */
function agree(sim: Sim, live: LiveRealm, culture: number, regions: number[]): void {
  const hall = DWELLS[sim.cultures[culture].rec.people] === 'hall';
  const at = regions.reduce((a, b) => (headsBelow(sim, b) > headsBelow(sim, a) ? b : a));
  const pays = dues(sim, hall, at, live);
  const seat = sim.seatOf(at, (s) => s.site.dwelling === (hall ? 'hall' : 'bank'));
  const more = regions.length - 1;
  const who = `The {culture/${culture}} ${hall ? 'in the halls' : 'who lived under the fields'} of ${sim.place(at)}${more > 0 ? ` and ${counted(more, 'other district')}` : ''}`;
  // Whichever came last: they, or the lord.
  const came = sim.settlements[seat].rec.states[0];
  const ruled = sim.lastOwnerEvent[at];
  const before = sim.tenancies.filter((t) => t.regions.some((x) => x.region === at));
  // The clause and the reason turn at different steps, so that no two always come together.
  const turn = (ways: readonly string[], a = 1, b = 1): string =>
    ways[(a * at + b * before.length) % ways.length];
  const sieged = hall && (sim.halls.get(seat)?.rec.sieges.length ?? 0) > 0;
  const ended = before.findLast((t) => t.realm === live.id && t.end > Math.max(ruled, came.event));
  const old = sim.year - sim.events[Math.max(ruled, came.event)].year > 125;
  const because: Cause[] = ended
    ? [{ event: ended.end, how: 'both sides had done worse without the old terms' }]
    : old
      ? [
          {
            fact: `{realm/${live.id}} had been over them, and they under it, for longer than anyone could say`,
          },
        ]
      : ruled > came.event
        ? [{ event: ruled, how: `{realm/${live.id}} had come to rule the land over them` }]
        : [{ event: came.event, how: `they had dug {settlement/${seat}} there` }];
  const e = sim.emit(
    'tenancy-begins',
    at,
    `${who} came to terms with {person/${live.ruler}} of {realm/${live.id}}: they ${pays}, ${turn(LEAVE)}`,
    {
      who: [
        ['lord', `realm/${live.id}`],
        ['ruler', `person/${live.ruler}`],
        ['tenant', `culture/${culture}`],
      ],
      because: [
        ...because,
        {
          fact: hall
            ? turn([
                'an army could sit in the valley as long as it liked and not come in at the gate',
                'nobody else in that country could make a scythe that lasted three summers',
                'the halls wanted grain, and the valley wanted iron',
                'the court had asked what a siege would cost, and then what a treaty would',
                'too many had been buried before that gate, and nobody wanted to bury more',
              ].slice(0, sieged ? 5 : 4), 3, 2)
            : turn([
                'nobody could count them, and so nobody could tax them',
                'a field over an angry neighbor sinks in the middle',
                'the steward of the court had been lost under a hill for three days, and well fed there',
                'they knew every bank and spring there, and the court did not',
                'the farmers had no quarrel with them, and spoke for them',
              ], 3, 2),
        },
      ],
      effects: [
        { what: 'gained', ref: `realm/${live.id}`, amount: regions.length, text: 'districts where the ground beneath the fields owed it something' },
        { what: 'gained', ref: `culture/${culture}`, text: 'the right to live there' },
      ],
      weight: 0.06 + Math.min(0.1, regions.length * 0.01),
      settlement: seat,
    },
  ); // prettier-ignore
  const id = sim.tenancies.length;
  sim.tenancies.push({
    id,
    realm: live.id,
    culture,
    dwelling: hall ? 'hall' : 'bank',
    pays,
    regions: [],
    from: sim.year,
    event: e.id,
    to: -1,
    end: -1,
    how: '',
  });
  for (const i of regions) {
    setBelow(sim, i, live.id, e.id);
    enter(sim, id, i);
  }
}

function enter(sim: Sim, tenancy: number, i: number): void {
  sim.below[i]!.tenancy = tenancy;
  sim.gives[i] = BELOW_TUNING.gain;
  sim.tenancies[tenancy].regions.push({ region: i, from: sim.year, to: -1, end: -1 });
}

/** A district is no longer under its terms, by what happened there; `lapse` ends terms that hold nowhere. */
function leave(sim: Sim, i: number, event: number): void {
  const s = sim.below[i];
  if (!s || s.tenancy < 0) return;
  const t = sim.tenancies[s.tenancy];
  const at = t.regions.findLastIndex((y) => y.region === i && y.to < 0);
  const x = t.regions[at];
  // The last of them left without a word, and nothing has happened there since the district joined
  // the terms: there is no end to tell of, so it is told as one that never joined.
  if (sim.events[event].year < x.from && x.from > t.from) t.regions.splice(at, 1);
  else [x.to, x.end] = [sim.events[event].year, event];
  s.tenancy = -1;
  sim.gives[i] = 0;
}

function close(sim: Sim, t: Tenancy, how: TenancyEnd, event: number): void {
  // They ended when it happened, not when a lord noticed.
  [t.to, t.end, t.how] = [sim.events[event].year, event, how];
  for (const x of [...t.regions]) if (x.to < 0) leave(sim, x.region, event);
}

/** Terms wear out: too much was asked, a zealous court wanted no such neighbors, or a lord of their own kind came near. */
function part(sim: Sim, t: Tenancy, regions: number[]): void {
  const live = sim.realms[t.realm];
  const r = sim.rng('below');
  const own = sim.cultures[live.rec.culture].rec.traits;
  const at = regions.reduce((a, b) => (headsBelow(sim, b) > headsBelow(sim, a) ? b : a));
  const blow = sim.causesOf([...sim.blowsOn(at, 'above'), ...live.blows], 1, 0.15)[0];
  const s = sim.below[at]!;
  const other = s.faith >= 0 && live.rec.faith >= 0 && s.faith !== live.rec.faith;
  const years = sim.year - t.from;
  const cousin = sim.living.find(
    (x) =>
      x !== live &&
      kin(sim, x.id, t.culture) &&
      (live.neighbors.has(x.id) || regions.some((i) => sim.ground.ways[i].some((w) => sim.owner[w.to] === x.id))), // prettier-ignore
  );
  const T = BELOW_TUNING;
  const ends: [TenancyEnd, number][] = [
    ['doors shut', (blow ? 0.5 : 0.1) + live.stress],
    ['driven out', t.dwelling === 'hall' ? 0 : 0.35 * clamp01(0.3 + own.insularity + 0.5 * own.zeal + (other ? 0.4 : 0))], // prettier-ignore
    ['gone over', cousin ? 0.5 + 0.5 * clamp01(0.6 - live.cohesion) : 0],
  ];
  const sum = ends.reduce((n, x) => n + x[1], 0);
  if (!r.chance(T.quarrel * (0.5 + sum) * ramp(years, 10, 60))) return;
  const how = ends[draw(r, ends.map((x) => x[1]))][0]; // prettier-ignore
  const L = `{realm/${live.id}}`;
  const C = `{culture/${t.culture}}`;
  const held: Cause = { event: t.event, how: `they had held to their terms for ${counted(years, 'year')}` }; // prettier-ignore
  const seat = sim.seatOf(at, (x) => x.site.dwelling === t.dwelling);
  const say = (text: string, because: Cause[], lost: string, weight: number): number => {
    const e = sim.emit('tenancy-ends', at, text, {
      who: [
        ['lord', `realm/${live.id}`],
        ['tenant', `culture/${t.culture}`],
        ...(how === 'gone over' ? ([['new lord', `realm/${cousin!.id}`]] as const) : []),
      ],
      because: [...because, held],
      effects: [
        { what: 'lost', ref: `realm/${live.id}`, text: lost },
        ...(how === 'gone over'
          ? [{ what: 'gained', ref: `realm/${cousin!.id}`, amount: regions.length, text: 'districts beneath the fields of another' } as const]
          : []),
      ],
      weight,
      ...(seat >= 0 ? { settlement: seat } : {}),
    }); // prettier-ignore
    close(sim, t, how, e.id);
    return e.id;
  };
  if (how === 'doors shut') {
    const more = r.pick(
      t.dwelling === 'hall'
        ? ['three bars in ten', 'every second smith for its wars', 'a garrison inside the gate']
        : ['twice the work for the same leave', 'their young to work on its walls', 'a count of every door'], // prettier-ignore
    );
    const e = say(
      (t.dwelling === 'hall'
        ? [
            `The ${C} shut the gate on the collectors of ${L}`,
            `The collectors of ${L} came to the gate of the ${C} with three carts, and went home with three empty carts`,
            `The ${C} sent word to ${L} that the gate would open to buyers from then on, and to nobody else`,
          ]
        : [
            `The ${C} stopped their doors from inside in one night, and nobody of ${L} found one of them`,
            `One morning there was grass where the doors of the ${C} had been, and the steward of ${L} walked over it and saw nothing`,
            `The ${C} drew in their ladders and turned the turf over their doors, and ${L} got no more answers from under the ground`,
          ])[(at + t.id) % 3],
      [...(blow ? [blow] : []), { fact: `${L} had asked for ${more}` }],
      'what the people beneath had done for it',
      0.09,
    );
    for (const i of regions) setBelow(sim, i, -1, e);
    live.cohesion = clamp01(live.cohesion - 0.03);
  } else if (how === 'gone over') {
    const e = say(
      `The ${C} under the fields of ${L} swore to {realm/${cousin!.id}}, which was of their own kind`,
      [
        ...(blow ? [blow] : []),
        { fact: `{realm/${cousin!.id}} lay near enough by then to answer when they called` },
      ],
      'its say over the people beneath its fields',
      0.13,
    );
    for (const i of regions) setBelow(sim, i, cousin!.id, e);
    sim.sour(live.id, cousin!.id, -0.35);
  } else {
    const e = say(
      `${lives(sim, live.ruler) ? `{person/${live.ruler}} of ` : ''}${L} had the doors of the ${C} filled in, and they went away by night`,
      [
        ...(blow ? [blow] : []),
        other
          ? { fact: `they kept the {faith/${s.faith}} under the fields of people who kept the {faith/${live.rec.faith}}` } // prettier-ignore
          : {
              fact: r.pick([
                'milk had gone sour in the pails, and the court had told the farmers whom to blame',
                'children had gone missing on the moor, and the ones under the hill were asked first',
                'a well had failed, and it was said that they had led the water away',
              ]),
            },
      ],
      'what the people beneath had done for it',
      0.12,
    );
    for (const i of regions) driveOut(sim, i, t.culture, e, live);
    // Those who hear of it think less of the realm.
    sim.strikeRealm(live, e, `the ${C} had been driven from under its fields`, 0.12);
  }
}

/** Those beneath a district leave it for the nearest hills where they may live. */
function driveOut(sim: Sim, i: number, culture: number, event: number, live: LiveRealm): void {
  const dwelling = DWELLS[sim.cultures[culture].rec.people];
  const heads = sim.people[i] * sim.minorityShare[i];
  sim.shut.set(i, sim.year);
  if (sim.minority[i] !== culture || heads < 1) return;
  for (const id of [...sim.standingOf(i, dwelling)])
    abandon(sim, id, [{ event, how: `{realm/${live.id}} had filled in its doors` }], 0.04);
  sim.people[i] -= heads;
  sim.minority[i] = -1;
  sim.minorityShare[i] = 0;
  const far = sim.ground.reach([i], 300);
  let to = -1;
  for (let j = 0; j < far.length; j++) {
    if (far[j] === Infinity || j === i || sim.owner[j] === live.id) continue;
    if (sim.wayIn(j) !== 'bank' && !(sim.minority[j] === culture && lodges(sim, j))) continue;
    if (to < 0 || far[j] < far[to]) to = j;
  }
  if (to < 0) return;
  sim.people[to] += heads * 0.8;
  if (sim.minority[to] === culture)
    sim.minorityShare[to] = Math.min(0.9, sim.minorityShare[to] + (heads * 0.8) / sim.people[to]);
}

// ---- The stratum over the years ----

/** Writes down a change of who rules, who lives or what is believed beneath a district. */
function setBelow(sim: Sim, i: number, owner: number, event: number): void {
  const s = sim.below[i]!;
  if (s.owner === owner) return;
  s.owner = owner;
  sim.belowLog.owner.add(sim.year, i, owner, event);
}

function open(sim: Sim, i: number, culture: number, owner: number, event: number): Stratum {
  const old = sim.below[i];
  leave(sim, i, event);
  const faith = old?.faith ?? sim.faith[i];
  const s: Stratum = { culture, owner, faith, over: sim.owner[i], tenancy: -1 };
  sim.below[i] = s;
  sim.gives[i] = 0;
  sim.belowLog.culture.add(sim.year, i, culture, event);
  if ((old ? old.owner : -1) !== owner) sim.belowLog.owner.add(sim.year, i, owner, event);
  if (!old && faith >= 0) sim.belowLog.faith.add(sim.year, i, faith, event);
  return s;
}

function shut(sim: Sim, i: number, event: number): void {
  const s = sim.below[i]!;
  leave(sim, i, event);
  sim.below[i] = null;
  sim.gives[i] = 0;
  sim.belowLog.culture.add(sim.year, i, -1, event);
  if (s.owner >= 0) sim.belowLog.owner.add(sim.year, i, -1, event);
  if (s.faith >= 0) sim.belowLog.faith.add(sim.year, i, -1, event);
}

/** The latest event that said who lives in a district: a founding, a leaving, a people that turned. */
function lastSaid(sim: Sim, i: number): number {
  let last = Math.max(sim.lastCultureEvent[i], sim.lastOwnerEvent[i]);
  for (const id of [...sim.standing[i], ...sim.ruined[i]]) {
    const { states } = sim.settlements[id].rec;
    if (sim.settlements[id].rec.under) last = Math.max(last, states[states.length - 1].event);
  }
  return last;
}

/** Every few years: who lives beneath whom by now, whose they are, and on what terms. */
export function tend(sim: Sim): void {
  const groups = new Map<number, number[]>();
  for (let i = 0; i < sim.land.count; i++) {
    let s = sim.below[i];
    const at = digger(sim, i);
    if (at < 0 && !s) continue;
    const over = sim.owner[i];
    // Terms were with the lord of the fields, and go with them.
    if (s && over !== s.over) leave(sim, i, sim.lastOwnerEvent[i]);
    if (s && at < 0 && !holdsOut(sim, i, s)) {
      shut(sim, i, lastSaid(sim, i));
      continue;
    }
    if (!s || (at >= 0 && s.culture !== at)) {
      // A hall belongs to the realm its people came from while that realm can reach it.
      s = open(sim, i, at, over, lastSaid(sim, i));
    }
    if (over !== s.over) {
      const gone = s.owner < 0 || !sim.isAlive(s.owner) || s.owner === s.over;
      s.over = over;
      // Whoever has the fields has the doors in them, as far as any lord knows.
      if (gone) setBelow(sim, i, over, sim.lastOwnerEvent[i]);
    }
    if (s.faith !== sim.faith[i]) turnFaith(sim, i, s);
    if (over < 0 || kin(sim, over, s.culture)) continue;
    // Those who have another lord come to terms with the one over them, or wait for theirs.
    const loose = s.owner < 0 || !sim.isAlive(s.owner);
    if (s.owner !== over && !loose && !sim.rng('below').chance(0.03)) continue;
    const key = over * 32768 + s.culture;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(i);
  }
  for (const [key, regions] of groups) {
    const live = sim.realms[Math.floor(key / 32768)];
    const culture = key % 32768;
    const t = sim.tenancies.findLast((x) => x.to < 0 && x.realm === live.id && x.culture === culture);
    if (t) {
      for (const i of regions)
        if (sim.below[i]!.tenancy < 0) {
          // A lord's terms hold for all of that people whose land comes to the realm.
          if (sim.below[i]!.owner !== live.id) continue;
          enter(sim, t.id, i);
        }
      const mine = regions.filter((i) => sim.below[i]!.tenancy === t.id);
      if (mine.length > 0) part(sim, t, mine);
      continue;
    }
    const last = sim.tenancies.findLast((x) => x.realm === live.id && x.culture === culture);
    if (last && sim.year - last.to < 50) continue;
    const heads = regions.reduce((n, i) => n + headsBelow(sim, i), 0);
    if (heads < BELOW_TUNING.heads || live.wars.size > 1 || !lives(sim, live.ruler)) continue;
    if (sim.rng('below').chance(BELOW_TUNING.agree)) agree(sim, live, culture, regions);
  }
  lapse(sim);
} // prettier-ignore

/** The last word on who lives beneath whom, once the last people have turned into others. */
export function countStrata(sim: Sim): void {
  sim.below.forEach((s, i) => {
    if (!s) return;
    const at = digger(sim, i);
    if (at < 0 && !holdsOut(sim, i, s)) shut(sim, i, lastSaid(sim, i));
    else if (at >= 0 && at !== s.culture) open(sim, i, at, sim.owner[i], lastSaid(sim, i));
    const now = sim.below[i];
    if (now && now.faith >= 0 && sim.faiths[now.faith].rec.died >= 0) turnFaith(sim, i, now);
  });
  lapse(sim);
}

/** Terms with nobody left under them end by what took the last district from them. */
function lapse(sim: Sim): void {
  for (const t of sim.tenancies) {
    if (t.to >= 0 || t.regions.some((x) => x.to < 0)) continue;
    const { region, end } = t.regions.reduce((a, b) => (b.end >= a.end ? b : a));
    const lost = end === sim.lastOwnerEvent[region] || sim.events[end].kind === 'hall-holds';
    close(sim, t, lost ? 'land lost' : 'left', end);
  }
}

/** Those beneath take up the faith above them, or keep theirs until nobody teaches it. */
function turnFaith(sim: Sim, i: number, s: Stratum): void {
  const event = sim.lastFaithEvent[i];
  const dead = s.faith >= 0 && sim.faiths[s.faith].rec.died >= 0;
  const slow = 1 - 0.5 * sim.cultures[s.culture].rec.traits.piety;
  if (event < 0 || (!dead && !sim.rng('below').chance(0.012 * slow))) return;
  s.faith = sim.faith[i];
  sim.belowLog.faith.add(sim.year, i, s.faith, event);
}

/** A realm is gone: those beneath who were its own have no lord until another comes to them. */
export function lordGone(sim: Sim, realm: number, event: number): void {
  // Terms whose last district had gone before it were over by then.
  lapse(sim);
  for (const t of sim.tenancies)
    if (t.to < 0 && t.realm === realm) close(sim, t, 'land lost', event);
  sim.below.forEach((s, i) => {
    if (s?.owner !== realm) return;
    // The fields were its own too: who has them next has the doors in them.
    s.owner = -1;
    s.over = -1;
    sim.belowLog.owner.add(sim.year, i, -1, event);
  });
}

/** An army has taken the fields of a district; the hall under them may stay shut, and its lord's. */
export function fieldsLost(
  sim: Sim,
  i: number,
  from: LiveRealm,
  to: LiveRealm,
  event: number,
): void {
  const T = BELOW_TUNING.holds;
  if (sim.under.can.hall[i] === 0) return;
  const s = sim.below[i];
  if (s && s.owner !== from.id) return;
  const hall = sim.seatOf(i, (x) => x.site.dwelling === 'hall');
  if (hall < 0) return;
  const { people, rec } = sim.settlements[hall];
  // A hall that was itself taken or plundered this very year has no gate to shut.
  const lately = rec.events.map((x) => sim.events[x]).filter((x) => x.year === sim.year);
  if (lately.some((x) => x.kind === 'settlement-sacked')) return;
  if (sim.events[event].kind === 'siege' && sim.events[event].settlement === hall) return;
  if (people < T.people || rec.levels < T.levels || !kin(sim, from.id, rec.culture)) return;
  if (!sim.isNews(`hall holds/${hall}`, 5)) return;
  if (kin(sim, to.id, rec.culture) || !sim.rng('below').chance(T.chance)) return;
  const whole = floorsOf(sim.halls.get(hall)?.rec, rec.levels).filter((f) => f === 'open').length;
  const culture = s?.culture ?? (sim.wayIn(i) === 'hall' ? sim.culture[i] : sim.minority[i]);
  const e = sim.emit(
    'hall-holds',
    i,
    [
      `The gate of {settlement/${hall}} stayed shut: {realm/${to.id}} had the valley, and {realm/${from.id}} the halls beneath it`,
      `{realm/${to.id}} drove its cattle over the roofs of {settlement/${hall}}, and those within still answered to {realm/${from.id}}`,
      `The reeve of {realm/${to.id}} knocked at the gate of {settlement/${hall}} and was told that it belonged to {realm/${from.id}}`,
    ][(hall + rec.events.length) % 3],
    {
      who: [
        ['defender', `realm/${from.id}`],
        ['attacker', `realm/${to.id}`],
        ['place', `settlement/${hall}`],
      ],
      because: [
        { event, how: `{realm/${to.id}} had taken the land round it` },
        {
          fact:
            rec.events.length % 2 === 0
              ? `there were ${counted(whole, 'level')} ${whole < rec.levels ? 'still lived in ' : ''}behind the gate, and stores on every one`
              : 'whoever takes a field has not taken what is under it',
        },
      ],
      effects: [{ what: 'changed', ref: `settlement/${hall}`, text: 'was held under the fields of another realm' }],
      weight: 0.12,
      settlement: hall,
    },
  ); // prettier-ignore
  rec.events.push(e.id);
  const was = s ?? open(sim, i, culture, from.id, e.id);
  leave(sim, i, e.id);
  was.over = to.id;
}

/** The hall beneath a district has fallen to an army, or opened its gate: it has the lord of the fields. */
export function hallTaken(sim: Sim, i: number, by: number, event: number): void {
  const s = sim.below[i];
  if (!s) return;
  setBelow(sim, i, by, event);
  s.over = sim.owner[i];
}

/** People beneath the districts of others whom a realm rules, and those beneath its own whom it does not. */
export function countBelow(sim: Sim): void {
  sim.below.forEach((s, i) => {
    if (!s || s.owner === sim.owner[i]) return;
    const heads = headsBelow(sim, i);
    if (sim.owner[i] >= 0) sim.realms[sim.owner[i]].people -= heads;
    if (s.owner >= 0 && sim.isAlive(s.owner)) sim.realms[s.owner].people += heads;
  });
}
