/**
 * Deeds of unnamed adventurers (P-027, D-162): something that needed doing, who remembers it, and
 * how strong the company must have been, with nobody's name on it, so that a hero made later can
 * have been there. The nearer the present, the more are remembered.
 */
import { ramp } from '../maths';
import type { Aspect, Cause, EntityRef } from '../record/types';
import { draw } from './state';
import type { Sim } from './state';

export const DEED_TUNING = {
  /** Deeds a year: long ago, and at the present end. */
  then: 0.16,
  now: 9,
  /** The years over which they come to be remembered by those who live. */
  living: 90,
  levels: 60,
} as const;

interface Deed {
  region: number;
  because: Cause[];
  /** Text after "A company …" and as a title: "broke the circle of Garress". */
  text: string;
  what: string;
  danger: number;
  weight?: number;
  settlement?: number;
}

/** Beasts a corrupted land breeds: Norse near home, far-land ones in the outermost ring (P-054). */
const BEASTS: Record<Aspect, [near: string, far: string]> = {
  fire: ['an eldturs', 'a chimera'],
  ice: ['a rimturs', 'a frost serpent'],
  deep: ['a lindorm', 'a many-armed thing from the lagoon'],
  storm: ['a drake', 'a griffin'],
  stone: ['a bergrese', 'a stone bull'],
  bloom: ['a skogsrå gone sour', 'a python as long as a street'],
  sand: ['a wight of the dunes', 'a scorpion the size of a cart'],
};

export function doDeeds(sim: Sim, ring: Uint8Array): void {
  const r = sim.rng('deeds');
  const T = DEED_TUNING;
  const rate = T.then + (T.now - T.then) * ramp(sim.year, sim.end - T.living, sim.end - 25);
  let count = Math.floor(rate) + (r.chance(rate % 1) ? 1 : 0);
  if (sim.year < 90) count = 0;
  for (; count > 0; count--) {
    const makers = [cult, beast, dead, sickness, war, robbers, sea, hunger];
    const order = [1.2, 3, 2, 0.8, 1.6, 1.6, 0.8, 0.7];
    for (let k = 0; k < 4; k++) {
      const pick = draw(r, order);
      const d = makers[pick](sim, ring);
      // The same trouble does not come back to the same place within a lifetime.
      if (!d || !sim.isNews(`deed ${pick}/${d.region}`, 60)) continue;
      record(sim, ring, d);
      break;
    }
  }
}

function record(sim: Sim, ring: Uint8Array, d: Deed): void {
  const r = sim.rng('deeds');
  const least = Math.max(
    1,
    Math.min(DEED_TUNING.levels - 5, Math.round(d.danger + 6 * ring[d.region] + r.range(-3, 3))),
  );
  const company = 1 + r.int(5) + (least > 40 ? r.int(6) : 0);
  const realm = sim.owner[d.region];
  const who: [string, EntityRef][] = [];
  if (realm >= 0) who.push(['realm', `realm/${realm}`]);
  if (d.settlement !== undefined) who.push(['place', `settlement/${d.settlement}`]);
  const count = company === 1 ? 'A traveler' : `A company of ${words(company)}`;
  const one = company === 1;
  const tail = r.pick([
    '',
    '',
    '',
    `; nobody wrote down ${one ? 'the name' : 'their names'}`,
    ` and ${one ? 'was' : 'were'} gone by morning`,
    ' and asked for no more than supper',
  ]);
  const e = sim.emit('deed', d.region, `${count} ${d.text}${tail}`, {
    who,
    because: d.because,
    weight: d.weight ?? 0.05 + least / 600,
    ...(d.settlement === undefined ? {} : { settlement: d.settlement }),
  });
  sim.deeds.push({
    id: sim.deeds.length,
    event: e.id,
    year: sim.year,
    region: d.region,
    realm,
    faction: -1,
    levels: [least, Math.min(DEED_TUNING.levels, least + 8)],
    company,
    claimants: [],
    what: d.what,
  });
}

const words = (n: number): string =>
  ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'][n] ??
  String(n);

const seatIn = (sim: Sim, region: number): number => (region < 0 ? -1 : sim.seatOf(region));

function cult(sim: Sim): Deed | null {
  const at = sim.cults.findIndex((c) => sim.year - c.year >= 2);
  if (at < 0) return null;
  const [c] = sim.cults.splice(at, 1);
  if (sim.settlements[c.settlement].state === 'ruined') return null;
  return {
    region: c.region,
    settlement: c.settlement,
    because: [{ event: c.event, how: 'the circle had begun to take children' }],
    text: `broke the circle that met by night in {settlement/${c.settlement}} and prayed to {shard/${c.shard}}`,
    what: `broke the circle of {settlement/${c.settlement}}`,
    danger: 16,
    weight: 0.12,
  };
}

function beast(sim: Sim, ring: Uint8Array): Deed | null {
  const r = sim.rng('deeds');
  const at = draw(
    r,
    Array.from(sim.people, (p, i) => (p > 80 ? sim.corruption[i] * sim.corruption[i] : 0)),
  );
  const seat = seatIn(sim, at);
  if (seat < 0) return null;
  const shard = sim.shards[sim.corrupter[at]];
  const c = sim.corruption[at];
  const wolves = c < 0.15;
  const name = wolves
    ? r.pick(['a pack of wargs', 'a jättevarg', 'a troll-wife turned to murder'])
    : BEASTS[shard.rec.aspect][ring[at] === 3 ? 1 : 0];
  return {
    region: at,
    settlement: seat,
    because: [
      {
        event: shard.pulse >= 0 ? shard.pulse : shard.fall,
        how: 'what lives near a shard changes',
      },
    ],
    text: `killed ${name} that had come down on {settlement/${seat}}`,
    what: `killed ${name} at {settlement/${seat}}`,
    danger: 3 + 38 * c,
  };
}

function dead(sim: Sim): Deed | null {
  const r = sim.rng('deeds');
  const at = draw(
    r,
    sim.ruined.map((list, i) => (list.length > 0 && sim.people[i] > 60 ? list.length : 0)),
  );
  const seat = seatIn(sim, at);
  if (seat < 0) return null;
  const old = r.pick(sim.ruined[at]);
  const s = sim.settlements[old].rec;
  const left = s.states[s.states.length - 1];
  if (sim.year - left.year < 15) return null;
  return {
    region: at,
    settlement: seat,
    because: [{ event: left.event, how: `{settlement/${old}} had stood empty since ${left.year}` }],
    text: `went down into the ruins of {settlement/${old}} and laid the draugar there to rest`,
    what: `laid the draugar of {settlement/${old}} to rest`,
    danger: 8 + Math.min(22, s.peak / 220) + 20 * sim.corruption[at],
  };
}

function sickness(sim: Sim): Deed | null {
  const e = recent(sim, ['plague'], 12);
  if (!e) return null;
  const r = sim.rng('deeds');
  const at = draw(
    r,
    sim.blows.map((list, i) =>
      sim.people[i] > 60 && list.some((b) => b.event === e.id && sim.year - b.year < 3) ? 1 : 0,
    ),
  );
  const seat = seatIn(sim, at);
  if (seat < 0) return null;
  return {
    region: at,
    settlement: seat,
    because: [{ event: e.id, how: '{event/' + e.id + '} had closed every door' }],
    text: `carried medicine through the closed gates of {settlement/${seat}}`,
    what: `carried medicine into {settlement/${seat}} in the plague year`,
    danger: 9,
    weight: 0.1,
  };
}

function war(sim: Sim): Deed | null {
  const e = recent(sim, ['siege', 'battle', 'settlement-sacked'], 2);
  if (!e || sim.people[e.region] < 60) return null;
  const r = sim.rng('deeds');
  const seat = seatIn(sim, e.region);
  if (seat < 0 || sim.owner[e.region] < 0) return null;
  const [text, what] = r.pick([
    [
      `held the bridge below {settlement/${seat}} for a night while its people crossed`,
      `held the bridge below {settlement/${seat}}`,
    ],
    [
      `brought the children out of {settlement/${seat}} by the drains`,
      `brought the children out of {settlement/${seat}}`,
    ],
    [
      `stole back the banner of {settlement/${seat}} from the enemy camp`,
      `stole back the banner of {settlement/${seat}}`,
    ],
  ]);
  return {
    region: e.region,
    settlement: seat,
    because: [{ event: e.id, how: 'the war had come there' }],
    text,
    what,
    danger: 18 + r.int(16),
    weight: 0.12,
  };
}

function robbers(sim: Sim): Deed | null {
  const r = sim.rng('deeds');
  const at = draw(
    r,
    Array.from(sim.waste, (w, i) => (sim.people[i] > 80 && w > 0.12 ? w : 0)),
  );
  const seat = seatIn(sim, at);
  if (seat < 0) return null;
  const why = sim.causesOf(sim.blows[at], 1, 0.02);
  if (why.length === 0) return null;
  return {
    region: at,
    settlement: seat,
    because: why,
    text: `cleared the robbers from the road to {settlement/${seat}}`,
    what: `cleared the road to {settlement/${seat}}`,
    danger: 5 + r.int(10),
  };
}

function sea(sim: Sim): Deed | null {
  const r = sim.rng('deeds');
  const s = sim.land.s.regions;
  const at = draw(
    r,
    Array.from(s.harbor, (h, i) => (h > 0.4 && sim.people[i] > 300 ? h : 0)),
  );
  const seat = seatIn(sim, at);
  if (seat < 0) return null;
  return {
    region: at,
    settlement: seat,
    because: [{ fact: 'a havsorm had taken three boats that year' }],
    text: `rowed out from {settlement/${seat}} and drove off a havsorm`,
    what: `drove off the havsorm of {settlement/${seat}}`,
    danger: 26,
    weight: 0.09,
  };
}

function hunger(sim: Sim): Deed | null {
  const e = recent(sim, ['famine'], 2);
  if (!e || sim.people[e.region] < 60) return null;
  const seat = seatIn(sim, e.region);
  if (seat < 0) return null;
  return {
    region: e.region,
    settlement: seat,
    because: [{ event: e.id, how: 'the granaries were empty' }],
    text: `brought forty carts of grain over the hills to {settlement/${seat}}`,
    what: `brought grain to {settlement/${seat}}`,
    danger: 7,
  };
}

/** One of the latest events of some kinds, at most `years` old. */
function recent(sim: Sim, kinds: string[], years: number) {
  const list = [];
  for (let i = sim.events.length - 1; i >= 0 && sim.events[i].year >= sim.year - years; i--)
    if (kinds.includes(sim.events[i].kind)) list.push(sim.events[i]);
  return list.length > 0 ? sim.rng('deeds').pick(list) : null;
}
