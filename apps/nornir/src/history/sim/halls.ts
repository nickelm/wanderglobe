/**
 * The fate of halls (D-1144). A hall is a thing people keep up, and it can be lost: to water, to the
 * weight of the rock, to those who dug for more than it bore, to an army, a sickness or an empty vein.
 * What is lost that way is told as it happened, floor by floor, so that a hall that stands dark today
 * can be walked into: which floors are under water, where the roof lies on the ground, who walled up
 * which gate, and what lives there now and since when.
 *
 * `trouble` is what comes over the halls that stand: a sign first, a floor given up, and then either
 * somebody mends it or the hall falls, for the one cause the sign named. `fall` is the end of one, for
 * whatever cause, and where its people went. `keep` is what comes after: something moves in (P-054),
 * comes out again to plague the farms, has the gate walled up before it, and is one day driven or
 * bargained out by a realm of dvärgar who want the hall back, or by a company nobody names.
 *
 * Only halls with troubles have a `HallHistory`; all chance is drawn from streams of its own.
 */
import { wayOf } from '../record/kinds';
import { inTalesOf } from './beings';
import { counted, thousands } from '../chronicle/prose';
import { clamp01, ramp } from '../maths';
import type {
  Cause,
  EntityRef,
  FallCause,
  FloorState,
  GateKind,
  GateState,
  HallBeing,
  HallFall,
  HallHistory,
  HallHolder,
} from '../record/types';
import { companyDeed } from './deeds';
import { arrive, empty, ordinal, refound, ruin } from './peoples';
import { lives } from './persons';
import { newCapital } from './realms';
import { lostWords } from './shards';
import { draw } from './state';
import type { Rng } from '@nickelm/wanderglobe/core';
import type { LiveRealm, LiveSettlement, Sim } from './state';

export const HALLS_TUNING = {
  /** Halls smaller or shallower than this have no troubles worth telling. */
  people: 150,
  levels: 3,
  /** A tick's chance of a first sign, for a hall whose land and ways ask for it (weight 1). */
  sign: 0.0009,
  /** A tick's chances once there is one: a second sign, the fall, and that it is mended. */
  worse: 0.03,
  falls: 0.022,
  mended: 0.045,
  /** Years a trouble lasts at most before it is one or the other. */
  lasts: 110,
  /** Chance that a hall a plague comes to is given up, for a sickness that kills everybody. */
  plague: 0.035,
  /** Chance that a hall is given up once an army has plundered it. */
  sacked: 0.35,
  /** A tick's chance that something moves into a fallen hall, soon after and centuries later. */
  comes: [0.045, 0.006],
  /** Years a tenant stays before anybody dares, and a tick's chances after that. */
  dares: 40,
  retaken: 0.0065,
  tried: 0.006,
  company: 0.0028,
  sealed: 0.012,
  wastes: 0.02,
  /** How far a realm of dvärgar reaches for a lost hall, and how far those who flee one go (km). */
  reach: 420,
  flight: 520,
} as const;

type Sign = 'water' | 'collapse' | 'greed' | 'vein';
interface Trouble {
  cause: Sign;
  events: number[];
}
export interface LiveHall {
  rec: HallHistory;
  trouble: Trouble | null;
}

/** A hall large enough that it is not left like a village: one of the six causes ends it. */
export const isDeep = (s: LiveSettlement): boolean =>
  s.site.dwelling === 'hall' && s.rec.levels >= HALLS_TUNING.levels && s.rec.peak >= 300;

// ---- The record of one hall ----

/** A hall's place in the record, made at its first trouble, with the gate it was founded with. */
export function hallOf(sim: Sim, id: number): LiveHall {
  let h = sim.halls.get(id);
  if (h) return h;
  const { rec } = sim.settlements[id];
  h = {
    rec: {
      settlement: id,
      floors: [],
      gates: [
        {
          kind: 'gate',
          states: [{ year: rec.founded, event: rec.states[0].event, state: 'open' }],
        },
      ],
      sieges: [],
      falls: [],
    },
    trouble: null,
  };
  sim.halls.set(id, h);
  return h;
}

/** The state of each floor of a hall today, the one by the gate first. */
export function floorsOf(h: HallHistory | undefined, levels: number): FloorState[] {
  const out = Array<FloorState>(levels).fill('open');
  for (const f of h?.floors ?? []) if (f.level <= levels) out[f.level - 1] = f.state;
  return out;
}

function setFloor(sim: Sim, h: LiveHall, level: number, state: FloorState, event: number): void {
  const { levels } = sim.settlements[h.rec.settlement].rec;
  const floors = floorsOf(h.rec, levels);
  if (level < 1 || level > levels || floors[level - 1] === state) return;
  // Nobody lights or drains a floor whose stairs lie under rock.
  if (state === 'open' && floors.slice(0, level - 1).includes('collapsed')) return;
  h.rec.floors.push({ year: sim.year, event, level, state });
}

export function setGate(
  sim: Sim,
  h: LiveHall,
  state: GateState,
  event: number,
  o: { kind?: GateKind; by?: EntityRef; cave?: number; road?: number } = {},
): void {
  const { kind = 'gate', by, cave, road } = o;
  let g = h.rec.gates.find((x) => x.kind === kind && x.road === road);
  if (!g) {
    g = { kind, states: [], ...(cave === undefined ? {} : { cave }), ...(road === undefined ? {} : { road }) }; // prettier-ignore
    h.rec.gates.push(g);
  }
  if (g.states[g.states.length - 1]?.state === state) return;
  g.states.push({ year: sim.year, event, state, ...(by ? { by } : {}) });
}

const last = (h: LiveHall | undefined): HallFall | undefined => h?.rec.falls.at(-1);
/** The fall a hall still lies under, and who holds it. */
const lying = (h: LiveHall | undefined): HallFall | undefined => {
  const f = last(h);
  return f && f.again < 0 ? f : undefined;
};
const holder = (f: HallFall | undefined): HallHolder | undefined => {
  const x = f?.holders.at(-1);
  return x && x.to < 0 ? x : undefined;
};

/** Whether something holds a hall of a region, so that no dvärgar come to live there. */
export const barred = (sim: Sim, region: number): boolean => sim.heldHalls.has(region);
/** Whether its gate is walled up: nobody goes in or out before the wall is down. */
const walled = (h: LiveHall): boolean => h.rec.gates[0].states.at(-1)!.state === 'sealed';
export const walledUp = (sim: Sim, id: number): boolean => {
  const h = sim.halls.get(id);
  return h !== undefined && walled(h);
};
export const heldBy = (sim: Sim, id: number): HallHolder | undefined =>
  holder(lying(sim.halls.get(id)));

// ---- Signs ----

const lowest = (h: LiveHall, levels: number): number => {
  const f = floorsOf(h.rec, levels);
  for (let k = levels; k > 0; k--) if (f[k - 1] === 'open') return k;
  return 0;
};

interface Words {
  /** The first sign and one that comes after it; `{at}` is the hall, `{n}` the floor that is lost. */
  sign: readonly string[];
  worse: readonly string[];
  /** Why, a plain fact. */
  why: readonly string[];
  /** What the sign is when a fall, or a mending, names it. */
  how: string;
  mended: readonly string[];
  mender: readonly string[];
}
const SIGNS: Readonly<Record<Sign, Words>> = {
  water: {
    sign: [
      'Water stood in the lowest gallery of {at}, and the {n} level was given up',
      'The buckets of {at} went up and down all winter, and by spring the {n} level was under water',
      'The {n} level of {at} filled overnight, black and very cold',
    ],
    worse: [
      'The water in {at} rose again and took the {n} level',
      'The {n} level of {at} went the way of the one below it, under water',
    ],
    why: [
      'the miners had broken through into a wet seam',
      'the drain that led out to the valley had fallen in',
      'the springs in the rock ran twice as full after a run of wet years',
      'they had dug below the river outside without knowing it',
    ],
    how: 'water had come into its lowest galleries',
    mended: [
      'They cut a drain out to the hillside, and the water in {at} went down',
      'A wheel was hung in the lowest shaft of {at}, and it lifted the water faster than it came',
    ],
    mender: ['water had come into its lowest galleries'],
  },
  collapse: {
    sign: [
      'Cracks ran through the roof of the {n} level of {at}, and it was shored with oak and then left',
      'A gallery of {at} came down behind the last cart out of it, and the {n} level was lost',
      'The {n} level of {at} began to groan at night, and one morning it was full of rock',
    ],
    worse: [
      'More of the roof came down in {at}, and the {n} level went with it',
      'The rock over {at} moved again and closed the {n} level',
    ],
    why: [
      'the span of the hall there was wider than the rock would bear',
      'there was a seam of clay in the rock over it',
      'the oldest halls had been cut one straight above the other',
      'the mountain had shaken that autumn, and the cups had fallen from the shelves',
    ],
    how: 'the roof had begun to come down in its lower halls',
    mended: [
      'The masons of {at} set a double row of pillars under the old roof, and it held',
      'They filled two halls of {at} with rubble from floor to roof, and the rock over them was still again',
    ],
    mender: ['the roof had begun to come down in its lower halls'],
  },
  greed: {
    sign: [
      'The miners of {at} began to cut away the pillars of the {n} level, which were good ore from top to bottom',
      'A third treasury was cut at {at}, on the {n} level, behind three doors',
    ],
    worse: [],
    why: [
      'the hall was rich, and its neighbors were richer',
      'whoever brought up the most metal sat nearest the head of the table',
      'ore was dear that year, and a pillar is ore that somebody has already found',
    ],
    how: '',
    mended: [
      'The elders of {at} forbade the cutting of pillars, and had the thin ones ringed with iron',
    ],
    mender: ['the pillars were going the way of the ore'],
  },
  vein: {
    sign: [
      'The vein under {at} grew thin, and the {n} level was left dark',
      'The miners of {at} followed the vein into the {n} level and lost it there',
    ],
    worse: ['Another pit of {at} ran into barren rock, and the {n} level was left dark'],
    why: ['they had dug there for generations, and a vein has an end'],
    how: 'the vein it lived on had grown thin',
    mended: ['The miners of {at} found the vein again behind a fault in the rock'],
    mender: ['the vein it lived on had grown thin'],
  },
};
const PILLARS = 'its pillars had been cut away for their ore';
const HOARD = 'there was more gold in it than its people could guard';

/** How much a hall's land and ways ask for each kind of trouble. */
function asks(sim: Sim, s: LiveSettlement): Record<Sign, number> {
  const { region, levels } = s.rec;
  const { moisture, ore } = sim.land.s.regions;
  const cave = s.site.cave >= 0 ? sim.land.caves[s.site.cave] : undefined;
  const deep = ramp(levels, 2, 9);
  return {
    water: (0.4 + deep) * (ramp(moisture[region], 0.25, 0.7) + (cave?.water ?? 0)),
    collapse: (0.35 + 0.7 * deep) * (0.7 + 0.5 * ramp(sim.land.s.regions.relief[region], 30, 90)),
    greed: 3 * deep * ramp(s.people, 400, 1500) * (0.4 + 1.2 * ore[region]),
    vein: ore[region] > 0.1 ? 2.4 * deep : 0,
  };
}
const CAUSES: readonly Sign[] = ['water', 'collapse', 'greed', 'vein'];

/** Every few years: the first signs, and what became of the last ones. */
export function trouble(sim: Sim): void {
  const T = HALLS_TUNING;
  for (let i = 0; i < sim.land.count; i++) {
    if (sim.under.can.hall[i] === 0) continue;
    for (const id of [...sim.standingOf(i, 'hall')]) {
      const s = sim.settlements[id];
      if (s.site.dwelling !== 'hall') continue;
      const h = sim.halls.get(id);
      const r = sim.rng('halls');
      if (h) rehang(sim, h, s, r);
      if (s.rec.levels < T.levels) continue;
      if (h) {
        relight(sim, h, s);
        if (!h.trouble) reclaim(sim, h, s, r);
      }
      if (h?.trouble) {
        const roll = r.nextFloat();
        const weight = h.trouble.events.length;
        const fell = T.falls * weight;
        const long = sim.year - sim.events[h.trouble.events[weight - 1]].year >= T.lasts;
        const share = fell / (fell + T.mended);
        if (long ? roll < share : roll < fell) collapseOf(sim, s, h.trouble);
        else if (long || roll < fell + T.mended) mend(sim, s, h, h.trouble);
        else if (roll < fell + T.mended + T.worse && weight < 3) sign(sim, s, h.trouble.cause);
        continue;
      }
      if (s.people < T.people) continue;
      const by = asks(sim, s);
      const sum = CAUSES.reduce((n, c) => n + by[c], 0);
      if (!r.chance(T.sign * sum)) continue;
      sign(sim, s, CAUSES[draw(r, CAUSES.map((c) => by[c]))]); // prettier-ignore
    }
  }
}

/** Floors left dark for want of people are lit again when there are people for them. */
function relight(sim: Sim, h: LiveHall, s: LiveSettlement): void {
  if (h.trouble?.cause === 'vein' || s.state === 'declining' || s.people < 0.9 * s.best.people) return;
  const floors = floorsOf(h.rec, s.rec.levels);
  if (!floors.includes('dark')) return;
  // Whatever made the place larger again is the same event that says so.
  const { event, state, year } = s.rec.states[s.rec.states.length - 1];
  const since = h.rec.floors.findLast((f) => f.state === 'dark')!;
  if (state !== 'thriving' || event < since.event || year !== sim.year) return;
  floors.forEach((f, k) => f === 'dark' && setFloor(sim, h, k + 1, 'open', event));
} // prettier-ignore

/** A gate an army broke is hung again once there is peace for it. */
function rehang(sim: Sim, h: LiveHall, s: LiveSettlement, r: Rng): void {
  const { state, event, year } = h.rec.gates[0].states.at(-1)!;
  if (state !== 'broken' || sim.year - year < 5 || s.people < 60 || !r.chance(0.3)) return;
  const { id, region } = s.rec;
  const e = sim.emit(
    'hall-mended',
    region,
    r.pick([
      `The smiths of {settlement/${id}} hung a new gate, with four doors in it`,
      `A gate of oak and iron was hung again at {settlement/${id}}, and the old hinges were set up inside to be seen`,
      `The gate of {settlement/${id}} was hung again, and the names of those who had held the old one were cut over it`,
    ]),
    {
      who: [['place', `settlement/${id}`]],
      because: [{ event, how: 'the old gate had been broken' }],
      effects: [{ what: 'gained', ref: `settlement/${id}`, text: 'a gate that shut' }],
      weight: 0.05,
      settlement: id,
    },
  );
  s.rec.events.push(e.id);
  setGate(sim, h, 'open', e.id);
}

/** Floors that an old trouble took are won back one day, when there are people for them. */
function reclaim(sim: Sim, h: LiveHall, s: LiveSettlement, r: Rng): void {
  const { id, region, levels } = s.rec;
  if (s.state === 'declining' || s.people < 200) return;
  const floors = floorsOf(h.rec, levels);
  // From above: nobody carries rock or water out of a floor that lies under another lost one.
  const wet = floors.find((f) => f === 'drowned' || f === 'collapsed') === 'drowned';
  if ((!wet && !floors.includes('collapsed')) || !r.chance(wet ? 0.035 : 0.02)) return;
  const level = wet ? floors.indexOf('drowned') + 1 : floors.indexOf('collapsed') + 1;
  const at = `{settlement/${id}}`;
  const n = floors.filter((f) => f === 'drowned').length;
  const text = wet
    ? r.pick([
        `After ${counted(2 + r.int(9), 'year')} of buckets the people of ${at} stood on the floor of ${n > 1 ? 'the drowned levels' : `the ${ordinal(level)} level`} again`,
        `A drain was driven in to ${at} from the valley, and one spring the water ran out of ${n > 1 ? 'the drowned levels' : `the ${ordinal(level)} level`}`,
      ])
    : r.pick([
        `The people of ${at} carried the fallen rock out of the ${ordinal(level)} level, basket by basket, and found the tools still hanging there`,
        `The ${ordinal(level)} level of ${at} was dug out again, and vaulted this time`,
      ]);
  const e = sim.emit('hall-mended', region, text, {
    who: [['place', `settlement/${id}`]],
    because: [
      {
        fact: r.pick([
          `there were ${thousands(Math.round(s.people / 50) * 50)} souls in the levels above, and no room to lay a table`,
          'the old maps showed ore down there',
          'nobody had liked to sleep over it',
        ]),
      },
    ],
    effects: [{ what: 'gained', ref: `settlement/${id}`, text: 'a part of the old halls again' }],
    weight: 0.06,
    settlement: id,
  });
  s.rec.events.push(e.id);
  floors.forEach((f, k) => {
    if (wet ? f === 'drowned' : k + 1 === level) setFloor(sim, h, k + 1, 'open', e.id);
  });
}

/** Whether a hall is dug deeper now: not while it is in trouble, half empty, or below water. */
export function digsOn(sim: Sim, s: LiveSettlement): boolean {
  if (s.site.dwelling !== 'hall') return true;
  if (s.state === 'declining' || s.people < 0.7 * s.best.people) return false;
  const h = sim.halls.get(s.rec.id);
  if (!h) return true;
  // Those who came back to a fallen hall have the old floors to fill first.
  const f = last(h);
  if (f && sim.year - f.again < 60) return false;
  return !h.trouble && !floorsOf(h.rec, s.rec.levels).some((f) => f === 'drowned' || f === 'collapsed'); // prettier-ignore
}
/** Whether some of its floors lie dark: whoever digs below them lights them first. */
export const hasDark = (sim: Sim, s: LiveSettlement): boolean =>
  floorsOf(sim.halls.get(s.rec.id)?.rec, s.rec.levels).includes('dark');
export function light(sim: Sim, s: LiveSettlement, event: number): void {
  const h = sim.halls.get(s.rec.id);
  if (!h) return;
  floorsOf(h.rec, s.rec.levels).forEach((f, k) => f === 'dark' && setFloor(sim, h, k + 1, 'open', event)); // prettier-ignore
}

function sign(sim: Sim, s: LiveSettlement, cause: Sign): void {
  const { id, region, levels } = s.rec;
  const h = hallOf(sim, id);
  const r = sim.rng('halls');
  const W = SIGNS[cause];
  const again = h.trouble !== null;
  const list = again ? W.worse : W.sign;
  const level = lowest(h, levels);
  if (list.length === 0 || level < 2) return;
  const text = r.pick(list);
  const before = h.trouble?.events.at(-1);
  const at = `{settlement/${id}}`;
  const e = sim.emit(
    'hall-warned',
    region,
    text.replace('{at}', at).replace('{n}', ordinal(level)),
    {
      who: [['place', `settlement/${id}`]],
      because: before === undefined ? [{ fact: r.pick(W.why) }] : [{ event: before, how: W.how }],
      effects: [
        cause === 'greed'
          ? { what: 'changed', ref: `settlement/${id}`, amount: level, text: 'dug for more than it needed' } // prettier-ignore
          : {
              what: 'lost',
              ref: `settlement/${id}`,
              amount: 1,
              text: `its ${ordinal(level)} level`,
            },
      ],
      weight: 0.07 + 0.005 * levels,
      settlement: id,
    },
  );
  s.rec.events.push(e.id);
  h.trouble ??= { cause, events: [] };
  h.trouble.events.push(e.id);
  if (cause === 'greed') {
    if (text.startsWith('A third')) sim.hoards.set(id, level);
    return;
  }
  setFloor(sim, h, level, cause === 'water' ? 'drowned' : cause === 'vein' ? 'dark' : 'collapsed', e.id); // prettier-ignore
  if (cause === 'vein') sim.under.poor.add(region);
}

function mend(sim: Sim, s: LiveSettlement, h: LiveHall, t: Trouble): void {
  const { id, region, levels } = s.rec;
  const W = SIGNS[t.cause];
  const r = sim.rng('halls');
  const dry = t.cause !== 'collapse';
  const begun = t.events[t.events.length - 1];
  const e = sim.emit('hall-mended', region, r.pick(W.mended).replace('{at}', `{settlement/${id}}`), {
    who: [['place', `settlement/${id}`]],
    because: [{ event: begun, how: W.mender[0] }],
    effects: [{ what: 'gained', ref: `settlement/${id}`, text: dry && t.cause !== 'greed' ? 'its lowest levels again' : 'a roof that held' }],
    weight: 0.06,
    settlement: id,
  }); // prettier-ignore
  s.rec.events.push(e.id);
  h.trouble = null;
  if (t.cause === 'vein') sim.under.poor.delete(region);
  if (dry)
    floorsOf(h.rec, levels).forEach((f, k) => {
      if (f === 'drowned' || (t.cause === 'vein' && f === 'dark')) setFloor(sim, h, k + 1, 'open', e.id); // prettier-ignore
    });
}

/** A hall that hungers gives up its lowest floor: fewer live there, and fires cost bread too. */
export function hungry(sim: Sim, id: number, event: number): void {
  const s = sim.settlements[id];
  if (s.rec.levels < HALLS_TUNING.levels) return;
  const h = hallOf(sim, id);
  const level = lowest(h, s.rec.levels);
  if (level >= 3) setFloor(sim, h, level, 'dark', event);
}

// ---- Falls ----

/** What the sign foretold. */
function collapseOf(sim: Sim, s: LiveSettlement, t: Trouble): void {
  const { id, region, levels } = s.rec;
  const r = sim.rng('halls');
  const at = `{settlement/${id}}`;
  const sign = t.events[t.events.length - 1];
  const hoard = t.cause === 'greed' && sim.hoards.has(id);
  const because: Cause[] = [
    { event: sign, how: t.cause === 'greed' ? (hoard ? HOARD : PILLARS) : SIGNS[t.cause].how },
  ];
  const down = (n: number, state: FloorState, from = levels): readonly [number, FloorState][] =>
    Array.from({ length: Math.max(0, Math.min(n, from)) }, (_, k) => [from - k, state] as const);
  const common = { signs: [...t.events], because };
  switch (t.cause) {
    case 'water': {
      // Higher than it stood already, wherever there is a floor above that.
      const wet = floorsOf(hallOf(sim, id).rec, levels).indexOf('drowned');
      const deep = Math.max(2, Math.round(levels * r.range(0.45, 0.9)), wet < 0 ? 0 : Math.min(levels, levels - wet + 1));
      const text = r.pick([
        `The water came up through ${at} floor by floor, and its people went out by the gate with what they could carry`,
        `The river found its way into ${at}, and by morning the forges were out and the benches floated; those who could swim opened the gate`,
        `In one night the water in ${at} rose to the ${ordinal(levels - deep + 1)} level, and those who woke in time ran for the gate`,
      ]);
      fall(sim, id, 'water', { ...common, text, dead: r.range(0.03, 0.15), floors: down(deep, 'drowned') });
      return;
    }
    case 'collapse': {
      // The first to go is one that was still there.
      const floors = floorsOf(hallOf(sim, id).rec, levels);
      let from = Math.max(2, levels - r.int(Math.max(1, levels >> 1)));
      while (from > 1 && floors[from - 1] !== 'open') from--;
      const text = r.pick([
        `The roof of the great hall of ${at} came down, and the galleries round it after it`,
        `Rock fell for a day and a night in ${at}, and when the dust had come out of the gate its people came after it and stayed out`,
        `The mountain settled on ${at}: the ${ordinal(from)} level went first, and nobody trusted the others again`,
      ]);
      const dead = r.range(0.08, 0.35);
      // What lay under the rock went with it: nobody comes there again but through what fell.
      const top = Math.max(2, from - Math.max(1, Math.round(levels * r.range(0.25, 0.55))) + 1);
      fall(sim, id, 'collapse', { ...common, text, dead, floors: down(levels - top + 1, 'collapsed') });
      return;
    }
    case 'vein': {
      const text = r.pick([
        `The last pit of ${at} ended in barren rock, and its people went where there was ore`,
        `The hammers of ${at} stopped one after another, and in the end there was more work anywhere else`,
        `Nothing but gravel came up out of ${at} any more, and the hall was given up family by family`,
      ]);
      fall(sim, id, 'vein', { ...common, text, dead: 0, floors: [] });
      return;
    }
    case 'greed': {
      if (hoard) {
        // What would come for it has the other hall of the mountain already.
        if (barred(sim, region)) return;
        // Where the land is dry and high it is a drake; elsewhere a lindorm.
        const being: HallBeing = drakes(sim, region) ? 'drake' : 'lindorm';
        const text = being === 'drake'
          ? `A drake came down on ${at} for its gold, burned the gate off its hinges and lay down in the treasury`
          : `A lindorm came up out of the dark under ${at}, coiled itself round the gold in the treasury, and nobody could move it`;
        const e = fall(sim, id, 'greed', { ...common, text: told(sim, id, being)(text), dead: r.range(0.05, 0.2), floors: [], gate: being === 'drake' ? 'broken' : undefined });
        moveIn(sim, id, being, e);
        return;
      }
      const text = `The pillars of ${at} had been cut too thin, and one evening the lower halls closed like a book`;
      fall(sim, id, 'greed', { ...common, text, dead: r.range(0.15, 0.4), floors: down(Math.min(levels - 1, Math.max(2, Math.round(levels * 0.5))), 'collapsed') });
    }
  }
} // prettier-ignore

interface Fall {
  text: string;
  because: Cause[];
  signs: number[];
  /** Share of its people who died. */
  dead: number;
  floors: readonly (readonly [level: number, state: FloorState])[];
  gate?: GateState;
  by?: EntityRef;
  war?: number;
}

/** What was left behind, by what a hall lived on and how it fell. */
function leavings(sim: Sim, s: LiveSettlement, cause: FallCause): HallFall['left'] {
  const { region, levels, id } = s.rec;
  const goods = sim.ground.goods(region);
  const all: [string, number][] = [
    ['the anvils of the great forge', Math.min(levels, 2)],
    ['the stone table its elders had judged at', 1],
    ['the rolls its scribes had kept since the founding', Math.min(levels, 3)],
    ['the bell that had rung the shifts', 1],
    ['its brewing vats', Math.min(levels, 2)],
    ['the stone beds of its dead', levels],
  ];
  if (goods.includes('ore')) all.push(['iron in bars, stacked to the roof', levels - 1]);
  if (goods.includes('salt')) all.push(['a storeroom of salt', levels - 1]);
  if (goods.includes('marble')) all.push(['a row of columns nobody had come for', 1]);
  const r = sim.rng('halls/left');
  const out: HallFall['left'] = [];
  const realm = sim.owner[region];
  if (realm >= 0 && sim.realms[realm].capital === id)
    out.push({ what: `the high seat of {realm/${realm}}`, level: 1 });
  if (cause === 'greed' || sim.hoards.has(id))
    out.push({
      what: 'the gold and silver of its treasury',
      level: sim.hoards.get(id) ?? Math.max(1, levels - 1),
    });
  for (let k = 0; k < 2; k++) {
    const [[what, level]] = all.splice(r.int(all.length), 1);
    out.push({ what, level: Math.max(1, level) });
  }
  return out.sort((a, b) => a.level - b.level);
}

/** A hall falls: its floors and its gate as the cause left them, and its people wherever they can go. */
export function fall(sim: Sim, id: number, cause: FallCause, o: Fall): number {
  const s = sim.settlements[id];
  const { region, levels } = s.rec;
  const h = hallOf(sim, id);
  // Those a sack or a sickness has just taken are counted there and not here.
  const heads = Math.min(s.people, sim.people[region] * sim.shareOf(region, 'hall'));
  const dead = Math.round(heads * o.dead);
  const fled = Math.round(heads) - dead;
  const left = leavings(sim, s, cause);
  const e = sim.emit('hall-falls', region, o.text + (dead > 0 ? `; ${lostWords(dead)} died` : ''), {
    who: [['place', `settlement/${id}`]],
    because: o.because,
    effects: [
      { what: 'ruined', ref: `settlement/${id}` },
      ...(dead > 0
        ? [{ what: 'lost', ref: `region/${region}`, amount: dead, text: 'people' } as const]
        : []),
    ],
    weight: 0.22 + Math.min(0.3, heads / 8000) + 0.01 * levels,
    settlement: id,
    ...(o.war === undefined ? {} : { war: o.war }),
  });
  h.trouble = null;
  h.rec.falls.push({ cause, year: sim.year, event: e.id, signs: o.signs, levels, dead, fled, left, holders: [], again: -1 }); // prettier-ignore
  for (const [level, state] of o.floors) setFloor(sim, h, level, state, e.id);
  if (o.gate) setGate(sim, h, o.gate, e.id, { by: o.by });
  if (cause === 'vein') s.spent = 'vein';
  sim.under.poor.delete(region);
  sim.hoards.delete(id);
  const realm = sim.owner[region];
  const seat = realm >= 0 && sim.realms[realm].capital === id;
  const folk = s.site.dwelling === 'hall' && sim.wayIn(region) === 'hall' ? sim.culture[region] : sim.minority[region]; // prettier-ignore
  sim.strike(region, e.id, `{settlement/${id}} had fallen`, 0.5, 'hall');
  if (realm >= 0)
    sim.strikeRealm(sim.realms[realm], e.id, `{settlement/${id}} had been lost`, seat ? 0.7 : 0.35);
  ruin(sim, id, e.id);
  flee(sim, region, folk, dead, fled, e.id);
  if (seat && sim.realms[realm].rec.died < 0) newCapital(sim, sim.realms[realm]);
  return e.id;
}

/** Those who got away go to the nearest halls of dvärgar, or cut a new one in a mountain nobody has. */
function flee(sim: Sim, i: number, folk: number, dead: number, fled: number, event: number): void {
  const { people } = sim;
  const most = sim.culture[i] === folk;
  const others = sim.standingOf(i, 'hall').filter((x) => sim.settlements[x].site.dwelling === 'hall');
  const less = sim.minority[i] >= 0 ? sim.minorityShare[i] : 0;
  const digging = people[i] * (most ? 1 - less : less);
  const farming = people[i] - digging;
  // With no other hall there, the herders round it go too.
  const gone = others.length > 0 ? Math.min(digging * 0.9, dead + fled) : digging;
  const out = Math.max(0, gone - dead);
  if (out >= 1) refuge(sim, i, folk, out, event);
  const stay = digging - gone;
  if (stay >= 15) {
    people[i] = stay + farming;
    if (less > 0) sim.minorityShare[i] = clamp01((most ? farming : stay) / people[i]);
  } else if (!most) {
    people[i] = farming;
    sim.minority[i] = -1;
    sim.minorityShare[i] = 0;
  } else if (farming >= 25) {
    people[i] = farming;
    sim.setCulture(i, sim.minority[i], event);
    sim.minority[i] = -1;
    sim.minorityShare[i] = 0;
  } else {
    people[i] = 0;
    empty(sim, i, event);
  }
} // prettier-ignore

function refuge(sim: Sim, from: number, folk: number, out: number, event: number): void {
  const far = sim.ground.reach([from], HALLS_TUNING.flight);
  const { people, under } = sim;
  const near: [number, number][] = [];
  let bare = -1;
  for (let j = 0; j < far.length; j++) {
    if (j === from || far[j] === Infinity || under.can.hall[j] === 0 || barred(sim, j)) continue;
    if (sim.shareOf(j, 'hall') > 0.02 && sim.seatOf(j, (s) => s.site.dwelling === 'hall') >= 0) near.push([far[j], j]); // prettier-ignore
    else if (sim.culture[j] < 0 && people[j] <= 0 && sim.carries(j, 'hall') > 150 && (bare < 0 || far[j] < far[bare])) bare = j; // prettier-ignore
  }
  near.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const effects = sim.events[event].effects;
  // A band large enough to begin again does, where there is an empty mountain within reach.
  if (bare >= 0 && out > 120 && (near.length === 0 || far[bare] < 1.5 * near[0][0])) {
    const band = Math.min(out * 0.5, 0.7 * sim.carries(bare, 'hall'));
    out -= band;
    arrive(sim, from, bare, band, folk);
  }
  const to = near.slice(0, 3);
  const sum = to.reduce((n, [d]) => n + 1 / (40 + d), 0);
  for (const [d, j] of to) {
    // Some die on the way, and some go to live among strangers.
    const n = (0.85 * out) / (40 + d) / sum;
    if (n < 1) continue;
    const mine = sim.shareOf(j, 'hall') * people[j];
    people[j] += n;
    if (sim.minority[j] >= 0) sim.minorityShare[j] = sim.wayIn(j) === 'hall' ? (people[j] - mine - n) / people[j] : (mine + n) / people[j]; // prettier-ignore
    const seat = sim.seatOf(j, (s) => s.site.dwelling === 'hall');
    effects.push({ what: 'gained', ref: `settlement/${seat}`, amount: Math.round(n), text: 'people who had fled' }); // prettier-ignore
    if (j !== to[0][1] || n < 20) continue;
    const e = sim.events[event];
    e.text += `${e.text.endsWith('people died') ? ', and many of the rest' : '; many of them'} went to {settlement/${seat}}`;
  }
}

/** A plague has come to a district; where all breathe one air it can be the end of a hall. */
export function sicken(sim: Sim, region: number, event: number, share: number): void {
  if (sim.under.can.hall[region] === 0) return;
  const id = sim.seatOf(region, (s) => s.site.dwelling === 'hall');
  if (id < 0) return;
  const s = sim.settlements[id];
  if (s.people < HALLS_TUNING.people || s.rec.levels < HALLS_TUNING.levels) return;
  const r = sim.rng('halls/plague');
  if (!r.chance(HALLS_TUNING.plague * share * 2)) return;
  const at = `{settlement/${id}}`;
  fall(sim, id, 'plague', {
    text: r.pick([
      `The sickness would not leave ${at}, where all breathed the same air; those who could still walk went out and walled up the gate behind them`,
      `In ${at} there were soon too few to carry out the others, and the last who were well shut the gate from outside`,
    ]),
    because: [{ event, how: `{event/${event}} had come in with the grain carts` }],
    signs: [],
    dead: r.range(0.4, 0.7),
    floors: [],
    gate: 'sealed',
    by: `culture/${s.rec.culture}`,
  });
}

/** After a sack, a hall may stay dark. */
export function burnOut(sim: Sim, id: number, sack: number, by: number, war: number): boolean {
  const s = sim.settlements[id];
  const r = sim.rng('halls/sack');
  if (s.state === 'ruined' || !r.chance(HALLS_TUNING.sacked)) return false;
  const at = `{settlement/${id}}`;
  fall(sim, id, 'siege', {
    text: r.pick([
      `The timber in ${at} burned for nine days, and nobody came back to light the halls again`,
      `Those who were left of ${at} went away over the mountain and did not come back`,
      `There was nobody left in ${at} who knew how the pumps and the vents were kept, and before winter it was given up`,
    ]),
    because: [{ event: sack, how: `{realm/${by}} had broken in and plundered it` }],
    signs: [],
    dead: r.range(0.1, 0.3),
    floors: [],
    gate: 'broken',
    by: `realm/${by}`,
    war,
  });
  return true;
}

// ---- What moves in ----

const drakes = (sim: Sim, i: number): boolean =>
  sim.land.isDry(i) && sim.land.s.regions.temperature[i] > 8;

interface Tenant {
  words: (n: number) => string;
  comes: readonly string[];
  /** The same where the gate had been walled up. */
  through: string;
  /** Why there: a fact, or what the fall left. */
  why: string;
  preys: readonly string[];
  danger: number;
  /** How a realm wins the hall from it, and how a company nobody named did. */
  won: readonly string[];
  deed: readonly (readonly [text: string, what: string])[];
  /** The two where it had been walled in; empty for those nobody walls in. */
  walled: readonly [won: string, deed: string];
}
const TENANTS: Readonly<Record<HallBeing, Tenant>> = {
  draugar: {
    words: (n) => `${n} draugar`,
    comes: [
      'There was knocking from inside {at}, and draugar walked where its people had lived',
      'Those who had been left lying in {at} got up again, and were draugar',
    ],
    through: 'One night in winter the wall in the gate of {at} was pushed out from inside, and draugar walked where its people had lived',
    why: 'its dead had been left where they fell, and nobody had said the words over them',
    preys: [
      'Draugar came out of {at} in the long nights and sat on the roofs of {near}',
      'The draugar of {at} followed a herd down to {near} and rode the cattle to death',
      'In {near} the dogs would not go out after dark, and in the morning there were wet footprints from {at} to every door',
      'A shepherd of {near} was met on the road by draugar from {at} and was never warm again',
    ],
    danger: 24,
    won: ['went down into {at} with torches and priests, and buried its dead as they should have been buried the first time'],
    deed: [['went down into {at} and laid its draugar to rest, one after another', 'laid the draugar of {at} to rest']],
    walled: [
      'had the wall in the gate of {at} taken down at noon, went in with torches and priests, and buried its dead as they should have been buried the first time',
      'broke through the wall in the gate of {at} and laid its draugar to rest, one after another',
    ],
  },
  lindorm: {
    words: () => 'a lindorm',
    comes: [
      'A lindorm crept into {at} and lay down on what gold was left there',
      'Something had worn a smooth track in through the gate of {at}; it was a lindorm, and it had come to stay',
    ],
    through: 'A lindorm found {at} walled up, wore the wall down with its back, and went in to what gold was left there',
    why: 'a lindorm looks for gold, and for a place where nobody comes',
    preys: [
      'The lindorm of {at} came out in the spring and lay across the road to {near}',
      'The lindorm of {at} took the sheep of {near}, and then the dogs',
      'The lindorm of {at} lay in the mill pond of {near} all summer, and nobody ground any corn',
    ],
    danger: 32,
    won: ['had seven shields of raw hide made, stood behind them in the gate of {at}, and killed the lindorm that lay there'],
    deed: [['waited nine days by the gate of {at} and killed the lindorm when it came out to drink', 'killed the lindorm of {at}']],
    walled: [
      'had one stone taken out of the wall in the gate of {at}, and killed the lindorm behind it when it put out its head',
      'took one stone out of the wall in the gate of {at}, waited nine days beside the hole and killed the lindorm when it came out to drink',
    ],
  },
  drake: {
    words: () => 'a drake',
    comes: ['A drake came over the dry mountains and took the upper halls of {at}'],
    through: 'A drake came over the dry mountains, tore the wall out of the gate of {at} and took the halls behind it',
    why: 'it was high and dry there, and there was gold in it',
    preys: ['The drake of {at} burned the fields of {near} from end to end', 'The drake of {at} was seen over {near} three evenings, and on the fourth the granary burned', 'The drake of {at} took the bell tower of {near} for a perch, and it fell'],
    danger: 44,
    won: ['went into {at} by night with wet hides and long spears, and the drake there did not wake in time'],
    deed: [['went into {at} by night with wet hides and long spears, and killed the drake in its sleep', 'killed the drake of {at}']],
    walled: [
      'had a hole broken in the wall that closed {at}, went in by night with wet hides and long spears, and the drake there did not wake in time',
      'broke through the wall in the gate of {at} by night, with wet hides and long spears, and killed the drake in its sleep',
    ],
  },
  jättar: {
    words: (n) => `${n} jättar`,
    comes: ['{Jättar} broke the gate of {at} wide enough for themselves and moved in', '{Jättar} came down from the heights in a hard winter and took the halls of {at}'],
    through: '{Jättar} kicked in the wall that closed the gate of {at} and moved in',
    why: 'the halls there were high enough for them, and out of the wind',
    preys: ['The jättar of {at} came down to {near} and carried off the oxen, plow and all', 'The jättar of {at} threw rocks at {near} for a whole day, for the sport of it', 'The jättar of {at} drank the well of {near} dry and sat down on the barn'],
    danger: 34,
    won: ['had a great bell hung in the gate of {at} and rung day and night, until the jättar there could bear it no longer'],
    deed: [['kept the jättar of {at} asking riddles until the sun came in at the gate', 'outsat the jättar of {at}']],
    walled: [
      'had a great bell hung before the wall in the gate of {at} and rung day and night, until the jättar behind it kicked the wall down and went away over the mountain',
      'took down the wall in the gate of {at} by night and kept the jättar behind it asking riddles until the sun came in',
    ],
  },
  rövare: {
    words: (n) => `a band of ${counted(n * 3, 'robber')}`,
    comes: ['Robbers found {at} empty, and it had room for more than they could steal', 'A band of robbers moved into {at}; three could hold its gate against fifty'],
    through: 'Robbers took down the wall in the gate of {at} stone by stone, and used the stones for a watchtower over the road',
    why: 'a road went by below it, and nobody watched the gate',
    preys: ['The robbers of {at} stopped every cart on the way to {near}', 'The robbers of {at} came down on {near} at harvest time and took a third of it', 'The robbers of {at} let it be known in {near} what a quiet winter would cost'],
    danger: 15,
    won: ['shut the robbers in at {at}, sat down before the gate and waited until they were hungry'],
    deed: [['walked into {at} as beggars and opened the gate from inside, and the robbers there were taken at supper', 'opened the gate of {at} on its robbers']],
    walled: ['', ''],
  },
  gruvrå: {
    words: () => 'a gruvrå',
    comes: ['Lamps were seen again in {at}: a gruvrå had it now, and she wanted it quiet', 'Someone swept the dead mine at {at} and kept it in order; it was a gruvrå, and she did not care for whistling'],
    through: 'One stone was gone from the wall in the gate of {at}, and lamps were seen through the hole: a gruvrå had it now',
    why: 'a mine that people have left goes to the one who had it before them',
    preys: [],
    danger: 12,
    won: ['sent silver to the gate of {at} and asked the gruvrå for leave to come in, and she gave them the upper half'],
    deed: [['greeted the gruvrå of {at} as one should, and she let them see every hall and led them out again', 'were guests of the gruvrå of {at}']],
    walled: ['', ''],
  },
}; // prettier-ignore

/** How the people who cut a hall tell of what holds it. */
const told = (sim: Sim, id: number, being: HallBeing) => {
  const { base } = sim.cultures[sim.settlements[id].rec.culture].rec;
  return (text: string): string => inTalesOf(base, being, text);
};
function tenantOf(sim: Sim, id: number, being: HallBeing): Tenant {
  const t = TENANTS[being];
  const say = told(sim, id, being);
  const pair = ([a, b]: readonly [string, string]): readonly [string, string] => [say(a), say(b)];
  return {
    ...t,
    words: (n) => say(t.words(n)),
    comes: t.comes.map(say),
    through: say(t.through),
    why: say(t.why),
    preys: t.preys.map(say),
    won: t.won.map(say),
    deed: t.deed.map(pair),
    walled: pair(t.walled),
  };
}

/** Who would come to a fallen hall, by how it fell and what the land is. */
function comer(sim: Sim, id: number, f: HallFall): HallBeing {
  const { region } = sim.settlements[id].rec;
  const s = sim.land.s.regions;
  const gold = f.left.some((x) => x.what.startsWith('the gold')) ? 2 : 0;
  const folk = Math.max(sim.people[region], ...sim.ground.ways[region].map((w) => sim.people[w.to]));
  const dry = drakes(sim, region);
  const list: [HallBeing, number][] = [
    ['draugar', f.dead > 40 ? 1 + ramp(f.dead, 40, 600) : 0],
    ['lindorm', dry ? 0 : 0.7 + gold + 0.5 * s.forest[region]],
    ['drake', dry ? 1.2 + gold : 0],
    ['jättar', f.holders.some((x) => x.being === 'jättar') ? 0 : 0.5 + ramp(s.relief[region], 25, 80) + 0.6 * ramp(s.temperature[region], 2, -8)],
    ['rövare', folk > 400 ? 1 : 0],
    ['gruvrå', f.cause === 'vein' ? 4 : s.ore[region] > 0.3 && f.dead < 40 ? 0.7 : 0],
  ];
  return list[draw(sim.rng('halls/tenants'), list.map((x) => x[1]))][0];
} // prettier-ignore

/** The floors one can walk to from the gate, for whoever wants to live there: the first and the last, null where there are none. */
function rooms(h: LiveHall, levels: number): [number, number] | null {
  const f = floorsOf(h.rec, levels);
  const lost = f.findIndex((x) => x === 'drowned' || x === 'collapsed');
  return lost === 0 ? null : [1, lost < 0 ? levels : lost];
}

/** Something takes a fallen hall. With `event` it was the fall itself. */
function moveIn(sim: Sim, id: number, being: HallBeing, event?: number): void {
  const s = sim.settlements[id];
  const { region, levels } = s.rec;
  const h = hallOf(sim, id);
  const f = last(h)!;
  const at = `{settlement/${id}}`;
  const T = tenantOf(sim, id, being);
  const r = sim.rng('halls/tenants');
  const range = rooms(h, levels);
  if (!range) return;
  const count = being === 'draugar' ? 10 * (1 + r.int(5)) : 3 + r.int(5);
  const say = told(sim, id, being);
  const cold = sim.land.s.regions.temperature[region] < 2;
  const kind = cold ? 'Rimtursar' : 'Bergresar';
  const words = being === 'jättar' ? `${counted(count, '', '').trim()} ${say(kind.toLowerCase())}` : being === 'draugar' ? `some ${T.words(count)}` : T.words(count); // prettier-ignore
  const gone = f.holders.at(-1);
  let e = event;
  if (e === undefined) {
    const shut = walled(h);
    const x = sim.emit('hall-held', region, (shut ? T.through : r.pick(T.comes)).replace('{at}', at).replace('{Jättar}', say(kind)), {
      because: [
        gone
          ? { event: gone.end, how: `the halls had stood empty since they were free of ${gone.words}` }
          : { event: f.event, how: `the halls had stood empty for ${counted(sim.year - f.year, 'year')}` },
        { fact: T.why },
      ],
      effects: [{ what: 'changed', ref: `settlement/${id}`, text: `was held by ${words}` }],
      weight: 0.14,
      settlement: id,
    }); // prettier-ignore
    s.rec.events.push(x.id);
    e = x.id;
    if (being === 'jättar' || (shut && being === 'drake')) setGate(sim, h, 'broken', e);
    else if (shut) setGate(sim, h, 'open', e);
  }
  f.holders.push({ being, words, levels: range, from: sim.year, event: e, to: -1, end: -1, tries: [] }); // prettier-ignore
  sim.heldHalls.set(region, id);
}

/** Every few years: what comes to the fallen halls, what it does to the land, and who goes in after it. */
export function keep(sim: Sim): void {
  const T = HALLS_TUNING;
  for (const [id, h] of sim.halls) {
    const f = lying(h);
    if (!f) continue;
    const s = sim.settlements[id];
    if (s.state !== 'ruined') continue;
    const { region } = s.rec;
    const r = sim.rng('halls/tenants');
    const x = holder(f);
    if (!x) {
      const free = f.holders.at(-1)?.to ?? f.year;
      const since = sim.year - free;
      if (since < 5 || f.holders.filter((y) => y.being !== 'rövare').length >= 3 || sim.heldHalls.has(region)) continue;
      const [soon, late] = T.comes;
      // A clean end to the last one keeps the next away for a while.
      if (r.chance((late + (soon - late) * ramp(since, 260, 20)) * (f.holders.length > 0 ? 0.35 : 1)))
        moveIn(sim, id, comer(sim, id, f));
      continue;
    }
    if (x.being !== 'gruvrå') spoil(sim, id, h, x);
    // Nobody goes in the year the gate is walled up.
    if (h.rec.gates[0].states.at(-1)!.year === sim.year) continue;
    dare(sim, id, h, f, x);
  }
} // prettier-ignore

/** What lives there comes out, the land round it goes to waste, and somebody walls up the gate. */
function spoil(sim: Sim, id: number, h: LiveHall, x: HallHolder): void {
  const T = HALLS_TUNING;
  const { region } = sim.settlements[id].rec;
  const r = sim.rng('halls/tenants');
  const shut = walled(h);
  const hold = shut ? 0.08 : x.being === 'rövare' ? 0.18 : 0.3;
  sim.waste[region] = Math.max(sim.waste[region], hold);
  const near = sim.ground.ways[region].filter((w) => !w.bySea && w.cost < 90);
  for (const w of near) sim.waste[w.to] = Math.max(sim.waste[w.to], 0.35 * hold);
  if (shut) return;
  const at = `{settlement/${id}}`;
  const spots = [region, ...near.map((w) => w.to)].filter((i) => sim.people[i] > 150 && sim.seatOf(i) >= 0);
  if (spots.length === 0) return;
  const j = spots.reduce((a, b) => (sim.people[b] > sim.people[a] ? b : a));
  const realm = sim.owner[j];
  if (r.chance(T.wastes) && sim.isNews(`hall wastes/${id}`, 90)) {
    const seat = sim.seatOf(j);
    const e = sim.emit(
      'hall-wastes',
      j,
      preysOf(sim, id, x, h.rec.falls.length + spoils(sim, x)).replace('{at}', at).replace('{near}', `{settlement/${seat}}`),
      {
        who: [['place', `settlement/${seat}`]],
        because: [{ event: x.event, how: `${x.words} had taken the halls there` }],
        effects: [{ what: 'lost', ref: `region/${j}`, text: 'part of its harvest and its herds' }],
        weight: 0.1,
        settlement: seat,
      },
    );
    sim.settlements[id].rec.events.push(e.id);
    sim.waste[j] = Math.min(1, sim.waste[j] + 0.2);
    sim.strike(j, e.id, `${x.words} had come out of ${at}`, 0.35);
    return;
  }
  if (realm < 0 || x.being === 'rövare' || !lives(sim, sim.realms[realm].ruler) || !r.chance(T.sealed)) return;
  const cause = sim.events.findLast((e) => e.kind === 'hall-wastes' && e.because.some((c) => 'event' in c && c.event === x.event));
  const e = sim.emit(
    'hall-sealed',
    region,
    SEALS[(id + h.rec.gates[0].states.length) % SEALS.length].replace('{who}', `{person/${sim.realms[realm].ruler}} of {realm/${realm}}`).replace('{at}', at),
    {
      who: [['ruler', `person/${sim.realms[realm].ruler}`], ['realm', `realm/${realm}`]],
      because: [cause ? { event: cause.id, how: `${x.words} had come out of it` } : { event: x.event, how: `${x.words} had taken the halls there` }],
      effects: [{ what: 'changed', ref: `settlement/${id}`, text: 'was walled up' }],
      weight: 0.1,
      settlement: id,
    },
  );
  sim.settlements[id].rec.events.push(e.id);
  setGate(sim, h, 'sealed', e.id, { by: `realm/${realm}` });
} // prettier-ignore

const SEALS = [
  '{who} had the gate of {at} walled up with stones as thick as a man is tall',
  '{who} sent masons to {at} under guard, and in four days the gate was a wall like the rock beside it',
  '{who} had the gate of {at} filled with rubble and lime and a wall set before it, and posted a watch until it was dry',
] as const;

/** How often it has come out by now. */
const spoils = (sim: Sim, x: HallHolder): number =>
  sim.events[x.event].led.filter((e) => sim.events[e].kind === 'hall-wastes').length;
const preysOf = (sim: Sim, id: number, x: HallHolder, n: number): string => {
  const { preys } = tenantOf(sim, id, x.being);
  return preys[n % preys.length];
};

const HOW: Readonly<Record<HallBeing, string>> = {
  draugar: 'nobody had gone in and come out again',
  lindorm: 'the gold of the place was under it',
  drake: 'no flock was safe within a day of it',
  jättar: 'they had said it was theirs now',
  rövare: 'they had taken toll of the road',
  gruvrå: 'she had kept it swept and dry',
};

/** Who goes in: a realm of dvärgar that wants the hall, whoever holds the land, or a company. */
function dare(sim: Sim, id: number, h: LiveHall, f: HallFall, x: HallHolder): void {
  const T = HALLS_TUNING;
  // Robbers are people: they are looked for sooner, and do not grow old there.
  const thieves = x.being === 'rövare';
  if (sim.year - x.from < (thieves ? 5 : T.dares)) return;
  const quick = thieves ? 14 : 1;
  const r = sim.rng('halls/dares');
  const roll = r.nextFloat() / quick;
  const { region, levels } = sim.settlements[id].rec;
  const at = `{settlement/${id}}`;
  const being = tenantOf(sim, id, x.being);
  const shut = walled(h) && being.walled[0] !== '';
  const held: Cause = { event: x.event, how: `${x.words} had held it for ${counted(sim.year - x.from, 'year')}` }; // prettier-ignore
  const end = (event: number, by: EntityRef): void => {
    [x.to, x.end, x.by] = [sim.year, event, by];
    sim.heldHalls.delete(region);
    // Another hall of the same mountain may have something in it still.
    for (const id of sim.ruined[region]) if (heldBy(sim, id)) sim.heldHalls.set(region, id);
    sim.settlements[id].rec.events.push(event);
    setGate(sim, h, 'open', event, { by });
  };
  if (roll < T.retaken) {
    const live = claimant(sim, id, region);
    if (!live) return;
    const own = wayOf(sim.cultures[live.rec.culture].rec.people) === 'hall';
    // Nobody asks a gruvrå for a mine with nothing left in it.
    if (x.being === 'gruvrå' && f.cause === 'vein') return;
    const e = sim.emit(
      'hall-retaken',
      region,
      `{person/${live.ruler}} of {realm/${live.id}} ${(shut ? being.walled[0] : r.pick(being.won)).replace('{at}', at)}`,
      {
        who: [
          ['ruler', `person/${live.ruler}`],
          ['realm', `realm/${live.id}`],
        ],
        because: [
          held,
          own
            ? { fact: r.pick([
                'songs were still sung about the place, and children asked where it was',
                `the halls of {realm/${live.id}} were full`,
                'there was still metal in the mountain',
              ]) }
            : { fact: told(sim, id, x.being)(HOW[x.being]) },
        ],
        effects: [{ what: 'changed', ref: `settlement/${id}`, text: 'was free again' }],
        weight: 0.24,
        settlement: id,
      },
    ); // prettier-ignore
    end(e.id, `realm/${live.id}`);
    live.cohesion = clamp01(live.cohesion + 0.05);
    if (own) resettle(sim, id, f, live, e.id);
  } else if (roll < T.retaken + T.tried + T.company) {
    const lost = roll < T.retaken + T.tried;
    if (lost && (x.being === 'gruvrå' || !sim.isNews(`hall tried/${id}`, 60))) return;
    const [open, what] = being.deed[0].map((t) => t.replace('{at}', at));
    const text = shut ? being.walled[1].replace('{at}', at) : open;
    const d = companyDeed(sim, {
      region,
      settlement: id,
      because: [held],
      text: !lost ? text : shut ? `broke through the wall in the gate of ${at} and went in after ${x.words}` : `went into ${at} after ${x.words}`, // prettier-ignore
      what: lost ? `went into ${at}` : what,
      level: Math.min(58, being.danger + levels),
      lost,
    });
    sim.settlements[id].rec.events.push(sim.deeds[d].event);
    // Nobody was left to close the hole they had gone in by.
    if (lost && shut) setGate(sim, h, 'open', sim.deeds[d].event, { by: `deed/${d}` });
    if (lost) x.tries.push(sim.deeds[d].event);
    else if (x.being !== 'gruvrå') end(sim.deeds[d].event, `deed/${d}`);
  }
}

/** The realm that would have a lost hall back: the nearest of dvärgar, or else the one whose land it is in. */
function claimant(sim: Sim, id: number, region: number): LiveRealm | null {
  const fit = (x: LiveRealm): boolean =>
    x.rec.died < 0 && x.wars.size === 0 && x.cohesion > 0.45 && x.overlord < 0 && lives(sim, x.ruler) && sim.age(x.ruler) >= 18;
  const far = sim.ground.reach([region], HALLS_TUNING.reach);
  let best: LiveRealm | null = null;
  let score = Infinity;
  for (const x of sim.living) {
    if (wayOf(sim.cultures[x.rec.culture].rec.people) !== 'hall' || !fit(x)) continue;
    const near = x.regions.reduce((d, i) => Math.min(d, far[i]), Infinity);
    // Its own people's hall is worth a longer way.
    const d = near * (x.rec.culture === sim.settlements[id].rec.culture ? 0.6 : 1);
    if (d < score) [best, score] = [x, d];
  }
  if (best) return best;
  const own = sim.owner[region];
  return own >= 0 && fit(sim.realms[own]) ? sim.realms[own] : null;
} // prettier-ignore

/** Dvärgar move back into a hall they have won. */
function resettle(sim: Sim, id: number, f: HallFall, live: LiveRealm, event: number): void {
  const { region } = sim.settlements[id].rec;
  const { culture } = live.rec;
  const from = live.regions.reduce((a, b) => (sim.people[b] * sim.shareOf(b, 'hall') > sim.people[a] * sim.shareOf(a, 'hall') ? b : a), live.capitalRegion); // prettier-ignore
  if (barred(sim, region)) return;
  const band = Math.min(140, 0.2 * sim.people[from]);
  if (band < 40 || f.cause === 'vein' || sim.standingOf(region, 'hall').length > 0) return;
  if (sim.minority[region] >= 0 && sim.culture[region] !== culture) sim.minority[region] = -1;
  sim.people[from] -= band;
  const was = sim.people[region];
  sim.people[region] = was + band;
  if (sim.culture[region] >= 0 && sim.culture[region] !== culture)
    [sim.minority[region], sim.minorityShare[region]] = [culture, band / (was + band)];
  refound(sim, id, culture, [{ event, how: `{realm/${live.id}} had won it back` }]);
  const beside = sim.ground.ways[region].some((w) => sim.owner[w.to] === live.id);
  if (sim.owner[region] < 0 && beside)
    sim.setOwner(region, live.id, sim.settlements[id].rec.states.at(-1)!.event);
}

/** Who freed a fallen hall, for those who come to live there: within living memory, or null. */
export function freedBy(sim: Sim, id: number): Cause | null {
  const x = lying(sim.halls.get(id))?.holders.at(-1);
  if (!x || x.to < 0 || sim.year - x.to > 90) return null;
  return { event: x.end, how: `it was free of ${x.words}` };
}

/** A fallen hall is lived in again. */
export function hallAgain(sim: Sim, id: number, event: number): void {
  const h = sim.halls.get(id);
  const f = lying(h);
  if (!h || !f) return;
  f.again = sim.year;
  setGate(sim, h, 'open', event);
}
