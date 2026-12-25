/**
 * Deeds of unnamed adventurers (P-027, D-162): something that needed doing, who remembers it, and
 * how strong the company must have been, with nobody's name on it, so that a hero made later can
 * have been there. Some went badly, and those are remembered too. The nearer the present, the more
 * are remembered.
 */
import { counted } from '../chronicle/prose';
import { ramp } from '../maths';
import type { Aspect, Cause, EntityRef } from '../record/types';
import { burialForm } from './burials';
import type { Dwelling } from './land';
import { draw } from './state';
import type { Sim } from './state';

export const DEED_TUNING = {
  /** Deeds a year: long ago, and at the present end. */
  then: 0.16,
  now: 9,
  /** The years over which they come to be remembered by those who live. */
  living: 90,
  levels: 60,
  /** Share of the dangerous ones that went badly: at level 0, and what level 60 adds. */
  lost: 0.08,
  harder: 0.2,
} as const;

interface Deed {
  region: number;
  because: Cause[];
  /** Text after "A company …" and as a title: "broke the circle of Garress". */
  text: string;
  what: string;
  danger: number;
  weight?: number;
  settlement: number;
  /** What it changed for the place, after its name: "was safe on its roads again". */
  change: string;
  /** How it is told where it went badly: what they tried, and where they fell. */
  loss?: { text: string; where: string };
  /** It could only be done then: nobody finishes it later. */
  once?: true;
}

/** A being and how it is dealt with (P-054, P-055): most by arms, some by manners. */
interface Being {
  name: string;
  /** The rings of strangeness it is met in (D-981). */
  rings?: readonly [from: number, to: number];
  /** What is done about it, where a fight is not the way; `{at}` is the place. */
  way?: readonly [text: string, what: string];
  danger?: number;
}

/** What a shard's land breeds: Norse everywhere, and far lands' own beings where they are at home. */
const BEINGS: Record<Aspect, readonly Being[]> = {
  fire: [
    { name: 'an eldturs', danger: 6 },
    { name: 'a djävulshund', danger: 2 },
    { name: 'a pair of djävulshundar', danger: 6 },
    { name: 'a lindorm', danger: 4 },
  ],
  ice: [
    { name: 'a rimturs', danger: 6 },
    { name: 'a jättevarg', danger: 2 },
    { name: 'two rimtursar', danger: 10 },
    { name: 'a pack of white vargar' },
  ],
  deep: [
    { name: 'a bäckahäst' },
    { name: 'a lindorm', danger: 4 },
    { name: 'a swarm of lyktgubbar', way: ['put out the lyktgubbar that led walkers into the water at {at}', 'put out the lyktgubbar of {at}'] },
    { name: 'a triton', rings: [2, 2], way: ['left wine on the shore below {at} and bound the triton that came to drink it', 'bound the triton of {at}'] },
    { name: 'a skolex', rings: [3, 3], way: ['caught a skolex on hook and chain in the river below {at}', 'caught the skolex of {at}'], danger: 4 },
  ],
  storm: [
    { name: 'a bergrese', danger: 4 },
    { name: 'a pack of vargar' },
    { name: 'a griffin', rings: [2, 3], danger: 3 },
    { name: 'an empusa', rings: [2, 2], way: ['stood together on the night road to {at} and scolded an empusa until it fled', 'scolded the empusa from the road to {at}'] },
  ],
  stone: [
    { name: 'a bergrese', danger: 4 },
    { name: 'two bergresar', danger: 9 },
    { name: 'a lindorm', danger: 4 },
    { name: 'a ring of korred', rings: [1, 1], way: ['finished the verse the korred of {at} had sung for a year and a day, and they danced away', 'finished the song of the korred at {at}'] },
  ],
  bloom: [
    { name: 'a lindorm', danger: 4 },
    { name: 'a jättevarg', danger: 2 },
    { name: 'a skogsrå', way: ['brought gifts to the skogsrå of {at}, whom the shard had soured, and made peace between her and the woodcutters', 'made peace with the skogsrå of {at}'] },
    { name: 'a bashe', rings: [3, 3], danger: 8 },
    { name: 'a nest of jaculi', rings: [3, 3] },
  ],
  sand: [
    { name: 'an eldturs', danger: 6 },
    { name: 'a drake', danger: 10 },
    { name: 'a scorpion-man', rings: [2, 3], way: ['answered the scorpion-man that let nobody through the pass to {at}', 'answered the scorpion-man of {at}'] },
    { name: 'the gold-digging ants', rings: [2, 3], way: ['led the gold-digging ants away from the wells of {at} in the hottest hour of the day', 'led the ants from the wells of {at}'] },
    { name: 'a crocotta', rings: [3, 3] },
  ],
}; // prettier-ignore
/** What troubles land that no shard has touched much. */
const PLAIN: readonly Being[] = [
  { name: 'a pack of vargar' },
  { name: 'a jättevarg', danger: 4 },
  { name: 'a bäckahäst', danger: 1 },
  { name: 'a bjära', way: ['caught the bjära that stole milk from the byres of {at}, in a snare of yarn', 'caught the bjära of {at}'] },
  { name: 'a gang of bärsärkar', way: ['turned back a gang of bärsärkar at the gate of {at}', 'turned back the bärsärkar at {at}'], danger: 6 },
]; // prettier-ignore

type Maker = (sim: Sim, ring: Uint8Array) => Deed | null;

export function doDeeds(sim: Sim, ring: Uint8Array): void {
  const r = sim.rng('deeds');
  const T = DEED_TUNING;
  const rate = T.then + (T.now - T.then) * ramp(sim.year, sim.end - T.living, sim.end - 25);
  let count = Math.floor(rate) + (r.chance(rate % 1) ? 1 : 0);
  if (sim.year < 90) count = 0;
  for (; count > 0; count--) {
    for (let k = 0; k < 8; k++) {
      const pick = draw(r, WEIGHTS);
      const d = MAKERS[pick][0](sim, ring);
      // The same trouble does not come back to the same place within a lifetime.
      if (!d || !sim.isNews(`deed ${pick}/${d.region}`, 60)) continue;
      record(sim, ring, d);
      break;
    }
  }
}

function record(sim: Sim, ring: Uint8Array, d: Deed): void {
  const r = sim.rng('deeds');
  const T = DEED_TUNING;
  const least = Math.max(
    1,
    Math.min(T.levels - 5, Math.round(d.danger + 6 * ring[d.region] + r.range(-3, 3))),
  );
  const company = 1 + r.int(5) + (least > 40 ? r.int(6) : 0);
  const one = company === 1;
  const lost = d.loss && r.chance(T.lost + (T.harder * least) / T.levels) ? d.loss : null;
  // As often as not some of them come home.
  const fallen = !lost ? 0 : one || r.chance(0.5) ? company : 1 + r.int(company - 1);
  const realm = sim.owner[d.region];
  const who: [string, EntityRef][] = [];
  if (realm >= 0) who.push(['realm', `realm/${realm}`]);
  who.push(['place', `settlement/${d.settlement}`]);
  const tail = r.pick([
    ...Array<string>(9).fill(''),
    `; nobody wrote down ${one ? 'the name' : 'their names'}`,
    `; ${one ? 'the traveler was' : 'they were'} gone by morning`,
    `; ${one ? 'the traveler' : 'they'} asked for no more than supper`,
  ]);
  const text = lost
    ? lost.text +
      (fallen === company
        ? ' and did not come back'
        : `; only ${counted(company - fallen, 'of them', 'of them')} came back`)
    : d.text + tail;
  const what = !lost
    ? d.what
    : fallen === company
      ? `fell ${lost.where}`
      : `lost ${counted(fallen, 'friend')} ${lost.where}`;
  const subject = one ? 'A traveler' : `A company of ${counted(company, '', '').trim()}`;
  const e = sim.emit('deed', d.region, `${subject} ${text}`, {
    who,
    because: d.because,
    effects: [
      lost
        ? {
            what: 'lost',
            ref: `settlement/${d.settlement}`,
            amount: fallen,
            text: 'buried those who had come to help it',
          }
        : { what: 'changed', ref: `settlement/${d.settlement}`, text: d.change },
    ],
    weight: d.weight ?? 0.05 + least / 600,
    settlement: d.settlement,
  });
  sim.deeds.push({
    id: sim.deeds.length,
    event: e.id,
    year: sim.year,
    region: d.region,
    realm,
    faction: -1,
    levels: [least, Math.min(T.levels, least + 8)],
    company,
    fallen,
    claimants: [],
    what,
  });
  if (lost && !d.once) losses(sim).push({ deed: d, event: e.id, year: sim.year });
}

/** What a company did, or tried, in a fallen hall: `halls.ts` says when. Returns the deed's number. */
export function companyDeed(
  sim: Sim,
  o: {
    region: number;
    settlement: number;
    because: Cause[];
    text: string;
    what: string;
    level: number;
    lost: boolean;
  },
): number {
  const r = sim.rng('halls/deeds');
  const company = 3 + r.int(6);
  const fallen = !o.lost ? 0 : r.chance(0.5) ? company : 1 + r.int(company - 1);
  const least = Math.max(1, Math.min(DEED_TUNING.levels - 5, Math.round(o.level + r.range(-3, 3))));
  const realm = sim.owner[o.region];
  const back = `; only ${counted(company - fallen, 'of them', 'of them')} came back`;
  const e = sim.emit(
    'deed',
    o.region,
    `A company of ${counted(company, '', '').trim()} ${o.text}${!o.lost ? '' : fallen === company ? ' and did not come back' : back}`,
    {
      who: realm >= 0 ? [['realm', `realm/${realm}`]] : [],
      because: o.because,
      effects: [
        o.lost
          ? { what: 'changed', ref: `settlement/${o.settlement}`, text: 'was left alone for a long time after' } // prettier-ignore
          : { what: 'changed', ref: `settlement/${o.settlement}`, text: 'could be walked into again' }, // prettier-ignore
      ],
      weight: o.lost ? 0.09 : 0.18,
      settlement: o.settlement,
    },
  );
  sim.deeds.push({
    id: sim.deeds.length,
    event: e.id,
    year: sim.year,
    region: o.region,
    realm,
    faction: -1,
    levels: [least, Math.min(DEED_TUNING.levels, least + 8)],
    company,
    fallen,
    claimants: [],
    what: o.lost ? `${o.what} and lost ${counted(fallen, 'friend')} there` : o.what,
  });
  return sim.deeds.length - 1;
}

/** Companies that were lost and not yet followed: the trouble is still there. */
const unfinished = new WeakMap<Sim, { deed: Deed; event: number; year: number }[]>();
function losses(sim: Sim): { deed: Deed; event: number; year: number }[] {
  let list = unfinished.get(sim);
  if (!list) unfinished.set(sim, (list = []));
  return list;
}

const seatIn = (sim: Sim, region: number): number => (region < 0 ? -1 : sim.seatOf(region));

/** Others finish what a lost company began. */
function finish(sim: Sim): Deed | null {
  const list = losses(sim);
  while (list.length > 0 && sim.year - list[0].year > 30) list.shift();
  if (list.length === 0 || list[0].year === sim.year) return null;
  const { deed, event, year } = list.shift()!;
  if (sim.settlements[deed.settlement].state === 'ruined') return null;
  return {
    ...deed,
    because: [{ event, how: `others had tried in ${year}, and had not done it` }],
    danger: deed.danger + 4,
    weight: 0.13,
  };
}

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
    change: 'had no more meetings by night',
    danger: 16,
    weight: 0.12,
  };
}

const KILLS: readonly (readonly [text: string, what: string])[] = [
  ['killed {it} that had come down on {at}', 'killed {it} at {at}'],
  ['followed the tracks of {it} up from the fields of {at}, and the place had peace after that', 'tracked down {it} at {at}'],
  ['met {it} on the road to {at} and left {them} dead there', 'killed {it} on the road to {at}'],
  ['kept watch three nights over the folds of {at} and killed {it} on the last', 'killed {it} at the folds of {at}'],
]; // prettier-ignore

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
  const plain = c < 0.15;
  const list = (plain ? PLAIN : BEINGS[shard.rec.aspect]).filter(
    ({ rings }) => !rings || (ring[at] >= rings[0] && ring[at] <= rings[1]),
  );
  // A far land's own beings come before those told of everywhere.
  const being = list[draw(r, list.map((x) => (x.rings ? 1.2 : x.way ? 0.6 : 1)))]; // prettier-ignore
  const place = `{settlement/${seat}}`;
  const fill = (s: string): string =>
    s
      .replace('{it}', being.name)
      .replace('{them}', /^two /.test(being.name) ? 'them' : 'it')
      .replaceAll('{at}', place);
  const [text, what] = (being.way ?? r.pick(KILLS)).map(fill);
  const near = `{shard/${shard.rec.id}}`;
  const days = Math.max(1, Math.round(shard.far[at] / 30));
  return {
    region: at,
    settlement: seat,
    because: [
      plain
        ? { fact: wild(sim, at, place) }
        : shard.pulse >= 0
          ? { event: shard.pulse, how: `${near} had stirred, and what lives near it changes` }
          : { fact: `${place} lies ${counted(days, 'day')} from ${near}, and what lives there changes` },
    ],
    text,
    what,
    change: 'slept with its doors unbarred again',
    danger: 3 + 38 * c + (being.danger ?? 0),
    ...(being.way
      ? {}
      : {
          loss: {
            text: `went out from ${place} after ${being.name}`,
            where: `against ${being.name} at ${place}`,
          },
        }),
  }; // prettier-ignore
}

/** Why beasts come to the doors of a place no shard is near. */
function wild(sim: Sim, at: number, place: string): string {
  const s = sim.land.s.regions;
  if (sim.waste[at] > 0.15) return `half the fields round ${place} lay empty, and beasts had moved in`;
  if (s.forest[at] > 0.35) return `the forest begins where the fields of ${place} end`;
  if (s.temperature[at] < 4) return `the winters are long round ${place}, and the herds thin by spring`;
  if (sim.land.isDry(at)) return `the only water for a day round is at ${place}`;
  if (s.relief[at] > 40) return `the herds of ${place} graze high up, far from any door`;
  return `the herds of ${place} graze a long way from any door`;
} // prettier-ignore

function dead(sim: Sim): Deed | null {
  const r = sim.rng('deeds');
  // Places left within memory: whoever died there still has a name.
  const fresh = (id: number): boolean => {
    const { states } = sim.settlements[id].rec;
    const ago = sim.year - states[states.length - 1].year;
    // What walks a fallen hall is dealt with there (`halls.ts`).
    return ago >= 15 && ago <= 500 && !sim.halls.get(id)?.rec.falls.length;
  };
  const at = draw(
    r,
    sim.ruined.map((list, i) => (sim.people[i] > 60 ? list.filter(fresh).length : 0)),
  );
  const seat = seatIn(sim, at);
  if (seat < 0) return null;
  const old = r.pick(sim.ruined[at].filter(fresh));
  const s = sim.settlements[old].rec;
  const left = s.states[s.states.length - 1];
  const there = `{settlement/${old}}`;
  const [text, what] = r.pick([
    [
      `went down into the ruins of ${there} and laid the draugar there to rest`,
      `laid the draugar of ${there} to rest`,
    ],
    [
      `found the unburied dead of ${there} and gave each a grave, and the draugar walked no more`,
      `buried the dead of ${there}`,
    ],
    [
      `read the old law over the draugar of ${there}, who heard it out and lay down`,
      `read the law to the draugar of ${there}`,
    ],
  ]);
  return {
    region: at,
    settlement: seat,
    because: [{ event: left.event, how: `${there} had stood empty since ${left.year}` }],
    text,
    what,
    change: 'had quiet nights again',
    danger: 8 + Math.min(22, s.peak / 220) + 20 * sim.corruption[at],
    loss: {
      text: `went down into the ruins of ${there} after the draugar`,
      where: `in the ruins of ${there}`,
    },
  };
}

/** What a högbo's grave is called, by the form it was given, and how one is with him there. */
const GRAVES = {
  mound: { grave: 'mound', at: 'in', went: 'into' },
  chamber: { grave: 'tomb', at: 'in', went: 'into' },
  cairn: { grave: 'cairn', at: 'by', went: 'to' },
} as const;
const graveOf = (burial: string): (typeof GRAVES)[keyof typeof GRAVES] | undefined =>
  (GRAVES as Partial<Record<string, (typeof GRAVES)[keyof typeof GRAVES]>>)[
    burialForm(burial).word
  ];

/** A lord in a mound who will not lie still, and can be spoken with. */
function mound(sim: Sim): Deed | null {
  const r = sim.rng('deeds');
  const tombs = sim.monuments.filter((m) => {
    if (m.form !== 'tomb' || sim.people[m.region] < 60) return false;
    const ago = sim.year - sim.events[m.event].year;
    return ago >= 40 && ago <= 600 && graveOf(m.burial) !== undefined;
  });
  if (tombs.length === 0) return null;
  const m = r.pick(tombs);
  const seat = seatIn(sim, m.region);
  if (seat < 0) return null;
  const lord = `{person/${m.person}}`;
  const { grave, at, went } = graveOf(m.burial)!;
  return {
    region: m.region,
    settlement: seat,
    because: [{ event: m.event, how: `${lord} lay there in state, and had become a högbo` }],
    text: r.pick([
      `sat a night ${at} the ${grave} of ${lord} and spoke with the högbo until it agreed to lie still`,
      `carried back to the ${grave} of ${lord} what had been stolen from it, and the högbo lay down again`,
    ]),
    what: `quieted the högbo of the ${grave} of ${lord}`,
    change: `could graze its cattle by the ${grave} again`,
    danger: 24 + Math.min(16, m.height),
    weight: 0.13,
    loss: {
      text: `went ${went} the ${grave} of ${lord} by night`,
      where: `${at} the ${grave} of ${lord}`,
    },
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
    change: 'had medicine again',
    danger: 9,
    weight: 0.1,
  };
}

/** The ways through a place and out of it, by how its people live. */
const INSIDE: Readonly<Record<Dwelling, { ways: string; out: string }>> = {
  above: { ways: 'streets', out: 'the drains' },
  hall: { ways: 'halls', out: 'the air shafts' },
  bank: { ways: 'passages', out: 'the back doors' },
};

function war(sim: Sim): Deed | null {
  const e = recent(sim, ['siege', 'battle', 'settlement-sacked'], 2);
  if (!e || sim.people[e.region] < 60) return null;
  const r = sim.rng('deeds');
  const seat = seatIn(sim, e.region);
  if (seat < 0 || sim.owner[e.region] < 0) return null;
  const place = `{settlement/${seat}}`;
  const { dwelling } = sim.settlements[seat].site;
  const [text, what, tried, where] = r.pick([
    [
      `held the bridge below ${place} for a night while its people crossed`,
      `held the bridge below ${place}`,
      `stood on the bridge below ${place} while its people crossed`,
      `on the bridge below ${place}`,
    ],
    [
      `brought the children out of ${place} by ${INSIDE[dwelling].out}`,
      `brought the children out of ${place}`,
      `went back into ${place} for the last of its children`,
      `in the ${INSIDE[dwelling].ways} of ${place}`,
    ],
    [
      `stole back the banner of ${place} from the enemy camp`,
      `stole back the banner of ${place}`,
      `went by night to the enemy camp for the banner of ${place}`,
      `before ${place}`,
    ],
    [
      `carried the wounded of both sides off the field to ${place}`,
      `carried the wounded to ${place}`,
      `went out between the lines before ${place} to bring in the wounded`,
      `between the lines before ${place}`,
    ],
    [
      `rode through the enemy with the letter that called for help to ${place}`,
      `carried the letter from ${place}`,
      `rode from ${place} with a letter that called for help`,
      `on the road from ${place}`,
    ],
  ]);
  return {
    region: e.region,
    settlement: seat,
    because: [{ event: e.id, how: 'the war had come there' }],
    text,
    what,
    change: 'had someone to thank in the war',
    danger: 18 + r.int(16),
    weight: 0.12,
    loss: { text: tried, where },
    once: true,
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
  const place = `{settlement/${seat}}`;
  // Robbers are of whatever peoples live there; none is a robber by birth (D-1013).
  const own = sim.cultures[sim.culture[at]].rec.people;
  const other = sim.minority[at] >= 0 ? sim.cultures[sim.minority[at]].rec.people : own;
  const gang = `a gang of rövare, ${other === own ? `${own} from the empty farms` : `${own} and ${other} both`}`;
  const [text, what] = r.pick([
    [`cleared the road to ${place} of ${gang}`, `cleared the road to ${place}`],
    [
      `talked ${gang}, into laying down their knives and taking up land near ${place}`,
      `made peace on the road to ${place}`,
    ],
    [
      `won back the tolls of ${place} from ${gang}, and gave them to those they were taken from`,
      `won back the tolls of ${place}`,
    ],
  ]);
  return {
    region: at,
    settlement: seat,
    because: why,
    text,
    what,
    change: 'was safe on its roads again',
    danger: 5 + r.int(10),
    loss: { text: `went looking for the rövare on the road to ${place}`, where: `on the road to ${place}` },
  }; // prettier-ignore
}

/** Troubles of a harbor: what is wrong, and what was done. */
function sea(sim: Sim, ring: Uint8Array): Deed | null {
  const r = sim.rng('deeds');
  const s = sim.land.s.regions;
  const at = draw(
    r,
    Array.from(sim.ground.harbor, (h, i) => (h > 0.4 && sim.people[i] > 300 ? h : 0)),
  );
  const seat = at < 0 ? -1 : sim.portIn(at);
  if (seat < 0) return null;
  const place = `{settlement/${seat}}`;
  const [fact, text, what] = r.pick([
    [
      `fog had lain on the water off ${place} for nine days`,
      `rowed out from ${place} with lanterns and led its fishing boats home through the fog`,
      `led the boats of ${place} home`,
    ],
    [
      `wreckers had lit false fires on the rocks off ${place}`,
      `put out the wreckers' fires on the rocks off ${place}`,
      `put out the false fires of ${place}`,
    ],
    [
      `a crew from ${place} had taken a lyngbak for an island and gone ashore on it`,
      `took a crew off the back of a lyngbak off ${place} before it dived`,
      `took the crew off the lyngbak of ${place}`,
    ],
    [
      `the light at the harbor mouth of ${place} had gone out in a gale`,
      `kept a fire burning at the harbor mouth of ${place} through the gale`,
      `kept the light of ${place}`,
    ],
    ...(ring[at] === 2 && s.temperature[at] > 14
      ? [
          [
            `a triton had taken cattle and two boats at ${place}`,
            `left wine on the beach of ${place} for the triton and towed it out to sea asleep`,
            `towed away the triton of ${place}`,
          ],
        ]
      : []),
  ]);
  return {
    region: at,
    settlement: seat,
    because: [{ fact }],
    text,
    what,
    change: 'had its boats home again',
    danger: 10 + r.int(10),
    weight: 0.08,
  };
}

/** The great ones, a handful in a history: the havsorm of open water and the jätteörn of the peaks. */
function great(sim: Sim): Deed | null {
  const r = sim.rng('deeds');
  const s = sim.land.s.regions;
  const water = r.chance(0.6);
  const at = draw(
    r,
    Array.from(sim.people, (p, i) =>
      p < 200 ? 0 : water ? ramp(sim.ground.harbor[i], 0.4, 0.8) : ramp(s.top[i], 1200, 2600),
    ),
  );
  const seat = at < 0 ? -1 : water ? sim.portIn(at) : sim.seatOf(at, (s) => !s.rec.under);
  if (seat < 0 || !sim.isNews(water ? 'havsorm' : 'jätteörn', 300)) return null;
  const place = `{settlement/${seat}}`;
  return {
    region: at,
    settlement: seat,
    because: [
      {
        fact: water
          ? `a havsorm had lain across the mouth of the harbor of ${place} since the spring, and no ship had come in`
          : `a jätteörn had nested over ${place}, and the wind of its wings had taken the roofs`,
      },
    ],
    text: water
      ? `rowed out from ${place} and drove the havsorm back to the open sea`
      : `climbed to the nest of the jätteörn over ${place} and drove it from the mountain`,
    what: water ? `drove off the havsorm of ${place}` : `drove off the jätteörn of ${place}`,
    change: water ? 'had its harbor open again' : 'had its roofs on again',
    danger: 45,
    weight: 0.3,
    loss: {
      text: water
        ? `rowed out from ${place} against the havsorm`
        : `climbed from ${place} to the nest of the jätteörn`,
      where: water ? `against the havsorm of ${place}` : `on the mountain over ${place}`,
    },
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
    change: 'had bread that year',
    danger: 7,
  };
}

/** What people needed help with when something great befell them: an event, and what was done. */
const HELP: readonly {
  kind: string;
  years: number;
  how: string;
  text: string;
  what: string;
  change: string;
  danger: number;
}[] = [
  {
    kind: 'marriage',
    years: 1,
    how: 'the bride and groom had a long road to go, and not all wished them well',
    text: 'rode guard on the wedding train to {at}',
    what: 'guarded the wedding train to {at}',
    change: 'had its wedding feast',
    danger: 14,
  },
  {
    kind: 'realm-falls',
    years: 2,
    how: 'there was nobody left to keep the peace',
    text: 'guided those who fled {at} over the hills by night',
    what: 'guided the families of {at} to safety',
    change: 'had its families safe',
    danger: 15,
  },
  {
    kind: 'road-built',
    years: 3,
    how: 'the road ran through country nobody had made safe',
    text: 'kept watch over the road builders on the way to {at}',
    what: 'kept watch over the builders of the road to {at}',
    change: 'had its road finished',
    danger: 9,
  },
  {
    kind: 'corruption',
    years: 3,
    how: 'the land there could no longer be lived in',
    text: 'led the last farmers out of the changed land and in by the gate of {at}',
    what: 'brought the farmers in to {at}',
    change: 'took in its farmers',
    danger: 24,
  },
  {
    kind: 'eruption',
    years: 2,
    how: 'ash lay to the eaves',
    text: 'dug the people of {at} out from under the ash',
    what: 'dug {at} out of the ash',
    change: 'was dug out',
    danger: 12,
  },
];
const helped = HELP.map((x): Maker => {
  return (sim) => {
    const e = recent(sim, [x.kind], x.years);
    const seat = e ? seatIn(sim, e.region) : -1;
    if (!e || seat < 0) return null;
    const fill = (s: string): string => s.replace('{at}', `{settlement/${seat}}`);
    return {
      region: e.region,
      settlement: seat,
      because: [{ event: e.id, how: x.how }],
      text: fill(x.text),
      what: fill(x.what),
      change: x.change,
      danger: x.danger,
      weight: 0.1,
    };
  };
});

/** Every kind of deed and how often it is tried; many ask for something that is not there. */
const MAKERS: readonly (readonly [Maker, number])[] = [
  [cult, 1.2],
  [beast, 1.7],
  [dead, 1.1],
  [sickness, 0.8],
  [war, 1.8],
  [robbers, 1],
  [sea, 0.7],
  [hunger, 0.9],
  [mound, 0.4],
  [great, 0.05],
  [finish, 1.5],
  ...helped.map((m) => [m, 0.6] as const),
];
const WEIGHTS = MAKERS.map((x) => x[1]);

/** One of the latest events of some kinds, at most `years` old. */
function recent(sim: Sim, kinds: string[], years: number) {
  const list = [];
  for (let i = sim.events.length - 1; i >= 0 && sim.events[i].year >= sim.year - years; i--)
    if (kinds.includes(sim.events[i].kind)) list.push(sim.events[i]);
  return list.length > 0 ? sim.rng('deeds').pick(list) : null;
}
