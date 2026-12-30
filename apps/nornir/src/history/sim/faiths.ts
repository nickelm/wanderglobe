/**
 * Faiths: most are about a shard, to worship it, ward it off or shun it; some are of the land and
 * the dead. They spread from district to district, take rulers and are taken up by them, and part.
 */
import type { ConceptId } from '../../naming/types';
import { clamp01, ramp } from '../maths';
import type { Aspect, Cause, Faith, Stance, Traits } from '../record/types';
import { counted } from '../chronicle/prose';
import { apart, bentBy } from './culture';
import { earn, lives, makePerson } from './persons';
import { landClaims } from './realms';
import { ASPECT_WORDS } from './shards';
import type { LiveFaith, Sim } from './state';
import { draw } from './state';
import { turnedWords } from './wording';

export const FAITH_TUNING = {
  /** Chance a quarter century that a district turns to a neighbor's faith, before its reasons. */
  spread: 0.2,
  schism: 0.18,
  /** How many more faiths than a history's own number may live where they come by parting. */
  parted: 3,
} as const;

const TENETS: Record<Stance, Record<Aspect, string>> = {
  worship: {
    fire: 'what burns is made clean',
    ice: 'stillness is the only prayer that lasts',
    deep: 'every river goes home, and so shall we',
    storm: 'the god speaks once, and loudly',
    stone: 'what is cut in stone is so',
    bloom: 'let everything grow',
    sand: 'the wind owns every house',
  },
  ward: {
    fire: 'keep the hearth small and the watch long',
    ice: 'no door is barred to the cold and tired',
    deep: 'a lamp is kept lit by every shore',
    storm: 'ring the bells before the thunder',
    stone: 'no stone is taken without one laid',
    bloom: 'cut back the thorn on the same day each year',
    sand: 'a well is holy, whoever dug it',
  },
  shun: {
    fire: 'no work of the shard under our roofs',
    ice: 'turn your back to it and walk',
    deep: 'speak no name over deep water',
    storm: 'whoever calls the wind shall go with it',
    stone: 'leave the old stones where they lie',
    bloom: 'eat nothing that grew near it',
    sand: 'take nothing the sand gives back',
  },
};
const COMMON = [
  'the dead are to be named once a year',
  'an oath outlives the one who swore it',
  'nobody is buried without bread',
  'the first fruit is for the stranger',
  'who can read shall read aloud',
  'no weapon is carried past the threshold',
  'the seventh day is for mending',
  'whoever eats at your table is under your roof',
  'a debt is paid before the winter',
  'nobody prays for another in secret',
];
/** What the faiths of the land teach, each with its first tenet and a word for its name. */
const LAND: readonly (readonly [taught: string, tenet: string, word: ConceptId])[] = [
  ['that the land itself is to be thanked', 'the land remembers whoever is kind to it', 'land'],
  [
    'that the dead, not the land, are to be thanked',
    'the dead keep the land, and are to be fed',
    'grave',
  ],
  ['that the land has no owner, and owns all who live on it', 'no field is sold for ever', 'field'],
  ['that only the untilled wild is holy', 'one field in seven is left to the wild', 'forest'],
  ['that the land is hurt and has to be healed', 'for each tree felled, two are planted', 'spring'],
  ['that no roof should stand between people and the sky', 'pray in the open or not at all', 'sky'],
  [
    'that the rivers carry every prayer to the sea',
    'nothing foul goes into running water',
    'river',
  ],
];

/** What a faith teaches: "that {shard/2} must be watched and kept in". */
function taughtBy(f: Pick<Faith, 'shard' | 'stance' | 'tenets'>): string {
  if (f.shard < 0) return (LAND.find((x) => x[1] === f.tenets[0]) ?? LAND[0])[0];
  if (f.stance === 'worship') return `that {shard/${f.shard}} is the god, waiting`;
  return f.stance === 'ward'
    ? `that {shard/${f.shard}} must be watched and kept in`
    : `that {shard/${f.shard}} must be left alone and never named`;
}

/** Why the people of a founder's country were ready to hear of a shard what they heard. */
function leaning(culture: number, stance: Stance, t: Traits): string {
  const who = `the {culture/${culture}} were`;
  if (stance === 'worship' && t.zeal > 0.2)
    return `${who} fervent, and would sooner kneel than flee`;
  if (stance === 'ward' && t.piety > 0.2)
    return `${who} pious, and thought it a duty not to look away`;
  if (stance === 'shun' && t.insularity > 0.2)
    return `${who} wary of strangers, and it was the strangest thing they knew`;
  return 'many lived there within sight of what the shard does';
}

/** First tenets nobody alive teaches: a new faith says something new. */
function freeTenets(sim: Sim, shard: number): Map<string, Stance> {
  const held = new Set(sim.faiths.filter((f) => f.rec.died < 0).map((f) => f.rec.tenets[0]));
  const all: [string, Stance][] =
    shard < 0
      ? LAND.map((x) => [x[1], 'ward'])
      : (['worship', 'ward', 'shun'] as const).map((s) => [
          TENETS[s][sim.shards[shard].rec.aspect],
          s,
        ]);
  return new Map(all.filter(([t]) => !held.has(t)));
}

export function moveFaiths(sim: Sim): void {
  foundFaiths(sim);
  spreadFaiths(sim);
  convertRealms(sim);
  partFaiths(sim);
  for (const f of sim.faiths) if (f.rec.died < 0 && f.regions === 0) forget(sim, f);
}

/** A faith ends with the event that took its last district. */
function forget(sim: Sim, f: LiveFaith): void {
  const e = sim.events[f.emptied];
  const ref = `faith/${f.rec.id}` as const;
  f.rec.died = e.year;
  e.effects.push({ what: 'ended', ref, text: 'had no followers left' });
  for (const live of sim.living)
    if (live.rec.faith === f.rec.id) {
      live.rec.faith = -1;
      if (live.rec.bornEvent < e.id)
        e.effects.push({ what: 'lost', ref: `realm/${live.id}`, text: 'was left without a faith' });
    }
}

// ---- Founding ----

function foundFaiths(sim: Sim): void {
  const r = sim.rng('prophets');
  let living = sim.faiths.filter((f) => f.rec.died < 0).length;
  if (sim.year < 75) return;
  for (const shard of sim.shards) {
    if (living >= sim.temper.faiths) return;
    const about = sim.faiths.filter((f) => f.rec.died < 0 && f.rec.shard === shard.rec.id).length;
    if (!r.chance(about === 0 ? 0.16 : 0.012 / about)) continue;
    // Where many live within sight of what the shard does.
    const at = draw(
      r,
      Array.from(sim.people, (p, i) =>
        p > 300 && sim.corrupter[i] === shard.rec.id && sim.corruption[i] > 0.1
          ? p * ramp(sim.corruption[i], 0.05, 0.4)
          : 0,
      ),
    );
    if (at < 0) continue;
    const t = sim.cultures[sim.culture[at]].rec.traits;
    const free = freeTenets(sim, shard.rec.id);
    const lean = { worship: 0.6 + 0.6 * t.zeal, ward: 0.8 + 0.4 * t.piety, shun: 0.5 + 0.5 * t.insularity }; // prettier-ignore
    const open = [...free];
    const [tenet, stance] =
      open[
        draw(
          r,
          open.map((x) => lean[x[1]]),
        )
      ] ?? [];
    if (!tenet || !stance) continue;
    const stirred = shard.pulse >= 0 ? shard.pulse : shard.fall;
    found(sim, at, shard.rec.id, stance, tenet, -1, [
      {
        event: stirred,
        how:
          shard.pulse >= 0
            ? 'the shard had stirred'
            : 'the shard had lain there since the sundering',
      },
      { fact: leaning(sim.culture[at], stance, t) },
    ]);
    living++;
  }
  for (const c of sim.cultures) {
    if (living >= sim.temper.faiths) return;
    if (c.rec.died >= 0 || c.rec.traits.piety < 0.1 || c.regions < 12) continue;
    const at = c.rec.homeland;
    if (sim.culture[at] !== c.rec.id || sim.faith[at] >= 0 || sim.people[at] < 200) continue;
    if (!r.chance(0.05)) continue;
    const free = [...freeTenets(sim, -1).keys()];
    if (free.length === 0) continue;
    found(sim, at, -1, 'ward', r.pick(free), -1, [
      {
        fact:
          `the {culture/${c.rec.id}} are pious, and ` +
          (sim.corruption[at] < 0.1
            ? 'no shard lay near enough to pray to or against'
            : `would not give their prayers to {shard/${sim.corrupter[at]}}`),
      },
    ]);
    living++;
  }
}

function found(
  sim: Sim,
  region: number,
  shard: number,
  stance: Stance,
  tenet: string,
  parent: number,
  because: Cause[],
  regions: number[] = firstFlock(sim, region),
): LiveFaith {
  const r = sim.rng('prophets');
  const id = sim.faiths.length;
  const culture = sim.culture[region];
  const founder = makePerson(sim, { culture, age: 26 + r.int(30) }).rec;
  const aspect = shard >= 0 ? sim.shards[shard].rec.aspect : null;
  // Its second tenet is not its parent's either, nor that of a faith that left the same parent.
  const kin = sim.faiths.filter((f) => parent >= 0 && [f.rec.id, f.rec.parent].includes(parent));
  const others = COMMON.filter((x) => !kin.some((f) => f.rec.tenets.includes(x)));
  const tenets = [tenet, r.pick(others.length > 0 ? others : COMMON)];
  const live: LiveFaith = {
    rec: {
      id,
      name: 0,
      shard,
      stance,
      founder: founder.id,
      holySite: region,
      parent,
      born: sim.year,
      died: -1,
      tenets,
      bornEvent: 0,
    },
    regions: 0,
    people: 0,
    lastSchism: sim.year,
    temper: { ...sim.cultures[culture].rec.traits },
    emptied: -1,
  };
  sim.faiths.push(live);
  const taught = taughtBy(live.rec);
  const e = sim.emit(
    parent >= 0 ? 'schism' : 'faith-founded',
    region,
    parent >= 0
      ? `In ${sim.place(region)}, {person/${founder.id}} left the {faith/${parent}}, which taught ${taughtBy(sim.faiths[parent].rec)}, to teach ${taught}; ${counted(regions.length, 'district')} followed`
      : `In ${sim.place(region)}, {person/${founder.id}} began to teach ${taught}`,
    {
      who: [
        ['founder', `person/${founder.id}`],
        ['faith', `faith/${id}`],
        ...(parent >= 0 ? ([['parent', `faith/${parent}`]] as const) : []),
      ],
      because,
      effects: [
        { what: 'founded', ref: `faith/${id}` },
        ...(parent >= 0
          ? [
              {
                what: 'lost' as const,
                ref: `faith/${parent}` as const,
                amount: regions.length,
                text: 'districts',
              },
            ]
          : []),
      ],
      weight: parent >= 0 ? 0.5 : 0.4,
    },
  );
  live.rec.bornEvent = e.id;
  founder.roles.push({ role: 'prophet', ref: `faith/${id}`, from: sim.year, to: -1 });
  if (parent < 0) earn(sim, founder.id, 'the Seer', e.id);
  const words: [ConceptId, number][] = aspect
    ? ASPECT_WORDS[aspect].concepts.map((c, k) => [c, 3 - 0.5 * k])
    : [
        [LAND.find((x) => x[1] === tenet)![2], 2],
        ['land', 1],
        ['dawn', 1],
      ];
  const beside = sim.faiths.filter((f) => f !== live && f.rec.died < 0).map((f) => f.rec.name);
  live.rec.name = sim.names.coin({
    entity: `faith/${id}`,
    type: 'faith',
    language: sim.tongue(culture),
    year: sim.year,
    reason: { event: e.id },
    licensed: sim.unlike(beside, [
      ...words,
      ['god', 1],
      ['holy', 1],
      ['warden', stance === 'ward' ? 1 : 0.1],
      ['quiet', stance === 'shun' ? 2 : 0.1],
      ['light', stance === 'shun' ? 0.3 : 1],
      ['eye', stance === 'ward' ? 1 : 0.5],
      ['song', stance === 'worship' ? 1.5 : 0.6],
      ['dream', stance === 'worship' ? 1 : 0.5],
      ['law', 1],
      ['oath', 1],
    ]),
    show: 'english',
  }).id;
  for (const i of regions) sim.setFaith(i, id, e.id);
  return live;
}

/** Those who heard the founder: the district and those of the same people beside it. */
function firstFlock(sim: Sim, region: number): number[] {
  const out = [region];
  for (const w of sim.ground.ways[region])
    if (!w.bySea && sim.culture[w.to] === sim.culture[region] && sim.people[w.to] > 40)
      out.push(w.to);
  return out;
}

// ---- Spreading ----

function spreadFaiths(sim: Sim): void {
  const { land, ground } = sim;
  const r = sim.rng('conversion');
  const turned = new Map<number, number[]>();
  for (let i = 0; i < land.count; i++) {
    if (sim.people[i] < 40 || sim.culture[i] < 0) continue;
    const own = sim.faith[i];
    const realm = sim.owner[i];
    const state = realm >= 0 ? sim.realms[realm].rec.faith : -1;
    let best = -1;
    let score = 0;
    const seen = new Map<number, number>();
    for (const w of ground.ways[i]) {
      const f = sim.faith[w.to];
      if (f < 0 || f === own) continue;
      const kin = sim.culture[w.to] === sim.culture[i] ? 1 : 0.35;
      seen.set(f, (seen.get(f) ?? 0) + (kin * land.step) / w.cost);
    }
    if (state >= 0 && state !== own) seen.set(state, (seen.get(state) ?? 0) + 1.5);
    for (const [f, near] of seen) {
      const faith = sim.faiths[f].rec;
      // A faith about a shard speaks to those who live with it.
      const speaks =
        faith.shard >= 0 && sim.corrupter[i] === faith.shard ? 1 + 2 * sim.corruption[i] : 1;
      const young = 1 + ramp(sim.year - faith.born, 500, 0);
      const v = near * speaks * young;
      if (v > score) [best, score] = [f, v];
    }
    if (best < 0) continue;
    const t = sim.cultures[sim.culture[i]].rec.traits;
    // Those who hold a faith already let go of it slowly, and more slowly if their realm holds it too.
    const firm = own < 0 ? 1 : 0.25 + 0.75 * ramp(sim.year - sim.faiths[own].rec.born, 25, 200);
    const holds = own < 0 ? 1 : firm * (own === state ? 0.04 : best === state ? 0.35 : 0.12);
    const p =
      FAITH_TUNING.spread * sim.temper.zeal * Math.min(3, score) * holds * (1 + 0.4 * t.openness);
    if (!r.chance(clamp01(p))) continue;
    const list = turned.get(best);
    if (list) list.push(i);
    else turned.set(best, [i]);
  }
  for (const [f, regions] of turned) {
    const at = regions.reduce((a, b) => (sim.people[b] > sim.people[a] ? b : a));
    const more = regions.length > 1 ? ` and ${counted(regions.length - 1, 'district')} more` : '';
    const last = lastSpread(sim).get(f) ?? sim.faiths[f].rec.bornEvent;
    const realm = sim.owner[at];
    const e = sim.emit(
      'conversion',
      at,
      turnedWords(sim, `${sim.place(at)}${more}`, `{faith/${f}}`),
      {
        who: [['faith', `faith/${f}`]],
        because: [
          { event: last, how: 'its preachers had come so far' },
          ...(realm >= 0 && sim.realms[realm].rec.faith === f
            ? [{ fact: `{realm/${realm}}, which ruled there, held to it` }]
            : []),
        ],
        effects: [{ what: 'gained', ref: `faith/${f}`, amount: regions.length, text: 'districts' }],
        weight: 0.04 + Math.min(0.2, regions.length / 150),
      },
    );
    lastSpread(sim).set(f, e.id);
    for (const i of regions) sim.setFaith(i, f, e.id);
  }
}
const spreads = new WeakMap<Sim, Map<number, number>>();
const lastSpread = (sim: Sim): Map<number, number> => {
  let m = spreads.get(sim);
  if (!m) spreads.set(sim, (m = new Map()));
  return m;
};

function convertRealms(sim: Sim): void {
  const r = sim.rng('courts');
  for (const live of sim.living) {
    if (!lives(sim, live.ruler)) continue;
    const share = new Map<number, number>();
    for (const i of live.regions)
      if (sim.faith[i] >= 0)
        share.set(sim.faith[i], (share.get(sim.faith[i]) ?? 0) + sim.people[i]);
    let best = -1;
    for (const [f, p] of share) if (best < 0 || p > share.get(best)!) best = f;
    if (best < 0 || best === live.rec.faith) continue;
    if (share.get(best)! < live.people * (live.rec.faith < 0 ? 0.3 : 0.5) || !r.chance(0.45))
      continue;
    const old = live.rec.faith;
    const here = live.regions.find((i) => sim.faith[i] === best)!;
    const log = lastSpread(sim).get(best) ?? sim.faiths[best].rec.bornEvent;
    const e = sim.emit(
      'conversion',
      here,
      `{person/${live.ruler}} took the {faith/${best}} for {realm/${live.id}}` +
        (old >= 0 ? ` and gave up the {faith/${old}}` : ''),
      {
        who: [
          ['ruler', `person/${live.ruler}`],
          ['realm', `realm/${live.id}`],
          ['faith', `faith/${best}`],
        ],
        because: [{ event: log, how: 'so many of its people held to it already' }],
        effects: [{ what: 'changed', ref: `realm/${live.id}`, text: 'faith' }],
        weight: 0.15 + Math.min(0.2, live.regions.length / 200),
      },
    );
    live.rec.faith = best;
    live.tookFaith = { faith: best, event: e.id };
    if (sim.persons[live.ruler].piety > 0.65) earn(sim, live.ruler, 'the Pious', e.id);
  }
}

// ---- Parting ----

function partFaiths(sim: Sim): void {
  const r = sim.rng('schisms');
  let living = sim.faiths.filter((f) => f.rec.died < 0).length;
  const most = sim.temper.faiths + FAITH_TUNING.parted;
  for (const f of [...sim.faiths]) {
    if (f.rec.died >= 0 || living >= most) continue;
    const since = sim.year - f.lastSchism;
    if (f.regions < 60 || since < 225) continue;
    if (
      !r.chance(
        FAITH_TUNING.schism *
          sim.temper.zeal *
          ramp(f.regions, 50, 300) *
          (1 - living / (most + 1)) *
          2,
      )
    )
      continue;
    // It parts where a realm that holds it stands against the realm of its holy place, or where
    // another people than its founder's holds it.
    const site = sim.owner[f.rec.holySite];
    let rebel = -1;
    let least = 0.1;
    for (const live of sim.living) {
      if (live.rec.faith !== f.rec.id || live.id === site || live.regions.length < 6) continue;
      const opinion = site >= 0 ? (sim.known(site, live.id)?.opinion ?? 0) : 0;
      // A people whose ways are no longer the founder's reads the same words otherwise (D-206).
      const v =
        opinion -
        live.regions.length / 200 -
        (live.rec.culture === sim.persons[f.rec.founder].rec.culture ? 0 : 0.2) -
        0.4 * apart(sim.cultures[live.rec.culture].rec.traits, f.temper);
      if (v < least) [rebel, least] = [live.id, v];
    }
    if (rebel < 0) continue;
    const live = sim.realms[rebel];
    const regions = live.regions.filter((i) => sim.faith[i] === f.rec.id);
    for (const other of sim.living)
      if (
        other !== live &&
        other.rec.culture === live.rec.culture &&
        live.neighbors.has(other.id) &&
        other.id !== site
      )
        regions.push(...other.regions.filter((i) => sim.faith[i] === f.rec.id && r.chance(0.6)));
    if (regions.length < 6) continue;
    const at = regions.reduce((a, b) => (sim.people[b] > sim.people[a] ? b : a));
    const free = [...freeTenets(sim, f.rec.shard)];
    if (free.length === 0) continue;
    const [tenet, stance] = r.pick(free);
    const war = site >= 0 ? sim.known(site, rebel) : undefined;
    const grudge = war && landClaims(sim, war).pop();
    const pulse = f.rec.shard >= 0 ? sim.shards[f.rec.shard].pulse : -1;
    const because: Cause[] = [];
    if (pulse >= 0)
      because.push({
        event: pulse,
        how: 'the shard had stirred, and the old prayers had not held it',
      });
    if (grudge) because.push({ event: grudge.event, how: grudge.how });
    const bent = bentBy(sim, live.rec.culture, 0.2);
    if (bent && apart(sim.cultures[live.rec.culture].rec.traits, f.temper) > 0.15)
      because.push(bent.cause);
    if (because.length === 0)
      because.push(
        {
          event: f.rec.bornEvent,
          how: `the {faith/${f.rec.id}} was ${sim.year - f.rec.born} years old and read in many ways`,
        },
        {
          fact: `{realm/${rebel}} would not take its priests from ${site >= 0 ? `{realm/${site}}` : 'so far away'}`,
        },
      );
    const born = found(sim, at, f.rec.shard, stance, tenet, f.rec.id, because, regions);
    f.lastSchism = sim.year;
    living++;
    live.rec.faith = born.rec.id;
    live.tookFaith = { faith: born.rec.id, event: born.rec.bornEvent };
    if (site >= 0) sim.sour(site, rebel, -0.35);
  }
}

/**
 * Small circles that pray to what others fear, when a shard stirs or has long bent a people to it
 * (D-206). Adventurers break some.
 */
export function raiseCults(sim: Sim): void {
  const r = sim.rng('cults');
  for (const c of sim.cultures) {
    if (c.rec.died >= 0) continue;
    const bent = bentBy(sim, c.rec.id, 0.35);
    if (bent && r.chance(0.04)) gather(sim, bent.shard, bent.cause, c.rec.id);
  }
  for (const shard of sim.shards) {
    if (shard.pulse < 0 || !r.chance(0.2)) continue;
    gather(sim, shard.rec.id, {
      event: shard.pulse,
      how: 'the shard had stirred, and fear goes both ways',
    });
  }
}

/** A circle meets where a shard is felt, among one people if `culture` says so. */
function gather(sim: Sim, shard: number, why: Cause, culture = -1): void {
  const at = draw(
    sim.rng('cults'),
    Array.from(sim.people, (p, i) =>
      p > 150 &&
      sim.corrupter[i] === shard &&
      sim.corruption[i] > 0.25 &&
      (culture < 0 || sim.culture[i] === culture)
        ? 1
        : 0,
    ),
  );
  const seat = at < 0 ? -1 : sim.seatOf(at);
  if (seat < 0 || sim.cults.some((c) => c.region === at)) return;
  const e = sim.emit(
    'cult',
    at,
    `In {settlement/${seat}}, some began to meet by night and pray to {shard/${shard}}`,
    {
      who: [
        ['place', `settlement/${seat}`],
        ['shard', `shard/${shard}`],
      ],
      because: [why],
      effects: [
        { what: 'changed', ref: `settlement/${seat}`, text: 'had a circle that met by night' },
      ],
      weight: 0.1,
      settlement: seat,
    },
  );
  sim.cults.push({ region: at, settlement: seat, shard, event: e.id, year: sim.year });
}
